"""Tests for Tier 3 features: delivery telemetry, DSA/System Design snapshots, and Behavioral Story Vault."""

import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient

from backend.ai import prompts, service as ai_service
from backend.ai.metrics import MetricsLogger
from backend.app import app
from backend.auth.dependencies import get_current_user
from backend.auth.jwt_handler import create_access_token
from backend.core import gemini_service
from backend.routers import ai_interview_router, stories_router


class _FieldExpr:
    def __init__(self, name: str):
        self.name = name

    def __eq__(self, other):
        return ("eq", self.name, other)

    def __lt__(self, other):
        return ("lt", self.name, other)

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

    async def to_list(self):
        return list(self._docs)


def _match_filters(doc, filters) -> bool:
    for f in filters:
        if not isinstance(f, tuple):
            continue
        op, name, val = f
        doc_val = getattr(doc, name, None)
        if op == "eq" and doc_val != val:
            return False
        if op == "lt" and not (doc_val < val):
            return False
    return True


def _setup_tier3_db(monkeypatch):
    sessions_store: list = []
    messages_store: list = []
    stories_store: list = []

    class FakeSession:
        id = _FieldExpr("id")
        user_id = _FieldExpr("user_id")
        status = _FieldExpr("status")
        created_at = _FieldExpr("created_at")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            self.user_id = kwargs["user_id"]
            self.round_type = kwargs["round_type"]
            self.status = kwargs.get("status", "active")
            self.target_company = kwargs.get("target_company")
            self.target_role = kwargs.get("target_role")
            self.difficulty = kwargs.get("difficulty")
            self.max_questions = kwargs.get("max_questions", 5)
            self.mode = kwargs.get("mode", "questions")
            self.duration_mins = kwargs.get("duration_mins")
            self.deadline_ts = kwargs.get("deadline_ts")
            self.experience_level = kwargs.get("experience_level", "fresher")
            self.use_resume = kwargs.get("use_resume", True)
            self.resume_id = kwargs.get("resume_id")
            self.job_description = kwargs.get("job_description")
            self.current_topic = kwargs.get("current_topic")
            self.difficulty_history = list(kwargs.get("difficulty_history", []))
            self.agent_state = kwargs.get("agent_state")
            self.total_questions = kwargs.get("total_questions", 0)
            self.avg_score = kwargs.get("avg_score")
            self.duration_secs = kwargs.get("duration_secs")
            self.created_at = kwargs.get("created_at", datetime.now(timezone.utc))
            self.completed_at = kwargs.get("completed_at")

        async def insert(self):
            sessions_store.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        async def find_one(cls, *filters):
            for d in sessions_store:
                if _match_filters(d, filters):
                    return d
            return None

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in sessions_store if _match_filters(d, filters)])

    class FakeMessage:
        session_id = _FieldExpr("session_id")
        role = _FieldExpr("role")
        created_at = _FieldExpr("created_at")

        def __init__(self, **kwargs):
            self.id = PydanticObjectId()
            self.session_id = kwargs["session_id"]
            self.role = kwargs["role"]
            self.content = kwargs["content"]
            self.score = kwargs.get("score")
            self.feedback = kwargs.get("feedback")
            self.strengths = kwargs.get("strengths")
            self.improvements = kwargs.get("improvements")
            self.topic = kwargs.get("topic")
            self.difficulty = kwargs.get("difficulty")
            self.action = kwargs.get("action")
            self.delivery_metrics = kwargs.get("delivery_metrics")
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            messages_store.append(self)
            return self

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in messages_store if _match_filters(d, filters)])

    class FakeStory:
        id = _FieldExpr("id")
        user_id = _FieldExpr("user_id")
        competency = _FieldExpr("competency")
        updated_at = _FieldExpr("updated_at")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            self.user_id = kwargs["user_id"]
            self.title = kwargs["title"]
            self.competency = kwargs.get("competency", "General")
            self.situation = kwargs.get("situation", "")
            self.task = kwargs.get("task", "")
            self.action = kwargs.get("action", "")
            self.result = kwargs.get("result", "")
            self.impact_metrics = kwargs.get("impact_metrics")
            self.tags = list(kwargs.get("tags", []))
            self.created_at = kwargs.get("created_at", datetime.now(timezone.utc))
            self.updated_at = kwargs.get("updated_at", datetime.now(timezone.utc))

        async def insert(self):
            stories_store.append(self)
            return self

        async def save(self):
            return self

        async def delete(self):
            if self in stories_store:
                stories_store.remove(self)

        @classmethod
        async def find_one(cls, *filters):
            for d in stories_store:
                if _match_filters(d, filters):
                    return d
            return None

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in stories_store if _match_filters(d, filters)])

    user_a = SimpleNamespace(
        id=PydanticObjectId(),
        email="alice@test.ai",
        name="Alice",
        is_active=True,
    )
    user_b = SimpleNamespace(
        id=PydanticObjectId(),
        email="bob@test.ai",
        name="Bob",
        is_active=True,
    )
    users = {str(user_a.id): user_a, str(user_b.id): user_b}

    class FakeUserModel:
        @classmethod
        async def get(cls, oid):
            return users.get(str(oid))

    monkeypatch.setattr(ai_interview_router, "AIInterviewSession", FakeSession)
    monkeypatch.setattr(ai_interview_router, "AIInterviewMessage", FakeMessage)
    monkeypatch.setattr(ai_interview_router, "BehavioralStory", FakeStory)
    monkeypatch.setattr(ai_interview_router, "User", FakeUserModel)
    monkeypatch.setattr(stories_router, "BehavioralStory", FakeStory)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    monkeypatch.setattr(ai_service, "default_metrics_logger", MetricsLogger(enabled=False))

    return user_a, user_b, users, sessions_store, messages_store, stories_store


def test_prompts_include_code_and_diagram_snapshots():
    diagram = {
        "nodes": [
            {"id": "n1", "type": "gateway", "label": "API Gateway"},
            {"id": "n2", "type": "cache", "label": "Redis Cache"},
        ],
        "edges": [{"id": "e1", "from": "n1", "to": "n2", "label": "Lookup"}],
        "summary": "Read-heavy architecture with cache-aside TTL",
    }
    scoring = prompts.build_scoring_prompt(
        round_type="dsa",
        question="Find longest substring without repeating characters.",
        answer="I used a sliding window with a hash map.",
        code_snapshot="def lengthOfLongestSubstring(s): pass",
        code_language="python",
    )
    assert "Candidate Code Workspace (python)" in scoring
    assert "def lengthOfLongestSubstring(s):" in scoring

    sd_prompt = prompts.build_question_prompt(
        round_type="system_design",
        conversation_history=[{"role": "assistant", "content": "Design a URL shortener."}],
        question_num=2,
        company="Google",
        role="SDE",
        topic="caching & eviction strategy",
        diagram_snapshot=diagram,
    )
    assert "Candidate Architecture Whiteboard" in sd_prompt
    assert "Redis Cache (cache)" in sd_prompt
    assert "API Gateway -> Redis Cache [Lookup]" in sd_prompt
    assert "Read-heavy architecture with cache-aside TTL" in sd_prompt


def test_next_turn_preserves_code_and_diagram_snapshots(monkeypatch):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    async def _run():
        started = await ai_service.start_interview(
            session_id="t3-snap",
            round_type="dsa",
            target_company="Amazon",
            target_role="SDE",
            max_questions=3,
        )
        turn = await ai_service.next_turn(
            state=started["state"],
            answer="Using two pointers and a set in O(n) time and O(n) space.",
            code_snapshot="def two_sum(nums, target): return []",
            code_language="python",
            diagram_snapshot={"nodes": [{"id": "n1", "type": "service", "label": "Worker"}], "edges": []},
        )
        assert turn["state"]["code_snapshot"] == "def two_sum(nums, target): return []"
        assert turn["state"]["code_language"] == "python"
        assert turn["state"]["diagram_snapshot"]["nodes"][0]["label"] == "Worker"

    asyncio.run(_run())


def test_delivery_metrics_persisted_and_summarized(monkeypatch):
    user_a, _, _, _, messages_store, _ = _setup_tier3_db(monkeypatch)
    app.dependency_overrides[get_current_user] = lambda: user_a
    client = TestClient(app)

    try:
        start_res = client.post(
            "/ai-interview/start",
            json={"round_type": "dsa", "max_questions": 2, "use_resume": False},
        )
        assert start_res.status_code == 200
        sid = start_res.json()["session_id"]

        r1 = client.post(
            "/ai-interview/respond",
            json={
                "session_id": sid,
                "answer": "Hash map lookup solves two-sum in O(n) time and O(n) space.",
                "delivery_metrics": {
                    "wpm": 138,
                    "filler_count": 1,
                    "pause_count": 0,
                    "avg_pause_secs": 0.0,
                    "word_count": 14,
                    "composure_score": 88.5,
                },
                "code_snapshot": "def two_sum(nums, target):\n    seen = {}\n    return []",
                "code_language": "python",
            },
        )
        assert r1.status_code == 200
        assert r1.json()["should_end"] is False

        r2 = client.post(
            "/ai-interview/respond",
            json={
                "session_id": sid,
                "answer": "We handle duplicate edge cases and empty inputs cleanly.",
                "delivery_metrics": {
                    "wpm": 144,
                    "filler_count": 2,
                    "pause_count": 1,
                    "avg_pause_secs": 3.0,
                    "word_count": 11,
                    "composure_score": 82.0,
                },
            },
        )
        assert r2.status_code == 200
        data2 = r2.json()
        assert data2["should_end"] is True
        summary = data2["summary"]
        assert summary["delivery_summary"] is not None
        ds = summary["delivery_summary"]
        assert ds["sample_count"] == 2
        assert ds["avg_wpm"] == 141.0
        assert ds["total_fillers"] == 3
        assert ds["avg_composure_score"] == 85.2 or ds["avg_composure_score"] == 85.3
        assert 0 <= ds["delivery_score"] <= 100

        candidate_msgs = [m for m in messages_store if m.role == "candidate"]
        assert len(candidate_msgs) == 2
        assert candidate_msgs[0].delivery_metrics["wpm"] == 138
    finally:
        app.dependency_overrides.clear()


def test_stories_crud_ownership_and_behavioral_coverage(monkeypatch):
    user_a, user_b, users, _, _, _ = _setup_tier3_db(monkeypatch)
    current = {"user": user_a}
    app.dependency_overrides[get_current_user] = lambda: current["user"]
    client = TestClient(app)

    try:
        # User A creates a STAR story
        c_res = client.post(
            "/stories",
            json={
                "title": "Zero-downtime queue migration",
                "competency": "Ownership",
                "situation": "Legacy cron jobs backed up at peak hours.",
                "task": "Migrate to RabbitMQ workers without dropping jobs.",
                "action": "Shadow-published messages and validated idempotency keys.",
                "result": "Reduced job backlog to zero.",
                "impact_metrics": "99.98% SLA and 4x throughput",
                "tags": ["rabbitmq", "reliability"],
            },
        )
        assert c_res.status_code == 201
        created = c_res.json()
        sid = created["id"]
        assert created["competency"] == "Ownership"

        # User A lists stories & filters
        l_res = client.get("/stories", params={"competency": "Ownership", "q": "RabbitMQ"})
        assert l_res.status_code == 200
        assert l_res.json()["count"] == 1

        # User B cannot read, edit, or delete User A's story
        current["user"] = user_b
        assert client.get(f"/stories/{sid}").status_code == 404
        assert client.put(f"/stories/{sid}", json={"title": "Hijacked"}).status_code == 404
        assert client.delete(f"/stories/{sid}").status_code == 404

        # User A starts a behavioral interview mentioning Ownership -> story_context attached & summary notes covered competency
        current["user"] = user_a
        start_res = client.post(
            "/ai-interview/start",
            json={"round_type": "behavioral", "target_company": "Amazon", "max_questions": 1, "use_resume": False},
        )
        assert start_res.status_code == 200
        interview_id = start_res.json()["session_id"]

        r1 = client.post(
            "/ai-interview/respond",
            json={
                "session_id": interview_id,
                "answer": "In my Ownership story about Zero-downtime queue migration, the situation was peak load failure and result was 99.98% SLA.",
            },
        )
        assert r1.status_code == 200
        summary = r1.json()["summary"]
        assert "Ownership" in summary["covered_competencies"]

        # User A deletes story cleanly
        assert client.delete(f"/stories/{sid}").status_code == 200
        assert client.get("/stories").json()["count"] == 0
    finally:
        app.dependency_overrides.clear()


def test_websocket_accepts_delivery_metrics_and_code_snapshot(monkeypatch):
    user_a, _, _, _, messages_store, _ = _setup_tier3_db(monkeypatch)
    app.dependency_overrides[get_current_user] = lambda: user_a
    client = TestClient(app)

    try:
        start_res = client.post(
            "/ai-interview/start",
            json={"round_type": "dsa", "max_questions": 2, "use_resume": False},
        )
        assert start_res.status_code == 200
        sid = start_res.json()["session_id"]
        token = create_access_token(str(user_a.id))

        with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
            ws.send_json({"type": "auth", "token": token})
            snap = ws.receive_json()
            assert snap["type"] == "session_state"

            ws.send_json(
                {
                    "type": "answer",
                    "answer": "BFS traverses level by level using a queue in O(V+E).",
                    "delivery_metrics": {"wpm": 132, "filler_count": 0, "avg_pause_secs": 0.0, "word_count": 12},
                    "code_snapshot": "from collections import deque\ndef bfs(g): pass",
                    "code_language": "python",
                }
            )
            seen_done = False
            for _ in range(15):
                ev = ws.receive_json()
                if ev.get("type") == "question_done":
                    seen_done = True
                    break
            assert seen_done

        cand = [m for m in messages_store if m.role == "candidate"]
        assert len(cand) == 1
        assert cand[0].delivery_metrics["wpm"] == 132
    finally:
        app.dependency_overrides.clear()
