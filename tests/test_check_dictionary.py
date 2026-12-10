from pathlib import Path

from scripts.check_dictionary import TIMELINE_COLUMNS, csv_header, main, missing_columns

SYNTH = Path(__file__).parent / "fixtures" / "synthetic_shots.csv"


def _table(names):
    return "| 열 | 타입 |\n|---|---|\n" + "".join(f"| `{n}` | x |\n" for n in names)


def test_header_reads_crlf_and_23_columns():
    header = csv_header(SYNTH)
    assert len(header) == 23 and header[-1] == "PassOrFail"


def test_missing_counts_csv_and_timeline_columns(tmp_path):
    header = csv_header(SYNTH)
    full = _table([*header, *TIMELINE_COLUMNS])
    assert missing_columns(header, full) == []
    partial = _table([c for c in header if c != "date"] + TIMELINE_COLUMNS[:-1])
    assert missing_columns(header, partial) == ["date", "shot_ts"]
    # 표 밖 본문에 적힌 이름은 세지 않는다
    assert missing_columns(header, "본문에 `date`가 있다\n" + partial) == ["date", "shot_ts"]

    d = tmp_path / "dict.md"
    d.write_text(partial, encoding="utf-8")
    assert main([str(SYNTH), "--dictionary", str(d)]) == 1
