"""DAG 세 개가 같이 쓰는 값. 작업은 Airflow 의존성과 섞이지 않게 이미지 안 venv(/opt/pipeline-venv)로 돌린다."""

import pendulum

REPO = "/opt/kamp"  # compose가 저장소를 여기에 바인드 마운트한다
VENV = "/opt/pipeline-venv/bin"
START = pendulum.datetime(2026, 12, 1, tz="Asia/Seoul")
DEFAULT_ARGS = {"owner": "kamp", "retries": 0}
