import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ClipboardList,
  Database,
  ShieldCheck,
} from 'lucide-react';
import { api } from './api/client';
import { HitlConsoleView } from './views/HitlConsoleView';
import { InspectorView } from './views/InspectorView';
import { SupportTraceView } from './views/SupportTraceView';
import type { HealthStatus } from './types/aegis';

type ViewKey = 'trace' | 'hitl' | 'inspector';

const NAV_ITEMS = [
  {
    key: 'trace',
    label: 'Support Trace',
    Icon: Activity,
  },
  {
    key: 'hitl',
    label: 'HITL Console',
    Icon: ClipboardList,
  },
  {
    key: 'inspector',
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
      label: 'Checking health',
      dotClass: 'bg-brand-200',
      detail: 'Contacting the backend health endpoint…',
    };
  }
  if (!reachable || !health) {
    return {
      label: 'API offline',
      dotClass: 'bg-danger-200',
      detail:
        'Cannot reach /api/health. Start the FastAPI backend on 127.0.0.1:8000.',
    };
  }
  if (health.status === 'ok') {
    return {
      label: 'System healthy',
      dotClass: 'bg-ok-200',
      detail: `DB ${health.db} · Qdrant ${health.qdrant} · BM25 ${health.bm25} · ${health.rag_chunks} RAG chunks`,
    };
  }
  return {
    label: 'System degraded',
    dotClass: 'bg-marigold-200',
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
        className="sr-only z-50 rounded-md bg-panel px-4 py-2 text-sm font-semibold text-brand-800 focus:not-sr-only focus:absolute focus:top-3 focus:left-3"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-40 border-b border-brand-800 bg-brand-900 text-white shadow-sm">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-x-6 gap-y-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-brand-500/60 bg-brand-800 text-marigold-200">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm leading-tight font-semibold tracking-tight">
                AegisOps AI
              </p>
              <p className="text-[11px] leading-tight text-brand-100/70">
                DeshMart Operations
              </p>
            </div>
          </div>

          <nav
            aria-label="Primary views"
            className="order-3 w-full sm:order-none sm:ml-4 sm:w-auto"
          >
            <div className="flex flex-wrap items-center gap-1 rounded-lg border border-brand-700 bg-ink-950/50 p-1">
              {NAV_ITEMS.map((item) => {
                const active = item.key === view;
                const Icon = item.Icon;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setView(item.key)}
                    aria-current={active ? 'page' : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-panel text-brand-900'
                        : 'text-brand-100/80 hover:bg-brand-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    {item.label}
                    {item.key === 'hitl' && (
                      <span
                        aria-label={`${queueCount} tickets paused for approval`}
                        className={`tabular ml-0.5 inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                          queueCount > 0
                            ? 'bg-marigold-500 text-ink-950'
                            : active
                              ? 'bg-brand-100 text-brand-800'
                              : 'bg-brand-800 text-brand-100/70'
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

          <div className="ml-auto flex items-center">
            <span
              role="status"
              aria-live="polite"
              title={healthInfo.detail}
              className="inline-flex items-center gap-2 rounded-full border border-brand-700 bg-ink-950/50 px-3 py-1.5 text-[11px] font-medium text-brand-50"
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${healthInfo.dotClass}`}
                aria-hidden="true"
              />
              {healthInfo.label}
            </span>
          </div>
        </div>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-[1480px] flex-1 px-4 py-6 sm:px-6 lg:px-8"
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

      <footer className="border-t border-line/80 py-4 text-center font-mono text-[10px] tracking-wide text-ink-400">
        AegisOps AI · local-first operations console · deterministic guardrails
        + hybrid RAG
      </footer>
    </div>
  );
}
