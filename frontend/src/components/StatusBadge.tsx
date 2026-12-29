import type { LucideIcon } from 'lucide-react';
import {
  BadgeCheck,
  CheckCircle2,
  CircleHelp,
  Clock3,
  Loader2,
  PauseCircle,
  TriangleAlert,
  XCircle,
} from 'lucide-react';
import type { TicketStatus } from '../types/aegis';

interface StatusMeta {
  label: string;
  className: string;
  icon: LucideIcon;
  spin?: boolean;
}

const STATUS_META: Record<TicketStatus, StatusMeta> = {
  PENDING: {
    label: 'Pending',
    className: 'border-ink-200 bg-ink-50 text-ink-700',
    icon: Clock3,
  },
  RUNNING: {
    label: 'Running',
    className: 'border-info-200 bg-info-50 text-info-700',
    icon: Loader2,
    spin: true,
  },
  NEEDS_INFO: {
    label: 'Needs info',
    className: 'border-info-200 bg-info-50 text-info-700',
    icon: CircleHelp,
  },
  REJECTED: {
    label: 'Rejected',
    className: 'border-danger-200 bg-danger-50 text-danger-700',
    icon: XCircle,
  },
  RESOLVED_AUTO: {
    label: 'Auto-resolved',
    className: 'border-ok-200 bg-ok-50 text-ok-700',
    icon: CheckCircle2,
  },
  PAUSED_FOR_APPROVAL: {
    label: 'Paused for approval',
    className: 'border-warn-200 bg-warn-50 text-warn-700',
    icon: PauseCircle,
  },
  RESUMING: {
    label: 'Resuming',
    className: 'border-info-200 bg-info-50 text-info-700',
    icon: Loader2,
    spin: true,
  },
  APPROVED_BY_HUMAN: {
    label: 'Approved by human',
    className: 'border-ok-200 bg-ok-50 text-ok-700',
    icon: BadgeCheck,
  },
  FAILED: {
    label: 'Failed',
    className: 'border-danger-200 bg-danger-50 text-danger-700',
    icon: TriangleAlert,
  },
};

interface StatusBadgeProps {
  status: TicketStatus;
  size?: 'sm' | 'md';
}

export function StatusBadge({ status, size = 'md' }: StatusBadgeProps) {
  const meta = STATUS_META[status] ?? {
    label: status,
    className: 'border-ink-200 bg-ink-50 text-ink-700',
    icon: Clock3,
  };
  const Icon = meta.icon;

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-medium ${meta.className} ${
        size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs'
      }`}
    >
      <Icon
        className={`h-3.5 w-3.5 shrink-0 ${meta.spin ? 'animate-spin' : ''}`}
        aria-hidden="true"
      />
      {meta.label}
    </span>
  );
}
