"""KAMP 3D 트윈 화면용 데이터 내보내기.

pipeline 컨테이너에 표준 입력으로 넘겨 돌린다(저장소 루트에서). twin/data/ 는 gitignore 라 없으면 먼저 만든다:
  mkdir -p twin/data
  docker compose --profile tools run --rm --no-deps -T pipeline python - < twin/export/export_twin.py > twin/data/twin_data.json
모델 트리는 pipeline 앞에 -e TWIN_OUT=model 을 넣어 twin/data/twin_model.json 으로 받는다. 둘 다 받으면 touch twin/data/READY 로 내보내기가 끝났다는 표시를 남긴다.
DB는 select만, MLflow는 읽기만 한다. 결과 JSON은 표준 출력, 로그는 표준 오류.
검사(아래 check 1~6) 하나라도 틀리면 아무것도 출력하지 않고 종료 코드 1.
"""

import os
import sys
import json
import logging
import warnings
from datetime import datetime, timezone

os.environ["MLFLOW_ENABLE_ARTIFACTS_PROGRESS_BAR"] = "false"
warnings.filterwarnings("ignore")
logging.disable(logging.WARNING)
sys.path.insert(0, "/app")

import numpy as np
import pandas as pd

MODEL_NAME, ALIAS = "casting_defect_lgbm", "Production"
PLAY_DATE = "2021-10-07"  # 화면을 만들기 전에 정해 둔 날


def log(*a):
    print(*a, file=sys.stderr, flush=True)


checks = []


def check(i, name, got, expected, ok):
    checks.append({"id": i, "name": name, "pass": bool(ok), "got": got, "expected": expected})
    log(f"check {i} {'PASS' if ok else 'FAIL'} {name}: got={got} expected={expected}")
    if not ok:
        log("검사 실패: 아무것도 출력하지 않고 멈춘다")
        sys.exit(1)


# 1. 모델(api/main.py:42-53 과 같은 방식)
import mlflow

client = mlflow.MlflowClient()
mv = client.get_model_version_by_alias(MODEL_NAME, ALIAS)
model = mlflow.lightgbm.load_model(f"models:/{MODEL_NAME}/{mv.version}")
features = mlflow.artifacts.load_dict(f"runs:/{mv.run_id}/features.json")["features"]
thr = mlflow.artifacts.load_dict(f"runs:/{mv.run_id}/threshold.json")
t = float(thr["threshold"])
got1 = {"version": str(mv.version), "threshold6": round(t, 6), "n_features": len(features),
        "feature_name_eq_features_json": list(model.feature_name_) == features}
check(1, "별칭 버전·임계값·피처 15개와 순서", got1,
      {"version": "1", "threshold6": 0.207148, "n_features": 15, "feature_name_eq_features_json": True},
      got1 == {"version": "1", "threshold6": 0.207148, "n_features": 15, "feature_name_eq_features_json": True})

# 2. 시험 구간(training/data.py:29-66, train.py가 채점한 경로)
from training.data import load, split

df = load()
sp = split(df)
assert df["row_no"].is_monotonic_increasing  # split 마스크는 row_no 순서 기준
te = sp["test"]
T = df.loc[te].reset_index(drop=True)
got2 = {"rows": int(len(T)), "defects": int(T["is_defect"].sum()),
        "row_no_min": int(T["row_no"].min()), "row_no_max": int(T["row_no"].max())}
exp2 = {"rows": 11717, "defects": 472, "row_no_min": 61896, "row_no_max": 73612}
check(2, "시험 구간 행 수·불량 수·row_no 범위", got2, exp2, got2 == exp2)

# 3~6. 확률(반올림하지 않음)과 README 숫자 대조. 경보 = p >= 임계값(training/threshold.py:40)
from sklearn.metrics import average_precision_score

p = model.predict_proba(T[features].astype("float64"))[:, 1]
y = T["is_defect"].to_numpy()


def cm(tt):
    a = p >= tt
    return {"tn": int((~a & (y == 0)).sum()), "fp": int((a & (y == 0)).sum()),
            "fn": int((~a & (y == 1)).sum()), "tp": int((a & (y == 1)).sum())}


cc = pd.read_csv("/app/reports/model/cost_curve.csv")
got3 = {str(r): cm(float(thr["by_ratio"][str(r)])) for r in cc["cost_ratio"]}
exp3 = {str(r["cost_ratio"]): {k: int(r[f"test_{k}"]) for k in ("tn", "fp", "fn", "tp")} for _, r in cc.iterrows()}
check(3, "by_ratio 임계값 5개의 tn·fp·fn·tp = cost_curve.csv", got3, exp3, got3 == exp3 and len(got3) == 5)

ap = float(average_precision_score(y, p))
exp4 = float(pd.read_csv("/app/reports/model/metrics.csv").set_index("model").loc["LightGBM", "pr_auc"])
check(4, "시험 구간 PR-AUC(6자리)", float(f"{ap:.6g}"), exp4, float(f"{ap:.6g}") == exp4)

T["p"], T["alarm"] = p, p >= t
T["date"] = T["prod_date"].dt.strftime("%Y-%m-%d")
dly = T.groupby("date").agg(shots=("p", "size"), defects=("is_defect", "sum"), alarms=("alarm", "sum"),
                            alarms_on_defects=("alarm", lambda s: int((s & (T.loc[s.index, "is_defect"] == 1)).sum())))
got5 = {d: [int(v) for v in r] for d, r in dly.iterrows()}
ref = pd.read_csv("/app/tableau/extracts/pred_vs_actual_daily.csv", encoding="utf-8-sig")
exp5 = {r["prod_date"]: [int(r[k]) for k in ("shots", "defects", "alarms", "alarms_on_defects")] for _, r in ref.iterrows()}
check(5, "날짜별 샷·불량·경보·적중 = pred_vs_actual_daily.csv 14행", got5, exp5, got5 == exp5 and len(got5) == 14)
check(6, f"{PLAY_DATE} 샷·불량·경보·적중", got5.get(PLAY_DATE), [575, 38, 44, 30], got5.get(PLAY_DATE) == [575, 38, 44, 30])

# -e TWIN_OUT=model 이면 twin_data.json 대신 twin_model.json 을 표준 출력으로 낸다(검사 1~6 통과 뒤에만)
if os.environ.get("TWIN_OUT") == "model":
    import math

    dm = model.booster_.dump_model()
    assert dm["objective"] == "binary sigmoid:1" and dm["num_tree_per_iteration"] == 1 and not dm.get("average_output")
    MISS = {"None": 0, "Zero": 1, "NaN": 2}
    trees = []
    for ti in dm["tree_info"]:
        ns, nl = ti["num_leaves"] - 1, ti["num_leaves"]
        tr = {"feat": [0] * ns, "thr": [0.0] * ns, "left": [0] * ns, "right": [0] * ns,
              "dleft": [0] * ns, "miss": [0] * ns, "leaf": [0.0] * nl}

        def code(n):  # 자식 번호: 0 이상 = 분기 번호, 음수 = ~잎 번호(LightGBM 모델 파일과 같은 규칙)
            if "leaf_value" in n:
                tr["leaf"][n.get("leaf_index", 0)] = float(n["leaf_value"])
                return ~n.get("leaf_index", 0)
            if n["decision_type"] != "<=":
                log("범주형 분기 발견: 멈춘다", n["decision_type"])
                sys.exit(1)
            i = n["split_index"]
            tr["feat"][i], tr["thr"][i] = int(n["split_feature"]), float(n["threshold"])
            tr["dleft"][i], tr["miss"][i] = int(n["default_left"]), MISS[n["missing_type"]]
            tr["left"][i], tr["right"][i] = code(n["left_child"]), code(n["right_child"])
            return i

        code(ti["tree_structure"])
        trees.append(tr)

    def raw_np(X):
        """trees 배열만으로 로그오즈를 낸다(브라우저가 할 계산과 같은 규칙, 행 묶음용)."""
        X = np.asarray(X, dtype="float64")
        s = np.zeros(len(X))
        rows = np.arange(len(X))
        for tr in trees:
            if not tr["feat"]:
                s += tr["leaf"][0]
                continue
            F_, H, L, R = (np.array(tr[k]) for k in ("feat", "thr", "left", "right"))
            DL, M, LV = np.array(tr["dleft"], bool), np.array(tr["miss"]), np.array(tr["leaf"])
            j = np.zeros(len(X), int)
            while (j >= 0).any():
                a = j >= 0
                jj = j[a]
                v = X[rows[a], F_[jj]]
                m = M[jj]
                v = np.where(np.isnan(v) & (m != 2), 0.0, v)
                dflt = ((m == 1) & (np.abs(v) <= 1e-35)) | ((m == 2) & np.isnan(v))
                go_left = np.where(dflt, DL[jj], v <= H[jj])
                j[a] = np.where(go_left, L[jj], R[jj])
            s += LV[~j]
        return s

    def sig(z):
        return 1.0 / (1.0 + np.exp(-z))

    # 내보낸 배열 전체 점검: 시험 구간 전부 + 경계 합성 사례(분기 임계값 정확히·바로 위, 피처별 빈칸·0)
    Xte = T[features].astype("float64").to_numpy()
    full_err = float(np.max(np.abs(sig(raw_np(Xte)) - p)))
    Dm = T[T["date"] == PLAY_DATE].reset_index(drop=True)
    base_x = Dm[features].astype("float64").to_numpy()[0]
    syn = []
    for tr in trees[:30]:
        f0, h0 = tr["feat"][0], tr["thr"][0]
        for v in (h0, np.nextafter(h0, np.inf)):
            x = base_x.copy(); x[f0] = v; syn.append(x)
    for k in range(len(features)):
        for v in (np.nan, 0.0):
            x = base_x.copy(); x[k] = v; syn.append(x)
    syn = np.array(syn)
    p_syn = model.predict_proba(pd.DataFrame(syn, columns=features))[:, 1]
    syn_err = float(np.max(np.abs(sig(raw_np(syn)) - p_syn)))
    log(f"배열 순회 대조: 시험 구간 {len(Xte)}건 최대 오차 {full_err:.3e}, 경계 합성 {len(syn)}건 최대 오차 {syn_err:.3e}")
    if not (full_err <= 1e-9 and syn_err <= 1e-9):
        log("대조 불일치: 아무것도 출력하지 않고 멈춘다")
        sys.exit(1)

    # 대조값 50건: 10-07 에서 규칙으로(눈으로 고르지 않음). 우선순위 순으로 겹치면 건너뛴다
    Dm["absd"] = (Dm["p"] - t).abs()
    nanm = Dm["molten_capacity"].isna()

    def spaced(idx, k):  # row_no 순서에서 고르게 k개
        idx = list(idx)
        return [idx[int(round(i * (len(idx) - 1) / max(k - 1, 1)))] for i in range(min(k, len(idx)))]

    picks, tags = [], {}
    for tag, cand in (("near_threshold", list(Dm.sort_values(["absd", "row_no"]).index[:15])),
                      ("molten_capacity_null", spaced(Dm.index[nanm], 15)),
                      ("alarm", spaced(Dm.index[Dm["alarm"]], 15)),
                      ("spread", spaced(Dm.index, 50))):
        for i in cand:
            if len(picks) < 50 and i not in tags:
                picks.append(i); tags[i] = tag
    assert len(picks) == 50
    sc = Dm.loc[sorted(picks)]
    sc_x = sc[features].astype("float64").to_numpy()
    cases = [{"row_no": int(r["row_no"]), "tag": tags[i],
              "x": [None if math.isnan(v) else float(v) for v in sc_x[k]],
              "p": float(r["p"]), "alarm": bool(r["alarm"])} for k, (i, r) in enumerate(sc.iterrows())]
    tag_n = {g: sum(c["tag"] == g for c in cases) for g in ("near_threshold", "molten_capacity_null", "alarm", "spread")}
    n_null = sum(any(v is None for v in c["x"]) for c in cases)
    log("대조값 구성", tag_n, "빈칸 포함", n_null, "경보", sum(c["alarm"] for c in cases))

    mout = {
        "meta": {
            "mock": False, "model_name": MODEL_NAME, "model_version": str(mv.version), "run_id": mv.run_id,
            "features": features, "threshold": t, "objective": dm["objective"], "n_trees": len(trees),
            "num_leaves": sorted({len(tr["leaf"]) for tr in trees}),
            "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
            "combine": "로그오즈 = 모든 나무의 잎 값 합(나무 순서대로 더함). 확률 = 1 / (1 + exp(-로그오즈)). 초기값은 첫 나무 잎 값에 들어 있다",
            "node_rule": "분기 j 에서 v = x[feat[j]]. v 가 빈칸(null/NaN)이고 miss[j] != 2 이면 v = 0. "
                         "(miss[j] == 1 이고 |v| <= 1e-35) 또는 (miss[j] == 2 이고 v 가 빈칸)이면 dleft[j] == 1 일 때 왼쪽, 아니면 오른쪽. "
                         "그 밖에는 v <= thr[j] 이면 왼쪽. 64비트 실수로 비교(float32 맞춤 없음)",
            "child_rule": "left/right 가 0 이상이면 다음 분기 번호, 음수 c 이면 잎 번호 ~c(= -c-1). 시작은 분기 0. feat 가 빈 나무는 leaf[0] 하나",
            "miss_codes": {"0": "None", "1": "Zero", "2": "NaN"},
            "split_kinds": "내보낼 때 decision_type 이 전부 '<=' 인지 검사함(범주형이면 멈춤)",
            "full_check": {"test_rows": int(len(Xte)), "test_max_abs_err": full_err,
                           "synthetic_rows": int(len(syn)), "synthetic_max_abs_err": syn_err,
                           "synthetic_rule": "10-07 첫 샷을 바탕으로 앞 30개 나무 뿌리 분기 피처를 임계값 정확히·바로 위 실수로 바꾼 60건 + 피처 15개를 하나씩 빈칸·0 으로 바꾼 30건"},
            "selfcheck_rule": "2021-10-07 575샷에서 우선순위대로 겹치지 않게 50건: 임계값과 확률 차이가 작은 순 15, molten_capacity 빈칸 샷 row_no 고르게 15, 경보 샷 고르게 15, 나머지는 하루 전체 고르게. 잘 맞은 샷을 고른 것이 아님",
            "selfcheck_tolerance": 1e-9,
            "selfcheck_counts": tag_n,
        },
        "trees": trees,
        "selfcheck": cases,
    }
    sys.stdout.write(json.dumps(mout, ensure_ascii=False, allow_nan=False))
    log("done model")
    sys.exit(0)

# 여기부터는 검사 1~6을 모두 통과한 뒤에만 온다
import shap
from ingest.db import connect
from training.data import PROCESS

RAW2FEAT = {"facility_cycletime": "facility_cycle_time", "production_cycletime": "production_cycle_time"}
raw_cols = ["production_count", *[k for k, v in RAW2FEAT.items()],
            *[c for c in PROCESS if c not in RAW2FEAT.values()]]
with connect() as conn, conn.cursor() as cur:
    cur.execute("select count(*), count(*) filter (where passorfail = 1), count(passorfail) from raw.shot_readings")
    n_load, n_def, n_lab = cur.fetchone()
    cur.execute("select count(*) from raw.quarantine where source = 'batch'")
    n_quar = cur.fetchone()[0]  # 받은 파일 중 적재 검사에 걸린 행(실측: row_no 925, 라벨 빈 행 1개)
    n_raw = n_load + n_quar
    cur.execute(f"select row_no, clock_time, {', '.join(raw_cols)} from raw.shot_readings order by row_no")
    raw = pd.DataFrame(cur.fetchall(), columns=[c.name for c in cur.description]).rename(columns=RAW2FEAT)
assert raw["row_no"].is_unique
counts = {"raw_rows": int(n_raw), "raw_defects": int(n_def), "raw_labeled_rows": int(n_lab),
          "raw_loaded_rows": int(n_load), "raw_quarantined_rows": int(n_quar)}
log("counts", counts, "루트 README 데이터 절 기대 73612/3277/73611:",
    [counts[k] for k in ("raw_rows", "raw_defects", "raw_labeled_rows")] == [73612, 3277, 73611])
val_cols = [c for c in raw.columns if c not in ("row_no", "clock_time")]
raw[val_cols] = raw[val_cols].astype("float64")

# 10-07 하루: 원래 값 + SHAP(api/main.py:109-112 와 같은 불량 쪽 고르기)
D = T[T["date"] == PLAY_DATE].reset_index(drop=True)
Rd = D[["row_no"]].merge(raw, on="row_no", how="left", validate="1:1")
assert len(Rd) == 575 and Rd["clock_time"].notna().all()
Xd = D[features].astype("float64")
ex = shap.TreeExplainer(model)
sv = ex.shap_values(Xd)
sv = sv[1] if isinstance(sv, list) else sv
sv = sv[:, :, 1] if sv.ndim == 3 else sv
base = ex.expected_value
base = float(np.ravel(base)[-1])
add_err = float(np.max(np.abs(base + sv.sum(1) - model.booster_.predict(Xd, raw_score=True))))
log("shap 가법성 최대 오차(로그오즈)", add_err)
assert add_err < 1e-6

# 정규화·슬라이더: 학습 구간(시험 앞 전체)만 쓴다
tr_rows = df.loc[sp["train"], "row_no"]
Rtr = raw[raw["row_no"].isin(tr_rows)]
assert len(Rtr) == int(sp["train"].sum())
norm = {c: {"lo": float(Rtr[c].quantile(0.05)), "hi": float(Rtr[c].quantile(0.95))} for c in val_cols}
F = df.loc[sp["train"], features]
sliders = {c: {"min": float(F[c].quantile(0.01)), "max": float(F[c].quantile(0.99))}
           for c in features if c != "molten_capacity_missing"}


def nn(a):
    return [None if pd.isna(v) else float(v) for v in a]


dates = sorted(T["date"].unique())
dd = D.assign(alarm=D["p"] >= t)
day_prec, day_rec = float(dd["alarm"][dd["is_defect"] == 1].sum() / dd["alarm"].sum()), float(dd["alarm"][dd["is_defect"] == 1].mean())
all_prec, all_rec = float(y[p >= t].mean()), float((p >= t)[y == 1].mean())
out = {
    "meta": {
        "mock": False, "model_name": MODEL_NAME, "model_version": str(mv.version), "run_id": mv.run_id,
        "threshold": t, "by_ratio": {k: float(v) for k, v in thr["by_ratio"].items()}, "cost_ratio": thr.get("cost_ratio"),
        "features": features, "play_date": PLAY_DATE,
        "exported_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "counts": counts, "checks": checks,
        "source": "twin/export/export_twin.py, pipeline 컨테이너. MLflow 별칭 Production 모델, mart.fct_shot_features(training.data.load), raw.shot_readings",
        "split_note": f"training.data.split(): 시험 구간 = 마지막 14개 날짜({sp['bounds']['test_start_date']}~), 학습 구간 = 그 앞 전체 {sp['bounds']['train_rows']}행. train.py 가 시험 구간을 채점한 경로와 같다",
        "prob_note": "shots.p = model.predict_proba 의 불량 확률, 반올림하지 않음. 경보 = p >= threshold(training/threshold.py 와 같은 >=)",
        "shap_note": f"day.shap = shap.TreeExplainer 값(로그오즈 단위), features 순서. shap_base + 15개 합 = 그 샷의 로그오즈(시그모이드를 씌우면 p). 최대 오차 {add_err:.2e}. 한 샷의 기여도이며 전역 중요도가 아니다",
        "day_values_note": "day.values = raw.shot_readings 원래 값(row_no 로 붙임). 빈칸은 null, 0 으로 바꾸지 않음. 키는 피처 이름(facility_cycle_time, production_cycle_time), 피처가 아닌 top_temp3·bottom_temp3 는 원자료 이름. mold_temperature 의 0 은 미기록일 수 있음(docs/problem_definition.md 7.4). day.time = raw.clock_time",
        "norm_note": "norm = 학습 구간 raw 값의 5%·95% 분위수(lo, hi), 빈칸 제외. 색은 (x-lo)/(hi-lo) 를 0~1로 자른 값으로 쓴다는 전제",
        "slider_note": "sliders = 학습 구간 모델 입력(mart)의 1%·99% 분위수, 빈칸 제외. molten_capacity_missing(0/1)은 뺌. 한 변수만 바꾼 결과는 모델 반응이지 공정 반응이 아니다",
        "counts_note": "raw_rows = 받은 파일 행 수 = raw.shot_readings 적재 행(raw_loaded_rows) + raw.quarantine 의 batch 행(raw_quarantined_rows, 라벨 빈 행). raw_defects = passorfail=1 수, raw_labeled_rows = passorfail 이 빈칸 아닌 행 수(모두 적재 행 기준). 화면 비율 = raw_defects / raw_labeled_rows",
        "play_date_rule": "2021-10-07 은 화면을 만들기 전에 정해 둔 날이다. 가장 잘 맞은 날을 고른 것이 아니다",
        "play_date_vs_all": {"day": {"shots": int(len(D)), "defect_rate": float(D["is_defect"].mean()), "precision": day_prec, "recall": day_rec},
                             "all_test": {"shots": int(len(T)), "defect_rate": float(y.mean()), "precision": all_prec, "recall": all_rec}},
    },
    "dates": dates,
    "shots": {"row_no": T["row_no"].astype(int).tolist(), "d": [dates.index(x) for x in T["date"]],
              "p": [float(v) for v in p], "y": y.astype(int).tolist()},
    "day": {"row_no": D["row_no"].astype(int).tolist(), "time": Rd["clock_time"].tolist(),
            "values": {c: nn(Rd[c]) for c in val_cols},
            "shap": [[float(v) for v in r] for r in sv], "shap_base": base},
    "norm": norm, "sliders": sliders,
}

# 여기부터 저장소 CSV 셋, day.x, k6 샷과 검사 b1~b3. 위 필드와 검사 1~6에 더한 것이다
RM = "/app/reports/model/"


def rows(df_):  # CSV 행 그대로, 빈 칸은 null
    return [{k: (None if pd.isna(v) else v.item() if hasattr(v, "item") else v) for k, v in r.items()}
            for r in df_.to_dict("records")]


si = pd.read_csv(RM + "shap_importance.csv")
assert (si["feature"] == si["variable"]).all()  # variable 열은 feature 와 같아 뺀다
svq = pd.read_csv(RM + "shap_vs_sql.csv")
for c in ("shap_rank", "sql_rank"):
    svq[c] = svq[c].astype("Int64")
out["shap_importance"] = rows(si[["feature", "mean_abs_shap"]])
out["shap_vs_sql"] = rows(svq)
out["cost_curve"] = rows(cc[["cost_ratio", "threshold", "test_tn", "test_fp", "test_fn", "test_tp"]]
                         .rename(columns=lambda c: c.replace("test_", "")))
out["day"]["x"] = [nn(r) for r in Xd.to_numpy()]

# k6: play_date 적중(p >= t, y = 1) 중 p 최대, 같으면 row_no 작은 쪽
hit = D[(D["p"] >= t) & (D["is_defect"] == 1)].sort_values(["p", "row_no"], ascending=[False, True])
k6 = int(hit["row_no"].iloc[0])
out["meta"]["k6_row_no"] = k6
out["meta"]["k6_note"] = (f"k6_row_no = {PLAY_DATE} 적중 경보(p >= threshold 이고 y = 1, {len(hit)}건) 중 p 가 가장 큰 샷, 같으면 row_no 가 작은 쪽. "
                          "K6 첫 샷. 설명이 잘 나온 샷을 고른 것이 아님")
out["meta"]["x_note"] = ("day.x = 그날 575샷의 모델 입력(mart.fct_shot_features, training.data.load), features 순서, NaN 은 null. "
                         "day.values(raw 원래 값)와 다를 수 있다. 브라우저 모델에는 day.x 를 넣는다")
out["meta"]["importance_note"] = ("shap_importance = reports/model/shap_importance.csv(시험 구간 평균 |SHAP|, 큰 순) 그대로, 전역 순위. "
                                  "day.shap(한 샷의 기여도)과 다르다. shap_vs_sql = reports/model/shap_vs_sql.csv 그대로(빈 칸 null). "
                                  "cost_curve = reports/model/cost_curve.csv 의 cost_ratio·threshold(6자리)·test_tn·fp·fn·tp. 샷을 셀 때는 meta.by_ratio 를 쓴다")

# 검사 b1~b3: 하나라도 틀리면 출력하지 않는다
checks_b = []


def check_b(i, name, got, expected, ok):
    checks_b.append({"id": i, "name": name, "pass": bool(ok), "got": got, "expected": expected})
    log(f"check {i} {'PASS' if ok else 'FAIL'} {name}: got={got} expected={expected}")
    if not ok:
        log("검사 실패: 아무것도 출력하지 않고 멈춘다")
        sys.exit(1)


s0 = out["shots"]["row_no"].index(out["day"]["row_no"][0])
p_day = np.array(out["shots"]["p"][s0:s0 + len(out["day"]["row_no"])])
X_back = pd.DataFrame(np.array([[np.nan if v is None else v for v in r] for r in out["day"]["x"]], dtype="float64"), columns=features)
err_b1 = float(np.max(np.abs(model.predict_proba(X_back)[:, 1] - p_day)))
check_b("b1", "day.x 로 predict_proba 다시 낸 값 = shots.p 그날 575건(최대 오차)", err_b1, 0.0,
        err_b1 == 0.0 and out["shots"]["row_no"][s0:s0 + len(p_day)] == out["day"]["row_no"])
got_b2 = {"n": [len(out["shap_importance"]), len(out["shap_vs_sql"]), len(out["cost_curve"])],
          "cost_curve_eq_check3": {str(r["cost_ratio"]): {k: r[k] for k in ("tn", "fp", "fn", "tp")} for r in out["cost_curve"]} == checks[2]["got"]}
check_b("b2", "shap_importance 15·shap_vs_sql 15·cost_curve 5행, cost_curve tn·fp·fn·tp = 검사 3", got_b2,
        {"n": [15, 15, 5], "cost_curve_eq_check3": True}, got_b2 == {"n": [15, 15, 5], "cost_curve_eq_check3": True})
best = None  # 내보낸 배열만으로 다시 찾기
for rn, pp, yy in zip(out["shots"]["row_no"][s0:s0 + len(p_day)], p_day, out["shots"]["y"][s0:s0 + len(p_day)]):
    if pp >= t and yy == 1 and (best is None or pp > best[1]):
        best = (rn, pp)
check_b("b3", "k6_row_no = 규칙으로 다시 찾은 샷이고 day.row_no 안", {"k6_row_no": k6, "p": float(best[1])},
        {"k6_row_no": best[0]}, k6 == best[0] and k6 in out["day"]["row_no"])
out["meta"]["checks_b"] = checks_b
sys.stdout.write(json.dumps(out, ensure_ascii=False, allow_nan=False))
log("done")
