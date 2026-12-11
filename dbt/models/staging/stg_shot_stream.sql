-- raw.shot_stream을 stg_shots와 같은 모양으로. 드리프트 점검과 Grafana만 쓴다.
-- stg_shots와 합치지 않는다(재생하는 샷은 이미 raw.shot_readings에 있어 같은 샷이 두 번 들어간다)
select
{{ shot_columns() }},
    ingested_at
from {{ source('raw', 'shot_stream') }}
