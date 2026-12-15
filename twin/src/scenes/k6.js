// K6 판단 근거: 배치는 화면규격 2.11(막대와 순위 비교를 한 표로), 글은 문구.md 10절.
// 처음 샷은 meta.k6_row_no. 막대는 day.shap 의 그 줄, 순위는 shap_vs_sql 그대로. K5 에서 고른 샷은 받지 않는다.
import { TEXT, notesFor, COL_PART, thresholdDigits, probText } from '../text.js';
import { color, typeCss, rem, dur } from '../tokens.js';
import { footnotes, card, labels } from '../ui/index.js';
import { timeline, shapeIcon } from '../ui/timeline.js';
import { planFromData } from '../play.js';
import { tempLegend } from '../ui/legend.js';
import { ramp, pause } from './k0.js';

const T = { // design/문구.md 10절(k6.*), 범례는 7절 k5.legend.*, 타임라인 축은 k5.axis·k5.shot
  title: '샷 {순번}에서 모델이 기댄 값',
  shot: '{날짜} · 불량 확률 {확률} · {결과}',
  result: { hit: '적중', false: '오경보' },
  read: '막대가 길수록 이 샷의 확률을 많이 움직인 값입니다. +는 불량 쪽, −는 양품 쪽으로 밀었습니다.',
  pick: '타임라인에서 다른 경보를 누르면 그 샷으로 바뀝니다.',
  tableTitle: '두 방법이 꼽은 순위',
  tableRead: '모델 기여 순위는 시험 구간에서 모델이 평균적으로 기댄 크기, 구간 불량률 순위는 학습 구간에서 값 구간에 따라 불량률이 벌어진 폭입니다.',
  nosql: '비교 없음',
  col: '값', shapRank: '모델 기여 순위', sqlRank: '구간 불량률 순위',
  none: '모델에 넣지 않은 열',
  extra: { top_temp3: '상금형 온도 3', bottom_temp3: '하금형 온도 3' },
  legend: { hit: '적중 · 경보, 실제 불량', false: '오경보 · 경보, 실제 양품' },
  axis: '샷 순번',
  axisShot: '샷 {순번}',
};
const fillIn = (s, v) => s.replace(/\{([^{}]+)\}/g, (_, k) => v[k] ?? '');
const num = (v) => v.toLocaleString('en-US');
const valText = (v) => (v == null ? TEXT['note.11'] : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));
const signed = (v) => (v < 0 ? '−' : '+') + Math.abs(v).toFixed(2);

const BAR_W = 128, STAGGER = 120, ORBIT_MS = 4000, CLOSE_HOLD = 3000;
const EXTRA_ROWS = ['top_temp3', 'bottom_temp3']; // 화면규격 2.11 "모델에 없는 두 행"

const CSS = `
.k6-card{display:flex;flex-direction:column}
.k6-card .ttl{color:${color['text.primary']};${typeCss('title')}font-variant-numeric:tabular-nums;white-space:nowrap}
.k6-card .sub{color:${color['text.muted']};${typeCss('footnote')}font-variant-numeric:tabular-nums;margin-bottom:${rem(12)}}
.k6-row{display:grid;grid-template-columns:${rem(192)} ${rem(8)} ${rem(BAR_W)} ${rem(64)} ${rem(8)} ${rem(48)} ${rem(48)};
align-items:center;height:${rem(28)}}
.k6-row.hd{height:${rem(60)};word-break:keep-all;color:${color['text.muted']};${typeCss('footnote')}line-height:${rem(20)}}
.k6-row .nm{grid-column:1;color:${color['text.primary']};${typeCss('label')}overflow:hidden}
.k6-row.hd .nm{color:inherit;font:inherit}
.k6-row .bar{grid-column:3;height:${rem(12)}}
.k6-row .bar i{display:block;box-sizing:border-box;height:100%;width:0;background:${color['text.secondary']}}
.k6-row .bar i.neg{background:none;border:1.5px solid ${color['text.secondary']}}
.k6-row .v{grid-column:4;text-align:right;color:${color['text.primary']};${typeCss('label')}font-variant-numeric:tabular-nums}
.k6-row .none{grid-column:3 / 5;color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap}
.k6-row .r1,.k6-row .r2{text-align:center;color:${color['text.secondary']};${typeCss('label')}font-variant-numeric:tabular-nums}
.k6-row .r1{grid-column:6}.k6-row .r2{grid-column:7}
.k6-row .r2.nosql{grid-column:6 / 8;color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap}
.k6-row.hd .r1,.k6-row.hd .r2{color:inherit;font:inherit;line-height:${rem(20)}}
.k6-row.ext .nm{color:${color['text.secondary']}}
.k6-card hr{margin:0;border:0;border-top:1px solid ${color.divider}}
.k6-card .read{margin-top:${rem(12)};color:${color['text.secondary']};${typeCss('footnote')}}
.k6-card .tt{margin-top:${rem(12)};color:${color['text.secondary']};${typeCss('label')}}
.k6-card .tr{color:${color['text.muted']};${typeCss('footnote')}}
#ui>.k6-pick{position:absolute;left:${rem(48)};top:${rem(812)};height:${rem(44)};display:flex;align-items:center;
color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap}
#ui>.k6-legend{position:absolute;right:${rem(1920 - 1304)};top:${rem(812)};height:${rem(44)};display:flex;align-items:center;gap:${rem(20)};
color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap}
.k6-legend span{display:flex;align-items:center;gap:${rem(6)}}
`;
const newEl = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls ?? '', textContent: text ?? '' });

export default {
  id: 'K6',
  name: TEXT['scene.K6'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { meta, day, shots } = data;
    const feats = meta.features;
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ctx.onLeave(() => style.remove());
    ui.append(footnotes(notesFor('K6')));

    // 그날 경보(적중·오경보)만. 결과는 play.js 가 p >= threshold 와 y 로 가른다.
    const plan = planFromData(data);
    const rowIdx = new Map(shots.row_no.map((r, k) => [r, k]));
    const pOf = (i) => shots.p[rowIdx.get(day.row_no[i])];
    const KIND = { hit: 'hit', false_alarm: 'false' };
    const alarmIdx = plan.outcomes.map((o, i) => (KIND[o] ? i : -1)).filter((i) => i >= 0);
    const digits = thresholdDigits(shots.p, meta.threshold);

    // 부품 색 = 고른 샷의 온도(작품 전체에서 색은 온도 하나만 뜻한다. SHAP 크기는 막대·값 칩·클로즈업이 맡는다)
    const heat = tempLegend(ctx);

    // ---- 근거 카드: 머리 → 막대 15줄(shap_importance 순서, 줄은 샷을 바꿔도 안 움직인다) → 모델에 없는 두 줄 → 읽는 법 ----
    const box = card({ x: 1328, y: 96, w: 544, h: 806 }, { padding: 24 });
    box.classList.add('k6-card');
    const title = newEl('div', 'ttl');
    title.dataset.n = 'k6-row';
    const shotLine = newEl('div', 'sub');
    const headRow = newEl('div', 'k6-row hd');
    headRow.append(newEl('div', 'nm', T.col), newEl('div', 'r1', T.shapRank), newEl('div', 'r2', T.sqlRank));
    box.append(title, shotLine, headRow);

    const rankOf = new Map((data.shap_vs_sql ?? []).map((r) => [r.variable, r]));
    const rankCells = (lineEl, variable) => {
      const r = rankOf.get(variable);
      const a = r?.shap_rank == null ? '' : String(r.shap_rank);
      const b = r?.sql_rank == null ? '' : String(r.sql_rank);
      if (r) Object.assign(lineEl.dataset, { rank: variable, shapRank: a, sqlRank: b });
      // shap_vs_sql 에 없는 열(생산 순번 등)은 두 순위 칸에 걸쳐 빈칸 대신 '비교 없음'
      lineEl.append(...(r ? [newEl('div', 'r1', a), newEl('div', 'r2', b)] : [newEl('div', 'r2 nosql', T.nosql)]));
    };
    const rowOrder = (data.shap_importance ?? []).map((r) => r.feature).filter((f) => feats.includes(f));
    for (const f of feats) if (!rowOrder.includes(f)) rowOrder.push(f); // importance 가 비면 features 순서
    const barRows = rowOrder.map((colKey) => {
      const lineEl = newEl('div', 'k6-row');
      const track = newEl('div', 'bar');
      const fillEl = newEl('i');
      track.append(fillEl);
      const v = newEl('div', 'v');
      v.dataset.bar = colKey;
      const nmEl = newEl('div', 'nm', TEXT[`col.${colKey}`] ?? colKey);
      lineEl.append(nmEl, track, v);
      rankCells(lineEl, colKey);
      box.append(lineEl);
      return { col: colKey, j: feats.indexOf(colKey), part: COL_PART[colKey] ?? null, fillEl, v };
    });
    box.append(newEl('hr'));
    for (const extraKey of EXTRA_ROWS) {
      const lineEl = newEl('div', 'k6-row ext');
      lineEl.append(newEl('div', 'nm', T.extra[extraKey]), newEl('div', 'none', T.none));
      rankCells(lineEl, extraKey);
      box.append(lineEl);
    }
    box.append(newEl('div', 'read', T.read), newEl('div', 'tt', T.tableTitle), newEl('div', 'tr', T.tableRead));
    ui.append(box);

    // ---- 고르기 줄과 경보만 그린 타임라인 ----
    const n = day.row_no.length;
    const pickLine = newEl('div', 'k6-pick', T.pick);
    const legendRow = newEl('div', 'k6-legend');
    for (const k of ['hit', 'false']) {
      const legendItem = newEl('span');
      legendItem.append(shapeIcon(k, 16), T.legend[k]);
      legendRow.append(legendItem);
    }
    const pickTl = timeline({
      n,
      width: 1256,
      axis: n ? { left: num(day.row_no[0]), mid: meta.play_date, right: num(day.row_no[n - 1]) } : {},
      label: T.axis,
      valueText: (i) => fillIn(T.axisShot, { 순번: num(day.row_no[i]) }),
      // 누르면 가장 가까운 경보(같으면 앞쪽), ←/→ 는 앞뒤 경보
      onSeek: (i) => {
        if (!alarmIdx.length) return;
        const near = alarmIdx.reduce((a, b) => (Math.abs(b - i) < Math.abs(a - i) ? b : a));
        chooseAlarm(near);
      },
      onStep: (dir) => {
        const k = alarmIdx.indexOf(shownIdx) + dir;
        if (k >= 0 && k < alarmIdx.length) chooseAlarm(alarmIdx[k]);
      },
    });
    ui.append(pickLine, legendRow, pickTl.el);
    const drawMarks = () => {
      pickTl.clear();
      for (const i of alarmIdx) pickTl.add(i, KIND[plan.outcomes[i]], day.row_no[i], null, i === shownIdx ? 16 : 10);
      pickTl.setPos(shownIdx);
    };

    // ---- 샷 i 를 카드·칩·부품 색에 ----
    let shownIdx = -1, gen = 0, chips = null, mag = [];
    const clearChips = () => { chips?.remove(); chips = null; };
    ctx.onLeave(clearChips);
    // 막대 r 을 k(0..1)만큼 그린다
    const drawBar = (r, k) => {
      barRows[r].fillEl.style.width = `${(mag[r] * k * 100).toFixed(2)}%`;
    };
    const shapRow = () => day.shap[shownIdx];
    // |SHAP| 상위 3열 가운데 부품이 있는 열만 값 칩(부품이 없는 열은 칩 없음)
    const showChips = () => {
      clearChips();
      if (!w || shownIdx < 0) return;
      const top3 = [...barRows].sort((a, b) => Math.abs(shapRow()[b.j]) - Math.abs(shapRow()[a.j]) || a.j - b.j).slice(0, 3);
      const items = top3.filter((b) => b.part).map((b) => ({ part: b.part, text: TEXT[`col.${b.col}`], value: valText(day.values[b.col]?.[shownIdx]) }));
      if (items.length) chips = labels(w, ui, items);
    };
    // 클로즈업 부품: SHAP 1위 열의 부품, 부품이 없으면 부품이 있는 다음 열(K5 멈춤과 같은 규칙)
    const topPart = () => barRows.filter((b) => b.part)
      .sort((a, b) => Math.abs(shapRow()[b.j]) - Math.abs(shapRow()[a.j]) || a.j - b.j)[0]?.part ?? null;

    function select(i) {
      shownIdx = i;
      const shapVals = shapRow();
      const maxAbs = Math.max(...barRows.map((b) => Math.abs(shapVals[b.j])));
      mag = barRows.map((b) => (maxAbs > 0 ? Math.abs(shapVals[b.j]) / maxAbs : 0));
      heat.shot(i);
      barRows.forEach((b, r) => {
        const v = shapVals[b.j];
        b.v.dataset.v = String(v);
        b.v.textContent = signed(v);
        b.fillEl.classList.toggle('neg', v < 0);
        drawBar(r, 0);
      });
      title.textContent = fillIn(T.title, { 순번: num(day.row_no[i]) });
      shotLine.textContent = fillIn(T.shot, {
        날짜: meta.play_date, 확률: probText(pOf(i), meta.threshold, digits), 결과: T.result[KIND[plan.outcomes[i]]],
      });
      drawMarks();
    }
    // 막대가 자란다. stagger 가 있으면 위에서 아래로 하나씩(처음), 없으면 같이(다른 경보를 고를 때). freeze 면 바로 끝.
    async function grow(stagger) {
      const myGen = gen;
      const growMs = (barRows.length - 1) * stagger + dur.base;
      await ramp(ctx, ctx.d(growMs), (k) => {
        if (myGen !== gen) return;
        const t = k * growMs;
        barRows.forEach((_, r) => drawBar(r, Math.min(1, Math.max(0, (t - r * stagger) / dur.base))));
      });
    }
    let showChipsNow = false; // 칩은 클로즈업 때부터
    function chooseAlarm(i) {
      if (i === shownIdx) return;
      gen++;
      select(i);
      if (showChipsNow) showChips();
      grow(0);
    }

    w?.setCamera('machine_34', { side: 'right', ms: 0 });
    const k6row = day.row_no.indexOf(meta.k6_row_no);
    const firstIdx = k6row >= 0 ? k6row : alarmIdx[0] ?? -1;
    if (firstIdx < 0) { title.textContent = ''; return; } // 데이터가 없으면 빈 카드
    select(firstIdx);

    // freeze·움직임 줄이기: 회전·클로즈업 없이 끝 상태(막대 다 자람, 부품 색, 값 칩 셋, machine_34 az 22°)
    if (!ctx.d(1)) { barRows.forEach((_, r) => drawBar(r, 1)); showChipsNow = true; showChips(); return; }

    const tBegin = performance.now();
    w?.setOrbit(2);
    await grow(STAGGER);
    if (!ctx.alive()) return;
    await pause(ctx, Math.max(0, ORBIT_MS - (performance.now() - tBegin)));
    if (!ctx.alive()) return;
    w?.setOrbit(0);
    showChipsNow = true;
    showChips();
    const closePart = topPart();
    if (!w || !closePart) return;
    await w.setCamera('part_close', { part: closePart, side: 'right' });
    if (!ctx.alive()) return;
    await pause(ctx, CLOSE_HOLD);
    if (!ctx.alive()) return;
    await w.setCamera('machine_34', { side: 'right' });
  },
};
