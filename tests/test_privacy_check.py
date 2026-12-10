from scripts.privacy_check import scan_text

# 이 파일도 privacy_check 검사 대상이라 걸릴 문자열은 실행 중에 이어 붙여 만든다
AT = "@"
DRIVE = "C:"


def kinds(text, patterns=()):
    return [k for _, k in scan_text(text, list(patterns))]


def test_detects_personal_data():
    assert kinds(f"메일은 someone{AT}example.com 입니다") == ["이메일"]
    assert kinds("연락처" + "010" + "-1234-5678로") == ["휴대폰 번호"]
    assert kinds(DRIVE + r"\Users\someone\Desktop") == ["사용자 폴더 경로"]
    assert kinds(DRIVE + "/Users/someone") == ["사용자 폴더 경로"]
    assert kinds("홍길동이 만듦", ["홍길동"]) == ["패턴 파일 1번째 문자열"]


def test_allows_noreply_and_plain_numbers():
    assert kinds(f"1+someone{AT}users.noreply.github.com") == []
    assert kinds("8,586,965바이트, 2010-12-0101 행") == []
    assert kinds("data/raw/Investment_Casting.csv") == []
