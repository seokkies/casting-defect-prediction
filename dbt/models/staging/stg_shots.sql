-- raw.shot_readings만 읽는다. 이름 정리, is_defect, molten_capacity_missing, 상수 열(top_temp4, bottom_temp4) 제거, 0 값 처리
select
{{ shot_columns() }}
from {{ source('raw', 'shot_readings') }}
