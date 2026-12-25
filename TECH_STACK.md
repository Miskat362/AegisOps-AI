# Tech Stack

## Project Type
Fullstack local-first multi-agent operations platform (FastAPI backend + React SPA + Hybrid RAG pipeline).
Phase 1 goal: local-first portfolio / GitHub / resume showcase; live deployment planned after the local build is complete.
Phase 2 (later): commercialization, additional features, and production hardening.

## Languages & Frameworks
- Backend: Python 3.12 (managed via `uv`), FastAPI, Pydantic v2, `sqlite3`, `pytest`, `pytest-asyncio`
- Retrieval: ONNX `fastembed` (`BAAI/bge-small-en-v1.5`), `rank-bm25`, local `qdrant-client`
- LLM: `AsyncGroq` (`openai/gpt-oss-120b`) with structured JSON outputs
- Frontend: React 19 + Vite + TypeScript, strictly via `pnpm`

## Database, Auth & APIs
- SQLite (`data/aegis_ops.db`) in WAL mode with foreign keys enabled
- Local persistent Qdrant (`data/qdrant_db`), initialized once with content-hash change detection
- REST + SSE (`GET /api/tickets/{id}/stream`)
- Auth: none in v1 (single-operator local/demo mode); RBAC and multi-tenant support deferred to Phase 2

## UI / Styling
- Tailwind CSS + `lucide-react`
- 3-view Operations Command Center: Support & Live Trace, HITL Console, DB & Outbox Inspector

## Strict Coding Conventions
- Zero PyTorch/CUDA dependencies; must fit a 4GB RAM Linux environment
- Financial, time-window, fraud, and gate decisions stay in pure Python; LLM only classifies/reasons/generates copy
- Structured JSON outputs, bounded retries, per-call token/latency/cost telemetry
- TDD via `pytest`; `live_eval` marker separated from offline tests
- Conventional commits; `pnpm` for frontend, `uv` for Python
