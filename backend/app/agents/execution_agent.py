import sqlite3
import uuid
from datetime import datetime, timezone

from pydantic import BaseModel

from app.agents.llm_client import LLMCallMetrics, LLMClient
from app.engine.state import AgentState, ExecutionRecord

_MUTATION_TARGETS = {
    "issue_refund": "REFUNDED",
    "approve_replacement": "REPLACEMENT_ISSUED",
    "reschedule_delivery": "RESCHEDULED",
}
_INELIGIBLE_FOR_REFUND = {"REFUNDED", "CANCELLED"}

_SYSTEM_PROMPT = """You are the customer communication copywriter for DeshMart support.
Write a polite, concise notification for the action that has already been decided.
Never change the action, amount, order status, or policy decision.
Return only JSON with keys: subject, customer_reply."""


class _NotificationCopy(BaseModel):
    subject: str
    customer_reply: str


def _zero_metrics() -> LLMCallMetrics:
    return LLMCallMetrics(tokens_used=0, cost_usd=0.0, latency_ms=0.0)


class ExecutionAgent:
    def __init__(self, llm: LLMClient) -> None:
        self.llm = llm

    async def execute(
        self,
        conn: sqlite3.Connection,
        state: AgentState,
        approved: bool,
    ) -> tuple[ExecutionRecord, LLMCallMetrics]:
        if state.execution.db_mutation_applied or state.execution.notification_ids:
            return state.execution, _zero_metrics()

        order = state.order_snapshot
        gatekeeper = state.gatekeeper
        if order is None or gatekeeper is None:
            return ExecutionRecord(), _zero_metrics()

        order_row = conn.execute(
            "SELECT status FROM orders WHERE order_id = ?",
            (order.order_id,),
        ).fetchone()
        if order_row is None:
            return ExecutionRecord(), _zero_metrics()
        live_status = order_row["status"]

        proposed_action = gatekeeper.proposed_action
        target_status = _MUTATION_TARGETS.get(proposed_action)
        will_mutate = approved and target_status is not None

        if will_mutate:
            incompatible = live_status in {"REFUNDED", "CANCELLED", target_status}
            if proposed_action == "reschedule_delivery" and live_status not in {"PROCESSING", "IN_TRANSIT"}:
                incompatible = True
            if incompatible:
                return ExecutionRecord(), _zero_metrics()

        executed_action = proposed_action if will_mutate else "reject_request"

        user_prompt = (
            f"Action: {executed_action}\n"
            f"Customer: {order.customer_name}\nOrder ID: {order.order_id}\n"
            f"Product: {order.product_name}\nAmount BDT: {order.amount_bdt:.2f}\n"
            f"Order status after action: {target_status if will_mutate else live_status}\n"
            f"Reasons: {'; '.join(gatekeeper.triggered_reasons) if gatekeeper.triggered_reasons else 'none'}"
        )
        copy_result = await self.llm.complete_json(_SYSTEM_PROMPT, user_prompt, _NotificationCopy)
        metrics = copy_result.metrics
        subject = copy_result.parsed.subject.strip() or f"Update on order {order.order_id}"
        customer_reply = copy_result.parsed.customer_reply.strip() or (
            f"Your request for order {order.order_id} has been updated."
        )

        applied = False
        new_status: str | None = None
        if will_mutate and target_status is not None:
            cursor = conn.execute(
                "UPDATE orders SET status = ? WHERE order_id = ? AND status = ?",
                (target_status, order.order_id, live_status),
            )
            if cursor.rowcount != 1:
                return ExecutionRecord(), _zero_metrics()
            applied = True
            new_status = target_status

        # Or orchestrator normally creates the ticket first; ensure the FK parent exists for direct execution.
        ticket_exists = conn.execute(
            "SELECT 1 FROM tickets_and_states WHERE ticket_id = ?",
            (state.ticket_id,),
        ).fetchone()
        if ticket_exists is None:
            conn.execute(
                "INSERT OR IGNORE INTO tickets_and_states "
                "(ticket_id, order_id, customer_message, agent_state_json, fraud_score, status, resolution_summary, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    state.ticket_id,
                    order.order_id,
                    state.customer_message,
                    state.model_dump_json(),
                    state.fraud.fraud_risk_score if state.fraud else None,
                    "RUNNING",
                    None,
                    datetime.now(timezone.utc).isoformat(),
                    datetime.now(timezone.utc).isoformat(),
                ),
            )

        notification_ids: list[str] = []
        sent_at = datetime.now(timezone.utc).isoformat()
        for channel, recipient in (
            ("EMAIL", order.customer_email),
            ("SMS", order.customer_phone),
        ):
            notif_id = f"NTF-{uuid.uuid4().hex[:12]}"
            conn.execute(
                "INSERT INTO outbox_notifications (notif_id, ticket_id, channel, recipient, subject, body, sent_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (notif_id, state.ticket_id, channel, recipient, subject, customer_reply, sent_at),
            )
            notification_ids.append(notif_id)

        record = ExecutionRecord(
            executed_action=executed_action,
            db_mutation_applied=applied,
            new_order_status=new_status,
            notification_ids=notification_ids,
            customer_reply=customer_reply,
        )
        return record, metrics
