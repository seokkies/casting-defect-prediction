FROM python:3.11.18-slim-trixie

# LightGBM이 쓰는 OpenMP
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY api/requirements.txt /tmp/requirements-api.txt
RUN pip install --no-cache-dir --root-user-action=ignore --disable-pip-version-check \
    -r /tmp/requirements-api.txt

RUN useradd --create-home --uid 10001 app
WORKDIR /app
# 서빙에 필요한 코드만 넣는다(피처 변환은 학습 쪽과 같은 파일을 쓴다)
COPY api/ api/
COPY features/ features/
COPY ingest/__init__.py ingest/db.py ingest/
COPY training/__init__.py training/data.py training/

ENV GIT_PYTHON_REFRESH=quiet PYTHONUNBUFFERED=1
USER app
EXPOSE 8000
CMD ["uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8000"]
