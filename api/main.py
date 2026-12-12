"""샷 1건의 불량 확률을 내는 FastAPI. 실행: uvicorn api.main:app (api 컨테이너)

시작할 때 레지스트리의 casting_defect_lgbm@Production을 읽는다. 별칭이 가리키는 버전 번호를 먼저 정하고
그 버전의 모델·features.json·threshold.json을 같이 읽어서 셋이 서로 다른 버전에서 오지 않게 한다.
모델 교체는 별칭을 옮기고 API를 재시작한다. 모델을 못 읽어도 프로세스는 살아 있고 /health·/predict가 503이다.
"""

import logging
from collections.abc import Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd
import psycopg
from fastapi import FastAPI, HTTPException, Response

from api.schemas import ModelVersion, Prediction, Shot, TopFeature
from features.rolling import rolling_features
from features.staging import RAW_COLUMNS, stage
from training.data import ROLL_SUFFIX

MODEL_NAME = "casting_defect_lgbm"
ALIAS = "Production"
N_PREV = 5  # 롤링 창(docs/decisions.md 롤링 창). dbt int_shot_rolling과 같은 값
TOP_N = 3

log = logging.getLogger("uvicorn.error")


@dataclass
class Bundle:
    model: Any  # lightgbm.LGBMClassifier
    explainer: Any  # shap.TreeExplainer
    features: list[str]
    threshold: float
    version: str
    run_id: str


def load_from_registry() -> Bundle:
    import mlflow  # 테스트는 이 함수를 쓰지 않는다
    import shap

    client = mlflow.MlflowClient()
    mv = client.get_model_version_by_alias(MODEL_NAME, ALIAS)
    model = mlflow.lightgbm.load_model(f"models:/{MODEL_NAME}/{mv.version}")
    features = mlflow.artifacts.load_dict(f"runs:/{mv.run_id}/features.json")["features"]
    threshold = float(mlflow.artifacts.load_dict(f"runs:/{mv.run_id}/threshold.json")["threshold"])
    if list(model.feature_name_) != features:
        raise ValueError("모델의 피처 순서와 features.json이 다르다")
    return Bundle(model, shap.TreeExplainer(model), features, threshold, str(mv.version), mv.run_id)


class PgStore:
    """ml.predictions 기록과 직전 샷 조회. 접속 값은 환경변수(ingest/db.py)."""

    # 요청마다 새로 접속한다(수 ms). 초당 수십 건을 넘기면 psycopg_pool로 바꾼다
    def _connect(self):
        from ingest.db import connect

        return connect(connect_timeout=3)

    def ping(self) -> None:
        with self._connect() as conn:
            conn.execute("select 1")

    def recent_shots(self, row_no: int, n: int) -> pd.DataFrame:
        """row_no보다 작은 직전 n샷(raw 열). 재생한 샷은 두 테이블에 다 있어서 row_no로 한 번만 센다."""
        cols = ", ".join(["row_no", *RAW_COLUMNS])
        sql = (
            f"select distinct on (row_no) {cols} from ("
            f" select {cols} from raw.shot_readings where row_no < %(r)s"
            f" union all select {cols} from raw.shot_stream where row_no < %(r)s) u"
            " order by row_no desc limit %(n)s"
        )
        with self._connect() as conn, conn.cursor() as cur:
            cur.execute(sql, {"r": row_no, "n": n})
            rows = cur.fetchall()
        return pd.DataFrame(rows, columns=["row_no", *RAW_COLUMNS]).sort_values("row_no", ignore_index=True)

    def save(self, row_no, shot_ts, probability, alert, model_version) -> None:
        with self._connect() as conn:
            conn.execute(
                "insert into ml.predictions (row_no, shot_ts, probability, alert, model_version)"
                " values (%s, %s, %s, %s, %s)",
                (row_no, shot_ts, probability, alert, model_version),
            )


def rolling_inputs(features: list[str]) -> list[str]:
    """롤링 피처가 쓰는 변수 이름(stg 이름). 모델에 롤링 피처가 없으면 빈 목록."""
    return sorted({f[: -len(s)] for f in features for s in ROLL_SUFFIX if f.endswith(s)})


def build_features(shot: Shot, features: list[str], store) -> pd.DataFrame:
    """요청 1건 → 모델 입력 1행(features 순서, float64)."""
    cur = stage(pd.DataFrame([shot.model_dump(include={"row_no", *RAW_COLUMNS})]))
    roll_cols = rolling_inputs(features)
    if roll_cols:
        prev = stage(store.recent_shots(shot.row_no, N_PREV))
        window = pd.concat([prev, cur], ignore_index=True)
        roll = rolling_features(window, roll_cols, n=N_PREV).iloc[[-1]].reset_index(drop=True)
        cur = pd.concat([cur, roll], axis=1)
    return cur[features].astype("float64")


def shap_row(explainer, X: pd.DataFrame) -> np.ndarray:
    sv = explainer.shap_values(X)
    sv = sv[1] if isinstance(sv, list) else sv  # 이진 분류: 불량 쪽(training/explain.py와 같은 처리)
    return (sv[:, :, 1] if sv.ndim == 3 else sv)[0]


def create_app(loader: Callable[[], Bundle] = load_from_registry, store=None) -> FastAPI:
    store = store if store is not None else PgStore()
    state: dict[str, Bundle | None] = {"bundle": None}

    @asynccontextmanager
    async def lifespan(_app):
        try:
            state["bundle"] = loader()
            b = state["bundle"]
            log.info("모델 %s v%s 로딩 (피처 %d개, 임계값 %.6f)", MODEL_NAME, b.version, len(b.features), b.threshold)
        except Exception:
            log.exception("모델을 읽지 못했다. /health·/predict는 503을 낸다")
        yield

    app = FastAPI(title="casting defect API", lifespan=lifespan)

    def bundle() -> Bundle:
        if state["bundle"] is None:
            raise HTTPException(503, "모델이 로딩되지 않았다")
        return state["bundle"]

    @app.get("/health")
    def health(response: Response) -> dict:
        try:
            store.ping()
            db_ok = True
        except Exception:
            log.exception("DB 연결 실패")
            db_ok = False
        b = state["bundle"]
        ok = db_ok and b is not None
        if not ok:
            response.status_code = 503
        return {"status": "ok" if ok else "unavailable", "db": db_ok, "model_loaded": b is not None,
                "model_version": b.version if b else None}

    @app.get("/model-version", response_model=ModelVersion)
    def model_version() -> ModelVersion:
        b = bundle()
        return ModelVersion(name=MODEL_NAME, version=b.version, alias=ALIAS, threshold=b.threshold, run_id=b.run_id)

    @app.post("/predict", response_model=Prediction)
    def predict(shot: Shot) -> Prediction:
        b = bundle()
        try:
            X = build_features(shot, b.features, store)
            p = float(b.model.predict_proba(X)[0, 1])
            alert = p >= b.threshold  # 4단계 평가와 같은 방향(같으면 경보)
            sv = shap_row(b.explainer, X)
            store.save(shot.row_no, shot.shot_ts, p, alert, b.version)
        except psycopg.Error:
            log.exception("DB 오류 row_no=%s", shot.row_no)
            raise HTTPException(503, "DB에 접근하지 못해 예측을 기록하지 못했다") from None
        top = np.argsort(-np.abs(sv))[:TOP_N]
        x = X.iloc[0]
        return Prediction(
            row_no=shot.row_no, probability=p, alert=alert, threshold=b.threshold, model_version=b.version,
            top_features=[TopFeature(feature=b.features[i], value=None if pd.isna(x.iloc[i]) else float(x.iloc[i]),
                                     shap=float(sv[i])) for i in top],
        )

    return app


app = create_app()
