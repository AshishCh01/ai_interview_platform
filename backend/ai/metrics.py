"""Per-turn telemetry logging for comparing REST vs WebSocket and agent behaviour."""

import csv
import json
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from backend.core.config import PROJECT_ROOT

DEFAULT_METRICS_DIR = PROJECT_ROOT / "docs" / "metrics"


@dataclass
class TurnMetric:
    """Measured telemetry for a single interview turn."""

    session_id: str
    turn: int
    transport: str
    round_type: str
    company: Optional[str]
    role: Optional[str]
    topic: str
    difficulty: str
    score: Optional[int]
    action: str
    source: str
    eval_source: str = "fallback"
    fallback_used: bool = False
    json_repair_used: bool = False
    critic_type: Optional[str] = None
    eval_latency_ms: float = 0.0
    gen_latency_ms: float = 0.0
    total_latency_ms: float = 0.0
    ttft_ms: Optional[float] = None
    timestamp: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


class MetricsLogger:
    """Append per-turn metrics to JSONL and CSV files."""

    def __init__(self, metrics_dir: Optional[Path] = None, enabled: bool = True):
        self.metrics_dir = Path(metrics_dir) if metrics_dir else DEFAULT_METRICS_DIR
        self.enabled = enabled

    @property
    def jsonl_path(self) -> Path:
        return self.metrics_dir / "interview_metrics.jsonl"

    @property
    def csv_path(self) -> Path:
        return self.metrics_dir / "interview_metrics.csv"

    def log(self, metric: TurnMetric) -> None:
        if not self.enabled:
            return
        self.metrics_dir.mkdir(parents=True, exist_ok=True)
        record = asdict(metric)

        with self.jsonl_path.open("a", encoding="utf-8") as f:
            f.write(json.dumps(record) + "\n")

        fieldnames = list(record.keys())
        write_header = not self.csv_path.exists()
        if not write_header:
            with self.csv_path.open("r", encoding="utf-8", newline="") as existing_f:
                reader = csv.reader(existing_f)
                existing_header = next(reader, None)
            if existing_header:
                fieldnames = existing_header

        with self.csv_path.open("a", encoding="utf-8", newline="") as f:
            writer = csv.DictWriter(f, fieldnames=fieldnames, extrasaction="ignore")
            if write_header:
                writer.writeheader()
            writer.writerow(record)
