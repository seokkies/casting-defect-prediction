"""API 계약 테스트. 떠 있는 MLflow·DB 없이 돈다.

합성 데이터(tests/fixtures/synthetic_shots.csv)로 작은 LightGBM을 학습해 레지스트리 대신 넣고,
DB 대신 메모리 저장소를 넣는다.
"""

import json
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

pytest.importorskip("fastapi")  # pipeline 컨테이너에만 있다
lgb = pytest.importorskip("lightgbm")
shap = pytest.importorskip("shap")
psycopg = pytest.importorskip("psycopg")

from fastapi.testclient import TestClient

from api.main import N_PREV, Bundle, build_features, create_app, rolling_inputs
from api.schemas import Shot
from features.rolling import rolling_features
from features.staging import RAW_COLUMNS, stage
from training.data import feature_list

FIX = Path(__file__).parent / "fixtures"
SAMPLE = json.loads((FIX / "sample_shot.json").read_text(encoding="utf-8"))


def raw_rows() -> pd.DataFrame:
    """합성 CSV를 raw.shot_readings 모양(소문자 열, row_no)으로. 라벨이 빈 행은 적재처럼 뺀다."""
    df = pd.read_csv(FIX / "synthetic_shots.csv")
    df.columns = df.columns.str.lower()
    df["row_no"] = np.arange(1, len(df) + 1)
    return df[df["passorfail"].notna()].reset_index(drop=True)


class FakeStore:
    def __init__(self, rows=None, fail_save=False):
        self.rows = rows if rows is not None else raw_rows()
        self.saved = []
        self.recent_calls = []
        self.fail_save = fail_save

    def ping(self):
        pass

    def recent_shots(self, row_no, n):
        self.recent_calls.append((row_no, n))
        prev = self.rows[self.rows["row_no"] < row_no].tail(n)
        return prev[["row_no", *RAW_COLUMNS]].reset_index(drop=True)

    def save(self, row_no, shot_ts, probability, alert, model_version):
        if self.fail_save:
            raise psycopg.OperationalError("db down")
        self.saved.append((row_no, shot_ts, probability, alert, model_version))


def train_bundle(rolling: bool) -> Bundle:
    raw = raw_rows()
    X = stage(raw)
    feats = feature_list(rolling, True)
    if rolling:
        X = pd.concat([X, rolling_features(X, rolling_inputs(feats))], axis=1)
    model = lgb.LGBMClassifier(n_estimators=20, min_child_samples=5, verbose=-1, random_state=0)
    model.fit(X[feats], raw["passorfail"].astype(int))
    return Bundle(model, shap.TreeExplainer(model), feats, 0.5, "7", "test-run")


@pytest.fixture(scope="module")
def plain_bundle():
    return train_bundle(rolling=False)


def client_with(bundle, store):
    return TestClient(create_app(loader=lambda: bundle, store=store))


def test_predict_ok_and_recorded(plain_bundle):
    store = FakeStore()
    with client_with(plain_bundle, store) as c:
        r = c.post("/predict", json=SAMPLE)
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {"row_no", "probability", "alert", "threshold", "model_version", "top_features"}
    assert 0.0 <= body["probability"] <= 1.0
    assert body["alert"] == (body["probability"] >= 0.5)
    assert len(body["top_features"]) == 3
    assert all(f["feature"] in plain_bundle.features for f in body["top_features"])
    shaps = [abs(f["shap"]) for f in body["top_features"]]
    assert shaps == sorted(shaps, reverse=True)
    assert store.recent_calls == []  # 롤링 피처가 없는 모델은 직전 샷을 읽지 않는다
    assert len(store.saved) == 1 and store.saved[0][0] == SAMPLE["row_no"] and store.saved[0][4] == "7"
    assert store.saved[0][2] == pytest.approx(body["probability"])


@pytest.mark.parametrize("payload", [
    {},
    {k: v for k, v in SAMPLE.items() if k != "injection_pressure"},
    {k: v for k, v in SAMPLE.items() if k != "molten_capacity"},  # null은 되지만 키는 있어야 한다
    {**SAMPLE, "injection_pressure": "abc"},
    {**SAMPLE, "sleeve_temperature": None},
    {**SAMPLE, "cooling_water_temp": -1},
    {**SAMPLE, "shot_ts": "2030-03-04T18:19:36"},  # 시간대 없음
    {**SAMPLE, "row_no": 0},
])
def test_bad_input_is_422_and_not_recorded(plain_bundle, payload):
    store = FakeStore()
    with client_with(plain_bundle, store) as c:
        r = c.post("/predict", json=payload)
    assert r.status_code == 422
    assert store.saved == []


def test_molten_capacity_null_is_allowed(plain_bundle):
    with client_with(plain_bundle, FakeStore()) as c:
        r = c.post("/predict", json={**SAMPLE, "molten_capacity": None})
    assert r.status_code == 200, r.text


def test_staging_rules():
    # dbt shot_columns와 같은 규칙: 빈칸 → missing 1, 0 → NULL(missing 0), 용융온도 0 → NULL, 형체력 0은 그대로
    feats = feature_list(False, True)
    blank = build_features(Shot(**{**SAMPLE, "molten_capacity": None}), feats, None).iloc[0]
    zero = build_features(Shot(**{**SAMPLE, "molten_capacity": 0, "mold_temperature": 0,
                                  "mechanical_strength": 0}), feats, None).iloc[0]
    assert blank["molten_capacity_missing"] == 1 and np.isnan(blank["molten_capacity"])
    assert zero["molten_capacity_missing"] == 0 and np.isnan(zero["molten_capacity"])
    assert np.isnan(zero["mold_temperature"]) and zero["mechanical_strength"] == 0
    assert zero["facility_cycle_time"] == SAMPLE["facility_cycletime"]


def test_rolling_branch_uses_previous_shots():
    # 롤링 피처가 든 모델이면 직전 N샷을 저장소에서 읽어 features/rolling.py로 계산한다
    bundle = train_bundle(rolling=True)
    raw = raw_rows()
    target = raw.iloc[200]
    shot = Shot(**{**SAMPLE, **{c: (None if pd.isna(target[c]) else target[c].item()) for c in RAW_COLUMNS},
                   "row_no": int(target["row_no"])})
    store = FakeStore(rows=raw)
    got = build_features(shot, bundle.features, store).iloc[0]
    assert store.recent_calls == [(int(target["row_no"]), N_PREV)]
    staged = stage(raw)
    want = pd.concat([staged, rolling_features(staged, rolling_inputs(bundle.features))],
                     axis=1).iloc[200][bundle.features].astype("float64")
    np.testing.assert_allclose(got.to_numpy(), want.to_numpy(), rtol=0, atol=1e-9, equal_nan=True)
    with client_with(bundle, store) as c:
        assert c.post("/predict", json=shot.model_dump(mode="json")).status_code == 200


def test_health_and_model_version(plain_bundle):
    with client_with(plain_bundle, FakeStore()) as c:
        h = c.get("/health")
        mv = c.get("/model-version")
    assert h.status_code == 200 and h.json()["status"] == "ok"
    assert mv.json() == {"name": "casting_defect_lgbm", "version": "7", "alias": "Production",
                         "threshold": 0.5, "run_id": "test-run"}


def test_no_model_gives_503_without_crashing():
    def broken():
        raise RuntimeError("registry down")

    with TestClient(create_app(loader=broken, store=FakeStore())) as c:
        assert c.get("/health").status_code == 503
        assert c.get("/health").json()["model_loaded"] is False
        assert c.post("/predict", json=SAMPLE).status_code == 503
        assert c.get("/model-version").status_code == 503


def test_db_write_failure_is_503(plain_bundle):
    with client_with(plain_bundle, FakeStore(fail_save=True)) as c:
        r = c.post("/predict", json=SAMPLE)
    assert r.status_code == 503
