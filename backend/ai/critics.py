"""Round-specialized LangGraph critic sub-evaluators with Pydantic schemas and deterministic fallbacks."""

import json
import logging
import re
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field

from backend.ai.prompts import build_scoring_prompt
from backend.core import gemini_service

logger = logging.getLogger(__name__)

SYSTEM_DESIGN_PILLARS: tuple[str, ...] = (
    "nfrs_scale",
    "api_contract",
    "data_model_sharding",
    "caching_async",
    "failure_modes_observability",
)

PILLAR_LABELS: dict[str, str] = {
    "nfrs_scale": "NFRs & Scale",
    "api_contract": "API & Contract",
    "data_model_sharding": "Data Model & Sharding",
    "caching_async": "Caching & Async",
    "failure_modes_observability": "Failure Modes & Observability",
}


class BehavioralStarOutput(BaseModel):
    """Structured STAR rubric output for behavioral and HR rounds."""

    score: int = Field(ge=0, le=100)
    situation: int = Field(default=0, ge=0, le=25)
    task: int = Field(default=0, ge=0, le=25)
    action: int = Field(default=0, ge=0, le=25)
    result: int = Field(default=0, ge=0, le=25)
    ownership_signal: Literal["individual", "team", "unclear"] = "unclear"
    missing_star_parts: list[str] = Field(default_factory=list)
    feedback: str = ""
    strengths: list[str] = Field(default_factory=list)
    improvements: list[str] = Field(default_factory=list)
    company_fit: str = ""


class SystemDesignCriticOutput(BaseModel):
    """Structured architectural pillar checklist output for system design rounds."""

    score: int = Field(ge=0, le=100)
    pillars_covered: list[str] = Field(default_factory=list)
    uncovered_pillars: list[str] = Field(default_factory=list)
    next_pillar_focus: Optional[str] = None
    feedback: str = ""
    strengths: list[str] = Field(default_factory=list)
    improvements: list[str] = Field(default_factory=list)
    company_fit: str = ""


class DSATechnicalCriticOutput(BaseModel):
    """Structured Big-O complexity and edge-case critic output for DSA/Technical/Resume Grill."""

    score: int = Field(ge=0, le=100)
    time_complexity_stated: bool = False
    space_complexity_stated: bool = False
    edge_cases_covered: list[str] = Field(default_factory=list)
    missing_edge_cases: list[str] = Field(default_factory=list)
    counterexample_probe: Optional[str] = None
    feedback: str = ""
    strengths: list[str] = Field(default_factory=list)
    improvements: list[str] = Field(default_factory=list)
    company_fit: str = ""


def route_critic_type(round_type: str) -> str:
    """Map an interview round_type to its specialized critic node."""
    rt = (round_type or "technical").strip().lower()
    if rt in ("behavioral", "hr"):
        return "behavioral_critic"
    if rt == "system_design":
        return "system_design_critic"
    return "dsa_technical_critic"


def _try_repair_json(raw: Any) -> tuple[Optional[dict[str, Any]], bool]:
    """Attempt lightweight repair when Gemini returns a string or fenced JSON."""
    if isinstance(raw, dict):
        return raw, False
    if not isinstance(raw, str):
        return None, False
    text = raw.strip()
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()
    start = text.find("{")
    end = text.rfind("}")
    if start != -1 and end > start:
        candidate = re.sub(r",\s*([}\]])", r"\1", text[start : end + 1])
        try:
            parsed = json.loads(candidate)
            if isinstance(parsed, dict):
                return parsed, True
        except json.JSONDecodeError:
            pass
    return None, False


# ─── Behavioral STAR Critic Fallback ──────────────────────────────────────────

_SITUATION_CUES = (
    "situation", "when ", "during", "while ", "project", "sprint", "incident", "outage",
    "deadline", "conflict", "disagreed", "legacy", "quarter", "capstone", "internship",
    "production", "traffic", "customer", "bottleneck", "migration", "at my ", "last year",
)
_TASK_CUES = (
    "task", "my role", "responsible", "responsibility", "goal", "objective", "needed to",
    "had to", "assigned", "charged with", "to ensure", "to restore", "to migrate",
    "to resolve", "to reduce", "to improve", "without downtime", "without dropping",
)
_ACTION_CUES = (
    "action", "i designed", "i built", "i implemented", "i wrote", "i profiled",
    "i analyzed", "i debugged", "i migrated", "i refactored", "i added", "i proposed",
    "i benchmarked", "i coordinated", "i led", "i scheduled", "i aligned", "i validated",
    "i instrumented", "i broke", "i documented", "i automated", "i paired", "i created",
    "i set up", "i introduced", "i owned", "i resolved",
)
_RESULT_CUES = (
    "result", "outcome", "impact", "reduced", "improved", "increased", "cut ",
    "saved", "eliminated", "achieved", "delivered", "shipped", "resolved",
    "learned", "retrospective", "sla", "latency", "throughput", "zero ",
)


def evaluate_behavioral_fallback(
    question: str,
    answer: str,
    round_type: str = "behavioral",
    target_company: Optional[str] = None,
) -> BehavioralStarOutput:
    """Deterministic STAR rubric scorer and ownership detector."""
    text = (answer or "").strip()
    lower = text.lower()
    words = re.findall(r"\b[a-z0-9%']+\b", lower)
    word_count = len(words)

    i_count = len(re.findall(r"\b(i|my|me|myself)\b", lower))
    we_count = len(re.findall(r"\b(we|our|us)\b", lower))

    if i_count >= 2 and i_count >= we_count:
        ownership: Literal["individual", "team", "unclear"] = "individual"
    elif we_count >= 2 and we_count > i_count:
        ownership = "team"
    elif i_count >= 1:
        ownership = "individual"
    else:
        ownership = "unclear"

    sit_hits = sum(1 for c in _SITUATION_CUES if c in lower)
    task_hits = sum(1 for c in _TASK_CUES if c in lower)
    act_hits = sum(1 for c in _ACTION_CUES if c in lower)
    res_hits = sum(1 for c in _RESULT_CUES if c in lower)
    metric_hits = len(re.findall(r"\b\d+(?:\.\d+)?\s*(?:%|x|ms|s|sec|secs|min|mins|hrs|k|m)?\b", lower))

    if word_count < 8:
        sit_score, task_score, act_score, res_score = 4, 4, 5, 4
    else:
        sit_score = min(25, (6 if word_count >= 18 else 3) + min(19, sit_hits * 7))
        task_score = min(25, (4 if word_count >= 20 else 2) + min(21, task_hits * 9))
        act_base = (5 if ownership == "individual" else 2) + min(16, act_hits * 7) + min(4, i_count)
        if ownership == "team" and act_hits == 0:
            act_base = min(act_base, 11)
        act_score = min(25, act_base)
        res_score = min(25, min(15, res_hits * 6) + min(10, metric_hits * 5))

    missing: list[str] = []
    if sit_score < 12:
        missing.append("Situation")
    if task_score < 12:
        missing.append("Task")
    if act_score < 12:
        missing.append("Action")
    if res_score < 12:
        missing.append("Result")

    total = max(12, min(96, sit_score + task_score + act_score + res_score))
    if word_count < 10:
        total = min(total, 32)
    elif len(missing) >= 2:
        total = min(total, 64)
    elif len(missing) == 1 and total >= 70:
        total = 66

    strengths: list[str] = []
    improvements: list[str] = []
    if sit_score >= 14 and task_score >= 14:
        strengths.append("Clear situation and task framing")
    if act_score >= 16 and ownership == "individual":
        strengths.append("Strong individual ('I') ownership of actions")
    if res_score >= 16:
        strengths.append("Quantified or concrete outcome/result")
    if not strengths:
        strengths.append("Addressed the prompt directly")

    if missing:
        improvements.append(f"Strengthen missing STAR part(s): {', '.join(missing)}")
    if ownership != "individual":
        improvements.append("Clarify your specific 'I' actions vs. what the team did")
    if res_score < 16:
        improvements.append("Quantify the measurable result (metrics, latency, SLA, or impact)")

    feedback = (
        f"STAR breakdown — Situation {sit_score}/25, Task {task_score}/25, "
        f"Action {act_score}/25, Result {res_score}/25 (ownership: {ownership}). "
        + (f"Probe deeper on {', '.join(missing)}." if missing else "Well-structured STAR response.")
    )

    return BehavioralStarOutput(
        score=total,
        situation=sit_score,
        task=task_score,
        action=act_score,
        result=res_score,
        ownership_signal=ownership,
        missing_star_parts=missing,
        feedback=feedback,
        strengths=strengths[:3],
        improvements=improvements[:3],
        company_fit=f"Evaluated for {target_company or 'engineering'} {round_type} STAR alignment.",
    )


# ─── System Design Checklist Critic Fallback ──────────────────────────────────

_PILLAR_KEYWORDS: dict[str, tuple[str, ...]] = {
    "nfrs_scale": (
        "qps", "rps", "dau", "mau", "latency", "throughput", "availability", "sla",
        "p99", "p95", "consistency", "eventual", "cap ", "read-heavy", "write-heavy",
        "scale", "bandwidth", "storage", "million", "billion", "non-functional", "nfr",
    ),
    "api_contract": (
        "api", "rest", "graphql", "grpc", "endpoint", "http", "websocket", "webhook",
        "schema", "payload", "rate limit", "gateway", "contract", "post ", "get ", "idempotency key",
    ),
    "data_model_sharding": (
        "database", "sql", "nosql", "postgres", "dynamodb", "cassandra", "mongodb",
        "shard", "partition", "consistent hash", "index", "primary key", "replica",
        "replication", "data model", "table", "b-tree", "lsm", "read replica",
    ),
    "caching_async": (
        "cache", "redis", "memcached", "cdn", "eviction", "lru", "ttl", "write-through",
        "write-behind", "cache-aside", "queue", "kafka", "sqs", "rabbitmq", "async",
        "worker", "pub/sub", "fan-out", "fanout", "dlq", "backpressure",
    ),
    "failure_modes_observability": (
        "failover", "circuit breaker", "retry", "retries", "idempoten", "dead letter",
        "hot key", "spof", "single point of failure", "timeout", "health check",
        "monitoring", "metrics", "alert", "tracing", "logging", "slo", "degradation",
    ),
}


def _extract_diagram_text(diagram_snapshot: Optional[dict[str, Any]]) -> tuple[str, int]:
    if not isinstance(diagram_snapshot, dict):
        return "", 0
    nodes = diagram_snapshot.get("nodes") or []
    edges = diagram_snapshot.get("edges") or []
    parts: list[str] = []
    for n in nodes:
        if isinstance(n, dict):
            parts.append(str(n.get("label", "")))
            parts.append(str(n.get("type", "")))
    for e in edges:
        if isinstance(e, dict):
            parts.append(str(e.get("label", "")))
    if diagram_snapshot.get("summary"):
        parts.append(str(diagram_snapshot["summary"]))
    return " ".join(parts).lower(), len(nodes)


def evaluate_system_design_fallback(
    question: str,
    answer: str,
    diagram_snapshot: Optional[dict[str, Any]] = None,
    prior_pillars: Optional[list[str]] = None,
    target_company: Optional[str] = None,
) -> SystemDesignCriticOutput:
    """Deterministic 5-pillar architecture checklist critic."""
    text = (answer or "").strip()
    lower = text.lower()
    words = re.findall(r"\b[a-z0-9%']+\b", lower)
    diag_blob, diag_nodes = _extract_diagram_text(diagram_snapshot)
    combined = f"{lower} {diag_blob}".strip()

    turn_pillars: list[str] = []
    for pillar in SYSTEM_DESIGN_PILLARS:
        kws = _PILLAR_KEYWORDS[pillar]
        if any(kw in combined for kw in kws):
            turn_pillars.append(pillar)

    cumulative = list(dict.fromkeys([*(prior_pillars or []), *turn_pillars]))
    uncovered = [p for p in SYSTEM_DESIGN_PILLARS if p not in cumulative]
    next_focus = uncovered[0] if uncovered else None

    tradeoff_hits = sum(
        1 for kw in ("trade-off", "tradeoff", "versus", " vs ", "because", "bottleneck", "avoid", "instead")
        if kw in lower
    )

    if len(words) < 15 and diag_nodes == 0:
        score = 22 + min(14, len(turn_pillars) * 6)
    else:
        score = (
            14
            + min(18, len(words) // 4)
            + len(turn_pillars) * 11
            + min(12, tradeoff_hits * 4)
            + (5 if diag_nodes > 0 else 0)
        )
        if len(turn_pillars) <= 1:
            score = min(score, 44)
        elif len(turn_pillars) <= 2 and tradeoff_hits == 0:
            score = min(score, 64)
        score = max(18, min(95, score))

    strengths = [f"Covered {PILLAR_LABELS[p]}" for p in turn_pillars[:3]] or ["Addressed core system flow"]
    improvements = [
        f"Address {PILLAR_LABELS[p]}" for p in uncovered[:2]
    ]
    if tradeoff_hits == 0:
        improvements.append("Discuss explicit architectural trade-offs and bottlenecks")

    feedback = (
        f"System design coverage: {len(turn_pillars)}/5 pillars in this turn "
        f"({len(cumulative)}/5 overall). "
        + (f"Next uncovered pillar to explore: {PILLAR_LABELS[next_focus]}." if next_focus else "All 5 core pillars covered.")
    )

    return SystemDesignCriticOutput(
        score=score,
        pillars_covered=cumulative,
        uncovered_pillars=uncovered,
        next_pillar_focus=next_focus,
        feedback=feedback,
        strengths=strengths,
        improvements=improvements[:3],
        company_fit=f"Checked against {target_company or 'production'} architecture standards.",
    )


# ─── DSA / Technical Critic Fallback ──────────────────────────────────────────

_TIME_REGEX = re.compile(r"\bo\s*\([^)]+\)", re.IGNORECASE)
_SPACE_REGEX = re.compile(
    r"(space complexity|auxiliary space|in-place|recursion stack|call stack|\bo\s*\([^)]+\)\s*(?:extra\s*)?space)",
    re.IGNORECASE,
)


def evaluate_dsa_technical_fallback(
    question: str,
    answer: str,
    round_type: str = "dsa",
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    target_company: Optional[str] = None,
) -> DSATechnicalCriticOutput:
    """Deterministic Big-O complexity and boundary-condition critic."""
    text = (answer or "").strip()
    lower = text.lower()
    code_text = (code_snapshot or "").strip()
    combined = f"{lower}\n{code_text.lower()}".strip()
    words = re.findall(r"\b[a-z0-9_]+\b", lower)

    time_stated = bool(
        _TIME_REGEX.search(combined)
        or any(kw in combined for kw in ("time complexity", "linear time", "logarithmic", "constant time"))
    )
    space_stated = bool(_SPACE_REGEX.search(combined))

    edge_cases_covered: list[str] = []
    missing_edge_cases: list[str] = []

    edge_checks = [
        ("empty/null input", ("empty", "null", "none", "len == 0", "zero", "single element", "base case")),
        ("cycles/duplicates/bounds", ("cycle", "visited", "duplicate", "overflow", "negative", "boundary", "edge case", "collision")),
        ("trade-offs/failures", ("trade-off", "tradeoff", "brute force", "alternative", "index", "lock", "concurrency", "latency", "acid")),
    ]
    for label, kws in edge_checks:
        if any(kw in combined for kw in kws):
            edge_cases_covered.append(label)
        else:
            missing_edge_cases.append(label)

    tech_kws = (
        "algorithm", "hash", "map", "tree", "graph", "bfs", "dfs", "dp", "dynamic programming",
        "memoization", "two pointer", "sliding window", "heap", "stack", "queue", "binary search",
        "database", "index", "api", "cache", "scalable", "complexity", "tarjan", "union-find",
        "consistent hashing", "replication", "project", "architecture", "bug", "latency",
    )
    kw_hits = sum(1 for kw in tech_kws if kw in combined)

    if len(words) < 8 and not code_text:
        score = 20 + min(12, kw_hits * 4)
    else:
        score = (
            18
            + min(18, len(words) // 3)
            + min(18, kw_hits * 5)
            + (12 if time_stated else 0)
            + (10 if space_stated else 0)
            + min(16, len(edge_cases_covered) * 6)
            + (6 if code_text else 0)
        )
        if not time_stated and not space_stated and kw_hits <= 1:
            score = min(score, 42)
        elif not (time_stated and space_stated) and len(edge_cases_covered) == 0:
            score = min(score, 64)
        score = max(16, min(95, score))

    probe: Optional[str] = None
    if not time_stated or not space_stated:
        missing_parts = []
        if not time_stated:
            missing_parts.append("Time Big-O")
        if not space_stated:
            missing_parts.append("Space Big-O")
        probe = f"Ask candidate to state exact {' and '.join(missing_parts)} and trace a boundary case."
    elif missing_edge_cases:
        probe = f"Test boundary behavior on {missing_edge_cases[0]} with a concrete counterexample."

    strengths: list[str] = []
    if time_stated:
        strengths.append("Stated Time complexity")
    if space_stated:
        strengths.append("Stated Space complexity")
    if edge_cases_covered:
        strengths.append(f"Covered {', '.join(edge_cases_covered[:2])}")
    if not strengths:
        strengths.append("Proposed an initial approach")

    improvements: list[str] = []
    if not time_stated:
        improvements.append("Explicitly state Time complexity (Big-O)")
    if not space_stated:
        improvements.append("Explicitly state auxiliary Space complexity (Big-O)")
    if missing_edge_cases:
        improvements.append(f"Verify edge cases: {', '.join(missing_edge_cases[:2])}")

    feedback = (
        f"Technical evaluation ({round_type}): "
        + ("Time/Space Big-O stated. " if (time_stated and space_stated) else "Clarify full Time & Space Big-O. ")
        + (f"Good boundary coverage ({', '.join(edge_cases_covered)})." if edge_cases_covered else "Add explicit edge cases and trade-offs.")
    )

    return DSATechnicalCriticOutput(
        score=score,
        time_complexity_stated=time_stated,
        space_complexity_stated=space_stated,
        edge_cases_covered=edge_cases_covered,
        missing_edge_cases=missing_edge_cases[:3],
        counterexample_probe=probe,
        feedback=feedback,
        strengths=strengths[:3],
        improvements=improvements[:3],
        company_fit=f"Calibrated for {target_company or 'engineering'} {round_type} bar.",
    )


# ─── Unified Critic Dispatcher (Gemini Structured + Repair + Fallback) ─────────

def _build_critic_prompt(
    critic_type: str,
    round_type: str,
    question: str,
    answer: str,
    target_company: Optional[str],
    target_role: Optional[str],
    experience_level: str,
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
    prior_pillars: Optional[list[str]] = None,
) -> str:
    base_prompt = build_scoring_prompt(
        round_type=round_type,
        question=question,
        answer=answer,
        target_company=target_company,
        target_role=target_role,
        experience_level=experience_level,
        code_snapshot=code_snapshot,
        code_language=code_language,
        diagram_snapshot=diagram_snapshot,
    )
    if critic_type == "behavioral_critic":
        return (
            f"{base_prompt}\n\n"
            "In addition to score/feedback/strengths/improvements/company_fit, include STAR rubric fields:\n"
            '"situation": <0-25>, "task": <0-25>, "action": <0-25>, "result": <0-25>, '
            '"ownership_signal": "individual"|"team"|"unclear", '
            '"missing_star_parts": ["Situation"|"Task"|"Action"|"Result"]'
        )
    if critic_type == "system_design_critic":
        return (
            f"{base_prompt}\n\n"
            f"Prior pillars covered so far: {prior_pillars or []}.\n"
            "Also include System Design checklist fields using keys from "
            "['nfrs_scale','api_contract','data_model_sharding','caching_async','failure_modes_observability']:\n"
            '"pillars_covered": [...], "uncovered_pillars": [...], "next_pillar_focus": "<pillar or null>"'
        )
    return (
        f"{base_prompt}\n\n"
        "Also include DSA/Technical complexity & boundary fields:\n"
        '"time_complexity_stated": <bool>, "space_complexity_stated": <bool>, '
        '"edge_cases_covered": [...], "missing_edge_cases": [...], "counterexample_probe": "<short follow-up probe or null>"'
    )


async def evaluate_with_critic(
    *,
    round_type: str,
    question: str,
    answer: str,
    target_company: Optional[str] = None,
    target_role: Optional[str] = None,
    experience_level: str = "fresher",
    code_snapshot: Optional[str] = None,
    code_language: Optional[str] = None,
    diagram_snapshot: Optional[dict[str, Any]] = None,
    prior_pillars: Optional[list[str]] = None,
) -> dict[str, Any]:
    """Run the round-specialized critic (Gemini JSON + validation + deterministic fallback)."""
    critic_type = route_critic_type(round_type)

    # Compute deterministic baseline upfront so partial Gemini JSON mocks still get rich critic metadata
    if critic_type == "behavioral_critic":
        fb_model = evaluate_behavioral_fallback(question, answer, round_type, target_company)
    elif critic_type == "system_design_critic":
        fb_model = evaluate_system_design_fallback(
            question, answer, diagram_snapshot=diagram_snapshot, prior_pillars=prior_pillars, target_company=target_company
        )
    else:
        fb_model = evaluate_dsa_technical_fallback(
            question,
            answer,
            round_type=round_type,
            code_snapshot=code_snapshot,
            code_language=code_language,
            target_company=target_company,
        )

    eval_source = "fallback"
    fallback_used = True
    json_repair_used = False
    validated_model: BaseModel = fb_model

    if gemini_service.HAS_GEMINI:
        try:
            prompt = _build_critic_prompt(
                critic_type=critic_type,
                round_type=round_type,
                question=question,
                answer=answer,
                target_company=target_company,
                target_role=target_role,
                experience_level=experience_level,
                code_snapshot=code_snapshot,
                code_language=code_language,
                diagram_snapshot=diagram_snapshot,
                prior_pillars=prior_pillars,
            )
            raw = await gemini_service.generate_json_response(
                prompt,
                system_instruction="You are an expert interview critic. Respond with valid JSON only.",
            )
            parsed, repaired = _try_repair_json(raw)
            json_repair_used = repaired
            if parsed is not None:
                merged = fb_model.model_dump()
                for k, v in parsed.items():
                    if v is not None:
                        merged[k] = v
                merged["score"] = max(0, min(100, int(merged.get("score", fb_model.score))))

                if critic_type == "behavioral_critic":
                    for part in ("situation", "task", "action", "result"):
                        merged[part] = max(0, min(25, int(merged.get(part, 0))))
                    if merged.get("ownership_signal") not in ("individual", "team", "unclear"):
                        merged["ownership_signal"] = fb_model.ownership_signal  # type: ignore[union-attr]
                    validated_model = BehavioralStarOutput.model_validate(merged)
                elif critic_type == "system_design_critic":
                    valid_pillars = set(SYSTEM_DESIGN_PILLARS)
                    raw_cov = [p for p in (merged.get("pillars_covered") or []) if p in valid_pillars]
                    cumulative = list(dict.fromkeys([*(prior_pillars or []), *raw_cov]))
                    uncovered = [p for p in SYSTEM_DESIGN_PILLARS if p not in cumulative]
                    merged["pillars_covered"] = cumulative
                    merged["uncovered_pillars"] = uncovered
                    if merged.get("next_pillar_focus") not in valid_pillars:
                        merged["next_pillar_focus"] = uncovered[0] if uncovered else None
                    validated_model = SystemDesignCriticOutput.model_validate(merged)
                else:
                    validated_model = DSATechnicalCriticOutput.model_validate(merged)

                eval_source = "gemini"
                fallback_used = False
        except Exception as exc:
            logger.warning("Gemini %s failed, using deterministic fallback: %s", critic_type, exc)

    data = validated_model.model_dump()
    probe_hint: Optional[str] = None
    design_pillars = list(prior_pillars or [])

    if critic_type == "behavioral_critic":
        missing = data.get("missing_star_parts") or []
        ownership = data.get("ownership_signal", "unclear")
        if missing:
            probe_hint = f"Probe missing STAR dimension(s): {', '.join(missing)} (ownership: {ownership})."
        critic_details = {
            "critic_type": critic_type,
            "situation": data["situation"],
            "task": data["task"],
            "action": data["action"],
            "result": data["result"],
            "ownership_signal": ownership,
            "missing_star_parts": missing,
        }
    elif critic_type == "system_design_critic":
        design_pillars = list(data.get("pillars_covered") or [])
        next_focus = data.get("next_pillar_focus")
        if next_focus and next_focus in PILLAR_LABELS:
            probe_hint = f"Steer next question toward uncovered pillar: {PILLAR_LABELS[next_focus]}."
        critic_details = {
            "critic_type": critic_type,
            "pillars_covered": design_pillars,
            "uncovered_pillars": data.get("uncovered_pillars") or [],
            "next_pillar_focus": next_focus,
        }
    else:
        probe_hint = data.get("counterexample_probe")
        critic_details = {
            "critic_type": critic_type,
            "time_complexity_stated": bool(data.get("time_complexity_stated")),
            "space_complexity_stated": bool(data.get("space_complexity_stated")),
            "edge_cases_covered": list(data.get("edge_cases_covered") or []),
            "missing_edge_cases": list(data.get("missing_edge_cases") or []),
            "counterexample_probe": probe_hint,
        }

    evaluation = {
        "score": int(data["score"]),
        "feedback": str(data.get("feedback") or ""),
        "strengths": [str(x) for x in (data.get("strengths") or [])],
        "improvements": [str(x) for x in (data.get("improvements") or [])],
        "company_fit": str(data.get("company_fit") or ""),
        "source": eval_source,
        "critic_type": critic_type,
        "critic_details": critic_details,
        "fallback_used": fallback_used,
        "json_repair_used": json_repair_used,
    }

    return {
        "evaluation": evaluation,
        "critic_type": critic_type,
        "critic_details": critic_details,
        "design_pillars_covered": design_pillars,
        "probe_hint": probe_hint,
        "eval_source": eval_source,
        "fallback_used": fallback_used,
        "json_repair_used": json_repair_used,
    }
