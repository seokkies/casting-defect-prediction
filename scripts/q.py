"""SQL 한 문장을 실행하고 결과의 첫 열을 한 줄씩 출력한다. 결과가 없는 문장도 오류 없이 끝난다.

사용(pipeline 컨테이너): python scripts/q.py "select count(*) from raw.shot_readings"
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from ingest.db import connect


def main(argv=None) -> int:
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 1:
        print('사용: python scripts/q.py "<SQL>"', file=sys.stderr)
        return 2
    with connect(autocommit=True) as conn, conn.cursor() as cur:
        cur.execute(args[0])
        if cur.description is not None:
            for row in cur.fetchall():
                print(row[0])
    return 0


if __name__ == "__main__":
    sys.exit(main())
