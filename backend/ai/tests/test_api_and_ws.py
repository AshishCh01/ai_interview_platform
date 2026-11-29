"""Phase 4 tests: FastAPI REST and WebSocket interview endpoints with in-memory DB fakes."""

from datetime import datetime, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient

from backend.ai import service as ai_service
from backend.ai.metrics import MetricsLogger
from backend.app import app
from backend.auth.dependencies import get_current_user
from backend.auth.jwt_handler import create_access_token
from backend.core import gemini_service
from backend.routers import ai_interview_router


class _FieldExpr:
    def __init__(self, name: str):
        self.name = name

    def __eq__(self, other):
        return ("eq", self.name, other)

    def __lt__(self, other):
        return ("lt", self.name, other)

    def __neg__(self):
        return ("desc", self.name)


class _InMemoryCollection:
    def __init__(self):
        self.docs: list = []

    def clear(self):
        self.docs.clear()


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


def _setup_fake_db(monkeypatch):
    sessions_store = _InMemoryCollection()
    messages_store = _InMemoryCollection()
    users_store: dict[str, SimpleNamespace] = {}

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
            self.current_topic = kwargs.get("current_topic")
            self.difficulty_history = list(kwargs.get("difficulty_history", []))
            self.agent_state = kwargs.get("agent_state")
            self.total_questions = kwargs.get("total_questions", 0)
            self.avg_score = kwargs.get("avg_score")
            self.duration_secs = kwargs.get("duration_secs")
            self.created_at = kwargs.get("created_at", datetime.now(timezone.utc))
            self.completed_at = kwargs.get("completed_at")

        async def insert(self):
            sessions_store.docs.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        async def find_one(cls, *filters):
            for d in sessions_store.docs:
                if _match_filters(d, filters):
                    return d
            return None

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in sessions_store.docs if _match_filters(d, filters)])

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
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            messages_store.docs.append(self)
            return self

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in messages_store.docs if _match_filters(d, filters)])

    class FakeUserModel:
        @classmethod
        async def get(cls, oid):
            return users_store.get(str(oid))

    user_a = SimpleNamespace(
        id=PydanticObjectId(),
        email="a@test.ai",
        name="User A",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )
    user_b = SimpleNamespace(
        id=PydanticObjectId(),
        email="b@test.ai",
        name="User B",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )
    users_store[str(user_a.id)] = user_a
    users_store[str(user_b.id)] = user_b

    monkeypatch.setattr(ai_interview_router, "AIInterviewSession", FakeSession)
    monkeypatch.setattr(ai_interview_router, "AIInterviewMessage", FakeMessage)
    monkeypatch.setattr(ai_interview_router, "User", FakeUserModel)

    async def _no_resume(uid):
        return None

    monkeypatch.setattr(ai_service, "load_user_resume_context", _no_resume)
    monkeypatch.setattr(ai_service, "default_metrics_logger", MetricsLogger(enabled=False))

    return user_a, user_b, sessions_store, messages_store


def test_rest_auth_required_and_full_lifecycle(monkeypatch):
    user_a, user_b, _, _ = _setup_fake_db(monkeypatch)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    client = TestClient(app)

    # Unauthenticated request rejected
    unauth = client.post("/ai-interview/start", json={"round_type": "technical"})
    assert unauth.status_code in (401, 403)

    # Override dependency with user_a
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        start_res = client.post(
            "/ai-interview/start",
            json={
                "round_type": "technical",
                "target_company": "Google",
                "target_role": "SDE",
                "difficulty": "Intermediate",
                "max_questions": 2,
            },
        )
        assert start_res.status_code == 200
        s_data = start_res.json()
        sid = s_data["session_id"]
        assert s_data["question_number"] == 1
        assert s_data["difficulty"] == "medium"
        assert s_data["topic"]
        assert s_data["action"] == "start"
        assert s_data["streak"] == {"good": 0, "weak": 0}

        # Turn 1
        r1 = client.post(
            "/ai-interview/respond",
            json={"session_id": sid, "answer": "Use BFS/DFS for graph traversal with O(V+E) complexity."},
        )
        assert r1.status_code == 200
        d1 = r1.json()
        assert d1["question_number"] == 2
        assert d1["should_end"] is False
        assert d1["next_question"]
        assert "difficulty" in d1 and "topic" in d1 and "action" in d1 and "streak" in d1

        # Turn 2 (hits max_questions=2)
        r2 = client.post(
            "/ai-interview/respond",
            json={"session_id": sid, "answer": "Use dynamic programming memoization to optimize subproblems."},
        )
        assert r2.status_code == 200
        d2 = r2.json()
        assert d2["action"] == "finish"
        assert d2["should_end"] is True
        assert d2["summary"]["status"] == "completed"
        assert len(d2["summary"]["difficulty_history"]) >= 2

        # Explicit /end remains idempotent
        end_res = client.post("/ai-interview/end", json={"session_id": sid})
        assert end_res.status_code == 200
        assert end_res.json()["status"] == "completed"
        assert end_res.json()["total_questions"] == 2

        # Another user cannot access user_a's session
        app.dependency_overrides[get_current_user] = lambda: user_b
        other_res = client.post("/ai-interview/end", json={"session_id": sid})
        assert other_res.status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_websocket_auth_rejection_and_ownership(monkeypatch):
    user_a, user_b, _, _ = _setup_fake_db(monkeypatch)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        s_data = client.post(
            "/ai-interview/start",
            json={"round_type": "technical", "max_questions": 3},
        ).json()
        sid = s_data["session_id"]
    finally:
        app.dependency_overrides.clear()

    # 1. Missing / bad token rejected
    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
        ws.send_json({"type": "auth", "token": "not-a-valid-jwt"})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "unauthorized"

    # 2. Valid token for wrong user rejected
    token_b = create_access_token(str(user_b.id))
    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
        ws.send_json({"type": "auth", "token": token_b})
        err = ws.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "not_found"


def test_websocket_streaming_multiturn_and_reconnect(monkeypatch):
    user_a, _, _, _ = _setup_fake_db(monkeypatch)
    token_a = create_access_token(str(user_a.id))

    async def fake_json(prompt: str, system_instruction: str = None):
        return {
            "score": 82,
            "feedback": "Strong scalable answer.",
            "strengths": ["Clear complexity analysis"],
            "improvements": ["Mention failure recovery"],
            "company_fit": "Good fit.",
        }

    async def fake_text(prompt: str, system_instruction: str = None):
        return "Initial streamed interview question."

    async def fake_stream(prompt: str, system_instruction: str = None):
        for chunk in ["How ", "would ", "you ", "scale ", "this?"]:
            yield chunk

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_json_response", fake_json)
    monkeypatch.setattr(gemini_service, "generate_text_response", fake_text)
    monkeypatch.setattr(gemini_service, "stream_text_response", fake_stream)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        s_data = client.post(
            "/ai-interview/start",
            json={"round_type": "technical", "target_company": "Google", "max_questions": 2},
        ).json()
        sid = s_data["session_id"]
    finally:
        app.dependency_overrides.clear()

    # Connection 1: answer Q1 and observe streaming events in exact order
    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
        ws.send_json({"type": "auth", "token": token_a})
        snap = ws.receive_json()
        assert snap["type"] == "session_state"
        assert snap["question_number"] == 1
        assert snap["status"] == "active"

        ws.send_json({"type": "answer", "answer": "Use distributed caching and sharding."})

        events = []
        while True:
            ev = ws.receive_json()
            events.append(ev)
            if ev["type"] == "question_done":
                break

        types_seen = [e["type"] for e in events]
        assert types_seen[0] == "status"
        assert "feedback" in types_seen
        assert "decision" in types_seen
        assert types_seen.index("feedback") < types_seen.index("decision")
        token_events = [e["token"] for e in events if e["type"] == "token"]
        assert token_events == ["How ", "would ", "you ", "scale ", "this?"]
        done_ev = events[-1]
        assert done_ev["question"] == "How would you scale this?"
        assert done_ev["question_number"] == 2
        assert done_ev["should_end"] is False

    # Connection 2 (reconnect): restores Q2 state and finishes interview
    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws2:
        ws2.send_json({"type": "auth", "token": token_a})
        snap2 = ws2.receive_json()
        assert snap2["type"] == "session_state"
        assert snap2["question_number"] == 2
        assert snap2["current_question"] == "How would you scale this?"
        assert snap2["streak"] == {"good": 1, "weak": 0}
        assert len(snap2["messages"]) == 4  # Q1, A1, F1, Q2

        ws2.send_json({"type": "answer", "answer": "Add consistent hashing and read replicas."})
        events2 = []
        while True:
            ev = ws2.receive_json()
            events2.append(ev)
            if ev["type"] == "question_done":
                break

        final_ev = events2[-1]
        assert final_ev["action"] == "finish"
        assert final_ev["should_end"] is True
        assert final_ev["summary"]["status"] == "completed"
        assert final_ev["summary"]["total_questions"] == 2


def test_websocket_fallback_without_gemini(monkeypatch):
    user_a, _, _, _ = _setup_fake_db(monkeypatch)
    token_a = create_access_token(str(user_a.id))
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        s_data = client.post(
            "/ai-interview/start",
            json={"round_type": "hr", "max_questions": 2},
        ).json()
        sid = s_data["session_id"]
    finally:
        app.dependency_overrides.clear()

    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
        ws.send_json({"type": "auth", "token": token_a})
        snap = ws.receive_json()
        assert snap["type"] == "session_state"

        ws.send_json({"type": "answer", "answer": "I enjoy solving hard problems with collaborative teams."})
        events = []
        while True:
            ev = ws.receive_json()
            events.append(ev)
            if ev["type"] == "question_done":
                break

        types_seen = [e["type"] for e in events]
        assert "token" not in types_seen  # fallback sends full question in question_done
        assert "feedback" in types_seen
        assert "decision" in types_seen
        assert events[-1]["source"] == "fallback"
        assert events[-1]["question"]


def test_websocket_ping_empty_answer_and_explicit_end(monkeypatch):
    user_a, _, _, _ = _setup_fake_db(monkeypatch)
    token_a = create_access_token(str(user_a.id))
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        sid = client.post("/ai-interview/start", json={"round_type": "behavioral", "max_questions": 5}).json()["session_id"]
    finally:
        app.dependency_overrides.clear()

    # Missing token field in auth message
    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws_bad:
        ws_bad.send_json({"type": "auth"})
        err = ws_bad.receive_json()
        assert err["type"] == "error"
        assert err["code"] == "unauthorized"

    with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
        ws.send_json({"type": "auth", "token": token_a})
        assert ws.receive_json()["type"] == "session_state"

        ws.send_json({"type": "ping"})
        assert ws.receive_json() == {"type": "pong"}

        # Empty answer returns error without closing socket
        ws.send_json({"type": "answer", "answer": "   "})
        err = ws.receive_json()
        assert err["type"] == "error"

        # Explicit early end
        ws.send_json({"type": "end"})
        done = ws.receive_json()
        assert done["type"] == "question_done"
        assert done["should_end"] is True
        assert done["summary"]["status"] == "completed"


def test_existing_feature_routes_still_load(monkeypatch):
    user_a, _, _, _ = _setup_fake_db(monkeypatch)
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        assert client.get("/health").status_code == 200
        assert client.get("/ai-interview/companies").status_code == 200
        assert client.get("/coding/roadmap").status_code == 200
        assert client.get("/coding/company-paths").status_code == 200
        assert client.get("/roadmap/topics").status_code == 200
        assert client.get("/roadmap/companies").status_code == 200
        assert client.get("/users/me").status_code == 200
    finally:
        app.dependency_overrides.clear()


def test_roadmap_reads_real_coding_totals_and_revoked_tokens_persist(monkeypatch):
    import asyncio
    from backend.auth import jwt_handler
    from backend.data.coding_problems import PROBLEMS
    from backend.models import documents as doc_mod
    from backend.routers import roadmap_router

    # 1. Verify roadmap coding totals match PROBLEMS dynamically
    class _EmptyQuery:
        def sort(self, *a, **k):
            return self
        async def first_or_none(self):
            return None
        async def to_list(self):
            return []

    monkeypatch.setattr(roadmap_router.CodingSubmission, "user_id", _FieldExpr("user_id"), raising=False)
    monkeypatch.setattr(roadmap_router.CodingSubmission, "find", lambda *a, **k: _EmptyQuery())
    monkeypatch.setattr(roadmap_router.ResumeAnalysis, "user_id", _FieldExpr("user_id"), raising=False)
    monkeypatch.setattr(roadmap_router.ResumeAnalysis, "created_at", _FieldExpr("created_at"), raising=False)
    monkeypatch.setattr(roadmap_router.ResumeAnalysis, "find", lambda *a, **k: _EmptyQuery())
    monkeypatch.setattr(roadmap_router.InterviewSession, "user_id", _FieldExpr("user_id"), raising=False)
    monkeypatch.setattr(roadmap_router.InterviewSession, "find", lambda *a, **k: _EmptyQuery())
    monkeypatch.setattr(roadmap_router.AIInterviewSession, "user_id", _FieldExpr("user_id"), raising=False)
    monkeypatch.setattr(roadmap_router.AIInterviewSession, "find", lambda *a, **k: _EmptyQuery())

    user_data = asyncio.run(roadmap_router._gather_user_data("u-1"))
    assert user_data["coding"]["total_problems"] == len(PROBLEMS)
    assert user_data["coding"]["easy"]["total"] == len([p for p in PROBLEMS if p["difficulty"] == "easy"])
    assert user_data["coding"]["medium"]["total"] == len([p for p in PROBLEMS if p["difficulty"] == "medium"])
    assert user_data["coding"]["hard"]["total"] == len([p for p in PROBLEMS if p["difficulty"] == "hard"])

    # 2. Verify refresh token revocation persists via RevokedToken even if memory cache clears
    revoked_store = []

    class FakeRevokedToken:
        token = _FieldExpr("token")

        def __init__(self, token: str, expires_at=None):
            self.token = token
            self.expires_at = expires_at

        async def insert(self):
            revoked_store.append(self)

        @classmethod
        async def find_one(cls, *filters):
            for item in revoked_store:
                if _match_filters(item, filters):
                    return item
            return None

    RealRevokedToken = doc_mod.RevokedToken
    ttl_indexes = [
        idx.document
        for idx in RealRevokedToken.Settings.indexes
        if idx.document.get("expireAfterSeconds") == 0
    ]
    assert len(ttl_indexes) == 1

    monkeypatch.setattr(doc_mod, "RevokedToken", FakeRevokedToken)
    refresh_tok = jwt_handler.create_refresh_token("user-123")
    asyncio.run(jwt_handler.revoke_refresh_token(refresh_tok))
    assert len(revoked_store) == 1

    # Simulate server restart by clearing in-memory set
    jwt_handler._blacklisted_refresh_tokens.clear()
    try:
        asyncio.run(jwt_handler.verify_refresh_token_async(refresh_tok))
        raise AssertionError("Expected revoked token to be rejected from DB")
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401

    # 4. Verify roadmap_router parses JSON-encoded ResumeAnalysis.skills cleanly (#11)
    class _ResumeWithJsonSkills:
        def sort(self, *a, **k):
            return self
        async def first_or_none(self):
            return type(
                "RA",
                (),
                {
                    "ats_score": 88,
                    "skills": '["Python", "FastAPI", "Redis"]',
                    "technologies": "[]",
                    "projects": "[]",
                    "experience": "[]",
                    "summary_text": "",
                },
            )()

    monkeypatch.setattr(roadmap_router.ResumeAnalysis, "find", lambda *a, **k: _ResumeWithJsonSkills())
    user_data_with_resume = asyncio.run(roadmap_router._gather_user_data("u-1"))
    assert user_data_with_resume["resume"]["skills"] == ["Python", "FastAPI", "Redis"]


def test_websocket_rejects_concurrent_answer_when_session_locked(monkeypatch):
    user_a, _, _, _ = _setup_fake_db(monkeypatch)
    token_a = create_access_token(str(user_a.id))
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        sid = client.post("/ai-interview/start", json={"round_type": "technical", "max_questions": 3}).json()["session_id"]
    finally:
        app.dependency_overrides.clear()

    lock = ai_interview_router._get_session_lock(sid)

    async def _run_locked_check():
        await lock.acquire()
        try:
            with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
                ws.send_json({"type": "auth", "token": token_a})
                assert ws.receive_json()["type"] == "session_state"
                ws.send_json({"type": "answer", "answer": "duplicate click"})
                err = ws.receive_json()
                assert err["type"] == "error"
                assert err["code"] == "in_progress"
        finally:
            lock.release()

    import asyncio
    asyncio.run(_run_locked_check())


def test_resume_grill_gating_and_optional_rounds_without_resume(monkeypatch):
    user_a, _, _, _ = _setup_fake_db(monkeypatch)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        # 1. resume_grill without resume or skills -> 400
        bad_grill = client.post(
            "/ai-interview/start",
            json={"round_type": "resume_grill", "use_resume": True},
        )
        assert bad_grill.status_code == 400

        # 2. Other rounds (technical, dsa, hr) still succeed without a resume
        for rt in ("technical", "dsa", "hr"):
            ok_res = client.post(
                "/ai-interview/start",
                json={
                    "round_type": rt,
                    "use_resume": False,
                    "experience_level": "student_intern",
                },
            )
            assert ok_res.status_code == 200
            data = ok_res.json()
            assert data["round_type"] == rt
            assert data["difficulty"] == "easy"
            assert data["experience_level"] == "student_intern"
            assert data["has_resume"] is False
            assert data["resume_source"] == "none"

        # 3. resume_grill succeeds when custom_skills or analyzed resume context is available
        async def fake_with_resume(uid, resume_id=None):
            return {
                "skills": ["Python", "FastAPI"],
                "projects": ["ProbeAI: Adaptive interviewer"],
                "project_names": ["ProbeAI"],
                "experience": [],
                "summary": "Student builder",
            }

        monkeypatch.setattr(ai_service, "load_user_resume_context", fake_with_resume)
        ok_grill = client.post(
            "/ai-interview/start",
            json={
                "round_type": "resume_grill",
                "use_resume": True,
                "resume_id": "res-123",
                "experience_level": "student_intern",
            },
        )
        assert ok_grill.status_code == 200
        g_data = ok_grill.json()
        assert g_data["round_type"] == "resume_grill"
        assert g_data["has_resume"] is True
        assert g_data["resume_source"] == "resume"
        assert "ProbeAI" in g_data["topic"]

        # 4. Target job_description accepted and surfaced in /ai-interview/start
        jd_res = client.post(
            "/ai-interview/start",
            json={
                "round_type": "technical",
                "use_resume": False,
                "job_description": "Seeking Backend Engineer with Python, FastAPI, Redis, and Kubernetes.",
            },
        )
        assert jd_res.status_code == 200
        assert jd_res.json()["has_job_description"] is True
    finally:
        app.dependency_overrides.clear()


def test_resume_upload_accepts_docx_and_rejects_unsupported(monkeypatch, tmp_path):
    import io
    import docx
    from backend.routers import resume_router

    user = SimpleNamespace(
        id=PydanticObjectId(),
        email="docx@test.ai",
        name="Docx User",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )

    inserted_docs = []

    class FakeResumeDoc:
        user_id = _FieldExpr("user_id")
        is_active = _FieldExpr("is_active")

        def __init__(self, **kwargs):
            self.id = PydanticObjectId()
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            inserted_docs.append(self)
            return self

        @classmethod
        def find(cls, *filters):
            class _Q:
                async def count(self):
                    return len(inserted_docs)
            return _Q()

    monkeypatch.setattr(resume_router, "Resume", FakeResumeDoc)
    monkeypatch.setattr(resume_router, "UPLOAD_DIR", tmp_path)

    doc = docx.Document()
    doc.add_paragraph("Resume for DOCX test")
    buf = io.BytesIO()
    doc.save(buf)
    buf.seek(0)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        res_ok = client.post(
            "/resume/upload",
            files={
                "file": (
                    "my_resume.docx",
                    buf.getvalue(),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        assert res_ok.status_code == 201
        assert res_ok.json()["original_filename"] == "my_resume.docx"
        assert len(inserted_docs) == 1
        assert inserted_docs[0].file_path.endswith(".docx")

        res_bad = client.post(
            "/resume/upload",
            files={"file": ("notes.txt", b"hello", "text/plain")},
        )
        assert res_bad.status_code == 400
    finally:
        app.dependency_overrides.clear()


def test_coaching_rewrite_retry_and_export_endpoints(monkeypatch):
    user_a, user_b, sessions_store, messages_store = _setup_fake_db(monkeypatch)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    async def fake_resume(uid, resume_id=None):
        return {
            "skills": ["Python", "Redis", "FastAPI"],
            "projects": ["RateGuard: Distributed token bucket in Redis"],
            "project_names": ["RateGuard"],
            "experience": ["Backend Intern — Cut latency 35%"],
            "summary": "Backend engineer",
        }

    monkeypatch.setattr(ai_service, "load_user_resume_context", fake_resume)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user_a
    try:
        start_res = client.post(
            "/ai-interview/start",
            json={
                "round_type": "technical",
                "target_company": "Google",
                "target_role": "SDE",
                "max_questions": 1,
                "experience_level": "student_intern",
            },
        )
        assert start_res.status_code == 200
        sid = start_res.json()["session_id"]
        q1_text = start_res.json()["question"]

        # Complete session with a short/weak answer
        turn_res = client.post(
            "/ai-interview/respond",
            json={"session_id": sid, "answer": "Use a hash map."},
        )
        assert turn_res.status_code == 200
        assert turn_res.json()["should_end"] is True
        orig_avg = turn_res.json()["summary"]["avg_score"]
        orig_msg_count = len(messages_store.docs)

        # 1. /rewrite-answer — fallback mode grounded in resume_context
        rw_fb = client.post(
            f"/ai-interview/sessions/{sid}/rewrite-answer",
            json={"question": q1_text, "user_answer": "Use a hash map.", "topic": "graph traversal"},
        )
        assert rw_fb.status_code == 200
        rw_fb_data = rw_fb.json()
        assert rw_fb_data["source"] == "fallback"
        assert "RateGuard" in rw_fb_data["model_answer"]
        assert len(rw_fb_data["key_takeaways"]) >= 1
        assert rw_fb_data["structure_tip"]

        # 2. /rewrite-answer & /retry-question — Gemini path
        captured_prompts = []

        async def fake_gemini_json(prompt: str, system_instruction: str = None):
            captured_prompts.append(prompt)
            if "model_answer" in prompt:
                return {
                    "model_answer": "Grounded in RateGuard, I would apply BFS/DFS with O(V+E) time.",
                    "key_takeaways": ["State complexity", "Reference project work"],
                    "structure_tip": "Lead with the core algorithm then verify edge cases.",
                }
            return {
                "score": 91,
                "feedback": "Strong improvement with clear complexity and edge cases.",
                "strengths": ["Clear Big-O", "Concrete edge cases"],
                "improvements": ["Mention space bounds"],
                "company_fit": "Great fit.",
            }

        monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
        monkeypatch.setattr(gemini_service, "generate_json_response", fake_gemini_json)

        rw_gem = client.post(
            f"/ai-interview/sessions/{sid}/rewrite-answer",
            json={"question": q1_text, "user_answer": "Use a hash map."},
        )
        assert rw_gem.status_code == 200
        assert rw_gem.json()["source"] == "gemini"
        assert "RateGuard" in captured_prompts[0]

        retry_res = client.post(
            f"/ai-interview/sessions/{sid}/retry-question",
            json={
                "question": q1_text,
                "new_answer": "We traverse with BFS using a queue in O(V+E) time and O(V) space, handling cycles with a visited set.",
                "topic": "graph traversal",
                "difficulty": "medium",
            },
        )
        assert retry_res.status_code == 200
        rt_data = retry_res.json()
        assert rt_data["previous_score"] == orig_avg
        assert rt_data["retry_score"] == 91.0
        assert rt_data["score_delta"] == round(91.0 - orig_avg, 1)
        assert rt_data["eval_source"] == "gemini"
        # Ensure original session history/avg_score were NOT mutated
        assert len(messages_store.docs) == orig_msg_count
        assert sessions_store.docs[0].avg_score == orig_avg

        # 3. /export?format=md and ?format=pdf
        md_res = client.get(f"/ai-interview/sessions/{sid}/export?format=md")
        assert md_res.status_code == 200
        assert "text/markdown" in md_res.headers["content-type"]
        assert "attachment;" in md_res.headers["content-disposition"]
        assert "ProbeAI Interview Coaching Packet" in md_res.text
        assert q1_text in md_res.text

        pdf_res = client.get(f"/ai-interview/sessions/{sid}/export?format=pdf")
        assert pdf_res.status_code == 200
        assert pdf_res.headers["content-type"] == "application/pdf"
        assert pdf_res.content.startswith(b"%PDF-")

        # 4. Ownership check: another user gets 404 on rewrite, retry, and export
        app.dependency_overrides[get_current_user] = lambda: user_b
        assert client.post(
            f"/ai-interview/sessions/{sid}/rewrite-answer",
            json={"question": q1_text},
        ).status_code == 404
        assert client.post(
            f"/ai-interview/sessions/{sid}/retry-question",
            json={"question": q1_text, "new_answer": "Another answer attempt."},
        ).status_code == 404
        assert client.get(f"/ai-interview/sessions/{sid}/export?format=md").status_code == 404
    finally:
        app.dependency_overrides.clear()
