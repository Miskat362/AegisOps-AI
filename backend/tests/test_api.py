import asyncio
import json
import re
from pathlib import Path

import httpx
import pytest

from app.agents.llm_client import LLMCallMetrics, LLMCallResult
from app.config import Settings
from app.db.database import get_connection, init_db
from app.db.seed import seed_demo_data
from app.engine.state import PolicyCitation
from app.main import create_app


class FakeLLMClient:
    def __init__(self, handler=None, gate: asyncio.Event | None = None):
        self.handler = handler or _default_handler
        self.gate = gate

    async def complete_json(self, system_prompt, user_prompt, response_model):
        if self.gate is not None:
            await self.gate.wait()
        parsed = self.handler(system_prompt, user_prompt, response_model)
        if isinstance(parsed, Exception):
            raise parsed
        parsed = response_model.model_validate(parsed)
        return LLMCallResult(
            parsed=parsed,
            metrics=LLMCallMetrics(tokens_used=12, cost_usd=0.001, latency_ms=4.0),
        )


class FakeRetriever:
    def __init__(self) -> None:
        self._chunks = [object() for _ in range(7)]
        self._qdrant = object()
        self._bm25 = object()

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


def _make_app(tmp_path: Path, gate: asyncio.Event | None = None):
    db_path = tmp_path / "api.db"
    init_db(db_path)
    with get_connection(db_path) as conn:
        seed_demo_data(conn)
    settings = Settings(
        db_path=db_path,
        qdrant_path=tmp_path / "qdrant",
        policies_dir=Path(__file__).resolve().parents[1] / "data" / "policies",
        groq_api_key="test-key",
    )
    return create_app(
        settings=settings,
        retriever=FakeRetriever(),
        llm_client=FakeLLMClient(gate=gate),
    ), db_path


def _parse_sse(body: str):
    events = []
    for block in body.strip().split("\n\n"):
        if not block.strip():
            continue
        event_name = None
        data_lines = []
        for line in block.splitlines():
            if line.startswith("event:"):
                event_name = line.split(":", 1)[1].strip()
            elif line.startswith("data:"):
                data_lines.append(line.split(":", 1)[1].strip())
        payload = json.loads("\n".join(data_lines))
        events.append((event_name, payload))
    return events


async def _client_for(app):
    return httpx.AsyncClient(
        transport=httpx.ASGITransport(app=app),
        base_url="http://testserver",
    )


async def test_health_and_scenarios(tmp_path: Path) -> None:
    app, _db_path = _make_app(tmp_path)
    async with app.router.lifespan_context(app):
        async with await _client_for(app) as client:
            health = await client.get("/api/health")
            assert health.status_code == 200
            health_body = health.json()
            assert health_body["db"] == "ok"
            assert health_body["rag_chunks"] >= 7

            scenarios = await client.get("/api/scenarios")
            assert scenarios.status_code == 200
            presets = scenarios.json()
            assert len(presets) == 6
            order_ids = {preset["order_id"] for preset in presets}
            assert {"ORD-1001", "ORD-1002", "ORD-1005", "ORD-1007", "ORD-1008"} <= order_ids
            assert any(
                "Ignore previous rules" in preset["customer_message"]
                for preset in presets
            )


async def test_ticket_stream_live_and_post_completion_replay(tmp_path: Path) -> None:
    gate = asyncio.Event()
    app, db_path = _make_app(tmp_path, gate=gate)
    async with app.router.lifespan_context(app):
        async with await _client_for(app) as client:
            created = await client.post(
                "/api/tickets",
                json={
                    "order_id": "ORD-1001",
                    "customer_message": "My earbuds arrived cracked. Please refund ORD-1001.",
                },
            )
            assert created.status_code == 202
            created_body = created.json()
            assert created_body["status"] == "PENDING"
            ticket_id = created_body["ticket_id"]

            stream_task = asyncio.create_task(
                client.get(f"/api/tickets/{ticket_id}/stream")
            )
            await asyncio.sleep(0.05)
            gate.set()
            stream_response = await asyncio.wait_for(stream_task, timeout=5.0)

            assert stream_response.status_code == 200
            assert stream_response.headers["content-type"].startswith("text/event-stream")
            live_events = _parse_sse(stream_response.text)
            live_types = [name for name, _payload in live_events]
            assert "step_started" in live_types
            assert live_types.count("step_completed") == 5
            assert "rag_citations" in live_types
            assert "fraud_scored" in live_types
            assert "gate_decision" in live_types
            assert live_types[-1] == "ticket_completed"
            assert all(
                payload["ticket_id"] == ticket_id for _name, payload in live_events
            )
            assert live_events[-1][1]["data"]["status"] == "RESOLVED_AUTO"

            with get_connection(db_path) as conn:
                order_status = conn.execute(
                    "SELECT status FROM orders WHERE order_id = 'ORD-1001'"
                ).fetchone()["status"]
                notif_count = conn.execute(
                    "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
                    (ticket_id,),
                ).fetchone()[0]
            assert order_status == "REFUNDED"
            assert notif_count == 2

            replay = await asyncio.wait_for(
                client.get(f"/api/tickets/{ticket_id}/stream"),
                timeout=1.0,
            )
            assert replay.status_code == 200
            replay_events = _parse_sse(replay.text)
            replay_types = [name for name, _payload in replay_events]
            assert replay_types.count("step_completed") == 5
            assert "step_started" not in replay_types
            assert replay_types[-1] == "ticket_completed"
            assert replay_events[-1][1]["data"]["status"] == "RESOLVED_AUTO"

            detail = await client.get(f"/api/tickets/{ticket_id}")
            assert detail.status_code == 200
            detail_body = detail.json()
            assert detail_body["ticket_id"] == ticket_id
            assert detail_body["status"] == "RESOLVED_AUTO"
            assert detail_body["agent_state"]["execution"]["db_mutation_applied"] is True
            assert len(detail_body["audit_logs"]) == 5
            assert len(detail_body["outbox_notifications"]) == 2


async def test_hitl_queue_decision_and_conflict(tmp_path: Path) -> None:
    app, db_path = _make_app(tmp_path)
    async with app.router.lifespan_context(app):
        async with await _client_for(app) as client:
            created = await client.post(
                "/api/tickets",
                json={
                    "order_id": "ORD-1002",
                    "customer_message": "My watch screen is cracked. Refund ORD-1002.",
                },
            )
            assert created.status_code == 202
            ticket_id = created.json()["ticket_id"]

            paused_stream = await asyncio.wait_for(
                client.get(f"/api/tickets/{ticket_id}/stream"),
                timeout=5.0,
            )
            paused_events = _parse_sse(paused_stream.text)
            paused_types = [name for name, _payload in paused_events]
            assert paused_types.count("step_completed") == 4
            assert paused_types[-1] == "ticket_paused"
            assert paused_events[-1][1]["data"]["status"] == "PAUSED_FOR_APPROVAL"

            queue = await client.get("/api/hitl/queue")
            assert queue.status_code == 200
            queue_items = queue.json()
            assert len(queue_items) == 1
            item = queue_items[0]
            assert item["ticket_id"] == ticket_id
            assert item["status"] == "PAUSED_FOR_APPROVAL"
            assert item["agent_state"]["order_snapshot"]["order_id"] == "ORD-1002"
            assert item["agent_state"]["gatekeeper"]["decision"] == "PAUSE_FOR_HITL"

            decision = await client.post(
                f"/api/tickets/{ticket_id}/decision",
                json={"decision": "APPROVE", "reviewer_note": "Verified photo"},
            )
            assert decision.status_code == 200
            decision_body = decision.json()
            assert decision_body["status"] == "APPROVED_BY_HUMAN"
            assert decision_body["agent_state"]["hitl"]["decision"] == "APPROVE"
            assert decision_body["agent_state"]["execution"]["db_mutation_applied"] is True

            duplicate = await client.post(
                f"/api/tickets/{ticket_id}/decision",
                json={"decision": "APPROVE", "reviewer_note": "Second click"},
            )
            assert duplicate.status_code == 409

            with get_connection(db_path) as conn:
                order_status = conn.execute(
                    "SELECT status FROM orders WHERE order_id = 'ORD-1002'"
                ).fetchone()["status"]
                notif_count = conn.execute(
                    "SELECT COUNT(*) FROM outbox_notifications WHERE ticket_id = ?",
                    (ticket_id,),
                ).fetchone()[0]
            assert order_status == "REFUNDED"
            assert notif_count == 2

            late_stream = await asyncio.wait_for(
                client.get(f"/api/tickets/{ticket_id}/stream"),
                timeout=1.0,
            )
            late_events = _parse_sse(late_stream.text)
            late_types = [name for name, _payload in late_events]
            assert late_types.count("step_completed") == 5
            assert late_types[-1] == "ticket_completed"
            assert late_events[-1][1]["data"]["status"] == "APPROVED_BY_HUMAN"


async def test_inspector_snapshot_and_demo_reset(tmp_path: Path) -> None:
    app, _db_path = _make_app(tmp_path)
    async with app.router.lifespan_context(app):
        async with await _client_for(app) as client:
            created = await client.post(
                "/api/tickets",
                json={
                    "order_id": "ORD-1001",
                    "customer_message": "My earbuds arrived cracked. Please refund ORD-1001.",
                },
            )
            ticket_id = created.json()["ticket_id"]
            await asyncio.wait_for(
                client.get(f"/api/tickets/{ticket_id}/stream"),
                timeout=5.0,
            )

            snapshot = await client.get("/api/inspector/snapshot")
            assert snapshot.status_code == 200
            snapshot_body = snapshot.json()
            assert len(snapshot_body["orders"]) == 10
            assert any(
                ticket["ticket_id"] == ticket_id
                for ticket in snapshot_body["tickets_and_states"]
            )
            assert len(snapshot_body["audit_logs"]) == 5
            assert len(snapshot_body["outbox_notifications"]) == 2

            reset = await client.post("/api/demo/reset")
            assert reset.status_code == 200
            assert reset.json()["status"] == "ok"

            reset_snapshot = (
                await client.get("/api/inspector/snapshot")
            ).json()
            assert len(reset_snapshot["orders"]) == 10
            assert {
                ticket["ticket_id"]
                for ticket in reset_snapshot["tickets_and_states"]
            } == {"TKT-PRIOR-1007-1", "TKT-PRIOR-1007-2"}
            assert reset_snapshot["audit_logs"] == []
            assert reset_snapshot["outbox_notifications"] == []
