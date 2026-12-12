"""요청·응답 모양. 요청 열 이름은 raw.shot_readings와 같다(6단계 수집기가 받은 행을 그대로 넘길 수 있게).

규칙은 적재 검사(ingest/schema.py)와 맞춘다: 수치는 0 이상, NULL은 molten_capacity만 허용.
molten_capacity도 키는 있어야 한다(빈칸이면 null). 모르는 키는 무시한다.
"""

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, NonNegativeFloat

PG_INT_MAX = 2_147_483_647  # DB integer 열 상한. 넘으면 기록에서 실패하므로 입력에서 막는다


class Shot(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)

    row_no: int = Field(ge=1, le=PG_INT_MAX)
    shot_ts: AwareDatetime  # 시간대가 없는 시각은 DB가 세션 시간대로 읽어 어긋나므로 받지 않는다
    production_count: int = Field(ge=0, le=PG_INT_MAX)
    mold_temperature: NonNegativeFloat
    facility_cycletime: NonNegativeFloat
    production_cycletime: NonNegativeFloat
    mechanical_strength: NonNegativeFloat
    molten_capacity: NonNegativeFloat | None
    injection_pressure: NonNegativeFloat
    sleeve_temperature: NonNegativeFloat
    top_temp1: NonNegativeFloat
    top_temp2: NonNegativeFloat
    bottom_temp1: NonNegativeFloat
    bottom_temp2: NonNegativeFloat
    biscuit_thickness: NonNegativeFloat
    cooling_water_temp: NonNegativeFloat


class TopFeature(BaseModel):
    feature: str
    value: float | None  # 모델에 들어간 값(staging 변환 뒤). NULL이면 null
    shap: float  # 로그 오즈 단위 기여값


class Prediction(BaseModel):
    row_no: int
    probability: float
    alert: bool
    threshold: float
    model_version: str
    top_features: list[TopFeature]


class ModelVersion(BaseModel):
    name: str
    version: str
    alias: str
    threshold: float
    run_id: str
