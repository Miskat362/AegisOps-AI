import { useState } from 'react';
import type { LucideIcon } from 'lucide-react';
import {
  Check,
  Circle,
  Loader2,
  X,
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
}[] = [
  {
    key: 'Supervisor',
    label: 'Supervisor',
    description:
      'Classifies intent, extracts the order ID, and flags prompt injection.',
  },
  {
    key: 'Policy',
    label: 'Policy RAG',
    description:
      'Retrieves the SOP citations and verifies policy windows.',
  },
  {
    key: 'Fraud',
    label: 'Fraud Auditor',
    description:
      'Scores deterministic risk signals and writes the risk narrative.',
  },
  {
    key: 'Gatekeeper',
    label: 'Gatekeeper',
    description: 'Applies the threshold matrix to route the request.',
  },
  {
    key: 'Execution',
    label: 'Execution',
    description:
      'Mutates the order and queues customer notifications when allowed.',
  },
];

const STAGE_STATUS_META: Record<
  StageRunStatus,
  {
    label: string;
    accent: string;
    text: string;
    icon: LucideIcon;
    iconClass: string;
    spin?: boolean;
  }
> = {
  pending: {
    label: 'Queued',
    accent: 'border-t-line-strong',
    text: 'text-ink-500',
    icon: Circle,
    iconClass: 'text-ink-300',
  },
  running: {
    label: 'Running',
    accent: 'border-t-marigold-500',
    text: 'text-marigold-700',
    icon: Loader2,
    iconClass: 'text-marigold-600',
    spin: true,
  },
  done: {
    label: 'Complete',
    accent: 'border-t-brand-700',
    text: 'text-ok-700',
    icon: Check,
    iconClass: 'text-ok-700',
  },
  failed: {
    label: 'Failed',
    accent: 'border-t-danger-600',
    text: 'text-danger-700',
    icon: X,
    iconClass: 'text-danger-700',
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
      className: 'border-info-200 bg-info-50 text-info-700',
    };
  }
  if (status === 'PAUSED_FOR_APPROVAL') {
    return {
      title: 'Paused for human approval',
      detail:
        'Gatekeeper stopped before execution. Review this ticket in the HITL console.',
      className: 'border-warn-200 bg-warn-50 text-warn-700',
    };
  }
  if (status === 'RESOLVED_AUTO') {
    return {
      title: 'Auto-resolved',
      detail:
        'Deterministic guardrails authorized execution and customer notices.',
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
      detail:
        'No order mutation was issued. A policy-grounded notice was queued.',
      className: 'border-danger-200 bg-danger-50 text-danger-700',
    };
  }
  if (status === 'NEEDS_INFO') {
    return {
      title: 'Order information needed',
      detail:
        'No supported order ID was found; no database mutation was issued.',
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
      <h4 className="text-xs font-semibold text-ink-600">{title}</h4>
      <pre className="scrollbar-thin mt-1.5 max-h-52 overflow-auto rounded-sm bg-ink-950 p-3 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap text-ink-100">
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

  const activeKey = useMemoStageKey(stages);
  const displayKey = selectedKey ?? activeKey;
  const selectedStage =
    STAGES.find((stage) => stage.key === displayKey) ?? STAGES[0];
  const selectedState = stages[selectedStage.key];
  const selectedMeta = STAGE_STATUS_META[selectedState.status];
  const showBanner =
    status === 'PENDING' || status === 'RUNNING' || status === 'RESUMING';
  const banner = showBanner ? getStatusBanner(status) : null;

  return (
    <div>
      {banner && (
        <div
          className={`flex items-start gap-2.5 border-b px-4 py-3 sm:px-5 ${banner.className}`}
          role="status"
        >
          <Loader2
            className="mt-0.5 h-4 w-4 shrink-0 animate-spin"
            aria-hidden="true"
          />
          <div>
            <p className="text-sm font-semibold">{banner.title}</p>
            <p className="mt-0.5 text-xs leading-relaxed">{banner.detail}</p>
          </div>
        </div>
      )}

      <ol
        className="grid grid-cols-1 divide-y divide-line sm:grid-cols-5 sm:divide-x sm:divide-y-0"
        aria-label="Five-stage agent pipeline"
      >
        {STAGES.map((stage, index) => {
          const stageState = stages[stage.key];
          const meta = STAGE_STATUS_META[stageState.status];
          const StatusIcon = meta.icon;
          const isSelected = displayKey === stage.key;

          return (
            <li key={stage.key} className="min-w-0">
              <button
                type="button"
                onClick={() => setSelectedKey(isSelected ? null : stage.key)}
                aria-expanded={isSelected}
                aria-label={`${stage.label}: ${meta.label}. Show ${stage.label} payloads.`}
                className={`flex h-full w-full flex-col border-t-[3px] px-3.5 py-3 text-left transition-colors sm:px-3 ${meta.accent} ${
                  isSelected
                    ? 'bg-brand-50'
                    : 'bg-panel hover:bg-ink-50'
                }`}
              >
                <span className="flex w-full items-center justify-between gap-2">
                  <span className="font-display text-[26px] leading-none font-semibold text-ink-900">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <StatusIcon
                    className={`h-4 w-4 shrink-0 ${meta.iconClass} ${
                      meta.spin ? 'animate-spin' : ''
                    }`}
                    aria-hidden="true"
                  />
                </span>
                <span className="mt-2.5 text-sm leading-tight font-semibold text-ink-900">
                  {stage.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="border-t border-line bg-panel">
        <div className="flex flex-wrap items-start justify-between gap-3 px-4 py-4 sm:px-5">
          <div>
            <h3 className="font-display text-xl leading-tight font-semibold text-ink-900">
              {selectedStage.label}
              <span className={`ml-2 text-sm font-medium ${selectedMeta.text}`}>
                {selectedMeta.label}
              </span>
            </h3>
            <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-500">
              {selectedStage.description}
            </p>
          </div>
          <dl className="flex flex-wrap gap-x-5 gap-y-1 font-mono text-xs text-ink-500">
            <div className="flex gap-1.5">
              <dt>Step</dt>
              <dd className="font-medium text-ink-800">
                {selectedState.stepNumber ? selectedState.stepNumber : '—'}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>Latency</dt>
              <dd className="font-medium text-ink-800">
                {formatMs(selectedState.latencyMs)}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>Tokens</dt>
              <dd className="font-medium text-ink-800">
                {formatNumber(selectedState.tokensUsed)}
              </dd>
            </div>
            <div className="flex gap-1.5">
              <dt>Cost</dt>
              <dd className="font-medium text-ink-800">
                {formatUsd(selectedState.costUsd)}
              </dd>
            </div>
          </dl>
        </div>

        <div className="grid gap-4 border-t border-line px-4 py-4 sm:px-5 lg:grid-cols-2">
          <PayloadBlock title="Input payload" value={selectedState.input} />
          <PayloadBlock title="Output payload" value={selectedState.output} />
        </div>
      </div>
    </div>
  );
}

function useMemoStageKey(
  stages: Record<StageKey, StageState>,
): StageKey {
  const running = STAGES.find((stage) => stages[stage.key].status === 'running');
  if (running) {
    return running.key;
  }
  const latestCompleted = [...STAGES]
    .reverse()
    .find((stage) => stages[stage.key].status !== 'pending');
  return latestCompleted?.key ?? 'Supervisor';
}
