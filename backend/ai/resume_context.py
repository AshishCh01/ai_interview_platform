"""Compact resume context extraction and resume-aware topic planning (no vector DB)."""

import json
import logging
import re
from typing import Any, Optional

from backend.ai.prompts import ROLE_PROFILES
from backend.ai.state import build_default_topics_plan
from backend.models.documents import CandidateMemory, ResumeAnalysis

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


def build_custom_skills_context(custom_skills: Optional[list[str]]) -> Optional[dict[str, Any]]:
    """Build a compact resume-like context solely from user-provided skill tags."""
    if not custom_skills:
        return None
    skills: list[str] = []
    seen: set[str] = set()
    for raw in custom_skills:
        name = _truncate(str(raw or ""), 40)
        key = name.lower()
        if name and key not in seen:
            seen.add(key)
            skills.append(name)
        if len(skills) >= MAX_SKILLS:
            break
    if not skills:
        return None
    return {
        "skills": skills,
        "projects": [],
        "project_names": [],
        "experience": [],
        "summary": "",
    }


async def load_user_resume_context(
    user_id: Optional[str],
    resume_id: Optional[str] = None,
    use_resume: bool = True,
) -> Optional[dict[str, Any]]:
    """Load the user's ResumeAnalysis (specific resume_id if given, else latest) as a compact summary."""
    if not user_id or not use_resume:
        return None
    try:
        if resume_id:
            analysis = (
                await ResumeAnalysis.find(
                    ResumeAnalysis.resume_id == str(resume_id),
                    ResumeAnalysis.user_id == str(user_id),
                )
                .sort(-ResumeAnalysis.created_at)
                .first_or_none()
            )
        else:
            analysis = (
                await ResumeAnalysis.find(ResumeAnalysis.user_id == str(user_id))
                .sort(-ResumeAnalysis.created_at)
                .first_or_none()
            )
        return extract_compact_resume_context(analysis)
    except Exception as exc:
        logger.warning("Could not load resume analysis for user %s (resume_id=%s): %s", user_id, resume_id, exc)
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


_JD_TECH_TERMS: tuple[str, ...] = (
    "python", "java", "javascript", "typescript", "go", "c++", "sql", "postgresql",
    "mysql", "mongodb", "redis", "kafka", "docker", "kubernetes", "aws", "azure",
    "gcp", "react", "next.js", "fastapi", "django", "flask", "node.js", "graphql",
    "rest api", "microservices", "distributed systems", "caching", "ci/cd",
    "pytorch", "tensorflow", "langchain", "system design",
)


def extract_jd_context(
    job_description: Optional[str],
    resume_context: Optional[dict[str, Any]] = None,
) -> Optional[dict[str, Any]]:
    """Extract compact requirements, overlap, and gaps from an optional target JD."""
    if not job_description:
        return None
    clean_jd = re.sub(r"\s+", " ", str(job_description)).strip()
    if not clean_jd:
        return None

    jd_lower = clean_jd.lower()
    jd_skills: list[str] = []
    for term in _JD_TECH_TERMS:
        pattern = r"(?<![a-z0-9])" + re.escape(term) + r"(?![a-z0-9])"
        if re.search(pattern, jd_lower):
            jd_skills.append(term)

    resume_skills_lower = {
        s.lower() for s in ((resume_context or {}).get("skills") or [])
    }
    resume_blob = " ".join([
        *resume_skills_lower,
        " ".join((resume_context or {}).get("projects") or []).lower(),
        " ".join((resume_context or {}).get("experience") or []).lower(),
    ])
    overlap = [t for t in jd_skills if t in resume_blob]
    gaps = [t for t in jd_skills if t not in resume_blob]

    return {
        "excerpt": _truncate(clean_jd, 500),
        "skills": jd_skills[:12],
        "overlap": overlap[:8],
        "gaps": gaps[:8],
    }


async def load_user_candidate_memory(
    user_id: Optional[str],
    round_type: Optional[str] = None,
) -> list[dict[str, Any]]:
    """Load persisted cross-session topic mastery ordered weakest-first."""
    if not user_id:
        return []
    try:
        if round_type:
            records = await CandidateMemory.find(
                CandidateMemory.user_id == str(user_id),
                CandidateMemory.round_type == str(round_type),
            ).sort(CandidateMemory.avg_score).to_list()
        else:
            records = await CandidateMemory.find(
                CandidateMemory.user_id == str(user_id),
            ).sort(CandidateMemory.avg_score).to_list()
        return [
            {
                "topic": str(r.topic),
                "round_type": str(r.round_type),
                "attempts": int(getattr(r, "attempts", 0) or 0),
                "avg_score": float(getattr(r, "avg_score", 0.0) or 0.0),
                "last_score": float(getattr(r, "last_score", 0.0) or 0.0),
                "recurring_weaknesses": list(getattr(r, "recurring_weaknesses", []) or [])[:4],
                "strong_areas": list(getattr(r, "strong_areas", []) or [])[:4],
            }
            for r in records
            if getattr(r, "topic", None)
        ]
    except Exception as exc:
        logger.warning("Could not load candidate memory for user %s: %s", user_id, exc)
        return []


def build_resume_aware_topics_plan(
    topic_pool: list[str],
    round_type: str,
    company: Optional[str] = None,
    role: Optional[str] = None,
    resume_context: Optional[dict[str, Any]] = None,
    max_questions: int = 5,
    job_description: Optional[str] = None,
    candidate_memory: Optional[list[dict[str, Any]]] = None,
) -> list[dict[str, Any]]:
    """Build a topic plan weighted by resume skills/projects, target JD, candidate memory, role, and company pool."""
    jd_ctx = extract_jd_context(job_description, resume_context=resume_context)
    weak_memories = [
        m for m in (candidate_memory or [])
        if isinstance(m, dict) and m.get("topic") and float(m.get("avg_score", 100.0)) < 65.0
    ]
    weak_memories.sort(key=lambda m: float(m.get("avg_score", 100.0)))

    if not resume_context and not jd_ctx and not weak_memories:
        return build_default_topics_plan(topic_pool, max_questions=max_questions)

    pool = list(topic_pool or ["general engineering"])
    res_ctx = resume_context or {}
    skills = [s.lower() for s in (res_ctx.get("skills") or [])]
    jd_skills = [s.lower() for s in (jd_ctx.get("skills") or [])] if jd_ctx else []
    project_names = list(res_ctx.get("project_names") or [])
    projects_blob = " ".join(res_ctx.get("projects") or []).lower()
    exp_blob = " ".join(res_ctx.get("experience") or []).lower()
    role_blob = (ROLE_PROFILES.get(role or "", role or "")).lower()
    jd_blob = (jd_ctx.get("excerpt") or "").lower() if jd_ctx else ""
    resume_text = " ".join([*skills, projects_blob, exp_blob])

    weak_map: dict[str, float] = {
        str(m["topic"]).strip().lower(): float(m.get("avg_score", 50.0))
        for m in weak_memories
    }

    # Score existing pool topics by overlap with resume skills + JD requirements + weak memory + role context
    scored: list[tuple[float, int, str]] = []
    expanded_hints: set[str] = set()
    for sk in [*skills, *jd_skills]:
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
        if jd_blob and any(tok in jd_blob for tok in re.findall(r"[a-z]{3,}", t_low)):
            weight += 1.0
        if t_low in weak_map:
            weight += 2.6 if weak_map[t_low] < 45.0 else 2.0
        # Keep deterministic tie-break via original index
        scored.append((round(weight, 2), -idx, topic))

    scored.sort(reverse=True)

    # Inject weak-memory topics, resume-anchored topics, and/or JD-aligned topics
    candidate_topics: list[tuple[str, float]] = []
    for mem in weak_memories[:3]:
        mem_topic = str(mem["topic"]).strip()
        boost = 2.9 if float(mem.get("avg_score", 50.0)) < 45.0 else 2.5
        candidate_topics.append((mem_topic, boost))

    if round_type == "resume_grill":
        for pname in project_names[:2]:
            candidate_topics.append((f"project architecture: {pname}", 3.0))
        if res_ctx.get("experience"):
            candidate_topics.append((f"experience deep-dive: {res_ctx['experience'][0][:60]}", 2.6))
        if res_ctx.get("skills"):
            top_skills = ", ".join(res_ctx["skills"][:4])
            candidate_topics.append((f"applied skills: {top_skills}", 2.3))
    elif round_type in ("technical", "system_design", "dsa"):
        if project_names:
            candidate_topics.append((f"project architecture: {project_names[0]}", 2.5))
        elif res_ctx.get("skills"):
            top_skills = ", ".join(res_ctx["skills"][:3])
            candidate_topics.append((f"applied skills: {top_skills}", 2.0))
    elif round_type in ("behavioral", "hr") and (project_names or res_ctx.get("experience")):
        anchor = project_names[0] if project_names else "past experience"
        candidate_topics.append((f"experience deep-dive: {anchor}", 2.0))

    if jd_ctx:
        if jd_ctx["gaps"]:
            candidate_topics.append((f"JD requirements & gap probe: {', '.join(jd_ctx['gaps'][:3])}", 2.4))
        elif jd_ctx["skills"]:
            candidate_topics.append((f"target JD alignment: {', '.join(jd_ctx['skills'][:3])}", 2.1))

    for weight, _, topic in scored:
        candidate_topics.append((topic, weight))

    # Deduplicate by normalized topic while preserving highest-priority ordering
    deduped: list[tuple[str, float]] = []
    seen_topics: set[str] = set()
    for topic, weight in candidate_topics:
        key = topic.strip().lower()
        if key and key not in seen_topics:
            seen_topics.add(key)
            deduped.append((topic, weight))

    max_q = max(1, max_questions)
    desired_topics = 1 if max_q == 1 else min(len(deduped), max(2, (max_q + 1) // 2))
    selected = deduped[:desired_topics]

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
