// K0 인트로: 첫 10초를 네 구간으로, 끝 상태는 화면규격 2.5.
// 숫자는 전부 데이터에서 읽는다: 알약은 meta.counts 와 shots 길이, 게이지·값 칩은 play_date 열째 샷.
// 부품 색은 그날 첫 10샷의 실제 온도를 차례로 넣어 오른다. 게이지·값 칩도 그 열째 샷이다.
import { TEXT, notesFor, COL_PART, thresholdDigits } from '../text.js';
import { color, typeCss, rem, radius, dur } from '../tokens.js';
import { footnotes, labels } from '../ui/index.js';
import { gauge } from '../ui/gauge.js';
import { tempLegend } from '../ui/legend.js';

const T = {
  title: '주조불량 예측 모델 3D 시각화', // 문구.md 5절 k0.title
  rows: '{전체샷}샷',
  defects: '불량 {불량}건 ({불량률}%)',
  test: '시험 {시험샷}샷',
};
const fill = (s, v) => s.replace(/\{([^{}]+)\}/g, (_, k) => v[k] ?? '');
// 그날 처음 몇 샷으로 색이 오르나(K2 도 쓴다). 이 날은 차가운 샷으로 시작해 열 샷에 걸쳐 데워진다
export const WARM_SHOTS = 10;

const CSS = `
.k0-title{position:absolute;left:${rem(96)};top:${rem(96)};max-width:${rem(1152)};margin:0;white-space:nowrap;
color:${color['text.primary']};${typeCss('display')}}
.k0-pills{position:absolute;left:${rem(96)};top:${rem(192)};display:flex;gap:${rem(12)}}
.k0-scope{display:flex;align-items:center;height:${rem(48)};margin-right:${rem(4)};color:${color['text.primary']};${typeCss('body')}font-weight:600}
.k0-pill{display:flex;align-items:center;box-sizing:border-box;height:${rem(48)};padding:0 ${rem(20)};border-radius:${rem(radius.pill)};
background:${color['card.bg']};border:1px solid ${color['card.border']};color:${color['text.primary']};${typeCss('body')}
font-weight:600;font-variant-numeric:tabular-nums;white-space:pre}
`;

// ---- K1 도 쓰는 작은 도구 ----

// ms 동안 fn(0..1)을 프레임마다 부른다. ms 가 0(freeze)이면 fn(1) 한 번. 장면을 떠나면 더 부르지 않는다.
export function ramp(ctx, ms, fn) {
  if (!(ms > 0)) { fn(1); return Promise.resolve(); }
  return new Promise((done) => {
    const t0 = performance.now();
    const off = ctx.eachFrame((now) => {
      if (!ctx.alive()) { off(); return; }
      const k = Math.min(1, (now - t0) / ms);
      fn(k);
      if (k >= 1) { off(); done(); }
    });
  });
}

// 열 순위(K0 값 칩, K1 핀·열 목록). shap_importance(시험 구간 전체 샷 평균 |SHAP|, 행 순서 = 큰 순) 순서이고,
// 거기 없는 피처는 features 순서로 뒤에 붙인다. shap_importance 가 없는 데이터면 day.shap 평균 절댓값 큰 순(옛 기준).
export function shapRank(data) {
  const f = data.meta.features;
  // 순위 기준. 10-07 하루 기준으로 되돌리려면 아래 두 줄만 지운다.
  const ranked = (data.shap_importance ?? []).map((r) => r.feature).filter((n) => f.includes(n));
  if (ranked.length) return [...ranked,...f.filter((n) => !ranked.includes(n))];
  const sum = f.map(() => 0);
  for (const row of data.day.shap) row.forEach((v, j) => { sum[j] += Math.abs(v); });
  return f.map((name, j) => ({ name, s: sum[j], j })).sort((a, b) => b.s - a.s || a.j - b.j).map((o) => o.name);
}

// 부품마다 SHAP 순위가 가장 높은 열 하나(순위 순). 기계 위에 붙지 않는 열(COL_PART null)은 뺀다.
export function partsByRank(rank) {
  const seen = new Map();
  for (const col of rank) {
    const p = COL_PART[col];
    if (p && !seen.has(p)) seen.set(p, col);
  }
  return [...seen].map(([part, col]) => ({ part, col }));
}

// 연출 대기. freeze(d=0)면 setTimeout 도 건너뛰어 끝 상태가 같은 작업 안에서 바로 선다.
export const pause = (ctx, ms) => (ctx.d(ms) ? ctx.wait(ms) : null);

const fmt = (v) => (v == null ? TEXT['note.11'] : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));

export default {
  id: 'K0',
  name: TEXT['scene.K0'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { meta, shots, day } = data;
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ctx.onLeave(() => style.remove());
    ui.append(footnotes(notesFor('K0'))); // 처음부터 떠 있다
    const heat = tempLegend(ctx);

    // play_date 의 열째 샷(색이 다 오른 샷): day 는 shots 안에서 이어진 구간이라 row_no 로 shots 자리를 찾는다(확률은 shots.p 에만 있다).
    const last = Math.max(0, Math.min(WARM_SHOTS, day.row_no.length) - 1);
    const row = day.row_no[last];
    const si = shots.row_no.indexOf(row);
    const p = si >= 0 ? shots.p[si] : null;
    const chips = partsByRank(shapRank(data)).slice(0, 6).map(({ part, col }) => ({
      part,
      text: TEXT[`col.${col}`], // 문구 part.value "{열 이름} {값}" 순서. 이름과 값을 따로 넘겨 굵기·색으로 나눈다
      value: fmt(day.values[col]?.[last]),
    }));

    // 0~2초: 바닥에서 솟아 맞물린다. cell_wide 에서 천천히 돈다(az +4°/s. 끝 회전은 9.6초부터 +2°/s)
    const SPIN = 4;
    w?.setAssemble(0);
    w?.setCamera('cell_wide', { side: 'right', ms: 0 });
    if (ctx.d(1)) w?.setOrbit(SPIN); // freeze·움직임 줄이기면 돌리지 않는다
    await ramp(ctx, ctx.d(dur.assemble), (k) => w?.setAssemble(k));
    if (!ctx.alive()) return; // 떠난 뒤 setOrbit 을 부르면 다음 장면의 회전을 끈다
    w?.setOrbit(0);

    // 2~5초: 형체 → 주탕 → 사출 → 응고(사이클 0 ~ 4/6). 첫 10샷의 온도를 샷 하나에 300ms 씩 넣어 색이 오른다. machine_34 로 다가간다
    w?.setCamera('machine_34', { side: 'right' });
    let shown = -1;
    await ramp(ctx, ctx.d(3000), (k) => {
      w?.setCycle(k * 4 / 6);
      const i = Math.min(last, Math.floor(k * (last + 1)));
      if (i !== shown) heat.shot(shown = i);
    });
    if (!ctx.alive()) return;

    // 5~8초: 형개·배출, 게이지가 차고 값 칩이 찍힌다
    const g = gauge(meta.threshold, { enter: true, digits: thresholdDigits(shots.p, meta.threshold) });
    ui.append(g.el);
    const fillGauge = () => g.set(p, si >= 0 ? row : null, meta.play_date);
    if (ctx.d(1)) requestAnimationFrame(fillGauge); else fillGauge(); // 한 프레임 뒤에 넣어야 막대가 차오른다(freeze 면 바로)
    if (w) { const lb = labels(w, ui, chips); ctx.onLeave(() => lb.remove()); }
    await ramp(ctx, ctx.d(1500), (k) => w?.setCycle(4 / 6 + k * 2 / 6));
    await pause(ctx, 1500);
    if (!ctx.alive()) return;

    // 8~9.6초: cell_wide 로 물러나며 제목과 알약 세 개
    w?.setCamera('cell_wide', { side: 'right' });
    const c = meta.counts ?? {};
    // 분모는 raw_labeled_rows(73,611): 받은 73,612행 중 라벨이 빈 1행은 불량인지 몰라 비율에서 뺀다(counts_note)
    const rate = c.raw_labeled_rows ? (c.raw_defects / c.raw_labeled_rows * 100).toFixed(2) : null;
    const n = (name, v) => `<span data-n="${name}">${v ?? ''}</span>`; // 값이 없으면 빈 칸
    const num = (v) => (Number.isFinite(v) ? v.toLocaleString('en-US') : null);
    const title = Object.assign(document.createElement('h1'), { className: 'k0-title tw-enter', textContent: T.title });
    const pills = document.createElement('div');
    pills.className = 'k0-pills';
    pills.innerHTML = [
      fill(T.rows, { 전체샷: n('k0-rows', num(c.raw_rows)) }),
      fill(T.defects, { 불량: n('k0-defects', num(c.raw_defects)), 불량률: n('k0-rate', rate) }),
      fill(T.test, { 시험샷: n('k0-test', num(shots.p.length)) }),
    ].map((h, i) => `<div class="k0-pill tw-enter" style="animation-delay:${(i + 1) * 300}ms">${h}</div>`).join('');
    // 알약 숫자는 받은 기록 전체다(각주 1 의 "시험 구간"과 범위가 다르다). 묶음 앞에 범위를 적는다
    const scope = Object.assign(document.createElement('div'), { className: 'k0-scope tw-enter', textContent: TEXT['k0.pill.scope'] });
    scope.style.animationDelay = '300ms';
    pills.prepend(scope);
    ui.append(title, pills);
    await pause(ctx, dur.cam); // 비행이 끝나는 9.6초에 끝 상태(ready). 월드는 비행 중에 돌리지 않는다
    // 끝 회전(규격 2.5): 도착 뒤 4초 동안 +2°/s(합 8°). ready 뒤의 움직임이라 기다리지 않는다
    if (!ctx.alive() || !ctx.d(1)) return;
    w?.setOrbit(SPIN / 2);
    ctx.wait(4000).then(() => { if (ctx.alive()) w?.setOrbit(0); }); // 떠난 뒤 부르면 다음 장면의 회전을 끈다
  },
};
