// 공용 화면 조각: 각주 띠, 카드, 목업 배지, (labels.js) 앵커를 따라가는 이름표·지시선.
// 값은 tokens.js, 글은 text.js 에서만 읽는다. 자리·크기는 design/화면규격.md 2.3절(1920×1080 px → rem).
import { color, font, typeCss, rem, radius, pad, ease, dur, safe, sceneLine } from '../tokens.js';
import { TEXT, footText } from '../text.js';

export { labels } from './labels.js';

const CSS = `
html{font-size:min(calc(100vw / 120), calc(100vh / 67.5))}
html,body{background:${color['stage.bg']}}
#ui{inset:0;margin:auto;width:min(100vw,calc(100vh * 16 / 9));height:min(100vh,calc(100vw * 9 / 16))}
.tw-card{position:absolute;box-sizing:border-box;background:${color['card.bg']};border:1px solid ${color['card.border']};
box-shadow:${color['card.shadow']};border-radius:${rem(radius.card)};padding:${rem(pad.card)};color:${color['text.primary']};
${typeCss('body')}font-variant-numeric:tabular-nums}
.tw-enter{animation:tw-enter ${dur.base}ms ${ease.out} both}
@keyframes tw-enter{from{opacity:0;transform:translateY(${rem(8)})}to{opacity:1;transform:none}}
#ui>.tw-foot{position:absolute;left:calc((100% - 100vw) / 2);right:calc((100% - 100vw) / 2);bottom:0;box-sizing:border-box;
padding:${rem(12)} calc(${rem(safe.x)} + (100vw - 100%) / 2);
background:${color['foot.bg']};color:${color['text.muted']};${typeCss('footnote')}font-size:max(${rem(16)},12px);line-height:1.5;pointer-events:none}
.tw-foot>div{max-width:${rem(1824)}}
#ui>.tw-chips{position:absolute;inset:0;pointer-events:none}
.tw-chip{position:absolute;left:0;top:0;display:flex;align-items:center;box-sizing:border-box;height:${rem(32)};padding:0 ${rem(12)};
border-radius:${rem(radius.chip)};background:${color['card.bg']};color:${color['text.primary']};${typeCss('label')}
white-space:nowrap;font-variant-numeric:tabular-nums}
.tw-chip .k{margin-right:${rem(8)};color:${color['text.secondary']};font-weight:${font.body.weight}}
.tw-chip b{font-weight:${font.number.weight}}
.tw-chip small{margin-left:${rem(4)};color:${color['text.muted']};${typeCss('footnote')}}
.tw-chips svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.tw-chips line{${sceneLine}}
[data-mock-badge]{display:flex;align-items:center;white-space:nowrap;
box-sizing:border-box;height:${rem(32)};padding:0 ${rem(12)};border-radius:${rem(radius.chip)};
background:${color['badge.mock.bg']};color:${color['badge.mock.ink']};${typeCss('label')}}
`;
// 캔버스(#stage)는 style.css 대로 창 전체를 덮어 16:9 가 아닌 창에서도 바탕 띠가 없다. 판 좌표는 #ui 상자 기준(월드 boxOf). 각주 띠만 창 너비로 편다.
// style.css 는 건드리지 않고 스타일은 import 할 때 한 번 넣는다. 목업 배지 자리는 공용 줄 오른쪽 칸(ui/nav.js)이 정한다.
if (!document.getElementById('tw-ui-css')) {
  const s = document.createElement('style');
  s.id = 'tw-ui-css';
  s.textContent = CSS;
  document.head.append(s);
}

// 1920×1080 기준 상자 {x, y, w, h} → 절대 위치 스타일. 없는 값은 비운다(높이는 내용대로 등).
const place = (el, { x, y, w, h } = {}) => {
  if (x != null) el.style.left = rem(x);
  if (y != null) el.style.top = rem(y);
  if (w != null) el.style.width = rem(w);
  if (h != null) el.style.height = rem(h);
  return el;
};

// 화면 아래 상시 각주 띠. 한 줄 = 문구 하나, data-note="<번호>". nums 는 text.js 의 notesFor(장면) 를 쓴다.
export function footnotes(nums) {
  const el = document.createElement('div');
  el.className = 'tw-foot';
  for (const n of nums) {
    const row = document.createElement('div');
    row.dataset.note = String(n);
    row.textContent = footText(n);
    el.append(row);
  }
  return el;
}

// 카드: card.bg·테두리·그림자·모서리 12·안쪽 24. box 는 기준판 px. enter 면 enter.card 로 나타난다(freeze 면 바로 끝 상태).
export function card(box, { padding, enter = false } = {}) {
  const el = place(document.createElement('div'), box);
  el.className = enter ? 'tw-card tw-enter' : 'tw-card';
  if (padding != null) el.style.padding = Array.isArray(padding) ? padding.map(rem).join(' ') : rem(padding);
  return el;
}

// 목업 배지. data.meta.mock 이 true 일 때만 만든다. 끄는 옵션은 두지 않는다.
export function mockBadge(data) {
  if (data?.meta?.mock !== true) return null;
  const el = document.createElement('div');
  el.setAttribute('data-mock-badge', '');
  el.textContent = TEXT['mock.badge'];
  return el;
}
