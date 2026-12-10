import json
from pathlib import Path

from scripts.check_raw import COLUMNS, EXPECTED, compare, line_ending, main, measure
from tests.fixtures.make_synthetic import GAP_ROW, N_ROWS

SYNTH = Path(__file__).parent / "fixtures" / "synthetic_shots.csv"


def test_measure_synthetic():
    m = measure(SYNTH.read_bytes())
    assert (m["n_rows"], m["n_cols"]) == (N_ROWS, 23)
    assert m["columns"] == COLUMNS
    assert m["file_bom"] is False and m["file_ascii_only"] is True
    assert m["label_missing"] == 1
    assert m["other_missing_row_nos"] == [GAP_ROW]
    assert len(m["other_missing_columns"]) == 12
    assert m["constant_numeric_columns"] == ["top_temp4", "bottom_temp4"]
    assert m["sorted_by_date_count"] is True
    assert m["production_count_restarts_per_date"] is True
    assert m["midnight_wraps"] >= 1
    assert m["shot_ts_increasing"] is True and m["shot_ts_duplicates"] == 0
    assert sum(d["rows"] for d in m["daily"]) == N_ROWS
    # test_rows는 라벨 결측 행까지 센 시험 구간 행 수, train_rows는 라벨 있는 학습 행 수
    assert m["test_rows"] - m["test_label_missing"] + m["train_rows"] == m["labeled_rows"] == N_ROWS - 1


def test_compare_flags_only_changed_items():
    m = {key: expected for key, _, expected in EXPECTED}
    assert not any(not r["ok"] for r in compare(m))
    m["test_defects"] = 471
    bad = [r["key"] for r in compare(m) if not r["ok"]]
    assert bad == ["test_defects"]


def test_unsorted_and_bad_columns_are_caught():
    lines = SYNTH.read_text().splitlines()
    swapped = "\n".join([lines[0], lines[2], lines[1], *lines[3:]]) + "\n"
    assert measure(swapped.encode())["sorted_by_date_count"] is False

    renamed = SYNTH.read_bytes().replace(b"PassOrFail", b"pass_or_fail", 1)
    m = measure(renamed)
    assert sum(not r["ok"] for r in compare(m)) > 20  # 열이 다르면 나머지 항목도 전부 불일치


def test_main_writes_outputs(tmp_path, capsys):
    code = main([str(SYNTH), "--out-dir", str(tmp_path)])
    last = capsys.readouterr().out.strip().splitlines()[-1]
    data = json.loads((tmp_path / "data_check.json").read_text(encoding="utf-8"))
    assert code == 1 and last == f"mismatch: {data['mismatch']}" and data["mismatch"] > 0
    assert (tmp_path / "data_check.md").stat().st_size > 0
    assert data["source_file"] == SYNTH.name  # 절대경로를 남기지 않는다


def test_line_ending():
    assert line_ending(b"a,b\r\n1,2\r\n") == "CRLF"
    assert line_ending(b"a,b\n1,2\n") == "LF"
    assert line_ending(b"a,b\r\n1,2\n") == "섞임"
