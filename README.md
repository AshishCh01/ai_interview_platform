# ProbeAI

> A full-stack agentic AI interview preparation platform built with FastAPI, LangGraph, React, shadcn/ui, MongoDB, and Google Gemini.

---

## What It Does

- **Agentic AI Mock Interviews** with explicit LangGraph state transitions (`easy` / `medium` / `hard` adaptation, hints, topic switching, resume-aware topic plans, WebSocket token streaming + REST fallback, voice input/TTS, and trajectory summary reports).
- **Resume Upload, Analysis & Optimization** with PDF parsing, ATS scoring, company-specific optimization (`FAANG`, `Classic ATS`, `Minimal`, `Executive`), HTML template preview, resume-grounded interview questions, and PDF export.
- **Coding Prep & Workspace** with curated company-tagged DSA problems, hints, optimal complexity analysis, DSA roadmap, company tracks, bookmarks, and a lazy-loaded Monaco scratchpad *(in-browser execution/judging not enabled; external judge links provided)*.
- **Personalized Preparation Roadmaps** built from coding, resume, and interview analytics with MongoDB persistence, daily task checkboxes, milestone checkpoints, and topic resources.
- **AI Job Matching Engine** for ranked company compatibility, hiring probability factor breakdown, skill gap analysis, INR compensation estimates, multi-company comparison, and saved targets.
- **Delivery Practice Tools**:
  - **Emotion Lab**: Client-side webcam facial expression tracking (lazy-loaded `face-api.js`) with explicit camera permission handling.
  - **Speech Confidence**: Browser speech recognition with live WPM pacing trends, filler word highlighting, pause monitoring, and delivery summary.

---

## Tech Stack

**Backend**
- Python 3.13+
- FastAPI + WebSockets (`uvicorn`)
- LangGraph (`StateGraph` adaptive interview agent in `backend/ai/`)
- MongoDB + Beanie ODM (`pymongo.AsyncMongoClient`)
- JWT authentication (with MongoDB-backed refresh token revocation) + Google OAuth
- Google Gemini (`google-genai`) with rule-based fallback
- ReportLab / xhtml2pdf for resume PDF generation

**Frontend**
- React 19 + TypeScript + Vite 8
- Tailwind CSS v4 + **shadcn/ui** (Radix primitives, accessible ARIA/keyboard patterns, light/dark themes)
- **Geist Variable** (`@fontsource-variable/geist`) + **Lucide React** icons
- **Recharts** (via shadcn `chart`) for radar, bar, and area analytics
- Lazy-loaded **Monaco Editor** (`@monaco-editor/react`) & client-side **face-api.js**
- Browser Web Speech API (STT + TTS) & command palette (`Ctrl+K`)

---

## Local Setup & Run

### Prerequisites
- Python 3.11+ (tested with Python 3.13)
- Node.js 18+
- MongoDB (Atlas or local MongoDB)
- Google Gemini API key (optional — rule-based fallbacks work without a key)

### 1. Backend Setup
From the project root (`ai_interview_platform/`):

```powershell
python -m venv backend/venv
backend\venv\Scripts\activate      # Windows
# source backend/venv/bin/activate # macOS/Linux
pip install -r backend/requirements.txt
```

Create `backend/.env`:

```env
MONGODB_URI=your_mongodb_uri
SECRET_KEY=your_super_secret_key
ALGORITHM=HS256
ACCESS_TOKEN_EXPIRE_MINUTES=30
REFRESH_TOKEN_EXPIRE_DAYS=7
GEMINI_API_KEY=your_gemini_api_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
GOOGLE_CLIENT_ID=your-google-client-id
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_REDIRECT_URI=http://localhost:8000/auth/google/callback
FRONTEND_URL=http://localhost:5173
```

### 2. Frontend Setup

```powershell
cd frontend
npm install
cd ..
```

### 3. Run Locally (Two Terminals)

**Terminal 1 — Backend (from project root):**
```powershell
backend\venv\Scripts\activate
uvicorn backend.app:app --reload
```
API docs: `http://localhost:8000/docs`

**Terminal 2 — Frontend:**
```powershell
cd frontend
npm run dev
```
App URL: `http://localhost:5173`

*(Demo login seeded automatically on startup: `demo@intellicode.ai` / `demo1234`.)*

---

## Agentic Architecture (`backend/ai/`)

The AI interviewer runs as a stateful LangGraph `StateGraph` rather than a prompt-only loop:

```text
START ─▶ evaluate_answer ─▶ decide ─┬─▶ ask_harder         ─▶ END
                                    ├─▶ ask_easier_or_hint ─▶ END
                                    ├─▶ ask_same           ─▶ END
                                    ├─▶ switch_topic       ─▶ END
                                    └─▶ finish             ─▶ END
```

- `backend/ai/state.py` — `InterviewState` (`TypedDict`), difficulty normalization (`easy`/`medium`/`hard`), topic plans, and JSON round-trip helpers (`serialize_state`, `deserialize_state`).
- `backend/ai/prompts.py` — Company DNA profiles, role contexts, topic pools, action-aware prompt builders, and rule-based fallbacks.
- `backend/ai/resume_context.py` — Compact resume summary extractor and resume-weighted topic planner.
- `backend/ai/nodes.py` & `backend/ai/graph.py` — `evaluate_answer` (Gemini JSON + fallback), deterministic pure-Python `decide` policy, streaming-enabled question generation, and compiled `StateGraph`.
- `backend/ai/service.py` — Shared `start_interview()`, `next_turn()`, and `end_interview()` entry points called identically by REST and WebSocket routes.
- `backend/ai/metrics.py` — Per-turn latency, TTFT, score, difficulty, and action telemetry logger (JSONL + CSV).

---

## Project Structure

```text
ai_interview_platform/
├── backend/
│   ├── ai/                      # LangGraph agentic interview package + pytest suite
│   ├── auth/                    # JWT handlers, MongoDB token revocation, Google OAuth
│   ├── core/                    # Config (.env), MongoDB/Beanie setup, Gemini client + streaming
│   ├── data/                    # Static coding problems & interview question bank
│   ├── models/                  # Beanie ODM documents & Pydantic schemas
│   ├── routers/                 # FastAPI REST & WebSocket route handlers
│   ├── services/                # Resume, roadmap, job matching, PDF & compatibility wrappers
│   ├── templates/resume/        # Jinja2 HTML resume templates
│   ├── app.py                   # FastAPI entrypoint (uvicorn backend.app:app)
│   └── requirements.txt         # Pinned Python dependencies
├── frontend/
│   ├── public/                  # ProbeAI logos, favicons, manifest & OG preview image
│   ├── src/
│   │   ├── components/
│   │   │   ├── auth/            # Split auth layout & Google OAuth button
│   │   │   ├── layout/          # AppShell (sidebar, header, theme toggle, Ctrl+K palette)
│   │   │   ├── shared/          # PageHeader, MetricCard, StatusBadge, Empty/Error/Skeletons
│   │   │   └── ui/              # shadcn/ui primitives + Recharts ChartContainer
│   │   ├── config/              # Brand constants & navigation structure
│   │   ├── context/             # AuthContext & ThemeContext
│   │   ├── pages/               # Landing, Dashboard, AIInterviewRoom, Resume*, JobMatching, Roadmap, CodingProblems, Emotion/Confidence
│   │   └── services/api.js      # Auth fetch + error extractor + WebSocket helpers
│   └── package.json
├── scripts/                     # Brand asset generator, migration & E2E scripts
├── tests/                       # Repository architecture tests
└── README.md
```

---

## Main API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| POST | `/auth/register` | Register a new user |
| POST | `/auth/login` | Login and receive JWT tokens |
| POST | `/auth/refresh` | Refresh access token |
| POST | `/auth/logout` | Revoke refresh token (persisted in MongoDB) |
| POST | `/ai-interview/start` | Start an agentic AI interview session |
| POST | `/ai-interview/respond` | Submit an answer (REST fallback / agent turn) |
| POST | `/ai-interview/end` | Finalize interview & return trajectory summary |
| WS | `/ws/ai-interview/{session_id}` | Streaming interview WebSocket (first-message JWT auth) |
| POST | `/resume/upload` | Upload a PDF resume |
| POST | `/resume/{id}/analyze` | Analyze a resume with AI |
| POST | `/resume/{id}/optimize` | Generate optimized resume content |
| GET | `/resume/{id}/optimization/{opt_id}/pdf` | Download optimized resume PDF |
| GET | `/roadmap/latest` | Load the user's latest persisted roadmap & live readiness |
| GET | `/roadmap/generate` | Generate & persist a personalized study roadmap |
| PATCH | `/roadmap/{id}/tasks` | Toggle completion state for a daily roadmap task |
| POST | `/job-match/generate` | Generate company fit, skill gap & salary match report |

---

## Running Tests & Checks

```powershell
# Agent, graph, resume-context, REST & WebSocket tests
backend\venv\Scripts\python.exe -m pytest backend/ai/tests -v

# Repository structure & import integrity tests
backend\venv\Scripts\python.exe -m unittest tests/test_architecture.py

# Frontend TypeScript check & production build
cd frontend
npx tsc --noEmit
npm run build
```

---

## License

MIT License
