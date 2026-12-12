"""MQTT 수집기. factory/#를 구독해 샷 메시지를 검사하고 적재한 뒤, 새로 들어간 샷만 /predict를 부른다.

- 검사를 통과한 행은 raw.shot_stream에 넣는다(ON CONFLICT DO NOTHING). 이미 있던 샷이면 아무것도 하지 않아서
  같은 메시지가 다시 와도 행과 예측이 늘지 않는다.
- 적재와 /predict는 한 트랜잭션이다. /predict가 5xx·연결 오류로 실패하면 적재도 되돌리고 로그만 남긴다.
  같은 메시지를 다시 보내면 처음부터 처리된다.
- 걸린 메시지는 raw.quarantine(source='stream')에 넣는다. JSON이 아님, 열 없음, 타임라인 형식, Pandera 검사,
  DB 범위를 넘는 값, API가 4xx로 거절한 행이 여기에 해당한다.

실행(ingest 컨테이너): python ingest/ingest.py. 접속 값은 POSTGRES_*, MQTT_HOST, MQTT_PORT, API_URL 환경변수.
"""

import json
import logging
import os
import sys
from datetime import date, datetime
from pathlib import Path

import pandas as pd
import pandera.errors
import psycopg
from psycopg import sql

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))  # ingest/가 아니라 저장소 루트를 먼저 본다

from ingest.db import connect
from ingest.schema import MEASURE_COLUMNS, TEXT_COLUMNS, split_valid

TOPIC = "factory/#"
TIMELINE = ["row_no", "prod_date", "clock_time", "shot_ts"]
COLUMNS = [*TEXT_COLUMNS, "production_count", *MEASURE_COLUMNS, "passorfail", *TIMELINE]  # shot_stream 열
PG_INT_MAX = 2_147_483_647

log = logging.getLogger("ingest")


class Rejected(Exception):
    """API가 4xx로 거절한 행. 다시 보내도 같은 결과라 격리한다."""


def _no_constant(name):
    raise ValueError(f"{name}는 받지 않는다")


def check(payload: bytes) -> tuple[dict, dict | None, str | None]:
    """(격리용 원본 레코드, 적재할 행, 걸린 규칙). 통과하면 규칙이 None이고 행은 DB에 넣을 파이썬 값이다."""
    try:
        msg = json.loads(payload, parse_constant=_no_constant)  # NaN·Infinity 금지. 빈값은 null로 보낸다
    except (ValueError, UnicodeDecodeError):
        return {"payload": payload.decode("utf-8", "replace")}, None, "json:읽을 수 없음"
    if not isinstance(msg, dict):
        return {"payload": msg}, None, "json:객체가 아님"
    missing = [c for c in COLUMNS if c not in msg]
    if missing:
        return msg, None, "열 없음:" + ",".join(missing)

    try:
        row_no, shot_ts = msg["row_no"], datetime.fromisoformat(msg["shot_ts"])
        prod_date = date.fromisoformat(msg["prod_date"])
        if type(row_no) is not int or not 1 <= row_no <= PG_INT_MAX:
            raise ValueError("row_no")
        if shot_ts.tzinfo is None:
            raise ValueError("shot_ts 시간대 없음")  # DB가 세션 시간대로 읽어 어긋난다
        if not isinstance(msg["clock_time"], str):
            raise TypeError("clock_time")
    except (TypeError, ValueError) as e:
        return msg, None, f"타임라인:{e}"

    try:
        valid, bad = split_valid(pd.DataFrame([{c: msg[c] for c in COLUMNS}]))
    except pandera.errors.SchemaErrors as e:  # 행을 가릴 수 없는 실패(열 전체 타입 변환 등)
        fc = e.failure_cases
        return msg, None, "검사:" + "; ".join(sorted(set(fc["column"].astype(str) + ":" + fc["check"].astype(str))))
    except pandera.errors.SchemaError as e:  # 문자 열에 다른 타입이 온 경우
        return msg, None, f"검사:{e}"[:500]
    if len(bad):
        return msg, None, bad["failed_rules"].iloc[0]

    v = valid.iloc[0]
    row = {c: (None if pd.isna(v[c]) else v[c]) for c in [*TEXT_COLUMNS, *MEASURE_COLUMNS]}
    row.update(production_count=int(v["production_count"]), passorfail=int(v["passorfail"]),
               row_no=row_no, prod_date=prod_date, clock_time=msg["clock_time"], shot_ts=shot_ts)
    return msg, {k: float(x) if k in MEASURE_COLUMNS and x is not None else x for k, x in row.items()}, None


def to_json(row: dict) -> dict:
    return {k: v.isoformat() if isinstance(v, (date, datetime)) else v for k, v in row.items()}


def insert_stream(conn, row: dict, schema: str) -> bool:
    """새로 들어갔으면 True. (shot_ts, row_no)가 이미 있으면 False."""
    q = sql.SQL("insert into {} ({}) values ({}) on conflict do nothing returning row_no").format(
        sql.Identifier(schema, "shot_stream"), sql.SQL(", ").join(map(sql.Identifier, COLUMNS)),
        sql.SQL(", ").join(sql.Placeholder() * len(COLUMNS)))
    return conn.execute(q, [row[c] for c in COLUMNS]).fetchone() is not None


def quarantine(conn, record: dict, rules: str, schema: str) -> None:
    conn.execute(sql.SQL("insert into {} (record, failed_rules, source) values (%s, %s, 'stream')")
                 .format(sql.Identifier(schema, "quarantine")),
                 (json.dumps(record, ensure_ascii=False, default=str), rules))


def handle(payload: bytes, conn: psycopg.Connection, predict, schema: str = "raw") -> str:
    """메시지 1건. 'stored' | 'duplicate' | 'quarantined'. 다른 예외는 아무것도 남기지 않고 올린다.

    conn은 autocommit 연결이어야 한다(적재+예측을 transaction()으로 묶는다).
    """
    record, row, rules = check(payload)
    if row is not None:
        try:
            with conn.transaction():
                if not insert_stream(conn, row, schema):
                    return "duplicate"
                predict(row)
            return "stored"
        except (psycopg.DataError, Rejected) as e:  # DB 범위를 넘는 값, API가 거절한 행
            rules = f"{type(e).__name__}:{e}"[:500]
    quarantine(conn, record, rules, schema)
    return "quarantined"


def api_predictor(api_url: str):
    import httpx

    def predict(row: dict) -> None:
        r = httpx.post(f"{api_url}/predict", json=to_json(row), timeout=30)
        if 400 <= r.status_code < 500:
            raise Rejected(f"{r.status_code} {r.text[:300]}")
        r.raise_for_status()

    return predict


def main() -> None:
    import paho.mqtt.client as mqtt

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)  # 요청마다 남는 줄. 결과는 아래 로그가 남긴다
    predict = api_predictor(os.environ.get("API_URL", "http://api:8000"))

    def on_connect(client, _userdata, _flags, reason_code, _props):
        log.info("브로커 연결 %s", reason_code)
        if reason_code == 0:
            client.subscribe(TOPIC, qos=1)

    def on_message(_client, _userdata, msg):
        try:
            with connect(autocommit=True, connect_timeout=5) as conn:
                result = handle(msg.payload, conn, predict)
            log.info("%s %s", msg.topic, result)
        except Exception:
            log.exception("처리 실패, 남긴 것 없음(같은 메시지를 다시 보내면 처리된다) topic=%s", msg.topic)

    # client_id 고정 + clean_session=False: 수집기가 잠깐 내려가도 브로커가 QoS 1 메시지를 쌓아 둔다
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="kamp-ingest", clean_session=False)
    client.on_connect = on_connect
    client.on_message = on_message
    client.connect(os.environ.get("MQTT_HOST", "mosquitto"), int(os.environ.get("MQTT_PORT", "1883")))
    client.loop_forever()


if __name__ == "__main__":
    main()
