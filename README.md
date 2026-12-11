# 주조 공정 불량 예측 (KAMP 주조 공정최적화 AI 데이터셋)

KAMP의 다이캐스팅 공정 데이터(53번 페이지 기준, 샷 1회가 1행)로 샷 단위 불량을 예측하고, 불량과 함께 움직이는 공정 변수를 찾는 프로젝트다. 지금은 3단계까지 되어 있다(0 환경 준비·원본 확인, 1 EDA·문제 정의, 2 Pandera 검사·TimescaleDB 적재·dbt 모델, 3 SQL 분석·Tableau용 집계 추출). 모델(LightGBM)은 아직 없다.

SQL 분석에서 나온 것은 이렇다. 학습 구간(날짜 라벨 2021-09-27까지, 61,894샷)만 봤다.

- 주입 압력이 가장 낮은 10% 구간(82~642)의 불량률은 24.8%(Wilson 95% 구간 23.8~25.9%)로, 나머지 구간(1.1~3.2%)과 구간이 겹치지 않는다. 냉각수 온도 하위 구간(5~29) 20.8%, 하금형온도 1 하위 구간(54~286) 18.6%도 같은 모양이다(`reports/sql/02_defect_by_decile.csv`).
- 불량 샷 직전 5샷은 양품 샷 직전 5샷보다 주입 압력이 낮다(평균 562.5 대 651.6). 그런데 직전 5샷이 모두 양품이었던 샷끼리만 비교하면 이 차이가 15개 변수 모두에서 거의 사라진다(표준화 차이 절댓값 0.11 이하). 직전 창의 차이는 불량이 연달아 나오는 데서 온 것이고, 불량 앞에 미리 나타나는 변화는 이 비교에서 보이지 않았다(`reports/sql/03_pre_defect_lag.csv`).
- 이 숫자들은 불량과 함께 움직인 정도다. 원인이라는 뜻이 아니고, 검정도 하지 않았다.

열 설명은 `docs/data_dictionary.md`, 분할·지표·처리 결정은 `docs/problem_definition.md`, 버전과 설계 결정은 `docs/decisions.md`에 있다.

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

받은 파일은 73,612행 × 23열, 라벨(PassOrFail) 1이 3,277행이고 라벨이 빈 행이 1개다. 날짜 라벨은 2021-08-04~2021-10-11의 64개다(`docs/data_check.md`). 라벨 있는 73,611행 기준 불량 비율은 4.45%다. 라인과 제품은 각각 하나뿐이다.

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
```

지금 있는 부분만 그렸다. 계획은 이 뒤에 LightGBM·MLflow(4단계), FastAPI(5단계), CSV를 센서 신호처럼 다시 흘리는 시뮬레이터와 MQTT·Grafana(6단계), Airflow·Evidently(7단계)를 붙이는 것이다. 실제 공장이라면 시뮬레이터 자리에 PLC → OPC UA 게이트웨이가 들어간다.

| compose 서비스 | 호스트 포트 | 하는 일 |
|---|---|---|
| `timescaledb` | `127.0.0.1:${PG_PORT}`(기본 5432) | 분석 DB `kamp`. `raw.shot_readings`는 `shot_ts` 기준 하이퍼테이블이고 압축을 걸었다 |
| `pipeline` | 없음 | Python 3.11 작업용 컨테이너(`profiles: ["tools"]`). 적재, dbt, SQL 분석, 테스트를 여기서 돌린다 |

dbt 모델 계보는 `docs/dbt_lineage.md`에 있다. staging에서 바꾸는 것은 다음과 같다(결정 근거는 `docs/decisions.md`).

- 라벨 이름을 `is_defect`로 바꾸고, 상수 열 top_temp4·bottom_temp4를 뺀다.
- mold_temperature(용융온도) 0과 molten_capacity(용탕량) 0은 NULL로 바꾼다. 용탕량 빈칸은 NULL 그대로 두고 `molten_capacity_missing` 표시 열을 붙인다. mechanical_strength(형체력) 0은 그대로 둔다.
- 라벨이 빈 1행(row_no 925)은 적재 때 `raw.quarantine`으로 간다.

`int_shot_rolling`은 공정 변수 15개마다 직전 5샷의 평균·표본표준편차와 변화량 `x(t-1) - x(t-2)`를 만든다. 창은 현재 샷을 넣지 않는다(`rows between 5 preceding and 1 preceding`). dbt 단일 테스트(singular test) `assert_rolling_excludes_current`가 이것을 확인한다.

## 실행

Git Bash에서 저장소 루트를 현재 폴더로 두고 돌린다. Docker Desktop이 떠 있어야 하고, `.env.example`을 복사해 `.env`를 만들고 DB 계정 값을 넣어 둔다.

```bash
export MSYS_NO_PATHCONV=1                  # Git Bash가 컨테이너 경로를 바꾸지 않게
RUN="docker compose run --rm -T pipeline"

docker compose build pipeline
docker compose up -d --wait timescaledb
$RUN python scripts/load_raw.py data/raw/Investment_Casting.csv   # raw 73,611행 + quarantine 1행
$RUN dbt build --project-dir dbt --profiles-dir dbt              # 모델과 테스트
$RUN python scripts/run_sql.py                                   # sql/*.sql → reports/sql/*.csv
$RUN python scripts/bootstrap_sql_compare.py                      # 날짜 묶음 부트스트랩 → reports/bootstrap_compare.csv
$RUN python tableau/export_extracts.py                           # → tableau/extracts/*.csv
$RUN pytest -q
```

`raw.shot_readings` 압축(`db/migrations/001_compress_shot_readings.sql`)은 위 순서에 없다. 따로 적용했다면 원본을 다시 넣기 전에 먼저 압축을 푼다(`docs/decisions.md` 압축 절). 테스트는 원본 대신 `tests/fixtures/synthetic_shots.csv`(난수 500행)를 `ci_raw` 스키마에 넣어 쓴다. `tests/test_extracts.py`만은 커밋된 집계 CSV를 읽는다.

## 결과

### SQL 분석

쿼리는 `sql/`에 있고 각 파일 첫 줄이 무엇을 묻는지다. 01a·01b는 전체 기간, 02~04는 피처 선택에 쓰일 수 있어서 학습 구간만 읽는다. 결과에 샷 수와 불량 수가 있으면 `run_sql.py`가 불량률의 Wilson 95% 구간(`ci_low`, `ci_high`)을 붙인다. "높다"는 두 구간이 겹치지 않을 때만 썼다.

| 쿼리 | 결과 | 출처 |
|---|---|---|
| 02 주입 압력 10분위 | 최하위 구간(82~642, 6,672샷) 24.8%(23.8~25.9%). 나머지 구간은 1.1~3.2% | `reports/sql/02_defect_by_decile.csv` |
| 02 냉각수 온도 10분위 | 최하위 구간(5~29, 6,318샷) 20.8%(19.8~21.8%). 나머지 1.4~3.7% | 같은 파일 |
| 02 하금형온도 1 10분위 | 값이 낮을수록 불량률이 높다. 최하위(54~286) 18.6%(17.6~19.6%), 최상위(595~797) 0.82%(0.62~1.09%) | 같은 파일 |
| 02 용탕량 10분위 | 최상위 구간(23~653, 1,912샷) 9.3%(8.0~10.6%). 결측(빈칸과 0, 13,040샷) 4.1%(3.8~4.5%), 나머지 구간 3.8~5.6% | 같은 파일 |
| 02 용융온도·두 사이클 시간 | 구간별 불량률이 3.3~5.8% 안에 있다. 다른 변수보다 폭이 좁다 | 같은 파일 |
| 03 불량 직전 5샷 | 직전 5샷 평균의 (불량 - 양품) 표준화 차이: 주입 압력 -2.28, 비스킷 두께 +1.06, 하금형온도 1 -1.02, 냉각수 온도 -1.00. 주입 압력은 현재 샷 값의 차이(-3.50)보다 작고, 비스킷 두께는 현재 샷 값의 차이(+0.92)보다 오히려 크다 | `reports/sql/03_pre_defect_lag.csv` |
| 03 직전 5샷이 모두 양품인 경우 | 불량 948샷. 위 차이가 15개 변수 모두 절댓값 0.11 이하로 줄어든다 | 같은 파일 `*_after_5_good` |
| 03 직전 5샷 변화 x(t-1) - x(t-5) | 불량 직전 주입 압력 변화 평균 -22.7, 양품 직전 +1.1. 불량이 5건 이상인 날짜 48개 중 44개에서 같은 방향. 냉각수 온도는 47개 | 같은 파일 |
| 04 샷 순번 구간 | 101~200번째 샷 1.86%(1.52~2.27%), 501~1,000번째 5.25%(4.95~5.56%). 1~5번째 6.4%(4.0~10.1%)는 샷이 250개뿐이라 구간이 넓다 | `reports/sql/04_defect_by_count_position.csv` |
| 01a 날짜 라벨별 | 날짜별 불량률 0~24%, 표준편차 3.1%p. 24%는 마지막 날(2021-10-11, 75샷 중 18건) | `reports/sql/01a_defect_by_prod_date.csv` |
| 01b 재구성 시각 하루 단위 | 98개 묶음(2021-08-04~2021-11-09), 불량률 1.5~11.2%, 표준편차 1.8%p. 98개 중 56개 묶음에 날짜 라벨이 2~3개 섞인다 | `reports/sql/01b_defect_by_shot_ts_day.csv` |

읽을 때 알아 둘 것

- 03의 비교는 직전 5샷 안에 불량이 섞여 있는지에 크게 좌우된다. 앞 샷이 불량이면 다음 샷이 불량일 비율이 35.7%라(`reports/eda_numbers.json` `label_lag1_train`) 불량 샷의 직전 창에는 불량 샷이 많이 들어 있다. 그 효과를 뺀 `*_after_5_good` 값이 0 근처라는 것은, 직전 5샷의 공정 변수만으로 첫 불량을 미리 알아채기는 어렵다는 쪽을 가리킨다. 4단계에서 롤링 피처가 PR-AUC를 올리는지로 다시 본다.
- 03의 변화량은 `x(t-1) - x(t-5)`다. 행이 한 줄씩 번갈아 다른 흐름처럼 바뀌는 날이 많아서(`docs/problem_definition.md` 6절) 같은 흐름끼리 빼려고 홀수 거리끼리 뺐다. dbt 롤링 피처의 변화량 `x(t-1) - x(t-2)`와는 다르다.
- 02는 같은 값을 가진 샷을 한 구간에 모았다. 값 종류가 적은 변수(주입 압력 7구간, 냉각수 온도 8구간, 용융온도 8구간, 형체력 6구간)는 구간 수가 10보다 적고 구간마다 샷 수가 다르다.
- 01a와 01b는 같은 샷을 다른 시간 기준으로 묶은 것이다. 날짜 라벨과 시각 열이 서로 맞지 않아서(`docs/decisions.md` 시간 열) 재구성 시각으로 묶으면 하루에 날짜 라벨 여러 개가 섞이고 날짜별 차이가 평평해진다. 일별 집계와 분할은 날짜 라벨로 한다.
- Wilson 구간은 샷을 서로 독립으로 보고 낸 구간이다. 실제로는 같은 날, 이웃한 샷끼리 묶여 있어 구간이 좁게 나온다. 위 표의 "높다"에 해당하는 다섯 비교(주입 압력·냉각수 온도 최하위 대 나머지, 하금형온도 1 최하위 대 최상위, 용탕량 최상위 대 결측, 샷 순번 501~1,000 대 101~200)는 학습 구간 날짜 50개를 다시 뽑는 묶음 부트스트랩(B=2000)으로도 불량률 차이의 95% 구간이 0을 포함하지 않았다. 다만 구간 폭은 Wilson보다 넓다. 주입 압력 최하위 구간은 Wilson 23.8~25.9%, 묶음 부트스트랩 18.4~36.2%였다(`reports/bootstrap_compare.csv`, `scripts/bootstrap_sql_compare.py`).

### Tableau

`tableau/extracts/`의 집계 CSV 세 개(날짜 라벨별 불량률, 변수 구간별 불량률, 샷 순번 구간별 불량률)로 만든다. 만드는 순서는 `tableau/dashboard_spec.md`에 있다. 캡처는 아직 없다.

### 원본 확인과 EDA

`docs/data_check.md`(원본 기대값 대조, 불일치 0건), `notebooks/01_eda.ipynb`와 `reports/figures/eda_*.png`, 숫자는 `reports/eda_numbers.json`.

## 한계

- 라인 하나, 제품 하나라 설비·금형별 비교를 할 수 없다.
- 날짜 라벨(`timestamp` 열)과 시각(`date` 열)이 서로 맞지 않는다. `shot_ts`는 샷 간격을 이어 붙인 재구성 값이고 마지막 샷이 2021-11-09로 날짜 라벨보다 늦다. 시간대(몇 시에 불량이 많은가) 해석은 하지 않는다.
- 시험 샷을 가릴 열이 없다. `production_count`가 1로 돌아가는 것이 가동 재시작인지도 모른다.
- 변수마다 언제 측정되는지 자료가 없다. 형체력처럼 샷이 끝난 뒤 기록되는 값이 섞였을 수 있다.
- SQL 분석은 관련성만 보여 준다. 검정하지 않았고 원인을 말하지 않는다.
- 시험 구간을 미리 본 범위: 01a·01b와 Tableau 일별 시트는 시험 구간(2021-09-28~10-11)의 일별 불량률을 보인다. 저장소를 만들기 전에 원본을 처음 열어 볼 때 시험 구간 불량 수(472건)를 센 적이 있다. 02~04와 피처 판단에는 학습 구간만 썼다. 결측·0 값 위치, 번갈아 바뀜 비율처럼 라벨을 쓰지 않는 집계는 시험 구간 기간까지 봤다(`docs/problem_definition.md` 9절).
- 이 데이터로 만든 공개 분석이 많다. 점수 경쟁보다 평가 방식과 파이프라인을 남기는 데 무게를 둔다.
