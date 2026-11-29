"""Compiled LangGraph StateGraph for the adaptive AI interview agent."""

from langgraph.graph import END, START, StateGraph

from backend.ai.nodes import (
    ask_easier_or_hint,
    ask_harder,
    ask_same,
    decide,
    evaluate_answer,
    finish,
    switch_topic,
)
from backend.ai.state import InterviewState

VALID_DECISION_ROUTES = (
    "ask_harder",
    "ask_easier_or_hint",
    "ask_same",
    "switch_topic",
    "finish",
)


def route_after_decide(state: InterviewState) -> str:
    """Route from `decide` to the chosen action node."""
    action = state.get("action", "ask_same")
    if action in VALID_DECISION_ROUTES:
        return action
    return "ask_same"


def build_interview_graph():
    """Construct and compile the LangGraph StateGraph for one interview turn."""
    builder = StateGraph(InterviewState)

    builder.add_node("evaluate_answer", evaluate_answer)
    builder.add_node("decide", decide)
    builder.add_node("ask_harder", ask_harder)
    builder.add_node("ask_easier_or_hint", ask_easier_or_hint)
    builder.add_node("ask_same", ask_same)
    builder.add_node("switch_topic", switch_topic)
    builder.add_node("finish", finish)

    builder.add_edge(START, "evaluate_answer")
    builder.add_edge("evaluate_answer", "decide")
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

    builder.add_edge("ask_harder", END)
    builder.add_edge("ask_easier_or_hint", END)
    builder.add_edge("ask_same", END)
    builder.add_edge("switch_topic", END)
    builder.add_edge("finish", END)

    return builder.compile()


interview_graph = build_interview_graph()
