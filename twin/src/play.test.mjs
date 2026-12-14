// node src/play.test.mjs — K5 재생 계산 점검. 진짜 데이터가 있으면 10-07·14일 합계를 저장소 CSV 와 대조한다.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { classify, totals, planDay, planFromData, REVEAL_LAG } from './play.js';

const root = fileURLToPath(new URL('..', import.meta.url));
let n = 0;
const ok = (name, fn) => { fn(); n++; console.log(`PASS ${name}`); };
const order = (events) => events.map((e) => (e.type === 'shot' ? 's' : 'r') + e.i).join(' ');
const stopsOf = (events) => events.filter((e) => e.stop).map((e) => `${e.stop}@${e.type}${e.i}`);

// ① 결과 가르기
ok('classify', () => {
  assert.equal(classify(0.9, 1, 0.5), 'hit');
  assert.equal(classify(0.1, 1, 0.5), 'miss');
  assert.equal(classify(0.9, 0, 0.5), 'false_alarm');
  assert.equal(classify(0.1, 0, 0.5), 'normal');
});
ok('임계값과 정확히 같은 확률은 경보', () => {
  const T = 0.20714823273216873;
  assert.equal(classify(T, 1, T), 'hit');
  assert.equal(classify(T, 0, T), 'false_alarm');
  assert.equal(classify(Math.max(0, T - Number.EPSILON), 0, T), 'normal');
});
ok('잘못된 입력은 멈춤', () => {
  assert.throws(() => planDay([0.1], [2], 0.5));
  assert.throws(() => planDay([0.1, 0.2], [0], 0.5));
  assert.throws(() => planDay([null], [0], 0.5));
  assert.throws(() => planDay([0.1], [0], undefined));
});

// ② 멈춤 세 개, ③ 공개 순서
ok('빈 하루', () => {
  const r = planDay([], [], 0.5);
  assert.deepEqual(r.events, []);
  assert.deepEqual(r.stops, { hit: null, false_alarm: null, miss: null });
  assert.deepEqual(r.totals, { shots: 0, defects: 0, alarms: 0, hits: 0, falseAlarms: 0, misses: 0 });
});
ok('경보 없는 하루(놓침 멈춤만)', () => {
  const r = planDay([0.1, 0.2, 0.1, 0.3, 0.1], [0, 1, 0, 1, 0], 0.5);
  assert.deepEqual(r.stops, { hit: null, false_alarm: null, miss: 1 });
  assert.deepEqual(stopsOf(r.events), ['miss@reveal1']);
  assert.equal(order(r.events), 's0 s1 s2 s3 r0 s4 r1 r2 r3 r4');
  assert.equal(r.totals.alarms, 0);
  assert.equal(r.totals.misses, 2);
});
ok('세 샷보다 짧은 하루도 끝에서 전부 공개', () => {
  assert.equal(order(planDay([0.1, 0.9], [0, 0], 0.5).events), 's0 s1 r0 r1');
  assert.equal(REVEAL_LAG, 3);
});
ok('마지막 샷이 경보(적중)', () => {
  const p = [0.1, 0.1, 0.1, 0.1, 0.9], y = [0, 0, 0, 0, 1];
  const r = planDay(p, y, 0.5);
  assert.deepEqual(r.stops, { hit: 4, false_alarm: null, miss: null });
  assert.deepEqual(stopsOf(r.events), ['hit@shot4']);
  assert.equal(order(r.events), 's0 s1 s2 s3 r0 s4 r1 r2 r3 r4');
  const last = r.events.at(-1);
  assert.equal(last.type, 'reveal'); assert.equal(last.i, 4); assert.equal(last.outcome, 'hit');
});
ok('세 멈춤이 샷 순서대로, 첫 번째만', () => {
  //        0 정상 1 오경보 2 놓침 3 적중 4 적중 5 오경보 6 놓침
  const p = [0.1, 0.6, 0.2, 0.7, 0.8, 0.9, 0.1], y = [0, 0, 1, 1, 1, 0, 1];
  const r = planDay(p, y, 0.5);
  assert.deepEqual(r.stops, { hit: 3, false_alarm: 1, miss: 2 });
  assert.deepEqual(stopsOf(r.events), ['false_alarm@shot1', 'hit@shot3', 'miss@reveal2']);
  // 모든 샷이 shot·reveal 한 번씩, reveal i 는 shot i 뒤
  const at = (t, i) => r.events.findIndex((e) => e.type === t && e.i === i);
  for (let i = 0; i < p.length; i++) assert.ok(at('shot', i) < at('reveal', i));
  assert.equal(r.events.length, 2 * p.length);
});

// ④ 합계
ok('합계 항등식', () => {
  const t = totals([0.6, 0.2, 0.7, 0.9, 0.1], [0, 1, 1, 0, 0], 0.5);
  assert.deepEqual(t, { shots: 5, defects: 2, alarms: 3, hits: 1, falseAlarms: 2, misses: 1 });
});

// 목업·진짜 데이터
function checkData(path) {
  const data = JSON.parse(readFileSync(path, 'utf8'));
  const r = planFromData(data);
  assert.equal(r.row_no.length, data.day.row_no.length);
  for (const t of [r.totals, r.all]) {
    assert.equal(t.hits + t.falseAlarms, t.alarms);
    assert.equal(t.hits + t.misses, t.defects);
  }
  assert.equal(r.all.shots, data.shots.p.length);
  const s = r.stops;
  for (const k of ['hit', 'false_alarm', 'miss']) if (s[k] !== null) assert.equal(r.outcomes[s[k]], k);
  return { data, r };
}
for (const name of ['mock', 'data']) {
  const path = `${root}${name}/twin_data.json`;
  if (!existsSync(path)) { console.log(`SKIP ${name} (파일 없음)`); continue; }
  const { data, r } = checkData(path);
  ok(`${name} 데이터 모양·항등식 (mock=${data.meta.mock})`, () => {});
  if (name !== 'data' || data.meta.mock) continue;

  // 기대값은 저장소 CSV 에서 읽는다(숫자를 박지 않는다)
  const csvPath = `${root}../tableau/extracts/pred_vs_actual_daily.csv`;
  const lines = readFileSync(csvPath, 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/);
  const head = lines[0].split(',');
  const rows = lines.slice(1).map((l) => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])));
  const want = (row) => ({ shots: +row.shots, defects: +row.defects, alarms: +row.alarms, hits: +row.alarms_on_defects });
  const got = (t) => ({ shots: t.shots, defects: t.defects, alarms: t.alarms, hits: t.hits });
  ok(`진짜 데이터 ${data.meta.play_date} 하루 합계 = CSV`, () => {
    const row = rows.find((x) => x.prod_date === data.meta.play_date);
    assert.ok(row, 'CSV 에 그 날 줄이 없음');
    assert.deepEqual(got(r.totals), want(row));
    console.log(`  ${JSON.stringify(r.totals)} stops=${JSON.stringify(r.stops)}`);
  });
  ok('진짜 데이터 14일 합계 = CSV 합', () => {
    assert.equal(rows.length, data.dates.length);
    const sum = rows.map(want).reduce((a, b) => ({ shots: a.shots + b.shots, defects: a.defects + b.defects, alarms: a.alarms + b.alarms, hits: a.hits + b.hits }));
    assert.deepEqual(got(r.all), sum);
    console.log(`  ${JSON.stringify(r.all)}`);
  });
}
console.log(`RESULT ${n}/${n}`);
