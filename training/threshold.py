"""비용 기준 임계값(docs/problem_definition.md 4·8절).

비용 = 놓친 불량 수 x C_miss + 오경보 수 x C_false. 단가를 모르므로 비용비 r = C_miss / C_false만 쓰고
C_false = 1로 둔다. 경보는 확률 >= 임계값. 임계값은 검증 구간 앞까지만 학습한 모델이 검증 구간에 낸
예측에서 비용이 가장 낮은 값으로 정한다(`docs/problem_definition.md` 3절). 시험 구간 점수로 정하지 않는다.
"""

import numpy as np

RATIOS = [1, 5, 10, 20, 50]
BASE_RATIO = 10  # 2026-12-12 결정: 비용비 10. 나머지 후보는 비교용
B_BOOT = 2000
BOOT_SEED = 20261209


def costs_at(y, p, thresholds, ratio):
    """임계값마다 (비용, 놓친 불량, 오경보)."""
    y = np.asarray(y)
    p = np.asarray(p)
    order = np.argsort(p)
    ps, ys = p[order], y[order]
    # 임계값 t 미만인 행 수를 이분 탐색으로 센다 → 그 아래 불량 = 놓친 불량, 그 위 양품 = 오경보
    below = np.searchsorted(ps, thresholds, side="left")
    pos_cum = np.concatenate([[0], np.cumsum(ys)])
    fn = pos_cum[below]
    fp = (len(ys) - below) - (pos_cum[-1] - fn)
    return fn * ratio + fp, fn, fp


def pick(y, p, ratio) -> float:
    """검증 예측에서 비용이 가장 낮은 임계값. 후보는 예측값 자체(그 값 이상이면 경보)와 '경보 없음'(1을 넘는 값)."""
    cand = np.unique(np.concatenate([np.asarray(p), [1.0 + 1e-9]]))
    cost, _, _ = costs_at(y, p, cand, ratio)
    best = np.flatnonzero(cost == cost.min())
    return float(cand[best[-1]])  # 같은 비용이면 높은 임계값(경보가 적은 쪽)


def confusion(y, p, t):
    y = np.asarray(y)
    a = np.asarray(p) >= t
    tp = int(np.sum(a & (y == 1)))
    fp = int(np.sum(a & (y == 0)))
    fn = int(np.sum(~a & (y == 1)))
    tn = int(np.sum(~a & (y == 0)))
    return tn, fp, fn, tp


def date_bootstrap(dates, fn, B=B_BOOT, seed=BOOT_SEED):
    """날짜를 다시 뽑아 fn(행 인덱스 배열)을 B번 계산한다. 반환: (B, k) 배열."""
    dates = np.asarray(dates)
    uniq = np.unique(dates)
    idx_by_date = [np.flatnonzero(dates == d) for d in uniq]
    rng = np.random.default_rng(seed)
    out = []
    for _ in range(B):
        pick_d = rng.integers(0, len(uniq), len(uniq))
        out.append(fn(np.concatenate([idx_by_date[i] for i in pick_d])))
    return np.asarray(out, dtype=float)
