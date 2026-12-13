# Grafana 시연 스택

날짜 하나를 골라 그날 샷을 MQTT로 다시 흘리고, 실시간 대시보드(casting-live)가 채워지는 모습을 본다. 본 스택 옆에 `kampdemo-*` 컨테이너와 `kampdemo` 망을 따로 띄우기 때문에 본 DB의 `shot_stream`·`predictions`에는 아무것도 쌓이지 않는다.

## 사용

Git Bash에서 돌린다. 경로는 스크립트 위치 기준이라 어느 폴더에서 불러도 된다.

```bash
monitoring/demo/up.sh 2021-09-28              # 그날 샷 전부를 60배속으로
monitoring/demo/up.sh 2021-08-25 600 150      # 600배속으로 앞 150샷만
monitoring/demo/down.sh                       # 전부 끈다
```

`up.sh`가 끝나면 대시보드 주소(`http://127.0.0.1:3900/d/casting-live/`)를 찍는다. 익명 보기로 열려서 로그인은 필요 없다. 시뮬레이터는 샷을 다 보내면 스스로 끝나고, 나머지는 `down.sh`를 돌릴 때까지 떠 있다.

데이터에 없는 날짜를 주면 쓸 수 있는 범위(2021-08-04 ~ 2021-10-11, 64일)와 그 안에서 빠진 날짜를 알려 주고 아무것도 띄우지 않는다.

## 띄우는 것

| 컨테이너 | 하는 일 |
|---|---|
| kampdemo-db | 빈 TimescaleDB(tmpfs). 고른 날짜 바로 앞 100행만 본 DB에서 복사해 둔다 |
| kampdemo-mq | Mosquitto |
| kampdemo-api | 예측 API. 모델은 본 스택의 mlflow에서 읽고 결과는 임시 DB에 쓴다 |
| kampdemo-ingest | 수집기 |
| kampdemo-grafana | 저장소의 프로비저닝·대시보드 파일을 그대로 쓰는 Grafana, 127.0.0.1:3900 |
| kampdemo-sim | `simulator.py --date`로 그날 샷을 보낸다 |

임시 DB 안에서는 이름 `timescaledb`가 임시 DB를 가리키게 해 두었다. 그래서 Grafana 데이터 소스 파일을 고치지 않고 그대로 쓴다.

## 전제

- 본 스택(`docker compose up -d`)이 떠 있어야 한다. API가 본 mlflow에서 Production 모델을 읽고, 직전 100행을 본 DB에서 읽는다. 본 DB에는 쓰지 않는다.
- `kamp-api:stage5`, `kamp-pipeline:stage5` 이미지가 있어야 한다.
- 127.0.0.1:3900이 비어 있어야 한다.

## 주의

- 대시보드의 시간 축은 원본 날짜가 아니라 적재 시각(`ingested_at`, `predicted_at`)이다. 그래서 2021년 날짜를 골라도 화면은 지금 기준 최근 15분으로 본다.
- `shot_ts`는 시각 차이를 이어 붙인 재구성 값이라 하루 라벨이 30시간 넘게 걸치기도 한다. 2021-08-25(1,087샷)는 60배속으로 약 35분 걸린다. 빨리 보려면 배속을 올린다.
- 앞 100행을 옮기는 건 직전 5샷 롤링 피처를 본 환경과 같게 만들려는 것이다.
- 본 DB의 `shot_readings`에 없는 날짜는 고를 수 없다. 원본 CSV에만 있는 행은 없다(적재 때 격리된 1행 제외).
- DB·Grafana 비밀번호는 실행할 때마다 새로 만들고 어디에도 남기지 않는다. 컨테이너가 모두 `--rm`과 tmpfs라 `down.sh` 뒤에는 볼륨도 남지 않는다.
- 중간에 실패하면 `up.sh`가 띄운 것을 스스로 정리한다. 이전 시연이 떠 있으면 시작하지 않으니 `down.sh`부터 돌린다.
