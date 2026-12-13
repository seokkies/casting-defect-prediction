#!/usr/bin/env bash
# 고른 날짜의 샷을 임시 스택에 다시 흘려 Grafana(127.0.0.1:3900)로 본다. 끄는 건 down.sh.
# 사용: ./up.sh 2021-09-28 [배속(기본 60)] [샷 수(기본 그날 전부)]
# 본 스택(kamp-*)은 떠 있어야 한다. 본 DB는 읽기만 하고(직전 100행) mlflow는 모델만 읽는다.
set -euo pipefail
export MSYS_NO_PATHCONV=1

HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(cd "$HERE/../.." && { pwd -W 2>/dev/null || pwd; })  # Git Bash에서는 C:/... 꼴이어야 docker가 마운트한다
P=kampdemo
DAY=${1:-}
SPEED=${2:-60}
LIMIT=${3:-}

usage() { echo "사용: $0 YYYY-MM-DD [배속] [샷 수]" >&2; exit 2; }
[[ $DAY =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] || usage  # 아래 SQL에 그대로 들어가므로 형식부터 막는다
[[ $SPEED =~ ^[0-9]+([.][0-9]+)?$ ]] || usage
[[ -z $LIMIT || $LIMIT =~ ^[1-9][0-9]*$ ]] || usage

main_sql() {  # 본 DB 읽기 전용 질의
  docker exec kamp-timescaledb-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "$0"' "$1"
}

[[ $(docker inspect -f '{{.State.Running}}' kamp-timescaledb-1 kamp-mlflow-1 2>/dev/null) == $'true\ntrue' ]] \
  || { echo "본 스택이 꺼져 있다. 저장소 루트에서 docker compose up -d 부터 한다" >&2; exit 1; }
if [[ -n $(docker ps -aq --filter name=$P-) ]]; then
  echo "이전 시연이 떠 있다. $HERE/down.sh 로 먼저 끈다" >&2; exit 1
fi

FIRST=$(main_sql "select min(row_no) from raw.shot_readings where prod_date = date '$DAY'")
if [[ -z $FIRST ]]; then
  echo "$DAY 는 데이터에 없다. 쓸 수 있는 범위:" >&2
  main_sql "select min(prod_date) || ' ~ ' || max(prod_date) || ' (' || count(distinct prod_date) || '일)' from raw.shot_readings" >&2
  echo "범위 안에서 빠진 날짜:" >&2
  main_sql "select string_agg(d::date::text, ', ') from generate_series(
              (select min(prod_date) from raw.shot_readings), (select max(prod_date) from raw.shot_readings), interval '1 day') d
            where d::date not in (select distinct prod_date from raw.shot_readings)" >&2
  exit 1
fi

wait_for() {  # wait_for 횟수 설명 명령... (2초 간격)
  local n=$1 what=$2; shift 2
  for _ in $(seq "$n"); do "$@" >/dev/null 2>&1 && return 0; sleep 2; done
  echo "$what 이(가) 뜨지 않았다" >&2; return 1
}
trap 'echo "중간에 실패해서 띄운 것을 정리한다" >&2; "$HERE/down.sh" >/dev/null' ERR

# 계정은 이번 실행에서만 쓰는 값이다. 어디에도 저장하지 않는다
PW=$(openssl rand -hex 16)
PG=(-e POSTGRES_USER=demo -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=kamp)
docker network create $P >/dev/null

# 임시 DB. 이 망에서는 이름 timescaledb가 이 컨테이너라 Grafana 프로비저닝 파일을 그대로 쓴다
docker run -d --rm --name $P-db --network $P --network-alias timescaledb --network-alias demodb \
  "${PG[@]}" --tmpfs /var/lib/postgresql/data \
  -v "$REPO/db/init/01_schemas.sql:/docker-entrypoint-initdb.d/01_schemas.sql:ro" \
  timescale/timescaledb:2.32.2-pg17 >/dev/null
# 초기화 스크립트가 끝나면 서버가 한 번 재시작하므로 테이블이 보일 때까지 기다린다
wait_for 60 "임시 DB" docker exec $P-db psql -U demo -d kamp -h 127.0.0.1 -Atc "select 1 from ml.predictions limit 0"

# 롤링 피처(직전 5샷)가 본 환경과 같게 나오도록 고른 날짜 바로 앞 100행만 옮긴다
docker exec kamp-timescaledb-1 sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -c "$0"' \
  "copy (select * from raw.shot_readings where row_no < $FIRST order by row_no desc limit 100) to stdout" \
  | docker exec -i $P-db psql -v ON_ERROR_STOP=1 -U demo -d kamp -qc "copy raw.shot_readings from stdin"

docker run -d --rm --name $P-mq --network $P --tmpfs /mosquitto/data --tmpfs /mosquitto/log \
  -v "$REPO/mosquitto/mosquitto.conf:/mosquitto/config/mosquitto.conf:ro" eclipse-mosquitto:2.1.4-alpine >/dev/null

# API는 모델을 본 mlflow에서 읽어야 해서 두 망에 붙인다. DB는 demodb(임시)만 쓴다
docker create --rm --name $P-api --network $P "${PG[@]}" -e POSTGRES_HOST=demodb -e POSTGRES_PORT=5432 \
  -e MLFLOW_TRACKING_URI=http://mlflow:5000 kamp-api:stage5 >/dev/null
docker network connect kamp_default $P-api
docker start $P-api >/dev/null
wait_for 60 "API(모델 읽기)" docker exec $P-api python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/health')"

PIPE=(--network $P "${PG[@]}" -e POSTGRES_HOST=demodb -e POSTGRES_PORT=5432 -e MQTT_HOST=$P-mq -e MQTT_PORT=1883
      -e PYTHONDONTWRITEBYTECODE=1 -v "$REPO:/app:ro" -w /app kamp-pipeline:stage5)
docker run -d --rm --name $P-ingest -e API_URL=http://$P-api:8000 "${PIPE[@]}" python ingest/ingest.py >/dev/null

# 익명 보기(Viewer)라 로그인 없이 연다. 관리자 비밀번호는 매번 새로 만들고 버린다
docker run -d --rm --name $P-grafana --network $P -p 127.0.0.1:3900:3000 "${PG[@]}" \
  -e GF_SECURITY_ADMIN_PASSWORD="$(openssl rand -hex 16)" \
  -e GF_AUTH_ANONYMOUS_ENABLED=true -e GF_AUTH_ANONYMOUS_ORG_ROLE=Viewer \
  -e GF_PLUGINS_PREINSTALL_DISABLED=true -e GF_ANALYTICS_REPORTING_ENABLED=false \
  -e GF_ANALYTICS_CHECK_FOR_UPDATES=false -e GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES=false \
  -v "$REPO/monitoring/grafana/provisioning:/etc/grafana/provisioning:ro" \
  -v "$REPO/monitoring/grafana/dashboards:/etc/grafana/dashboards:ro" grafana/grafana:13.3.3 >/dev/null
wait_for 60 "Grafana" curl -sf http://127.0.0.1:3900/api/health
wait_for 30 "수집기 구독" sh -c "docker logs $P-ingest 2>&1 | grep -q '브로커 연결'"

# 시뮬레이터는 그날 샷을 다 보내면 스스로 끝나고 지워진다
docker run -d --rm --name $P-sim "${PIPE[@]}" python simulator/simulator.py --date "$DAY" --speed "$SPEED" \
  ${LIMIT:+--limit "$LIMIT"} >/dev/null
trap - ERR

echo "재생 시작: $DAY, ${SPEED}배속, ${LIMIT:-그날 전부}샷 (직전 100행 기준 row_no < $FIRST)"
echo "대시보드: http://127.0.0.1:3900/d/casting-live/?orgId=1&from=now-15m&to=now&refresh=5s"
echo "끄기: $HERE/down.sh"
