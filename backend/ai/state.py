"""State schema and state initialization helpers for the LangGraph interview agent."""

from typing import Any, Optional, TypedDict

DIFFICULTY_LEVELS: tuple[str, ...] = ("easy", "medium", "hard")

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


def normalize_difficulty(
    value: Optional[str],
    fallback: Optional[str] = None,
) -> str:
    """Normalize UI/company difficulty labels into ('easy', 'medium', 'hard')."""
    for candidate in (value, fallback):
        if candidate:
            key = candidate.strip().lower()
            if key in _DIFFICULTY_ALIASES:
                return _DIFFICULTY_ALIASES[key]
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

    history: list[dict[str, str]]
    current_question: str
    last_answer: str
    last_score: Optional[int]
    last_evaluation: Optional[dict[str, Any]]

    action: str
    action_reason: str
    next_question: str
    question_source: str

    resume_context: Optional[dict[str, Any]]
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


def create_initial_state(
    session_id: str,
    round_type: str,
    topic_pool: list[str],
    target_company: Optional[str] = None,
    target_role: Optional[str] = None,
    difficulty: Optional[str] = None,
    company_difficulty: Optional[str] = None,
    max_questions: int = 5,
    resume_context: Optional[dict[str, Any]] = None,
    topics_plan: Optional[list[dict[str, Any]]] = None,
    transport: str = "rest",
) -> InterviewState:
    """Create the initial InterviewState for a new interview session."""
    norm_diff = normalize_difficulty(difficulty, fallback=company_difficulty)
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
        history=[],
        current_question="",
        last_answer="",
        last_score=None,
        last_evaluation=None,
        action="start",
        action_reason="Opening question",
        next_question="",
        question_source="fallback",
        resume_context=resume_context,
        should_end=False,
        transport=transport,
        metrics={},
    )
