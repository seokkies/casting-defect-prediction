"""dist/twin.html 헤드리스 검증.

py -3.13 verify/verify.py --smoke | --world | --scene K0 [--scene K5 ...] | --reduced-motion | --all
--html <파일> 을 주면 dist/twin.html 대신 그 파일을 연다(검사기 자체 시험은 verify/selftest.py).
--shots <폴더> 면 여는 장면마다 <폴더>/<장면>.png 를 저장한다. --data mock|data 로 기대값을 읽을 폴더를 정한다.
--public 은 브라우저 없이 공개 범위(추적 파일·라이선스·README·HTML 주석)만 본다. --all 에 들지 않는다.
검사마다 PASS/FAIL 한 줄, 마지막 줄 RESULT 통과/전체. 실패가 있으면 종료 코드 1.
"""
import argparse
import json
import math
import re
import statistics
import subprocess
import sys
from collections import Counter
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
CONTRACT = ROOT / "design" / "월드함수.md"
LOCAL = ("file:", "data:", "blob:", "about:")
WORLD_HANDLE = "worldApi"  # main.js 가 월드 객체를 거는 __twin 키(월드함수.md)

results = []
html = ROOT / "dist" / "twin.html"
data_choice = None  # --data. None 이면 빌드와 같은 규칙


def check(name, got, expected, ok=None):
    ok = got == expected if ok is None else ok
    results.append(ok)
    print(f"PASS {name} {got}" if ok else f"FAIL {name} got={got} expected={expected}")


def data_dir():
    # 빌드와 같은 규칙(data/READY 유무)으로 고른다. 화면이 내놓는 값을 믿지 않는다.
    if data_choice:
        return ROOT / data_choice
    return ROOT / ("data" if (ROOT / "data" / "READY").exists() else "mock")


def twin_data():
    return json.loads((data_dir() / "twin_data.json").read_text(encoding="utf-8"))


def expected_mock():
    return twin_data()["meta"].get("mock") is True


def wait_ready(page, timeout=15000):
    try:
        page.wait_for_function("window.__twin && window.__twin.ready", timeout=timeout)
    except Exception:
        pass  # 뒤따르는 검사가 FAIL 로 남긴다


def open_scene(page, sid, freeze=True, timeout=15000):
    page.goto(f"{html.as_uri()}?scene={sid}" + ("&freeze=1" if freeze else ""))
    wait_ready(page, timeout)


def save_shot(page, shots, sid):
    if shots:  # 저장만 한다. 눈으로 보는 것은 따로 한다.
        shots.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(shots / f"{sid}.png"))


NAV = 'nav[aria-label="장면"]'
NAV_JS = """() => [__twin.scene, [...document.querySelectorAll('nav[aria-label="장면"] [aria-current="step"]')]
  .map((b) => b.dataset.scene), document.activeElement?.dataset?.scene ?? null]"""


def tabs(page, scenes):
    """장면 탭: 탭 순서 = __twin.scenes, 누르면 그 장면, aria-current 는 지금 장면 하나,
    숫자 1~N 은 탭 순서이고 0 은 그대로, 포커스가 탭 줄에 있으면 새 지금 탭으로 따라간다."""
    open_scene(page, scenes[0])
    order = page.evaluate(f"[...document.querySelectorAll('{NAV} button[data-scene]')].map((b) => b.dataset.scene)")
    check("tabs", order, scenes)
    clicked, current = [], []
    for sid in scenes:
        try:  # 헤드리스 K7 처럼 무거운 장면에서는 누르기 한 번이 몇 초 걸린다(k7_press 와 같은 제한)
            page.click(f'{NAV} button[data-scene="{sid}"]', timeout=30000)
        except Exception:
            pass  # 없거나 못 누르면 아래 비교가 FAIL 로 남긴다
        wait_ready(page)
        now, cur, _ = page.evaluate(NAV_JS)
        clicked.append(now)
        current.append(cur == [now])
    check("tabs_click", clicked, scenes)
    check("tabs_current", current, [True] * len(scenes))
    keyed, focused = [], []
    for k in [str(j) for j in range(1, len(scenes) + 1)] + ["0"]:
        page.keyboard.press(k)  # 포커스는 방금 누른 탭 위
        wait_ready(page)
        now, _, foc = page.evaluate(NAV_JS)
        keyed.append(now)
        focused.append(foc == now)
    check("tabs_keys", keyed, scenes + scenes[-1:])
    check("tabs_focus", focused, [True] * len(focused))


def smoke(browser, shots=None):
    url = html.as_uri()
    external, console_errors = [], []
    page = browser.new_page(bypass_csp=True)
    page.on("request", lambda r: r.url.startswith(LOCAL) or external.append(r.url))
    page.on("console", lambda m: m.type == "error" and console_errors.append(m.text))
    page.on("pageerror", lambda e: console_errors.append(str(e)))

    page.goto(url)
    wait_ready(page)
    scenes = page.evaluate("window.__twin ? __twin.scenes : []")
    check("scene_count", len(scenes) > 0, True)
    mock = expected_mock()
    check("mock_flag", page.evaluate("window.__twin ? __twin.mock : null"), mock)
    check("mock_badge", page.locator("[data-mock-badge]").count(), 1 if mock else 0)

    for sid in scenes:
        open_scene(page, sid)
        check(f"{sid}_ready", page.evaluate("window.__twin ? [__twin.scene, __twin.ready] : null"), [sid, True])
        check(f"{sid}_errors", page.evaluate("window.__twin ? __twin.errors.length : -1"), 0)
        save_shot(page, shots, sid)

    if scenes:
        tabs(page, scenes)
    page.close()
    check("console_errors", len(console_errors), 0)
    for e in console_errors[:5]:
        print("  ", e.splitlines()[0][:200])
    check("external_requests", len(external), 0)
    for u in external[:5]:
        print("  ", u[:200])


def contract_world():
    """design/월드함수.md 표의 함수·속성 이름과 부품 ID. 이름을 스크립트에 박지 않고 그 파일에서 읽는다."""
    text = CONTRACT.read_text(encoding="utf-8")
    sec = re.search(r"^## 월드 함수.*?(?=^## |\Z)", text, re.S | re.M).group(0)
    rows = re.findall(r"^\|\s*`([A-Za-z_]\w*)(\()?", sec, re.M)
    # 만드는 함수는 월드 객체의 함수가 아니라 main.js 가 'twin-world' 에서 가져오는 이름이다.
    main = (ROOT / "src" / "main.js").read_text(encoding="utf-8")
    factory = re.search(r"import\s*\{\s*(\w+)\s*\}\s*from\s*'twin-world'", main).group(1)
    calls = sorted(n for n, p in rows if p and n != factory)
    props = sorted(n for n, p in rows if not p)
    line = next(l for l in sec.splitlines() if l.startswith("부품 ID"))
    parts = re.findall(r"`(\w+)`", line.split("완성판")[0])
    return calls, props, parts


WORLD_JS = """async ([handle, parts]) => {
  const w = window.__twin && window.__twin[handle];
  if (!w) return null;
  w.reset();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const keys = new Set();
  for (let o = w; o && o !== Object.prototype; o = Object.getPrototypeOf(o))
    for (const k of Object.getOwnPropertyNames(o)) if (k !== 'constructor' && !k.startsWith('_')) keys.add(k);
  const anchors = {};
  for (const p of parts) { try { anchors[p] = w.anchor(p); } catch (e) { anchors[p] = String(e); } }
  return {
    fns: [...keys].filter((k) => typeof w[k] === 'function').sort(),
    keys: [...keys].sort(),
    parts: Array.isArray(w.parts) ? [...w.parts] : null,
    anchors, vw: innerWidth, vh: innerHeight,
  };
}"""


def world(browser):
    try:
        calls, props, parts = contract_world()
    except Exception as e:  # 월드함수.md 표 모양이 바뀌면 여기서 멈춘다
        check("world_contract_parse", repr(e)[:120], "ok", ok=False)
        return
    check("world_contract_parse", f"{len(calls)} fns {len(props)} props {len(parts)} parts",
          "ok", ok=bool(calls and parts))
    page = browser.new_page(bypass_csp=True)
    page.goto(html.as_uri())
    wait_ready(page)
    kind = page.evaluate("window.__twin ? __twin.world : null")
    check("world_kind", kind, "real|stub", ok=kind in ("real", "stub"))
    got = page.evaluate(WORLD_JS, [WORLD_HANDLE, parts])
    page.close()
    check(f"world_handle __twin.{WORLD_HANDLE}", got is not None, True)
    if got is None:
        return
    check("world_fns", got["fns"], calls)
    check("world_props", [p for p in props if p not in got["keys"]], [])
    have = got["parts"] or []
    check("world_parts", [p for p in parts if p not in have], [])

    def valid(a):
        return (isinstance(a, dict) and isinstance(a.get("visible"), bool)
                and all(isinstance(a.get(k), (int, float)) and math.isfinite(a[k]) for k in ("x", "y")))
    anchors = got["anchors"]
    bad = [p for p in parts if not valid(anchors.get(p))]
    check("world_anchor_valid", len(parts) - len(bad), len(parts))
    for p in bad[:5]:
        print("  ", p, str(anchors.get(p))[:120])
    ok = {p: anchors[p] for p in parts if p not in bad}
    vis = [a for a in ok.values() if a["visible"]]
    off = [a for a in vis if not (0 <= a["x"] <= got["vw"] and 0 <= a["y"] <= got["vh"])]
    check("world_anchor_visible", len(vis), ">0", ok=len(vis) > 0)
    check("world_anchor_on_screen", len(off), 0)
    # 부품마다 다른 자리여야 한다. 같은 픽셀에 겹친 부품은 앵커를 따로 투영하지 않는 것이다.
    at = {}
    for p, a in ok.items():
        at.setdefault((round(a["x"]), round(a["y"])), []).append(p)
    check("world_anchor_distinct", [ps for ps in at.values() if len(ps) > 1], [])


REPO = ROOT.parent  # 저장소 루트(원본 CSV, reports/, tableau/)
# 장면마다 DOM 에 있어야 하는 고정 문구 번호(design/문구.md 1절 표의 "어디에" 칸. 9번 SHAP 카드는 K5 에 있다).
# 2·3·4·5·6·7·10·13번은 화면에서 뺐다.
# K3 의 11번은 용탕량 빈칸이 있을 때만 본다(scene 의 K3 갈래).
SCENE_NOTES = {"K0": [1], "K1": [1], "K2": [1], "K3": [1], "K5": [1, 8, 9],
               "K6": [1, 9], "K7": [1, 12], "K8": [1, 14]}

DOM_JS = """() => {
  const all = (sel) => [...document.querySelectorAll(sel)];
  const notes = {};
  for (const e of all('[data-note]')) (notes[e.dataset.note] ??= []).push(e.textContent);
  const marks = {};
  for (const e of all('[data-mark]')) marks[e.dataset.mark] = (marks[e.dataset.mark] || 0) + 1;
  const keyed = (attr) => all(`[data-${attr}]`).map((e) => [e.getAttribute(`data-${attr}`),
    e.dataset.v ?? null, e.textContent, e.dataset.gaps ?? null]);
  return {
    n: all('[data-n]').map((e) => [e.dataset.n, e.textContent, e.dataset.v ?? null]),
    marks, notes,
    stops: all('[data-stop]').map((e) => [e.dataset.stop, e.dataset.row ?? null]),
    stages: all('[data-stage]').map((e) => e.dataset.stage),
    col: keyed('col'), card: keyed('card'), bar: keyed('bar'),
    ranks: all('[data-rank]').map((e) => [e.dataset.rank, e.dataset.shapRank ?? null, e.dataset.sqlRank ?? null]),
    ticks: all('[data-tick]').map((e) => e.dataset.tick),
    tickText: all('[data-tick]').map((e) => [e.dataset.tick, e.textContent]),
    pts: all('[data-pt]').map((e) => [e.dataset.pt, e.dataset.miss ?? null, e.dataset.false ?? null]),
    heat: all('[data-heat-part]').map((e) => [e.dataset.heatPart, e.dataset.v ?? null]),
    text: document.body.innerText,
  };
}"""


# 누른 뒤 두 프레임 기다리고 data-n 과 K8 상태를 읽는다.
AFTER_JS = """async () => {
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const n = {}, nv = {};
  for (const e of document.querySelectorAll('[data-n]')) {
    (n[e.dataset.n] ??= []).push(e.textContent);
    (nv[e.dataset.n] ??= []).push([e.textContent, e.dataset.v ?? null]);
  }
  const p = document.querySelector('[data-n="k8-p"]');
  return {
    n, nv, p: p ? p.dataset.v ?? null : null,
    sliders: [...document.querySelectorAll('input[type=range][data-slider]')].map((e) => [e.dataset.slider, e.value]),
  };
}"""

# 문구 15: 온도·압력·시간 단위 글자. 영문 단위는 ASCII 앞뒤로만 끊는다(한글 조사가 붙어도 잡히게).
UNITS = re.compile(r"℃|°|(?<![A-Za-z])(?:MPa|kPa|bar|kgf|psi|sec)(?![A-Za-z])")


def read_csv(path):
    import csv
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def expected_k0():
    # 화면은 meta.counts 를 읽으니 기대값은 받은 원본 CSV 와 날짜별 CSV 에서 따로 센다.
    labels = [r["PassOrFail"] for r in read_csv(REPO / "data" / "raw" / "Investment_Casting.csv")]
    labeled = [x for x in labels if x != ""]
    defects = labeled.count("1")
    daily = read_csv(REPO / "tableau" / "extracts" / "pred_vs_actual_daily.csv")
    return {"k0-rows": len(labels), "k0-defects": defects, "k0-rate": defects / len(labeled) * 100,
            "k0-test": sum(int(r["shots"]) for r in daily)}


def outcome(p, y, thr):
    return ("hit" if y == 1 else "false") if p >= thr else ("miss" if y == 1 else "ok")


def ratio(a, b):
    return a / b if b else None


def expected_k5():
    """하루 숫자·비율·표시·멈춘 샷은 twin_data.json shots 에서, 14일 비율은 cost_curve.csv 의 선택 행(is_base_ratio)에서.
    혼동행렬 네 칸 + 경보 수는 개수, 재현율·정밀도는 반올림 안 한 비율(분모 0 이면 None)."""
    data = twin_data()
    meta, s = data["meta"], data["shots"]
    day = data["dates"].index(meta["play_date"])
    kinds, first = {"hit": 0, "miss": 0, "false": 0, "ok": 0}, {}
    for i in range(len(s["row_no"])):  # shots 는 row_no 오름차순
        if s["d"][i] != day:
            continue
        k = outcome(s["p"][i], s["y"][i], meta["threshold"])
        kinds[k] += 1
        first.setdefault(k, s["row_no"][i])
    base = [r for r in read_csv(REPO / "reports" / "model" / "cost_curve.csv") if r["is_base_ratio"] == "True"]
    if len(base) != 1:
        raise ValueError(f"cost_curve.csv 선택 행(is_base_ratio)이 {len(base)}개")
    tp, fp, fn = (int(base[0][k]) for k in ("test_tp", "test_fp", "test_fn"))
    n = {"k5-day-alarms": kinds["hit"] + kinds["false"], "k5-day-hits": kinds["hit"],
         "k5-day-misses": kinds["miss"], "k5-day-false": kinds["false"], "k5-day-ok": kinds["ok"]}
    r = {"k5-day-recall": ratio(kinds["hit"], kinds["hit"] + kinds["miss"]),
         "k5-day-precision": ratio(kinds["hit"], kinds["hit"] + kinds["false"]),
         "k5-all-recall": ratio(tp, tp + fn), "k5-all-precision": ratio(tp, tp + fp)}
    return n, r, kinds, {k: first.get(k) for k in ("hit", "false", "miss")}


def expected_k6_row(data):
    """meta.k6_row_no 를 믿지 않고 규칙으로 shots 에서 다시 찾는다: 그날 적중 중 p 최대, 같으면 row_no 작은 쪽."""
    meta, s = data["meta"], data["shots"]
    day = data["dates"].index(meta["play_date"])
    hits = [(-s["p"][i], s["row_no"][i]) for i in range(len(s["p"]))
            if s["d"][i] == day and s["y"][i] == 1 and s["p"][i] >= meta["threshold"]]
    return min(hits)[1] if hits else None


def expected_k8_row(data):
    """K8 시작 샷을 화면 코드와 따로 다시 찾는다: 그날 양품이고 p < threshold 인 샷 가운데
    shap_importance 위 네 열의 day.x 값이 그 샷들의 중앙값에 가장 가까운 샷. 거리 = |값 - 중앙값| / (norm hi - lo) 합,
    같으면 row_no 작은 쪽."""
    meta, s, day = data["meta"], data["shots"], data["day"]
    cols = [r["feature"] for r in data.get("shap_importance", []) if r["feature"] in meta["features"]][:4]
    js = [meta["features"].index(c) for c in cols]
    at = {r: k for k, r in enumerate(s["row_no"])}
    cand = []
    for i, r in enumerate(day["row_no"]):
        k = at.get(r)
        xs = [day["x"][i][j] for j in js]
        if k is not None and s["y"][k] == 0 and s["p"][k] < meta["threshold"] and None not in xs:
            cand.append((r, xs))
    if not cand or len(cols) < 4:
        return None
    mid = [statistics.median(xs[c] for _, xs in cand) for c in range(len(cols))]
    span = [data["norm"][c]["hi"] - data["norm"][c]["lo"] for c in cols]
    return min((sum(abs(v - m) / w for v, m, w in zip(xs, mid, span)), r) for r, xs in cand)[1]


def expected_k7():
    """K7. 눈금별 기대값은 cost_curve.csv 다섯 행(tp·fp·fn·tn), top 은 경보 0·놓침 = 불량 합.
    개수 다섯(경보·적중·놓침·오경보·정상 통과)과 비율 둘(분모 0 이면 None). 샷·불량 수는 날짜별 CSV 합."""
    rows = read_csv(REPO / "reports" / "model" / "cost_curve.csv")
    daily = read_csv(REPO / "tableau" / "extracts" / "pred_vs_actual_daily.csv")
    shots = sum(int(r["shots"]) for r in daily)
    defects = sum(int(r["defects"]) for r in daily)
    cells = {r["cost_ratio"]: tuple(int(r[k]) for k in ("test_tp", "test_fp", "test_fn", "test_tn")) for r in rows}
    cells["top"] = (0, 0, defects, shots - defects)
    ticks = {}
    for key, (tp, fp, fn, tn) in cells.items():
        ticks[key] = ({"k7-alarms": tp + fp, "k7-hits": tp, "k7-misses": fn, "k7-false": fp, "k7-ok": tn},
                      {"k7-recall": ratio(tp, tp + fn), "k7-precision": ratio(tp, tp + fp)})
    return ticks, {"k7-shots": shots, "k7-defects": defects}, ratio(defects, shots), len(rows)


def same_p(v, exp):
    try:
        return v is not None and exp is not None and abs(float(v) - exp) <= 1e-9
    except ValueError:
        return False


def k7_press(page, got_n, got_nv, dom):
    ticks, counts, rate, rows = expected_k7()
    for name, exp in counts.items():
        check_n(name, got_n.get(name, []), exp)
    check_ratio("k7-rate", got_nv.get("k7-rate", []), rate)
    check_n("tally-pass", got_n.get("tally-pass", []), rows)
    check_n("tally-total", got_n.get("tally-total", []), rows)
    check("K7_ticks", sorted(dom["ticks"]), sorted(ticks))
    # 그래프 점 여섯: 그린 놓침·오경보 수(data-pt)가 원본 표와 같은지
    got_pts = {k: [m, f] for k, m, f in dom["pts"]}
    want_pts = {k: [str(c["k7-misses"]), str(c["k7-false"])] for k, (c, _) in ticks.items()}
    check("K7_points", got_pts, want_pts, ok=got_pts == want_pts and len(dom["pts"]) == len(want_pts))
    # 단추의 임계값 글: 넷째 자리 이상이고, 보이는 값으로 shots 를 세어도 경보 수가 원본 표와 같아야 한다
    ps = twin_data()["shots"]["p"]
    bad_thr = []
    for key, text in dom["tickText"]:
        if key == "top" or key not in ticks:
            continue
        m = re.search(r"임계값\s*(\d\.(\d+))", text)
        if not m or len(m.group(2)) < 4 or sum(p >= float(m.group(1)) for p in ps) != ticks[key][0]["k7-alarms"]:
            bad_thr.append(f"{key}:{m.group(1) if m else text[:20]}")
    check("K7_tick_thr", bad_thr, [], ok=not bad_thr and len(dom["tickText"]) == len(ticks))
    for v, (exp, exp_r) in ticks.items():
        try:
            page.click(f'[data-tick="{v}"]', timeout=30000)
            after = page.evaluate(AFTER_JS)
        except Exception:
            after = {"n": {}, "nv": {}}  # 없거나 못 누르면 아래가 elements=0 으로 FAIL
        for name, want in exp.items():
            check_n(f"K7_{v}_{name.split('-')[1]}", after["n"].get(name, []), want)
        for name, want in exp_r.items():
            check_ratio(f"K7_{v}_{name.split('-')[1]}", after["nv"].get(name, []), want)


def k8_press(page, got_n, data):
    model = data_dir() / "twin_model.json"
    total = len(json.loads(model.read_text(encoding="utf-8"))["selfcheck"]) if model.exists() else None
    check_n("selfcheck-pass", got_n.get("selfcheck-pass", []), total)
    check_n("selfcheck-total", got_n.get("selfcheck-total", []), total)
    top4 = [r["feature"] for r in read_csv(REPO / "reports" / "model" / "shap_importance.csv")][:4]
    start = page.evaluate(AFTER_JS)
    check("K8_sliders", sorted(n for n, _ in start["sliders"]), sorted(top4))
    row = expected_k8_row(data)
    s = data["shots"]
    p0 = s["p"][s["row_no"].index(row)] if row in s["row_no"] else None
    check("K8_p_start", start["p"], p0, ok=same_p(start["p"], p0))
    if not start["sliders"]:
        check("K8_key_value", None, "changed", ok=False)
        check("K8_key_p", None, "changed", ok=False)
    else:
        page.focus(f'input[type=range][data-slider="{start["sliders"][0][0]}"]')
        page.keyboard.press("ArrowRight")
        now = page.evaluate(AFTER_JS)
        check("K8_key_value", now["sliders"][0][1], f"!= {start['sliders'][0][1]}",
              ok=now["sliders"][0][1] != start["sliders"][0][1])
        # 트리 모델은 계단이라 한 칸으로 확률이 안 바뀔 수 있다. 값이 끝에 닿을 때까지 더 누른다.
        for _ in range(200):
            if now["p"] != start["p"]:
                break
            last = now["sliders"][0][1]
            page.keyboard.press("ArrowRight")
            now = page.evaluate(AFTER_JS)
            if now["sliders"][0][1] == last:
                break
        check("K8_key_p", now["p"], f"!= {start['p']}", ok=now["p"] != start["p"])
    try:
        page.click("[data-reset]", timeout=3000)
        back = page.evaluate(AFTER_JS)
    except Exception:
        back = {"p": None, "sliders": []}
    check("K8_reset_p", back["p"], p0, ok=same_p(back["p"], p0))
    check("K8_reset_values", back["sliders"], start["sliders"])


def check_n(name, texts, exp):
    if len(texts) != 1:
        check(name, f"elements={len(texts)}", exp, ok=False)
        return
    m = re.search(r"-?\d[\d,]*(?:\.\d+)?", texts[0])
    if not m:
        check(name, texts[0][:40], exp, ok=False)
        return
    s = m.group(0).replace(",", "")
    if isinstance(exp, float):
        dec = len(s.split(".")[1]) if "." in s else 0
        # 비율은 소수 둘째 자리까지 보여야 한다(4% 로 뭉개면 FAIL).
        check(name, s, f"{exp:.{max(dec, 2)}f}", ok=dec >= 2 and float(s) == round(exp, dec))
    else:
        check(name, s, exp, ok="." not in s and int(s) == exp)


def pct_text(v):
    """비율의 보이는 글(ui/matrix.js pct 와 같은 규칙): 소수 한 자리 퍼센트 = round(v × 1000) / 10, .5 는 올림."""
    return f"{math.floor(v * 1000 + 0.5) / 10:.1f}%"


def check_ratio(name, items, exp):
    """비율 표식. items = [(보이는 글, data-v)], 같은 이름은 화면에 하나.
    data-v(0~1, 반올림 안 함)를 기대값과 1e-9 안에서 견주고, 보이는 글은 그 data-v 의 pct_text 하나만 있어야 한다.
    기대값이 None(분모 0)이면 data-v 는 "null" 이고 보이는 글에 숫자가 없어야 한다("—")."""
    if len(items) != 1:
        check(name, f"elements={len(items)}", exp, ok=False)
        return
    text, v = items[0]
    if exp is None:
        check(name, f"v={v} text={text[:20]}", "v=null, no digit", ok=v == "null" and not re.search(r"\d", text))
        return
    try:
        got = float(v)
    except (TypeError, ValueError):
        check(name, f"v={v}", exp, ok=False)
        return
    shown = re.findall(r"\d+(?:\.\d+)?%", text.replace(" ", ""))
    ok = abs(got - exp) <= 1e-9 and shown == [pct_text(got)]
    check(name, f"v={v} text={shown}", f"v={exp!r} text=['{pct_text(exp)}']", ok=ok)


# 온도 색: 부품 → 온도 열. 국자(mold_temperature)와 온도 아닌 열은 칠하지 않는다.
HEAT_PARTS = {"sleeve": "sleeve_temperature", "die_top": "top_temp1", "die_bottom": "bottom_temp2",
              "cooling": "cooling_water_temp"}
WARM_SHOTS = 10  # K0·K2 는 그날 열째 샷까지 색이 오르고 그 샷에 멈춘다


def heat_v(x, lo, hi):
    return None if x is None or lo is None or not hi > lo else min(1.0, max(0.0, (x - lo) / (hi - lo)))


def expected_heat(sid, data):
    """장면 끝 상태의 부품 색 {부품: v}. 범위는 그날 day.values 의 p1·p99(선형 보간, 화면과 다른 길로 statistics 로 센다).
    K8 은 슬라이더 범위(sliders min~max 를 시작 값까지 넓혀 정수로 편 것)에서 시작 샷 day.x 값, 칠하는 부품은 위 네 슬라이더의 온도 열만.
    K1·K7 은 칠하지 않는다(표식이 없어야 한다)."""
    day = data["day"]
    n = len(day["row_no"])
    if sid in ("K1", "K7") or not n:
        return {}
    if sid == "K8":
        meta = data["meta"]
        top4 = [r["feature"] for r in read_csv(REPO / "reports" / "model" / "shap_importance.csv")][:4]
        row = expected_k8_row(data)
        if row not in day["row_no"]:
            return {}
        x = day["x"][day["row_no"].index(row)]
        out = {}
        for part, col in HEAT_PARTS.items():
            if col not in top4:
                continue
            v = x[meta["features"].index(col)]
            lim = (data.get("sliders") or {}).get(col) or {}
            out[part] = None if v is None else heat_v(v, math.floor(min(lim.get("min", v), v)),
                                                      math.ceil(max(lim.get("max", v), v)))
        return out
    i = {"K0": min(WARM_SHOTS, n) - 1, "K2": min(WARM_SHOTS, n) - 1, "K3": n - 1, "K5": n - 1}.get(sid)
    if sid == "K6":
        row = expected_k6_row(data)
        i = day["row_no"].index(row) if row in day["row_no"] else None
    if i is None:
        return {}
    out = {}
    for part, col in HEAT_PARTS.items():
        vals = [v for v in day["values"][col] if v is not None]
        q = statistics.quantiles(vals, n=100, method="inclusive") if len(vals) >= 2 else [None] * 99
        out[part] = heat_v(day["values"][col][i], q[0], q[98])
    return out


def check_heat(sid, items, expected):
    """data-heat-part 표식: 부품마다 하나, 부품 집합이 같고 data-v 가 1e-9 안(null 은 null 끼리)."""
    got = {}
    for part, v in items:
        got.setdefault(part, []).append(v)
    wrong = sorted(p for p in set(got) | set(expected) if p not in got or p not in expected or len(got[p]) != 1
                   or not ((got[p][0] == "null" and expected[p] is None)
                           or (expected[p] is not None and same_p(got[p][0], expected[p]))))
    check(f"{sid}_heat", wrong, [], ok=not wrong)
    for p in wrong[:4]:
        print("  ", p, got.get(p), expected.get(p))


def dom_row(got_n, name):
    """data-n 표식 하나에서 row_no 정수. 없거나 여럿이면 None."""
    texts = got_n.get(name, [])
    m = re.search(r"\d[\d,]*", texts[0]) if len(texts) == 1 else None
    return int(m.group(0).replace(",", "")) if m else None


# 보이는 글자 안에 홀로 선 0(0, 0.0, 0.00). 열 이름 안의 숫자(top_temp1)나 0.05 는 아니다.
ZERO = re.compile(r"(?<![\w.])-?0(?:\.0+)?(?![\w.])")


def check_v(prefix, items, expected):
    """data-v 를 기대값과 1e-9 안에서 견준다. 빈칸(data-v="null")은 보이는 글자가 0 이면 안 된다(문구 11)."""
    wrong, zero = [], []
    for key, v, text, _ in items:
        if key not in expected:
            continue
        exp = expected[key]
        try:
            got = None if v == "null" else float(v)
        except (TypeError, ValueError):
            wrong.append(key)
            continue
        if (got is None) != (exp is None) or (got is not None and not abs(got - exp) <= 1e-9):
            wrong.append(key)
        if got is None and ZERO.search(text):
            zero.append(key)
    check(f"{prefix}_values", sorted(wrong), [])
    check(f"{prefix}_null_not_zero", sorted(zero), [])


def rank_str(x):
    # CSV 는 "1"·"", 화면은 "1"·"1.0"·"" 일 수 있다. 정수 순위로 맞춰 견준다.
    x = (x or "").strip()
    try:
        f = float(x)
        return str(int(f)) if f.is_integer() else x
    except ValueError:
        return x


def note_texts():
    """src/text.js 의 'note.N' 전체 문구. 화면에 실제로 실리는 글은 text.js 에 있다.
    'note.N.short'·'.pin' 같은 나눠 쓰는 키는 읽지 않는다: 짧은 판만 띄운 화면이 통과하면 안 된다."""
    src = (ROOT / "src" / "text.js").read_text(encoding="utf-8")
    return {key: [val] for key, val in re.findall(r"'note\.(\d+)':\s*'((?:[^'\\]|\\.)*)'", src)}


def note_ok(page_text, variants):
    # " / " 로 나뉜 문구는 여러 자리에 놓이고 {자리표시}는 숫자로 바뀌므로 조각마다 본다.
    flat = " ".join(page_text.split())
    return any(all(" ".join(f.split()) in flat for f in re.split(r"\s/\s|\{[^}]*\}", v) if f.strip())
               for v in variants)


def scene(browser, sid, shots=None):
    page = browser.new_page(bypass_csp=True)
    open_scene(page, sid)
    check(f"{sid}_ready", page.evaluate("window.__twin ? [__twin.scene, __twin.ready] : null"), [sid, True])
    dom = page.evaluate(DOM_JS)
    save_shot(page, shots, sid)
    got_n, got_nv = {}, {}
    for name, text, v in dom["n"]:
        got_n.setdefault(name, []).append(text)
        got_nv.setdefault(name, []).append((text, v))
    check(f"{sid}_no_units", sorted(set(UNITS.findall(dom["text"] or ""))), [])
    # 누르기·키는 freeze 로 연 그 화면에서 한다.
    if sid == "K7":
        k7_press(page, got_n, got_nv, dom)
    elif sid == "K8":
        k8_press(page, got_n, twin_data())
    page.close()

    notes = list(SCENE_NOTES[sid])
    data = twin_data()
    check_heat(sid, dom["heat"], expected_heat(sid, data))
    if sid == "K3" and any(v is None for v in data["day"]["values"]["molten_capacity"]):
        notes.append(11)
    texts = note_texts()
    for no in notes:
        found = " ".join(dom["notes"].get(str(no), []))
        check(f"{sid}_note{no}", "found" if note_ok(found, texts.get(str(no), [])) else (found[:40] or None),
              "found", ok=bool(found) and note_ok(found, texts.get(str(no), [])))

    if sid == "K0":
        for name, exp in expected_k0().items():
            check_n(name, got_n.get(name, []), exp)
    elif sid == "K5":
        n, ratios, kinds, first = expected_k5()
        for name, exp in n.items():
            check_n(name, got_n.get(name, []), exp)
        for name, exp in ratios.items():
            check_ratio(name, got_nv.get(name, []), exp)
        for k in ("hit", "miss", "false"):
            check(f"K5_marks_{k}", dom["marks"].get(k, 0), kinds[k])
        # 'ok' 표시는 그릴 수도 안 그릴 수도 있다. 그렸다면 맞는 개수여야 한다.
        ok_marks = dom["marks"].get("ok", 0)
        check("K5_marks_ok", ok_marks, f"0|{kinds['ok']}", ok=ok_marks in (0, kinds["ok"]))
        for k, row in first.items():
            rows = [r for kind, r in dom["stops"] if kind == k]
            check(f"K5_stop_{k}", rows, [str(row)])
    elif sid == "K2":
        # 보여 줄 샷은 장면이 고른다. 그 샷이 그날 샷인지 보고 값은 day.values 의 그 줄과 견준다.
        day, feats = data["day"], data["meta"]["features"]
        row = dom_row(got_n, "k2-row")
        check("K2_row_in_day", row, "day.row_no", ok=row in day["row_no"])
        check("K2_stage", dom["stages"], ["6"])
        cols = sorted(f for f in feats if f in day["values"])
        check("K2_cols", sorted(k for k, *_ in dom["col"]), cols)
        if row in day["row_no"]:
            i = day["row_no"].index(row)
            check_v("K2_cols", dom["col"], {c: day["values"][c][i] for c in cols})
    elif sid == "K3":
        day = data["day"]
        check_n("k3-row", got_n.get("k3-row", []), day["row_no"][-1])
        names = [k for k, *_ in dom["card"]]
        check("K3_cards", sorted(names), "6 distinct day.values cols incl molten_capacity",
              ok=len(names) == 6 == len(set(names)) and set(names) <= set(day["values"])
              and "molten_capacity" in names)
        check_v("K3_cards", dom["card"], {c: day["values"][c][-1] for c in names if c in day["values"]})
        gaps = [g for k, _, _, g in dom["card"] if k == "molten_capacity"]
        check("K3_gaps", gaps, [str(sum(v is None for v in day["values"]["molten_capacity"]))])
    elif sid == "K6":
        day, feats = data["day"], data["meta"]["features"]
        row = expected_k6_row(data)
        check_n("k6-row", got_n.get("k6-row", []), row)
        check("K6_bars", sorted(k for k, *_ in dom["bar"]), sorted(feats))
        if row in day["row_no"]:
            shap = day["shap"][day["row_no"].index(row)]
            check_v("K6_bars", dom["bar"], dict(zip(feats, shap)))
        table = read_csv(REPO / "reports" / "model" / "shap_vs_sql.csv")
        want = Counter((r["variable"], rank_str(r["shap_rank"]), rank_str(r["sql_rank"])) for r in table)
        got = Counter((v, rank_str(a), rank_str(b)) for v, a, b in dom["ranks"])
        # 다른 행만 보인다(빠진 것은 기대 쪽, 틀리거나 더 있는 것은 화면 쪽).
        check("K6_ranks", sorted((got - want).elements()), sorted((want - got).elements()),
              ok=got == want and len(table) > 0)


def prob_needles(data, n=200):
    """shots.p 가운데 소수 10자리 이상인 값의 앞 10자리 n 개(고르게 뽑는다). 값은 출력하지 않는다."""
    c = []
    for p in data["shots"]["p"]:
        t = repr(p)
        if "e" not in t and "." in t and len(t.split(".")[1]) >= 10:
            c.append(t[:t.index(".") + 11])
    c = sorted(set(c))
    return c[::max(1, len(c) // n)][:n]


SHORT_RE = re.compile(rb"(?<![\d.])\d+\.(\d{4,6})(?!\d)")
SHORT_COMMON = 20  # 반올림 값이 이만큼 많은 샷에 같으면 샷 하나를 못 가리킨다(그림자 bias 0.0005 같은 상수)


def short_probs(data):
    """shots.p 를 소수 4·5·6자리로 반올림한 글자 → 같은 샷 수. 모델 수준 값(임계값, cost_curve 임계값)은 뺀다."""
    model = [data["meta"]["threshold"]] + [r["threshold"] for r in data.get("cost_curve") or []]
    skip = {f"{v:.{k}f}" for v in model if v is not None for k in (4, 5, 6)}
    out = Counter(f"{p:.{k}f}" for p in data["shots"]["p"] if p is not None for k in (4, 5, 6))
    return {s: c for s, c in out.items() if s not in skip and c < SHORT_COMMON}


def public(root, tracked, page, data):
    """공개 범위. 브라우저를 쓰지 않는다. 확률 값은 파일 이름과 건수만 보인다."""
    check("public_tracked_dirs", [f for f in tracked if f.split("/")[0] in ("data", "mock", "dist")], [])
    needles = prob_needles(data)
    pat = re.compile("|".join(re.escape(x) for x in needles).encode())
    short = short_probs(data)
    hits = {}
    for f in tracked:
        path = root / f
        if needles and path.is_file():
            body = path.read_bytes()
            k = len(pat.findall(body))
            # 규격이나 문구에 반올림해 적은 확률도 샷 하나를 가리킬 수 있다
            k += sum(m.group(0).decode() in short for m in SHORT_RE.finditer(body))
            if k:
                hits[f] = k
    check("public_no_probs", f"needles={len(needles)} hits={hits}", "needles=200 hits={}",
          ok=len(needles) == 200 and not hits)
    lic = [f for f in (root / "LICENSES").glob("*") if f.is_file() and f.stat().st_size]
    check("public_licenses", [n for n in ("three.js", "Pretendard", "esbuild")
                              if not any(f.name.startswith(n) for f in lic)], [])
    readme = root / "README.md"
    text = readme.read_text(encoding="utf-8") if readme.exists() else ""
    check("public_readme", [n for n in ("중소벤처기업부", "kamp-ai.kr", "three.js", "Pretendard") if n not in text], [])
    body = page.read_text(encoding="utf-8", errors="replace") if page.exists() else ""
    notes = "\n".join(re.findall(r"<!--(.*?)-->", body, re.S))
    check("public_html_notices", [n for n, ok in (("three.js copyright", re.search(r"Copyright.{0,40}three\.js authors", notes)),
                                                  ("OFL", "SIL Open Font License" in notes)) if not ok], [])


def reduced_motion(browser):
    """prefers-reduced-motion 만 켜고 freeze 인자 없이 열어도 장면이 바로 끝 상태(ready)인지."""
    ctx = browser.new_context(reduced_motion="reduce", bypass_csp=True)
    page = ctx.new_page()
    page.goto(html.as_uri())
    wait_ready(page)
    scenes = page.evaluate("window.__twin ? __twin.scenes : []")
    check("reduced_motion_scenes", len(scenes) > 0, True)
    for sid in scenes:
        open_scene(page, sid, freeze=False, timeout=5000)  # 연출을 끝까지 돌면 이 안에 못 온다
        check(f"{sid}_reduced_motion", page.evaluate(
            "window.__twin ? [__twin.scene, __twin.ready, __twin.freeze] : null"), [sid, True, True])
    ctx.close()


def main():
    global html, data_choice
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--smoke", action="store_true", help="장면을 차례로 열어 오류·외부 요청·목업 배지, 장면 탭·숫자 키를 본다")
    ap.add_argument("--world", action="store_true", help="월드 함수 이름(design/월드함수.md)과 부품 앵커")
    ap.add_argument("--scene", action="append", choices=sorted(SCENE_NOTES), default=[],
                    help="data-n·data-mark·data-stop·data-note·data-v 를 기대값과 비교(여러 번 줄 수 있다)")
    ap.add_argument("--html", type=Path, help="dist/twin.html 대신 열 파일")
    ap.add_argument("--reduced-motion", action="store_true", help="그 설정만 켜고 열어도 장면이 끝 상태인지")
    ap.add_argument("--all", action="store_true", help="위 전부 + (--html 이 없으면) verify/shots/<장면>.png 저장")
    ap.add_argument("--shots", type=Path, help="여는 장면마다 <폴더>/<장면>.png 저장")
    ap.add_argument("--data", choices=["mock", "data"], help="기대값을 읽을 폴더(기본: data/READY 가 있으면 data)")
    ap.add_argument("--public", action="store_true", help="브라우저 없이 공개 범위 검사(--all 에 들지 않는다)")
    args = ap.parse_args()
    if args.all:
        args.smoke = args.world = args.reduced_motion = True
        args.scene = sorted(SCENE_NOTES)
    browse = args.smoke or args.world or args.scene or args.reduced_motion
    if not (browse or args.public):
        ap.error("--smoke, --world, --scene, --reduced-motion, --all, --public 중 하나 이상")
    data_choice = args.data
    if args.html:
        html = args.html.resolve()
    # 시험용 --html 의 화면으로 진짜 스크린샷을 덮지 않는다
    shots = args.shots or (ROOT / "verify" / "shots" if args.all and not args.html else None)
    if args.public:
        tracked = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, capture_output=True, check=True,
                                 encoding="utf-8").stdout.split("\0")
        public(ROOT, [f for f in tracked if f], html, twin_data())
    if browse and not html.exists():
        check("dist_exists", False, True)
    elif browse:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True)
            try:
                if args.smoke:
                    smoke(browser, shots)
                if args.world:
                    world(browser)
                for sid in args.scene:
                    scene(browser, sid, shots)
                if args.reduced_motion:
                    reduced_motion(browser)
            finally:
                browser.close()
    print(f"RESULT {sum(results)}/{len(results)}")
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
