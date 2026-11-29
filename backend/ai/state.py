"""State schema and state initialization/serialization helpers for the LangGraph interview agent."""

import copy
import time
from typing import Any, Optional, TypedDict

DIFFICULTY_LEVELS: tuple[str, ...] = ("easy", "medium", "hard")
EXPERIENCE_LEVELS: tuple[str, ...] = ("student_intern", "fresher", "mid", "senior")
VALID_COMMANDS: tuple[str, ...] = ("answer", "hint", "skip_topic", "pause")

_EXPERIENCE_ALIASES: dict[str, str] = {
    "student_intern": "student_intern",
    "student": "student_intern",
    "intern": "student_intern",
    "fresher": "fresher",
    "new_grad": "fresher",
    "mid": "mid",
    "mid_level": "mid",
    "senior": "senior",
}

_DIFFICULTY_ALIASES: dict[str, str] = {
    "easy": "easy",
    "beginner": "easy",
    "beginner-intermediate": "easy",
    "intermediate": "medium",
    "medium": "medium",
    "intermediate-hard": "hard",
    "hard": "hard",
    "very hard": "hard",
    "advanced": "hard",
}


def normalize_experience_level(value: Optional[str]) -> str:
    """Normalize experience level into ('student_intern', 'fresher', 'mid', 'senior')."""
    if value:
        key = value.strip().lower().replace("-", "_").replace(" ", "_")
        if key in _EXPERIENCE_ALIASES:
            return _EXPERIENCE_ALIASES[key]
    return "fresher"


def normalize_difficulty(
    value: Optional[str],
    fallback: Optional[str] = None,
    experience_level: Optional[str] = None,
) -> str:
    """Normalize UI/company difficulty labels into ('easy', 'medium', 'hard')."""
    for candidate in (value, fallback):
        if candidate:
            key = candidate.strip().lower()
            if key in _DIFFICULTY_ALIASES:
                return _DIFFICULTY_ALIASES[key]
    if normalize_experience_level(experience_level) == "student_intern" and experience_level is not None:
        return "easy"
    return "medium"


def step_difficulty(current: str, delta: int) -> str:
    """Move difficulty up (+1) or down (-1), clamped within DIFFICULTY_LEVELS."""
    norm = normalize_difficulty(current)
    idx = DIFFICULTY_LEVELS.index(norm)
    new_idx = max(0, min(len(DIFFICULTY_LEVELS) - 1, idx + delta))
    return DIFFICULTY_LEVELS[new_idx]


class InterviewState(TypedDict, total=False):
    """Serializable state persisted across turns for the LangGraph interview agent."""

    session_id: str
    round_type: str
    target_company: Optional[str]
    target_role: Optional[str]

    topic: str
    difficulty: str
    difficulty_history: list[str]

    good_streak: int
    weak_streak: int

    topics_plan: list[dict[str, Any]]
    topic_index: int
    asked_per_topic: dict[str, int]

    question_num: int
    max_questions: int
    mode: str
    duration_mins: Optional[int]
    deadline_ts: Optional[float]

    history: list[dict[str, str]]
    current_question: str
    last_answer: str
    last_score: Optional[int]
    last_evaluation: Optional[dict[str, Any]]
    critic_type: Optional[str]
    critic_details: Optional[dict[str, Any]]
    design_pillars_covered: list[str]
    probe_hint: Optional[str]
    memory_weak_topics: list[str]

    action: str
    action_reason: str
    action_history: list[str]
    next_question: str
    question_source: str

    resume_context: Optional[dict[str, Any]]
    job_description: Optional[str]
    story_context: Optional[list[dict[str, Any]]]
    code_snapshot: Optional[str]
    code_language: Optional[str]
    diagram_snapshot: Optional[dict[str, Any]]
    experience_level: str
    command: str
    last_hint: Optional[str]
    hints_used: int
    paused: bool
    force_end: bool
    should_end: bool
    transport: str
    metrics: dict[str, Any]


def build_default_topics_plan(
    topic_pool: list[str],
    max_questions: int = 5,
    questions_per_topic: int = 2,
) -> list[dict[str, Any]]:
    """Build a balanced topic plan covering the requested question budget."""
    pool = topic_pool or ["general engineering"]
    plan: list[dict[str, Any]] = []
    remaining = max(1, max_questions)
    idx = 0
    while remaining > 0 and idx < len(pool):
        allocation = min(questions_per_topic, remaining)
        plan.append(
            {
                "topic": pool[idx],
                "target_questions": allocation,
                "weight": 1.0,
            }
        )
        remaining -= allocation
        idx += 1

    # If max_questions exceeds 2 * len(pool), top up existing entries evenly
    i = 0
    while remaining > 0 and plan:
        plan[i % len(plan)]["target_questions"] += 1
        remaining -= 1
        i += 1
    return plan


def sanitize_job_description(text: Optional[str], max_chars: int = 4000) -> Optional[str]:
    """Normalize and cap user-pasted target job description text."""
    if not text:
        return None
    cleaned = " ".join(str(text).split()).strip()
    if not cleaned:
        return None
    return cleaned[:max_chars]


def create_initial_state(
    session_id: str,
    round_type: str,
    topic_pool: list[str],
    target_company: Optional[str] = None,
    target_role: Optional[str] = None,
    difficulty: Optional[str] = None,
    company_difficulty: Optional[str] = None,
    max_questions: int = 5,
    mode: str = "questions",
    duration_mins: Optional[int] = None,
    deadline_ts: Optional[float] = None,
    experience_level: Optional[str] = None,
    resume_context: Optional[dict[str, Any]] = None,
    job_description: Optional[str] = None,
    story_context: Optional[list[dict[str, Any]]] = None,
    topics_plan: Optional[list[dict[str, Any]]] = None,
    transport: str = "rest",
    memory_weak_topics: Optional[list[str]] = None,
) -> InterviewState:
    """Create the initial InterviewState for a new interview session."""
    norm_exp = normalize_experience_level(experience_level)
    norm_diff = normalize_difficulty(
        difficulty,
        fallback=company_difficulty,
        experience_level=norm_exp if experience_level is not None else None,
    )
    norm_mode = "timed" if mode == "timed" else "questions"
    eff_duration = duration_mins if norm_mode == "timed" else None
    eff_deadline = deadline_ts
    if norm_mode == "timed" and eff_deadline is None:
        eff_duration = eff_duration or 30
        eff_deadline = time.time() + eff_duration * 60

    plan = topics_plan or build_default_topics_plan(topic_pool, max_questions=max_questions)
    first_topic = plan[0]["topic"] if plan else "general engineering"

    return InterviewState(
        session_id=session_id,
        round_type=round_type,
        target_company=target_company,
        target_role=target_role,
        topic=first_topic,
        difficulty=norm_diff,
        difficulty_history=[norm_diff],
        good_streak=0,
        weak_streak=0,
        topics_plan=plan,
        topic_index=0,
        asked_per_topic={},
        question_num=1,
        max_questions=max(1, max_questions),
        mode=norm_mode,
        duration_mins=eff_duration,
        deadline_ts=eff_deadline,
        history=[],
        current_question="",
        last_answer="",
        last_score=None,
        last_evaluation=None,
        critic_type=None,
        critic_details=None,
        design_pillars_covered=[],
        probe_hint=None,
        memory_weak_topics=list(memory_weak_topics or []),
        action="start",
        action_reason="Opening question",
        action_history=["start"],
        next_question="",
        question_source="fallback",
        resume_context=resume_context,
        job_description=sanitize_job_description(job_description),
        story_context=story_context,
        code_snapshot=None,
        code_language=None,
        diagram_snapshot=None,
        experience_level=norm_exp,
        command="answer",
        last_hint=None,
        hints_used=0,
        paused=False,
        force_end=False,
        should_end=False,
        transport=transport,
        metrics={},
    )


def serialize_state(state: InterviewState) -> dict[str, Any]:
    """Return a JSON-safe deep copy of InterviewState for MongoDB persistence."""
    return copy.deepcopy(dict(state))


def deserialize_state(raw: Optional[dict[str, Any]]) -> InterviewState:
    """Restore an InterviewState from persisted JSON/dict data with safe defaults."""
    data = copy.deepcopy(raw or {})
    data.setdefault("round_type", "technical")
    data["experience_level"] = normalize_experience_level(data.get("experience_level"))
    data["difficulty"] = normalize_difficulty(data.get("difficulty"))
    data.setdefault("difficulty_history", [data["difficulty"]])
    data.setdefault("good_streak", 0)
    data.setdefault("weak_streak", 0)
    data.setdefault("topics_plan", [{"topic": data.get("topic", "general engineering"), "target_questions": 2, "weight": 1.0}])
    data.setdefault("topic_index", 0)
    data.setdefault("asked_per_topic", {})
    data.setdefault("question_num", 1)
    data.setdefault("max_questions", 5)
    data.setdefault("mode", "questions")
    data.setdefault("duration_mins", None)
    data.setdefault("deadline_ts", None)
    data.setdefault("history", [])
    data.setdefault("action", "start")
    data.setdefault("action_reason", "")
    data.setdefault("action_history", [data["action"]])
    data.setdefault("job_description", None)
    data.setdefault("story_context", None)
    data.setdefault("code_snapshot", None)
    data.setdefault("code_language", None)
    data.setdefault("diagram_snapshot", None)
    data.setdefault("critic_type", None)
    data.setdefault("critic_details", None)
    data.setdefault("design_pillars_covered", [])
    data.setdefault("probe_hint", None)
    data.setdefault("memory_weak_topics", [])
    data.setdefault("command", "answer")
    data.setdefault("last_hint", None)
    data.setdefault("hints_used", 0)
    data.setdefault("paused", False)
    data.setdefault("force_end", False)
    data.setdefault("should_end", False)
    data.setdefault("metrics", {})
    return InterviewState(**data)
