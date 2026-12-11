FROM python:3.11.18-slim-trixie

# LightGBM(4단계)이 쓰는 OpenMP
RUN apt-get update \
    && apt-get install -y --no-install-recommends libgomp1 \
    && rm -rf /var/lib/apt/lists/*

COPY requirements-pipeline.txt /tmp/requirements-pipeline.txt
RUN pip install --no-cache-dir --root-user-action=ignore --disable-pip-version-check \
    -r /tmp/requirements-pipeline.txt

WORKDIR /app
