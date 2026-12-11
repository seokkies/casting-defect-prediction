"""합성 CSV를 ci_raw에 적재한다(pipeline 컨테이너, timescaledb가 떠 있어야 한다). raw 스키마는 건드리지 않는다."""

from pathlib import Path

import pytest

pytest.importorskip("psycopg")  # pipeline 컨테이너에만 있다(호스트 .venv 제외)

from ingest.db import connect
from scripts.load_raw import load
from tests.fixtures.make_synthetic import N_ROWS

SYNTH = Path(__file__).parent / "fixtures" / "synthetic_shots.csv"


def _counts():
    with connect() as conn:
        rows = conn.execute("select count(*) from ci_raw.shot_readings").fetchone()[0]
        q = conn.execute("select count(*) from ci_raw.quarantine where source = 'batch'").fetchone()[0]
    return rows, q


def test_load_synthetic_twice_keeps_counts():
    first = load(SYNTH, "ci_raw")
    assert first["read"] == N_ROWS and first["quarantined"] == 1
    assert _counts() == (N_ROWS - 1, 1)
    second = load(SYNTH, "ci_raw")
    assert second["inserted"] == 0
    assert _counts() == (N_ROWS - 1, 1)
