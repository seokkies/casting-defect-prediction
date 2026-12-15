// K3 샷이 흐른다: 배치는 화면규격 2.10, 글은 문구.md 9절.
// 그날 샷을 row_no 순서로 30샷/초 재생한다. 카드 여섯 장의 스파크라인이 샷마다 한 칸씩 늘고, 값은 day.values 에서만 읽는다.
import { TEXT, notesFor, COL_PART } from '../text.js';
import { color, typeCss, rem, sceneLine } from '../tokens.js';
import { footnotes, card } from '../ui/index.js';
import { spark } from '../ui/spark.js';
import { tempLegend } from '../ui/legend.js';

const T = {
  shot: '샷 {순번}',
  read: '샷 하나에 한 칸씩 늘어납니다.',
  gaps: '기록 없음 {빈칸}샷',
  hint: '카드를 누르면 그 값이 붙은 부품이 밝아집니다.',
};
const fillIn = (s, v) => s.replace(/\{([^{}]+)\}/g, (_, k) => v[k] ?? '');

// 화면규격 2.10. 위 셋은 아래 변에서, 오른쪽 셋은 왼쪽 변 가운데에서 지시선이 나간다.
const H = 184;
const CARDS = [
  { col: 'top_temp1', x: 48, y: 96, w: 424, edge: 'bottom' },
  { col: 'bottom_temp1', x: 496, y: 96, w: 424, edge: 'bottom' },
  { col: 'bottom_temp2', x: 944, y: 96, w: 424, edge: 'bottom' },
  { col: 'molten_capacity', x: 1392, y: 96, w: 480, edge: 'left' },
  { col: 'sleeve_temperature', x: 1392, y: 292, w: 480, edge: 'left' },
  { col: 'injection_pressure', x: 1392, y: 488, w: 480, edge: 'left' },
];
const READ_BOX = { x: 1392, y: 684, w: 480, h: 104 };
const SHOTS_PER_SEC = 30;

const numText = (v) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

const CSS = `
#ui>.k3-lines{position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.k3-lines line{${sceneLine}}
.k3-card{display:flex;flex-direction:column;text-align:left;cursor:pointer;margin:0}
.k3-card[aria-pressed=true]{border:2px solid ${color['text.primary']}}
.k3-card:focus-visible{outline:2px solid ${color['ui.focus']};outline-offset:2px}
.k3-head{display:flex;align-items:center;height:${rem(36)};flex:none;margin-bottom:${rem(8)};white-space:nowrap}
.k3-name{color:${color['text.secondary']};${typeCss('label')}}
.k3-val{margin-left:auto;color:${color['text.primary']};${typeCss('title')}font-variant-numeric:tabular-nums}
.k3-val[data-v=null]{color:${color['text.muted']};${typeCss('label')}}
.k3-card .tw-spark{flex:1;min-height:0}
.k3-gaps{flex:none;height:${rem(24)};margin-top:${rem(4)};color:${color['text.muted']};${typeCss('footnote')}font-variant-numeric:tabular-nums}
.k3-read{display:flex;flex-direction:column}
.k3-read .shot{color:${color['text.primary']};${typeCss('label')}font-variant-numeric:tabular-nums}
.k3-read .how{color:${color['text.secondary']};${typeCss('footnote')}}
.k3-read .hint{color:${color['text.muted']};${typeCss('footnote')}}
`;
const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text ?? '' });

export default {
  id: 'K3',
  name: TEXT['scene.K3'],
  async enter(ctx) {
    const { world: w, data, ui } = ctx;
    const { day } = data;
    const n = day.row_no.length;
    const style = Object.assign(document.createElement('style'), { textContent: CSS });
    document.head.append(style);
    ctx.onLeave(() => style.remove());
    ui.append(footnotes(notesFor('K3')));
    const heat = tempLegend(ctx);

    const SVG = 'http://www.w3.org/2000/svg';
    const lineLayer = document.createElementNS(SVG, 'svg');
    lineLayer.setAttribute('class', 'k3-lines');
    ui.append(lineLayer);

    // ---- 카드 여섯 장 ----
    const cardList = CARDS.map((c) => {
      const values = day.values[c.col] ?? [];
      const part = COL_PART[c.col];
      const btn = make('button', 'tw-card k3-card');
      btn.type = 'button';
      btn.setAttribute('aria-pressed', 'false');
      btn.dataset.part = part;
      Object.assign(btn.style, { left: rem(c.x), top: rem(c.y), width: rem(c.w), height: rem(H), padding: `${rem(16)} ${rem(20)}` });
      const head = make('div', 'k3-head');
      const name = make('span', 'k3-name', TEXT[`col.${c.col}`]);
      const val = make('span', 'k3-val');
      val.dataset.card = c.col;
      head.append(name, val);
      const sp = spark(values, c.col === 'molten_capacity');
      btn.append(head, sp.el);
      if (c.col === 'molten_capacity') {
        const gaps = values.filter((v) => v == null).length;
        val.dataset.gaps = String(gaps); // 검증은 data-card 요소에서 빈칸 수를 읽는다
        const g = make('div', 'k3-gaps', fillIn(T.gaps, { 빈칸: gaps.toLocaleString('en-US') }));
        g.dataset.gaps = String(gaps);
        if (gaps) g.dataset.note = '11'; // 선이 끊긴 자리가 있다는 표시(문구 11)
        btn.append(g);
      }
      ui.append(btn);
      const line = document.createElementNS(SVG, 'line');
      lineLayer.append(line);
      return { ...c, values, part, btn, val, sp, line, last: '' };
    });

    // ---- 읽는 법 상자 ----
    const box = card(READ_BOX, { padding: [12, 16] });
    box.classList.add('k3-read');
    const shot = make('div', 'shot');
    shot.dataset.n = 'k3-row';
    box.append(shot, make('div', 'how', T.read), make('div', 'hint', T.hint));
    ui.append(box);

    // ---- 지금 샷 k 를 화면에 ----
    let shownAt = -1;
    const showAt = (k) => {
      shownAt = k;
      heat.shot(k); // 초당 30샷: 월드의 300ms 따라가기가 평균처럼 보여 하루가 데워지는 흐름이 남는다
      for (const c of cardList) {
        c.sp.show(k);
        if (k < 0) continue; // 샷이 없으면 값 자리는 빈 칸
        const v = c.values[k] ?? null;
        const dv = v == null ? 'null' : String(v);
        if (c.val.dataset.v === dv) continue; // 바뀔 때만 쓴다
        c.val.dataset.v = dv;
        c.val.textContent = v == null ? TEXT['note.11'] : numText(v);
        if (v == null) c.val.dataset.note = '11'; else delete c.val.dataset.note;
      }
      shot.textContent = k >= 0 ? fillIn(T.shot, { 순번: day.row_no[k].toLocaleString('en-US') }) : '';
    };
    const onResize = () => { for (const c of cardList) c.sp.show(shownAt); };
    addEventListener('resize', onResize);
    ctx.onLeave(() => removeEventListener('resize', onResize));

    // ---- 누르면 그 부품 강조(한 번에 하나, 다시 누르거나 Esc 면 푼다) ----
    let pressed = null;
    const press = (c) => {
      pressed = c;
      for (const o of cardList) o.btn.setAttribute('aria-pressed', String(o === c));
      w?.setHover(c ? c.part : null);
    };
    for (const c of cardList) c.btn.addEventListener('click', () => press(pressed === c ? null : c));
    const onKey = (e) => { if (e.key === 'Escape' && pressed) press(null); };
    addEventListener('keydown', onKey);
    ctx.onLeave(() => removeEventListener('keydown', onKey));

    if (w) {
      w.setCamera('machine_34', { side: 'right' });
      w.setPins([...new Set(cardList.map((c) => c.part))]);
      // 지시선: 위 카드는 아래 변(앵커 x 를 카드 x+24..x+400 으로 자른 점), 오른쪽 카드는 왼쪽 변 가운데에서 앵커까지
      ctx.onLeave(w.afterDraw(() => {
        const s = Math.min(innerWidth / 1920, innerHeight / 1080);
        for (const c of cardList) {
          const a = w.anchor(c.part);
          let state = 'hide';
          if (a.visible) {
            const [x1, y1] = c.edge === 'bottom'
              ? [Math.min(Math.max(a.x, (c.x + 24) * s), (c.x + 400) * s), (c.y + H) * s]
              : [c.x * s, (c.y + H / 2) * s];
            state = [x1, y1, a.x, a.y].map((v) => v.toFixed(1)).join(',');
          }
          if (state === c.last) continue;
          c.last = state;
          c.line.style.visibility = state === 'hide' ? 'hidden' : '';
          if (state === 'hide') continue;
          const [x1, y1, x2, y2] = state.split(',');
          c.line.setAttribute('x1', x1); c.line.setAttribute('y1', y1);
          c.line.setAttribute('x2', x2); c.line.setAttribute('y2', y2);
        }
      }));
    }

    if (!n) { showAt(-1); return; }
    // freeze·움직임 줄이기: 그날 마지막 샷에서 바로 끝 상태
    if (!ctx.d(1)) { showAt(n - 1); w?.setCycle(1); return; }

    // 30샷/초 고정. 샷 번호는 흐른 시간에서 바로 구한다(프레임이 늦어도 샷을 건너뛰어 제 속도로 간다).
    await new Promise((done) => {
      ctx.onLeave(done);
      const t0 = performance.now();
      const off = ctx.eachFrame((now) => {
        if (!ctx.alive()) { off(); done(); return; }
        const f = ((now - t0) / 1000) * SHOTS_PER_SEC;
        const k = Math.min(n - 1, Math.floor(f));
        if (k !== shownAt) showAt(k);
        w?.setCycle(k >= n - 1 ? 1 : f % 1); // 샷마다 빠른 왕복
        if (k >= n - 1) { off(); done(); }
      });
    });
  },
};
