"""mart.fct_shot_features를 읽고 docs/problem_definition.md 3절대로 학습·검증·시험을 나눈다. 피처 묶음도 여기서 정한다."""

import numpy as np
import pandas as pd
from sklearn.model_selection import TimeSeriesSplit

N_SPLITS = 5  # 검증 구간 = 학습 구간 TimeSeriesSplit(5) 마지막 겹(docs/problem_definition.md 3절)
TEST_DAYS = 14  # 시험 구간 = 마지막 14개 날짜(prod_date가 마지막 날짜에서 13일 전 이후)

PROCESS = [
    "mold_temperature", "facility_cycle_time", "production_cycle_time", "mechanical_strength",
    "molten_capacity", "injection_pressure", "sleeve_temperature", "top_temp1", "top_temp2",
    "top_temp3", "bottom_temp1", "bottom_temp2", "bottom_temp3", "biscuit_thickness",
    "cooling_water_temp",
]
# top_temp3·bottom_temp3은 top_temp2·bottom_temp2로 값이 정해지는 중복 열이라 뺀다(problem_definition 5절)
DUPLICATE = ["top_temp3", "bottom_temp3"]
ROLL_SUFFIX = ["_roll_mean", "_roll_std", "_diff"]


def feature_list(rolling: bool, mechanical: bool) -> list[str]:
    base = [c for c in PROCESS if c not in DUPLICATE and (mechanical or c != "mechanical_strength")]
    cols = ["production_count", "molten_capacity_missing", *base]
    if rolling:
        cols += [f"{c}{s}" for c in base for s in ROLL_SUFFIX]
    return cols


def load(schema: str = "mart") -> pd.DataFrame:
    from ingest.db import connect  # psycopg는 pipeline 컨테이너에만 있다

    with connect() as conn, conn.cursor() as cur:
        cur.execute(f"select * from {schema}.fct_shot_features order by row_no")
        df = pd.DataFrame(cur.fetchall(), columns=[c.name for c in cur.description])
    df["prod_date"] = pd.to_datetime(df["prod_date"])
    num = df.columns.drop(["row_no", "prod_date", "shot_ts"])
    df[num] = df[num].astype("float64")  # shap 0.51은 nullable dtype을 못 받는다
    df["is_defect"] = df["is_defect"].astype(int)
    return df


def split(df: pd.DataFrame) -> dict:
    """{'train','fit','valid','test'} 불리언 마스크와 경계 값. fit = 학습 구간에서 검증 구간을 뺀 앞부분."""
    df = df.sort_values("row_no")
    dates = np.sort(df["prod_date"].unique())
    test_start = dates[-TEST_DAYS]
    test = (df["prod_date"] >= test_start).to_numpy()
    train_idx = np.flatnonzero(~test)
    fit_pos, val_pos = list(TimeSeriesSplit(n_splits=N_SPLITS).split(train_idx))[-1]
    fit = np.zeros(len(df), bool)
    valid = np.zeros(len(df), bool)
    fit[train_idx[fit_pos]] = True
    valid[train_idx[val_pos]] = True
    rn = df["row_no"].to_numpy()
    bounds = {
        "test_start_date": str(pd.Timestamp(test_start).date()),
        "train_rows": int((~test).sum()), "fit_rows": int(fit.sum()), "valid_rows": int(valid.sum()),
        "test_rows": int(test.sum()),
        "fit_row_no_max": int(rn[fit].max()), "valid_row_no_min": int(rn[valid].min()),
        "valid_row_no_max": int(rn[valid].max()), "test_row_no_min": int(rn[test].min()),
        "valid_first_date": str(df["prod_date"][valid].min().date()),
        "valid_last_date": str(df["prod_date"][valid].max().date()),
    }
    return {"train": ~test, "fit": fit, "valid": valid, "test": test, "bounds": bounds}


def cv_folds(n_train: int):
    """학습 구간 안 TimeSeriesSplit(5) 겹(위치 인덱스). 마지막 겹이 검증 구간이다."""
    return list(TimeSeriesSplit(n_splits=N_SPLITS).split(np.arange(n_train)))
