"""Compiled cyclic LangGraph StateGraph with durable checkpointing, interrupt(), and round-specialized critics."""

from typing import Optional

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.checkpoint.memory import InMemorySaver
from langgraph.graph import END, START, StateGraph

from backend.ai.checkpointer import get_checkpointer
from backend.ai.critics import route_critic_type
from backend.ai.nodes import (
    ask_easier_or_hint,
    ask_harder,
    ask_opening,
    ask_same,
    behavioral_critic,
    decide,
    dsa_technical_critic,
    finish,
    give_hint,
    pause_session,
    skip_to_next_topic,
    switch_topic,
    system_design_critic,
    wait_for_answer,
)
from backend.ai.state import InterviewState

VALID_DECISION_ROUTES = (
    "ask_harder",
    "ask_easier_or_hint",
    "ask_same",
    "switch_topic",
    "finish",
)

VALID_WAIT_ROUTES = (
    "behavioral_critic",
    "system_design_critic",
    "dsa_technical_critic",
    "give_hint",
    "skip_to_next_topic",
    "pause_session",
)


def route_after_wait(state: InterviewState) -> str:
    """Route candidate resume payload to mid-turn command node or round-specialized critic."""
    cmd = str(state.get("command") or "answer").strip().lower()
    if cmd == "hint":
        return "give_hint"
    if cmd == "skip_topic":
        return "skip_to_next_topic"
    if cmd == "pause":
        return "pause_session"
    return route_critic_type(state.get("round_type", "technical"))


def route_after_decide(state: InterviewState) -> str:
    """Route from `decide` to the chosen action node."""
    action = state.get("action", "ask_same")
    if action in VALID_DECISION_ROUTES:
        return action
    return "ask_same"


def build_interview_graph(checkpointer: Optional[BaseCheckpointSaver] = None):
    """Construct and compile the cyclic LangGraph StateGraph with specialized critic routing."""
    builder = StateGraph(InterviewState)

    builder.add_node("ask_opening", ask_opening)
    builder.add_node("wait_for_answer", wait_for_answer)
    builder.add_node("give_hint", give_hint)
    builder.add_node("skip_to_next_topic", skip_to_next_topic)
    builder.add_node("pause_session", pause_session)
    builder.add_node("behavioral_critic", behavioral_critic)
    builder.add_node("system_design_critic", system_design_critic)
    builder.add_node("dsa_technical_critic", dsa_technical_critic)
    builder.add_node("decide", decide)
    builder.add_node("ask_harder", ask_harder)
    builder.add_node("ask_easier_or_hint", ask_easier_or_hint)
    builder.add_node("ask_same", ask_same)
    builder.add_node("switch_topic", switch_topic)
    builder.add_node("finish", finish)

    builder.add_edge(START, "ask_opening")
    builder.add_edge("ask_opening", "wait_for_answer")

    builder.add_conditional_edges(
        "wait_for_answer",
        route_after_wait,
        {
            "behavioral_critic": "behavioral_critic",
            "system_design_critic": "system_design_critic",
            "dsa_technical_critic": "dsa_technical_critic",
            "give_hint": "give_hint",
            "skip_to_next_topic": "skip_to_next_topic",
            "pause_session": "pause_session",
        },
    )

    builder.add_edge("give_hint", "wait_for_answer")
    builder.add_edge("skip_to_next_topic", "wait_for_answer")
    builder.add_edge("pause_session", "wait_for_answer")

    builder.add_edge("behavioral_critic", "decide")
    builder.add_edge("system_design_critic", "decide")
    builder.add_edge("dsa_technical_critic", "decide")

    builder.add_conditional_edges(
        "decide",
        route_after_decide,
        {
            "ask_harder": "ask_harder",
            "ask_easier_or_hint": "ask_easier_or_hint",
            "ask_same": "ask_same",
            "switch_topic": "switch_topic",
            "finish": "finish",
        },
    )

    builder.add_edge("ask_harder", "wait_for_answer")
    builder.add_edge("ask_easier_or_hint", "wait_for_answer")
    builder.add_edge("ask_same", "wait_for_answer")
    builder.add_edge("switch_topic", "wait_for_answer")
    builder.add_edge("finish", END)

    active_cp = checkpointer if checkpointer is not None else InMemorySaver()
    return builder.compile(checkpointer=active_cp)


_compiled_graph_cache: tuple[int, object] | None = None


def get_interview_graph():
    """Return compiled interview graph bound to the active checkpointer (MongoDB or InMemorySaver)."""
    global _compiled_graph_cache
    cp = get_checkpointer()
    if _compiled_graph_cache is None or _compiled_graph_cache[0] != id(cp):
        _compiled_graph_cache = (id(cp), build_interview_graph(checkpointer=cp))
    return _compiled_graph_cache[1]


def reset_interview_graph_cache() -> None:
    """Clear compiled graph cache (used in tests or DB re-initialization)."""
    global _compiled_graph_cache
    _compiled_graph_cache = None


interview_graph = build_interview_graph(checkpointer=get_checkpointer())
