"""서빙용 staging 변환. dbt 매크로 shot_columns(dbt/macros/shot_columns.sql)와 같은 규칙을 파이썬으로 한다.

- facility_cycletime, production_cycletime → facility_cycle_time, production_cycle_time
- molten_capacity_missing = 원래 molten_capacity가 빈칸이면 1(0이던 행은 0)
- mold_temperature 0, molten_capacity 0 → NULL. mechanical_strength 0은 그대로

규칙을 바꾸면 dbt 매크로도 같이 바꾼다. tests/test_rolling_parity.py가 ci 타깃 mart와 값을 맞춰 본다.
중복 열 top_temp3·bottom_temp3과 상수 열은 모델 피처에 없어서 받지 않는다(training/data.py feature_list).
"""

import numpy as np
import pandas as pd

# 모델 피처를 만드는 데 필요한 raw 열(raw.shot_readings 이름)
RAW_COLUMNS = [
    "production_count", "mold_temperature", "facility_cycletime", "production_cycletime",
    "mechanical_strength", "molten_capacity", "injection_pressure", "sleeve_temperature",
    "top_temp1", "top_temp2", "bottom_temp1", "bottom_temp2", "biscuit_thickness", "cooling_water_temp",
]
RENAME = {"facility_cycletime": "facility_cycle_time", "production_cycletime": "production_cycle_time"}
ZERO_TO_NULL = ["mold_temperature", "molten_capacity"]


def stage(raw: pd.DataFrame) -> pd.DataFrame:
    """RAW_COLUMNS가 든 행들 → stg_shots 이름과 값(float64). 다른 열(row_no 등)은 그대로 둔다."""
    df = raw.copy()
    df[RAW_COLUMNS] = df[RAW_COLUMNS].astype("float64")
    df["molten_capacity_missing"] = df["molten_capacity"].isna().astype("float64")
    df[ZERO_TO_NULL] = df[ZERO_TO_NULL].replace(0.0, np.nan)
    return df.rename(columns=RENAME)
