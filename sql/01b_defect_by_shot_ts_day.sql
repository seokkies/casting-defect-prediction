-- 재구성 시각(shot_ts)을 하루 단위로 묶으면 일별 불량률이 날짜 라벨(01a)과 어떻게 달라지는가 (전체 기간)
-- shot_ts는 샷 간격을 이어 붙인 재구성 값이라 마지막 샷이 2021-11-09까지 간다(docs/decisions.md 시간 열).
-- 하루 경계는 Asia/Seoul 자정이다. 한 묶음에 날짜 라벨이 몇 개 섞이는지 같이 낸다.
select
    (time_bucket('1 day', shot_ts, 'Asia/Seoul') at time zone 'Asia/Seoul')::date as shot_day,
    count(*)                   as shots,
    sum(is_defect)             as defects,
    avg(is_defect::numeric)    as defect_rate,
    min(prod_date)             as first_prod_date,
    max(prod_date)             as last_prod_date,
    count(distinct prod_date)  as prod_dates
from mart.fct_shot_features
group by 1
order by 1
