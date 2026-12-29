import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FileText,
  Inbox,
  Package,
  RotateCcw,
  RotateCw,
} from 'lucide-react';
import { api, getErrorMessage } from '../api/client';
import { StatusBadge } from '../components/StatusBadge';
import {
  actionLabel,
  formatBdt,
  formatDateTime,
  formatJson,
  formatMs,
  formatNumber,
  formatUsd,
} from '../lib/format';
import type {
  AuditLog,
  InspectorSnapshot,
  OrderRecord,
  OutboxNotification,
  TicketSummary,
} from '../types/aegis';

const PANEL = 'rounded-sm border border-line bg-panel';

const TABS = [
  {
    id: 'orders',
    label: 'Orders',
    description:
      'Seeded DeshMart orders with their current fulfilment status.',
    Icon: Package,
  },
  {
    id: 'tickets',
    label: 'Tickets & States',
    description:
      'Persisted ticket records, terminal states, and AgentState snapshots.',
    Icon: FileText,
  },
  {
    id: 'audit',
    label: 'Audit Logs',
    description:
      'Every agent step with latency, token cost, and input/output payloads.',
    Icon: ClipboardList,
  },
  {
    id: 'outbox',
    label: 'Outbox Notifications',
    description: 'Formatted EMAIL and SMS records queued by Execution.',
    Icon: Inbox,
  },
] as const;

type InspectorTab = (typeof TABS)[number]['id'];

interface InspectorViewProps {
  refreshSignal?: number;
  onDataReset?: () => void;
}

function orderStatusClass(status: string): string {
  switch (status) {
    case 'DELIVERED':
      return 'border-ok-200 bg-ok-50 text-ok-700';
    case 'IN_TRANSIT':
      return 'border-info-200 bg-info-50 text-info-700';
    case 'REFUNDED':
    case 'CANCELLED':
      return 'border-danger-200 bg-danger-50 text-danger-700';
    case 'REPLACED':
    case 'RESCHEDULED':
      return 'border-brand-200 bg-brand-50 text-brand-700';
    default:
      return 'border-line bg-panel text-ink-700';
  }
}

function countForTab(
  snapshot: InspectorSnapshot | null,
  tab: InspectorTab,
): number {
  if (!snapshot) return 0;
  switch (tab) {
    case 'orders':
      return snapshot.orders.length;
    case 'tickets':
      return snapshot.tickets_and_states.length;
    case 'audit':
      return snapshot.audit_logs.length;
    case 'outbox':
      return snapshot.outbox_notifications.length;
  }
}

function EmptyState({
  Icon,
  title,
  children,
}: {
  Icon: LucideIcon;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="px-5 py-10 sm:px-6">
      <div className="flex max-w-lg items-start gap-3">
        <Icon
          className="mt-0.5 h-5 w-5 shrink-0 text-ink-400"
          aria-hidden="true"
        />
        <div>
          <p className="text-sm font-semibold text-ink-800">{title}</p>
          <p className="mt-1 text-sm leading-relaxed text-ink-500">
            {children}
          </p>
        </div>
      </div>
    </div>
  );
}

function OrdersTable({ orders }: { orders: OrderRecord[] }) {
  if (orders.length === 0) {
    return (
      <EmptyState Icon={Package} title="No orders found">
        The orders table is empty. Use Reset Demo DB to restore the seeded
        DeshMart catalog.
      </EmptyState>
    );
  }

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[900px] border-collapse text-left text-sm">
        <caption className="sr-only">
          DeshMart orders with current status
        </caption>
        <thead>
          <tr className="border-b border-line bg-ink-50/70 text-xs font-semibold text-ink-600">
            <th scope="col" className="px-4 py-2.5">
              Order
            </th>
            <th scope="col" className="px-4 py-2.5">
              Product
            </th>
            <th scope="col" className="px-4 py-2.5">
              Category
            </th>
            <th scope="col" className="px-4 py-2.5 text-right">
              Amount
            </th>
            <th scope="col" className="px-4 py-2.5">
              Payment
            </th>
            <th scope="col" className="px-4 py-2.5">
              Customer
            </th>
            <th scope="col" className="px-4 py-2.5">
              Order date
            </th>
            <th scope="col" className="px-4 py-2.5">
              Delivery date
            </th>
            <th scope="col" className="px-4 py-2.5">
              Status
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {orders.map((order) => (
            <tr key={order.order_id} className="hover:bg-ink-50/50">
              <th
                scope="row"
                className="px-4 py-3 font-mono text-xs font-semibold whitespace-nowrap text-ink-900"
              >
                {order.order_id}
              </th>
              <td className="px-4 py-3 text-ink-800">{order.product_name}</td>
              <td className="px-4 py-3 text-xs text-ink-600">
                {order.category}
              </td>
              <td className="tabular px-4 py-3 text-right font-mono text-xs font-medium whitespace-nowrap text-ink-800">
                {formatBdt(order.amount_bdt)}
              </td>
              <td className="px-4 py-3 text-xs text-ink-600">
                {order.payment_method}
              </td>
              <td className="px-4 py-3 font-mono text-xs text-ink-600">
                {order.customer_id}
              </td>
              <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-ink-600">
                {formatDateTime(order.order_date)}
              </td>
              <td className="px-4 py-3 font-mono text-xs whitespace-nowrap text-ink-600">
                {formatDateTime(order.delivery_date)}
              </td>
              <td className="px-4 py-3">
                <span
                  className={`inline-flex rounded-sm border px-1.5 py-0.5 font-mono text-xs font-semibold whitespace-nowrap ${orderStatusClass(
                    order.status,
                  )}`}
                >
                  {order.status}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TicketCard({ ticket }: { ticket: TicketSummary }) {
  const state = ticket.agent_state;
  const snapshot = state?.order_snapshot ?? null;
  const triage = state?.triage ?? null;
  const policy = state?.policy ?? null;
  const gatekeeper = state?.gatekeeper ?? null;
  const telemetry = state?.telemetry ?? null;
  const fraudScore =
    ticket.fraud_score ?? state?.fraud?.fraud_risk_score ?? null;

  return (
    <article>
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h3 className="font-mono text-base font-semibold text-ink-900">
              {ticket.ticket_id}
            </h3>
            <StatusBadge status={ticket.status} size="sm" />
          </div>
          <p className="mt-1.5 text-xs text-ink-500">
            Order{' '}
            <span className="font-mono font-medium text-ink-700">
              {ticket.order_id ?? snapshot?.order_id ?? '—'}
            </span>
            <span aria-hidden="true" className="mx-2 text-ink-400">/</span>
            Created {formatDateTime(ticket.created_at)}
            <span aria-hidden="true" className="mx-2 text-ink-400">/</span>
            Updated {formatDateTime(ticket.updated_at)}
          </p>
        </div>
        <dl className="flex items-start gap-8 text-left sm:text-right">
          <div>
            <dt className="text-xs font-medium text-ink-500">Fraud</dt>
            <dd className="tabular mt-1 font-display text-2xl leading-none font-semibold text-ink-900">
              {fraudScore === null ? '—' : fraudScore}
              {fraudScore !== null && (
                <span className="ml-0.5 font-sans text-xs font-medium text-ink-500">
                  /100
                </span>
              )}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">Telemetry</dt>
            <dd className="tabular mt-1 font-display text-2xl leading-none font-semibold text-ink-900">
              {telemetry ? formatNumber(telemetry.total_tokens) : '—'}
              {telemetry && (
                <span className="ml-1 font-sans text-xs font-medium text-ink-500">
                  tok
                </span>
              )}
            </dd>
          </div>
        </dl>
      </header>

      <div className="space-y-5 px-5 py-5">
        <div>
          <p className="text-xs font-semibold text-ink-500">
            Customer message
          </p>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-800">
            {ticket.customer_message}
          </p>
        </div>

        {ticket.resolution_summary && (
          <div className="border-l-2 border-brand-500 bg-ink-50 px-4 py-3">
            <p className="text-xs font-semibold text-ink-500">
              Resolution summary
            </p>
            <p className="mt-1 text-sm leading-relaxed text-ink-700">
              {ticket.resolution_summary}
            </p>
          </div>
        )}

        <dl className="grid grid-cols-2 gap-x-5 gap-y-4 border-t border-line pt-4 sm:grid-cols-4">
          <div>
            <dt className="text-xs font-medium text-ink-500">
              Triage intent
            </dt>
            <dd className="mt-1 font-mono text-xs font-medium text-ink-800">
              {triage?.intent ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">Policy</dt>
            <dd className="mt-1 text-xs font-medium text-ink-800">
              {policy
                ? policy.policy_eligible
                  ? policy.borderline
                    ? 'Eligible, borderline'
                    : 'Eligible'
                  : 'Ineligible'
                : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">
              Gatekeeper
            </dt>
            <dd className="mt-1 font-mono text-xs font-medium text-ink-800">
              {gatekeeper?.decision ?? '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">
              Proposed action
            </dt>
            <dd className="mt-1 text-xs font-medium text-ink-800">
              {gatekeeper ? actionLabel(gatekeeper.proposed_action) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">
              Proposed amount
            </dt>
            <dd className="tabular mt-1 font-mono text-xs font-medium text-ink-800">
              {formatBdt(gatekeeper?.proposed_amount_bdt)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">
              Estimated cost
            </dt>
            <dd className="tabular mt-1 font-mono text-xs font-medium text-ink-800">
              {telemetry ? formatUsd(telemetry.total_cost_usd) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">
              Total latency
            </dt>
            <dd className="tabular mt-1 font-mono text-xs font-medium text-ink-800">
              {telemetry ? formatMs(telemetry.total_latency_ms) : '—'}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-500">Steps</dt>
            <dd className="tabular mt-1 font-mono text-xs font-medium text-ink-800">
              {telemetry ? telemetry.step_counter : '—'}
            </dd>
          </div>
        </dl>

        {gatekeeper && gatekeeper.triggered_reasons.length > 0 && (
          <p className="text-sm leading-5 text-warn-700">
            <span className="font-semibold">Triggered reasons:</span>{' '}
            {gatekeeper.triggered_reasons.join(' / ')}
          </p>
        )}

        <details className="group rounded-sm border border-line bg-ink-50/50">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-medium text-ink-700 [&::-webkit-details-marker]:hidden">
            Inspect raw AgentState JSON
            <ChevronDown
              className="h-4 w-4 shrink-0 text-ink-400 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <pre className="scrollbar-thin max-h-80 overflow-auto border-t border-line bg-ink-950 p-4 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-ink-100">
            {formatJson(ticket.agent_state)}
          </pre>
        </details>
      </div>
    </article>
  );
}

function TicketsTab({ tickets }: { tickets: TicketSummary[] }) {
  if (tickets.length === 0) {
    return (
      <EmptyState Icon={FileText} title="No tickets recorded">
        Submit a scenario from Support Trace and its persisted ticket state will
        appear here after creation.
      </EmptyState>
    );
  }

  return (
    <div className="divide-y divide-line">
      {tickets.map((ticket) => (
        <TicketCard key={ticket.ticket_id} ticket={ticket} />
      ))}
    </div>
  );
}

function AuditLogItem({ log }: { log: AuditLog }) {
  const outputText = formatJson(log.output_summary);
  const isError = outputText.startsWith('ERROR:');

  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3.5 transition-colors hover:bg-ink-50/70 [&::-webkit-details-marker]:hidden">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={`w-7 shrink-0 font-display text-2xl leading-none font-semibold ${
              isError ? 'text-danger-700' : 'text-ink-400'
            }`}
          >
            {log.step_number}
          </span>
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-semibold text-ink-900">
              {log.agent_name}
              <span className="font-mono text-xs font-medium text-brand-700">
                {log.tool_used}
              </span>
            </p>
            <p className="mt-1 truncate font-mono text-xs text-ink-500">
              {log.ticket_id} / log #{log.log_id} /{' '}
              {formatDateTime(log.created_at)}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 items-start gap-2 sm:items-center sm:gap-5">
          <div className="hidden items-center gap-5 font-mono text-xs text-ink-600 sm:flex">
            <span className="tabular">{formatMs(log.latency_ms)}</span>
            <span className="tabular">
              {formatNumber(log.tokens_used)} tok
            </span>
            <span className="tabular">{formatUsd(log.cost_usd)}</span>
          </div>
          <ChevronDown
            className="mt-0.5 h-4 w-4 text-ink-400 transition-transform group-open:rotate-180 sm:mt-0"
            aria-hidden="true"
          />
        </div>
      </summary>
      <div className="border-t border-line bg-ink-50/50 px-4 py-4">
        <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 font-mono text-xs text-ink-600 sm:hidden">
          <span>{formatMs(log.latency_ms)}</span>
          <span>{formatNumber(log.tokens_used)} tok</span>
          <span>{formatUsd(log.cost_usd)}</span>
        </div>
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="min-w-0">
            <h4 className="text-xs font-semibold text-ink-600">
              Input payload
            </h4>
            <pre className="scrollbar-thin mt-1.5 max-h-60 overflow-auto rounded-sm border border-ink-800 bg-ink-950 p-3.5 font-mono text-xs leading-5 break-words whitespace-pre-wrap text-ink-100">
              {formatJson(log.input_payload)}
            </pre>
          </div>
          <div className="min-w-0">
            <h4 className="text-xs font-semibold text-ink-600">
              Output summary
            </h4>
            <pre
              className={`scrollbar-thin mt-1.5 max-h-60 overflow-auto rounded-sm border p-3.5 font-mono text-xs leading-5 break-words whitespace-pre-wrap ${
                isError
                  ? 'border-danger-200 bg-danger-50 text-danger-700'
                  : 'border-ink-800 bg-ink-950 text-ink-100'
              }`}
            >
              {outputText}
            </pre>
          </div>
        </div>
      </div>
    </details>
  );
}

function AuditLogsTab({ logs }: { logs: AuditLog[] }) {
  if (logs.length === 0) {
    return (
      <EmptyState Icon={ClipboardList} title="No audit logs yet">
        Every agent step writes a row here with its input payload, output
        summary, latency, tokens, and cost.
      </EmptyState>
    );
  }

  return (
    <div>
      <p className="border-b border-line bg-ink-50/40 px-4 py-2.5 text-xs text-ink-500">
        Newest first. Select any row to expand its payloads.
      </p>
      <div className="divide-y divide-line">
        {logs.map((log) => (
          <AuditLogItem key={log.log_id} log={log} />
        ))}
      </div>
    </div>
  );
}

function NotificationCard({
  notification,
}: {
  notification: OutboxNotification;
}) {
  const channel = notification.channel.toUpperCase();
  const isEmail = channel === 'EMAIL';

  return (
    <article className="border border-line bg-panel">
      <header
        className={`flex items-start justify-between gap-3 border-b px-4 py-3 ${
          isEmail
            ? 'border-line bg-ink-50/70'
            : 'border-warn-200 bg-warn-50'
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <span
            className={`shrink-0 rounded-sm border px-2 py-0.5 font-mono text-xs font-semibold ${
              isEmail
                ? 'border-brand-200 bg-brand-50 text-brand-800'
                : 'border-warn-200 bg-panel text-warn-700'
            }`}
          >
            {channel}
          </span>
          <p className="truncate font-mono text-xs text-ink-600">
            {notification.recipient}
          </p>
        </div>
        <time
          dateTime={notification.sent_at}
          className="shrink-0 font-mono text-xs whitespace-nowrap text-ink-500"
        >
          {formatDateTime(notification.sent_at)}
        </time>
      </header>

      <div className="px-4 py-4">
        {isEmail ? (
          <>
            <p className="text-xs font-semibold text-ink-500">Subject</p>
            <p className="mt-1 text-sm font-semibold text-ink-900">
              {notification.subject || 'DeshMart support update'}
            </p>
            <p className="mt-3 text-sm leading-relaxed whitespace-pre-wrap text-ink-700">
              {notification.body}
            </p>
          </>
        ) : (
          <div className="max-w-md border border-warn-200 bg-warn-50 px-3.5 py-3">
            {notification.subject &&
              notification.subject !== notification.body && (
                <p className="mb-1.5 text-xs font-semibold text-warn-800">
                  {notification.subject}
                </p>
              )}
            <p className="text-sm leading-relaxed whitespace-pre-wrap text-ink-800">
              {notification.body}
            </p>
          </div>
        )}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-2.5 font-mono text-xs text-ink-500">
        <span>Ticket {notification.ticket_id}</span>
        <span>{notification.notif_id}</span>
      </footer>
    </article>
  );
}

function OutboxTab({
  notifications,
}: {
  notifications: OutboxNotification[];
}) {
  if (notifications.length === 0) {
    return (
      <EmptyState Icon={Inbox} title="Outbox is empty">
        Customer EMAIL and SMS records appear here after Execution resolves a
        ticket. Paused or rejected-before-execution tickets send nothing.
      </EmptyState>
    );
  }

  return (
    <div className="grid gap-4 p-4 sm:p-5 lg:grid-cols-2">
      {notifications.map((notification) => (
        <NotificationCard
          key={notification.notif_id}
          notification={notification}
        />
      ))}
    </div>
  );
}

export function InspectorView({
  refreshSignal = 0,
  onDataReset,
}: InspectorViewProps) {
  const [snapshot, setSnapshot] = useState<InspectorSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<InspectorTab>('orders');
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetNotice, setResetNotice] = useState<string | null>(null);

  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const confirmResetRef = useRef<HTMLButtonElement | null>(null);
  const lastRefreshRef = useRef(refreshSignal);

  const loadSnapshot = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const data = await api.getInspectorSnapshot();
      setSnapshot(data);
      setError(null);
    } catch (caught) {
      setError(getErrorMessage(caught));
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    if (refreshSignal === lastRefreshRef.current) return;
    lastRefreshRef.current = refreshSignal;
    void loadSnapshot(true);
  }, [refreshSignal, loadSnapshot]);

  useEffect(() => {
    if (confirmReset) {
      confirmResetRef.current?.focus();
    }
  }, [confirmReset]);

  const handleReset = async () => {
    setResetting(true);
    setResetError(null);
    setResetNotice(null);
    try {
      const result = await api.resetDemoDatabase();
      setConfirmReset(false);
      setResetNotice(result.message || 'Demo data reset to seeded DeshMart state.');
      await loadSnapshot(true);
      onDataReset?.();
    } catch (caught) {
      setResetError(getErrorMessage(caught));
    } finally {
      setResetting(false);
    }
  };

  const activeMeta = TABS.find((tab) => tab.id === activeTab) ?? TABS[0];
  const activeCount = useMemo(
    () => countForTab(snapshot, activeTab),
    [snapshot, activeTab],
  );

  const handleTabKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let nextIndex = index;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + TABS.length) % TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    setActiveTab(TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  return (
    <section>
      <div className="mb-7 flex flex-wrap items-end justify-between gap-4 border-b-2 border-ink-900 pb-4">
        <div>
          <h1 className="font-display text-[42px] leading-[0.95] font-semibold tracking-tight text-ink-900 sm:text-5xl">
            Inspector
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-ink-600">
            Read-only visibility into SQLite orders, persisted ticket states,
            per-step audit logs, and queued customer notifications.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-sm border border-line bg-panel px-3.5 py-2.5 text-sm font-semibold text-ink-700 transition-colors hover:border-line-strong hover:bg-ink-50 disabled:opacity-60"
          >
            <RotateCw
              className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setConfirmReset(true);
              setResetError(null);
              setResetNotice(null);
            }}
            disabled={resetting || confirmReset}
            className="inline-flex items-center gap-2 rounded-sm border border-danger-200 bg-panel px-3.5 py-2.5 text-sm font-semibold text-danger-700 transition-colors hover:bg-danger-50 disabled:opacity-60"
          >
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
            Reset Demo DB
          </button>
        </div>
      </div>

      {resetNotice && (
        <div
          role="status"
          aria-live="polite"
          className="mb-5 flex items-start gap-2.5 rounded-sm border border-ok-200 bg-ok-50 px-4 py-3 text-sm text-ok-700"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{resetNotice}</span>
        </div>
      )}

      {resetError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-sm border border-danger-200 bg-danger-50 px-4 py-3 text-sm text-danger-700"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0"
            aria-hidden="true"
          />
          <span>Reset failed: {resetError}</span>
        </div>
      )}

      {confirmReset && (
        <div
          role="alertdialog"
          aria-labelledby="reset-dialog-heading"
          aria-describedby="reset-dialog-description"
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !resetting) {
              setConfirmReset(false);
            }
          }}
          className="mb-5 flex flex-wrap items-center justify-between gap-4 rounded-sm border border-danger-200 bg-danger-50 p-4"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-danger-700"
              aria-hidden="true"
            />
            <div>
              <p
                id="reset-dialog-heading"
                className="text-sm font-semibold text-danger-700"
              >
                Reset the demo database?
              </p>
              <p
                id="reset-dialog-description"
                className="mt-1 max-w-2xl text-sm leading-5 text-danger-700"
              >
                This cancels in-flight tickets and permanently clears all
                tickets, audit logs, and outbox notifications, then restores
                the 10 seeded DeshMart orders and 2 prior tickets.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setConfirmReset(false)}
              disabled={resetting}
              className="rounded-sm border border-line bg-panel px-3.5 py-2 text-sm font-semibold text-ink-700 transition-colors hover:bg-ink-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              ref={confirmResetRef}
              type="button"
              onClick={() => void handleReset()}
              disabled={resetting}
              className="inline-flex items-center gap-2 rounded-sm bg-danger-600 px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-danger-700 disabled:opacity-60"
            >
              <RotateCcw
                className={`h-4 w-4 ${resetting ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              {resetting ? 'Resetting…' : 'Confirm reset'}
            </button>
          </div>
        </div>
      )}

      {!snapshot && loading ? (
        <div
          role="status"
          aria-label="Loading database snapshot"
          className={`${PANEL} p-5`}
        >
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            {[0, 1, 2, 3].map((item) => (
              <div
                key={item}
                className="h-20 animate-pulse bg-ink-50"
              />
            ))}
          </div>
          <div className="mt-5 h-10 w-full max-w-xl animate-pulse bg-ink-50" />
          <div className="mt-4 h-64 animate-pulse bg-ink-50" />
        </div>
      ) : !snapshot && error ? (
        <div
          role="alert"
          className="rounded-sm border border-danger-200 bg-danger-50 p-5 text-sm text-danger-700"
        >
          <p className="font-semibold">Could not load the inspector snapshot</p>
          <p className="mt-1">{error}</p>
          <button
            type="button"
            onClick={() => void loadSnapshot()}
            className="mt-3 inline-flex items-center gap-2 rounded-sm border border-danger-200 bg-panel px-3.5 py-2 text-sm font-semibold"
          >
            <RotateCw className="h-4 w-4" aria-hidden="true" />
            Retry
          </button>
        </div>
      ) : snapshot ? (
        <>
          <dl className="mb-6 grid grid-cols-2 gap-x-8 gap-y-5 border-y-2 border-ink-900 bg-panel px-5 py-4 sm:grid-cols-4">
            {TABS.map((tab) => {
              const count = countForTab(snapshot, tab.id);
              return (
                <div key={tab.id}>
                  <dt className="text-xs font-medium text-ink-500">
                    {tab.label}
                  </dt>
                  <dd className="tabular mt-1 font-display text-4xl leading-none font-semibold text-ink-900">
                    {count}
                  </dd>
                </div>
              );
            })}
          </dl>

          <div className="mb-5 overflow-x-auto border-b border-line">
            <div
              role="tablist"
              aria-label="Database inspector sections"
              className="flex min-w-max gap-6"
            >
              {TABS.map((tab, index) => {
                const selected = tab.id === activeTab;
                const Icon = tab.Icon;
                const count = countForTab(snapshot, tab.id);
                return (
                  <button
                    key={tab.id}
                    ref={(node) => {
                      tabRefs.current[index] = node;
                    }}
                    type="button"
                    role="tab"
                    id={`inspector-tab-${tab.id}`}
                    aria-selected={selected}
                    aria-controls={`inspector-panel-${tab.id}`}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(event) => handleTabKeyDown(event, index)}
                    className={`-mb-px inline-flex items-center gap-2 border-b-[3px] px-1 pb-3 text-sm font-semibold transition-colors ${
                      selected
                        ? 'border-brand-900 text-ink-900'
                        : 'border-transparent text-ink-500 hover:border-line-strong hover:text-ink-900'
                    }`}
                  >
                    <Icon className="h-4 w-4" aria-hidden="true" />
                    {tab.label}
                    <span
                      className={`tabular rounded-sm px-1.5 py-0.5 font-mono text-xs ${
                        selected
                          ? 'bg-brand-900 text-white'
                          : 'bg-ink-100 text-ink-600'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {error && (
            <p
              role="alert"
              className="mb-4 rounded-sm border border-warn-200 bg-warn-50 px-3.5 py-2.5 text-sm text-warn-700"
            >
              Refresh failed: {error}. Showing the last loaded snapshot.
            </p>
          )}

          <div
            role="tabpanel"
            id={`inspector-panel-${activeTab}`}
            aria-labelledby={`inspector-tab-${activeTab}`}
            tabIndex={0}
            aria-busy={loading}
            className={`${PANEL} overflow-hidden`}
          >
            <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-4">
              <div>
                <h2 className="font-display text-2xl leading-none font-semibold text-ink-900">
                  {activeMeta.label}
                </h2>
                <p className="mt-1.5 text-sm text-ink-500">
                  {activeMeta.description}
                </p>
              </div>
              <span className="rounded-sm bg-ink-50 px-2 py-1 font-mono text-xs text-ink-600">
                {activeCount} {activeCount === 1 ? 'record' : 'records'}
              </span>
            </header>

            {activeTab === 'orders' && (
              <OrdersTable orders={snapshot.orders} />
            )}
            {activeTab === 'tickets' && (
              <TicketsTab tickets={snapshot.tickets_and_states} />
            )}
            {activeTab === 'audit' && (
              <AuditLogsTab logs={snapshot.audit_logs} />
            )}
            {activeTab === 'outbox' && (
              <OutboxTab notifications={snapshot.outbox_notifications} />
            )}
          </div>
        </>
      ) : null}
    </section>
  );
}
