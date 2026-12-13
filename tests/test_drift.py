"""monitoring/drift_report.py의 결과 읽기와 대체 비교 구간(pipeline 컨테이너, evidently 필요)."""

import importlib.util
from pathlib import Path

import pandas as pd
import pytest

pytest.importorskip("evidently")  # pipeline 컨테이너에만 있다
pytest.importorskip("psycopg")

_spec = importlib.util.spec_from_file_location(
    "drift_report", Path(__file__).resolve().parents[1] / "monitoring" / "drift_report.py")
dr = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(dr)


def test_drifted_reads_p_value_and_distance_columns():
    a, b, c = dr.COLUMNS[:3]

    class Snap:
        def dict(self):
            return {"metrics": [
                {"metric_name": "DriftedColumnsCount(drift_share=0.5)", "config": {}, "value": {"count": 2.0, "share": 0.4}},
                {"metric_name": "ValueDrift(...)", "config": {"column": a, "method": "K-S p_value", "threshold": 0.05}, "value": 0.01},
                {"metric_name": "ValueDrift(...)", "config": {"column": b, "method": "K-S p_value", "threshold": 0.05}, "value": 0.5},
                {"metric_name": "ValueDrift(...)", "config": {"column": c, "method": "Wasserstein distance (normed)", "threshold": 0.1}, "value": 0.3},
            ]}

    assert dr.drifted(Snap()) == (2, 0.4, [a, c])


def test_test_tail_takes_last_7_dates_of_test_only():
    dates = pd.to_datetime(pd.date_range("2021-01-01", periods=12, freq="D").repeat(2))
    df = pd.DataFrame({"prod_date": dates})
    test = pd.Series([False] * 4 + [True] * 20)
    got = dr.test_tail(df, test)
    assert len(got) == 14
    assert got["prod_date"].min() == pd.Timestamp("2021-01-06")
