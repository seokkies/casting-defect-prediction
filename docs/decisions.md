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

- 검증 구간은 학습 구간(라벨 있는 61,894행, `row_no` 순)에 `TimeSeriesSplit(n_splits=5)`(gap 0)를 쓴 마지막 겹으로 두었다. n_splits는 따로 정하지 않고 scikit-learn 기본값 5를 썼다. 호스트 `.venv`에는 모델 패키지를 넣지 않아서(모델 학습은 4단계 컨테이너에서 한다) 같은 식으로 계산했다(검증 10,315행, row_no 51,581\~61,895). 4단계에서 실제 클래스 출력과 맞춰 본다.
- 노트북 불량률 구간은 학습 구간 `prod_date` 50개를 다시 뽑는 묶음 부트스트랩(B=2000, seed 20261208)이다. seed 1\~5로 바꿔도 구간 끝이 0.8%p 안에서 움직였다(`reports/eda_numbers.json` `production_count_bins_seed_spread_pp`).
- 노트북 집계 숫자는 `reports/eda_numbers.json`에 쓴다. 샷 단위 값이 없어 커밋한다. 샷 하나가 점 하나인 그림은 `reports/figures/private/`(gitignore)에 둔다.
- 결측·0 값 처리의 선택지 비교는 `docs/problem_definition.md` 7절에, 비용비 후보는 8절에 적었다. 7절의 숫자는 노트북 14절에서 냈다. 불량률 차이의 구간은 위와 같은 묶음 부트스트랩이고 seed 1\~5의 구간 끝 범위를 `reports/eda_numbers.json` `state_defect_train`에 같이 넣었다.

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
- 쿼리는 mart(`mart.fct_daily_defect`, `mart.fct_shot_features`)만 읽는다. 학습 구간 조건은 `prod_date < date '2021-09-28'`이고 02\~04에만 건다.
- 01a 7일 이동 불량률은 달력 7일 창(`range between interval '6 days' preceding and current row`)의 불량 수 합 / 샷 수 합이다. 날짜 라벨이 빠진 날이 있어 행 7개 창을 쓰지 않았다.
- 01b는 `time_bucket('1 day', shot_ts, 'Asia/Seoul')`로 서울 자정에 끊는다.
- 02 변수는 stg_shots의 공정 변수 15개 전부다. `NTILE(10)`은 같은 값을 row_no 순으로 다른 구간에 나눠 넣어 구간 차이에 시간 차이가 섞이므로, 같은 값의 샷은 그 값이 처음 걸린 구간(가장 낮은 번호)으로 모았다. 그래서 값 종류가 적은 변수는 구간이 10개보다 적다. NULL은 `decile 0`, `bin = 'missing'`.
- 03 변화량은 `x(t-1) - x(t-5)`로 정했다. 행이 번갈아 바뀌는 날이 많아(`docs/problem_definition.md` 6절) 홀수 거리끼리 빼야 같은 흐름 안의 변화가 된다. 직전 5샷이 모두 양품인 샷끼리 비교한 열(`*_after_5_good`)을 같이 낸다. 불량이 연달아 나오는 효과를 떼어 보려는 것이다. dbt 롤링 피처의 변화량은 `docs/problem_definition.md` 6절 (a) 정의(`x(t-1) - x(t-2)`)대로 두고, 4단계에서 롤링 피처가 PR-AUC를 올리는지로 거른다.
- 04 구간 경계는 1단계 노트북과 같게 했다. 샷 수·불량 수가 `reports/eda_numbers.json` `production_count_bins_train`과 구간마다 같다.
- `tableau/export_extracts.py`는 같은 SQL 파일을 다시 돌려 `reports/sql`과 같은 숫자를 낸다. CSV는 UTF-8 BOM을 붙여 쓴다.
- Wilson 구간은 샷을 독립으로 본다. 주요 비교 다섯 개는 날짜 묶음 부트스트랩(B=2000, seed 20261209)으로도 차이 구간이 0을 포함하지 않았지만 구간은 더 넓었다(주입 압력 최하위 구간 Wilson 23.8\~25.9%, 부트스트랩 18.4\~36.2%). 스크립트는 `scripts/bootstrap_sql_compare.py`, 결과는 `reports/bootstrap_compare.csv`(집계만)다. `reports/sql`에는 쿼리 결과 CSV만 둔다(쿼리 수 = CSV 수).

## 2026-12-12 4단계 패키지·이미지 버전

| 대상 | 버전 | 비고 |
|---|---|---|
| pandas (pipeline) | 3.0.6 | 3.1.2에서 낮췄다. evidently 0.7.23(7단계)이 pandas 3.1.0부터 빠진 `infer_dtype_from_object`를 import해서 `import evidently`가 실패한다(evidently 이슈 #1974, 수정 PR #1978 미병합). 3.0.6은 3.0 계열 마지막 판이다. 호스트 `.venv`는 3.1.2 그대로라 두 환경의 pandas가 다르다 |
| numpy / scipy | 2.4.6 / 1.17.1 | Python 3.11에서 받을 수 있는 마지막 판(다음 판부터 3.12 이상) |
| scikit-learn | 1.9.1 | |
| lightgbm | 4.7.0 | |
| optuna | 5.1.0 | 5.0부터 TPESampler multivariate가 기본이다 |
| shap | 0.51.0 | 0.52부터 Python 3.12 이상. nullable dtype을 못 받아 피처를 float64로 넘긴다 |
| mlflow | 3.18.0 | pipeline과 mlflow 서버가 같은 판 |
| matplotlib | 3.11.2 | 호스트와 같은 판. 컨테이너에 한글 글꼴이 없어 4단계 그림 글자는 영어다 |
| psycopg2-binary (mlflow 서버) | 2.9.13 | |
| 이미지 | `kamp-pipeline:stage4`, `kamp-mlflow:stage4` | 둘 다 `python:3.11.18-slim-trixie` 기반. `kamp-pipeline:stage2` 이미지는 지우지 않고 남겨 두었다 |

pandas를 낮춘 뒤 확인한 것: `pip check` 문제 없음, 기존 `pytest` 33개 통과, `dbt build`(dev·ci) PASS=18 ERROR=0, `run_sql.py`·`export_extracts.py`를 다시 돌려 `reports/sql`·`tableau/extracts` CSV가 바이트 단위로 같다(git diff 없음).

## 2026-12-12 MLflow 서버

- `docker/mlflow.Dockerfile`, compose 서비스 `mlflow`. 메타데이터는 timescaledb의 `mlflow` DB(2단계 초기화 SQL이 만든 것), 모델 파일은 `mlflow-artifacts` 볼륨(`/mlartifacts`)에 두고 `--serve-artifacts`로 HTTP로 주고받는다. `--workers 1`(메모리 8GB).
- 접속 비밀번호는 URI에 넣지 않고 `PGUSER`·`PGPASSWORD` 환경변수로 넘긴다. URI는 `postgresql+psycopg2://timescaledb:5432/mlflow`다. 드라이버를 적지 않으면 SQLAlchemy 2.1이 psycopg(3)를 찾다가 서버가 죽는다(처음 띄울 때 실제로 그랬다).
- MLflow 3.18은 Host 헤더를 검사한다. `--allowed-hosts`에 `mlflow:5000,mlflow:*,localhost:*,127.0.0.1:*,localhost,127.0.0.1`을 준다. 값을 주면 기본 목록(localhost·사설 IP)이 대체되므로 localhost를 다시 적었다. pipeline 컨테이너에서 `http://mlflow:5000/api/2.0/mlflow/experiments/search`가 200을 돌려주는 것을 확인했다. `/health`는 이 검사에서 빠지므로 healthcheck 통과만으로는 확인이 안 된다.
- 서버 컨테이너가 떠 있는 동안 메모리를 약 1.95GiB 쓴다(`docker stats`, 학습 중). 7단계 메모리 점검 때 같이 본다.

## 2026-12-12 4단계 학습 설계

- 분할: `training/data.py`가 scikit-learn `TimeSeriesSplit(n_splits=5)`의 마지막 겹을 검증 구간으로 쓴다. 실제 클래스 출력이 1단계에서 손으로 계산한 값과 같다(검증 row_no 51,581\~61,895, 10,315행, 2021-09-19\~09-27). `train.py`가 이 값을 assert로 확인하고 MLflow 파라미터로 남긴다.
- 피처: 현재 샷 공정 변수 13개(15개에서 중복 열 top_temp3·bottom_temp3을 뺌), `production_count`, `molten_capacity_missing`, 롤링 피처(13개 변수 x 평균·표준편차·변화량 = 39개). 중복 열을 뺀 근거는 `docs/problem_definition.md` 5절에 있다. 상수 열·시간·번호 열은 mart에 없거나 피처에서 뺀다.
- 형체력(mechanical_strength)을 "뺀" 묶음은 현재 값과 롤링 피처를 모두 뺀다. 측정 시점을 모르는 열을 통째로 뺐을 때를 보려는 것이다.
- 피처 묶음 넷(롤링 포함·제외 x 형체력 포함·제외)을 같은 탐색 공간·같은 시행 수로 따로 튜닝한다. 고르는 규칙은 결과를 보기 전에 코드에 적었다. 롤링은 형체력 포함 쌍의 학습 구간 CV PR-AUC(고른 설정을 seed 1\~5로 다시 돌린 평균)가 더 높으면 넣는다. 형체력은 고른 롤링 설정에서 검증 구간 PR-AUC(seed 1\~5 평균)가 더 높으면 넣는다. 검증 구간은 CV의 마지막 겹이기도 해서 두 기준은 서로 독립이 아니다.
- 튜닝: 조기 종료를 쓰지 않고 나무 수도 탐색한다. 불균형은 `scale_pos_weight`(1\~25, 로그)로 탐색한다. TPESampler seed 20261209. 시행 수는 `N_TRIALS`(기본 25). 처음 기본값을 50으로 잡았다가 시험 실행(N_TRIALS=2)에서 시행 하나가 10\~20초 걸려 4개 묶음 x 50회가 한 시간을 넘길 것으로 보고 25로 줄였다.
- 기준선은 고른 피처 묶음과 같은 피처를 쓴다. B1은 학습 행 중앙값 대치 + 표준화 + `class_weight="balanced"`, B2는 `class_weight="balanced"` 의사결정나무로 깊이 3·4·6·8·12 중 학습 구간 CV PR-AUC가 가장 높은 것을 쓴다, B3은 학습 행의 양품으로 대치·표준화·PCA(분산 90%)를 적합하고 재구성 오차를 점수로 쓴다.
- 임계값: 비용비 1·5·10·20·50마다 검증 구간 앞까지만 학습한 모델의 검증 예측에서 비용(놓친 불량 x 비용비 + 오경보)이 가장 낮은 확률을 고른다. 같은 비용이면 높은 임계값. 기준값은 비용비 10이다(2026-12-12 결정). 나머지 후보는 비교용으로 곡선과 표에 남긴다. MLflow 최종 실행과 모델 버전 태그 `cost_ratio`에는 "비용비 10(시험 결과를 보기 전에 정함)"이라고 적었다. 임계값을 정한 모델(학습 구간 앞부분)과 시험 구간을 채점하는 최종 모델(학습 구간 전체)은 다르므로, 확률의 눈금이 조금 달라질 수 있다. 이 순서는 `docs/problem_definition.md` 3절에 적은 대로다.
- 시험 구간 평가의 구간은 시험 구간 날짜 14개를 다시 뽑는 묶음 부트스트랩(B=2000, seed 20261209)이다. 날짜가 14개뿐이라 구간이 넓다.
- SHAP은 최종 모델의 시험 구간 예측(라벨을 쓰지 않음)에 TreeExplainer를 쓴 로그 오즈 값이다. 3단계와 대조할 때는 변수별로 현재 값과 롤링 피처의 평균 |SHAP|을 더한다. SQL 쪽 순위는 `02_defect_by_decile.csv`의 구간별 불량률 최대 - 최소(결측 구간 제외)다.
- 시험 구간 샷별 예측은 `data/processed/test_predictions.csv`(gitignore)에 쓰고, `tableau/export_extracts.py`가 날짜 라벨별로 묶어 `pred_vs_actual_daily.csv`를 만든다.

## 2026-12-12 롤링 피처 파이썬 구현과 패리티

`features/rolling.py`는 직전 n행을 열로 펼쳐 창마다 평균을 먼저 구하고 편차 제곱합을 더한다(두 번 계산). pandas `rolling().std()`는 값을 더하고 빼며 갱신해서 창 값이 모두 같을 때 SQL `stddev_samp`(0)와 어긋난다. 실데이터 73,611행 x 45개 롤링 열로 dbt mart와 비교하면 `rolling().std()`는 최대 5.3e-5, `rolling.py`는 최대 4.5e-13 차이였고 NULL 위치는 모두 같았다(콘솔 출력). 테스트 기준(소수 6자리)은 그대로 두었다.

## 2026-12-12 5단계 API

| 대상 | 버전 | 비고 |
|---|---|---|
| fastapi | 0.165.2 | pipeline 이미지에 mlflow 의존성으로 이미 같은 판이 깔려 있었다 |
| uvicorn | 0.56.0 | 위와 같다 |
| httpx | 0.29.0 | pipeline에만 넣었다(`TestClient`용) |
| protobuf (api) | 6.33.6 | api만 따로 깔면 7.36.2가 들어온다. pipeline은 dbt-core가 7 미만을 요구해 6.33.6이라 api도 맞췄다 |
| 이미지 | `kamp-api:stage5`, `kamp-pipeline:stage5` | 둘 다 `python:3.11.18-slim-trixie` 기반. `kamp-pipeline:stage4`는 지우지 않았다 |

`api/requirements.txt`의 pandas·numpy·scipy·scikit-learn·lightgbm·shap·mlflow·psycopg는 `requirements-pipeline.txt`와 같은 판이다. 두 이미지의 `pip freeze`를 비교해 api에만 있는 판이 없는 것을 확인했다.

- 요청 열 이름은 `raw.shot_readings`와 같게 했다. 6단계 수집기가 받은 행을 이름을 바꾸지 않고 넘길 수 있고, 롤링 피처를 DB에서 다시 읽을 때도 같은 변환(`features/staging.py`)을 쓴다. 중복 열 top_temp3·bottom_temp3과 상수 열은 모델 피처에 없어서 받지 않는다(보내면 무시).
- 입력 검사는 적재 검사(`ingest/schema.py`)와 같은 기준이다. 수치 0 이상, null은 `molten_capacity`만. 여기에 `shot_ts` 시간대 필수, `row_no` 1 이상, 정수 열은 DB integer 범위를 더했다.
- 시작할 때 별칭 `Production`이 가리키는 버전 번호를 먼저 정하고 그 버전의 모델, 실행의 `features.json`·`threshold.json`을 읽는다. 모델의 피처 순서가 `features.json`과 다르면 로딩을 실패로 본다. 실패해도 프로세스는 떠 있고 `/health`·`/predict`·`/model-version`이 503이다.
- `/health`는 모델과 DB가 모두 될 때만 200이다. compose healthcheck가 이 경로를 쓴다. 예측 기록이 DB 오류로 실패하면 `/predict`도 503을 내고 응답을 돌려주지 않는다(기록 없이 예측만 나가는 일이 없게).
- 롤링 분기는 아티팩트의 피처 목록에 `_roll_mean`·`_roll_std`·`_diff`로 끝나는 피처가 있을 때만 탄다. 지금 버전 1에는 없다. 분기는 `tests/test_api.py`가 합성 데이터의 롤링 모델과 가짜 저장소로 확인한다.
- DB 접속은 요청마다 새로 연다. 한 사람이 시뮬레이터로 보내는 양이라 연결 풀은 넣지 않았다.
- api 컨테이너는 `.env` 전체가 아니라 DB 접속 값만 받고, 이미지 안에서는 root가 아닌 사용자로 돈다. 메모리는 약 284MiB를 쓴다(`docker stats`, 예측 몇 건 뒤).

## 2026-12-12 6단계 이미지·패키지 버전

| 대상 | 버전 | 비고 |
|---|---|---|
| `eclipse-mosquitto` | `2.1.4-alpine` | 고를 때 최신(2.1.4, 2026-11-17). 설정은 `listener 1883`, `allow_anonymous true` 두 줄 |
| `grafana/grafana` | `13.3.3` | 13.4.0이 갓 나온 판이라 같은 날 나온 13.3 계열 패치를 골랐다. `grafana/grafana-oss`는 갱신이 멈춰 쓰지 않았다. 이미지가 2.04GB다 |
| paho-mqtt | 2.2.0 | `mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, ...)`로 만든다 |
| 이미지 | `kamp-pipeline:stage5`(같은 태그로 다시 빌드) | `ingest` 서비스도 이 이미지를 쓴다 |

paho-mqtt는 `requirements-pipeline.txt`가 아니라 `docker/pipeline.Dockerfile`의 별도 `RUN` 줄로 깔았다. 그 파일을 고치면 pip 설치 층(약 1.9GB)을 통째로 다시 만들고, 이날 C 드라이브 여유가 9.1GB에서 Grafana 이미지를 받은 뒤 6.9GB였다. 별도 줄로 두면 기존 층을 그대로 쓰고 새 층은 1MB 남짓이다. 디스크 여유가 생기면 `requirements-pipeline.txt`로 옮긴다. 그 전까지 7단계 Airflow venv와 CI는 paho-mqtt가 없다. 수집기·시뮬레이터는 paho를 `main()` 안에서만 import해서 `tests/test_ingest.py`는 paho 없이 돈다.

## 2026-12-12 6단계 실시간 경로

- 시뮬레이터는 원본 CSV를 다시 읽는다(DB의 `raw.shot_readings`가 아니라). README 구조도대로 CSV가 센서 대신이고, 타임라인 4열은 `ingest/timeline.py`로 다시 붙여 배치 적재와 같은 값이 된다. 시험 구간 경계는 `training/data.py`의 `TEST_DAYS`(14)를 그대로 쓴다. 메시지에는 원본 23열과 타임라인 4열을 모두 넣는다(라벨 포함). `raw.shot_stream`이 `raw.shot_readings`와 같은 열이라 그대로 넣기 위해서다. 실제 라인이라면 라벨은 검사 공정에서 나중에 붙는다.
- 중복: `ml.predictions`에는 유일 키가 없다(5단계). 스키마를 바꾸지 않고, 수집기가 `raw.shot_stream`에 `on conflict do nothing ... returning`으로 넣어 새로 들어간 경우에만 `/predict`를 부른다.
- 적재와 `/predict`를 한 트랜잭션으로 묶었다. 예측이 5xx·연결 오류로 실패했는데 적재만 남으면, 그 샷은 다시 보내도 "이미 있음"이라 영영 예측되지 않는다. 묶어 두면 실패 때 아무것도 남지 않고 같은 메시지를 다시 보내면 처리된다. 반대로 `/predict`는 성공했는데 그 뒤 커밋이 실패하면 예측만 남고, 다시 보낼 때 예측이 한 번 더 들어간다. 이 경우는 드물다고 보고 막지 않았다.
- API가 4xx로 거절한 행과 DB 범위를 넘는 값(`psycopg.DataError`)은 다시 보내도 결과가 같아서 격리한다. 그 밖의 오류(DB·API가 내려감)는 로그만 남기고 다음 메시지로 넘어간다. QoS 1의 PUBACK은 콜백이 끝난 뒤 나가므로 이 메시지는 브로커가 다시 주지 않는다. 같은 메시지를 다시 보내야 한다.
- 메시지 검사는 배치와 같은 `split_valid`에 몇 가지를 더했다: JSON의 `NaN`·`Infinity` 금지(빈 값은 null), 열 누락, `row_no` 정수·범위, `shot_ts` 시간대 필수, `prod_date` 날짜 형식. 한 행짜리 DataFrame에서는 문자 열에 숫자가 오면 `split_valid`가 행을 가르지 못하고 예외를 올리는데, 수집기는 이것도 격리로 처리한다.
- 수집기는 메시지마다 DB에 새로 접속한다(5단계 API와 같은 방식). 600배속 100건에서 문제가 없었다.
- 수집기는 client_id `kamp-ingest`, `clean_session=False`로 붙는다. 수집기를 멈춘 채 3건을 보내고 다시 켜면 3건이 바로 들어오는 것을 확인했다. 브로커 지속 저장은 꺼져 있어 브로커를 재시작하면 쌓인 메시지는 사라진다.
- Mosquitto 이미지가 `/mosquitto/data`, `/mosquitto/log`를 볼륨으로 선언해서 compose가 이름 없는 볼륨 두 개를 만든다. 지속 저장을 켜지 않아 비어 있다.

## 2026-12-12 Grafana

- 데이터 소스·대시보드·경보 규칙을 모두 파일로 프로비저닝한다(`monitoring/grafana/`). DB 비밀번호는 파일에 쓰지 않고 grafana 컨테이너 환경변수(`$POSTGRES_PASSWORD`)를 읽는다. 관리자 비밀번호는 `.env`의 `GRAFANA_ADMIN_PASSWORD`이고, 비어 있으면 compose가 시작하지 않는다.
- 시작할 때 인터넷에서 플러그인을 받거나 사용 통계를 보내지 않도록 `GF_PLUGINS_PREINSTALL_DISABLED`, `GF_ANALYTICS_*`를 껐다.
- Grafana는 `.env`의 DB 계정(소유자)으로 붙는다. 읽기 전용 역할을 만들려면 마이그레이션과 `.env` 값이 하나 더 필요해서 이번에는 두지 않았다. 포트가 127.0.0.1에만 열려 있다는 것에 기댄다.
- 경보 규칙의 임계값은 대시보드에 숫자로 쓰지 않았다. API가 모델 버전의 임계값으로 이미 판정해 `ml.predictions.alert`에 남기므로 규칙은 최근 5분의 `alert` 행 수가 0보다 큰지만 본다. 모델을 바꿔도 규칙을 고칠 일이 없다. 알림 채널(메일 등)은 설정하지 않았다.
- 처음 띄울 때 대시보드 폴더를 uid로, 경보 규칙 폴더를 이름으로 만들게 해서 이 PC의 `grafana-data` 볼륨에는 "KAMP" 폴더가 두 개 생겼다. 프로비저닝한 폴더는 API로 지울 수 없어 남겨 두었다. 설정은 둘 다 이름으로 고쳤고, 볼륨 없이 띄운 임시 컨테이너에서는 폴더가 하나만 생기는 것을 확인했다.
- 메모리(`docker stats`, 600배속 100건 직후): grafana 408MiB, mosquitto 11MiB, ingest 91MiB.
- 5단계 API를 확인하려고 넣은 합성 샷 예측 1행(`ml.predictions` row_no 1, `shot_ts` 2030-03-04)은 지우지 않았다. 대시보드는 `predicted_at` 기준이라 그 뒤 시간 범위에는 나오지 않고, README 실시간 경로 절 표의 예측 행 수도 `raw.shot_stream`에 있는 `row_no`만 센 값이다.

## 2026-12-13 7단계 버전과 구성

| 대상 | 버전 | 비고 |
|---|---|---|
| evidently | 0.7.23 | pipeline 이미지에 `docker/pipeline.Dockerfile` 끝 별도 `RUN` 줄로 깔았다(paho-mqtt와 같은 이유, 6단계 절). 같은 태그 `kamp-pipeline:stage5`로 다시 빌드했고 이미지가 2.11GB에서 2.61GB가 됐다. `pip check` 문제 없음, pandas 3.0.6 그대로 |
| `apache/airflow` | `3.4.0-python3.11` | `airflow/Dockerfile`. 태그에 `-python3.11`이 없으면 Python 3.12 이미지다. 이 표를 적을 때는 이미지를 받기 전이었다(빌드는 아래 Airflow 빌드와 실행 절) |
| ruff-pre-commit / pre-commit-hooks / nbstripout | v0.17.6 / v6.0.0 / 0.9.2 | 각 저장소의 고를 때 최신 태그. ruff·nbstripout은 `requirements-dev.txt`와 같은 판 |
| actions/checkout / actions/setup-python | v7.0.1 / v7.1.0 | 고를 때 최신 릴리스 |

- Airflow compose는 공식 3.4.0 `docker-compose.yaml`에서 redis, airflow-worker, flower, `AIRFLOW__CELERY__*` 두 줄을 빼고 `AIRFLOW__CORE__EXECUTOR`를 LocalExecutor로 바꿨다. 남긴 것은 airflow-init, airflow-apiserver, airflow-scheduler, airflow-dag-processor, airflow-triggerer다. 3.4.0 아키텍처 문서상 triggerer는 deferrable 작업을 쓰지 않으면 없어도 되지만 남겼다. airflow-cli(`profiles: [debug]`)는 넣지 않았다.
- 메타 DB는 timescaledb의 `airflow` DB(2단계 초기화 SQL이 만든 것)다. 비밀번호는 URI에 넣지 않고 mlflow와 같이 `PGUSER`·`PGPASSWORD`로 넘긴다. `.env` 전체를 넘기지 않고 필요한 값만 `environment:`에 적었다.
- 공식 예시와 다르게 한 것: 예제 DAG을 끈다(`LOAD_EXAMPLES=false`). airflow-init의 자원 경고·폴더 목록 출력을 빼고 Airflow 키 세 개가 비었는지 먼저 본다. 키를 compose의 `:?`로 막으면 Airflow를 쓰지 않는 `docker compose up`까지 멈추기 때문이다. JWT 비밀값이 비면 공식 예시는 고정 문자열을 넣지만 여기서는 init이 멈춘다. config·plugins 폴더는 마운트하지 않는다. 저장소를 `/opt/kamp`에, `dags/`와 `airflow/logs/`를 각 자리에 마운트한다. 포트는 127.0.0.1에만 연다.
- C 드라이브 여유가 6.1GB라 Airflow 이미지를 받으려면 기존 이미지를 지워야 해서, Airflow 서비스 전부에 `profiles: ["airflow"]`를 붙였다. `docker compose up`은 Airflow를 빌드·실행하지 않는다. 이미지를 빌드한 뒤 profile을 지운다(compose 파일 주석에도 적었다). 아래 Airflow 빌드와 실행 절에서 빌드하고 지웠다.
- DAG 작업은 BashOperator로 `/opt/pipeline-venv/bin/...`을 부른다. venv에는 `requirements-pipeline.txt`와 paho-mqtt·evidently를 한 번의 pip 호출로 깐다. pipeline 이미지는 세 번에 나눠 깔았으므로, 빌드 뒤 두 환경의 `pip freeze`를 비교해야 한다(5단계 절의 방식).

## 2026-12-13 승격 규칙 (retrain_weekly)

`training/promote.py`. `train.py --no-promote`가 등록한 가장 최근 버전과 별칭 `Production` 버전을 비교한다. 비교 값은 두 버전의 태그 `valid_pr_auc`(검증 구간 앞까지만 학습한 모델의 검증 예측, `docs/problem_definition.md` 3절)다. 검증 구간이 같은지는 각 버전 실행의 파라미터 `valid_row_no_min`, `valid_row_no_max`, `valid_rows`로 본다. 다르면 옮기지 않는다. 같고 새 값이 더 클 때만 별칭을 옮긴다(같으면 그대로). `Production` 별칭이 없으면 옮기지 않는다. 결과는 새 버전의 태그 `promotion_decision`(`promoted`, `not_better`, `valid_split_differs`, `no_production_alias`)과 비교한 버전·값·검증 구간으로 남긴다. 가장 최근 버전이 이미 `Production`이면 태그를 쓰지 않고 끝낸다(버전 1만 있을 때 실제로 돌려 확인했다).

## 2026-12-13 드리프트 리포트

- 기준은 학습 구간 전체(`mart.fct_shot_features`, `training/data.py`의 분할), 비교는 `staging.stg_shot_stream`(dbt view)에서 `prod_date`가 마지막 날짜 라벨에서 6일 전 이후인 샷이다. `shot_ts`는 날짜 라벨과 맞지 않는 재구성 값이라(라벨 2021-09-28인 스트림 샷의 `shot_ts`가 2021-10-24\~25, 콘솔 출력) 분할과 같은 날짜 라벨을 썼다. 스트림이 비어 있으면 시험 구간 마지막 7개 날짜 라벨이다. 파일 이름의 기준일은 비교 데이터의 마지막 `prod_date`다.
- 변수는 `feature_list(rolling=False, mechanical=True)`의 15개다. 판정은 `DataDriftPreset` 기본값(열 50% 이상이면 데이터셋 드리프트, 열별 방법은 Evidently가 고른다)을 바꾸지 않았다. 열별 판정은 `snapshot.dict()`의 `ValueDrift` 값과 임계값으로 읽고, `DriftedColumnsCount`와 개수가 다르면 멈춘다.
- 첫 결과(스트림 100샷)는 15/15였다. 학습 구간 안의 기간을 비교 데이터로 넣어도 10\~14개가 드리프트로 나와서 이 판정은 지금 데이터에서 변별력이 낮다. 숫자는 README 드리프트 절. 판정 기준은 바꾸지 않았다.
- `summary.csv`는 실행마다 한 줄을 붙인다. 같은 기준일로 다시 돌리면 HTML은 덮어쓰고 요약 줄은 하나 더 생긴다(`run_at`으로 가린다).

## 2026-12-13 CI와 pre-commit

- CI는 `ubuntu-24.04`, Python 3.11에서 `requirements-pipeline.txt`와 paho-mqtt·evidently·ruff를 깐다. DB 계정은 서비스 컨테이너 전용 값(`ci`)이다. 순서는 ruff → `psql`로 `db/init/01_schemas.sql` → 합성 CSV를 `ci_raw`에 적재 → `dbt build --target ci` → `pytest`. GitHub Actions에서 push마다 돈다.
- pre-commit의 nbstripout은 `--keep-id`를 준다. 0.9.2는 기본으로 셀 id를 0, 1, 2…로 바꿔서, 옵션 없이 돌리면 노트북 여러 줄이 바뀐다.
- `privacy_check.py`는 pre-commit에서 `language: python`(표준 라이브러리만 씀), 파일 목록 없이 스테이징한 내용을 검사한다.

## 2026-12-13 Airflow 빌드와 실행

- C 드라이브 여유가 29GB로 늘어 `kamp-airflow:stage7`을 빌드하고 compose의 `profiles: ["airflow"]`와 그 주석을 지웠다. 이제 `docker compose up`이 Airflow 다섯 서비스를 같이 띄운다. 이미지는 5.69GB이고, 빌드 뒤 C 드라이브 여유는 14GB였다(`docker system df` 기준 빌드 캐시 17.4GB, 그중 회수 가능 6.5GB. 지우지 않았다).
- `pip freeze` 비교: pipeline 이미지와 `/opt/pipeline-venv`가 183개 패키지 중 다섯 개에서 달랐다(google-auth 2.63.3/2.63.4, narwhals 2.30.0/2.31.0, regex 2026.12.6/2026.12.8, sqlglot 30.38.0/30.39.0, uvloop 0.23.0/0.24.0, 앞이 pipeline). venv를 나중에 깔아 새 판이 잡힌 것이라 `airflow/Dockerfile`에서 pipeline 쪽 판으로 고정했고, 다시 빌드한 뒤 차이가 없어졌다.
- 메모리(Docker 할당 10GB, `docker stats`): 전부 떠 있을 때 mlflow 2.0GiB, scheduler 390MiB, apiserver 276MiB, triggerer 244MiB, dag-processor 213MiB이고 나머지는 앞 단계와 비슷했다. `retrain_weekly`(시행 3회)가 도는 동안 15초마다 잰 최댓값은 scheduler 1.7GiB, 컨테이너 합계 5.5GiB였다. triggerer는 그대로 둔다.
- `retrain_weekly` 시험 실행(`N_TRIALS=3`)은 버전 2를 등록했다. 검증 PR-AUC 0.885755로 Production 버전 1(0.890571)보다 낮아 `promotion_decision=not_better`가 붙고 별칭은 버전 1에 남았다. 두 버전의 검증 구간(row_no 51581\~61895, 10,315행)은 같았다. 학습 단계가 덮어쓴 `reports/model`·`reports/figures`는 `git restore`로 되돌렸다. gitignore 대상인 `data/processed/test_predictions.csv`는 버전 2 학습 결과로 바뀐 채다.
- `tests/test_dags.py`는 저장소의 `dags/`를 읽을 때 `_common`을 못 찾아 실패했다. Airflow는 설정한 dags 폴더만 `sys.path`에 넣기 때문이다. 테스트에서 그 폴더를 `sys.path`에 넣게 고쳤고, Airflow 컨테이너에 pytest 9.2.0을 임시로 깔아 돌려 통과했다. 이미지에는 pytest를 넣지 않았다.
