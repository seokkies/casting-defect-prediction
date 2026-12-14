// K5 재생 계산: DOM·three 없이 하루치 확률·라벨에서 결과, 멈춤, 공개 순서, 합계를 낸다.
// 경보 = p >= threshold (api/main.py 와 같은 방향).

export const REVEAL_LAG = 3; // 라벨은 세 샷 뒤 공개(연출)

// 결과 이름: hit 적중, false_alarm 오경보, miss 놓침, normal 정상
export function classify(p, y, threshold) {
  const alarm = p >= threshold;
  if (y === 1) return alarm ? 'hit' : 'miss';
  return alarm ? 'false_alarm' : 'normal';
}

function check(p, y, threshold) {
  if (!Number.isFinite(threshold)) throw new Error(`play: 임계값이 숫자가 아님 (${threshold})`);
  if (!Array.isArray(p) || !Array.isArray(y) || p.length !== y.length) throw new Error('play: p·y 길이가 다름');
  for (let i = 0; i < p.length; i++) {
    if (!Number.isFinite(p[i])) throw new Error(`play: ${i}번 확률이 숫자가 아님`);
    if (y[i] !== 0 && y[i] !== 1) throw new Error(`play: ${i}번 라벨이 0·1이 아님`);
  }
}

// 합계. hits+falseAlarms = alarms, hits+misses = defects
export function totals(p, y, threshold) {
  check(p, y, threshold);
  const t = { shots: p.length, defects: 0, alarms: 0, hits: 0, falseAlarms: 0, misses: 0 };
  for (let i = 0; i < p.length; i++) {
    const o = classify(p[i], y[i], threshold);
    t.defects += y[i];
    if (o === 'hit') t.hits++;
    else if (o === 'false_alarm') t.falseAlarms++;
    else if (o === 'miss') t.misses++;
  }
  t.alarms = t.hits + t.falseAlarms;
  return t;
}

// 하루 재생 계획.
// events: 'shot' i(샷이 끝나고 경보 여부가 보이는 순간), 'reveal' i(그 샷의 실제 라벨 도장).
//   reveal i 는 shot i+3 바로 뒤에 오고, 마지막 세 샷의 reveal 은 끝에 차례로 붙는다.
// 멈춤: 첫 적중·첫 오경보는 그 샷의 'shot' 이벤트(경보가 켜지는 순간),
//   첫 놓침은 그 샷의 'reveal' 이벤트(경보 없이 지나간 샷에 불량 도장이 찍히는 순간)에 stop 을 단다.
//   그런 결과가 하루에 없으면 그 멈춤은 없다(stops 의 값 null).
export function planDay(p, y, threshold) {
  const t = totals(p, y, threshold);
  const outcomes = p.map((pi, i) => classify(pi, y[i], threshold));
  const first = (o) => { const i = outcomes.indexOf(o); return i < 0 ? null : i; };
  const stops = { hit: first('hit'), false_alarm: first('false_alarm'), miss: first('miss') };

  const events = [];
  const reveal = (i) => {
    const e = { type: 'reveal', i, outcome: outcomes[i] };
    if (i === stops.miss) e.stop = 'miss';
    events.push(e);
  };
  for (let i = 0; i < outcomes.length; i++) {
    const e = { type: 'shot', i, alarm: p[i] >= threshold, outcome: outcomes[i] };
    if (i === stops.hit) e.stop = 'hit';
    if (i === stops.false_alarm) e.stop = 'false_alarm';
    events.push(e);
    if (i >= REVEAL_LAG) reveal(i - REVEAL_LAG);
  }
  for (let i = Math.max(0, outcomes.length - REVEAL_LAG); i < outcomes.length; i++) reveal(i);

  return { outcomes, stops, events, totals: t };
}

// twin_data.json 에서 재생할 날의 p·y 를 row_no 순서로 꺼낸다.
// shots 는 row_no 오름차순이므로 d 로 거르면 그날 순서가 된다. day.row_no 와 다르면 데이터가 어긋난 것이라 멈춘다.
export function dayFromData(data) {
  const di = data.dates.indexOf(data.meta.play_date);
  if (di < 0) throw new Error(`play: play_date ${data.meta.play_date} 가 dates 에 없음`);
  const s = data.shots;
  const row_no = [], p = [], y = [];
  for (let i = 0; i < s.d.length; i++) {
    if (s.d[i] !== di) continue;
    row_no.push(s.row_no[i]); p.push(s.p[i]); y.push(s.y[i]);
  }
  const want = data.day?.row_no;
  if (want && (want.length !== row_no.length || want.some((r, i) => r !== row_no[i]))) {
    throw new Error('play: shots 에서 거른 그날 row_no 가 day.row_no 와 다름');
  }
  return { row_no, p, y };
}

// 재생할 날 계획 + 하루 합계 + 시험 구간 전체(14일) 합계
export function planFromData(data) {
  const T = data.meta.threshold;
  const day = dayFromData(data);
  return { ...planDay(day.p, day.y, T), row_no: day.row_no, all: totals(data.shots.p, data.shots.y, T) };
}
