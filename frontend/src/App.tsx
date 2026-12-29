import { useCallback, useEffect, useState } from 'react';
import { Activity, ClipboardList, Database, ShieldCheck } from 'lucide-react';
import { api } from './api/client';
import { HitlConsoleView } from './views/HitlConsoleView';
import { InspectorView } from './views/InspectorView';
import { SupportTraceView } from './views/SupportTraceView';
import type { HealthStatus } from './types/aegis';

type ViewKey = 'trace' | 'hitl' | 'inspector';

const NAV_ITEMS = [
  {
    key: 'trace',
    index: '01',
    label: 'Support trace',
    Icon: Activity,
  },
  {
    key: 'hitl',
    index: '02',
    label: 'HITL console',
    Icon: ClipboardList,
  },
  {
    key: 'inspector',
    index: '03',
    label: 'Inspector',
    Icon: Database,
  },
] as const;

function healthPresentation(
  health: HealthStatus | null,
  reachable: boolean | null,
): { label: string; dotClass: string; detail: string } {
  if (reachable === null) {
    return {
      label: 'Checking backend',
      dotClass: 'bg-ink-300',
      detail: 'Contacting the backend health endpoint…',
    };
  }
  if (!reachable || !health) {
    return {
      label: 'Backend offline',
      dotClass: 'bg-danger-600',
      detail:
        'Cannot reach /api/health. Start the FastAPI backend on 127.0.0.1:8000.',
    };
  }
  if (health.status === 'ok') {
    return {
      label: 'All systems ok',
      dotClass: 'bg-ok-600',
      detail: `DB ${health.db} · Qdrant ${health.qdrant} · BM25 ${health.bm25} · ${health.rag_chunks} RAG chunks`,
    };
  }
  return {
    label: 'Backend degraded',
    dotClass: 'bg-marigold-500',
    detail: `DB ${health.db} · Qdrant ${health.qdrant} · BM25 ${health.bm25} · ${health.rag_chunks} RAG chunks`,
  };
}

export function App() {
  const [view, setView] = useState<ViewKey>('trace');
  const [queueCount, setQueueCount] = useState(0);
  const [health, setHealth] = useState<HealthStatus | null>(null);
  const [healthReachable, setHealthReachable] = useState<boolean | null>(null);
  const [hitlRefresh, setHitlRefresh] = useState(0);
  const [inspectorRefresh, setInspectorRefresh] = useState(0);
  const [traceRefresh, setTraceRefresh] = useState(0);
  const [resetGeneration, setResetGeneration] = useState(0);

  const refreshQueueCount = useCallback(async () => {
    try {
      const items = await api.getHitlQueue();
      setQueueCount(items.length);
    } catch {
      // Health indicator surfaces API reachability; keep the last known count.
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const next = await api.getHealth();
      setHealth(next);
      setHealthReachable(true);
    } catch {
      setHealthReachable(false);
    }
  }, []);

  useEffect(() => {
    void refreshQueueCount();
    void refreshHealth();
    const queueTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshQueueCount();
      }
    }, 8000);
    const healthTimer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshHealth();
      }
    }, 15000);
    return () => {
      window.clearInterval(queueTimer);
      window.clearInterval(healthTimer);
    };
  }, [refreshQueueCount, refreshHealth]);

  const handleTicketUpdate = useCallback(() => {
    setHitlRefresh((count) => count + 1);
    setInspectorRefresh((count) => count + 1);
    void refreshQueueCount();
  }, [refreshQueueCount]);

  const handleDecision = useCallback(() => {
    setTraceRefresh((count) => count + 1);
    setInspectorRefresh((count) => count + 1);
    void refreshQueueCount();
  }, [refreshQueueCount]);

  const handleDataReset = useCallback(() => {
    setResetGeneration((count) => count + 1);
    setHitlRefresh((count) => count + 1);
    setInspectorRefresh((count) => count + 1);
    void refreshQueueCount();
    void refreshHealth();
  }, [refreshQueueCount, refreshHealth]);

  const healthInfo = healthPresentation(health, healthReachable);

  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main-content"
        className="absolute -top-20 left-4 z-50 rounded-sm bg-brand-900 px-4 py-2.5 text-sm font-semibold text-white focus:top-3"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-t-4 border-b-2 border-t-marigold-500 border-b-brand-900 bg-panel">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-stretch gap-x-8 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-3 py-3.5">
            <ShieldCheck
              className="h-7 w-7 shrink-0 text-brand-800"
              strokeWidth={2.2}
              aria-hidden="true"
            />
            <div className="leading-none">
              <p className="font-display text-[27px] font-semibold tracking-wide text-ink-900">
                AegisOps AI
              </p>
              <p className="mt-1 text-xs font-medium text-ink-500">
                DeshMart operations desk
              </p>
            </div>
          </div>

          <nav
            aria-label="Primary views"
            className="order-3 w-full border-t border-line sm:order-none sm:ml-2 sm:w-auto sm:border-t-0"
          >
            <div className="flex flex-wrap items-stretch gap-1 sm:h-full sm:gap-2">
              {NAV_ITEMS.map((item) => {
                const active = item.key === view;
                const Icon = item.Icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setView(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={`relative inline-flex items-center gap-2 border-b-[3px] px-3 py-3 text-sm font-semibold transition-colors ${
                      active
                        ? 'border-marigold-500 text-ink-900'
                        : 'border-transparent text-ink-500 hover:border-line-strong hover:text-ink-900'
                    }`}
                  >
                    <span className="font-mono text-xs font-medium text-ink-400">
                      {item.index}
                    </span>
                    <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                    {item.label}
                    {item.key === 'hitl' && (
                      <span
                        aria-label={`${queueCount} tickets paused for approval`}
                        className={`tabular inline-flex min-w-5 items-center justify-center rounded-sm px-1.5 py-0.5 font-mono text-xs font-semibold ${
                          queueCount > 0
                            ? 'bg-marigold-500 text-ink-900'
                            : 'bg-ink-100 text-ink-600'
                        }`}
                      >
                        {queueCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>

          <div className="ml-auto flex items-center py-3">
            <span
              role="status"
              aria-live="polite"
              title={healthInfo.detail}
              className="inline-flex items-center gap-2 text-xs font-medium text-ink-600"
            >
              <span
                className={`h-2 w-2 shrink-0 ${healthInfo.dotClass}`}
                aria-hidden="true"
              />
              {healthInfo.label}
            </span>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-7 sm:px-6 lg:px-8 lg:py-9"
      >
        <div className={view === 'trace' ? '' : 'hidden'}>
          <SupportTraceView
            key={resetGeneration}
            refreshSignal={traceRefresh}
            onOpenHitl={() => setView('hitl')}
            onTicketUpdate={handleTicketUpdate}
          />
        </div>

        {view === 'hitl' && (
          <HitlConsoleView
            refreshSignal={hitlRefresh}
            onQueueChange={setQueueCount}
            onDecision={handleDecision}
            onOpenTrace={() => setView('trace')}
          />
        )}

        {view === 'inspector' && (
          <InspectorView
            refreshSignal={inspectorRefresh}
            onDataReset={handleDataReset}
          />
        )}
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-ink-500 sm:px-6 lg:px-8">
          <span>AegisOps AI, local-first operations desk</span>
          <span className="font-mono">
            Deterministic guardrails + hybrid RAG
          </span>
        </div>
      </footer>
    </div>
  );
}
