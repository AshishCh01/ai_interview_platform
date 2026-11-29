"""Phase 4B tests: round-specialized critic subgraphs, CandidateMemory, OTEL/MetricsLogger telemetry."""

import asyncio
import csv
import json
from datetime import datetime, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient

from backend.ai import service as ai_service
from backend.ai.critics import evaluate_with_critic
from backend.ai.metrics import MetricsLogger, TurnMetric
from backend.ai.resume_context import build_resume_aware_topics_plan, load_user_candidate_memory
from backend.ai.telemetry import trace_ai_span
from backend.app import app
from backend.auth.dependencies import get_current_user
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


def test_critic_routing_pillar_accumulation_and_json_repair(monkeypatch, tmp_path):
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=True)

    # 1. System Design: cumulative design_pillars_covered + uncovered next_pillar_focus probe
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    async def _run_sd():
        started = await ai_service.start_interview(
            session_id="critic-sd-1",
            round_type="system_design",
            max_questions=3,
        )
        t1 = await ai_service.next_turn(
            state=started["state"],
            answer="We expect 10k read QPS at <50ms p95 latency behind a REST API gateway endpoint.",
            session_id="critic-sd-1",
            metrics_logger=logger,
        )
        assert t1["critic_type"] == "system_design_critic"
        assert "nfrs_scale" in t1["design_pillars_covered"]
        assert "api_contract" in t1["design_pillars_covered"]
        assert t1["probe_hint"]
        assert "Data Model & Sharding" in t1["probe_hint"]

        # Turn 2 adds caching_async without repeating Turn 1 pillars -> cumulative pillars preserved
        t2 = await ai_service.next_turn(
            state=t1["state"],
            answer="Add a Redis cache-aside layer with LRU eviction and Kafka async workers for spikes.",
            session_id="critic-sd-1",
            metrics_logger=logger,
        )
        assert "nfrs_scale" in t2["design_pillars_covered"]
        assert "caching_async" in t2["design_pillars_covered"]

    asyncio.run(_run_sd())

    # 2. Gemini JSON repair tracking (`json_repair_used=True`)
    async def _repaired_json(prompt: str, system_instruction: str = None):
        return '```json\n{"score": 84, "feedback": "Solid STAR.", "situation": 21, "task": 20, "action": 22, "result": 21, "ownership_signal": "individual", "missing_star_parts": [],}\n```'

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_json_response", _repaired_json)

    res = asyncio.run(
        evaluate_with_critic(
            round_type="behavioral",
            question="Tell me about an ownership moment.",
            answer="Situation, Task, Action, Result.",
        )
    )
    assert res["eval_source"] == "gemini"
    assert res["fallback_used"] is False
    assert res["json_repair_used"] is True
    assert res["critic_type"] == "behavioral_critic"
    assert res["evaluation"]["score"] == 84

    rows = [json.loads(line) for line in logger.jsonl_path.read_text(encoding="utf-8").splitlines()]
    assert len(rows) == 2
    assert rows[0]["critic_type"] == "system_design_critic"
    assert rows[0]["fallback_used"] is True
    assert rows[0]["eval_source"] == "fallback"


def test_metrics_logger_legacy_csv_compatibility_and_otel_span(tmp_path):
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=True)
    # Write a legacy Phase 1 CSV header without Phase 4B columns
    logger.metrics_dir.mkdir(parents=True, exist_ok=True)
    logger.csv_path.write_text(
        "session_id,turn,transport,round_type,company,role,topic,difficulty,score,action,source,eval_latency_ms,gen_latency_ms,total_latency_ms,ttft_ms,timestamp\n",
        encoding="utf-8",
    )

    logger.log(
        TurnMetric(
            session_id="s-legacy",
            turn=1,
            transport="ws",
            round_type="dsa",
            company="Google",
            role="SDE",
            topic="graphs",
            difficulty="medium",
            score=80,
            action="ask_same",
            source="gemini",
            eval_source="gemini",
            fallback_used=False,
            json_repair_used=True,
            critic_type="dsa_technical_critic",
        )
    )

    with logger.csv_path.open("r", encoding="utf-8") as f:
        csv_rows = list(csv.DictReader(f))
    assert len(csv_rows) == 1
    assert csv_rows[0]["session_id"] == "s-legacy"

    jsonl_row = json.loads(logger.jsonl_path.read_text(encoding="utf-8").strip())
    assert jsonl_row["json_repair_used"] is True
    assert jsonl_row["critic_type"] == "dsa_technical_critic"

    # OpenTelemetry no-op span runs cleanly with attributes
    with trace_ai_span("ai.test_span", {"round_type": "dsa", "score": 80}):
        pass


def test_candidate_memory_upsert_idempotency_and_topic_boosting(monkeypatch):
    sessions_store: list = []
    messages_store: list = []
    memories_store: list = []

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
            self.memory_synced = kwargs.get("memory_synced", False)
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

    class FakeCandidateMemory:
        user_id = _FieldExpr("user_id")
        round_type = _FieldExpr("round_type")
        topic = _FieldExpr("topic")
        avg_score = _FieldExpr("avg_score")

        def __init__(self, **kwargs):
            self.id = PydanticObjectId()
            for k, v in kwargs.items():
                setattr(self, k, v)

        async def insert(self):
            memories_store.append(self)
            return self

        async def save(self):
            return self

        @classmethod
        async def find_one(cls, *filters):
            for d in memories_store:
                if _match_filters(d, filters):
                    return d
            return None

        @classmethod
        def find(cls, *filters):
            return _FakeQuery([d for d in memories_store if _match_filters(d, filters)])

    user = SimpleNamespace(
        id=PydanticObjectId(),
        email="mem@test.ai",
        name="Memory Tester",
        avatar_url=None,
        is_active=True,
        created_at=datetime.now(timezone.utc),
    )

    monkeypatch.setattr(ai_interview_router, "AIInterviewSession", FakeSession)
    monkeypatch.setattr(ai_interview_router, "AIInterviewMessage", FakeMessage)
    monkeypatch.setattr(ai_interview_router, "CandidateMemory", FakeCandidateMemory)
    monkeypatch.setattr("backend.ai.resume_context.CandidateMemory", FakeCandidateMemory)
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    monkeypatch.setattr(ai_service, "default_metrics_logger", MetricsLogger(enabled=False))

    async def _no_resume(uid, resume_id=None):
        return None

    monkeypatch.setattr(ai_service, "load_user_resume_context", _no_resume)

    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        # Session 1: weak answer on first topic -> completes -> writes CandidateMemory
        s1 = client.post(
            "/ai-interview/start",
            json={"round_type": "technical", "max_questions": 1, "use_resume": False},
        )
        assert s1.status_code == 200
        sid1 = s1.json()["session_id"]
        weak_topic = s1.json()["topic"]
        assert s1.json()["has_memory"] is False

        r1 = client.post(
            "/ai-interview/respond",
            json={"session_id": sid1, "answer": "Not sure."},
        )
        assert r1.status_code == 200
        assert r1.json()["should_end"] is True
        assert r1.json()["critic_type"] == "dsa_technical_critic"

        assert len(memories_store) == 1
        assert memories_store[0].topic == weak_topic
        assert memories_store[0].attempts == 1
        assert memories_store[0].avg_score < 45

        # Calling /end again must be idempotent and NOT double-count attempts
        end_again = client.post("/ai-interview/end", json={"session_id": sid1})
        assert end_again.status_code == 200
        assert memories_store[0].attempts == 1

        # /ai-interview/memory returns persisted records
        mem_res = client.get("/ai-interview/memory?round_type=technical")
        assert mem_res.status_code == 200
        assert len(mem_res.json()["memories"]) == 1

        # Verify load_user_candidate_memory + build_resume_aware_topics_plan boost weak topic
        loaded = asyncio.run(load_user_candidate_memory(str(user.id), round_type="technical"))
        assert loaded[0]["topic"] == weak_topic
        plan = build_resume_aware_topics_plan(
            topic_pool=["arrays", "caching", weak_topic],
            round_type="technical",
            max_questions=4,
            candidate_memory=loaded,
        )
        assert plan[0]["topic"] == weak_topic

        # Session 2: automatically prioritizes weak_topic and surfaces memory_weak_topics
        s2 = client.post(
            "/ai-interview/start",
            json={"round_type": "technical", "target_company": "Google", "max_questions": 3, "use_resume": False},
        )
        assert s2.status_code == 200
        s2_data = s2.json()
        assert s2_data["has_memory"] is True
        assert weak_topic in s2_data["memory_weak_topics"]
        assert s2_data["topic"] == weak_topic
    finally:
        app.dependency_overrides.clear()
