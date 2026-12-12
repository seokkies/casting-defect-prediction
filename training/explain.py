"""SHAP(TreeExplainer)으로 최종 모델의 시험 구간 예측을 설명한다. 값은 로그 오즈 단위다.

공개 그림은 피처별 평균 |SHAP| 막대 하나(reports/figures/shap_bar.png). 샷 하나가 점 하나인
beeswarm은 reports/figures/private/(gitignore)에 둔다. SHAP은 모델이 무엇에 기댔는지를 보일 뿐 원인이 아니다.
"""

from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
import shap

from training.data import DUPLICATE, PROCESS, ROLL_SUFFIX

ROOT = Path(__file__).resolve().parents[1]
FIG = ROOT / "reports" / "figures"
TOP_N = 15


def base_variable(feature: str) -> str:
    for s in ROLL_SUFFIX:
        if feature.endswith(s):
            return feature[: -len(s)]
    return feature


def shap_values(model, X: pd.DataFrame) -> np.ndarray:
    sv = shap.TreeExplainer(model).shap_values(X)
    sv = sv[1] if isinstance(sv, list) else sv  # 이진 분류: 불량 쪽
    return sv[:, :, 1] if sv.ndim == 3 else sv


def importance(sv: np.ndarray, features: list[str]) -> pd.DataFrame:
    imp = pd.DataFrame({"feature": features, "mean_abs_shap": np.abs(sv).mean(axis=0)})
    imp["variable"] = imp["feature"].map(base_variable)
    return imp.sort_values("mean_abs_shap", ascending=False).reset_index(drop=True)


def bar_plot(imp: pd.DataFrame, path: Path = FIG / "shap_bar.png") -> None:
    top = imp.head(TOP_N).iloc[::-1]
    fig, ax = plt.subplots(figsize=(7, 5.5))
    ax.barh(top["feature"], top["mean_abs_shap"], color="#2a6f97", height=0.7)
    ax.set_xlabel("mean |SHAP| (log-odds), test period shots")
    ax.set_title(f"LightGBM: top {TOP_N} features by mean |SHAP|")
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(axis="x", color="#dddddd", linewidth=0.6)
    ax.set_axisbelow(True)
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


def beeswarm(sv: np.ndarray, X: pd.DataFrame, path: Path = FIG / "private" / "shap_beeswarm.png") -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    shap.summary_plot(sv, X, max_display=TOP_N, show=False)
    plt.tight_layout()
    plt.savefig(path, dpi=120)
    plt.close("all")


def vs_sql(imp: pd.DataFrame, decile_csv: Path = ROOT / "reports" / "sql" / "02_defect_by_decile.csv") -> pd.DataFrame:
    """SHAP(변수별로 현재 값·롤링 피처의 평균 |SHAP|을 더함) 순위와 3단계 02 쿼리의 구간별 불량률 폭(최대 - 최소) 순위."""
    dec = pd.read_csv(decile_csv)
    dec = dec[dec["bin"] != "missing"]
    sql = dec.groupby("variable")["defect_rate"].agg(lambda r: r.max() - r.min()).rename("sql_defect_rate_range")
    by_var = imp.groupby("variable")["mean_abs_shap"].sum().rename("shap_mean_abs_sum")
    out = pd.DataFrame(index=pd.Index(PROCESS, name="variable")).join(by_var).join(sql).reset_index()
    out["shap_rank"] = out["shap_mean_abs_sum"].rank(ascending=False, method="min")
    out["sql_rank"] = out["sql_defect_rate_range"].rank(ascending=False, method="min")
    out["note"] = np.where(out["variable"].isin(DUPLICATE), "중복 열이라 모델 피처에서 뺌", "")
    out.loc[out["shap_mean_abs_sum"].isna() & ~out["variable"].isin(DUPLICATE), "note"] = "최종 모델 피처에 없음"
    return out.sort_values(["shap_rank", "sql_rank"]).reset_index(drop=True)
