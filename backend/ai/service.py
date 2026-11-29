"""Public service entry points for routers (REST and WebSocket) to call."""

import logging
import time
from typing import Any, Awaitable, Callable, Optional

from backend.ai.graph import interview_graph
from backend.ai.metrics import MetricsLogger, TurnMetric
from backend.ai.prompts import (
    build_question_prompt,
    build_system_prompt,
    fallback_question,
    get_company_profile,
    get_topic_pool,
)
from backend.ai.resume_context import (
    build_custom_skills_context,
    build_resume_aware_topics_plan,
    load_user_resume_context,
)
from backend.ai.state import (
    InterviewState,
    create_initial_state,
    deserialize_state,
    normalize_experience_level,
    serialize_state,
)
from backend.core import gemini_service

logger = logging.getLogger(__name__)
default_metrics_logger = MetricsLogger()


async def start_interview(
    session_id: str,
    round_type: str,
    target_company: Optional[str] = None,
    target_role: Optional[str] = None,
    difficulty: Optional[str] = None,
    max_questions: int = 5,
    mode: str = "questions",
    duration_mins: Optional[int] = None,
    deadline_ts: Optional[float] = None,
    user_id: Optional[str] = None,
    use_resume: bool = True,
    resume_id: Optional[str] = None,
    experience_level: Optional[str] = None,
    custom_skills: Optional[list[str]] = None,
    job_description: Optional[str] = None,
    story_context: Optional[list[dict[str, Any]]] = None,
    resume_context: Optional[dict[str, Any]] = None,
    resume_source: Optional[str] = None,
    topics_plan: Optional[list[dict[str, Any]]] = None,
    transport: str = "rest",
) -> dict[str, Any]:
    """Initialize InterviewState and generate the opening question."""
    t0 = time.perf_counter()
    norm_exp = normalize_experience_level(experience_level)
    profile = get_company_profile(target_company)
    company_diff = profile.get("difficulty") if profile else None
    pool = get_topic_pool(target_company, round_type)

    resolved_source = resume_source or "none"
    if resume_context is None:
        if use_resume and user_id:
            if resume_id is not None:
                resume_context = await load_user_resume_context(user_id, resume_id=resume_id)
            else:
                resume_context = await load_user_resume_context(user_id)
            if resume_context:
                resolved_source = "resume"
        if not resume_context and custom_skills:
            resume_context = build_custom_skills_context(custom_skills)
            if resume_context:
                resolved_source = "custom_skills"
    elif resolved_source == "none":
        resolved_source = "resume"

    if topics_plan is None:
        plan_budget = max(max_questions, 10) if mode == "timed" else max_questions
        topics_plan = build_resume_aware_topics_plan(
            topic_pool=pool,
            round_type=round_type,
            company=target_company,
            role=target_role,
            resume_context=resume_context,
            max_questions=plan_budget,
            job_description=job_description,
        )

    state = create_initial_state(
        session_id=session_id,
        round_type=round_type,
        topic_pool=pool,
        target_company=target_company,
        target_role=target_role,
        difficulty=difficulty,
        company_difficulty=company_diff,
        max_questions=max_questions,
        mode=mode,
        duration_mins=duration_mins,
        deadline_ts=deadline_ts,
        experience_level=norm_exp,
        resume_context=resume_context,
        job_description=job_description,
        story_context=story_context,
        topics_plan=topics_plan,
        transport=transport,
    )

    question_text = ""
    source = "fallback"
    if gemini_service.HAS_GEMINI:
        try:
            system = build_system_prompt(
                company=target_company,
                role=target_role,
                round_type=round_type,
                difficulty=state["difficulty"],
                resume_context=resume_context,
                experience_level=state["experience_level"],
                job_description=state.get("job_description"),
                story_context=state.get("story_context"),
            )
            prompt = build_question_prompt(
                round_type=round_type,
                conversation_history=[],
                question_num=1,
                company=target_company,
                role=target_role,
                topic=state["topic"],
                difficulty=state["difficulty"],
                action="start",
            )
            question_text = await gemini_service.generate_text_response(prompt, system_instruction=system)
            source = "gemini"
        except Exception as exc:
            logger.warning("Gemini start_interview failed, using fallback: %s", exc)

    if not question_text:
        fb = fallback_question(
            round_type=round_type,
            question_num=1,
            target_company=target_company,
            topic=state["topic"],
            action="start",
            difficulty=state["difficulty"],
            resume_context=resume_context,
        )
        question_text = fb["question"]
        source = "fallback"

    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    state["current_question"] = question_text
    state["next_question"] = question_text
    state["question_source"] = source
    state["asked_per_topic"] = {state["topic"]: 1}
    state["metrics"] = {"gen_latency_ms": latency_ms}

    return {
        "session_id": session_id,
        "round_type": round_type,
        "question": question_text,
        "question_number": 1,
        "topic": state["topic"],
        "difficulty": state["difficulty"],
        "action": "start",
        "action_reason": state["action_reason"],
        "streak": {"good": 0, "weak": 0},
        "has_resume": bool(resume_context),
        "has_job_description": bool(state.get("job_description")),
        "resume_source": resolved_source,
        "experience_level": state["experience_level"],
        "source": source,
        "mode": state["mode"],
        "duration_mins": state.get("duration_mins"),
        "deadline_ts": state.get("deadline_ts"),
        "state": serialize_state(state),
    }


async def next_turn(
    state: InterviewState | dict[str, Any],
    answer: str,
    transport: str = "rest",
    force_end: bool = False,
    metrics_logger: Optional[MetricsLogger] = None,
    on_event: Optional[Callable[[dict[str, Any]], Awaitable[None]]] = None,
    stream: bool = False,
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Run one LangGraph agent turn: evaluate answer -> decide -> generate next question or finish."""
    t0 = time.perf_counter()
    restored = deserialize_state(dict(state))
    turn_input: InterviewState = {
        **restored,
        "last_answer": answer,
        "force_end": force_end,
        "transport": transport,
        "metrics": {},
    }
    if code_snapshot is not None:
        turn_input["code_snapshot"] = str(code_snapshot)[:4000]
    if code_language is not None:
        turn_input["code_language"] = str(code_language)[:30]
    if diagram_snapshot is not None:
        turn_input["diagram_snapshot"] = diagram_snapshot

    run_config = {"configurable": {"on_event": on_event, "stream": stream}} if (on_event or stream) else None
    updated: InterviewState = await interview_graph.ainvoke(turn_input, config=run_config)
    total_latency_ms = round((time.perf_counter() - t0) * 1000, 2)

    evaluation = updated.get("last_evaluation") or {}
    metrics_dict = dict(updated.get("metrics") or {})
    metrics_dict["total_latency_ms"] = total_latency_ms
    updated["metrics"] = metrics_dict

    active_logger = metrics_logger if metrics_logger is not None else default_metrics_logger
    active_logger.log(
        TurnMetric(
            session_id=str(updated.get("session_id", "")),
            turn=int(restored.get("question_num") or 1),
            transport=transport,
            round_type=str(updated.get("round_type", "technical")),
            company=updated.get("target_company"),
            role=updated.get("target_role"),
            topic=str(updated.get("topic", "")),
            difficulty=str(updated.get("difficulty", "medium")),
            score=updated.get("last_score"),
            action=str(updated.get("action", "ask_same")),
            source=str(updated.get("question_source") or evaluation.get("source", "fallback")),
            eval_latency_ms=float(metrics_dict.get("eval_latency_ms", 0.0)),
            gen_latency_ms=float(metrics_dict.get("gen_latency_ms", 0.0)),
            total_latency_ms=total_latency_ms,
            ttft_ms=metrics_dict.get("ttft_ms"),
        )
    )

    return {
        "score": evaluation.get("score", 0),
        "feedback": evaluation.get("feedback", ""),
        "strengths": evaluation.get("strengths", []),
        "improvements": evaluation.get("improvements", []),
        "company_fit": evaluation.get("company_fit", ""),
        "eval_source": evaluation.get("source", "fallback"),
        "next_question": updated.get("next_question", ""),
        "question_number": updated.get("question_num", 1),
        "topic": updated.get("topic", ""),
        "difficulty": updated.get("difficulty", "medium"),
        "action": updated.get("action", "ask_same"),
        "action_reason": updated.get("action_reason", ""),
        "streak": {
            "good": updated.get("good_streak", 0),
            "weak": updated.get("weak_streak", 0),
        },
        "source": updated.get("question_source", "fallback"),
        "should_end": bool(updated.get("should_end", False)),
        "mode": updated.get("mode", "questions"),
        "duration_mins": updated.get("duration_mins"),
        "deadline_ts": updated.get("deadline_ts"),
        "metrics": metrics_dict,
        "state": serialize_state(updated),
    }


def end_interview(state: Optional[InterviewState | dict[str, Any]]) -> dict[str, Any]:
    """Summarize agent trajectory metadata at interview completion."""
    if not state:
        return {
            "difficulty_history": [],
            "action_history": [],
            "topics_covered": {},
            "final_difficulty": None,
        }
    return {
        "difficulty_history": list(state.get("difficulty_history") or []),
        "action_history": list(state.get("action_history") or []),
        "topics_covered": dict(state.get("asked_per_topic") or {}),
        "final_difficulty": state.get("difficulty"),
    }
