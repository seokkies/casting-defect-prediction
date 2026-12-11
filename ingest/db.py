"""DB 접속. 값은 모두 환경변수에서 읽는다(pipeline 컨테이너는 compose가 .env와 POSTGRES_HOST를 넣는다)."""

import os

import psycopg


def connect(**kwargs) -> psycopg.Connection:
    return psycopg.connect(
        host=os.environ["POSTGRES_HOST"],
        port=os.environ.get("POSTGRES_PORT", "5432"),
        user=os.environ["POSTGRES_USER"],
        password=os.environ["POSTGRES_PASSWORD"],
        dbname=os.environ["POSTGRES_DB"],
        **kwargs,
    )
