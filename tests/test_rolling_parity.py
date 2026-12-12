"""features/rolling.py가 dbt int_shot_rolling(ci 타깃, 합성 데이터)과 같은 값을 내는지 본다.

먼저 합성 CSV를 ci_raw에 넣고 `dbt build --target ci`를 돌려 둔다.
기준: 소수 6자리(절대 오차 5e-7 미만), NULL 위치도 같아야 한다.
"""

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("psycopg")  # pipeline 컨테이너에만 있다

from features.rolling import rolling_features
from ingest.db import connect
from training.data import PROCESS, ROLL_SUFFIX


def _read(sql):
    with connect() as conn, conn.cursor() as cur:
        cur.execute(sql)
        return pd.DataFrame(cur.fetchall(), columns=[c.name for c in cur.description])


def test_rolling_matches_dbt():
    stg = _read("select * from ci_staging.stg_shots order by row_no")
    mart = _read("select * from ci_mart.fct_shot_features order by row_no")
    assert len(stg) == len(mart) > 100
    stg[PROCESS] = stg[PROCESS].astype("float64")
    py = rolling_features(stg, PROCESS)
    cols = [f"{c}{s}" for c in PROCESS for s in ROLL_SUFFIX]
    sql = mart[cols].astype("float64").to_numpy()
    got = py[cols].to_numpy()
    assert np.array_equal(np.isnan(sql), np.isnan(got)), "NULL 위치가 다르다"
    ok = ~np.isnan(sql)
    worst = np.max(np.abs(sql[ok] - got[ok]))
    assert worst < 5e-7, f"최대 차이 {worst}"


def test_constant_window_std_is_zero():
    # pandas rolling().std()가 SQL과 어긋나는 경우: 창 값이 모두 같을 때
    df = pd.DataFrame({"row_no": range(1, 12), "x": [123.4] * 11})
    r = rolling_features(df, ["x"])
    assert np.nanmax(np.abs(r["x_roll_std"].to_numpy())) < 5e-7
