// 색·글자·간격·움직임 값 한 곳. 값의 출처는 design/화면규격.md 1·2·3절이다.
// 키 이름은 규격의 토큰 이름을 그대로 쓴다. 좌표·크기는 1920×1080 기준판 px 이고, 화면에는 rem(px) 로 넣는다.

// 1.1 무대와 UI 무채색 (밝은 무대)
export const color = {
  'stage.bg': '#E4E7EA',
  floor: '#D3D8DD',
  'grid.minor': '#C4CAD0',
  'grid.major': '#A9B1BA',
  'card.bg': 'rgba(255,255,255,0.94)',
  'card.border': '#C9CFD5',
  'card.shadow': '0 8px 24px rgba(21,24,28,0.10)',
  'foot.bg': 'rgba(228,231,234,0.96)',
  divider: '#D3D8DD',
  'chart.grid': '#7E858D', // 무대 위 그래프 보조선(K7). divider 는 무대에서 1.08:1 이라 안 보여 따로 둔다
  'text.primary': '#15181C',
  'text.secondary': '#3B424A',
  'text.muted': '#58606A',
  'ui.track': '#D3D8DD',
  'ui.fill': '#3B424A',
  'ui.focus': '#15181C',
  'badge.mock.bg': '#15181C',
  'badge.mock.ink': '#FFFFFF',
  leader: '#6B737C', // 카드 안·무대 위 선
  'leader.scene': '#15181C', // 3D 위를 지나는 지시선의 심. 어두운 기계와 밝은 무대를 번갈아 지나 흰 테두리를 같이 둔다
  'leader.halo': '#FFFFFF',
  pin: '#15181C',
  'pin.edge': '#FFFFFF',
  // 1.4 경보. 경보에만 쓴다. 밝은 바탕에서 alarm 은 면으로만 쓰고 그 둘레에 alarm.ink 를 둔다
  alarm: '#FFB020',
  'alarm.ink': '#15181C',
  'alarm.line': '#9A5B00', // 카드 안 경보 선. 3D 에는 안 쓴다
  // 1.5 네 결과와 라벨 도장
  hit: '#13875A',
  miss: '#C8284E',
  false: '#3D5BD9',
  ok: '#6B737C',
  'stamp.defect': '#C8284E',
  'stamp.good': '#3B424A',
};

// 1.1 안개
export const fog = {
  stage: { color: '#E4E7EA', near: 18, far: 60 },
  wall: { color: '#E4E7EA', near: 50, far: 120 }, // stage.fogWall
};

// 1.2 기계 재질 (MeshStandardMaterial)
export const mat = {
  frame: { color: '#2E3237', roughness: 0.85, metalness: 0.15 },
  platen: { color: '#4E545B', roughness: 0.55, metalness: 0.60 },
  chrome: { color: '#A7AEB5', roughness: 0.22, metalness: 0.95 },
  die: { color: '#6A7179', roughness: 0.40, metalness: 0.75 },
  dieFace: { color: '#3A3F45', roughness: 0.60, metalness: 0.60 },
  sleeve: { color: '#858C94', roughness: 0.30, metalness: 0.90 },
  cylinder: { color: '#3F444A', roughness: 0.60, metalness: 0.50 },
  ladle: { color: '#4A5057', roughness: 0.90, metalness: 0.20 },
  melt: { color: '#D5D9DD', roughness: 0.15, metalness: 1.00 },
  belt: { color: '#24272B', roughness: 0.90, metalness: 0.10 },
  roller: { color: '#5B6168', roughness: 0.40, metalness: 0.70 },
  product: { color: '#8A9096', roughness: 0.50, metalness: 0.60 },
  biscuit: { color: '#9AA0A6', roughness: 0.45, metalness: 0.70 },
  cooling: { color: '#4A5057', roughness: 0.50, metalness: 0.50 },
};

// 1.2 조명
export const light = {
  hemi: { sky: '#D9DEE3', ground: '#9AA1A8', intensity: 0.8 },
  key: { color: '#FFFFFF', intensity: 2.2, position: [6, 10, 6], shadowMap: 2048 },
  rim: { color: '#9FB0C2', intensity: 0.8, position: [-8, 6, -6] },
};

// 1.2 환경광(무채색 방 환경을 약하게)
export const env = { intensity: 0.6, sigma: 0.04 };

// 1.1 센서 핀(구)과 마우스 올림 밝기(emissive 에 더함). pinEdge 는 핀 둘레 흰 테두리(뒷면만 그리는 큰 구)
export const pin = { radius: 0.05, emissiveIntensity: 0.6 };
export const pinEdge = { color: '#FFFFFF', scale: 1.6 };
export const hoverPart = { color: '#FFFFFF', intensity: 0.10 };

// 1.3 발열 눈금: v = 0, 0.2, …, 1.0 의 emissive. 사이는 sRGB 직선 보간, emissiveIntensity 1.0
export const heat = ['#000000', '#3D0E0C', '#6E1712', '#A3211A', '#D93324', '#FF5340'];
// 1.3 heat.legend (밝은 무대에서 다시 잼): 위 6색이 금형 앞면에 찍힌 실측색. HTML 범례 띠는 이것으로 그린다(입력색이 아니다)
export const heatLegend = ['#444B53', '#604E56', '#8D5359', '#C05B5E', '#E56D67', '#F48B7B'];

// 1.4 경보 링과 맥박. edge 는 몸통 둘레 검은 테두리(같은 반지름, 관 tube × edgeScale, 뒷면만)
export const alarmRing = { color: '#FFB020', tube: 0.035, segments: [16, 96], edge: '#15181C', edgeScale: 1.8 };
export const alarmPulse = { min: 0.75, max: 1.0, periodMs: 1000 }; // 몸통에만 건다. 테두리는 늘 불투명

// 2.1 글자. size/line 은 px
export const font = {
  family: '"Pretendard Variable", "Malgun Gothic", sans-serif',
  display: { size: 64, line: 72, weight: 700, track: '-0.02em' },
  number: { size: 40, line: 44, weight: 700, track: '0' },
  title: { size: 28, line: 36, weight: 700, track: '-0.01em' },
  body: { size: 22, line: 32, weight: 400, track: '0' },
  label: { size: 18, line: 26, weight: 600, track: '0' },
  footnote: { size: 16, line: 24, weight: 400, track: '0' },
};

// 2.2 간격·모서리·움직임
export const space = [4, 8, 12, 16, 24, 32, 48, 64];
export const safe = { x: 48, top: 40 };
export const radius = { chip: 6, bar: 8, card: 12, pill: 24 };
export const pad = { card: 24, chip: 16, shapY: 16, shapX: 20 };
export const hitMin = 44;
export const dur = { fast: 150, base: 300, slow: 650, cam: 1600, camClose: 1200, explode: 1800, assemble: 2000,
  drop: 400, plate: 2000, wall: 2400, stage: 2500 }; // 둘째 줄은 완성판
// 3.4 lean (K2): 목표점을 부품 범위 중심 쪽으로 이 비율만큼 민다
export const lean = { ratio: 0.25 };

// 3.7 막대 벽. 불량 막대는 MeshBasic·toneMapped false, 양품은 MeshLambert, 판은 반투명 상자 + 테두리선
export const wallBar = { defect: '#FF6B8B', good: '#646A70' };
export const wallPlate = { color: '#EDEEF0', opacity: 0.4, edge: '#EDEEF0' };

export const ease = { out: 'cubic-bezier(0.2, 0, 0, 1)', inOut: 'cubic-bezier(0.65, 0, 0.35, 1)' };

// 1920×1080 기준판 px → rem. 루트 글자 크기는 min(100vw/120, 100vh/67.5) 이다(ui/index.js 가 건다).
export const rem = (px) => `${px / 16}rem`;

// 3D 위를 지나는 SVG 지시선(값 칩·K3 카드 → 부품): 짙은 심 1.5px + 사방 1px 흰 테두리(규격 1.0 토큰 밖 자리)
const halo = (x, y) => `drop-shadow(${x}px ${y}px 0 ${color['leader.halo']})`;
export const sceneLine = `stroke:${color['leader.scene']};stroke-width:1.5;filter:${halo(1, 0)} ${halo(-1, 0)} ${halo(0, 1)} ${halo(0, -1)}`;

// 글자 토큰 하나를 CSS 문자열로
export const typeCss = (k) => {
  const f = font[k];
  return `font:${f.weight} ${rem(f.size)}/${rem(f.line)} ${font.family};letter-spacing:${f.track};`;
};
