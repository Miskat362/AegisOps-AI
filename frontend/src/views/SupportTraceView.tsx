import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  Loader2,
  PauseCircle,
  Send,
  XCircle,
} from 'lucide-react';
import { api, connectTicketStream, getErrorMessage } from '../api/client';
import {
  AgentPipeline,
  createInitialStages,
  type StageKey,
  type StageState,
} from '../components/AgentPipeline';
import { CitationCard } from '../components/CitationCard';
import { FinOpsBar } from '../components/FinOpsBar';
import { FraudGauge } from '../components/FraudGauge';
import { StatusBadge } from '../components/StatusBadge';
import { formatBdt } from '../lib/format';
import type {
  AgentState,
  FraudEvaluation,
  GatekeeperDecision,
  PolicyCitation,
  ScenarioPreset,
  TelemetrySummary,
  TicketDetail,
  TicketStatus,
  TicketStreamEvent,
} from '../types/aegis';

interface SupportTraceViewProps {
  onOpenHitl?: () => void;
  onTicketUpdate?: () => void;
  refreshSignal?: number;
}

const AGENT_TO_STAGE: Record<string, StageKey> = {
  Supervisor: 'Supervisor',
  Policy: 'Policy',
  Fraud: 'Fraud',
  Gatekeeper: 'Gatekeeper',
  Execution: 'Execution',
};

const ORDER_OPTIONS = [
  'ORD-1001',
  'ORD-1002',
  'ORD-1003',
  'ORD-1004',
  'ORD-1005',
  'ORD-1006',
  'ORD-1007',
  'ORD-1008',
  'ORD-1009',
  'ORD-1010',
];

function stagesFromDetail(detail: TicketDetail): Record<StageKey, StageState> {
  const next = createInitialStages();
  for (const log of detail.audit_logs) {
    const key = AGENT_TO_STAGE[log.agent_name];
    if (!key) {
      continue;
    }
    const failed =
      typeof log.output_summary === 'string' &&
      log.output_summary.startsWith('ERROR:');
    next[key] = {
      status: failed ? 'failed' : 'done',
      stepNumber: log.step_number,
      latencyMs: log.latency_ms,
      tokensUsed: log.tokens_used,
      costUsd: log.cost_usd,
      input: log.input_payload,
      output: log.output_summary,
      toolUsed: log.tool_used,
    };
  }
  return next;
}

function resolutionTitle(status: TicketStatus | null): string {
  switch (status) {
    case 'PAUSED_FOR_APPROVAL':
      return 'Paused for approval';
    case 'RESOLVED_AUTO':
      return 'Auto-resolved';
    case 'APPROVED_BY_HUMAN':
      return 'Approved by human';
    case 'REJECTED':
      return 'Request rejected';
    case 'NEEDS_INFO':
      return 'Order information needed';
    case 'FAILED':
      return 'Execution failed';
    default:
      return 'Resolution';
  }
}

function resolutionTone(status: TicketStatus | null): string {
  if (status === 'PAUSED_FOR_APPROVAL') {
    return 'border-warn-200 bg-warn-50 text-warn-800';
  }
  if (status === 'RESOLVED_AUTO' || status === 'APPROVED_BY_HUMAN') {
    return 'border-ok-200 bg-ok-50 text-ok-700';
  }
  if (status === 'REJECTED' || status === 'FAILED') {
    return 'border-danger-200 bg-danger-50 text-danger-700';
  }
  return 'border-info-200 bg-info-50 text-info-700';
}

export function SupportTraceView({
  onOpenHitl,
  onTicketUpdate,
  refreshSignal = 0,
}: SupportTraceViewProps) {
  const [scenarios, setScenarios] = useState<ScenarioPreset[]>([]);
  const [scenariosLoading, setScenariosLoading] = useState(true);
  const [scenariosError, setScenariosError] = useState<string | null>(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [orderId, setOrderId] = useState('');
  const [message, setMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [ticketId, setTicketId] = useState<string | null>(null);
  const [status, setStatus] = useState<TicketStatus | null>(null);
  const [stages, setStages] = useState<Record<StageKey, StageState>>(
    createInitialStages,
  );
  const [detail, setDetail] = useState<TicketDetail | null>(null);
  const [citations, setCitations] = useState<PolicyCitation[]>([]);
  const [fraud, setFraud] = useState<FraudEvaluation | null>(null);
  const [gatekeeper, setGatekeeper] = useState<GatekeeperDecision | null>(null);
  const [resolutionSummary, setResolutionSummary] = useState<string | null>(null);
  const [streamWarning, setStreamWarning] = useState<string | null>(null);
  const streamCloseRef = useRef<(() => void) | null>(null);
  const unmountedRef = useRef(false);
  const lastRefreshRef = useRef(refreshSignal);

  useEffect(() => {
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      streamCloseRef.current?.();
      streamCloseRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    api
      .getScenarios()
      .then((data) => {
        if (!active) return;
        setScenarios(data);
        setScenariosError(null);
        const first = data[0];
        if (first) {
          setSelectedPresetId((current) => current ?? first.id);
          setOrderId((current) => current || first.order_id);
          setMessage((current) => current || first.customer_message);
        }
      })
      .catch((error: unknown) => {
        if (active) setScenariosError(getErrorMessage(error));
      })
      .finally(() => {
        if (active) setScenariosLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const finalizeTicket = useCallback(
    async (id: string) => {
      try {
        const fetched = await api.getTicket(id);
        if (unmountedRef.current) return;
        setDetail(fetched);
        setStatus(fetched.status);
        setResolutionSummary(fetched.resolution_summary);
        setStages(stagesFromDetail(fetched));
        const state = fetched.agent_state;
        if (state.policy && state.policy.citations.length > 0) {
          setCitations(state.policy.citations);
        }
        if (state.fraud) {
          setFraud(state.fraud);
        }
        if (state.gatekeeper) {
          setGatekeeper(state.gatekeeper);
        }
        onTicketUpdate?.();
      } catch (error: unknown) {
        if (!unmountedRef.current) {
          setStreamWarning(
            `Could not load the final ticket state: ${getErrorMessage(error)}`,
          );
        }
      }
    },
    [onTicketUpdate],
  );

  useEffect(() => {
    if (refreshSignal === lastRefreshRef.current) {
      return;
    }
    lastRefreshRef.current = refreshSignal;
    if (ticketId) {
      void finalizeTicket(ticketId);
    }
  }, [refreshSignal, ticketId, finalizeTicket]);

  const handleStreamEvent = useCallback(
    (event: TicketStreamEvent) => {
      setStreamWarning(null);
      switch (event.type) {
        case 'step_started': {
          const key = AGENT_TO_STAGE[event.data.agent];
          if (!key) return;
          setStatus('RUNNING');
          setStages((prev) => ({
            ...prev,
            [key]: {
              ...prev[key],
              status: 'running',
              stepNumber: event.data.step,
            },
          }));
          return;
        }
        case 'step_completed': {
          const key = AGENT_TO_STAGE[event.data.agent];
          if (!key) return;
          setStages((prev) => ({
            ...prev,
            [key]: {
              status: 'done',
              stepNumber: event.data.step,
              latencyMs: event.data.latency_ms,
              tokensUsed: event.data.tokens_used,
              costUsd: event.data.cost_usd,
              input: event.data.input ?? prev[key].input,
              output: event.data.output,
              toolUsed: event.data.tool_used ?? prev[key].toolUsed,
            },
          }));
          return;
        }
        case 'rag_citations':
          setCitations(event.data.citations);
          return;
        case 'fraud_scored':
          setFraud(event.data);
          return;
        case 'gate_decision':
          setGatekeeper(event.data);
          return;
        case 'error': {
          setStreamWarning(`${event.data.agent}: ${event.data.message}`);
          const key = AGENT_TO_STAGE[event.data.agent];
          if (key) {
            setStages((prev) => ({
              ...prev,
              [key]: { ...prev[key], status: 'failed' },
            }));
          }
          return;
        }
        case 'ticket_paused': {
          setStatus(event.data.status);
          setResolutionSummary(event.data.resolution_summary ?? null);
          void finalizeTicket(event.ticket_id);
          onTicketUpdate?.();
          return;
        }
        case 'ticket_completed': {
          setStatus(event.data.status);
          setResolutionSummary(event.data.resolution_summary);
          void finalizeTicket(event.ticket_id);
          onTicketUpdate?.();
          return;
        }
      }
    },
    [finalizeTicket, onTicketUpdate],
  );

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmedMessage = message.trim();
    if (!trimmedMessage || isSubmitting) return;

    streamCloseRef.current?.();
    streamCloseRef.current = null;
    setSubmitError(null);
    setStreamWarning(null);
    setStatus('PENDING');
    setTicketId(null);
    setDetail(null);
    setStages(createInitialStages());
    setCitations([]);
    setFraud(null);
    setGatekeeper(null);
    setResolutionSummary(null);
    setIsSubmitting(true);

    try {
      const created = await api.createTicket({
        order_id: orderId.trim() || null,
        customer_message: trimmedMessage,
      });
      if (unmountedRef.current) return;
      setTicketId(created.ticket_id);
      setStatus(created.status);
      onTicketUpdate?.();
      streamCloseRef.current = connectTicketStream(created.ticket_id, {
        onEvent: handleStreamEvent,
        onOpen: () => setStreamWarning(null),
        onError: (text) => setStreamWarning(text),
      });
    } catch (error: unknown) {
      if (!unmountedRef.current) {
        setSubmitError(getErrorMessage(error));
        setStatus(null);
      }
    } finally {
      if (!unmountedRef.current) {
        setIsSubmitting(false);
      }
    }
  };

  const applyPreset = (preset: ScenarioPreset) => {
    setSelectedPresetId(preset.id);
    setOrderId(preset.order_id);
    setMessage(preset.customer_message);
    setSubmitError(null);
  };

  const telemetry = useMemo<TelemetrySummary>(() => {
    if (detail?.agent_state?.telemetry) {
      return detail.agent_state.telemetry;
    }
    return Object.values(stages).reduce<TelemetrySummary>(
      (acc, stage) => ({
        step_counter:
          acc.step_counter + (stage.status === 'done' || stage.status === 'failed' ? 1 : 0),
        total_tokens: acc.total_tokens + (stage.tokensUsed ?? 0),
        total_cost_usd: acc.total_cost_usd + (stage.costUsd ?? 0),
        total_latency_ms: acc.total_latency_ms + (stage.latencyMs ?? 0),
      }),
      {
        step_counter: 0,
        total_tokens: 0,
        total_cost_usd: 0,
        total_latency_ms: 0,
      },
    );
  }, [detail, stages]);

  const selectedPreset = scenarios.find(
    (preset) => preset.id === selectedPresetId,
  );
  const orderSnapshot: AgentState['order_snapshot'] | null =
    detail?.agent_state.order_snapshot ?? null;
  const execution = detail?.agent_state.execution ?? null;
  const notifications = detail?.outbox_notifications ?? [];
  const isSettled =
    status !== null &&
    status !== 'PENDING' &&
    status !== 'RUNNING' &&
    status !== 'RESUMING';
  const pausedReasons =
    status === 'PAUSED_FOR_APPROVAL'
      ? gatekeeper?.triggered_reasons ?? []
      : [];

  return (
    <section>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink-900 pb-4">
        <div>
          <h1 className="font-display text-[42px] leading-[0.95] font-semibold tracking-tight text-ink-900 sm:text-5xl">
            Support trace
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-600">
            Submit a customer request and follow each policy, fraud, and
            guardrail decision live.
          </p>
        </div>
      </div>

      <div className="grid gap-x-8 gap-y-7 xl:grid-cols-12">
        <div className="space-y-7 xl:col-span-4">
          <section aria-labelledby="scenario-heading">
            <div className="mb-2.5 flex items-baseline justify-between gap-3">
              <h2
                id="scenario-heading"
                className="font-display text-2xl leading-none font-semibold text-ink-900"
              >
                Scenario presets
              </h2>
              {!scenariosLoading && !scenariosError && (
                <span className="text-xs text-ink-500">
                  {scenarios.length} seeded orders
                </span>
              )}
            </div>

            {scenariosLoading ? (
              <div
                role="status"
                aria-busy="true"
                aria-label="Loading scenario presets"
                className="space-y-2 border border-line bg-panel p-3"
              >
                {Array.from({ length: 6 }).map((_, index) => (
                  <div
                    key={index}
                    className="h-9 animate-pulse bg-ink-50"
                  />
                ))}
              </div>
            ) : scenariosError ? (
              <div
                role="alert"
                className="rounded-sm border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700"
              >
                {scenariosError}
              </div>
            ) : (
              <div className="border border-line bg-panel">
                <div className="divide-y divide-line">
                  {scenarios.map((preset) => {
                    const selected = selectedPresetId === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyPreset(preset)}
                        aria-pressed={selected}
                        className={`flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors ${
                          selected
                            ? 'bg-brand-900'
                            : 'hover:bg-ink-50'
                        }`}
                      >
                        <span
                          className={`w-[72px] shrink-0 font-mono text-xs font-medium ${
                            selected ? 'text-marigold-200' : 'text-ink-500'
                          }`}
                        >
                          {preset.order_id}
                        </span>
                        <span
                          className={`min-w-0 flex-1 text-sm leading-snug font-semibold ${
                            selected ? 'text-white' : 'text-ink-800'
                          }`}
                        >
                          {preset.title}
                        </span>
                        {selected && (
                          <Check
                            className="h-4 w-4 shrink-0 text-marigold-200"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                {selectedPreset && (
                  <p className="border-t border-line px-3.5 py-3 text-sm leading-relaxed text-ink-600">
                    {selectedPreset.description}
                  </p>
                )}
              </div>
            )}
          </section>

          <form
            onSubmit={(event) => void handleSubmit(event)}
            aria-label="Submit support ticket"
            className="border-t-2 border-ink-900 pt-4"
          >
            <h2 className="font-display text-2xl leading-none font-semibold text-ink-900">
              New support request
            </h2>
            <div className="mt-4">
              <label
                htmlFor="ticket-order-id"
                className="block text-xs font-semibold text-ink-700"
              >
                Order ID
              </label>
              <input
                id="ticket-order-id"
                type="text"
                list="order-id-options"
                value={orderId}
                onChange={(event) => {
                  setOrderId(event.target.value);
                  setSelectedPresetId(null);
                }}
                placeholder="ORD-1001"
                autoComplete="off"
                className="mt-1.5 w-full rounded-sm border border-line-strong bg-panel px-3 py-2.5 font-mono text-sm text-ink-900 placeholder:text-ink-400 focus:border-brand-700 focus:outline-none"
              />
              <datalist id="order-id-options">
                {ORDER_OPTIONS.map((option) => (
                  <option key={option} value={option} />
                ))}
              </datalist>
              <p className="mt-1.5 text-xs text-ink-500">
                Leave blank to test the missing-order path.
              </p>
            </div>

            <div className="mt-4">
              <label
                htmlFor="ticket-message"
                className="block text-xs font-semibold text-ink-700"
              >
                Customer message
              </label>
              <textarea
                id="ticket-message"
                value={message}
                onChange={(event) => {
                  setMessage(event.target.value);
                  setSelectedPresetId(null);
                }}
                rows={5}
                required
                placeholder="Describe the issue and mention the order ID."
                className="mt-1.5 w-full resize-y rounded-sm border border-line-strong bg-panel px-3 py-2.5 text-sm leading-relaxed text-ink-900 placeholder:text-ink-400 focus:border-brand-700 focus:outline-none"
              />
            </div>

            {submitError && (
              <div
                role="alert"
                className="mt-3 rounded-sm border border-danger-200 bg-danger-50 px-3 py-2.5 text-sm leading-relaxed text-danger-700"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting || !message.trim()}
              className="mt-4 inline-flex w-full items-center justify-between gap-2 rounded-sm bg-brand-900 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-800 disabled:opacity-60"
            >
              <span>{isSubmitting ? 'Starting trace…' : 'Run resolution trace'}</span>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Send className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </form>
        </div>

        <div className="space-y-5 xl:col-span-8">
          <section className="border border-line bg-panel">
            <header className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-ink-900 px-4 py-3 sm:px-5">
              <div>
                <h2 className="font-display text-2xl leading-none font-semibold text-ink-900">
                  Decision pipeline
                </h2>
                <p className="mt-1 font-mono text-xs text-ink-500">
                  {ticketId ? ticketId : 'No active ticket'}
                </p>
              </div>
              {status && <StatusBadge status={status} />}
            </header>
            <AgentPipeline
              key={ticketId ?? 'idle'}
              stages={stages}
              status={ticketId ? status : null}
            />
          </section>

          <FinOpsBar telemetry={telemetry} />

          {streamWarning && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-sm border border-warn-200 bg-warn-50 px-4 py-3 text-sm text-warn-700"
            >
              <AlertTriangle
                className="mt-0.5 h-4 w-4 shrink-0"
                aria-hidden="true"
              />
              <span>{streamWarning}</span>
            </div>
          )}

          {isSettled && status && (
            <section
              className={`rounded-sm border ${resolutionTone(status)}`}
              aria-labelledby="resolution-heading"
            >
              <div className="flex flex-wrap items-start justify-between gap-4 px-4 py-4 sm:px-5">
                <div className="flex min-w-0 items-start gap-3">
                  {status === 'PAUSED_FOR_APPROVAL' ? (
                    <PauseCircle
                      className="mt-0.5 h-5 w-5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : status === 'RESOLVED_AUTO' ||
                    status === 'APPROVED_BY_HUMAN' ? (
                    <CheckCircle2
                      className="mt-0.5 h-5 w-5 shrink-0"
                      aria-hidden="true"
                    />
                  ) : (
                    <XCircle
                      className="mt-0.5 h-5 w-5 shrink-0"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0">
                    <h2
                      id="resolution-heading"
                      className="font-display text-[26px] leading-none font-semibold"
                    >
                      {resolutionTitle(status)}
                    </h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed">
                      {resolutionSummary ??
                        (status === 'PAUSED_FOR_APPROVAL'
                          ? 'Waiting for an operations manager to review this ticket.'
                          : 'Ticket settled.')}
                    </p>
                  </div>
                </div>
                {status === 'PAUSED_FOR_APPROVAL' && onOpenHitl && (
                  <button
                    type="button"
                    onClick={onOpenHitl}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border border-warn-200 bg-panel px-3 py-2 text-sm font-semibold text-warn-700 transition-colors hover:bg-warn-50"
                  >
                    Review in HITL console
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              {pausedReasons.length > 0 && (
                <div className="border-t border-current/20 px-4 py-3.5 sm:px-5">
                  <p className="text-xs font-semibold">Triggered reasons</p>
                  <ul className="mt-2 list-disc space-y-1 pl-4 text-sm leading-relaxed">
                    {pausedReasons.map((reason) => (
                      <li key={reason}>{reason}</li>
                    ))}
                  </ul>
                </div>
              )}

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-current/20 px-4 py-4 sm:grid-cols-4 sm:px-5">
                <div>
                  <dt className="text-xs font-medium">Ticket</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold">
                    {detail?.ticket_id ?? ticketId ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium">Order</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold">
                    {orderSnapshot?.order_id ?? detail?.order_id ?? '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium">Order amount</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold">
                    {formatBdt(orderSnapshot?.amount_bdt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-medium">Notifications</dt>
                  <dd className="mt-1 font-mono text-sm font-semibold">
                    {notifications.length}
                    {execution ? (
                      <span className="ml-2 font-sans text-xs font-normal">
                        {execution.db_mutation_applied
                          ? 'order updated'
                          : 'no mutation'}
                      </span>
                    ) : null}
                  </dd>
                </div>
              </dl>

              {execution?.customer_reply && (
                <div className="border-t border-current/20 px-4 py-4 sm:px-5">
                  <p className="text-xs font-semibold">Customer reply</p>
                  <blockquote className="mt-1.5 max-w-3xl text-sm leading-relaxed">
                    {execution.customer_reply}
                  </blockquote>
                </div>
              )}
            </section>
          )}

          <div className="grid gap-x-8 gap-y-7 lg:grid-cols-12">
            <section
              aria-labelledby="citations-heading"
              className="border-t-2 border-ink-900 pt-4 lg:col-span-7"
            >
              <header className="mb-4 flex items-baseline justify-between gap-2">
                <h2
                  id="citations-heading"
                  className="font-display text-2xl leading-none font-semibold text-ink-900"
                >
                  Policy citations
                </h2>
                {citations.length > 0 && (
                  <span className="text-xs text-ink-500">
                    {citations.length} retrieved
                  </span>
                )}
              </header>
              {citations.length > 0 ? (
                <div className="divide-y divide-line">
                  {citations.map((citation) => (
                    <div
                      key={citation.policy_code}
                      className="py-4 first:pt-0 last:pb-0"
                    >
                      <CitationCard citation={citation} />
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-start gap-2.5">
                  <BookOpen
                    className="mt-0.5 h-4 w-4 shrink-0 text-ink-400"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-sm font-semibold text-ink-700">
                      No policy citations yet
                    </p>
                    <p className="mt-1 max-w-md text-sm leading-relaxed text-ink-500">
                      Hybrid RAG returns the top SOP chunks with dense, sparse,
                      and RRF ranks after the Policy stage.
                    </p>
                  </div>
                </div>
              )}
            </section>

            <section
              aria-labelledby="fraud-heading"
              className="border-t-2 border-ink-900 pt-4 lg:col-span-5"
            >
              <header className="mb-4 flex items-baseline justify-between gap-2">
                <h2
                  id="fraud-heading"
                  className="font-display text-2xl leading-none font-semibold text-ink-900"
                >
                  Fraud audit
                </h2>
              </header>
              <FraudGauge fraud={fraud} />
            </section>
          </div>
        </div>
      </div>
    </section>
  );
}
