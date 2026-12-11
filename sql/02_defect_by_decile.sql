-- 공정 변수마다 값을 10분위로 나누면 구간별 불량률은 얼마인가 (학습 구간 prod_date < 2021-09-28만)
-- 변수는 stg_shots의 공정 변수 15개 전부다. top_temp3·bottom_temp3은 top_temp2·bottom_temp2로 값이 정해지는 열이라 같이 읽는다.
-- NTILE은 같은 값을 다른 구간에 나눠 넣는다. 그러면 같은 값의 샷이 row_no 순(시간 순)으로 갈려서
-- 구간 차이에 시간 차이가 섞인다. 그래서 같은 값의 샷은 그 값이 처음 걸린 구간(가장 낮은 번호)으로 모은다.
-- 이 때문에 구간마다 샷 수가 다르고, 값 종류가 적은 변수는 구간 번호가 빠진다.
-- NULL(molten_capacity 빈칸과 0, mold_temperature 0)은 decile 0, bin = 'missing' 한 구간으로 따로 둔다.
with train as (
    select * from mart.fct_shot_features where prod_date < date '2021-09-28'
),
long as (
    select t.row_no, t.is_defect, v.variable, v.value
    from train t
    cross join lateral (values
        ('mold_temperature',      t.mold_temperature),
        ('facility_cycle_time',   t.facility_cycle_time),
        ('production_cycle_time', t.production_cycle_time),
        ('mechanical_strength',   t.mechanical_strength),
        ('molten_capacity',       t.molten_capacity),
        ('injection_pressure',    t.injection_pressure),
        ('sleeve_temperature',    t.sleeve_temperature),
        ('top_temp1',             t.top_temp1),
        ('top_temp2',             t.top_temp2),
        ('top_temp3',             t.top_temp3),
        ('bottom_temp1',          t.bottom_temp1),
        ('bottom_temp2',          t.bottom_temp2),
        ('bottom_temp3',          t.bottom_temp3),
        ('biscuit_thickness',     t.biscuit_thickness),
        ('cooling_water_temp',    t.cooling_water_temp)
    ) as v(variable, value)
),
raw_tile as (
    select *, ntile(10) over (partition by variable order by value, row_no) as tile
    from long
    where value is not null
),
tiled as (
    select variable, value, is_defect,
           min(tile) over (partition by variable, value) as decile
    from raw_tile
    union all
    select variable, value, is_defect, 0 as decile
    from long
    where value is null
)
select
    variable,
    decile,
    case when decile = 0 then 'missing' else 'D' || lpad(decile::text, 2, '0') end as bin,
    min(value)                as bin_min,
    max(value)                as bin_max,
    count(*)                  as shots,
    sum(is_defect)            as defects,
    avg(is_defect::numeric)   as defect_rate
from tiled
group by variable, decile
order by variable, decile
