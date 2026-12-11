"""CSV를 읽어 타임라인 4열을 붙이고 Pandera로 검사한 뒤 DB에 적재한다.

통과한 행은 <schema>.shot_readings(ON CONFLICT DO NOTHING이라 다시 돌려도 늘지 않는다),
걸린 행은 <schema>.quarantine(source='batch'를 지우고 다시 넣는다). 한 트랜잭션으로 처리한다.
합성 CSV는 --schema ci_raw로만 적재한다. ci_raw 테이블은 없으면 raw 테이블 정의를 복사해 만든다.
shot_readings에 압축이 걸린 뒤 다시 적재하려면 먼저 압축을 푼다(docs/decisions.md).

사용(pipeline 컨테이너): python scripts/load_raw.py data/raw/Investment_Casting.csv [--schema raw]
"""

import argparse
import json
import sys
from pathlib import Path

import pandas as pd
from psycopg import sql

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from ingest.db import connect
from ingest.schema import split_valid
from ingest.timeline import add_timeline

FIXTURES = ROOT / "tests" / "fixtures"


def prepare(csv_path: Path) -> tuple[pd.DataFrame, pd.DataFrame]:
    df = add_timeline(pd.read_csv(csv_path))
    df.columns = [c.lower() for c in df.columns]
    return split_valid(df)


def _records(df: pd.DataFrame):
    """NaN을 None으로, pandas 값을 psycopg가 받는 파이썬 값으로."""
    out = df.astype(object).where(df.notna(), None)
    if "shot_ts" in out:
        out["shot_ts"] = [ts.to_pydatetime() for ts in df["shot_ts"]]
    return out.itertuples(index=False, name=None)


def ensure_tables(cur, schema: str) -> None:
    if schema == "raw":
        return  # db/init/01_schemas.sql이 만든다
    cur.execute(sql.SQL("create schema if not exists {}").format(sql.Identifier(schema)))
    for table in ("shot_readings", "shot_stream", "quarantine"):
        cur.execute(sql.SQL("create table if not exists {}.{} (like raw.{} including all)").format(
            sql.Identifier(schema), sql.Identifier(table), sql.Identifier(table)))


def load(csv_path: Path, schema: str) -> dict:
    valid, bad = prepare(csv_path)
    valid = valid.astype({"passorfail": "int16"})  # COPY가 smallint 칸에 "0.0"을 넣지 못한다
    target = sql.Identifier(schema, "shot_readings")
    cols = sql.SQL(", ").join(map(sql.Identifier, valid.columns))
    with connect() as conn, conn.cursor() as cur:
        ensure_tables(cur, schema)
        cur.execute(sql.SQL("create temp table _load (like {} including defaults) on commit drop")
                    .format(target))
        with cur.copy(sql.SQL("copy _load ({}) from stdin").format(cols)) as copy:
            for rec in _records(valid):
                copy.write_row(rec)
        cur.execute(sql.SQL("insert into {} ({}) select {} from _load on conflict do nothing")
                    .format(target, cols, cols))
        inserted = cur.rowcount

        quarantine = sql.Identifier(schema, "quarantine")
        cur.execute(sql.SQL("delete from {} where source = 'batch'").format(quarantine))
        rows = bad.drop(columns="failed_rules")
        for rec, rules in zip(_records(rows), bad["failed_rules"]):
            record = json.dumps(dict(zip(rows.columns, rec)), default=str, ensure_ascii=False)
            cur.execute(sql.SQL("insert into {} (record, failed_rules, source) values (%s, %s, 'batch')")
                        .format(quarantine), (record, rules))
    return {"read": len(valid) + len(bad), "valid": len(valid), "inserted": inserted,
            "quarantined": len(bad)}


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("csv")
    ap.add_argument("--schema", default="raw", choices=["raw", "ci_raw"])
    args = ap.parse_args(argv)
    csv_path = Path(args.csv).resolve()
    if args.schema == "raw" and csv_path.is_relative_to(FIXTURES):
        ap.error("합성 CSV는 --schema ci_raw로만 적재한다")
    result = load(csv_path, args.schema)
    print(" ".join(f"{k}={v}" for k, v in result.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
