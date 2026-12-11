-- prod_date(날짜 라벨)별 샷 수·불량 수·불량률
select
    prod_date,
    count(*)                    as shots,
    sum(is_defect)              as defects,
    avg(is_defect::numeric)     as defect_rate
from {{ ref('stg_shots') }}
group by prod_date
