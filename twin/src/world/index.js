// 진짜 월드: 무대(바닥·조명·그림자), 코드 도형 기계(machine.js), 카메라 샷, 프레임 루프. design/월드함수.md 의 함수를 전부 가진다.
// 값의 출처는 design/화면규격.md 1.1·1.2(무대·재질·조명)와 3절(기계·카메라)이다.
import * as THREE from 'three';
import { color, fog, light, dur, heat, alarmRing, alarmPulse, pin, pinEdge, hoverPart, env, lean } from '../tokens.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { buildWall } from './wall.js';
import { ladderFor, firstRung, nextRung, RULE } from './quality.js';
import { assembleCaster, PARTS, MOTION, SCOOP, DIE_FACE_X, bendToggle, productPiece, DIE_POSE } from './machine.js';

const FLOOR_R = 30;
// 카메라 자리 여섯 개(화면규격 3.4). 값 순서는 목표점, r, az(°, +z 에서 +x 쪽), el(°), fov(°). part_close·wall_plate 목표점은 부를 때 계산한다
const CAM_VIEWS = {
  cell_wide: [[0.3, 1.7, 0.6], 16.0, 35, 28, 35],
  machine_34: [[-0.6, 1.39, 0.3], 18.1, 22, 12, 32],
  die_open: [[1.3, 1.45, 0.6], 17.5, 20, 15, 34],
  part_close: [null, null, 22, 12, 32],
  wall_wide: [[0, 1.5, 0], 38.0, 30, 32, 35],
  wall_plate: [null, 36.0, 30, 4, 35],
};
const SIDE_SHIFT = 0.15; // 288 / 1920
// 캔버스는 창 전체, 화면 판(#ui)은 가운데 16:9 상자(ui/index.js). 투영은 상자에 맞추고 상자 밖은 같은 시야를 이어 그린다
const boxOf = (w, h) => {
  const bw = Math.min(w, h * 16 / 9), bh = Math.min(h, w * 9 / 16);
  return { bw, bh, ox: (w - bw) / 2, oy: (h - bh) / 2 };
};
// part_close 식의 계수(화면규격 3.4): r = clamp(fit × 가로 길이, rMin, rMax), 상자는 부품(켜진 경보 링과 합침),
// 목표점 = (cx − shift·r·cos az, top − drop·r, shift·r·sin az). 상자를 화면 x 1024, 기계 윗끝 3.3m 를 y 300 근처로
const CLOSE_FIT = { fit: 3.4, rMin: 9.5, rMax: 18.1, top: 3.3, drop: 0.127, shift: 0.034 };
const clip01 = (v) => Math.min(1, Math.max(0, v));
const smoothEnd = (t) => 1 - (1 - t) ** 3;
const phase = (t, a, b) => clip01((t - a) / (b - a));
const smoothBoth = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2); // tokens ease.inOut 과 같은 모양의 3차
const GRID = [[0.5, 'grid.minor', 0.002], [2.5, 'grid.major', 0.004]]; // 간격, 색 토큰, 높이(굵은 선이 가는 선 위에)

export function mountWorld(canvas, data) {
  const freeze = () => document.documentElement.classList.contains('freeze');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping; // 스텁과 같은 색감
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft 는 r18x 에서 빠져 그릴 때 PCF 로 바뀐다. 그대로 두면 시작 컴파일과 셰이더 키가 달라 벽이 처음 뜰 때 다시 컴파일한다

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(color['stage.bg']);
  scene.fog = new THREE.Fog(fog.stage.color, fog.stage.near, fog.stage.far);

  // 금속 재질(metalness 0.5~1)은 비출 환경이 없으면 검게 나온다. 무채색 방 환경을 약하게 깐다(화면규격 1.2)
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), env.sigma).texture;
  scene.environmentIntensity = env.intensity;
  pmrem.dispose();

  // ---- 조명: 반구광 + 주광(그림자는 주광만) + 뒤쪽 테두리광
  scene.add(new THREE.HemisphereLight(light.hemi.sky, light.hemi.ground, light.hemi.intensity));
  const key = new THREE.DirectionalLight(light.key.color, light.key.intensity);
  key.position.set(...light.key.position);
  key.castShadow = true;
  key.shadow.mapSize.set(light.key.shadowMap, light.key.shadowMap);
  Object.assign(key.shadow.camera, { left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 40 }); // 기계 범위(x -4.5..5.1, z -3.2..4.85)를 덮는다
  key.shadow.bias = -0.0005;
  scene.add(key);
  const rim = new THREE.DirectionalLight(light.rim.color, light.rim.intensity);
  rim.position.set(...light.rim.position);
  scene.add(rim);

  // ---- 바닥 원판과 격자. 원판은 불투명이라 조립 전 바닥 아래 부품을 가린다
  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(FLOOR_R, 96).rotateX(-Math.PI / 2),
    // 깊이를 뒤로 밀어 격자선이 원판에 묻히지 않게 한다. Lambert: 환경광 거울 반사로 바닥이 뜨지 않게
    new THREE.MeshLambertMaterial({ color: color.floor, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 4 }),
  );
  floor.receiveShadow = true;
  scene.add(floor);
  for (const [step, tok, y] of GRID) {
    const g = new THREE.GridHelper(FLOOR_R * 2, (FLOOR_R * 2) / step, color[tok], color[tok]);
    g.position.y = y;
    scene.add(g);
  }

  // ---- 기계: 부품 14개, 부품마다 그룹 하나
  const parts = assembleCaster();
  for (const g of Object.values(parts)) scene.add(g);

  // ---- K7 막대 벽과 임계값 판(wall.js, 화면규격 3.7). plateV 는 판 높이(확률), wall_plate 목표점이 따라간다
  const wall = buildWall(data);
  scene.add(wall.wallRoot);
  let plateV = data?.meta?.threshold ?? 0;

  const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 200);
  camera.up.set(0, 1, 0);

  // ---- 카메라: 샷은 목표점 기준 구면 좌표(r, az, el)와 fov(화면규격 3.4). 비행은 같은 좌표로 보간한다
  const cam = { target: new THREE.Vector3(), r: 16, az: 35, el: 28, fov: 35, side: 0 };
  let flight = null;
  let aim = { name: null, to: null }; // 마지막 setCamera 의 샷과 목표(setPlate 가 wall_plate 목표점을 옮긴다)
  const applyCam = () => {
    const az = THREE.MathUtils.degToRad(cam.az), el = THREE.MathUtils.degToRad(cam.el);
    camera.position.set(
      cam.target.x + cam.r * Math.cos(el) * Math.sin(az),
      cam.target.y + cam.r * Math.sin(el),
      cam.target.z + cam.r * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(cam.target);
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, { bw, bh } = boxOf(w, h);
    // 샷의 fov 는 상자 높이 기준이다. 캔버스가 상자보다 높으면 그만큼 시야를 넓힌다
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * h / bh));
    camera.aspect = w / h;
    // side: 투영만 상자 너비의 15% 밀어 피사체를 카드 반대편으로(1 = 카드 오른쪽 → 피사체 왼쪽)
    if (cam.side) camera.setViewOffset(w, h, cam.side * bw * SIDE_SHIFT, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  const box3 = new THREE.Box3();
  const shotOf = (name, opts) => {
    if (!Object.hasOwn(CAM_VIEWS, name)) throw new Error(`없는 카메라 샷: ${name}`);
    let [target, r, az, el, fov] = CAM_VIEWS[name];
    if (name === 'part_close') {
      if (!parts[opts.part]) throw new Error(`part_close 에 부품이 없다: ${opts.part}`);
      // 금형은 두 쪽을 한 덩어리로 잡는다(경보 링이 맞닿는 면에 있어 한쪽만 잡으면 잘린다). 지금 분해·형개 상태의 범위
      const ids = opts.part === 'die_top' || opts.part === 'die_bottom' ? ['die_top', 'die_bottom'] : [opts.part];
      box3.makeEmpty();
      for (const id of ids) box3.union(new THREE.Box3().setFromObject(parts[id]));
      // 켜진 경보 링은 부품과 한 상자로 잡는다: 부품만 x 1024 에 두면 링이 멈춤 카드 밑에 깔린다(화면규격 2.8)
      if (alarmOn) box3.union(new THREE.Box3().setFromObject(rings[alarmOn]));
      const size = box3.getSize(new THREE.Vector3()), mid = box3.getCenter(new THREE.Vector3());
      const a = THREE.MathUtils.degToRad(az), k = CLOSE_FIT;
      const wide = size.x * Math.cos(a) + size.z * Math.sin(a); // 화면에서 가로로 보이는 길이(m)
      r = Math.min(k.rMax, Math.max(k.rMin, k.fit * wide));
      // z 는 부품 cz 가 아니라 기계 축(0) 위에서 다가간다. 뒤쪽 부품(국자)을 따라가면 앞 부품이 화면 아래로 쏟아진다
      target = [mid.x - k.shift * r * Math.cos(a), k.top - k.drop * r, k.shift * r * Math.sin(a)];
    }
    if (name === 'wall_plate') target = [0, plateV * wall.UNIT, 0]; // 판 높이 눈높이. setPlate 가 따라 옮긴다
    // lean(K2): 다가가지 않고 목표점만 그 부품 범위 중심 쪽으로 lean.ratio 만큼 민다(화면규격 3.4)
    if (opts.lean != null) {
      if (name !== 'machine_34') throw new Error(`lean 은 machine_34 에서만: ${name}`);
      need(opts.lean);
      target = new THREE.Vector3(...target).lerp(parts[opts.lean].userData.home, lean.ratio).toArray();
    }
    return { target: new THREE.Vector3(...target), r, az, el, fov };
  };

  function setCamera(name, opts = {}) {
    const to = shotOf(name, opts);
    to.side = opts.side === 'right' ? 1 : opts.side === 'left' ? -1 : 0;
    const ms = freeze() ? 0 : opts.ms ?? (name === 'part_close' ? dur.camClose : opts.lean != null ? dur.slow : dur.cam);
    if (flight) flight.done(); // 마지막 호출이 이긴다. 앞 Promise 는 바로 풀린다
    // reset() 뒤 아직 안 그렸으면 화면에 남은 앞 장면 시점에서 날아간다(cell_wide 로 한 프레임 튀었다 오지 않게)
    const from = ms > 0 && shownCam ? shownCam : { ...cam, target: cam.target.clone() };
    shownCam = null;
    const dAz = ((((to.az - from.az) % 360) + 540) % 360) - 180; // 짧은 쪽으로 돈다
    aim = { name, to };
    return new Promise((resolve) => {
      const set = (k) => {
        cam.target.lerpVectors(from.target, to.target, k);
        for (const f of ['r', 'el', 'fov', 'side']) cam[f] = from[f] + (to[f] - from[f]) * k;
        cam.az = from.az + dAz * k;
      };
      if (ms <= 0) { set(1); applyCam(); flight = null; resolve(); return; }
      const t0 = performance.now();
      flight = {
        step(now) {
          const k = clip01((now - t0) / ms);
          set(smoothBoth(k));
          if (k >= 1) { flight = null; resolve(); }
        },
        done() { flight = null; resolve(); },
      };
    });
  }

  // 앵커를 화면 판(16:9 상자) CSS px 로 투영한다. 카메라 뒤·상자 밖·숨은 부품이면 visible false
  const v = new THREE.Vector3();
  const toScreen = (shown) => {
    v.project(camera);
    const w = canvas.clientWidth, h = canvas.clientHeight, { bw, bh, ox, oy } = boxOf(w, h);
    const x = (v.x + 1) / 2 * w - ox, y = (1 - v.y) / 2 * h - oy;
    return { x, y, visible: shown && v.z < 1 && x >= 0 && x <= bw && y >= 0 && y <= bh };
  };
  function anchor(part) {
    const g = parts[part];
    if (!g) throw new Error(`없는 부품: ${part}`);
    g.userData.anchor.getWorldPosition(v);
    return toScreen(g.visible);
  }
  // 벨트 칸 0·1·2 또는 통 'good'·'defect' 의 제품 윗면 위(칸 +0.20, 통 +0.25, 규격 3.6 표). 제품을 따라 움직이고, 그 자리에 제품이 없으면 visible false
  function beltAnchor(where) {
    const inBin = where === 'good' || where === 'defect';
    if (!inBin && ![0, 1, 2].includes(where)) throw new Error(`없는 벨트 자리: ${where}`);
    const m = inBin ? (belt.bin?.label === where ? belt.bin.mesh : null) : belt.slots[where];
    if (!m) return { x: 0, y: 0, visible: false };
    v.copy(m.position).y += inBin ? 0.25 : 0.20;
    return toScreen(m.visible);
  }
  const need = (part) => { if (part != null && !parts[part]) throw new Error(`없는 부품: ${part}`); };

  // ---- 움직임: 부품 위치 = 집 + 사이클 오프셋 × (1 − 분해) + 분해 오프셋 × 분해 + 조립 높이(화면규격 3.1·3.2)
  const mo = {};
  for (const [id, [asm, exOff, exDelay]] of Object.entries(MOTION)) mo[id] = { asm, exOff, exDelay, cyc: [0, 0, 0], ay: 0, ex: 0 };
  const state = { cycle: null, pour: 0 };
  const scoop = parts.ladle.userData.scoop;
  const scoopHome = scoop.position.clone();
  const scoopDelta = new THREE.Vector3(...SCOOP.pour).sub(new THREE.Vector3(...SCOOP.wait));
  // 제품(부품 ID 아님, 화면규격 3.6 모양): 형개 때 맞닿는 면에서 벨트 시작으로 포물선을 그리며 눕고, 배출 때 벨트를 따라 칸 0까지.
  // P1 y 는 판 두께 0.10 이 벨트 윗면 0.75 에 닿는 높이
  const product = productPiece();
  product.visible = false;
  scene.add(product);
  const P0 = new THREE.Vector3(-0.325, 2.1, 0), P1 = new THREE.Vector3(-0.3, 0.80, 1.4), ARC = 0.4;
  const LYING = new THREE.Quaternion();

  // 벨트 세 칸과 통 둘(화면규격 3.6). 제품 메시 넷(벨트 셋 + 통 하나)을 시작할 때 복제해 두고 자리·보이기만 바꾼다
  const SLOT_Z = [1.7, 2.7, 3.7], BELT_X = -0.3, BELT_Y = 0.80, BELT_END = 4.2;
  const BIN_X = { good: -0.65, defect: 0.05 }, BIN_Y = 0.20, BIN_Z = 4.6;
  const SNAP_MS = 500; // 앞 호출과 이보다 가까우면(초당 10·30샷) 움직임 없이 끝 자리. 초당 1샷은 1000
  const stock = Array.from({ length: 4 }, () => { const m = product.clone(); scene.add(m); return m; });
  // slots: 칸 0·1·2 의 메시. bin: { mesh, label, go } 통에 남은 마지막 제품, go 는 떨어지는 중일 때 { from, t0, msA }
  // armed: setBelt 뒤 새 샷의 형체(t < 4/6)가 지났다. 그 샷의 형개·배출(4/6~1) 동안 벨트가 한 칸 미리 흘러 새 제품 자리를 비운다
  const belt = { on: false, slots: [null, null, null], bin: null, last: -Infinity, armed: false };
  const spot = new THREE.Vector3(), beltEnd = new THREE.Vector3(BELT_X, BELT_Y, BELT_END);
  const stepBelt = (now) => {
    const drift = belt.on && belt.armed && state.cycle != null ? phase(state.cycle, 4 / 6, 1) : 0;
    const onStage = mo.die_top.ex === 0 && mo.base.ay === 0; // 분해·조립 중에는 기계 제품처럼 숨긴다
    for (const m of stock) m.visible = false;
    belt.slots.forEach((m, i) => {
      if (!m) return;
      spot.set(BELT_X, BELT_Y, Math.min(BELT_END, SLOT_Z[i] + drift)); // 칸 2 는 벨트 끝에서 라벨을 기다린다
      const go = m.userData.go, k = go ? clip01((now - go.t0) / dur.base) : 1;
      if (go) m.position.lerpVectors(go.from, spot, smoothBoth(k)); else m.position.copy(spot);
      if (k >= 1) m.userData.go = null;
      m.visible = onStage;
    });
    const b = belt.bin;
    if (!b) return;
    const bx = BIN_X[b.label], e = b.go ? Math.max(0, now - b.go.t0) : Infinity; // 프레임 시각은 부른 시각보다 이를 수 있다
    if (b.go && e < b.go.msA) b.mesh.position.lerpVectors(b.go.from, beltEnd, smoothBoth(e / b.go.msA));
    else {
      // 벨트 끝에서 통으로: s 0~1 동안 x·z 는 곧게, y 는 0.80 − 0.60 s²(규격 3.6)
      const s = b.go ? clip01((e - b.go.msA) / dur.drop) : 1;
      b.mesh.position.set(BELT_X + (bx + 0.3) * s, BELT_Y - 0.60 * s * s, BELT_END + (BIN_Z - BELT_END) * s);
      if (s >= 1) b.go = null;
    }
    b.mesh.visible = onStage;
  };

  const place = () => {
    for (const [id, m] of Object.entries(mo)) {
      const { home } = parts[id].userData, e = m.ex;
      parts[id].position.set(
        home.x + m.cyc[0] * (1 - e) + m.exOff[0] * e,
        home.y + m.cyc[1] * (1 - e) + m.exOff[1] * e + m.ay,
        home.z + m.cyc[2] * (1 - e) + m.exOff[2] * e,
      );
    }
    const k = state.pour * (1 - mo.ladle.ex);
    scoop.position.copy(scoopHome).addScaledVector(scoopDelta, k);
    scoop.rotation.z = THREE.MathUtils.degToRad(SCOOP.tilt) * k;
    // 형개를 따라가는 것: 가동측 냉각 관은 금형과 같이, 토글 팔은 가동판 뒷면까지 꺾인다. 분해 중에는 그만큼 줄어 곧게 펴진다
    parts.cooling.userData.follow.position.x = mo.die_top.cyc[0] * (1 - mo.cooling.ex);
    bendToggle(parts.toggle, -mo.moving_platen.cyc[0] * (1 - mo.toggle.ex));
    const t = state.cycle;
    product.visible = t != null && t >= 4 / 6 && mo.die_top.ex === 0 && mo.base.ay === 0;
    if (product.visible) {
      const a = phase(t, 4 / 6, 5 / 6);
      product.position.lerpVectors(P0, P1, a);
      product.position.y += 4 * ARC * a * (1 - a);
      product.quaternion.slerpQuaternions(DIE_POSE, LYING, a);
      product.position.z += (SLOT_Z[0] - P1.z) * phase(t, 5 / 6, 1);
    }
    stepBelt(performance.now());
  };

  // 조립: 부품 i 가 시작ᵢ 부터 0.30 동안 -(높이 + 0.3) 에서 제자리로(ease.out). 바닥 원판이 아래를 가린다
  const box3h = new THREE.Box3();
  const heightOf = {};
  for (const id of Object.keys(parts)) heightOf[id] = box3h.setFromObject(parts[id]).getSize(new THREE.Vector3()).y;
  function setAssemble(t) {
    for (const [id, m] of Object.entries(mo)) m.ay = -(heightOf[id] + 0.3) * (1 - smoothEnd(clip01((t - m.asm) / 0.30)));
    place();
  }

  // 샷 한 번: 형체(0~1/6) → 주탕 → 사출 → 응고 → 형개 → 배출(5/6~1). t = 0 은 열린 채 형체 시작. 형개 1.2, 사출 1.0
  function setCycle(t) {
    state.cycle = t;
    if (t < 4 / 6) belt.armed = true;
    const open = 1 - smoothBoth(phase(t, 0, 1 / 6)) + smoothBoth(phase(t, 4 / 6, 5 / 6));
    const inject = smoothBoth(phase(t, 2 / 6, 3 / 6)) - smoothBoth(phase(t, 5 / 6, 1));
    state.pour = Math.sin(Math.PI * phase(t, 1 / 6, 2 / 6));
    mo.moving_platen.cyc = [-1.2 * open, 0, 0];
    mo.die_top.cyc = [-1.2 * open, 0, 0];
    mo.plunger.cyc = [-1.0 * inject, 0, 0];
    place();
  }

  // 분해: tᵢ = clamp((t − 지연ᵢ)/0.55) 에 ease.inOut. 오프셋이 사이클 위치를 대신하므로 열린 금형에서 그대로 이어진다
  function setApart(t) {
    for (const m of Object.values(mo)) m.ex = m.exDelay == null ? 0 : smoothBoth(clip01((t - m.exDelay) / 0.55));
    place();
  }
  // 발열: heat 6점 사이를 sRGB 직선 보간해 그 부품 재질의 emissive 로(규격 1.3). 쇳물은 heat.1 고정이라 건너뛴다
  const heatColor = (v) => {
    const x = clip01(v) * (heat.length - 1), i = Math.min(heat.length - 2, Math.floor(x));
    return new THREE.Color(heat[i]).lerp(new THREE.Color(heat[i + 1]), x - i);
  };
  // emissive = 발열 색 + 마우스 올림 밝기. 둘이 서로를 덮지 않게 한 곳에서 칠한다
  const heatOf = {};
  let hovered = null;
  const HOVER = new THREE.Color(hoverPart.color).multiplyScalar(hoverPart.intensity);
  const paint = (part) => {
    const c = heatOf[part] == null ? new THREE.Color(0) : heatColor(heatOf[part]);
    if (part === hovered) c.add(HOVER);
    for (const m of parts[part].userData.mats) if (m.name !== 'melt') { m.emissive.copy(c); m.emissiveIntensity = 1.0; }
  };
  // 칠한 값(heatOf)은 목표값(heatGoal)을 시간상수 300ms 로 따라간다: 샷마다 바꿔도 넓은 면이 번쩍이지 않게.
  // null(끄기)·freeze(움직임 줄이기 포함)는 바로. 꺼진 부품은 0 에서 출발한다(0 과 null 은 같은 색이다)
  const HEAT_TAU = 300;
  const heatGoal = {};
  let heatAt = 0;
  function setHeat(part, v) {
    if (!parts[part]) throw new Error(`없는 부품: ${part}`);
    heatGoal[part] = v;
    if (v == null || freeze()) heatOf[part] = v;
    else if (heatOf[part] == null) heatOf[part] = 0;
    paint(part);
  }
  // 프레임마다 한 걸음(rAF 시각은 부른 시각보다 이를 수 있어 0 아래는 0). 다가가는 중이면 true(그 프레임을 그린다). 0.001 안이면 목표에 붙인다
  function stepHeat(now) {
    const a = heatAt ? 1 - Math.exp(-Math.max(0, now - heatAt) / HEAT_TAU) : 0;
    heatAt = now;
    let moved = false;
    for (const part of Object.keys(heatGoal)) {
      const goal = heatGoal[part], cur = heatOf[part];
      if (cur === goal) continue;
      heatOf[part] = Math.abs(goal - cur) < 0.001 ? goal : cur + (goal - cur) * a;
      paint(part);
      moved = true;
    }
    return moved;
  }
  function setHover(part) {
    need(part);
    const prev = hovered;
    hovered = part ?? null;
    if (prev) paint(prev);
    if (hovered) paint(hovered);
  }

  // 센서 핀: 부품마다 앵커 자리에 구 하나를 미리 만들어 두고 보이기만 바꾼다(규격 1.1 pin)
  const pinSkin = new THREE.MeshStandardMaterial({ color: color.pin, emissive: color.pin, emissiveIntensity: pin.emissiveIntensity });
  const pinGeo = new THREE.SphereGeometry(pin.radius, 16, 12);
  // 흰 테두리: 뒷면만 그리는 큰 구를 자식으로. 짙은 부품 위에선 테두리가, 밝은 부품 위에선 심이 선다(규격 1.1 pin.edge)
  const pinEdgeGeo = new THREE.SphereGeometry(pin.radius * pinEdge.scale, 16, 12);
  const pinEdgeSkin = new THREE.MeshBasicMaterial({ color: pinEdge.color, side: THREE.BackSide, toneMapped: false });
  const pins = {};
  for (const [id, g] of Object.entries(parts)) {
    pins[id] = new THREE.Mesh(pinGeo, pinSkin);
    pins[id].add(new THREE.Mesh(pinEdgeGeo, pinEdgeSkin));
    pins[id].position.copy(g.userData.anchor.position);
    pins[id].visible = false;
    g.add(pins[id]);
  }
  function setPins(list) {
    for (const id of list ?? []) need(id);
    const on = new Set(list ?? []);
    for (const [id, m] of Object.entries(pins)) m.visible = on.has(id);
  }

  // 자동 회전: 방위각을 초당 degPerSec 만큼. 비행 중·freeze 면 멈춘다
  let spin = 0;
  function setOrbit(degPerSec) { spin = Number(degPerSec) || 0; }

  // 경보 링: 시작할 때 부품마다 만들어 두고 보이기만 바꾼다(규격 3.3). 금형 두 쪽은 맞닿는 면의 링 하나를 같이 쓴다
  // 테두리: 같은 반지름의 굵은 토러스를 뒷면만, 불투명으로 링 자식에 단다. 맥박은 몸통(ringMat)에만 건다(규격 1.4 alarm.ring)
  const ringMat = new THREE.MeshBasicMaterial({ color: alarmRing.color, toneMapped: false, fog: false, transparent: true });
  const ringEdgeMat = new THREE.MeshBasicMaterial({ color: alarmRing.edge, side: THREE.BackSide, toneMapped: false, fog: false });
  const rings = {};
  for (const [id, [lo, hi]] of Object.entries(PARTS)) {
    if (id === 'die_bottom') continue;
    const [, , , axis, R] = MOTION[id];
    const ringRadius = R ?? Math.hypot(hi[0] - lo[0], hi[2] - lo[2]) / 2 * 1.05;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(ringRadius, alarmRing.tube, ...alarmRing.segments), ringMat);
    ring.add(new THREE.Mesh(new THREE.TorusGeometry(ringRadius, alarmRing.tube * alarmRing.edgeScale, ...alarmRing.segments), ringEdgeMat));
    if (axis === 'x') ring.rotation.y = Math.PI / 2; else ring.rotation.x = Math.PI / 2;
    if (id === 'die_top') ring.position.x = DIE_FACE_X - parts.die_top.userData.home.x; // 중심은 부품 범위 중심(그룹 원점)
    ring.visible = false;
    parts[id].add(ring);
    rings[id] = ring;
  }
  rings.die_bottom = rings.die_top;
  let alarmOn = null;
  function setAlarm(part) {
    need(part);
    for (const r of Object.values(rings)) r.visible = false;
    alarmOn = part ?? null;
    if (part != null) rings[part].visible = true;
  }

  // 벨트 제품을 한 번에 정한다(월드함수.md). 부를 때마다 한 칸씩 흐른다고 보고 앞 칸 i 의 메시를 칸 i+1 로 옮긴다.
  // alarms 는 길이(0~3)만 쓴다(꼬리표는 장면의 HTML 칩). dropped 는 칸 2 를 떠난 제품의 실제 라벨, 그 통으로 떨어지고 통의 앞 제품은 치운다
  function setBelt(alarms, dropped = null) {
    const now = performance.now();
    if (alarms == null) {
      Object.assign(belt, { on: false, slots: [null, null, null], bin: null, armed: false });
      stepBelt(now);
      return;
    }
    if (!Array.isArray(alarms) || alarms.length > 3) throw new Error(`setBelt alarms 는 길이 0~3 배열: ${alarms}`);
    if (dropped != null && !Object.hasOwn(BIN_X, dropped)) throw new Error(`setBelt dropped 는 'good'·'defect'·null: ${dropped}`);
    stepBelt(now); // 지금 보이는 자리에서 출발한다
    const glide = !freeze() && now - belt.last >= SNAP_MS;
    belt.last = now;
    const old = belt.slots, n = alarms.length, after = [null, null, null];
    for (let i = 1; i < n; i++) after[i] = old[i - 1];
    const bin = dropped == null ? belt.bin : { mesh: old[2], label: dropped, go: null };
    const used = new Set([...after, bin?.mesh]);
    const spare = stock.filter((m) => !used.has(m));
    for (let i = 0; i < n; i++) after[i] ??= spare.shift(); // 칸 0 과, 앞 칸이 비어 있던 자리(이동·처음)는 그 자리에 바로 놓는다
    if (bin && !bin.mesh) bin.mesh = spare.shift();
    for (const m of stock) m.userData.go = null;
    if (glide) {
      for (let i = 1; i < n; i++) if (after[i] === old[i - 1]) after[i].userData.go = { from: after[i].position.clone(), t0: now };
      if (dropped != null && bin.mesh === old[2]) {
        const from = bin.mesh.position.clone();
        bin.go = { from, t0: now, msA: dur.base * Math.min(1, from.distanceTo(beltEnd) / 0.5) }; // 벨트 끝까지 남은 길만큼
      }
    }
    Object.assign(belt, { on: true, slots: after, bin, armed: false });
    stepBelt(now);
  }

  // 막대 벽(화면규격 3.7): t 0~0.45 잘림 평면(법선 -z)이 z 4.95 → -3.3 으로 가며 기계를 앞에서부터 지운다. 그 뒤 기계를 숨긴다.
  // 막대는 앞줄부터 솟고(wall.rise), 안개는 0.45~1 에서 stage → wall 로. 잘림은 기계 재질에만 걸려 바닥·격자·막대는 남는다
  const WIPE = { end: 0.45, z0: 4.95, z1: -3.3 };
  const cut = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e5);
  const fogFrom = new THREE.Color(fog.stage.color), fogTo = new THREE.Color(fog.wall.color);
  renderer.localClippingEnabled = true;
  // opts.bars false(K7): 막대를 숨기고 솟게 하지 않는다. 잘림·기계 숨기기·안개는 그대로
  function setWall(t, { bars = true } = {}) {
    if (!Number.isFinite(t)) throw new Error(`setWall t 는 0~1 숫자: ${t}`);
    const k = clip01(t);
    cut.constant = k > 0 ? WIPE.z0 + (WIPE.z1 - WIPE.z0) * phase(k, 0, WIPE.end) : 1e5; // 평면보다 z 가 큰 쪽이 안 그려진다
    for (const g of Object.values(parts)) g.visible = k < WIPE.end;
    wall.wallRoot.visible = bars && k > 0;
    if (bars) wall.grow(k);
    const f = phase(k, WIPE.end, 1);
    scene.fog.color.lerpColors(fogFrom, fogTo, f);
    scene.fog.near = fog.stage.near + (fog.wall.near - fog.stage.near) * f;
    scene.fog.far = fog.stage.far + (fog.wall.far - fog.stage.far) * f;
  }
  // 임계값 판을 확률 v 높이에. null 이면 숨긴다. wall_plate 로 가는 중이거나 가 있으면 목표점이 판을 따라간다
  function setPlate(v) {
    if (v == null) { wall.plate.visible = false; return; }
    if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error(`setPlate v 는 0~1 숫자 또는 null: ${v}`);
    plateV = v;
    wall.placePlate(v);
    wall.plate.visible = true;
    if (aim.name === 'wall_plate') {
      aim.to.target.y = v * wall.UNIT;
      if (!flight) cam.target.y = aim.to.target.y;
    }
  }
  // 화면 판 CSS px(앵커와 같은 좌표) 자리의 막대가 shots 의 몇 번째인지. 없거나 벽이 안 보이면 -1
  const caster = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function barAt(x, y) {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!wall.wallRoot.visible || !w || !h) return -1;
    const { ox, oy } = boxOf(w, h);
    caster.setFromCamera(ndc.set(((x + ox) / w) * 2 - 1, 1 - ((y + oy) / h) * 2), camera);
    return wall.probe(caster);
  }

  // 장면 전환 막: reset() 때 지금 화면을 2D 캔버스에 떠서 덮고 dur.base 동안 걷는다. 무대가 바뀌어도(K7 벽 ↔ 기계) 튀지 않는다
  const curtain = document.createElement('canvas');
  curtain.setAttribute('aria-hidden', 'true');
  curtain.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;opacity:0';
  canvas.after(curtain);
  const lowerCurtain = () => {
    if (!canvas.width || !canvas.height) return; // 크기 0 캔버스는 drawImage 가 예외를 낸다(숨은 창)
    renderer.render(scene, camera); // 그리기 버퍼는 화면에 낸 뒤 비므로 같은 작업 안에서 다시 그려 뜬다
    if (curtain.width !== canvas.width || curtain.height !== canvas.height) Object.assign(curtain, { width: canvas.width, height: canvas.height });
    const pen = curtain.getContext('2d');
    pen.clearRect(0, 0, curtain.width, curtain.height);
    pen.drawImage(canvas, 0, 0);
    curtain.animate([{ opacity: 1 }, { opacity: 0 }], { duration: dur.base, easing: 'ease-out' });
  };
  let drawn = false; // 한 번이라도 그렸나(처음 reset 은 막을 내리지 않는다)
  let shownCam = null; // reset() 직전 화면의 카메라. 다음 비행의 출발점, 그리면 지운다

  function reset() {
    const onScreen = drawn && !freeze() ? { ...cam, target: cam.target.clone() } : null;
    if (onScreen) lowerCurtain();
    // 기준 상태: 금형 닫힘·플런저 뒤. setCycle(0)은 열려 있으므로 쓰지 않는다
    for (const m of Object.values(mo)) m.cyc = [0, 0, 0];
    Object.assign(state, { cycle: null, pour: 0 });
    setBelt(null);
    setAssemble(1);
    setApart(0);
    for (const id of Object.keys(parts)) setHeat(id, null);
    setAlarm(null);
    setHover(null);
    setPins(null);
    setOrbit(0);
    setWall(0);
    setPlate(null);
    plateV = data?.meta?.threshold ?? 0;
    if (flight) flight.done();
    setCamera('cell_wide', { ms: 0 });
    shownCam = onScreen;
  }

  // ---- 적응형 화질(quality.js): 1.5초 창마다 평균 fps 로 사다리 칸을 고른다. 칸 = 픽셀비, 맨 아래는 그림자 해상도 절반
  let ladderDpr = devicePixelRatio, ladder = ladderFor(ladderDpr), gov = firstRung(), shadowK = 1;
  const meter = { t0: 0, n: 0, clean: true, fps: 0 };
  const applyRung = () => {
    const k = ladder[gov.i].shadow;
    if (k === shadowK) return;
    shadowK = k;
    key.shadow.mapSize.setScalar(light.key.shadowMap * k);
    key.shadow.map?.dispose();
    key.shadow.map = null; // 다음 그리기에서 새 크기로 만든다
    stale = true;
  };
  // 프레임 사이가 250ms 넘는 창은 판단에서 뺀다(탭 숨김·멈칫, 헤드리스 SwiftShader). 그보다 느린 PC 는 화질을 안 내린다, 그런 PC 가 나오면 그때
  const GAP_MS = 250;
  const countFrame = (now, sinceLast, drew) => {
    if (!meter.t0) { meter.t0 = now; return; }
    meter.n++;
    // 안 그린 프레임이 낀 창은 그리기 속도가 아니라 화면 갱신 속도라 판단에서 뺀다
    if (!drew || sinceLast > GAP_MS) meter.clean = false;
    const elapsedMs = now - meter.t0;
    if (elapsedMs < RULE.windowMs) return;
    meter.fps = (meter.n * 1000) / elapsedMs;
    if (meter.clean && !freeze()) { gov = nextRung(gov, meter.fps, ladder.length); applyRung(); }
    Object.assign(meter, { t0: now, n: 0, clean: true });
  };

  // ---- 프레임: 크기 → 카메라 비행 → 그리기 → 등록 함수(라벨이 새 투영을 읽는다)
  // 바뀐 게 없으면 다시 그리지 않는다: 월드 함수 호출·비행·회전·경보 맥박·벨트 움직임·크기 바뀜이 있을 때만 그린다
  let stale = true;
  const frameFns = new Set();
  let size = '';
  let last = 0;
  const loop = (now) => {
    const sinceLast = last ? now - last : 0;
    if (devicePixelRatio !== ladderDpr) { ladderDpr = devicePixelRatio; ladder = ladderFor(ladderDpr); gov = firstRung(); applyRung(); } // 다른 화면으로 옮겼다
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = ladder[gov.i].ratio;
    const resized = `${w}x${h}@${dpr}` !== size;
    if (resized) { size = `${w}x${h}@${dpr}`; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); }
    const heating = stepHeat(now);
    const inMotion = heating || flight || belt.bin?.go || stock.some((m) => m.userData.go) || (!freeze() && (spin || alarmOn));
    flight?.step(now);
    stepBelt(now);
    if (spin && !flight && !freeze() && last) cam.az += spin * Math.min(0.1, sinceLast / 1000); // 탭이 멈췄다 돌아와도 크게 튀지 않게
    last = now;
    applyCam();
    // 경보 맥박: 불투명도 0.75~1.0, 주기 1초. freeze 면 1.0 에 멈춘다
    if (alarmOn) ringMat.opacity = freeze() ? alarmPulse.max : alarmPulse.min + (alarmPulse.max - alarmPulse.min) * (1 - Math.cos(2 * Math.PI * now / alarmPulse.periodMs)) / 2;
    const drew = Boolean(stale || inMotion || resized);
    if (drew) {
      renderer.render(scene, camera);
      stale = false;
      drawn = true;
      shownCam = null;
    }
    countFrame(now, sinceLast, drew);
    for (const fn of frameFns) {
      try { fn(now); } catch (err) { frameFns.delete(fn); console.error(err); }
    }
    requestAnimationFrame(loop);
  };

  // 셰이더는 시작할 때 모두 보이는 상태에서 컴파일한다(compile 은 보이는 것만 훑는다). 처음 경보·제품이 뜰 때 멈칫하지 않게
  // 잘림 평면은 기계 쪽 재질(부품·링·핀·제품, 링·핀 테두리는 자식이라 같이)에만 건다. 시작부터 걸어 두어 setWall 때 셰이더를 다시 만들지 않는다
  const clipped = new Set();
  for (const o of [...Object.values(parts), product]) o.traverse((m) => { if (m.material) [m.material].flat().forEach((x) => clipped.add(x)); });
  for (const m of clipped) m.clippingPlanes = [cut];
  for (const o of [...Object.values(rings), ...Object.values(pins), product, ...stock, wall.wallRoot, wall.plate]) o.visible = true;
  applyCam();
  renderer.compile(scene, camera);
  renderer.render(scene, camera); // compile 은 그림자 깊이 셰이더를 안 만든다. 한 번 그려 같이 만든다
  reset();
  requestAnimationFrame(loop);

  // 상태를 바꾸는 함수는 부를 때 다음 프레임을 그리게 표시한다(읽기만 하는 함수는 그대로)
  const drawsNext = (fn) => (...args) => { stale = true; return fn(...args); };
  return {
    ...Object.fromEntries(Object.entries({
      reset, setCamera, setAssemble, setCycle, setApart, setHeat, setAlarm, setPins, setHover, setOrbit, setBelt, setWall, setPlate,
    }).map(([name, fn]) => [name, drawsNext(fn)])),
    beltAnchor,
    barAt,
    anchor,
    parts: Object.keys(parts),
    afterDraw(fn) { frameFns.add(fn); return () => frameFns.delete(fn); },
    // fps: 마지막 1.5초 창의 평균 프레임 수(안 그린 프레임 포함, 화면 갱신 속도). pixelRatio: 지금 화질 칸의 픽셀비
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      fps: Math.round(meter.fps * 10) / 10,
      pixelRatio: renderer.getPixelRatio(),
    }),
  };
}
