"""Lightweight OpenTelemetry & LangSmith tracing helpers (zero external deps required)."""

import os
from contextlib import contextmanager
from typing import Any, Iterator, Optional

from opentelemetry import trace

_tracer = trace.get_tracer("probeai.ai")


def is_langsmith_enabled() -> bool:
    """Return True if LANGCHAIN_TRACING_V2 is explicitly enabled in the environment."""
    return os.getenv("LANGCHAIN_TRACING_V2", "").strip().lower() in ("true", "1", "yes")


@contextmanager
def trace_ai_span(
    span_name: str,
    attributes: Optional[dict[str, Any]] = None,
) -> Iterator[Any]:
    """Create an OpenTelemetry span (no-op when no TracerProvider is configured)."""
    with _tracer.start_as_current_span(span_name) as span:
        if attributes and span is not None and hasattr(span, "set_attribute"):
            for key, val in attributes.items():
                if val is not None and isinstance(val, (str, bool, int, float)):
                    span.set_attribute(key, val)
            if is_langsmith_enabled():
                span.set_attribute("langsmith.tracing", True)
        yield span
