# Progress

## Current Project Phase
Phase 1: Local-first implementation complete (Tasks 1–8 implemented; final default-model live-eval rerun pending Groq free-tier quota refill).
Phase 1 goal: portfolio / GitHub / resume showcase; live deployment deferred until the local build is complete.
Phase 2 (later): commercialization with extra features and polish.

## Completed Features & Tasks
- Reviewed design spec and implementation plan end-to-end
- Fixed `AGENTS.md` skill router mismatch: `accessibility` -> `accessibility-engineering`
- Aligned docs: Python 3.12, removed missing `superpowers:*` skill references, replaced hardcoded local paths with portable `uv` / `pnpm` commands
- Populated `TECH_STACK.md` from the spec/plan
- Task 1: backend scaffolding, settings, SQLite schema (WAL + FK), and DeshMart seed/reset layer (`2 passed`)
- Task 2: typed `AgentState` models + deterministic guardrails (fraud, gatekeeper, window/status overrides, injection heuristic) (`3 passed`)
- Task 3: DeshMart SOP corpus (7 policy codes), code/number-preserving BM25 tokenizer, Hybrid RAG retriever (FastEmbed `bge-small-en-v1.5` + local Qdrant + BM25 + weighted RRF) (`2 passed`; full offline suite `7 passed`)
- Task 4: AsyncGroq FinOps client (`openai/gpt-oss-120b`, JSON mode, bounded retries) + specialist agents (`SupervisorAgent`, `PolicyAgent`, `FraudAgent`, `ExecutionAgent`) with prompt isolation, citation validation, deterministic fraud/window overrides, and idempotent order/outbox execution (`6 passed`; full offline suite `13 passed`). Live Groq smoke verified: ORD-1001 auto-refunded with 2 notifications, ORD-1002 paused for HITL (`tokens=4234`, `cost=$0.001425`)
- Task 5: async DAG orchestrator (`Supervisor → Policy → Fraud → Gatekeeper → Execution`), per-ticket SSE event bus, sequential audit log steps, CAS HITL resume in SQLite, safe failed-state rollback, and out-of-band mutation guard (`5 passed`; full offline suite `18 passed`)
- Early live 10-scenario orchestrator eval (real Groq `openai/gpt-oss-120b` + Hybrid RAG, temp SQLite DB): **10/10 passed** — auto refund, HITL approve/reject, 5,000/5,001 threshold, expired windows, reschedule, both prompt-injection cases, missing order, double-refund guard
- Task 6: FastAPI REST + SSE API and lifespan wiring — health, 6 scenario presets, async ticket creation (202), SSE live streaming + persisted audit-log replay with immediate terminal/paused close, ticket detail, oldest-first HITL queue, CAS decision (200/409), inspector snapshot, demo reset, and local Vite CORS (`4 passed`; full offline suite `22 passed`)
- Task 7: React 19 + Vite 8 + TypeScript 7 + Tailwind v4 3-view UI under `frontend/` — Support Trace (6 scenario presets, order ID + message form, live named-SSE 5-stage pipeline with expandable I/O payloads, FinOps bar, citations, fraud gauge, resolution card); HITL Console (oldest-first queue, frozen order snapshot, triggered reasons, fraud breakdown, citations, reviewer note, Approve/Reject with 409/error handling and auto-refresh); Inspector (Orders, Tickets & States, Audit Logs, Outbox Notifications with formatted Email/SMS cards, two-step Reset Demo DB). Verified `pnpm exec tsc --noEmit` exit 0 and `pnpm build` exit 0 (`dist/` generated), plus Vite dev-server `/api` proxy smoke checking `/api/health` and seeded inspector snapshot (`10` orders, `2` prior tickets). Offline backend suite still `22 passed`.
- Post-Task 7 UI redesign — "Dispatch Ledger" visual direction replacing the card-heavy UI: flat ruled-paper operations desk, Barlow Condensed display + IBM Plex Sans/Mono, deep bottle-green ink scale with marigold accents, flat 5-column pipeline strip, segmented fraud readout, divided HITL queue/dossier, editorial inspector metric band, and quieter left-aligned empty states. Removed dotted-grid/shadows/nested cards/pills/tracked uppercase eyebrows; raised minimum text to 12px and fixed contrast issues. Added `@fontsource/barlow-condensed`. Verified with `pnpm exec tsc --noEmit`, `pnpm build`, headless Chrome CDP screenshots of all views (desktop + 390px mobile, empty + populated flows), automated desktop/mobile contrast & overflow audit (`0` issues), and Impeccable `detect` URL + source scans (`0` anti-patterns). Offline backend suite still `22 passed`.
- Task 8: added `backend/tests/eval_suite.py` — 10-scenario Spec §8.2 live-LLM benchmark (`live_eval` marker) + `python -m tests.eval_suite` CLI scorecard with pass/fail, latency, tokens, and USD cost; isolated per-scenario SQLite reset, real `TicketOrchestrator`, `GroqLLMClient`, and `HybridPolicyRetriever`; added `README.md` and pytest marker separation (`python_files = ["test_*.py", "eval_suite.py"]`, default `-m "not live_eval"`). Strengthened Policy prompt for deterministic borderline/action selection. Offline suite `22 passed`; every scenario passed against live Groq `openai/gpt-oss-20b` across targeted/full runs. Full default `openai/gpt-oss-120b` 10/10 rerun is pending Groq free-tier RPD refill after quota exhaustion.
- README & screenshots: rebuilt root `README.md` into a project showcase with badges, table of contents, three UI screenshots, Mermaid architecture diagram, decision-pipeline/guardrail tables, full setup/config instructions, API overview, test/eval commands, project structure, design principles, and honest limitations. Captured `docs/screenshots/support-trace.png` (auto-approved refund trace), `hitl-console.png` (high-fraud paused escalation), and `inspector.png` (orders snapshot) from the running local app. Because Groq free-tier RPD was still exhausted, screenshots were produced through a temporary local OpenAI-compatible stub for LLM responses while the real FastAPI app, orchestrator, Hybrid RAG, guardrails, SSE UI, and SQLite remained in use; no application code changed, demo DB was reset to seeded state, and all local servers were stopped. Verified local README links and offline suite `22 passed`.

## Modified Files & Architecture Notes
- `backend/pyproject.toml`, `backend/app/config.py`: Python 3.12 project settings and env-driven configuration
- `backend/app/db/`: SQLite connection/schema helpers and idempotent DeshMart demo seed/reset
- `backend/app/engine/state.py`: versioned Pydantic `AgentState` + `TicketStatus` models
- `backend/app/engine/guardrails.py`: pure Python prompt-injection heuristic, policy validation, fraud score, gatekeeper routing
- `backend/tests/test_db_seed.py`, `backend/tests/test_guardrails.py`, `backend/tests/test_rag.py`, `backend/tests/test_agents.py`, `backend/tests/test_hitl_state.py`, `backend/tests/test_api.py`: Task 1–6 tests (22 passing)
- `backend/tests/eval_suite.py`: Task 8 10-scenario live-LLM pytest benchmark + CLI scorecard; `README.md`: setup/run/test documentation and UI screenshots under `docs/screenshots/` (`support-trace.png`, `hitl-console.png`, `inspector.png`)
- `backend/data/policies/*.md`: structured DeshMart SOP corpus (7 policy blocks across 6 files)
- `backend/app/rag/`: tokenizer, frontmatter corpus loader, and Qdrant + BM25 + RRF hybrid retriever
- `backend/app/agents/`: Groq FinOps LLM client and Supervisor / Policy / Fraud / Execution specialist agents
- `backend/app/engine/events.py`, `backend/app/engine/orchestrator.py`: per-ticket SSE pub/sub bus and typed async DAG orchestrator with CAS HITL pause/resume
- `backend/app/api/routes.py`, `backend/app/main.py`: CORS-enabled FastAPI REST + SSE routes, replayed trace streaming, HITL/inspector/reset endpoints, and lifespan wiring for SQLite seeding, Hybrid RAG, and orchestrator construction
- `frontend/` (React/Vite/TypeScript/Tailwind v4, `pnpm`): app shell (`src/App.tsx`, `src/main.tsx`), API + named-SSE client (`src/api/client.ts`), typed Pydantic-mirror contracts (`src/types/aegis.ts`), design tokens/typography (`src/index.css`), shared UI components (`src/components/`: `StatusBadge`, `FinOpsBar`, `FraudGauge`, `CitationCard`, `AgentPipeline`), formatting helpers (`src/lib/format.ts`), and views (`src/views/`: `SupportTraceView`, `HitlConsoleView`, `InspectorView`); `/api` proxied to `127.0.0.1:8000` via `vite.config.ts`; added `@fontsource/barlow-condensed` in `package.json`/`pnpm-lock.yaml`
- `AGENTS.md`: skill router corrected to match `.agents/skills/`
- `TECH_STACK.md`: full stack, constraints, and Phase 1 / Phase 2 goals recorded
- `PROGRESS.md`: current state and next steps
- `docs/superpowers/specs/2026-11-28-aegisops-ai-design.md`: target environment now Python 3.12
- `docs/superpowers/plans/2026-11-28-aegisops-ai-plan.md`: portable commands, relative spec link, installed skill references

## Known Issues / Blockers
- Live deployment deferred until the local build is complete (future options: Hugging Face Spaces Docker free tier, or Oracle Cloud Always Free for persistent data)
- Groq API key needed for live LLM calls; current free tier for `openai/gpt-oss-120b` is 100 RPD with gradual refill (~1 request/14m after exhaustion), and `eval_suite.py` uses roughly 45 requests per full run
- Task 8 full default-model live rerun pending Groq quota refill; implementation and 20b live scenario validation are complete
- Bangla/Banglish customer message support is unspecified; corpus and embedding model are English-centric
- UI regression checks can use headless Chrome (`/usr/bin/google-chrome-stable`) via CDP and the local Impeccable CLI (`/home/miskat/.impeccable/bin/0.1.51/impeccable`); no Playwright MCP is configured

## Next Immediate Steps
- When Groq `openai/gpt-oss-120b` quota is available, run `cd backend && .venv/bin/pytest -m live_eval -v -s` for the final 10/10 scorecard and update this log
- Plan free-tier live deployment after local completion
