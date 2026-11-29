"""LangGraph nodes for the adaptive AI interview agent."""

import logging
import time
from typing import Any

from backend.ai.prompts import (
    build_question_prompt,
    build_scoring_prompt,
    build_system_prompt,
    fallback_question,
    fallback_score,
)
from backend.ai.state import InterviewState, normalize_difficulty, step_difficulty
from backend.core import gemini_service

logger = logging.getLogger(__name__)


async def _generate_next_question(state: InterviewState) -> dict[str, Any]:
    """Shared question generator used by action nodes (with Gemini + fallback)."""
    t0 = time.perf_counter()
    round_type = state.get("round_type", "technical")
    company = state.get("target_company")
    role = state.get("target_role")
    topic = state.get("topic", "general engineering")
    difficulty = state.get("difficulty", "medium")
    action = state.get("action", "ask_same")
    action_reason = state.get("action_reason", "")
    next_q_num = int(state.get("question_num") or 1) + 1
    history = list(state.get("history") or [])
    resume_context = state.get("resume_context")

    question_text = ""
    source = "fallback"

    if gemini_service.HAS_GEMINI:
        try:
            system = build_system_prompt(company, role, round_type, difficulty, resume_context)
            prompt = build_question_prompt(
                round_type=round_type,
                conversation_history=history,
                question_num=next_q_num,
                company=company,
                role=role,
                topic=topic,
                difficulty=difficulty,
                action=action,
                action_reason=action_reason,
            )
            question_text = await gemini_service.generate_text_response(prompt, system_instruction=system)
            source = "gemini"
        except Exception as exc:
            logger.warning("Gemini question generation failed, using fallback: %s", exc)

    if not question_text:
        fb = fallback_question(
            round_type=round_type,
            question_num=next_q_num,
            target_company=company,
            topic=topic,
            action=action,
            difficulty=difficulty,
            resume_context=resume_context,
        )
        question_text = fb["question"]
        source = "fallback"

    gen_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    asked = dict(state.get("asked_per_topic") or {})
    asked[topic] = asked.get(topic, 0) + 1

    diff_history = list(state.get("difficulty_history") or [])
    diff_history.append(difficulty)

    action_history = list(state.get("action_history") or [])
    action_history.append(action)

    metrics = dict(state.get("metrics") or {})
    metrics["gen_latency_ms"] = gen_latency_ms

    return {
        "question_num": next_q_num,
        "asked_per_topic": asked,
        "difficulty_history": diff_history,
        "action_history": action_history,
        "current_question": question_text,
        "next_question": question_text,
        "question_source": source,
        "should_end": False,
        "metrics": metrics,
    }


async def evaluate_answer(state: InterviewState) -> dict[str, Any]:
    """Evaluate the candidate's latest answer using Gemini or rule-based fallback."""
    t0 = time.perf_counter()
    round_type = state.get("round_type", "technical")
    question = state.get("current_question", "")
    answer = state.get("last_answer", "")
    company = state.get("target_company")
    role = state.get("target_role")

    evaluation: dict[str, Any] | None = None
    if gemini_service.HAS_GEMINI:
        try:
            prompt = build_scoring_prompt(
                round_type=round_type,
                question=question,
                answer=answer,
                target_company=company,
                target_role=role,
            )
            raw = await gemini_service.generate_json_response(
                prompt,
                system_instruction="You are an expert interview evaluator. Always respond with valid JSON only.",
            )
            if isinstance(raw, dict):
                raw_score = int(raw.get("score", 0))
                raw["score"] = max(0, min(100, raw_score))
                raw["source"] = "gemini"
                evaluation = raw
        except Exception as exc:
            logger.warning("Gemini scoring failed, using fallback: %s", exc)

    if evaluation is None:
        evaluation = fallback_score(answer, round_type)

    eval_latency_ms = round((time.perf_counter() - t0) * 1000, 2)

    history = list(state.get("history") or [])
    if question:
        history.append({"role": "assistant", "content": question})
    if answer:
        history.append({"role": "user", "content": answer})

    metrics = dict(state.get("metrics") or {})
    metrics["eval_latency_ms"] = eval_latency_ms

    return {
        "last_score": int(evaluation.get("score", 0)),
        "last_evaluation": evaluation,
        "history": history,
        "metrics": metrics,
    }


def decide(state: InterviewState) -> dict[str, Any]:
    """Deterministic Python policy node deciding next action, difficulty, and topic."""
    score = int(state.get("last_score") or 0)
    difficulty = normalize_difficulty(state.get("difficulty"))
    good_streak = int(state.get("good_streak") or 0)
    weak_streak = int(state.get("weak_streak") or 0)

    if score >= 70:
        good_streak += 1
        weak_streak = 0
    elif score < 40:
        weak_streak += 1
        good_streak = 0
    else:
        good_streak = 0
        weak_streak = 0

    question_num = int(state.get("question_num") or 1)
    max_questions = int(state.get("max_questions") or 5)
    topic = state.get("topic", "general engineering")
    topics_plan = list(state.get("topics_plan") or [])
    topic_index = int(state.get("topic_index") or 0)
    asked_per_topic = dict(state.get("asked_per_topic") or {})

    # 1. End interview when question budget reached or user requested end
    if state.get("force_end") or question_num >= max_questions:
        reason = (
            "Interview ended by candidate"
            if state.get("force_end")
            else f"Completed all {max_questions} planned questions"
        )
        return {
            "good_streak": good_streak,
            "weak_streak": weak_streak,
            "difficulty": difficulty,
            "topic": topic,
            "topic_index": topic_index,
            "action": "finish",
            "action_reason": reason,
            "should_end": True,
        }

    # 2. Apply streak-based difficulty update before checking topic switches
    new_diff = difficulty
    did_raise = False
    did_lower = False
    did_master_hard = False

    if good_streak >= 2:
        if difficulty != "hard":
            new_diff = step_difficulty(difficulty, +1)
            did_raise = True
        else:
            did_master_hard = True
        good_streak = 0
    elif weak_streak >= 2:
        if difficulty != "easy":
            new_diff = step_difficulty(difficulty, -1)
        did_lower = True
        weak_streak = 0

    target_for_topic = (
        int(topics_plan[topic_index].get("target_questions", 2))
        if topic_index < len(topics_plan)
        else 2
    )
    asked_on_topic = asked_per_topic.get(topic, 1)
    has_next_topic = (topic_index + 1) < len(topics_plan)

    # 3. Switch topic on mastery at hard difficulty or when topic budget is reached
    if has_next_topic and (did_master_hard or asked_on_topic >= target_for_topic):
        next_idx = topic_index + 1
        next_topic = topics_plan[next_idx]["topic"]
        if did_master_hard:
            reason = f"Mastery shown on {topic} at hard difficulty — switching to {next_topic}"
        elif did_raise:
            reason = f"Completed {topic} and raised difficulty to {new_diff} — switching to {next_topic}"
        elif did_lower:
            reason = f"Completed {topic} and lowered difficulty to {new_diff} — switching to {next_topic}"
        else:
            reason = f"Covered {asked_on_topic} question(s) on {topic} — switching to {next_topic}"

        return {
            "good_streak": 0,
            "weak_streak": 0,
            "difficulty": new_diff,
            "topic": next_topic,
            "topic_index": next_idx,
            "action": "switch_topic",
            "action_reason": reason,
            "should_end": False,
        }

    # 4. Stay on current topic with adapted difficulty or hint
    if did_raise or did_master_hard:
        reason = (
            f"2 strong answers in a row — raising difficulty to {new_diff}"
            if did_raise
            else "2 strong answers in a row at hard difficulty — probing deeper"
        )
        return {
            "good_streak": 0,
            "weak_streak": 0,
            "difficulty": new_diff,
            "topic": topic,
            "topic_index": topic_index,
            "action": "ask_harder",
            "action_reason": reason,
            "should_end": False,
        }

    if did_lower:
        reason = (
            f"2 weak answers in a row — lowering difficulty to {new_diff} with a hint"
            if new_diff != difficulty
            else "2 weak answers at easy difficulty — giving a hint and simpler framing"
        )
        return {
            "good_streak": 0,
            "weak_streak": 0,
            "difficulty": new_diff,
            "topic": topic,
            "topic_index": topic_index,
            "action": "ask_easier_or_hint",
            "action_reason": reason,
            "should_end": False,
        }

    return {
        "good_streak": good_streak,
        "weak_streak": weak_streak,
        "difficulty": new_diff,
        "topic": topic,
        "topic_index": topic_index,
        "action": "ask_same",
        "action_reason": f"Continuing {topic} at {new_diff} difficulty",
        "should_end": False,
    }


async def ask_harder(state: InterviewState) -> dict[str, Any]:
    return await _generate_next_question(state)


async def ask_easier_or_hint(state: InterviewState) -> dict[str, Any]:
    return await _generate_next_question(state)


async def ask_same(state: InterviewState) -> dict[str, Any]:
    return await _generate_next_question(state)


async def switch_topic(state: InterviewState) -> dict[str, Any]:
    return await _generate_next_question(state)


def finish(state: InterviewState) -> dict[str, Any]:
    action_history = list(state.get("action_history") or [])
    action_history.append("finish")
    return {
        "next_question": "",
        "should_end": True,
        "action": "finish",
        "action_history": action_history,
    }
