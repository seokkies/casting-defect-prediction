// 가로형 콜드챔버 다이캐스팅기를 코드 도형으로만 그린다(외부 모델 파일 없음). 치수는 design/화면규격.md 3.1 표다.
// 일반 구조를 단순하게 그린 개념도라 실제 설비 치수·세부가 아니다(문구 6).
// 부품마다 그룹 하나: 그룹 원점 = 닫힌 상태 범위 중심, 앵커는 자식 Object3D 라 움직임·분해를 따라간다.
import * as THREE from 'three';
import { mat, heat } from '../tokens.js';

// id: [범위 min, 범위 max, 앵커] — 3.1 표의 "범위"·"앵커" 칸(월드 좌표)
export const PARTS = {
  base: [[-4.5, 0, -1.1], [5.1, 0.9, 1.1], [-3.6, 0.9, 1.1]],
  fixed_platen: [[0.325, 0.9, -1.2], [0.875, 3.3, 1.2], [0.6, 3.3, 0]],
  moving_platen: [[-1.425, 1.0, -1.1], [-0.975, 3.2, 1.1], [-1.2, 3.2, 0]],
  tiebars: [[-3.6, 1.16, -0.94], [1.4, 3.04, 0.94], [-2.6, 2.95, 0.85]],
  die_top: [[-0.975, 1.4, -0.7], [-0.325, 2.8, 0.7], [-0.65, 2.8, 0]],
  die_bottom: [[-0.325, 1.4, -0.7], [0.325, 2.8, 0.7], [0, 2.8, 0]],
  sleeve: [[0.875, 1.41, -0.14], [2.175, 1.69, 0.14], [1.525, 1.69, 0]],
  plunger: [[2.0, 1.45, -0.1], [3.72, 1.65, 0.1], [2.9, 1.61, 0]],
  shot_cylinder: [[3.72, 0.9, -0.32], [5.02, 1.87, 0.32], [4.37, 1.87, 0]],
  ladle: [[1.8, 0, -3.2], [3.0, 1.93, -2.0], [2.4, 1.93, -2.6]],
  conveyor: [[-0.95, 0, 1.2], [0.35, 0.75, 4.85], [-0.3, 0.75, 3.6]],
  // 완성판 부품 셋(화면규격 3.5)
  toggle: [[-3.55, 1.4, -0.7], [-1.425, 2.8, 0.7], [-2.29, 2.36, 0.2]],
  cooling: [[-0.89, 0.9, -0.82], [0.24, 2.92, 0.6], [0.2, 2.92, 0.45]],
  biscuit: [[-0.445, 1.41, -0.14], [-0.325, 1.69, 0.14], [-0.385, 1.69, 0]],
};
export const DIE_FACE_X = -0.325;
// 토글 링크(3.5): 뒤판 앞면 x, 닫혔을 때 가동판 뒷면 x, 팔 마디 길이, 위·아래 팔 높이
export const TOGGLE = { backX: -3.15, platenX: -1.425, link: 0.8625, armY: [2.3, 1.9] };

// 움직임 표 하나(화면규격 3.2·3.3): 조립 시작, 분해 오프셋(닫힌 자리 기준), 분해 지연(null = 안 움직임), 경보 링 축, 링 큰 반지름(null = 범위 xz 대각선 절반 × 1.05)
export const MOTION = {
  base: [0.00, [0, 0, 0], null, 'y', null],
  fixed_platen: [0.15, [0, 0, 0], null, 'x', 1.75],
  moving_platen: [0.15, [-2.0, 0, 0], 0.00, 'x', 1.75],
  tiebars: [0.30, [-0.8, 0, 0], 0.20, 'x', 1.35],
  die_top: [0.45, [-1.4, 0.5, 0], 0.05, 'x', 1.05],
  die_bottom: [0.45, [0, 0.5, 0.6], 0.10, 'x', 1.05],
  sleeve: [0.60, [0.4, 0, 1.0], 0.25, 'x', 0.30],
  plunger: [0.60, [0.8, 0, 1.0], 0.30, 'x', 0.30],
  shot_cylinder: [0.60, [1.0, 0, 0], 0.35, 'x', 0.48],
  ladle: [0.70, [0, 0.8, -0.6], 0.40, 'y', 0.80],
  conveyor: [0.70, [0, 0, 1.2], 0.45, 'y', null],
  toggle: [0.30, [-0.6, 1.9, 0], 0.15, 'x', 1.15],
  cooling: [0.45, [-0.7, 1.5, -0.4], 0.12, 'x', 1.20],
  biscuit: [0.45, [-0.5, 0, 0.9], 0.08, 'x', 0.30],
};
// 국자: 대기 → 붓기 자리와 기울기(3.1). 보온로는 고정이고 국자 앞쪽(scoop)만 움직인다
export const SCOOP = { wait: [2.4, 1.75, -2.6], pour: [1.95, 2.05, -0.25], tilt: 55 };
const SEG = 40; // 원기둥 둘레 분할

// ---- 지오메트리 빌더. 위치는 모두 월드 좌표로 받고, 그룹에 넣을 때 원점을 뺀다.
const box = (sx, sy, sz) => new THREE.BoxGeometry(sx, sy, sz);
const cylX = (r, len) => new THREE.CylinderGeometry(r, r, len, SEG).rotateZ(Math.PI / 2); // 축 x
const cylY = (r, h) => new THREE.CylinderGeometry(r, r, h, SEG);
// 모서리 모따기 c 인 상자: yz 사각형을 x 로 밀어내고 bevel 한 단으로 모따기를 낸다
const chamferBox = (sx, sy, sz, c) => {
  const s = new THREE.Shape();
  const w = sz / 2 - c, h = sy / 2 - c;
  s.moveTo(-w, -h); s.lineTo(w, -h); s.lineTo(w, h); s.lineTo(-w, h); s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: sx - 2 * c, bevelEnabled: true, bevelThickness: c, bevelSize: c, bevelSegments: 1 })
    .center().rotateY(Math.PI / 2);
};
// 단면 [[r, y], …]를 y축 둘레로 돌린다
const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), SEG);

// 부품 하나의 조각 목록: [지오메트리, 재질 토큰, 월드 위치, 역할]. 역할: 'scoop' 국자 앞쪽, 'follow' 형개를 따라가는 조각, 'link' 토글 팔 마디(자리는 bendToggle)
function pieces(id) {
  switch (id) {
    case 'base': return [[box(9.6, 0.9, 2.2), 'frame', [0.3, 0.45, 0]]];
    case 'fixed_platen': return [[chamferBox(0.55, 2.4, 2.4, 0.06), 'platen', [0.6, 2.1, 0]]];
    case 'moving_platen': return [[chamferBox(0.45, 2.2, 2.2, 0.06), 'platen', [-1.2, 2.1, 0]]];
    case 'tiebars': {
      const out = [];
      for (const y of [1.25, 2.95]) for (const z of [-0.85, 0.85]) {
        out.push([cylX(0.09, 5.0), 'chrome', [-1.1, y, z]]);
        for (const x of [-3.49, 1.29]) out.push([box(0.22, 0.22, 0.22), 'chrome', [x, y, z]]); // 너트: 막대 끝 안쪽에 맞춘다
      }
      return out;
    }
    // 금형: 맞닿는 면(x = -0.325)에 제품 홈 0.5(z)×0.3(y)×0.08(x). 홈은 판을 파내지 않고 어두운 면으로 0.002 띄워 그린다
    case 'die_top': return [[box(0.65, 1.4, 1.4), 'die', [-0.65, 2.1, 0]], [box(0.08, 0.3, 0.5), 'dieFace', [DIE_FACE_X - 0.038, 2.1, 0]]];
    case 'die_bottom': return [[box(0.65, 1.4, 1.4), 'die', [0, 2.1, 0]], [box(0.08, 0.3, 0.5), 'dieFace', [DIE_FACE_X + 0.038, 2.1, 0]]];
    case 'sleeve': return [
      // 관: 안 r 0.10, 바깥 r 0.14, 길이 1.3 — 단면을 돌린 뒤 축을 x 로 눕힌다
      [lathe([[0.10, -0.65], [0.14, -0.65], [0.14, 0.65], [0.10, 0.65], [0.10, -0.65]]).rotateZ(-Math.PI / 2), 'sleeve', [1.525, 1.55, 0]],
      [cylY(0.08, 0.012), 'dieFace', [1.95, 1.69, 0]], // 윗면 주입구(어두운 원)
    ];
    case 'plunger': return [[cylX(0.10, 0.12), 'sleeve', [2.06, 1.55, 0]], [cylX(0.06, 1.6), 'chrome', [2.92, 1.55, 0]]];
    case 'shot_cylinder': return [[cylX(0.32, 1.3), 'cylinder', [4.37, 1.55, 0]], [box(0.4, 0.33, 0.5), 'cylinder', [4.37, 1.065, 0]]];
    case 'ladle': return [
      [cylY(0.6, 1.2), 'cylinder', [2.4, 0.6, -2.6]], // 보온로
      // 국자: 깊이 0.35, 테두리 y 1.93, 두께 0.03 — 가운데가 (2.4, 1.75)
      [lathe([[0.001, -0.35], [0.18, -0.33], [0.26, -0.22], [0.28, 0], [0.25, 0], [0.23, -0.19], [0.16, -0.30], [0.001, -0.32]]), 'ladle', [2.4, 1.93, -2.6], 'scoop'],
      [new THREE.CircleGeometry(0.235, SEG).rotateX(-Math.PI / 2), 'melt', [2.4, 1.86, -2.6], 'scoop'], // 쇳물 면
      [box(1.0, 0.04, 0.04), 'ladle', [2.4, 1.91, -2.6], 'scoop'], // 팔: 국자 위를 가로지르는 손잡이
    ];
    // 토글: 움직이지 않는 뒤판 + 위·아래 팔(마디 둘이 가운데 관절로 이어진다). 마디 순서는 위 뒤·위 앞·아래 뒤·아래 앞
    case 'toggle': {
      const out = [[box(0.4, 1.4, 1.4), 'platen', [-3.35, 2.1, 0]]];
      for (const y of TOGGLE.armY) for (let k = 0; k < 2; k++) out.push([box(TOGGLE.link, 0.12, 0.4), 'platen', [TOGGLE.backX, y, 0], 'link']);
      return out;
    }
    // 냉각수 배관: 금형 반쪽마다 윗면 위 헤더(z축) + 뒤쪽 내림 관(y축, 받침 윗면 0.9 까지) + 둘을 잇는 관. 가동측(x -0.85)은 형개를 따라간다
    case 'cooling': {
      const out = [];
      for (const x of [-0.85, 0.2]) {
        const role = x < DIE_FACE_X ? 'follow' : undefined;
        out.push([cylY(0.04, 1.2).rotateX(Math.PI / 2), 'cooling', [x, 2.88, 0], role]);
        out.push([cylY(0.04, 0.18).rotateX(Math.PI / 2), 'cooling', [x, 2.88, -0.69], role]);
        out.push([cylY(0.04, 1.98), 'cooling', [x, 1.89, -0.78], role]);
      }
      return out;
    }
    // 비스킷: 고정측 맞닿는 면에서 가동측으로 튀어나온 원판. 닫히면 die_top 안이라 안 보인다
    case 'biscuit': return [[cylX(0.14, 0.12), 'biscuit', [-0.385, 1.55, 0]]];
    case 'conveyor': {
      const out = [[box(0.7, 0.08, 3.0), 'belt', [-0.3, 0.71, 2.7]]];
      for (const z of [1.2, 4.2]) out.push([cylX(0.05, 0.7), 'roller', [-0.3, 0.71, z]]);
      for (const x of [-0.6, 0.0]) for (const z of [1.35, 4.05]) out.push([box(0.05, 0.67, 0.05), 'roller', [x, 0.335, z]]);
      for (const x of [-0.65, 0.05]) out.push([box(0.6, 0.25, 0.5), 'belt', [x, 0.125, 4.6]]); // 트레이: 양품, 불량
      return out;
    }
    default: throw new Error(`없는 부품: ${id}`);
  }
}

// { id: THREE.Group } 를 돌려준다. 재질은 부품마다 따로 만든다(발열·강조가 부품 하나에만 걸리게).
export function assembleCaster() {
  const groups = {};
  for (const [id, [lo, hi, anchor]] of Object.entries(PARTS)) {
    const origin = new THREE.Vector3(...lo.map((v, i) => (v + hi[i]) / 2));
    const g = new THREE.Group();
    g.name = id;
    g.position.copy(origin);
    const mats = {};
    // 국자 앞쪽은 대기 자리를 축으로 하는 하위 그룹이라 붓기 때 따로 옮기고 기울인다
    const scoop = new THREE.Group();
    scoop.position.set(...SCOOP.wait).sub(origin);
    const follow = new THREE.Group(); // 형개 거리만큼 x 로 옮긴다(가동측 냉각 관)
    const armMeshes = [];
    for (const [geo, tok, at, role] of pieces(id)) {
      const inScoop = role === 'scoop';
      mats[tok] ??= new THREE.MeshStandardMaterial({
        ...mat[tok],
        ...(tok === 'melt' ? { emissive: heat[1] } : {}), // 규격 1.2: 쇳물 emissive 는 heat.1 고정
        side: id === 'ladle' ? THREE.DoubleSide : THREE.FrontSide, // 국자 안쪽 면이 보이게
        name: tok, // 발열이 쇳물(melt)을 건너뛰는 데 쓴다
      });
      const m = new THREE.Mesh(geo, mats[tok]);
      m.position.set(...at).sub(inScoop ? new THREE.Vector3(...SCOOP.wait) : origin);
      m.castShadow = m.receiveShadow = true;
      (inScoop ? scoop : role === 'follow' ? follow : g).add(m);
      if (role === 'link') armMeshes.push(m);
    }
    const a = new THREE.Object3D();
    a.name = `${id}:anchor`;
    a.position.set(...anchor).sub(origin);
    g.add(a);
    if (scoop.children.length) g.add(scoop);
    if (follow.children.length) g.add(follow);
    g.userData = {
      home: origin.clone(), anchor: a, scoop: scoop.children.length ? scoop : null,
      follow: follow.children.length ? follow : null, armMeshes, mats: Object.values(mats),
    };
    groups[id] = g;
  }
  bendToggle(groups.toggle, 0);
  return groups;
}

// 토글 팔을 가동판이 d(0~1.2)만큼 열린 자리에 맞춘다(3.5). 관절이 나가는 거리 = √(마디² − ((1.725 − d)/2)²), 위 팔 +y, 아래 팔 −y
export function bendToggle(g, d) {
  const { backX, platenX, link, armY } = TOGGLE;
  const half = (platenX - d - backX) / 2;
  const out = Math.sqrt(Math.max(0, link * link - half * half));
  const home = g.userData.home, lk = g.userData.armMeshes;
  armY.forEach((y, i) => {
    const s = i === 0 ? 1 : -1;
    const ang = Math.atan2(s * out, half);
    lk[2 * i].position.set(backX + half / 2 - home.x, y + s * out / 2 - home.y, -home.z);
    lk[2 * i].rotation.z = ang;
    lk[2 * i + 1].position.set(backX + half * 1.5 - home.x, y + s * out / 2 - home.y, -home.z);
    lk[2 * i + 1].rotation.z = -ang;
  });
}

// 제품(3.6): 판 0.30 × 0.10 × 0.40 + 판의 -z 끝 가운데 탕도 0.06 × 0.06 × 0.15 + 탕도 끝 꼭지(y축) r 0.09 높이 0.08.
// 벨트에 누운 자세가 기준이고 원점은 판 가운데. 금형 안 자세(판이 x 에 수직, 꼭지 아래)는 DIE_POSE 회전
export function productPiece() {
  const prodMat = new THREE.MeshStandardMaterial({ ...mat.product });
  const g = new THREE.Group();
  for (const [geo, z] of [[box(0.30, 0.10, 0.40), 0], [box(0.06, 0.06, 0.15), -0.275], [cylY(0.09, 0.08), -0.35]]) {
    const m = new THREE.Mesh(geo, prodMat);
    m.position.z = z;
    m.castShadow = true;
    g.add(m);
  }
  return g;
}
// 누운 자세의 축 (x, y, z) → 금형 안 (z, x, y): 판의 두께(y)가 x 로, 꼭지 쪽(-z)이 아래(-y)로 간다
export const DIE_POSE = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
  new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)));
