// K1 설비 해부: 형개에서 이어 분해 → 이름표 → 센서 핀(SHAP 순위 순) → 마우스 올림 툴팁. 끝 상태는 화면규격 2.6.
// 순위는 k0.js shapRank(shap_importance 순서)에서 받는다. 장면에 순서를 적지 않는다.
import { TEXT, notesFor, COL_PART, colsOf } from '../text.js';
import { color, typeCss, rem, radius, dur, safe } from '../tokens.js';
import { footnotes, labels, card } from '../ui/index.js';
import { ramp, pause, shapRank, partsByRank } from './k0.js';

const T = {
  title: '모델이 보는 값 15개', // 문구.md 6절
  read: '위에 있을수록 모델이 많이 기댄 값입니다.',
  basis: '시험 구간 전체에서 모델이 평균적으로 크게 기댄 순서입니다.', // k1.list.basis
  hoverTitle: '이 부품에 붙은 값',
  hoverNone: '이 부품에 붙은 값은 없습니다.',
};
// 이름표가 뜨는 순서 = 벌어지는 순서(화면규격 3.2·3.5 지연 표, 14개). 데이터가 아니라 규격의 연출 순서다.
const LABEL_ORDER = ['base', 'fixed_platen', 'moving_platen', 'die_top', 'biscuit', 'die_bottom', 'cooling', 'toggle',
  'tiebars', 'sleeve', 'plunger', 'shot_cylinder', 'ladle', 'conveyor'];
const HOVER_PX = 40; // 앵커에서 이만큼(기준판 px) 안이면 그 부품에 올린 것으로 본다
const TIP_W = 360;
const FOOT_TOP = 984; // 각주가 세 줄이던 때의 띠 시작(규격 2.3). 지금 K1 각주는 한 줄(띠 1032)이라 여유가 더 있다

const CSS = `
.k1-list{display:flex;flex-direction:column}
.k1-list>*{flex-shrink:0} /* 기준 줄을 더해 내용이 카드보다 약 10 길다. 줄여서 7행 설명이 8행에 겹치느니 아래 안쪽 24에 넘긴다 */
.k1-list h2{margin:0 0 ${rem(4)};color:${color['text.primary']};${typeCss('title')}}
.k1-list .k1-read{color:${color['text.muted']};${typeCss('footnote')}}
.k1-list .k1-read+.k1-read{margin-bottom:${rem(16)}}
.k1-row{display:grid;grid-template-columns:${rem(32)} ${rem(260)} 1fr;align-items:center;min-height:${rem(44)};
border-top:1px solid ${color.divider};outline:none}
.k1-row:focus-visible{box-shadow:inset 0 0 0 2px ${color['ui.focus']}}
.k1-row .r{color:${color['text.muted']};${typeCss('label')}}
.k1-row .c{color:${color['text.primary']};${typeCss('body')}}
.k1-row .p{text-align:right;color:${color['text.secondary']};${typeCss('footnote')}}
.k1-on .tw-chip{pointer-events:auto;opacity:0;transition:opacity ${dur.base}ms}
.k1-on .tw-chip.show{opacity:1}
#ui>.k1-tip{position:absolute;left:0;top:0;width:${rem(TIP_W)};pointer-events:none;display:none}
#ui>.k1-tip.show{display:block}
.k1-tip b{display:block;margin-bottom:${rem(4)};${typeCss('label')}}
.k1-tip .h{color:${color['text.secondary']};${typeCss('footnote')}}
.k1-tip .c{color:${color['text.primary']};${typeCss('footnote')}}
.k1-tip .n{margin-top:${rem(6)};color:${color['text.muted']};${typeCss('footnote')}}
`;

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const colName = (c) => TEXT[`col.${c}`] ?? c;

// 툴팁 내용: 부품 이름 → 붙은 열 이름(없으면 "없습니다") → 읽는 법 문구(text.js 의 col.<열>.note 가 있는 열만)
function tipBody(part) {
  const cols = colsOf(part);
  const box = document.createDocumentFragment();
  box.append(el('b', '', TEXT[`part.${part}`]), el('div', 'h', T.hoverTitle));
  if (cols.length) for (const c of cols) box.append(el('div', 'c', colName(c)));
  else box.append(el('div', 'c', T.hoverNone));
  for (const c of cols) if (TEXT[`col.${c}.note`]) box.append(el('div', 'n', TEXT[`col.${c}.note`]));
  return box;
}

export default {
  id: 'K1',
  name: TEXT['scene.K1'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ui.classList.add('k1-on');
    ctx.onLeave(() => { style.remove(); ui.classList.remove('k1-on'); });
    ui.append(footnotes(notesFor('K1')));

    // 열 목록 카드: shapRank 순 15행, 읽는 법 아래에 순위 기준 한 줄(규격 2.6). 부품이 없는 열(용융온도 등)은 부품 칸이 비고 지시선도 없다.
    const rank = shapRank(data);
    const list = card({ x: 1328, y: 96, w: 544, h: 860 }, { enter: true });
    list.classList.add('k1-list');
    list.append(el('h2', '', T.title), el('div', 'k1-read', T.read), el('div', 'k1-read', T.basis));
    rank.forEach((c, i) => {
      const part = COL_PART[c];
      const row = el('div', 'k1-row');
      row.dataset.col = c;
      if (part) { row.dataset.part = part; row.tabIndex = 0; }
      row.append(el('span', 'r', String(i + 1)), el('span', 'c', colName(c)), el('span', 'p', part ? TEXT[`part.${part}`] : ''));
      list.append(row);
    });
    ui.append(list);

    if (!w) return;
    const pinParts = partsByRank(rank).map((o) => o.part); // 핀은 부품마다 하나, 그 부품 열 중 최고 순위 순
    const chips = labels(w, ui, LABEL_ORDER.map((part) => ({ part, text: TEXT[`part.${part}`] })));
    // 마우스 올림·포커스 툴팁. 그 부품은 월드가 ui.hoverPart 만큼 밝힌다
    const tip = card({}, { padding: 16 });
    tip.classList.add('k1-tip', 'tw-float'); // tw-float: 이름표가 이 카드를 피해 뒤집히지 않게(labels.js)
    ui.append(tip);
    let shown = null;
    const show = (part, x, y) => {
      w.setHover(part);
      if (!part) { tip.classList.remove('show'); shown = null; return; }
      if (part !== shown) { tip.replaceChildren(tipBody(part)); shown = part; }
      tip.classList.add('show');
      // 기준판(#ui)이 창 가운데 16:9 상자라 창 좌표를 판 좌표로 옮긴다(화면규격 2.8)
      const o = ui.getBoundingClientRect(); x -= o.left; y -= o.top;
      // 커서에서 (+16, +16). 오른쪽 안전선·각주 띠를 넘으면 반대쪽으로 뒤집는다(규격 2.3)
      const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      const left = x + 16 * s + tw > o.width - safe.x * s ? x - 16 * s - tw : x + 16 * s;
      const top = y + 16 * s + th > FOOT_TOP * s ? y - 16 * s - th : y + 16 * s;
      tip.style.transform = `translate(${left}px, ${top}px)`;
    };
    const nearest = (x, y) => {
      const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      let best = null, bd = HOVER_PX * s;
      const o = ui.getBoundingClientRect(); x -= o.left; y -= o.top; // 창 좌표 → 판 좌표(앵커는 판 좌표)
      for (const part of w.parts) {
        const a = w.anchor(part);
        const d = a.visible ? Math.hypot(a.x - x, a.y - y) : Infinity;
        if (d < bd) { bd = d; best = part; }
      }
      return best;
    };
    const onMove = (e) => {
      const hit = e.target.closest?.('[data-part]');
      if (hit && list.contains(hit) && document.activeElement === hit) return; // 포커스 툴팁 유지
      show(hit ? hit.dataset.part : (e.target.closest?.('.tw-card') ? null : nearest(e.clientX, e.clientY)), e.clientX, e.clientY);
    };
    const onFocus = (e) => {
      const row = e.target.closest?.('.k1-row[data-part]');
      if (!row) return;
      const r = row.getBoundingClientRect();
      const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      // show 가 x+16 에 놓으므로 카드 왼쪽 끝에서 (툴팁 너비 + 16 + 16)만큼 뺀다 → 카드와 16 띄워 왼쪽에 뜬다
      show(row.dataset.part, list.getBoundingClientRect().left - (TIP_W + 32) * s, r.top - 16 * s);
    };
    const onBlur = () => show(null);
    addEventListener('mousemove', onMove);
    list.addEventListener('focusin', onFocus);
    list.addEventListener('focusout', onBlur);
    ctx.onLeave(() => {
      removeEventListener('mousemove', onMove);
      chips.remove();
    });

    // 형개(사이클 4/6 → 5/6)에서 그대로 분해로 잇는다. die_open, 기계는 왼쪽(카드 반대편)
    w.setCamera('die_open', { side: 'right' });
    await ramp(ctx, ctx.d(600), (k) => w.setCycle(4 / 6 + k / 6));
    await ramp(ctx, ctx.d(dur.explode), (k) => w.setApart(k));
    if (!ctx.alive()) return;

    // 이름표: 벌어진 순서로 60ms 간격
    const byPart = new Map(chips.chips.map((c) => [c.dataset.part, c]));
    for (const part of LABEL_ORDER) {
      byPart.get(part)?.classList.add('show');
      await pause(ctx, 60);
      if (!ctx.alive()) return;
    }
    // 센서 핀: SHAP 순위 순으로 150ms 간격
    for (let i = 1; i <= pinParts.length; i++) {
      w.setPins(pinParts.slice(0, i));
      await pause(ctx, 150);
      if (!ctx.alive()) return;
    }
    await pause(ctx, dur.base);
  },
};
