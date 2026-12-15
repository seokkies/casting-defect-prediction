// 온도 색: 부품 색 = 그 부품 온도 열의 값을 범위 안 0~1 로 편 것. 범례는 공용 줄 오른쪽 칸(ui/nav.js).
// 범위는 그날 day.values 의 p1~p99(내보낸 norm 은 학습 구간이라 쓰지 않는다). K8 은 장면이 슬라이더 범위로 직접 v 를 낸다.
// 부품 색을 바꾸는 길은 legend.set 하나다: 월드 setHeat 와 검증 표식(data-heat-part·data-v)을 같이 바꿔 둘이 어긋나지 않는다.
import { TEXT } from '../text.js';
import { color, heatLegend, typeCss, rem, radius } from '../tokens.js';
import { putTopRight } from './nav.js';

// 칠하는 부품과 그 온도 열(COL_PART 안에서 부품마다 하나. 상금형은 SHAP 2위 top_temp1, 하금형은 3위 bottom_temp2).
// 국자(mold_temperature)는 그날 거의 상수라 칠하지 않는다. 압력·형체력 같은 온도 아닌 열은 색이 없다.
export const HEAT_COL = { sleeve: 'sleeve_temperature', die_top: 'top_temp1', die_bottom: 'bottom_temp2', cooling: 'cooling_water_temp' };

const CSS = `
.tw-heat{box-sizing:border-box;height:${rem(44)};padding:0 ${rem(16)};gap:${rem(8)};display:flex;align-items:center;white-space:nowrap;
background:${color['card.bg']};border:1px solid ${color['card.border']};border-radius:${rem(radius.chip)};
color:${color['text.muted']};${typeCss('footnote')}min-width:0}
.tw-heat>*{flex:none}
.tw-heat .ttl{flex:0 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:${color['text.secondary']}}
.tw-heat i{display:block;width:${rem(120)};height:${rem(8)};border-radius:${rem(4)};background:linear-gradient(90deg,${heatLegend.join(',')})}
`;

// 선형 보간 분위수(numpy 기본·statistics.quantiles inclusive 와 같다). sorted 는 오름차순, 값이 둘 미만이면 null.
function quantile(sorted, q) {
  if (sorted.length < 2) return null;
  const x = q * (sorted.length - 1), i = Math.floor(x);
  return i + 1 < sorted.length ? sorted[i] + (sorted[i + 1] - sorted[i]) * (x - i) : sorted[i];
}

// 열마다 그날 p1·p99. data 하나에 한 번만 센다.
const ranges = new WeakMap();
function dayRange(data) {
  if (!ranges.has(data)) {
    const out = {};
    for (const col of Object.values(HEAT_COL)) {
      const s = (data.day.values[col] ?? []).filter((v) => v != null).sort((a, b) => a - b);
      out[col] = { lo: quantile(s, 0.01), hi: quantile(s, 0.99) };
    }
    ranges.set(data, out);
  }
  return ranges.get(data);
}

// 값 → 0~1. 값이 없거나 범위가 서지 않으면 null(색 없음, 0 으로 칠하지 않는다).
export const heatScale = (v, lo, hi) => (v == null || lo == null || !(hi > lo) ? null : Math.min(1, Math.max(0, (v - lo) / (hi - lo))));

// 장면마다 하나. label 은 범례 앞 글(K8 은 슬라이더 범위 글). 장면을 떠나면 범례를 뗀다.
// set(part, v): 그 부품을 v 로. shot(i): 그날 i 번째 샷의 온도로 네 부품을 칠한다.
export function tempLegend(ctx, label = TEXT['heat.legend']) {
  const { world: w, data } = ctx;
  if (!document.getElementById('tw-heat-css')) {
    const s = Object.assign(document.createElement('style'), { id: 'tw-heat-css', textContent: CSS });
    document.head.append(s);
  }
  const el = document.createElement('div');
  el.className = 'tw-heat';
  const strip = document.createElement('i');
  strip.setAttribute('aria-hidden', 'true');
  const ttl = Object.assign(document.createElement('span'), { className: 'ttl', textContent: label });
  // 글 끝 "…온도의" 뒤에 낮음 ▬ 높음 이 붙어 한 줄로 읽힌다
  const word = (k) => Object.assign(document.createElement('span'), { textContent: TEXT[k] });
  el.append(ttl, word('heat.legend.lo'), strip, word('heat.legend.hi'));
  ctx.onLeave(putTopRight(el));

  const marks = {};
  const set = (part, v) => {
    w?.setHeat(part, v);
    if (!marks[part]) {
      marks[part] = Object.assign(document.createElement('span'), { hidden: true });
      marks[part].dataset.heatPart = part;
      el.append(marks[part]);
    }
    marks[part].dataset.v = v == null ? 'null' : String(v);
  };
  const shot = (i) => {
    const r = dayRange(data);
    for (const [part, col] of Object.entries(HEAT_COL)) set(part, heatScale(data.day.values[col]?.[i], r[col].lo, r[col].hi));
  };
  return { set, shot };
}
