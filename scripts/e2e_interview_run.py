"""Scripted 6-turn mixed-quality end-to-end interview run against the FastAPI app."""

import argparse
import time
from fastapi.testclient import TestClient

from backend.app import app

MIXED_ANSWERS = [
    # Strong answer 1
    (
        "To detect cycles or strongly connected components in a directed graph, I would use "
        "Tarjan's algorithm or Kahn's topological sort in O(V + E) time and O(V) space, "
        "tracking discovery times and low-link values on an explicit recursion stack."
    ),
    # Strong answer 2 (should trigger difficulty bump / mastery switch)
    (
        "For distributed caching and rate limiting at scale, I would shard keys across a Redis "
        "cluster using consistent hashing, execute sliding-window token bucket updates atomically "
        "via Lua scripts, and add local circuit breakers with read-through fallback."
    ),
    # Weak answer 3
    "I am not really sure.",
    # Weak answer 4 (should trigger easier difficulty / hint)
    "Maybe just put it in a database?",
    # Medium answer 5
    (
        "You could add a database index on the lookup column and cache hot queries in memory "
        "to reduce latency on repeated reads."
    ),
    # Strong answer 6 (final budget turn)
    (
        "To scale cleanly, I would partition the workload by tenant ID, use asynchronous message "
        "queues like Kafka with idempotent consumers, monitor p99 latency and queue depth, "
        "and benchmark failovers with automated load tests."
    ),
]


def run_e2e(transport: str = "ws", company: str = "Google", role: str = "SDE") -> None:
    with TestClient(app) as client:
        # 1. Login with seeded demo user
        login_res = client.post(
            "/auth/login",
            json={"email": "demo@intellicode.ai", "password": "demo1234"},
        )
        login_res.raise_for_status()
        token = login_res.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        # 2. Start 6-question interview
        t0 = time.perf_counter()
        start_res = client.post(
            "/ai-interview/start",
            headers=headers,
            json={
                "round_type": "technical",
                "target_company": company,
                "target_role": role,
                "difficulty": "easy",
                "max_questions": 6,
            },
        )
        start_res.raise_for_status()
        start_data = start_res.json()
        start_ms = (time.perf_counter() - t0) * 1000
        sid = start_data["session_id"]

        print(f"\n=== Scripted 6-Turn E2E Run ({transport.upper()}) ===")
        print(
            f"Start (Q1) | {start_ms:.1f} ms | source={start_data['source']} | "
            f"diff={start_data['difficulty']} | topic={start_data['topic']} | "
            f"has_resume={start_data['has_resume']}"
        )

        if transport == "ws":
            with client.websocket_connect(f"/ws/ai-interview/{sid}") as ws:
                ws.send_json({"type": "auth", "token": token})
                snap = ws.receive_json()
                assert snap["type"] == "session_state"

                for idx, ans in enumerate(MIXED_ANSWERS, start=1):
                    t_turn = time.perf_counter()
                    ttft_ms = None
                    feedback_ev = None
                    decision_ev = None
                    done_ev = None
                    token_count = 0

                    ws.send_json({"type": "answer", "answer": ans})
                    while True:
                        ev = ws.receive_json()
                        ev_type = ev.get("type")
                        if ev_type == "feedback":
                            feedback_ev = ev
                        elif ev_type == "decision":
                            decision_ev = ev
                        elif ev_type == "token":
                            token_count += 1
                            if ttft_ms is None:
                                ttft_ms = (time.perf_counter() - t_turn) * 1000
                        elif ev_type == "question_done":
                            done_ev = ev
                            break
                        elif ev_type == "error":
                            raise RuntimeError(f"WS error on turn {idx}: {ev}")

                    total_ms = (time.perf_counter() - t_turn) * 1000
                    ttft_str = f"{ttft_ms:.1f} ms" if ttft_ms is not None else "n/a"
                    print(
                        f"Turn {idx} | total={total_ms:.1f} ms | ttft={ttft_str} | tokens={token_count} | "
                        f"score={feedback_ev.get('score')} [{feedback_ev.get('source')}] | "
                        f"action={decision_ev.get('action')} -> diff={decision_ev.get('difficulty')} | "
                        f"topic={decision_ev.get('topic')}"
                    )
                    if done_ev.get("should_end"):
                        summary = done_ev.get("summary") or {}
                        print(f"\nSummary: avg_score={summary.get('avg_score')}, diff_path={summary.get('difficulty_history')}, actions={summary.get('action_history')}")
                        break
        else:
            for idx, ans in enumerate(MIXED_ANSWERS, start=1):
                t_turn = time.perf_counter()
                resp = client.post(
                    "/ai-interview/respond",
                    headers=headers,
                    json={"session_id": sid, "answer": ans},
                )
                resp.raise_for_status()
                d = resp.json()
                total_ms = (time.perf_counter() - t_turn) * 1000
                print(
                    f"Turn {idx} | total={total_ms:.1f} ms | score={d['score']} [{d['eval_source']}] | "
                    f"action={d['action']} -> diff={d['difficulty']} | topic={d['topic']}"
                )
                if d.get("should_end"):
                    summary = d.get("summary") or {}
                    print(f"\nSummary: avg_score={summary.get('avg_score')}, diff_path={summary.get('difficulty_history')}, actions={summary.get('action_history')}")
                    break


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--transport", choices=["ws", "rest"], default="ws")
    args = parser.parse_args()
    run_e2e(transport=args.transport)
