// node src/infer.test.mjs — 브라우저 LightGBM 점검. data/READY(내보내기가 끝나면 만든다. export/export_twin.py 머리말)가 있으면 data/, 없으면 mock/ 의 모델을 읽는다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { treeValue, infer, matchPython } from './infer.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log(`PASS ${name}`); };

// 분기 하나: x[0] <= 0.5 면 왼쪽 잎 10, 아니면 오른쪽 잎 20.
const one = (miss, dleft, thr = 0.5) => ({ feat: [0], thr: [thr], left: [-1], right: [-2], dleft: [dleft], miss: [miss], leaf: [10, 20] });

ok('빈칸 코드 0(None): 빈칸은 0으로 비교, 기본 방향 무시', () => {
  const t = one(0, 0);
  assert.equal(treeValue(t, [null]), 10);
  assert.equal(treeValue(t, [Number.NaN]), 10);
  assert.equal(treeValue(t, [0.5]), 10); // 경계는 왼쪽(<=)
  assert.equal(treeValue(t, [0.5000000000000001]), 20);
  assert.equal(treeValue(one(0, 1, -1), [null]), 20);
});
ok('빈칸 코드 1(Zero): 0·빈칸·|v|<=1e-35 는 기본 방향', () => {
  const t = one(1, 0);
  assert.equal(treeValue(t, [0]), 20);
  assert.equal(treeValue(t, [null]), 20);
  assert.equal(treeValue(t, [1e-36]), 20);
  assert.equal(treeValue(t, [-1e-36]), 20);
  assert.equal(treeValue(t, [1e-30]), 10);
  assert.equal(treeValue(t, [0.3]), 10);
  assert.equal(treeValue(one(1, 1, -1), [0]), 10);
});
ok('빈칸 코드 2(NaN): 빈칸만 기본 방향, 0은 그냥 비교', () => {
  assert.equal(treeValue(one(2, 0), [null]), 20);
  assert.equal(treeValue(one(2, 0), [undefined]), 20);
  assert.equal(treeValue(one(2, 0), [0]), 10);
  assert.equal(treeValue(one(2, 1, -1), [null]), 10);
  assert.equal(treeValue(one(2, 1, -1), [0]), 20);
});
ok('feat 빈 나무는 leaf[0]', () => {
  assert.equal(treeValue({ feat: [], thr: [], left: [], right: [], dleft: [], miss: [], leaf: [3] }, [1]), 3);
});
ok('두 단: 자식 번호와 ~잎 번호', () => {
  const t = { feat: [0, 1], thr: [0.5, 0.5], left: [1, -2], right: [-1, -3], dleft: [0, 0], miss: [0, 0], leaf: [1, 2, 3] };
  assert.equal(treeValue(t, [9, 0]), 1);
  assert.equal(treeValue(t, [0, 0]), 2);
  assert.equal(treeValue(t, [0, 9]), 3);
});
ok('확률·입력 검사·깨진 나무', () => {
  const m = { meta: { features: ['a', 'b'] }, trees: [{ feat: [], thr: [], left: [], right: [], dleft: [], miss: [], leaf: [0] }] };
  assert.equal(infer(m, [1, 2]), 0.5);
  m.trees.push({ feat: [], thr: [], left: [], right: [], dleft: [], miss: [], leaf: [Math.log(3)] });
  assert.ok(Math.abs(infer(m, [1, 2]) - 0.75) < 1e-15);
  assert.throws(() => infer(m, [1]));
  assert.throws(() => infer(m, null));
  const loop = { feat: [0], thr: [0.5], left: [0], right: [0], dleft: [0], miss: [0], leaf: [] };
  assert.throws(() => treeValue(loop, [0]), /잎에 닿지/);
});
ok('matchPython: 틀린 건과 경보 판정 불일치를 잡는다', () => {
  const m = {
    meta: { features: ['a'], threshold: 0.5, selfcheck_tolerance: 1e-9 },
    trees: [one(0, 0)].map((t) => ({ ...t, leaf: [-1, 1] })),
    selfcheck: [
      { row_no: 1, tag: 'a', x: [0], p: 1 / (1 + Math.exp(1)), alarm: false },
      { row_no: 2, tag: 'b', x: [1], p: 1 / (1 + Math.exp(-1)), alarm: true },
      { row_no: 3, tag: 'c', x: [1], p: 0.5, alarm: true },                   // 확률 틀림
      { row_no: 4, tag: 'd', x: [0], p: 1 / (1 + Math.exp(1)), alarm: true }, // 경보 틀림
    ],
  };
  const r = matchPython(m);
  assert.equal(r.pass, 2); assert.equal(r.total, 4);
  assert.deepEqual(r.fails.map((f) => f.tag), ['c', 'd']);
});

// 진짜(또는 목업) 모델
const dir = existsSync(`${root}data/READY`) ? 'data' : 'mock';
const model = JSON.parse(readFileSync(`${root}${dir}/twin_model.json`, 'utf8'));
ok(`${dir} 모델 selfcheck 전부 통과 (mock=${model.meta.mock})`, () => {
  assert.equal(model.trees.length, model.meta.n_trees);
  const r = matchPython(model);
  console.log(`  selfcheck ${r.pass}/${r.total} maxErr ${r.maxErr.toExponential(3)}`);
  if (r.fails.length) console.log('  fails', JSON.stringify(r.fails.map((f) => [f.row_no, f.tag])));
  assert.ok(r.total > 0);
  assert.equal(r.pass, r.total);
});

const data = JSON.parse(readFileSync(`${root}${dir}/twin_data.json`, 'utf8'));
if (data.day && data.day.x) {
  ok(`${dir} 그날 전부(day.x) = shots.p`, () => {
    const p = new Map(data.shots.row_no.map((r, i) => [r, data.shots.p[i]]));
    const T = model.meta.threshold;
    let maxErr = 0, bad = 0;
    data.day.row_no.forEach((r, i) => {
      const q = infer(model, data.day.x[i]);
      const e = Math.abs(q - p.get(r));
      if (!(e <= 1e-9) || (q >= T) !== (p.get(r) >= T)) bad++;
      if (e > maxErr) maxErr = e;
    });
    console.log(`  day ${data.day.row_no.length - bad}/${data.day.row_no.length} maxErr ${maxErr.toExponential(3)}`);
    assert.equal(bad, 0);
  });
} else {
  console.log(`SKIP ${dir}/twin_data.json 에 day.x 가 없어 그날 전부 대조를 건너뜀(day.x 를 넣기 전 데이터)`);
}

console.log(`RESULT ${n}/${n}`);
