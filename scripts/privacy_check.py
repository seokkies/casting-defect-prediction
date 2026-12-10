"""커밋할 파일에 개인정보가 섞였는지 찾는다. 하나라도 있으면 종료 코드 1.

찾는 것: 이메일 주소(GitHub noreply 제외), 010- 휴대폰 번호, 사용자 폴더 절대경로,
.privacy_patterns.txt(저장소 루트, 커밋 안 함)에 적힌 문자열(대소문자 무시, 빈 줄과 # 줄은 무시).

사용: .venv/Scripts/python.exe scripts/privacy_check.py         # 스테이징한 파일
      .venv/Scripts/python.exe scripts/privacy_check.py --all   # git ls-files 전체
파일 내용은 작업 폴더가 아니라 git 인덱스(스테이징된 내용)에서 읽는다.
결과에는 파일과 줄 번호, 종류만 찍고 찾은 문자열은 찍지 않는다(로그에 다시 남지 않게).
"""

import argparse
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PATTERN_FILE = ROOT / ".privacy_patterns.txt"
# 패턴 문자열이 들어 있을 수밖에 없는 파일
SKIP = {"scripts/privacy_check.py", ".pre-commit-config.yaml"}

EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
NOREPLY = "@users.noreply.github.com"
RULES = [
    ("휴대폰 번호", re.compile(r"(?<![0-9])010-?[0-9]{3,4}-?[0-9]{4}(?![0-9])")),
    ("사용자 폴더 경로", re.compile(r"[A-Za-z]:[\\/]+Users[\\/]|/c/Users/|/Users/[^/\s]+/", re.IGNORECASE)),
]


def load_patterns() -> list[str] | None:
    if not PATTERN_FILE.exists():
        return None
    lines = PATTERN_FILE.read_text(encoding="utf-8").splitlines()
    return [s.strip().lower() for s in lines if s.strip() and not s.strip().startswith("#")]


def scan_text(text: str, patterns: list[str]) -> list[tuple[int, str]]:
    """(줄 번호, 종류) 목록."""
    hits = []
    for no, line in enumerate(text.splitlines(), 1):
        if any(not m.group().lower().endswith(NOREPLY) for m in EMAIL.finditer(line)):
            hits.append((no, "이메일"))
        hits += [(no, kind) for kind, rx in RULES if rx.search(line)]
        low = line.lower()
        hits += [(no, f"패턴 파일 {i}번째 문자열") for i, p in enumerate(patterns, 1) if p in low]
    return hits


def _git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def target_files(all_files: bool) -> list[str]:
    out = _git("ls-files", "-z") if all_files else _git(
        "diff", "--cached", "--name-only", "--diff-filter=ACMR", "-z")
    return [p for p in out.decode("utf-8").split("\0") if p]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="커밋 전 개인정보 검사")
    ap.add_argument("--all", action="store_true", help="스테이징한 파일 대신 git ls-files 전체")
    args = ap.parse_args(argv)
    sys.stdout.reconfigure(encoding="utf-8")  # Git Bash에서 한글이 깨지지 않게

    patterns = load_patterns()
    if patterns is None:
        print("패턴 파일 없음: .privacy_patterns.txt 검사는 건너뛴다")
        patterns = []

    files = [f for f in target_files(args.all) if f not in SKIP]
    found = 0
    for path in files:
        blob = _git("show", f":{path}")
        if b"\0" in blob:  # 바이너리
            continue
        for no, kind in scan_text(blob.decode("utf-8", errors="replace"), patterns):
            print(f"{path}:{no}: {kind}")
            found += 1
    print(f"검사한 파일 {len(files)}개, 걸린 곳 {found}개")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main())
