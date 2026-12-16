# 주조 공정 불량 예측 (KAMP 주조 공정최적화 AI 데이터셋)

다이캐스팅 기계가 금형에 쇳물을 한 번 밀어 넣어 제품 하나를 찍는 것을 샷이라고 한다. 샷마다 남는 온도·압력 기록으로 그 제품이 불량인지 예측하고, 불량과 함께 움직이는 공정 변수를 찾은 프로젝트다. 데이터는 KAMP가 공개한 다이캐스팅 공정 데이터이고 샷 1회가 1행이다. 원본 적재부터 분석, 학습, 실시간 예측, 모니터링까지 이어서 만들었다.

사용 기술

- 언어: Python 3.11, SQL
- 저장·변환: TimescaleDB(PostgreSQL 17), dbt, Pandera
- 모델: LightGBM, Optuna, SHAP, scikit-learn, MLflow
- 서빙·실시간: FastAPI, MQTT(Mosquitto)
- 모니터링·시각화: Grafana, Evidently, Tableau
- 운영: Airflow, Docker Compose, GitHub Actions, pytest, pre-commit(ruff)
- 3D 시각화(`twin/`): three.js, esbuild

버전은 `requirements-pipeline.txt`와 `docs/decisions.md`에 있다.

![데이터 흐름](docs/img/pipeline_flow.gif)

그림의 파란 줄은 쌓인 데이터를 한꺼번에 처리하는 배치 흐름이다. 원본 CSV를 검사해 TimescaleDB(시계열 DB)에 넣고 dbt(SQL로 표를 정리하는 도구)로 다듬는다. 다듬은 표에서 SQL 분석과 Tableau 대시보드용 집계표, LightGBM 학습, Evidently 드리프트 리포트가 갈라진다. 학습한 모델은 MLflow에 버전으로 등록되고 FastAPI로 띄운 예측 API가 그 모델을 읽는다.

주황 줄은 실시간 흐름이다. 실제 설비 대신 시뮬레이터가 시험 구간 샷을 MQTT 메시지로 한 건씩 다시 흘려 보낸다. 수집기가 메시지를 검사해 저장하고 새로 들어온 샷만 API에 예측을 맡긴다. 들어온 샷과 예측 결과는 Grafana 대시보드에 뜬다.

점선은 Airflow가 일정대로 다시 돌리는 작업이다(매일 dbt, 매주 재학습·승격, 매주 드리프트 점검). DAG 세 개는 로컬 Airflow에서 `dags test`로 한 번씩 돌렸고, CI는 push마다 GitHub Actions에서 돈다. 이 그림은 줄여 그린 것이라 검사에 걸린 행이 가는 격리 테이블 같은 것은 빠져 있다. 다 그린 그림은 아래 "구조" 절에 있고, 멈춘 그림은 `docs/img/pipeline_flow.png`다.

한눈에 보면 이렇다.

- 모델은 LightGBM이다. 마지막 2주치(11,717샷, 불량 472건)는 채점용으로 남겨 두고, 모델과 설정을 다 정한 뒤 채점했다. 기준 설정에서 불량 472건 중 388건(82%)에 경보가 났고, 경보 710건 중 388건(55%)이 실제 불량이었다(`reports/model/metrics.csv`).
- 같은 시험에서 단순한 비교 모델 넷보다 점수가 높았다. 가장 나은 비교 모델(로지스틱 회귀)과 견줘도, 날짜를 다시 뽑아 잰 점수 차이의 범위가 0보다 위에 있었다(아래 "왜 LightGBM인가").
- SQL 구간 분석에서 불량률 차이가 가장 컸던 변수는 주입 압력이다. 주입 압력이 가장 낮은 구간(학습 구간 샷의 약 11%)에 학습 구간 불량 2,805건 중 1,656건(59%)이 몰려 있다(`reports/sql/02_defect_by_decile.csv`). 같이 움직였다는 뜻이고 원인이라는 뜻은 아니다.
- 이 모델을 예측 API로 띄우고, 시험 구간 샷을 실제 라인처럼 한 건씩 다시 흘려 보내 들어오는 대로 예측하고 경보를 내게 했다(아래 "실시간 경로와 Grafana"에 화면이 있다).

읽기 전에 알아 둘 말

- 학습·검증·시험 구간: 데이터를 시간순으로 나눴다. 학습 구간(2021-09-27까지)으로 모델을 만들고, 그 끝 일부인 검증 구간으로 설정을 고르고, 마지막 14개 날짜(2021-09-28\~10-11)인 시험 구간은 모든 결정이 끝난 뒤 채점한다. 처음 보는 뒷날의 데이터에서 얼마나 맞는지 보려는 것이다.
- PR-AUC: 불량일 가능성이 높은 순으로 샷을 세웠을 때 실제 불량이 앞쪽에 얼마나 몰리는지를 0\~1로 잰 값이다. 아무렇게나 세우면 불량 비율(시험 구간 0.040)이 나온다.
- 기준선(B0\~B3): LightGBM이 정말 나은지 견주려고 같이 돌린 단순한 방법이다. B0 무작위, B1 로지스틱 회귀, B2 의사결정나무, B3 PCA 재구성 오차(양품과 얼마나 다른지를 점수로 씀).
- 임계값: 모델이 낸 불량 확률이 이 값 이상이면 경보를 낸다. 낮추면 불량을 더 잡지만 오경보(멀쩡한 샷에 낸 경보)도 는다.
- 정밀도·재현율: 정밀도는 경보 가운데 실제 불량의 비율, 재현율은 실제 불량 가운데 경보가 난 비율이다.
- 비용비: 불량 하나를 놓치는 손해를 멀쩡한 샷에 경보를 잘못 내는 손해의 몇 배로 볼지다. 비용비 10은 10배로 본다는 뜻이고, 이 비용의 합이 가장 작아지는 임계값을 고른다.
- 롤링 피처: 지금 샷 바로 앞 5샷의 평균·표준편차·변화량이다. 앞 샷들의 흐름을 모델에 주려고 만들었다.
- 교차검증(CV): 학습 구간을 시간순으로 다섯 번 잘라, 앞부분으로 학습하고 바로 뒤를 맞혀 본 점수의 평균이다.
- SHAP: 모델이 예측마다 어느 변수 값에 얼마나 기댔는지 나눠 보여 주는 값이다. 평균 크기가 클수록 모델이 많이 쓴 변수다.
- 날짜 묶음 부트스트랩 95% 구간: 날짜를 다시 뽑아 같은 계산을 2,000번 해서 얻은 범위다. 같은 날 샷끼리 닮아 있어서 샷이 아니라 날짜 단위로 뽑는다. Wilson 95% 구간은 샷을 서로 독립으로 보고 낸 불량률 구간이라 이보다 좁게 나온다.

열 설명은 `docs/data_dictionary.md`, 분할·지표·처리 결정은 `docs/problem_definition.md`, 버전과 설계 결정은 `docs/decisions.md`에 있다. 작업은 0\~7단계로 나눠 했고, 아래에 나오는 "3단계"\~"6단계"는 `docs/decisions.md`의 단계 이름이다.

글은 데이터, 구조, 결과, 실행, 한계 순이다. 결과만 보려면 "결과" 절의 "SQL 분석"과 "모델"부터 읽으면 된다.

## 데이터

출처

중소벤처기업부, Korea AI Manufacturing Platform(KAMP), 주조 공정최적화 AI 데이터셋, 스마트제조혁신추진단(㈜인터엑스), 2022.12.23., www.kamp-ai.kr

Ministry of SMEs and Startups., and KAIST(Korea Advanced Institute of Science and Technology). (2022, December 23). Casting process optimization AI dataset. Korea AI Manufacturing Platform(KAMP). https://www.kamp-ai.kr/

국문·영문 출처 표기는 KAMP 가이드북 p.1의 양식을 따랐다.

원본 CSV와 샷 한 번이 한 행으로 남는 파일은 저장소에 넣지 않았다. 데이터셋 페이지의 이용 조건이 "콘텐츠 변경허용" 한 줄뿐이라 재배포 범위가 확실하지 않아서다. 저장소에는 날짜나 값 구간으로 묶은 집계표만 있다.

받는 법

1. KAMP(www.kamp-ai.kr)에 가입하고 "주조 공정최적화 AI 데이터셋"에서 `Investment_Casting.csv`를 내려받는다.
2. 내려받은 파일을 `data/raw/Investment_Casting.csv`로 복사한다.
3. 아래 명령의 마지막 줄이 `mismatch: 0`이면 이 저장소가 가정한 파일과 같다.

```bash
py -3.13 -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
.venv/Scripts/python.exe scripts/check_raw.py
```

받은 파일은 73,612행 × 23열, 라벨(PassOrFail) 1이 3,277행이고 라벨이 빈 행이 1개다. 날짜 라벨은 2021-08-04\~2021-10-11의 64개다(`docs/data_check.md`). 라벨 있는 73,611행 기준 불량 비율은 4.45%다. 라인과 제품은 각각 하나뿐이다.

## 구조

```mermaid
flowchart LR
  A[KAMP CSV<br/>수동 다운로드] --> L[load_raw.py<br/>Pandera 검사]
  L --> E[(TimescaleDB<br/>raw.shot_readings)]
  L --> Q[(raw.quarantine)]
  E --> F[dbt<br/>staging → intermediate → mart]
  F --> S[sql/ 분석 쿼리<br/>run_sql.py]
  F --> T[tableau/export_extracts.py<br/>집계 CSV]
  T --> M[Tableau]
  F --> G[training/<br/>LightGBM + Optuna + SHAP]
  G --> H[MLflow<br/>실험·레지스트리]
  G --> T
  H --> I[FastAPI<br/>/predict]
  I --> P[(ml.predictions)]
  A --> SIM[simulator.py<br/>시험 구간 재생]
  OPC[실제 공장이라면<br/>PLC → OPC UA 게이트웨이] -. 이 자리 .-> SIM
  SIM -- "MQTT QoS 1<br/>factory/line_no1/CylinderHead/shot" --> MQ[Mosquitto]
  MQ --> ING[ingest.py<br/>Pandera 검사]
  ING --> ST[(raw.shot_stream)]
  ING --> Q
  ING -. 새 샷만 .-> I
  ST --> GR[Grafana<br/>대시보드·경보]
  P --> GR
  ST --> EV[drift_report.py<br/>Evidently]
  F --> EV
  AF[Airflow] -. 매일 dbt build .-> F
  AF -. 매주 재학습·승격 .-> G
  AF -. 매주 드리프트 .-> EV
```

점선 상자(OPC UA)는 구현하지 않았고 위치만 표시했다. 실제 라인이면 PLC 태그를 OPC UA 게이트웨이가 읽어 MQTT로 내보내고, 이 저장소에서는 시뮬레이터가 CSV로 그 역할을 대신한다. Airflow가 하는 작업은 pipeline 컨테이너에서 손으로도 돌릴 수 있다(아래 실행).

| compose 서비스 | 호스트 포트 | 하는 일 |
|---|---|---|
| `timescaledb` | `127.0.0.1:${PG_PORT}`(기본 5432) | 분석 DB `kamp`. `raw.shot_readings`는 `shot_ts` 기준 하이퍼테이블이고 압축을 걸었다 |
| `mlflow` | `127.0.0.1:${MLFLOW_PORT}`(기본 5000) | MLflow 추적 서버. 메타데이터는 같은 Postgres의 `mlflow` DB, 모델 파일은 `mlflow-artifacts` 볼륨 |
| `api` | `127.0.0.1:${API_PORT}`(기본 8000) | 예측 API. 시작할 때 레지스트리의 `casting_defect_lgbm@Production`을 읽고, 예측마다 `ml.predictions`에 한 행을 쓴다 |
| `mosquitto` | `127.0.0.1:${MQTT_PORT}`(기본 1883) | MQTT 브로커. 설정은 `mosquitto/mosquitto.conf`(리스너 1883, 익명 허용) |
| `ingest` | 없음 | 수집기(`ingest/ingest.py`). `factory/#`를 구독해 검사 → `raw.shot_stream` 또는 `raw.quarantine`, 새로 들어간 샷만 `/predict`. pipeline과 같은 이미지 |
| `grafana` | `127.0.0.1:${GRAFANA_PORT}`(기본 3000) | 대시보드 `casting-live`와 경보 규칙 하나. 데이터 소스·대시보드·경보는 `monitoring/grafana/`에서 프로비저닝한다 |
| `pipeline` | 없음 | Python 3.11 작업용 컨테이너(`profiles: ["tools"]`). 적재, dbt, SQL 분석, 학습, 드리프트, 시뮬레이터, 테스트를 여기서 돌린다 |
| `airflow-init`, `airflow-apiserver`, `airflow-scheduler`, `airflow-dag-processor`, `airflow-triggerer` | `airflow-apiserver`만 `127.0.0.1:${AIRFLOW_PORT}`(기본 8080) | `docker compose up`으로 같이 뜬다(`airflow-init`은 한 번 돌고 끝난다). LocalExecutor, 메타데이터는 같은 Postgres의 `airflow` DB. DAG 작업은 이미지 안 `/opt/pipeline-venv`(pipeline과 같은 패키지)로 돈다 |

dbt 모델 계보는 `docs/dbt_lineage.md`에 있다. staging에서 바꾸는 것은 다음과 같다(결정 근거는 `docs/decisions.md`).

- 라벨 이름을 `is_defect`로 바꾸고, 상수 열 top_temp4·bottom_temp4를 뺀다.
- mold_temperature(용융온도) 0과 molten_capacity(용탕량) 0은 NULL로 바꾼다. 용탕량 빈칸은 NULL 그대로 두고 `molten_capacity_missing` 표시 열을 붙인다. mechanical_strength(형체력) 0은 그대로 둔다.
- 라벨이 빈 1행(row_no 925)은 적재 때 `raw.quarantine`으로 간다.

`int_shot_rolling`은 공정 변수 15개마다 직전 5샷의 평균·표본표준편차와 변화량 `x(t-1) - x(t-2)`를 만든다. 창은 현재 샷을 넣지 않는다(`rows between 5 preceding and 1 preceding`). dbt 단일 테스트(singular test) `assert_rolling_excludes_current`가 이것을 확인한다.

## 결과

### SQL 분석

학습 구간(날짜 라벨 2021-09-27까지, 61,894샷)에서 구간별 불량률 차이가 가장 큰 변수는 주입 압력이었다. 값이 가장 낮은 구간의 불량률이 나머지 구간보다 높고 95% 구간도 겹치지 않는다(아래 표 첫 행). 냉각수 온도와 하금형온도 1도 가장 낮은 구간의 불량률이 높다.

불량이 나기 전에 미리 보이는 신호는 이 비교에서 찾지 못했다. 불량 샷 직전 5샷은 양품 샷 직전 5샷보다 주입 압력 평균이 낮지만(562.5 대 651.6), 직전 5샷이 모두 양품이었던 샷끼리만 비교하면 이 차이가 15개 변수 모두에서 거의 사라진다. 직전 창의 차이는 직전 창에 불량 샷이 섞여 있는지와 겹쳐 있다(`reports/sql/03_pre_defect_lag.csv`).

이 절의 숫자는 불량과 함께 움직인 정도다. 원인이라는 뜻이 아니고 검정도 하지 않았다.

쿼리는 `sql/`에 있고 각 파일 첫 줄이 무엇을 묻는지다. 01a·01b는 전체 기간, 02\~04는 피처 선택에 쓰일 수 있어서 학습 구간만 읽는다. 결과에 샷 수와 불량 수가 있으면 `run_sql.py`가 불량률의 Wilson 95% 구간(`ci_low`, `ci_high`)을 붙인다. "높다"는 두 구간이 겹치지 않을 때만 썼다.

| 쿼리 | 결과 | 출처 |
|---|---|---|
| 02 주입 압력 10분위 | 최하위 구간(82\~642, 6,672샷) 24.8%(23.8\~25.9%). 나머지 구간은 1.1\~3.2% | `reports/sql/02_defect_by_decile.csv` |
| 02 냉각수 온도 10분위 | 최하위 구간(5\~29, 6,318샷) 20.8%(19.8\~21.8%). 나머지 1.4\~3.7% | 같은 파일 |
| 02 하금형온도 1 10분위 | 값이 낮을수록 불량률이 높다. 최하위(54\~286) 18.6%(17.6\~19.5%), 최상위(595\~797) 0.82%(0.62\~1.09%) | 같은 파일 |
| 02 용탕량 10분위 | 최상위 구간(23\~653, 1,912샷) 9.3%(8.0\~10.6%). 결측(빈칸과 0, 13,040샷) 4.1%(3.8\~4.5%), 나머지 구간 3.8\~5.6% | 같은 파일 |
| 02 용융온도·두 사이클 시간 | 구간별 불량률이 3.3\~5.8% 안에 있다. 다른 변수보다 폭이 좁다 | 같은 파일 |
| 03 불량 직전 5샷 | 직전 5샷 평균의 (불량 - 양품) 표준화 차이: 주입 압력 -2.28, 비스킷 두께 +1.06, 하금형온도 1 -1.02, 냉각수 온도 -1.00. 주입 압력은 현재 샷 값의 차이(-3.50)보다 작고, 비스킷 두께는 현재 샷 값의 차이(+0.92)보다 오히려 크다 | `reports/sql/03_pre_defect_lag.csv` |
| 03 직전 5샷이 모두 양품인 경우 | 불량 948샷. 위 차이가 15개 변수 모두 절댓값 0.11 이하로 줄어든다 | 같은 파일 `*_after_5_good` |
| 03 직전 5샷 변화 x(t-1) - x(t-5) | 불량 직전 주입 압력 변화 평균 -22.7, 양품 직전 +1.1. 불량이 5건 이상인 날짜 48개 중 44개에서 같은 방향. 냉각수 온도는 47개 | 같은 파일 |
| 04 샷 순번 구간 | 101\~200번째 샷 1.86%(1.52\~2.27%), 501\~1,000번째 5.25%(4.95\~5.56%). 1\~5번째 6.4%(4.0\~10.1%)는 샷이 250개뿐이라 구간이 넓다 | `reports/sql/04_defect_by_count_position.csv` |
| 01a 날짜 라벨별 | 날짜별 불량률 0\~24%, 표준편차 3.1%p. 24%는 마지막 날(2021-10-11, 75샷 중 18건) | `reports/sql/01a_defect_by_prod_date.csv` |
| 01b 재구성 시각 하루 단위 | 98개 묶음(2021-08-04\~2021-11-09), 불량률 1.5\~11.2%, 표준편차 1.8%p. 98개 중 56개 묶음에 날짜 라벨이 2\~3개 섞인다 | `reports/sql/01b_defect_by_shot_ts_day.csv` |

읽을 때 알아 둘 것

- 03의 비교는 직전 5샷 안에 불량이 섞여 있는지에 크게 좌우된다. 앞 샷이 불량이면 다음 샷이 불량일 비율이 35.7%라(`reports/eda_numbers.json` `label_lag1_train`) 불량 샷의 직전 창에는 불량 샷이 많이 들어 있다. 그 효과를 뺀 `*_after_5_good` 값이 0 근처라는 것은, 직전 5샷의 공정 변수만으로 첫 불량을 미리 알아채기는 어렵다는 쪽을 가리킨다. 모델에 직전 5샷 롤링 피처를 넣어 봤을 때도 학습 구간 CV PR-AUC가 오르지 않았다(아래 모델 절).
- 03의 변화량은 `x(t-1) - x(t-5)`다. 행이 한 줄씩 번갈아 다른 흐름처럼 바뀌는 날이 많아서(`docs/problem_definition.md` 6절) 같은 흐름끼리 빼려고 홀수 거리끼리 뺐다. dbt 롤링 피처의 변화량 `x(t-1) - x(t-2)`와는 다르다.
- 02는 같은 값을 가진 샷을 한 구간에 모았다. 값 종류가 적은 변수(주입 압력 7구간, 냉각수 온도 8구간, 용융온도 8구간, 형체력 6구간)는 구간 수가 10보다 적고 구간마다 샷 수가 다르다.
- 01a와 01b는 같은 샷을 다른 시간 기준으로 묶은 것이다. 날짜 라벨과 시각 열이 서로 맞지 않아서(`docs/decisions.md` 시간 열) 재구성 시각으로 묶으면 하루에 날짜 라벨 여러 개가 섞이고 날짜별 차이가 평평해진다. 일별 집계와 분할은 날짜 라벨로 한다.
- Wilson 구간은 샷을 서로 독립으로 보고 낸 구간이다. 실제로는 같은 날, 이웃한 샷끼리 묶여 있어 구간이 좁게 나온다. 위 표의 "높다"에 해당하는 다섯 비교(주입 압력·냉각수 온도 최하위 대 나머지, 하금형온도 1 최하위 대 최상위, 용탕량 최상위 대 결측, 샷 순번 501\~1,000 대 101\~200)는 학습 구간 날짜 50개를 다시 뽑는 묶음 부트스트랩(B=2000)으로도 불량률 차이의 95% 구간이 0을 포함하지 않았다. 다만 구간 폭은 Wilson보다 넓다. 주입 압력 최하위 구간은 Wilson 23.8\~25.9%, 묶음 부트스트랩 18.4\~36.1%였다(`reports/bootstrap_compare.csv`, `scripts/bootstrap_sql_compare.py`).

### 모델

분할·지표·기준선은 `docs/problem_definition.md` 3·4절, 학습 설계와 버전은 `docs/decisions.md` 4단계 절에 있다. 요약하면 이렇다.

- 순서는 `row_no`다. 학습 구간 안에서 `TimeSeriesSplit(5)`로 튜닝하고 마지막 겹(row_no 51,581\~61,895, 2021-09-19\~09-27, 10,315샷)을 검증 구간으로 쓴다. 임계값과 피처 묶음은 검증 구간 앞까지만 학습한 모델로 정하고, 최종 모델은 학습 구간 전체로 다시 학습한다.
- 주 지표는 PR-AUC다(이유는 아래 "왜 LightGBM인가"). 구간마다 불량 비율이 달라 각 구간의 B0를 같이 적는다.
- 피처는 현재 샷 공정 변수 13개에 `production_count`와 `molten_capacity_missing`을 더한 15개다. 중복 열 top_temp3·bottom_temp3(top_temp2·bottom_temp2로 값이 정해짐)은 뺐다.

#### 왜 LightGBM인가

LightGBM은 처음부터 주 모델로 두고, 이 데이터에서 그 선택이 맞는지를 기준선 넷과 견줘 확인했다. LightGBM이 기준선보다 높지 않으면 그대로 적기로 미리 정해 두었다(`docs/problem_definition.md` 4절).

설정을 고르는 데 쓴 검증 구간에서도, 마지막에 채점한 시험 구간에서도 LightGBM의 PR-AUC가 가장 높았다.

시험 구간 결과(`reports/model/metrics.csv`). 기준선은 LightGBM과 같은 피처를 쓰고, 정밀도·재현율 칸의 임계값은 모두 비용비 10(다음 절)으로 각자의 검증 예측에서 정했다.

| 모델 | 시험 PR-AUC (95% 구간) | 시험 B0 | 검증 PR-AUC | 검증 B0 | 시험 ROC-AUC | 정밀도 | 재현율 |
|---|---|---|---|---|---|---|---|
| B0 무작위 | 0.040 | 0.040 | 0.043 | 0.043 | 0.5 | | |
| B1 로지스틱 회귀 | 0.789 (0.755\~0.834) | 0.040 | 0.737 | 0.043 | 0.942 | 0.996 | 0.578 |
| B2 의사결정나무(깊이 6) | 0.723 (0.665\~0.784) | 0.040 | 0.705 | 0.043 | 0.897 | 0.708 | 0.714 |
| B3 PCA 재구성 오차 | 0.744 (0.695\~0.801) | 0.040 | 0.690 | 0.043 | 0.898 | 0.972 | 0.583 |
| LightGBM | 0.839 (0.784\~0.898) | 0.040 | 0.891 | 0.043 | 0.956 | 0.546 | 0.822 |

구간은 시험 구간 날짜 14개를 다시 뽑는 묶음 부트스트랩(B=2000)이다. 날짜가 14개뿐이라 넓다. LightGBM의 검증 PR-AUC 0.891은 기본 seed 한 번의 값이고, 아래 묶음 표의 0.895는 seed 1\~5 평균이다. 같은 날짜 뽑기로 잰 LightGBM과 각 기준선의 PR-AUC 차이는 B1 +0.050(0.017\~0.080), B3 +0.095(0.069\~0.133), B2 +0.116(0.082\~0.159)로, 세 구간 모두 0을 포함하지 않는다(`reports/model/pr_auc_diff.csv`). 정밀도·재현율은 임계값에 따라 맞바뀌므로 모델끼리 이 두 칸만으로 견주지 않는다. B1은 검증 예측에서 고른 임계값이 높게(0.843) 잡혀 정밀도가 높고 재현율이 낮다.

그 밖에 적어 둘 것은 이렇다.

- PR-AUC를 주 지표로 둔 것은 불량이 4.45%뿐이어서다(`docs/problem_definition.md` 4절). ROC-AUC는 보조로 적었다. 같은 시험 구간에서 LightGBM과 B1의 차이가 ROC-AUC로는 0.014(0.956 대 0.942), PR-AUC로는 0.050이다.
- 기준선과 다른 점이 하나 더 있다. 용탕량은 원본의 22.2%가 비어 있는데, LightGBM은 빈칸을 그대로 받고 B1·B3는 학습 구간 중앙값으로 채워 넣는다(`docs/problem_definition.md` 7절).
- 피처는 네 묶음(롤링 피처 넣음·뺌 × 형체력 넣음·뺌)을 따로 튜닝하고, 결과를 보기 전에 코드에 적어 둔 규칙으로 골랐다. 롤링 피처는 학습 구간 CV PR-AUC가 오를 때만, 형체력은 검증 PR-AUC가 오를 때만 넣는다(`docs/decisions.md` 4단계 학습 설계). 그 결과가 롤링 피처를 빼고 형체력을 넣은 15개 피처다(아래 피처 묶음 비교).

#### 왜 비용비 10인가

불량은 보수적으로 다룬다. 놓치지 않는 것이 먼저이고 오경보를 줄이는 것은 그다음이다. 그래서 놓친 불량에 오경보보다 훨씬 큰 무게를 주되, 오경보가 감당할 만한 수준에 머무는 중간 값으로 10을 골랐다(2026-12-12 결정).

불량 하나와 오경보 하나의 손해를 실제 돈으로 매긴 자료는 없다. 그래서 1·5·10·20·50 다섯 값을 처음부터 후보로 두고 모두 계산했다(`docs/problem_definition.md` 8절). 10은 시험 구간 결과를 보기 전에 정해 학습 코드에 기준값으로 넣고 돌렸고(`training/threshold.py`), 임계값은 비용비마다 검증 구간에서만 골랐다. 시험 결과를 보고 20 같은 다른 값으로 옮기면 시험 구간으로 설정을 고르는 셈이 되므로 바꾸지 않았다.

아래는 비용비마다 검증 구간에서 고른 임계값을 시험 구간(불량 472건, 양품 11,245샷)에 적용한 결과다(`reports/model/cost_curve.csv`).

| 비용비 | 임계값 | 놓친 불량 | 오경보 | 잡은 불량 | 정밀도 | 재현율 |
|---|---|---|---|---|---|---|
| 1 | 0.838 | 125 | 51 | 347 | 0.872 | 0.735 |
| 5 | 0.349 | 92 | 216 | 380 | 0.638 | 0.805 |
| 10 (기준) | 0.207 | 84 | 322 | 388 | 0.546 | 0.822 |
| 20 | 0.117 | 68 | 468 | 404 | 0.463 | 0.856 |
| 50 | 0.063 | 55 | 759 | 417 | 0.355 | 0.883 |

- 비용비를 올리면 놓친 불량에 무게가 더 실려 임계값이 내려간다. 그러면 잡는 불량이 늘고 오경보도 는다. 1에서 50까지 가면 잡은 불량은 70건(347 → 417) 늘고 오경보는 708건(51 → 759) 는다.
- 10은 그 사이에 있다. 5에서 10으로 올리면 불량 8건을 더 잡는 대신 오경보가 106건 늘었다(불량 1건당 약 13건). 10에서 20으로 올리면 16건을 더 잡고 오경보가 146건 늘었다(1건당 약 9건). 1 → 5는 33건 대 165건, 20 → 50은 13건 대 291건이다.
- 이 숫자는 시험 구간 한 번의 결과다. 구간과 범위는 아래 자세한 값에 있다.
- 시험 비용(놓친 불량 × 비용비 + 오경보)은 비용비마다 놓친 불량에 매기는 무게가 달라서 비용비끼리 견주지 않는다.

자세한 값(`reports/model/cost_curve.csv`, `reports/figures/cost_curve.png`). 임계값 범위는 seed 1\~5로 다시 고른 값, 정밀도·재현율은 시험 구간 날짜 묶음 부트스트랩 95% 구간이다. 시험 비용은 놓친 불량 수 × 비용비 + 오경보 수다.

| 비용비 | 임계값 seed 1\~5 범위 | 정밀도 95% 구간 | 재현율 95% 구간 | 시험 비용 / 경보 없을 때 비용 |
|---|---|---|---|---|
| 1 | 0.661\~0.819 | 0.784\~0.952 | 0.673\~0.804 | 176 / 472 |
| 5 | 0.249\~0.309 | 0.520\~0.805 | 0.729\~0.885 | 676 / 2,360 |
| 10 (기준) | 0.142\~0.271 | 0.434\~0.728 | 0.749\~0.895 | 1,162 / 4,720 |
| 20 | 0.074\~0.179 | 0.358\~0.644 | 0.779\~0.931 | 1,828 / 9,440 |
| 50 | 0.051\~0.102 | 0.276\~0.489 | 0.808\~0.952 | 3,509 / 23,600 |

- 위 비교표의 임계값은 기본 seed 모델의 검증 예측에서 골랐다. seed를 바꾸면 같은 비용비에서도 임계값이 이 범위만큼 움직이고, 비용비 1·5는 기본 seed 값이 범위 밖에 있다. 임계값 하나를 소수 셋째 자리까지 믿을 근거는 없다.
- 비용비 10의 검증 구간 비용은 0.01 간격 격자에서 임계값 0.10\~0.36이 모두 최저(673, 임계값 0.20)의 10% 안에 든다(`reports/model/cost_curve_valid_grid.csv`). 곡선 바닥이 넓어서 임계값을 조금 옮겨도 비용이 크게 변하지 않는다.

![비용비별 검증 구간 비용 곡선](reports/figures/cost_curve.png)

피처 묶음 비교(`reports/model/variants.csv`). 묶음마다 같은 탐색 공간에서 25회 튜닝하고, 고른 설정을 seed 1\~5로 다시 돌려 범위를 쟀다.

| 묶음 | 피처 수 | 학습 구간 CV PR-AUC (seed 1\~5) | 검증 PR-AUC (seed 1\~5) |
|---|---|---|---|
| 롤링 포함, 형체력 포함 | 54 | 0.828 (0.826\~0.830) | 0.884 (0.884\~0.885) |
| 롤링 제외, 형체력 포함 (최종) | 15 | 0.839 (0.836\~0.841) | 0.895 (0.893\~0.897) |
| 롤링 포함, 형체력 제외 | 50 | 0.835 (0.833\~0.837) | 0.877 (0.874\~0.880) |
| 롤링 제외, 형체력 제외 | 14 | 0.835 (0.835\~0.836) | 0.888 (0.886\~0.890) |

- 롤링 피처(직전 5샷 평균·표준편차·변화량)는 형체력을 넣은 쌍에서 CV PR-AUC를 0.839에서 0.828로 낮췄다. seed 범위가 겹치지 않는다. 결과를 보기 전에 코드에 적어 둔 규칙(형체력을 넣은 쌍에서 CV PR-AUC가 더 높으면 넣는다, `docs/decisions.md` 4단계 학습 설계)대로 뺐다. 3단계 03 쿼리에서 직전 5샷이 모두 양품인 샷끼리 보면 직전 창 차이가 사라졌던 것과 같은 방향이다.
- 형체력(mechanical_strength)은 넣은 쪽의 검증 PR-AUC가 0.895, 뺀 쪽이 0.888이라 넣었다. seed 범위는 겹치지 않지만 차이는 0.007이다. 학습 구간에서 형체력 0인 97샷 중 96샷이 불량이라(`docs/problem_definition.md` 7.5절), 형체력이 샷이 끝난 뒤 기록되는 값이면 누수일 수 있다. 측정 시점 자료가 없어 확인하지 못했다. 이 97샷은 모두 주입 압력이 낮은 극단에도 들어 있다.
- 표의 시험 PR-AUC 열은 `variants.csv`에만 두었다. 선택이 끝난 뒤 같은 평가에서 낸 참고값이고 선택에는 쓰지 않았다. 롤링을 넣은 묶음의 시험 PR-AUC(0.855)가 최종 묶음(0.839)보다 높게 나왔지만 설정은 바꾸지 않았다.

SHAP(`reports/figures/shap_bar.png`, `reports/model/shap_importance.csv`, `reports/model/shap_vs_sql.csv`). 최종 모델이 시험 구간 샷에 낸 예측의 평균 |SHAP|(로그 오즈)이다.

| 변수 | SHAP 순위 | SQL 02 구간별 불량률 폭 순위 |
|---|---|---|
| 슬리브 온도 | 1 | 9 |
| 상금형온도 1 | 2 | 8 |
| 하금형온도 2 | 3 | 2 |
| 주입 압력 | 4 | 1 |
| 하금형온도 1 | 5 | 5 |
| 냉각수 온도 | 11 | 4 |

- SQL 순위는 `reports/sql/02_defect_by_decile.csv`에서 변수별 구간 불량률 최대 - 최소(결측 구간 제외)로 매겼다. 하금형온도 3·상금형온도 3은 SQL에서 2·6위지만 중복 열이라 모델에 없다.
- 두 방법이 함께 상위에 올린 것은 주입 압력, 하금형온도 2, 하금형온도 1이다. 슬리브 온도와 상금형온도 1은 단변수 구간으로는 불량률 차이가 작은데 모델은 많이 썼다. 이 두 열은 행이 한 줄씩 번갈아 다른 흐름처럼 바뀌는 열이기도 하다(`docs/problem_definition.md` 6절). 모델이 다른 변수와의 조합으로 쓴 것인지, 흐름 구분을 대신한 것인지는 확인하지 않았다.
- SHAP은 모델이 어떤 값에 기댔는지를 보여 줄 뿐이다. SHAP이 큰 변수를 바꾸면 불량이 준다는 근거가 아니다.
- 표의 SHAP 순위는 SQL 02에도 있는 모델 변수 13개 안에서 매겼다. 아래 그림은 모델 피처 15개를 다 놓은 것이라 `production_count`(8위)와 `molten_capacity_missing`(15위)이 끼어, 냉각수 온도가 12위로 나온다(`reports/model/shap_importance.csv`).

![평균 |SHAP| 상위 15개 피처](reports/figures/shap_bar.png)

MLflow 실험 `casting-defect`에 튜닝 4건, 기준선 4건, 최종 1건이 있다. 최종 모델은 레지스트리 `casting_defect_lgbm` 버전 1이고 별칭 `Production`이 달려 있다. 버전 태그에 검증 PR-AUC, 임계값, 비용비 결정 문구를 적었고 피처 목록(`features.json`)과 임계값(`threshold.json`)을 아티팩트로 남겼다. 시험 구간 날짜별 예측 집계는 `tableau/extracts/pred_vs_actual_daily.csv`다.

### 예측 API

`docker compose up -d --build --wait`로 뜨고, 화면으로 눌러 보려면 `http://localhost:8000/docs`다.

| 경로 | 하는 일 |
|---|---|
| `POST /predict` | 샷 1건을 받아 불량 확률, 경보 여부(확률 ≥ 임계값), SHAP 기여가 큰 피처 3개를 돌려주고 `ml.predictions`에 쓴다 |
| `GET /health` | DB 연결과 모델 로딩 상태. 둘 중 하나라도 안 되면 503 |
| `GET /model-version` | 레지스트리 모델 이름·버전·별칭·임계값·실행 ID |

- 요청 열 이름은 `raw.shot_readings`와 같다(`facility_cycletime` 등). 예시는 `tests/fixtures/sample_shot.json`(합성 데이터 한 행)이다. 필수 열이 빠지거나 타입이 틀리거나 음수이면 422다. `molten_capacity`만 null을 받고, `shot_ts`는 시간대가 붙은 시각만 받는다.
- 0 값 처리와 `molten_capacity_missing`은 학습 때 dbt가 한 변환(`dbt/macros/shot_columns.sql`)을 `features/staging.py`가 똑같이 한다. `tests/test_rolling_parity.py`가 합성 데이터에서 이 경로의 값이 dbt mart와 소수 6자리까지 같은지 본다.
- 지금 모델(버전 1)에는 롤링 피처가 없어서 직전 샷을 읽지 않는다. 별칭이 롤링 피처가 든 모델로 옮겨지면, API가 `raw.shot_readings`와 `raw.shot_stream`에서 `row_no`가 더 작은 직전 5샷을 `row_no`로 중복 없이 골라 `features/rolling.py`로 계산한다.
- 모델을 바꾸려면 MLflow에서 별칭 `Production`을 다른 버전으로 옮기고 `docker compose restart api`를 한다. 모델·피처 목록·임계값은 별칭이 가리키는 한 버전에서 같이 읽는다.
- 확률은 4단계 최종 모델의 값을 그대로 쓴다. 임계값 0.207은 검증 구간 앞까지만 학습한 모델로 정한 값이라 확률 눈금이 조금 다를 수 있다(한계 참고).
- API를 직접 두 번 부르면 `ml.predictions`에 두 행이 남는다. 테이블에 유일 키가 없어서다. MQTT 경로는 수집기가 새로 적재된 샷에만 API를 불러서 늘지 않는다(아래).

### 실시간 경로와 Grafana

시뮬레이터는 원본 CSV에 타임라인 열을 붙인 뒤 시험 구간(마지막 14개 날짜 라벨, row_no 61,896\~)만 `row_no` 순으로, 샷 하나를 JSON 메시지 하나로 QoS 1 발행한다. 메시지 사이는 `shot_ts` 간격을 배속으로 나눈 만큼 쉰다. 빈 값은 null로 보낸다.

수집기는 메시지마다 다음을 한다.

- JSON이 아니거나, 열이 빠졌거나, `shot_ts`에 시간대가 없거나, Pandera 검사(`ingest/schema.py`, 배치 적재와 같은 규칙)에 걸리거나, DB 범위를 넘는 값이면 `raw.quarantine`(`source='stream'`)에 원본 메시지와 걸린 규칙을 남긴다.
- 통과하면 `raw.shot_stream`에 `on conflict do nothing`으로 넣는다. 유일 키는 `(shot_ts, row_no)`다. 새로 들어갔을 때만 `/predict`를 부른다. 그래서 같은 메시지가 다시 와도 행과 예측이 늘지 않는다.
- 적재와 `/predict`는 한 트랜잭션이다. API가 5xx를 내거나 닿지 않으면 적재도 되돌려서, 같은 메시지를 다시 보내면 처음부터 처리된다. API가 4xx로 거절하면 격리한다.
- 수집기는 client_id를 고정하고 `clean_session=False`로 붙는다. 수집기가 잠깐 내려가 있어도 브로커가 그동안의 QoS 1 메시지를 쌓아 둔다(브로커를 재시작하면 사라진다).

6단계를 확인하려고 앞 100샷을 600배속으로 두 번 보낸 결과다(출처: 콘솔 출력, 2026-12-12).

| | 첫 번째 | 같은 100건 다시 |
|---|---|---|
| `raw.shot_stream` 행 | 100 | 100 |
| `raw.quarantine`(stream) 행 | 0 | 0 |
| 그 샷들의 `ml.predictions` 행 | 100 | 100 |

이 100샷 중 경보는 4건이었고 Grafana 경보 규칙이 firing 상태가 되는 것을 API로 확인했다. 스트림으로 들어간 100행은 같은 `row_no`의 `raw.shot_readings` 행과 27개 열이 모두 같았다(빈 용탕량 2건 포함).

대시보드 `casting-live`의 패널은 용융온도·주입 압력 추이, 불량 확률(점), 경보 횟수, 받은 샷 수, 격리된 메시지 수다. 재생하는 샷의 `shot_ts`는 2021년이라 시간 축은 `raw.shot_stream.ingested_at`과 `ml.predictions.predicted_at`이다.

경보 규칙은 1분마다 최근 5분의 `ml.predictions`에서 `alert`(확률 ≥ 모델 임계값)가 참인 행을 세어 1건 이상이면 발화한다. 알림 채널은 설정하지 않아서 Grafana 화면의 경보 목록에만 나온다.

![Grafana 대시보드 casting-live](docs/img/grafana_live.gif)

이 화면은 본 스택에서 찍은 것이 아니다. 같은 이미지·대시보드·모델로 따로 띄운 녹화용 DB(스트림과 예측 테이블이 빈 상태)에 시뮬레이터를 60배속으로 돌려 찍었다. 5초마다 찍은 화면을 한 장에 1.1초씩 이어 붙여서 실제보다 약 4.5배 빠르게 보인다. 멈춘 화면은 `docs/img/grafana_live.png`다. 날짜를 골라 이런 시연 스택을 띄우는 스크립트는 `monitoring/demo/`에 있다.

- 마지막 화면의 받은 샷 120, 경보 횟수 9는 위에 적은 "100샷 중 경보 4건"과 받은 샷 수가 달라서 다르다. 같은 녹화에서 97샷까지 받았을 때는 경보가 4건이었다.
- 패널 제목 "용융온도 (mold_temperature)"는 열 이름(금형 온도)이 아니라 가이드북 설명을 따른 것이다(`docs/data_dictionary.md`).

### 드리프트 점검

드리프트는 운영 중에 들어오는 데이터의 분포가 학습 때와 달라지는 것이다. 점검 리포트는 만들었지만 Evidently 기본 판정으로는 학습 데이터에 들어 있는 기간을 견줘도 15개 변수 중 10개가 드리프트로 나왔다(아래 표). 그래서 지금은 판정 결과 대신 어느 변수가 얼마나 움직였는지 보는 용도로만 쓴다.

`monitoring/drift_report.py`는 학습 구간(61,894샷)을 기준으로, `raw.shot_stream`에서 마지막 날짜 라벨부터 7일 안의 샷을 비교 데이터로 삼는다. 스트림이 비어 있으면 시험 구간의 마지막 7개 날짜 라벨을 쓴다. 변수는 모델 피처 중 현재 샷 값 15개다(롤링 피처는 이 값에서 나온다). 판정은 Evidently 0.7.23 `DataDriftPreset` 기본값 그대로이고, 기준 데이터가 1,000행을 넘어 수치 열은 정규화 Wasserstein 거리 0.1 이상, 0/1 열(`molten_capacity_missing`)은 Jensen-Shannon 거리 0.1 이상이면 드리프트다.

6단계에서 흘려 보낸 100샷(2026-12-12, 날짜 라벨 2021-09-28 하루)으로 2026-12-13에 돌린 결과 15개 변수가 모두 드리프트로 나왔다(`reports/drift/summary.csv`). 이 숫자로 공정이 바뀌었다고 말할 수는 없다. 같은 판정을 기준 데이터 안쪽에 대 보면 이렇다(콘솔 출력, summary.csv에는 넣지 않았다).

| 비교 데이터 | 샷 수 | 드리프트 변수 |
|---|---|---|
| `raw.shot_stream` 100샷 | 100 | 15 / 15 |
| 학습 구간 가운데의 연속 100샷(학습 구간 30,001\~30,100번째) | 100 | 14 / 15 |
| 학습 구간 마지막 7개 날짜 라벨(기준 데이터의 일부) | 8,965 | 10 / 15 |
| 시험 구간 마지막 7개 날짜 라벨(스트림이 비었을 때의 대체 구간) | 3,893 | 14 / 15 |

기준 데이터에 들어 있는 기간조차 15개 중 10개가 드리프트로 나온다. 두 달치 전체 분포와 며칠치 이하를 견주면 기본 판정은 네 경우 모두 10개 이상을 드리프트로 냈다. 왜 그런지는 따로 보지 않았다. 판정 기준(기준 구간, 거리 임계값)을 이 데이터에 맞추는 일은 하지 않았다.

리포트 HTML(`reports/drift/drift_*.html`, 4.4MB)은 커밋하지 않는다(gitignore). 열 때는 브라우저로 바로 연다.

### Tableau

`tableau/extracts/`의 집계 CSV 네 개(날짜 라벨별 불량률, 변수 구간별 불량률, 샷 순번 구간별 불량률, 시험 구간 날짜별 예측 대 실제)로 만든다. 만드는 순서는 `tableau/dashboard_spec.md`에 있다. Tableau Desktop 2026.3에서 만들었고, 워크북(`.twbx`)은 저장소에 넣지 않았다. 시트별 캡처는 `docs/img/tableau_*.png`에 있다.

![Tableau 대시보드](docs/img/tableau_dashboard.png)

시험 구간 날짜별 실제 불량률과 평균 예측 확률은 대시보드 밖에 따로 뒀다. 날짜가 14개뿐이라 모델 성능의 추세로 읽지 않는다.

![시험 구간 예측 대 실제](docs/img/tableau_pred_vs_actual.png)

### 원본 확인과 EDA

`docs/data_check.md`(원본 기대값 대조, 불일치 0건), `notebooks/01_eda.ipynb`와 `reports/figures/eda_*.png`, 숫자는 `reports/eda_numbers.json`.

### 3D 시각화

시험 구간 결과를 샷 순서대로 다시 돌려 보는 브라우저 3D 화면을 `twin/`에 따로 만들었다. 2021-10-07 하루를 재생하며 맞은 경보, 놓친 불량, 오경보가 쌓이는 모습과 비용비별 14일 혼동행렬을 보여 준다. 만든 방법과 실행은 [twin/README.md](twin/README.md)에 있다.

## 실행

Git Bash에서 저장소 루트를 현재 폴더로 두고 돌린다. Docker Desktop이 떠 있어야 하고, `.env.example`을 복사해 `.env`를 만들고 DB 계정 값을 넣어 둔다. 아래 `docker compose up -d --build --wait`로 모든 서비스를 띄우려면 Airflow 키 세 개(`FERNET_KEY`, `AIRFLOW__API_AUTH__JWT_SECRET`, `AIRFLOW_ADMIN_PASSWORD`)도 먼저 `.env`에 넣어야 한다. 만드는 법은 이 절 끝의 Airflow 문단에 있다.

```bash
export MSYS_NO_PATHCONV=1                  # Git Bash가 컨테이너 경로를 바꾸지 않게
RUN="docker compose run --rm -T pipeline"

docker compose build pipeline
docker compose up -d --wait timescaledb
$RUN python scripts/load_raw.py data/raw/Investment_Casting.csv   # raw 73,611행 + quarantine 1행
$RUN dbt build --project-dir dbt --profiles-dir dbt              # 모델과 테스트
$RUN python scripts/run_sql.py                                   # sql/*.sql → reports/sql/*.csv
$RUN python scripts/bootstrap_sql_compare.py                      # 날짜 묶음 부트스트랩 → reports/bootstrap_compare.csv
docker compose up -d --wait mlflow
$RUN python -m training.train --promote                         # 약 27분. reports/model, 그림, MLflow 등록
$RUN python tableau/export_extracts.py                           # → tableau/extracts/*.csv (학습 뒤에 돌린다)
$RUN python scripts/load_raw.py tests/fixtures/synthetic_shots.csv --schema ci_raw   # 롤링 패리티 테스트가 읽는 합성 샷 500행
$RUN dbt build --project-dir dbt --profiles-dir dbt --target ci                   # ci_ 스키마에 같은 모델을 한 번 더
$RUN pytest -q

docker compose up -d --build --wait                              # Airflow 키 세 개가 .env에 있어야 한다. 모든 서비스가 healthy로 뜨면 0
curl -s -X POST http://localhost:8000/predict -H 'Content-Type: application/json' -d @tests/fixtures/sample_shot.json
$RUN python simulator/simulator.py                               # 시험 구간 11,717샷을 60배속으로(약 1.2~2.7초에 한 건)
$RUN python simulator/simulator.py --speed 600 --limit 100       # 앞 100샷만 빠르게
docker compose exec mosquitto mosquitto_sub -t 'factory/#' -v     # 오가는 메시지 보기

$RUN python monitoring/drift_report.py                           # → reports/drift/drift_<기준일>.html, summary.csv에 한 줄
$RUN python -m training.train --no-promote && $RUN python -m training.promote   # retrain_weekly와 같은 순서

.venv/Scripts/pre-commit.exe install                             # 커밋 때 ruff·nbstripout·privacy_check
.venv/Scripts/pre-commit.exe run --all-files
```

Airflow는 다른 서비스와 같이 `docker compose up`으로 뜬다. `.env`에 `FERNET_KEY`, `AIRFLOW__API_AUTH__JWT_SECRET`, `AIRFLOW_ADMIN_PASSWORD`가 있어야 하고, 하나라도 비어 있으면 `airflow-init`이 멈춘다. `AIRFLOW_UID`는 비우면 50000(공식 이미지의 airflow 사용자)이다. 키는 pipeline 컨테이너에서 만들 수 있다.

```bash
$RUN python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"   # FERNET_KEY
$RUN python -c "import secrets; print(secrets.token_urlsafe(32))"                               # JWT 비밀값
docker compose up -d --build --wait
docker compose exec -T airflow-scheduler airflow dags list-import-errors
docker compose exec -T airflow-scheduler airflow dags test drift_check
```

화면은 `http://localhost:8080`(사용자 `admin`)이다. DAG은 만들어질 때 멈춤 상태라 화면에서 켜야 일정대로 돈다.

Grafana는 `http://localhost:3000`(사용자 `admin`, 비밀번호는 `.env`의 `GRAFANA_ADMIN_PASSWORD`)에서 KAMP 폴더의 "주조 라인 실시간"을 연다. 시뮬레이터가 돌고 있어야 값이 들어온다.

학습 시행 횟수는 `.env`의 `N_TRIALS`로 바꾼다(비우면 25). MLflow 화면은 `http://localhost:5000`이다.

`raw.shot_readings` 압축(`db/migrations/001_compress_shot_readings.sql`)은 위 순서에 없다. 따로 적용했다면 원본을 다시 넣기 전에 먼저 압축을 푼다(`docs/decisions.md` 압축 절). 테스트는 원본 대신 `tests/fixtures/synthetic_shots.csv`(난수 500행)를 `ci_raw` 스키마에 넣어 쓴다. `tests/test_extracts.py`만은 커밋된 집계 CSV를 읽는다.

## 한계

- 라인 하나, 제품 하나라 설비·금형별 비교를 할 수 없다.
- 날짜 라벨(`timestamp` 열)과 시각(`date` 열)이 서로 맞지 않는다. `shot_ts`는 샷 간격을 이어 붙인 재구성 값이고 마지막 샷이 2021-11-09로 날짜 라벨보다 늦다. 시간대(몇 시에 불량이 많은가) 해석은 하지 않는다.
- 시험 샷을 가릴 열이 없다. `production_count`가 1로 돌아가는 것이 가동 재시작인지도 모른다.
- 변수마다 언제 측정되는지 자료가 없다. 형체력처럼 샷이 끝난 뒤 기록되는 값이 섞였을 수 있다.
- SQL 분석은 관련성만 보여 준다. 검정하지 않았고 원인을 말하지 않는다.
- 시험 구간을 미리 본 범위: 01a·01b와 Tableau 일별 시트는 시험 구간(2021-09-28\~10-11)의 일별 불량률을 보인다. 저장소를 만들기 전에 원본을 처음 열어 볼 때 시험 구간 불량 수(472건)를 센 적이 있다. 02\~04와 피처 판단에는 학습 구간만 썼다. 결측·0 값 위치, 번갈아 바뀜 비율처럼 라벨을 쓰지 않는 집계는 시험 구간 기간까지 봤다(`docs/problem_definition.md` 9절).
- 4단계 코드를 확인하려고 시행 2회짜리 점검 실행을 한 번 돌렸고, 이때도 시험 구간 점수가 계산되어 그 값을 봤다(LightGBM 0.846). 그 뒤 바꾼 것은 시행 횟수 기본값(50 → 25, 실행 시간 때문)과 경고 메시지 끄기뿐이고, 선택 규칙·탐색 공간·임계값 규칙은 바꾸지 않았다.
- 형체력이 샷 뒤에 기록되는 값이면 최종 모델에 누수가 있다. 형체력을 뺀 모델의 검증 PR-AUC는 0.888로 넣은 모델(0.895)과 큰 차이가 없다(`reports/model/variants.csv`).
- 임계값을 정한 모델(검증 구간 앞까지 학습)과 시험 구간을 채점한 최종 모델(학습 구간 전체)은 다르다. 최종 모델의 확률 눈금이 달라졌을 수 있고, 이를 따로 맞추지 않았다.
- 비용 단가를 모른다. 비용비 10은 단가 없이 정한 값이고 실제 불량·오경보 비용에서 나온 값이 아니다.
- 5단계 API를 확인하려고 넣은 합성 샷 예측 1행(`ml.predictions` row_no 1, `shot_ts` 2030-03-04)이 남아 있다. 지우지 않았다. Grafana 패널은 `predicted_at` 기준이라 그때 이후 시간 범위에는 나오지 않는다.
- Grafana는 분석 DB에 `.env`의 DB 계정(소유자 계정)으로 붙는다. 읽기 전용 계정을 따로 두지 않았다. 포트는 127.0.0.1에만 열었다.
- DAG은 `airflow dags test`로 한 번씩만 돌렸고 일정대로 돈 적은 없다. `tests/test_dags.py`는 Airflow가 없는 곳에서 건너뛰므로 CI에서는 돌지 않는다. Airflow 컨테이너에서 pytest를 임시로 깔아 돌렸을 때는 통과했다.
- `retrain_weekly`의 학습 단계는 `train.py`를 그대로 부르므로 돌 때마다 `reports/model`의 CSV와 그림, `data/processed/test_predictions.csv`를 새 결과로 덮어쓰고 시험 구간도 다시 평가한다. 승격 여부는 검증 구간 PR-AUC로만 정한다. 2026-12-13 시험 실행(시행 3회)은 버전 2(검증 PR-AUC 0.8858)를 등록했고 버전 1(0.8906)보다 낮아 별칭을 옮기지 않았다. 덮어써진 `reports/` 파일은 되돌렸다.
- 이 데이터로 만든 공개 분석이 많다. 점수 경쟁보다 평가 방식과 파이프라인을 남기는 데 무게를 둔다.

## 규모가 커지면 바꿀 곳

지금은 라인 하나를 한 사람이 재생하는 규모(60배속이면 2초에 1건 안팎)에 맞췄다.

- MQTT → Kafka: 라인이 늘고 여러 소비자가 같은 흐름을 다시 읽어야 하면 보존 기간이 있는 로그가 필요하다. 수집기는 메시지마다 DB 접속을 새로 열고 API를 동기로 부르므로, 먼저 연결 풀과 묶음 적재(`COPY`)로 바꾼다.
- 단일 Postgres → 분리: 분석 DB, MLflow, Airflow 메타데이터가 한 컨테이너에 있다. 쓰기가 늘면 시계열 적재용과 메타데이터용을 나눈다.
- 로컬 → 클라우드: 지금은 Docker Compose 한 대다. 서비스 단위로 이미 나뉘어 있어서 옮길 때 바꿀 곳은 접속 주소 환경변수와 볼륨이다.
