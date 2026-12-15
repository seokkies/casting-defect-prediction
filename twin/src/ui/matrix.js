// 혼동행렬 조각. K5 끝·갈래 판·K7 이 같이 쓴다.
// 숫자는 부르는 쪽이 데이터에서 센 { tp, fp, fn, tn } 만 받는다. 재현율·정밀도·경보·불량 수는 여기서 그 넷으로 낸다.
// 자리는 카드 안쪽(너비 432) 기준판 px. el 과 ratiosEl 은 카드가 아니다: 부르는 쪽이 card() 안에 넣는다.
import { color, typeCss, rem, ease } from '../tokens.js';
import { shapeIcon } from './timeline.js';

const W = 432;
const HEAD_H = 62, COLS_Y = 78, CELLS_Y = 112, ROW_W = 72; // 머리글 두 줄 62, 아래 16 띄워 열 머리 26, 8 띄워 칸
const CELL_X = [80, 260], CELL_W = 172, GAP = 8; // 80 + 172 + 8 + 172 = 432(카드 안쪽)
const KINDS = ['tp', 'fn', 'fp', 'tn']; // 칸 순서 = 위 왼쪽 적중, 위 오른쪽 놓침, 아래 왼쪽 오경보, 아래 오른쪽 정상 통과
const CELL = {
  tp: { name: '적중', shape: 'hit', n: 'hits' },
  fn: { name: '놓침', shape: 'miss', n: 'misses' },
  fp: { name: '오경보', shape: 'false', n: 'false' },
  tn: { name: '정상 통과', shape: 'ok', n: 'ok' },
};
const T = {
  cols: ['경보', '경보 없음'],
  rows: ['실제 불량', '실제 양품'],
  recall: '재현율', precision: '정밀도',
  recallOf: ['불량 ', '건 중 ', '건을 잡았습니다'], // 불량 {불량}건 중 {적중}건을 잡았습니다
  precisionOf: ['경보 ', '건 중 ', '건이 실제 불량이었습니다'], // 경보 {경보}건 중 {적중}건이 실제 불량이었습니다
  none: '건이라 계산하지 않습니다', // 분모가 0: "경보 0건이라 계산하지 않습니다"
  empty: '—',
};

// 점 무더기 오른쪽 −1: 점 n개 폭이 4n−1(갈래 판은 5n−1)이라 1을 더 줘야 rem 반올림에도 한 줄 36개(갈래 판)·37개(행렬)가 든다.
// 칸 테두리는 inset 그림자: border 는 축척 안 되는 1px 이 안 폭을 깎아 한 줄 점이 하나 준다.
// 이름 줄 flex-wrap: 큰 숫자(K7 "정상 통과 10,923")가 칸 폭을 넘으면 숫자가 둘째 줄 오른쪽으로 내려간다.
const CSS = `
.tw-mx{position:relative;width:${rem(W)};font-variant-numeric:tabular-nums}
.tw-mx>.hd,.tw-mx>.ch,.tw-mx>.rh{position:absolute;transition:opacity var(--mx-fade,0ms) ${ease.out} var(--mx-delay,0ms)}
.tw-mx.free>.hd,.tw-mx.free>.ch,.tw-mx.free>.rh{opacity:0;transition:none}
.tw-mx>.hd{left:0;top:0;width:100%}
.tw-mx>.hd b{display:block;${typeCss('title')}}
.tw-mx>.hd div{color:${color['text.muted']};${typeCss('label')}}
.tw-mx>.ch{top:${rem(COLS_Y)};display:flex;align-items:center;gap:${rem(8)};color:${color['text.secondary']};${typeCss('label')}}
.tw-mx>.ch i{width:${rem(8)};height:${rem(8)};background:${color.alarm};box-shadow:0 0 0 1px ${color['alarm.ink']}}
.tw-mx>.rh{left:0;width:${rem(ROW_W)};display:flex;align-items:center;color:${color['text.secondary']};${typeCss('label')}}
.tw-mx .cell{position:absolute;box-sizing:border-box;padding:${rem(12)};box-shadow:inset 0 0 0 1px ${color['card.border']};border-radius:${rem(8)};overflow:hidden}
.tw-mx.free .cell{padding:0;box-shadow:none}
.tw-mx .cell.on{box-shadow:inset 0 0 0 2px ${color['text.primary']}}
.tw-mx .nm{display:flex;flex-wrap:wrap;align-items:center;column-gap:${rem(4)};min-height:${rem(36)};white-space:nowrap;${typeCss('label')}}
.tw-mx .nm b{margin-left:auto;${typeCss('title')}}
.tw-mx .dots{display:flex;flex-wrap:wrap;gap:${rem(1)};margin:${rem(4)} ${rem(-1)} 0 0}
.tw-mx .dots i{width:${rem(3)};height:${rem(3)}}
.tw-rt{width:${rem(W)};font-variant-numeric:tabular-nums}
.tw-rt>div+div{margin-top:${rem(24)}}
.tw-rt .top{display:flex;align-items:center;height:${rem(36)};${typeCss('label')}}
.tw-rt .top b{margin-left:auto;${typeCss('title')}}
.tw-rt .of{color:${color['text.secondary']};${typeCss('footnote')}}
.tw-rt .bar{height:${rem(8)};margin-top:${rem(4)};border-radius:${rem(4)};background:${color['ui.track']};overflow:hidden}
.tw-rt .bar i{display:block;height:100%;width:0;background:${color['text.primary']};transition:width var(--mx-grow,0ms) ${ease.out}}
`;
if (!document.getElementById('tw-mx-css')) {
  const s = document.createElement('style');
  s.id = 'tw-mx-css';
  s.textContent = CSS;
  document.head.append(s);
}

const num = (v) => v.toLocaleString('en-US');
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// 비율 한 자리: 보이는 글은 소수 한 자리 퍼센트 = round(v × 1000) / 10. 검증도 같은 규칙으로 본다.
export const pctText = (v) => (v == null ? T.empty : `${(Math.round(v * 1000) / 10).toFixed(1)}%`);
// 비율 표식 하나를 채운다: data-n 은 만들 때, data-v 는 반올림 안 한 0~1, 분모가 0 이면 "null" 과 "—".
export function setRatio(span, v) {
  span.dataset.v = v == null ? 'null' : String(v);
  span.textContent = pctText(v);
}
export const ratioOf = (a, b) => (b > 0 ? a / b : null);

// opts: head 머리글 첫 줄 글, sub 둘째 줄(글 또는 Node, 없으면 줄 없음), dots 점 무더기(K5 true, K7 false),
//   cellH 칸 높이(K5 146), prefix 표식 이름 앞(K5 'k5-day', K7 'k7' → `${prefix}-hits|false|misses|ok|alarms|recall|precision`).
// 돌려주는 것
//   el 행렬(머리글·열 머리·행 머리·칸 넷), ratiosEl 재현율·정밀도 두 덩이(K5 는 같은 카드, K7 은 따로 카드에 넣는다)
//   headEl·subEl 머리글 두 줄(문구 표식·글 바꾸기용), cells { tp, fp, fn, tn } 칸 요소
//   set({ tp, fp, fn, tn }) 숫자·점·비율을 다시 쓴다(점은 모자라면 붙이고 넘치면 뗀다)
//   ratios(on, ms) 비율 막대를 ms 동안 값까지 자라게(on) 또는 0 으로
//   layout(rects, ms) rects 가 null 이면 2×2 행렬, { tp: {x, y, w, h}, … } 면 그 자리(머리글·열·행 머리 숨김, 칸 테두리·안쪽 없음).
//     ms 동안 칸이 옮기고, 행렬로 올 때는 그 뒤 머리글이 300ms 에 나타난다. ms 0 이면 바로
//   mark(kind, on) 칸 강조(테두리 2px text.primary)
export function matrix({ head, sub, dots = true, cellH = 146, prefix }) {
  const root = el('div', 'tw-mx');
  const hd = el('div', 'hd');
  const headEl = el('b', '', head);
  hd.append(headEl);
  let subEl = null;
  if (sub != null) {
    subEl = el('div');
    subEl.append(sub);
    hd.append(subEl);
  }
  const cols = T.cols.map((t, k) => {
    const c = el('div', 'ch');
    if (k === 0) c.append(el('i'));
    c.append(t);
    c.style.left = rem(CELL_X[k]);
    return c;
  });
  const rowEls = T.rows.map((t, k) => {
    const r = el('div', 'rh', t);
    r.style.top = rem(CELLS_Y + k * (cellH + GAP));
    r.style.height = rem(cellH);
    return r;
  });
  root.append(hd, ...cols, ...rowEls);

  const cells = {}, counts = {}, piles = {};
  for (const k of KINDS) {
    const c = el('div', 'cell');
    const nm = el('div', 'nm');
    counts[k] = el('b');
    counts[k].dataset.n = `${prefix}-${CELL[k].n}`;
    nm.append(shapeIcon(CELL[k].shape, 16), CELL[k].name, counts[k]);
    c.append(nm);
    if (dots) {
      piles[k] = el('div', 'dots');
      piles[k].setAttribute('aria-hidden', 'true');
      c.append(piles[k]);
    }
    cells[k] = c;
    root.append(c);
  }

  // 재현율·정밀도. 문장 속 숫자도 set 이 채운다. 정밀도 문장의 경보 수에 `${prefix}-alarms`.
  const ratiosEl = el('div', 'tw-rt');
  const block = (name, key) => {
    const b = el('div');
    const top = el('div', 'top', name);
    const v = el('b');
    v.dataset.n = `${prefix}-${key}`;
    top.append(v);
    const of = el('div', 'of');
    const bar = el('div', 'bar');
    const fill = el('i');
    bar.append(fill);
    b.append(top, of, bar);
    ratiosEl.append(b);
    return { v, of, fill };
  };
  const rec = block(T.recall, 'recall');
  const pre = block(T.precision, 'precision');
  const alarms = el('span');
  alarms.dataset.n = `${prefix}-alarms`;

  // of: 문장 칸, parts: [앞, 가운데, 뒤], base: 분모(앞 숫자) 글 또는 Node, tp: 적중 수
  const sentence = (of, parts, base, baseN, tp) => {
    of.replaceChildren(parts[0], base, ...(baseN > 0 ? [parts[1], num(tp), parts[2]] : [T.none]));
  };
  let on = false, last = { recall: null, precision: null };
  const grow = () => {
    rec.fill.style.width = on && last.recall != null ? `${last.recall * 100}%` : '0';
    pre.fill.style.width = on && last.precision != null ? `${last.precision * 100}%` : '0';
  };
  function set({ tp, fp, fn, tn }) {
    const v = { tp, fp, fn, tn };
    for (const k of KINDS) {
      counts[k].textContent = num(v[k]);
      const pile = piles[k];
      if (!pile) continue;
      while (pile.childElementCount < v[k]) {
        const d = el('i');
        d.style.background = color[CELL[k].shape];
        pile.append(d);
      }
      while (pile.childElementCount > v[k]) pile.lastChild.remove();
    }
    const alarmN = tp + fp, defectN = tp + fn;
    last = { recall: ratioOf(tp, defectN), precision: ratioOf(tp, alarmN) };
    setRatio(rec.v, last.recall);
    setRatio(pre.v, last.precision);
    alarms.textContent = num(alarmN);
    sentence(rec.of, T.recallOf, num(defectN), defectN, tp);
    sentence(pre.of, T.precisionOf, alarms, alarmN, tp);
    grow();
  }
  function ratios(onNow, ms = 0) {
    on = onNow;
    ratiosEl.style.setProperty('--mx-grow', `${ms}ms`);
    grow();
  }

  const gridH = CELLS_Y + 2 * cellH + GAP;
  const gridRect = (k) => {
    const j = KINDS.indexOf(k);
    return { x: CELL_X[j % 2], y: CELLS_Y + Math.floor(j / 2) * (cellH + GAP), w: CELL_W, h: cellH };
  };
  function layout(rects = null, ms = 0) {
    const tr = ms > 0 ? ['left', 'top', 'width', 'height', 'padding', 'box-shadow'].map((p) => `${p} ${ms}ms ${ease.inOut}`).join(',') : 'none';
    root.classList.toggle('free', rects != null);
    root.style.setProperty('--mx-fade', ms > 0 ? '300ms' : '0ms');
    root.style.setProperty('--mx-delay', `${ms}ms`);
    let bottom = 0;
    for (const k of KINDS) {
      const r = rects ? rects[k] : gridRect(k);
      const s = cells[k].style;
      s.transition = tr;
      Object.assign(s, { left: rem(r.x), top: rem(r.y), width: rem(r.w), height: rem(r.h) });
      bottom = Math.max(bottom, r.y + r.h);
    }
    root.style.height = rem(rects ? bottom : gridH);
  }
  const mark = (k, onNow) => cells[k].classList.toggle('on', onNow);

  layout();
  set({ tp: 0, fp: 0, fn: 0, tn: 0 });
  return { el: root, ratiosEl, headEl, subEl, cells, set, ratios, layout, mark };
}
