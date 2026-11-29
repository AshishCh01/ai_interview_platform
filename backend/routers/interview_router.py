import logging
import random
from datetime import datetime, timezone
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from beanie import PydanticObjectId
from beanie.operators import In

from backend.models import Question, InterviewSession, SessionAnswer, User
from backend.auth.dependencies import get_current_user
from backend.core import gemini_service
from backend.data.question_bank import QUESTIONS

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/interview", tags=["Interview"])

CATEGORIES = ["dsa", "system_design", "behavioral", "javascript", "python", "sql"]
DIFFICULTIES = ["easy", "medium", "hard"]


# ─── DB seed helper ───────────────────────────────────────────────────────────

async def seed_questions() -> int:
    """Idempotently insert any missing questions from QUESTIONS (deduplicated by text)."""
    existing_docs = await Question.find({}).to_list()
    existing_texts = {q.text.strip() for q in existing_docs if getattr(q, "text", None)}
    missing = [Question(**q) for q in QUESTIONS if q["text"].strip() not in existing_texts]
    if missing:
        await Question.insert_many(missing)
    return len(missing)


# ─── Schemas ──────────────────────────────────────────────────────────────────

class StartSessionRequest(BaseModel):
    category: str = "all"
    difficulty: str = "all"
    num_questions: int = Field(default=5, ge=1, le=20)
    allow_ai_topup: bool = True


class SubmitAnswerRequest(BaseModel):
    question_id: str
    user_answer: str
    time_taken: Optional[int] = None  # seconds


# ─── AI Scoring Engine ────────────────────────────────────────────────────────

def score_answer(question: Question, user_answer: str) -> tuple[float, str]:
    """
    Score an answer 0-100 using:
      - Keyword coverage  (60 pts max)
      - Answer depth/length (25 pts max)
      - Structure bonus   (15 pts max)
    Returns (score, feedback_text).
    """
    answer_lower = user_answer.lower().strip()
    keywords = [k.strip().lower() for k in question.keywords.split(",")]

    # 1. Keyword score
    found = [k for k in keywords if k in answer_lower]
    keyword_score = min(60, int((len(found) / max(len(keywords), 1)) * 60))

    # 2. Depth score (word count)
    word_count = len(user_answer.split())
    if word_count < 10:
        depth_score = 0
    elif word_count < 30:
        depth_score = 8
    elif word_count < 70:
        depth_score = 16
    elif word_count < 130:
        depth_score = 22
    else:
        depth_score = 25

    # 3. Structure bonus (uses punctuation / numbers / examples)
    structure_score = 0
    if any(c in user_answer for c in [".", ",", ";"]):
        structure_score += 5
    if any(char.isdigit() for char in user_answer):
        structure_score += 5
    if any(w in answer_lower for w in ["example", "e.g.", "for instance", "such as", "like"]):
        structure_score += 5

    total = min(100, keyword_score + depth_score + structure_score)

    # Generate feedback
    missing = [k for k in keywords if k not in answer_lower][:4]
    feedback_parts = []

    if total >= 80:
        feedback_parts.append("🌟 Excellent answer! Well-structured and comprehensive.")
    elif total >= 60:
        feedback_parts.append("✅ Good answer. You covered the key points.")
    elif total >= 40:
        feedback_parts.append("📝 Partial answer. You touched on some concepts but missed important details.")
    else:
        feedback_parts.append("❌ Answer needs improvement. Try to be more specific and comprehensive.")

    if missing:
        feedback_parts.append(f"💡 Consider mentioning: {', '.join(missing[:3])}.")

    if word_count < 20:
        feedback_parts.append("📏 Your answer was very brief — try to elaborate more.")

    if question.sample_answer:
        feedback_parts.append(f"📖 Sample answer: {question.sample_answer[:200]}...")

    return round(total, 1), " ".join(feedback_parts)


async def evaluate_practice_answer(question: Question, user_answer: str) -> dict[str, Any]:
    """Evaluate a practice answer using Gemini rubric grading with deterministic fallback."""
    if gemini_service.HAS_GEMINI:
        prompt = (
            f"Evaluate the candidate's answer against the interview question rubric.\n\n"
            f"Category: {question.category} | Difficulty: {question.difficulty}\n"
            f"Question: {question.text}\n"
            f"Expected Key Concepts: {question.keywords}\n"
            f"Reference Answer: {question.sample_answer or 'N/A'}\n\n"
            f"Candidate's Answer:\n{user_answer}\n\n"
            "Return ONLY valid JSON with keys:\n"
            '{"score": <number 0-100>, "feedback": "<2-3 concise sentences>", '
            '"strengths": ["<covered concept or strength>", ...], '
            '"missing_concepts": ["<missed concept or gap>", ...]}'
        )
        try:
            raw = await gemini_service.generate_json_response(
                prompt,
                system_instruction="You are an expert technical interviewer grading a practice answer. Respond with valid JSON only.",
            )
            if isinstance(raw, dict):
                score = round(max(0.0, min(100.0, float(raw.get("score", 0)))), 1)
                strengths = raw.get("strengths")
                missing = raw.get("missing_concepts")
                return {
                    "score": score,
                    "feedback": str(raw.get("feedback") or "Evaluation complete."),
                    "strengths": [str(s) for s in strengths] if isinstance(strengths, list) else [],
                    "missing_concepts": [str(m) for m in missing] if isinstance(missing, list) else [],
                    "eval_source": "gemini",
                }
        except Exception as exc:
            logger.warning("Gemini practice answer evaluation failed, using fallback: %s", exc)

    score, feedback = score_answer(question, user_answer)
    answer_lower = user_answer.lower()
    kws = [k.strip() for k in (question.keywords or "").split(",") if k.strip()]
    strengths = [k for k in kws if k.lower() in answer_lower][:4]
    missing_concepts = [k for k in kws if k.lower() not in answer_lower][:4]
    return {
        "score": score,
        "feedback": feedback,
        "strengths": strengths,
        "missing_concepts": missing_concepts,
        "eval_source": "fallback",
    }


async def _generate_ai_topup_questions(
    category: str,
    difficulty: str,
    needed: int,
    existing_texts: set[str],
) -> list[Question]:
    """Generate and persist up to `needed` supplemental practice questions via Gemini."""
    if not gemini_service.HAS_GEMINI or needed <= 0:
        return []

    cat_desc = f"across {', '.join(CATEGORIES)}" if category == "all" else category
    diff_desc = "mixed (easy, medium, hard)" if difficulty == "all" else difficulty
    avoid_sample = "; ".join(list(existing_texts)[:12])
    prompt = (
        f"Generate {needed} distinct technical/behavioral interview practice questions.\n"
        f"Category: {cat_desc}\n"
        f"Difficulty: {diff_desc}\n"
        f"Do NOT repeat these existing questions: {avoid_sample}\n\n"
        "Return ONLY a JSON array of objects with keys:\n"
        '[{"text": "<question>", "category": "<one of dsa|system_design|behavioral|javascript|python|sql>", '
        '"difficulty": "<easy|medium|hard>", "keywords": "<comma-separated 5-8 keywords>", '
        '"hint": "<1-sentence hint>", "sample_answer": "<concise 2-3 sentence model answer>"}]'
    )
    try:
        raw = await gemini_service.generate_json_response(
            prompt,
            system_instruction="You are an interview curriculum author. Respond with valid JSON array only.",
        )
    except Exception as exc:
        logger.warning("Gemini AI top-up question generation failed: %s", exc)
        return []

    if not isinstance(raw, list):
        return []

    created: list[Question] = []
    for item in raw[:needed]:
        if not isinstance(item, dict):
            continue
        q_text = str(item.get("text") or "").strip()
        if not q_text or q_text in existing_texts:
            continue
        q_cat = str(item.get("category") or "").strip().lower()
        if q_cat not in CATEGORIES:
            q_cat = category if category != "all" else "dsa"
        q_diff = str(item.get("difficulty") or "").strip().lower()
        if q_diff not in DIFFICULTIES:
            q_diff = difficulty if difficulty != "all" else "medium"
        doc = Question(
            text=q_text,
            category=q_cat,
            difficulty=q_diff,
            keywords=str(item.get("keywords") or q_cat),
            hint=str(item.get("hint") or "") or None,
            sample_answer=str(item.get("sample_answer") or "") or None,
        )
        await doc.insert()
        existing_texts.add(q_text)
        created.append(doc)
    return created


# ─── Routes ───────────────────────────────────────────────────────────────────

@router.get("/availability")
async def get_availability(
    category: str = "all",
    difficulty: str = "all",
    current_user: User = Depends(get_current_user),
):
    """Return matching question counts in the bank by category and difficulty."""
    if category not in CATEGORIES + ["all"]:
        raise HTTPException(status_code=400, detail=f"Invalid category. Choose from: {CATEGORIES}")
    if difficulty not in DIFFICULTIES + ["all"]:
        raise HTTPException(status_code=400, detail=f"Invalid difficulty. Choose from: {DIFFICULTIES}")

    await seed_questions()
    all_questions = await Question.find({}).to_list()
    matching = [
        q
        for q in all_questions
        if (category == "all" or q.category == category)
        and (difficulty == "all" or q.difficulty == difficulty)
    ]
    by_category = {
        c: len([q for q in all_questions if q.category == c and (difficulty == "all" or q.difficulty == difficulty)])
        for c in CATEGORIES
    }
    by_difficulty = {
        d: len([q for q in all_questions if q.difficulty == d and (category == "all" or q.category == category)])
        for d in DIFFICULTIES
    }
    return {
        "category": category,
        "difficulty": difficulty,
        "available": len(matching),
        "total_bank": len(all_questions),
        "ai_topup_supported": bool(gemini_service.HAS_GEMINI),
        "by_category": by_category,
        "by_difficulty": by_difficulty,
    }

@router.get("/questions")
async def get_questions(
    category: str = "all",
    difficulty: str = "all",
    limit: int = 5,
    current_user: User = Depends(get_current_user),
):
    """Fetch random questions filtered by category and difficulty."""
    await seed_questions()

    filters = {}
    if category != "all":
        filters["category"] = category
    if difficulty != "all":
        filters["difficulty"] = difficulty

    questions = await Question.find(filters).to_list()
    
    if not questions:
        raise HTTPException(status_code=404, detail="No questions found for the selected filter.")

    sample = random.sample(questions, min(limit, len(questions)))
    return [
        {
            "id": str(q.id), "text": q.text, "category": q.category,
            "difficulty": q.difficulty, "hint": q.hint,
        }
        for q in sample
    ]


@router.post("/sessions", status_code=201)
async def start_session(
    payload: StartSessionRequest,
    current_user: User = Depends(get_current_user),
):
    """Start a new interview session and return the questions."""
    await seed_questions()

    if payload.category not in CATEGORIES + ["all"]:
        raise HTTPException(status_code=400, detail=f"Invalid category. Choose from: {CATEGORIES}")
    if payload.difficulty not in DIFFICULTIES + ["all"]:
        raise HTTPException(status_code=400, detail=f"Invalid difficulty. Choose from: {DIFFICULTIES}")

    num = max(1, min(payload.num_questions, 20))

    # Fetch questions
    filters = {}
    if payload.category != "all":
        filters["category"] = payload.category
    if payload.difficulty != "all":
        filters["difficulty"] = payload.difficulty

    questions = await Question.find(filters).to_list()
    bank_available = len(questions)

    selected = random.sample(questions, min(num, bank_available)) if bank_available > 0 else []
    ai_generated_count = 0

    if len(selected) < num and payload.allow_ai_topup and gemini_service.HAS_GEMINI:
        existing_texts = {q.text.strip() for q in questions if getattr(q, "text", None)}
        topped_up = await _generate_ai_topup_questions(
            category=payload.category,
            difficulty=payload.difficulty,
            needed=num - len(selected),
            existing_texts=existing_texts,
        )
        selected.extend(topped_up)
        ai_generated_count = len(topped_up)

    if len(selected) < 1:
        raise HTTPException(status_code=404, detail="No questions available for these filters.")

    session = InterviewSession(
        user_id=str(current_user.id),
        category=payload.category,
        difficulty=payload.difficulty,
        num_questions=len(selected),
        status="in_progress",
    )
    await session.insert()

    return {
        "session_id": str(session.id),
        "category": session.category,
        "difficulty": session.difficulty,
        "num_questions": session.num_questions,
        "requested_questions": num,
        "bank_available": bank_available,
        "ai_generated_count": ai_generated_count,
        "truncated": session.num_questions < num,
        "questions": [
            {"id": str(q.id), "text": q.text, "category": q.category,
             "difficulty": q.difficulty, "hint": q.hint}
            for q in selected
        ],
    }


@router.post("/sessions/{session_id}/answer")
async def submit_answer(
    session_id: str,
    payload: SubmitAnswerRequest,
    current_user: User = Depends(get_current_user),
):
    """Submit an answer to a question — returns AI score and feedback."""
    try:
        sess_obj_id = PydanticObjectId(session_id)
        q_obj_id = PydanticObjectId(payload.question_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid session_id or question_id format")

    session = await InterviewSession.find_one(
        InterviewSession.id == sess_obj_id,
        InterviewSession.user_id == str(current_user.id),
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")
    if session.status == "completed":
        raise HTTPException(status_code=400, detail="Session already completed.")

    question = await Question.get(q_obj_id)
    if not question:
        raise HTTPException(status_code=404, detail="Question not found.")

    if not payload.user_answer or len(payload.user_answer.strip()) < 3:
        raise HTTPException(status_code=400, detail="Answer is too short.")

    eval_res = await evaluate_practice_answer(question, payload.user_answer)

    answer = SessionAnswer(
        session_id=str(session.id),
        question_id=str(question.id),
        user_answer=payload.user_answer,
        ai_score=eval_res["score"],
        ai_feedback=eval_res["feedback"],
        time_taken=payload.time_taken,
    )
    await answer.insert()

    return {
        "answer_id": str(answer.id),
        "ai_score": eval_res["score"],
        "ai_feedback": eval_res["feedback"],
        "strengths": eval_res["strengths"],
        "missing_concepts": eval_res["missing_concepts"],
        "eval_source": eval_res["eval_source"],
        "question": {"text": question.text, "sample_answer": question.sample_answer},
    }


@router.post("/sessions/{session_id}/finish")
async def finish_session(
    session_id: str,
    current_user: User = Depends(get_current_user),
):
    """Mark session as complete, compute total score."""
    try:
        sess_obj_id = PydanticObjectId(session_id)
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid session_id format")

    session = await InterviewSession.find_one(
        InterviewSession.id == sess_obj_id,
        InterviewSession.user_id == str(current_user.id),
    )
    if not session:
        raise HTTPException(status_code=404, detail="Session not found.")

    answers = await SessionAnswer.find(SessionAnswer.session_id == session_id).to_list()
    if not answers:
        raise HTTPException(status_code=400, detail="No answers submitted yet.")

    avg_score = round(sum(a.ai_score for a in answers) / len(answers), 1)
    session.total_score = avg_score
    session.status = "completed"
    session.finished_at = datetime.now(timezone.utc)
    await session.save()

    return {
        "session_id": str(session.id),
        "total_score": avg_score,
        "num_answered": len(answers),
        "answers": [
            {"question_id": a.question_id, "score": a.ai_score, "feedback": a.ai_feedback}
            for a in answers
        ],
    }


@router.get("/sessions")
async def get_sessions(
    limit: int = 20,
    current_user: User = Depends(get_current_user),
):
    """Get user's session history."""
    sessions = await InterviewSession.find(
        InterviewSession.user_id == str(current_user.id),
        InterviewSession.status == "completed",
    ).sort(-InterviewSession.created_at).limit(limit).to_list()

    return [
        {
            "id": str(s.id), "category": s.category, "difficulty": s.difficulty,
            "total_score": s.total_score, "num_questions": s.num_questions,
            "created_at": s.created_at.isoformat() if s.created_at else None,
        }
        for s in sessions
    ]


@router.get("/analytics")
async def get_analytics(
    current_user: User = Depends(get_current_user),
):
    """Aggregated analytics data for Chart.js dashboard."""
    await seed_questions()
    uid = str(current_user.id)

    sessions = await InterviewSession.find(
        InterviewSession.user_id == uid, 
        InterviewSession.status == "completed"
    ).sort(InterviewSession.created_at).to_list()

    answers = await SessionAnswer.find(
        In(SessionAnswer.session_id, [str(s.id) for s in sessions]) if sessions else {"_id": None}
    ).to_list()
    
    # We need to emulate the join manually.
    # Group answers by session ID
    session_dict = {str(s.id): s for s in sessions}
    
    q_ids = [a.question_id for a in answers]
    # In Beanie we can't easily fetch multiple IDs from list of strings without casting
    try:
        q_obj_ids = [PydanticObjectId(q_id) for q_id in set(q_ids)]
        questions = await Question.find({"_id": {"$in": q_obj_ids}}).to_list()
    except:
        questions = []
        
    q_dict = {str(q.id): q for q in questions}

    # ── Stat cards ────────────────────────────────────────
    total_sessions = len(sessions)
    avg_score = round(sum(s.total_score for s in sessions if s.total_score) / max(total_sessions, 1), 1)
    best_score = max((s.total_score for s in sessions if s.total_score), default=0)
    total_answers = len(answers)

    # ── Trend (last 10 sessions) ──────────────────────────
    trend_sessions = sessions[-10:]
    trend = {
        "labels": [s.created_at.strftime("%b %d") if s.created_at else f"S{i}" for i, s in enumerate(trend_sessions)],
        "scores": [round(s.total_score, 1) if s.total_score else 0 for s in trend_sessions],
    }

    # ── Radar — avg score per category ───────────────────
    cat_scores: dict[str, list] = {c: [] for c in CATEGORIES}
    for ans in answers:
        q = q_dict.get(ans.question_id)
        if q and q.category in cat_scores:
            cat_scores[q.category].append(ans.ai_score)
            
    radar = {
        "labels": [c.replace("_", " ").title() for c in CATEGORIES],
        "scores": [
            round(sum(v) / len(v), 1) if v else 0
            for v in cat_scores.values()
        ],
    }

    # ── Doughnut — questions attempted per category ───────
    cat_counts = {c: 0 for c in CATEGORIES}
    for ans in answers:
        q = q_dict.get(ans.question_id)
        if q and q.category in cat_counts:
            cat_counts[q.category] += 1
            
    doughnut = {
        "labels": [c.replace("_", " ").title() for c in CATEGORIES],
        "counts": list(cat_counts.values()),
    }

    # ── Bar — score distribution (bands of 20) ────────────
    bands = ["0-20", "20-40", "40-60", "60-80", "80-100"]
    band_counts = [0, 0, 0, 0, 0]
    for ans in answers:
        idx = min(int(ans.ai_score // 20), 4)
        band_counts[idx] += 1
    distribution = {"labels": bands, "counts": band_counts}

    # ── Weekly activity (last 7 days) ─────────────────────
    from datetime import date, timedelta
    today = date.today()
    weekly_labels = [(today - timedelta(days=i)).strftime("%a") for i in range(6, -1, -1)]
    weekly_counts = [0] * 7
    for s in sessions:
        if s.created_at:
            delta = (today - s.created_at.date()).days
            if 0 <= delta <= 6:
                weekly_counts[6 - delta] += 1
    weekly = {"labels": weekly_labels, "counts": weekly_counts}

    # ── Recent sessions ───────────────────────────────────
    recent = [
        {
            "id": str(s.id),
            "category": s.category.replace("_", " ").title(),
            "difficulty": s.difficulty.title(),
            "score": round(s.total_score, 1) if s.total_score else 0,
            "date": s.created_at.strftime("%b %d, %Y") if s.created_at else "—",
        }
        for s in reversed(sessions[-5:])
    ]

    return {
        "stats": {
            "total_sessions": total_sessions,
            "avg_score": avg_score,
            "best_score": best_score,
            "total_answers": total_answers,
        },
        "charts": {
            "trend": trend,
            "radar": radar,
            "doughnut": doughnut,
            "distribution": distribution,
            "weekly": weekly,
        },
        "recent_sessions": recent,
    }
