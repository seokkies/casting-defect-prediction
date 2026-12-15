// K2 샷 하나: 배치는 화면규격 2.9, 글은 문구.md 8절.
// 그날 열째 샷(K0 과 같은 샷) 하나를 여섯 단계로 느리게 돌리고, 끝나는 순간 그 샷의 day.values 를 한꺼번에 찍는다.
// 부품 색은 그 샷의 온도. 시작 1초 동안 K0 과 같은 첫 10샷 오름을 짧게 보인 뒤 그 값에 멈춘다.
// 단계 중에는 값을 보이지 않는다(샷 안에서 값이 어떻게 변했는지는 데이터에 없다).
// 샷 번호는 단계 줄 앞에, 부품에 안 붙는 값은 컨베이어 앵커의 "샷의 기록" 칩 하나에.
import { TEXT, notesFor, COL_PART } from '../text.js';
import { color, typeCss, rem, radius, dur, ease } from '../tokens.js';
import { footnotes, labels } from '../ui/index.js';
import { ramp, pause, WARM_SHOTS } from './k0.js';
import { tempLegend } from '../ui/legend.js';

const T = {
  shot: '샷 {순번}',
  record: '샷 {순번}의 기록',
  stages: [
    '형체 · 금형을 닫고 조인다',
    '주탕 · 녹인 금속을 슬리브에 붓는다',
    '사출 · 플런저가 금속을 금형 안으로 밀어 넣는다',
    '응고 · 금형 안에서 금속이 굳는다',
    '형개 · 금형을 연다',
    '배출 · 제품을 꺼낸다',
  ],
  replay: '다시 보기',
};
// 단계마다 카메라가 기울 부품(화면규격 3.4 lean 표)
const LEAN_PART = ['toggle', 'ladle', 'plunger', 'die_bottom', 'moving_platen', 'conveyor'];
const CHIP_GAP_MS = 40;

const numText = (v) => (v == null ? TEXT['note.11'] : v.toLocaleString('en-US', { maximumFractionDigits: 2 }));

const CSS = `
.tw-chip.k2-rec{height:auto;flex-direction:column;align-items:stretch;padding:${rem(4)} ${rem(12)} ${rem(8)}}
.k2-rec .row{display:flex;align-items:center;height:${rem(32)};gap:${rem(16)}}
.k2-rec .row .k{margin-right:0}
.k2-rec .row b{margin-left:auto}
.k2-rec .row b[data-v=null]{color:${color['text.muted']}}
#ui>.k2-rail{position:absolute;left:${rem(48)};top:${rem(892)};display:flex;gap:${rem(8)}}
.k2-rail i{box-sizing:border-box;width:${rem(80)};height:${rem(6)};border:1px solid ${color['text.muted']}}
.k2-rail i.on{border-color:${color['text.primary']};background:${color['text.primary']}}
#ui>.k2-stage{position:absolute;left:${rem(48)};top:${rem(908)};height:${rem(36)};margin:0;white-space:nowrap;
color:${color['text.primary']};${typeCss('title')}}
#ui>.k2-replay{position:absolute;left:${rem(1872 - 104)};top:${rem(900)};width:${rem(104)};height:${rem(44)};margin:0;padding:0;
box-sizing:border-box;border:1px solid ${color['card.border']};border-radius:${rem(radius.chip)};background:${color['card.bg']};
color:${color['text.primary']};${typeCss('label')}cursor:pointer}
#ui>.k2-replay:disabled{color:${color['text.muted']};cursor:default}
#ui>.k2-replay:focus-visible{outline:2px solid ${color['ui.focus']};outline-offset:2px}
.k2-pop{animation:k2-pop ${dur.base}ms ${ease.out} both}
@keyframes k2-pop{from{opacity:0}to{opacity:1}}
`;
const tag = (name, cls, text) => Object.assign(document.createElement(name), { className: cls, textContent: text ?? '' });

export default {
  id: 'K2',
  name: TEXT['scene.K2'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { meta, day } = data;
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ctx.onLeave(() => style.remove());
    ui.append(footnotes(notesFor('K2')));
    const heat = tempLegend(ctx);

    // 보여 줄 샷: 그날 열째 샷(K0 과 같다. 첫 샷은 그날 가장 차가워 색이 없다). 값 열은 모델 피처 가운데 day.values 에 있는 것(14열)
    const hasShot = day.row_no.length > 0;
    const shotIdx = Math.max(0, Math.min(WARM_SHOTS, day.row_no.length) - 1);
    const featCols = meta.features.filter((c) => c in day.values);
    const valueOf = (c) => (hasShot ? day.values[c][shotIdx] ?? null : null);
    const onPart = featCols.filter((c) => COL_PART[c]);
    const offPart = featCols.filter((c) => !COL_PART[c]);
    const rowText = hasShot ? day.row_no[shotIdx].toLocaleString('en-US') : '';

    // ---- 단계 줄: 레일 여섯 칸과 "샷 N · i/6 단계" 글(data-stage 는 글 하나에만, k2-row 는 그 안 샷 번호) ----
    const rail = tag('div', 'k2-rail');
    const cells = T.stages.map(() => rail.appendChild(document.createElement('i')));
    ui.append(rail);
    let stageText = null;
    const showStage = (i) => { // i = 0..5, -1 이면 비운다
      cells.forEach((c, j) => c.classList.toggle('on', j <= i));
      stageText?.remove();
      stageText = null;
      if (i < 0) return;
      stageText = tag('p', 'k2-stage tw-enter');
      stageText.dataset.stage = String(i + 1);
      if (hasShot) {
        const no = stageText.appendChild(tag('span', '', T.shot.replace('{순번}', rowText)));
        no.dataset.n = 'k2-row';
        stageText.append(' · ');
      }
      stageText.append(`${i + 1}/6 ${T.stages[i]}`);
      ui.append(stageText);
    };

    const replay = tag('button', 'k2-replay', T.replay);
    replay.type = 'button';
    replay.disabled = true;
    ui.append(replay);

    // ---- 끝에서 값을 한꺼번에 찍기 / 지우기 ----
    let chips = null;
    let record = null;
    const clearValues = () => {
      chips?.remove();
      record?.remove();
      chips = record = null;
    };
    const stampValues = () => {
      if (!hasShot || !w) return; // 샷이 없으면 값 자리는 빈 칸
      chips = labels(w, ui, onPart.map((c) => ({ part: COL_PART[c], text: TEXT[`col.${c}`], value: numText(valueOf(c)) })));
      chips.chips.forEach((chipEl, i) => {
        const v = valueOf(onPart[i]);
        chipEl.dataset.col = onPart[i];
        chipEl.dataset.v = v == null ? 'null' : String(v);
        if (v == null) chipEl.querySelector('b').dataset.note = '11';
        chipEl.classList.add('k2-pop');
        chipEl.style.animationDelay = `${i * CHIP_GAP_MS}ms`;
      });
      // 샷의 기록: 부품에 안 붙는 값 넷을 컨베이어 칩 하나에. 첫 줄은 보통 칩 자리, 나머지 줄은 아래로 자란다(위로 자라면 벨트 위 제품을 덮는다)
      record = labels(w, ui, [{ part: 'conveyor', text: T.record.replace('{순번}', rowText) }]);
      const recEl = record.chips[0];
      recEl.classList.add('k2-rec', 'k2-pop');
      recEl.style.animationDelay = `${onPart.length * CHIP_GAP_MS}ms`;
      for (const c of offPart) {
        const v = valueOf(c);
        const val = tag('b', '', numText(v));
        val.dataset.col = c;
        val.dataset.v = v == null ? 'null' : String(v);
        if (v == null) val.dataset.note = '11';
        const r = tag('div', 'row');
        r.append(tag('span', 'k', TEXT[`col.${c}`]), val);
        recEl.append(r);
      }
    };

    // ---- 샷 한 번: 단계마다 2500ms, setCycle 은 단계 안에서 직선 ----
    const runShot = async () => {
      replay.disabled = true;
      clearValues();
      showStage(-1);
      w?.setCycle(0);
      // 첫 10샷 오름: 샷 하나에 100ms, 기다리지 않고 1단계와 같이 간다(freeze 면 바로 열째 샷)
      if (hasShot) {
        let shown = -1;
        ramp(ctx, ctx.d(100 * (shotIdx + 1)), (k) => {
          const i = Math.min(shotIdx, Math.floor(k * (shotIdx + 1)));
          if (i !== shown) heat.shot(shown = i);
        });
      }
      for (let i = 0; i < 6; i++) {
        showStage(i);
        w?.setCamera('machine_34', { side: 'right', lean: LEAN_PART[i] });
        await ramp(ctx, ctx.d(dur.stage), (k) => w?.setCycle((i + k) / 6));
        if (!ctx.alive()) return;
      }
      // lean 을 푼 뒤 값이 찍힌다
      const back = w?.setCamera('machine_34', { side: 'right', ms: dur.slow });
      if (ctx.d(1)) await back; // freeze 면 기다리지 않는다(같은 작업 안에서 끝 상태)
      if (!ctx.alive()) return;
      stampValues();
      await pause(ctx, (onPart.length + 1) * CHIP_GAP_MS + dur.base);
      if (!ctx.alive()) return;
      replay.disabled = false;
    };
    replay.addEventListener('click', () => { if (!replay.disabled) runShot(); });

    // 장면 관리자가 reset() 으로 cell_wide 에 둔다. K0·K5 와 같은 자리라 바로 옮겨 기계가 뛰지 않게 한다
    w?.setCamera('machine_34', { side: 'right', ms: 0 });
    await runShot();
  },
};
