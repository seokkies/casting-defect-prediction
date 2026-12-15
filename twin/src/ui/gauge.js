// 확률 게이지 카드(화면규격 2.4). K0·K5 가 같은 자리 (1392, 96) 480×240 에 쓴다.
// 값은 부르는 쪽이 데이터에서 넘긴다. 임계값 아래면 ui.fill, 이상이면 alarm 채움과 "경보" 꼬리표.
import { color, typeCss, rem, radius, dur, ease } from '../tokens.js';
import { TEXT, t, probText } from '../text.js';
import { card } from './index.js';

const W = 432; // 막대 길이(카드 안쪽 24 ~ 456)
const T = { shot: (row, date) => `샷 ${row.toLocaleString('en-US')} · ${date}` };

const CSS = `
.tw-gauge>*{position:absolute;margin:0}
.tw-gauge .g-title{left:${rem(24)};top:${rem(24)};width:${rem(W)};color:${color['text.secondary']};${typeCss('label')}}
.tw-gauge .g-num{left:${rem(24)};top:${rem(54)};display:flex;align-items:center;gap:${rem(12)};${typeCss('number')}}
.tw-gauge .g-tag{display:flex;align-items:center;height:${rem(32)};padding:0 ${rem(12)};border-radius:${rem(radius.chip)};
background:${color.alarm};color:${color['alarm.ink']};${typeCss('label')}}
.tw-gauge .g-thr{top:${rem(104)};white-space:nowrap;color:${color['text.muted']};${typeCss('footnote')}}
.tw-gauge .g-track{left:${rem(24)};top:${rem(134)};width:${rem(W)};height:${rem(16)};border-radius:${rem(radius.bar)};
background:${color['ui.track']};overflow:hidden}
.tw-gauge .g-fill{height:100%;width:0;border-radius:${rem(radius.bar)};background:${color['ui.fill']};
transition:width ${dur.slow}ms ${ease.out}}
.tw-gauge.alarm .g-fill{background:${color.alarm};box-shadow:inset 0 0 0 1px ${color['alarm.ink']}}
.tw-gauge .g-tick{top:${rem(126)};width:${rem(2)};height:${rem(32)};background:${color['text.primary']}}
.tw-gauge .g-axis{top:${rem(158)};color:${color['text.muted']};${typeCss('footnote')}}
.tw-gauge .g-shot{left:${rem(24)};top:${rem(192)};width:${rem(W)};color:${color['text.muted']};${typeCss('footnote')}}
`;
if (!document.getElementById('tw-gauge-css')) {
  const s = document.createElement('style');
  s.id = 'tw-gauge-css';
  s.textContent = CSS;
  document.head.append(s);
}

const div = (cls, text = '') => {
  const el = document.createElement('div');
  el.className = cls;
  el.textContent = text;
  return el;
};

// threshold 는 meta.threshold, digits 는 thresholdDigits(shots.p, threshold)(규격 2.4 임계값 자릿수).
// set(p, row_no, 날짜)로 샷을 바꾼다. p 가 null 이면 빈 게이지(숫자를 지어내지 않는다).
export function gauge(threshold, { enter = false, digits } = {}) {
  const el = card({ x: 1392, y: 96, w: 480, h: 240 }, { padding: 0, enter });
  el.classList.add('tw-gauge');
  const num = div('g-num');
  const val = document.createElement('span');
  const tag = div('g-tag', TEXT['alarm.ring']);
  num.append(val, tag);
  const thr = div('g-thr', t('gauge.threshold', { 임계값: threshold.toFixed(digits) }));
  const track = div('g-track');
  const fill = div('g-fill');
  track.append(fill);
  const tick = div('g-tick');
  const tx = 24 + W * threshold;
  tick.style.left = rem(tx - 1);
  const a0 = div('g-axis', '0');
  a0.style.left = rem(24);
  const a1 = div('g-axis', '1');
  a1.style.right = rem(24);
  const shot = div('g-shot');
  el.append(div('g-title', TEXT['gauge.label']), num, thr, track, tick, a0, a1, shot);

  // 임계값 글자는 눈금 x 에 왼쪽 정렬, 카드 오른쪽 안쪽(456)을 넘으면 눈금에 오른쪽 정렬(규격 2.4).
  // 눈금(y 126~)이 글자 줄(y 110~130)에 4px 걸쳐 첫 글자를 긋기에 6px 띄운다.
  const GAP = 6;
  const placeThr = () => {
    const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
    const over = tx + GAP + thr.offsetWidth / s > 24 + W;
    thr.style.left = over ? '' : rem(tx + GAP);
    thr.style.right = over ? rem(480 - tx + GAP) : '';
  };
  requestAnimationFrame(placeThr);
  document.fonts?.ready.then(placeThr);

  function set(p, row, date) {
    const has = typeof p === 'number' && Number.isFinite(p);
    const on = has && p >= threshold; // 경보 = p >= threshold
    val.textContent = has ? t('gauge.value', { 확률: probText(p, threshold, digits) }) : '';
    tag.style.display = on ? '' : 'none';
    el.classList.toggle('alarm', on);
    fill.style.width = has ? `${Math.min(1, Math.max(0, p)) * 100}%` : '0';
    shot.textContent = row != null ? T.shot(row, date ?? '') : '';
  }
  set(null);
  return { el, set };
}
