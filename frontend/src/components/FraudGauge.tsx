import { AlertTriangle, CircleCheck, ShieldAlert } from 'lucide-react';
import type { FraudEvaluation } from '../types/aegis';

interface FraudGaugeProps {
  fraud: FraudEvaluation | null;
}

const TIER_STYLES = {
  LOW: {
    fill: 'bg-ok-600',
    chip: 'border-ok-200 bg-ok-50 text-ok-700',
    icon: CircleCheck,
  },
  MEDIUM: {
    fill: 'bg-marigold-500',
    chip: 'border-warn-200 bg-warn-50 text-warn-700',
    icon: AlertTriangle,
  },
  HIGH: {
    fill: 'bg-danger-600',
    chip: 'border-danger-200 bg-danger-50 text-danger-700',
    icon: ShieldAlert,
  },
} as const;

export function FraudGauge({ fraud }: FraudGaugeProps) {
  if (!fraud) {
    return (
      <div>
        <div className="flex items-end gap-2">
          <span
            aria-hidden="true"
            className="font-display text-6xl leading-[0.8] font-semibold text-ink-300"
          >
            --
          </span>
          <span className="pb-0.5 text-xs text-ink-500">out of 100</span>
        </div>
        <div
          className="mt-4 grid grid-cols-10 gap-1"
          aria-hidden="true"
        >
          {Array.from({ length: 10 }).map((_, index) => (
            <span key={index} className="h-2 bg-ink-100" />
          ))}
        </div>
        <p className="mt-5 text-sm font-semibold text-ink-700">
          Awaiting fraud evaluation
        </p>
        <p className="mt-1 max-w-sm text-sm leading-relaxed text-ink-500">
          The deterministic risk score appears after the Policy stage, computed
          from account, order, and ticket signals.
        </p>
      </div>
    );
  }

  const score = Math.max(0, Math.min(100, fraud.fraud_risk_score));
  const tier = TIER_STYLES[fraud.risk_tier] ?? TIER_STYLES.MEDIUM;
  const TierIcon = tier.icon;
  const filled = score > 0 ? Math.ceil(score / 10) : 0;

  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div className="flex items-end gap-2">
          <span className="tabular font-display text-6xl leading-[0.8] font-semibold text-ink-900">
            {score}
          </span>
          <span className="pb-0.5 font-mono text-xs text-ink-500">
            / 100
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-1 text-xs font-semibold ${tier.chip}`}
        >
          <TierIcon className="h-3.5 w-3.5" aria-hidden="true" />
          {fraud.risk_tier} risk
        </span>
      </div>

      <div
        className="mt-4 grid grid-cols-10 gap-1"
        role="img"
        aria-label={`Fraud risk score ${score} out of 100, tier ${fraud.risk_tier}`}
      >
        {Array.from({ length: 10 }).map((_, index) => (
          <span
            key={index}
            className={`h-2 ${index < filled ? tier.fill : 'bg-ink-100'}`}
          />
        ))}
      </div>
      <div
        className="mt-1.5 flex justify-between font-mono text-xs text-ink-500"
        aria-hidden="true"
      >
        <span>0</span>
        <span>30</span>
        <span>60</span>
        <span>100</span>
      </div>

      {fraud.signals.length > 0 && (
        <ul className="mt-4 space-y-1.5 border-t border-line pt-3.5">
          {fraud.signals.map((signal) => (
            <li
              key={signal}
              className="flex items-start gap-2 text-sm leading-relaxed text-ink-700"
            >
              <span
                className="mt-2 h-1.5 w-1.5 shrink-0 bg-ink-400"
                aria-hidden="true"
              />
              {signal}
            </li>
          ))}
        </ul>
      )}

      {fraud.narrative && (
        <div className="mt-4 border-t border-line pt-3.5">
          <p className="text-xs font-semibold text-ink-500">
            Auditor note
          </p>
          <p className="mt-1 text-sm leading-relaxed text-ink-600">
            {fraud.narrative}
          </p>
        </div>
      )}
    </div>
  );
}
