"""training.data.split이 시간 순서를 지키는지 본다(합성 프레임, DB 불필요).

학습 최대 row_no < 검증 최소 row_no, 검증 최대 row_no < 시험 최소 row_no, 시험 구간 prod_date 14개 이하.
"""

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("sklearn")  # pipeline 컨테이너에만 있다

from training.data import TEST_DAYS, feature_list, split


def _frame(seed=0, n_dates=40):
    rng = np.random.default_rng(seed)
    days = pd.Timestamp("2030-01-01") + pd.to_timedelta(np.cumsum(rng.integers(1, 3, n_dates)), unit="D")
    per = rng.integers(20, 200, n_dates)
    return pd.DataFrame({"row_no": np.arange(1, per.sum() + 1), "prod_date": np.repeat(days, per)})


@pytest.mark.parametrize("seed", range(5))
def test_split_is_ordered(seed):
    df = _frame(seed)
    s = split(df)
    rn = df["row_no"].to_numpy()
    assert rn[s["fit"]].max() < rn[s["valid"]].min()
    assert rn[s["valid"]].max() < rn[s["test"]].min()
    assert df.loc[s["test"], "prod_date"].nunique() <= TEST_DAYS
    assert not (s["fit"] & s["valid"]).any() and not (s["train"] & s["test"]).any()
    assert (s["fit"] | s["valid"]).sum() == s["train"].sum()  # 학습 구간 = 검증 앞부분 + 검증


def test_feature_sets():
    assert "top_temp3" not in feature_list(True, True) and "bottom_temp3_roll_mean" not in feature_list(True, True)
    assert "mechanical_strength" not in feature_list(False, False)
    assert len(feature_list(False, True)) == 15 and len(feature_list(True, True)) == 15 + 13 * 3
