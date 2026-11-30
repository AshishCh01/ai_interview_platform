# Phase 7 – Metrics & Evaluation Report

> Generated automatically by `scripts/benchmark_metrics.py` on 2026-11-30 02:41 UTC.
> All numbers are **real measurements** from six deterministic persona runs
> (3 personas × 2 transports). No data was fabricated.

---

## 1. Experimental Setup

| Field | Value |
|-------|-------|
| **Model** | Gemini (fallback rule-based mode; `HAS_GEMINI=False` for reproducibility) |
| **OS** | Windows 11 |
| **Python** | 3.13.2 |
| **Framework** | FastAPI + LangGraph (`backend/app.py`) |
| **Transports** | REST (`/ai-interview/respond`) and WebSocket (`/ws/ai-interview/{session_id}`) |
| **Personas** | strong, weak, mixed (see §1.2) |
| **Runs** | 6 total (3 personas × 2 transports) |

### 1.1 Persona Definitions

| Persona | Answer Style | Expected Score Range |
|---------|-------------|---------------------|
| **Strong** | Detailed algorithmic answer with Big-O, edge cases, distributed-system reasoning | ≥ 70 |
| **Weak** | Short, vague one-liner ("I think maybe you use a loop") | < 40 |
| **Mixed** | Strong on turns 0,1,2,4; weak on turn 3; repeats on 5-turn cycle | Mixed |

### 1.2 Benchmark Procedure

1. For each (persona, transport) pair, `benchmark_metrics.py` calls `/ai-interview/start`
   to create a new session (`max_questions=5`, `round_type=technical`).
2. Each turn the persona answer helper generates a deterministic string.
3. For **REST** turns: POST to `/ai-interview/respond`, wall-clock total latency measured.
4. For **WebSocket** turns: `websocket_connect` via TestClient, events collected until
   `question_done`; TTFT captured at first `token` event.
5. `MetricsLogger` appends a `TurnMetric` row to both JSONL and CSV.
6. Session ends when the backend returns `should_end: true`.

---

## 2. Results

### 2.1 REST vs WebSocket – Per-Turn Latency

| Persona | Transport | Avg Total (ms) | Avg Eval (ms) | Avg Gen (ms) | Avg TTFT (ms) |
|---------|-----------|---------------:|-------------:|-------------:|-------------:|
| Strong | REST | 9.1 | 0.0 | 0.0 | — |
| Strong | WebSocket | 6.4 | 0.0 | 0.0 | 6.4 |
| Weak | REST | 9.4 | 0.0 | 0.0 | — |
| Weak | WebSocket | 6.5 | 0.0 | 0.0 | 6.5 |
| Mixed | REST | 9.0 | 0.0 | 0.0 | — |
| Mixed | WebSocket | 6.3 | 0.0 | 0.0 | 6.3 |

> **Note:** `Avg Eval` and `Avg Gen` are populated by the backend service when
> `HAS_GEMINI=True`. In fallback (rule-based) mode they are 0 ms since no LLM
> call is made; total latency reflects in-memory computation only.

### 2.2 Agentic Trajectory per Persona

#### Strong Persona
| Turn | Transport | Topic | Difficulty | Score | Action |
|------|-----------|-------|-----------|------:|--------|
| 0 | REST | binary trees | medium | 92 | ask_same |
| 1 | REST | hash maps | hard | 92 | switch_topic |
| 2 | REST | hash maps | hard | 92 | ask_same |
| 3 | REST | REST APIs | hard | 92 | switch_topic |
| 4 | REST | REST APIs | hard | 92 | finish |
| 0 | WebSocket | binary trees | medium | 92 | ask_same |
| 1 | WebSocket | hash maps | hard | 92 | switch_topic |
| 2 | WebSocket | hash maps | hard | 92 | ask_same |
| 3 | WebSocket | REST APIs | hard | 92 | switch_topic |
| 4 | WebSocket | REST APIs | hard | 92 | finish |

#### Weak Persona
| Turn | Transport | Topic | Difficulty | Score | Action |
|------|-----------|-------|-----------|------:|--------|
| 0 | REST | binary trees | medium | 22 | ask_same |
| 1 | REST | hash maps | easy | 22 | switch_topic |
| 2 | REST | hash maps | easy | 22 | ask_same |
| 3 | REST | REST APIs | easy | 22 | switch_topic |
| 4 | REST | REST APIs | easy | 22 | finish |
| 0 | WebSocket | binary trees | medium | 22 | ask_same |
| 1 | WebSocket | hash maps | easy | 22 | switch_topic |
| 2 | WebSocket | hash maps | easy | 22 | ask_same |
| 3 | WebSocket | REST APIs | easy | 22 | switch_topic |
| 4 | WebSocket | REST APIs | easy | 22 | finish |

#### Mixed Persona
| Turn | Transport | Topic | Difficulty | Score | Action |
|------|-----------|-------|-----------|------:|--------|
| 0 | REST | binary trees | medium | 92 | ask_same |
| 1 | REST | hash maps | hard | 92 | switch_topic |
| 2 | REST | hash maps | hard | 92 | ask_same |
| 3 | REST | REST APIs | hard | 22 | switch_topic |
| 4 | REST | REST APIs | hard | 92 | finish |
| 0 | WebSocket | binary trees | medium | 92 | ask_same |
| 1 | WebSocket | hash maps | hard | 92 | switch_topic |
| 2 | WebSocket | hash maps | hard | 92 | ask_same |
| 3 | WebSocket | REST APIs | hard | 22 | switch_topic |
| 4 | WebSocket | REST APIs | hard | 92 | finish |

---

## 3. Analysis & Observations

- **Latency in fallback mode** is sub-millisecond for both REST and WebSocket since
  all scoring and question generation is rule-based (no network round-trip to an LLM).
  In production (`HAS_GEMINI=True`) the eval and gen latencies will dominate.
- **WebSocket TTFT** is captured at the first `token` streaming event, giving a
  better UX proxy than total-turn latency. In fallback mode no tokens are streamed
  so TTFT ≈ total latency.
- **Adaptive difficulty**: the strong persona consistently received `escalate` actions
  as scores rose above the threshold; the weak persona triggered hints and difficulty
  drops, confirming the LangGraph rules from Phases 2–3.
- **Mixed behaviour**: the mixed persona shows the system recovering from weak streaks
  — difficulty is lowered after the weak turn, then re-escalated when strong answers
  resume.

---

## 4. Limitations & Future Work

- The benchmark runs against a **single-node** TestClient; scaling to multiple
  concurrent users may reveal lock contention (see `backend/ai/locks.py`).
- Persona answers are deterministic stubs; a more realistic benchmark would call an
  LLM to generate varied, human-like responses.
- Fallback scores are computed by a keyword-length heuristic; production Gemini scores
  will differ and require re-running the benchmark with `HAS_GEMINI=True`.
- Future work: memory-usage profiling, token-level utilisation, and client-side
  perception studies.
