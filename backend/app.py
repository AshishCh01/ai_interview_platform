import sys
from pathlib import Path

_PROJECT_ROOT = str(Path(__file__).resolve().parent.parent)
if _PROJECT_ROOT not in sys.path:
    sys.path.insert(0, _PROJECT_ROOT)

from dotenv import load_dotenv

from backend.core.config import ENV_FILE, get_settings

load_dotenv(dotenv_path=ENV_FILE)

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from contextlib import asynccontextmanager

from backend.core.database import close_db, init_db
from backend.core.gemini_service import close_gemini_client
from backend.routers.auth_router import router as auth_router, hash_password
from backend.models import User
from backend.routers.user_router import router as user_router
from backend.routers.interview_router import router as interview_router
from backend.routers.coding_router import router as coding_router
from backend.routers.ai_interview_router import router as ai_interview_router, ws_router as ai_interview_ws_router
from backend.routers.resume_router import router as resume_router
from backend.routers.roadmap_router import router as roadmap_router
from backend.routers.job_matching_router import router as job_matching_router
from backend.routers.stories_router import router as stories_router

settings = get_settings()

@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize MongoDB connection and Beanie ODM
    await init_db()

    # Seed demo user so the demo credentials on the login page work out of the box
    DEMO_EMAIL = "demo@intellicode.ai"
    DEMO_PASSWORD = "demo1234"
    existing = await User.find_one(User.email == DEMO_EMAIL)
    if not existing:
        demo_user = User(
            email=DEMO_EMAIL,
            name="Demo User",
            hashed_password=hash_password(DEMO_PASSWORD),
        )
        await demo_user.insert()
        print(f"✅ Demo user seeded: {DEMO_EMAIL} / {DEMO_PASSWORD}")
    try:
        yield
    finally:
        await close_gemini_client()
        await close_db()


app = FastAPI(
    title="ProbeAI API",
    description="ProbeAI — AI-powered career prep platform with adaptive interviews, resume optimization, coding challenges & personalized roadmaps. Powered by Gemini AI.",
    version="2.0.0",
    lifespan=lifespan,
)

# ─── CORS ─────────────────────────────────────────────────────────────────────
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        settings.FRONTEND_URL.rstrip('/'),
        "http://localhost:5500",
        "http://127.0.0.1:5500",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
        "null",  # allows file:// opened pages during dev
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ─── Routers ──────────────────────────────────────────────────────────────────
app.include_router(auth_router)
app.include_router(user_router)
app.include_router(interview_router)
app.include_router(coding_router)
app.include_router(ai_interview_router)
app.include_router(ai_interview_ws_router)
app.include_router(resume_router)
app.include_router(roadmap_router)
app.include_router(job_matching_router)
app.include_router(stories_router)


@app.get("/", tags=["Health"])
def root():
    return {
        "message": "ProbeAI API is running 🚀",
        "platform": "ProbeAI — Smart Career Prep",
        "docs": "/docs",
        "redoc": "/redoc",
    }


@app.get("/health", tags=["Health"])
def health():
    return {"status": "ok"}
