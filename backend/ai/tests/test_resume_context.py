"""Phase 3 tests: compact resume extraction, resume-aware topic planning, and prompt integration."""

import asyncio
import json

from backend.ai.prompts import build_system_prompt
from backend.ai.resume_context import (
    MAX_EXPERIENCE,
    MAX_PROJECTS,
    MAX_SKILLS,
    MAX_SUMMARY_CHARS,
    build_resume_aware_topics_plan,
    extract_compact_resume_context,
    load_user_resume_context,
)
from backend.ai.service import start_interview
from backend.core import gemini_service


def test_extract_compact_resume_context_parses_json_and_caps_size():
    huge_skills = [f"Skill{i}" for i in range(30)]
    huge_projects = [
        {"name": f"Project {i}", "description": "Built a distributed microservice platform " * 10}
        for i in range(10)
    ]
    huge_experience = [
        {"title": f"Software Engineer Intern {i}", "details": ["Implemented FastAPI endpoints " * 10]}
        for i in range(8)
    ]
    analysis_dict = {
        "skills": json.dumps(huge_skills),
        "technologies": json.dumps([{"name": "Redis", "category": "databases"}, {"name": "Skill0", "category": "languages"}]),
        "projects": json.dumps(huge_projects),
        "experience": json.dumps(huge_experience),
        "summary_text": "Experienced backend developer " * 30,
    }

    ctx = extract_compact_resume_context(analysis_dict)
    assert ctx is not None
    assert len(ctx["skills"]) == MAX_SKILLS
    assert len(ctx["projects"]) == MAX_PROJECTS
    assert len(ctx["experience"]) == MAX_EXPERIENCE
    assert len(ctx["summary"]) <= MAX_SUMMARY_CHARS

    # System prompt containing compact resume block stays reasonably sized
    sys_prompt = build_system_prompt("Google", "Backend Developer", "technical", "medium", ctx)
    assert "Candidate Resume Summary" in sys_prompt
    assert "Project 0" in sys_prompt
    assert len(sys_prompt) < 3000


def test_extract_compact_resume_context_handles_none_and_empty():
    assert extract_compact_resume_context(None) is None
    assert extract_compact_resume_context({"skills": "[]", "projects": "[]", "experience": "[]", "summary_text": ""}) is None


def test_load_user_resume_context_without_db_crash(monkeypatch):
    assert asyncio.run(load_user_resume_context(None)) is None

    # Mock Beanie ResumeAnalysis.find chain
    class _FakeQuery:
        def __init__(self, doc):
            self._doc = doc

        def sort(self, *args, **kwargs):
            return self

        async def first_or_none(self):
            return self._doc

    class _FakeField:
        def __eq__(self, other):
            return True

    fake_doc = type(
        "FakeAnalysis",
        (),
        {
            "skills": json.dumps(["Python", "Redis", "Docker"]),
            "technologies": json.dumps([{"name": "FastAPI"}]),
            "projects": json.dumps([{"name": "Realtime Chat", "description": "WebSocket server"}]),
            "experience": json.dumps([{"title": "Backend Intern", "details": ["Cut latency by 30%"]}]),
            "summary_text": "Backend engineer focused on APIs.",
        },
    )()

    from backend.ai import resume_context as rc_mod

    monkeypatch.setattr(rc_mod.ResumeAnalysis, "user_id", _FakeField(), raising=False)
    monkeypatch.setattr(rc_mod.ResumeAnalysis, "created_at", 1, raising=False)
    monkeypatch.setattr(rc_mod.ResumeAnalysis, "find", lambda *a, **k: _FakeQuery(fake_doc))

    ctx = asyncio.run(load_user_resume_context("user-123"))
    assert ctx is not None
    assert "Python" in ctx["skills"]
    assert "FastAPI" in ctx["skills"]
    assert "Realtime Chat" in ctx["project_names"]

    # No resume found case
    monkeypatch.setattr(rc_mod.ResumeAnalysis, "find", lambda *a, **k: _FakeQuery(None))
    assert asyncio.run(load_user_resume_context("user-none")) is None


def test_build_resume_aware_topics_plan_weights_resume_skills():
    pool = ["graph traversal", "dynamic programming", "cache design", "API rate limiting"]
    resume_ctx = {
        "skills": ["Redis", "Python", "FastAPI"],
        "projects": ["Distributed Rate Limiter: Built Redis Lua token bucket"],
        "project_names": ["Distributed Rate Limiter"],
        "experience": ["Backend Intern — Optimized caching layer"],
        "summary": "Backend engineer",
    }

    plan = build_resume_aware_topics_plan(
        topic_pool=pool,
        round_type="technical",
        company="Google",
        role="Backend Developer",
        resume_context=resume_ctx,
        max_questions=5,
    )
    assert sum(item["target_questions"] for item in plan) == 5
    topics = [item["topic"] for item in plan]
    assert topics[0].startswith("project architecture: Distributed Rate Limiter")
    assert "cache design" in topics

    # Without resume: falls back to default pool order
    default_plan = build_resume_aware_topics_plan(
        topic_pool=pool,
        round_type="technical",
        company="Google",
        role="Backend Developer",
        resume_context=None,
        max_questions=5,
    )
    assert sum(item["target_questions"] for item in default_plan) == 5
    assert default_plan[0]["topic"] == "graph traversal"


def test_start_interview_wires_resume_into_prompt_and_handles_missing_resume(monkeypatch):
    captured = {}

    async def fake_text(prompt: str, system_instruction: str = None):
        captured["system"] = system_instruction or ""
        captured["prompt"] = prompt
        return "Tell me about scaling your Realtime Chat architecture."

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_text_response", fake_text)

    from backend.ai import service as svc_mod

    async def fake_loader(uid):
        if uid == "with-resume":
            return {
                "skills": ["Python", "WebSockets", "Redis"],
                "projects": ["Realtime Chat: Built WebSocket server"],
                "project_names": ["Realtime Chat"],
                "experience": ["SDE Intern — Built async APIs"],
                "summary": "Backend builder",
            }
        return None

    monkeypatch.setattr(svc_mod, "load_user_resume_context", fake_loader)

    # User WITH resume
    res_with = asyncio.run(
        start_interview(
            session_id="s-with",
            round_type="technical",
            target_company="Google",
            target_role="Backend Developer",
            user_id="with-resume",
            max_questions=4,
        )
    )
    assert res_with["has_resume"] is True
    assert "Realtime Chat" in captured["system"]
    assert "Redis" in captured["system"]
    assert res_with["topic"].startswith("project architecture: Realtime Chat")

    # User WITHOUT resume in fallback mode
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    res_without = asyncio.run(
        start_interview(
            session_id="s-without",
            round_type="technical",
            target_company="Google",
            target_role="SDE",
            user_id="no-resume",
            max_questions=4,
        )
    )
    assert res_without["has_resume"] is False
    assert res_without["source"] == "fallback"
    assert res_without["question"]
