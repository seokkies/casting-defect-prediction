FROM python:3.11.18-slim-trixie

# LightGBM(4단계)이 쓰는 OpenMP
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-pipeline.txt /tmp/requirements-pipeline.txt
RUN pip install --no-cache-dir --root-user-action=ignore --disable-pip-version-check \
    -r /tmp/requirements-pipeline.txt

WORKDIR /app

# 6단계 MQTT(시뮬레이터·수집기). 위 설치 층을 다시 만들지 않으려고 따로 둔다.
# requirements-pipeline.txt에 넣으면 큰 설치 층(약 1.9GB)을 새로 만들어 디스크가 모자랐다(2026-12-12). 디스크 여유가 생기면 그 파일로 옮긴다
RUN pip install --no-cache-dir --root-user-action=ignore --disable-pip-version-check paho-mqtt==2.2.0
# 7단계 드리프트 리포트. 같은 이유로 따로 둔다(pandas 3.0.6에서만 import된다, decisions.md)
RUN pip install --no-cache-dir --root-user-action=ignore --disable-pip-version-check evidently==0.7.23
