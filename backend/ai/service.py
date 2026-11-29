"""Public service entry points for routers (REST and WebSocket) to call."""

import logging
import time
import uuid
from typing import Any, Awaitable, Callable, Optional

from langgraph.types import Command

from backend.ai.checkpointer import get_checkpointer
from backend.ai.graph import get_interview_graph
from backend.ai.metrics import MetricsLogger, TurnMetric
from backend.ai.prompts import get_company_profile, get_topic_pool
from backend.ai.resume_context import (
    build_custom_skills_context,
    build_resume_aware_topics_plan,
    load_user_candidate_memory,
    load_user_resume_context,
)
from backend.ai.state import (
    InterviewState,
    VALID_COMMANDS,
    create_initial_state,
    deserialize_state,
    normalize_experience_level,
    serialize_state,
)

logger = logging.getLogger(__name__)
default_metrics_logger = MetricsLogger()


def _strip_interrupt(raw: dict[str, Any]) -> dict[str, Any]:
    """Remove non-JSON-serializable LangGraph __interrupt__ metadata before state snapshots."""
    cleaned = dict(raw)
    cleaned.pop("__interrupt__", None)
    return cleaned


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
    candidate_memory: Optional[list[dict[str, Any]]] = None,
    topics_plan: Optional[list[dict[str, Any]]] = None,
    transport: str = "rest",
) -> dict[str, Any]:
    """Initialize InterviewState, enter the cyclic LangGraph, generate Q1, and pause at interrupt()."""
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

    if candidate_memory is None and user_id:
        candidate_memory = await load_user_candidate_memory(user_id, round_type=round_type)

    memory_weak_topics = [
        str(m["topic"])
        for m in (candidate_memory or [])
        if isinstance(m, dict) and m.get("topic") and float(m.get("avg_score", 100.0)) < 65.0
    ][:5]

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
            candidate_memory=candidate_memory,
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
        memory_weak_topics=memory_weak_topics,
    )

    checkpointer = get_checkpointer()
    if hasattr(checkpointer, "adelete_thread"):
        await checkpointer.adelete_thread(str(session_id))

    graph = get_interview_graph()
    run_config = {"configurable": {"thread_id": str(session_id)}}
    updated_raw: dict[str, Any] = await graph.ainvoke(state, config=run_config)
    updated = _strip_interrupt(updated_raw)

    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
    metrics_dict = dict(updated.get("metrics") or {})
    metrics_dict.setdefault("gen_latency_ms", latency_ms)
    updated["metrics"] = metrics_dict

    question_text = updated.get("current_question", "")
    source = updated.get("question_source", "fallback")

    return {
        "session_id": session_id,
        "round_type": round_type,
        "question": question_text,
        "question_number": int(updated.get("question_num") or 1),
        "topic": updated.get("topic", state["topic"]),
        "difficulty": updated.get("difficulty", state["difficulty"]),
        "action": updated.get("action", "start"),
        "action_reason": updated.get("action_reason", state["action_reason"]),
        "streak": {"good": 0, "weak": 0},
        "has_resume": bool(resume_context),
        "has_job_description": bool(updated.get("job_description")),
        "has_memory": bool(memory_weak_topics),
        "memory_weak_topics": memory_weak_topics,
        "resume_source": resolved_source,
        "experience_level": updated.get("experience_level", state["experience_level"]),
        "source": source,
        "mode": updated.get("mode", state["mode"]),
        "duration_mins": updated.get("duration_mins"),
        "deadline_ts": updated.get("deadline_ts"),
        "state": serialize_state(updated),
    }


async def next_turn(
    state: Optional[InterviewState | dict[str, Any]] = None,
    answer: str = "",
    transport: str = "rest",
    force_end: bool = False,
    metrics_logger: Optional[MetricsLogger] = None,
    on_event: Optional[Callable[[dict[str, Any]], Awaitable[None]]] = None,
    stream: bool = False,
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
    session_id: Optional[str] = None,
    command: str = "answer",
) -> dict[str, Any]:
    """Resume the checkpointed LangGraph turn via Command(resume=...) or seed legacy sessions."""
    t0 = time.perf_counter()
    norm_cmd = (command or "answer").strip().lower()
    if norm_cmd not in VALID_COMMANDS:
        raise ValueError(f"Unsupported command: {command}")

    tid = str(session_id or (state or {}).get("session_id") or "")
    if not tid:
        tid = uuid.uuid4().hex

    graph = get_interview_graph()
    base_config = {"configurable": {"thread_id": tid}}
    snapshot = await graph.aget_state(base_config)

    pre_turn_qnum = 1
    if snapshot and snapshot.values:
        pre_turn_qnum = int(snapshot.values.get("question_num") or 1)
    elif state:
        pre_turn_qnum = int(state.get("question_num") or 1)

    if not snapshot or not snapshot.next:
        if state is None:
            raise ValueError("No active checkpoint or state found for session")
        restored = deserialize_state(dict(state))
        restored["session_id"] = tid
        await graph.ainvoke(restored, config=base_config)

    resume_payload: dict[str, Any] = {
        "command": norm_cmd,
        "answer": answer,
        "force_end": force_end,
        "transport": transport,
    }
    if code_snapshot is not None:
        resume_payload["code_snapshot"] = str(code_snapshot)[:4000]
    if code_language is not None:
        resume_payload["code_language"] = str(code_language)[:30]
    if diagram_snapshot is not None:
        resume_payload["diagram_snapshot"] = diagram_snapshot

    configurable: dict[str, Any] = {"thread_id": tid}
    if on_event is not None:
        configurable["on_event"] = on_event
    if stream:
        configurable["stream"] = True

    updated_raw: dict[str, Any] = await graph.ainvoke(
        Command(resume=resume_payload),
        config={"configurable": configurable},
    )
    updated = _strip_interrupt(updated_raw)
    total_latency_ms = round((time.perf_counter() - t0) * 1000, 2)

    if norm_cmd == "hint":
        return {
            "command": "hint",
            "hint": updated.get("last_hint", ""),
            "hints_used": int(updated.get("hints_used") or 0),
            "question_number": int(updated.get("question_num") or pre_turn_qnum),
            "topic": updated.get("topic", ""),
            "difficulty": updated.get("difficulty", "medium"),
            "action": "hint",
            "action_reason": updated.get("action_reason", ""),
            "should_end": False,
            "state": serialize_state(updated),
        }

    if norm_cmd == "skip_topic":
        return {
            "command": "skip_topic",
            "next_question": updated.get("next_question", ""),
            "question_number": int(updated.get("question_num") or pre_turn_qnum),
            "topic": updated.get("topic", ""),
            "difficulty": updated.get("difficulty", "medium"),
            "action": updated.get("action", "switch_topic"),
            "action_reason": updated.get("action_reason", ""),
            "streak": {
                "good": updated.get("good_streak", 0),
                "weak": updated.get("weak_streak", 0),
            },
            "source": updated.get("question_source", "fallback"),
            "should_end": False,
            "state": serialize_state(updated),
        }

    if norm_cmd == "pause":
        return {
            "command": "pause",
            "paused": True,
            "question_number": int(updated.get("question_num") or pre_turn_qnum),
            "topic": updated.get("topic", ""),
            "difficulty": updated.get("difficulty", "medium"),
            "action": "pause",
            "action_reason": updated.get("action_reason", "Interview paused by candidate"),
            "should_end": False,
            "state": serialize_state(updated),
        }

    evaluation = updated.get("last_evaluation") or {}
    metrics_dict = dict(updated.get("metrics") or {})
    metrics_dict["total_latency_ms"] = total_latency_ms
    updated["metrics"] = metrics_dict

    eval_source = str(metrics_dict.get("eval_source") or evaluation.get("source", "fallback"))
    fallback_used = bool(metrics_dict.get("fallback_used", eval_source != "gemini"))
    json_repair_used = bool(metrics_dict.get("json_repair_used", False))
    critic_type = updated.get("critic_type") or metrics_dict.get("critic_type")

    active_logger = metrics_logger if metrics_logger is not None else default_metrics_logger
    active_logger.log(
        TurnMetric(
            session_id=str(updated.get("session_id", tid)),
            turn=pre_turn_qnum,
            transport=transport,
            round_type=str(updated.get("round_type", "technical")),
            company=updated.get("target_company"),
            role=updated.get("target_role"),
            topic=str(updated.get("topic", "")),
            difficulty=str(updated.get("difficulty", "medium")),
            score=updated.get("last_score"),
            action=str(updated.get("action", "ask_same")),
            source=str(updated.get("question_source") or eval_source),
            eval_source=eval_source,
            fallback_used=fallback_used,
            json_repair_used=json_repair_used,
            critic_type=critic_type,
            eval_latency_ms=float(metrics_dict.get("eval_latency_ms", 0.0)),
            gen_latency_ms=float(metrics_dict.get("gen_latency_ms", 0.0)),
            total_latency_ms=total_latency_ms,
            ttft_ms=metrics_dict.get("ttft_ms"),
        )
    )

    return {
        "command": "answer",
        "score": evaluation.get("score", 0),
        "feedback": evaluation.get("feedback", ""),
        "strengths": evaluation.get("strengths", []),
        "improvements": evaluation.get("improvements", []),
        "company_fit": evaluation.get("company_fit", ""),
        "eval_source": eval_source,
        "critic_type": critic_type,
        "critic_details": updated.get("critic_details") or evaluation.get("critic_details"),
        "design_pillars_covered": list(updated.get("design_pillars_covered") or []),
        "probe_hint": updated.get("probe_hint"),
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


async def get_checkpoint_state(session_id: str) -> Optional[dict[str, Any]]:
    """Load the latest persisted InterviewState from LangGraph checkpoints for session_id."""
    if not session_id:
        return None
    graph = get_interview_graph()
    snapshot = await graph.aget_state({"configurable": {"thread_id": str(session_id)}})
    if snapshot and snapshot.values:
        return serialize_state(_strip_interrupt(dict(snapshot.values)))
    return None


async def get_session_checkpoints(session_id: str, limit: int = 25) -> list[dict[str, Any]]:
    """Return chronological checkpoint snapshots for inspection or replay."""
    if not session_id:
        return []
    graph = get_interview_graph()
    config = {"configurable": {"thread_id": str(session_id)}}
    items: list[dict[str, Any]] = []
    async for snap in graph.aget_state_history(config, limit=limit):
        values = dict(snap.values or {})
        cfg = snap.config.get("configurable") or {}
        parent_cfg = (snap.parent_config.get("configurable") or {}) if snap.parent_config else {}
        meta = dict(snap.metadata or {})
        items.append(
            {
                "checkpoint_id": cfg.get("checkpoint_id"),
                "parent_checkpoint_id": parent_cfg.get("checkpoint_id"),
                "next": list(snap.next or ()),
                "created_at": snap.created_at,
                "step": meta.get("step"),
                "source": meta.get("source"),
                "question_num": values.get("question_num"),
                "topic": values.get("topic"),
                "difficulty": values.get("difficulty"),
                "action": values.get("action"),
                "last_score": values.get("last_score"),
                "should_end": bool(values.get("should_end", False)),
                "paused": bool(values.get("paused", False)),
                "hints_used": int(values.get("hints_used") or 0),
            }
        )
    return items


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
