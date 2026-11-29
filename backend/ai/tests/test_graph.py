"""Phase 2 tests: LangGraph StateGraph routing, decision rules, state persistence, and fallbacks."""

import asyncio
import json

from backend.ai.metrics import MetricsLogger
from backend.ai.nodes import decide
from backend.ai.service import end_interview, next_turn, start_interview
from backend.ai.state import create_initial_state
from backend.core import gemini_service
from backend.models.documents import AIInterviewMessage, AIInterviewSession


def _make_mock_gemini(monkeypatch, scores: list[int]):
    """Mock Gemini JSON scoring (popping from `scores`) and text question generation."""
    remaining = list(scores)
    calls = {"json": 0, "text": 0}

    async def fake_json(prompt: str, system_instruction: str = None):
        calls["json"] += 1
        score = remaining.pop(0) if remaining else 60
        return {
            "score": score,
            "feedback": f"Mock feedback for score {score}.",
            "strengths": ["Clear structure"] if score >= 70 else [],
            "improvements": ["Add edge cases"] if score < 70 else [],
            "company_fit": "Good fit.",
        }

    async def fake_text(prompt: str, system_instruction: str = None):
        calls["text"] += 1
        return f"Mocked Gemini question #{calls['text']} ({prompt.splitlines()[0][:40]})"

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_json_response", fake_json)
    monkeypatch.setattr(gemini_service, "generate_text_response", fake_text)
    return calls


def test_two_good_answers_raise_difficulty_easy_to_medium_to_hard(monkeypatch, tmp_path):
    _make_mock_gemini(monkeypatch, [85, 90, 80, 88])
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    # Single topic with budget 5 so we stay on topic while climbing easy -> medium -> hard
    plan = [{"topic": "graphs", "target_questions": 5, "weight": 1.0}]
    res = asyncio.run(
        start_interview(
            session_id="up-1",
            round_type="technical",
            target_company="Google",
            target_role="SDE",
            difficulty="easy",
            max_questions=5,
            topics_plan=plan,
        )
    )
    state = res["state"]
    assert state["difficulty"] == "easy"

    # Turn 1: 85 -> good_streak=1 -> ask_same (still easy)
    t1 = asyncio.run(next_turn(state, "good answer 1", metrics_logger=logger))
    assert t1["action"] == "ask_same"
    assert t1["difficulty"] == "easy"
    assert t1["streak"] == {"good": 1, "weak": 0}

    # Turn 2: 90 -> 2 good in a row -> ask_harder, difficulty=medium
    t2 = asyncio.run(next_turn(t1["state"], "good answer 2", metrics_logger=logger))
    assert t2["action"] == "ask_harder"
    assert t2["difficulty"] == "medium"
    assert t2["streak"] == {"good": 0, "weak": 0}

    # Turn 3: 80 -> good_streak=1 -> ask_same (medium)
    t3 = asyncio.run(next_turn(t2["state"], "good answer 3", metrics_logger=logger))
    assert t3["action"] == "ask_same"
    assert t3["difficulty"] == "medium"

    # Turn 4: 88 -> 2 good in a row -> ask_harder, difficulty=hard
    t4 = asyncio.run(next_turn(t3["state"], "good answer 4", metrics_logger=logger))
    assert t4["action"] == "ask_harder"
    assert t4["difficulty"] == "hard"
    assert t4["state"]["difficulty_history"] == ["easy", "easy", "medium", "medium", "hard"]


def test_two_weak_answers_lower_difficulty_and_give_hint(monkeypatch, tmp_path):
    _make_mock_gemini(monkeypatch, [20, 30, 25, 15])
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    plan = [{"topic": "caching", "target_questions": 5, "weight": 1.0}]
    res = asyncio.run(
        start_interview(
            session_id="down-1",
            round_type="technical",
            target_company="Amazon",
            target_role="Backend Developer",
            difficulty="medium",
            max_questions=5,
            topics_plan=plan,
        )
    )

    t1 = asyncio.run(next_turn(res["state"], "not sure", metrics_logger=logger))
    assert t1["action"] == "ask_same"
    assert t1["difficulty"] == "medium"
    assert t1["streak"] == {"good": 0, "weak": 1}

    # Turn 2: 2 weak in a row -> lower to easy + hint
    t2 = asyncio.run(next_turn(t1["state"], "still unsure", metrics_logger=logger))
    assert t2["action"] == "ask_easier_or_hint"
    assert t2["difficulty"] == "easy"
    assert "hint" in t2["action_reason"].lower()

    # Turns 3 & 4 at easy: 2 more weak answers stay at easy with hint
    t3 = asyncio.run(next_turn(t2["state"], "blank", metrics_logger=logger))
    assert t3["action"] == "ask_same"
    t4 = asyncio.run(next_turn(t3["state"], "blank again", metrics_logger=logger))
    assert t4["action"] == "ask_easier_or_hint"
    assert t4["difficulty"] == "easy"


def test_middle_score_resets_streaks(monkeypatch, tmp_path):
    _make_mock_gemini(monkeypatch, [85, 55, 85])
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    plan = [{"topic": "api design", "target_questions": 5, "weight": 1.0}]
    res = asyncio.run(
        start_interview(
            session_id="mid-1",
            round_type="technical",
            difficulty="medium",
            max_questions=5,
            topics_plan=plan,
        )
    )

    t1 = asyncio.run(next_turn(res["state"], "strong", metrics_logger=logger))
    assert t1["streak"] == {"good": 1, "weak": 0}

    t2 = asyncio.run(next_turn(t1["state"], "okayish", metrics_logger=logger))
    assert t2["action"] == "ask_same"
    assert t2["streak"] == {"good": 0, "weak": 0}

    t3 = asyncio.run(next_turn(t2["state"], "strong again", metrics_logger=logger))
    assert t3["action"] == "ask_same"
    assert t3["difficulty"] == "medium"
    assert t3["streak"] == {"good": 1, "weak": 0}


def test_topic_switches_when_topic_budget_exhausted_and_preserves_earned_promotion(monkeypatch, tmp_path):
    _make_mock_gemini(monkeypatch, [80, 85])
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    plan = [
        {"topic": "graph traversal", "target_questions": 2, "weight": 1.0},
        {"topic": "dynamic programming", "target_questions": 2, "weight": 1.0},
    ]
    res = asyncio.run(
        start_interview(
            session_id="switch-1",
            round_type="technical",
            target_company="Google",
            difficulty="easy",
            max_questions=4,
            topics_plan=plan,
        )
    )

    t1 = asyncio.run(next_turn(res["state"], "good 1", metrics_logger=logger))
    assert t1["topic"] == "graph traversal"
    assert t1["action"] == "ask_same"

    # Q2 reaches target_questions=2 on graph traversal AND earns 2-good-streak promotion
    t2 = asyncio.run(next_turn(t1["state"], "good 2", metrics_logger=logger))
    assert t2["action"] == "switch_topic"
    assert t2["topic"] == "dynamic programming"
    assert t2["difficulty"] == "medium"


def test_topic_switches_early_on_mastery_at_hard(monkeypatch, tmp_path):
    _make_mock_gemini(monkeypatch, [90, 92])
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    plan = [
        {"topic": "distributed locks", "target_questions": 4, "weight": 1.0},
        {"topic": "consensus algorithms", "target_questions": 2, "weight": 1.0},
    ]
    res = asyncio.run(
        start_interview(
            session_id="mastery-1",
            round_type="technical",
            target_company="Google",
            difficulty="hard",
            max_questions=6,
            topics_plan=plan,
        )
    )

    t1 = asyncio.run(next_turn(res["state"], "excellent 1", metrics_logger=logger))
    assert t1["action"] == "ask_same"
    assert t1["topic"] == "distributed locks"

    # 2 strong answers at hard -> switch early despite target_questions=4
    t2 = asyncio.run(next_turn(t1["state"], "excellent 2", metrics_logger=logger))
    assert t2["action"] == "switch_topic"
    assert t2["topic"] == "consensus algorithms"
    assert "mastery" in t2["action_reason"].lower()


def test_interview_ends_on_budget_and_force_end(monkeypatch, tmp_path):
    _make_mock_gemini(monkeypatch, [75, 75, 75])
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    res = asyncio.run(
        start_interview(
            session_id="end-1",
            round_type="technical",
            difficulty="medium",
            max_questions=2,
        )
    )

    t1 = asyncio.run(next_turn(res["state"], "ans 1", metrics_logger=logger))
    assert t1["should_end"] is False
    assert t1["question_number"] == 2

    # Answering Q2 hits max_questions=2 -> finish
    t2 = asyncio.run(next_turn(t1["state"], "ans 2", metrics_logger=logger))
    assert t2["action"] == "finish"
    assert t2["should_end"] is True
    assert t2["next_question"] == ""

    summary = end_interview(t2["state"])
    assert summary["action_history"][-1] == "finish"

    # Also test user-requested early end
    res2 = asyncio.run(start_interview(session_id="end-2", round_type="hr", max_questions=5))
    t_force = asyncio.run(next_turn(res2["state"], "final ans", force_end=True, metrics_logger=logger))
    assert t_force["action"] == "finish"
    assert t_force["should_end"] is True


def test_decide_is_pure_python_without_llm_calls(monkeypatch):
    def boom(*args, **kwargs):
        raise AssertionError("decide() must not call Gemini")

    monkeypatch.setattr(gemini_service, "generate_json_response", boom)
    monkeypatch.setattr(gemini_service, "generate_text_response", boom)

    state = create_initial_state("pure-1", "technical", ["t1", "t2"], difficulty="easy", max_questions=4)
    state["asked_per_topic"] = {"t1": 1}
    state["good_streak"] = 1
    state["last_score"] = 85

    out = asyncio.run(decide(state))
    assert out["action"] == "ask_harder"
    assert out["difficulty"] == "medium"


def test_state_json_roundtrip_and_gemini_exception_fallback(monkeypatch, tmp_path):
    async def fail_json(*args, **kwargs):
        raise RuntimeError("503 rate limited")

    async def fail_text(*args, **kwargs):
        raise RuntimeError("503 rate limited")

    monkeypatch.setattr(gemini_service, "HAS_GEMINI", True)
    monkeypatch.setattr(gemini_service, "generate_json_response", fail_json)
    monkeypatch.setattr(gemini_service, "generate_text_response", fail_text)
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    start = asyncio.run(start_interview(session_id="rt-1", round_type="technical", target_company="Google", max_questions=3))
    assert start["source"] == "fallback"

    # Simulate MongoDB JSON round-trip between turns
    persisted_json = json.dumps(start["state"])
    restored_dict = json.loads(persisted_json)

    t1 = asyncio.run(next_turn(restored_dict, "short", metrics_logger=logger))
    assert t1["eval_source"] == "fallback"
    assert t1["source"] == "fallback"
    assert t1["question_number"] == 2

    t2 = asyncio.run(next_turn(json.loads(json.dumps(t1["state"])), "still short", metrics_logger=logger))
    assert t2["question_number"] == 3
    assert t2["action"] in ("ask_easier_or_hint", "switch_topic")

    t3 = asyncio.run(next_turn(json.loads(json.dumps(t2["state"])), "final", metrics_logger=logger))
    assert t3["action"] == "finish"
    assert t3["should_end"] is True


def test_beanie_session_model_accepts_agent_state_fields():
    sess = AIInterviewSession.model_construct(
        user_id="user-1",
        round_type="technical",
        target_company="Google",
        target_role="SDE",
        difficulty="medium",
        max_questions=5,
        current_topic="graph traversal",
        difficulty_history=["medium", "hard"],
        agent_state={"question_num": 2, "good_streak": 1},
    )
    assert sess.current_topic == "graph traversal"
    assert sess.difficulty_history == ["medium", "hard"]
    assert sess.agent_state["question_num"] == 2

    msg = AIInterviewMessage.model_construct(
        session_id="sess-1",
        role="interviewer",
        content="Explain Tarjan's algorithm.",
        topic="graph traversal",
        difficulty="hard",
        action="ask_harder",
    )
    assert msg.topic == "graph traversal"
    assert msg.action == "ask_harder"


def test_timed_mode_decide_wraps_up_when_deadline_reached(monkeypatch):
    import time as _time
    from backend.ai.state import deserialize_state

    # Legacy serialized state without mode/deadline_ts still deserializes cleanly
    legacy = deserialize_state({"question_num": 2, "max_questions": 5, "difficulty": "medium"})
    assert legacy["mode"] == "questions"
    assert legacy["deadline_ts"] is None

    # Active timed session before deadline continues even past small max_questions
    future_state = create_initial_state(
        session_id="timed-1",
        round_type="system_design",
        topic_pool=["rate limiter", "sharding"],
        max_questions=2,
        mode="timed",
        duration_mins=15,
        deadline_ts=_time.time() + 600,
    )
    future_state["question_num"] = 3
    future_state["last_score"] = 75
    out_continue = asyncio.run(decide(future_state))
    assert out_continue["should_end"] is False
    assert out_continue["action"] != "finish"

    # Expired timed session wraps up cleanly
    expired_state = create_initial_state(
        session_id="timed-2",
        round_type="dsa",
        topic_pool=["graphs", "dp"],
        max_questions=20,
        mode="timed",
        duration_mins=15,
        deadline_ts=_time.time() - 1,
    )
    expired_state["question_num"] = 2
    expired_state["last_score"] = 80
    out_end = asyncio.run(decide(expired_state))
    assert out_end["should_end"] is True
    assert out_end["action"] == "finish"
    assert "15 min" in out_end["action_reason"]
