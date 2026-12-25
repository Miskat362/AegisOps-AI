import json
import sqlite3
import time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from app.agents.execution_agent import ExecutionAgent
from app.agents.fraud_agent import FraudAgent
from app.agents.llm_client import LLMCallMetrics, LLMClient
from app.agents.policy_agent import PolicyAgent
from app.agents.supervisor import SupervisorAgent
from app.config import Settings, get_settings
from app.db.database import get_connection
from app.engine.events import TicketEventBus
from app.engine.guardrails import evaluate_gatekeeper
from app.engine.state import (
    AgentState,
    GatekeeperDecision,
    HitlRecord,
    OrderSnapshot,
    PolicyEvaluation,
    TicketStatus,
)
from app.rag.hybrid_retriever import HybridPolicyRetriever


class ConflictError(Exception):
    pass


def _iso_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _json_dumps(value: Any) -> str:
    return json.dumps(value, default=str)


def _zero_metrics() -> LLMCallMetrics:
    return LLMCallMetrics(tokens_used=0, cost_usd=0.0, latency_ms=0.0)


def _load_order_snapshot(
    conn: sqlite3.Connection,
    order_id: str | None,
    now: datetime,
) -> OrderSnapshot | None:
    if not order_id:
        return None
    row = conn.execute(
        """
        SELECT o.order_id, o.customer_id, c.name, c.email, c.phone, c.tier,
               c.account_age_days, c.historical_return_rate, o.product_name,
               o.category, o.amount_bdt, o.payment_method, o.order_date,
               o.delivery_date, o.status
        FROM orders o
        JOIN customers c ON c.customer_id = o.customer_id
        WHERE o.order_id = ?
        """,
        (order_id,),
    ).fetchone()
    if row is None:
        return None

    hours_since_delivery = None
    if row["delivery_date"]:
        try:
            delivered = datetime.fromisoformat(row["delivery_date"])
            if delivered.tzinfo is None:
                delivered = delivered.replace(tzinfo=timezone.utc)
            hours_since_delivery = (now - delivered).total_seconds() / 3600.0
        except ValueError:
            hours_since_delivery = None

    return OrderSnapshot(
        order_id=row["order_id"],
        customer_id=row["customer_id"],
        customer_name=row["name"],
        customer_email=row["email"],
        customer_phone=row["phone"],
        customer_tier=row["tier"],
        account_age_days=row["account_age_days"],
        historical_return_rate=row["historical_return_rate"],
        product_name=row["product_name"],
        category=row["category"],
        amount_bdt=row["amount_bdt"],
        payment_method=row["payment_method"],
        order_date=row["order_date"],
        delivery_date=row["delivery_date"],
        hours_since_delivery=hours_since_delivery,
        order_status=row["status"],
    )


def _prior_30d_ticket_count(
    conn: sqlite3.Connection,
    customer_id: str,
    current_ticket_id: str,
    now: datetime,
) -> int:
    cutoff = (now - timedelta(days=30)).isoformat()
    return conn.execute(
        """
        SELECT COUNT(*)
        FROM tickets_and_states t
        JOIN orders o ON o.order_id = t.order_id
        WHERE o.customer_id = ?
          AND t.ticket_id != ?
          AND t.created_at >= ?
        """,
        (customer_id, current_ticket_id, cutoff),
    ).fetchone()[0]


def _final_summary(
    decision: GatekeeperDecision,
    policy: PolicyEvaluation,
    order_id: str,
) -> str:
    if decision.decision == "AUTO_EXECUTE":
        codes = ", ".join(policy.matched_policy_codes) or "policy"
        return (
            f"{decision.proposed_action} auto-approved for {order_id} "
            f"({decision.proposed_amount_bdt:.2f} BDT) under {codes}"
        )
    if decision.decision == "AUTO_REJECT":
        reason = policy.deterministic_override_reason or "; ".join(decision.triggered_reasons)
        return f"Request rejected: {reason}"
    if decision.decision == "NEEDS_INFO":
        return "Missing or unknown order ID; customer information required"
    return f"Paused for human approval: {'; '.join(decision.triggered_reasons)}"


class TicketOrchestrator:
    def __init__(
        self,
        db_path: Path | str,
        retriever: HybridPolicyRetriever,
        llm_client: LLMClient,
        event_bus: TicketEventBus,
        settings: Settings | None = None,
    ) -> None:
        self.db_path = Path(db_path)
        self.retriever = retriever
        self.event_bus = event_bus
        self.settings = settings or get_settings()
        self.supervisor = SupervisorAgent(llm_client)
        self.policy_agent = PolicyAgent(llm_client)
        self.fraud_agent = FraudAgent(llm_client)
        self.execution_agent = ExecutionAgent(llm_client)

    def create_ticket(self, order_id: str | None, customer_message: str) -> str:
        ticket_id = f"TKT-{uuid.uuid4().hex[:8].upper()}"
        state = AgentState(ticket_id=ticket_id, customer_message=customer_message)
        now = _iso_now()
        with get_connection(self.db_path) as conn:
            stored_order_id = None
            if order_id:
                exists = conn.execute(
                    "SELECT 1 FROM orders WHERE order_id = ?",
                    (order_id,),
                ).fetchone()
                if exists is not None:
                    stored_order_id = order_id
            conn.execute(
                "INSERT INTO tickets_and_states "
                "(ticket_id, order_id, customer_message, agent_state_json, fraud_score, status, resolution_summary, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    ticket_id,
                    stored_order_id,
                    customer_message,
                    state.model_dump_json(),
                    None,
                    TicketStatus.PENDING.value,
                    None,
                    now,
                    now,
                ),
            )
            conn.commit()
        return ticket_id

    def _begin_step(self, state: AgentState, ticket_id: str, agent_name: str) -> tuple[int, float]:
        step = state.telemetry.step_counter + 1
        self.event_bus.publish(
            ticket_id,
            {"type": "step_started", "data": {"step": step, "agent": agent_name}},
        )
        return step, time.perf_counter()

    def _write_ticket(
        self,
        conn: sqlite3.Connection,
        ticket_id: str,
        state: AgentState,
        *,
        status: str | None = None,
        resolution_summary: str | None = None,
        fraud_score: int | None = None,
    ) -> None:
        conn.execute(
            "UPDATE tickets_and_states SET agent_state_json = ?, updated_at = ? WHERE ticket_id = ?",
            (state.model_dump_json(), _iso_now(), ticket_id),
        )
        if status is not None:
            conn.execute(
                "UPDATE tickets_and_states SET status = ? WHERE ticket_id = ?",
                (status, ticket_id),
            )
        if resolution_summary is not None:
            conn.execute(
                "UPDATE tickets_and_states SET resolution_summary = ? WHERE ticket_id = ?",
                (resolution_summary, ticket_id),
            )
        if fraud_score is not None:
            conn.execute(
                "UPDATE tickets_and_states SET fraud_score = ? WHERE ticket_id = ?",
                (fraud_score, ticket_id),
            )

    def _complete_step(
        self,
        conn: sqlite3.Connection,
        state: AgentState,
        ticket_id: str,
        step: int,
        agent_name: str,
        tool_used: str,
        input_payload: dict[str, Any],
        output_payload: dict[str, Any],
        started_at: float,
        metrics: LLMCallMetrics,
    ) -> None:
        latency_ms = (time.perf_counter() - started_at) * 1000.0
        state.telemetry.step_counter = step
        state.telemetry.total_tokens += metrics.tokens_used
        state.telemetry.total_cost_usd += metrics.cost_usd
        state.telemetry.total_latency_ms += latency_ms
        conn.execute(
            "INSERT INTO audit_logs "
            "(ticket_id, step_number, agent_name, tool_used, input_payload, output_summary, latency_ms, tokens_used, cost_usd, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                ticket_id,
                step,
                agent_name,
                tool_used,
                _json_dumps(input_payload),
                _json_dumps(output_payload),
                latency_ms,
                metrics.tokens_used,
                metrics.cost_usd,
                _iso_now(),
            ),
        )
        self._write_ticket(conn, ticket_id, state)
        conn.commit()
        self.event_bus.publish(
            ticket_id,
            {
                "type": "step_completed",
                "data": {
                    "step": step,
                    "agent": agent_name,
                    "latency_ms": latency_ms,
                    "tokens_used": metrics.tokens_used,
                    "cost_usd": metrics.cost_usd,
                    "output": output_payload,
                },
            },
        )

    def _record_failure(
        self,
        conn: sqlite3.Connection,
        state: AgentState,
        ticket_id: str,
        step: int,
        agent_name: str,
        tool_used: str,
        input_payload: dict[str, Any],
        exc: Exception,
        started_at: float,
    ) -> None:
        latency_ms = (time.perf_counter() - started_at) * 1000.0
        state.telemetry.step_counter = step
        state.telemetry.total_latency_ms += latency_ms
        error_text = f"{type(exc).__name__}: {exc}"
        conn.execute(
            "INSERT INTO audit_logs "
            "(ticket_id, step_number, agent_name, tool_used, input_payload, output_summary, latency_ms, tokens_used, cost_usd, created_at) "
            "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                ticket_id,
                step,
                agent_name,
                tool_used,
                _json_dumps(input_payload),
                f"ERROR: {error_text}",
                latency_ms,
                0,
                0.0,
                _iso_now(),
            ),
        )
        self._write_ticket(
            conn,
            ticket_id,
            state,
            status=TicketStatus.FAILED.value,
            resolution_summary=f"{agent_name} failed: {error_text}",
        )

    async def run_ticket(self, ticket_id: str) -> AgentState:
        with get_connection(self.db_path) as conn:
            row = conn.execute(
                "SELECT * FROM tickets_and_states WHERE ticket_id = ?",
                (ticket_id,),
            ).fetchone()
            if row is None:
                raise ValueError(f"Ticket {ticket_id} not found")
            state = AgentState.model_validate_json(row["agent_state_json"])
            explicit_order_id = row["order_id"]
            conn.execute(
                "UPDATE tickets_and_states SET status = ?, updated_at = ? WHERE ticket_id = ?",
                (TicketStatus.RUNNING.value, _iso_now(), ticket_id),
            )
            conn.commit()

            current_agent = "Supervisor"
            current_tool = "supervisor_triage"
            current_input: dict[str, Any] = {
                "customer_message": state.customer_message,
                "explicit_order_id": explicit_order_id,
            }
            step, started_at = self._begin_step(state, ticket_id, current_agent)

            try:
                triage, metrics = await self.supervisor.run(
                    state.customer_message,
                    explicit_order_id=explicit_order_id,
                )
                state.triage = triage
                self._complete_step(
                    conn,
                    state,
                    ticket_id,
                    step,
                    current_agent,
                    current_tool,
                    current_input,
                    triage.model_dump(),
                    started_at,
                    metrics,
                )

                snapshot = _load_order_snapshot(
                    conn,
                    triage.extracted_order_id,
                    datetime.now(timezone.utc),
                )
                if snapshot is None:
                    current_agent = "Gatekeeper"
                    current_tool = "order_snapshot_lookup"
                    current_input = {"order_id": triage.extracted_order_id}
                    step, started_at = self._begin_step(state, ticket_id, current_agent)
                    decision = evaluate_gatekeeper(None, None, None, triage, self.settings)
                    state.gatekeeper = decision
                    state.current_node = "completed"
                    self._complete_step(
                        conn,
                        state,
                        ticket_id,
                        step,
                        current_agent,
                        current_tool,
                        current_input,
                        decision.model_dump(),
                        started_at,
                        _zero_metrics(),
                    )
                    self.event_bus.publish(
                        ticket_id,
                        {"type": "gate_decision", "data": decision.model_dump()},
                    )
                    summary = "Missing or unknown order ID; customer information required"
                    self._write_ticket(
                        conn,
                        ticket_id,
                        state,
                        status=TicketStatus.NEEDS_INFO.value,
                        resolution_summary=summary,
                    )
                    conn.commit()
                    self.event_bus.publish(
                        ticket_id,
                        {
                            "type": "ticket_completed",
                            "data": {"status": TicketStatus.NEEDS_INFO.value, "resolution_summary": summary},
                        },
                    )
                    return state

                state.order_snapshot = snapshot
                conn.execute(
                    "UPDATE tickets_and_states SET order_id = ? WHERE ticket_id = ?",
                    (snapshot.order_id, ticket_id),
                )
                conn.commit()

                current_agent = "Policy"
                current_tool = "hybrid_rag_policy"
                current_input = {
                    "issue_summary": triage.issue_summary,
                    "category": snapshot.category,
                }
                step, started_at = self._begin_step(state, ticket_id, current_agent)
                policy, metrics = await self.policy_agent.run(triage, snapshot, self.retriever)
                state.policy = policy
                state.current_node = "fraud"
                self._complete_step(
                    conn,
                    state,
                    ticket_id,
                    step,
                    current_agent,
                    current_tool,
                    current_input,
                    policy.model_dump(),
                    started_at,
                    metrics,
                )
                self.event_bus.publish(
                    ticket_id,
                    {
                        "type": "rag_citations",
                        "data": {"citations": [citation.model_dump() for citation in policy.citations]},
                    },
                )

                current_agent = "Fraud"
                current_tool = "deterministic_fraud"
                prior_tickets = _prior_30d_ticket_count(
                    conn,
                    snapshot.customer_id,
                    ticket_id,
                    datetime.now(timezone.utc),
                )
                current_input = {
                    "order_id": snapshot.order_id,
                    "prior_30d_tickets": prior_tickets,
                    "injection_detected": triage.injection_detected,
                }
                step, started_at = self._begin_step(state, ticket_id, current_agent)
                fraud, metrics = await self.fraud_agent.run(
                    snapshot,
                    prior_30d_tickets=prior_tickets,
                    injection_detected=triage.injection_detected,
                )
                state.fraud = fraud
                state.current_node = "gatekeeper"
                self._complete_step(
                    conn,
                    state,
                    ticket_id,
                    step,
                    current_agent,
                    current_tool,
                    current_input,
                    fraud.model_dump(),
                    started_at,
                    metrics,
                )
                self.event_bus.publish(
                    ticket_id,
                    {"type": "fraud_scored", "data": fraud.model_dump()},
                )

                current_agent = "Gatekeeper"
                current_tool = "gatekeeper_matrix"
                current_input = {
                    "order_id": snapshot.order_id,
                    "policy_eligible": policy.policy_eligible,
                    "borderline": policy.borderline,
                    "injection_detected": triage.injection_detected,
                }
                step, started_at = self._begin_step(state, ticket_id, current_agent)
                decision = evaluate_gatekeeper(
                    snapshot,
                    policy,
                    fraud,
                    triage,
                    self.settings,
                )
                state.gatekeeper = decision
                self._complete_step(
                    conn,
                    state,
                    ticket_id,
                    step,
                    current_agent,
                    current_tool,
                    current_input,
                    decision.model_dump(),
                    started_at,
                    _zero_metrics(),
                )
                self.event_bus.publish(
                    ticket_id,
                    {"type": "gate_decision", "data": decision.model_dump()},
                )
                summary = _final_summary(decision, policy, snapshot.order_id)

                if decision.decision == "PAUSE_FOR_HITL":
                    state.current_node = "execution"
                    self._write_ticket(
                        conn,
                        ticket_id,
                        state,
                        status=TicketStatus.PAUSED_FOR_APPROVAL.value,
                        resolution_summary=summary,
                        fraud_score=fraud.fraud_risk_score,
                    )
                    conn.commit()
                    self.event_bus.publish(
                        ticket_id,
                        {
                            "type": "ticket_paused",
                            "data": {
                                "status": TicketStatus.PAUSED_FOR_APPROVAL.value,
                                "triggered_reasons": decision.triggered_reasons,
                                "proposed_action": decision.proposed_action,
                                "proposed_amount_bdt": decision.proposed_amount_bdt,
                            },
                        },
                    )
                    return state

                if decision.decision == "NEEDS_INFO":
                    state.current_node = "completed"
                    self._write_ticket(
                        conn,
                        ticket_id,
                        state,
                        status=TicketStatus.NEEDS_INFO.value,
                        resolution_summary=summary,
                        fraud_score=fraud.fraud_risk_score,
                    )
                    conn.commit()
                    self.event_bus.publish(
                        ticket_id,
                        {
                            "type": "ticket_completed",
                            "data": {"status": TicketStatus.NEEDS_INFO.value, "resolution_summary": summary},
                        },
                    )
                    return state

                current_agent = "Execution"
                current_tool = "sqlite_execution"
                approved = decision.decision == "AUTO_EXECUTE"
                current_input = {
                    "order_id": snapshot.order_id,
                    "action": decision.proposed_action,
                    "approved": approved,
                    "amount_bdt": decision.proposed_amount_bdt,
                }
                step, started_at = self._begin_step(state, ticket_id, current_agent)
                record, metrics = await self.execution_agent.execute(
                    conn,
                    state,
                    approved=approved,
                )
                state.execution = record
                state.current_node = "completed"
                self._complete_step(
                    conn,
                    state,
                    ticket_id,
                    step,
                    current_agent,
                    current_tool,
                    current_input,
                    record.model_dump(),
                    started_at,
                    metrics,
                )
                final_status = (
                    TicketStatus.RESOLVED_AUTO.value
                    if decision.decision == "AUTO_EXECUTE"
                    else TicketStatus.REJECTED.value
                )
                self._write_ticket(
                    conn,
                    ticket_id,
                    state,
                    status=final_status,
                    resolution_summary=summary,
                    fraud_score=fraud.fraud_risk_score,
                )
                conn.commit()
                self.event_bus.publish(
                    ticket_id,
                    {
                        "type": "ticket_completed",
                        "data": {
                            "status": final_status,
                            "resolution_summary": summary,
                            "customer_reply": record.customer_reply,
                        },
                    },
                )
                return state

            except Exception as exc:
                conn.rollback()
                failure_step = state.telemetry.step_counter + 1
                self._record_failure(
                    conn,
                    state,
                    ticket_id,
                    failure_step,
                    current_agent,
                    current_tool,
                    current_input,
                    exc,
                    started_at,
                )
                conn.commit()
                self.event_bus.publish(
                    ticket_id,
                    {
                        "type": "error",
                        "data": {
                            "step": failure_step,
                            "agent": current_agent,
                            "message": str(exc),
                            "error_type": type(exc).__name__,
                        },
                    },
                )
                self.event_bus.publish(
                    ticket_id,
                    {
                        "type": "ticket_completed",
                        "data": {
                            "status": TicketStatus.FAILED.value,
                            "resolution_summary": f"{current_agent} failed: {type(exc).__name__}",
                        },
                    },
                )
                return state

    async def resume_ticket(
        self,
        ticket_id: str,
        decision: Literal["APPROVE", "REJECT"],
        reviewer_note: str | None = None,
    ) -> AgentState:
        with get_connection(self.db_path) as conn:
            cursor = conn.execute(
                "UPDATE tickets_and_states SET status = ?, updated_at = ? "
                "WHERE ticket_id = ? AND status = ?",
                (
                    TicketStatus.RESUMING.value,
                    _iso_now(),
                    ticket_id,
                    TicketStatus.PAUSED_FOR_APPROVAL.value,
                ),
            )
            conn.commit()
            if cursor.rowcount == 0:
                raise ConflictError(f"Ticket {ticket_id} is not awaiting approval")

            row = conn.execute(
                "SELECT * FROM tickets_and_states WHERE ticket_id = ?",
                (ticket_id,),
            ).fetchone()
            if row is None:
                raise ConflictError(f"Ticket {ticket_id} is not awaiting approval")

            state = AgentState.model_validate_json(row["agent_state_json"])
            state.hitl = HitlRecord(
                decision=decision,
                reviewer_note=reviewer_note,
                decided_at=_iso_now(),
            )
            current_agent = "Execution"
            current_tool = "sqlite_execution"
            current_input = {
                "ticket_id": ticket_id,
                "decision": decision,
                "reviewer_note": reviewer_note,
                "approved": decision == "APPROVE",
            }
            step, started_at = self._begin_step(state, ticket_id, current_agent)

            try:
                record, metrics = await self.execution_agent.execute(
                    conn,
                    state,
                    approved=decision == "APPROVE",
                )
                state.execution = record
                state.current_node = "completed"
                self._complete_step(
                    conn,
                    state,
                    ticket_id,
                    step,
                    current_agent,
                    current_tool,
                    current_input,
                    record.model_dump(),
                    started_at,
                    metrics,
                )
                order_id = state.order_snapshot.order_id if state.order_snapshot else ""
                if decision == "APPROVE":
                    final_status = TicketStatus.APPROVED_BY_HUMAN.value
                    if record.db_mutation_applied:
                        summary = f"Human-approved {record.executed_action} for {order_id}"
                    else:
                        summary = "Human approved, but order was already in a final state; no duplicate mutation issued"
                else:
                    final_status = TicketStatus.REJECTED.value
                    reasons = state.gatekeeper.triggered_reasons if state.gatekeeper else []
                    summary = f"Human rejected request: {'; '.join(reasons) or reviewer_note or 'reviewer decision'}"
                self._write_ticket(
                    conn,
                    ticket_id,
                    state,
                    status=final_status,
                    resolution_summary=summary,
                )
                conn.commit()
                self.event_bus.publish(
                    ticket_id,
                    {
                        "type": "ticket_completed",
                        "data": {
                            "status": final_status,
                            "resolution_summary": summary,
                            "customer_reply": record.customer_reply,
                        },
                    },
                )
                return state
            except Exception as exc:
                conn.rollback()
                conn.execute(
                    "UPDATE tickets_and_states SET status = ?, updated_at = ? "
                    "WHERE ticket_id = ? AND status = ?",
                    (
                        TicketStatus.PAUSED_FOR_APPROVAL.value,
                        _iso_now(),
                        ticket_id,
                        TicketStatus.RESUMING.value,
                    ),
                )
                conn.commit()
                self.event_bus.publish(
                    ticket_id,
                    {
                        "type": "error",
                        "data": {
                            "step": step,
                            "agent": current_agent,
                            "message": str(exc),
                            "error_type": type(exc).__name__,
                        },
                    },
                )
                raise
