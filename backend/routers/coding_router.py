"""Coding Prep Router - problems, bookmarks, solve tracking, drafts, AI review, roadmap, company paths, analytics."""

from datetime import datetime, timedelta, timezone
import logging
import re
from typing import Any, Literal, Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel, Field

from backend.auth.dependencies import get_current_user
from backend.core import gemini_service
from backend.data.coding_problems import COMPANY_PATHS, DSA_ROADMAP, PROBLEMS, get_problem, get_problems
from backend.data.problem_test_cases import get_problem_runner
from backend.models import CodingDraft, CodingReviewSchedule, CodingSubmission, User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/coding", tags=["Coding Prep"])


class BookmarkRequest(BaseModel):
    problem_id: int


class SolveRequest(BaseModel):
    language: Optional[str] = None
    code: Optional[str] = None
    solved: Optional[bool] = None


class DraftRequest(BaseModel):
    language: Optional[str] = None
    code: Optional[str] = None
    notes: Optional[str] = None


class CodeReviewRequest(BaseModel):
    language: str = "python"
    code: str


class SubmitRequest(BaseModel):
    language: Literal["python", "javascript", "typescript"]
    code: str
    passed_cases: int = Field(default=0, ge=0)
    total_cases: int = Field(default=0, ge=0)
    runtime_ms: Optional[int] = Field(default=None, ge=0)
    status: Optional[str] = None


class ConfidenceRequest(BaseModel):
    rating: Literal["again", "hard", "good", "easy"]


_SM2_QUALITY: dict[str, int] = {
    "again": 1,
    "hard": 3,
    "good": 4,
    "easy": 5,
}


def compute_sm2(
    prev_state: Optional[dict[str, Any]],
    rating: str,
    now: Optional[datetime] = None,
) -> dict[str, Any]:
    """Compute next SM-2 spaced repetition state for a coding problem."""
    if rating not in _SM2_QUALITY:
        raise ValueError(f"Invalid confidence rating: {rating}")
    ref_now = now or datetime.now(timezone.utc)
    if ref_now.tzinfo is None:
        ref_now = ref_now.replace(tzinfo=timezone.utc)

    q = _SM2_QUALITY[rating]
    ef = float((prev_state or {}).get("ease_factor") or 2.5)
    reps = int((prev_state or {}).get("repetitions") or 0)
    prev_interval = int((prev_state or {}).get("interval_days") or 0)

    new_ef = round(max(1.3, ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))), 2)

    if rating == "again":
        new_reps = 0
        new_interval = 1
    else:
        new_reps = reps + 1
        if new_reps == 1:
            new_interval = 4 if rating == "easy" else 1
        elif new_reps == 2:
            new_interval = 4 if rating == "hard" else (8 if rating == "easy" else 6)
        else:
            mult = 0.8 if rating == "hard" else (1.3 if rating == "easy" else 1.0)
            new_interval = max(1, round(prev_interval * new_ef * mult))

    next_review = ref_now + timedelta(days=new_interval)
    return {
        "ease_factor": new_ef,
        "interval_days": new_interval,
        "repetitions": new_reps,
        "confidence_rating": rating,
        "next_review_at": next_review,
        "last_reviewed_at": ref_now,
    }


def _as_utc(dt: Optional[datetime]) -> Optional[datetime]:
    if dt is None:
        return None
    return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt


async def _upsert_review_schedule(
    user_id: str,
    problem_id: int,
    rating: str,
    *,
    only_if_missing_or_due: bool = False,
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    existing = await CodingReviewSchedule.find_one(
        CodingReviewSchedule.user_id == user_id,
        CodingReviewSchedule.problem_id == problem_id,
    )
    if existing and only_if_missing_or_due:
        next_at = _as_utc(existing.next_review_at)
        if next_at is not None and next_at > now:
            return {
                "problem_id": problem_id,
                "ease_factor": existing.ease_factor,
                "interval_days": existing.interval_days,
                "repetitions": existing.repetitions,
                "confidence_rating": existing.confidence_rating,
                "next_review_at": next_at.isoformat(),
                "last_reviewed_at": existing.last_reviewed_at.isoformat() if existing.last_reviewed_at else None,
            }

    prev_dict = (
        {
            "ease_factor": existing.ease_factor,
            "interval_days": existing.interval_days,
            "repetitions": existing.repetitions,
        }
        if existing
        else None
    )
    updated = compute_sm2(prev_dict, rating, now=now)

    if existing:
        existing.ease_factor = updated["ease_factor"]
        existing.interval_days = updated["interval_days"]
        existing.repetitions = updated["repetitions"]
        existing.confidence_rating = updated["confidence_rating"]
        existing.next_review_at = updated["next_review_at"]
        existing.last_reviewed_at = updated["last_reviewed_at"]
        await existing.save()
    else:
        sched = CodingReviewSchedule(
            user_id=user_id,
            problem_id=problem_id,
            **updated,
        )
        await sched.insert()

    return {
        "problem_id": problem_id,
        "ease_factor": updated["ease_factor"],
        "interval_days": updated["interval_days"],
        "repetitions": updated["repetitions"],
        "confidence_rating": updated["confidence_rating"],
        "next_review_at": updated["next_review_at"].isoformat(),
        "last_reviewed_at": updated["last_reviewed_at"].isoformat(),
    }


def _fallback_code_review(prob: dict[str, Any], language: str, code: str) -> dict[str, Any]:
    """Deterministic rule-based code review fallback when Gemini is unavailable."""
    stripped = code.strip()
    lines = [
        ln.strip()
        for ln in stripped.splitlines()
        if ln.strip() and not ln.strip().startswith(("#", "//", "/*", "*"))
    ]
    code_lower = stripped.lower()

    is_stub = (
        len(lines) <= 2
        or "pass" in lines
        or "todo" in code_lower
        or (len(stripped) < 45)
    )
    has_return = "return " in code_lower or "return;" in code_lower or "cout" in code_lower or "print" in code_lower
    loop_count = len(re.findall(r"\b(for|while)\b", code_lower))
    has_recursion = bool(re.search(r"\bdef\s+(\w+)\s*\(", stripped)) and any(
        code_lower.count(m.lower()) > 1 for m in re.findall(r"\bdef\s+(\w+)\s*\(", stripped)
    )
    has_ds = any(kw in code_lower for kw in ("dict", "set", "map", "hashmap", "unordered_map", "heapq", "deque", "stack", "queue", "{}"))
    has_edge_check = any(
        kw in code_lower
        for kw in ("if not ", "== 0", "<= 1", "len(", ".length", ".size()", "none", "null", "nullptr", "empty")
    )

    bugs: list[str] = []
    edge_cases: list[str] = []

    if is_stub:
        bugs.append("Implementation appears incomplete or still contains starter stub code.")
    if not has_return:
        bugs.append("No explicit return or output statement detected — verify the function returns the expected type.")
    if not has_edge_check:
        edge_cases.append("Missing explicit guard for empty input, null/None, or single-element boundary cases.")

    constraints = prob.get("constraints") or []
    if constraints:
        edge_cases.append(f"Verify behavior against problem constraints (e.g., {constraints[0]}).")
    edge_cases.append("Test duplicate values, negative numbers/zeroes, and maximum-size inputs for performance.")

    if is_stub:
        score = 25
        est_time = "Incomplete"
        est_space = "Incomplete"
    else:
        score = 55
        if has_return:
            score += 12
        if has_ds:
            score += 10
        if has_edge_check:
            score += 10
        if len(lines) >= 6:
            score += 8
        score = min(92, max(35, score))

        if loop_count >= 2:
            est_time = "O(n^2) (multiple loops detected — check if nested)"
        elif has_recursion:
            est_time = "O(2^n) or O(n log n) depending on branching & memoization"
        elif loop_count == 1:
            est_time = "O(n) (single pass / linear scan)"
        else:
            est_time = prob.get("time_complexity") or "O(1)"

        est_space = "O(n) auxiliary space" if (has_ds or has_recursion) else (prob.get("space_complexity") or "O(1)")

    opt_t = prob.get("time_complexity") or "optimal"
    opt_s = prob.get("space_complexity") or "optimal"
    feedback = (
        f"Static review for {prob.get('title', 'problem')} ({language}): "
        + ("your draft is still a starter stub; implement the core logic first. " if is_stub else "core control flow is present. ")
        + f"Target optimal complexity is Time {opt_t}, Space {opt_s}."
    )

    return {
        "score": score,
        "time_complexity": est_time,
        "space_complexity": est_space,
        "feedback": feedback,
        "edge_cases": edge_cases,
        "bugs": bugs,
        "eval_source": "fallback",
    }


# ─── Static routes FIRST (before parameterized /{problem_id}) ─────────────────

@router.get("/roadmap")
def get_roadmap(current_user: User = Depends(get_current_user)):
    return DSA_ROADMAP


@router.get("/company-paths")
def get_company_paths(current_user: User = Depends(get_current_user)):
    return COMPANY_PATHS


@router.get("/analytics")
async def coding_analytics(current_user: User = Depends(get_current_user)):
    uid = str(current_user.id)
    
    bookmarks = await CodingSubmission.find(
        CodingSubmission.user_id == uid, 
        CodingSubmission.status == "bookmarked"
    ).count()
    
    solved_submissions = await CodingSubmission.find(
        CodingSubmission.user_id == uid, 
        CodingSubmission.status == "accepted"
    ).to_list()
    
    solved_ids = set(sub.problem_id for sub in solved_submissions)
    
    total = len(PROBLEMS)
    easy = len([p for p in PROBLEMS if p["difficulty"] == "easy"])
    medium = len([p for p in PROBLEMS if p["difficulty"] == "medium"])
    hard = len([p for p in PROBLEMS if p["difficulty"] == "hard"])
    solved_easy = len([p for p in PROBLEMS if p["difficulty"] == "easy" and p["id"] in solved_ids])
    solved_medium = len([p for p in PROBLEMS if p["difficulty"] == "medium" and p["id"] in solved_ids])
    solved_hard = len([p for p in PROBLEMS if p["difficulty"] == "hard" and p["id"] in solved_ids])

    topics = {}
    for p in PROBLEMS:
        topics[p["category"]] = topics.get(p["category"], 0) + 1

    due_reviews = 0
    try:
        now = datetime.now(timezone.utc)
        schedules = await CodingReviewSchedule.find(CodingReviewSchedule.user_id == uid).to_list()
        due_reviews = sum(
            1
            for s in schedules
            if (dt := _as_utc(getattr(s, "next_review_at", None))) is not None and dt <= now
        )
    except Exception:
        due_reviews = 0

    return {
        "total_problems": total,
        "problems_solved": len(solved_ids),
        "bookmarks": bookmarks,
        "due_reviews": due_reviews,
        "easy": {"total": easy, "solved": solved_easy},
        "medium": {"total": medium, "solved": solved_medium},
        "hard": {"total": hard, "solved": solved_hard},
        "topics": topics,
        "completion": round(len(solved_ids) / max(total, 1) * 100, 1),
    }


@router.get("/review-queue")
async def get_review_queue(current_user: User = Depends(get_current_user)):
    """Return SM-2 spaced repetition review queue split into due_now and upcoming."""
    uid = str(current_user.id)
    now = datetime.now(timezone.utc)
    schedules = await CodingReviewSchedule.find(CodingReviewSchedule.user_id == uid).to_list()
    schedules.sort(key=lambda s: _as_utc(getattr(s, "next_review_at", None)) or now)

    due_now: list[dict[str, Any]] = []
    upcoming: list[dict[str, Any]] = []
    for sched in schedules:
        prob = get_problem(sched.problem_id)
        if not prob:
            continue
        next_at = _as_utc(sched.next_review_at) or now
        last_at = _as_utc(sched.last_reviewed_at)
        item = {
            "problem_id": sched.problem_id,
            "title": prob["title"],
            "category": prob["category"],
            "difficulty": prob["difficulty"],
            "ease_factor": sched.ease_factor,
            "interval_days": sched.interval_days,
            "repetitions": sched.repetitions,
            "confidence_rating": sched.confidence_rating,
            "next_review_at": next_at.isoformat(),
            "last_reviewed_at": last_at.isoformat() if last_at else None,
            "is_due": next_at <= now,
        }
        if next_at <= now:
            due_now.append(item)
        else:
            upcoming.append(item)

    return {
        "due_now": due_now,
        "upcoming": upcoming,
        "due_count": len(due_now),
    }


@router.get("/bookmarks")
async def get_bookmarks(current_user: User = Depends(get_current_user)):
    bms = await CodingSubmission.find(
        CodingSubmission.user_id == str(current_user.id),
        CodingSubmission.status == "bookmarked",
    ).to_list()
    ids = [b.problem_id for b in bms]
    return [p for p in [{**get_problem(pid), "bookmarked": True} for pid in ids if get_problem(pid)]]


@router.post("/bookmark")
async def toggle_bookmark(
    body: BookmarkRequest,
    current_user: User = Depends(get_current_user),
):
    existing = await CodingSubmission.find_one(
        CodingSubmission.user_id == str(current_user.id),
        CodingSubmission.problem_id == body.problem_id,
        CodingSubmission.status == "bookmarked",
    )

    if existing:
        await existing.delete()
        return {"bookmarked": False, "message": "Bookmark removed"}

    prob = get_problem(body.problem_id)
    bm = CodingSubmission(
        user_id=str(current_user.id),
        problem_id=body.problem_id,
        problem_title=prob["title"] if prob else f"Problem {body.problem_id}",
        language="n/a",
        code="",
        status="bookmarked",
        score=0, passed_cases=0, total_cases=0, runtime_ms=0,
    )
    await bm.insert()
    return {"bookmarked": True, "message": "Problem bookmarked"}


# ─── Parameterized routes AFTER static ones ───────────────────────────────────

@router.get("/problems")
async def list_problems(
    category: str = "all",
    difficulty: str = "all",
    company: str = "all",
    current_user: User = Depends(get_current_user),
):
    problems = get_problems(category, difficulty)
    if company and company != "all":
        problems = [p for p in problems if company in p.get("companies", [])]

    uid = str(current_user.id)
    
    bookmarked_subs = await CodingSubmission.find(
        CodingSubmission.user_id == uid, 
        CodingSubmission.status == "bookmarked"
    ).to_list()
    bookmarked_ids = set(sub.problem_id for sub in bookmarked_subs)
    
    solved_subs = await CodingSubmission.find(
        CodingSubmission.user_id == uid, 
        CodingSubmission.status == "accepted"
    ).to_list()
    solved_ids = set(sub.problem_id for sub in solved_subs)
    
    for p in problems:
        p["bookmarked"] = p["id"] in bookmarked_ids
        p["solved"] = p["id"] in solved_ids
    return problems


@router.get("/problems/{problem_id}")
def get_problem_detail(problem_id: int, current_user: User = Depends(get_current_user)):
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")
    safe = {k: v for k, v in prob.items() if k not in ("test_cases", "starter_python", "starter_js", "py_setup")}
    return safe


@router.get("/problems/{problem_id}/runner")
def get_problem_runner_metadata(problem_id: int, current_user: User = Depends(get_current_user)):
    """Return structured in-browser sandbox test cases and starter signatures."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")
    return get_problem_runner(problem_id, prob)


@router.post("/problems/{problem_id}/submit")
async def submit_problem_solution(
    problem_id: int,
    body: SubmitRequest,
    current_user: User = Depends(get_current_user),
):
    """Persist an in-browser verified CodingSubmission and schedule SM-2 review if accepted."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")
    if not body.code or not body.code.strip():
        raise HTTPException(status_code=400, detail="Code cannot be empty")

    accepted = body.total_cases > 0 and body.passed_cases == body.total_cases
    if accepted:
        effective_status = "accepted"
    elif body.status == "error":
        effective_status = "error"
    else:
        effective_status = "wrong_answer"

    score = round(body.passed_cases / max(body.total_cases, 1) * 100, 1) if body.total_cases > 0 else 0.0
    uid = str(current_user.id)

    sub = CodingSubmission(
        user_id=uid,
        problem_id=problem_id,
        problem_title=prob["title"],
        language=body.language,
        code=body.code,
        status=effective_status,
        score=score,
        passed_cases=body.passed_cases,
        total_cases=body.total_cases,
        runtime_ms=body.runtime_ms,
    )
    await sub.insert()

    review_schedule = None
    if accepted:
        try:
            review_schedule = await _upsert_review_schedule(
                uid,
                problem_id,
                "good",
                only_if_missing_or_due=True,
            )
        except Exception as exc:
            logger.warning("Could not schedule SM-2 review for problem %s: %s", problem_id, exc)

    return {
        "submission_id": str(sub.id) if getattr(sub, "id", None) else None,
        "problem_id": problem_id,
        "status": effective_status,
        "accepted": accepted,
        "passed_cases": body.passed_cases,
        "total_cases": body.total_cases,
        "score": score,
        "runtime_ms": body.runtime_ms,
        "review_schedule": review_schedule,
    }


@router.post("/problems/{problem_id}/confidence")
async def rate_problem_confidence(
    problem_id: int,
    body: ConfidenceRequest,
    current_user: User = Depends(get_current_user),
):
    """Update SM-2 spaced repetition review interval based on candidate confidence."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")

    schedule = await _upsert_review_schedule(
        str(current_user.id),
        problem_id,
        body.rating,
        only_if_missing_or_due=False,
    )
    return {
        "problem_id": problem_id,
        "rating": body.rating,
        **schedule,
    }


@router.post("/problems/{problem_id}/solve")
async def toggle_problem_solved(
    problem_id: int,
    body: Optional[SolveRequest] = Body(default=None),
    current_user: User = Depends(get_current_user),
):
    """Toggle or set solved state for a coding problem using CodingSubmission(status='accepted')."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")

    uid = str(current_user.id)
    existing_list = await CodingSubmission.find(
        CodingSubmission.user_id == uid,
        CodingSubmission.problem_id == problem_id,
        CodingSubmission.status == "accepted",
    ).to_list()

    requested = body.solved if body is not None else None
    target_solved = (not bool(existing_list)) if requested is None else bool(requested)

    if not target_solved:
        for sub in existing_list:
            await sub.delete()
        return {"solved": False, "problem_id": problem_id, "message": "Problem marked as unsolved"}

    lang = (body.language if body and body.language else None) or "python"
    code = (body.code if body and body.code is not None else None) or ""
    if existing_list:
        primary = existing_list[0]
        if body and body.language:
            primary.language = lang
        if body and body.code is not None:
            primary.code = code
        await primary.save()
    else:
        sub = CodingSubmission(
            user_id=uid,
            problem_id=problem_id,
            problem_title=prob["title"],
            language=lang,
            code=code,
            status="accepted",
            score=100,
            passed_cases=1,
            total_cases=1,
            runtime_ms=0,
        )
        await sub.insert()

    return {"solved": True, "problem_id": problem_id, "message": "Problem marked as solved"}


@router.get("/problems/{problem_id}/draft")
async def get_problem_draft(
    problem_id: int,
    language: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    """Fetch saved per-user code drafts (by language) and personal notes for a problem."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")

    draft = await CodingDraft.find_one(
        CodingDraft.user_id == str(current_user.id),
        CodingDraft.problem_id == problem_id,
    )
    if not draft:
        return {
            "problem_id": problem_id,
            "language": language or "python",
            "code": "",
            "codes": {},
            "notes": "",
            "updated_at": None,
        }

    codes = dict(draft.codes or {})
    if draft.code and draft.language and draft.language not in codes:
        codes[draft.language] = draft.code
    active_lang = language or draft.language or "python"
    return {
        "problem_id": problem_id,
        "language": active_lang,
        "code": codes.get(active_lang, ""),
        "codes": codes,
        "notes": draft.notes or "",
        "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
    }


@router.put("/problems/{problem_id}/draft")
async def save_problem_draft(
    problem_id: int,
    body: DraftRequest,
    current_user: User = Depends(get_current_user),
):
    """Persist per-user code draft (per language) and personal notes for a problem."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")

    uid = str(current_user.id)
    draft = await CodingDraft.find_one(
        CodingDraft.user_id == uid,
        CodingDraft.problem_id == problem_id,
    )
    now = datetime.now(timezone.utc)
    if not draft:
        codes: dict[str, str] = {}
        lang = body.language or "python"
        if body.code is not None:
            codes[lang] = body.code
        draft = CodingDraft(
            user_id=uid,
            problem_id=problem_id,
            language=lang,
            code=body.code or "",
            codes=codes,
            notes=body.notes or "",
            updated_at=now,
        )
        await draft.insert()
    else:
        codes = dict(draft.codes or {})
        if body.language:
            draft.language = body.language
        if body.code is not None:
            lang_key = body.language or draft.language or "python"
            codes[lang_key] = body.code
            draft.code = body.code
        draft.codes = codes
        if body.notes is not None:
            draft.notes = body.notes
        draft.updated_at = now
        await draft.save()

    return {
        "problem_id": problem_id,
        "language": draft.language,
        "code": draft.code,
        "codes": draft.codes,
        "notes": draft.notes,
        "updated_at": draft.updated_at.isoformat() if draft.updated_at else None,
    }


@router.post("/problems/{problem_id}/review")
async def review_problem_code(
    problem_id: int,
    body: CodeReviewRequest,
    current_user: User = Depends(get_current_user),
):
    """Run AI code review (Gemini JSON with deterministic fallback) on the user's code."""
    prob = get_problem(problem_id)
    if not prob:
        raise HTTPException(status_code=404, detail="Problem not found")

    if not body.code or not body.code.strip():
        raise HTTPException(status_code=400, detail="Code cannot be empty")

    if gemini_service.HAS_GEMINI:
        constraints_text = ", ".join(prob.get("constraints") or []) or "Standard constraints"
        prompt = (
            f"Review the following {body.language} solution for the coding problem.\n\n"
            f"Problem: {prob['title']} (Difficulty: {prob['difficulty']})\n"
            f"Description: {prob['description']}\n"
            f"Constraints: {constraints_text}\n"
            f"Reference optimal complexity: Time {prob.get('time_complexity', 'N/A')}, Space {prob.get('space_complexity', 'N/A')}\n\n"
            f"Candidate Code ({body.language}):\n```{body.language}\n{body.code}\n```\n\n"
            "Return ONLY valid JSON with keys:\n"
            '{"score": <int 0-100>, "time_complexity": "<Big-O>", "space_complexity": "<Big-O>", '
            '"feedback": "<2-3 concise sentences>", "edge_cases": ["<edge case>", ...], "bugs": ["<bug or risk>", ...]}'
        )
        try:
            raw = await gemini_service.generate_json_response(
                prompt,
                system_instruction="You are a senior algorithms interviewer performing a code review. Respond with valid JSON only.",
            )
            if isinstance(raw, dict):
                score = max(0, min(100, int(raw.get("score", 60))))
                edge_cases = raw.get("edge_cases")
                bugs = raw.get("bugs")
                return {
                    "score": score,
                    "time_complexity": str(raw.get("time_complexity") or "Unknown"),
                    "space_complexity": str(raw.get("space_complexity") or "Unknown"),
                    "feedback": str(raw.get("feedback") or "Review completed."),
                    "edge_cases": [str(x) for x in edge_cases] if isinstance(edge_cases, list) else [],
                    "bugs": [str(x) for x in bugs] if isinstance(bugs, list) else [],
                    "eval_source": "gemini",
                }
        except Exception as exc:
            logger.warning("Gemini coding review failed, using fallback: %s", exc)

    return _fallback_code_review(prob, body.language, body.code)
