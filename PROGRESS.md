# Progress

## Current Project Phase
Phase 1: Local-first implementation in progress (Tasks 1–3 complete; Task 4 pending discussion).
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

## Modified Files & Architecture Notes
- `backend/pyproject.toml`, `backend/app/config.py`: Python 3.12 project settings and env-driven configuration
- `backend/app/db/`: SQLite connection/schema helpers and idempotent DeshMart demo seed/reset
- `backend/app/engine/state.py`: versioned Pydantic `AgentState` + `TicketStatus` models
- `backend/app/engine/guardrails.py`: pure Python prompt-injection heuristic, policy validation, fraud score, gatekeeper routing
- `backend/tests/test_db_seed.py`, `backend/tests/test_guardrails.py`, `backend/tests/test_rag.py`: Task 1–3 tests (7 passing)
- `backend/data/policies/*.md`: structured DeshMart SOP corpus (7 policy blocks across 6 files)
- `backend/app/rag/`: tokenizer, frontmatter corpus loader, and Qdrant + BM25 + RRF hybrid retriever
- `AGENTS.md`: skill router corrected to match `.agents/skills/`
- `TECH_STACK.md`: full stack, constraints, and Phase 1 / Phase 2 goals recorded
- `PROGRESS.md`: current state and next steps
- `docs/superpowers/specs/2026-11-28-aegisops-ai-design.md`: target environment now Python 3.12
- `docs/superpowers/plans/2026-11-28-aegisops-ai-plan.md`: portable commands, relative spec link, installed skill references

## Known Issues / Blockers
- Live deployment deferred until the local build is complete (future options: Hugging Face Spaces Docker free tier, or Oracle Cloud Always Free for persistent data)
- Groq API key needed for live LLM calls; free tier limits (~30 RPM / 1k RPD) should be verified at deploy time
- Bangla/Banglish customer message support is unspecified; corpus and embedding model are English-centric

## Next Immediate Steps
- Review Task 3 output with user before Task 4 (AsyncGroq FinOps client + specialist agents)
- Continue remaining tasks one step at a time with discussion between tasks
- Plan free-tier live deployment after local completion
