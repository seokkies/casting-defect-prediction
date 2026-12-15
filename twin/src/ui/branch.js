// K5 갈래 판. 샷 하나가 점 하나: 예측 갈래(경보 / 경보 없음)의 대기 줄에 섰다가
// 세 샷 뒤 실제 결과 갈래(불량 / 양품)를 따라 네 칸 중 하나에 쌓인다.
// 네 칸은 matrix.js 의 칸 요소를 자리 모드(mx.layout(rects))로 쓴다. 숫자·점 무더기는 mx.set 이 그린다.
// 자리는 카드 안쪽(너비 432) 기준판 px. el 은 카드 안쪽 왼쪽 위(24, 24)에 겹쳐 놓는 판이다(행렬 el 뒤에 넣는다).
import { color, typeCss, rem, ease, pad } from '../tokens.js';
import { TEXT } from '../text.js';

const T = {
  predict: TEXT['k5.branch.predict'], actual: TEXT['k5.branch.actual'], result: TEXT['k5.branch.result'],
  alarm: TEXT['alarm.ring'], none: TEXT['alarm.none'], defect: TEXT['k5.stamp.defect'], good: TEXT['k5.stamp.good'],
};
const ORDER = ['tp', 'fp', 'fn', 'tn']; // 위에서부터 적중·오경보·놓침·정상 통과: 위 둘이 경보, 아래 둘이 경보 없음이라 선이 엇갈리지 않는다
const SHAPE = { tp: 'hit', fp: 'false', fn: 'miss', tn: 'ok' };
const CELL_X = 252, CELL_W = 180, TOP = 48, GAP = 12, PAIR_GAP = 20; // 경보 두 칸과 경보 없음 두 칸 사이는 조금 더 띄운다
// matrix.js 자리 모드 칸: 이름 줄 36(title 줄높이), 점 무더기 위 여백 4. 점은 3px 이면 무더기가 흐려 갈래 판에서만 4px + 사이 1,
// 점 무더기 폭 181(오른쪽 −1) 안에 한 줄 36개. 2×2 행렬로 가면 matrix.js 값(3px, 한 줄 37개)으로 돌아간다
const NAME = 36, PILE_Y = 40, PILE_DOT = 4, PITCH = 5, PER_ROW = 36;
const ENTRY_X = 12, NODE_X = 120, SPLIT_X = 176, END_X = 248;
const DOT = 6, BIG = 10, Q_GAP = 14, MARK_MS = 800;

const CSS = `
.tw-br{position:absolute;left:${rem(pad.card)};top:${rem(pad.card)};width:${rem(432)};pointer-events:none;transition:opacity var(--br-fade,0ms) ${ease.out}}
.tw-br.off{opacity:0;visibility:hidden;transition:opacity var(--br-fade,0ms) ${ease.out},visibility 0s linear var(--br-fade,0ms)}
.tw-br svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible}
.tw-br .t{position:absolute;white-space:nowrap;color:${color['text.muted']};${typeCss('footnote')}}
.tw-br .c{transform:translateX(-50%)}
.tw-br .p{position:absolute;display:flex;align-items:center;gap:${rem(8)};white-space:nowrap;color:${color['text.primary']};${typeCss('label')}}
.tw-br .p i{width:${rem(8)};height:${rem(8)};background:${color.alarm};box-shadow:0 0 0 1px ${color['alarm.ink']}}
.tw-br .d{position:absolute;width:${rem(DOT)};height:${rem(DOT)};border-radius:50%;box-shadow:0 0 0 ${rem(1.5)} ${color['card.bg']}} /* 같은 색 선 위에서도 점이 보이게 */
.tw-mx.free .dots i{width:${rem(PILE_DOT)};height:${rem(PILE_DOT)}}
.tw-mx.free .cell.on{box-shadow:none;outline:${rem(2)} solid ${color['text.primary']};outline-offset:${rem(4)}} /* 안쪽 여백 없는 칸이라 강조 테두리를 바깥에 */
`;
if (!document.getElementById('tw-br-css')) {
  const s = document.createElement('style');
  s.id = 'tw-br-css';
  s.textContent = CSS;
  document.head.append(s);
}

const div = (cls, text) => {
  const e = document.createElement('div');
  e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// 칸마다 그날 점 수 cap { tp, fp, fn, tn } 로 칸 높이를 미리 잡는다(재생 중 칸이 자라 아래 칸이 밀리지 않게).
// 정상 칸이 약 860점(24줄)을 넘으면 카드 안 높이 388 을 넘친다(10-07 은 523), 다른 날을 재생하게 되면 점 크기·카드 높이를 다시 잡는다.
export function branchRects(cap) {
  const rects = {};
  let y = TOP;
  for (const k of ORDER) {
    const h = PILE_Y + PITCH * Math.max(1, Math.ceil(cap[k] / PER_ROW));
    rects[k] = { x: CELL_X, y, w: CELL_W, h };
    y += h + (k === 'fp' ? PAIR_GAP : GAP);
  }
  return rects;
}

// mx: matrix() 가 돌려준 것, cap: 칸마다 그날 점 수.
// 돌려주는 것
//   el 판(선·글·대기 점), rects mx.layout 에 줄 칸 자리
//   shot(i, alarm, ms) 새 점이 들어와 예측 마디의 대기 줄 끝에 선다
//   reveal(i, kind, ms, onLand) 대기 줄의 점 i 가 칸 kind(tp|fp|fn|tn)로 간다. 닿는 순간 숫자 +1(onLand 는 그 뒤)
//   reset(counts, pending) 움직임 없이 그 상태로 다시 그린다(되감기). pending = [{ i, alarm }]
//   flash(i, still) 대기 점 i 를 0.8초 키운다(still 이면 크기는 그대로), markCell(kind) 칸 테두리 0.8초
//   show(on, ms) 판(선·글·점)을 ms 동안 나타내거나 감춘다. 칸은 mx 쪽이라 그대로다
// ms 가 0 이면 움직임 없이 바로 놓는다.
export function branch(mx, cap) {
  const rects = branchRects(cap);
  const H = Math.max(...ORDER.map((k) => rects[k].y + rects[k].h));
  const nameY = (k) => rects[k].y + NAME / 2;
  const yA = (nameY('tp') + nameY('fp')) / 2, yB = (nameY('fn') + nameY('tn')) / 2, yE = (yA + yB) / 2;
  const nodeY = (alarm) => (alarm ? yA : yB);

  const el = div('tw-br');
  el.style.height = rem(H);
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', `0 0 432 ${H}`);
  svg.setAttribute('aria-hidden', 'true');
  const path = (d, stroke, w) => `<path d="${d}" stroke="${stroke}" stroke-width="${w}" fill="none"/>`;
  svg.innerHTML = path(`M${ENTRY_X} ${yE} L${NODE_X} ${yA} H${SPLIT_X}`, color['alarm.line'], 2)
    + path(`M${ENTRY_X} ${yE} L${NODE_X} ${yB} H${SPLIT_X}`, color.ok, 2)
    + ORDER.map((k) => path(`M${SPLIT_X} ${nodeY(k === 'tp' || k === 'fp')} L${END_X} ${nameY(k)}`, color.leader, 1)).join('')
    + `<circle cx="${ENTRY_X}" cy="${yE}" r="5" fill="${color['card.bg']}" stroke="${color['text.primary']}" stroke-width="1.5"/>`;
  el.append(svg);

  const put = (e, x, y) => { e.style.left = rem(x); e.style.top = rem(y); el.append(e); return e; };
  put(div('t c', T.predict), 96, 0);
  put(div('t c', T.actual), 196, 0);
  put(div('t', T.result), CELL_X, 0);
  const alarmLabel = div('p');
  alarmLabel.append(document.createElement('i'), T.alarm);
  // 예측 글은 마디 왼쪽, 경보는 선 위·경보 없음은 선 아래(오른쪽 끝을 마디에 맞춘다)
  put(alarmLabel, NODE_X, yA - 34).style.transform = 'translateX(-100%)';
  put(div('p', T.none), NODE_X, yB + 8).style.transform = 'translateX(-100%)';
  // 실제 갈래 이름: 위로 가는 선(적중·놓침)은 선 위, 아래로 가는 선은 선 아래
  for (const k of ORDER) {
    const up = k === 'tp' || k === 'fn';
    const midY = (nodeY(k === 'tp' || k === 'fp') + nameY(k)) / 2;
    put(div('t c', up ? T.defect : T.good), (SPLIT_X + END_X) / 2, up ? midY - 30 : midY + 4);
  }

  const count = { tp: 0, fp: 0, fn: 0, tn: 0 }, flying = { tp: 0, fp: 0, fn: 0, tn: 0 };
  const pend = new Map(); // 샷 번호 → { el, alarm } 대기 점
  let token = 0; // reset 마다 늘어 날던 점의 도착을 무른다
  const marks = new Map(); // kind → 타이머

  const moveTo = (e, x, y, ms) => {
    e.style.transition = ms ? `left ${ms}ms ${ease.out},top ${ms}ms ${ease.out}` : 'none';
    e.style.left = rem(x - DOT / 2);
    e.style.top = rem(y - DOT / 2);
  };
  // 갈래마다 오래된 점이 맨 앞(오른쪽, 실제 갈래 쪽)
  const queue = (ms) => {
    for (const alarm of [true, false]) {
      [...pend].filter(([, d]) => d.alarm === alarm).sort((a, b) => a[0] - b[0])
        .forEach(([, d], k) => moveTo(d.el, SPLIT_X - 8 - k * Q_GAP, nodeY(alarm), ms));
    }
  };
  const newDot = (i, alarm) => {
    const e = div('d');
    e.style.background = alarm ? color['alarm.line'] : color.ok;
    el.append(e);
    pend.set(i, { el: e, alarm });
    return e;
  };

  function shot(i, alarm, ms = 0) {
    const e = newDot(i, alarm);
    moveTo(e, ENTRY_X, yE, 0);
    if (ms) e.getBoundingClientRect(); // 들어오는 점 자리를 먼저 잡아야 옮김이 보인다
    queue(ms);
  }

  function reveal(i, kind, ms = 0, onLand) {
    const d = pend.get(i);
    pend.delete(i);
    queue(ms);
    const land = () => {
      count[kind]++;
      mx.set(count);
      onLand?.();
    };
    if (!d || !ms) { d?.el.remove(); land(); return; }
    const idx = count[kind] + flying[kind]++;
    const r = rects[kind];
    const x = r.x + (idx % PER_ROW) * PITCH, y = r.y + PILE_Y + Math.floor(idx / PER_ROW) * PITCH;
    const e = d.el;
    e.style.transition = 'none';
    const size = rem(DOT);
    const a = e.animate([
      { left: e.style.left, top: e.style.top, width: size, height: size },
      { left: rem(END_X - DOT / 2), top: rem(nameY(kind) - DOT / 2), width: size, height: size, offset: 0.5 },
      { left: rem(x), top: rem(y), width: rem(PILE_DOT), height: rem(PILE_DOT), borderRadius: '0', background: color[SHAPE[kind]] },
    ], { duration: ms, easing: ease.out, fill: 'forwards' });
    const my = token;
    a.finished.then(() => {
      if (my !== token) return;
      flying[kind]--;
      e.remove();
      land();
    }, () => {});
  }

  function markCell(kind) {
    clearTimeout(marks.get(kind));
    mx.mark(kind, true);
    marks.set(kind, setTimeout(() => { mx.mark(kind, false); marks.delete(kind); }, MARK_MS));
  }

  function flash(i, still = false) {
    const d = pend.get(i);
    if (!d || still) return;
    const s = `scale(${BIG / DOT})`;
    d.el.animate([{ transform: 'none' }, { transform: s, offset: 0.2 }, { transform: s, offset: 0.8 }, { transform: 'none' }], { duration: MARK_MS });
  }

  function reset(counts, pending = []) {
    token++;
    for (const d of pend.values()) d.el.remove();
    pend.clear();
    for (const e of el.querySelectorAll('.d')) e.remove(); // 날던 점
    for (const [k, id] of marks) { clearTimeout(id); mx.mark(k, false); }
    marks.clear();
    Object.assign(count, counts);
    for (const k of ORDER) flying[k] = 0;
    mx.set(count);
    for (const { i, alarm } of pending) newDot(i, alarm);
    queue(0);
  }

  function show(on, ms = 0) {
    el.style.setProperty('--br-fade', `${ms}ms`);
    el.classList.toggle('off', !on);
  }

  return { el, rects, shot, reveal, reset, flash, markCell, show };
}
