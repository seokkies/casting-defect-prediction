-- 날짜 라벨(prod_date)마다 불량률은 얼마이고, 7일 이동 불량률은 어떻게 움직이는가 (전체 기간)
-- 7일 창은 행 7개가 아니라 달력 7일(그날 포함 앞 6일)이다. 날짜 라벨이 빠진 날이 있어서 RANGE로 잡는다.
-- 이동 불량률은 날짜별 불량률의 평균이 아니라 창 안의 불량 수 합 / 샷 수 합이다.
select
    prod_date,
    case when prod_date < date '2021-09-28' then 'train' else 'test' end as split,
    shots,
    defects,
    defect_rate,
    sum(shots)   over w7 as roll7_shots,
    sum(defects) over w7 as roll7_defects,
    sum(defects) over w7 :: numeric / sum(shots) over w7 as roll7_defect_rate,
    count(*)     over w7 as roll7_dates
from mart.fct_daily_defect
window w7 as (order by prod_date range between interval '6 days' preceding and current row)
order by prod_date
