"""sql/*.sql을 이름 순으로 실행해 reports/sql/<파일이름>.csv로 저장한다(pipeline 컨테이너).

결과에 shots·defects 열이 있으면 불량률의 95% Wilson 구간(ci_low, ci_high)을 붙인다.
"높다"는 두 구간이 겹치지 않을 때만 쓴다.

사용: python scripts/run_sql.py
"""

import math
import sys
from pathlib import Path

import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

ROOT = Path(__file__).resolve().parents[1]
SQL_DIR = ROOT / "sql"
OUT_DIR = ROOT / "reports" / "sql"
Z95 = 1.959963984540054  # 표준정규 97.5% 분위수
FORBIDDEN = {"row_no", "shot_ts"}  # 샷 단위 행이 나가지 않게


def wilson(defects, shots, z=Z95):
    """Wilson 점수 구간 (하한, 상한). shots가 0이면 (nan, nan)."""
    if shots == 0:
        return math.nan, math.nan
    p = defects / shots
    denom = 1 + z * z / shots
    center = (p + z * z / (2 * shots)) / denom
    half = z * math.sqrt(p * (1 - p) / shots + z * z / (4 * shots * shots)) / denom
    return center - half, center + half


def add_wilson(df: pd.DataFrame) -> pd.DataFrame:
    if {"shots", "defects"} <= set(df.columns):
        ci = [wilson(int(d), int(n)) for d, n in zip(df["defects"], df["shots"])]
        df["ci_low"], df["ci_high"] = zip(*ci) if ci else ([], [])
    return df


def query(sql_path: Path) -> pd.DataFrame:
    # psycopg는 pipeline 컨테이너에만 있다. wilson()은 호스트 테스트에서도 쓴다
    from ingest.db import connect

    with connect() as conn, conn.cursor() as cur:
        cur.execute(sql_path.read_text(encoding="utf-8"))
        cols = [c.name for c in cur.description]
        df = pd.DataFrame(cur.fetchall(), columns=cols)
    bad = FORBIDDEN & set(df.columns)
    if bad:
        raise ValueError(f"{sql_path.name}: 샷 단위 열 {sorted(bad)}이 결과에 있다")
    # numeric(Decimal) 열을 float으로
    for c in df.columns:
        if df[c].map(lambda v: type(v).__name__ == "Decimal").any():
            df[c] = df[c].astype(float)
    return add_wilson(df)


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for path in sorted(SQL_DIR.glob("*.sql")):
        df = query(path)
        out = OUT_DIR / f"{path.stem}.csv"
        df.to_csv(out, index=False, float_format="%.6g", lineterminator="\n")
        print(f"{path.name} -> reports/sql/{out.name} ({len(df)}행)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
