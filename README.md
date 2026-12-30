# AegisOps AI

Local-first multi-agent customer support operations desk for DeshMart. AegisOps AI runs a typed five-stage decision pipeline—**Supervisor → Policy (Hybrid RAG) → Fraud → Gatekeeper → Execution**—with deterministic financial/fraud guardrails, human-in-the-loop approval, live SSE trace streaming, and FinOps telemetry.

Deterministic Python owns refund limits, delivery windows, fraud scoring, and gate decisions. The LLM only classifies, reasons over retrieved SOP excerpts, and writes customer copy; it cannot invent policy codes or approve payouts.

## What's included

- **Support Trace** — run 6 seeded demo scenarios or a custom request, watch all five stages stream live, inspect citations, fraud signals, I/O payloads, and token cost.
- **HITL Console** — review paused tickets against a frozen order snapshot, deterministic triggered reasons, fraud breakdown, and SOP citations; record Approve or Reject decisions with conflict handling.
- **Inspector** — browse SQLite orders, tickets and states, per-step audit logs, and outbox Email/SMS notifications; reset to the seeded demo state.
- **Hybrid RAG** — FastEmbed `bge-small-en-v1.5` dense retrieval + BM25 sparse retrieval fused with weighted RRF over the local SOP corpus.
- **Live-LLM evaluation** — 10 adversarial and end-to-end scenarios against real Groq, Hybrid RAG, and SQLite with a CLI/pytest scorecard.

## Stack

- **Backend:** Python 3.12, FastAPI, Pydantic v2, SQLite, pytest
- **Retrieval:** FastEmbed (ONNX, no PyTorch), `rank-bm25`, local Qdrant
- **LLM:** AsyncGroq `openai/gpt-oss-120b` (structured JSON outputs, bounded retries, FinOps metrics)
- **Frontend:** React 19, Vite, TypeScript, Tailwind CSS v4 (`pnpm`)

## Quick start

### Prerequisites

- Python 3.12 + [`uv`](https://docs.astral.sh/uv/)
- Node.js 20+ + `pnpm`

### 1. Backend setup

```bash
cd backend
uv venv --python 3.12
uv pip install -e ".[dev]"
cp .env.example .env
```

Edit `backend/.env` and set your Groq key:

```dotenv
GROQ_API_KEY=gsk_...
```

Keep `backend/` as the working directory when running backend commands; settings load `backend/.env` and relative `data/` paths from there.

Start the API:

```bash
cd backend
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```

On first launch the backend seeds `backend/data/aegis_ops.db` with 10 DeshMart orders and 2 prior tickets, then builds the local Qdrant collection under `backend/data/qdrant_db/`. The first run downloads the FastEmbed model, so it needs network access once; later runs are local.

### 2. Frontend setup

In a second terminal:

```bash
cd frontend
pnpm install
pnpm dev --host 127.0.0.1
```

Open <http://127.0.0.1:5173>. Vite proxies `/api` to `http://127.0.0.1:8000`.

### 3. Reset demo data

Use **Inspector → Reset Demo DB** in the UI, or:

```bash
curl -X POST http://127.0.0.1:8000/api/demo/reset
```

## Configuration

All variables are optional except `GROQ_API_KEY` for live LLM calls.

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | empty | Groq API key for live calls and `live_eval` |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Groq chat model |
| `GROQ_INPUT_COST_PER_1M` | `0.15` | USD per 1M prompt tokens |
| `GROQ_OUTPUT_COST_PER_1M` | `0.60` | USD per 1M completion tokens |
| `AEGIS_DB_PATH` | `data/aegis_ops.db` | SQLite database path |
| `AEGIS_QDRANT_PATH` | `data/qdrant_db` | Local Qdrant storage path |
| `AEGIS_POLICIES_DIR` | `data/policies` | SOP markdown corpus directory |

## Tests and evaluation

### Offline test suite

Fast deterministic unit/integration tests need no API key and never call Groq:

```bash
cd backend
.venv/bin/pytest -m "not live_eval" -v
```

Default `pytest` also excludes `live_eval` tests.

### Live-LLM adversarial evaluation

Requires a working `GROQ_API_KEY` in `backend/.env`. Runs 10 end-to-end scenarios against real AsyncGroq, Hybrid RAG, and isolated SQLite databases; prints pass/fail, latency, tokens, and cost. A full run uses roughly 45 Groq requests, so on the free tier (100 RPD, gradually refilled) run it before other live demos:

```bash
cd backend
.venv/bin/pytest -m live_eval -v -s
```

Or use the standalone scorecard CLI:

```bash
cd backend
.venv/bin/python -m tests.eval_suite
```

Scenarios cover low-value auto-refund, high-value HITL approval, the exact BDT 5,000 / 5,001 boundary, expired-window rejections with exact SOP citations, high-fraud HITL rejection, in-transit reschedule, prompt-injection amount override, spoofed-policy injection, missing order ID, and double-refund guard.

### Frontend checks

```bash
cd frontend
pnpm exec tsc --noEmit
pnpm build
```

## Project structure

```text
backend/
  app/
    agents/          Supervisor, Policy, Fraud, Execution, Groq FinOps client
    api/             FastAPI REST + SSE routes
    db/              SQLite connection/schema, seed and reset
    engine/          AgentState, guardrails, orchestrator, SSE event bus
    rag/             SOP loader, tokenizer, Hybrid RAG retriever
  data/policies/     Structured DeshMart SOP corpus
  tests/             Offline test suite + eval_suite.py live benchmark
frontend/
  src/views/         Support Trace, HITL Console, Inspector
  src/components/    Pipeline, fraud gauge, FinOps bar, citations, badges
docs/superpowers/    Design spec and implementation plan
```

## Design notes

- **Guardrails stay deterministic:** the Policy agent can only use retrieved policy codes; window/status overrides, fraud score, auto-approval cap, and HITL routing are computed in Python.
- **Snapshots are frozen:** paused tickets review the exact order snapshot captured when the ticket was evaluated; resumes re-check live order state to prevent out-of-band double mutations.
- **Local-first demo mode:** single operator, no auth/RBAC. Runtime data (`backend/data/aegis_ops.db`, `backend/data/qdrant_db/`) and `.env` are gitignored.

More detail: [design spec](docs/superpowers/specs/2026-11-28-aegisops-ai-design.md) · [implementation plan](docs/superpowers/plans/2026-11-28-aegisops-ai-plan.md) · [progress log](PROGRESS.md)
