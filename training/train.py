"""4단계 학습 전체를 돌리고 MLflow 실험 casting-defect에 기록한다(pipeline 컨테이너, timescaledb·mlflow가 떠 있어야 한다).

순서(이 실행 안에서 시험 구간은 7번에서 처음 본다)
1. 분할(`docs/problem_definition.md` 3절). 2. 피처 묶음 넷(롤링 포함·제외 x 형체력 포함·제외)마다 Optuna 튜닝.
3. 고른 설정을 seed 1~5로 다시 돌려 학습 구간 CV PR-AUC와 검증 PR-AUC의 흔들림을 잰다.
4. 롤링 포함 여부는 CV PR-AUC(seed 평균), 형체력 포함 여부는 검증 PR-AUC(seed 평균)로 정한다.
5. 기준선 B1~B3을 같은 피처로 적합한다. 6. 비용비마다 검증 예측으로 임계값을 정한다.
7. 학습 구간 전체로 다시 학습한 모델로 시험 구간을 평가하고 SHAP·그림·CSV를 쓴다. 8. 모델 등록.

사용: python -m training.train [--promote | --no-promote]
"""

import argparse
import json
import os
import sys
import time
from pathlib import Path

import matplotlib

os.environ.setdefault("GIT_PYTHON_REFRESH", "quiet")  # 컨테이너에 git이 없어 mlflow가 경고를 길게 찍는다
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import mlflow
import numpy as np
import pandas as pd
from mlflow import MlflowClient
from sklearn.metrics import average_precision_score

from training import baselines, evaluate, explain, threshold, tune
from training.data import cv_folds, feature_list, load, split

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "reports" / "model"
FIG = ROOT / "reports" / "figures"
PRED = ROOT / "data" / "processed" / "test_predictions.csv"  # 샷 단위라 gitignore 폴더
EXPERIMENT = "casting-defect"
MODEL_NAME = "casting_defect_lgbm"
ALIAS = "Production"
SEEDS = [1, 2, 3, 4, 5]
CONFIGS = {  # 이름: (롤링 포함, 형체력 포함)
    "roll_mech": (True, True),
    "noroll_mech": (False, True),
    "roll_nomech": (True, False),
    "noroll_nomech": (False, False),
}
COST_TAG = "비용비 10(시험 결과를 보기 전에 정함)"


def log(msg):
    print(f"[{time.strftime('%H:%M:%S')}] {msg}", flush=True)


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group()
    g.add_argument("--promote", dest="promote", action="store_true")
    g.add_argument("--no-promote", dest="promote", action="store_false")
    ap.set_defaults(promote=False)
    args = ap.parse_args(argv)

    OUT.mkdir(parents=True, exist_ok=True)
    PRED.parent.mkdir(parents=True, exist_ok=True)
    mlflow.set_experiment(EXPERIMENT)
    n_trials = tune.n_trials()

    # 1. 분할
    df = load()
    s = split(df)
    b = s["bounds"]
    log(f"분할 {b}")
    assert (b["valid_row_no_min"], b["valid_row_no_max"], b["valid_rows"]) == (51581, 61895, 10315)
    y_all = df["is_defect"].to_numpy()
    tr_pos = np.flatnonzero(s["train"])
    folds = cv_folds(len(tr_pos))
    fit_pos, val_pos = folds[-1]  # 학습 구간 안 위치. 마지막 겹 = 검증 구간
    y_tr = y_all[tr_pos]
    y_val = y_tr[val_pos]
    te = s["test"]
    y_te, te_dates = y_all[te], df["prod_date"].to_numpy()[te]
    split_params = {**b, "n_splits": 5, "n_trials": n_trials}

    # 2~3. 튜닝과 seed 흔들림
    var_rows, studies = [], {}
    for name, (rolling, mech) in CONFIGS.items():
        feats = feature_list(rolling, mech)
        X = df.loc[s["train"], feats].to_numpy()
        t0 = time.time()
        study = tune.tune(X, y_tr, folds, n_trials)
        best = study.best_params
        seed_cv = [float(np.mean(tune.cv_scores(best, X, y_tr, folds, sd))) for sd in SEEDS]
        seed_val = []
        for sd in SEEDS:
            m = tune.model(best, sd).fit(X[fit_pos], y_tr[fit_pos])
            seed_val.append(float(average_precision_score(y_val, m.predict_proba(X[val_pos])[:, 1])))
        studies[name] = (feats, best)
        row = {
            "config": name, "rolling": rolling, "mechanical_strength": mech, "n_features": len(feats),
            "cv_pr_auc_best_trial": study.best_value,
            "cv_fold_scores_best_trial": json.dumps([round(v, 4) for v in study.best_trial.user_attrs["fold_scores"]]),
            "cv_pr_auc_seed_mean": float(np.mean(seed_cv)), "cv_pr_auc_seed_min": min(seed_cv),
            "cv_pr_auc_seed_max": max(seed_cv),
            "valid_pr_auc_seed_mean": float(np.mean(seed_val)), "valid_pr_auc_seed_min": min(seed_val),
            "valid_pr_auc_seed_max": max(seed_val), "valid_b0": float(y_val.mean()),
            "tune_seconds": round(time.time() - t0, 1),
        }
        var_rows.append(row)
        with mlflow.start_run(run_name=f"tune_{name}"):
            mlflow.set_tags({"kind": "tuning", "config": name})
            mlflow.log_params({**split_params, **{f"best_{k}": v for k, v in best.items()},
                               "rolling": rolling, "mechanical_strength": mech, "n_features": len(feats)})
            mlflow.log_dict(tune.SEARCH_SPACE, "search_space.json")
            mlflow.log_dict({"features": feats}, "features.json")
            mlflow.log_metrics({k: v for k, v in row.items() if isinstance(v, float)})
        log(f"{name}: CV best {study.best_value:.4f}, seed CV {np.mean(seed_cv):.4f}, "
            f"검증 {np.mean(seed_val):.4f} ({row['tune_seconds']}초)")
    var = pd.DataFrame(var_rows).set_index("config")

    # 4. 선택(결과를 보기 전에 정한 규칙). 롤링: 형체력 포함 쌍의 CV seed 평균. 형체력: 고른 롤링 설정에서 검증 seed 평균
    use_roll = var.loc["roll_mech", "cv_pr_auc_seed_mean"] > var.loc["noroll_mech", "cv_pr_auc_seed_mean"]
    r = "roll" if use_roll else "noroll"
    use_mech = var.loc[f"{r}_mech", "valid_pr_auc_seed_mean"] > var.loc[f"{r}_nomech", "valid_pr_auc_seed_mean"]
    chosen = f"{r}_{'mech' if use_mech else 'nomech'}"
    feats, best = studies[chosen]
    log(f"선택: {chosen} (롤링 {use_roll}, 형체력 {use_mech})")

    X_tr = df.loc[s["train"], feats]
    X_te = df.loc[te, feats]
    X_fit, X_val = X_tr.iloc[fit_pos], X_tr.iloc[val_pos]

    # 5. 기준선(같은 피처)
    depth, depth_cv = baselines.pick_tree_depth(X_tr.to_numpy(), y_tr, folds)
    log(f"B2 깊이 {depth} {depth_cv}")
    base_val, base_te = {}, {}
    for nm in ["B1", "B2", "B3"]:
        base_val[nm] = baselines.make(nm, depth).fit(X_fit.to_numpy(), y_tr[fit_pos]).score(X_val.to_numpy())
        base_te[nm] = baselines.make(nm, depth).fit(X_tr.to_numpy(), y_tr).score(X_te.to_numpy())

    # 6. 임계값: 검증 구간 앞까지만 학습한 모델의 검증 예측
    val_model = tune.model(best).fit(X_fit, y_tr[fit_pos])
    p_val = val_model.predict_proba(X_val)[:, 1]
    thr = {rt: threshold.pick(y_val, p_val, rt) for rt in threshold.RATIOS}
    seed_thr = {rt: [] for rt in threshold.RATIOS}
    for sd in SEEDS:
        pv = tune.model(best, sd).fit(X_fit, y_tr[fit_pos]).predict_proba(X_val)[:, 1]
        for rt in threshold.RATIOS:
            seed_thr[rt].append(threshold.pick(y_val, pv, rt))
    base_thr = {nm: threshold.pick(y_val, base_val[nm], threshold.BASE_RATIO) for nm in base_val}

    # 7. 최종 모델(학습 구간 전체)과 시험 구간 평가. 여기서 처음 시험 라벨을 본다
    final = tune.model(best).fit(X_tr, y_tr)
    p_te = final.predict_proba(X_te)[:, 1]
    t10 = thr[threshold.BASE_RATIO]

    rows = [evaluate.b0_row(y_te, {"valid_pr_auc": float(y_val.mean()), "valid_b0": float(y_val.mean())})]
    for nm in ["B1", "B2", "B3"]:
        rows.append(evaluate.row(nm, y_te, base_te[nm], te_dates, base_thr[nm], {
            "valid_pr_auc": float(average_precision_score(y_val, base_val[nm])), "valid_b0": float(y_val.mean())}))
    rows.append(evaluate.row("LightGBM", y_te, p_te, te_dates, t10, {
        "valid_pr_auc": float(average_precision_score(y_val, p_val)), "valid_b0": float(y_val.mean())}))
    metrics = pd.DataFrame(rows)
    metrics["cost_ratio"] = np.where(metrics["model"] == "B0", np.nan, threshold.BASE_RATIO)
    metrics["features"] = chosen
    metrics.to_csv(OUT / "metrics.csv", index=False, float_format="%.6g")

    diffs = [("LightGBM", nm, *evaluate.paired_diff(y_te, p_te, base_te[nm], te_dates)) for nm in base_te]
    pd.DataFrame(diffs, columns=["model", "baseline", "pr_auc_diff", "ci_low", "ci_high"]).to_csv(
        OUT / "pr_auc_diff.csv", index=False, float_format="%.6g")

    # 다른 피처 묶음의 시험 점수: 선택이 끝난 뒤 같은 평가 한 번에 낸 참고값(선택에 쓰지 않음)
    var["test_pr_auc"] = np.nan
    for name, (f_, b_) in studies.items():
        m = tune.model(b_).fit(df.loc[s["train"], f_], y_tr)
        var.loc[name, "test_pr_auc"] = float(average_precision_score(y_te, m.predict_proba(df.loc[te, f_])[:, 1]))
    var["test_b0"] = float(y_te.mean())
    var["chosen"] = var.index == chosen
    var.reset_index().to_csv(OUT / "variants.csv", index=False, float_format="%.6g")

    # 비용 곡선: 비용비마다 검증에서 정한 임계값의 시험 구간 성과와 날짜 묶음 부트스트랩 구간
    cc = []
    for rt in threshold.RATIOS:
        t = thr[rt]
        tn, fp, fn, tp = threshold.confusion(y_te, p_te, t)
        _, vfp, vfn, vtp = threshold.confusion(y_val, p_val, t)

        def stats(i, t=t, rt=rt):
            a = p_te[i] >= t
            yy = y_te[i]
            tp_, fp_, fn_ = np.sum(a & (yy == 1)), np.sum(a & (yy == 0)), np.sum(~a & (yy == 1))
            return [fn_ * rt + fp_, tp_ / (tp_ + fp_) if tp_ + fp_ else np.nan, tp_ / (tp_ + fn_) if tp_ + fn_ else np.nan]

        bt = threshold.date_bootstrap(te_dates, stats)
        cc.append({
            "cost_ratio": rt, "is_base_ratio": rt == threshold.BASE_RATIO, "threshold": t,
            "threshold_seed_min": min(seed_thr[rt]), "threshold_seed_max": max(seed_thr[rt]),
            "valid_cost": vfn * rt + vfp, "valid_precision": vtp / (vtp + vfp) if vtp + vfp else np.nan,
            "valid_recall": vtp / (vtp + vfn),
            "test_cost": fn * rt + fp, "test_cost_ci_low": np.nanpercentile(bt[:, 0], 2.5),
            "test_cost_ci_high": np.nanpercentile(bt[:, 0], 97.5),
            "test_cost_no_alarm": int(y_te.sum()) * rt,
            "test_precision": tp / (tp + fp) if tp + fp else np.nan,
            "test_precision_ci_low": np.nanpercentile(bt[:, 1], 2.5), "test_precision_ci_high": np.nanpercentile(bt[:, 1], 97.5),
            "test_recall": tp / (tp + fn),
            "test_recall_ci_low": np.nanpercentile(bt[:, 2], 2.5), "test_recall_ci_high": np.nanpercentile(bt[:, 2], 97.5),
            "test_tn": tn, "test_fp": fp, "test_fn": fn, "test_tp": tp,
        })
    pd.DataFrame(cc).to_csv(OUT / "cost_curve.csv", index=False, float_format="%.6g")
    grid = np.round(np.arange(0.01, 1.0, 0.01), 2)
    gr = []
    for rt in threshold.RATIOS:
        c, fn_, fp_ = threshold.costs_at(y_val, p_val, grid, rt)
        gr += [{"cost_ratio": rt, "threshold": g, "valid_cost": int(ci), "valid_fn": int(a), "valid_fp": int(bb),
                "valid_cost_vs_no_alarm": ci / (y_val.sum() * rt)} for g, ci, a, bb in zip(grid, c, fn_, fp_)]
    grid_df = pd.DataFrame(gr)
    grid_df.to_csv(OUT / "cost_curve_valid_grid.csv", index=False, float_format="%.6g")
    cost_plot(grid_df, thr, y_val, p_val)

    # SHAP
    sv = explain.shap_values(final, X_te)
    imp = explain.importance(sv, feats)
    imp.to_csv(OUT / "shap_importance.csv", index=False, float_format="%.6g")
    explain.bar_plot(imp)
    explain.beeswarm(sv, X_te)
    explain.vs_sql(imp).to_csv(OUT / "shap_vs_sql.csv", index=False, float_format="%.6g")

    pd.DataFrame({"row_no": df.loc[te, "row_no"], "prod_date": df.loc[te, "prod_date"].dt.date,
                  "is_defect": y_te, "probability": p_te, "alarm": (p_te >= t10).astype(int)}).to_csv(
        PRED, index=False, float_format="%.6g")

    # 기준선 실행(MLflow 화면 비교용)
    for _, rw in metrics.iterrows():
        if rw["model"] == "LightGBM":
            continue
        with mlflow.start_run(run_name=f"baseline_{rw['model']}"):
            mlflow.set_tags({"kind": "baseline", "model": rw["model"]})
            mlflow.log_params({**split_params, "features": chosen,
                               **({"max_depth": depth} if rw["model"] == "B2" else {})})
            mlflow.log_metrics({f"test_{k}": float(v) for k, v in rw.items()
                                if k in ("pr_auc", "roc_auc", "precision", "recall") and pd.notna(v)}
                               | {"valid_pr_auc": float(rw["valid_pr_auc"])})

    # 8. 최종 모델 기록·등록
    lg = metrics.set_index("model").loc["LightGBM"]
    with mlflow.start_run(run_name="lightgbm_final") as run:
        mlflow.set_tags({"kind": "final", "config": chosen, "cost_ratio": COST_TAG,
                         "threshold_rule": "검증 구간 앞까지만 학습한 모델의 검증 예측에서 비용 최소"})
        mlflow.log_params({**split_params, **best, "features": chosen, "threshold": t10, "cost_ratio": threshold.BASE_RATIO})
        mlflow.log_metrics({"valid_pr_auc": float(lg["valid_pr_auc"]), "valid_b0": float(y_val.mean()),
                            "test_pr_auc": float(lg["pr_auc"]), "test_roc_auc": float(lg["roc_auc"]),
                            "test_b0": float(y_te.mean()), "test_precision": float(lg["precision"]),
                            "test_recall": float(lg["recall"])})
        mlflow.log_dict({"features": feats}, "features.json")
        mlflow.log_dict({"threshold": t10, "cost_ratio": threshold.BASE_RATIO, "decision": COST_TAG,
                         "by_ratio": {str(k): v for k, v in thr.items()}}, "threshold.json")
        for p in [OUT / "metrics.csv", OUT / "variants.csv", OUT / "cost_curve.csv", OUT / "shap_vs_sql.csv",
                  FIG / "cost_curve.png", FIG / "shap_bar.png"]:
            mlflow.log_artifact(str(p))
        info = mlflow.lightgbm.log_model(final, name="model", input_example=X_te.head(3),
                                         registered_model_name=MODEL_NAME)
    client = MlflowClient()
    version = str(info.registered_model_version)
    client.set_model_version_tag(MODEL_NAME, version, "valid_pr_auc", f"{lg['valid_pr_auc']:.6f}")
    client.set_model_version_tag(MODEL_NAME, version, "threshold", f"{t10:.6f}")
    client.set_model_version_tag(MODEL_NAME, version, "cost_ratio", COST_TAG)
    client.set_model_version_tag(MODEL_NAME, version, "features", chosen)
    if args.promote:
        client.set_registered_model_alias(MODEL_NAME, ALIAS, version)
    log(f"등록 {MODEL_NAME} v{version} (run {run.info.run_id}), promote={args.promote}")
    log(metrics[["model", "pr_auc", "pr_auc_ci_low", "pr_auc_ci_high", "roc_auc", "b0_pr_auc", "valid_pr_auc"]]
        .to_string(index=False))
    return 0


def cost_plot(grid_df, thr, y_val, p_val, path=FIG / "cost_curve.png"):
    colors = {1: "#9ecae1", 5: "#6baed6", 10: "#08519c", 20: "#4292c6", 50: "#2171b5"}
    fig, ax = plt.subplots(figsize=(7.5, 4.8))
    for rt, g in grid_df.groupby("cost_ratio"):
        lw = 2.4 if rt == threshold.BASE_RATIO else 1.3
        ax.plot(g["threshold"], g["valid_cost_vs_no_alarm"], color=colors[rt], lw=lw)
        c, _, _ = threshold.costs_at(y_val, p_val, np.array([thr[rt]]), rt)
        yv = c[0] / (y_val.sum() * rt)
        ax.plot(thr[rt], yv, "o", color=colors[rt], ms=7, mec="white", mew=1.5)
        ax.annotate(f"{rt}:1" + (" (chosen)" if rt == threshold.BASE_RATIO else ""), (thr[rt], yv),
                    xytext=(6, -12 if rt in (5, 20) else 4), textcoords="offset points", fontsize=8.5, color="#333333")
    ax.set_xlabel("alarm threshold (predicted defect probability)")
    ax.set_ylabel("validation cost / cost with no alarms")
    ax.set_ylim(0, 1.2)
    ax.set_title("Validation cost by threshold, one line per miss:false-alarm cost ratio\n"
                 "(dot = threshold with lowest cost)", fontsize=10.5)
    ax.spines[["top", "right"]].set_visible(False)
    ax.grid(color="#e5e5e5", linewidth=0.6)
    fig.tight_layout()
    fig.savefig(path, dpi=150)
    plt.close(fig)


if __name__ == "__main__":
    sys.exit(main())
