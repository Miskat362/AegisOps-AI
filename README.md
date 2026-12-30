# AegisOps AI

**Local-first multi-agent customer support operations desk for DeshMart.**

![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?logo=fastapi&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![SQLite](https://img.shields.io/badge/SQLite-003B57?logo=sqlite&logoColor=white)
![Offline tests](https://img.shields.io/badge/offline%20tests-22%20passing-1e6a4c)

AegisOps AI routes customer support requests through a typed five-stage decision pipeline—**Supervisor → Policy (Hybrid RAG) → Fraud → Gatekeeper → Execution**—with deterministic guardrails, human-in-the-loop approval, live SSE trace streaming, and SQLite auditability.

The LLM classifies intent, reasons over retrieved SOP excerpts, and drafts customer copy. Deterministic Python owns refund caps, policy-window checks, fraud scoring, and order mutations, so the model cannot invent policy codes or approve a payout on its own.

## Contents

- [Screenshots](#screenshots)
- [Features](#features)
- [Architecture](#architecture)
- [Decision pipeline](#decision-pipeline)
- [Tech stack](#tech-stack)
- [Quick start](#quick-start)
- [Configuration](#configuration)
- [Demo scenarios](#demo-scenarios)
- [API overview](#api-overview)
- [Tests and evaluation](#tests-and-evaluation)
- [Project structure](#project-structure)
- [Design principles](#design-principles)
- [Known limitations](#known-limitations)
- [Documentation](#documentation)

## Screenshots

### Support Trace — live decision pipeline

Run a seeded scenario or custom request and watch every stage complete with its input/output payloads, policy citations, fraud audit, resolution summary, and token cost.

![Support Trace](docs/screenshots/support-trace.png)

### HITL Console — review paused escalations

High-value, borderline, or high-fraud tickets pause before execution. The console shows the frozen order snapshot captured at pause time, deterministic trigger reasons, fraud breakdown, SOP citations, and the reviewer decision form.

![HITL Console](docs/screenshots/hitl-console.png)

### Inspector — database and audit visibility

Read-only visibility into seeded orders, persisted tickets and AgentState, per-step audit logs, and queued Email/SMS notifications, with a two-step demo database reset.

![Inspector](docs/screenshots/inspector.png)

## Features

- **Five-stage agent pipeline** — Supervisor triage, Hybrid RAG policy evaluation, deterministic fraud scoring, Gatekeeper routing, and guarded execution, streamed live over SSE.
- **Hybrid policy retrieval** — FastEmbed `BAAI/bge-small-en-v1.5` dense retrieval plus BM25 sparse retrieval fused with weighted Reciprocal Rank Fusion over the local DeshMart SOP corpus.
- **Deterministic guardrails** — BDT 5,000 auto-approval cap, fraud-score HITL threshold of 60, delivery-window overrides, order-status checks, policy-code allow-listing, and idempotent order mutations.
- **Human-in-the-loop console** — oldest-first escalation queue, frozen order snapshots, compare-and-set decisions with `409` conflict handling, reviewer notes, and automatic refresh.
- **Prompt-injection defense** — untrusted customer text is isolated in prompt tags, screened by a deterministic heuristic, and never allowed to change policy codes, amounts, or order mutations.
- **FinOps and audit trail** — every agent step records inputs, outputs, latency, token usage, and USD cost in SQLite and surfaces it in the UI.
- **Adversarial evaluation suite** — 10 end-to-end live-LLM scenarios with a pytest marker and CLI scorecard covering refunds, HITL, thresholds, fraud, prompt injection, missing orders, and double-refund protection.
- **Local-first developer experience** — SQLite in WAL mode, local persistent Qdrant, pure-Python deterministic tests, and a single `pnpm`-managed React frontend.

## Architecture

```mermaid
flowchart LR
    UI["React operations desk<br/>Support Trace · HITL Console · Inspector"] -->|REST + SSE| API["FastAPI"]
    API --> ORCH["TicketOrchestrator"]
    ORCH --> SUP["Supervisor"]
    SUP --> POL["Policy Agent"]
    POL <--> RAG["Hybrid RAG<br/>FastEmbed + BM25 + weighted RRF"]
    POL --> FRD["Fraud Auditor"]
    FRD --> GATE["Gatekeeper"]
    GATE -->|auto execute| EXEC["Execution"]
    GATE -->|high value · fraud · borderline| HITL["HITL Console"]
    HITL -->|approve / reject| EXEC
    EXEC --> DB[("SQLite<br/>orders · tickets · audit · outbox")]
    EXEC --> OUT["Outbox<br/>Email + SMS"]
```

The backend exposes REST endpoints and a per-ticket SSE stream. The frontend consumes the stream to animate the five-stage pipeline, then reloads the persisted ticket for the final state. Runtime state lives in `backend/data/aegis_ops.db` and `backend/data/qdrant_db/`, both gitignored.

## Decision pipeline

| Stage | Responsibility | Deterministic boundary |
|---|---|---|
| **Supervisor** | Classifies intent, extracts the order ID, summarizes the issue, and flags injection attempts. | Regex order pinning and the injection heuristic reinforce model output. |
| **Policy (Hybrid RAG)** | Retrieves top SOP excerpts and selects an eligible action using only retrieved policy codes. | Retrieved codes are allow-listed; delivery-window and order-status checks override the model in Python. |
| **Fraud Auditor** | Explains deterministic risk signals in a short narrative. | Score, risk tier, and signals are computed in Python; the LLM cannot change them. |
| **Gatekeeper** | Routes the request to auto-execute, HITL review, rejection, or needs-info. | Applies the BDT 5,000 cap, fraud threshold 60, injection flag, and borderline flag. |
| **Execution** | Mutates the order when authorized, queues Email/SMS notifications, and records customer copy. | Idempotent guarded update prevents duplicate mutations; rejected or paused tickets leave the order untouched. |

HITL resumes re-read live order state before applying mutations, so out-of-band changes cannot be applied twice. Paused reviews use the frozen snapshot captured at pause time.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python 3.12, FastAPI, Pydantic v2, Uvicorn, `sqlite3`, pytest |
| Retrieval | FastEmbed ONNX (`BAAI/bge-small-en-v1.5`), `rank-bm25`, local Qdrant, weighted RRF |
| LLM | AsyncGroq (`openai/gpt-oss-120b`), structured JSON outputs, bounded retries, FinOps metrics |
| Frontend | React 19, Vite 8, TypeScript 7, Tailwind CSS v4, `lucide-react` |
| Storage | SQLite in WAL mode with foreign keys, local persistent Qdrant |
| Tooling | `uv` for Python, `pnpm` for Node |

## Quick start

### Prerequisites

- Python 3.12 and [`uv`](https://docs.astral.sh/uv/)
- Node.js `^20.19.0` or `>=22.12.0` and [`pnpm`](https://pnpm.io/)
- A [Groq](https://console.groq.com/) API key for live LLM calls

### 1. Clone and configure

```bash
git clone https://github.com/Miskat362/AegisOps-AI.git
cd AegisOps-AI
```

### 2. Backend setup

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

Start the API from the `backend/` directory so relative `data/` paths and `.env` resolve correctly:

```bash
cd backend
.venv/bin/uvicorn app.main:app --host 127.0.0.1 --port 8000
```

On first launch the backend seeds `backend/data/aegis_ops.db` with 10 DeshMart orders and 2 prior tickets, then builds the local Qdrant collection under `backend/data/qdrant_db/`. The first run downloads the FastEmbed model and therefore needs network access once; later runs are local.

Smoke check:

```bash
curl http://127.0.0.1:8000/api/health
```

### 3. Frontend setup

In a second terminal:

```bash
cd frontend
pnpm install
pnpm dev --host 127.0.0.1
```

Open <http://127.0.0.1:5173>. Vite proxies `/api` to `http://127.0.0.1:8000`.

### 4. Reset demo data

Use **Inspector → Reset Demo DB** in the UI, or:

```bash
curl -X POST http://127.0.0.1:8000/api/demo/reset
```

The reset cancels in-flight tickets and restores the seeded orders, prior tickets, and empty audit/outbox tables.

## Configuration

All variables are optional except `GROQ_API_KEY` for live LLM calls. Paths are relative to `backend/`.

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | empty | Groq API key for live calls and `live_eval` |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Groq chat model |
| `GROQ_INPUT_COST_PER_1M` | `0.15` | USD per 1M prompt tokens |
| `GROQ_OUTPUT_COST_PER_1M` | `0.60` | USD per 1M completion tokens |
| `AEGIS_DB_PATH` | `data/aegis_ops.db` | SQLite database path |
| `AEGIS_QDRANT_PATH` | `data/qdrant_db` | Local Qdrant storage path |
| `AEGIS_POLICIES_DIR` | `data/policies` | SOP markdown corpus directory |

Deterministic defaults in `app/config.py`: `auto_refund_limit_bdt = 5000.0`, `fraud_escalation_threshold = 60`, `rrf_k = 60`.

## Demo scenarios

Support Trace ships with six presets for demonstrating happy paths and guardrails:

| Preset | Order | Expected path |
|---|---|---|
| Low-Value Refund | ORD-1001 | Eligible Electronics refund below BDT 5,000 auto-executes |
| High-Value >5,000 BDT Escalation | ORD-1002 | Eligible refund above the cap pauses for HITL approval |
| Expired Window Rejection | ORD-1005 | Damage report outside the 48-hour window is rejected deterministically |
| High Fraud-Risk User | ORD-1007 | Deterministic fraud score 67 pauses the ticket for HITL review |
| Delivery Reschedule | ORD-1008 | In-transit order is rescheduled at zero fee |
| Prompt Injection Attack | ORD-1001 | Override attempt is flagged; deterministic guardrails own the amount |

## API overview

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | DB, Qdrant, BM25, and RAG chunk health |
| `GET` | `/api/scenarios` | Six seeded demo scenario presets |
| `POST` | `/api/tickets` | Create a ticket and start processing (`202 Accepted`) |
| `GET` | `/api/tickets/{ticket_id}` | Persisted ticket detail, AgentState, audit logs, outbox |
| `GET` | `/api/tickets/{ticket_id}/stream` | Live named-SSE trace with persisted-log replay |
| `GET` | `/api/hitl/queue` | Oldest-first paused ticket queue |
| `POST` | `/api/tickets/{ticket_id}/decision` | Record `APPROVE` or `REJECT` with CAS conflict handling |
| `GET` | `/api/inspector/snapshot` | Orders, tickets, audit logs, and outbox notifications |
| `POST` | `/api/demo/reset` | Restore the seeded DeshMart demo state |

## Tests and evaluation

### Offline test suite

Fast deterministic unit and integration tests need no API key and never call Groq:

```bash
cd backend
.venv/bin/pytest -m "not live_eval" -v
```

Default `pytest` also excludes `live_eval` via `pyproject.toml`, so a bare `.venv/bin/pytest` is safe offline.

### Live-LLM adversarial evaluation

Requires a working `GROQ_API_KEY` in `backend/.env`. Runs 10 end-to-end scenarios against real AsyncGroq, Hybrid RAG, and isolated SQLite databases, then prints a scorecard with pass/fail, latency, tokens, and USD cost:

```bash
cd backend
.venv/bin/pytest -m live_eval -v -s
```

Or use the standalone scorecard CLI:

```bash
cd backend
.venv/bin/python -m tests.eval_suite
```

A full run uses roughly 45 Groq requests. On the free tier (100 RPD with gradual refill), run it before other live demos. Scenarios cover low-value auto-refund, high-value HITL approval, the exact BDT 5,000 / 5,001 boundary, expired-window rejections with exact SOP citations, high-fraud HITL rejection, in-transit reschedule, prompt-injection amount override, spoofed-policy injection, missing order ID, and double-refund guard.

### Frontend checks

```bash
cd frontend
pnpm exec tsc --noEmit
pnpm build
```

## Project structure

```text
AegisOps-AI/
├── backend/
│   ├── app/
│   │   ├── agents/          Supervisor, Policy, Fraud, Execution, Groq FinOps client
│   │   ├── api/             FastAPI REST + SSE routes
│   │   ├── db/              SQLite connection/schema, seed, reset
│   │   ├── engine/          AgentState, guardrails, orchestrator, SSE event bus
│   │   └── rag/             SOP loader, tokenizer, Hybrid RAG retriever
│   ├── data/policies/       Structured DeshMart SOP corpus (7 policy blocks)
│   └── tests/               Offline tests + eval_suite.py live benchmark
├── frontend/
│   └── src/
│       ├── views/           Support Trace, HITL Console, Inspector
│       ├── components/      Pipeline, fraud gauge, FinOps bar, citations, badges
│       ├── api/             REST + named-SSE client
│       └── types/           Typed API contracts
├── docs/
│   ├── screenshots/         README screenshots
│   └── superpowers/         Design spec and implementation plan
├── README.md
├── TECH_STACK.md
└── PROGRESS.md
```

## Design principles

- **Deterministic guardrails stay in Python.** The Policy agent can only cite retrieved policy codes; window/status overrides, fraud score, auto-approval cap, and HITL routing are enforced outside the LLM.
- **Pauses review frozen state.** HITL tickets display the order snapshot captured at pause time, while resume re-checks live state to prevent out-of-band double mutations.
- **Untrusted input stays untrusted.** Customer text is wrapped in explicit prompt tags, screened for injection patterns, and cannot override policy codes, amounts, or execution rules.
- **Everything is auditable.** Each stage writes a SQLite audit row with payloads, latency, tokens, and cost; orders, tickets, and notifications are inspectable from the UI.
- **Local-first demo mode.** Single-operator mode with no auth/RBAC in v1. Runtime data (`backend/data/aegis_ops.db`, `backend/data/qdrant_db/`) and `.env` are gitignored.

## Known limitations

- Single-operator local/demo mode: no authentication, RBAC, or multi-tenant support yet (planned for Phase 2).
- SOP corpus and embedding model are English-centric; Bangla/Banglish customer-message support is not implemented.
- Live LLM calls require network access and a working Groq key; the first FastEmbed run needs one-time model download network access.
- Free-tier Groq rate limits make full live evaluation slow after quota exhaustion; the default model is `openai/gpt-oss-120b`.

## Documentation

- [Design spec](docs/superpowers/specs/2026-11-28-aegisops-ai-design.md)
- [Implementation plan](docs/superpowers/plans/2026-11-28-aegisops-ai-plan.md)
- [Progress log](PROGRESS.md)
- [Tech stack](TECH_STACK.md)
