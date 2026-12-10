"""CSV 헤더의 모든 열과 timeline.py가 붙이는 네 열이 데이터 사전 표에 있는지 본다.

사전 표의 첫 칸에 `열 이름`(백틱)으로 적힌 것을 열로 본다. 마지막 줄에 `missing: <n>`을 출력한다.

사용: .venv/Scripts/python.exe scripts/check_dictionary.py [CSV 경로] [--dictionary docs/data_dictionary.md]
"""

import argparse
import csv
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
TIMELINE_COLUMNS = ["row_no", "prod_date", "clock_time", "shot_ts"]  # docs/decisions.md 시간 열
ROW_NAME = re.compile(r"^\|\s*`([^`]+)`\s*\|")


def csv_header(path: Path) -> list[str]:
    with path.open(newline="", encoding="utf-8") as f:
        return next(csv.reader(f))


def dictionary_names(text: str) -> set[str]:
    return {m.group(1) for line in text.splitlines() if (m := ROW_NAME.match(line.strip()))}


def missing_columns(header: list[str], text: str) -> list[str]:
    names = dictionary_names(text)
    return [c for c in [*header, *TIMELINE_COLUMNS] if c not in names]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("csv", nargs="?", default=str(ROOT / "data/raw/Investment_Casting.csv"))
    ap.add_argument("--dictionary", default=str(ROOT / "docs/data_dictionary.md"))
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")

    header = csv_header(Path(args.csv))
    missing = missing_columns(header, Path(args.dictionary).read_text(encoding="utf-8"))
    print(f"검사한 열 {len(header) + len(TIMELINE_COLUMNS)}개 (CSV {len(header)} + 시간 열 {len(TIMELINE_COLUMNS)})")
    for c in missing:
        print(f"사전에 없음: {c}")
    print(f"missing: {len(missing)}")
    return 0 if not missing else 1


if __name__ == "__main__":
    sys.exit(main())
