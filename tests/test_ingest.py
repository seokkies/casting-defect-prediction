"""수집기 함수 단위 테스트. 브로커 없이 메시지 바이트를 직접 넣는다.

DB를 쓰는 테스트는 ci_raw 스키마만 건드린다(pipeline 컨테이너, timescaledb가 떠 있어야 한다).
/predict는 가짜 함수로 바꾼다.
"""

import json
from datetime import date, datetime
from pathlib import Path

import pandas as pd
import pytest

psycopg = pytest.importorskip("psycopg")  # pipeline 컨테이너에만 있다

from ingest.db import connect
from ingest.ingest import COLUMNS, Rejected, check, handle
from ingest.timeline import add_timeline
from scripts.load_raw import ensure_tables
from simulator.simulator import messages

SYNTH = Path(__file__).parent / "fixtures" / "synthetic_shots.csv"


@pytest.fixture(scope="module")
def payloads() -> list[bytes]:
    df = add_timeline(pd.read_csv(SYNTH))
    df.columns = [c.lower() for c in df.columns]
    return [p for _, p in messages(df)]


def edit(payload: bytes, **changes) -> bytes:
    msg = json.loads(payload)
    msg.update(changes)
    return json.dumps(msg).encode()


def test_message_to_row(payloads):
    record, row, rules = check(payloads[0])
    assert rules is None
    assert set(row) == set(COLUMNS)
    assert row["row_no"] == 1 and isinstance(row["production_count"], int)
    assert isinstance(row["shot_ts"], datetime) and row["shot_ts"].tzinfo is not None
    assert isinstance(row["prod_date"], date) and row["passorfail"] in (0, 1)
    assert record == json.loads(payloads[0])


def test_blank_molten_capacity_becomes_null(payloads):
    _, row, rules = check(edit(payloads[0], molten_capacity=None))
    assert rules is None and row["molten_capacity"] is None


@pytest.mark.parametrize("payload, expected", [
    (b"not json", "json:"),
    (b"[1, 2]", "json:"),
    (b'{"row_no": NaN}', "json:"),
])
def test_unreadable_payload(payload, expected):
    record, row, rules = check(payload)
    assert row is None and rules.startswith(expected) and "payload" in record


@pytest.mark.parametrize("changes, expected", [
    ({"mold_temperature": -1.0}, "mold_temperature"),
    ({"passorfail": 2}, "passorfail"),
    ({"injection_pressure": None}, "injection_pressure"),
    ({"mold_temperature": "abc"}, "mold_temperature"),
    ({"shot_ts": "2021-09-28T08:00:00"}, "타임라인"),  # 시간대 없음
    ({"row_no": 0}, "타임라인"),
    ({"line_unit": 5}, "검사"),
])
def test_bad_values_are_flagged(payloads, changes, expected):
    record, row, rules = check(edit(payloads[0], **changes))
    assert row is None and expected in rules
    assert record == json.loads(edit(payloads[0], **changes))


def test_missing_column_is_flagged(payloads):
    msg = json.loads(payloads[0])
    del msg["cooling_water_temp"]
    _, row, rules = check(json.dumps(msg).encode())
    assert row is None and rules == "열 없음:cooling_water_temp"


# ---- DB(ci_raw) ----

SCHEMA = "ci_raw"


@pytest.fixture
def conn(payloads):
    with connect(autocommit=True) as c:
        with c.cursor() as cur:
            ensure_tables(cur, SCHEMA)
        row_nos = [json.loads(p)["row_no"] for p in payloads[:3]]
        c.execute("delete from ci_raw.shot_stream where row_no = any(%s)", (row_nos,))
        c.execute("delete from ci_raw.quarantine where source = 'stream'")
        yield c


def counts(conn, row_no):
    stream = conn.execute("select count(*) from ci_raw.shot_stream where row_no = %s", (row_no,)).fetchone()[0]
    q = conn.execute("select count(*) from ci_raw.quarantine where source = 'stream'").fetchone()[0]
    return stream, q


def test_duplicate_message_is_ignored(conn, payloads):
    calls = []
    assert handle(payloads[0], conn, calls.append, SCHEMA) == "stored"
    assert handle(payloads[0], conn, calls.append, SCHEMA) == "duplicate"
    assert [r["row_no"] for r in calls] == [1]
    assert counts(conn, 1) == (1, 0)


def test_bad_message_goes_to_quarantine(conn, payloads):
    calls = []
    bad = edit(payloads[1], mold_temperature=-5.0)
    assert handle(bad, conn, calls.append, SCHEMA) == "quarantined"
    assert calls == [] and counts(conn, 2) == (0, 1)
    rules, record = conn.execute("select failed_rules, record from ci_raw.quarantine where source = 'stream'").fetchone()
    assert "mold_temperature" in rules and record["mold_temperature"] == -5.0


def test_predict_failure_rolls_back_insert(conn, payloads):
    def down(_row):
        raise ConnectionError("api down")

    with pytest.raises(ConnectionError):
        handle(payloads[2], conn, down, SCHEMA)
    assert counts(conn, 3) == (0, 0)  # 아무것도 남지 않아서
    assert handle(payloads[2], conn, lambda _r: None, SCHEMA) == "stored"  # 다시 보내면 처리된다


def test_rejected_by_api_goes_to_quarantine(conn, payloads):
    def reject(_row):
        raise Rejected("422 bad")

    assert handle(payloads[1], conn, reject, SCHEMA) == "quarantined"
    assert counts(conn, 2) == (0, 1)


def test_out_of_range_value_goes_to_quarantine(conn, payloads):
    big = edit(payloads[1], production_count=2**40)  # Pandera는 통과, DB integer 범위 밖
    assert handle(big, conn, lambda _r: None, SCHEMA) == "quarantined"
    assert counts(conn, 2) == (0, 1)
