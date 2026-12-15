// K7 14일 결과: "임계값을 내리면 놓침은 줄고 오경보는 늘어납니다" 한 메시지.
// 점 여섯 개(경보 없음 + cost_curve 의 비용비)짜리 놓침·오경보 두 선, 고른 점의 14일 혼동행렬(ui/matrix.js)과 비율.
// 숫자는 전부 shots 에서 tally.js 로 다시 센다. 임계값은 meta.by_ratio(반올림 안 함). 막대 벽은 쓰지 않는다(setWall bars:false).
import { TEXT, notesFor } from '../text.js';
import { color, typeCss, rem, radius, dur, ease } from '../tokens.js';
import { footnotes, card } from '../ui/index.js';
import { shapeIcon, shapeSvg } from '../ui/timeline.js';
import { matrix, setRatio, ratioOf } from '../ui/matrix.js';
import { tally, matchCostCurve } from '../tally.js';
import { ramp } from './k0.js';

const T = {
  title: '임계값을 내리면 놓침은 줄고 오경보는 늘어납니다.',
  axisY: '건수',
  axisX: '→ 비용비 단계 · 오른쪽일수록 임계값이 낮음 (간격은 임계값 크기와 비례하지 않음)',
  none: '경보 없음',
  thr: '임계값 {임계값}',
  ratio: '비용비 {비용비}',
  base: ' · 기준',
  endMiss: '놓침 {n}건',
  endFalse: '오경보 {n}건',
  group: '임계값 고르기',
  head: '{일}일 전체',
  sub: ['', '샷 · '], // {샷}샷 · 임계값 0.2071 | 경보 없음
  base_rate: ['{일}일 {샷}샷 중 불량 ', '건 (', ')'], // 14일 11,717샷 중 불량 472건 (4.0%)
  tally: '집계 대조 {통과}/{전체}',
  tallyRead: '눈금 다섯 곳에서 이 브라우저가 다시 센 수를 저장된 결과표와 견줬습니다.',
  tallyFail: '대조 불일치',
};
const num = (v) => v.toLocaleString('en-US');
const fillIn = (s, v) => s.replace(/\{([^{}]+)\}/g, (_, k) => v[k] ?? '');
const around = (s) => s.split(/(\{[^{}]+\})/);
const newEl = (tag, klass, text) => Object.assign(document.createElement(tag), { className: klass ?? '', textContent: text ?? '' });

// 기준판 px(1920×1080). 그림 영역, 점 x = X0 + i × DX, 단추는 점 x 가운데 너비 192
const X0 = 176, DX = 208, Y0 = 232, Y1 = 712;
const TICK_Y = 736, TICK_W = 192, TICK_H = 64;
const WIPE_END = 0.45; // setWall 에서 기계가 다 지워지는 t(world/index.js WIPE.end)
const SVG = 'http://www.w3.org/2000/svg';

const CSS = `
#ui>.k7-title{position:absolute;left:${rem(96)};top:${rem(96)};color:${color['text.primary']};${typeCss('display')}white-space:nowrap}
#ui>.k7-graph{position:absolute;inset:0;pointer-events:none}
.k7-graph>svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.k7-graph .ay{position:absolute;left:${rem(96)};width:${rem(56)};text-align:right;color:${color['text.muted']};${typeCss('footnote')}transform:translateY(-50%)}
.k7-graph .ax{position:absolute;left:${rem(80)};top:${rem(816)};color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap}
.k7-graph .end{position:absolute;display:flex;align-items:center;gap:${rem(8)};color:${color['text.primary']};${typeCss('label')}white-space:nowrap;transform:translateY(-50%)}
.k7-graph .chip{position:absolute;box-sizing:border-box;height:${rem(28)};padding:0 ${rem(8)};display:flex;align-items:center;border-radius:${rem(radius.chip)};
background:${color['card.bg']};box-shadow:${color['card.shadow']};color:${color['text.primary']};${typeCss('label')}font-variant-numeric:tabular-nums;white-space:nowrap}
.k7-fade{transition:opacity var(--k7-fade,0ms) ${ease.out}}
#ui>.k7-ticks{position:absolute;left:0;top:${rem(TICK_Y)};width:100%;height:${rem(TICK_H)};pointer-events:none}
.k7-tick{position:absolute;top:0;width:${rem(TICK_W)};height:${rem(TICK_H)};box-sizing:border-box;display:flex;flex-direction:column;align-items:center;
justify-content:center;border:1px solid ${color['card.border']};border-radius:${rem(radius.chip)};background:${color['card.bg']};pointer-events:auto;
color:${color['text.primary']};${typeCss('label')}font-variant-numeric:tabular-nums;cursor:pointer;padding:0}
.k7-tick small{color:${color['text.muted']};${typeCss('footnote')}}
.k7-tick.on{background:${color['text.primary']};border-color:${color['text.primary']};color:${color['card.bg']}}
.k7-tick.on small{color:${color['card.bg']}}
.k7-tick:focus-visible{outline:none;box-shadow:0 0 0 2px ${color['stage.bg']},0 0 0 4px ${color['ui.focus']}}
.k7-rate{margin-top:${rem(16)};color:${color['text.muted']};${typeCss('footnote')}font-variant-numeric:tabular-nums}
#ui>.k7-tally{display:flex;align-items:center;color:${color['text.secondary']};${typeCss('footnote')}white-space:nowrap;outline:none}
.k7-tally:focus-visible{box-shadow:0 0 0 2px ${color['ui.focus']}}
.k7-tally .bad{position:absolute;left:calc(100% + ${rem(8)});top:0;display:flex;align-items:center;box-sizing:border-box;height:${rem(32)};
padding:0 ${rem(12)};border-radius:${rem(radius.chip)};background:${color['badge.mock.bg']};color:${color['badge.mock.ink']};${typeCss('label')}}
.k7-tally .tip{position:absolute;left:0;bottom:calc(100% + ${rem(8)});width:${rem(360)};box-sizing:border-box;padding:${rem(16)};display:none;
white-space:normal;border-radius:${rem(radius.card)};background:${color['card.bg']};border:1px solid ${color['card.border']};
color:${color['text.primary']};${typeCss('footnote')}}
.k7-tally:hover .tip,.k7-tally:focus .tip{display:block}
`;

// 세로축 눈금: 두 선의 최댓값을 넘는 100 단위 네 칸(놓침 472·오경보 759 → 0·200·…·800)
function yAxis(maxN) {
  const step = Math.max(1, Math.ceil(maxN / 400)) * 100;
  return { top: step * 4, ticks: [0, 1, 2, 3, 4].map((k) => k * step) };
}
// 임계값 표기 자릿수: 넷째 자리부터, 그 표기 값으로 판정해도 경보가 바뀌는 샷이 없는 첫 자릿수(많아야 여섯째).
// text.js thresholdDigits 는 셋째 자리 확률 글과 견주는 규칙인데 K7 은 샷 확률을 보이지 않아 쓰지 않는다
// (그 규칙이면 비용비 20·50 이 여섯째 자리까지 늘어난다). 판정 자체는 늘 반올림 안 한 값으로 한다.
function shownDigits(ps, thr) {
  for (let d = 4; d < 6; d++) {
    const shown = +thr.toFixed(d);
    if (ps.every((p) => (p >= shown) === (p >= thr))) return d;
  }
  return 6;
}

export default {
  id: 'K7',
  name: TEXT['scene.K7'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { meta, shots, dates } = data;
    const styleEl = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(styleEl);
    ctx.onLeave(() => styleEl.remove());
    ui.append(footnotes(notesFor('K7')));

    // ---- 점 여섯: 경보 없음 + cost_curve 비용비 순서. 값은 meta.by_ratio, 셈은 tally(경보 없음은 null) ----
    const ratiosList = (data.cost_curve ?? []).map((c) => c.cost_ratio);
    const pts = [{ key: 'top', v: null }, ...ratiosList.map((r) => ({ key: String(r), r, v: meta.by_ratio?.[String(r)] }))]
      .filter((pt) => pt.v === null || Number.isFinite(pt.v));
    for (const pt of pts) {
      const t = tally(shots.p, shots.y, pt.v);
      pt.n = { tp: t.hits, fp: t.falseAlarms, fn: t.misses, tn: t.shots - t.hits - t.falseAlarms - t.misses };
      pt.thr = pt.v === null ? null : pt.v.toFixed(shownDigits(shots.p, pt.v));
    }
    const baseAt = Math.max(0, pts.findIndex((pt) => pt.v === meta.threshold));
    const last = pts.length - 1;
    const px = (i) => X0 + i * DX;
    const axis = yAxis(Math.max(0, ...pts.map((pt) => Math.max(pt.n.fn, pt.n.fp))));
    const py = (n) => Y1 - (n / axis.top) * (Y1 - Y0);

    const fades = []; // 입장 연출에서 차례로 켜는 것들
    const fadeEl = (el) => { el.classList.add('k7-fade'); fades.push(el); return el; };

    // ---- 제목 ----
    const title = fadeEl(newEl('div', 'k7-title', T.title));
    ui.append(title);

    // ---- 그래프: 보조선·축 글(HTML), 두 선·점(SVG), 선 끝 이름, 고른 점 세로선·값 칩 ----
    const graph = newEl('div', 'k7-graph');
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '0 0 1920 1080');
    svg.setAttribute('aria-hidden', 'true');
    const gridG = fadeEl(document.createElementNS(SVG, 'g'));
    const axisBox = fadeEl(newEl('div'));
    for (const n of axis.ticks) {
      gridG.insertAdjacentHTML('beforeend', `<line x1="${X0 - 16}" x2="${px(last) + 16}" y1="${py(n)}" y2="${py(n)}" stroke="${color['chart.grid']}" stroke-width="1" vector-effect="non-scaling-stroke" shape-rendering="crispEdges"/>`);
      const lab = newEl('div', 'ay', num(n));
      lab.style.top = rem(py(n));
      axisBox.append(lab);
    }
    const yName = newEl('div', 'ay', T.axisY);
    yName.style.top = rem(Y0 - 36);
    axisBox.append(yName, newEl('div', 'ax', T.axisX));

    // 첫 구간(경보 없음 → 첫 비용비)은 점선: 임계값이 아니라 경보를 아예 안 울린 상태라서
    const lineG = document.createElementNS(SVG, 'g');
    const clipId = 'k7-clip';
    lineG.setAttribute('clip-path', `url(#${clipId})`);
    const clipRect = `<clipPath id="${clipId}"><rect x="${X0 - 20}" y="0" width="${px(last) - X0 + 40}" height="1080"/></clipPath>`;
    const pathOf = (key, from, to) => pts.slice(from, to + 1).map((pt, j) => `${j ? 'L' : 'M'}${px(from + j)},${py(pt.n[key])}`).join('');
    for (const [key, hex] of [['fp', color.false], ['fn', color.miss]]) {
      const s = `fill="none" stroke="${hex}" stroke-width="3" stroke-linejoin="round"`;
      if (last >= 1) lineG.insertAdjacentHTML('beforeend', `<path d="${pathOf(key, 0, 1)}" ${s} stroke-dasharray="4 4"/>`);
      if (last >= 2) lineG.insertAdjacentHTML('beforeend', `<path d="${pathOf(key, 1, last)}" ${s}/>`);
    }
    // 점 표시: 놓침 빈 원 16(테두리 3), 오경보 세모 16. 그린 수를 data-pt 에 둔다(검증이 원본과 견준다). data-mark 는 달지 않는다
    pts.forEach((pt, i) => {
      const g = document.createElementNS(SVG, 'g');
      g.dataset.pt = pt.key;
      g.dataset.miss = String(pt.n.fn);
      g.dataset.false = String(pt.n.fp);
      g.innerHTML = shapeSvg('false', px(i), py(pt.n.fp) + 0.8, 16)
        + `<circle cx="${px(i)}" cy="${py(pt.n.fn)}" r="6.5" fill="${color['stage.bg']}" stroke="${color.miss}" stroke-width="3"/>`;
      lineG.append(g);
    });
    const selLine = document.createElementNS(SVG, 'line');
    Object.entries({ y1: Y0, y2: Y1, stroke: color['text.primary'], 'stroke-width': 1.5 }).forEach(([k, v]) => selLine.setAttribute(k, v));
    svg.innerHTML = `<defs>${clipRect}</defs>`;
    svg.append(gridG, selLine, lineG);

    // 선 끝 이름(범례를 따로 두지 않는다). 둘이 28 안으로 붙으면 위아래로 벌린다
    const ends = [['fn', 'miss', T.endMiss], ['fp', 'false', T.endFalse]].map(([key, shape, words]) => {
      const e = fadeEl(newEl('div', 'end'));
      e.append(shapeIcon(shape, 16), fillIn(words, { n: num(pts[last].n[key]) }));
      e.style.left = rem(px(last) + 16);
      return { e, y: py(pts[last].n[key]) };
    });
    if (Math.abs(ends[0].y - ends[1].y) < 28) {
      const mid = (ends[0].y + ends[1].y) / 2, up = ends[0].y <= ends[1].y ? 0 : 1;
      ends[up].y = mid - 14;
      ends[1 - up].y = mid + 14;
    }
    for (const { e, y } of ends) e.style.top = rem(y);

    const chips = { fn: newEl('div', 'chip'), fp: newEl('div', 'chip') };
    graph.append(svg, axisBox, ...ends.map((x) => x.e), chips.fn, chips.fp);
    ui.append(graph);

    // ---- 눈금 단추 여섯(radiogroup). ←/→·Home·End 로 옮기고, 장면 넘기기로 번지지 않게 막는다 ----
    const tickBox = fadeEl(newEl('div', 'k7-ticks'));
    tickBox.setAttribute('role', 'radiogroup');
    tickBox.setAttribute('aria-label', T.group);
    pts.forEach((pt, i) => {
      const b = newEl('button', 'k7-tick');
      b.type = 'button';
      b.dataset.tick = pt.key;
      b.setAttribute('role', 'radio');
      b.style.left = rem(px(i) - TICK_W / 2);
      if (pt.v === null) b.append(T.none);
      else b.append(fillIn(T.thr, { 임계값: pt.thr }), newEl('small', '', fillIn(T.ratio, { 비용비: num(pt.r) }) + (i === baseAt ? T.base : '')));
      b.addEventListener('click', () => { handMoved = true; select(i); });
      pt.btn = b;
      tickBox.append(b);
    });
    tickBox.addEventListener('keydown', (e) => {
      const go = { ArrowRight: now + 1, ArrowDown: now + 1, ArrowLeft: now - 1, ArrowUp: now - 1, Home: 0, End: last }[e.key];
      if (e.key === ' ' || e.key === 'Enter') { e.stopPropagation(); return; } // 단추 누르기만
      if (go === undefined) return;
      e.preventDefault();
      e.stopPropagation();
      handMoved = true;
      select(Math.min(last, Math.max(0, go)));
      pts[now].btn.focus();
    });
    ui.append(tickBox);

    // ---- 혼동행렬 카드(dots 없음, 칸 104 → 행렬 328) + 비율 카드 ----
    const shotsN = newEl('span', '', num(shots.p.length));
    shotsN.dataset.n = 'k7-shots';
    const thrSpan = newEl('span');
    const sub = document.createDocumentFragment();
    sub.append(shotsN, T.sub[1], thrSpan);
    const m = matrix({ head: fillIn(T.head, { 일: num(dates.length) }), sub, dots: false, cellH: 104, prefix: 'k7' });
    const mxCard = fadeEl(card({ x: 1392, y: 96, w: 480, h: 382 }));
    mxCard.append(m.el);
    ui.append(mxCard);

    const defects = shots.y.reduce((a, y) => a + (y === 1 ? 1 : 0), 0);
    const rateCard = fadeEl(card({ x: 1392, y: 494, w: 480 }));
    const rateLine = newEl('div', 'k7-rate');
    const defectsN = newEl('span', '', num(defects));
    defectsN.dataset.n = 'k7-defects';
    const rateV = newEl('span');
    rateV.dataset.n = 'k7-rate';
    setRatio(rateV, ratioOf(defects, shots.p.length));
    const [r0, r1, r2] = T.base_rate;
    rateLine.append(fillIn(r0, { 일: num(dates.length), 샷: num(shots.p.length) }), defectsN, r1, rateV, r2);
    rateCard.append(m.ratiosEl, rateLine);
    ui.append(rateCard);

    // ---- 집계 대조: 다섯 눈금을 시작할 때 다시 세어 cost_curve 와 견준다 ----
    const tallyRes = data.cost_curve ? matchCostCurve(data) : { pass: 0, total: 0 };
    const tallyChip = card({ x: 48, y: 928, h: 32 }, { padding: [0, 12] });
    tallyChip.classList.add('k7-tally');
    tallyChip.tabIndex = 0;
    const words = newEl('span'); // flex 칸 끝의 빈칸이 사라지지 않게 글은 한 덩어리로
    for (const piece of around(T.tally)) {
      if (piece === '{통과}' || piece === '{전체}') {
        const s = newEl('span', '', num(piece === '{통과}' ? tallyRes.pass : tallyRes.total));
        s.dataset.n = piece === '{통과}' ? 'tally-pass' : 'tally-total';
        words.append(s);
      } else words.append(piece);
    }
    tallyChip.append(words, newEl('div', 'tip', T.tallyRead));
    if (tallyRes.total === 0 || tallyRes.pass !== tallyRes.total) tallyChip.append(newEl('div', 'bad', T.tallyFail)); // 숨기지 않는다
    ui.append(tallyChip);

    // ---- 점 하나 고르기: 세로선·값 칩·단추·행렬·비율·머리글 임계값 ----
    let now = -1, handMoved = false;
    function select(i) {
      now = i;
      const pt = pts[i];
      selLine.setAttribute('x1', px(i));
      selLine.setAttribute('x2', px(i));
      // 칩은 표시 오른쪽 14, 마지막 점이면 선 끝 이름과 겹치지 않게 왼쪽. 둘이 30 안으로 붙으면 벌린다
      const ys = { fn: py(pt.n.fn), fp: py(pt.n.fp) };
      if (Math.abs(ys.fn - ys.fp) < 30) {
        const mid = (ys.fn + ys.fp) / 2, s = ys.fn <= ys.fp ? -1 : 1;
        ys.fn = mid + s * 15;
        ys.fp = mid - s * 15;
      }
      for (const key of ['fn', 'fp']) {
        const c = chips[key];
        c.textContent = num(pt.n[key]);
        c.style.top = rem(ys[key] - 14);
        c.style.left = i === last ? '' : rem(px(i) + 14);
        c.style.right = i === last ? rem(1920 - px(i) + 14) : '';
      }
      thrSpan.textContent = pt.v === null ? T.none : fillIn(T.thr, { 임계값: pt.thr });
      m.set(pt.n);
      pts.forEach((q, j) => {
        q.btn.classList.toggle('on', j === i);
        q.btn.setAttribute('aria-checked', String(j === i));
        q.btn.tabIndex = j === i ? 0 : -1;
      });
    }

    // ---- 입장 ----
    const show = (els, on, ms) => els.forEach((el) => { el.style.setProperty('--k7-fade', `${ms}ms`); el.style.opacity = on ? '1' : '0'; });
    if (!ctx.d(1)) { // freeze·움직임 줄이기: 기계 지운 끝, 기준 점을 고른 끝 상태
      w?.setWall(WIPE_END, { bars: false });
      select(baseAt);
      m.ratios(true, 0);
      return;
    }
    // 1) 0~1200 기계가 앞에서부터 지워지고 제목이 나타난다
    show(fades, false, 0);
    select(0);
    m.ratios(true, 0);
    const clipEl = svg.querySelector(`#${clipId} rect`);
    const setReveal = (k) => clipEl.setAttribute('width', ((px(last) - X0 + 40) * k).toFixed(1));
    setReveal(0);
    selLine.style.opacity = '0';
    Object.values(chips).forEach((c) => { c.style.opacity = '0'; });
    show([title], true, dur.slow);
    await ramp(ctx, 1200, (k) => w?.setWall(k * WIPE_END, { bars: false }));
    if (!ctx.alive()) return;
    // 2) 축·보조선·단추·카드
    show([gridG, axisBox, tickBox, mxCard, rateCard], true, dur.base);
    await ctx.wait(300);
    if (!ctx.alive()) return;
    // 3) 두 선이 왼쪽에서 오른쪽으로
    await ramp(ctx, 1300, setReveal);
    if (!ctx.alive()) return;
    show(ends.map((x) => x.e), true, dur.base);
    selLine.style.opacity = '';
    Object.values(chips).forEach((c) => { c.style.opacity = ''; });
    // 4) 고른 점이 경보 없음 → 비용비 1 → 5 → 10 으로 600ms 마다. 손으로 고르면 바로 멈춘다
    for (let i = 1; i <= baseAt; i++) {
      await ctx.wait(600);
      if (!ctx.alive() || handMoved) return;
      select(i);
    }
  },
};
