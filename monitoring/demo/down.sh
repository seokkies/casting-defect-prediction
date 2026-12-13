#!/usr/bin/env bash
# up.sh가 띄운 kampdemo-* 컨테이너와 망을 없앤다. 전부 --rm·tmpfs라 멈추면 남는 것이 없다. kamp-* 는 건드리지 않는다.
export MSYS_NO_PATHCONV=1
P=kampdemo
ids=$(docker ps -aq --filter name=$P-)
[[ -n $ids ]] && docker rm -f $ids >/dev/null
docker network rm $P >/dev/null 2>&1 || true
left=$(docker ps -a --filter name=$P- --format "{{.Names}}"; docker network ls --filter name=$P --format "{{.Name}}")
if [[ -n $left ]]; then echo "남은 것: $left" >&2; exit 1; fi
echo "정리 끝"
