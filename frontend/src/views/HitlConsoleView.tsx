import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock3,
  Loader2,
  RotateCw,
  X,
} from 'lucide-react';
import { api, getErrorMessage } from '../api/client';
import { CitationCard } from '../components/CitationCard';
import { FraudGauge } from '../components/FraudGauge';
import { StatusBadge } from '../components/StatusBadge';
import {
  actionLabel,
  formatBdt,
  formatDateTime,
  formatPercent,
} from '../lib/format';
import type { HitlQueueItem, OrderSnapshot, TicketDetail } from '../types/aegis';

const PANEL = 'rounded-sm border border-line bg-panel';

interface HitlConsoleViewProps {
  refreshSignal?: number;
  onQueueChange?: (count: number) => void;
  onDecision?: () => void;
  onOpenTrace?: () => void;
}

interface DecisionNotice {
  ticketId: string;
  decision: 'APPROVE' | 'REJECT';
  status: TicketDetail['status'];
}

function fraudScoreOf(item: HitlQueueItem): number | null {
  return item.fraud_score ?? item.agent_state?.fraud?.fraud_risk_score ?? null;
}

function fraudScoreClass(score: number | null): string {
  if (score === null) return 'border-ink-200 bg-ink-50 text-ink-600';
  if (score >= 60) return 'border-danger-200 bg-danger-50 text-danger-700';
  if (score >= 30) return 'border-warn-200 bg-warn-50 text-warn-700';
  return 'border-ok-200 bg-ok-50 text-ok-700';
}

function SnapshotField({
  label,
  value,
  mono = false,
  wide = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={wide ? 'min-w-0 sm:col-span-2' : 'min-w-0'}>
      <dt className="text-xs font-medium text-ink-500">{label}</dt>
      <dd
        className={`mt-1 break-words text-sm text-ink-800 ${
          mono ? 'font-mono text-xs' : ''
        }`}
      >
        {value}
      </dd>
    </div>
  );
}

function OrderSnapshotPanel({ order }: { order: OrderSnapshot }) {
  return (
    <section
      aria-labelledby="hitl-order-heading"
      className="border-t border-line px-5 py-5"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3
            id="hitl-order-heading"
            className="font-display text-xl leading-none font-semibold text-ink-900"
          >
            Frozen order snapshot
          </h3>
          <p className="mt-1.5 text-sm text-ink-500">
            Captured when the ticket paused. Never re-read during review.
          </p>
        </div>
        <span className="rounded-sm bg-ink-50 px-2 py-1 font-mono text-xs font-semibold text-ink-700">
          {order.order_id}
        </span>
      </header>
      <dl className="mt-4 grid grid-cols-2 gap-x-5 gap-y-4 sm:grid-cols-3">
        <SnapshotField label="Customer" value={order.customer_name} />
        <SnapshotField
          label="Customer ID"
          value={order.customer_id}
          mono
        />
        <SnapshotField label="Tier" value={order.customer_tier} />
        <SnapshotField
          label="Account age"
          value={`${order.account_age_days} days`}
          mono
        />
        <SnapshotField
          label="Historical return rate"
          value={formatPercent(order.historical_return_rate)}
          mono
        />
        <SnapshotField
          label="Order status"
          value={actionLabel(order.order_status)}
          mono
        />
        <SnapshotField
          label="Email"
          value={order.customer_email}
          mono
          wide
        />
        <SnapshotField
          label="Phone"
          value={order.customer_phone}
          mono
        />
        <SnapshotField
          label="Product"
          value={order.product_name}
          wide
        />
        <SnapshotField label="Category" value={order.category} />
        <SnapshotField
          label="Amount"
          value={formatBdt(order.amount_bdt)}
          mono
        />
        <SnapshotField
          label="Payment method"
          value={order.payment_method}
        />
        <SnapshotField
          label="Order date"
          value={formatDateTime(order.order_date)}
          mono
        />
        <SnapshotField
          label="Delivery date"
          value={formatDateTime(order.delivery_date)}
          mono
        />
        <SnapshotField
          label="Hours since delivery"
          value={
            order.hours_since_delivery === null
              ? '—'
              : `${order.hours_since_delivery.toFixed(1)} h`
          }
          mono
        />
      </dl>
    </section>
  );
}

export function HitlConsoleView({
  refreshSignal = 0,
  onQueueChange,
  onDecision,
  onOpenTrace,
}: HitlConsoleViewProps) {
  const [queue, setQueue] = useState<HitlQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [deciding, setDeciding] = useState<'APPROVE' | 'REJECT' | null>(null);
  const [decisionError, setDecisionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<DecisionNotice | null>(null);

  const loadQueue = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!silent) {
        setLoading(true);
        setError(null);
      }
      try {
        const items = await api.getHitlQueue();
        setQueue(items);
        onQueueChange?.(items.length);
        setSelectedId((current) => {
          if (current && items.some((item) => item.ticket_id === current)) {
            return current;
          }
          return items[0]?.ticket_id ?? null;
        });
        if (items.length === 0) {
          setDetail(null);
          setDetailError(null);
        }
      } catch (caught) {
        if (!silent) {
          setError(getErrorMessage(caught));
        }
      } finally {
        if (!silent) {
          setLoading(false);
        }
      }
    },
    [onQueueChange],
  );

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, refreshSignal]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadQueue({ silent: true });
      }
    }, 6000);
    return () => window.clearInterval(timer);
  }, [loadQueue]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      setDetailLoading(false);
      setDetailError(null);
      return;
    }
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    api
      .getTicket(selectedId)
      .then((fetched) => {
        if (!active) return;
        setDetail(fetched);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setDetail(null);
        setDetailError(getErrorMessage(caught));
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, refreshSignal]);

  const selectedItem =
    queue.find((item) => item.ticket_id === selectedId) ?? null;
  const activeDetail =
    detail && detail.ticket_id === selectedId ? detail : null;
  const agentState = activeDetail?.agent_state ?? null;
  const order = agentState?.order_snapshot ?? null;
  const policy = agentState?.policy ?? null;
  const fraud = agentState?.fraud ?? null;
  const triage = agentState?.triage ?? null;
  const gatekeeper = agentState?.gatekeeper ?? null;
  const triggeredReasons = gatekeeper?.triggered_reasons ?? [];
  const citations = policy?.citations ?? [];
  const isDeciding = deciding !== null;

  const selectTicket = (ticketId: string) => {
    if (ticketId === selectedId) return;
    setSelectedId(ticketId);
    setNote('');
    setDecisionError(null);
  };

  const handleDecision = async (decision: 'APPROVE' | 'REJECT') => {
    if (!selectedId || isDeciding) return;
    setDeciding(decision);
    setDecisionError(null);
    try {
      const result = await api.decideTicket(selectedId, {
        decision,
        reviewer_note: note.trim() || null,
      });
      setNotice({
        ticketId: selectedId,
        decision,
        status: result.status,
      });
      setNote('');
      const remaining = queue.filter((item) => item.ticket_id !== selectedId);
      setQueue(remaining);
      onQueueChange?.(remaining.length);
      setSelectedId(remaining[0]?.ticket_id ?? null);
      if (remaining.length === 0) {
        setDetail(null);
      }
      onDecision?.();
      void loadQueue({ silent: true });
    } catch (caught) {
      setDecisionError(getErrorMessage(caught));
      void loadQueue({ silent: true });
    } finally {
      setDeciding(null);
    }
  };

  return (
    <section>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink-900 pb-4">
        <div>
          <h1 className="font-display text-[42px] leading-[0.95] font-semibold tracking-tight text-ink-900 sm:text-5xl">
            HITL console
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-600">
            Review paused tickets against the frozen order snapshot,
            deterministic fraud signals, and retrieved SOP citations before
            execution.
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm font-medium text-ink-600">
          <Clock3 className="h-4 w-4 text-ink-400" aria-hidden="true" />
          Oldest escalations first
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`mb-5 flex items-start justify-between gap-3 rounded-sm border px-4 py-3 ${
            notice.decision === 'APPROVE'
              ? 'border-ok-200 bg-ok-50 text-ok-700'
              : 'border-danger-200 bg-danger-50 text-danger-700'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {notice.decision === 'APPROVE' ? (
              <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-semibold">
                Ticket {notice.ticketId}{' '}
                {notice.decision === 'APPROVE' ? 'approved' : 'rejected'}
              </p>
              <p className="mt-0.5 text-sm leading-5">
                {notice.decision === 'APPROVE'
                  ? 'Execution resumed and the approved order mutation and customer notices were applied.'
                  : 'Execution stopped without mutating the order; the rejection notice was queued.'}
              </p>
            </div>
          </div>
          <StatusBadge status={notice.status} size="sm" />
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <aside className="xl:col-span-4" aria-label="Escalation queue">
          <section className={PANEL}>
            <header className="flex items-center justify-between gap-3 border-b-2 border-ink-900 px-4 py-3">
              <div>
                <h2 className="font-display text-2xl leading-none font-semibold text-ink-900">
                  Escalation queue
                </h2>
                <p className="mt-1 text-xs text-ink-500">
                  {queue.length} paused{' '}
                  {queue.length === 1 ? 'ticket' : 'tickets'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void loadQueue()}
                disabled={loading}
                aria-label="Refresh escalation queue"
                title="Refresh escalation queue"
                className="inline-flex h-9 w-9 items-center justify-center rounded-sm border border-line bg-panel text-ink-600 transition-colors hover:border-line-strong hover:bg-ink-50 disabled:opacity-50"
              >
                <RotateCw
                  className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </header>

            <div className="scrollbar-thin max-h-[calc(100vh-260px)] overflow-y-auto">
              {loading && queue.length === 0 ? (
                <div
                  className="space-y-2 p-3"
                  role="status"
                  aria-label="Loading escalation queue"
                >
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      className="h-24 animate-pulse bg-ink-50"
                    />
                  ))}
                </div>
              ) : error ? (
                <div
                  role="alert"
                  className="m-4 rounded-sm border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
                >
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadQueue()}
                    className="mt-2 text-sm font-semibold underline underline-offset-2"
                  >
                    Try again
                  </button>
                </div>
              ) : queue.length === 0 ? (
                <div className="px-4 py-7">
                  <p className="font-display text-xl font-semibold text-ink-900">
                    Queue clear
                  </p>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
                    No tickets are waiting for approval. High-value refunds,
                    borderline policy results, and high fraud scores pause here
                    for operator review.
                  </p>
                  {onOpenTrace && (
                    <button
                      type="button"
                      onClick={onOpenTrace}
                      className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-brand-800 underline decoration-brand-300 underline-offset-4 hover:text-brand-900"
                    >
                      Run a scenario
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {queue.map((item) => {
                    const selected = item.ticket_id === selectedId;
                    const score = fraudScoreOf(item);
                    const orderSnapshot = item.agent_state?.order_snapshot;
                    const proposal = item.agent_state?.gatekeeper;
                    const amount =
                      proposal?.proposed_amount_bdt ??
                      orderSnapshot?.amount_bdt ??
                      null;
                    const reasonCount =
                      proposal?.triggered_reasons.length ?? 0;
                    return (
                      <li key={item.ticket_id}>
                        <button
                          type="button"
                          onClick={() => selectTicket(item.ticket_id)}
                          aria-current={selected ? 'true' : undefined}
                          className={`w-full p-3.5 text-left transition-colors ${
                            selected ? 'bg-brand-900' : 'hover:bg-ink-50'
                          }`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span
                                className={`block truncate font-mono text-xs font-semibold ${
                                  selected ? 'text-marigold-200' : 'text-ink-600'
                                }`}
                              >
                                {item.ticket_id}
                              </span>
                              <span
                                className={`mt-1 block truncate text-sm font-semibold ${
                                  selected ? 'text-white' : 'text-ink-900'
                                }`}
                              >
                                {orderSnapshot?.customer_name ?? 'Customer'} ·{' '}
                                {item.order_id ??
                                  orderSnapshot?.order_id ??
                                  'No order'}
                              </span>
                            </span>
                            <span
                              className={`shrink-0 font-mono text-sm font-semibold ${
                                selected ? 'text-white' : 'text-ink-900'
                              }`}
                            >
                              {formatBdt(amount)}
                            </span>
                          </span>
                          <span className="mt-2.5 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-xs font-medium ${
                                selected
                                  ? 'border-white/30 bg-white/10 text-white'
                                  : fraudScoreClass(score)
                              }`}
                            >
                              Fraud {score ?? '—'}
                            </span>
                            <span
                              className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-mono text-xs ${
                                selected
                                  ? 'border-white/25 text-brand-100'
                                  : 'border-line bg-panel text-ink-600'
                              }`}
                            >
                              {reasonCount}{' '}
                              {reasonCount === 1 ? 'trigger' : 'triggers'}
                            </span>
                            <span
                              className={`ml-auto inline-flex items-center gap-1 text-xs ${
                                selected ? 'text-brand-100' : 'text-ink-500'
                              }`}
                            >
                              <Clock3 className="h-3 w-3" aria-hidden="true" />
                              {formatDateTime(item.created_at)}
                            </span>
                          </span>
                          {proposal && (
                            <span
                              className={`mt-2 block text-xs leading-4 ${
                                selected ? 'text-brand-100' : 'text-ink-600'
                              }`}
                            >
                              Proposed:{' '}
                              <span
                                className={`font-medium ${
                                  selected ? 'text-white' : 'text-ink-800'
                                }`}
                              >
                                {actionLabel(proposal.proposed_action)}
                              </span>
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </aside>

        <div className="min-w-0 xl:col-span-8">
          {detailLoading && !activeDetail ? (
            <div
              className={`${PANEL} p-6`}
              role="status"
              aria-label="Loading ticket details"
            >
              <div className="h-7 w-48 animate-pulse bg-ink-100" />
              <div className="mt-3 h-4 w-72 animate-pulse bg-ink-50" />
              <div className="mt-6 h-24 animate-pulse bg-ink-50" />
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {[0, 1, 2].map((item) => (
                  <div key={item} className="h-20 animate-pulse bg-ink-50" />
                ))}
              </div>
            </div>
          ) : detailError ? (
            <div
              role="alert"
              className="rounded-sm border border-danger-200 bg-danger-50 p-5 text-sm text-danger-700"
            >
              <p className="font-semibold">Could not load ticket details</p>
              <p className="mt-1">{detailError}</p>
              {selectedId && (
                <button
                  type="button"
                  onClick={() => setSelectedId(selectedId)}
                  className="mt-3 rounded-sm border border-danger-200 bg-panel px-3 py-1.5 text-sm font-medium"
                >
                  Retry
                </button>
              )}
            </div>
          ) : !selectedItem || !activeDetail || !agentState ? (
            <div className={`${PANEL} p-7 sm:p-9`}>
              <div className="max-w-lg">
                <h2 className="font-display text-3xl leading-none font-semibold text-ink-900">
                  {queue.length === 0
                    ? 'Nothing needs approval'
                    : 'Select an escalation'}
                </h2>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-600">
                  {queue.length === 0
                    ? 'When a ticket pauses for human approval, its frozen order snapshot, fraud signals, and policy citations will appear here.'
                    : 'Choose a paused ticket from the queue to inspect the decision context and record a human ruling.'}
                </p>
                {queue.length === 0 && onOpenTrace && (
                  <button
                    type="button"
                    onClick={onOpenTrace}
                    className="mt-5 inline-flex items-center gap-2 rounded-sm bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
                  >
                    Open Support Trace
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <article className={`${PANEL} overflow-hidden`}>
              <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h2 className="font-mono text-lg font-semibold text-ink-900">
                      {activeDetail.ticket_id}
                    </h2>
                    <StatusBadge status={activeDetail.status} size="sm" />
                  </div>
                  <p className="mt-1.5 text-xs leading-5 text-ink-500">
                    Order{' '}
                    <span className="font-mono font-medium text-ink-700">
                      {order?.order_id ?? activeDetail.order_id ?? '—'}
                    </span>
                    <span aria-hidden="true" className="mx-2 text-ink-400">/</span>
                    Created {formatDateTime(activeDetail.created_at)}
                    <span aria-hidden="true" className="mx-2 text-ink-400">/</span>
                    Updated {formatDateTime(activeDetail.updated_at)}
                  </p>
                </div>
                <div className="flex items-center gap-2 text-sm font-semibold text-warn-700">
                  <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                  Paused before execution
                </div>
              </header>

              <div className="border-b border-warn-200 bg-warn-50 px-5 py-4">
                <h3 className="flex items-center gap-1.5 text-xs font-semibold text-warn-800">
                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                  Triggered reasons
                </h3>
                {triggeredReasons.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {triggeredReasons.map((reason) => (
                      <li
                        key={reason}
                        className="flex items-start gap-2 text-sm leading-5 text-warn-800"
                      >
                        <span
                          className="mt-2 h-1.5 w-1.5 shrink-0 bg-warn-700"
                          aria-hidden="true"
                        />
                        {reason}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-sm text-warn-800">
                    Gatekeeper paused this ticket for operator review.
                  </p>
                )}
                {gatekeeper && (
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 border-t border-warn-200 pt-2.5 font-mono text-xs text-warn-800">
                    <span>
                      Proposed action: {actionLabel(gatekeeper.proposed_action)}
                    </span>
                    <span>
                      Amount: {formatBdt(gatekeeper.proposed_amount_bdt)}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid gap-6 px-5 py-5 lg:grid-cols-12">
                <section
                  aria-labelledby="hitl-request-heading"
                  className="lg:col-span-7"
                >
                  <h3
                    id="hitl-request-heading"
                    className="font-display text-xl leading-none font-semibold text-ink-900"
                  >
                    Customer request
                  </h3>
                  <blockquote className="mt-3 border-l-2 border-brand-500 pl-4 text-[15px] leading-relaxed text-ink-800">
                    “{activeDetail.customer_message}”
                  </blockquote>
                  <dl className="mt-4 grid grid-cols-2 gap-4">
                    <div>
                      <dt className="text-xs font-medium text-ink-500">
                        Triage intent
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-medium text-ink-800">
                        {triage?.intent ?? '—'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs font-medium text-ink-500">
                        Extracted order
                      </dt>
                      <dd className="mt-1 font-mono text-sm font-medium text-ink-800">
                        {triage?.extracted_order_id ?? '—'}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-xs font-medium text-ink-500">
                        Triage summary
                      </dt>
                      <dd className="mt-1 text-sm leading-5 text-ink-700">
                        {triage?.issue_summary ?? 'Not captured'}
                      </dd>
                    </div>
                  </dl>
                  {triage?.injection_detected && (
                    <p className="mt-4 flex items-start gap-2 rounded-sm border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm leading-5 text-danger-700">
                      <AlertTriangle
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                        aria-hidden="true"
                      />
                      <span>
                        <span className="font-semibold">
                          Prompt injection screened.
                        </span>{' '}
                        {triage.injection_reason ??
                          'Untrusted override instruction detected in the message.'}
                      </span>
                    </p>
                  )}
                </section>

                <section
                  aria-labelledby="hitl-proposal-heading"
                  className="lg:col-span-5"
                >
                  <h3
                    id="hitl-proposal-heading"
                    className="font-display text-xl leading-none font-semibold text-ink-900"
                  >
                    Gatekeeper proposal
                  </h3>
                  <div className="mt-3 rounded-sm bg-brand-900 p-4 text-white">
                    <p className="text-xs font-medium text-brand-200">
                      Proposed action
                    </p>
                    <p className="mt-1 font-display text-[28px] leading-none font-semibold text-white">
                      {actionLabel(gatekeeper?.proposed_action)}
                    </p>
                    <p className="mt-3 font-mono text-xl font-semibold text-marigold-200">
                      {formatBdt(gatekeeper?.proposed_amount_bdt)}
                    </p>
                    <dl className="mt-4 space-y-2 border-t border-white/15 pt-3 text-xs">
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-brand-100">Gatekeeper route</dt>
                        <dd className="font-mono font-medium text-white">
                          {actionLabel(gatekeeper?.decision)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-brand-100">Policy eligible</dt>
                        <dd className="font-medium text-white">
                          {policy
                            ? policy.policy_eligible
                              ? 'Yes'
                              : 'No'
                            : '—'}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-3">
                        <dt className="text-brand-100">Borderline</dt>
                        <dd className="font-medium text-white">
                          {policy ? (policy.borderline ? 'Yes' : 'No') : '—'}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  {policy?.deterministic_override_reason && (
                    <p className="mt-2.5 text-sm leading-5 text-ink-600">
                      Deterministic override:{' '}
                      {policy.deterministic_override_reason}
                    </p>
                  )}
                </section>
              </div>

              {order && <OrderSnapshotPanel order={order} />}

              <div className="grid border-t border-line lg:grid-cols-12">
                <section
                  aria-labelledby="hitl-fraud-heading"
                  className="border-b border-line px-5 py-5 lg:col-span-5 lg:border-r lg:border-b-0"
                >
                  <h3
                    id="hitl-fraud-heading"
                    className="font-display text-xl leading-none font-semibold text-ink-900"
                  >
                    Fraud signal breakdown
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-ink-500">
                    Deterministic score; the LLM narrative cannot change it.
                  </p>
                  <div className="mt-4">
                    <FraudGauge fraud={fraud} />
                  </div>
                </section>

                <section
                  aria-labelledby="hitl-policy-heading"
                  className="px-5 py-5 lg:col-span-7"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3
                      id="hitl-policy-heading"
                      className="font-display text-xl leading-none font-semibold text-ink-900"
                    >
                      Policy evaluation &amp; citations
                    </h3>
                    {policy && (
                      <span className="text-xs text-ink-500">
                        Recommended:{' '}
                        <span className="font-medium text-ink-800">
                          {actionLabel(policy.recommended_action)}
                        </span>
                      </span>
                    )}
                  </div>
                  {policy?.reasoning && (
                    <p className="mt-2 text-sm leading-relaxed text-ink-600">
                      {policy.reasoning}
                    </p>
                  )}
                  {citations.length > 0 ? (
                    <div className="mt-4 divide-y divide-line">
                      {citations.map((citation) => (
                        <div
                          key={`${citation.policy_code}-${citation.rrf_score}`}
                          className="py-4 first:pt-0 last:pb-0"
                        >
                          <CitationCard citation={citation} />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="mt-4 text-sm text-ink-500">
                      No policy citations were attached to this ticket.
                    </p>
                  )}
                </section>
              </div>

              <section
                aria-labelledby="hitl-review-heading"
                className="border-t-2 border-brand-900 bg-brand-50/60 px-5 py-5"
              >
                <h3
                  id="hitl-review-heading"
                  className="font-display text-2xl leading-none font-semibold text-ink-900"
                >
                  Reviewer decision
                </h3>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-600">
                  Approving executes the proposed action on the order and
                  queues customer notices. Rejecting leaves the order untouched
                  and queues a policy-grounded rejection notice.
                </p>
                <div className="mt-4">
                  <label
                    htmlFor="hitl-reviewer-note"
                    className="block text-xs font-semibold text-ink-700"
                  >
                    Reviewer note{' '}
                    <span className="font-normal text-ink-500">(optional)</span>
                  </label>
                  <textarea
                    id="hitl-reviewer-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    rows={3}
                    maxLength={1000}
                    disabled={isDeciding}
                    placeholder="Record the rationale for approving or rejecting this escalation…"
                    className="mt-1.5 w-full resize-y rounded-sm border border-line-strong bg-panel px-3 py-2.5 text-sm leading-6 text-ink-900 placeholder:text-ink-400 focus:border-brand-700 focus:outline-none disabled:bg-ink-50"
                  />
                </div>
                {decisionError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-sm border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm leading-5 text-danger-700"
                  >
                    {decisionError}
                  </p>
                )}
                <div className="mt-4 flex flex-col-reverse gap-2.5 sm:flex-row sm:items-center sm:justify-end">
                  <button
                    type="button"
                    onClick={() => void handleDecision('REJECT')}
                    disabled={isDeciding}
                    className="inline-flex items-center justify-center gap-2 rounded-sm border border-danger-200 bg-panel px-4 py-2.5 text-sm font-semibold text-danger-700 transition-colors hover:bg-danger-50 disabled:opacity-60"
                  >
                    {deciding === 'REJECT' ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <X className="h-4 w-4" aria-hidden="true" />
                    )}
                    {deciding === 'REJECT' ? 'Rejecting…' : 'Reject request'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDecision('APPROVE')}
                    disabled={isDeciding}
                    className="inline-flex items-center justify-center gap-2 rounded-sm bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
                  >
                    {deciding === 'APPROVE' ? (
                      <Loader2
                        className="h-4 w-4 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    )}
                    {deciding === 'APPROVE'
                      ? 'Approving…'
                      : 'Approve & execute'}
                  </button>
                </div>
              </section>
            </article>
          )}
        </div>
      </div>
    </section>
  );
}
