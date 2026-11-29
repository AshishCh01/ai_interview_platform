"""Coding Prep Router - problems, bookmarks, solve tracking, drafts, AI review, roadmap, company paths, analytics."""

from datetime import datetime, timezone
import logging
import re
from typing import Any, Optional

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import BaseModel

from backend.auth.dependencies import get_current_user
from backend.core import gemini_service
from backend.data.coding_problems import COMPANY_PATHS, DSA_ROADMAP, PROBLEMS, get_problem, get_problems
from backend.models import CodingDraft, CodingSubmission, User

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

    return {
        "total_problems": total,
        "problems_solved": len(solved_ids),
        "bookmarks": bookmarks,
        "easy": {"total": easy, "solved": solved_easy},
        "medium": {"total": medium, "solved": solved_medium},
        "hard": {"total": hard, "solved": solved_hard},
        "topics": topics,
        "completion": round(len(solved_ids) / max(total, 1) * 100, 1),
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
