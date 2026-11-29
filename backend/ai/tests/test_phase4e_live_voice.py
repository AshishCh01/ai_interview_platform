import asyncio
import base64
from contextlib import asynccontextmanager
from datetime import datetime, timezone
from types import SimpleNamespace

from beanie import PydanticObjectId
from fastapi.testclient import TestClient

from backend.app import app
from backend.auth.dependencies import get_current_user
from backend.auth.jwt_handler import create_access_token
from backend.core import gemini_service
from backend.ai.live_voice import (
    LiveQuotaError,
    LiveUnavailableError,
    classify_live_error,
    encode_live_audio_chunk,
    send_live_audio,
    connect_live_session,
)
from backend.routers import ai_interview_router


class _FieldExpr:
    def __init__(self, name):
        self.name = name

    def __eq__(self, other):
        return ("eq", self.name, other)

    def __neg__(self):
        return ("desc", self.name)


def test_live_audio_chunk_forwarding_and_encoding(monkeypatch):
    class FakeSession:
        def __init__(self):
            self.audio = None

        async def send_realtime_input(self, **kwargs):
            self.audio = kwargs

    pcm = b"\x00\x01\x02\x03"
    fake = FakeSession()
    asyncio.run(send_live_audio(fake, base64.b64encode(pcm).decode("ascii")))
    blob = fake.audio["audio"]
    assert blob.mime_type == "audio/pcm;rate=16000"
    assert blob.data == pcm
    assert encode_live_audio_chunk(pcm) == base64.b64encode(pcm).decode("ascii")
    assert encode_live_audio_chunk("YWJj") == "YWJj"


def test_live_error_classification():
    quota = classify_live_error(Exception("429 RESOURCE_EXHAUSTED quota exceeded"))
    unavailable = classify_live_error(Exception("connection reset"))
    assert isinstance(quota, LiveQuotaError)
    assert isinstance(unavailable, LiveUnavailableError)


def test_live_connect_uses_verified_sdk_config(monkeypatch):
    captured = {}

    class FakeLive:
        def connect(self, *, model, config):
            captured["model"] = model
            captured["config"] = config

            @asynccontextmanager
            async def session():
                yield SimpleNamespace(receive=lambda: None)

            return session()

    fake_client = SimpleNamespace(aio=SimpleNamespace(live=FakeLive()))
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "client", fake_client)
    monkeypatch.setattr(gemini_service.settings, "gemini_api_key", "test-key")

    async def run():
        async with connect_live_session(system_instruction="Interview the candidate.") as session:
            assert session is not None

    asyncio.run(run())
    assert captured["model"] == "gemini-3.8-live"
    assert captured["config"].response_modalities
    assert captured["config"].input_audio_transcription is not None
    assert captured["config"].output_audio_transcription is not None


def test_live_delivery_metrics_and_turn_metadata_are_preserved():
    metrics = ai_interview_router._sanitize_delivery_metrics({
        "transport": "live",
        "live_latency_ms": 1250,
        "barge_in_count": 2,
        "pause_timestamps": [100.25, 101.5],
    })
    assert metrics == {
        "transport": "live",
        "live_latency_ms": 1250,
        "barge_in_count": 2,
        "pause_timestamps": [100.25, 101.5],
    }


def test_live_capability_endpoint_reports_without_credentials(monkeypatch):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    user = SimpleNamespace(
        id=PydanticObjectId(),
        email="live@test.ai",
        name="Live Tester",
        is_active=True,
    )
    client = TestClient(app)
    app.dependency_overrides[get_current_user] = lambda: user
    try:
        response = client.get("/ai-interview/capabilities")
        assert response.status_code == 200
        assert response.json()["live_voice_available"] is False
        assert response.json()["live_voice_model"] is None
    finally:
        app.dependency_overrides.clear()


def test_live_websocket_rejects_missing_auth_and_unknown_session(monkeypatch):
    client = TestClient(app)

    with client.websocket_connect("/ws/ai-interview/6b0c68f88bf9d3db1e9112d3/live") as websocket:
        websocket.send_json({"type": "auth"})
        message = websocket.receive_json()
        assert message["code"] == "unauthorized"

    user = SimpleNamespace(
        id=PydanticObjectId(),
        email="live@test.ai",
        name="Live Tester",
        is_active=True,
    )
    token = create_access_token(str(user.id))

    class FakeUser:
        @classmethod
        async def get(cls, oid):
            return user

    class FakeSession:
        id = _FieldExpr("id")
        user_id = _FieldExpr("user_id")

        @classmethod
        async def find_one(cls, *filters):
            return None

    monkeypatch.setattr(ai_interview_router, "User", FakeUser)
    monkeypatch.setattr(ai_interview_router, "AIInterviewSession", FakeSession)

    with client.websocket_connect("/ws/ai-interview/6b0c68f88bf9d3db1e9112d3/live") as websocket:
        websocket.send_json({"type": "auth", "token": token})
        message = websocket.receive_json()
        assert message["code"] == "not_found"


def test_live_transcript_turn_persists_to_interview_message(monkeypatch):
    inserted = []

    class FakeQuery:
        def sort(self, *args):
            return self

        async def first_or_none(self):
            return SimpleNamespace(content="Opening live question")

    class FakeMessage:
        session_id = _FieldExpr("session_id")
        role = _FieldExpr("role")
        created_at = _FieldExpr("created_at")

        def __init__(self, **kwargs):
            for key, value in kwargs.items():
                setattr(self, key, value)

        async def insert(self):
            inserted.append(self)
            return self

        @classmethod
        def find(cls, *filters):
            return FakeQuery()

    async def fake_next_turn(**kwargs):
        return {
            "score": 78,
            "feedback": "Clear live answer.",
            "strengths": ["Specific example"],
            "improvements": ["Quantify impact"],
            "company_fit": "Good fit",
            "next_question": "How would you scale that design?",
            "question_number": 2,
            "source": "fallback",
            "eval_source": "fallback",
            "critic_type": "dsa_technical_critic",
            "critic_details": None,
            "design_pillars_covered": [],
            "probe_hint": None,
            "difficulty": "medium",
            "topic": "graph traversal",
            "action": "ask_same",
            "action_reason": "Continue probing",
            "streak": {"good": 1, "weak": 0},
            "should_end": False,
            "state": {
                "difficulty_history": ["medium", "medium"],
                "topic": "graph traversal",
            },
        }

    session = SimpleNamespace(
        id=PydanticObjectId(),
        agent_state={
            "topic": "graph traversal",
            "difficulty": "medium",
            "difficulty_history": ["medium"],
        },
        current_topic="graph traversal",
        difficulty="medium",
        difficulty_history=["medium"],
        total_questions=1,
        async_save=None,
    )

    async def save():
        return None

    session.save = save
    monkeypatch.setattr(ai_interview_router, "AIInterviewMessage", FakeMessage)
    monkeypatch.setattr(ai_interview_router.ai_service, "next_turn", fake_next_turn)

    async def run():
        return await ai_interview_router._process_answer_turn(
            session,
            "I would use breadth-first search and state the O(V+E) complexity.",
            transport="live",
            delivery_metrics={
                "transport": "live",
                "live_latency_ms": 900,
                "barge_in_count": 1,
                "pause_timestamps": [123.4],
            },
        )

    result = asyncio.run(run())
    candidate = [item for item in inserted if getattr(item, "role", None) == "candidate"][0]
    assert candidate.score == 78
    assert candidate.delivery_metrics["transport"] == "live"
    assert candidate.delivery_metrics["barge_in_count"] == 1
    assert result["next_question"] == "How would you scale that design?"
