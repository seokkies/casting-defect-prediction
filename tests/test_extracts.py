"""tableau/extracts·reports/sql의 집계 CSV 검사(커밋된 집계 파일만 읽는다, DB 불필요)와 Wilson 구간 계산."""

from pathlib import Path

import pandas as pd
import pytest

from scripts.run_sql import wilson

ROOT = Path(__file__).resolve().parents[1]
EXTRACTS = sorted((ROOT / "tableau" / "extracts").glob("*.csv"))
REPORTS = sorted((ROOT / "reports" / "sql").glob("*.csv"))
TRAIN_ROWS, TRAIN_DEFECTS = 61_894, 2_805  # docs/data_check.json train_rows·train_defects


def _read(name):
    return pd.read_csv(ROOT / "tableau" / "extracts" / name, encoding="utf-8-sig")


@pytest.mark.parametrize("path", EXTRACTS + REPORTS, ids=lambda p: p.name)
def test_no_shot_level_columns(path):
    cols = set(pd.read_csv(path, nrows=0, encoding="utf-8-sig").columns)
    assert not cols & {"row_no", "shot_ts"}


def test_extract_files_present():
    assert {p.name for p in EXTRACTS} >= {
        "daily_defect.csv", "decile_defect.csv", "count_position_defect.csv", "pred_vs_actual_daily.csv"}


def test_daily_totals():
    d = _read("daily_defect.csv")
    assert d["shots"].sum() == 73_611
    assert d["defects"].sum() == 3_277
    assert d["prod_date"].is_unique


def test_train_only_extracts_cover_train_exactly():
    c = _read("count_position_defect.csv")
    assert (c["shots"].sum(), c["defects"].sum()) == (TRAIN_ROWS, TRAIN_DEFECTS)
    dec = _read("decile_defect.csv")
    per_var = dec.groupby("variable")[["shots", "defects"]].sum()
    assert (per_var["shots"] == TRAIN_ROWS).all() and (per_var["defects"] == TRAIN_DEFECTS).all()


def test_wilson_known_values():
    lo, hi = wilson(0, 18)  # 0건이어도 상한은 0보다 크다
    assert lo == pytest.approx(0, abs=1e-12) and hi == pytest.approx(0.17588, abs=1e-5)
    lo, hi = wilson(50, 100)  # 대칭
    assert lo == pytest.approx(1 - hi) and lo == pytest.approx(0.40383, abs=1e-5)


def test_wilson_columns_contain_rate():
    for path in REPORTS:
        df = pd.read_csv(path)
        if {"shots", "defects"} <= set(df.columns):
            rate = df["defects"] / df["shots"]
            assert ((df["ci_low"] <= rate + 1e-6) & (rate <= df["ci_high"] + 1e-6)).all(), path.name


def test_pred_vs_actual_daily_covers_test_period():
    d = _read("pred_vs_actual_daily.csv")
    # docs/data_check.json test_rows·test_defects·test_dates
    assert (d["shots"].sum(), d["defects"].sum(), len(d)) == (11_717, 472, 14)
    assert (d["prod_date"] >= "2021-09-28").all()
    assert ((d["mean_probability"] >= 0) & (d["mean_probability"] <= 1)).all()
    assert (d["alarms_on_defects"] <= d[["alarms", "defects"]].min(axis=1)).all()
