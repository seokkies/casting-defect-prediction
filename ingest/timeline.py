"""원본 행에 row_no, prod_date, clock_time, shot_ts 네 열을 붙인다.

원본의 timestamp 열에는 날짜 라벨이, date 열에는 H:MM:SS 시각이 들어 있다(열 이름이 서로 바뀌어 있다).
두 열은 서로 맞지 않아서 그대로 붙인 시각은 쓰지 않는다. shot_ts는 첫 행의 날짜+시각에서 시작해
앞 행과의 시각 차이(24시간으로 나눈 나머지)를 차례로 더한 값이다. 실제 달력 시각이 아니라
샷 간격을 보존한 재구성 값이다.
"""

import pandas as pd

DAY_SECONDS = 86_400
TZ = "Asia/Seoul"


def clock_gaps(clock_time: pd.Series) -> pd.Series:
    """파일 순서로 앞 행과의 시각 차이(초, 24시간 나머지). 첫 행은 0."""
    seconds = pd.to_timedelta(clock_time, errors="raise").dt.total_seconds()
    if seconds.isna().any():
        raise ValueError("date(시각) 열에 빈 값이 있다")
    return (seconds.diff().fillna(0) % DAY_SECONDS).astype("int64")


def add_timeline(df: pd.DataFrame) -> pd.DataFrame:
    """df는 원본 파일 순서 그대로여야 한다. 원본 열은 건드리지 않고 네 열을 덧붙인 사본을 돌려준다."""
    out = df.reset_index(drop=True).copy()
    out["row_no"] = pd.RangeIndex(1, len(out) + 1)
    out["prod_date"] = pd.to_datetime(out["timestamp"], format="%Y-%m-%d").dt.date
    out["clock_time"] = out["date"]
    if len(out) == 0:
        out["shot_ts"] = pd.Series(dtype=f"datetime64[ns, {TZ}]")
        return out
    start = pd.Timestamp(f"{out.loc[0, 'timestamp']} {out.loc[0, 'date']}", tz=TZ)
    out["shot_ts"] = start + pd.to_timedelta(clock_gaps(out["date"]).cumsum(), unit="s")
    return out
