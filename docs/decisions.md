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
