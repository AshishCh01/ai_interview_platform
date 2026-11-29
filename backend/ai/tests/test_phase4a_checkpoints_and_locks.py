"""Tier 4 Phase 4A tests: cyclic interrupt() graph, mid-turn commands, AsyncMongoCheckpointSaver, and distributed locks."""

import asyncio
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.types import Command
from pymongo.errors import DuplicateKeyError

from backend.ai import service as ai_service
from backend.ai.checkpointer import AsyncMongoCheckpointSaver
from backend.ai.graph import build_interview_graph
from backend.ai.locks import DistributedSessionLock
from backend.ai.metrics import MetricsLogger
from backend.ai.state import create_initial_state
from backend.app import app
from backend.auth.dependencies import get_current_user
from backend.auth.jwt_handler import create_access_token
from backend.core import database as db_mod, gemini_service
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


class _FakeAsyncCursor:
    def __init__(self, docs: list[dict]):
        self._docs = list(docs)
        self._idx = 0

    def __aiter__(self):
        return self

    async def __anext__(self):
        if self._idx >= len(self._docs):
            raise StopAsyncIteration
        item = self._docs[self._idx]
        self._idx += 1
        return item

    async def to_list(self, length=None):
        if length is None:
            return list(self._docs)
        return list(self._docs[:length])


class _FakeAsyncMongoCollection:
    """Minimal async PyMongo collection fake supporting checkpoints & TTL lease locks."""

    def __init__(self, key_fields: tuple[str, ...]):
        self.docs: list[dict] = []
        self.key_fields = key_fields
        self.indexes: list[tuple] = []

    async def create_index(self, keys, **kwargs):
        self.indexes.append((tuple(keys), kwargs))
        return "idx"

    def _matches(self, doc: dict, query: dict) -> bool:
        for k, v in query.items():
            if k == "$or":
                if not any(self._matches(doc, sub) for sub in v):
                    return False
                continue
            parts = k.split(".")
            cur = doc
            for p in parts:
                if isinstance(cur, dict) and p in cur:
                    cur = cur[p]
                else:
                    cur = None
                    break
            if isinstance(v, dict):
                if "$lt" in v and not (cur is not None and cur < v["$lt"]):
                    return False
                if "$lte" in v and not (cur is not None and cur <= v["$lte"]):
                    return False
            elif cur != v:
                return False
        return True

    async def find_one(self, query: dict, sort=None):
        matched = [d for d in self.docs if self._matches(d, query)]
        if sort:
            for field, direction in reversed(sort):
                matched.sort(key=lambda d: d.get(field), reverse=(direction < 0))
        return dict(matched[0]) if matched else None

    def find(self, query: dict, limit: int = 0, sort=None):
        matched = [dict(d) for d in self.docs if self._matches(d, query)]
        if sort:
            for field, direction in reversed(sort):
                matched.sort(key=lambda d: d.get(field), reverse=(direction < 0))
        if limit and limit > 0:
            matched = matched[:limit]
        return _FakeAsyncCursor(matched)

    async def update_one(self, query: dict, update: dict, upsert: bool = False):
        for d in self.docs:
            if self._matches(d, query):
                if "$set" in update:
                    d.update(update["$set"])
                return
        if upsert:
            new_doc = dict(query)
            if "$set" in update:
                new_doc.update(update["$set"])
            if "$setOnInsert" in update:
                new_doc.update(update["$setOnInsert"])
            self.docs.append(new_doc)

    async def bulk_write(self, operations):
        for op in operations:
            filt = op._filter
            upd = op._doc
            await self.update_one(filt, upd, upsert=op._upsert)

    async def find_one_and_update(self, query: dict, update: dict, upsert: bool = False, return_document=None):
        for d in self.docs:
            if self._matches(d, query):
                if "$set" in update:
                    d.update(update["$set"])
                return dict(d)
        if upsert:
            pk = query.get("_id")
            if pk is not None and any(d.get("_id") == pk for d in self.docs):
                raise DuplicateKeyError("E11000 duplicate key error")
            new_doc = {"_id": pk} if pk is not None else {}
            if "$set" in update:
                new_doc.update(update["$set"])
            self.docs.append(new_doc)
            return dict(new_doc)
        return None

    async def delete_one(self, query: dict):
        for idx, d in enumerate(self.docs):
            if self._matches(d, query):
                self.docs.pop(idx)
                return

    async def delete_many(self, query: dict):
        self.docs = [d for d in self.docs if not self._matches(d, query)]


class _FakeAsyncMongoDB:
    def __init__(self):
        self._cols: dict[str, _FakeAsyncMongoCollection] = {}

    def __getitem__(self, name: str) -> _FakeAsyncMongoCollection:
        if name not in self._cols:
            self._cols[name] = _FakeAsyncMongoCollection(("_id",))
        return self._cols[name]


class _FakeAsyncMongoClient:
    def __init__(self):
        self._dbs: dict[str, _FakeAsyncMongoDB] = {}
        self.closed = False

    def __getitem__(self, name: str) -> _FakeAsyncMongoDB:
        if name not in self._dbs:
            self._dbs[name] = _FakeAsyncMongoDB()
        return self._dbs[name]

    async def close(self):
        self.closed = True


def _setup_router_fake_db(monkeypatch):
    sessions_store: list = []
    messages_store: list = []

    class FakeSession:
        id = _FieldExpr("id")
        user_id = _FieldExpr("user_id")
        status = _FieldExpr("status")
        created_at = _FieldExpr("created_at")

        def __init__(self, **kwargs):
            self.id = kwargs.get("id", PydanticObjectId())
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.status = kwargs.get("status", "active")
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
            for k, v in kwargs.items():
                setattr(self, k, v)
            self.created_at = datetime.now(timezone.utc)

        async def insert(self):
            messages_store.append(self)
            return self

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in messages_store if _match_filters(d, filters)])

    user = SimpleNamespace(
        id=PydanticObjectId(),
        email="phase4a@test.ai",
        name="Phase 4A Tester",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )

    class FakeUser:
        @classmethod
        async def get(cls, oid):
            return user if str(oid) == str(user.id) else None

    monkeypatch.setattr(ai_interview_router, "AIInterviewSession", FakeSession)
    monkeypatch.setattr(ai_interview_router, "AIInterviewMessage", FakeMessage)
    monkeypatch.setattr(ai_interview_router, "User", FakeUser)
    monkeypatch.setattr(ai_service, "default_metrics_logger", MetricsLogger(enabled=False))

    async def _no_resume(uid, resume_id=None):
        return None

    monkeypatch.setattr(ai_service, "load_user_resume_context", _no_resume)
    return user, sessions_store, messages_store


def test_cyclic_graph_interrupt_resume_and_topic_switch(monkeypatch):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    graph = build_interview_graph(checkpointer=InMemorySaver())
    cfg = {"configurable": {"thread_id": "cyclic-direct-1"}}

    init = create_initial_state(
        session_id="cyclic-direct-1",
        round_type="technical",
        topic_pool=["graphs", "dp"],
        topics_plan=[
            {"topic": "graphs", "target_questions": 1, "weight": 1.0},
            {"topic": "dp", "target_questions": 1, "weight": 1.0},
        ],
        max_questions=2,
        difficulty="medium",
    )

    async def _run():
        s0 = await graph.ainvoke(init, config=cfg)
        assert s0["question_num"] == 1
        assert s0["current_question"]
        snap0 = await graph.aget_state(cfg)
        assert snap0.next == ("wait_for_answer",)

        # Turn 1: answer Q1 -> switches topic to dp and parks at wait_for_answer for Q2
        s1 = await graph.ainvoke(
            Command(resume={"command": "answer", "answer": "Use BFS with O(V+E) complexity."}),
            config=cfg,
        )
        assert s1["question_num"] == 2
        assert s1["action"] == "switch_topic"
        assert s1["topic"] == "dp"
        snap1 = await graph.aget_state(cfg)
        assert snap1.next == ("wait_for_answer",)

        # Turn 2: answer Q2 -> hits max_questions=2 -> finish -> END
        s2 = await graph.ainvoke(
            Command(resume={"command": "answer", "answer": "Memoize overlapping subproblems."}),
            config=cfg,
        )
        assert s2["action"] == "finish"
        assert s2["should_end"] is True
        snap2 = await graph.aget_state(cfg)
        assert snap2.next == ()

        history = [h async for h in graph.aget_state_history(cfg)]
        assert len(history) >= 6

    asyncio.run(_run())


def test_mid_turn_hint_pause_and_skip_topic_preserve_question_num_and_scores(monkeypatch, tmp_path):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    async def _run():
        started = await ai_service.start_interview(
            session_id="cmd-1",
            round_type="dsa",
            target_company="Google",
            max_questions=2,
            topics_plan=[
                {"topic": "graphs", "target_questions": 1, "weight": 1.0},
                {"topic": "dynamic programming", "target_questions": 1, "weight": 1.0},
                {"topic": "tries", "target_questions": 1, "weight": 1.0},
            ],
        )
        assert started["question_number"] == 1
        assert started["topic"] == "graphs"

        # 1. Request a hint -> 1-sentence hint, question_num stays 1, last_score remains None
        hint_res = await ai_service.next_turn(
            state=started["state"],
            session_id="cmd-1",
            command="hint",
            metrics_logger=logger,
        )
        assert hint_res["command"] == "hint"
        assert hint_res["question_number"] == 1
        assert hint_res["hints_used"] == 1
        assert hint_res["hint"].startswith("Hint:")
        assert hint_res["state"]["last_score"] is None

        # 2. Pause -> paused=True, question_num stays 1, last_score remains None
        pause_res = await ai_service.next_turn(
            state=hint_res["state"],
            session_id="cmd-1",
            command="pause",
            metrics_logger=logger,
        )
        assert pause_res["command"] == "pause"
        assert pause_res["paused"] is True
        assert pause_res["question_number"] == 1
        assert pause_res["state"]["last_score"] is None

        # 3. Skip topic -> advances to dynamic programming, question_num still 1, no dummy score
        skip_res = await ai_service.next_turn(
            state=pause_res["state"],
            session_id="cmd-1",
            command="skip_topic",
            metrics_logger=logger,
        )
        assert skip_res["command"] == "skip_topic"
        assert skip_res["topic"] == "dynamic programming"
        assert skip_res["question_number"] == 1
        assert skip_res["next_question"]
        assert skip_res["state"]["last_score"] is None
        assert skip_res["state"]["paused"] is False

        # 4. Normal answer on Q1 -> scores Q1 and moves to Q2
        ans1 = await ai_service.next_turn(
            state=skip_res["state"],
            answer="Top-down memoization caches overlapping subproblems in O(n) time.",
            session_id="cmd-1",
            metrics_logger=logger,
        )
        assert ans1["question_number"] == 2
        assert ans1["score"] >= 30
        assert ans1["should_end"] is False

        checkpoints = await ai_service.get_session_checkpoints("cmd-1")
        assert len(checkpoints) >= 4
        assert any(cp.get("hints_used", 0) >= 1 for cp in checkpoints)

    asyncio.run(_run())


def test_async_mongo_checkpoint_saver_durable_cycle_and_injection_guard(monkeypatch):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    fake_client = _FakeAsyncMongoClient()
    saver = AsyncMongoCheckpointSaver(fake_client, "probeai_test")
    graph = build_interview_graph(checkpointer=saver)
    cfg = {"configurable": {"thread_id": "mongo-thread-1"}}

    init = create_initial_state(
        session_id="mongo-thread-1",
        round_type="system_design",
        topic_pool=["rate limiter", "caching"],
        max_questions=2,
    )

    async def _run():
        await graph.ainvoke(init, config=cfg)
        checkpoints_col = fake_client["probeai_test"]["ai_graph_checkpoints"]
        assert len(checkpoints_col.docs) >= 1

        # Simulate brand-new graph instance reading from the same Mongo checkpoint store
        graph_reloaded = build_interview_graph(
            checkpointer=AsyncMongoCheckpointSaver(fake_client, "probeai_test")
        )
        snap = await graph_reloaded.aget_state(cfg)
        assert snap.next == ("wait_for_answer",)
        assert snap.values["question_num"] == 1

        res = await graph_reloaded.ainvoke(
            Command(resume={"command": "answer", "answer": "Use token bucket with Redis Lua scripts."}),
            config=cfg,
        )
        assert res["question_num"] == 2

        # MQL operator injection attempt must raise ValueError
        try:
            await saver.aget_tuple({"configurable": {"thread_id": {"$ne": ""}}})  # type: ignore[dict-item]
            raise AssertionError("Expected ValueError on non-string thread_id")
        except ValueError:
            pass

        await saver.adelete_thread("mongo-thread-1")
        assert len(checkpoints_col.docs) == 0

    asyncio.run(_run())


def test_distributed_mongo_and_redis_locks_contention_token_safety_and_stale_lease(monkeypatch):
    fake_client = _FakeAsyncMongoClient()
    monkeypatch.setattr(db_mod, "_mongo_client", fake_client)
    monkeypatch.setattr(db_mod, "_mongo_db_name", "probeai_test")
    monkeypatch.setattr("backend.ai.locks.get_mongo_client", lambda: fake_client)
    monkeypatch.setattr("backend.ai.locks.get_mongo_db_name", lambda: "probeai_test")
    DistributedSessionLock._ttl_index_clients.clear()

    async def _run_mongo():
        # Two distinct lock objects simulating two separate Uvicorn worker processes
        lock_w1 = DistributedSessionLock("sess-lock-1", lease_seconds=10.0)
        lock_w2 = DistributedSessionLock("sess-lock-1", lease_seconds=10.0)

        assert await lock_w1.try_acquire() is True
        assert await lock_w2.try_acquire() is False  # Contended!

        # Token-safe release: wrong owner token cannot delete W1's lock
        await lock_w2._release_distributed("mongo", "forged-token")
        assert await lock_w2.try_acquire() is False

        # Simulate crashed worker whose lease expired in MongoDB -> W2 steals stale lease cleanly
        col = fake_client["probeai_test"]["session_locks"]
        col.docs[0]["expires_at"] = datetime.now(timezone.utc) - timedelta(seconds=5)
        assert await lock_w2.try_acquire() is True

        # W1 releasing its old token cannot delete W2's newly acquired lease
        await lock_w1.arelease()
        assert len(col.docs) == 1
        assert col.docs[0]["owner_token"] == lock_w2._owner_token

        await lock_w2.arelease()
        assert len(col.docs) == 0

    asyncio.run(_run_mongo())

    # Also verify Redis lock path via fake redis.asyncio client
    class _FakeRedis:
        def __init__(self):
            self.kv: dict[str, str] = {}

        async def set(self, key: str, val: str, nx: bool = False, px: int = 0):
            if nx and key in self.kv:
                return False
            self.kv[key] = val
            return True

        async def eval(self, script: str, numkeys: int, key: str, token: str):
            if self.kv.get(key) == token:
                del self.kv[key]
                return 1
            return 0

    fake_redis = _FakeRedis()
    monkeypatch.setattr(DistributedSessionLock, "_get_redis", classmethod(lambda cls: fake_redis))

    async def _run_redis():
        r1 = DistributedSessionLock("sess-redis-1", lease_seconds=10.0)
        r2 = DistributedSessionLock("sess-redis-1", lease_seconds=10.0)
        assert await r1.try_acquire() is True
        assert await r2.try_acquire() is False
        await r1.arelease()
        assert await r2.try_acquire() is True
        await r2.arelease()

    asyncio.run(_run_redis())


def test_rest_and_websocket_mid_turn_commands_and_checkpoints_endpoint(monkeypatch):
    user, _, messages_store = _setup_router_fake_db(monkeypatch)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    token = create_access_token(str(user.id))

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        start_res = client.post(
            "/ai-interview/start",
            json={"round_type": "technical", "target_company": "Google", "max_questions": 2},
        )
        assert start_res.status_code == 200
        sid = start_res.json()["session_id"]
        orig_topic = start_res.json()["topic"]

        # REST hint command
        hint_res = client.post(
            "/ai-interview/command",
            json={"session_id": sid, "command": "hint"},
        )
        assert hint_res.status_code == 200
        h_data = hint_res.json()
        assert h_data["command"] == "hint"
        assert h_data["question_number"] == 1
        assert h_data["hint"]

        # WebSocket skip_topic command + normal answer completion
        with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
            ws.send_json({"type": "auth", "token": token})
            snap = ws.receive_json()
            assert snap["type"] == "session_state"

            ws.send_json({"type": "command", "command": "skip_topic"})
            evs = []
            while True:
                ev = ws.receive_json()
                evs.append(ev)
                if ev["type"] == "question_done":
                    break
            done_skip = evs[-1]
            assert done_skip["command"] == "skip_topic"
            assert done_skip["question_number"] == 1
            assert done_skip["topic"] != orig_topic
            assert done_skip["should_end"] is False

            # Candidate still hasn't recorded any candidate answer yet
            assert len([m for m in messages_store if m.role == "candidate"]) == 0

            # Answer Q1 -> advances to Q2
            ws.send_json({"type": "answer", "answer": "Use a hash map and dynamic programming memoization."})
            evs_a1 = []
            while True:
                ev = ws.receive_json()
                evs_a1.append(ev)
                if ev["type"] == "question_done":
                    break
            assert evs_a1[-1]["question_number"] == 2
            assert evs_a1[-1]["should_end"] is False

        # Inspect checkpoints endpoint
        cp_res = client.get(f"/ai-interview/sessions/{sid}/checkpoints")
        assert cp_res.status_code == 200
        cp_data = cp_res.json()
        assert cp_data["session_id"] == sid
        assert len(cp_data["checkpoints"]) >= 3
    finally:
        app.dependency_overrides.clear()
