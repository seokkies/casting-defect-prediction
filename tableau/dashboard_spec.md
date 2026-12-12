# Tableau 대시보드 명세

`tableau/extracts/`의 집계 CSV 네 개로 만드는 품질·불량 분석 대시보드다. Tableau Desktop 기준으로 적었고, 메뉴 이름은 한국어 화면 기준이다(영어 화면이면 괄호 안 이름).

CSV는 `python tableau/export_extracts.py`가 만든다. 앞의 세 파일은 mart에서 다시 뽑고, 숫자는 `reports/sql/`의 같은 이름 쿼리 결과와 같다. 넷째 파일은 4단계 학습이 남긴 시험 구간 샷별 예측(`data/processed/test_predictions.csv`, 커밋하지 않는다)을 날짜 라벨별로 묶는다. 샷 한 번이 한 행인 파일은 없다.

| 파일 | 행 | 기간 | 한 행 | 같은 숫자가 있는 곳 |
|---|---|---|---|---|
| `daily_defect.csv` | 64 | 전체(학습 50개 날짜 + 시험 14개 날짜) | 날짜 라벨(`prod_date`) 하나 | `reports/sql/01a_defect_by_prod_date.csv` |
| `decile_defect.csv` | 141 | 학습 구간만 | 변수 하나 × 값 구간 하나 | `reports/sql/02_defect_by_decile.csv` |
| `count_position_defect.csv` | 8 | 학습 구간만 | `production_count` 구간 하나 | `reports/sql/04_defect_by_count_position.csv` |
| `pred_vs_actual_daily.csv` | 14 | 시험 구간만(14개 날짜) | 날짜 라벨(`prod_date`) 하나 | `reports/model/metrics.csv`의 LightGBM 행(14개 날짜를 합한 값) |

금형·설비별 비교 시트는 만들지 않는다. 파일에 라인 하나, 제품 하나뿐이라 나눌 단위가 없다.

## 저장과 공개

Tableau Public 앱을 쓰는 경우 작업은 Tableau Public 웹(공개 프로필)에만 저장된다. 저장하는 순간 누구나 볼 수 있다. 캡처만 하고 저장하지 않아도 된다. `.twbx`·`.hyper` 파일은 `.gitignore`에 들어 있어 커밋되지 않는다.

캡처는 `docs/img/tableau_<시트>.png`로 넣는다(예: `tableau_dashboard.png`, `tableau_trend.png`, `tableau_heatmap.png`, `tableau_count_position.png`).

## 0. 데이터 연결

1. Tableau를 열고 왼쪽 "연결 > 파일에 연결 > 텍스트 파일(Text file)"에서 `tableau/extracts/daily_defect.csv`를 고른다.
2. 데이터 원본 화면 오른쪽 아래 미리 보기에서 열 타입을 확인한다. `prod_date`는 날짜(달력 아이콘), `split`은 문자열(Abc), 나머지 숫자 열은 숫자(#)여야 한다. 날짜가 문자열로 잡히면 열 머리의 아이콘을 눌러 "날짜"로 바꾼다.
3. 같은 화면 왼쪽 "연결" 옆 "추가"로 `decile_defect.csv`, `count_position_defect.csv`, `pred_vs_actual_daily.csv`도 연결한다. 네 파일은 서로 조인하지 않는다. 각각 따로 데이터 원본으로 둔다(데이터 원본 화면 위쪽 캔버스에 하나씩만 올리고, 나머지는 "데이터 > 새 데이터 원본"으로 따로 만든다).
4. 네 원본 모두 `defect_rate`, `roll7_defect_rate`, `ci_low`, `ci_high`, `mean_probability`의 기본 숫자 형식을 백분율 소수 1자리로 바꾼다(필드 우클릭 > 기본 속성 > 숫자 형식 > 백분율).

## 1. 시트 "불량률 추이" (`daily_defect.csv`)

무엇을 보이나: 날짜 라벨별 불량률과 7일 이동 불량률, 학습·시험 구간 경계.

1. 열(Columns)에 `prod_date`를 놓고 우클릭 > "정확한 날짜(Exact Date)", 연속(초록)으로 둔다.
2. 행(Rows)에 `roll7_defect_rate`를 놓는다. 마크 유형 "선". 집계는 SUM이든 AVG든 한 날짜에 한 행이라 값이 같다.
3. 행에 `defect_rate`를 하나 더 놓고, 이 축의 마크 유형을 "원"으로 바꾼다. `shots`를 크기(Size)에 놓는다(샷이 18개뿐인 날도 있어 점 크기로 표본 크기를 보인다).
4. `defect_rate` 축 우클릭 > "이중 축", 다시 우클릭 > "축 동기화", 그다음 오른쪽 축 머리글 우클릭 > "머리글 표시" 해제. 두 값이 같은 단위(불량률)라 축은 하나로 보인다. 축 동기화를 빼먹으면 두 값의 눈금이 달라지므로 꼭 한다.
5. `split`을 원 마크의 색상(Color)에 놓는다. 색은 두 개만 쓴다(학습 회색, 시험 주황).
6. 시험 구간 경계: 분석(Analytics) 탭 > "참조선"을 `prod_date` 축에 끌어 놓고 값은 상수 2021-09-28, 레이블 "시험 구간 시작".
7. 도구 설명(Tooltip)에 `shots`, `defects`, `ci_low`, `ci_high`, `roll7_dates`를 넣는다. 문구 예: `<prod_date> 샷 <shots>, 불량 <defects>, 불량률 <defect_rate> (95% 구간 <ci_low>~<ci_high>)`.
8. 선택: 오차 막대. 행에 `ci_low`를 더 놓고 마크 "간트 막대", 크기에 계산된 필드 `[ci_high] - [ci_low]`를 놓은 뒤 위와 같이 이중 축·축 동기화. 점이 많아 지저분하면 생략한다.
9. 제목: "날짜 라벨별 불량률과 7일 이동 불량률". 세로축 제목 "불량률", 가로축 제목 "날짜 라벨(prod_date)".

읽을 때 주의: 7일 창은 달력 7일이고 날짜 라벨이 빠진 날이 있어 창 안 날짜 수(`roll7_dates`)가 7보다 적을 수 있다. 마지막 날(2021-10-11)은 75샷 중 18건(24%)으로 점 하나가 크게 튄다.

## 2. 시트 "변수 구간별 불량률" (`decile_defect.csv`)

무엇을 보이나: 공정 변수 15개를 각각 값 크기 순 10개 구간(D01이 가장 낮은 값)으로 나눴을 때 구간별 불량률. 학습 구간만이다.

1. 행에 `variable_ko`, 열에 `bin`을 놓는다(둘 다 불연속, 파란색).
2. 마크 유형 "사각형". `defect_rate`를 색상에 놓는다. 색상 편집 > 팔레트는 한 가지 색의 연속 팔레트(예: "주황" 또는 "파랑")로, 단계 없이 둔다. 무지개·빨강-초록 팔레트는 쓰지 않는다.
3. `defect_rate`를 레이블(Label)에도 놓는다(백분율 소수 1자리).
4. `bin` 정렬: `bin` 우클릭 > 정렬 > 알파벳순 오름차순. `missing`이 맨 오른쪽에 온다.
5. `variable_ko` 정렬: 필드 > `defect_rate` 최댓값 기준 내림차순. 불량률이 높은 구간을 가진 변수가 위로 온다.
6. 도구 설명에 `bin_min`, `bin_max`, `shots`, `defects`, `ci_low`, `ci_high`, `variable`을 넣는다. 문구 예: `<variable_ko> <bin>: 값 <bin_min>~<bin_max>, 샷 <shots>, 불량률 <defect_rate> (95% 구간 <ci_low>~<ci_high>)`.
7. 필터: `variable_ko`를 필터에 놓고 "필터 표시". 상금형온도 3·하금형온도 3은 상금형온도 2·하금형온도 2와 값이 일대일로 묶인 열이라(`docs/problem_definition.md` 5절) 기본으로는 빼 둔다.
8. 제목: "공정 변수 10분위 구간별 불량률 (학습 구간)".

읽을 때 주의
- 같은 값을 가진 샷은 한 구간으로 모았다(`sql/02_defect_by_decile.sql` 주석). 그래서 값 종류가 적은 변수(주입 압력, 냉각수 온도, 형체력 등)는 빈 칸이 생기고 구간마다 샷 수가 다르다. 빈 칸은 데이터가 없는 것이지 불량률 0이 아니다.
- 구간 번호는 변수마다 값 범위가 다르다. 같은 D01이라도 변수끼리 값을 견주지 않는다. 값 범위는 도구 설명의 `bin_min`~`bin_max`로 본다.
- `missing`은 용탕량(빈칸과 0)과 용융온도(0)에만 있다.

## 3. 시트 "샷 순번 구간별 불량률" (`count_position_defect.csv`)

무엇을 보이나: 날짜 라벨 안에서 몇 번째 샷인지(`production_count`) 구간별 불량률. 학습 구간만이다.

1. 열에 `count_bin`을 놓는다. `count_bin` 우클릭 > 정렬 > 필드 `bin_order` 오름차순(1-5, 6-20, …, 1001- 순).
2. 행에 `defect_rate`. 마크 유형 "막대". 막대 색은 한 가지 회색이나 파랑 하나.
3. 오차 막대: 행에 `ci_low`를 더 놓고 마크 "간트 막대", 크기에 계산된 필드 `[ci_high] - [ci_low]`, 이중 축 + 축 동기화 + 오른쪽 머리글 숨김. 간트 막대 색은 진한 회색.
4. 레이블에 `shots`를 넣어 막대 위에 샷 수를 보인다(앞 구간은 샷이 수백 개뿐이라 구간이 넓다).
5. 도구 설명에 `count_min`, `count_max`, `prod_dates`, `shots`, `defects`, `ci_low`, `ci_high`.
6. 제목: "날짜 라벨 안 샷 순번 구간별 불량률 (학습 구간)". 세로축 "불량률", 가로축 "production_count 구간".

읽을 때 주의: `production_count`가 1로 돌아가는 것이 실제 가동 재시작인지는 모른다. 오차 막대(Wilson 95% 구간)는 샷을 서로 독립으로 본 구간이라 실제보다 좁다(README '읽을 때 알아 둘 것' 참고).

## 4. 시트 "예측 대 실제" (시험 구간)

데이터: `tableau/extracts/pred_vs_actual_daily.csv`. 시험 구간(날짜 라벨 2021-09-28~10-11, 14개)만 들어 있다. 4단계 최종 모델(`reports/model/metrics.csv`의 LightGBM)의 예측을 날짜 라벨별로 묶은 것이다.

필드: `prod_date`, `shots`, `defects`, `alarms`(비용비 10 임계값 이상인 샷 수), `alarms_on_defects`(경보가 난 불량 샷 수), `mean_probability`(평균 예측 확률), `defect_rate`(= defects / shots).

1. 열 `prod_date`(정확한 날짜, 연속), 행 `측정값`(Measure Values)에 `defect_rate`와 `mean_probability`(평균) 두 개. 둘 다 비율이라 한 축에 둔다. 선 그래프.
2. 막대로 비교하려면 새 시트에서 `defects`와 `alarms`를 나란히 둔다(같은 단위: 샷 수).
3. 도구 설명에 `shots`, `defects`, `alarms`, `alarms_on_defects`.
4. 제목: "시험 구간 날짜 라벨별 실제 불량률과 평균 예측 확률". 날짜가 14개뿐이라 날짜별 차이를 모델 성능의 추세로 읽지 않는다.

## 5. 대시보드

1. 새 대시보드, 크기 "자동" 또는 고정 1200 × 900.
2. 위에 "불량률 추이"를 가로 전체로, 아래 왼쪽 "변수 구간별 불량률"(넓게), 아래 오른쪽 "샷 순번 구간별 불량률"을 놓는다. "예측 대 실제"는 시험 구간만이라 대시보드에 넣지 않고 따로 둔다.
3. 맨 위 텍스트 상자: "KAMP 주조 공정최적화 AI 데이터셋(다이캐스팅, 라인 1·제품 1). 아래 두 그림은 학습 구간(날짜 라벨 2021-09-27까지)만 썼다. 구간별 불량률은 불량과 함께 움직이는 정도이고 원인을 뜻하지 않는다."
4. 맨 아래 텍스트 상자에 출처: `중소벤처기업부, Korea AI Manufacturing Platform(KAMP), 주조 공정최적화 AI 데이터셋, 스마트제조혁신추진단(㈜인터엑스), 2022.12.23., www.kamp-ai.kr`.
5. 범례는 색 범례(불량률)와 `split` 범례만 남기고 크기 범례는 숨겨도 된다.
6. 시트 사이 필터 연동은 하지 않는다(대시보드의 세 시트가 서로 다른 단위다).

## Tableau Desktop에서 PostgreSQL에 직접 붙이는 경우

이 명세의 대시보드는 Tableau Desktop으로 위 집계 CSV에 연결해 만들었다. PostgreSQL에 직접 붙이는 방법은 이 명세에 적지 않았다.
