{#- stg_shots와 stg_shot_stream이 같은 변환을 쓰게 한 곳에 둔다 -#}
{% macro shot_columns() %}
    row_no,
    prod_date,
    clock_time,
    shot_ts,
    line_unit,
    production,
    production_count,
    nullif(mold_temperature, 0)       as mold_temperature,     -- 0은 NULL
    facility_cycletime                as facility_cycle_time,
    production_cycletime              as production_cycle_time,
    mechanical_strength,                                       -- 0 그대로
    nullif(molten_capacity, 0)        as molten_capacity,      -- 0은 NULL
    (molten_capacity is null)::int    as molten_capacity_missing,  -- 원래 빈칸만 1(0이던 행은 0)
    injection_pressure,
    sleeve_temperature,
    top_temp1,
    top_temp2,
    top_temp3,
    bottom_temp1,
    bottom_temp2,
    bottom_temp3,
    biscuit_thickness,
    cooling_water_temp,
    passorfail::int                   as is_defect
{% endmacro %}

{#- 롤링 피처를 만들 공정 변수 15개(상수 열·라벨·시간·번호 열 제외) -#}
{% macro process_columns() %}
    {{ return([
        'mold_temperature', 'facility_cycle_time', 'production_cycle_time', 'mechanical_strength',
        'molten_capacity', 'injection_pressure', 'sleeve_temperature', 'top_temp1', 'top_temp2',
        'top_temp3', 'bottom_temp1', 'bottom_temp2', 'bottom_temp3', 'biscuit_thickness',
        'cooling_water_temp',
    ]) }}
{% endmacro %}
