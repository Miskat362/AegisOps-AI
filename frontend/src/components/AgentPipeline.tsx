import { useMemo, useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  BookOpen,
  Check,
  Circle,
  Loader2,
  Radar,
  ScanText,
  ShieldCheck,
  TriangleAlert,
  X,
  Zap,
} from 'lucide-react';
import { formatJson, formatMs, formatNumber, formatUsd } from '../lib/format';
import type { TicketStatus } from '../types/aegis';

export type StageKey =
  | 'Supervisor'
  | 'Policy'
  | 'Fraud'
  | 'Gatekeeper'
  | 'Execution';

export type StageRunStatus = 'pending' | 'running' | 'done' | 'failed';

export interface StageState {
  status: StageRunStatus;
  stepNumber?: number;
  latencyMs?: number;
  tokensUsed?: number;
  costUsd?: number;
  input?: unknown;
  output?: unknown;
  toolUsed?: string;
}

export function createInitialStages(): Record<StageKey, StageState> {
  return {
    Supervisor: { status: 'pending' },
    Policy: { status: 'pending' },
    Fraud: { status: 'pending' },
    Gatekeeper: { status: 'pending' },
    Execution: { status: 'pending' },
  };
}

const STAGES: {
  key: StageKey;
  label: string;
  description: string;
  icon: LucideIcon;
}[] = [
  {
    key: 'Supervisor',
    label: 'Supervisor',
    description: 'Classifies intent, extracts the order ID, and flags injection.',
    icon: ScanText,
  },
  {
    key: 'Policy',
    label: 'Policy RAG',
    description: 'Retrieves the SOP citations and verifies policy windows.',
    icon: BookOpen,
  },
  {
    key: 'Fraud',
    label: 'Fraud Auditor',
    description: 'Scores deterministic risk signals and writes the risk narrative.',
    icon: Radar,
  },
  {
    key: 'Gatekeeper',
    label: 'Gatekeeper',
    description: 'Applies the threshold matrix to route the request.',
    icon: ShieldCheck,
  },
  {
    key: 'Execution',
    label: 'Execution',
    description: 'Mutates the order and queues customer notifications when allowed.',
    icon: Zap,
  },
];

const STAGE_STATUS_META: Record<
  StageRunStatus,
  { label: string; className: string; icon: LucideIcon; spin?: boolean }
> = {
  pending: {
    label: 'Queued',
    className: 'border-line bg-panel text-ink-600 hover:border-line-strong',
    icon: Circle,
  },
  running: {
    label: 'Running',
    className: 'border-brand-500 bg-brand-50 text-brand-800',
    icon: Loader2,
    spin: true,
  },
  done: {
    label: 'Complete',
    className: 'border-ok-200 bg-ok-50 text-ok-700',
    icon: Check,
  },
  failed: {
    label: 'Failed',
    className: 'border-danger-200 bg-danger-50 text-danger-700',
    icon: X,
  },
};

function getStatusBanner(status: TicketStatus | null): {
  title: string;
  detail: string;
  className: string;
} | null {
  if (!status) {
    return null;
  }
  if (status === 'PENDING' || status === 'RUNNING') {
    return {
      title: 'Trace in progress',
      detail: 'Agents are processing the request in sequence.',
      className: 'border-brand-200 bg-brand-50 text-brand-800',
    };
  }
  if (status === 'PAUSED_FOR_APPROVAL') {
    return {
      title: 'Paused for human approval',
      detail: 'Gatekeeper stopped before execution. Review this ticket in the HITL console.',
      className: 'border-warn-200 bg-warn-50 text-warn-700',
    };
  }
  if (status === 'RESOLVED_AUTO') {
    return {
      title: 'Auto-resolved',
      detail: 'Deterministic guardrails authorized execution and customer notices.',
      className: 'border-ok-200 bg-ok-50 text-ok-700',
    };
  }
  if (status === 'APPROVED_BY_HUMAN') {
    return {
      title: 'Approved by human',
      detail: 'Execution resumed after operator approval.',
      className: 'border-ok-200 bg-ok-50 text-ok-700',
    };
  }
  if (status === 'REJECTED') {
    return {
      title: 'Request rejected',
      detail: 'No order mutation was issued. Policy-grounded notice was queued.',
      className: 'border-danger-200 bg-danger-50 text-danger-700',
    };
  }
  if (status === 'NEEDS_INFO') {
    return {
      title: 'Order information needed',
      detail: 'No supported order ID was found; no database mutation was issued.',
      className: 'border-info-200 bg-info-50 text-info-700',
    };
  }
  if (status === 'RESUMING') {
    return {
      title: 'Resuming execution',
      detail: 'Human decision recorded. Execution is continuing.',
      className: 'border-info-200 bg-info-50 text-info-700',
    };
  }
  return {
    title: 'Execution failed',
    detail: 'The pipeline stopped with an error. Partial trace data is preserved.',
    className: 'border-danger-200 bg-danger-50 text-danger-700',
  };
}

function PayloadBlock({
  title,
  value,
}: {
  title: string;
  value: unknown;
}) {
  return (
    <div className="min-w-0">
      <h4 className="text-[11px] font-semibold uppercase tracking-wide text-ink-500">
        {title}
      </h4>
      <pre className="mt-1.5 max-h-52 overflow-auto whitespace-pre-wrap break-words rounded-md bg-ink-900 p-3 font-mono text-xs leading-relaxed text-ink-100">
        {formatJson(value)}
      </pre>
    </div>
  );
}

interface AgentPipelineProps {
  stages: Record<StageKey, StageState>;
  status: TicketStatus | null;
}

export function AgentPipeline({ stages, status }: AgentPipelineProps) {
  const [selectedKey, setSelectedKey] = useState<StageKey | null>(null);

  const activeKey = useMemo<StageKey>(() => {
    const running = STAGES.find((stage) => stages[stage.key].status === 'running');
    if (running) {
      return running.key;
    }
    const latestCompleted = [...STAGES]
      .reverse()
      .find((stage) => stages[stage.key].status !== 'pending');
    return latestCompleted?.key ?? 'Supervisor';
  }, [stages]);

  const displayKey = selectedKey ?? activeKey;
  const selectedStage = STAGES.find((stage) => stage.key === displayKey) ?? STAGES[0];
  const selectedState = stages[selectedStage.key];
  const selectedMeta = STAGE_STATUS_META[selectedState.status];
  const banner = getStatusBanner(status);

  return (
    <div>
      {banner && (
        <div
          className={`mb-4 flex items-start gap-2.5 rounded-md border px-3.5 py-3 ${banner.className}`}
          role="status"
        >
          {status === 'PAUSED_FOR_APPROVAL' || status === 'REJECTED' ? (
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          ) : status === 'PENDING' || status === 'RUNNING' || status === 'RESUMING' ? (
            <Loader2 className="mt-0.5 h-4 w-4 shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <div>
            <p className="text-sm font-semibold">{banner.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed opacity-90">{banner.detail}</p>
          </div>
        </div>
      )}

      <ol
        className="grid grid-cols-1 gap-2 sm:grid-cols-5"
        aria-label="Five-stage agent pipeline"
      >
        {STAGES.map((stage, index) => {
          const stageState = stages[stage.key];
          const meta = STAGE_STATUS_META[stageState.status];
          const StageIcon = stage.icon;
          const StatusIcon = meta.icon;
          const isSelected = displayKey === stage.key;

          return (
            <li key={stage.key}>
              <button
                type="button"
                onClick={() => setSelectedKey(isSelected ? null : stage.key)}
                aria-expanded={isSelected}
                aria-label={`${stage.label}: ${meta.label}. Show ${stage.label} payloads.`}
                className={`flex h-full w-full flex-col rounded-md border p-3 text-left transition-colors ${meta.className} ${
                  isSelected ? 'ring-2 ring-brand-500 ring-offset-1' : ''
                }`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-medium opacity-70">
                    0{index + 1}
                  </span>
                  <StatusIcon
                    className={`h-4 w-4 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                </span>
                <span className="mt-2 flex items-center gap-1.5 text-sm font-semibold leading-tight">
                  <StageIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  {stage.label}
                </span>
                <span className="mt-1 text-xs opacity-80">{meta.label}</span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="mt-4 rounded-md border border-line bg-ink-50">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div>
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink-900">
              {selectedStage.label}
              <span className="rounded bg-panel px-2 py-0.5 text-[11px] font-medium text-ink-600">
                {selectedMeta.label}
              </span>
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-ink-500">
              {selectedStage.description}
            </p>
          </div>
          <dl className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-ink-600">
            <div className="flex gap-1">
              <dt>Step</dt>
              <dd className="font-medium text-ink-800">
                {selectedState.stepNumber ? selectedState.stepNumber : '—'}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt>Latency</dt>
              <dd className="font-medium text-ink-800">
                {formatMs(selectedState.latencyMs)}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt>Tokens</dt>
              <dd className="font-medium text-ink-800">
                {formatNumber(selectedState.tokensUsed)}
              </dd>
            </div>
            <div className="flex gap-1">
              <dt>Cost</dt>
              <dd className="font-medium text-ink-800">
                {formatUsd(selectedState.costUsd)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="grid gap-4 p-4 lg:grid-cols-2">
          <PayloadBlock title="Input payload" value={selectedState.input} />
          <PayloadBlock title="Output payload" value={selectedState.output} />
        </div>
      </div>
    </div>
  );
}
