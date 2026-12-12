"""서빙용 롤링 피처. dbt int_shot_rolling과 같은 규칙을 파이썬으로 계산한다.

- 창: row_no 순으로 현재 샷을 뺀 직전 n행. 창 안의 NULL은 빼고 계산한다.
- 평균: 값이 하나도 없으면 NULL. 표준편차: 표본 표준편차(ddof=1), 값이 둘보다 적으면 NULL.
- 변화량: x(t-1) - x(t-2).

pandas rolling().std()는 값을 더하고 빼며 갱신하는 방식이라, 창 값이 모두 같을 때 SQL stddev_samp(0)와
최대 1.2e-5 어긋났다(네 열만 pandas로 다시 계산해 dbt 결과와 견준 값이다. 45개 롤링 열 전체로 견준 값 5.3e-5는 docs/decisions.md "롤링 피처 파이썬 구현과 패리티" 절에 있다). 그래서 창마다 평균을 먼저 구하고 편차 제곱을 더하는 두 번 계산 방식을 쓴다.
"""

import numpy as np
import pandas as pd


def rolling_features(df: pd.DataFrame, columns, n: int = 5) -> pd.DataFrame:
    """df는 row_no 오름차순이어야 한다. 반환: <열>_roll_mean, <열>_roll_std, <열>_diff (df와 같은 인덱스)."""
    if "row_no" in df.columns and not df["row_no"].is_monotonic_increasing:
        raise ValueError("row_no 오름차순으로 정렬해서 넘긴다")
    out = {}
    for c in columns:
        x = df[c].astype("float64")
        lags = np.column_stack([x.shift(k).to_numpy() for k in range(1, n + 1)])  # (행, n) 직전 1..n
        cnt = np.sum(~np.isnan(lags), axis=1)
        total = np.nansum(lags, axis=1)
        mean = np.where(cnt > 0, total / np.maximum(cnt, 1), np.nan)
        dev = np.where(np.isnan(lags), 0.0, lags - mean[:, None])
        ss = np.sum(dev * dev, axis=1)
        std = np.where(cnt >= 2, np.sqrt(ss / np.maximum(cnt - 1, 1)), np.nan)
        out[f"{c}_roll_mean"] = mean
        out[f"{c}_roll_std"] = std
        out[f"{c}_diff"] = (x.shift(1) - x.shift(2)).to_numpy()
    return pd.DataFrame(out, index=df.index)


if __name__ == "__main__":
    # 자기 확인: 같은 값 창의 표준편차는 0(부동소수 오차 1e-15 미만), 첫 행은 NULL
    t = pd.DataFrame({"row_no": range(1, 8), "a": [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, np.nan]})
    r = rolling_features(t, ["a"])
    assert np.isnan(r["a_roll_mean"].iloc[0]) and np.isnan(r["a_roll_std"].iloc[1])
    assert abs(r["a_roll_std"].iloc[6]) < 1e-15
    print("ok")
