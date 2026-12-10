from pathlib import Path

import pandas as pd
import pytest

from ingest.timeline import add_timeline

SYNTH = Path(__file__).parent / "fixtures" / "synthetic_shots.csv"


@pytest.fixture(scope="module")
def shots():
    return add_timeline(pd.read_csv(SYNTH))


def test_row_no_is_file_order(shots):
    assert shots["row_no"].tolist() == list(range(1, len(shots) + 1))


def test_shot_ts_increases_without_duplicates(shots):
    assert (shots["shot_ts"].diff().iloc[1:] > pd.Timedelta(0)).all()
    assert shots["shot_ts"].is_unique


def test_shot_ts_keeps_clock_gaps_across_midnight(shots):
    seconds = pd.to_timedelta(shots["clock_time"]).dt.total_seconds()
    wraps = seconds.diff() < 0
    assert wraps.sum() >= 1  # 합성 데이터에 0시 넘김이 있어야 이 테스트가 의미가 있다
    step = shots["shot_ts"].diff().dt.total_seconds()
    assert step[wraps].between(70, 159).all()
    assert step.iloc[1:].between(70, 159).all()


def test_first_shot_ts_is_label_plus_clock(shots):
    first = shots.iloc[0]
    assert shots.loc[0, "shot_ts"] == pd.Timestamp(f"{first['timestamp']} {first['date']}", tz="Asia/Seoul")


def test_small_frame_wraps_midnight():
    df = pd.DataFrame({"timestamp": ["2021-01-01"] * 3, "date": ["23:58:00", "23:59:30", "0:01:00"]})
    ts = add_timeline(df)["shot_ts"]
    assert ts.iloc[2] - ts.iloc[1] == pd.Timedelta(seconds=90)
    assert str(ts.iloc[2]) == "2021-01-02 00:01:00+09:00"


def test_original_columns_untouched(shots):
    raw = pd.read_csv(SYNTH)
    pd.testing.assert_frame_equal(shots[raw.columns], raw)
