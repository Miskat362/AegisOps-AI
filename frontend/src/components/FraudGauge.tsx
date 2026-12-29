import { AlertTriangle, CircleCheck, ShieldAlert } from 'lucide-react';
import type { FraudEvaluation } from '../types/aegis';

interface FraudGaugeProps {
  fraud: FraudEvaluation | null;
}

const TIER_STYLES = {
  LOW: {
    stroke: 'var(--color-ok-600)',
    chip: 'border-ok-200 bg-ok-50 text-ok-700',
    icon: CircleCheck,
  },
  MEDIUM: {
    stroke: 'var(--color-marigold-600)',
    chip: 'border-warn-200 bg-warn-50 text-warn-700',
    icon: AlertTriangle,
  },
  HIGH: {
    stroke: 'var(--color-danger-600)',
    chip: 'border-danger-200 bg-danger-50 text-danger-700',
    icon: ShieldAlert,
  },
} as const;

export function FraudGauge({ fraud }: FraudGaugeProps) {
  if (!fraud) {
    return (
      <div className="flex flex-col items-center justify-center py-8 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-full border-2 border-dashed border-line-strong text-ink-400">
          <ShieldAlert className="h-7 w-7" aria-hidden="true" />
        </div>
        <p className="mt-3 text-sm font-medium text-ink-700">
          Awaiting fraud evaluation
        </p>
        <p className="mt-1 max-w-xs text-xs leading-relaxed text-ink-500">
          The deterministic risk score appears after the Policy stage and is
          computed from account, order, and ticket signals.
        </p>
      </div>
    );
  }

  const score = Math.max(0, Math.min(100, fraud.fraud_risk_score));
  const tier = TIER_STYLES[fraud.risk_tier] ?? TIER_STYLES.MEDIUM;
  const TierIcon = tier.icon;

  return (
    <div>
      <div
        className="relative mx-auto w-full max-w-[230px]"
        role="img"
        aria-label={`Fraud risk score ${score} out of 100, tier ${fraud.risk_tier}`}
      >
        <svg viewBox="0 0 180 104" className="block w-full" aria-hidden="true">
          <path
            d="M 22 86 A 68 68 0 0 1 158 86"
            fill="none"
            stroke="var(--color-ink-100)"
            strokeWidth="12"
            strokeLinecap="round"
          />
          {score > 0 && (
            <path
              d="M 22 86 A 68 68 0 0 1 158 86"
              fill="none"
              stroke={tier.stroke}
              strokeWidth="12"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray={`${score} 100`}
            />
          )}
        </svg>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center">
          <span className="tabular font-mono text-4xl font-semibold leading-none text-ink-900">
            {score}
          </span>
          <span className="mt-1 text-[11px] font-medium text-ink-500">
            out of 100
          </span>
        </div>
      </div>

      <div className="mt-3 flex justify-center">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${tier.chip}`}
        >
          <TierIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {fraud.risk_tier} risk
        </span>
      </div>

      {fraud.signals.length > 0 && (
        <ul className="mt-4 space-y-2 border-t border-line pt-4">
          {fraud.signals.map((signal) => (
            <li
              key={signal}
              className="flex items-start gap-2 text-xs leading-relaxed text-ink-700"
            >
              <span
                className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-ink-400"
                aria-hidden="true"
              />
              {signal}
            </li>
          ))}
        </ul>
      )}

      {fraud.narrative && (
        <p className="mt-4 border-l-2 border-line-strong pl-3 text-xs leading-relaxed text-ink-600">
          {fraud.narrative}
        </p>
      )}
    </div>
  );
}
