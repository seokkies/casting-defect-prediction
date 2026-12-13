"""Evidently 드리프트 리포트(pipeline 컨테이너, timescaledb가 떠 있어야 한다).

기준 = 학습 구간(mart.fct_shot_features, training/data.py split의 train).
비교 = staging.stg_shot_stream의 최근 1주(마지막 날짜 라벨에서 6일 전 이후). 비어 있으면 시험 구간의 마지막 7개 prod_date.
리포트는 reports/drift/drift_<기준일>.html(gitignore), 판정 결과는 reports/drift/summary.csv에 한 줄 추가한다.
기준일 = 비교 데이터의 마지막 prod_date.

사용: python monitoring/drift_report.py
"""

import sys
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import pandas as pd
from evidently import DataDefinition, Dataset, Report
from evidently.presets import DataDriftPreset

from ingest.db import connect
from training.data import feature_list, load, split

OUT = ROOT / "reports" / "drift"
SUMMARY = OUT / "summary.csv"
COLUMNS = feature_list(rolling=False, mechanical=True)  # 현재 샷 피처. 롤링 피처는 이 값들에서 나온다
WINDOW_DAYS = 7


def stream_window() -> pd.DataFrame:
    sql = f"""
        select prod_date, {", ".join(COLUMNS)} from staging.stg_shot_stream
        where prod_date > (select max(prod_date) from staging.stg_shot_stream) - {WINDOW_DAYS}
    """
    with connect() as conn, conn.cursor() as cur:
        cur.execute(sql)
        df = pd.DataFrame(cur.fetchall(), columns=[c.name for c in cur.description])
    df["prod_date"] = pd.to_datetime(df["prod_date"])
    return df


def test_tail(df: pd.DataFrame, test: pd.Series) -> pd.DataFrame:
    t = df.loc[test]
    last = sorted(t["prod_date"].unique())[-WINDOW_DAYS:]
    return t[t["prod_date"].isin(last)]


def drifted(snapshot) -> tuple[int, float, list[str]]:
    """(드리프트 열 수, 비율, 드리프트 열 이름). 열별 판정은 ValueDrift 결과의 value와 threshold로 본다."""
    metrics = snapshot.dict()["metrics"]
    count = next(m for m in metrics if m["metric_name"].startswith("DriftedColumnsCount"))
    names = []
    for m in metrics:
        cfg = m.get("config", {})
        if m["metric_name"].startswith("ValueDrift") and cfg.get("column") in COLUMNS:
            # p-value 계열(K-S 등)은 값이 threshold보다 작을 때, 거리 계열(Wasserstein 등)은 클 때 드리프트
            p_value = cfg.get("method", "").lower().endswith("p_value")
            v, thr = m["value"], cfg.get("threshold")
            if thr is not None and (v < thr if p_value else v >= thr):
                names.append(cfg["column"])
    return int(count["value"]["count"]), float(count["value"]["share"]), names


def main() -> int:
    df = load()
    s = split(df)
    ref = df.loc[s["train"], COLUMNS]
    cur = stream_window()
    source = "shot_stream"
    if cur.empty:
        cur = test_tail(df, s["test"])
        source = "test_last_7_dates"
    base_date = cur["prod_date"].max().date()

    dd = DataDefinition(numerical_columns=COLUMNS)
    snap = Report([DataDriftPreset()]).run(
        current_data=Dataset.from_pandas(cur[COLUMNS].astype("float64"), data_definition=dd),
        reference_data=Dataset.from_pandas(ref.astype("float64"), data_definition=dd),
    )
    OUT.mkdir(parents=True, exist_ok=True)
    html = OUT / f"drift_{base_date}.html"
    snap.save_html(str(html))

    n, share, names = drifted(snap)
    if len(names) != n:  # 열별 판정을 잘못 읽었으면 요약의 열 이름이 틀리므로 멈춘다
        raise RuntimeError(f"드리프트 열 수 {n}과 열별 판정 {names}이 다르다")
    row = pd.DataFrame([{
        "run_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "base_date": base_date, "source": source,
        "reference_rows": len(ref), "current_rows": len(cur),
        "current_first_date": cur["prod_date"].min().date(), "current_last_date": base_date,
        "n_columns": len(COLUMNS), "n_drifted": n, "drifted_share": round(share, 4),
        "drifted_columns": ";".join(names),
    }])
    row.to_csv(SUMMARY, mode="a", header=not SUMMARY.exists(), index=False)
    print(f"{source} {len(cur)}행(기준 {len(ref)}행), 드리프트 {n}/{len(COLUMNS)}열: {', '.join(names) or '없음'}")
    print(f"리포트 {html.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
