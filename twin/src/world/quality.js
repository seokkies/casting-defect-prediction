// 적응형 화질 판단. 월드에서 떼어 낸 순수 함수라 node 로 시험한다(quality.test.mjs).
// 사다리: 픽셀비 2 → 1.5 → 1.25 → 1, 맨 아래 칸은 픽셀비 그대로 그림자 해상도 절반. 기기 픽셀비보다 높은 칸은 없다
export const RULE = { low: 50, high: 57, gain: 1.06, highRuns: 4, windowMs: 1500, ceilingSlack: 0.9 };

export function ladderFor(dpr) {
  const top = Math.min(2, dpr > 0 ? dpr : 1);
  const ratios = [top, ...[1.5, 1.25, 1].filter((r) => r < top)];
  return [...ratios.map((ratio) => ({ ratio, shadow: 1 })), { ratio: ratios.at(-1), shadow: 0.5 }];
}

// i: 사다리 칸(0 이 가장 곱다). top: 올라갈 수 있는 가장 고운 칸. probe: 바로 앞 창에서 칸을 바꿨으면 { down, from, fps }.
// ceiling: 내려도 안 올라 되돌렸을 때의 fps(그 근처에서는 다시 내리지 않는다). run: 높은 창이 이어진 수
export const firstRung = () => ({ i: 0, top: 0, probe: null, ceiling: null, run: 0 });

// 창 하나(RULE.windowMs)의 평균 fps(avg)를 받아 다음 상태를 돌려준다. n 은 사다리 칸 수
export function nextRung(s, avg, n) {
  const { low, high, gain, highRuns, ceilingSlack } = RULE;
  if (s.probe) {
    const p = s.probe;
    // 내렸는데 6% 넘게 안 올랐다: 화질 탓이 아니다(CPU 병목, 50Hz 화면). 되돌린다
    if (p.down && avg < p.fps * gain) return { ...s, i: p.from, probe: null, ceiling: avg, run: 0 };
    // 올렸더니 낮아졌다: 되돌리고 그 위로는 다시 올리지 않는다
    // top 은 다시 풀리지 않는다(장면이 가벼워져도 그 칸 위로 안 감), 발표 중 화질이 오르내리는 것보다 낫다. 장면별로 풀 일이 생기면 그때
    if (!p.down && avg < low) return { ...s, i: p.from, top: p.from, probe: null, run: 0 };
    return { ...s, probe: null, run: 0 };
  }
  if (avg >= high) {
    const run = s.run + 1;
    if (run >= highRuns && s.i > s.top) return { ...s, i: s.i - 1, probe: { down: false, from: s.i, fps: avg }, ceiling: null, run: 0 };
    return { ...s, ceiling: null, run };
  }
  const nearCeiling = s.ceiling != null && avg >= s.ceiling * ceilingSlack;
  if (avg < low && s.i < n - 1 && !nearCeiling) return { ...s, i: s.i + 1, probe: { down: true, from: s.i, fps: avg }, run: 0 };
  return { ...s, run: 0 };
}
