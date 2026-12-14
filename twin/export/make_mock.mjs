// export/export_twin.py 가 내는 파일과 같은 모양의 목업 twin_data.json·twin_model.json 을 mock/ 에 만든다. 값은 씨앗 고정 난수라 실행할 때마다 같다.
// 숫자는 진짜처럼 보이지 않게 작게 둔다(하루 60샷, 나무 몇 개). 진짜 모델의 수(나무 764개, 자체검사 50건)를 흉내 내지 않는다.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'mock');

// mulberry32: 씨앗 고정 난수
let seed = 20211007;
const rand01 = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (lo, hi) => lo + rand01() * (hi - lo);
const MOCK_NOTE = 'mock: 목업 데이터라 이 문장은 방법을 설명하지 않는다';

// 이름과 순서는 export/export_twin.py 가 내는 것과 같다(모델 입력 15개, 값 16열). 값은 목업이다.
const FEATURES = [
  'production_count', 'molten_capacity_missing', 'mold_temperature', 'facility_cycle_time',
  'production_cycle_time', 'mechanical_strength', 'molten_capacity', 'injection_pressure',
  'sleeve_temperature', 'top_temp1', 'top_temp2', 'bottom_temp1', 'bottom_temp2',
  'biscuit_thickness', 'cooling_water_temp',
];
const VALUE_COLS = [
  'production_count', 'facility_cycle_time', 'production_cycle_time', 'mold_temperature',
  'mechanical_strength', 'molten_capacity', 'injection_pressure', 'sleeve_temperature',
  'top_temp1', 'top_temp2', 'top_temp3', 'bottom_temp1', 'bottom_temp2', 'bottom_temp3',
  'biscuit_thickness', 'cooling_water_temp',
];
const RANGE = Object.fromEntries(VALUE_COLS.map((c, i) => [c, [10 + i * 5, 60 + i * 20]]));
const center = (c) => (RANGE[c][0] + RANGE[c][1]) / 2;
const fi = (name) => FEATURES.indexOf(name);

const START = Date.UTC(2021, 8, 28);
const dates = Array.from({ length: 14 }, (_, i) => new Date(START + i * 864e5).toISOString().slice(0, 10));
const PLAY_DATE = '2021-10-07';
const PER_DAY = 60;
const THRESHOLD = 0.25;
const BY_RATIO = { 1: 0.5, 5: 0.4, 10: THRESHOLD, 20: 0.15, 50: 0.05 };

// ── 목업 모델: 중첩 노드로 만들고, 여기서 따로 쓴 순회로 확률을 낸다(src/infer.js 를 쓰지 않는다).
// 노드 { f, t, miss, dl, L, R } 또는 잎 { v }. 빈칸 코드 0·1·2 가 다 들어가게 짠다.
const leaf = () => ({ v: Math.round(between(-1.2, 1.0) * 1000) / 1000 });
const split = (name, miss, dl, L, R) => ({ f: fi(name), t: name === 'molten_capacity_missing' ? 0.5 : center(name), miss, dl, L, R });
const NESTED = [
  split('sleeve_temperature', 0, 0, split('top_temp1', 0, 1, leaf(), leaf()), leaf()),
  split('molten_capacity', 2, 1, leaf(), split('injection_pressure', 0, 0, leaf(), leaf())),
  split('molten_capacity_missing', 1, 0, leaf(), leaf()), // 코드 1(Zero): 0 이면 기본 방향
  split('bottom_temp2', 0, 0, leaf(), split('mold_temperature', 2, 0, leaf(), leaf())),
  { v: -0.6 },                                            // 분기 없는 나무
];
function nodeLeaf(node, x) {
  while (node.v === undefined) {
    const raw = x[node.f];
    const empty = raw === null;
    const v = empty && node.miss !== 2 ? 0 : raw;
    const byDefault = (node.miss === 1 && Math.abs(v) <= 1e-35) || (node.miss === 2 && empty);
    node = (byDefault ? node.dl === 1 : v <= node.t) ? node.L : node.R;
  }
  return node.v;
}
const mockProb = (x) => 1 / (1 + Math.exp(-NESTED.reduce((z, t) => z + nodeLeaf(t, x), 0)));

// 중첩 노드 → twin_model.json 의 trees 배열. 분기는 앞순서 번호, 잎은 만나는 순서 번호, 잎 자식은 ~번호.
function flatten(root) {
  const t = { feat: [], thr: [], left: [], right: [], dleft: [], miss: [], leaf: [] };
  if (root.v !== undefined) { t.leaf.push(root.v); return t; }
  const visit = (n) => {
    if (n.v !== undefined) { t.leaf.push(n.v); return ~(t.leaf.length - 1); }
    const j = t.feat.length;
    t.feat.push(n.f); t.thr.push(n.t); t.dleft.push(n.dl); t.miss.push(n.miss); t.left.push(0); t.right.push(0);
    t.left[j] = visit(n.L);
    t.right[j] = visit(n.R);
    return j;
  };
  visit(root);
  return t;
}

// ── 샷: 재생할 날은 값 → 모델 입력 x → 목업 모델 확률. 나머지 날은 확률만 난수.
const playD = dates.indexOf(PLAY_DATE);
const shots = { row_no: [], d: [], p: [], y: [] };
const day = { row_no: [], time: [], values: Object.fromEntries(VALUE_COLS.map((c) => [c, []])), x: [], shap: [], shap_base: -2 };
let row = 1000;
dates.forEach((_, d) => {
  for (let i = 0; i < PER_DAY; i++) {
    let p;
    if (d === playD) {
      const v = Object.fromEntries(VALUE_COLS.map((c) => {
        if (c === 'molten_capacity' && rand01() < 0.15) return [c, null]; // 빈칸은 null 로 둔다
        return [c, Math.round(between(...RANGE[c]) * 10) / 10];
      }));
      const x = FEATURES.map((f) => (f === 'molten_capacity_missing' ? (v.molten_capacity === null ? 1 : 0) : v[f]));
      p = mockProb(x);
      // SHAP 목업: 난수를 고르게 옮겨 shap_base + 합 = 로그오즈 가 되게 한다.
      const s = FEATURES.map(() => between(-0.5, 0.5));
      const gap = (Math.log(p / (1 - p)) - day.shap_base - s.reduce((a, b) => a + b, 0)) / s.length;
      day.row_no.push(row);
      day.time.push(`8:${String(i).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`); // 하루 60샷이라 분 = i
      VALUE_COLS.forEach((c) => day.values[c].push(v[c]));
      day.x.push(x);
      day.shap.push(s.map((a) => a + gap));
    } else {
      p = between(0, 0.6);
    }
    shots.row_no.push(row++);
    shots.d.push(d);
    shots.p.push(p);
    shots.y.push(rand01() < p * 0.6 ? 1 : 0);
  }
});

// ── 목업 shots 에서 센 값(여기서 따로 센다)
const count = (T, pick = () => true) => {
  const c = { tn: 0, fp: 0, fn: 0, tp: 0, shots: 0, defects: 0 };
  shots.p.forEach((p, i) => {
    if (!pick(i)) return;
    const a = p >= T, y = shots.y[i] === 1;
    c.shots++; c.defects += y;
    c[a ? (y ? 'tp' : 'fp') : (y ? 'fn' : 'tn')]++;
  });
  return c;
};
const rates = (c) => ({ shots: c.shots, defect_rate: c.defects / c.shots, precision: c.tp / (c.tp + c.fp), recall: c.tp / (c.tp + c.fn) });
const cost_curve = Object.entries(BY_RATIO).map(([r, T]) => {
  const c = count(T);
  return { cost_ratio: Number(r), threshold: Math.round(T * 1e6) / 1e6, tn: c.tn, fp: c.fp, fn: c.fn, tp: c.tp };
});

// K6 첫 샷: 그날 적중 중 p 가 가장 큰 샷, 같으면 row_no 작은 쪽
let k6 = null;
shots.p.forEach((p, i) => {
  if (shots.d[i] !== playD || p < THRESHOLD || shots.y[i] !== 1) return;
  if (k6 === null || p > shots.p[k6]) k6 = i;
});
if (k6 === null) throw new Error('make_mock: 재생할 날에 적중이 없다. 씨앗이나 확률식을 바꾼다');

const meanAbs = FEATURES.map((_, k) => day.shap.reduce((a, s) => a + Math.abs(s[k]), 0) / day.shap.length);
const shap_importance = FEATURES.map((feature, k) => ({ feature, mean_abs_shap: meanAbs[k] }))
  .sort((a, b) => b.mean_abs_shap - a.mean_abs_shap);
const SQL_VARS = [...FEATURES.filter((f) => f !== 'production_count' && f !== 'molten_capacity_missing'), 'top_temp3', 'bottom_temp3'];
const sqlRange = SQL_VARS.map(() => Math.round(between(0.01, 0.3) * 1e4) / 1e4);
const rankOf = (vals) => vals.map((v) => (v === null ? null : vals.filter((w) => w !== null && w > v).length + 1));
const shapSum = SQL_VARS.map((v) => (fi(v) < 0 ? null : meanAbs[fi(v)]));
const shapRank = rankOf(shapSum), sqlRank = rankOf(sqlRange);
const shap_vs_sql = SQL_VARS.map((variable, k) => ({
  variable, shap_mean_abs_sum: shapSum[k], sql_defect_rate_range: sqlRange[k],
  shap_rank: shapRank[k], sql_rank: sqlRank[k], note: shapSum[k] === null ? 'mock: 피처 아님' : null,
}));

const data = {
  meta: {
    mock: true,
    model_name: 'mock-model',
    model_version: '0',
    run_id: 'mock',
    threshold: THRESHOLD,
    by_ratio: BY_RATIO,
    cost_ratio: 10,
    features: FEATURES,
    play_date: PLAY_DATE,
    exported_at: '2000-01-01T00:00:00Z',
    counts: { raw_rows: 5000, raw_defects: 250, raw_labeled_rows: 4998, raw_loaded_rows: 4998, raw_quarantined_rows: 2 },
    checks: [1, 2, 3, 4, 5, 6].map((id) => ({ id, name: `mock check ${id}`, pass: true, got: 0, expected: 0 })),
    source: MOCK_NOTE, split_note: MOCK_NOTE, prob_note: MOCK_NOTE, shap_note: MOCK_NOTE, day_values_note: MOCK_NOTE,
    norm_note: MOCK_NOTE, slider_note: MOCK_NOTE, counts_note: MOCK_NOTE, play_date_rule: MOCK_NOTE,
    play_date_vs_all: { day: rates(count(THRESHOLD, (i) => shots.d[i] === playD)), all_test: rates(count(THRESHOLD)) },
    k6_row_no: shots.row_no[k6], k6_note: MOCK_NOTE, x_note: MOCK_NOTE,
    checks_b: ['b1', 'b2', 'b3'].map((id) => ({ id, name: `mock check ${id}`, pass: true, got: 0, expected: 0 })),
  },
  dates,
  shots,
  day,
  norm: Object.fromEntries(VALUE_COLS.map((c) => [c, { lo: RANGE[c][0], hi: RANGE[c][1] }])),
  sliders: Object.fromEntries(FEATURES.filter((f) => f !== 'molten_capacity_missing').map((f) => [f, { min: RANGE[f][0], max: RANGE[f][1] }])),
  shap_importance,
  shap_vs_sql,
  cost_curve,
};

// selfcheck: 그날 다섯 샷마다 하나. 태그 우선순위는 진짜와 같게 빈칸 > 경보 > 고르게.
const checkRows = [];
for (let i = 0; i < day.row_no.length; i += 5) {
  const x = day.x[i], p = mockProb(x);
  const tag = x[fi('molten_capacity')] === null ? 'molten_capacity_null' : p >= THRESHOLD ? 'alarm' : 'spread';
  checkRows.push({ row_no: day.row_no[i], tag, x, p, alarm: p >= THRESHOLD });
}
const flatTrees = NESTED.map(flatten);
const model = {
  meta: {
    mock: true, model_name: 'mock-model', model_version: '0', run_id: 'mock', features: FEATURES,
    threshold: THRESHOLD, objective: 'binary sigmoid:1', n_trees: flatTrees.length, num_leaves: [...new Set(flatTrees.map((t) => t.leaf.length))],
    exported_at: '2000-01-01T00:00:00Z',
    combine: MOCK_NOTE, node_rule: MOCK_NOTE, child_rule: MOCK_NOTE,
    miss_codes: { 0: 'None', 1: 'Zero', 2: 'NaN' }, split_kinds: MOCK_NOTE,
    full_check: { test_rows: null, test_max_abs_err: null, synthetic_rows: null, synthetic_max_abs_err: null, synthetic_rule: MOCK_NOTE },
    selfcheck_rule: MOCK_NOTE, selfcheck_tolerance: 1e-9,
    selfcheck_counts: checkRows.reduce((a, c) => ({ ...a, [c.tag]: (a[c.tag] ?? 0) + 1 }), {}),
  },
  trees: flatTrees,
  selfcheck: checkRows,
};

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'twin_data.json'), JSON.stringify(data));
writeFileSync(join(OUT, 'twin_model.json'), JSON.stringify(model));
console.log(`mock/twin_data.json shots=${shots.p.length} day=${day.row_no.length} k6=${data.meta.k6_row_no}`
  + ` · mock/twin_model.json trees=${flatTrees.length} selfcheck=${checkRows.length} ${JSON.stringify(model.meta.selfcheck_counts)}`);
