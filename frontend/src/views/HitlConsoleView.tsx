import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronRight,
  Clock3,
  Inbox,
  Loader2,
  RotateCw,
  ShieldAlert,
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

const PANEL = 'rounded-lg border border-line bg-panel';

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
      <dt className="text-[11px] font-medium text-ink-500">{label}</dt>
      <dd
        className={`mt-0.5 break-words text-sm text-ink-800 ${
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
      className={`${PANEL} overflow-hidden`}
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-ink-50/70 px-4 py-3">
        <div>
          <h2
            id="hitl-order-heading"
            className="text-sm font-semibold text-ink-900"
          >
            Frozen order snapshot
          </h2>
          <p className="mt-0.5 text-[11px] text-ink-500">
            Captured when the ticket paused. Never re-read during review.
          </p>
        </div>
        <span className="rounded border border-line bg-panel px-2 py-0.5 font-mono text-[11px] font-medium text-ink-700">
          {order.order_id}
        </span>
      </header>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3.5 p-4 sm:grid-cols-3">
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
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] font-medium tracking-[0.18em] text-brand-700 uppercase">
            View 02 · Human oversight
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-[-0.02em] text-ink-900 sm:text-3xl">
            HITL approval console
          </h1>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-ink-500">
            Review paused tickets against the frozen order snapshot,
            deterministic fraud signals, and retrieved SOP citations before
            execution.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-md border border-line bg-panel px-3 py-2">
          <Clock3 className="h-4 w-4 text-ink-500" aria-hidden="true" />
          <span className="text-xs font-medium text-ink-600">
            Oldest escalations first
          </span>
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`mb-4 flex items-start justify-between gap-3 rounded-lg border px-4 py-3 ${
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
              <p className="mt-0.5 text-xs leading-5 opacity-90">
                {notice.decision === 'APPROVE'
                  ? 'Execution resumed and the approved order mutation and customer notices were applied.'
                  : 'Execution stopped without mutating the order; the rejection notice was queued.'}
              </p>
            </div>
          </div>
          <StatusBadge status={notice.status} size="sm" />
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        <aside className="xl:col-span-4" aria-label="Escalation queue">
          <section className={PANEL}>
            <header className="flex items-center justify-between gap-2 border-b border-line px-4 py-3">
              <div>
                <h2 className="text-sm font-semibold text-ink-900">
                  Escalation queue
                </h2>
                <p className="mt-0.5 text-xs text-ink-500">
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
                className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-line bg-panel text-ink-600 transition-colors hover:border-line-strong hover:bg-ink-50 disabled:opacity-50"
              >
                <RotateCw
                  className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </header>

            <div className="scrollbar-thin max-h-[calc(100vh-260px)] overflow-y-auto p-3">
              {loading && queue.length === 0 ? (
                <div
                  className="space-y-2"
                  role="status"
                  aria-label="Loading escalation queue"
                >
                  {[0, 1, 2].map((item) => (
                    <div
                      key={item}
                      className="h-24 animate-pulse rounded-md bg-ink-50"
                    />
                  ))}
                </div>
              ) : error ? (
                <div
                  role="alert"
                  className="rounded-md border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
                >
                  <p>{error}</p>
                  <button
                    type="button"
                    onClick={() => void loadQueue()}
                    className="mt-2 text-xs font-medium underline underline-offset-2"
                  >
                    Try again
                  </button>
                </div>
              ) : queue.length === 0 ? (
                <div className="flex flex-col items-center px-4 py-8 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full border border-line bg-ink-50 text-ink-500">
                    <Inbox className="h-5 w-5" aria-hidden="true" />
                  </span>
                  <p className="mt-3 text-sm font-semibold text-ink-800">
                    Queue clear
                  </p>
                  <p className="mt-1 text-xs leading-5 text-ink-500">
                    No tickets are waiting for approval. High-value refunds,
                    borderline policy results, and high fraud scores pause here
                    for operator review.
                  </p>
                  {onOpenTrace && (
                    <button
                      type="button"
                      onClick={onOpenTrace}
                      className="mt-4 inline-flex items-center gap-1.5 rounded-md border border-line bg-panel px-3 py-1.5 text-xs font-medium text-ink-700 transition-colors hover:border-brand-200 hover:bg-brand-50 hover:text-brand-800"
                    >
                      Run a scenario
                      <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              ) : (
                <ul className="space-y-2">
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
                          className={`w-full rounded-md border p-3 text-left transition-colors ${
                            selected
                              ? 'border-brand-500 bg-brand-50/70 ring-1 ring-brand-500/20'
                              : 'border-line bg-panel hover:border-line-strong hover:bg-ink-50'
                          }`}
                        >
                          <span className="flex items-start justify-between gap-2">
                            <span className="min-w-0">
                              <span className="block truncate font-mono text-[11px] font-semibold text-ink-700">
                                {item.ticket_id}
                              </span>
                              <span className="mt-0.5 block truncate text-xs font-medium text-ink-900">
                                {orderSnapshot?.customer_name ?? 'Customer'} ·{' '}
                                {item.order_id ??
                                  orderSnapshot?.order_id ??
                                  'No order'}
                              </span>
                            </span>
                            <span className="shrink-0 font-mono text-xs font-semibold text-ink-900">
                              {formatBdt(amount)}
                            </span>
                          </span>
                          <span className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span
                              className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[10px] font-medium ${fraudScoreClass(
                                score,
                              )}`}
                            >
                              Fraud {score ?? '—'}
                            </span>
                            <span className="inline-flex items-center rounded border border-line bg-panel px-1.5 py-0.5 font-mono text-[10px] text-ink-600">
                              {reasonCount}{' '}
                              {reasonCount === 1 ? 'trigger' : 'triggers'}
                            </span>
                            <span className="ml-auto inline-flex items-center gap-1 text-[10px] text-ink-500">
                              <Clock3 className="h-3 w-3" aria-hidden="true" />
                              {formatDateTime(item.created_at)}
                            </span>
                          </span>
                          {proposal && (
                            <span className="mt-2 block text-[11px] leading-4 text-ink-600">
                              Proposed:{' '}
                              <span className="font-medium text-ink-800">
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
              <div className="h-7 w-48 animate-pulse rounded bg-ink-100" />
              <div className="mt-3 h-4 w-72 animate-pulse rounded bg-ink-50" />
              <div className="mt-6 h-24 animate-pulse rounded-md bg-ink-50" />
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {[0, 1, 2].map((item) => (
                  <div
                    key={item}
                    className="h-20 animate-pulse rounded-md bg-ink-50"
                  />
                ))}
              </div>
            </div>
          ) : detailError ? (
            <div
              role="alert"
              className="rounded-lg border border-danger-200 bg-danger-50 p-5 text-sm text-danger-700"
            >
              <p className="font-semibold">Could not load ticket details</p>
              <p className="mt-1">{detailError}</p>
              {selectedId && (
                <button
                  type="button"
                  onClick={() => setSelectedId(selectedId)}
                  className="mt-3 rounded-md border border-danger-200 bg-panel px-3 py-1.5 text-xs font-medium"
                >
                  Retry
                </button>
              )}
            </div>
          ) : !selectedItem || !activeDetail || !agentState ? (
            <div className={`${PANEL} p-8`}>
              <div className="mx-auto flex max-w-lg flex-col items-center text-center">
                <span className="flex h-14 w-14 items-center justify-center rounded-lg border border-line bg-ink-50 text-brand-700">
                  <ShieldAlert className="h-6 w-6" aria-hidden="true" />
                </span>
                <h2 className="mt-4 text-lg font-semibold text-ink-900">
                  {queue.length === 0
                    ? 'Nothing needs approval'
                    : 'Select an escalation'}
                </h2>
                <p className="mt-1.5 text-sm leading-6 text-ink-500">
                  {queue.length === 0
                    ? 'When a ticket pauses for human approval, its frozen order snapshot, fraud signals, and policy citations will appear here.'
                    : 'Choose a paused ticket from the queue to inspect the decision context and record a human ruling.'}
                </p>
                {queue.length === 0 && onOpenTrace && (
                  <button
                    type="button"
                    onClick={onOpenTrace}
                    className="mt-5 inline-flex items-center gap-2 rounded-md bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
                  >
                    Open Support Trace
                    <ChevronRight className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <article className={PANEL}>
                <header className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-mono text-base font-semibold text-ink-900">
                        {activeDetail.ticket_id}
                      </h2>
                      <StatusBadge status={activeDetail.status} size="sm" />
                    </div>
                    <p className="mt-1 text-xs leading-5 text-ink-500">
                      Order{' '}
                      <span className="font-mono font-medium text-ink-700">
                        {order?.order_id ?? activeDetail.order_id ?? '—'}
                      </span>{' '}
                      · Created {formatDateTime(activeDetail.created_at)} ·
                      Updated {formatDateTime(activeDetail.updated_at)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 rounded-md border border-warn-200 bg-warn-50 px-3 py-1.5 text-xs font-medium text-warn-700">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Paused before execution
                  </div>
                </header>

                <div className="border-b border-warn-200 bg-warn-50 px-5 py-4">
                  <h3 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-warn-800 uppercase">
                    <AlertTriangle
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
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
                            className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-warn-700"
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
                    <p className="mt-3 border-t border-warn-200 pt-2.5 font-mono text-xs text-warn-800">
                      Proposed action:{' '}
                      {actionLabel(gatekeeper.proposed_action)} · Amount:{' '}
                      {formatBdt(gatekeeper.proposed_amount_bdt)}
                    </p>
                  )}
                </div>

                <div className="grid gap-4 p-5 lg:grid-cols-12">
                  <section
                    aria-labelledby="hitl-request-heading"
                    className="lg:col-span-7"
                  >
                    <h3
                      id="hitl-request-heading"
                      className="text-sm font-semibold text-ink-900"
                    >
                      Customer request
                    </h3>
                    <blockquote className="mt-2 rounded-md border border-line bg-ink-50 px-4 py-3 text-sm leading-6 text-ink-700">
                      “{activeDetail.customer_message}”
                    </blockquote>
                    <dl className="mt-3 grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <dt className="text-[11px] font-medium text-ink-500">
                          Triage intent
                        </dt>
                        <dd className="mt-0.5 font-mono text-xs font-medium text-ink-800">
                          {triage?.intent ?? '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-[11px] font-medium text-ink-500">
                          Extracted order
                        </dt>
                        <dd className="mt-0.5 font-mono text-xs font-medium text-ink-800">
                          {triage?.extracted_order_id ?? '—'}
                        </dd>
                      </div>
                      <div className="col-span-2">
                        <dt className="text-[11px] font-medium text-ink-500">
                          Triage summary
                        </dt>
                        <dd className="mt-0.5 text-sm leading-5 text-ink-700">
                          {triage?.issue_summary ?? 'Not captured'}
                        </dd>
                      </div>
                    </dl>
                    {triage?.injection_detected && (
                      <p className="mt-3 flex items-start gap-2 rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-xs leading-5 text-danger-700">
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
                      className="text-sm font-semibold text-ink-900"
                    >
                      Gatekeeper proposal
                    </h3>
                    <div className="mt-2 rounded-md border border-brand-200 bg-brand-50/60 p-4">
                      <p className="font-mono text-[11px] font-medium tracking-wide text-brand-700 uppercase">
                        Proposed action
                      </p>
                      <p className="mt-1 text-lg font-semibold text-ink-900">
                        {actionLabel(gatekeeper?.proposed_action)}
                      </p>
                      <p className="mt-3 font-mono text-2xl font-semibold tracking-tight text-brand-800">
                        {formatBdt(gatekeeper?.proposed_amount_bdt)}
                      </p>
                      <dl className="mt-4 space-y-2 border-t border-brand-200/70 pt-3 text-xs">
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-ink-600">Gatekeeper route</dt>
                          <dd className="font-mono font-medium text-ink-800">
                            {actionLabel(gatekeeper?.decision)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-ink-600">Policy eligible</dt>
                          <dd className="font-medium text-ink-800">
                            {policy
                              ? policy.policy_eligible
                                ? 'Yes'
                                : 'No'
                              : '—'}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <dt className="text-ink-600">Borderline</dt>
                          <dd className="font-medium text-ink-800">
                            {policy ? (policy.borderline ? 'Yes' : 'No') : '—'}
                          </dd>
                        </div>
                      </dl>
                    </div>
                    {policy?.deterministic_override_reason && (
                      <p className="mt-2 text-xs leading-5 text-ink-500">
                        Deterministic override:{' '}
                        {policy.deterministic_override_reason}
                      </p>
                    )}
                  </section>
                </div>
              </article>

              {order && <OrderSnapshotPanel order={order} />}

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <section
                  aria-labelledby="hitl-fraud-heading"
                  className={`${PANEL} p-4 lg:col-span-5`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <h2
                      id="hitl-fraud-heading"
                      className="text-sm font-semibold text-ink-900"
                    >
                      Fraud signal breakdown
                    </h2>
                    <ShieldAlert
                      className="h-4 w-4 text-ink-400"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1 text-xs leading-5 text-ink-500">
                    Deterministic score; the LLM narrative cannot change it.
                  </p>
                  <div className="mt-4">
                    <FraudGauge fraud={fraud} />
                  </div>
                </section>

                <section
                  aria-labelledby="hitl-policy-heading"
                  className={`${PANEL} p-4 lg:col-span-7`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2
                      id="hitl-policy-heading"
                      className="text-sm font-semibold text-ink-900"
                    >
                      Policy evaluation & citations
                    </h2>
                    {policy && (
                      <span className="rounded border border-line bg-ink-50 px-2 py-0.5 font-mono text-[10px] font-medium text-ink-600">
                        Recommended: {actionLabel(policy.recommended_action)}
                      </span>
                    )}
                  </div>
                  {policy?.reasoning && (
                    <p className="mt-2 text-xs leading-5 text-ink-600">
                      {policy.reasoning}
                    </p>
                  )}
                  {citations.length > 0 ? (
                    <div className="mt-3 space-y-2.5">
                      {citations.map((citation) => (
                        <CitationCard
                          key={`${citation.policy_code}-${citation.rrf_score}`}
                          citation={citation}
                        />
                      ))}
                    </div>
                  ) : (
                    <p className="mt-3 rounded-md border border-dashed border-line px-3 py-6 text-center text-xs text-ink-500">
                      No policy citations were attached to this ticket.
                    </p>
                  )}
                </section>
              </div>

              <section
                aria-labelledby="hitl-review-heading"
                className="rounded-lg border border-brand-200 bg-brand-50/45 p-4 sm:p-5"
              >
                <h2
                  id="hitl-review-heading"
                  className="text-sm font-semibold text-ink-900"
                >
                  Reviewer decision
                </h2>
                <p className="mt-1 text-xs leading-5 text-ink-600">
                  Approving executes the proposed action on the order and
                  queues customer notices. Rejecting leaves the order untouched
                  and queues a policy-grounded rejection notice.
                </p>
                <div className="mt-3">
                  <label
                    htmlFor="hitl-reviewer-note"
                    className="text-xs font-medium text-ink-700"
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
                    className="mt-1.5 w-full resize-y rounded-md border border-line bg-panel px-3 py-2 text-sm leading-6 text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20 disabled:bg-ink-50"
                  />
                </div>
                {decisionError && (
                  <p
                    role="alert"
                    className="mt-3 rounded-md border border-danger-200 bg-danger-50 px-3 py-2 text-xs leading-5 text-danger-700"
                  >
                    {decisionError}
                  </p>
                )}
                <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end">
                  <button
                    type="button"
                    onClick={() => void handleDecision('REJECT')}
                    disabled={isDeciding}
                    className="inline-flex items-center justify-center gap-2 rounded-md border border-danger-200 bg-panel px-4 py-2.5 text-sm font-semibold text-danger-700 transition-colors hover:bg-danger-50 disabled:opacity-60"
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
                    className="inline-flex items-center justify-center gap-2 rounded-md bg-brand-700 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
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
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
