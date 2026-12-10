"""원본 CSV를 다시 재서 저장소를 만들기 전에 원본을 처음 열어 잰 기대값과 비교한다.

결과는 docs/data_check.md(표)와 docs/data_check.json(다음 단계 코드가 읽는 값)에 쓰고,
기대값과 다른 항목 수를 마지막 줄에 `mismatch: <n>`으로 출력한다.

사용: .venv/Scripts/python.exe scripts/check_raw.py [CSV 경로] [--out-dir docs]
"""

import argparse
import io
import json
import sys
from datetime import timedelta
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from ingest.timeline import DAY_SECONDS, add_timeline

COLUMNS = [
    "line_unit", "production", "timestamp", "date", "production_count", "mold_temperature",
    "facility_CycleTime", "production_CycleTime", "mechanical_strength", "molten_capacity",
    "injection_pressure", "sleeve_temperature", "top_temp1", "top_temp2", "top_temp3", "top_temp4",
    "bottom_temp1", "bottom_temp2", "bottom_temp3", "bottom_temp4", "biscuit_thickness",
    "cooling_water_temp", "PassOrFail",
]
# 원본 925번째 행에서 라벨과 함께 비어 있는 수치 열 11개
GAP_ROW_COLUMNS = [
    "mechanical_strength", "injection_pressure", "sleeve_temperature", "top_temp1", "top_temp2",
    "top_temp3", "bottom_temp1", "bottom_temp2", "bottom_temp3", "biscuit_thickness",
    "cooling_water_temp",
]
TEST_DAYS = 14  # 마지막 날짜에서 13일 전 이후 = 마지막 14개 날짜

# 0단계 기대값 표(저장소를 만들기 전에 원본을 처음 열어 잰 값). (키, 항목 설명, 기대값)
EXPECTED = [
    ("file_bytes", "파일 크기(바이트)", 8_586_965),
    ("file_bom", "UTF-8 BOM 있음", False),
    ("file_utf8", "UTF-8로 읽힘", True),
    ("file_line_ending", "줄바꿈(모든 줄이 CRLF / LF / 섞임)", "CRLF"),
    ("file_ascii_only", "ASCII만", True),
    ("n_rows", "행 수", 73_612),
    ("n_cols", "열 수", 23),
    ("columns", "열 이름과 순서", COLUMNS),
    ("duplicate_rows", "완전 중복 행", 0),
    ("label_0", "PassOrFail = 0", 70_334),
    ("label_1", "PassOrFail = 1", 3_277),
    ("label_missing", "PassOrFail 결측", 1),
    ("line_unit_nunique", "line_unit 값 종류", 1),
    ("production_nunique", "production 값 종류", 1),
    ("constant_numeric_columns", "상수 수치 열", ["top_temp4", "bottom_temp4"]),
    ("molten_capacity_missing", "molten_capacity 결측", 16_316),
    ("other_missing_row_nos", "molten_capacity 말고 결측이 있는 행(파일 순서)", [925]),
    ("other_missing_columns", "그 행에서 비어 있는 열", sorted(["PassOrFail", *GAP_ROW_COLUMNS])),
    ("zero_mold_temperature", "mold_temperature 0 값", 420),
    ("zero_molten_capacity", "molten_capacity 0 값", 394),
    ("zero_mechanical_strength", "mechanical_strength 0 값", 116),
    ("top_temp2_max", "top_temp2 최댓값", 8_264),
    ("prod_date_min", "prod_date 처음", "2021-08-04"),
    ("prod_date_max", "prod_date 끝", "2021-10-11"),
    ("prod_date_nunique", "prod_date 개수", 64),
    ("rows_per_date_min", "날짜 라벨별 행 수 최소", 18),
    ("rows_per_date_max", "날짜 라벨별 행 수 최대", 1_928),
    ("sorted_by_date_count", "(날짜 라벨, production_count) 오름차순", True),
    ("gap_min_seconds", "시각 간격 최소(초, 24시간 나머지)", 70),
    ("gap_max_seconds", "시각 간격 최대(초)", 159),
    ("midnight_wraps", "0시 넘김", 97),
    ("shot_ts_increasing", "shot_ts가 row_no 순서로 증가", True),
    ("shot_ts_duplicates", "shot_ts 중복", 0),
    ("test_rows", "시험 구간 행 수", 11_717),
    ("test_defects", "시험 구간 불량 수", 472),
]


def _num(x):
    """numpy 스칼라를 JSON에 쓸 수 있는 파이썬 값으로."""
    return x.item() if hasattr(x, "item") else x


def line_ending(raw: bytes) -> str:
    """줄 끝을 바이트로 센다(Git Bash grep은 줄 끝 CR을 보이지 않게 처리해 LF로 잘못 잰 적이 있다)."""
    cr, lf, crlf = raw.count(b"\r"), raw.count(b"\n"), raw.count(b"\r\n")
    if lf and cr == lf == crlf:
        return "CRLF"
    if lf and cr == 0:
        return "LF"
    return "섞임"


def measure(raw: bytes) -> dict:
    m = {
        "file_bytes": len(raw),
        "file_bom": raw.startswith(b"\xef\xbb\xbf"),
        "file_line_ending": line_ending(raw),
        "file_ascii_only": raw.isascii(),
    }
    try:
        raw.decode("utf-8")
        m["file_utf8"] = True
    except UnicodeDecodeError:
        m["file_utf8"] = False

    df = pd.read_csv(io.BytesIO(raw))
    m["n_rows"], m["n_cols"] = df.shape
    m["columns"] = list(df.columns)
    if m["columns"] != COLUMNS:
        # 열이 다르면 아래 계산이 의미 없으므로 여기서 끝낸다(나머지 항목은 모두 mismatch로 잡힌다)
        return m

    m["duplicate_rows"] = int(df.duplicated().sum())
    label = df["PassOrFail"]
    m["label_0"] = int((label == 0).sum())
    m["label_1"] = int((label == 1).sum())
    m["label_missing"] = int(label.isna().sum())
    m["line_unit_nunique"] = int(df["line_unit"].nunique(dropna=False))
    m["production_nunique"] = int(df["production"].nunique(dropna=False))
    numeric = df.select_dtypes("number")
    m["constant_numeric_columns"] = [c for c in numeric if numeric[c].nunique(dropna=False) == 1]
    m["constant_values"] = {c: _num(numeric[c].iloc[0]) for c in m["constant_numeric_columns"]}
    m["molten_capacity_missing"] = int(df["molten_capacity"].isna().sum())

    others = df.drop(columns="molten_capacity").isna()
    other_rows = others.any(axis=1)
    m["other_missing_row_nos"] = [int(i) + 1 for i in df.index[other_rows]]
    m["other_missing_columns"] = sorted(others.columns[others[other_rows].any(axis=0)])

    for col in ("mold_temperature", "molten_capacity", "mechanical_strength"):
        m[f"zero_{col}"] = int((df[col] == 0).sum())
    m["top_temp2_max"] = _num(df["top_temp2"].max())

    t = add_timeline(df)
    per_date = t.groupby("prod_date").agg(rows=("row_no", "size"), defects=("PassOrFail", "sum"))
    m["prod_date_min"] = str(per_date.index.min())
    m["prod_date_max"] = str(per_date.index.max())
    m["prod_date_nunique"] = len(per_date)
    m["rows_per_date_min"] = int(per_date["rows"].min())
    m["rows_per_date_max"] = int(per_date["rows"].max())

    keys = list(zip(t["prod_date"], t["production_count"]))
    m["sorted_by_date_count"] = keys == sorted(keys)
    # 참고값: production_count가 라벨마다 1부터 그 라벨의 행 수까지 빠짐없이 세는가
    m["production_count_restarts_per_date"] = bool(
        (t["production_count"] == t.groupby("prod_date").cumcount() + 1).all()
    )

    seconds = pd.to_timedelta(t["clock_time"]).dt.total_seconds()
    raw_diff = seconds.diff().iloc[1:]
    gaps = raw_diff % DAY_SECONDS
    m["gap_min_seconds"] = int(gaps.min())
    m["gap_max_seconds"] = int(gaps.max())
    m["midnight_wraps"] = int((raw_diff < 0).sum())
    m["shot_ts_increasing"] = bool(t["shot_ts"].diff().iloc[1:].gt(pd.Timedelta(0)).all())
    m["shot_ts_duplicates"] = int(t["shot_ts"].duplicated().sum())
    m["shot_ts_first"] = t["shot_ts"].iloc[0].isoformat()
    m["shot_ts_last"] = t["shot_ts"].iloc[-1].isoformat()

    last = per_date.index.max()
    test_start = last - timedelta(days=TEST_DAYS - 1)
    is_test = t["prod_date"] >= test_start
    labeled = t["PassOrFail"].notna()
    m["test_start_date"] = str(test_start)
    m["test_first_row_no"] = int(t.loc[is_test, "row_no"].min())
    m["test_dates"] = int(t.loc[is_test, "prod_date"].nunique())
    m["test_rows"] = int(is_test.sum())
    m["test_defects"] = int(t.loc[is_test, "PassOrFail"].sum())
    m["test_label_missing"] = int((is_test & ~labeled).sum())
    m["train_rows"] = int((~is_test & labeled).sum())
    m["train_defects"] = int(t.loc[~is_test, "PassOrFail"].sum())
    m["labeled_rows"] = int(labeled.sum())
    m["daily"] = [
        {"prod_date": str(d), "rows": int(r.rows), "defects": int(r.defects),
         "defect_rate": round(r.defects / r.rows, 4)}
        for d, r in per_date.iterrows()
    ]
    return m


def compare(measured: dict) -> list[dict]:
    rows = []
    for key, label, expected in EXPECTED:
        got = measured.get(key, "(측정 못 함)")
        rows.append({"key": key, "item": label, "expected": expected, "measured": got,
                     "ok": got == expected})
    return rows


def _fmt(v) -> str:
    if isinstance(v, bool):
        return "예" if v else "아니오"
    if isinstance(v, int):
        return f"{v:,}"
    if isinstance(v, float) and v.is_integer():
        return f"{int(v):,}"
    if isinstance(v, list):
        return ", ".join(map(str, v))
    return str(v)


def write_markdown(path: Path, measured: dict, rows: list[dict], source_name: str) -> None:
    n_bad = sum(not r["ok"] for r in rows)
    lines = [
        "# 원본 확인 결과",
        "",
        (f"`scripts/check_raw.py`가 `{source_name}`를 다시 잰 값이다. 기대값은 저장소를 만들기 전에 원본을 처음 열어 잰 값이고, "
         "다르면 그 항목이 `불일치`로 표시된다."),
        "",
        f"불일치: {n_bad}건",
        "",
        "| 항목 | 기대값 | 측정값 | 결과 |",
        "|---|---|---|---|",
    ]
    for r in rows:
        mark = "일치" if r["ok"] else "불일치"
        lines.append(f"| {r['item']} | {_fmt(r['expected'])} | {_fmt(r['measured'])} | {mark} |")

    if "test_rows" in measured:
        lines += [
            "",
            "## 학습·시험 구간",
            "",
            (f"시험 구간은 `prod_date`가 {measured['test_start_date']} 이후인 행"
             f"(마지막 {measured['test_dates']}개 날짜)이다. 첫 `row_no`는 {measured['test_first_row_no']:,}이다."),
            "",
            "| 구간 | 라벨 있는 행 | 불량 |",
            "|---|---|---|",
            f"| 학습 | {measured['train_rows']:,} | {measured['train_defects']:,} |",
            f"| 시험 | {measured['test_rows'] - measured['test_label_missing']:,} | {measured['test_defects']:,} |",
            f"| 합계 | {measured['labeled_rows']:,} | {measured['train_defects'] + measured['test_defects']:,} |",
            "",
            (f"라벨 결측 {measured['label_missing']}행(시험 구간에 {measured['test_label_missing']}행)은 "
             "위 행 수에서 빠져 있다. 기대값 표의 시험 구간 행 수는 라벨 결측 행까지 센 값이다."),
            "",
            "## 참고값",
            "",
            f"- 상수 열의 값: {measured['constant_values']}",
            ("- production_count가 날짜 라벨마다 1부터 빠짐없이 센 번호인가: "
             f"{_fmt(measured['production_count_restarts_per_date'])}"),
            (f"- shot_ts 처음과 끝: {measured['shot_ts_first']} ~ {measured['shot_ts_last']}"
             " (샷 간격을 이어 붙인 재구성 값이라 실제 달력 시각이 아니다)"),
            "",
            "## 날짜 라벨별 행 수와 불량",
            "",
            "| prod_date | 행 | 불량 | 불량률 |",
            "|---|---|---|---|",
        ]
        lines += [f"| {d['prod_date']} | {d['rows']:,} | {d['defects']:,} | {d['defect_rate']:.2%} |"
                  for d in measured["daily"]]
    path.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("csv", nargs="?", default=str(ROOT / "data/raw/Investment_Casting.csv"))
    ap.add_argument("--out-dir", default=str(ROOT / "docs"))
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")  # Git Bash에서 한글이 깨지지 않게

    src = Path(args.csv)
    measured = measure(src.read_bytes())
    rows = compare(measured)
    out = Path(args.out_dir)
    out.mkdir(parents=True, exist_ok=True)
    n_bad = sum(not r["ok"] for r in rows)
    payload = {"source_file": src.name, "mismatch": n_bad, "checks": rows, "measured": measured}
    (out / "data_check.json").write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
                                         encoding="utf-8")
    write_markdown(out / "data_check.md", measured, rows, src.name)

    for r in rows:
        if not r["ok"]:
            print(f"불일치 {r['key']}: 기대 {r['expected']!r}, 측정 {r['measured']!r}")
    print(f"mismatch: {n_bad}")
    return 0 if n_bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
