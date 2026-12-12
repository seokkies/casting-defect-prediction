FROM python:3.11.18-slim-trixie

# MLflow 추적 서버. 메타데이터는 timescaledb의 mlflow DB, 모델 파일은 mlflow-artifacts 볼륨(--serve-artifacts)
RUN pip install --no-cache-dir --root-user-action=ignore --disable-pip-version-check \
    mlflow==3.18.0 psycopg2-binary==2.9.13
