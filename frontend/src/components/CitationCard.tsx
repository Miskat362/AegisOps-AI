import type { PolicyCitation } from '../types/aegis';

interface CitationCardProps {
  citation: PolicyCitation;
}

export function CitationCard({ citation }: CitationCardProps) {
  const stats = [
    {
      label: 'Window',
      value:
        citation.window_hours === null
          ? 'Open-ended'
          : `${citation.window_hours} h`,
    },
    {
      label: 'Dense rank',
      value: citation.dense_rank === null ? '—' : `#${citation.dense_rank}`,
    },
    {
      label: 'Sparse rank',
      value: citation.sparse_rank === null ? '—' : `#${citation.sparse_rank}`,
    },
    {
      label: 'RRF score',
      value: citation.rrf_score.toFixed(4),
    },
  ];

  return (
    <article>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className="rounded-sm bg-brand-50 px-1.5 py-0.5 font-mono text-xs font-semibold text-brand-800">
          {citation.policy_code}
        </span>
        <span className="text-xs font-medium text-ink-500">
          {citation.category}
        </span>
      </div>

      <h4 className="mt-2 text-[15px] leading-snug font-semibold text-ink-900">
        {citation.title}
      </h4>
      <p className="mt-1.5 text-sm leading-relaxed text-ink-600">
        {citation.excerpt}
      </p>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-line pt-3 sm:grid-cols-4">
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt className="text-xs font-medium text-ink-500">{stat.label}</dt>
            <dd className="tabular mt-0.5 font-mono text-xs font-medium text-ink-800">
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
    </article>
  );
}
