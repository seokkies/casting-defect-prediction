FROM apache/airflow:3.4.0-python3.11

# DAG 작업(dbt·학습·드리프트)은 Airflow 의존성과 섞지 않으려고 따로 만든 venv로 돌린다
USER root
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*
COPY requirements-pipeline.txt /tmp/requirements-pipeline.txt
# paho-mqtt·evidently는 pipeline 이미지에서 별도 줄로 깐 것과 같은 판(docker/pipeline.Dockerfile)
# 끝의 다섯 개는 pipeline 이미지 pip freeze에 맞춘 하위 의존성(나중에 빌드해 새 판이 깔렸다, decisions.md 7단계)
# 손으로 맞춘 고정이라 requirements-pipeline.txt를 바꾸면 다시 어긋난다. 그때 두 이미지가 같은 constraints 파일을 쓰게 바꾼다
RUN python -m venv /opt/pipeline-venv \
    && /opt/pipeline-venv/bin/pip install --no-cache-dir --disable-pip-version-check \
       -r /tmp/requirements-pipeline.txt paho-mqtt==2.2.0 evidently==0.7.23 \
       google-auth==2.63.3 narwhals==2.30.0 regex==2026.12.6 sqlglot==30.38.0 uvloop==0.23.0
USER airflow
