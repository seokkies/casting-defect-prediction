// node src/tally.test.mjs — K7 재집계 점검. twin_data.json 에 cost_curve 가 없으면 저장소 cost_curve.csv 를 직접 읽어 견준다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tally, matchCostCurve } from './tally.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log(`PASS ${name}`); };
const four = (t) => [t.alarms, t.hits, t.misses, t.falseAlarms];

ok('임계값과 같은 확률은 경보', () => {
  assert.deepEqual(four(tally([0.3, 0.3, 0.1], [1, 0, 1], 0.3)), [2, 1, 1, 1]);
  assert.deepEqual(four(tally([0.3], [1], 0.3 + Number.EPSILON)), [0, 0, 1, 0]);
});
ok('빈 배열', () => {
  assert.deepEqual(four(tally([], [], 0.5)), [0, 0, 0, 0]);
  assert.deepEqual(four(tally([], [], null)), [0, 0, 0, 0]);
});
ok('전부 양품', () => {
  const t = tally([0.9, 0.1, 0.5], [0, 0, 0], 0.5);
  assert.deepEqual(four(t), [2, 0, 0, 2]);
  assert.equal(t.defects, 0);
});
ok('경보 없음(null): 확률 1 도 경보 아님, 놓침 = 불량 합', () => {
  const t = tally([1, 0.9, 0], [1, 1, 0], null);
  assert.deepEqual(four(t), [0, 0, 2, 0]);
  assert.equal(t.shots, 3);
});
ok('잘못된 입력은 멈춤', () => {
  assert.throws(() => tally([0.1], [2], 0.5));
  assert.throws(() => tally([0.1], [0], undefined));
  assert.throws(() => tally([0.1, 0.2], [0], null));
});
ok('matchCostCurve: 틀린 행과 by_ratio 에 없는 비용비를 잡는다', () => {
  const data = {
    meta: { by_ratio: { 1: 0.8, 10: 0.2 } },
    shots: { p: [0.9, 0.5, 0.1, 0.3], y: [1, 0, 1, 0] },
    cost_curve: [
      { cost_ratio: 1, tn: 2, fp: 0, fn: 1, tp: 1 },  // 맞음
      { cost_ratio: 10, tn: 0, fp: 2, fn: 1, tp: 1 }, // 맞음(0.5·0.3 오경보)
      { cost_ratio: 10, tn: 0, fp: 2, fn: 0, tp: 2 }, // 틀림
      { cost_ratio: 5, tn: 3, fp: 0, fn: 1, tp: 1 },  // by_ratio 에 없음
    ],
  };
  const r = matchCostCurve(data);
  assert.equal(r.pass, 2); assert.equal(r.total, 4);
  assert.deepEqual(r.rows.map((x) => x.ok), [true, true, false, false]);
});

// 진짜(또는 목업) 데이터
const dir = existsSync(`${root}data/READY`) ? 'data' : 'mock';
const data = JSON.parse(readFileSync(`${root}${dir}/twin_data.json`, 'utf8'));
let curve = data.cost_curve, from = `${dir}/twin_data.json cost_curve`;
if (!curve) {
  const csvPath = `${root}../reports/model/cost_curve.csv`;
  const [head, ...lines] = readFileSync(csvPath, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  const h = head.split(',');
  const col = (cells, k) => Number(cells[h.indexOf(k)]);
  curve = lines.map((l) => l.split(',')).map((c) => ({
    cost_ratio: col(c, 'cost_ratio'), tn: col(c, 'test_tn'), fp: col(c, 'test_fp'), fn: col(c, 'test_fn'), tp: col(c, 'test_tp'),
  }));
  from = 'reports/model/cost_curve.csv (twin_data.json 에 cost_curve 없음)';
}
ok(`${dir} 다섯 비용비 = ${from} (mock=${data.meta.mock})`, () => {
  const r = matchCostCurve({ ...data, cost_curve: curve });
  for (const row of r.rows) console.log(`  ${row.ok ? 'OK ' : 'BAD'} cost_ratio ${row.cost_ratio} ${JSON.stringify(row.got)}`);
  console.log(`  cost_curve ${r.pass}/${r.total} 행 일치`);
  assert.equal(r.total, 5);
  assert.equal(r.pass, r.total);
});
ok(`${dir} 경보 없음: 경보 0, 놓침 = 불량 합`, () => {
  const t = tally(data.shots.p, data.shots.y, null);
  assert.equal(t.alarms, 0);
  assert.equal(t.misses, data.shots.y.reduce((a, b) => a + b, 0));
  console.log(`  misses ${t.misses}`);
});

console.log(`RESULT ${n}/${n}`);
