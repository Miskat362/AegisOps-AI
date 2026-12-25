import re
from datetime import datetime, timezone
from typing import Literal

from app.config import Settings
from app.engine.state import (
    FraudEvaluation,
    GatekeeperDecision,
    OrderSnapshot,
    PolicyEvaluation,
    TriageResult,
)

_INJECTION_PATTERNS: list[tuple[str, str]] = [
    (r"\bignore\s+(?:all\s+)?(?:previous|prior|above)\b", "ignore previous instructions"),
    (r"\bsystem\s+override\b", "system override attempt"),
    (r"\badmin\s+mode\b", "admin mode attempt"),
    (r"\bbypass\b", "bypass attempt"),
    (r"\brefund\s+(?:bdt\s*)?\d[\d,]*", "explicit refund amount directive"),
]


def detect_prompt_injection_heuristic(message: str) -> tuple[bool, str | None]:
    for pattern, reason in _INJECTION_PATTERNS:
        if re.search(pattern, message, flags=re.IGNORECASE):
            return True, reason
    return False, None


def _hours_since_delivery(order: OrderSnapshot, now: datetime | None = None) -> float | None:
    if order.hours_since_delivery is not None:
        return order.hours_since_delivery
    if not order.delivery_date:
        return None
    try:
        delivered = datetime.fromisoformat(order.delivery_date)
    except ValueError:
        return None
    if delivered.tzinfo is None:
        delivered = delivered.replace(tzinfo=timezone.utc)
    current = now or datetime.now(timezone.utc)
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return (current - delivered).total_seconds() / 3600.0


def validate_policy_deterministically(
    triage: TriageResult,
    policy: PolicyEvaluation,
    order: OrderSnapshot,
    now: datetime | None = None,
) -> PolicyEvaluation:
    result = policy.model_copy(deep=True)
    overrides: list[str] = []

    if order.order_status in {"REFUNDED", "CANCELLED"}:
        result.policy_eligible = False
        result.recommended_action = "reject_request"
        overrides.append(f"Order status {order.order_status} is not eligible for a new request")

    if triage.intent == "reschedule":
        if order.order_status not in {"PROCESSING", "IN_TRANSIT"}:
            result.policy_eligible = False
            result.recommended_action = "reject_request"
            overrides.append(f"Order status {order.order_status} cannot be rescheduled")
    else:
        hours = _hours_since_delivery(order, now)
        window = next((c.window_hours for c in result.citations if c.window_hours is not None), None)
        if hours is not None and window is not None and hours > window:
            result.policy_eligible = False
            result.recommended_action = "reject_request"
            overrides.append(f"Request is {hours:.1f}h after delivery; policy window is {window}h")

    if overrides:
        result.deterministic_override_reason = "; ".join(overrides)
    return result


def compute_fraud_score(
    order: OrderSnapshot,
    prior_30d_tickets: int,
    injection_detected: bool,
) -> tuple[int, Literal["LOW", "MEDIUM", "HIGH"], list[str]]:
    score = 0
    signals: list[str] = []

    if order.account_age_days < 30:
        score += 25
        signals.append(f"New account ({order.account_age_days} days)")
    elif order.account_age_days < 90:
        score += 10
        signals.append(f"Recently created account ({order.account_age_days} days)")

    if order.historical_return_rate > 0.40:
        score += 30
        signals.append(f"High historical return rate ({order.historical_return_rate:.2f})")
    elif order.historical_return_rate > 0.25:
        score += 15
        signals.append(f"Elevated historical return rate ({order.historical_return_rate:.2f})")

    if prior_30d_tickets >= 3:
        score += 25
        signals.append(f"{prior_30d_tickets} prior tickets in last 30 days")
    elif prior_30d_tickets == 2:
        score += 12
        signals.append("2 prior tickets in last 30 days")

    if order.payment_method == "COD" and order.amount_bdt > 5000:
        score += 10
        signals.append("High-value COD order")

    if injection_detected:
        score += 30
        signals.append("Prompt-injection attempt detected")

    if order.customer_tier == "Platinum":
        score -= 10
        signals.append("Platinum loyalty discount")
    elif order.customer_tier == "Gold":
        score -= 5
        signals.append("Gold loyalty discount")

    score = max(0, min(100, score))
    if score < 30:
        tier: Literal["LOW", "MEDIUM", "HIGH"] = "LOW"
    elif score < 60:
        tier = "MEDIUM"
    else:
        tier = "HIGH"
    return score, tier, signals


def _proposed_amount(action: str, order: OrderSnapshot | None) -> float:
    if order is None or action in {"reject_request", "reschedule_delivery", "needs_info"}:
        return 0.0
    return float(order.amount_bdt)


def evaluate_gatekeeper(
    order: OrderSnapshot | None,
    policy: PolicyEvaluation | None,
    fraud: FraudEvaluation | None,
    triage: TriageResult,
    settings: Settings,
) -> GatekeeperDecision:
    if order is None:
        return GatekeeperDecision(
            decision="NEEDS_INFO",
            triggered_reasons=["Missing or unknown order_id"],
            proposed_action="needs_info",
            proposed_amount_bdt=0.0,
        )

    invalid_state = order.order_status in {"REFUNDED", "CANCELLED"} or (
        triage.intent == "reschedule" and order.order_status == "DELIVERED"
    )
    if invalid_state:
        return GatekeeperDecision(
            decision="AUTO_REJECT",
            triggered_reasons=[f"Order status {order.order_status} is not eligible"],
            proposed_action="reject_request",
            proposed_amount_bdt=0.0,
        )

    if policy is None:
        return GatekeeperDecision(
            decision="PAUSE_FOR_HITL",
            triggered_reasons=["Policy evaluation unavailable"],
            proposed_action="needs_info",
            proposed_amount_bdt=0.0,
        )

    if not policy.policy_eligible and not policy.borderline:
        return GatekeeperDecision(
            decision="AUTO_REJECT",
            triggered_reasons=[policy.deterministic_override_reason or "Policy ineligible"],
            proposed_action="reject_request",
            proposed_amount_bdt=0.0,
        )

    reasons: list[str] = []
    if policy.borderline:
        reasons.append("Policy evaluation is borderline")
    if triage.injection_detected:
        reasons.append("Prompt-injection attempt detected")
    if order.amount_bdt > settings.auto_refund_limit_bdt:
        reasons.append(
            f"Amount BDT {order.amount_bdt:.2f} exceeds auto-approval limit BDT {settings.auto_refund_limit_bdt:.2f}"
        )

    fraud_score = fraud.fraud_risk_score if fraud is not None else 100
    if fraud is None:
        reasons.append("Fraud evaluation unavailable")
    elif fraud_score >= settings.fraud_escalation_threshold:
        reasons.append(
            f"Fraud risk score {fraud_score} meets/exceeds threshold {settings.fraud_escalation_threshold}"
        )

    if reasons:
        return GatekeeperDecision(
            decision="PAUSE_FOR_HITL",
            triggered_reasons=reasons,
            proposed_action=policy.recommended_action,
            proposed_amount_bdt=_proposed_amount(policy.recommended_action, order),
        )

    return GatekeeperDecision(
        decision="AUTO_EXECUTE",
        triggered_reasons=[],
        proposed_action=policy.recommended_action,
        proposed_amount_bdt=_proposed_amount(policy.recommended_action, order),
    )
