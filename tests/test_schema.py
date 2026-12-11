from pathlib import Path

import pandas as pd
import pytest

pytest.importorskip("pandera")  # pipeline 컨테이너에만 있다(호스트 .venv 제외)

from ingest.schema import split_valid
from ingest.timeline import add_timeline
from tests.fixtures.make_synthetic import GAP_ROW, N_ROWS

SYNTH = Path(__file__).parent / "fixtures" / "synthetic_shots.csv"


@pytest.fixture
def shots():
    df = add_timeline(pd.read_csv(SYNTH))
    df.columns = [c.lower() for c in df.columns]
    return df


def test_label_missing_row_is_caught(shots):
    valid, bad = split_valid(shots)
    assert bad["row_no"].tolist() == [GAP_ROW]
    assert "passorfail:not_nullable" in bad["failed_rules"].iloc[0]
    assert len(valid) == N_ROWS - 1


def test_negative_value_and_bad_label_are_caught(shots):
    shots.loc[9, "injection_pressure"] = -1
    shots.loc[19, "passorfail"] = 2
    valid, bad = split_valid(shots)
    rules = dict(zip(bad["row_no"], bad["failed_rules"]))
    assert set(rules) == {10, 20, GAP_ROW}
    assert rules[10].startswith("injection_pressure:greater_than_or_equal_to")
    assert rules[20].startswith("passorfail:isin")
    assert len(valid) == N_ROWS - 3


def test_molten_capacity_may_be_null(shots):
    assert shots["molten_capacity"].isna().sum() > 0
    _, bad = split_valid(shots)
    assert not bad["failed_rules"].str.contains("molten_capacity").any()


def test_clean_frame_has_empty_quarantine(shots):
    valid, bad = split_valid(shots[shots["row_no"] != GAP_ROW])
    assert bad.empty and "failed_rules" in bad
    assert len(valid) == N_ROWS - 1
