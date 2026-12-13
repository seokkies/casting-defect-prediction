"""retrain_weekly의 승격 규칙(training/promote.py decide). MLflow 없이 돈다."""

from training.promote import decide

SPLIT = {"valid_row_no_min": "51581", "valid_row_no_max": "61895", "valid_rows": "10315"}


def v(auc, **split):
    return {"valid_pr_auc": auc, "split": {**SPLIT, **split}}


def test_promote_only_when_higher_on_same_split():
    assert decide(v(0.90), v(0.89)) == ("promoted", True)
    assert decide(v(0.89), v(0.89)) == ("not_better", False)  # 같으면 옮기지 않는다
    assert decide(v(0.80), v(0.89)) == ("not_better", False)


def test_different_split_or_no_production_never_moves():
    assert decide(v(0.99, valid_rows="9000"), v(0.50)) == ("valid_split_differs", False)
    assert decide(v(0.99), None) == ("no_production_alias", False)
