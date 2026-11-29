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


def test_load_user_resume_context_resume_id_ownership_and_use_resume_false(monkeypatch):
    from backend.ai import resume_context as rc_mod

    class _FakeField:
        def __init__(self, name):
            self.name = name

        def __eq__(self, other):
            return (self.name, other)

    stored = [
        type(
            "RA",
            (),
            {
                "resume_id": "res-a",
                "user_id": "user-a",
                "skills": json.dumps(["Rust", "Kafka"]),
                "technologies": "[]",
                "projects": json.dumps([{"name": "Stream Engine", "description": "Low-latency pipeline"}]),
                "experience": "[]",
                "summary_text": "Systems dev",
            },
        )(),
        type(
            "RA",
            (),
            {
                "resume_id": "res-b",
                "user_id": "user-b",
                "skills": json.dumps(["Go"]),
                "technologies": "[]",
                "projects": "[]",
                "experience": "[]",
                "summary_text": "Other user",
            },
        )(),
    ]

    class _FakeQuery:
        def __init__(self, items):
            self._items = items

        def sort(self, *a, **k):
            return self

        async def first_or_none(self):
            return self._items[0] if self._items else None

    def fake_find(*filters):
        matched = []
        for doc in stored:
            if all(getattr(doc, k) == v for k, v in filters):
                matched.append(doc)
        return _FakeQuery(matched)

    monkeypatch.setattr(rc_mod.ResumeAnalysis, "resume_id", _FakeField("resume_id"), raising=False)
    monkeypatch.setattr(rc_mod.ResumeAnalysis, "user_id", _FakeField("user_id"), raising=False)
    monkeypatch.setattr(rc_mod.ResumeAnalysis, "created_at", 1, raising=False)
    monkeypatch.setattr(rc_mod.ResumeAnalysis, "find", fake_find)

    # Own resume_id loads cleanly
    own = asyncio.run(load_user_resume_context("user-a", resume_id="res-a"))
    assert own is not None
    assert "Rust" in own["skills"]
    assert "Stream Engine" in own["project_names"]

    # Other user's resume_id blocked by ownership check
    other = asyncio.run(load_user_resume_context("user-a", resume_id="res-b"))
    assert other is None

    # Unanalyzed resume_id returns None cleanly
    missing = asyncio.run(load_user_resume_context("user-a", resume_id="res-no-analysis"))
    assert missing is None

    # use_resume=False skips lookup completely
    skipped = asyncio.run(load_user_resume_context("user-a", resume_id="res-a", use_resume=False))
    assert skipped is None


def test_custom_skills_fallback_and_student_intern_calibration(monkeypatch):
    from backend.ai.prompts import build_scoring_prompt
    from backend.ai.resume_context import build_custom_skills_context
    from backend.ai.state import create_initial_state

    # Custom skills fallback context personalizes topic plan
    ctx = build_custom_skills_context(["Python", "SQL", "Python", "  "])
    assert ctx == {
        "skills": ["Python", "SQL"],
        "projects": [],
        "project_names": [],
        "experience": [],
        "summary": "",
    }

    plan = build_resume_aware_topics_plan(
        topic_pool=["caching", "sql joins", "binary trees"],
        round_type="technical",
        resume_context=ctx,
        max_questions=4,
    )
    assert plan[0]["topic"] == "applied skills: Python, SQL"
    assert sum(p["target_questions"] for p in plan) == 4

    # Student / intern defaults to easy difficulty when no explicit/company difficulty is given
    st_state = create_initial_state(
        session_id="stu-1",
        round_type="technical",
        topic_pool=["arrays"],
        experience_level="student_intern",
    )
    assert st_state["experience_level"] == "student_intern"
    assert st_state["difficulty"] == "easy"

    sys_prompt = build_system_prompt(None, "Intern", "technical", "easy", ctx, experience_level="student_intern")
    assert "Student / Intern" in sys_prompt
    assert "CS fundamentals" in sys_prompt

    score_prompt = build_scoring_prompt(
        round_type="technical",
        question="Explain hash maps.",
        answer="They map keys to buckets.",
        experience_level="student_intern",
    )
    assert "student / intern" in score_prompt.lower()
    assert "multi-year production" in score_prompt.lower()

    # start_interview with use_resume=False + custom_skills + student_intern
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    res = asyncio.run(
        start_interview(
            session_id="stu-2",
            round_type="technical",
            user_id="user-with-resume",
            use_resume=False,
            experience_level="student_intern",
            custom_skills=["Python", "React"],
            max_questions=3,
        )
    )
    assert res["difficulty"] == "easy"
    assert res["experience_level"] == "student_intern"
    assert res["resume_source"] == "custom_skills"
    assert res["has_resume"] is True
    assert res["topic"].startswith("applied skills: Python, React")


def test_docx_extraction_and_pydantic_structured_parsing(monkeypatch, tmp_path):
    import docx
    from backend.services import resume_ai_engine as rae

    # 1. Create a real .docx resume with paragraphs + table
    doc = docx.Document()
    doc.add_paragraph("Alex Rivera")
    doc.add_paragraph("Skills: Python, FastAPI, Docker")
    tbl = doc.add_table(rows=1, cols=2)
    tbl.cell(0, 0).text = "Project: ProbeAI"
    tbl.cell(0, 1).text = "Built LangGraph interview engine"
    docx_path = tmp_path / "sample_resume.docx"
    doc.save(str(docx_path))

    extracted = rae.extract_text_from_resume(str(docx_path))
    assert "Alex Rivera" in extracted
    assert "Python, FastAPI, Docker" in extracted
    assert "ProbeAI" in extracted

    # Unsupported extension raises ValueError
    try:
        rae.extract_text_from_resume(str(tmp_path / "bad.txt"))
        raise AssertionError("Expected ValueError for unsupported file extension")
    except ValueError:
        pass

    # 2. Gemini Pydantic structured parsing primary path
    async def fake_gemini_json(prompt: str, system_instruction: str = None):
        return {
            "summary": "Backend engineer experienced in Python and FastAPI.",
            "skills": ["Python", "FastAPI", "Docker"],
            "technologies": [{"name": "Python", "category": "languages"}],
            "experience": [{"title": "Backend Intern | Acme | 2025", "details": ["Built REST APIs"]}],
            "projects": [{"name": "ProbeAI", "description": "LangGraph interviewer", "technologies": ["Python"]}],
            "education": [{"degree": "B.Tech CS", "institution": "State Univ", "year": "2026"}],
            "certifications": ["AWS CCP"],
            "achievements": ["Hackathon Winner"],
        }

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_json_response", fake_gemini_json)
    parsed_gem = asyncio.run(rae.extract_resume_sections_structured(extracted))
    assert parsed_gem["parse_source"] == "gemini"
    assert parsed_gem["skills"] == ["Python", "FastAPI", "Docker"]
    assert parsed_gem["projects"][0]["name"] == "ProbeAI"
    assert parsed_gem["raw_text"] == extracted

    # 3. Fallback to regex parser when Gemini fails or is disabled
    async def fail_gemini(*args, **kwargs):
        raise RuntimeError("API error")

    monkeypatch.setattr(gemini_service, "generate_json_response", fail_gemini)
    parsed_fb = asyncio.run(rae.extract_resume_sections_structured("Skills\nPython, Docker\n"))
    assert parsed_fb["parse_source"] == "fallback"
    assert "Python" in parsed_fb["skills"]


def test_job_description_prompt_wiring_and_topic_alignment(monkeypatch):
    resume_ctx = {
        "skills": ["Python", "FastAPI", "SQL"],
        "projects": ["API Gateway: Built FastAPI proxy"],
        "project_names": ["API Gateway"],
        "experience": [],
        "summary": "Backend dev",
    }
    jd = "Looking for a Backend Engineer skilled in Python, FastAPI, Redis, and Kubernetes microservices."

    plan = build_resume_aware_topics_plan(
        topic_pool=["binary trees", "caching strategies", "microservices patterns"],
        round_type="technical",
        resume_context=resume_ctx,
        max_questions=5,
        job_description=jd,
    )
    topics = [item["topic"] for item in plan]
    assert any("JD requirements & gap probe" in t for t in topics)

    sys_prompt = build_system_prompt(
        company="Google",
        role="Backend Developer",
        round_type="technical",
        difficulty="medium",
        resume_context=resume_ctx,
        experience_level="fresher",
        job_description=jd,
    )
    assert "Target Job Description Requirements" in sys_prompt
    assert "Matched skills: python, fastapi" in sys_prompt
    assert "Potential gaps to probe: redis, kubernetes" in sys_prompt

    captured = {}

    async def fake_text(prompt: str, system_instruction: str = None):
        captured["system"] = system_instruction or ""
        return "How would you use Redis to cache API responses?"

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_text_response", fake_text)

    res = asyncio.run(
        start_interview(
            session_id="jd-1",
            round_type="technical",
            resume_context=resume_ctx,
            job_description=jd,
            max_questions=4,
        )
    )
    assert res["has_job_description"] is True
    assert "Target Job Description Requirements" in captured["system"]
    assert res["state"]["job_description"] == jd
