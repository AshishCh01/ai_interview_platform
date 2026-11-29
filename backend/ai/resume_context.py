"""Compact resume context extraction and resume-aware topic planning (no vector DB)."""

import json
import logging
import re
from typing import Any, Optional

from backend.ai.prompts import ROLE_PROFILES
from backend.ai.state import build_default_topics_plan
from backend.models.documents import ResumeAnalysis

logger = logging.getLogger(__name__)

MAX_SKILLS = 12
MAX_PROJECTS = 4
MAX_EXPERIENCE = 3
MAX_SUMMARY_CHARS = 240
MAX_ITEM_CHARS = 120


def _parse_json_list(val: Any) -> list[Any]:
    if val is None:
        return []
    if isinstance(val, list):
        return val
    if isinstance(val, str):
        stripped = val.strip()
        if not stripped:
            return []
        try:
            parsed = json.loads(stripped)
            return parsed if isinstance(parsed, list) else []
        except (json.JSONDecodeError, TypeError):
            return [s.strip() for s in stripped.split(",") if s.strip()]
    return []


def _truncate(text: str, limit: int) -> str:
    clean = re.sub(r"\s+", " ", str(text or "")).strip()
    if len(clean) <= limit:
        return clean
    return clean[: limit - 1].rstrip() + "…"


def extract_compact_resume_context(
    analysis: Optional[ResumeAnalysis | dict[str, Any]],
) -> Optional[dict[str, Any]]:
    """Convert a ResumeAnalysis document or dict into a compact, prompt-safe summary."""
    if analysis is None:
        return None

    def _get(field: str) -> Any:
        if isinstance(analysis, dict):
            return analysis.get(field)
        return getattr(analysis, field, None)

    raw_skills = _parse_json_list(_get("skills"))
    raw_techs = _parse_json_list(_get("technologies"))
    raw_projects = _parse_json_list(_get("projects"))
    raw_experience = _parse_json_list(_get("experience"))
    raw_summary = _get("summary_text") or _get("summary") or ""

    skills: list[str] = []
    seen_skills: set[str] = set()
    for item in [*raw_skills, *raw_techs]:
        name = item.get("name", "") if isinstance(item, dict) else str(item)
        name = _truncate(name, 40)
        key = name.lower()
        if name and key not in seen_skills:
            seen_skills.add(key)
            skills.append(name)
        if len(skills) >= MAX_SKILLS:
            break

    projects: list[str] = []
    project_names: list[str] = []
    for proj in raw_projects:
        if isinstance(proj, dict):
            name = _truncate(proj.get("name", ""), 50)
            desc = _truncate(proj.get("description", ""), 70)
            entry = f"{name}: {desc}" if name and desc else (name or desc)
        else:
            name = _truncate(str(proj), 50)
            entry = _truncate(str(proj), MAX_ITEM_CHARS)
        if entry:
            projects.append(_truncate(entry, MAX_ITEM_CHARS))
            if name:
                project_names.append(name)
        if len(projects) >= MAX_PROJECTS:
            break

    experience: list[str] = []
    for exp in raw_experience:
        if isinstance(exp, dict):
            title = _truncate(exp.get("title", ""), 60)
            details = exp.get("details") or []
            first_detail = _truncate(details[0], 60) if isinstance(details, list) and details else ""
            entry = f"{title} — {first_detail}" if title and first_detail else (title or first_detail)
        else:
            entry = _truncate(str(exp), MAX_ITEM_CHARS)
        if entry:
            experience.append(_truncate(entry, MAX_ITEM_CHARS))
        if len(experience) >= MAX_EXPERIENCE:
            break

    summary = _truncate(raw_summary, MAX_SUMMARY_CHARS) if raw_summary else ""

    if not (skills or projects or experience or summary):
        return None

    return {
        "skills": skills,
        "projects": projects,
        "project_names": project_names,
        "experience": experience,
        "summary": summary,
    }


async def load_user_resume_context(user_id: Optional[str]) -> Optional[dict[str, Any]]:
    """Load the user's latest ResumeAnalysis from MongoDB as a compact summary."""
    if not user_id:
        return None
    try:
        analysis = (
            await ResumeAnalysis.find(ResumeAnalysis.user_id == str(user_id))
            .sort(-ResumeAnalysis.created_at)
            .first_or_none()
        )
        return extract_compact_resume_context(analysis)
    except Exception as exc:
        logger.warning("Could not load resume analysis for user %s: %s", user_id, exc)
        return None


# Keyword hints bridging resume skills to standard interview topic names
_SKILL_TO_TOPIC_HINTS: dict[str, list[str]] = {
    "sql": ["sql", "dbms", "database", "indexing", "normalization"],
    "postgresql": ["sql", "database", "indexing"],
    "mysql": ["sql", "database", "indexing"],
    "mongodb": ["database", "dynamodb", "data consistency"],
    "redis": ["cache", "caching", "rate limiting"],
    "docker": ["deployment", "ecs", "devops", "microservices"],
    "kubernetes": ["deployment", "ecs", "microservices", "resilience", "scalability"],
    "aws": ["lambda", "sqs", "dynamodb", "s3", "ecs", "cloud"],
    "azure": ["azure", "api gateway", "devops"],
    "react": ["react", "accessibility", "frontend", "graphql"],
    "graphql": ["graphql", "api"],
    "kafka": ["kafka", "event sourcing", "real-time"],
    "pytorch": ["pytorch", "ml"],
    "fastapi": ["rest api", "api", "oauth2"],
    "django": ["rest api", "sql", "api"],
    "python": ["algorithms", "sorting", "api", "python"],
    "java": ["oop", "solid", "microservices"],
}


def build_resume_aware_topics_plan(
    topic_pool: list[str],
    round_type: str,
    company: Optional[str] = None,
    role: Optional[str] = None,
    resume_context: Optional[dict[str, Any]] = None,
    max_questions: int = 5,
) -> list[dict[str, Any]]:
    """Build a topic plan weighted by resume skills/projects, role, and company pool."""
    if not resume_context:
        return build_default_topics_plan(topic_pool, max_questions=max_questions)

    pool = list(topic_pool or ["general engineering"])
    skills = [s.lower() for s in (resume_context.get("skills") or [])]
    project_names = list(resume_context.get("project_names") or [])
    projects_blob = " ".join(resume_context.get("projects") or []).lower()
    exp_blob = " ".join(resume_context.get("experience") or []).lower()
    role_blob = (ROLE_PROFILES.get(role or "", role or "")).lower()
    resume_text = " ".join([*skills, projects_blob, exp_blob])

    # Score existing pool topics by overlap with resume skills + role context
    scored: list[tuple[float, int, str]] = []
    expanded_hints: set[str] = set()
    for sk in skills:
        expanded_hints.add(sk)
        for token in re.findall(r"[a-z0-9\+\.#]+", sk):
            expanded_hints.add(token)
        for hint in _SKILL_TO_TOPIC_HINTS.get(sk, []):
            expanded_hints.add(hint)

    for idx, topic in enumerate(pool):
        t_low = topic.lower()
        weight = 1.0
        for hint in expanded_hints:
            if len(hint) >= 2 and hint in t_low:
                weight += 1.5
        if any(tok in role_blob for tok in re.findall(r"[a-z]{3,}", t_low)):
            weight += 0.5
        if any(tok in resume_text for tok in re.findall(r"[a-z]{3,}", t_low)):
            weight += 0.5
        # Keep deterministic tie-break via original index
        scored.append((round(weight, 2), -idx, topic))

    scored.sort(reverse=True)

    # Inject a resume-anchored topic when available so the interview probes real work
    candidate_topics: list[tuple[str, float]] = []
    if round_type in ("technical", "system_design", "dsa"):
        if project_names:
            candidate_topics.append((f"project architecture: {project_names[0]}", 2.5))
        elif resume_context.get("skills"):
            top_skills = ", ".join(resume_context["skills"][:3])
            candidate_topics.append((f"applied skills: {top_skills}", 2.0))
    elif round_type in ("behavioral", "hr") and (project_names or resume_context.get("experience")):
        anchor = project_names[0] if project_names else "past experience"
        candidate_topics.append((f"experience deep-dive: {anchor}", 2.0))

    for weight, _, topic in scored:
        candidate_topics.append((topic, weight))

    # Deduplicate and cap number of topics so each gets 1-2 questions cleanly
    max_q = max(1, max_questions)
    desired_topics = 1 if max_q == 1 else min(len(candidate_topics), max(2, (max_q + 1) // 2))
    selected = candidate_topics[:desired_topics]

    # Allocate question budget across selected topics
    plan = [
        {"topic": topic, "target_questions": 1, "weight": weight}
        for topic, weight in selected
    ]
    remaining = max_q - len(plan)
    i = 0
    while remaining > 0 and plan:
        plan[i % len(plan)]["target_questions"] += 1
        remaining -= 1
        i += 1

    return plan
