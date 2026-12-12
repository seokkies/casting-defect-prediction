"""원본과 같은 23열·같은 형식의 합성 500행을 만든다. 값은 모두 난수이고 원본에서 가져오지 않는다.

형식에서 맞춘 것: 날짜 라벨(timestamp), H:MM:SS 시각(date)과 0시 넘김, 라벨마다 1부터 다시 세는
production_count, molten_capacity 일부 결측, 라벨과 수치 열 11개만 빈 행 하나, 상수 열 둘.

사용: .venv/Scripts/python.exe tests/fixtures/make_synthetic.py   -> tests/fixtures/synthetic_shots.csv, sample_shot.json
"""

import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1]))

from scripts.check_raw import COLUMNS, GAP_ROW_COLUMNS

N_ROWS = 500
GAP_ROW = 120  # 라벨과 수치 열 11개가 빈 행(파일 순서, 1부터)
SEED = 20261208


def make(n_rows: int = N_ROWS, seed: int = SEED) -> pd.DataFrame:
    rng = np.random.default_rng(seed)

    # 날짜 라벨 8개에 행을 나눈다. 라벨은 하루씩 건너뛰기도 한다
    counts = rng.multinomial(n_rows - 8, np.full(8, 1 / 8)) + 1
    days = pd.Timestamp("2030-03-02") + pd.to_timedelta(np.cumsum(rng.integers(1, 3, 8)), unit="D")
    labels = np.repeat(days.strftime("%Y-%m-%d"), counts)
    production_count = np.concatenate([np.arange(1, c + 1) for c in counts])

    # 시각은 라벨과 상관없이 이어진다. 18시 근처에서 시작해 중간에 0시를 넘긴다
    gaps = rng.integers(70, 160, n_rows)
    gaps[0] = 0
    seconds = (18 * 3600 + int(rng.integers(0, 1800)) + np.cumsum(gaps)) % 86_400
    clock = [f"{s // 3600}:{s % 3600 // 60:02d}:{s % 60:02d}" for s in seconds]

    def ints(lo, hi):
        return rng.integers(lo, hi, n_rows).astype("float64")

    df = pd.DataFrame({
        "line_unit": "line_s1",
        "production": "SynthPart",
        "timestamp": labels,
        "date": clock,
        "production_count": production_count,
        "mold_temperature": ints(500, 620),
        "facility_CycleTime": ints(40, 300),
        "production_CycleTime": ints(45, 310),
        "mechanical_strength": ints(70, 95),
        "molten_capacity": ints(5, 600),
        "injection_pressure": ints(100, 700),
        "sleeve_temperature": ints(100, 1000),
        "top_temp1": ints(60, 2000),
        "top_temp2": ints(60, 2000),
        "top_temp3": ints(200, 2000),
        "top_temp4": 1700,
        "bottom_temp1": ints(60, 800),
        "bottom_temp2": ints(60, 2000),
        "bottom_temp3": ints(160, 2000),
        "bottom_temp4": 1900,
        "biscuit_thickness": ints(100, 500),
        "cooling_water_temp": ints(5, 70),
        "PassOrFail": (rng.random(n_rows) < 0.05).astype("float64"),
    })
    missing_mc = rng.random(n_rows) < 0.2
    missing_mc[GAP_ROW - 1] = False  # 빈 행은 원본처럼 molten_capacity가 채워져 있다
    df.loc[missing_mc, "molten_capacity"] = np.nan
    df.loc[GAP_ROW - 1, ["PassOrFail", *GAP_ROW_COLUMNS]] = np.nan
    assert list(df.columns) == COLUMNS
    return df


def write(path: Path = HERE / "synthetic_shots.csv") -> Path:
    # 원본처럼 정수는 소수점 없이 쓴다(결측 열이 float이 되므로 Int64로 바꿔 쓴다)
    df = make()
    num = df.select_dtypes("number").columns
    df[num] = df[num].astype("Int64")
    df.to_csv(path, index=False, lineterminator="\n")
    return path


def write_sample_shot(path: Path = HERE / "sample_shot.json", row_no: int = 1) -> Path:
    """/predict 요청 예시. 합성 데이터의 한 행을 raw.shot_readings 열 이름으로, shot_ts는 ingest/timeline.py로 만든다."""
    from features.staging import RAW_COLUMNS
    from ingest.timeline import add_timeline

    df = make()
    df.columns = df.columns.str.lower()
    r = add_timeline(df).loc[row_no - 1]
    body = {"row_no": int(r["row_no"]), "shot_ts": r["shot_ts"].isoformat(),
            **{c: (None if pd.isna(r[c]) else int(r[c]) if c == "production_count" else float(r[c])) for c in RAW_COLUMNS}}
    path.write_text(json.dumps(body, indent=2) + "\n", encoding="utf-8", newline="\n")
    return path


if __name__ == "__main__":
    print(write())
    print(write_sample_shot())
