# dbt 모델 계보

`scripts/dbt_lineage.py`가 `dbt/target/manifest.json`에서 만든다. 테스트는 넣지 않았다.

```mermaid
flowchart LR
  n0["mart.fct_daily_defect"]
  n1["mart.fct_shot_features"]
  n2["intermediate.int_shot_rolling"]
  n3["staging.stg_shot_stream"]
  n4["staging.stg_shots"]
  n5["raw.shot_readings"]
  n6["raw.shot_stream"]
  n4 --> n0
  n2 --> n1
  n4 --> n2
  n6 --> n3
  n5 --> n4
```
