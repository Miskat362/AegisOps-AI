from enum import Enum
from typing import Literal

from pydantic import BaseModel, Field


class TicketStatus(str, Enum):
    PENDING = "PENDING"
    RUNNING = "RUNNING"
    NEEDS_INFO = "NEEDS_INFO"
    REJECTED = "REJECTED"
    RESOLVED_AUTO = "RESOLVED_AUTO"
    PAUSED_FOR_APPROVAL = "PAUSED_FOR_APPROVAL"
    RESUMING = "RESUMING"
    APPROVED_BY_HUMAN = "APPROVED_BY_HUMAN"
    FAILED = "FAILED"


class OrderSnapshot(BaseModel):
    order_id: str
    customer_id: str
    customer_name: str
    customer_email: str
    customer_phone: str
    customer_tier: Literal["Standard", "Gold", "Platinum"]
    account_age_days: int
    historical_return_rate: float
    product_name: str
    category: Literal["Electronics", "Fashion", "Groceries", "Home"]
    amount_bdt: float
    payment_method: Literal["bKash", "Nagad", "Card", "COD"]
    order_date: str
    delivery_date: str | None
    hours_since_delivery: float | None
    order_status: str


class TriageResult(BaseModel):
    intent: Literal["refund", "replacement", "reschedule", "other"]
    extracted_order_id: str | None
    issue_summary: str
    injection_detected: bool
    injection_reason: str | None = None


class PolicyCitation(BaseModel):
    policy_code: str
    category: str
    title: str
    window_hours: int | None
    rrf_score: float
    dense_rank: int | None
    sparse_rank: int | None
    excerpt: str


class PolicyEvaluation(BaseModel):
    policy_eligible: bool
    borderline: bool
    claimed_condition: str
    matched_policy_codes: list[str]
    citations: list[PolicyCitation]
    recommended_action: Literal["issue_refund", "approve_replacement", "reschedule_delivery", "reject_request", "needs_info"]
    reasoning: str
    deterministic_override_reason: str | None = None


class FraudEvaluation(BaseModel):
    fraud_risk_score: int
    risk_tier: Literal["LOW", "MEDIUM", "HIGH"]
    signals: list[str]
    narrative: str


class GatekeeperDecision(BaseModel):
    decision: Literal["AUTO_EXECUTE", "AUTO_REJECT", "PAUSE_FOR_HITL", "NEEDS_INFO"]
    triggered_reasons: list[str]
    proposed_action: Literal["issue_refund", "approve_replacement", "reschedule_delivery", "reject_request", "needs_info"]
    proposed_amount_bdt: float


class HitlRecord(BaseModel):
    decision: Literal["APPROVE", "REJECT"] | None = None
    reviewer_note: str | None = None
    decided_at: str | None = None


class ExecutionRecord(BaseModel):
    executed_action: str | None = None
    db_mutation_applied: bool = False
    new_order_status: str | None = None
    notification_ids: list[str] = Field(default_factory=list)
    customer_reply: str | None = None


class TelemetrySummary(BaseModel):
    step_counter: int = 0
    total_tokens: int = 0
    total_cost_usd: float = 0.0
    total_latency_ms: float = 0.0


class AgentState(BaseModel):
    schema_version: int = 1
    ticket_id: str
    customer_message: str
    current_node: Literal["triage", "policy", "fraud", "gatekeeper", "execution", "completed"] = "triage"
    order_snapshot: OrderSnapshot | None = None
    triage: TriageResult | None = None
    policy: PolicyEvaluation | None = None
    fraud: FraudEvaluation | None = None
    gatekeeper: GatekeeperDecision | None = None
    hitl: HitlRecord = Field(default_factory=HitlRecord)
    execution: ExecutionRecord = Field(default_factory=ExecutionRecord)
    telemetry: TelemetrySummary = Field(default_factory=TelemetrySummary)
