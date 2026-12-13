"""매일 dbt build(raw → staging → intermediate → mart, 테스트 포함)."""

from _common import DEFAULT_ARGS, REPO, START, VENV
from airflow.providers.standard.operators.bash import BashOperator
from airflow.sdk import DAG

with DAG("dbt_daily", schedule="@daily", start_date=START, catchup=False, default_args=DEFAULT_ARGS,
         tags=["kamp"]):
    BashOperator(task_id="dbt_build",
                 bash_command=f"cd {REPO} && {VENV}/dbt build --project-dir dbt --profiles-dir dbt")
