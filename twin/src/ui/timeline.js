// K5 타임라인(화면규격 2.7, 1.5). x 48, y 872, 1824×92. 샷 i 의 x = 1824 × (i + 0.5) / 샷 수.
// 결과 표시는 색과 함께 모양으로도 구분한다. 표시마다 data-mark, 멈춘 샷이면 data-stop·data-row.
import { color, typeCss, rem } from '../tokens.js';

const SVG = 'http://www.w3.org/2000/svg';
const W = 1824, H = 92;
const ROWS = [10, 22, 34]; // 표시 줄 중심(882·894·906 - 872)
const OK_Y = 48, TRACK_Y = 58, TRACK_H = 4, MIN_GAP = 10;

// 결과 모양 SVG 조각. size 는 기준판 px(타임라인 10, 멈춤 카드 16). 중심 (cx, cy).
// 이름은 data-mark 값: hit 채운 원, miss 빈 원(선 2), false 채운 정삼각형(꼭짓점 위, 한 변 1.1×size), ok 점 3(size 10 기준, size 에 비례).
export function shapeSvg(kind, cx, cy, size = 10) {
  const r = size / 2;
  if (kind === 'hit') return `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${color.hit}"/>`;
  if (kind === 'miss') return `<circle cx="${cx}" cy="${cy}" r="${r - 1}" fill="none" stroke="${color.miss}" stroke-width="2"/>`;
  if (kind === 'false') {
    const a = size * 1.1, h = a * Math.sqrt(3) / 2, top = cy - h * 2 / 3, bot = cy + h / 3;
    return `<polygon points="${cx},${top.toFixed(2)} ${(cx - a / 2).toFixed(2)},${bot.toFixed(2)} ${(cx + a / 2).toFixed(2)},${bot.toFixed(2)}" fill="${color.false}"/>`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="${size * 0.15}" fill="${color.ok}"/>`;
}

// 모양 하나만 든 작은 아이콘(범례·카드용). data-mark 를 달지 않는다(검증은 타임라인 표시만 센다).
export function shapeIcon(kind, size = 10) {
  const s = document.createElement('span');
  s.setAttribute('aria-hidden', 'true');
  s.style.cssText = `display:inline-block;flex:none;width:${rem(size)};height:${rem(size)}`;
  s.innerHTML = `<svg viewBox="0 0 ${size} ${size}" width="100%" height="100%" overflow="visible">${shapeSvg(kind, size / 2, size / 2 + (kind === 'false' ? size * 0.05 : 0), size)}</svg>`;
  return s;
}

const CSS = `
.tw-tl{position:absolute;left:${rem(48)};top:${rem(872)};width:${rem(W)};height:${rem(H)};cursor:pointer;outline:none}
.tw-tl:focus-visible{box-shadow:0 0 0 2px ${color['ui.focus']};border-radius:${rem(4)}}
.tw-tl svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.tw-tl.band::before{content:'';position:absolute;inset:${rem(-8)};border-radius:${rem(8)};background:${color['foot.bg']}}
.tw-tl .ax{position:absolute;top:${rem(68)};height:${rem(24)};white-space:nowrap;color:${color['text.muted']};${typeCss('footnote')}}
`;
if (!document.getElementById('tw-tl-css')) {
  const s = document.createElement('style');
  s.id = 'tw-tl-css';
  s.textContent = CSS;
  document.head.append(s);
}

// n 샷 수, axis {left, mid, right} 축 글자, label 접근성 이름, valueText(i) 읽어 줄 글, onSeek(i) 누르거나 키로 옮길 때.
// (K6) width 기준판 너비, onStep(±1) 이 있으면 ←/→ 가 한 샷 대신 이것을 부른다(앞뒤 경보로).
// (K5) band 면 뒤에 foot.bg 바탕을 깐다: 멈춤 클로즈업에서 축 글자가 짙은 기계 위에 놓여도 읽히게.
export function timeline({ n, axis, label, valueText, onSeek, width = W, onStep, band = false }) {
  const el = document.createElement('div');
  el.className = band ? 'tw-tl band' : 'tw-tl';
  if (width !== W) el.style.width = rem(width);
  el.tabIndex = 0;
  el.setAttribute('role', 'slider');
  el.setAttribute('aria-label', label);
  el.setAttribute('aria-valuemin', '0');
  el.setAttribute('aria-valuemax', String(Math.max(0, n - 1)));
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${H}`);
  svg.innerHTML = `<rect x="0" y="${TRACK_Y}" width="${width}" height="${TRACK_H}" fill="${color.divider}"/>`
    + `<rect class="past" x="0" y="${TRACK_Y}" width="0" height="${TRACK_H}" fill="${color['text.secondary']}"/>`
    + '<g class="marks"></g>'
    + `<rect class="head" x="-1" y="${TRACK_Y + TRACK_H / 2 - 14}" width="2" height="28" fill="${color['text.primary']}" visibility="hidden"/>`;
  const past = svg.querySelector('.past'), head = svg.querySelector('.head'), marks = svg.querySelector('.marks');
  el.append(svg);
  for (const [k, txt] of Object.entries(axis)) {
    const a = document.createElement('div');
    a.className = 'ax';
    a.textContent = txt;
    if (k === 'left') a.style.left = '0';
    else if (k === 'right') a.style.right = '0';
    else { a.style.left = '50%'; a.style.transform = 'translateX(-50%)'; }
    el.append(a);
  }

  const xOf = (i) => width * (i + 0.5) / n;
  let last = ROWS.map(() => -Infinity);
  let pos = -1;

  // 결과 표시 하나. kind 는 hit|miss|false|ok. stop 이 있으면 data-stop·data-row 를 단다. size 는 모양 크기(K6 고른 샷 16).
  function add(i, kind, row, stop, size = 10) {
    const x = xOf(i);
    let y = OK_Y;
    if (kind !== 'ok') {
      let r = ROWS.findIndex((_, j) => x - last[j] >= MIN_GAP);
      if (r < 0) r = 0; // 세 줄 다 차면 첫 줄에 덮어 그린다
      last[r] = x;
      y = ROWS[r];
    }
    const g = document.createElementNS(SVG, 'g');
    g.dataset.mark = kind;
    if (stop) { g.dataset.stop = stop; g.dataset.row = String(row); }
    g.innerHTML = shapeSvg(kind, +x.toFixed(2), y, size);
    marks.append(g);
  }

  function clear() {
    marks.replaceChildren();
    last = ROWS.map(() => -Infinity);
  }

  // 재생 위치(그 샷까지 지나감). i < 0 이면 아직 시작 전.
  function setPos(i) {
    pos = i;
    const on = i >= 0;
    head.setAttribute('visibility', on ? 'visible' : 'hidden');
    head.setAttribute('x', on ? (xOf(i) - 1).toFixed(2) : '-1');
    past.setAttribute('width', on ? xOf(i).toFixed(2) : '0');
    el.setAttribute('aria-valuenow', String(Math.max(0, i)));
    if (on) el.setAttribute('aria-valuetext', valueText(i));
  }

  const clamp = (i) => Math.min(n - 1, Math.max(0, i));
  el.addEventListener('pointerdown', (e) => {
    const b = el.getBoundingClientRect();
    onSeek(clamp(Math.floor((e.clientX - b.left) / b.width * n)));
  });
  // 포커스가 타임라인에 있을 때만 ←/→ 한 샷, Shift 와 같이 10샷. 장면 넘김(window 의 ←/→)까지 가지 않게 막는다.
  el.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const dir = e.key === 'ArrowRight' ? 1 : -1;
    if (onStep) { onStep(dir); return; }
    const step = (e.shiftKey ? 10 : 1) * dir;
    onSeek(clamp(Math.max(0, pos) + step));
  });

  return { el, add, clear, setPos };
}
