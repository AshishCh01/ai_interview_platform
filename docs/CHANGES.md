# Changes & Architecture Log

This document tracks changes, design decisions, and measured baselines as we evolve the AI Interview Platform into a stateful LangGraph agent with WebSocket streaming.

---

## Phase 0: Exploration, Local Setup & Baseline

### 1. Repository Verification (Differences from `ANTIGRAVITY_PLAN.md`)
- `backend/core/gemini_service.py` (instead of `backend/gemini_service.py`) — currently hardcodes `model="gemini-3.8-flash"` and uses `google-genai==3.6.1`.
- `backend/services/ai_engine.py` (instead of `backend/ai_engine.py`).
- `backend/routers/ai_interview_router.py` exposes `/ai-interview/start`, `/ai-interview/respond`, `/ai-interview/end`, `/ai-interview/history`, `/ai-interview/analytics`, and `/ai-interview/companies` (note: `README.md` mentions `/ai-interview/session/start`, which does not match the router).
- `frontend/src/services/api.js` (instead of `frontend/src/api.js`).
- `backend/requirements.txt` is already UTF-8 encoded (not UTF-16) and already includes `xhtml2pdf==0.2.29` (though `Authlib` is not listed, `google-auth` is used).
- `frontend/src/App.jsx` imports `CodingProblems` but has no route for `CodingSession.jsx` (which calls `/coding/run` and `/coding/submit`).
- `frontend/src/main.jsx` wraps `<App />` in `<StrictMode>`, so `AIInterviewRoom.jsx`'s `useEffect(() => { startSession(); }, [])` will double-invoke `/ai-interview/start` in React dev mode unless guarded.

### 2. Local Setup & Fixes Made
- **Fixed `backend/core/database.py` (Beanie 2.2.0 + Motor incompatibility):**
  - `beanie==2.2.0` calls `database.client.append_metadata(_DRIVER_METADATA)`, which crashes against `motor==3.7.1`'s `AsyncIOMotorClient` with `TypeError: MotorDatabase object is not callable`.
  - Replaced `AsyncIOMotorClient` with `pymongo.AsyncMongoClient` (the async client Beanie 2.2.0 expects) and added conditional `tlsCAFile=certifi.where()` for `mongodb+srv://` / TLS URIs.
- **Frontend dependencies:** Ran `npm install` in `frontend/` (73 packages installed). `npm run build` passes (`vite build` in 633ms), and `vite` dev server serves HTTP 200 on `http://localhost:5173`.
- **Existing tests:** `python -m unittest tests/test_architecture.py` passes (6/6 tests).
- **FastAPI app:** Imports cleanly and `GET /health` returns `200 {"status": "ok"}`.

### 3. Blockers / Environmental Notes Found in Phase 0
1. **MongoDB Atlas unreachable (`TLSV1_ALERT_INTERNAL_ERROR`):** The Atlas URI in `backend/.env` (`ac-fuirdjj-shard-*.yjorb7h.mongodb.net:27017`) fails at the TLS handshake (`[SSL: TLSV1_ALERT_INTERNAL_ERROR]`), which typically indicates the current machine's IP is not allowlisted in MongoDB Atlas Network Access (or the cluster is paused). No local `mongod` is installed and Docker Desktop is not running, so `uvicorn` lifespan (`init_db()`) cannot connect to MongoDB until Atlas IP access is enabled or a local MongoDB instance is started.
2. **Hardcoded `gemini-3.8-flash` returning `503 UNAVAILABLE`:** In `backend/core/gemini_service.py`, `gemini-3.8-flash` currently returns `503 UNAVAILABLE` ("high demand"), causing `google-genai`'s built-in `tenacity` retry loop to block for >24–60s before failing. `gemini-3.5-flash` succeeds but takes ~42.8s on a full interview prompt due to default thinking budget, whereas `gemini-3.5-flash-lite` responds in ~1.5–7.4s (and `gemini-3.6-flash` responds in ~3.4s on short prompts).

### 4. Phase 0 Baseline Measurements
Measured directly against `backend/services/ai_engine.py` (`company="Google"`, `role="SDE"`, `round_type="technical"`, `difficulty="Hard"`), starting an interview (Q1) and running 3 answer turns:
- Turn 1 answer: graph SCC/BFS/DFS answer (`O(V+E)`)
- Turn 2 answer: `"I am not really sure about that."`
- Turn 3 answer: Redis cluster sliding-window/token-bucket rate limiter answer

#### Run A: Live Gemini (`gemini-3.5-flash-lite`, bounded retries via `ai_engine` prompts)
*(Used `gemini-3.5-flash-lite` because `gemini-3.8-flash` returned 503 UNAVAILABLE after 24.571s even with 2 retry attempts, and `gemini-3.5-flash` took 42.758s just for Q1.)*

| Step | Score | Score Latency | Next-Q Latency | Total Turn Latency | Observed Behaviour |
|---|---:|---:|---:|---:|---|
| Start (Q1) | — | — | 7.435 s | **7.435 s** | Asked a hard Google-scale DAG cycle-detection question |
| Turn 1 | 15/100 | 4.839 s | 2.253 s | **7.093 s** | Despite 15/100, jumped to a hard distributed DP scheduling question (`dynamic programming` pool) — no hint or difficulty drop |
| Turn 2 | 0/100 | 1.437 s | 1.496 s | **2.933 s** | Despite 0/100 (`"not really sure"`), jumped to a hard lock-free concurrent Trie question (`trie structures` pool) — no hint or easier question |
| Turn 3 | 0/100 | 1.361 s | 1.459 s | **2.820 s** | Candidate answered about rate limiting (out of sync with Trie Q3); jumped to consistent-hashing hot-key mitigation |

#### Run B: Rule-Based Fallback (`HAS_GEMINI = False`)
| Step | Score | Total Turn Latency | Observed Behaviour |
|---|---:|---:|---|
| Start (Q1) | — | **0.000 s** | `COMPANY_FALLBACKS["Google"]["technical"][0]` |
| Turn 1 | 39/100 | **0.000 s** | Static keyword + length scorer; cycles `COMPANY_FALLBACKS` by index |
| Turn 2 | 31/100 | **0.000 s** | Static scorer; no hint or difficulty adaptation |
| Turn 3 | 38/100 | **0.000 s** | Static scorer; cycles `COMPANY_FALLBACKS` by index |

**Key Baseline Takeaway:** The current loop simply cycles through `TOPIC_POOLS` by `(question_num - 1) % len(topics)` regardless of score, never adjusts difficulty programmatically, and provides no hints or topic switching logic — confirming why an explicit LangGraph state machine is needed in Phases 1–2.

---

## Phase 1: Created `backend/ai/` Package & Wrapped `ai_engine.py`

### 1. Changes Made
- **Added `GEMINI_MODEL` configuration and streaming support:**
  - [backend/core/config.py](file:///e:/ai_interview_platform/backend/core/config.py): Added `GEMINI_MODEL: str = "gemini-3.5-flash-lite"` (configurable via `backend/.env`) because `gemini-3.8-flash` was returning `503 UNAVAILABLE` and `gemini-3.5-flash` took ~42.8 s on Q1.
  - [backend/core/gemini_service.py](file:///e:/ai_interview_platform/backend/core/gemini_service.py): Configured `HttpRetryOptions(attempts=2)` so transient 503s fail fast to fallback instead of stalling 60 s, wired `DEFAULT_MODEL = settings.GEMINI_MODEL`, and added `stream_text_response()` using `client.aio.models.generate_content_stream(...)` for Phase 4 WebSocket streaming.
- **Installed dependencies & updated [backend/requirements.txt](file:///e:/ai_interview_platform/backend/requirements.txt):**
  - Installed `langgraph==1.2.24` and `pytest==9.2.0` in `backend/venv` and pinned them in `backend/requirements.txt`.
- **Created `backend/ai/` package:**
  - `backend/ai/__init__.py`: Exports `InterviewState`, `DIFFICULTY_LEVELS`, `create_initial_state`, `start_interview`, `next_turn`, `end_interview`.
  - `backend/ai/state.py`: Defines `InterviewState` (`TypedDict`), `DIFFICULTY_LEVELS` (`easy`, `medium`, `hard`), `normalize_difficulty()`, `step_difficulty()`, `build_default_topics_plan()`, and `create_initial_state()`.
  - `backend/ai/prompts.py`: Holds canonical `COMPANY_PROFILES`, `ROLE_PROFILES`, `TOPIC_POOLS`, `COMPANY_FALLBACKS`, prompt builders (`build_system_prompt`, `build_question_prompt`, `build_scoring_prompt`), and fallbacks (`fallback_question`, `fallback_score`).
  - `backend/ai/nodes.py`: Implements `evaluate_answer`, deterministic `decide`, `ask_harder`, `ask_easier_or_hint`, `ask_same`, `switch_topic`, and `finish`.
  - `backend/ai/graph.py`: Compiles the LangGraph `StateGraph(InterviewState)` (`START -> evaluate_answer -> decide -> (ask_harder | ask_easier_or_hint | ask_same | switch_topic | finish) -> END`).
  - `backend/ai/metrics.py`: `TurnMetric` and `MetricsLogger` writing per-turn telemetry to JSONL and CSV.
  - `backend/ai/service.py`: Stateless entry points `start_interview()`, `next_turn()`, and `end_interview()`.
  - `backend/ai/tests/`: Initial pytest suite (`test_package.py`).
- **Wrapped [backend/services/ai_engine.py](file:///e:/ai_interview_platform/backend/services/ai_engine.py):**
  - Turned `ai_engine.py` into a thin backwards-compatible wrapper re-exporting profiles, prompt builders, and fallback scorers from `backend.ai.prompts` while keeping `generate_question()` and `score_answer()` working for existing routers until Phase 4.

### 2. Design Notes (Simple Choices)
- Kept `InterviewState` as a JSON-serializable `TypedDict` (plain dicts/lists/primitives) instead of complex nested objects so it can be stored directly inside `AIInterviewSession` in MongoDB in Phase 2/4.
- Kept `decide` deterministic in pure Python (no LLM call for routing) with explicit thresholds: `score >= 70` increments `good_streak`, `score < 40` increments `weak_streak`, middle scores reset both streaks.

---

## Phase 2: LangGraph Agent Graph, Decision Rules & Persistence

### 1. Changes Made
- **Refined `decide` rule precedence in [backend/ai/nodes.py](file:///e:/ai_interview_platform/backend/ai/nodes.py):**
  - Flow per turn: `START -> evaluate_answer -> decide -> (ask_harder | ask_easier_or_hint | ask_same | switch_topic | finish) -> END`.
  - Streak-based difficulty updates (`2 × score >= 70` raises `easy -> medium -> hard`; `2 × score < 40` lowers `hard -> medium -> easy` or gives a hint at `easy`) are computed **before** checking topic switches so an earned promotion/demotion is preserved when moving to the next topic.
  - Added mastery-based early topic switch when `2` consecutive strong answers occur at `hard` difficulty and another topic remains in `topics_plan`.
  - Added `force_end` support alongside `question_num >= max_questions` budget termination.
  - Tracked `action_history` across turns.
- **Added state serialization helpers in [backend/ai/state.py](file:///e:/ai_interview_platform/backend/ai/state.py) and [backend/ai/service.py](file:///e:/ai_interview_platform/backend/ai/service.py):**
  - `serialize_state()` and `deserialize_state()` ensure clean JSON round-trips between turns so the FastAPI server stays stateless.
- **Extended Beanie models in [backend/models/documents.py](file:///e:/ai_interview_platform/backend/models/documents.py):**
  - Added `max_questions`, `current_topic`, `difficulty_history`, and `agent_state` to `AIInterviewSession`.
  - Added optional `topic`, `difficulty`, and `action` metadata to `AIInterviewMessage`.
- **Added Phase 2 tests in [backend/ai/tests/test_graph.py](file:///e:/ai_interview_platform/backend/ai/tests/test_graph.py):**
  - Covers difficulty promotion (`easy -> medium -> hard`), demotion & hint at `easy`, middle-score streak reset, topic budget switching, early mastery switching, question-budget & `force_end` termination, pure-Python `decide`, JSON round-trip persistence, Gemini-exception fallback, and `AIInterviewSession`/`AIInterviewMessage` fields.

### 2. Decision Table
| Condition (evaluated in `decide`) | Difficulty Change | Action / Node |
|---|---|---|
| `force_end` or `question_num >= max_questions` | Unchanged | `finish` (`should_end=True`) |
| `asked_per_topic[topic] >= target_questions` (and next topic exists) | Applies any earned streak step first | `switch_topic` |
| `good_streak >= 2` at `hard` (and next topic exists) | Stays `hard` | `switch_topic` (mastery) |
| `good_streak >= 2` (and staying on topic) | `+1` (`easy -> medium -> hard`) | `ask_harder` |
| `weak_streak >= 2` (and staying on topic) | `-1` (`hard -> medium -> easy`) or hint at `easy` | `ask_easier_or_hint` |
| Otherwise (`40 <= score < 70` or streak == 1) | Unchanged | `ask_same` |

---

## Phase 3: Resume-Aware Questions (No Vector Database)

### 1. Changes Made
- **Created [backend/ai/resume_context.py](file:///e:/ai_interview_platform/backend/ai/resume_context.py):**
  - `extract_compact_resume_context()` converts `ResumeAnalysis` (JSON-string or parsed lists) into a bounded, prompt-safe summary (max 12 skills/technologies, 4 projects, 3 experience items, 240-char summary) without embeddings or a vector DB.
  - `load_user_resume_context(user_id)` queries the user's latest `ResumeAnalysis` from MongoDB and safely returns `None` when none exists.
  - `build_resume_aware_topics_plan()` scores the company/round topic pool against the candidate's resume skills and target role, injects a resume-anchored topic (`project architecture: <project>`, `applied skills: ...`, or `experience deep-dive: ...`), and allocates `max_questions` across topics. Falls back to the default topic plan if no resume is present.
- **Updated [backend/ai/prompts.py](file:///e:/ai_interview_platform/backend/ai/prompts.py), [backend/ai/nodes.py](file:///e:/ai_interview_platform/backend/ai/nodes.py), and [backend/ai/service.py](file:///e:/ai_interview_platform/backend/ai/service.py):**
  - `_format_resume_block()` injects the compact resume summary into the system prompt cleanly while keeping prompt size small.
  - `fallback_question()` generates tailored fallback questions for resume-anchored topics even when Gemini is unavailable.
  - `start_interview()` accepts `user_id` (and optional `resume_context`), loads the resume summary automatically, builds the resume-weighted topic plan, and reports `has_resume` in its response.
- **Added Phase 3 tests in [backend/ai/tests/test_resume_context.py](file:///e:/ai_interview_platform/backend/ai/tests/test_resume_context.py).**

---

## Phase 4: Wired REST & WebSocket API with Streaming

### 1. Changes Made
- **Added streaming event callbacks inside the LangGraph pipeline ([backend/ai/nodes.py](file:///e:/ai_interview_platform/backend/ai/nodes.py), [backend/ai/service.py](file:///e:/ai_interview_platform/backend/ai/service.py)):**
  - `next_turn()` accepts `on_event` and `stream=True` via LangGraph `RunnableConfig`, so **both** REST and WebSocket share the exact same `service.next_turn()` / `interview_graph.ainvoke()` path.
  - Emits `status` -> `feedback` -> `decision` -> `status` -> `token` (via `gemini_service.stream_text_response()`) and records `ttft_ms` (time to first token) in `metrics`. Falls back cleanly to a single `question_done` when Gemini is unavailable.
- **Updated [backend/routers/ai_interview_router.py](file:///e:/ai_interview_platform/backend/routers/ai_interview_router.py) & [backend/app.py](file:///e:/ai_interview_platform/backend/app.py):**
  - Updated `/ai-interview/start`, `/ai-interview/respond`, and `/ai-interview/end` to call `backend/ai/service.py`, persist `agent_state` in `AIInterviewSession`, and include `difficulty`, `topic`, `action`, `action_reason`, `streak`, `should_end`, and trajectory summary fields (`difficulty_history`, `action_history`, `topics_covered`).
  - Added WebSocket endpoint `ws_router` at `/ws/ai-interview/{session_id}` (mounted in `backend/app.py`).
  - **First-message JWT auth**: expects `{"type": "auth", "token": "<jwt>"}` as the first frame (never in URL), closes with `4001` on invalid/missing token and `4004` if session is missing or belongs to another user.
  - **Reconnect restoration**: on connect/reconnect, sends `session_state` with restored message history, current question, difficulty, topic, and streaks from MongoDB.
- **Added Phase 4 tests in [backend/ai/tests/test_api_and_ws.py](file:///e:/ai_interview_platform/backend/ai/tests/test_api_and_ws.py)** covering REST lifecycle + auth, WebSocket auth rejection + ownership, multi-turn streaming event order, reconnect restoration, and Gemini-unavailable fallback.

---

## Phase 5: Wired React Frontend (`AIInterviewRoom.jsx` & `api.js`)

### 1. Changes Made
- **Updated [frontend/src/services/api.js](file:///e:/ai_interview_platform/frontend/src/services/api.js):**
  - Added `getWsUrl(path)` to derive `ws://`/`wss://` URLs from `API`.
  - Added `ensureFreshAccessToken()` so WebSocket auth can silently refresh an expired JWT once before failing.
- **Updated [frontend/src/pages/AIInterviewRoom.jsx](file:///e:/ai_interview_platform/frontend/src/pages/AIInterviewRoom.jsx):**
  - Guarded `startSession()` against React `<StrictMode>` double-mount invocation and forwarded `max_questions` from query params.
  - Added primary WebSocket client (`/ws/ai-interview/{session_id}`) with first-message JWT auth, live `status` indicators, incremental `token` streaming into the active AI bubble, and automatic reconnect (up to 3 attempts) with seamless REST `/ai-interview/respond` fallback if WebSocket drops or cannot connect.
  - Displayed live `currentTopic`, normalized `currentDifficulty` badge, `hasResume` badge, connection status pill (`Live WS` / `Reconnecting…` / `REST Mode`), agent decision banner (`agentNote` + streaks), and an **End** button.
  - Preserved Web Speech API mic input and TTS spoken output (triggered on `question_done` once streaming finishes).
  - Added an **Adaptive Difficulty Path** and **Topics Covered** summary in the end-of-interview results screen alongside per-answer topic/difficulty badges.






---

## Phase 6: Automated Tests & End-to-End Verification

### 1. Changes Made
- **Expanded [backend/ai/tests/test_api_and_ws.py](file:///e:/ai_interview_platform/backend/ai/tests/test_api_and_ws.py):**
  - Added WebSocket `ping`/`pong`, missing-token auth rejection, empty-answer non-fatal error handling, explicit `end` command, and existing-router smoke checks (`/health`, `/ai-interview/companies`, `/coding/roadmap`, `/coding/company-paths`, `/roadmap/topics`, `/roadmap/companies`, `/users/me`).
- **Created [scripts/e2e_interview_run.py](file:///e:/ai_interview_platform/scripts/e2e_interview_run.py):**
  - Runs a scripted 6-turn mixed-quality interview against the full FastAPI app + MongoDB + Gemini (`--transport ws` or `--transport rest`) and prints per-turn latency, TTFT, token count, score, action, difficulty, and topic path.

### 2. Measured Scripted 6-Turn E2E WebSocket Run (`Google` / `SDE` / `technical` / `easy`)
| Turn | Total Latency | TTFT | Tokens | Score | Action -> Difficulty | Topic |
|---|---:|---:|---:|---:|---|---|
| Start (Q1) | 2281.2 ms | — | — | — | `start -> easy` | `graph traversal` |
| Turn 1 | 6238.7 ms | 5905.2 ms | 5 | 40 | `ask_same -> easy` | `graph traversal` |
| Turn 2 | 5128.4 ms | 4404.3 ms | 6 | 0 | `switch_topic -> easy` | `dynamic programming` |
| Turn 3 | 7007.8 ms | 6348.0 ms | 9 | 5 | `ask_same -> easy` | `dynamic programming` |
| Turn 4 | 4855.0 ms | 4294.7 ms | 7 | 5 | `switch_topic -> easy` | `trie structures` |
| Turn 5 | 2699.1 ms | 2113.5 ms | 4 | 5 | `ask_same -> easy` | `trie structures` |
| Turn 6 | 1813.8 ms | n/a | 0 | 10 | `finish -> easy` | `trie structures` |

*(Note: Live browser click-through via Chrome DevTools MCP could not attach because Chrome remote debugging was not enabled on the machine; live HTTP/WebSocket verification against running `uvicorn` + `vite` dev servers passed across `/auth/login`, `/ai-interview/start`, `/ws/ai-interview/{id}`, `/coding/problems`, `/coding/analytics`, `/roadmap/topics`, `/roadmap/generate`, `/resume/list`, `/job-match/history`, and `http://localhost:5173/`.)*

### 3. Live Chrome Browser E2E Verification & StrictMode Fix
- **Bug found & fixed in [frontend/src/pages/AIInterviewRoom.jsx](file:///e:/ai_interview_platform/frontend/src/pages/AIInterviewRoom.jsx):**
  - Under React `<StrictMode>`, the first mount cleanup set `unmountedRef.current = true`, and the remount did not reset `unmountedRef.current = false`, causing `connectWebSocket()` to exit early and stay on `Connecting…` (falling back to REST). Added `unmountedRef.current = false;` at the start of the mount effect.
- **Re-verified in Chrome (`http://localhost:5173/ai-interview/technical?questions=3`):**
  - Header immediately showed **`Live WS`**.
  - 3-question live interview scored `95`, `95`, `90` (`93.3` avg), demonstrated real-time streaming, `🔥 Strong streak: 1`, difficulty escalation (`Medium → Medium → Hard`), topic switch (`binary trees → hash maps`), and the `Adaptive Difficulty Path` summary screen with **zero console errors**.
  - Existing pages (`/resume`, `/job-matching`, `/roadmap`, `/coding`) all loaded cleanly via the navbar.

---

## Phase 8: Cleanup & Documentation (Completed before Phase 7)

### 1. Changes Made
- **Fixed dead `/coding/run` & `/coding/submit` calls in [frontend/src/pages/CodingSession.jsx](file:///e:/ai_interview_platform/frontend/src/pages/CodingSession.jsx):**
  - Removed the unimplemented Run/Submit buttons and replaced them with a direct external LeetCode practice link (matching [CodingProblems.jsx](file:///e:/ai_interview_platform/frontend/src/pages/CodingProblems.jsx)).
- **Fixed hardcoded coding totals in [backend/routers/roadmap_router.py](file:///e:/ai_interview_platform/backend/routers/roadmap_router.py):**
  - `_gather_user_data()` now computes `total_problems`, `easy`, `medium`, and `hard` totals and solved counts directly from `PROBLEMS` in `backend/data/coding_problems.py`.
- **Persisted revoked refresh tokens in MongoDB:**
  - Added `RevokedToken` Beanie document to [backend/models/documents.py](file:///e:/ai_interview_platform/backend/models/documents.py).
  - Added async `revoke_refresh_token()` and `verify_refresh_token_async()` in [backend/auth/jwt_handler.py](file:///e:/ai_interview_platform/backend/auth/jwt_handler.py) (with in-memory fallback when DB is uninitialized).
  - Updated `/auth/refresh` and `/auth/logout` in [backend/routers/auth_router.py](file:///e:/ai_interview_platform/backend/routers/auth_router.py) to use the MongoDB-backed revocation helpers.
- **Audited [backend/requirements.txt](file:///e:/ai_interview_platform/backend/requirements.txt):**
  - Confirmed UTF-8 encoding, `xhtml2pdf==0.2.29` is present, `Authlib` is absent, and removed unused `motor==3.7.1`.
- **Accessibility polish:** Added `id`/`name` attributes to the search input in [CodingProblems.jsx](file:///e:/ai_interview_platform/frontend/src/pages/CodingProblems.jsx) and answer textarea in [AIInterviewRoom.jsx](file:///e:/ai_interview_platform/frontend/src/pages/AIInterviewRoom.jsx).
- **Updated [README.md](file:///e:/ai_interview_platform/README.md):**
  - Added concise local setup/run commands, documented the `backend/ai/` LangGraph architecture and REST/WebSocket endpoints, and removed Render deployment instructions.
- **Added Phase 8 tests** in [backend/ai/tests/test_api_and_ws.py](file:///e:/ai_interview_platform/backend/ai/tests/test_api_and_ws.py) for `roadmap_router` coding totals and MongoDB-backed `RevokedToken` persistence.
- **Added root `sys.path` bootstrap in [backend/app.py](file:///e:/ai_interview_platform/backend/app.py)** and anchored upload output paths in [backend/routers/resume_router.py](file:///e:/ai_interview_platform/backend/routers/resume_router.py) and [backend/services/resume_pdf_generator.py](file:///e:/ai_interview_platform/backend/services/resume_pdf_generator.py) to `PROJECT_ROOT`, so `uvicorn app:app --reload` works from inside `backend/` as well as `uvicorn backend.app:app --reload` from the project root.

---

## GitHub Issues #11–#15 Cleanup Pass
- **#11 (`roadmap_router.py`):** Replaced `.split(",")` with `extract_compact_resume_context()` so JSON-encoded `ResumeAnalysis.skills` are parsed cleanly.
- **#12 (`ai_interview_router.py`):** Added per-session `asyncio.Lock` (`WeakValueDictionary`) guarding WebSocket `answer` turns (returning `in_progress` if concurrent) and REST `/respond`.
- **#13 (`schemas.py`, `documents.py`, `resume_ai_engine.py`, `requirements.txt`):** Migrated Pydantic `class Config:` -> `ConfigDict`, `datetime.utcnow` -> `datetime.now(timezone.utc)`, and `PyPDF2` -> `pypdf` (0 pytest deprecation warnings).
- **#14 (`documents.py`):** Added MongoDB TTL index (`expireAfterSeconds=0`) on `RevokedToken.expires_at`.
- **#15 (`App.jsx`, removed `CodingSession.jsx`):** Added `React.lazy()` + `Suspense` route splitting (reducing main JS chunk from ~613 kB to 240 kB) and deleted unrouted `CodingSession.jsx`.

---

## Phase 7: Metrics & Evaluation  _(added 2026-11-30 02:41 UTC)_

### Summary

Added `scripts/benchmark_metrics.py` to run deterministic per-turn telemetry
collection over both REST and WebSocket transports for three interview personas
(strong, weak, mixed).  Results are written to `docs/metrics/interview_metrics.jsonl`
and `docs/metrics/interview_metrics.csv` via `backend.ai.metrics.MetricsLogger`.
The script also regenerates `docs/results.md` with real measured latency and
trajectory tables.

### Key metrics collected per turn
- `total_latency_ms` (wall-clock)
- `eval_latency_ms` / `gen_latency_ms` (from service response)
- `ttft_ms` (time-to-first-token, WebSocket only)
- `topic`, `difficulty`, `score`, `action`

### LangGraph interview agent state machine

```mermaid
stateDiagram-v2
    [*] --> IDLE
    IDLE --> GENERATE_QUESTION : start_interview()
    GENERATE_QUESTION --> WAIT_FOR_ANSWER : question streamed
    WAIT_FOR_ANSWER --> EVALUATE_ANSWER : candidate submits answer
    EVALUATE_ANSWER --> DECIDE : score computed
    DECIDE --> GENERATE_QUESTION : continue (escalate / maintain / deescalate)
    DECIDE --> END : finished (max_questions reached or action=finish)
    END --> [*]
```

### Files changed
- `scripts/benchmark_metrics.py` _(new)_
- `docs/metrics/interview_metrics.jsonl` _(generated)_
- `docs/metrics/interview_metrics.csv` _(generated)_
- `docs/results.md` _(updated — placeholders replaced)_
- `docs/CHANGES.md` _(this entry)_
