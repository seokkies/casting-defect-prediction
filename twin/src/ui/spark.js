// 스파크라인(화면규격 2.10): 값 배열을 샷 순서대로, show(k) 로 0..k 샷까지만 그린다.
// 빈칸(null)에서 선을 끊는다. 0 으로 잇거나 내리지 않는다. 아래 8px 은 빈칸 띠.
import { color, typeCss, rem } from '../tokens.js';

const BAND = 8, BAR = 4, DOT = 6, LONE = 2, LINE = 1.5;

// 0..k 샷의 선 토막([시작, 끝] 샷 번호), 이웃이 다 빈 샷(점만), 빈 샷 목록. 이웃은 그날 전체 기준으로 본다.
export function sparkRuns(values, k) {
  const runs = [], lone = [], gaps = [];
  let start = -1;
  const last = Math.min(k, values.length - 1);
  for (let i = 0; i <= last; i++) {
    if (values[i] == null) {
      gaps.push(i);
      if (start >= 0) runs.push([start, i - 1]);
      start = -1;
      continue;
    }
    if (start < 0) start = i;
    if (values[i - 1] == null && values[i + 1] == null) lone.push(i);
  }
  if (start >= 0) runs.push([start, last]);
  return { runs: runs.filter(([a, b]) => b > a), lone, gaps };
}

const numText = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

const CSS = `
.tw-spark{position:relative}
.tw-spark canvas{position:absolute;left:${rem(44)};top:0;right:0;bottom:0;width:calc(100% - ${rem(44)});height:100%}
.tw-spark span{position:absolute;left:0;width:${rem(36)};text-align:right;color:${color['text.muted']};${typeCss('footnote')}font-variant-numeric:tabular-nums;pointer-events:none}
.tw-spark .hi{top:0}.tw-spark .lo{bottom:${rem(BAND)}}
`;

// values: 샷 순서 값 배열(null = 빈칸). 돌려준 el 을 높이가 정해진 자리에 넣고 show(k) 를 부른다.
// asDots: 선 대신 기록된 샷마다 점(용탕량처럼 값이 몇 단뿐인 열, 규격 2.10)
export function spark(values, asDots = false) {
  if (!document.getElementById('tw-spark-css')) {
    document.head.append(Object.assign(document.createElement('style'), { id: 'tw-spark-css', textContent: CSS }));
  }
  const wrap = document.createElement('div');
  wrap.className = 'tw-spark';
  const cv = document.createElement('canvas');
  wrap.append(cv);
  const nums = values.filter((v) => v != null);
  const lo = nums.length ? Math.min(...nums) : null;
  const hi = nums.length ? Math.max(...nums) : null;
  if (hi != null) {
    // 위·아래 끝 숫자는 그 열의 그날 최댓값·최솟값
    for (const [cls, v] of [['hi', hi], ['lo', lo]]) {
      wrap.append(Object.assign(document.createElement('span'), { className: cls, textContent: numText(v) }));
    }
  }
  const g = cv.getContext('2d');
  const n = values.length;
  let key = '', w = 0, h = 0, s = 1, shown = -2;

  function show(k) {
    // 캔버스 크기는 창 크기·DPR 이 바뀔 때만 다시 잰다
    const now = `${innerWidth}x${innerHeight}x${devicePixelRatio}`;
    if (now !== key) {
      key = now;
      const dpr = devicePixelRatio || 1;
      w = cv.clientWidth; h = wrap.clientHeight;
      s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      shown = -2;
    }
    if (k === shown) return;
    shown = k;
    g.clearRect(0, 0, w, h);
    if (!n || k < 0) return;
    const band = BAND * s, r = (DOT / 2) * s;
    const xOf = (i) => (w * (i + 0.5)) / n;
    const top = r, bottom = h - band - r;
    const yOf = (v) => (hi === lo ? (top + bottom) / 2 : top + ((hi - v) / (hi - lo)) * (bottom - top));
    const { runs, lone, gaps } = sparkRuns(values, k);

    g.strokeStyle = color['text.secondary'];
    g.lineWidth = LINE * s;
    g.lineJoin = 'round';
    g.beginPath();
    for (const [a, b] of runs) {
      g.moveTo(xOf(a), yOf(values[a]));
      for (let i = a + 1; i <= b; i++) g.lineTo(xOf(i), yOf(values[i]));
    }
    g.fillStyle = color['text.secondary'];
    if (!asDots) g.stroke();
    else for (let i = 0; i <= Math.min(k, n - 1); i++) if (values[i] != null) g.fillRect(xOf(i) - s, yOf(values[i]) - s, 2 * s, 2 * s);
    for (const i of lone) { g.beginPath(); g.arc(xOf(i), yOf(values[i]), (LONE / 2) * s, 0, 7); g.fill(); }

    g.fillStyle = color['text.muted'];
    const cw = Math.max(1, w / n);
    for (const i of gaps) g.fillRect(xOf(i) - cw / 2, h - BAR * s, cw, BAR * s);

    const v = values[Math.min(k, n - 1)];
    if (v != null) {
      g.fillStyle = color['text.primary'];
      g.beginPath(); g.arc(xOf(Math.min(k, n - 1)), yOf(v), r, 0, 7); g.fill();
    }
  }
  return { el: wrap, show };
}
