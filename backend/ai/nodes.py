"""LangGraph nodes for the adaptive AI interview agent."""

import logging
import time
from typing import Any, Awaitable, Callable, Optional

from langchain_core.runnables import RunnableConfig
from langgraph.types import interrupt

from backend.ai.critics import evaluate_with_critic, route_critic_type
from backend.ai.prompts import (
    build_question_prompt,
    build_system_prompt,
    fallback_question,
    get_topic_pool,
)
from backend.ai.state import InterviewState, VALID_COMMANDS, normalize_difficulty, step_difficulty
from backend.ai.telemetry import trace_ai_span
from backend.core import gemini_service

logger = logging.getLogger(__name__)

EventCallback = Callable[[dict[str, Any]], Awaitable[None]]


def _get_callbacks(config: Optional[RunnableConfig]) -> tuple[Optional[EventCallback], bool]:
    if not config:
        return None, False
    cfg = config.get("configurable") or {}
    return cfg.get("on_event"), bool(cfg.get("stream", False))


async def _emit(on_event: Optional[EventCallback], payload: dict[str, Any]) -> None:
    if on_event is not None:
        await on_event(payload)


async def _generate_next_question(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
    *,
    advance_question_num: bool = True,
) -> dict[str, Any]:
    """Shared question generator used by action nodes (with Gemini streaming + fallback)."""
    on_event, should_stream = _get_callbacks(config)
    await _emit(on_event, {"type": "status", "message": "Generating next question..."})

    t0 = time.perf_counter()
    round_type = state.get("round_type", "technical")
    company = state.get("target_company")
    role = state.get("target_role")
    topic = state.get("topic", "general engineering")
    difficulty = state.get("difficulty", "medium")
    action = state.get("action", "ask_same")
    action_reason = state.get("action_reason", "")
    next_q_num = int(state.get("question_num") or 1) + (1 if advance_question_num else 0)
    history = list(state.get("history") or [])
    resume_context = state.get("resume_context")
    job_description = state.get("job_description")
    experience_level = state.get("experience_level", "fresher")

    question_text = ""
    source = "fallback"
    ttft_ms: Optional[float] = None

    with trace_ai_span(
        "ai.generate_question",
        {
            "round_type": round_type,
            "topic": topic,
            "difficulty": difficulty,
            "question_num": next_q_num,
            "action": action,
        },
    ) as span:
        if gemini_service.HAS_GEMINI:
            system = build_system_prompt(
                company,
                role,
                round_type,
                difficulty,
                resume_context,
                experience_level=experience_level,
                job_description=job_description,
                story_context=state.get("story_context"),
            )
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
                code_snapshot=state.get("code_snapshot"),
                code_language=state.get("code_language"),
                diagram_snapshot=state.get("diagram_snapshot"),
                probe_hint=state.get("probe_hint"),
            )

            if should_stream:
                try:
                    chunks: list[str] = []
                    async for token in gemini_service.stream_text_response(prompt, system_instruction=system):
                        if ttft_ms is None:
                            ttft_ms = round((time.perf_counter() - t0) * 1000, 2)
                        chunks.append(token)
                        await _emit(on_event, {"type": "token", "token": token})
                    question_text = "".join(chunks).strip()
                    if question_text:
                        source = "gemini"
                except Exception as exc:
                    logger.warning("Gemini streaming question failed, trying non-streaming/fallback: %s", exc)
                    question_text = ""

            if not question_text:
                try:
                    question_text = await gemini_service.generate_text_response(prompt, system_instruction=system)
                    source = "gemini"
                except Exception as exc:
                    logger.warning("Gemini question generation failed, using fallback: %s", exc)

        if not question_text:
            fb = fallback_question(
                round_type=round_type,
                question_num=next_q_num if advance_question_num else next_q_num + 1,
                target_company=company,
                topic=topic,
                action=action,
                difficulty=difficulty,
                resume_context=resume_context,
            )
            question_text = fb["question"]
            source = "fallback"

        if span is not None and hasattr(span, "set_attribute"):
            span.set_attribute("question_source", source)

    gen_latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    asked = dict(state.get("asked_per_topic") or {})
    asked[topic] = asked.get(topic, 0) + 1

    diff_history = list(state.get("difficulty_history") or [])
    if advance_question_num:
        diff_history.append(difficulty)

    action_history = list(state.get("action_history") or [])
    action_history.append(action if advance_question_num else "skip_topic")

    metrics = dict(state.get("metrics") or {})
    metrics["gen_latency_ms"] = gen_latency_ms
    if ttft_ms is not None:
        metrics["ttft_ms"] = ttft_ms

    return {
        "question_num": next_q_num,
        "asked_per_topic": asked,
        "difficulty_history": diff_history,
        "action_history": action_history,
        "current_question": question_text,
        "next_question": question_text,
        "question_source": source,
        "should_end": False,
        "paused": False,
        "metrics": metrics,
    }


async def ask_opening(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Generate Question #1 on graph entry (no-op if current_question is already populated)."""
    if state.get("current_question"):
        return {"should_end": False, "paused": False}

    t0 = time.perf_counter()
    round_type = state.get("round_type", "technical")
    company = state.get("target_company")
    role = state.get("target_role")
    topic = state.get("topic", "general engineering")
    difficulty = state.get("difficulty", "medium")
    resume_context = state.get("resume_context")
    job_description = state.get("job_description")
    experience_level = state.get("experience_level", "fresher")

    question_text = ""
    source = "fallback"
    if gemini_service.HAS_GEMINI:
        try:
            system = build_system_prompt(
                company=company,
                role=role,
                round_type=round_type,
                difficulty=difficulty,
                resume_context=resume_context,
                experience_level=experience_level,
                job_description=job_description,
                story_context=state.get("story_context"),
            )
            prompt = build_question_prompt(
                round_type=round_type,
                conversation_history=[],
                question_num=1,
                company=company,
                role=role,
                topic=topic,
                difficulty=difficulty,
                action="start",
            )
            question_text = await gemini_service.generate_text_response(prompt, system_instruction=system)
            source = "gemini"
        except Exception as exc:
            logger.warning("Gemini ask_opening failed, using fallback: %s", exc)

    if not question_text:
        fb = fallback_question(
            round_type=round_type,
            question_num=1,
            target_company=company,
            topic=topic,
            action="start",
            difficulty=difficulty,
            resume_context=resume_context,
        )
        question_text = fb["question"]
        source = "fallback"

    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    return {
        "question_num": 1,
        "current_question": question_text,
        "next_question": question_text,
        "question_source": source,
        "asked_per_topic": {topic: 1},
        "action": "start",
        "action_reason": state.get("action_reason") or "Opening question",
        "should_end": False,
        "paused": False,
        "metrics": {"gen_latency_ms": latency_ms},
    }


def wait_for_answer(state: InterviewState) -> dict[str, Any]:
    """Pause graph execution via LangGraph interrupt() until candidate resumes with an answer or command."""
    payload = interrupt(
        {
            "question": state.get("current_question", ""),
            "question_number": int(state.get("question_num") or 1),
            "topic": state.get("topic", ""),
            "difficulty": state.get("difficulty", "medium"),
        }
    )

    if isinstance(payload, dict):
        cmd = str(payload.get("command") or "answer").strip().lower()
        if cmd not in VALID_COMMANDS:
            cmd = "answer"
        updates: dict[str, Any] = {
            "command": cmd,
            "paused": cmd == "pause",
            "metrics": {},
            "transport": str(payload.get("transport") or state.get("transport", "rest")),
        }
        if cmd == "answer":
            updates["last_answer"] = str(payload.get("answer") or "")
            updates["force_end"] = bool(payload.get("force_end", False))
        if payload.get("code_snapshot") is not None:
            updates["code_snapshot"] = str(payload["code_snapshot"])[:4000]
        if payload.get("code_language") is not None:
            updates["code_language"] = str(payload["code_language"])[:30]
        if payload.get("diagram_snapshot") is not None:
            updates["diagram_snapshot"] = payload["diagram_snapshot"]
        return updates

    return {
        "command": "answer",
        "paused": False,
        "last_answer": str(payload or ""),
        "force_end": False,
        "metrics": {},
    }


def _fallback_hint(round_type: str, topic: str) -> str:
    """Return a targeted 1-sentence fallback hint without revealing the answer."""
    if round_type == "dsa":
        return f"Hint: Identify the core data structure or invariant for {topic}, then verify time and space trade-offs on a small example."
    if round_type == "system_design":
        return f"Hint: Start by clarifying read/write QPS and bottlenecks for {topic}, then pick caching, partitioning, or async queues to address them."
    if round_type in ("behavioral", "hr"):
        return f"Hint: Structure your {topic} example using STAR (Situation, Task, Action, Result) and highlight the specific action you owned plus a measurable outcome."
    return f"Hint: Break {topic} down into its core mechanics, state the primary trade-off upfront, and anchor it with one concrete example."


async def give_hint(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Provide a targeted 1-sentence hint without scoring or advancing question_num."""
    on_event, _ = _get_callbacks(config)
    await _emit(on_event, {"type": "status", "message": "Preparing a targeted hint..."})

    round_type = state.get("round_type", "technical")
    topic = state.get("topic", "general engineering")
    difficulty = state.get("difficulty", "medium")
    question = state.get("current_question", "")
    q_num = int(state.get("question_num") or 1)
    hints_used = int(state.get("hints_used") or 0) + 1

    hint_text = ""
    if gemini_service.HAS_GEMINI and question:
        try:
            prompt = (
                f"Interview Question (#{q_num}, {round_type}, topic: {topic}, difficulty: {difficulty}):\n"
                f"{question}\n\n"
                "Provide exactly ONE concise, helpful 1-sentence hint to guide the candidate without giving away the answer."
            )
            hint_text = (
                await gemini_service.generate_text_response(
                    prompt,
                    system_instruction="You are a supportive technical interviewer. Reply with one crisp hint sentence only.",
                )
            ).strip()
        except Exception as exc:
            logger.warning("Gemini hint generation failed, using fallback: %s", exc)

    if not hint_text:
        hint_text = _fallback_hint(round_type, topic)

    await _emit(
        on_event,
        {
            "type": "hint",
            "hint": hint_text,
            "question_number": q_num,
            "topic": topic,
            "hints_used": hints_used,
        },
    )

    return {
        "last_hint": hint_text,
        "hints_used": hints_used,
        "action": "hint",
        "action_reason": f"Candidate requested a hint on {topic}",
        "command": "answer",
        "paused": False,
        "should_end": False,
    }


async def skip_to_next_topic(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Advance to the next topic in topics_plan cleanly without corrupting question_num or scores."""
    on_event, _ = _get_callbacks(config)
    round_type = state.get("round_type", "technical")
    company = state.get("target_company")
    topics_plan = [dict(item) for item in (state.get("topics_plan") or [])]
    topic_index = int(state.get("topic_index") or 0)
    prev_topic = state.get("topic", "general engineering")
    difficulty = state.get("difficulty", "medium")

    if topic_index + 1 < len(topics_plan):
        next_idx = topic_index + 1
        next_topic = topics_plan[next_idx]["topic"]
    else:
        existing = {str(item.get("topic", "")).lower() for item in topics_plan}
        pool = get_topic_pool(company, round_type)
        unused = [t for t in pool if t.lower() not in existing]
        if unused:
            next_topic = unused[0]
            topics_plan.append({"topic": next_topic, "target_questions": 2, "weight": 1.0})
            next_idx = len(topics_plan) - 1
        elif len(topics_plan) > 1:
            next_idx = (topic_index + 1) % len(topics_plan)
            next_topic = topics_plan[next_idx]["topic"]
        else:
            next_idx = topic_index
            next_topic = prev_topic

    asked = dict(state.get("asked_per_topic") or {})
    if prev_topic in asked and asked[prev_topic] > 0:
        asked[prev_topic] -= 1
        if asked[prev_topic] <= 0:
            asked.pop(prev_topic, None)

    reason = f"Candidate skipped {prev_topic} — switched to {next_topic}"
    await _emit(
        on_event,
        {
            "type": "decision",
            "action": "switch_topic",
            "action_reason": reason,
            "difficulty": difficulty,
            "topic": next_topic,
            "streak": {"good": 0, "weak": 0},
            "should_end": False,
        },
    )

    gen_state: InterviewState = {
        **state,
        "topic": next_topic,
        "topic_index": next_idx,
        "topics_plan": topics_plan,
        "asked_per_topic": asked,
        "action": "switch_topic",
        "action_reason": reason,
    }
    generated = await _generate_next_question(gen_state, config=config, advance_question_num=False)
    generated.update(
        {
            "topic": next_topic,
            "topic_index": next_idx,
            "topics_plan": topics_plan,
            "good_streak": 0,
            "weak_streak": 0,
            "action": "switch_topic",
            "action_reason": reason,
            "command": "answer",
            "paused": False,
        }
    )
    return generated


async def pause_session(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Mark session paused while keeping question_num, scores, and checkpoint state intact."""
    on_event, _ = _get_callbacks(config)
    q_num = int(state.get("question_num") or 1)
    topic = state.get("topic", "")
    await _emit(
        on_event,
        {
            "type": "paused",
            "paused": True,
            "question_number": q_num,
            "topic": topic,
            "action": "pause",
            "action_reason": "Interview paused by candidate",
        },
    )
    return {
        "paused": True,
        "action": "pause",
        "action_reason": "Interview paused by candidate",
        "command": "answer",
        "should_end": False,
    }


async def _run_critic_node(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
    critic_label: Optional[str] = None,
) -> dict[str, Any]:
    """Shared critic execution with OTEL tracing, structured output, and WS feedback emit."""
    on_event, _ = _get_callbacks(config)
    await _emit(on_event, {"type": "status", "message": "Evaluating answer..."})

    t0 = time.perf_counter()
    round_type = state.get("round_type", "technical")
    question = state.get("current_question", "")
    answer = state.get("last_answer", "")
    company = state.get("target_company")
    role = state.get("target_role")
    experience_level = state.get("experience_level", "fresher")
    topic = state.get("topic", "")
    difficulty = state.get("difficulty", "medium")
    resolved_critic = critic_label or route_critic_type(round_type)

    with trace_ai_span(
        f"ai.evaluate.{resolved_critic}",
        {
            "round_type": round_type,
            "topic": topic,
            "difficulty": difficulty,
            "critic_type": resolved_critic,
        },
    ) as span:
        critic_res = await evaluate_with_critic(
            round_type=round_type,
            question=question,
            answer=answer,
            target_company=company,
            target_role=role,
            experience_level=experience_level,
            code_snapshot=state.get("code_snapshot"),
            code_language=state.get("code_language"),
            diagram_snapshot=state.get("diagram_snapshot"),
            prior_pillars=list(state.get("design_pillars_covered") or []),
        )
        evaluation = critic_res["evaluation"]
        if span is not None and hasattr(span, "set_attribute"):
            span.set_attribute("score", int(evaluation.get("score", 0)))
            span.set_attribute("eval_source", critic_res["eval_source"])
            span.set_attribute("fallback_used", bool(critic_res["fallback_used"]))
            span.set_attribute("json_repair_used", bool(critic_res["json_repair_used"]))

    eval_latency_ms = round((time.perf_counter() - t0) * 1000, 2)

    await _emit(
        on_event,
        {
            "type": "feedback",
            "score": int(evaluation.get("score", 0)),
            "feedback": evaluation.get("feedback", ""),
            "strengths": evaluation.get("strengths", []),
            "improvements": evaluation.get("improvements", []),
            "company_fit": evaluation.get("company_fit", ""),
            "source": evaluation.get("source", "fallback"),
            "critic_type": critic_res["critic_type"],
            "critic_details": critic_res["critic_details"],
        },
    )

    history = list(state.get("history") or [])
    if question:
        history.append({"role": "assistant", "content": question})
    if answer:
        history.append({"role": "user", "content": answer})

    metrics = dict(state.get("metrics") or {})
    metrics["eval_latency_ms"] = eval_latency_ms
    metrics["eval_source"] = critic_res["eval_source"]
    metrics["fallback_used"] = critic_res["fallback_used"]
    metrics["json_repair_used"] = critic_res["json_repair_used"]
    metrics["critic_type"] = critic_res["critic_type"]

    return {
        "last_score": int(evaluation.get("score", 0)),
        "last_evaluation": evaluation,
        "critic_type": critic_res["critic_type"],
        "critic_details": critic_res["critic_details"],
        "design_pillars_covered": critic_res["design_pillars_covered"],
        "probe_hint": critic_res["probe_hint"],
        "history": history,
        "paused": False,
        "command": "answer",
        "metrics": metrics,
    }


async def behavioral_critic(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """STAR-rubric critic subgraph node for behavioral and HR rounds."""
    return await _run_critic_node(state, config=config, critic_label="behavioral_critic")


async def system_design_critic(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """5-pillar checklist critic subgraph node for system design rounds."""
    return await _run_critic_node(state, config=config, critic_label="system_design_critic")


async def dsa_technical_critic(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Complexity and boundary-case critic subgraph node for DSA, Technical, and Resume Grill."""
    return await _run_critic_node(state, config=config, critic_label="dsa_technical_critic")


async def evaluate_answer(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Evaluate the candidate's latest answer using the round-specialized critic."""
    return await _run_critic_node(state, config=config)


async def decide(
    state: InterviewState,
    config: Optional[RunnableConfig] = None,
) -> dict[str, Any]:
    """Deterministic Python policy node deciding next action, difficulty, and topic."""
    on_event, _ = _get_callbacks(config)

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
    mode = state.get("mode") or "questions"
    deadline_ts = state.get("deadline_ts")
    duration_mins = state.get("duration_mins")
    topic = state.get("topic", "general engineering")
    topics_plan = list(state.get("topics_plan") or [])
    topic_index = int(state.get("topic_index") or 0)
    asked_per_topic = dict(state.get("asked_per_topic") or {})

    time_expired = bool(mode == "timed" and deadline_ts is not None and time.time() >= float(deadline_ts))
    budget_reached = (mode != "timed" or deadline_ts is None) and question_num >= max_questions

    result: dict[str, Any]
    if state.get("force_end") or time_expired or budget_reached:
        if state.get("force_end"):
            reason = "Interview ended by candidate"
        elif time_expired:
            reason = (
                f"Time limit ({int(duration_mins)} min) reached — wrapping up"
                if duration_mins
                else "Time limit reached — wrapping up"
            )
        else:
            reason = f"Completed all {max_questions} planned questions"
        result = {
            "good_streak": good_streak,
            "weak_streak": weak_streak,
            "difficulty": difficulty,
            "topic": topic,
            "topic_index": topic_index,
            "action": "finish",
            "action_reason": reason,
            "should_end": True,
        }
    else:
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

            result = {
                "good_streak": 0,
                "weak_streak": 0,
                "difficulty": new_diff,
                "topic": next_topic,
                "topic_index": next_idx,
                "action": "switch_topic",
                "action_reason": reason,
                "should_end": False,
            }
        elif did_raise or did_master_hard:
            reason = (
                f"2 strong answers in a row — raising difficulty to {new_diff}"
                if did_raise
                else "2 strong answers in a row at hard difficulty — probing deeper"
            )
            result = {
                "good_streak": 0,
                "weak_streak": 0,
                "difficulty": new_diff,
                "topic": topic,
                "topic_index": topic_index,
                "action": "ask_harder",
                "action_reason": reason,
                "should_end": False,
            }
        elif did_lower:
            reason = (
                f"2 weak answers in a row — lowering difficulty to {new_diff} with a hint"
                if new_diff != difficulty
                else "2 weak answers at easy difficulty — giving a hint and simpler framing"
            )
            result = {
                "good_streak": 0,
                "weak_streak": 0,
                "difficulty": new_diff,
                "topic": topic,
                "topic_index": topic_index,
                "action": "ask_easier_or_hint",
                "action_reason": reason,
                "should_end": False,
            }
        else:
            result = {
                "good_streak": good_streak,
                "weak_streak": weak_streak,
                "difficulty": new_diff,
                "topic": topic,
                "topic_index": topic_index,
                "action": "ask_same",
                "action_reason": f"Continuing {topic} at {new_diff} difficulty",
                "should_end": False,
            }

    probe_hint = state.get("probe_hint")
    with trace_ai_span(
        "ai.decide",
        {
            "round_type": state.get("round_type", "technical"),
            "topic": topic,
            "difficulty": difficulty,
            "score": score,
            "critic_type": state.get("critic_type") or "",
        },
    ) as span:
        if not result.get("should_end") and probe_hint and result.get("action") in ("ask_same", "ask_harder", "ask_easier_or_hint"):
            result["action_reason"] = f"{result['action_reason']} — {probe_hint}"
        if span is not None and hasattr(span, "set_attribute"):
            span.set_attribute("action", result["action"])
            span.set_attribute("next_topic", result["topic"])
            span.set_attribute("next_difficulty", result["difficulty"])
            span.set_attribute("should_end", bool(result["should_end"]))

    await _emit(
        on_event,
        {
            "type": "decision",
            "action": result["action"],
            "action_reason": result["action_reason"],
            "difficulty": result["difficulty"],
            "topic": result["topic"],
            "streak": {"good": result["good_streak"], "weak": result["weak_streak"]},
            "should_end": result["should_end"],
            "critic_type": state.get("critic_type"),
            "probe_hint": probe_hint,
        },
    )
    return result


async def ask_harder(state: InterviewState, config: Optional[RunnableConfig] = None) -> dict[str, Any]:
    return await _generate_next_question(state, config=config)


async def ask_easier_or_hint(state: InterviewState, config: Optional[RunnableConfig] = None) -> dict[str, Any]:
    return await _generate_next_question(state, config=config)


async def ask_same(state: InterviewState, config: Optional[RunnableConfig] = None) -> dict[str, Any]:
    return await _generate_next_question(state, config=config)


async def switch_topic(state: InterviewState, config: Optional[RunnableConfig] = None) -> dict[str, Any]:
    return await _generate_next_question(state, config=config)


def finish(state: InterviewState) -> dict[str, Any]:
    action_history = list(state.get("action_history") or [])
    action_history.append("finish")
    return {
        "next_question": "",
        "should_end": True,
        "action": "finish",
        "action_history": action_history,
    }
