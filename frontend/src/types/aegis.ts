export type TicketStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'NEEDS_INFO'
  | 'REJECTED'
  | 'RESOLVED_AUTO'
  | 'PAUSED_FOR_APPROVAL'
  | 'RESUMING'
  | 'APPROVED_BY_HUMAN'
  | 'FAILED'

export type OrderTier = 'Standard' | 'Gold' | 'Platinum'

export type OrderCategory = 'Electronics' | 'Fashion' | 'Groceries' | 'Home'

export type PaymentMethod = 'bKash' | 'Nagad' | 'Card' | 'COD'

export type PolicyAction =
  | 'issue_refund'
  | 'approve_replacement'
  | 'reschedule_delivery'
  | 'reject_request'
  | 'needs_info'

export interface OrderSnapshot {
  order_id: string
  customer_id: string
  customer_name: string
  customer_email: string
  customer_phone: string
  customer_tier: OrderTier
  account_age_days: number
  historical_return_rate: number
  product_name: string
  category: OrderCategory
  amount_bdt: number
  payment_method: PaymentMethod
  order_date: string
  delivery_date: string | null
  hours_since_delivery: number | null
  order_status: string
}

export interface TriageResult {
  intent: 'refund' | 'replacement' | 'reschedule' | 'other'
  extracted_order_id: string | null
  issue_summary: string
  injection_detected: boolean
  injection_reason: string | null
}

export interface PolicyCitation {
  policy_code: string
  category: string
  title: string
  window_hours: number | null
  rrf_score: number
  dense_rank: number | null
  sparse_rank: number | null
  excerpt: string
}

export interface PolicyEvaluation {
  policy_eligible: boolean
  borderline: boolean
  claimed_condition: string
  matched_policy_codes: string[]
  citations: PolicyCitation[]
  recommended_action: PolicyAction
  reasoning: string
  deterministic_override_reason: string | null
}

export interface FraudEvaluation {
  fraud_risk_score: number
  risk_tier: 'LOW' | 'MEDIUM' | 'HIGH'
  signals: string[]
  narrative: string
}

export interface GatekeeperDecision {
  decision: 'AUTO_EXECUTE' | 'AUTO_REJECT' | 'PAUSE_FOR_HITL' | 'NEEDS_INFO'
  triggered_reasons: string[]
  proposed_action: PolicyAction
  proposed_amount_bdt: number
}

export interface HitlRecord {
  decision: 'APPROVE' | 'REJECT' | null
  reviewer_note: string | null
  decided_at: string | null
}

export interface ExecutionRecord {
  executed_action: string | null
  db_mutation_applied: boolean
  new_order_status: string | null
  notification_ids: string[]
  customer_reply: string | null
}

export interface TelemetrySummary {
  step_counter: number
  total_tokens: number
  total_cost_usd: number
  total_latency_ms: number
}

export interface AgentState {
  schema_version: number
  ticket_id: string
  customer_message: string
  current_node: 'triage' | 'policy' | 'fraud' | 'gatekeeper' | 'execution' | 'completed'
  order_snapshot: OrderSnapshot | null
  triage: TriageResult | null
  policy: PolicyEvaluation | null
  fraud: FraudEvaluation | null
  gatekeeper: GatekeeperDecision | null
  hitl: HitlRecord
  execution: ExecutionRecord
  telemetry: TelemetrySummary
}

export interface AuditLog {
  log_id: number
  ticket_id: string
  step_number: number
  agent_name: string
  tool_used: string
  input_payload: unknown
  output_summary: unknown
  latency_ms: number
  tokens_used: number
  cost_usd: number
  created_at: string
}

export interface OutboxNotification {
  notif_id: string
  ticket_id: string
  channel: string
  recipient: string
  subject: string
  body: string
  sent_at: string
}

export interface TicketSummary {
  ticket_id: string
  order_id: string | null
  customer_message: string
  agent_state: AgentState
  fraud_score: number | null
  status: TicketStatus
  resolution_summary: string | null
  created_at: string
  updated_at: string
}

export type HitlQueueItem = TicketSummary

export interface TicketDetail extends TicketSummary {
  audit_logs: AuditLog[]
  outbox_notifications: OutboxNotification[]
}

export interface OrderRecord {
  order_id: string
  customer_id: string
  product_name: string
  category: OrderCategory
  amount_bdt: number
  payment_method: PaymentMethod
  order_date: string
  delivery_date: string | null
  status: string
}

export interface InspectorSnapshot {
  orders: OrderRecord[]
  tickets_and_states: TicketSummary[]
  audit_logs: AuditLog[]
  outbox_notifications: OutboxNotification[]
}

export interface ScenarioPreset {
  id: string
  title: string
  description: string
  order_id: string
  customer_message: string
}

export interface HealthStatus {
  status: 'ok' | 'degraded'
  db: string
  qdrant: string
  bm25: string
  rag_chunks: number
}

export interface CreateTicketPayload {
  order_id?: string | null
  customer_message: string
}

export interface CreateTicketResponse {
  ticket_id: string
  status: TicketStatus
}

export interface DecisionPayload {
  decision: 'APPROVE' | 'REJECT'
  reviewer_note?: string | null
}

export interface StepStartedData {
  step: number
  agent: string
}

export interface StepCompletedData {
  step: number
  agent: string
  tool_used?: string
  input?: unknown
  latency_ms: number
  tokens_used: number
  cost_usd: number
  output: unknown
}

export interface RagCitationsData {
  citations: PolicyCitation[]
}

export interface TicketPausedData {
  status: TicketStatus
  resolution_summary?: string | null
  triggered_reasons: string[]
  proposed_action: PolicyAction | null
  proposed_amount_bdt: number | null
}

export interface TicketCompletedData {
  status: TicketStatus
  resolution_summary: string | null
  customer_reply?: string | null
}

export interface ErrorEventData {
  step: number
  agent: string
  message: string
  error_type: string
}

export type TicketStreamEvent =
  | { type: 'step_started'; ticket_id: string; data: StepStartedData }
  | { type: 'step_completed'; ticket_id: string; data: StepCompletedData }
  | { type: 'rag_citations'; ticket_id: string; data: RagCitationsData }
  | { type: 'fraud_scored'; ticket_id: string; data: FraudEvaluation }
  | { type: 'gate_decision'; ticket_id: string; data: GatekeeperDecision }
  | { type: 'ticket_paused'; ticket_id: string; data: TicketPausedData }
  | { type: 'ticket_completed'; ticket_id: string; data: TicketCompletedData }
  | { type: 'error'; ticket_id: string; data: ErrorEventData }
