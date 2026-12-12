"""LightGBM + Optuna. 목적함수는 학습 구간 TimeSeriesSplit(5) 겹별 PR-AUC의 평균.

조기 종료는 쓰지 않는다(겹의 평가 행으로 나무 수를 고르면 그 겹 점수가 부풀려진다). 나무 수도 탐색 대상이다.
"""

import os

import lightgbm as lgb
import numpy as np
import optuna
from sklearn.metrics import average_precision_score

SEED = 20261209
DEFAULT_N_TRIALS = 25  # 이 PC(Docker 12코어, n_jobs 8)에서 시행 하나가 5겹 약 10~20초. 피처 묶음 4개 x 25회가 30분 안팎
N_JOBS = 8

SEARCH_SPACE = {
    "n_estimators": "int 100~800",
    "learning_rate": "float 0.01~0.2 log",
    "num_leaves": "int 8~128 log",
    "min_child_samples": "int 10~300 log",
    "feature_fraction": "float 0.4~1.0",
    "bagging_fraction": "float 0.5~1.0 (bagging_freq 1)",
    "lambda_l1": "float 1e-3~10 log",
    "lambda_l2": "float 1e-3~10 log",
    "scale_pos_weight": "float 1~25 log (불균형)",
}


def n_trials() -> int:
    v = os.environ.get("N_TRIALS", "").strip()  # .env에 빈 값으로 있으면 기본값
    return int(v) if v else DEFAULT_N_TRIALS


def suggest(trial: optuna.Trial) -> dict:
    return {
        "n_estimators": trial.suggest_int("n_estimators", 100, 800),
        "learning_rate": trial.suggest_float("learning_rate", 0.01, 0.2, log=True),
        "num_leaves": trial.suggest_int("num_leaves", 8, 128, log=True),
        "min_child_samples": trial.suggest_int("min_child_samples", 10, 300, log=True),
        "feature_fraction": trial.suggest_float("feature_fraction", 0.4, 1.0),
        "bagging_fraction": trial.suggest_float("bagging_fraction", 0.5, 1.0),
        "lambda_l1": trial.suggest_float("lambda_l1", 1e-3, 10, log=True),
        "lambda_l2": trial.suggest_float("lambda_l2", 1e-3, 10, log=True),
        "scale_pos_weight": trial.suggest_float("scale_pos_weight", 1, 25, log=True),
    }


def model(params: dict, seed: int = SEED) -> lgb.LGBMClassifier:
    return lgb.LGBMClassifier(**params, bagging_freq=1, random_state=seed, n_jobs=N_JOBS, verbose=-1)


def cv_scores(params, X, y, folds, seed=SEED) -> list[float]:
    out = []
    for tr, te in folds:
        m = model(params, seed).fit(X[tr], y[tr])
        out.append(float(average_precision_score(y[te], m.predict_proba(X[te])[:, 1])))
    return out


def tune(X, y, folds, trials: int) -> optuna.Study:
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    study = optuna.create_study(direction="maximize", sampler=optuna.samplers.TPESampler(seed=SEED))

    def objective(trial):
        scores = cv_scores(suggest(trial), X, y, folds)
        trial.set_user_attr("fold_scores", scores)
        return float(np.mean(scores))

    study.optimize(objective, n_trials=trials)
    return study
