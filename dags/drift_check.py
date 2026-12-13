"""매주 Evidently 드리프트 리포트(monitoring/drift_report.py)."""

from _common import DEFAULT_ARGS, REPO, START, VENV
from airflow.providers.standard.operators.bash import BashOperator
from airflow.sdk import DAG

with DAG("drift_check", schedule="@weekly", start_date=START, catchup=False, default_args=DEFAULT_ARGS,
         tags=["kamp"]):
    BashOperator(task_id="drift_report",
                 bash_command=f"cd {REPO} && {VENV}/python monitoring/drift_report.py")
