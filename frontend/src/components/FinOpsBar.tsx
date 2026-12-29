import { formatMs, formatNumber, formatUsd } from '../lib/format';
import type { TelemetrySummary } from '../types/aegis';

interface FinOpsBarProps {
  telemetry: TelemetrySummary;
}

export function FinOpsBar({ telemetry }: FinOpsBarProps) {
  const items = [
    { label: 'Total tokens', value: formatNumber(telemetry.total_tokens) },
    { label: 'Total latency', value: formatMs(telemetry.total_latency_ms) },
    { label: 'Est. cost (USD)', value: formatUsd(telemetry.total_cost_usd) },
  ];

  return (
    <dl
      aria-label="FinOps telemetry"
      className="grid grid-cols-1 divide-y divide-line border border-line bg-panel sm:grid-cols-3 sm:divide-x sm:divide-y-0"
    >
      {items.map((item) => (
        <div key={item.label} className="px-4 py-3.5 sm:px-5">
          <dt className="text-xs font-medium text-ink-500">{item.label}</dt>
          <dd className="tabular mt-1.5 font-display text-[28px] leading-none font-semibold text-ink-900">
            {item.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
