"""Unit tests covering all 4 Tier 1 fixes:
1. Coding Workspace: solve toggle + analytics/roadmap reflection, draft/notes persistence, AI code review (Gemini + fallback)
2. AI Interview: max_questions=20, timed mode + duration_mins, dsa & system_design rounds
3. Practice Bank: idempotent seed_questions(), /interview/availability, AI top-up vs explicit truncation metadata, Gemini rubric grading + fallback
"""

from datetime import datetime, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient

from backend.ai import service as ai_service
from backend.ai.metrics import MetricsLogger
from backend.app import app
from backend.auth.dependencies import get_current_user
from backend.core import gemini_service
from backend.data.question_bank import QUESTIONS
from backend.routers import ai_interview_router, coding_router, interview_router


class _FieldExpr:
    def __init__(self, name: str):
        self.name = name

    def __eq__(self, other):
        return ("eq", self.name, other)

    def __neg__(self):
        return ("desc", self.name)


class _FakeQuery:
    def __init__(self, docs: list):
        self._docs = list(docs)

    def sort(self, key):
        if isinstance(key, tuple) and key[0] == "desc":
            field = key[1]
            self._docs.sort(key=lambda d: getattr(d, field), reverse=True)
        else:
            field = key.name if hasattr(key, "name") else str(key)
            self._docs.sort(key=lambda d: getattr(d, field))
        return self

    def limit(self, n: int):
        self._docs = self._docs[:n]
        return self

    async def first_or_none(self):
        return self._docs[0] if self._docs else None

    async def count(self):
        return len(self._docs)

    async def to_list(self):
        return list(self._docs)


def _match_filters(doc, filters) -> bool:
    for f in filters:
        if isinstance(f, dict):
            for k, v in f.items():
                if getattr(doc, k, None) != v:
                    return False
        elif isinstance(f, tuple):
            op, name, val = f
            doc_val = getattr(doc, name, None)
            if op == "eq" and doc_val != val:
                return False
    return True


def _make_user():
    return SimpleNamespace(
        id=PydanticObjectId(),
        email="tier1@test.ai",
        name="Tier1 Tester",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )


def _setup_coding_fakes(monkeypatch):
    submissions: list = []
    drafts: list = []

    class FakeCodingSubmission:
        user_id = _FieldExpr("user_id")
        problem_id = _FieldExpr("problem_id")
        status = _FieldExpr("status")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            self.user_id = kwargs["user_id"]
            self.problem_id = kwargs["problem_id"]
            self.problem_title = kwargs.get("problem_title")
            self.language = kwargs.get("language", "python")
            self.code = kwargs.get("code", "")
            self.status = kwargs["status"]
            self.score = kwargs.get("score", 0)
            self.passed_cases = kwargs.get("passed_cases", 0)
            self.total_cases = kwargs.get("total_cases", 0)
            self.runtime_ms = kwargs.get("runtime_ms")
            self.created_at = kwargs.get("created_at", datetime.now(timezone.utc))

        async def insert(self):
            submissions.append(self)
            return self

        async def save(self):
            return self

        async def delete(self):
            if self in submissions:
                submissions.remove(self)

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in submissions if _match_filters(d, filters)])

        @classmethod
        async def find_one(cls, *filters):
            for d in submissions:
                if _match_filters(d, filters):
                    return d
            return None

    class FakeCodingDraft:
        user_id = _FieldExpr("user_id")
        problem_id = _FieldExpr("problem_id")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            self.user_id = kwargs["user_id"]
            self.problem_id = kwargs["problem_id"]
            self.language = kwargs.get("language", "python")
            self.code = kwargs.get("code", "")
            self.codes = dict(kwargs.get("codes") or {})
            self.notes = kwargs.get("notes", "")
            self.updated_at = kwargs.get("updated_at", datetime.now(timezone.utc))

        async def insert(self):
            drafts.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        async def find_one(cls, *filters):
            for d in drafts:
                if _match_filters(d, filters):
                    return d
            return None

    monkeypatch.setattr(coding_router, "CodingSubmission", FakeCodingSubmission)
    monkeypatch.setattr(coding_router, "CodingDraft", FakeCodingDraft)
    return submissions, drafts


def _setup_practice_fakes(monkeypatch):
    questions: list = []
    sessions: list = []
    answers: list = []

    class FakeQuestion:
        id = _FieldExpr("id")
        category = _FieldExpr("category")
        difficulty = _FieldExpr("difficulty")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            self.text = kwargs["text"]
            self.category = kwargs["category"]
            self.difficulty = kwargs["difficulty"]
            self.keywords = kwargs["keywords"]
            self.hint = kwargs.get("hint")
            self.sample_answer = kwargs.get("sample_answer")

        async def insert(self):
            questions.append(self)
            return self

        @classmethod
        async def count(cls):
            return len(questions)

        @classmethod
        async def insert_many(cls, docs):
            questions.extend(docs)

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in questions if _match_filters(d, filters)])

        @classmethod
        async def get(cls, oid):
            for q in questions:
                if q.id == oid:
                    return q
            return None

    class FakeInterviewSession:
        id = _FieldExpr("id")
        user_id = _FieldExpr("user_id")
        status = _FieldExpr("status")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            self.user_id = kwargs["user_id"]
            self.category = kwargs["category"]
            self.difficulty = kwargs["difficulty"]
            self.total_score = kwargs.get("total_score")
            self.status = kwargs.get("status", "in_progress")
            self.num_questions = kwargs.get("num_questions", 5)
            self.created_at = datetime.now(timezone.utc)
            self.finished_at = None

        async def insert(self):
            sessions.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        async def find_one(cls, *filters):
            for s in sessions:
                if _match_filters(s, filters):
                    return s
            return None

    class FakeSessionAnswer:
        session_id = _FieldExpr("session_id")

        def __init__(self, **kwargs):
            self.id = PydanticObjectId()
            self.session_id = kwargs["session_id"]
            self.question_id = kwargs["question_id"]
            self.user_answer = kwargs["user_answer"]
            self.ai_score = kwargs["ai_score"]
            self.ai_feedback = kwargs["ai_feedback"]
            self.time_taken = kwargs.get("time_taken")
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            answers.append(self)
            return self

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([a for a in answers if _match_filters(a, filters)])

    monkeypatch.setattr(interview_router, "Question", FakeQuestion)
    monkeypatch.setattr(interview_router, "InterviewSession", FakeInterviewSession)
    monkeypatch.setattr(interview_router, "SessionAnswer", FakeSessionAnswer)
    return questions, sessions, answers


def test_coding_solve_toggle_draft_persistence_and_review(monkeypatch):
    _setup_coding_fakes(monkeypatch)
    user = _make_user()
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        # 1. Mark problem #1 (easy) solved
        s1 = client.post(
            "/coding/problems/1/solve",
            json={"language": "python", "code": "def solve():\n    return [0, 1]"},
        )
        assert s1.status_code == 200
        assert s1.json()["solved"] is True

        analytics = client.get("/coding/analytics").json()
        assert analytics["problems_solved"] == 1
        assert analytics["easy"]["solved"] == 1

        probs = client.get("/coding/problems").json()
        p1 = next(p for p in probs if p["id"] == 1)
        assert p1["solved"] is True

        # 2. Toggle solved off
        s2 = client.post("/coding/problems/1/solve")
        assert s2.status_code == 200
        assert s2.json()["solved"] is False

        analytics2 = client.get("/coding/analytics").json()
        assert analytics2["problems_solved"] == 0
        assert analytics2["easy"]["solved"] == 0

        # 3. Draft & personal notes persistence across languages
        put_res = client.put(
            "/coding/problems/1/draft",
            json={
                "language": "python",
                "code": "seen = {}\nfor i, x in enumerate(nums): ...",
                "notes": "Use hash map for O(n) lookup.",
            },
        )
        assert put_res.status_code == 200
        assert put_res.json()["notes"] == "Use hash map for O(n) lookup."

        put_js = client.put(
            "/coding/problems/1/draft",
            json={"language": "javascript", "code": "const map = new Map();"},
        )
        assert put_js.status_code == 200

        get_draft = client.get("/coding/problems/1/draft?language=python").json()
        assert get_draft["code"] == "seen = {}\nfor i, x in enumerate(nums): ..."
        assert get_draft["codes"]["javascript"] == "const map = new Map();"
        assert get_draft["notes"] == "Use hash map for O(n) lookup."

        # 4. Code Review — deterministic fallback when HAS_GEMINI=False
        monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
        rev_fb = client.post(
            "/coding/problems/1/review",
            json={"language": "python", "code": "def twoSum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i\n    return []"},
        )
        assert rev_fb.status_code == 200
        fb_data = rev_fb.json()
        assert fb_data["eval_source"] == "fallback"
        assert 0 <= fb_data["score"] <= 100
        assert fb_data["time_complexity"]
        assert fb_data["space_complexity"]
        assert isinstance(fb_data["edge_cases"], list)
        assert isinstance(fb_data["bugs"], list)

        # 5. Code Review — Gemini JSON path
        async def fake_gemini_review(prompt: str, system_instruction: str = None):
            return {
                "score": 95,
                "time_complexity": "O(n)",
                "space_complexity": "O(n)",
                "feedback": "Optimal single-pass hash map solution.",
                "edge_cases": ["Empty array", "Negative target"],
                "bugs": [],
            }

        monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
        monkeypatch.setattr(gemini_service, "generate_json_response", fake_gemini_review)
        rev_gem = client.post(
            "/coding/problems/1/review",
            json={"language": "python", "code": "def twoSum(nums, target): return []"},
        )
        assert rev_gem.status_code == 200
        gem_data = rev_gem.json()
        assert gem_data["eval_source"] == "gemini"
        assert gem_data["score"] == 95
        assert gem_data["time_complexity"] == "O(n)"
    finally:
        app.dependency_overrides.clear()


def test_practice_seed_idempotency_availability_topup_and_grading(monkeypatch):
    questions, _, _ = _setup_practice_fakes(monkeypatch)
    user = _make_user()
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        import asyncio

        # Seed partial DB (only first 2 questions), then verify seed_questions() inserts only missing ones
        for q in QUESTIONS[:2]:
            questions.append(interview_router.Question(**q))
        inserted = asyncio.run(interview_router.seed_questions())
        assert inserted == len(QUESTIONS) - 2
        assert len(questions) == len(QUESTIONS)

        # Second call is a no-op
        inserted_again = asyncio.run(interview_router.seed_questions())
        assert inserted_again == 0
        assert len(questions) == len(QUESTIONS)

        # Availability endpoint reports exact count (sql + hard has 1 question)
        monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
        avail = client.get("/interview/availability?category=sql&difficulty=hard").json()
        assert avail["available"] == 1
        assert avail["total_bank"] == len(QUESTIONS)

        # Starting 5 SQL Hard questions without Gemini returns explicit truncation metadata
        sess_fb = client.post(
            "/interview/sessions",
            json={"category": "sql", "difficulty": "hard", "num_questions": 5, "allow_ai_topup": True},
        )
        assert sess_fb.status_code == 201
        sf_data = sess_fb.json()
        assert sf_data["requested_questions"] == 5
        assert sf_data["bank_available"] == 1
        assert sf_data["num_questions"] == 1
        assert sf_data["truncated"] is True

        # Fallback grading returns eval_source="fallback"
        q_id = sf_data["questions"][0]["id"]
        ans_fb = client.post(
            f"/interview/sessions/{sf_data['session_id']}/answer",
            json={
                "question_id": q_id,
                "user_answer": "Serializable prevents phantom reads while MVCC avoids read locks.",
            },
        )
        assert ans_fb.status_code == 200
        assert ans_fb.json()["eval_source"] == "fallback"
        assert isinstance(ans_fb.json()["missing_concepts"], list)

        # With Gemini enabled: AI top-up fills up to requested 12 questions (or missing gap) & Gemini grades
        async def fake_gemini(prompt: str, system_instruction: str = None):
            if "Generate " in prompt:
                return [
                    {
                        "text": f"AI SQL Hard Question #{i}",
                        "category": "sql",
                        "difficulty": "hard",
                        "keywords": "mvcc,locks,isolation",
                        "hint": "Think about concurrency.",
                        "sample_answer": "MVCC maintains snapshots.",
                    }
                    for i in range(1, 5)
                ]
            return {
                "score": 88,
                "feedback": "Accurate explanation of isolation levels.",
                "strengths": ["Covered MVCC", "Mentioned phantom reads"],
                "missing_concepts": ["Write skew"],
            }

        monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
        monkeypatch.setattr(gemini_service, "generate_json_response", fake_gemini)

        sess_gem = client.post(
            "/interview/sessions",
            json={"category": "sql", "difficulty": "hard", "num_questions": 5, "allow_ai_topup": True},
        )
        assert sess_gem.status_code == 201
        sg_data = sess_gem.json()
        assert sg_data["num_questions"] == 5
        assert sg_data["ai_generated_count"] == 4
        assert sg_data["truncated"] is False

        ans_gem = client.post(
            f"/interview/sessions/{sg_data['session_id']}/answer",
            json={
                "question_id": sg_data["questions"][0]["id"],
                "user_answer": "Snapshot isolation uses MVCC to avoid read-write blocking.",
            },
        )
        assert ans_gem.status_code == 200
        ag_data = ans_gem.json()
        assert ag_data["eval_source"] == "gemini"
        assert ag_data["ai_score"] == 88
        assert "Covered MVCC" in ag_data["strengths"]
        assert "Write skew" in ag_data["missing_concepts"]
    finally:
        app.dependency_overrides.clear()


def test_ai_interview_max_20_timed_mode_and_specialized_rounds(monkeypatch):
    sessions: list = []
    messages: list = []

    class FakeAISession:
        id = _FieldExpr("id")
        user_id = _FieldExpr("user_id")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.total_questions = 0
            self.difficulty_history = []
            self.agent_state = None
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            sessions.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        async def find_one(cls, *filters):
            for s in sessions:
                if _match_filters(s, filters):
                    return s
            return None

    class FakeAIMsg:
        session_id = _FieldExpr("session_id")
        role = _FieldExpr("role")
        created_at = _FieldExpr("created_at")

        def __init__(self, **kwargs):
            self.id = PydanticObjectId()
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            messages.append(self)
            return self

    monkeypatch.setattr(ai_interview_router, "AIInterviewSession", FakeAISession)
    monkeypatch.setattr(ai_interview_router, "AIInterviewMessage", FakeAIMsg)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    async def _no_resume(uid):
        return None

    monkeypatch.setattr(ai_service, "load_user_resume_context", _no_resume)
    monkeypatch.setattr(ai_service, "default_metrics_logger", MetricsLogger(enabled=False))

    user = _make_user()
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        # 20 questions allowed on dsa round
        r_dsa = client.post(
            "/ai-interview/start",
            json={"round_type": "dsa", "max_questions": 20, "mode": "questions"},
        )
        assert r_dsa.status_code == 200
        assert r_dsa.json()["max_questions"] == 20
        assert r_dsa.json()["round_type"] == "dsa"
        assert r_dsa.json()["mode"] == "questions"

        # 21 rejected by validation
        r_over = client.post(
            "/ai-interview/start",
            json={"round_type": "dsa", "max_questions": 21},
        )
        assert r_over.status_code == 422

        # Timed mode on system_design round
        r_sd = client.post(
            "/ai-interview/start",
            json={"round_type": "system_design", "mode": "timed", "duration_mins": 30},
        )
        assert r_sd.status_code == 200
        sd_data = r_sd.json()
        assert sd_data["round_type"] == "system_design"
        assert sd_data["mode"] == "timed"
        assert sd_data["duration_mins"] == 30
        assert isinstance(sd_data["deadline_ts"], float)
    finally:
        app.dependency_overrides.clear()
