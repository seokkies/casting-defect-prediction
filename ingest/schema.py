"""적재 전 검사(Pandera). 규칙은 타입, 라벨 0/1, 수치 열 음수 금지까지만 둔다.

열 이름은 원본을 소문자로 바꾼 것이다. NULL은 molten_capacity만 허용한다(결정 2026-12-10).
6단계 수집기도 split_valid를 그대로 쓴다.
"""

import pandas as pd
import pandera.pandas as pa

TEXT_COLUMNS = ["line_unit", "production", "timestamp", "date"]
MEASURE_COLUMNS = [
    "mold_temperature", "facility_cycletime", "production_cycletime", "mechanical_strength",
    "molten_capacity", "injection_pressure", "sleeve_temperature", "top_temp1", "top_temp2",
    "top_temp3", "top_temp4", "bottom_temp1", "bottom_temp2", "bottom_temp3", "bottom_temp4",
    "biscuit_thickness", "cooling_water_temp",
]
NULLABLE = {"molten_capacity"}

SCHEMA = pa.DataFrameSchema(
    {
        **{c: pa.Column(str) for c in TEXT_COLUMNS},
        "production_count": pa.Column(int, pa.Check.ge(0), coerce=True),
        **{c: pa.Column(float, pa.Check.ge(0), nullable=c in NULLABLE, coerce=True)
           for c in MEASURE_COLUMNS},
        "passorfail": pa.Column(float, pa.Check.isin([0, 1]), coerce=True),
    },
    strict=False,  # 타임라인 4열 등 다른 열은 그대로 지나간다
)


def split_valid(df: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """(통과한 행, 걸린 행). 걸린 행에는 failed_rules 열('열:검사; ...')이 붙는다.

    행을 가릴 수 없는 실패(열이 없음, 열 전체 타입 변환 실패)는 적재를 멈추도록 그대로 올린다.
    """
    try:
        return SCHEMA.validate(df, lazy=True), df.iloc[0:0].assign(failed_rules=pd.Series(dtype=str))
    except pa.errors.SchemaErrors as err:
        cases = err.failure_cases
        if cases["index"].isna().any():
            raise
    rules = (
        cases.assign(rule=cases["column"].astype(str) + ":" + cases["check"].astype(str))
        .groupby("index")["rule"]
        .agg(lambda s: "; ".join(sorted(set(s))))
    )
    bad_mask = df.index.isin(rules.index)
    valid = SCHEMA.validate(df[~bad_mask])
    bad = df[bad_mask].assign(failed_rules=rules.reindex(df.index[bad_mask]).to_numpy())
    return valid, bad
