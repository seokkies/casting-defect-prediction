// K8 직접 해 보기: 배치는 화면규격 2.13, 글은 문구.md 12절.
// 시작은 그날 평범한 정상 샷(normalStart)의 day.x. 슬라이더 넷은 shap_importance 위에서 넷, 확률은 infer.js 가 다시 낸다.
import { TEXT, notesFor, COL_PART, thresholdDigits, probText } from '../text.js';
import { color, typeCss, rem, radius } from '../tokens.js';
import { footnotes, card } from '../ui/index.js';
import { gauge } from '../ui/gauge.js';
import { infer, matchPython } from '../infer.js';
import { tempLegend, heatScale, HEAT_COL } from '../ui/legend.js';

const T = { // design/문구.md 12절
  shot: '정상 샷 {순번}에서 시작',
  read: '값을 바꾸면 이 브라우저에서 확률을 다시 계산합니다.',
  orig: '원래 값 {값}',
  keys: '← → 키로도 움직입니다.',
  pOrig: '원래 확률 {확률}',
  reset: '원래 값으로',
  check: '모델 자체검사 {통과}/{전체}',
  checkRead: '이 브라우저가 계산한 확률을 파이썬 모델이 낸 값과 샷마다 견준 결과입니다.',
  checkFail: '모델 대조 불일치',
  checkOff: '계산이 저장된 모델과 맞지 않아 슬라이더를 띄우지 않았습니다.',
};
const fillIn = (s, v) => s.replace(/\{([^{}]+)\}/g, (_, k) => v[k] ?? '');
const valText = (v) => (v == null ? TEXT['note.11'] : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));

const SL_W = 432, THUMB = 20, TRAVEL = SL_W - THUMB, BIG_STEP = 10; // 화면규격 2.13 슬라이더 하나
const CSS = `
.tw-gauge .k8-info{left:${rem(24)};top:${rem(192)};width:${rem(SL_W)};display:flex;justify-content:space-between;
color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap}
.k8-box{display:flex;flex-direction:column;gap:${rem(12)}}
.k8-box .read{color:${color['text.secondary']};${typeCss('footnote')}}
.k8-box .off{color:${color['text.secondary']};${typeCss('body')}}
.k8-sl{position:relative;height:${rem(70)}}
.k8-sl .top{display:flex;justify-content:space-between;height:${rem(26)};${typeCss('label')}}
.k8-sl .nm{color:${color['text.secondary']}}
.k8-sl .val{color:${color['text.primary']};font-variant-numeric:tabular-nums}
.k8-sl .area{position:relative;height:${rem(44)}}
.k8-sl input{-webkit-appearance:none;appearance:none;position:absolute;left:0;top:0;width:100%;height:${rem(28)};margin:0;background:none;cursor:pointer}
.k8-sl input:focus-visible{outline:none}
.k8-sl input:focus-visible::-webkit-slider-thumb{box-shadow:0 0 0 3px ${color['stage.bg']},0 0 0 5px ${color['ui.focus']}}
.k8-sl input:focus-visible::-moz-range-thumb{box-shadow:0 0 0 3px ${color['stage.bg']},0 0 0 5px ${color['ui.focus']}}
.k8-sl input::-webkit-slider-runnable-track{box-sizing:border-box;height:${rem(8)};border-radius:${rem(8)};border:1px solid ${color.leader};
background:linear-gradient(90deg,${color['ui.fill']} var(--k8f),${color['ui.track']} var(--k8f))}
.k8-sl input::-webkit-slider-thumb{-webkit-appearance:none;width:${rem(THUMB)};height:${rem(THUMB)};margin-top:${rem(-7)};border:0;border-radius:50%;background:${color['text.primary']}}
.k8-sl input::-moz-range-track{box-sizing:border-box;height:${rem(8)};border-radius:${rem(8)};border:1px solid ${color.leader};background:${color['ui.track']}}
.k8-sl input::-moz-range-progress{height:${rem(8)};border-radius:${rem(8)};background:${color['ui.fill']}}
.k8-sl input::-moz-range-thumb{width:${rem(THUMB)};height:${rem(THUMB)};border:0;border-radius:50%;background:${color['text.primary']}}
.k8-sl .tick{position:absolute;top:${rem(6)};width:${rem(2)};height:${rem(16)};background:${color.leader};pointer-events:none}
.k8-sl .og{position:absolute;top:${rem(22)};color:${color['text.muted']};${typeCss('footnote')}white-space:nowrap;pointer-events:none}
.k8-box .foot{display:flex;justify-content:space-between;align-items:center;height:${rem(44)}}
.k8-box button{width:${rem(116)};height:${rem(44)};padding:0;border:1px solid ${color['card.border']};border-radius:${rem(radius.chip)};
background:${color['ui.track']};color:${color['text.primary']};${typeCss('label')}cursor:pointer}
.k8-box button:focus-visible{outline:2px solid ${color['ui.focus']};outline-offset:2px}
.k8-box .keys{color:${color['text.muted']};${typeCss('footnote')}}
#ui>.k8-check{position:absolute;left:${rem(48)};top:${rem(952)};display:flex;align-items:center;gap:${rem(8)}}
.k8-check .pill{position:relative;display:flex;align-items:center;box-sizing:border-box;height:${rem(32)};padding:0 ${rem(12)};
border:1px solid ${color['card.border']};border-radius:${rem(radius.chip)};background:${color['card.bg']};color:${color['text.secondary']};${typeCss('footnote')}white-space:nowrap;font-variant-numeric:tabular-nums}
.k8-check .pill:focus-visible{outline:2px solid ${color['ui.focus']};outline-offset:2px}
.k8-check .tip{display:none;position:absolute;left:0;bottom:calc(100% + ${rem(8)});width:${rem(360)};box-sizing:border-box;padding:${rem(16)};
border:1px solid ${color['card.border']};border-radius:${rem(radius.card)};background:${color['card.bg']};color:${color['text.primary']};${typeCss('footnote')}white-space:normal}
.k8-check .pill:hover .tip,.k8-check .pill:focus .tip{display:block}
.k8-check .bad{display:flex;align-items:center;height:${rem(32)};padding:0 ${rem(12)};border-radius:${rem(radius.chip)};
background:${color['badge.mock.bg']};color:${color['badge.mock.ink']};${typeCss('label')}white-space:nowrap}
`;
// 시작 샷: 그날 양품(y 0)이고 경보가 아닌(p < threshold) 샷 가운데 슬라이더 네 열 값이
// 그 샷들의 중앙값에 가장 가까운 샷. 거리 = 열마다 |값 - 중앙값| / (norm.hi - norm.lo) 합, 같으면 row_no 작은 쪽.
// 확실한 불량 샷에서 시작하면 어느 슬라이더로도 확률이 거의 안 움직여서다. 못 찾으면 -1.
function normalStart(data, cols) {
  const { meta, day, shots, norm } = data;
  const at = new Map(shots.row_no.map((r, k) => [r, k]));
  const js = cols.map((c) => meta.features.indexOf(c));
  const cand = [];
  day.row_no.forEach((r, i) => {
    const k = at.get(r);
    const xs = js.map((j) => day.x?.[i]?.[j]);
    if (k !== undefined && shots.y[k] === 0 && shots.p[k] < meta.threshold && xs.every((v) => v != null)) cand.push([i, xs]);
  });
  const mid = js.map((_, c) => {
    const v = cand.map(([, xs]) => xs[c]).sort((a, b) => a - b), h = v.length >> 1;
    return v.length % 2 ? v[h] : (v[h - 1] + v[h]) / 2;
  });
  let best = -1, bestD = Infinity;
  for (const [i, xs] of cand) {
    const dist = xs.reduce((sum, v, c) => sum + Math.abs(v - mid[c]) / (norm[cols[c]].hi - norm[cols[c]].lo), 0);
    if (dist < bestD || (dist === bestD && day.row_no[i] < day.row_no[best])) [best, bestD] = [i, dist];
  }
  return best;
}
const newEl = (tagName, cls, text) => Object.assign(document.createElement(tagName), { className: cls ?? '', textContent: text ?? '' });

// 모델 글(3.78MB)은 K8 에 처음 들어올 때 한 번만 읽고, 자체검사도 그때 한 번 돌린다. 모델이 없는 빌드는 null.
let modelState = null;
function loadModel() {
  if (modelState) return modelState;
  const modelText = document.getElementById('twin-model')?.textContent;
  const model = modelText ? JSON.parse(modelText) : null;
  const checkRes = model ? matchPython(model) : { pass: 0, total: 0, maxErr: NaN, fails: [] };
  const checkOk = !!model && checkRes.total > 0 && checkRes.pass === checkRes.total;
  console.info(`K8 모델 자체검사 ${checkRes.pass}/${checkRes.total} maxErr=${checkRes.maxErr}`);
  if (!checkOk) console.error('K8 모델 대조 불일치', checkRes.fails.slice(0, 5));
  modelState = { model, checkRes, checkOk };
  return modelState;
}

export default {
  id: 'K8',
  name: TEXT['scene.K8'],
  enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { meta, day, shots } = data;
    const feats = meta.features;
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ctx.onLeave(() => style.remove());
    ui.append(footnotes(notesFor('K8')));
    w?.setCamera('machine_34', { side: 'right', ms: 0 });

    // ---- 자체검사(왼쪽 아래 구석) ----
    const { model, checkRes, checkOk } = loadModel();
    const checkRow = newEl('div', 'k8-check');
    const pill = newEl('div', 'pill');
    pill.tabIndex = 0;
    const [checkHead, checkTail] = T.check.split('{통과}/{전체}');
    const passEl = newEl('span', '', String(checkRes.pass));
    passEl.dataset.n = 'selfcheck-pass';
    const totalEl = newEl('span', '', String(checkRes.total));
    totalEl.dataset.n = 'selfcheck-total';
    const checkText = newEl('span'); // flex 바로 아래 글 조각은 앞뒤 빈칸이 지워져 한 span 에 담는다
    checkText.append(checkHead, passEl, '/', totalEl, checkTail);
    pill.append(checkText, newEl('div', 'tip', T.checkRead));
    checkRow.append(pill);
    if (!checkOk) checkRow.append(newEl('div', 'bad', T.checkFail));
    ui.append(checkRow);

    // ---- 온도 색 범례(공용 줄 오른쪽). K8 은 그날 범위가 아니라 슬라이더 범위로 칠한다 ----
    const heat = tempLegend(ctx, TEXT['heat.legend.k8']);

    // ---- 게이지와 샷 정보 줄 ----
    const digits = thresholdDigits(shots.p, meta.threshold);
    const g = gauge(meta.threshold, { digits });
    const probEl = g.el.querySelector('.g-num span'); // 게이지 숫자. 표식과 자릿수는 K8 이 단다
    probEl.dataset.n = 'k8-p';
    const info = newEl('div', 'k8-info');
    const top4 = (data.shap_importance ?? []).map((r) => r.feature).filter((f) => feats.includes(f)).slice(0, 4);
    const i = day.x ? normalStart(data, top4) : -1;
    const shotEl = newEl('span', '', i < 0 ? '' : fillIn(T.shot, { 순번: day.row_no[i].toLocaleString('en-US') }));
    const pOrigEl = newEl('span');
    info.append(shotEl, pOrigEl);
    g.el.append(info);
    ui.append(g.el);

    // ---- 슬라이더 카드 ----
    const box = card({ x: 1392, y: 352, w: 480, h: 456 }, { padding: 24 });
    box.classList.add('k8-box');
    box.append(newEl('div', 'read', T.read));
    ui.append(box);

    if (i < 0) return; // 데이터가 없으면 빈 게이지·빈 카드(숫자를 지어내지 않는다)
    const xStart = day.x[i];
    const pText = (p) => probText(p, meta.threshold, digits);

    if (!checkOk) {
      box.append(newEl('div', 'off', T.checkOff));
      g.set(null);
      return;
    }

    // 계산 입력: 손대기 전에는 원래 값을 그대로 쓴다(슬라이더 눈금에 맞춰 자르지 않는다)
    const xNow = xStart.slice();
    const pStart = infer(model, xStart);

    const sliderRows = top4.map((colKey) => {
      const j = feats.indexOf(colKey);
      const orig = xStart[j];
      const sliderLim = data.sliders?.[colKey] ?? {};
      // 범위는 sliders 의 min~max, 원래 값이 밖이면 그 값까지 넓힌다. 걸음 1(값이 정수)이라 끝을 정수로 편다
      const minV = Math.floor(Math.min(sliderLim.min ?? orig ?? 0, orig ?? Infinity));
      const maxV = Math.ceil(Math.max(sliderLim.max ?? orig ?? 0, orig ?? -Infinity));
      const rowEl = newEl('div', 'k8-sl');
      const headLine = newEl('div', 'top');
      const valEl = newEl('span', 'val', valText(orig));
      headLine.append(newEl('span', 'nm', TEXT[`col.${colKey}`] ?? colKey), valEl);
      const area = newEl('div', 'area');
      const input = Object.assign(document.createElement('input'), { type: 'range', min: String(minV), max: String(maxV), step: '1' });
      input.dataset.slider = colKey;
      input.setAttribute('aria-label', TEXT[`col.${colKey}`] ?? colKey);
      const startVal = String(orig ?? minV);
      input.value = startVal;
      const frac = (v) => (maxV > minV ? (v - minV) / (maxV - minV) : 0);
      area.append(input);
      let ogEl = null;
      if (orig != null) {
        const tickX = THUMB / 2 + frac(orig) * TRAVEL;
        const origTick = newEl('div', 'tick');
        origTick.style.left = rem(tickX - 1);
        ogEl = newEl('div', 'og', fillIn(T.orig, { 값: valText(orig) }));
        area.append(origTick, ogEl);
        // 눈금에 가운데 정렬, 넘치면 안쪽으로(화면규격 2.13)
        const placeOg = () => {
          const s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
          const halfW = ogEl.offsetWidth / s / 2;
          ogEl.style.left = rem(Math.min(SL_W - 2 * halfW, Math.max(0, tickX - halfW)));
        };
        requestAnimationFrame(placeOg);
        document.fonts?.ready.then(placeOg);
      }
      rowEl.append(headLine, area);
      // 온도 열만 칠한다(슬리브·상금형·하금형). 주입 압력(사출 실린더)은 색 없이 값만
      const heatPart = Object.keys(HEAT_COL).find((p) => HEAT_COL[p] === colKey) ?? null;
      return { colKey, j, orig, input, valEl, startVal, part: COL_PART[colKey] ?? null, heatPart, minV, maxV, frac, rowEl };
    });

    const drawRow = (r) => {
      const v = xNow[r.j];
      r.input.style.setProperty('--k8f', rem(THUMB / 2 + r.frac(+r.input.value) * TRAVEL));
      r.valEl.textContent = valText(v);
      if (r.heatPart) heat.set(r.heatPart, heatScale(v, r.minV, r.maxV));
    };
    const recompute = () => {
      const p = infer(model, xNow);
      g.set(p);
      probEl.textContent = pText(p);
      probEl.dataset.v = String(p);
      const changed = sliderRows.some((r) => xNow[r.j] !== r.orig);
      pOrigEl.textContent = changed ? fillIn(T.pOrig, { 확률: pText(pStart) }) : '';
      w?.setAlarm(p >= meta.threshold ? 'die_top' : null); // 경보 = p >= threshold
    };
    const hoverNow = () => {
      const f = sliderRows.find((r) => r.input === document.activeElement || r.input.matches(':hover'));
      w?.setHover(f?.part ?? null);
    };

    for (const r of sliderRows) {
      r.input.addEventListener('input', () => {
        xNow[r.j] = +r.input.value;
        drawRow(r);
        recompute();
      });
      r.input.addEventListener('keydown', (e) => {
        // ←/→ 는 장면 이동 키이기도 하다. 슬라이더 안에서는 장면을 넘기지 않는다
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' '].includes(e.key)) e.stopPropagation();
        if (e.key === 'PageUp' || e.key === 'PageDown') {
          e.preventDefault();
          e.stopPropagation();
          const v = Math.min(+r.input.max, Math.max(+r.input.min, +r.input.value + (e.key === 'PageUp' ? BIG_STEP : -BIG_STEP)));
          if (String(v) !== r.input.value) {
            r.input.value = String(v);
            r.input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        }
      });
      for (const evName of ['focus', 'blur', 'mouseenter', 'mouseleave']) r.input.addEventListener(evName, () => requestAnimationFrame(hoverNow));
      box.append(r.rowEl);
      drawRow(r);
    }

    const resetBtn = newEl('button', '', T.reset);
    resetBtn.type = 'button';
    resetBtn.dataset.reset = '';
    resetBtn.addEventListener('click', () => {
      for (const r of sliderRows) {
        xNow[r.j] = r.orig;
        r.input.value = r.startVal;
        drawRow(r);
      }
      recompute();
    });
    const foot = newEl('div', 'foot');
    foot.append(resetBtn, newEl('span', 'keys', T.keys));
    box.append(foot);
    recompute();
    // freeze 끝 상태 = 처음 상태(슬라이더 원래 값, 확률은 그 샷 값, 원래 확률 줄 없음). 연출은 없다.
  },
};
