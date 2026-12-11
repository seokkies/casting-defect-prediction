# 결정 기록

## 2026-12-10 호스트 개발 환경 (0단계)

호스트 `.venv`는 Python 3.13.14(`py -3.13`)로 만들었다. `requirements-dev.txt`는 설치할 때 pip가 준 최신 안정판을 `==`로 고정했다.

| 패키지 | 버전 |
|---|---|
| pandas | 3.1.2 |
| duckdb | 2.0.1 |
| pyarrow | 26.0.1 |
| matplotlib | 3.11.2 |
| jupyter | 1.1.1 |
| pytest | 9.2.0 |
| ruff | 0.17.6 |
| pre-commit | 4.7.0 |
| nbstripout | 0.9.2 |

직접 쓰는 패키지만 고정했고 numpy 등 하위 의존성은 고정하지 않았다. pip는 `.venv` 안에서만 26.3으로 올렸다.

## 2026-12-10 시간 열

`ingest/timeline.py`가 `row_no`, `prod_date`, `clock_time`, `shot_ts`를 만든다. `shot_ts`의 시간대는 Asia/Seoul이고, 첫 행의 날짜 라벨+시각에서 시작해 앞 행과의 시각 차이(24시간 나머지)를 더한 재구성 값이다. `clock_time`은 원본 문자열(`H:MM:SS`) 그대로 둔다.

시험 구간 행 수(11,717)는 라벨 결측 행을 빼지 않고 센 값이다. 결측 1행은 학습 구간(2021-08-05)에 있어서 빼고 세어도 11,717행이다.

## 2026-12-10 원본 줄바꿈

원본은 CRLF 줄바꿈이다(CR 73,613개, LF 73,613개, 모두 CRLF). 처음에는 Git Bash grep으로 세어 LF로 봤는데, `check_raw.py`가 바이트로 다시 세어 CRLF임을 찾았다. 파일 크기 8,586,965바이트는 처음부터 CRLF 기준 값이었다.

## 2026-12-10 1단계 EDA

- 검증 구간은 학습 구간(라벨 있는 61,894행, `row_no` 순)에 `TimeSeriesSplit(n_splits=5)`(gap 0)를 쓴 마지막 겹으로 두었다. n_splits는 따로 정하지 않고 scikit-learn 기본값 5를 썼다. 호스트 `.venv`에는 모델 패키지를 넣지 않아서(모델 학습은 4단계 컨테이너에서 한다) 같은 식으로 계산했다(검증 10,315행, row_no 51,581~61,895). 4단계에서 실제 클래스 출력과 맞춰 본다.
- 노트북 불량률 구간은 학습 구간 `prod_date` 50개를 다시 뽑는 묶음 부트스트랩(B=2000, seed 20261208)이다. seed 1~5로 바꿔도 구간 끝이 0.8%p 안에서 움직였다(`reports/eda_numbers.json` `production_count_bins_seed_spread_pp`).
- 노트북 집계 숫자는 `reports/eda_numbers.json`에 쓴다. 샷 단위 값이 없어 커밋한다. 샷 하나가 점 하나인 그림은 `reports/figures/private/`(gitignore)에 둔다.
- 결측·0 값 처리의 선택지 비교는 `docs/problem_definition.md` 7절에, 비용비 후보는 8절에 적었다. 7절의 숫자는 노트북 14절에서 냈다. 불량률 차이의 구간은 위와 같은 묶음 부트스트랩이고 seed 1~5의 구간 끝 범위를 `reports/eda_numbers.json` `state_defect_train`에 같이 넣었다.

## 2026-12-10 결측·0 값 처리 결정

`docs/problem_definition.md` 7절에서 선택지를 견줘 아래처럼 정했다. 2단계 `stg_shots`와 Pandera 규칙은 이대로 짠다.

- molten_capacity 빈칸: NULL 그대로, `molten_capacity_missing` 표시 열 추가. 결측을 못 받는 기준선(로지스틱·PCA)만 학습 구간 중앙값으로 채운다(7.2 a).
- molten_capacity 0: NULL로 바꾼다. 표시 열은 원래 빈칸만 1로 둔다(7.3 b).
- mold_temperature(용융온도) 0: NULL로 바꾼다(7.4 b).
- mechanical_strength(형체력) 0: 그대로 둔다(7.5 a). 누수 여부는 4단계에서 이 열을 넣은 모델과 뺀 모델을 같이 보고 판단한다.
- 라벨 결측 1행(row_no 925): 적재 때 `raw.quarantine`으로 보낸다(7.6 a).

## 2026-12-11 롤링 창 (2단계)

`docs/problem_definition.md` 6절의 (a)로 정했다. 행이 번갈아 바뀌는 현상이 있지만 흐름별 창은 쓰지 않고 직전 5행(`ROWS BETWEEN 5 PRECEDING AND 1 PRECEDING`, 변화량 `x(t-1) - x(t-2)`)을 쓴다. 흐름별 창은 번갈아 바뀌지 않는 날에 엉뚱한 행을 묶는데, 그런 여섯 날짜 중 다섯(2021-10-07~10-11)이 시험 구간이다.

## 2026-12-11 2단계 이미지와 패키지 버전

설치할 때 Docker Hub와 pip가 준 최신 안정판으로 고정했다.

| 대상 | 버전 | 비고 |
|---|---|---|
| `timescale/timescaledb` | `2.32.2-pg17` | PostgreSQL 17.12, TimescaleDB 2.32.2. 압축을 쓰므로 `-oss`가 아닌 판. pg18 판도 있었지만 나온 지 더 오래된 17을 골랐다 |
| `python` (pipeline 기반 이미지) | `3.11.18-slim-trixie` | |
| pandas | 3.1.2 | 호스트 `.venv`와 같은 판 |
| pandera | 0.36.0 | `import pandera.pandas` |
| psycopg[binary] | 3.3.10 | |
| dbt-core | 1.12.8 | dbt v1 계열. `dbt --version`이 "v2가 새 설치의 기본"이라고 안내하지만 dbt-postgres 어댑터 구성을 그대로 쓰려고 v1을 골랐다 |
| dbt-postgres | 1.11.0 | dbt-adapters 1.25.0, psycopg2-binary 2.9.13이 함께 깔린다 |
| pytest | 9.2.0 | |

`requirements-pipeline.txt`에는 2단계에 쓰는 것만 넣었다. scikit-learn·lightgbm·mlflow 등은 쓰는 단계에서 추가하고 같은 방식으로 고정한다.

## 2026-12-11 dbt 스키마 이름

`dbt/macros/generate_schema_name.sql`이 dbt 기본(`<타깃 스키마>_<이름>`) 대신 이름을 그대로 쓰게 한다. 실제 스키마는 다음과 같다.

| 타깃 | 읽는 곳 | staging | intermediate | mart |
|---|---|---|---|---|
| `dev`(기본) | `raw` | `staging` | `intermediate` | `mart` |
| `ci` | `ci_raw` | `ci_staging` | `ci_intermediate` | `ci_mart` |

그래서 mart 테이블 이름은 `mart.fct_shot_features`, `mart.fct_daily_defect`다.

`stg_shots`에서 바꾼 이름: `facility_cycletime` → `facility_cycle_time`, `production_cycletime` → `production_cycle_time`, `passorfail` → `is_defect`. 원본의 `timestamp`·`date` 열은 `prod_date`·`clock_time`과 같은 값이라 staging에서 뺐고, 상수 열 top_temp4·bottom_temp4도 뺐다.

## 2026-12-11 raw.shot_readings 압축

2단계의 다른 작업을 모두 마친 뒤 `db/migrations/001_compress_shot_readings.sql`로 압축을 걸었다(`compress_orderby = 'row_no'`, segmentby 없음, `add_compression_policy` 7일). 정책 작업(job 1000)을 `call run_job(1000)`으로 바로 돌려 쟀다.

| | `hypertable_size` | 청크 |
|---|---|---|
| 압축 전 | 24,813,568바이트(24 MB) | 15개 |
| 압축 뒤 | 4,874,240바이트(4,760 kB) | 15개 모두 압축 |

`hypertable_compression_stats` 기준으로는 24,788,992 → 4,481,024바이트다. 압축 뒤 `select count(*) from raw.shot_readings`는 73611 그대로다(출처: 콘솔 출력).

원본을 다시 적재해야 하면 먼저 푼다.

```sql
select decompress_chunk(c, true) from show_chunks('raw.shot_readings') c;
```

## 2026-12-11 3단계 SQL 분석

- 패키지·이미지는 늘리지 않았다. Wilson 구간은 `scripts/run_sql.py`에 식을 직접 썼다(z = 1.959964). 이미지 태그 `kamp-pipeline:stage2`를 그대로 쓴다.
- 쿼리는 mart(`mart.fct_daily_defect`, `mart.fct_shot_features`)만 읽는다. 학습 구간 조건은 `prod_date < date '2021-09-28'`이고 02~04에만 건다.
- 01a 7일 이동 불량률은 달력 7일 창(`range between interval '6 days' preceding and current row`)의 불량 수 합 / 샷 수 합이다. 날짜 라벨이 빠진 날이 있어 행 7개 창을 쓰지 않았다.
- 01b는 `time_bucket('1 day', shot_ts, 'Asia/Seoul')`로 서울 자정에 끊는다.
- 02 변수는 stg_shots의 공정 변수 15개 전부다. `NTILE(10)`은 같은 값을 row_no 순으로 다른 구간에 나눠 넣어 구간 차이에 시간 차이가 섞이므로, 같은 값의 샷은 그 값이 처음 걸린 구간(가장 낮은 번호)으로 모았다. 그래서 값 종류가 적은 변수는 구간이 10개보다 적다. NULL은 `decile 0`, `bin = 'missing'`.
- 03 변화량은 `x(t-1) - x(t-5)`로 정했다. 행이 번갈아 바뀌는 날이 많아(`docs/problem_definition.md` 6절) 홀수 거리끼리 빼야 같은 흐름 안의 변화가 된다. 직전 5샷이 모두 양품인 샷끼리 비교한 열(`*_after_5_good`)을 같이 낸다. 불량이 연달아 나오는 효과를 떼어 보려는 것이다. dbt 롤링 피처의 변화량은 `docs/problem_definition.md` 6절 (a) 정의(`x(t-1) - x(t-2)`)대로 두고, 4단계에서 롤링 피처가 PR-AUC를 올리는지로 거른다.
- 04 구간 경계는 1단계 노트북과 같게 했다. 샷 수·불량 수가 `reports/eda_numbers.json` `production_count_bins_train`과 구간마다 같다.
- `tableau/export_extracts.py`는 같은 SQL 파일을 다시 돌려 `reports/sql`과 같은 숫자를 낸다. CSV는 UTF-8 BOM을 붙여 쓴다.
- Wilson 구간은 샷을 독립으로 본다. 주요 비교 다섯 개는 날짜 묶음 부트스트랩(B=2000, seed 20261209)으로도 차이 구간이 0을 포함하지 않았지만 구간은 더 넓었다(주입 압력 최하위 구간 Wilson 23.8~25.9%, 부트스트랩 18.4~36.2%). 스크립트는 `scripts/bootstrap_sql_compare.py`, 결과는 `reports/bootstrap_compare.csv`(집계만)다. `reports/sql`에는 쿼리 결과 CSV만 둔다(쿼리 수 = CSV 수).
