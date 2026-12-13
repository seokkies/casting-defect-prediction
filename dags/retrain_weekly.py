"""매주 재학습 → 등록(별칭은 그대로) → 검증 구간 PR-AUC 비교 → 높을 때만 Production 이동(training/promote.py)."""

from _common import DEFAULT_ARGS, REPO, START, VENV
from airflow.providers.standard.operators.bash import BashOperator
from airflow.sdk import DAG

with DAG("retrain_weekly", schedule="@weekly", start_date=START, catchup=False, default_args=DEFAULT_ARGS,
         tags=["kamp"]):
    train = BashOperator(task_id="train_register",
                         bash_command=f"cd {REPO} && {VENV}/python -m training.train --no-promote")
    promote = BashOperator(task_id="compare_promote",
                           bash_command=f"cd {REPO} && {VENV}/python -m training.promote")
    train >> promote
