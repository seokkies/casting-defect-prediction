// K5 불량 예측 재생(화면규격 2.7). 재생 순서·멈춤·합계는 전부 play.js 가 data 에서 계산한다.
import { TEXT, t, notesFor, COL_PART, thresholdDigits, probText } from '../text.js';
import { color, font, typeCss, rem, radius, dur, ease } from '../tokens.js';
import { footnotes, card, labels } from '../ui/index.js';
import { gauge } from '../ui/gauge.js';
import { timeline, shapeIcon } from '../ui/timeline.js';
import { matrix, setRatio, ratioOf } from '../ui/matrix.js';
import { branch } from '../ui/branch.js';
import { tempLegend } from '../ui/legend.js';
import { planFromData } from '../play.js';

const T = { // design/문구.md 7절, 멈춤 카드 제목은 화면규격 2.7
  defect: TEXT['k5.stamp.defect'],
  good: TEXT['k5.stamp.good'],
  summary: '샷 {순번}에서 모델이 기댄 값 · {열 이름 1} · {열 이름 2} · {열 이름 3}', // k5.stop.summary
  axis: '샷 순번', // k5.axis
  shot: '샷 {순번}', // k5.shot
  first: { hit: '첫 적중', false: '첫 오경보', miss: '첫 놓침' },
  stopAlarm: '경보 · 이 샷의 불량 확률 {확률}', // k5.stop.alarm
  stopMiss: '경보 없이 지나간 샷 · 불량 확률 {확률}', // k5.stop.miss
  wait: '실제 결과는 세 샷 뒤에 보여 줍니다.', // k5.wait
  reveal: { hit: '실제 결과 불량 · 적중', false: '실제 결과 양품 · 오경보', miss: '실제 결과 불량 · 놓침' }, // k5.reveal.*
  shapTitle: '모델이 기댄 값 상위 3개', // k5.shap.title
  pause: '일시정지', play: '재생', resume: '계속', // k5.btn.*
  slow: '처음 세 샷 · 느리게', // k5.speed.slow
  step: '초당 {속도}샷', // k5.speed.step
  unit: '샷/초', // 화면규격 2.7 조작
  endShots: '{샷}샷', // 혼동행렬 머리글 둘째 줄
  endAll: ['{일수}일 전체 · 재현율 ', ' · 정밀도 '], // k5.end.all, 카드 맨 아래 비교 줄
};
const fill = (s, v) => s.replace(/\{([^{}]+)\}/g, (_, k) => v[k] ?? '');
const SLOW_SHOTS = 3, SLOW_MS = 4000; // 처음 세 샷은 샷 하나에 약 4초
const SPEEDS = [1, 10, 30]; // 샷/초. 기본 10
const HOLD_MS = 5000; // 멈춤 한 번을 보여 주는 시간(일시정지 시간은 빼고 센다)
const KIND = { hit: 'hit', miss: 'miss', false_alarm: 'false', normal: 'ok' }; // play.js 결과 → data-mark 값
const CELL = { hit: 'tp', false_alarm: 'fp', miss: 'fn', normal: 'tn' }; // play.js 결과 → 혼동행렬 칸
const BOARD = { play: { y: 352, h: 436 }, end: { y: 96, h: 692 } }; // 갈래 판 ↔ 혼동행렬, 같은 카드(화면규격 2.7)

const CSS = `
#ui>.k5-conv{position:absolute;left:0;top:0;display:flex;flex-direction:column-reverse;gap:${rem(4)};pointer-events:none}
.k5-conv span{display:flex;align-items:center;box-sizing:border-box;height:${rem(28)};padding:0 ${rem(6)};border-radius:${rem(radius.chip)};
white-space:nowrap;${typeCss('label')}}
.k5-conv .tag{background:${color.alarm};color:${color['alarm.ink']}}
.k5-conv .stamp{background:${color['card.bg']};color:${color['stamp.defect']};border:1px solid ${color['stamp.defect']}}
.k5-conv .stamp.good{color:${color['stamp.good']};border-color:${color['stamp.good']}}
.k5-stop{max-height:${rem(240)};overflow:hidden}
.k5-stop.open{max-height:${rem(480)}}
.k5-stop .h{display:flex;align-items:center;gap:${rem(10)}}
.k5-stop .h b{${typeCss('title')}}
.k5-stop .h small{margin-left:auto;color:${color['text.muted']};${typeCss('footnote')}}
.k5-stop .b{color:${color['text.secondary']};${typeCss('body')}}
.k5-stop .f{color:${color['text.muted']};${typeCss('footnote')}}
.k5-stop .s{margin:${rem(8)} 0 ${rem(4)};color:${color['text.secondary']};${typeCss('label')}}
.k5-shap{display:grid;grid-template-columns:${rem(24)} 1fr auto;align-items:center;column-gap:${rem(8)};height:${rem(72)}}
.k5-shap .r{color:${color['text.muted']};${typeCss('label')}}
.k5-shap .c{display:flex;flex-direction:column;min-width:0}
.k5-shap .c span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k5-shap .c span:first-child{${typeCss('body')}}
.k5-shap .c .k{margin-right:${rem(8)};color:${color['text.secondary']};font-weight:${font.body.weight}}
.k5-shap .c b{font-weight:${font.number.weight}}
.k5-shap .c span+span{color:${color['text.secondary']};${typeCss('footnote')}}
.k5-shap .v{display:flex;flex-direction:column;align-items:flex-end;gap:${rem(6)};width:${rem(160)};${typeCss('label')}}
.k5-shap .v i{display:block;height:${rem(8)};border-radius:${rem(4)};background:${color['text.secondary']}}
#ui>.k5-ctl{position:absolute;left:${rem(48)};top:${rem(812)};height:${rem(44)};display:flex;align-items:center;isolation:isolate}
.k5-ctl::before{content:'';position:absolute;inset:${rem(-8)};z-index:-1;border-radius:${rem(8)};background:${color['foot.bg']}} /* 타임라인 띠와 같다: 클로즈업에서 짙은 기계 위의 "처음 세 샷 · 느리게"가 읽히게 */
.k5-ctl button{box-sizing:border-box;height:${rem(44)};margin:0;padding:0;border:1px solid ${color['card.border']};background:${color['card.bg']};
color:${color['text.primary']};${typeCss('label')}cursor:pointer;font-variant-numeric:tabular-nums}
.k5-ctl button:focus-visible{outline:2px solid ${color['ui.focus']};outline-offset:2px}
.k5-ctl .k5-play{width:${rem(44)};margin-right:${rem(16)};border-radius:${rem(radius.chip)};display:flex;align-items:center;justify-content:center}
.k5-ctl .k5-play svg{width:${rem(20)};height:${rem(20)}}
.k5-ctl .k5-speed{width:${rem(64)};border-radius:0}
.k5-ctl .k5-speed+.k5-speed{border-left:0}
.k5-ctl .grp{display:flex}
.k5-ctl .k5-speed:first-child{border-radius:${rem(radius.chip)} 0 0 ${rem(radius.chip)}}
.k5-ctl .k5-speed:last-child{border-radius:0 ${rem(radius.chip)} ${rem(radius.chip)} 0}
.k5-ctl .k5-speed[aria-pressed=true]{background:${color['text.primary']};color:${color['stage.bg']}}
.k5-ctl .u{margin-left:${rem(8)};color:${color['text.muted']};${typeCss('label')}white-space:nowrap}
.k5-end .tw-rt{margin-top:${rem(24)}}
.k5-end .all{margin-top:${rem(16)};color:${color['text.muted']};${typeCss('footnote')}}
.k5-end.play .tw-rt,.k5-end.play .all{visibility:hidden}
#ui>.tw-gauge.k5-out{opacity:0;transition:opacity ${dur.base}ms ${ease.out}}
`;

const num = (v) => v.toLocaleString('en-US');
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// 샷 i 의 SHAP 절댓값 큰 순 [{col, v}]. 같으면 features 순서.
function shapOrder(data, i) {
  const row = data.day.shap[i];
  return data.meta.features.map((col, j) => ({ col, v: row[j], j }))
    .sort((a, b) => Math.abs(b.v) - Math.abs(a.v) || a.j - b.j);
}

// 열 값의 화면 글. 빈칸은 "기록 없음"(0 으로 그리지 않는다). 용탕량 빈칸 여부는 용탕량 값에서 읽는다(day.values 에 따로 없다).
function valueText(data, col, i) {
  const vals = data.day.values;
  if (col === 'molten_capacity_missing') {
    const m = vals.molten_capacity?.[i];
    return m === undefined ? TEXT['note.11'] : TEXT[`col.molten_capacity_missing.${m == null ? 'yes' : 'no'}`];
  }
  const v = vals[col]?.[i];
  return v == null ? TEXT['note.11'] : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
}

export default {
  id: 'K5',
  name: TEXT['scene.K5'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { meta } = data;
    const plan = planFromData(data);
    const { events, outcomes, row_no: rows } = plan;
    const n = outcomes.length;
    const pOf = (i) => data.shots.p[data.shots.row_no.indexOf(rows[i])];
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ctx.onLeave(() => style.remove());
    ui.append(footnotes(notesFor('K5')));
    const heat = tempLegend(ctx);
    w?.setCamera('machine_34', { side: 'right', ms: 0 });

    const digits = thresholdDigits(data.shots.p, meta.threshold);
    const g = gauge(meta.threshold, { digits });
    const tl = timeline({
      n,
      axis: n ? { left: num(rows[0]), mid: meta.play_date, right: num(rows[n - 1]) } : {},
      label: T.axis,
      valueText: (i) => fill(T.shot, { 순번: num(rows[i]) }),
      onSeek: (i) => seek(i),
      band: true,
    });
    ui.append(g.el, tl.el);

    // 벨트 칸 0·1·2 와 통 위 제품의 칩(화면규격 3.6): 경보 꼬리표는 벨트 위 경보 샷에, 라벨 도장은 공개된 제품에.
    // 한 제품에 둘이면 도장이 위(column-reverse, 32 + 4). 칸 k 에는 샷 beltShot − k, 통에는 beltShot − 3 이 있다.
    let beltShot = -1, revealed = -1; // 마지막으로 벨트에 놓인 샷, 마지막으로 공개된 샷(공개는 샷 순서대로 온다)
    let replaying = false; // jump 가 이벤트를 다시 적용하는 동안 setBelt 를 부르지 않는다(끝에 한 번 부른다)
    const isAlarm = (j) => outcomes[j] === 'hit' || outcomes[j] === 'false_alarm';
    const labelOf = (j) => (outcomes[j] === 'hit' || outcomes[j] === 'miss' ? 'defect' : 'good');
    const beltNow = () => [beltShot, beltShot - 1, beltShot - 2].filter((j) => j >= 0).map(isAlarm);
    const beltSpots = [0, 1, 2, 3].map(() => {
      const box = el('div', 'k5-conv');
      const tagEl = el('span', 'tag', TEXT['alarm.ring']);
      const stampEl = el('span', 'stamp');
      box.append(tagEl, stampEl);
      ui.append(box);
      return { box, tagEl, stampEl, where: null };
    });
    function drawChips() {
      beltSpots.forEach((spot, k) => {
        const j = beltShot - k;
        const on = j >= 0;
        spot.where = !on ? null : k < 3 ? k : labelOf(j);
        spot.tagEl.style.display = on && k < 3 && isAlarm(j) ? '' : 'none';
        const stamped = on && j <= revealed;
        spot.stampEl.style.display = stamped ? '' : 'none';
        if (stamped) {
          spot.stampEl.textContent = labelOf(j) === 'defect' ? T.defect : T.good;
          spot.stampEl.classList.toggle('good', labelOf(j) === 'good');
        }
      });
    }
    drawChips();
    if (w) {
      ctx.onLeave(w.afterDraw(() => {
        const hideBelow = 788 * Math.min(innerWidth / 1920, innerHeight / 1080);
        for (const spot of beltSpots) {
          const a = spot.where == null ? null : w.beltAnchor(spot.where);
          // 화면규격 2.7: 앵커가 조작 줄(y 788) 아래로 내려가면 칩이 타임라인·각주 위에 뜨므로 숨긴다
          spot.box.style.visibility = a?.visible && a.y <= hideBelow ? '' : 'hidden';
          if (a?.visible) spot.box.style.transform = `translate(${a.x.toFixed(1)}px, calc(${a.y.toFixed(1)}px - 100% - ${rem(12)}))`;
        }
      }));
    }

    // ---- 멈춤 카드(왼쪽 위). 멈춘 동안은 SHAP 상위 3 을 안에 펼치고(오른쪽 열은 갈래 판이 쓴다), 끝나면 요약으로 줄인다 ----
    let stopCard = null; // { i, reveal(), summary() }

    // SHAP 상위 3 줄(순위 · 열 이름 값 · 부품 · 막대 160)
    function shapRows(i) {
      const top = shapOrder(data, i).slice(0, 3);
      const max = Math.max(...top.map((o) => Math.abs(o.v))) || 1;
      return top.map((o, k) => {
        const c = el('div', 'k5-shap');
        const part = COL_PART[o.col];
        const name = el('div', 'c');
        // 문구 k5.shap.item "{열 이름} {값}" 순서. 붙여 쓰면 "온도 1 152"가 "온도 1152"로 읽혀 굵기·색으로 나눈다(K0 값 칩과 같게)
        const item = el('span');
        item.append(el('span', 'k', TEXT[`col.${o.col}`] ?? o.col), el('b', '', valueText(data, o.col, i)));
        name.append(item, el('span', '', part ? TEXT[`part.${part}`] : ''));
        const v = el('div', 'v', `${o.v >= 0 ? '+' : ''}${o.v.toFixed(2)}`);
        const bar = el('i');
        bar.style.width = rem(160 * Math.abs(o.v) / max);
        v.append(bar);
        c.append(el('div', 'r', String(k + 1)), name, v);
        return c;
      });
    }

    // 멈춘 샷 e(stop 이 달린 이벤트) 의 카드. 놓침은 멈추는 순간이 곧 공개라 처음부터 공개 상태다. open 이면 SHAP 을 펼친다.
    function showStop(e, revealed, open = false) {
      stopCard?.el.remove();
      const kind = e.stop === 'false_alarm' ? 'false' : e.stop;
      const i = e.i;
      const box = card({ x: 48, y: 96, w: 608 }, { enter: ctx.d(1) > 0 });
      box.classList.add('k5-stop');
      box.classList.toggle('open', open);
      const h = el('div', 'h');
      h.append(shapeIcon(kind, 16), el('b', '', T.first[kind]), el('small', '', fill(T.shot, { 순번: num(rows[i]) })));
      const p = probText(pOf(i), meta.threshold, digits);
      const state = el('div', 'b', revealed ? T.reveal[kind] : T.wait);
      const n9 = el('div', 'f', TEXT['note.9']);
      n9.dataset.note = '9';
      box.append(h, el('div', 'b', fill(kind === 'miss' ? T.stopMiss : T.stopAlarm, { 확률: p })), state);
      if (open) box.append(el('div', 's', T.shapTitle), ...shapRows(i), n9);
      ui.append(box);
      let short = false;
      stopCard = {
        i,
        el: box,
        reveal() { state.textContent = T.reveal[kind]; },
        // 멈춤이 끝난 뒤(끝 상태 포함) 카드를 요약으로 줄인다(규격 2.7 끝 상태): 제목 → k5.stop.summary → 문구 9.
        summary() {
          if (short) return;
          short = true;
          const names = {};
          shapOrder(data, i).slice(0, 3).forEach((o, k) => { names[`열 이름 ${k + 1}`] = TEXT[`col.${o.col}`] ?? o.col; });
          h.querySelector('small')?.remove(); // 요약이 "샷 N에서"로 시작한다
          box.classList.remove('open');
          box.replaceChildren(h, el('div', 's', fill(T.summary, { 순번: num(rows[i]), ...names })), n9);
        },
      };
    }

    // ---- 오른쪽 카드 하나: 재생 중 갈래 판, 끝에서 같은 칸이 제자리에서 2×2 혼동행렬로(화면규격 2.7) ----
    // 숫자는 shots 에서 센 값(plan)에서만. 칸 요소는 재생 중과 끝이 같이 쓴다(되감기 때 새로 만들지 않는다). 머리글이 문구 8번이다.
    const cm = (s) => ({ tp: s.hits, fp: s.falseAlarms, fn: s.misses, tn: s.shots - s.alarms - s.misses });
    const mx = matrix({ head: t('note.8', { 날짜: meta.play_date }), sub: fill(T.endShots, { 샷: num(n) }), dots: true, cellH: 146, prefix: 'k5-day' });
    mx.headEl.dataset.note = '8';
    const br = branch(mx, cm(plan.totals));
    const board = card({ x: 1392, y: BOARD.play.y, w: 480, h: BOARD.play.h });
    board.classList.add('k5-end');
    const allLine = el('div', 'all');
    const allR = el('span'), allP = el('span');
    allR.dataset.n = 'k5-all-recall';
    allP.dataset.n = 'k5-all-precision';
    setRatio(allR, ratioOf(plan.all.hits, plan.all.defects));
    setRatio(allP, ratioOf(plan.all.hits, plan.all.alarms));
    const [allA, allB] = T.endAll;
    allLine.append(fill(allA, { 일수: data.dates.length }), allR, allB, allP);
    board.append(mx.el, mx.ratiosEl, allLine, br.el);
    ui.append(board);
    const boardAt = ({ y, h }, ms) => {
      board.style.transition = ms ? `top ${ms}ms ${ease.inOut},height ${ms}ms ${ease.inOut}` : 'none';
      board.style.top = rem(y);
      board.style.height = rem(h);
    };
    let endOn = false;
    // animate 면 600ms 쉼 → 게이지·갈래 선·글 사라짐(300) → 칸이 2×2 로, 카드가 위로 커짐(650) → 머리글·비율 글(300) → 막대 자람(650).
    // 이동·떠남이면 그 자리에서 그친다(되감기가 hideEnd 로 바로 되돌린다).
    async function showEnd(animate) {
      if (endOn) return;
      endOn = true;
      const my = gen;
      const still = () => ctx.alive() && my === gen;
      if (animate) {
        if (!(await wait(600)) || !still()) return;
        g.el.classList.add('k5-out');
        br.show(false, dur.base);
        if (!(await wait(dur.base)) || !still()) return;
      }
      br.show(false);
      g.el.style.display = 'none';
      board.classList.remove('play');
      const ms = animate ? dur.slow : 0;
      boardAt(BOARD.end, ms);
      mx.layout(null, ms);
      if (animate) {
        for (const e of [mx.ratiosEl, allLine]) e.animate([{ opacity: 0 }, { opacity: 1 }], { delay: ms, duration: dur.base, easing: ease.out, fill: 'backwards' });
        if (!(await wait(ms + dur.base)) || !still()) return;
      }
      mx.ratios(true, ms);
    }
    // 처음·되감기: 움직임 없이 게이지 + 갈래 판으로 되돌린다
    function hideEnd() {
      endOn = false;
      for (const e of [mx.ratiosEl, allLine]) for (const a of e.getAnimations()) a.cancel();
      board.classList.add('play');
      boardAt(BOARD.play, 0);
      mx.layout(br.rects, 0);
      mx.ratios(false);
      br.show(true);
      g.el.classList.remove('k5-out');
      g.el.style.display = '';
    }
    hideEnd();

    // ---- 재생 상태 ----
    let cursor = 0; // 다음에 처리할 events 번호
    let alarmOn = false;
    let speed = 10;
    let paused = false;
    let skip = false; // 멈춤 보기를 끝내고 이어 가기
    let gen = 0; // 이동(seek)할 때마다 늘어 진행 중인 대기·멈춤을 무른다
    let running = false;
    let holding = false; // 멈춤을 보여 주는 중(단추가 "계속")
    let slowOff = false; // 속도를 고르면 처음 세 샷 느리게를 끝낸다

    // ---- 조작: 일시정지·속도 ----
    const ctl = el('div', 'k5-ctl');
    const runBtn = el('button', 'k5-play');
    runBtn.type = 'button';
    const speedBtns = SPEEDS.map((v) => {
      const b = el('button', 'k5-speed', String(v));
      b.type = 'button';
      b.setAttribute('aria-label', fill(T.step, { 속도: v }));
      b.addEventListener('click', () => { speed = v; slowOff = true; paused = false; sync(); });
      return b;
    });
    const unit = el('span', 'u');
    const grp = el('span', 'grp');
    grp.append(...speedBtns);
    ctl.append(runBtn, grp, unit);
    // 단추 위 Space·Enter 가 장면 넘김(window keydown)까지 가지 않게 한다.
    ctl.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); });
    runBtn.addEventListener('click', () => {
      if (holding) skip = true;
      else if (!running) seek(-1); // 끝났으면 처음부터
      else paused = !paused;
      sync();
    });
    ui.append(ctl); // 오른쪽 아래 범례 줄은 없앴다: 갈래 판의 네 칸이 모양·이름을 달고 있다
    const ICON = {
      pause: '<rect x="4" y="3" width="4" height="14" rx="1"/><rect x="12" y="3" width="4" height="14" rx="1"/>',
      play: '<path d="M5 3l12 7-12 7z"/>',
    };
    // 단추 모양·글을 상태에 맞춘다(색만이 아니라 채움과 글로 구분).
    function sync() {
      const mode = holding ? 'resume' : (!running || paused) ? 'play' : 'pause';
      runBtn.setAttribute('aria-label', T[mode]);
      runBtn.title = T[mode];
      runBtn.innerHTML = `<svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">${ICON[mode === 'pause' ? 'pause' : 'play']}</svg>`;
      const slow = !slowOff && cursorShot() < SLOW_SHOTS - 1 && running;
      speedBtns.forEach((b, k) => b.setAttribute('aria-pressed', String(!slow && SPEEDS[k] === speed)));
      unit.textContent = slow ? T.slow : T.unit;
    }
    // 지금 화면에 나온 마지막 샷 번호(없으면 -1)
    const cursorShot = () => { for (let k = cursor - 1; k >= 0; k--) if (events[k].type === 'shot') return events[k].i; return -1; };

    const setAlarm = (on) => { if (on !== alarmOn) { alarmOn = on; w?.setAlarm(on ? 'die_top' : null); } };

    // 샷 하나의 길이와 갈래 판 점 이동 시간(화면규격 2.7): min(250, 샷 간격 × 0.6). 30ms 아래(초당 30샷)와 움직임 줄이기면 0 = 바로 놓는다.
    const shotMs = (i) => (i < SLOW_SHOTS && !slowOff ? SLOW_MS : 1000 / speed);
    const moveMs = () => {
      const ms = ctx.d(1) ? Math.min(250, shotMs(beltShot) * 0.6) : 0;
      return ms < 30 ? 0 : ms;
    };

    // 이벤트 하나를 화면에 반영한다.
    function apply(e) {
      if (e.type === 'shot') {
        g.set(pOf(e.i), rows[e.i], meta.play_date);
        tl.setPos(e.i);
        setAlarm(e.alarm);
        heat.shot(e.i); // 부품 색 = 이 샷의 온도(월드가 300ms 로 따라가 초당 10샷에도 번쩍이지 않는다)
        beltShot = e.i; // 샷 끝(setCycle(1)): 새 제품이 칸 0 에 놓이고 세 샷 전 제품이 통으로 떨어진다(월드함수.md setBelt)
        if (!replaying) {
          w?.setBelt(beltNow(), e.i >= 3 ? labelOf(e.i - 3) : null);
          br.shot(e.i, e.alarm, moveMs());
        }
      } else {
        tl.add(e.i, KIND[e.outcome], rows[e.i], e.stop ?? (stopIdx.get(e.i) || null));
        revealed = e.i;
        if (stopCard?.i === e.i) stopCard.reveal();
        // 멈춘 샷(첫 적중·오경보·놓침)은 점이 칸에 닿을 때 칸을 0.8초 강조한다
        const kind = CELL[e.outcome];
        if (!replaying) br.reveal(e.i, kind, moveMs(), e.stop || stopIdx.has(e.i) ? () => br.markCell(kind) : null);
      }
      if (!replaying) drawChips();
    }
    // 타임라인 표시에 data-stop 을 달 샷: 첫 적중·첫 오경보(멈춤은 shot 이벤트, 표시는 공개 때 생긴다). 놓침은 reveal 이벤트에 stop 이 있다.
    const stopIdx = new Map();
    if (plan.stops.hit != null) stopIdx.set(plan.stops.hit, 'hit');
    if (plan.stops.false_alarm != null) stopIdx.set(plan.stops.false_alarm, 'false');

    // 샷 i 바로 뒤(그 샷 이벤트와 뒤따르는 공개까지)로 옮긴다. i < 0 이면 처음. 지나간 마지막 멈춤 카드는 남긴다.
    function jump(i) {
      tl.clear();
      tl.setPos(-1);
      let end = 0;
      if (i >= 0) {
        end = events.findIndex((e) => e.type === 'shot' && e.i === i) + 1;
        while (end < events.length && events[end].type === 'reveal') end++;
      }
      stopCard?.el.remove();
      stopCard = null;
      beltShot = revealed = -1;
      heat.shot(-1); // 샷 전에는 색이 없다. 다시 적용하는 샷이 칠한다
      replaying = true;
      for (cursor = 0; cursor < end; cursor++) apply(events[cursor]);
      replaying = false;
      drawChips();
      // 갈래 판: 네 칸은 events[0..cursor] 의 공개로 다시 세고, 대기 점은 그 시점 벨트(공개 안 된 샷)대로 놓는다
      const got = { tp: 0, fp: 0, fn: 0, tn: 0 };
      for (let k = 0; k < end; k++) if (events[k].type === 'reveal') got[CELL[events[k].outcome]]++;
      const pending = [];
      for (let j = revealed + 1; j <= beltShot; j++) pending.push({ i: j, alarm: isAlarm(j) });
      br.reset(got, pending);
      // 벨트는 비우고 새 상태로 한 번: 칸 셋과 통이 그 자리에 바로 놓인다
      w?.setBelt(null);
      if (beltShot >= 0) w?.setBelt(beltNow(), beltShot >= 3 ? labelOf(beltShot - 3) : null);
      const last = events.slice(0, end).filter((e) => e.stop).pop();
      if (last) {
        const revealed = last.stop === 'miss' || events.slice(0, end).some((e) => e.type === 'reveal' && e.i === last.i);
        showStop(last, revealed);
        stopCard.summary();
      }
      hideEnd(); // 끝 연출 도중에 옮겨도 처음부터 다시 그린다
      if (cursor >= events.length) showEnd(false);
    }

    // 프레임마다 시간을 센다(일시정지 동안은 안 센다). ms 가 함수면 프레임마다 다시 읽는다(도중에 속도를 바꿔도 바로 따른다). 다 차면 true, 이동·장면 떠남·이어 가기면 false.
    // 샷 대기(carry=true)는 남은 시간을 다음 샷으로 넘긴다: 프레임보다 짧은 샷(30샷/초)도 제 속도로 간다.
    let carry = 0;
    const wait = (ms, onK, useCarry = false) => {
      const len = () => (typeof ms === 'function' ? ms() : ms);
      if (useCarry && carry >= len()) { carry -= len(); onK?.(1); return Promise.resolve(true); }
      return new Promise((done) => {
        const my = gen;
        let tPrev = performance.now(), spent = useCarry ? carry : 0;
        carry = 0;
        skip = false;
        const off = ctx.eachFrame((now) => {
          const end = (v) => { off(); done(v); };
          if (!ctx.alive() || my !== gen) return end(false);
          if (skip) { skip = false; return end(false); }
          if (!paused) spent += Math.min(100, Math.max(0, now - tPrev));
          tPrev = now;
          const k = Math.min(1, spent / len());
          onK?.(k);
          if (k >= 1) { if (useCarry) carry = spent - len(); end(true); }
        });
      });
    };

    // 멈춤 값 칩과 부품 밝힘(화면규격 2.7). 멈춘 동안만 있고, 다음 멈춤·장면 떠남이 앞의 것을 지운다
    let stopMark = null;
    const clearMark = () => { stopMark?.remove(); stopMark = null; };
    ctx.onLeave(clearMark);

    // 세 번 멈춤: 경보 링(경보 샷만), SHAP 1위 부품 클로즈업, SHAP 상위 3 을 펼친 멈춤 카드. 갈래 판은 그대로 두고 멈춘 샷의 점을 0.8초 키운다.
    async function doStop(e) {
      const my = gen;
      const i = e.i;
      showStop(e, e.stop === 'miss', true);
      br.flash(i, !ctx.d(1));
      // 클로즈업은 SHAP 순위가 가장 높은, 기계 위 부품에 붙은 열의 부품(mold_temperature 등 부품 없는 열은 건너뛴다)
      const top1 = shapOrder(data, i).find((o) => COL_PART[o.col]);
      const part = top1 && COL_PART[top1.col];
      clearMark();
      let mine = null;
      if (w && part) {
        // 클로즈업이 넓어 어느 부품인지 값 칩(K0 값 칩과 같은 조각)과 밝기로 짚는다
        const chip = labels(w, ui, [{ part, text: TEXT[`col.${top1.col}`] ?? top1.col, value: valueText(data, top1.col, i) }]);
        w.setHover(part);
        stopMark = mine = { remove() { chip.remove(); w.setHover(null); } };
        await w.setCamera('part_close', { part });
      }
      if (ctx.alive() && my === gen) {
        holding = true; sync();
        await wait(HOLD_MS);
        holding = false; sync();
      }
      if (mine && stopMark === mine) clearMark();
      if (!ctx.alive() || my !== gen) return;
      stopCard?.summary();
      w?.setCamera('machine_34', { side: 'right' });
    }

    function seek(i) {
      gen++;
      holding = false;
      carry = 0;
      jump(i);
      w?.setCamera('machine_34', { side: 'right' });
      if (!running) run();
      sync();
    }

    async function run() {
      running = true;
      sync();
      while (cursor < events.length && ctx.alive()) {
        const my = gen;
        const e = events[cursor];
        if (e.type === 'shot') {
          await wait(() => shotMs(e.i), (k) => w?.setCycle(k), true);
          if (!ctx.alive()) break;
          if (my !== gen) continue; // 이동했다: 바뀐 cursor 에서 다시
        }
        apply(e);
        cursor++;
        if (e.type === 'shot' && e.i === SLOW_SHOTS - 1) sync();
        if (e.stop) await doStop(e);
      }
      running = false;
      sync();
      if (ctx.alive() && cursor >= events.length) await showEnd(ctx.d(1) > 0);
    }

    if (ctx.d(1)) await run();
    else { jump(n - 1); sync(); }
  },
};
