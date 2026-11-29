"""Roadmap Router - personalized AI learning roadmap generation & progress tracking."""

from datetime import datetime, timezone
import json
from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

from backend.models import User, CodingSubmission, ResumeAnalysis, InterviewSession, AIInterviewSession, RoadmapPlan
from backend.auth.dependencies import get_current_user
from backend.ai.resume_context import extract_compact_resume_context
from backend.data.coding_problems import PROBLEMS
from backend.services.roadmap_engine import (
    generate_roadmap,
    analyze_weaknesses,
    compute_profile_readiness,
    TOPICS,
    COMPANY_FOCUS,
    RESOURCES,
)

router = APIRouter(prefix="/roadmap", tags=["AI Roadmap"])


async def _gather_user_data(user_id: str) -> dict:
    """Pull analytics from all modules for the current user."""
    # Coding data
    subs = await CodingSubmission.find(CodingSubmission.user_id == user_id).to_list()
    solved_ids = {s.problem_id for s in subs if s.status == "accepted"}
    coding = {
        "total_problems": len(PROBLEMS),
        "problems_solved": len(solved_ids),
        "total_submissions": len(subs),
        "easy": {
            "total": len([p for p in PROBLEMS if p["difficulty"] == "easy"]),
            "solved": len([p for p in PROBLEMS if p["difficulty"] == "easy" and p["id"] in solved_ids]),
        },
        "medium": {
            "total": len([p for p in PROBLEMS if p["difficulty"] == "medium"]),
            "solved": len([p for p in PROBLEMS if p["difficulty"] == "medium" and p["id"] in solved_ids]),
        },
        "hard": {
            "total": len([p for p in PROBLEMS if p["difficulty"] == "hard"]),
            "solved": len([p for p in PROBLEMS if p["difficulty"] == "hard" and p["id"] in solved_ids]),
        },
    }

    # Resume data
    resume_row = await ResumeAnalysis.find(
        ResumeAnalysis.user_id == user_id
    ).sort(-ResumeAnalysis.created_at).first_or_none()
    
    resume = {}
    if resume_row:
        compact = extract_compact_resume_context(resume_row)
        resume = {
            "ats_score": resume_row.ats_score or 0,
            "skills": compact["skills"] if compact else [],
        }

    # Interview data
    interviews = []
    try:
        interview_rows = await InterviewSession.find(InterviewSession.user_id == user_id).to_list()
        interviews = [{"score": i.total_score or 0} for i in interview_rows]
        
        # Also check AI interview sessions
        ai_rows = await AIInterviewSession.find(AIInterviewSession.user_id == user_id).to_list()
        interviews += [{"score": i.avg_score or 0} for i in ai_rows]
    except Exception:
        pass

    return {"coding": coding, "resume": resume, "interviews": interviews}


@router.get("/latest")
async def get_latest_roadmap(current_user: User = Depends(get_current_user)):
    """Load the user's most recently saved roadmap with live readiness and task completion state."""
    doc = await RoadmapPlan.find(
        RoadmapPlan.user_id == str(current_user.id)
    ).sort(-RoadmapPlan.created_at).first_or_none()
    if not doc:
        raise HTTPException(404, detail="No saved roadmap found.")

    try:
        plan = json.loads(doc.plan_data)
    except Exception:
        raise HTTPException(500, detail="Stored roadmap data is corrupted.")

    user_data = await _gather_user_data(str(current_user.id))
    weaknesses = analyze_weaknesses(user_data)
    readiness, coverage = compute_profile_readiness(user_data)
    plan["readiness_score"] = readiness
    plan["profile_coverage"] = coverage
    plan["weaknesses"] = weaknesses

    return {
        "roadmap_id": str(doc.id),
        "completed_task_ids": doc.completed_task_ids or [],
        **plan,
    }


@router.get("/generate")
async def get_roadmap(
    company: str = "Product Company",
    role: str = "SDE",
    weeks: int = 8,
    current_user: User = Depends(get_current_user),
):
    user_data = await _gather_user_data(str(current_user.id))
    roadmap = await generate_roadmap(user_data, company, role, weeks)

    doc = RoadmapPlan(
        user_id=str(current_user.id),
        target_company=company,
        target_role=role,
        total_weeks=weeks,
        plan_data=json.dumps(roadmap),
        completed_task_ids=[],
        source=roadmap.get("source", "fallback"),
    )
    await doc.insert()

    return {
        "roadmap_id": str(doc.id),
        "completed_task_ids": [],
        **roadmap,
    }


class ToggleTaskRequest(BaseModel):
    task_id: str
    completed: bool


@router.patch("/{roadmap_id}/tasks")
async def toggle_roadmap_task(
    roadmap_id: str,
    body: ToggleTaskRequest,
    current_user: User = Depends(get_current_user),
):
    try:
        obj_id = PydanticObjectId(roadmap_id)
    except Exception:
        raise HTTPException(400, detail="Invalid roadmap_id")

    doc = await RoadmapPlan.find_one(
        RoadmapPlan.id == obj_id,
        RoadmapPlan.user_id == str(current_user.id),
    )
    if not doc:
        raise HTTPException(404, detail="Roadmap not found.")

    completed_set = set(doc.completed_task_ids or [])
    if body.completed:
        completed_set.add(body.task_id)
    else:
        completed_set.discard(body.task_id)

    doc.completed_task_ids = sorted(completed_set)
    doc.updated_at = datetime.now(timezone.utc)
    await doc.save()

    return {
        "roadmap_id": str(doc.id),
        "completed_task_ids": doc.completed_task_ids,
    }


@router.get("/weaknesses")
async def get_weaknesses(
    current_user: User = Depends(get_current_user),
):
    user_data = await _gather_user_data(str(current_user.id))
    return analyze_weaknesses(user_data)


@router.get("/topics")
def get_topics(current_user: User = Depends(get_current_user)):
    return TOPICS


@router.get("/companies")
def get_companies(current_user: User = Depends(get_current_user)):
    return COMPANY_FOCUS


@router.get("/resources")
def get_resources(topic: str = "all", current_user: User = Depends(get_current_user)):
    if topic == "all":
        all_res = []
        for t, items in RESOURCES.items():
            for r in items:
                all_res.append({**r, "topic": t, "topic_name": TOPICS.get(t, {}).get("name", t)})
        return all_res
    return RESOURCES.get(topic, [])
