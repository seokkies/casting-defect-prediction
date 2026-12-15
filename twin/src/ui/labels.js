// 부품 앵커를 따라가는 칩(이름표·값 칩)과 지시선(화면규격 2.3 "값 칩"·"이름표").
// 칩 왼쪽 아래 모서리 = 앵커 + (12, −12). 앞 칩과 겹치면 36씩 위로. anchor.visible 이 false 면 숨긴다.
// 칩이 오른쪽 카드(.tw-card, 떠다니는 .tw-float 는 빼고)에 8 안으로 닿으면 앵커 왼쪽으로 뒤집는다(오른쪽 아래 모서리 = 앵커 + (−12, −12)).
const SVG = 'http://www.w3.org/2000/svg';
const OFF = 12, H = 32, STEP = 36, MAX_LIFT = 12, CARD_GAP = 8;

// items: [{ part, text, value?, note? }]. value 가 있으면 text 는 이름으로 흐리게, value 는 굵게 따로 찍는다(값 칩).
// note 는 뒤에 작은 글자(예: "개념도")로 붙는다. 돌려준 remove() 로 뗀다.
export function labels(world, container, items) {
  const box = document.createElement('div');
  box.className = 'tw-chips';
  const svg = document.createElementNS(SVG, 'svg');
  box.append(svg);
  const rows = items.map((it) => {
    const chip = document.createElement('div');
    chip.className = 'tw-chip';
    chip.dataset.part = it.part;
    if (it.value == null) chip.textContent = it.text;
    else {
      const k = document.createElement('span');
      k.className = 'k';
      k.textContent = it.text;
      const v = document.createElement('b');
      v.textContent = it.value;
      chip.append(k, v);
    }
    if (it.note) {
      const s = document.createElement('small');
      s.textContent = `· ${it.note}`;
      chip.append(s);
    }
    const line = document.createElementNS(SVG, 'line');
    svg.append(line);
    box.append(chip);
    return { ...it, chip, line, w: 0, last: '' };
  });
  container.append(box);

  let scaleKey = '';
  let s = 1;
  const update = () => {
    // 읽기를 먼저: 창 크기가 바뀔 때만 rem 배율과 칩 너비를 다시 잰다.
    const key = `${innerWidth}x${innerHeight}`;
    if (key !== scaleKey) {
      scaleKey = key;
      s = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16;
      for (const r of rows) r.w = r.chip.offsetWidth;
    }
    // 카드 자리도 쓰기 전에 읽는다(판 좌표). 카드는 장면이 칩 뒤에 붙이기도 해서 프레임마다 본다.
    const o = container.getBoundingClientRect();
    const cardBoxes = [];
    for (const c of container.querySelectorAll(':scope > .tw-card:not(.tw-float)')) {
      const b = c.getBoundingClientRect();
      if (b.width) cardBoxes.push({ l: b.left - o.left, t: b.top - o.top, b: b.bottom - o.top });
    }
    const placed = [];
    for (const r of rows) {
      const a = world.anchor(r.part);
      let state = 'hide';
      if (a.visible) {
        let x = a.x + OFF * s;
        let top = a.y - (OFF + H) * s;
        const intoCard = (c) => c.l > a.x && x + r.w > c.l - CARD_GAP * s && top < c.b && c.t < top + H * s;
        if (cardBoxes.some(intoCard)) x = a.x - OFF * s - r.w;
        for (let i = 0; i < MAX_LIFT && placed.some((p) => x < p.x + p.w && p.x < x + r.w && top < p.top + H * s && p.top < top + H * s); i++) top -= STEP * s;
        placed.push({ x, top, w: r.w });
        state = `${x.toFixed(1)},${top.toFixed(1)},${a.x.toFixed(1)},${a.y.toFixed(1)},${x < a.x ? x + r.w : x}`;
      }
      if (state === r.last) continue; // 바뀔 때만 쓴다
      r.last = state;
      const show = state !== 'hide';
      r.chip.style.visibility = show ? '' : 'hidden';
      r.line.style.visibility = show ? '' : 'hidden';
      if (!show) continue;
      const [x, top, ax, ay, lineX] = state.split(',').map(Number);
      r.chip.style.transform = `translate(${x}px, ${top}px)`;
      r.line.setAttribute('x1', ax); r.line.setAttribute('y1', ay);
      r.line.setAttribute('x2', lineX); r.line.setAttribute('y2', top + H * s); // 뒤집힌 칩은 오른쪽 아래 모서리로
    }
  };
  document.fonts?.ready.then(() => { scaleKey = ''; }); // 글꼴이 늦게 붙으면 칩 너비가 바뀐다
  const off = world.afterDraw(update);
  update();
  return {
    chips: rows.map((r) => r.chip),
    remove() { off(); box.remove(); },
  };
}
