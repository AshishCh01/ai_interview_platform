"""20-case Golden Rubric Evaluation Suite for round-specialized offline critics (Section 3.4)."""

import asyncio
from dataclasses import dataclass
from typing import Any, Optional

import pytest

from backend.ai.critics import evaluate_with_critic
from backend.core import gemini_service


@dataclass(frozen=True)
class GoldenCase:
    case_id: str
    round_type: str
    tier: str  # "weak" | "borderline" | "strong"
    question: str
    answer: str
    code_snapshot: Optional[str] = None
    diagram_snapshot: Optional[dict[str, Any]] = None
    expected_missing_star: tuple[str, ...] = ()
    expected_pillars_min: int = 0
    expected_time_bigo: Optional[bool] = None
    expected_space_bigo: Optional[bool] = None


GOLDEN_CASES: tuple[GoldenCase, ...] = (
    # ── Behavioral (4 cases) ──────────────────────────────────────────────────
    GoldenCase(
        case_id="beh-weak-1",
        round_type="behavioral",
        tier="weak",
        question="Tell me about a time you resolved a production outage.",
        answer="We had an issue and fixed it together.",
        expected_missing_star=("Situation", "Task", "Action", "Result"),
    ),
    GoldenCase(
        case_id="beh-weak-2",
        round_type="behavioral",
        tier="weak",
        question="Describe a conflict with a teammate.",
        answer="We always try to talk nicely and agree.",
        expected_missing_star=("Situation", "Task", "Action", "Result"),
    ),
    GoldenCase(
        case_id="beh-borderline-1",
        round_type="behavioral",
        tier="borderline",
        question="Tell me about a time you improved a slow service.",
        answer=(
            "During our Q3 capstone project our API had high latency during traffic spikes. "
            "My responsibility was to investigate the database queries. "
            "I profiled the endpoints and added a composite index on the orders table."
        ),
        expected_missing_star=("Result",),
    ),
    GoldenCase(
        case_id="beh-strong-1",
        round_type="behavioral",
        tier="strong",
        question="Tell me about a time you owned a critical migration.",
        answer=(
            "Situation: During peak holiday traffic in our legacy billing service, cron queues backed up daily. "
            "Task: My responsibility was to migrate processing to RabbitMQ workers without dropping any invoices. "
            "Action: I designed idempotency keys, shadow-published events, profiled consumer lag, and rolled out canary workers. "
            "Result: I cut queue backlog to zero, reduced p95 latency by 64% from 420ms to 150ms, and hit 99.98% SLA."
        ),
        expected_missing_star=(),
    ),
    # ── HR (4 cases) ──────────────────────────────────────────────────────────
    GoldenCase(
        case_id="hr-weak-1",
        round_type="hr",
        tier="weak",
        question="Tell me about a time you received critical feedback.",
        answer="I just listened and said okay.",
        expected_missing_star=("Situation", "Task", "Action", "Result"),
    ),
    GoldenCase(
        case_id="hr-weak-2",
        round_type="hr",
        tier="weak",
        question="How do you handle tight deadlines?",
        answer="Work harder and finish everything.",
        expected_missing_star=("Situation", "Task", "Action", "Result"),
    ),
    GoldenCase(
        case_id="hr-borderline-1",
        round_type="hr",
        tier="borderline",
        question="Describe a time you had to learn a new stack quickly.",
        answer=(
            "During my internship project our team needed to switch to GraphQL in two weeks. "
            "My task was to build the client query layer. "
            "I read the schema docs, wrote typed hooks, and coordinated with the backend owner."
        ),
        expected_missing_star=("Result",),
    ),
    GoldenCase(
        case_id="hr-strong-1",
        round_type="hr",
        tier="strong",
        question="Tell me about a failure and what you learned.",
        answer=(
            "Situation: While shipping an auth refactor at my internship, I missed an edge case in token rotation. "
            "Task: My goal was to restore login stability and prevent future regressions. "
            "Action: I rolled back the release in 5 minutes, wrote integration tests for clock skew, and documented a rollout checklist. "
            "Result: Zero repeat incidents across 12 subsequent releases and 40% faster QA sign-off."
        ),
        expected_missing_star=(),
    ),
    # ── System Design (4 cases) ───────────────────────────────────────────────
    GoldenCase(
        case_id="sd-weak-1",
        round_type="system_design",
        tier="weak",
        question="Design a distributed rate limiter.",
        answer="Put a load balancer in front of a server and store counts in a database.",
        expected_pillars_min=0,
    ),
    GoldenCase(
        case_id="sd-weak-2",
        round_type="system_design",
        tier="weak",
        question="Design a URL shortener.",
        answer="Generate a random string and save it in SQL.",
        expected_pillars_min=0,
    ),
    GoldenCase(
        case_id="sd-borderline-1",
        round_type="system_design",
        tier="borderline",
        question="Design a real-time notification service.",
        answer=(
            "Expose a REST POST endpoint behind an API gateway to accept notification payloads. "
            "Persist user preferences in PostgreSQL partitioned by user_id and push events into Kafka workers."
        ),
        expected_pillars_min=2,
    ),
    GoldenCase(
        case_id="sd-strong-1",
        round_type="system_design",
        tier="strong",
        question="Design a distributed URL shortener at 100M daily redirects.",
        answer=(
            "NFRs: Target 10k read QPS, <20ms p99 latency, and high availability for 100M daily redirects. "
            "API: Expose REST POST /shorten and GET /{code} through an API gateway with rate limiting. "
            "Data model: Shard DynamoDB/PostgreSQL by short_code with consistent hashing and read replicas. "
            "Caching: Use Redis cache-aside with LRU eviction and TTL to absorb hot keys versus hitting DB directly because reads dominate 100:1. "
            "Failure modes: Add circuit breakers, retry with backoff, health checks, and Prometheus latency/error alerts to avoid SPOF."
        ),
        diagram_snapshot={
            "nodes": [
                {"id": "n1", "type": "gateway", "label": "API Gateway"},
                {"id": "n2", "type": "cache", "label": "Redis Cache"},
                {"id": "n3", "type": "db", "label": "Sharded DB"},
            ],
            "edges": [{"from": "n1", "to": "n2", "label": "lookup"}],
        },
        expected_pillars_min=4,
    ),
    # ── DSA (4 cases) ─────────────────────────────────────────────────────────
    GoldenCase(
        case_id="dsa-weak-1",
        round_type="dsa",
        tier="weak",
        question="Find two numbers in an array summing to target.",
        answer="Use nested loops to check pairs.",
        expected_time_bigo=False,
        expected_space_bigo=False,
    ),
    GoldenCase(
        case_id="dsa-weak-2",
        round_type="dsa",
        tier="weak",
        question="Detect a cycle in a directed graph.",
        answer="Run a search on the nodes.",
        expected_time_bigo=False,
        expected_space_bigo=False,
    ),
    GoldenCase(
        case_id="dsa-borderline-1",
        round_type="dsa",
        tier="borderline",
        question="Design an LRU Cache.",
        answer=(
            "Combine a hash map with a doubly linked list so get and put run in O(1) time complexity. "
            "Move accessed nodes to the head and evict the tail when capacity is exceeded."
        ),
        expected_time_bigo=True,
        expected_space_bigo=False,
    ),
    GoldenCase(
        case_id="dsa-strong-1",
        round_type="dsa",
        tier="strong",
        question="Detect cycles and traverse a directed graph.",
        answer=(
            "Use DFS with a three-color visited state (unvisited, visiting, visited) rather than BFS alone because back-edges identify cycles cleanly. "
            "Time complexity is O(V + E) and auxiliary space complexity is O(V) for the recursion stack and visited set. "
            "Edge cases: handle empty graph, disconnected components, self-loops, and duplicate edges."
        ),
        code_snapshot="def has_cycle(n, adj):\n    if not adj:\n        return False\n    state = [0] * n\n",
        expected_time_bigo=True,
        expected_space_bigo=True,
    ),
    # ── Technical (4 cases) ───────────────────────────────────────────────────
    GoldenCase(
        case_id="tech-weak-1",
        round_type="technical",
        tier="weak",
        question="How does database indexing help queries?",
        answer="It makes SQL queries faster.",
        expected_time_bigo=False,
        expected_space_bigo=False,
    ),
    GoldenCase(
        case_id="tech-weak-2",
        round_type="technical",
        tier="weak",
        question="Compare stack and queue.",
        answer="Stack is LIFO and queue is FIFO.",
        expected_time_bigo=False,
        expected_space_bigo=False,
    ),
    GoldenCase(
        case_id="tech-borderline-1",
        round_type="technical",
        tier="borderline",
        question="Explain binary search and its trade-offs.",
        answer=(
            "Binary search halves a sorted array each step so lookup runs in O(log n) time complexity. "
            "Compared to linear scan, it requires sorted order and random access."
        ),
        expected_time_bigo=True,
        expected_space_bigo=False,
    ),
    GoldenCase(
        case_id="tech-strong-1",
        round_type="technical",
        tier="strong",
        question="Explain B-Tree indexing and query optimization trade-offs.",
        answer=(
            "A B-Tree index keeps keys sorted for O(log n) lookup time complexity and O(n) storage space complexity versus full-table O(n) scans. "
            "Trade-off: writes pay extra index maintenance and lock overhead, so avoid indexing low-cardinality columns. "
            "Edge cases: watch for null values, leading-wildcard LIKE queries bypassing the index, and composite key column order."
        ),
        expected_time_bigo=True,
        expected_space_bigo=True,
    ),
)


def test_golden_dataset_has_20_cases_covering_all_rounds():
    assert len(GOLDEN_CASES) == 20
    rounds = {c.round_type for c in GOLDEN_CASES}
    assert {"behavioral", "hr", "system_design", "dsa", "technical"} <= rounds


@pytest.mark.parametrize("case", GOLDEN_CASES, ids=[c.case_id for c in GOLDEN_CASES])
def test_golden_eval_rubric_calibration(monkeypatch, case: GoldenCase):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    res = asyncio.run(
        evaluate_with_critic(
            round_type=case.round_type,
            question=case.question,
            answer=case.answer,
            code_snapshot=case.code_snapshot,
            diagram_snapshot=case.diagram_snapshot,
        )
    )
    score = res["evaluation"]["score"]
    details = res["critic_details"]

    if case.tier == "weak":
        assert score < 45, f"{case.case_id} weak score too high: {score}"
    elif case.tier == "borderline":
        assert 45 <= score < 70, f"{case.case_id} borderline score out of band: {score}"
    elif case.tier == "strong":
        assert score >= 70, f"{case.case_id} strong score too low: {score}"

    if case.round_type in ("behavioral", "hr"):
        for part in case.expected_missing_star:
            assert part in details["missing_star_parts"], f"{case.case_id} missed STAR {part}: {details}"
        if not case.expected_missing_star:
            assert details["missing_star_parts"] == []
            assert details["ownership_signal"] == "individual"

    if case.round_type == "system_design":
        assert len(details["pillars_covered"]) >= case.expected_pillars_min
        if case.tier == "strong":
            assert len(details["uncovered_pillars"]) <= 1

    if case.round_type in ("dsa", "technical"):
        if case.expected_time_bigo is not None:
            assert details["time_complexity_stated"] is case.expected_time_bigo
        if case.expected_space_bigo is not None:
            assert details["space_complexity_stated"] is case.expected_space_bigo


def test_golden_score_monotonicity_across_all_rounds(monkeypatch):
    monkeypatch.setattr(gemini_service, "HAS_GEMINI", False)

    async def _run():
        by_round: dict[str, dict[str, list[int]]] = {}
        for case in GOLDEN_CASES:
            res = await evaluate_with_critic(
                round_type=case.round_type,
                question=case.question,
                answer=case.answer,
                code_snapshot=case.code_snapshot,
                diagram_snapshot=case.diagram_snapshot,
            )
            by_round.setdefault(case.round_type, {}).setdefault(case.tier, []).append(
                res["evaluation"]["score"]
            )

        for rt, tiers in by_round.items():
            weak_max = max(tiers["weak"])
            border_val = tiers["borderline"][0]
            strong_val = tiers["strong"][0]
            assert weak_max < border_val < strong_val, (
                f"Monotonicity violated for {rt}: weak={tiers['weak']}, borderline={tiers['borderline']}, strong={tiers['strong']}"
            )

    asyncio.run(_run())
