"""Phase 1 tests: package structure, state, prompts, wrapper compatibility, metrics, and graph smoke test."""

import asyncio
import csv
import json

from backend.ai.metrics import MetricsLogger, TurnMetric
from backend.ai.prompts import (
    COMPANY_PROFILES,
    build_question_prompt,
    build_system_prompt,
    fallback_question,
    fallback_score,
)
from backend.ai.service import end_interview, next_turn, start_interview
from backend.ai.state import (
    build_default_topics_plan,
    create_initial_state,
    normalize_difficulty,
    step_difficulty,
)
from backend.core import gemini_service
from backend.services import ai_engine


def test_difficulty_normalization_and_stepping():
    assert normalize_difficulty("Very Hard") == "hard"
    assert normalize_difficulty("Intermediate") == "medium"
    assert normalize_difficulty("Beginner-Intermediate") == "easy"
    assert normalize_difficulty(None, fallback="Hard") == "hard"
    assert normalize_difficulty(None) == "medium"

    assert step_difficulty("easy", 1) == "medium"
    assert step_difficulty("hard", 1) == "hard"
    assert step_difficulty("easy", -1) == "easy"
    assert step_difficulty("hard", -1) == "medium"


def test_initial_state_and_topics_plan():
    plan = build_default_topics_plan(["t1", "t2", "t3"], max_questions=5, questions_per_topic=2)
    assert sum(item["target_questions"] for item in plan) == 5
    state = create_initial_state(
        session_id="s1",
        round_type="technical",
        topic_pool=["graphs", "dp"],
        target_company="Google",
        target_role="SDE",
        difficulty="Intermediate",
        max_questions=4,
    )
    assert state["difficulty"] == "medium"
    assert state["topic"] == "graphs"
    assert state["difficulty_history"] == ["medium"]
    assert state["good_streak"] == 0
    assert state["weak_streak"] == 0


def test_prompts_and_fallback_helpers():
    sys_prompt = build_system_prompt("Google", "SDE", "technical", "hard")
    assert "Google" in sys_prompt
    assert "hard" in sys_prompt

    q_prompt = build_question_prompt(
        round_type="technical",
        conversation_history=[
            {"role": "assistant", "content": "Q1"},
            {"role": "user", "content": "A1"},
        ],
        question_num=2,
        company="Google",
        role="SDE",
        topic="graph traversal",
        difficulty="easy",
        action="ask_easier_or_hint",
    )
    assert "graph traversal" in q_prompt
    assert "hint" in q_prompt.lower()

    fb_q = fallback_question("technical", 1, "Google", topic="graphs", action="ask_easier_or_hint", difficulty="easy")
    assert fb_q["source"] == "fallback"
    assert "Hint:" in fb_q["question"]

    fb_s = fallback_score("I used an algorithm with a database index and scalable api design", "technical")
    assert 30 <= fb_s["score"] <= 90
    assert fb_s["source"] == "fallback"


def test_ai_engine_wrapper_backwards_compatibility(monkeypatch):
    monkeypatch.setattr(ai_engine, "HAS_GEMINI", False)
    assert "Google" in ai_engine.COMPANY_PROFILES
    assert ai_engine.COMPANY_PROFILES is COMPANY_PROFILES

    q = asyncio.run(ai_engine.generate_question("technical", [], 1, "Google", "SDE", "Hard"))
    assert q["source"] == "fallback"
    assert q["question"]

    s = asyncio.run(ai_engine.score_answer("technical", q["question"], "short answer", [], "Google", "SDE"))
    assert s["source"] == "fallback"
    assert isinstance(s["score"], int)


def test_metrics_logger_writes_jsonl_and_csv(tmp_path):
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=True)
    logger.log(
        TurnMetric(
            session_id="sess-1",
            turn=1,
            transport="rest",
            round_type="technical",
            company="Google",
            role="SDE",
            topic="graph traversal",
            difficulty="medium",
            score=75,
            action="ask_same",
            source="fallback",
            eval_latency_ms=1.2,
            gen_latency_ms=0.8,
            total_latency_ms=2.5,
        )
    )
    assert logger.jsonl_path.exists()
    assert logger.csv_path.exists()

    rows = [json.loads(line) for line in logger.jsonl_path.read_text(encoding="utf-8").splitlines()]
    assert len(rows) == 1
    assert rows[0]["score"] == 75

    with logger.csv_path.open("r", encoding="utf-8") as f:
        csv_rows = list(csv.DictReader(f))
    assert len(csv_rows) == 1
    assert csv_rows[0]["topic"] == "graph traversal"


def test_service_and_graph_smoke_in_fallback_mode(monkeypatch, tmp_path):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)
    logger = MetricsLogger(metrics_dir=tmp_path, enabled=False)

    start_res = asyncio.run(
        start_interview(
            session_id="smoke-1",
            round_type="technical",
            target_company="Google",
            target_role="SDE",
            difficulty="Intermediate",
            max_questions=3,
        )
    )
    assert start_res["question_number"] == 1
    assert start_res["difficulty"] == "medium"
    assert start_res["source"] == "fallback"

    turn_res = asyncio.run(
        next_turn(
            state=start_res["state"],
            answer="We can use BFS or Tarjan algorithm for scalable graph processing.",
            metrics_logger=logger,
        )
    )
    assert turn_res["question_number"] == 2
    assert turn_res["should_end"] is False
    assert turn_res["next_question"]

    summary = end_interview(turn_res["state"])
    assert len(summary["difficulty_history"]) == 2
    assert summary["final_difficulty"] in ("easy", "medium", "hard")
