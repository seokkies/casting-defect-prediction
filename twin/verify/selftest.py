"""verify.py 자체 시험. 맞는 판·틀린 판 작은 HTML 을 dist/ 에 만들고 verify.py 를 돌려 견준다.

맞는 판은 화면이 쓸 길(meta.counts, shots 전체, 있으면 meta.k6_row_no·shap_vs_sql)로 숫자를 만든다.
verify.py 는 원본 CSV·cost_curve.csv·규칙으로 따로 세므로, 맞는 판이 다 PASS 면 두 길이 같다는 뜻도 된다.
틀린 판은 검사마다 한 군데씩 틀린다. 정해 둔 검사(bad_fails)만 FAIL 해야 한다.
월드 함수 이름과 부품은 design/월드함수.md 에서, 문구는 src/text.js 에서 읽는다(verify.py 와 같은 함수).
K7·K8 판은 누르면 숫자가 바뀐다. --public 은 임시 폴더 세 벌(맞는 것·틀린 것·반올림 확률만 틀린 것)로 verify.public 을 직접 부른다.

py -3.13 verify/selftest.py   → 마지막 줄 RESULT n/n
"""
import contextlib
import io
import json
import math
import re
import subprocess
import sys
import tempfile
from pathlib import Path

import verify as V

VERIFY = Path(__file__).with_name("verify.py")
OUT = V.ROOT / "dist"
PREFIX = "selftest_"  # 판 이름. dist/twin.html 을 덮지 않게 접두를 붙인다.
K3_CARDS = ["sleeve_temperature", "top_temp1", "bottom_temp2", "injection_pressure", "bottom_temp1",
            "molten_capacity"]  # K3 카드 6장


def jv(v):
    return "null" if v is None else json.dumps(v)


def fixture(data, bad):
    meta, s, day = data["meta"], data["shots"], data["day"]
    thr, feats, vals = meta["threshold"], meta["features"], day["values"]
    notes = {k: v[0] for k, v in V.note_texts().items()}
    calls, props, parts = V.contract_world()

    def kind(i):
        return V.outcome(s["p"][i], s["y"][i], thr)

    def tally(idx):
        t = {"hit": 0, "miss": 0, "false": 0, "ok": 0}
        for i in idx:
            t[kind(i)] += 1
        return t

    dno = data["dates"].index(meta["play_date"])
    di = [i for i in range(len(s["p"])) if s["d"][i] == dno]
    dt, at = tally(di), tally(range(len(s["p"])))
    first = {}
    for i in di:
        first.setdefault(kind(i), s["row_no"][i])
    c = meta["counts"]
    n = {"k0-rows": f"{c['raw_rows']:,}", "k0-defects": f"{c['raw_defects']:,}",
         "k0-rate": f"{c['raw_defects'] / c['raw_labeled_rows'] * 100:.2f}%", "k0-test": f"{len(s['p']):,}건"}
    # K5 혼동행렬: 하루 네 칸·경보 수, 비율은 하루와 14일(화면처럼 shots 전체로. verify 는 cost_curve.csv)
    n.update({"k5-day-alarms": dt["hit"] + dt["false"], "k5-day-hits": dt["hit"], "k5-day-misses": dt["miss"],
              "k5-day-false": dt["false"], "k5-day-ok": dt["ok"]})
    rv = {}
    for pre, t in (("day", dt), ("all", at)):
        d, a = t["hit"] + t["miss"], t["hit"] + t["false"]
        rv[f"k5-{pre}-recall"] = t["hit"] / d if d else None
        rv[f"k5-{pre}-precision"] = t["hit"] / a if a else None
    rv_text = {k: "—" if v is None else f"{v * 100:.1f}%" for k, v in rv.items()}
    marks = [kind(i) for i in di]
    stops = {k: r for k, r in first.items() if k != "ok"}
    scene_notes = {k: list(v) for k, v in V.SCENE_NOTES.items()}
    gaps = sum(v is None for v in vals["molten_capacity"])
    if gaps:
        scene_notes["K3"].append(11)

    # K2: 용탕량이 빈 샷이 있으면 그 샷(빈칸 표시를 같이 시험한다)
    cols = [f for f in feats if f in vals]
    i2 = next((i for i, v in enumerate(vals["molten_capacity"]) if v is None), 0)
    k2 = {col: vals[col][i2] for col in cols}
    stage = "6"
    # K6: 내보낸 값이 있으면 그것, 없으면 그날 적중 중 p 최대(같으면 row_no 작은 쪽)
    hits = [(s["p"][i], -s["row_no"][i]) for i in di if kind(i) == "hit"]
    k6 = meta.get("k6_row_no") or -max(hits)[1]
    bars = dict(zip(feats, day["shap"][day["row_no"].index(k6)]))
    table = data.get("shap_vs_sql") or V.read_csv(V.REPO / "reports" / "model" / "shap_vs_sql.csv")
    ranks = [[r["variable"], r["shap_rank"], r["sql_rank"]] for r in table]
    k3 = {col: vals[col][-1] for col in K3_CARDS}
    k3_gaps, k3_row, k6_row = gaps, day["row_no"][-1], k6
    w_calls, w_parts = list(calls), list(parts)
    anchors = {p: [40 + 30 * j, 100 + 10 * j] for j, p in enumerate(parts)}
    k6_note9 = notes["9"]
    # K7: 화면처럼 meta.by_ratio 임계값으로 shots 를 센다(verify 는 cost_curve.csv 로 따로 본다).
    # 눈금마다 [data-n, 보이는 글, data-v] 목록(누르면 그대로 채운다)과 그래프 점 [놓침, 오경보]
    def k7_cells(t):
        tp = fp = fn = 0
        for p, y in zip(s["p"], s["y"]):
            tp += t is not None and p >= t and y == 1
            fp += t is not None and p >= t and y != 1
            fn += (t is None or p < t) and y == 1
        return tp, fp, fn, len(s["p"]) - tp - fp - fn

    def k7_row(tp, fp, fn, tn):
        rec, pre = (tp / (tp + fn) if tp + fn else None), (tp / (tp + fp) if tp + fp else None)
        return [[k, f"{v:,}", None] for k, v in (("k7-alarms", tp + fp), ("k7-hits", tp), ("k7-misses", fn),
                                                ("k7-false", fp), ("k7-ok", tn))] \
            + [[k, "—" if v is None else f"{v * 100:.1f}%", v] for k, v in (("k7-recall", rec), ("k7-precision", pre))]
    k7c = {r: k7_cells(t) for r, t in meta["by_ratio"].items()}
    k7c["top"] = k7_cells(None)
    k7 = {r: k7_row(*c) for r, c in k7c.items()}
    k7_pts = {r: [c[2], c[1]] for r, c in k7c.items()}
    k7_def = sum(s["y"])
    k7_rate, k7_rate_text = k7_def / len(s["p"]), f"{k7_def / len(s['p']) * 100:.1f}%"
    # 단추 임계값 글: 넷째 자리부터, 그 값으로 세어도 경보가 같은 첫 자릿수(화면 k7.js 와 같은 규칙)
    def k7_digits(t):
        return next((d for d in (4, 5) if all((p >= round(t, d)) == (p >= t) for p in s["p"])), 6)
    k7_thr = {r: f"임계값 {t:.{k7_digits(t)}f}" for r, t in meta["by_ratio"].items()}
    k7_thr["top"] = "경보 없음"
    k7_tally, k7_pass, k7_shots, k7_unit = len(meta["by_ratio"]), len(meta["by_ratio"]), len(s["p"]), ""
    # K8: 자체검사 수, 슬라이더 넷(SHAP 중요도 위 넷), 처음 확률 = 시작 샷(평범한 정상 샷)의 p
    model = V.data_dir() / "twin_model.json"
    k8_n = len(json.loads(model.read_text(encoding="utf-8"))["selfcheck"]) if model.exists() else 0
    imp = data.get("shap_importance") or V.read_csv(V.REPO / "reports" / "model" / "shap_importance.csv")
    k8_feats = [r["feature"] for r in imp][:4]
    k8 = {"p0": s["p"][s["row_no"].index(V.expected_k8_row(data))], "live": True, "off": 0}
    k8_pass = k8_n
    # 온도 색: 화면처럼 정렬한 값의 선형 보간 p1·p99(verify 는 statistics.quantiles)
    def q(col, f):
        xs = sorted(v for v in vals[col] if v is not None)
        x = f * (len(xs) - 1)
        j = int(x)
        return xs[j] + (xs[j + 1] - xs[j]) * (x - j) if j + 1 < len(xs) else xs[j]

    def heat_at(i):
        return {p: V.heat_v(vals[c][i], q(c, 0.01), q(c, 0.99)) for p, c in V.HEAT_PARTS.items()}
    warm = min(10, len(day["row_no"])) - 1
    k8_x = day["x"][day["row_no"].index(V.expected_k8_row(data))]

    def k8_heat(day_range):
        out = {}
        for p, c in V.HEAT_PARTS.items():
            if c in k8_feats:
                v = k8_x[feats.index(c)]
                lim = data["sliders"][c]
                lo, hi = ((q(c, 0.01), q(c, 0.99)) if day_range
                          else (math.floor(min(lim["min"], v)), math.ceil(max(lim["max"], v))))
                out[p] = V.heat_v(v, lo, hi)
        return out
    heat = {"K0": heat_at(warm), "K2": heat_at(warm), "K3": heat_at(-1), "K5": heat_at(-1),
            "K6": heat_at(day["row_no"].index(k6)), "K8": k8_heat(False)}

    if bad:  # 검사마다 한 군데씩. 아래 bad_fails 와 짝이다.
        n["k0-rate"] = f"{c['raw_defects'] / c['raw_labeled_rows'] * 100:.0f}%"  # 소수 뭉갬
        n["k5-day-hits"] = dt["hit"] + 1
        n["k5-day-ok"] = dt["ok"] + 1
        rv["k5-day-recall"] += 1e-6  # 보이는 글은 그대로, data-v 만 어긋남
        rv_text["k5-day-precision"] = f"{rv['k5-day-precision'] * 100:.0f}%"  # data-v 는 맞고 글만 뭉갬
        rv["k5-all-precision"] = None  # 기대값이 있는데 "—"
        rv_text["k5-all-precision"] = "—"
        marks.remove("miss")
        stops["hit"] = s["row_no"][di[0]] - 1
        scene_notes["K6"].remove(1)
        k6_note9 = "원인이 아니라 모델이 기댄 값"  # 표식은 두고 짧은 판(note.9.short)만
        stage = "5"
        off = next(col for col in cols if k2[col] is not None)
        k2[off] += 1e-6
        del k2[next(col for col in reversed(cols) if col != off and k2[col] is not None)]
        k3_row = day["row_no"][-2]
        k3["sleeve_temperature"] = (k3["sleeve_temperature"] or 0) + 1
        k3_gaps = gaps + 1
        if gaps:
            scene_notes["K3"].remove(11)
        k6_row = next(r for r in day["row_no"] if r != k6)
        bars[feats[0]] += 1e-6
        ranks[0][1], ranks[1][1] = ranks[1][1], ranks[0][1]
        w_calls = [f for f in calls if f not in ("reset", "anchor")][1:] + ["reset", "anchor", "debug"]
        w_parts = [p for p in parts if p != parts[1]]
        anchors[parts[5]] = anchors[parts[4]]  # 두 부품이 한 점
        anchors[parts[-1]] = [-5, -5]  # 화면 밖
        anchors[parts[-2]] = None  # NaN
        k7_pass -= 1
        k7["20"][1][1] = f"{k7c['20'][0] + 1:,}"  # 적중 +1
        k7_shots += 1
        k7_unit = "<i>1℃</i>"
        k7_def += 1
        k7_rate_text = f"{k7_rate * 100:.0f}%"  # data-v 는 맞고 글만 뭉갬
        k7_pts["50"][0] += 1  # 그래프 점 하나의 놓침
        k7["1"][4][1] = f"{k7c['1'][3] + 1:,}"  # 정상 통과 +1
        k7["5"][5][2] += 1e-6  # 재현율 data-v 만 어긋남
        k7["top"][6][1:] = ["0.0%", 0]  # 경보 0 인데 정밀도를 0 으로
        k7_thr["1"] = f"임계값 {meta['by_ratio']['1']:.3f}"  # 셋째 자리로 뭉갬
        k8_pass -= 1
        k8_feats[3] = imp[4]["feature"]
        k8.update(live=False, off=1e-6)  # 키를 눌러도 확률이 그대로, 되돌리면 조금 어긋남
        heat["K0"] = heat_at(0)  # 첫 샷으로 칠함(열째 샷이 아님)
        heat["K8"] = k8_heat(True)  # 슬라이더 범위가 아니라 그날 범위
        heat["K7"] = {"sleeve": 0.5}  # 앞 장면 범례가 남음

    def note_html(sid):
        return "".join(f'<p data-note="{i}">{k6_note9 if sid == "K6" and i == 9 else notes[str(i)]}</p>'
                       for i in scene_notes[sid])

    def ns(prefix):
        return "".join(f'<b data-n="{k}">{v}</b>' for k, v in n.items() if k.startswith(prefix))

    def val(v, label):
        # 빈칸은 "기록 없음". 틀린 판은 0 으로 그린다.
        return f"{label} " + ("0" if bad else "기록 없음") if v is None else f"{label} {v:.2f}"

    body = {
        "K0": ns("k0") + ('<b data-n="k0-test">1</b>' if bad else ""),
        "K1": "",
        "K2": f'<b data-n="k2-row">{day["row_no"][i2]:,}</b><b data-stage="{stage}">배출</b>'
              + "".join(f'<span data-col="{col}" data-v="{jv(v)}">{val(v, col)}</span>' for col, v in k2.items()),
        "K3": f'<b data-n="k3-row">{k3_row:,}</b>'
              + "".join(f'<div data-card="{col}" data-v="{jv(v)}"'
                        + (f' data-gaps="{k3_gaps}"' if col == "molten_capacity" else "")
                        + f">{'기록 없음' if v is None else f'{v:.2f}'}</div>" for col, v in k3.items()),
        "K5": ns("k5") + "".join(f'<b data-n="{k}" data-v="{jv(v)}">{rv_text[k]}</b>' for k, v in rv.items())
              + "".join(f'<i data-mark="{m}"></i>' for m in marks)
              + "".join(f'<i data-stop="{k}" data-row="{r}"></i>' for k, r in stops.items()),
        "K6": f'<b data-n="k6-row">{k6_row:,}</b>'
              + "".join(f'<i data-bar="{f}" data-v="{jv(v)}">{v:.3f}</i>' for f, v in bars.items())
              + "".join(f'<div data-rank="{v}" data-shap-rank="{a or ""}" data-sql-rank="{b or ""}"></div>'
                        for v, a, b in ranks),
        "K7": f'<b data-n="tally-pass">{k7_pass}</b><b data-n="tally-total">{k7_tally}</b>'
              f'<b data-n="k7-shots">{k7_shots:,}</b><b data-n="k7-defects">{k7_def:,}</b>'
              f'<b data-n="k7-rate" data-v="{jv(k7_rate)}">{k7_rate_text}</b>' + k7_unit
              + "".join(f'<button data-tick="{r}">{k7_thr[r]}</button>' for r in k7)
              + "".join(f'<i data-pt="{r}" data-miss="{m}" data-false="{f}"></i>' for r, (m, f) in k7_pts.items())
              + "".join(f'<b data-n="{row[0]}"></b>' for row in k7["top"]),
        "K8": f'<b data-n="selfcheck-pass">{k8_pass}</b><b data-n="selfcheck-total">{k8_n}</b>'
              + "".join(f'<input type="range" data-slider="{f}" min="{lo}" max="{hi}" step="{(hi - lo) / 100}"'
                        f' value="{lo + 50 * (hi - lo) / 100}">'
                        for f in k8_feats for lo, hi in [(data["sliders"][f]["min"], data["sliders"][f]["max"])])
              + f'<b data-n="k8-p" data-v="{jv(k8["p0"])}">{k8["p0"] * 100:.1f}</b><button data-reset>reset</button>',
    }
    body = {sid: h + note_html(sid) + "".join(f'<span hidden data-heat-part="{p}" data-v="{jv(v)}"></span>'
                                              for p, v in heat.get(sid, {}).items()) for sid, h in body.items()}
    # 장면 탭. 틀린 판: 탭 하나 더(K4), 둘째 탭이 셋째 장면으로, aria-current·포커스 따라가기 없음, 숫자 키가 id 끝자리
    nav = ("const S = Object.keys(B); const N = document.createElement('nav'); N.setAttribute('aria-label', '장면');"
           "const T = S.map((s, j) => { const b = document.createElement('button'); b.dataset.scene = s;"
           " b.textContent = (j + 1) + ' ' + s; b.onclick = () => pick(" + ("j === 1 ? 2 : j" if bad else "j")
           + "); return b; }); N.append(...T);"
           + (" const x = document.createElement('button'); x.dataset.scene = 'K4'; N.append(x);" if bad else "")
           + " document.body.append(N);"
           "const pick = (j) => { if (!S[j]) return; const had = N.contains(document.activeElement); __twin.scene = S[j];"
           + ("" if bad else " T.forEach((b, k) => k === j ? b.setAttribute('aria-current', 'step')"
              " : b.removeAttribute('aria-current')); if (had) T[j].focus();")
           + " };"
           "addEventListener('keydown', (e) => { if (/^[1-9]$/.test(e.key)) pick("
           + ("S.indexOf('K' + e.key)" if bad else "Number(e.key) - 1") + "); });")
    return ("<!doctype html><html><head><meta charset='utf-8'></head><body><div id='ui'></div><script>"
            f"const B = {json.dumps(body, ensure_ascii=False)};"
            "const q = (new URLSearchParams(location.search).get('scene') || 'K0').toUpperCase();"
            "const id = B[q] ? q : 'K0';"
            "document.getElementById('ui').innerHTML = B[id];"
            f"const X = {json.dumps({'k7': k7, 'k8': k8})};"
            "if (id === 'K7') for (const b of document.querySelectorAll('[data-tick]')) b.onclick = () => {"
            " for (const [n, text, v] of X.k7[b.dataset.tick]) { const e = document.querySelector(`[data-n=\"${n}\"]`);"
            " e.textContent = text; if (v !== null || n.endsWith('recall') || n.endsWith('precision'))"
            " e.dataset.v = v === null ? 'null' : String(v); } };"
            "if (id === 'K8') { const S = [...document.querySelectorAll('input[data-slider]')];"
            " const v0 = S.map((e) => e.value); const P = document.querySelector('[data-n=\"k8-p\"]');"
            " const show = (p) => { P.dataset.v = String(p); P.textContent = (p * 100).toFixed(1); };"
            " for (const e of S) e.oninput = () => { if (X.k8.live) show(X.k8.p0 + 0.001 * S.reduce("
            "(a, x, j) => a + (x.value - v0[j]) / (x.max - x.min), 0)); };"
            " document.querySelector('[data-reset]').onclick = () => {"
            " S.forEach((x, j) => { x.value = v0[j]; }); show(X.k8.p0 + X.k8.off); }; }"
            "const rm = matchMedia('(prefers-reduced-motion: reduce)').matches;"
            # 틀린 판은 reduced-motion 을 무시한다
            f"const freeze = new URLSearchParams(location.search).get('freeze') === '1' || {'false' if bad else 'rm'};"
            f"const A = {json.dumps(anchors)};"
            f"const w = {{ parts: {json.dumps(w_parts)} }};"
            f"for (const f of {json.dumps(w_calls)}) w[f] = () => {{}};"
            f"for (const k of {json.dumps(props)}) if (!(k in w)) w[k] = null;"
            "w.anchor = (p) => A[p] ? { x: A[p][0], y: A[p][1], visible: true } : { x: NaN, y: 0, visible: true };"
            f"window.__twin = {{ ready: false, scene: id, scenes: Object.keys(B), mock: {jv(meta.get('mock') is True)},"
            f" freeze, errors: [], world: 'stub', {V.WORLD_HANDLE}: w }};"
            + nav +
            # 끝 상태: freeze 면 바로, 아니면 연출 시간 뒤(틀린 판은 reduced-motion 시험에서 FAIL 이 나야 한다)
            f"setTimeout(() => {{ __twin.ready = true; }}, freeze ? 0 : {60000 if bad else 0});"
            "</script></body></html>"), gaps


def bad_fails(gaps):
    return sorted(
        ["world_fns", "world_parts", "world_anchor_valid", "world_anchor_on_screen", "world_anchor_distinct",
         "k0-rate", "k0-test", "K6_note1", "K6_note9", "k5-day-hits", "K5_marks_miss", "K5_stop_hit",
         "k5-day-ok", "k5-day-recall", "k5-day-precision", "k5-all-precision",
         "K2_stage", "K2_cols", "K2_cols_values", "K2_cols_null_not_zero",
         "k3-row", "K3_cards_values", "K3_gaps", "k6-row", "K6_bars_values", "K6_ranks",
         "tally-pass", "K7_20_hits", "k7-shots", "K7_no_units", "k7-defects", "k7-rate", "K7_points",
         "K7_1_ok", "K7_5_recall", "K7_top_precision", "K7_tick_thr",
         "selfcheck-pass", "K8_sliders", "K8_key_p", "K8_reset_p",
         "tabs", "tabs_click", "tabs_current", "tabs_keys", "tabs_focus", "K0_heat", "K8_heat", "K7_heat"]
        + (["K3_note11"] if gaps else [])
        + [f"{sid}_reduced_motion" for sid in V.SCENE_NOTES])


def run(*args):
    p = subprocess.run([sys.executable, str(VERIFY), *map(str, args)], capture_output=True,
                       encoding="utf-8", errors="replace")
    return p.returncode, re.findall(r"^FAIL (\S+)", p.stdout, re.M), (p.stdout.strip().splitlines() or [""])[-1]


PUBLIC_FAILS = ["public_tracked_dirs", "public_no_probs", "public_licenses", "public_readme", "public_html_notices"]


def public_case(root, bad, short=False):
    """임시 폴더 하나를 공개 저장소처럼 꾸미고 verify.public 의 FAIL 이름을 돌려준다. 틀린 것은 검사마다 한 군데.
    short 는 나머지는 맞고 a.js 에 샷 하나만 가리키는 소수 5자리 확률만 둔다(public_no_probs 만 FAIL)."""
    data = V.twin_data()
    (root / "LICENSES").mkdir()
    lic = ["three.js-MIT.txt", "Pretendard-OFL.txt"] + ([] if bad else ["esbuild-MIT.txt"])
    for n in lic:
        (root / "LICENSES" / n).write_text("license", encoding="utf-8")
    (root / "README.md").write_text("중소벤처기업부 www.kamp-ai.kr three.js" + ("" if bad else " Pretendard"),
                                    encoding="utf-8")
    # 확률 값은 실행 중에 이어 붙여 만든다(이 파일 자체가 검사에 걸리지 않게)
    one = min(k for k, c in V.short_probs(data).items() if c == 1 and len(k.split(".")[1]) == 5)
    val = V.prob_needles(data)[0] + "7" if bad else one if short else "0"
    (root / "a.js").write_text("const p = " + val + "; const bias = -0.0005;", encoding="utf-8")
    page = root / "page.html"
    page.write_text("<!-- Copyright © 2010-2026 three.js authors -->"
                    + ("" if bad else "<!-- SIL Open Font License -->"), encoding="utf-8")
    tracked = ["README.md", "a.js"] + [f"LICENSES/{n}" for n in lic] + (["data/twin_data.json"] if bad else [])
    old, V.results, buf = V.results, [], io.StringIO()
    with contextlib.redirect_stdout(buf):
        V.public(root, tracked, page, data)
    V.results = old
    return re.findall(r"^FAIL (\S+)", buf.getvalue(), re.M)


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    pages = {}
    gaps = 0
    for name, d, bad in (("good", None, False), ("bad", None, True), ("mock", "mock", False)):
        V.data_choice = d
        pages[name] = OUT / f"{PREFIX}{name}.html"
        page, g = fixture(V.twin_data(), bad)
        gaps = g if name == "bad" else gaps
        pages[name].write_text(page, encoding="utf-8")
    V.data_choice = None

    code, fails, last = run("--all", "--html", pages["good"])
    V.check("good_all", f"exit={code} fails={fails} {last}", "exit=0 fails=[]", ok=code == 0 and not fails)

    code, fails, last = run("--all", "--html", pages["bad"])
    want = bad_fails(gaps)
    for name in want:
        V.check(f"bad_{name}", "FAIL" if name in fails else "PASS", "FAIL")
    V.check("bad_unexpected", sorted(set(fails) - set(want)), [])
    V.check("bad_exit", code, 1)

    # --data: 목업으로 만든 판은 목업 기대값으로 맞고, 진짜 기대값으로는 틀린다.
    k = ("--scene", "K2", "--scene", "K3", "--scene", "K6", "--html", pages["mock"])
    code, fails, last = run("--data", "mock", *k)
    # K6 순위표는 --data 와 상관없이 저장소 CSV 와 견준다(K0·K5 의 CSV 숫자와 같다). 목업에 자기 표가 있으면 그것만 FAIL.
    V.check("data_mock_pass", f"fails={fails} {last}", "fails ⊆ ['K6_ranks']", ok=set(fails) <= {"K6_ranks"})
    code, fails, last = run("--data", "data", *k)
    V.check("data_data_fails", "k3-row" in fails and code == 1, True)

    with tempfile.TemporaryDirectory() as tmp:
        code, fails, last = run("--scene", "K2", "--html", pages["good"], "--shots", tmp)
        V.check("shots_saved", [p.name for p in Path(tmp).glob("*.png")], ["K2.png"])

    for bad in (False, True):
        with tempfile.TemporaryDirectory() as tmp:
            fails = public_case(Path(tmp), bad)
        V.check(f"public_{'bad' if bad else 'good'}", sorted(fails), PUBLIC_FAILS if bad else [],
                ok=sorted(fails) == (sorted(PUBLIC_FAILS) if bad else []))
    with tempfile.TemporaryDirectory() as tmp:
        fails = public_case(Path(tmp), False, short=True)
    V.check("public_short_prob", sorted(fails), ["public_no_probs"])

    print(f"RESULT {sum(V.results)}/{len(V.results)}")
    sys.exit(0 if all(V.results) else 1)


if __name__ == "__main__":
    main()
