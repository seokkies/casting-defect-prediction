"""시험 구간 평가. 모델 점수에서 PR-AUC·ROC-AUC와 정한 임계값의 정밀도·재현율·혼동행렬을 낸다.

PR-AUC 구간은 시험 구간 prod_date를 다시 뽑는 묶음 부트스트랩이다(같은 날 샷끼리 묶여 있어서).
"""

import numpy as np
from sklearn.metrics import average_precision_score, roc_auc_score

from training.threshold import confusion, date_bootstrap


def _ap(y, p):
    return float(average_precision_score(y, p)) if 0 < y.sum() < len(y) else np.nan


def row(name, y, p, dates, threshold=None, extra=None) -> dict:
    y = np.asarray(y)
    p = np.asarray(p, dtype=float)
    boot = date_bootstrap(dates, lambda i: [_ap(y[i], p[i])])[:, 0]
    r = {
        "model": name,
        "pr_auc": _ap(y, p),
        "pr_auc_ci_low": float(np.nanpercentile(boot, 2.5)),
        "pr_auc_ci_high": float(np.nanpercentile(boot, 97.5)),
        "roc_auc": float(roc_auc_score(y, p)),
        "b0_pr_auc": float(y.mean()),
        "n_shots": len(y),
        "n_defects": int(np.sum(y)),
    }
    if threshold is not None:
        tn, fp, fn, tp = confusion(y, p, threshold)
        r.update(threshold=threshold, precision=tp / (tp + fp) if tp + fp else np.nan,
                 recall=tp / (tp + fn), tn=tn, fp=fp, fn=fn, tp=tp)
    r.update(extra or {})
    return r


def b0_row(y, extra=None) -> dict:
    """B0 무작위: 점수가 정보가 없으면 PR-AUC 기댓값은 불량 비율, ROC-AUC는 0.5."""
    y = np.asarray(y)
    return {"model": "B0", "pr_auc": float(y.mean()), "roc_auc": 0.5, "b0_pr_auc": float(y.mean()),
            "n_shots": len(y), "n_defects": int(np.sum(y)), **(extra or {})}


def paired_diff(y, p_a, p_b, dates) -> tuple[float, float, float]:
    """PR-AUC(a) - PR-AUC(b)와 날짜 묶음 부트스트랩 95% 구간(같은 뽑기로 둘 다 계산)."""
    y = np.asarray(y)
    p_a, p_b = np.asarray(p_a), np.asarray(p_b)
    boot = date_bootstrap(dates, lambda i: [_ap(y[i], p_a[i]) - _ap(y[i], p_b[i])])[:, 0]
    return _ap(y, p_a) - _ap(y, p_b), float(np.nanpercentile(boot, 2.5)), float(np.nanpercentile(boot, 97.5))
