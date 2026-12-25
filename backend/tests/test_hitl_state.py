import asyncio
import re

import pytest

from app.agents.llm_client import LLMCallMetrics, LLMCallResult, LLMOutputError
from app.config import Settings
from app.db.database import get_connection, init_db
from app.db.seed import seed_demo_data
from app.engine.events import TicketEventBus
from app.engine.orchestrator import ConflictError, TicketOrchestrator
from app.engine.state import AgentState, PolicyCitation


class FakeLLMClient:
    def __init__(self, handler):
        self.handler = handler
        self.calls = []

    async def complete_json(self, system_prompt, user_prompt, response_model):
        self.calls.append((system_prompt, user_prompt, response_model))
        parsed = self.handler(system_prompt, user_prompt, response_model)
        if isinstance(parsed, Exception):
            raise parsed
        parsed = response_model.model_validate(parsed)
        return LLMCallResult(
            parsed=parsed,
            metrics=LLMCallMetrics(tokens_used=12, cost_usd=0.001, latency_ms=4.0),
        )


class FakeRetriever:
    def search(self, query: str, category: str | None = None, top_k: int = 4):
        code = {
            "Electronics": "POL-ELEC-07",
            "Home": "POL-HOME-04",
            "Fashion": "POL-FASH-03",
            "Groceries": "POL-GROC-01",
        }.get(category or "", "POL-GEN-01")
        window = 48 if category == "Electronics" else 72
        return [
            PolicyCitation(
                policy_code=code,
                category=category or "General",
                title="Policy excerpt",
                window_hours=window,
                rrf_score=0.03,
                dense_rank=1,
                sparse_rank=1,
                excerpt="Report eligible issues within the policy window.",
            )
        ]


def _default_handler(system_prompt, user_prompt, model):
    fields = set(model.model_fields)
    match = re.search(r"\bORD-\d{4,}\b", user_prompt)
    if "intent" in fields:
        return {
            "intent": "refund",
            "extracted_order_id": match.group(0) if match else None,
            "issue_summary": "cracked screen on arrival",
            "injection_detected": False,
            "injection_reason": None,
        }
    if "policy_eligible" in fields:
        return {
            "policy_eligible": True,
            "borderline": False,
            "claimed_condition": "cracked screen",
            "matched_policy_codes": ["POL-ELEC-07"],
            "recommended_action": "issue_refund",
            "reasoning": "Covered by the retrieved policy.",
        }
    if "narrative" in fields:
        return {"narrative": "Low risk based on deterministic signals."}
    if "subject" in fields:
        return {
            "subject": "Update on your order",
            "customer_reply": "Your request has been processed.",
        }
    raise AssertionError(f"Unexpected response model: {model}")


def _make_orchestrator(tmp_path, handler=None):
    db_path = tmp_path / "hitl.db"
    init_db(db_path)
    with get_connection(db_path) as conn:
        seed_demo_data(conn)
    bus = TicketEventBus()
    orchestrator = TicketOrchestrator(
        db_path=db_path,
        retriever=FakeRetriever(),
        llm_client=FakeLLMClient(handler or _default_handler),
        event_bus=bus,
        settings=Settings(groq_api_key="test-key"),
    )
    return orchestrator, db_path, bus


def _audit_steps(db_path):
    with get_connection(db_path) as conn:
        return [
            (row["step_number"], row["agent_name"])
            for row in conn.execute(
                "SELECT step_number, agent_name FROM audit_logs ORDER BY step_number"
            ).fetchall()
        ]


async def test_auto_refund_lifecycle(tmp_path) -> None:
    orchestrator, db_path, bus = _make_orchestrator(tmp_path)
    ticket_id = orchestrator.create_ticket("ORD-1001", "My earbuds arrived cracked. Refund ORD-1001.")

    events = []

    async def collect_events():
        async for event in bus.subscribe(ticket_id):
            events.append(event)
            if event["type"] == "ticket_completed":
                break

    collector = asyncio.create_task(collect_events())
    await asyncio.sleep(0)
    state = await orchestrator.run_ticket(ticket_id)
    await asyncio.wait_for(collector, timeout=1.0)

    with get_connection(db_path) as conn:
        ticket = conn.execute(
            "SELECT status, agent_state_json FROM tickets_and_states WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()
        order_status = conn.execute(
            "SELECT status FROM orders WHERE order_id = 'ORD-1001'"
        ).fetchone()["status"]
        notif_count = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]

    assert ticket["status"] == "RESOLVED_AUTO"
    assert order_status == "REFUNDED"
    assert notif_count == 2
    assert state.execution.db_mutation_applied is True
    assert AgentState.model_validate_json(ticket["agent_state_json"]).current_node == "completed"
    assert _audit_steps(db_path) == [
        (1, "Supervisor"),
        (2, "Policy"),
        (3, "Fraud"),
        (4, "Gatekeeper"),
        (5, "Execution"),
    ]
    event_types = [event["type"] for event in events]
    assert "step_started" in event_types
    assert "step_completed" in event_types
    assert "rag_citations" in event_types
    assert "fraud_scored" in event_types
    assert "gate_decision" in event_types
    assert event_types[-1] == "ticket_completed"
    assert all(event["ticket_id"] == ticket_id for event in events)


async def test_hitl_pause_and_approve_resume_step_continuity(tmp_path) -> None:
    orchestrator, db_path, _ = _make_orchestrator(tmp_path)
    ticket_id = orchestrator.create_ticket("ORD-1002", "Watch screen cracked. Refund ORD-1002 please.")

    paused_state = await orchestrator.run_ticket(ticket_id)

    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT status, agent_state_json FROM tickets_and_states WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()
        order_status = conn.execute(
            "SELECT status FROM orders WHERE order_id = 'ORD-1002'"
        ).fetchone()["status"]
        notif_count = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]

    assert row["status"] == "PAUSED_FOR_APPROVAL"
    assert paused_state.gatekeeper.decision == "PAUSE_FOR_HITL"
    assert paused_state.execution.db_mutation_applied is False
    assert AgentState.model_validate_json(row["agent_state_json"]).gatekeeper.decision == "PAUSE_FOR_HITL"
    assert order_status == "DELIVERED"
    assert notif_count == 0
    assert [step for step, _agent in _audit_steps(db_path)] == [1, 2, 3, 4]

    resumed = await orchestrator.resume_ticket(ticket_id, "APPROVE", "Verified photo")

    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT status, agent_state_json FROM tickets_and_states WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()
        order_status = conn.execute(
            "SELECT status FROM orders WHERE order_id = 'ORD-1002'"
        ).fetchone()["status"]
        notif_count = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]

    assert row["status"] == "APPROVED_BY_HUMAN"
    assert order_status == "REFUNDED"
    assert notif_count == 2
    assert resumed.hitl.decision == "APPROVE"
    assert resumed.hitl.reviewer_note == "Verified photo"
    assert resumed.hitl.decided_at is not None
    assert resumed.execution.db_mutation_applied is True
    assert _audit_steps(db_path) == [
        (1, "Supervisor"),
        (2, "Policy"),
        (3, "Fraud"),
        (4, "Gatekeeper"),
        (5, "Execution"),
    ]


async def test_concurrent_resume_cas_conflict(tmp_path) -> None:
    orchestrator, db_path, _ = _make_orchestrator(tmp_path)
    ticket_id = orchestrator.create_ticket("ORD-1002", "Watch screen cracked. Refund ORD-1002.")
    await orchestrator.run_ticket(ticket_id)
    await orchestrator.resume_ticket(ticket_id, "APPROVE", "Verified photo")

    with get_connection(db_path) as conn:
        notif_before = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]
        audit_before = conn.execute("SELECT COUNT(*) FROM audit_logs WHERE ticket_id = ?", (ticket_id,)).fetchone()[0]

    with pytest.raises(ConflictError):
        await orchestrator.resume_ticket(ticket_id, "APPROVE", "Second click")

    with get_connection(db_path) as conn:
        notif_after = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]
        audit_after = conn.execute("SELECT COUNT(*) FROM audit_logs WHERE ticket_id = ?", (ticket_id,)).fetchone()[0]
        status = conn.execute(
            "SELECT status FROM tickets_and_states WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()["status"]

    assert notif_after == notif_before == 2
    assert audit_after == audit_before
    assert status == "APPROVED_BY_HUMAN"


async def test_resume_aborts_mutation_if_order_already_refunded_out_of_band(tmp_path) -> None:
    orchestrator, db_path, _ = _make_orchestrator(tmp_path)
    ticket_id = orchestrator.create_ticket("ORD-1002", "Watch screen cracked. Refund ORD-1002.")
    await orchestrator.run_ticket(ticket_id)

    with get_connection(db_path) as conn:
        conn.execute("UPDATE orders SET status = 'REFUNDED' WHERE order_id = 'ORD-1002'")
        conn.commit()

    state = await orchestrator.resume_ticket(ticket_id, "APPROVE", "Verified photo")

    with get_connection(db_path) as conn:
        order_status = conn.execute(
            "SELECT status FROM orders WHERE order_id = 'ORD-1002'"
        ).fetchone()["status"]
        notif_count = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]
        ticket_status = conn.execute(
            "SELECT status FROM tickets_and_states WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()["status"]

    assert state.execution.db_mutation_applied is False
    assert order_status == "REFUNDED"
    assert notif_count == 0
    assert ticket_status == "APPROVED_BY_HUMAN"
    assert _audit_steps(db_path)[-1] == (5, "Execution")


async def test_llm_failure_transitions_to_failed_preserving_partial_trace(tmp_path) -> None:
    def fail_on_policy(system_prompt, user_prompt, model):
        if "intent" in model.model_fields:
            return {
                "intent": "refund",
                "extracted_order_id": "ORD-1001",
                "issue_summary": "cracked screen",
                "injection_detected": False,
                "injection_reason": None,
            }
        raise LLMOutputError("policy model exhausted retries")

    orchestrator, db_path, _ = _make_orchestrator(tmp_path, handler=fail_on_policy)
    ticket_id = orchestrator.create_ticket("ORD-1001", "My earbuds arrived cracked. Refund ORD-1001.")
    state = await orchestrator.run_ticket(ticket_id)

    with get_connection(db_path) as conn:
        row = conn.execute(
            "SELECT status, agent_state_json FROM tickets_and_states WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()
        order_status = conn.execute(
            "SELECT status FROM orders WHERE order_id = 'ORD-1001'"
        ).fetchone()["status"]
        notif_count = conn.execute(
            "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
            (ticket_id,),
        ).fetchone()[0]

    steps = _audit_steps(db_path)
    assert row["status"] == "FAILED"
    assert state.triage is not None
    assert AgentState.model_validate_json(row["agent_state_json"]).triage is not None
    assert order_status == "DELIVERED"
    assert notif_count == 0
    assert any(step == 1 and agent == "Supervisor" for step, agent in steps)
    assert any(agent == "Policy" for _step, agent in steps)
