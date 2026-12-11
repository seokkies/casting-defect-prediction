"""README에서 "높다"고 쓴 다섯 비교를 날짜 묶음 부트스트랩으로 다시 본다(pipeline 컨테이너).

Wilson 구간(run_sql.py)은 샷을 독립으로 보지만 같은 날 샷끼리 묶여 있다. 학습 구간 날짜 라벨 50개를
복원 추출(B=2000, seed 20261209)해 불량률과 차이의 95% 백분위 구간을 낸다. 구간 경계는 02 결과 CSV에서 읽는다.
비교 묶음은 부트스트랩을 돌리기 전에 README의 다섯 비교로 정했다. 보정 없이 비교마다 95% 구간만 낸다.

사용: python scripts/bootstrap_sql_compare.py   (run_sql.py 다음에)
출력: reports/bootstrap_compare.csv (집계만)
"""

import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from scripts.run_sql import wilson

B, SEED = 2000, 20261209
OUT = ROOT / "reports" / "bootstrap_compare.csv"
COLS = ["prod_date", "is_defect", "injection_pressure", "cooling_water_temp", "bottom_temp1",
        "molten_capacity", "production_count"]


def load_train() -> pd.DataFrame:
    from ingest.db import connect

    with connect() as conn, conn.cursor() as cur:
        cur.execute(f"select {', '.join(COLS)} from mart.fct_shot_features "
                    "where prod_date < date '2021-09-28' order by row_no")
        return pd.DataFrame(cur.fetchall(), columns=COLS).astype({c: float for c in COLS[2:]})


def main() -> int:
    tr = load_train()
    q = pd.read_csv(ROOT / "reports" / "sql" / "02_defect_by_decile.csv")

    def edge(var, decile, col):
        return q[(q.variable == var) & (q.decile == decile)][col].item()

    ip, cw = edge("injection_pressure", 1, "bin_max"), edge("cooling_water_temp", 1, "bin_max")
    groups = {
        "injection_pressure D01": tr.injection_pressure <= ip,
        "injection_pressure D02-D10": tr.injection_pressure > ip,
        "cooling_water_temp D01": tr.cooling_water_temp <= cw,
        "cooling_water_temp D02-D10": tr.cooling_water_temp > cw,
        "bottom_temp1 D01": tr.bottom_temp1 <= edge("bottom_temp1", 1, "bin_max"),
        "bottom_temp1 D10": tr.bottom_temp1 >= edge("bottom_temp1", 10, "bin_min"),
        "molten_capacity D10": tr.molten_capacity >= edge("molten_capacity", 10, "bin_min"),
        "molten_capacity missing": tr.molten_capacity.isna(),
        "production_count 501-1000": tr.production_count.between(501, 1000),
        "production_count 101-200": tr.production_count.between(101, 200),
    }
    pairs = [
        ("injection_pressure D01", "injection_pressure D02-D10"),
        ("cooling_water_temp D01", "cooling_water_temp D02-D10"),
        ("bottom_temp1 D01", "bottom_temp1 D10"),
        ("molten_capacity D10", "molten_capacity missing"),
        ("production_count 501-1000", "production_count 101-200"),
    ]

    dates = tr.prod_date.unique()  # row_no 순 첫 등장 순서
    agg = {k: tr[m].groupby("prod_date").is_defect.agg(["size", "sum"]).reindex(dates, fill_value=0).values
           for k, m in groups.items()}
    idx = np.random.default_rng(SEED).integers(0, len(dates), size=(B, len(dates)))

    def boot_rate(arr):
        return arr[idx, 1].sum(1) / arr[idx, 0].sum(1)

    rows = []
    for a, b in pairs:
        row = {"comparison": f"{a} vs {b}", "dates": len(dates), "B": B, "seed": SEED}
        for side, k in (("a", a), ("b", b)):
            n, x = int(agg[k][:, 0].sum()), int(agg[k][:, 1].sum())
            r = boot_rate(agg[k])
            row |= {f"group_{side}": k, f"shots_{side}": n, f"defects_{side}": x, f"rate_{side}": x / n,
                    f"wilson_low_{side}": wilson(x, n)[0], f"wilson_high_{side}": wilson(x, n)[1],
                    f"boot_low_{side}": np.percentile(r, 2.5), f"boot_high_{side}": np.percentile(r, 97.5)}
        d = boot_rate(agg[a]) - boot_rate(agg[b])
        row |= {"diff": row["rate_a"] - row["rate_b"],
                "diff_boot_low": np.percentile(d, 2.5), "diff_boot_high": np.percentile(d, 97.5)}
        rows.append(row)

    out = pd.DataFrame(rows)
    out.to_csv(OUT, index=False, float_format="%.6g", lineterminator="\n")
    print(out[["comparison", "rate_a", "boot_low_a", "boot_high_a", "diff_boot_low", "diff_boot_high"]]
          .round(4).to_string(index=False))
    return 0


if __name__ == "__main__":
    sys.exit(main())
