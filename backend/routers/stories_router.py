"""CRUD endpoints for the user's Behavioral STAR Story Vault."""

from datetime import datetime, timezone
from typing import Any, Optional

from beanie import PydanticObjectId
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field

from backend.auth.dependencies import get_current_user
from backend.models import BehavioralStory, User

router = APIRouter(prefix="/stories", tags=["Behavioral Story Vault"])

COMPETENCY_OPTIONS: tuple[str, ...] = (
    "Leadership",
    "Ownership",
    "Conflict Resolution",
    "Failure & Learning",
    "Customer Obsession",
    "Technical Trade-off",
    "Mentorship",
    "Bias for Action",
    "Cross-Team Collaboration",
    "General",
)


class StoryCreate(BaseModel):
    title: str = Field(..., min_length=2, max_length=160)
    competency: str = Field(default="General", min_length=1, max_length=80)
    situation: str = Field(default="", max_length=2500)
    task: str = Field(default="", max_length=2500)
    action: str = Field(default="", max_length=4000)
    result: str = Field(default="", max_length=2500)
    impact_metrics: Optional[str] = Field(default=None, max_length=300)
    tags: list[str] = Field(default_factory=list)


class StoryUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=2, max_length=160)
    competency: Optional[str] = Field(default=None, min_length=1, max_length=80)
    situation: Optional[str] = Field(default=None, max_length=2500)
    task: Optional[str] = Field(default=None, max_length=2500)
    action: Optional[str] = Field(default=None, max_length=4000)
    result: Optional[str] = Field(default=None, max_length=2500)
    impact_metrics: Optional[str] = Field(default=None, max_length=300)
    tags: Optional[list[str]] = None


def _clean_tags(raw: Optional[list[str]]) -> list[str]:
    if not raw:
        return []
    seen: set[str] = set()
    out: list[str] = []
    for item in raw[:12]:
        tag = str(item or "").strip()
        if tag and tag.lower() not in seen:
            seen.add(tag.lower())
            out.append(tag[:40])
    return out


def _serialize_story(doc: BehavioralStory) -> dict[str, Any]:
    return {
        "id": str(doc.id),
        "title": doc.title,
        "competency": doc.competency or "General",
        "situation": doc.situation or "",
        "task": doc.task or "",
        "action": doc.action or "",
        "result": doc.result or "",
        "impact_metrics": doc.impact_metrics or "",
        "tags": list(doc.tags or []),
        "created_at": doc.created_at.isoformat() if doc.created_at else None,
        "updated_at": doc.updated_at.isoformat() if doc.updated_at else None,
    }


async def _get_owned_story(story_id: str, user_id: str) -> BehavioralStory:
    try:
        obj_id = PydanticObjectId(story_id)
    except Exception:
        raise HTTPException(400, "Invalid story_id format")

    story = await BehavioralStory.find_one(
        BehavioralStory.id == obj_id,
        BehavioralStory.user_id == user_id,
    )
    if not story:
        raise HTTPException(404, "Story not found")
    return story


@router.get("/competencies")
async def list_competencies():
    """Return suggested competency categories for behavioral STAR stories."""
    return {"competencies": list(COMPETENCY_OPTIONS)}


@router.get("")
async def list_stories(
    competency: Optional[str] = Query(default=None),
    q: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
):
    stories = await BehavioralStory.find(
        BehavioralStory.user_id == str(current_user.id),
    ).sort(-BehavioralStory.updated_at).to_list()

    if competency and competency.strip().lower() != "all":
        target_comp = competency.strip().lower()
        stories = [s for s in stories if (s.competency or "").strip().lower() == target_comp]

    if q and q.strip():
        needle = q.strip().lower()
        stories = [
            s for s in stories
            if needle in " ".join([
                s.title or "",
                s.competency or "",
                s.situation or "",
                s.task or "",
                s.action or "",
                s.result or "",
                s.impact_metrics or "",
                " ".join(s.tags or []),
            ]).lower()
        ]

    return {
        "stories": [_serialize_story(s) for s in stories],
        "count": len(stories),
    }


@router.post("", status_code=201)
async def create_story(
    payload: StoryCreate,
    current_user: User = Depends(get_current_user),
):
    now = datetime.now(timezone.utc)
    story = BehavioralStory(
        user_id=str(current_user.id),
        title=payload.title.strip(),
        competency=payload.competency.strip() or "General",
        situation=payload.situation.strip(),
        task=payload.task.strip(),
        action=payload.action.strip(),
        result=payload.result.strip(),
        impact_metrics=payload.impact_metrics.strip() if payload.impact_metrics else None,
        tags=_clean_tags(payload.tags),
        created_at=now,
        updated_at=now,
    )
    await story.insert()
    return _serialize_story(story)


@router.get("/{story_id}")
async def get_story(
    story_id: str,
    current_user: User = Depends(get_current_user),
):
    story = await _get_owned_story(story_id, str(current_user.id))
    return _serialize_story(story)


@router.put("/{story_id}")
async def update_story(
    story_id: str,
    payload: StoryUpdate,
    current_user: User = Depends(get_current_user),
):
    story = await _get_owned_story(story_id, str(current_user.id))
    if payload.title is not None:
        story.title = payload.title.strip()
    if payload.competency is not None:
        story.competency = payload.competency.strip() or "General"
    if payload.situation is not None:
        story.situation = payload.situation.strip()
    if payload.task is not None:
        story.task = payload.task.strip()
    if payload.action is not None:
        story.action = payload.action.strip()
    if payload.result is not None:
        story.result = payload.result.strip()
    if payload.impact_metrics is not None:
        story.impact_metrics = payload.impact_metrics.strip() or None
    if payload.tags is not None:
        story.tags = _clean_tags(payload.tags)

    story.updated_at = datetime.now(timezone.utc)
    await story.save()
    return _serialize_story(story)


@router.delete("/{story_id}")
async def delete_story(
    story_id: str,
    current_user: User = Depends(get_current_user),
):
    story = await _get_owned_story(story_id, str(current_user.id))
    await story.delete()
    return {"status": "deleted", "id": story_id}
