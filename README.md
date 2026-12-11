# 주조 공정 불량 예측 (KAMP 주조 공정최적화 AI 데이터셋)

KAMP의 주조 공정 데이터(샷 1회가 1행)로 샷 단위 불량을 예측하고, 불량과 함께 움직이는 공정 변수를 찾는 프로젝트다. 지금은 2단계(Pandera 검사, TimescaleDB 적재, dbt 모델)까지 되어 있다. 열 설명은 `docs/data_dictionary.md`, 분할·지표·결측·0 값 처리는 `docs/problem_definition.md`에 있다.

작업은 0~7단계로 나눠 한다. 문서에 나오는 단계 번호는 이 표의 번호다.

| 단계 | 내용 |
|---|---|
| 0 | 환경 준비와 원본 확인 |
| 1 | EDA, 데이터 사전, 문제 정의 |
| 2 | Pandera 검사, TimescaleDB 적재, dbt 모델 |
| 3 | SQL 분석, Tableau용 집계 추출 |
| 4 | LightGBM 학습, MLflow |
| 5 | FastAPI 예측 API |
| 6 | CSV를 센서 신호처럼 다시 흘리는 시뮬레이터, MQTT, Grafana |
| 7 | Airflow, Evidently |

## 데이터 받는 법

원본 CSV는 이용 조건이 확실하지 않아 저장소에 넣지 않았다.

1. KAMP(www.kamp-ai.kr)에 가입하고 "주조 공정최적화 AI 데이터셋"에서 `Investment_Casting.csv`를 내려받는다.
2. 내려받은 파일을 `data/raw/Investment_Casting.csv`로 복사한다.
3. 아래 명령으로 받은 파일이 이 저장소가 가정한 파일과 같은지 본다. 마지막 줄이 `mismatch: 0`이어야 한다.

```bash
py -3.13 -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements-dev.txt
.venv/Scripts/python.exe scripts/check_raw.py
```

결과는 `docs/data_check.md`에 표로 남는다. 테스트는 원본 대신 `tests/fixtures/synthetic_shots.csv`(난수로 만든 500행)를 쓴다.

```bash
.venv/Scripts/python.exe -m pytest -q
```

## 출처

중소벤처기업부, Korea AI Manufacturing Platform(KAMP), 주조 공정최적화 AI 데이터셋, 스마트제조혁신추진단(㈜인터엑스), 2022.12.23., www.kamp-ai.kr

Ministry of SMEs and Startups., and KAIST(Korea Advanced Institute of Science and Technology). (2022, December 23). Casting process optimization AI dataset. Korea AI Manufacturing Platform(KAMP). https://www.kamp-ai.kr/

국문·영문 출처 표기는 KAMP 가이드북 p.1의 양식을 따랐다.
