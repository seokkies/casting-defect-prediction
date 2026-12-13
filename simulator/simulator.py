"""시험 구간 샷을 센서 신호처럼 MQTT로 다시 흘려 보낸다.

원본 CSV에 타임라인 4열을 붙이고(ingest/timeline.py) 시험 구간(마지막 14개 날짜 라벨)만 row_no 순으로
샷마다 JSON 한 건을 QoS 1로 발행한다. 메시지 사이는 shot_ts 간격을 배속으로 나눈 만큼 쉰다.
빈 값은 null로 보낸다. 실제 공장이라면 이 자리에 PLC → OPC UA 게이트웨이가 온다.

사용(pipeline 컨테이너): python simulator/simulator.py [--speed 60] [--limit 100] [--date 2021-09-28]
--date를 주면 시험 구간 대신 그 날짜 라벨의 샷을 보낸다(monitoring/demo 시연용).
원본 파일 이름은 RAW_CSV 환경변수(data/raw/ 아래)다.
"""

import argparse
import json
import os
import sys
import time
from datetime import date
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from ingest.timeline import add_timeline
from training.data import TEST_DAYS

TOPIC = "factory/line_no1/CylinderHead/shot"


def test_shots(df: pd.DataFrame) -> pd.DataFrame:
    """타임라인을 붙인 원본 → 시험 구간 행(row_no 순). 4단계 training/data.py split과 같은 경계."""
    dates = sorted(df["prod_date"].unique())
    return df[df["prod_date"] >= dates[-TEST_DAYS]].sort_values("row_no", ignore_index=True)


def messages(df: pd.DataFrame) -> list[tuple[float, bytes]]:
    """(앞 샷과의 간격 초, JSON 바이트). 첫 샷의 간격은 0."""
    gaps = df["shot_ts"].diff().dt.total_seconds().fillna(0).tolist()
    out = df.astype(object).where(df.notna(), None)
    out["shot_ts"] = [t.isoformat() for t in df["shot_ts"]]
    out["prod_date"] = [d.isoformat() for d in df["prod_date"]]
    return [(g, json.dumps(rec, ensure_ascii=False, allow_nan=False).encode())
            for g, rec in zip(gaps, out.to_dict("records"))]


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--speed", type=float, default=60, help="배속(기본 60)")
    ap.add_argument("--limit", type=int, default=None, help="보낼 샷 수(기본 전부)")
    ap.add_argument("--date", type=date.fromisoformat, default=None, help="이 날짜 라벨의 샷만(기본 시험 구간)")
    args = ap.parse_args(argv)
    if args.speed <= 0 or (args.limit is not None and args.limit < 1):
        ap.error("--speed는 0보다, --limit은 1 이상이어야 한다")

    import paho.mqtt.client as mqtt

    df = add_timeline(pd.read_csv(ROOT / "data" / "raw" / os.environ.get("RAW_CSV", "Investment_Casting.csv")))
    df.columns = [c.lower() for c in df.columns]
    shots = df[df["prod_date"] == args.date].sort_values("row_no") if args.date else test_shots(df)
    if shots.empty:
        ap.error(f"{args.date} 라벨의 샷이 없다")
    msgs = messages(shots.head(args.limit))

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="kamp-simulator")
    client.connect(os.environ.get("MQTT_HOST", "mosquitto"), int(os.environ.get("MQTT_PORT", "1883")))
    client.loop_start()
    try:
        for i, (gap, payload) in enumerate(msgs, 1):
            time.sleep(gap / args.speed)
            info = client.publish(TOPIC, payload, qos=1)
            info.wait_for_publish(timeout=10)
            if not info.is_published():
                raise RuntimeError(f"{i}번째 메시지 PUBACK을 받지 못했다")
    finally:
        client.loop_stop()
        client.disconnect()
    print(f"sent={len(msgs)} topic={TOPIC} speed={args.speed:g}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
