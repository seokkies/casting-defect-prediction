// 여러 장면이 같이 쓰는 화면 문구. 원고는 design/문구.md 1~4절이고 키 이름도 원고 그대로다.
// 한 장면에서만 쓰는 문구(원고 5~12절)는 그 장면 파일 맨 위 T 에 둔다. 숫자는 {자리표시}로만 두고 여기 적지 않는다.

export const TEXT = {
  // 1절 고정 문구 15개. 번호가 키다. 11·15는 원고의 화면용 글(나머지는 규칙이라 화면에 내지 않는다).
  // 2·3·4·5·6·7·10·13번과 열 주의 셋은 화면에서 뺐다(번호는 다시 매기지 않는다).
  'note.1': '데이터: KAMP 주조 공정최적화 AI 데이터셋(중소벤처기업부·KAMP, 2022). 화면의 값은 2021-09-28 ~ 10-11 시험 구간의 실제 기록입니다.',
  'note.8': '{날짜} · 골라 재생한 하루',
  'note.9': '원인이 아니라 모델이 기댄 값입니다. 이 값을 바꾸면 불량이 준다는 뜻이 아닙니다.',
  'note.11': '기록 없음',
  'note.12': '비용비는 놓친 불량 1건을 오경보 몇 건과 같게 볼지 정한 값입니다. 기준은 10입니다.',
  'note.14': '한 값만 바꾸고 나머지는 그대로 둔 계산입니다. 실제 공정에서는 값들이 함께 움직입니다. 모델의 반응이지 공정의 반응이 아닙니다.',
  'note.15': '(단위 미확인)',
  // 1절 나눠 쓰는 자리
  'note.9.short': '원인이 아니라 모델이 기댄 값',

  // 2절 공통
  'scene.K0': '인트로',
  'scene.K1': '설비 해부',
  'scene.K2': '샷 하나',
  'scene.K3': '샷이 흐른다',
  'scene.K5': '불량 예측 재생',
  'scene.K6': '판단 근거',
  'scene.K7': '14일 결과',
  'scene.K8': '직접 해 보기',
  'scene.K9': '데이터가 온 길',
  empty: '준비 중',
  'mock.badge': '목업 데이터 · 화면의 숫자는 실제 기록이 아닙니다',
  'nav.hint': '→ 다음 · ← 이전 · 숫자 키로 장면 이동',
  'gauge.label': '이 샷의 불량 확률',
  'gauge.value': '{확률}',
  'gauge.threshold': '임계값 {임계값} · 이 값 이상이면 경보',
  'part.value': '{열 이름} {값}',
  'alarm.ring': '경보',
  'alarm.none': '경보 없음',
  // 온도 색 범례(공용 줄 오른쪽, ui/legend.js). 글 끝에 낮음 ▬ 높음 띠가 붙어 한 줄로 읽힌다. 단위 글자는 쓰지 않는다(문구 15)
  'heat.legend': '부품 색 = 그날 그 부품 온도의',
  'heat.legend.k8': '부품 색 = 슬라이더 범위 안 그 부품 온도의',
  'heat.legend.lo': '낮음',
  'heat.legend.hi': '높음',
  // K5 갈래 판(ui/branch.js)과 벨트 도장(k5.js)
  'k5.branch.predict': '모델 예측',
  'k5.branch.actual': '실제 결과',
  'k5.branch.result': '결과',
  'k5.stamp.defect': '불량',
  'k5.stamp.good': '양품',
  // 5절 K0 알약 묶음 앞 범위 표시(알약 숫자는 받은 기록 전체, 각주 1 은 시험 구간). 날짜는 원본 CSV 날짜 라벨 처음·끝(docs/data_check.md)
  'k0.pill.scope': '전체 기록 2021-08-04 ~ 10-11',

  // 3절 부품 이름표 14개(뒤 셋은 완성판)
  'part.base': '베이스 프레임',
  'part.fixed_platen': '고정반',
  'part.moving_platen': '가동반',
  'part.tiebars': '타이바',
  'part.die_top': '상금형',
  'part.die_bottom': '하금형',
  'part.sleeve': '슬리브',
  'part.plunger': '플런저',
  'part.shot_cylinder': '사출 실린더',
  'part.ladle': '국자',
  'part.conveyor': '컨베이어',
  'part.toggle': '토글 링크',
  'part.cooling': '냉각수 배관',
  'part.biscuit': '비스킷',

  // 4절 열 15개 화면 이름(SHAP 큰 순)과 K1 마우스 올림 주의
  'col.sleeve_temperature': '슬리브 온도',
  'col.top_temp1': '상금형 온도 1',
  'col.bottom_temp2': '하금형 온도 2',
  'col.injection_pressure': '주입 압력',
  'col.bottom_temp1': '하금형 온도 1',
  'col.molten_capacity': '용탕량',
  'col.molten_capacity.note': '빈칸인 샷이 있습니다. 빈칸은 기록 없음으로 적고 0으로 그리지 않습니다.',
  'col.mold_temperature': '용융온도',
  'col.production_count': '생산 순번',
  'col.top_temp2': '상금형 온도 2',
  'col.mechanical_strength': '형체력',
  'col.biscuit_thickness': '비스킷 두께',
  'col.cooling_water_temp': '냉각수 온도',
  'col.facility_cycle_time': '설비 사이클 시간',
  'col.production_cycle_time': '생산 사이클 시간',
  'col.molten_capacity_missing': '용탕량 빈칸 여부',
  'col.molten_capacity_missing.note': '용탕량이 비었는지를 0과 1로 적은 값입니다.',
  'col.molten_capacity_missing.yes': '빈칸',
  'col.molten_capacity_missing.no': '기록 있음',
};

// 장면별 화면 아래 각주 번호(원고 1절 "장면별 각주"). 없는 장면은 1번만.
// K3 의 11번(용탕량 빈칸이 보일 때)은 원고대로 그 자리에 띄우고 여기 넣지 않는다.
export const NOTES_BY_SCENE = {
  K0: [1], K1: [1], K2: [1], K3: [1], K5: [1], K6: [1, 9], K7: [1, 12], K8: [1, 14],
};
export const notesFor = (sceneId) => NOTES_BY_SCENE[sceneId] ?? [1];
export const footText = (n) => TEXT[`note.${n}`];

// 열 → 부품(화면규격 3.1·3.5 부품 안에서). null 이면 기계 위에 붙이지 않고 목록 카드에만 둔다.
export const COL_PART = {
  sleeve_temperature: 'sleeve',
  top_temp1: 'die_top',
  top_temp2: 'die_top',
  bottom_temp1: 'die_bottom',
  bottom_temp2: 'die_bottom',
  injection_pressure: 'shot_cylinder',
  molten_capacity: 'ladle',
  biscuit_thickness: 'biscuit', // 화면규격 3.5. 닫힌 금형에서는 비스킷이 안 보여도 값 칩·이름표는 앵커에 뜬다
  mechanical_strength: 'toggle',
  cooling_water_temp: 'cooling',
  mold_temperature: null, // 어느 부품에도 붙이지 않는다
  production_count: null, // 카운터. 부품이 아니다
  facility_cycle_time: null, // 사이클 시계. 부품이 아니다
  production_cycle_time: null,
  molten_capacity_missing: null, // 값은 molten_capacity 자리의 "기록 없음"으로 이미 보인다
};
// 부품에 붙은 열 목록
export const colsOf = (part) => Object.keys(COL_PART).filter((c) => COL_PART[c] === part);

// 화면규격 2.4 자릿수. 임계값은 넷째 자리부터, 모든 샷에서 "셋째 자리 확률 표기 >= 임계값 표기"가
// 판정 p >= thr 와 같아지는 첫 자릿수(많아야 여섯째). 시작할 때 shots.p 로 한 번 정한다.
export function thresholdDigits(ps, thr) {
  for (let d = 4; d < 6; d++) {
    const shown = +thr.toFixed(d);
    if (ps.every((p) => (+p.toFixed(3) >= shown) === (p >= thr))) return d;
  }
  return 6;
}
// 확률 표기는 셋째 자리. 그래도 임계값 표기와 대소가 어긋나는 값(K8에서 만든 값)만 자릿수를 늘린다(많아야 여섯째).
export function probText(p, thr, thrDigits) {
  const shown = +thr.toFixed(thrDigits);
  for (let d = 3; d < 6; d++) if ((+p.toFixed(d) >= shown) === (p >= thr)) return p.toFixed(d);
  return p.toFixed(6);
}

// 키의 글에 {자리표시}를 채운다. 없는 키는 오류, 값이 없는 자리는 빈 칸(숫자를 지어내지 않는다).
export function t(key, vals = {}) {
  const s = TEXT[key];
  if (s === undefined) throw new Error(`text.js 에 없는 키: ${key}`);
  return s.replace(/\{([^{}]+)\}/g, (_, k) => (vals[k] ?? '') + '');
}
