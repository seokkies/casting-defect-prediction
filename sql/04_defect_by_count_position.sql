-- 날짜 라벨 안에서 몇 번째 샷인가(production_count) 구간별로 불량률이 다른가 (학습 구간 prod_date < 2021-09-28만)
-- 구간 경계는 1단계 노트북과 같다(reports/eda_numbers.json production_count_bins_train). 샷 수가 노트북 값과 같아야 한다.
-- production_count가 1로 돌아가는 것이 실제 가동 재시작인지는 모른다(docs/data_dictionary.md).
select
    case
        when production_count <= 5    then 1
        when production_count <= 20   then 2
        when production_count <= 50   then 3
        when production_count <= 100  then 4
        when production_count <= 200  then 5
        when production_count <= 500  then 6
        when production_count <= 1000 then 7
        else 8
    end                                     as bin_order,
    case
        when production_count <= 5    then '1-5'
        when production_count <= 20   then '6-20'
        when production_count <= 50   then '21-50'
        when production_count <= 100  then '51-100'
        when production_count <= 200  then '101-200'
        when production_count <= 500  then '201-500'
        when production_count <= 1000 then '501-1000'
        else '1001-'
    end                                     as count_bin,
    min(production_count)                   as count_min,
    max(production_count)                   as count_max,
    count(distinct prod_date)               as prod_dates,
    count(*)                                as shots,
    sum(is_defect)                          as defects,
    avg(is_defect::numeric)                 as defect_rate
from mart.fct_shot_features
where prod_date < date '2021-09-28'
group by 1, 2
order by 1
