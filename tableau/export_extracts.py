"""Tableau에 연결할 집계 CSV를 tableau/extracts/에 쓴다(pipeline 컨테이너).

sql/의 쿼리를 그대로 다시 돌려서 reports/sql과 같은 숫자가 나가게 한다(둘 다 mart를 읽는다).
샷 단위 행(row_no·shot_ts)은 넣지 않는다. pred_vs_actual_daily.csv는 4단계 training.train이 쓴
data/processed/test_predictions.csv(시험 구간 샷별 예측, gitignore)를 날짜 라벨별로 묶는다.

사용: python tableau/export_extracts.py
"""

import sys
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.run_sql import FORBIDDEN, query

OUT_DIR = ROOT / "tableau" / "extracts"
PRED = ROOT / "data" / "processed" / "test_predictions.csv"

# 대시보드에 보일 이름. 뜻은 KAMP 가이드북 p.7 표 1(docs/data_dictionary.md)
LABEL_KO = {
    "mold_temperature": "용융온도",
    "facility_cycle_time": "설비 사이클 시간",
    "production_cycle_time": "생산 사이클 시간",
    "mechanical_strength": "형체력",
    "molten_capacity": "용탕량",
    "injection_pressure": "주입 압력",
    "sleeve_temperature": "슬리브 온도",
    "top_temp1": "상금형온도 1",
    "top_temp2": "상금형온도 2",
    "top_temp3": "상금형온도 3",
    "bottom_temp1": "하금형온도 1",
    "bottom_temp2": "하금형온도 2",
    "bottom_temp3": "하금형온도 3",
    "biscuit_thickness": "비스킷 두께",
    "cooling_water_temp": "냉각수 온도",
}

EXTRACTS = {
    "daily_defect.csv": "01a_defect_by_prod_date.sql",  # 전체 기간, split 열로 학습·시험 구분
    "decile_defect.csv": "02_defect_by_decile.sql",  # 학습 구간
    "count_position_defect.csv": "04_defect_by_count_position.sql",  # 학습 구간
}


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    for name, sql in EXTRACTS.items():
        df = query(ROOT / "sql" / sql)
        if "variable" in df.columns:
            df.insert(1, "variable_ko", df["variable"].map(LABEL_KO))
            assert df["variable_ko"].notna().all(), "LABEL_KO에 없는 변수"
        assert not FORBIDDEN & set(df.columns)
        # 엑셀로 열어도 한글이 깨지지 않게 BOM을 붙인다
        df.to_csv(OUT_DIR / name, index=False, float_format="%.6g", encoding="utf-8-sig", lineterminator="\n")
        print(f"{sql} -> tableau/extracts/{name} ({len(df)}행)")
    if not PRED.exists():
        print(f"{PRED.relative_to(ROOT)} 없음: python -m training.train을 먼저 돌린다", file=sys.stderr)
        return 1
    daily = pred_vs_actual_daily(pd.read_csv(PRED))
    daily.to_csv(
        OUT_DIR / "pred_vs_actual_daily.csv", index=False, float_format="%.6g", encoding="utf-8-sig", lineterminator="\n"
    )
    print(f"test_predictions.csv -> tableau/extracts/pred_vs_actual_daily.csv ({len(daily)}행)")
    return 0


def pred_vs_actual_daily(pred: pd.DataFrame) -> pd.DataFrame:
    """시험 구간 날짜 라벨별 실제 불량 수, 경보 수(비용비 10 임계값), 평균 예측 확률."""
    g = pred.groupby("prod_date")
    out = pd.DataFrame({
        "shots": g.size(), "defects": g["is_defect"].sum(), "alarms": g["alarm"].sum(),
        "alarms_on_defects": g.apply(lambda d: int((d["alarm"] & d["is_defect"]).sum()), include_groups=False),
        "mean_probability": g["probability"].mean(),
    }).reset_index()
    out["defect_rate"] = out["defects"] / out["shots"]
    return out


if __name__ == "__main__":
    sys.exit(main())
