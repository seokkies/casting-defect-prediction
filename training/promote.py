"""재학습 뒤 승격 판단(7단계 retrain_weekly). train.py --no-promote가 등록한 가장 최근 버전을 Production과 비교한다.

규칙(docs/decisions.md 승격 규칙): 비교 값은 모델 버전 태그 valid_pr_auc(검증 구간 앞까지만 학습한 모델의 검증 예측).
새 버전이 Production보다 높을 때만 별칭을 옮긴다. 검증 구간(실행 파라미터 valid_row_no_min·max·valid_rows)이
다르면 값을 견줄 수 없으므로 옮기지 않는다. 판단 결과는 새 버전의 태그(promotion_*)로 MLflow에 남긴다.

사용: python -m training.promote
"""

import os
import sys

os.environ.setdefault("GIT_PYTHON_REFRESH", "quiet")

SPLIT_KEYS = ["valid_row_no_min", "valid_row_no_max", "valid_rows"]


def decide(new: dict, prod: dict | None) -> tuple[str, bool]:
    """new·prod = {'valid_pr_auc': float, 'split': {...}}. (판단, 별칭을 옮기나)."""
    if prod is None:
        return "no_production_alias", False
    if new["split"] != prod["split"]:
        return "valid_split_differs", False
    if new["valid_pr_auc"] > prod["valid_pr_auc"]:
        return "promoted", True
    return "not_better", False


def main() -> int:
    from mlflow import MlflowClient
    from mlflow.exceptions import MlflowException

    from training.train import ALIAS, MODEL_NAME

    client = MlflowClient()

    def info(v):
        params = client.get_run(v.run_id).data.params
        return {"version": v.version, "valid_pr_auc": float(v.tags["valid_pr_auc"]),
                "split": {k: params.get(k) for k in SPLIT_KEYS}}

    # 가장 최근 버전을 방금 등록한 버전으로 본다. 같은 모델을 동시에 등록하는 작업이 생기면 train.py가 버전을 넘기게 바꾼다
    versions = client.search_model_versions(f"name='{MODEL_NAME}'")
    new = info(max(versions, key=lambda v: int(v.version)))
    try:
        prod = info(client.get_model_version_by_alias(MODEL_NAME, ALIAS))
    except MlflowException:
        prod = None
    if prod is not None and prod["version"] == new["version"]:
        print(f"가장 최근 버전 v{new['version']} = 현재 {ALIAS} 별칭. 비교할 새 버전이 없다")
        return 0

    decision, move = decide(new, prod)
    tags = {"promotion_decision": decision,
            "promotion_compared_with": prod["version"] if prod else "",
            "promotion_production_valid_pr_auc": f"{prod['valid_pr_auc']:.6f}" if prod else "",
            "promotion_production_split": str(prod["split"]) if prod else "",
            "promotion_split": str(new["split"])}
    for k, v in tags.items():
        client.set_model_version_tag(MODEL_NAME, new["version"], k, v)
    if move:
        client.set_registered_model_alias(MODEL_NAME, ALIAS, new["version"])
    print(f"v{new['version']} valid_pr_auc {new['valid_pr_auc']:.6f} vs "
          f"{'v' + prod['version'] + ' ' + format(prod['valid_pr_auc'], '.6f') if prod else '없음'}: {decision}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
