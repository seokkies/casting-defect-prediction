-- 볼륨이 처음 생길 때 POSTGRES_DB(kamp)에서 한 번만 돈다. 이후 스키마 변경은 db/migrations/에 둔다.
-- CI를 붙일 때(7단계)는 checkout 뒤 psql로 이 파일을 직접 실행하게 한다.

create database mlflow;
create database airflow;

create extension if not exists timescaledb;
create schema if not exists raw;
create schema if not exists ml;

-- 원본 23열(이름만 소문자) + ingest/timeline.py가 만드는 4열
create table raw.shot_readings (
    line_unit            text,
    production           text,
    "timestamp"          text,    -- 원본 그대로: 날짜 라벨
    "date"               text,    -- 원본 그대로: H:MM:SS 시각
    production_count     integer,
    mold_temperature     double precision,
    facility_cycletime   double precision,
    production_cycletime double precision,
    mechanical_strength  double precision,
    molten_capacity      double precision,
    injection_pressure   double precision,
    sleeve_temperature   double precision,
    top_temp1            double precision,
    top_temp2            double precision,
    top_temp3            double precision,
    top_temp4            double precision,
    bottom_temp1         double precision,
    bottom_temp2         double precision,
    bottom_temp3         double precision,
    bottom_temp4         double precision,
    biscuit_thickness    double precision,
    cooling_water_temp   double precision,
    passorfail           smallint,
    row_no               integer     not null,
    prod_date            date        not null,
    clock_time           text        not null,
    shot_ts              timestamptz not null,
    unique (shot_ts, row_no)
);
select create_hypertable('raw.shot_readings', by_range('shot_ts'));

-- 6단계 수집기가 채운다
create table raw.shot_stream (
    like raw.shot_readings including defaults including constraints including indexes,
    ingested_at timestamptz not null default now()
);
select create_hypertable('raw.shot_stream', by_range('shot_ts'));

create table raw.quarantine (
    id             bigint generated always as identity primary key,
    record         jsonb       not null,   -- 원본 행(타임라인 4열 포함)
    failed_rules   text        not null,
    source         text        not null check (source in ('batch', 'stream')),
    quarantined_at timestamptz not null default now()
);

create table ml.predictions (
    row_no        integer          not null,
    shot_ts       timestamptz      not null,
    probability   double precision not null,
    alert         boolean          not null,
    model_version text             not null,
    predicted_at  timestamptz      not null default now()
);
