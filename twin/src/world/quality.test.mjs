// node src/world/quality.test.mjs — 적응형 화질 판단 점검. 칸마다 fps 를 정해 창을 이어 넣고, 칸이 오르내리며 깜빡이지 않는지 본다
import assert from 'node:assert/strict';
import { ladderFor, firstRung, nextRung, RULE } from './quality.js';

let n = 0;
const ok = (name, fn) => { fn(); n++; console.log(`PASS ${name}`); };

// fpsAt(칸, 창 번호) 로 창 count 개를 돌려 칸 기록과 바뀐 횟수를 낸다
const drive = (rungs, fpsAt, count, seed = firstRung()) => {
  let s = seed, flips = 0;
  const trail = [];
  for (let k = 0; k < count; k++) {
    const after = nextRung(s, fpsAt(s.i, k), rungs);
    if (after.i !== s.i) flips++;
    s = after;
    trail.push(s.i);
  }
  return { s, trail, flips };
};

ok('사다리: 기기 픽셀비보다 높은 칸은 없고 맨 아래는 그림자 절반', () => {
  const rungText = (d) => ladderFor(d).map((r) => `${r.ratio}${r.shadow < 1 ? 'h' : ''}`).join(' ');
  assert.equal(rungText(2), '2 1.5 1.25 1 1h');
  assert.equal(rungText(3), '2 1.5 1.25 1 1h');
  assert.equal(rungText(1.25), '1.25 1 1h');
  assert.equal(rungText(1), '1 1h');
  assert.equal(rungText(0.8), '0.8 0.8h');
  assert.equal(rungText(undefined), '1 1h');
});

ok('늘 60fps 면 한 번도 안 바뀐다(실측 PC)', () => {
  const r = drive(5, () => 60, 200);
  assert.equal(r.flips, 0);
  assert.equal(r.s.i, 0);
});

ok('무거우면 내려가고, 내려서 오르면 그 칸에 머문다', () => {
  const fps = [40, 52, 70, 70, 70]; // 칸 1 에서 52: 50~57 사이라 더 내리지도 올리지도 않는다
  const r = drive(5, (i) => fps[i], 100);
  assert.deepEqual(r.trail.slice(0, 3), [1, 1, 1]);
  assert.equal(r.flips, 1);
});

ok('내려도 안 오르면(CPU 병목) 되돌리고 다시 안 내린다', () => {
  const r = drive(5, () => 45, 200);
  assert.deepEqual(r.trail.slice(0, 3), [1, 0, 0]);
  assert.equal(r.flips, 2);
  assert.equal(r.s.i, 0);
});

ok('50Hz 화면(49.9fps 고정)도 한 번 시험하고 끝', () => {
  const r = drive(5, () => 49.9, 200);
  assert.equal(r.flips, 2);
  assert.equal(r.s.i, 0);
});

ok('6% 경계: 정확히 6% 오르면 유지, 그보다 덜 오르면 되돌림', () => {
  const stays = drive(5, (i) => (i === 0 ? 40 : 40 * RULE.gain), 10);
  assert.equal(stays.s.i, 1);
  const reverts = drive(5, (i) => (i === 0 ? 40 : 40 * RULE.gain - 0.01), 10);
  assert.equal(reverts.s.i, 0);
});

ok('높은 창이 6초(4창) 이어져야 한 칸 올린다', () => {
  const seed = { ...firstRung(), i: 3 };
  const short3 = drive(5, () => 60, 3, seed);
  assert.equal(short3.s.i, 3);
  const full4 = drive(5, () => 60, 4, seed);
  assert.equal(full4.s.i, 2);
  // 56.9 가 끼면 처음부터 다시 센다
  const broken = drive(5, (i, k) => (k === 2 ? 56.9 : 60), 5, seed);
  assert.equal(broken.s.i, 3);
});

ok('올렸다가 떨어지면 되돌리고 그 위로는 다시 안 올린다(깜빡임 없음)', () => {
  const fps = [45, 60, 60, 60, 60]; // 칸 0 만 무겁다
  const r = drive(5, (i) => fps[i], 300);
  // 내림 1, 올림 시도 1, 되돌림 1. 그 뒤로는 칸 1 고정
  assert.equal(r.flips, 3);
  assert.equal(r.s.i, 1);
  assert.equal(r.s.top, 1);
});

ok('바닥 칸(그림자 절반) 아래로는 안 내려간다', () => {
  const r = drive(5, (i) => 10 + i * 5, 50); // 칸마다 크게 오른다(50% 넘게)
  assert.equal(r.s.i, 4);
  assert.ok(r.trail.every((i) => i <= 4));
});

ok('되돌린 뒤 fps 가 10% 넘게 더 떨어지면 다시 내려 본다', () => {
  const r = drive(5, (i, k) => (k < 10 ? 45 : 30), 13);
  // 0:내림 1:되돌림(45) ... 10: 30 < 45×0.9 → 내림
  assert.equal(r.trail[0], 1);
  assert.equal(r.trail[1], 0);
  assert.equal(r.trail[9], 0);
  assert.equal(r.trail[10], 1);
});

console.log(`RESULT ${n}/${n}`);
