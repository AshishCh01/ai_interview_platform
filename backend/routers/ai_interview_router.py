"""AI Interview Router — REST and WebSocket endpoints backed by the LangGraph agent."""

import asyncio
import json
import logging
import time
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Literal, Optional
from weakref import WeakValueDictionary

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, HTTPException, WebSocket, WebSocketDisconnect
from pydantic import BaseModel, Field

from backend.ai import service as ai_service
from backend.ai.prompts import get_company_profile, get_topic_pool
from backend.ai.resume_context import build_custom_skills_context
from backend.ai.state import create_initial_state
from backend.auth.dependencies import get_current_user
from backend.auth.jwt_handler import verify_access_token
from backend.models import AIInterviewMessage, AIInterviewSession, User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/ai-interview", tags=["AI Interview"])
ws_router = APIRouter(tags=["AI Interview WebSocket"])

VALID_ROUND_TYPES = ("hr", "technical", "behavioral", "dsa", "system_design", "resume_grill")
_session_locks: WeakValueDictionary[str, asyncio.Lock] = WeakValueDictionary()


def _get_session_lock(session_id: str) -> asyncio.Lock:
    lock = _session_locks.get(session_id)
    if lock is None:
        lock = asyncio.Lock()
        _session_locks[session_id] = lock
    return lock


# ─── Schemas ──────────────────────────────────────────────────────────────────

class StartRequest(BaseModel):
    round_type: str  # hr | technical | behavioral | dsa | system_design | resume_grill
    target_company: Optional[str] = None
    target_role: Optional[str] = None
    difficulty: Optional[str] = None
    max_questions: int = Field(default=5, ge=1, le=20)
    mode: Literal["questions", "timed"] = "questions"
    duration_mins: Optional[int] = Field(default=None, ge=5, le=90)
    use_resume: bool = True
    resume_id: Optional[str] = None
    experience_level: Literal["student_intern", "fresher", "mid", "senior"] = "fresher"
    custom_skills: Optional[list[str]] = None
    job_description: Optional[str] = Field(default=None, max_length=4000)


class RespondRequest(BaseModel):
    session_id: str
    answer: str


class EndRequest(BaseModel):
    session_id: str


# ─── Shared Session Helpers ───────────────────────────────────────────────────

def _reconstruct_state_from_session(
    session: AIInterviewSession,
    last_question: str,
) -> dict[str, Any]:
    """Fallback state builder if a legacy session has no saved agent_state."""
    profile = get_company_profile(session.target_company)
    pool = get_topic_pool(session.target_company, session.round_type)
    state = create_initial_state(
        session_id=str(session.id),
        round_type=session.round_type,
        topic_pool=pool,
        target_company=session.target_company,
        target_role=session.target_role,
        difficulty=session.difficulty,
        company_difficulty=profile.get("difficulty") if profile else None,
        max_questions=getattr(session, "max_questions", 5) or 5,
        mode=getattr(session, "mode", "questions") or "questions",
        duration_mins=getattr(session, "duration_mins", None),
        deadline_ts=getattr(session, "deadline_ts", None),
        experience_level=getattr(session, "experience_level", "fresher") or "fresher",
        job_description=getattr(session, "job_description", None),
    )
    state["question_num"] = max(1, session.total_questions or 1)
    state["current_question"] = last_question
    state["asked_per_topic"] = {state["topic"]: 1}
    return dict(state)


async def _process_answer_turn(
    session: AIInterviewSession,
    answer: str,
    transport: str = "rest",
    on_event: Optional[Callable[[dict[str, Any]], Awaitable[None]]] = None,
    stream: bool = False,
) -> dict[str, Any]:
    """Run one LangGraph turn and persist candidate answer + next question to MongoDB."""
    clean_answer = (answer or "").strip()
    if not clean_answer:
        raise ValueError("Answer cannot be empty")

    last_q = await AIInterviewMessage.find(
        AIInterviewMessage.session_id == str(session.id),
        AIInterviewMessage.role == "interviewer",
    ).sort(-AIInterviewMessage.created_at).first_or_none()

    if not last_q:
        raise ValueError("No question to answer")

    state = session.agent_state or _reconstruct_state_from_session(session, last_q.content)
    topic_answered = state.get("topic") or session.current_topic
    diff_answered = state.get("difficulty") or session.difficulty

    result = await ai_service.next_turn(
        state=state,
        answer=clean_answer,
        transport=transport,
        on_event=on_event,
        stream=stream,
    )

    answer_msg = AIInterviewMessage(
        session_id=str(session.id),
        role="candidate",
        content=clean_answer,
        score=result.get("score", 0),
        feedback=result.get("feedback", ""),
        strengths=json.dumps(result.get("strengths", [])),
        improvements=json.dumps(result.get("improvements", [])),
        topic=topic_answered,
        difficulty=diff_answered,
    )
    await answer_msg.insert()

    if not result["should_end"] and result.get("next_question"):
        next_msg = AIInterviewMessage(
            session_id=str(session.id),
            role="interviewer",
            content=result["next_question"],
            topic=result["topic"],
            difficulty=result["difficulty"],
            action=result["action"],
        )
        await next_msg.insert()
        session.total_questions = result["question_number"]

    session.agent_state = result["state"]
    session.difficulty = result["difficulty"]
    session.current_topic = result["topic"]
    session.difficulty_history = result["state"].get("difficulty_history", [])
    await session.save()

    return {
        "score": result.get("score", 0),
        "feedback": result.get("feedback", ""),
        "strengths": result.get("strengths", []),
        "improvements": result.get("improvements", []),
        "company_fit": result.get("company_fit", ""),
        "next_question": result.get("next_question", ""),
        "question_number": result.get("question_number", session.total_questions),
        "source": result.get("source", "fallback"),
        "eval_source": result.get("eval_source", "fallback"),
        "difficulty": result.get("difficulty", "medium"),
        "topic": result.get("topic", ""),
        "action": result.get("action", "ask_same"),
        "action_reason": result.get("action_reason", ""),
        "streak": result.get("streak", {"good": 0, "weak": 0}),
        "should_end": bool(result.get("should_end", False)),
    }


async def _finalize_session(session: AIInterviewSession) -> dict[str, Any]:
    """Compute final stats/trajectory and mark the session completed (idempotent)."""
    answers = await AIInterviewMessage.find(
        AIInterviewMessage.session_id == str(session.id),
        AIInterviewMessage.role == "candidate",
    ).sort(AIInterviewMessage.created_at).to_list()

    scores = [a.score for a in answers if a.score is not None]
    avg = round(sum(scores) / len(scores), 1) if scores else 0

    if session.status != "completed":
        duration = (
            int((datetime.now(timezone.utc) - session.created_at.replace(tzinfo=timezone.utc)).total_seconds())
            if session.created_at
            else 0
        )
        session.status = "completed"
        session.avg_score = avg
        session.duration_secs = duration
        session.completed_at = datetime.now(timezone.utc)
        await session.save()
    else:
        duration = session.duration_secs or 0
        avg = session.avg_score if session.avg_score is not None else avg

    answer_data = []
    for a in answers:
        q_content = await _get_question_for_answer(str(session.id), a.created_at)
        answer_data.append(
            {
                "question": q_content,
                "answer": a.content,
                "score": a.score,
                "feedback": a.feedback,
                "strengths": json.loads(a.strengths) if a.strengths else [],
                "improvements": json.loads(a.improvements) if a.improvements else [],
                "topic": getattr(a, "topic", None),
                "difficulty": getattr(a, "difficulty", None),
            }
        )

    trajectory = ai_service.end_interview(session.agent_state)
    return {
        "session_id": str(session.id),
        "status": "completed",
        "total_questions": len(answers),
        "avg_score": avg,
        "duration_secs": duration,
        "answers": answer_data,
        "difficulty_history": trajectory["difficulty_history"] or list(session.difficulty_history or []),
        "action_history": trajectory["action_history"],
        "topics_covered": trajectory["topics_covered"],
        "final_difficulty": trajectory["final_difficulty"] or session.difficulty,
    }


async def _get_session_for_user(session_id: str, user_id: str) -> AIInterviewSession:
    try:
        session_obj_id = PydanticObjectId(session_id)
    except Exception:
        raise HTTPException(400, "Invalid session_id format")

    session = await AIInterviewSession.find_one(
        AIInterviewSession.id == session_obj_id,
        AIInterviewSession.user_id == user_id,
    )
    if not session:
        raise HTTPException(404, "Session not found")
    return session


# ─── REST Endpoints ───────────────────────────────────────────────────────────

@router.post("/start")
async def start_interview(
    payload: StartRequest,
    current_user: User = Depends(get_current_user),
):
    if payload.round_type not in VALID_ROUND_TYPES:
        raise HTTPException(400, f"round_type must be one of {', '.join(VALID_ROUND_TYPES)}")

    uid = str(current_user.id)
    pre_resolved_ctx: Optional[dict[str, Any]] = None
    pre_resolved_source: Optional[str] = None
    if payload.round_type == "resume_grill":
        if payload.use_resume:
            if payload.resume_id is not None:
                pre_resolved_ctx = await ai_service.load_user_resume_context(uid, resume_id=payload.resume_id)
            else:
                pre_resolved_ctx = await ai_service.load_user_resume_context(uid)
            if pre_resolved_ctx:
                pre_resolved_source = "resume"
        if not pre_resolved_ctx and payload.custom_skills:
            pre_resolved_ctx = build_custom_skills_context(payload.custom_skills)
            if pre_resolved_ctx:
                pre_resolved_source = "custom_skills"
        if not pre_resolved_ctx:
            raise HTTPException(
                400,
                "Resume & Project Deep-Dive requires an analyzed resume or custom skills. Please upload and analyze a resume (or add quick skills) first.",
            )

    eff_duration = (payload.duration_mins or 30) if payload.mode == "timed" else None
    deadline_ts = (time.time() + eff_duration * 60) if (payload.mode == "timed" and eff_duration) else None

    session = AIInterviewSession(
        user_id=uid,
        round_type=payload.round_type,
        status="active",
        target_company=payload.target_company,
        target_role=payload.target_role,
        difficulty=payload.difficulty,
        max_questions=payload.max_questions,
        mode=payload.mode,
        duration_mins=eff_duration,
        deadline_ts=deadline_ts,
        experience_level=payload.experience_level,
        use_resume=payload.use_resume,
        resume_id=payload.resume_id,
        job_description=payload.job_description,
    )
    await session.insert()

    res = await ai_service.start_interview(
        session_id=str(session.id),
        round_type=payload.round_type,
        target_company=payload.target_company,
        target_role=payload.target_role,
        difficulty=payload.difficulty,
        max_questions=payload.max_questions,
        mode=payload.mode,
        duration_mins=eff_duration,
        deadline_ts=deadline_ts,
        user_id=uid,
        use_resume=payload.use_resume,
        resume_id=payload.resume_id,
        experience_level=payload.experience_level,
        custom_skills=payload.custom_skills,
        job_description=payload.job_description,
        resume_context=pre_resolved_ctx,
        resume_source=pre_resolved_source,
        transport="rest",
    )

    msg = AIInterviewMessage(
        session_id=str(session.id),
        role="interviewer",
        content=res["question"],
        topic=res["topic"],
        difficulty=res["difficulty"],
        action="start",
    )
    await msg.insert()

    session.total_questions = 1
    session.difficulty = res["difficulty"]
    session.current_topic = res["topic"]
    session.difficulty_history = res["state"].get("difficulty_history", [res["difficulty"]])
    session.agent_state = res["state"]
    await session.save()

    return {
        "session_id": str(session.id),
        "round_type": payload.round_type,
        "question": res["question"],
        "question_number": 1,
        "source": res["source"],
        "difficulty": res["difficulty"],
        "topic": res["topic"],
        "action": res["action"],
        "action_reason": res["action_reason"],
        "streak": res["streak"],
        "has_resume": res["has_resume"],
        "has_job_description": res.get("has_job_description", False),
        "resume_source": res.get("resume_source", "none"),
        "experience_level": res.get("experience_level", payload.experience_level),
        "max_questions": payload.max_questions,
        "mode": payload.mode,
        "duration_mins": eff_duration,
        "deadline_ts": deadline_ts,
    }


@router.post("/respond")
async def respond(
    payload: RespondRequest,
    current_user: User = Depends(get_current_user),
):
    lock = _get_session_lock(payload.session_id)
    async with lock:
        session = await _get_session_for_user(payload.session_id, str(current_user.id))
        if session.status != "active":
            raise HTTPException(400, "Session already completed")

        try:
            turn = await _process_answer_turn(session, payload.answer, transport="rest", stream=False)
        except ValueError as exc:
            raise HTTPException(400, str(exc))

        if turn["should_end"]:
            turn["summary"] = await _finalize_session(session)
        return turn


@router.post("/end")
async def end_interview(
    payload: EndRequest,
    current_user: User = Depends(get_current_user),
):
    session = await _get_session_for_user(payload.session_id, str(current_user.id))
    return await _finalize_session(session)


# ─── WebSocket Endpoint ───────────────────────────────────────────────────────

async def _authenticate_ws(websocket: WebSocket) -> Optional[User]:
    """Authenticate WebSocket using JWT sent as the first JSON message."""
    try:
        raw = await asyncio.wait_for(websocket.receive_json(), timeout=15.0)
    except Exception:
        await websocket.send_json({"type": "error", "code": "unauthorized", "message": "Authentication message required"})
        await websocket.close(code=4001)
        return None

    if not isinstance(raw, dict):
        await websocket.send_json({"type": "error", "code": "unauthorized", "message": "Invalid auth payload"})
        await websocket.close(code=4001)
        return None

    token = raw.get("token")
    if not token or not isinstance(token, str):
        await websocket.send_json({"type": "error", "code": "unauthorized", "message": "Missing JWT token"})
        await websocket.close(code=4001)
        return None

    try:
        user_id = verify_access_token(token)
        user = await User.get(PydanticObjectId(user_id))
    except Exception:
        user = None

    if not user or not user.is_active:
        await websocket.send_json({"type": "error", "code": "unauthorized", "message": "Invalid or expired token"})
        await websocket.close(code=4001)
        return None

    return user


async def _build_session_snapshot(session: AIInterviewSession) -> dict[str, Any]:
    """Build current session state snapshot for connect and reconnect restoration."""
    msgs = await AIInterviewMessage.find(
        AIInterviewMessage.session_id == str(session.id)
    ).sort(AIInterviewMessage.created_at).to_list()

    serialized_msgs = []
    last_question = ""
    for m in msgs:
        if m.role == "interviewer":
            last_question = m.content
            serialized_msgs.append(
                {
                    "role": "ai",
                    "content": m.content,
                    "topic": getattr(m, "topic", None),
                    "difficulty": getattr(m, "difficulty", None),
                    "action": getattr(m, "action", None),
                }
            )
        else:
            serialized_msgs.append({"role": "user", "content": m.content})
            serialized_msgs.append(
                {
                    "role": "feedback",
                    "score": m.score,
                    "feedback": m.feedback,
                    "strengths": json.loads(m.strengths) if m.strengths else [],
                    "improvements": json.loads(m.improvements) if m.improvements else [],
                }
            )

    agent_state = session.agent_state or {}
    ctx = agent_state.get("resume_context")
    if isinstance(ctx, dict) and (ctx.get("projects") or ctx.get("experience") or ctx.get("summary")):
        inferred_source = "resume"
    elif isinstance(ctx, dict) and ctx.get("skills"):
        inferred_source = "custom_skills"
    else:
        inferred_source = "none"

    payload: dict[str, Any] = {
        "type": "session_state",
        "session_id": str(session.id),
        "status": session.status,
        "round_type": session.round_type,
        "target_company": session.target_company,
        "target_role": session.target_role,
        "question_number": agent_state.get("question_num", session.total_questions or 1),
        "max_questions": agent_state.get("max_questions", getattr(session, "max_questions", 5)),
        "mode": agent_state.get("mode", getattr(session, "mode", "questions") or "questions"),
        "duration_mins": agent_state.get("duration_mins", getattr(session, "duration_mins", None)),
        "deadline_ts": agent_state.get("deadline_ts", getattr(session, "deadline_ts", None)),
        "experience_level": agent_state.get("experience_level", getattr(session, "experience_level", "fresher") or "fresher"),
        "has_resume": bool(ctx),
        "has_job_description": bool(agent_state.get("job_description") or getattr(session, "job_description", None)),
        "resume_source": inferred_source,
        "current_question": agent_state.get("current_question", last_question),
        "topic": agent_state.get("topic", session.current_topic or ""),
        "difficulty": agent_state.get("difficulty", session.difficulty or "medium"),
        "action": agent_state.get("action", "start"),
        "action_reason": agent_state.get("action_reason", ""),
        "streak": {
            "good": agent_state.get("good_streak", 0),
            "weak": agent_state.get("weak_streak", 0),
        },
        "difficulty_history": agent_state.get("difficulty_history", list(session.difficulty_history or [])),
        "messages": serialized_msgs,
    }
    if session.status == "completed":
        payload["summary"] = await _finalize_session(session)
    return payload


@ws_router.websocket("/ws/ai-interview/{session_id}")
async def interview_websocket(websocket: WebSocket, session_id: str):
    """Stateful streaming interview WebSocket with first-message JWT auth and reconnect support."""
    await websocket.accept()

    user = await _authenticate_ws(websocket)
    if not user:
        return

    try:
        session_obj_id = PydanticObjectId(session_id)
    except Exception:
        await websocket.send_json({"type": "error", "code": "invalid_session", "message": "Invalid session_id format"})
        await websocket.close(code=4004)
        return

    session = await AIInterviewSession.find_one(
        AIInterviewSession.id == session_obj_id,
        AIInterviewSession.user_id == str(user.id),
    )
    if not session:
        await websocket.send_json({"type": "error", "code": "not_found", "message": "Session not found"})
        await websocket.close(code=4004)
        return

    try:
        snapshot = await _build_session_snapshot(session)
        await websocket.send_json(snapshot)

        while True:
            msg = await websocket.receive_json()
            if not isinstance(msg, dict):
                await websocket.send_json({"type": "error", "message": "Message must be a JSON object"})
                continue

            msg_type = msg.get("type")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong"})
                continue

            if msg_type == "end":
                summary = await _finalize_session(session)
                await websocket.send_json(
                    {
                        "type": "question_done",
                        "question": "",
                        "action": "finish",
                        "should_end": True,
                        "summary": summary,
                    }
                )
                continue

            if msg_type == "answer":
                lock = _get_session_lock(session_id)
                if lock.locked():
                    await websocket.send_json(
                        {"type": "error", "code": "in_progress", "message": "Previous answer is still being processed"}
                    )
                    continue

                async with lock:
                    # Reload session from DB so state is always fresh across reconnects/REST fallback
                    fresh_session = await AIInterviewSession.find_one(
                        AIInterviewSession.id == session_obj_id,
                        AIInterviewSession.user_id == str(user.id),
                    )
                    if not fresh_session:
                        await websocket.send_json({"type": "error", "message": "Session no longer exists"})
                        break
                    session = fresh_session

                    if session.status != "active":
                        await websocket.send_json({"type": "error", "message": "Session already completed"})
                        continue

                    answer_text = str(msg.get("answer") or "").strip()
                    if not answer_text:
                        await websocket.send_json({"type": "error", "message": "Answer cannot be empty"})
                        continue

                    ws_open = True

                    async def safe_send_event(event: dict[str, Any]) -> None:
                        nonlocal ws_open
                        if not ws_open:
                            return
                        try:
                            await websocket.send_json(event)
                        except Exception:
                            ws_open = False

                    try:
                        turn = await _process_answer_turn(
                            session=session,
                            answer=answer_text,
                            transport="ws",
                            on_event=safe_send_event,
                            stream=True,
                        )
                    except Exception as exc:
                        logger.exception("WebSocket turn error for session %s", session_id)
                        await safe_send_event({"type": "error", "message": str(exc)})
                        continue

                    if turn["should_end"]:
                        summary = await _finalize_session(session)
                        await safe_send_event(
                            {
                                "type": "question_done",
                                "question": "",
                                "question_number": turn["question_number"],
                                "topic": turn["topic"],
                                "difficulty": turn["difficulty"],
                                "action": "finish",
                                "action_reason": turn["action_reason"],
                                "streak": turn["streak"],
                                "source": turn["source"],
                                "should_end": True,
                                "summary": summary,
                            }
                        )
                    else:
                        await safe_send_event(
                            {
                                "type": "question_done",
                                "question": turn["next_question"],
                                "question_number": turn["question_number"],
                                "topic": turn["topic"],
                                "difficulty": turn["difficulty"],
                                "action": turn["action"],
                                "action_reason": turn["action_reason"],
                                "streak": turn["streak"],
                                "source": turn["source"],
                                "should_end": False,
                            }
                        )
                continue

            await websocket.send_json({"type": "error", "message": f"Unsupported message type: {msg_type}"})

    except WebSocketDisconnect:
        logger.info("WebSocket disconnected for session %s", session_id)
    except Exception as exc:
        logger.warning("WebSocket loop closed for session %s: %s", session_id, exc)


# ─── History & Analytics ──────────────────────────────────────────────────────

@router.get("/history")
async def get_history(
    current_user: User = Depends(get_current_user),
):
    sessions = await AIInterviewSession.find(
        AIInterviewSession.user_id == str(current_user.id)
    ).sort(-AIInterviewSession.created_at).limit(20).to_list()

    return [
        {
            "id": str(s.id),
            "round_type": s.round_type,
            "status": s.status,
            "target_company": s.target_company,
            "target_role": s.target_role,
            "difficulty": s.difficulty,
            "current_topic": getattr(s, "current_topic", None),
            "total_questions": s.total_questions,
            "avg_score": s.avg_score,
            "duration_secs": s.duration_secs,
            "created_at": s.created_at.isoformat() if s.created_at else None,
        }
        for s in sessions
    ]


@router.get("/analytics")
async def get_analytics(
    current_user: User = Depends(get_current_user),
):
    uid = str(current_user.id)
    sessions = await AIInterviewSession.find(
        AIInterviewSession.user_id == uid,
        AIInterviewSession.status == "completed",
    ).sort(-AIInterviewSession.created_at).to_list()

    by_type = {"hr": [], "technical": [], "behavioral": [], "dsa": [], "system_design": [], "resume_grill": []}
    for s in sessions:
        if s.avg_score is not None:
            by_type.setdefault(s.round_type, []).append(s.avg_score)

    return {
        "total_sessions": len(sessions),
        "avg_score": round(sum(s.avg_score or 0 for s in sessions) / max(len(sessions), 1), 1),
        "by_round_type": {k: {"count": len(v), "avg": round(sum(v) / max(len(v), 1), 1)} for k, v in by_type.items()},
        "recent_scores": [
            {
                "type": s.round_type,
                "company": s.target_company,
                "score": s.avg_score,
                "date": s.created_at.isoformat() if s.created_at else None,
            }
            for s in sessions[:10]
        ],
    }


# ─── Helpers ──────────────────────────────────────────────────────────────────

async def _build_conversation(session_id: str) -> list[dict]:
    msgs = await AIInterviewMessage.find(
        AIInterviewMessage.session_id == session_id
    ).sort(AIInterviewMessage.created_at).to_list()

    conv = []
    for m in msgs:
        role = "assistant" if m.role == "interviewer" else "user"
        conv.append({"role": role, "content": m.content})
    return conv


async def _get_question_for_answer(session_id: str, answer_created_at: datetime) -> str:
    q = await AIInterviewMessage.find(
        AIInterviewMessage.session_id == session_id,
        AIInterviewMessage.role == "interviewer",
        AIInterviewMessage.created_at < answer_created_at,
    ).sort(-AIInterviewMessage.created_at).first_or_none()
    return q.content if q else ""


# ─── Companies ────────────────────────────────────────────────────────────────

@router.get("/companies")
def get_companies():
    return [
        {"name": "Google", "logo": "https://upload.wikimedia.org/wikipedia/commons/2/2f/Google_2015_logo.svg", "roles": ["SDE", "Frontend", "Backend", "Data Science"], "difficulty": "Advanced", "rounds": ["Technical", "System Design", "Behavioral"]},
        {"name": "Amazon", "logo": "https://upload.wikimedia.org/wikipedia/commons/a/a9/Amazon_logo.svg", "roles": ["SDE", "Frontend", "Backend", "Data Science"], "difficulty": "Advanced", "rounds": ["Technical", "System Design", "Leadership"]},
        {"name": "Microsoft", "logo": "https://upload.wikimedia.org/wikipedia/commons/9/96/Microsoft_logo_%(2012%).svg", "roles": ["SDE", "Frontend", "Backend"], "difficulty": "Advanced", "rounds": ["Technical", "System Design", "HR"]},
        {"name": "Meta", "logo": "https://upload.wikimedia.org/wikipedia/commons/7/7b/Meta_Platforms_Inc._logo.svg", "roles": ["SDE", "Frontend", "Backend"], "difficulty": "Advanced", "rounds": ["Technical", "System Design", "Behavioral"]},
        {"name": "Apple", "logo": "https://upload.wikimedia.org/wikipedia/commons/f/fa/Apple_logo_black.svg", "roles": ["SDE", "Frontend", "Backend"], "difficulty": "Advanced", "rounds": ["Technical", "System Design", "HR"]},
        {"name": "Netflix", "logo": "https://upload.wikimedia.org/wikipedia/commons/0/08/Netflix_2015_logo.svg", "roles": ["SDE", "Backend", "Data Science"], "difficulty": "Advanced", "rounds": ["Technical", "System Design", "Behavioral"]},
        {"name": "Adobe", "logo": "https://upload.wikimedia.org/wikipedia/commons/d/d5/Adobe_Corporate_Logo.svg", "roles": ["SDE", "Frontend", "Backend"], "difficulty": "Intermediate", "rounds": ["Technical", "HR"]},
        {"name": "Flipkart", "logo": "https://upload.wikimedia.org/wikipedia/en/7/7a/Flipkart_logo.svg", "roles": ["SDE", "Frontend", "Backend"], "difficulty": "Intermediate", "rounds": ["Technical", "System Design", "HR"]},
        {"name": "TCS", "logo": "https://upload.wikimedia.org/wikipedia/commons/b/b1/Tata_Consultancy_Services_Logo.svg", "roles": ["System Engineer", "Digital"], "difficulty": "Beginner", "rounds": ["Aptitude", "Technical", "HR"]},
        {"name": "Infosys", "logo": "https://upload.wikimedia.org/wikipedia/commons/9/95/Infosys_logo.svg", "roles": ["Systems Engineer", "Specialist Programmer"], "difficulty": "Beginner", "rounds": ["Aptitude", "Technical", "HR"]},
        {"name": "Wipro", "logo": "https://upload.wikimedia.org/wikipedia/commons/a/a0/Wipro_Primary_Logo_Color_RGB.svg", "roles": ["Project Engineer"], "difficulty": "Beginner", "rounds": ["Aptitude", "Technical", "HR"]},
        {"name": "Accenture", "logo": "https://upload.wikimedia.org/wikipedia/commons/c/cd/Accenture.svg", "roles": ["ASE", "FSE"], "difficulty": "Beginner", "rounds": ["Aptitude", "Technical", "HR"]},
    ]
