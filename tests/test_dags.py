"""dags/의 DAG 세 개가 오류 없이 읽힌다. Airflow가 없는 환경(호스트 .venv, pipeline 컨테이너, CI)에서는 건너뛴다."""

from pathlib import Path

import pytest

# 저장소의 airflow/ 폴더가 빈 이름공간 패키지로 잡혀서 "airflow"만으로는 설치 여부를 가릴 수 없다
dagbag = pytest.importorskip("airflow.dag_processing.dagbag")  # 3.4.0 위치

DAGS = Path(__file__).resolve().parents[1] / "dags"


def test_dags_import_without_errors(monkeypatch):
    # Airflow는 설정의 dags 폴더만 sys.path에 넣는다. 저장소 경로에서 읽으면 _common을 못 찾는다
    monkeypatch.syspath_prepend(str(DAGS))
    bag = dagbag.DagBag(dag_folder=str(DAGS))
    assert bag.import_errors == {}
    assert {"dbt_daily", "retrain_weekly", "drift_check"} <= set(bag.dag_ids)
