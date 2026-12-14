// K7 재집계: 임계값 하나로 14일 전체를 다시 센다. DOM·three 없는 순수 모듈.
// 세는 규칙은 play.js 의 totals 하나만 쓴다(경보 = p >= 임계값).
import { totals } from './play.js';

// threshold 가 null 이면 경보를 하나도 내지 않는다: 경보 0, 놓침 = 불량 합.
export function tally(p, y, threshold) {
  if (threshold !== null) return totals(p, y, threshold);
  const t = totals(p, y, 0); // 입력 검사와 불량 합만 빌린다
  return { ...t, alarms: 0, hits: 0, falseAlarms: 0, misses: t.defects };
}

// meta.by_ratio 의 임계값(반올림 안 함)으로 센 값을 cost_curve 의 tn·fp·fn·tp 와 견준다.
export function matchCostCurve(data) {
  const { p, y } = data.shots;
  const rows = data.cost_curve.map((c) => {
    const T = data.meta.by_ratio[String(c.cost_ratio)];
    if (!Number.isFinite(T)) return { cost_ratio: c.cost_ratio, ok: false, got: null };
    const t = tally(p, y, T);
    const got = { tn: t.shots - t.defects - t.falseAlarms, fp: t.falseAlarms, fn: t.misses, tp: t.hits };
    const ok = got.tn === c.tn && got.fp === c.fp && got.fn === c.fn && got.tp === c.tp;
    return { cost_ratio: c.cost_ratio, ok, got };
  });
  return { pass: rows.filter((r) => r.ok).length, total: rows.length, rows };
}
