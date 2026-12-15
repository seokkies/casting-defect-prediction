// 스텁 월드: 부품을 이름 붙은 상자로만 그린다. design/월드함수.md 의 함수를 전부 가진다.
// 치수·앵커·카메라·조립/분해 표는 design/화면규격.md 3절 값이다.
import * as THREE from 'three';
import { color, mat, light, heat, alarmRing, alarmPulse, dur } from './tokens.js';

// id: [범위 min xyz, 범위 max xyz, 앵커, 재질, 조립 시작, 분해 오프셋, 분해 지연, 경보 링 축, 링 반지름]
const PARTS = {
  base: [[-4.5, 0, -1.1], [5.1, 0.9, 1.1], [-3.6, 0.9, 1.1], 'frame', 0.00, [0, 0, 0], 0, 'y', null],
  fixed_platen: [[0.325, 0.9, -1.2], [0.875, 3.3, 1.2], [0.6, 3.3, 0], 'platen', 0.15, [0, 0, 0], 0, 'x', 1.75],
  moving_platen: [[-1.425, 1.0, -1.1], [-0.975, 3.2, 1.1], [-1.2, 3.2, 0], 'platen', 0.15, [-2.0, 0, 0], 0.00, 'x', 1.75],
  tiebars: [[-3.6, 1.16, -0.94], [1.4, 3.04, 0.94], [-2.6, 2.95, 0.85], 'chrome', 0.30, [-0.8, 0, 0], 0.20, 'x', 1.35],
  die_top: [[-0.975, 1.4, -0.7], [-0.325, 2.8, 0.7], [-0.65, 2.8, 0], 'die', 0.45, [-1.4, 0.5, 0], 0.05, 'x', 1.05],
  die_bottom: [[-0.325, 1.4, -0.7], [0.325, 2.8, 0.7], [0, 2.8, 0], 'die', 0.45, [0, 0.5, 0.6], 0.10, 'x', 1.05],
  sleeve: [[0.875, 1.41, -0.14], [2.175, 1.69, 0.14], [1.525, 1.69, 0], 'sleeve', 0.60, [0.4, 0, 1.0], 0.25, 'x', 0.30],
  plunger: [[2.0, 1.45, -0.1], [3.72, 1.65, 0.1], [2.9, 1.61, 0], 'chrome', 0.60, [0.8, 0, 1.0], 0.30, 'x', 0.30],
  shot_cylinder: [[3.72, 0.9, -0.32], [5.02, 1.87, 0.32], [4.37, 1.87, 0], 'cylinder', 0.60, [1.0, 0, 0], 0.35, 'x', 0.48],
  ladle: [[1.8, 0, -3.2], [3.0, 1.93, -2.0], [2.4, 1.93, -2.6], 'ladle', 0.70, [0, 0.8, -0.6], 0.40, 'y', 0.80],
  conveyor: [[-0.95, 0, 1.2], [0.35, 0.75, 4.85], [-0.3, 0.75, 3.6], 'belt', 0.70, [0, 0, 1.2], 0.45, 'y', null],
  // 완성판 부품 셋(3.5). 스텁은 범위 상자 하나씩이고 토글이 꺾이거나 냉각 관이 형개를 따라가지 않는다
  toggle: [[-3.55, 1.4, -0.7], [-1.425, 2.8, 0.7], [-2.29, 2.36, 0.2], 'platen', 0.30, [-0.6, 1.9, 0], 0.15, 'x', 1.15],
  cooling: [[-0.89, 0.9, -0.82], [0.24, 2.92, 0.6], [0.2, 2.92, 0.45], 'cooling', 0.45, [-0.7, 1.5, -0.4], 0.12, 'x', 1.20],
  biscuit: [[-0.445, 1.41, -0.14], [-0.325, 1.69, 0.14], [-0.385, 1.69, 0], 'biscuit', 0.45, [-0.5, 0, 0.9], 0.08, 'x', 0.30],
};
const DIE_FACE_X = -0.325;

// 카메라 자리 여섯 개(화면규격 3.4). 값 순서는 목표점, r, az, el, fov. part_close·wall_plate 의 목표점은 부를 때 계산한다.
const CAM_VIEWS = {
  cell_wide: [[0.3, 1.7, 0.6], 16.0, 35, 28, 35],
  machine_34: [[-0.6, 1.39, 0.3], 18.1, 22, 12, 32],
  die_open: [[1.3, 1.45, 0.6], 17.5, 20, 15, 34],
  part_close: [null, null, 22, 12, 32], // 스텁 part_close 거리는 옛 식 그대로, 진짜 월드(world/index.js)만 새 식(화면규격 3.4)
  wall_wide: [[0, 1.5, 0], 38.0, 30, 32, 35],
  wall_plate: [null, 36.0, 30, 4, 35],
};
const SIDE_SHIFT = 0.15; // 화면 너비의 15%(288/1920)
// 캔버스는 창 전체, 화면 판(#ui)은 가운데 16:9 상자. 진짜 월드(world/index.js)와 같은 식
const boxOf = (w, h) => {
  const bw = Math.min(w, h * 16 / 9), bh = Math.min(h, w * 9 / 16);
  return { bw, bh, ox: (w - bw) / 2, oy: (h - bh) / 2 };
};

const clip01 = (v) => Math.min(1, Math.max(0, v));
const smoothEnd = (t) => 1 - (1 - t) ** 3;
const smoothBoth = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const phase = (t, a, b) => clip01((t - a) / (b - a));

export function mountWorld(canvas, data) {
  const freeze = () => document.documentElement.classList.contains('freeze');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(color['stage.bg']);
  scene.add(new THREE.HemisphereLight(light.hemi.sky, light.hemi.ground, light.hemi.intensity));
  for (const l of [light.key, light.rim]) {
    const d = new THREE.DirectionalLight(l.color, l.intensity);
    d.position.set(...l.position);
    scene.add(d);
  }
  const camera = new THREE.PerspectiveCamera(35, 16 / 9, 0.1, 200);

  const parts = {};
  for (const [id, [lo, hi, anchor, m, asm, exOff, exDelay, axis, R]] of Object.entries(PARTS)) {
    const size = hi.map((v, i) => v - lo[i]);
    const home = lo.map((v, i) => (v + hi[i]) / 2);
    const material = new THREE.MeshStandardMaterial({ ...mat[m] });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = id;
    mesh.position.set(...home);
    scene.add(mesh);
    // 경보 링은 시작할 때 만들어 두고 보이기만 바꾼다. 금형 링은 맞닿는 면에 둔다.
    const ringR = R ?? Math.hypot(size[0], size[2]) / 2 * 1.05;
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(ringR, alarmRing.tube, ...alarmRing.segments),
      new THREE.MeshBasicMaterial({ color: alarmRing.color, toneMapped: false, fog: false, transparent: true }),
    );
    if (axis === 'x') ring.rotation.y = Math.PI / 2; else ring.rotation.x = Math.PI / 2;
    ring.visible = false;
    scene.add(ring);
    parts[id] = { mesh, home, size, anchor: new THREE.Vector3(...anchor), asm, exOff, exDelay, ring, cycle: [0, 0, 0], ay: 0, ex: 0 };
  }

  const state = { assemble: 1, cycle: 0, explode: 0, alarm: null };
  const place = () => {
    for (const p of Object.values(parts)) {
      const e = p.ex;
      p.mesh.position.set(
        p.home[0] + p.cycle[0] * (1 - e) + p.exOff[0] * e,
        p.home[1] + p.cycle[1] * (1 - e) + p.exOff[1] * e + p.ay,
        p.home[2] + p.cycle[2] * (1 - e) + p.exOff[2] * e,
      );
      p.ring.position.copy(p.mesh.position);
    }
    for (const id of ['die_top', 'die_bottom']) parts[id].ring.position.x = DIE_FACE_X;
  };

  // ---- 카메라: 구면 좌표(목표점, r, az, el)와 fov 를 보간한다
  const cam = { target: new THREE.Vector3(), r: 16, az: 35, el: 28, fov: 35, side: 0 };
  let flight = null;
  const applyCam = () => {
    const az = THREE.MathUtils.degToRad(cam.az);
    const el = THREE.MathUtils.degToRad(cam.el);
    camera.position.set(
      cam.target.x + cam.r * Math.cos(el) * Math.sin(az),
      cam.target.y + cam.r * Math.sin(el),
      cam.target.z + cam.r * Math.cos(el) * Math.cos(az),
    );
    camera.lookAt(cam.target);
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1, { bw, bh } = boxOf(w, h);
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * h / bh));
    camera.aspect = w / h;
    if (cam.side) camera.setViewOffset(w, h, cam.side * bw * SIDE_SHIFT, 0, w, h); else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  };
  const shotOf = (name, opts) => {
    const s = CAM_VIEWS[name];
    if (!s) throw new Error(`없는 카메라 샷: ${name}`);
    let [target, r, az, el, fov] = s;
    if (name === 'part_close') {
      const p = parts[opts.part];
      if (!p) throw new Error(`part_close 에 부품이 없다: ${opts.part}`);
      target = p.mesh.position.toArray();
      r = Math.min(5.5, Math.max(2.4, 3.0 * Math.hypot(...p.size) / 2));
    }
    if (name === 'wall_plate') target = [0, plateV * 6, 0];
    return { target: new THREE.Vector3(...target), r, az, el, fov };
  };

  // opts.lean(K2 화면 밀기)은 스텁에서 무시한다(월드함수.md)
  function setCamera(name, opts = {}) {
    const to = shotOf(name, opts);
    to.side = opts.side === 'right' ? 1 : opts.side === 'left' ? -1 : 0;
    const ms = freeze() ? 0 : opts.ms ?? (name === 'part_close' ? dur.camClose : dur.cam);
    if (flight) flight.done(); // 마지막 호출이 이긴다. 앞 비행의 Promise 는 바로 풀어 준다
    const from = { ...cam, target: cam.target.clone() };
    const dAz = ((to.az - from.az + 540) % 360) - 180; // 짧은 쪽으로 돈다
    return new Promise((done) => {
      const set = (k) => {
        cam.target.lerpVectors(from.target, to.target, k);
        for (const f of ['r', 'el', 'fov', 'side']) cam[f] = from[f] + (to[f] - from[f]) * k;
        cam.az = from.az + dAz * k;
      };
      if (ms <= 0) { set(1); applyCam(); flight = null; done(); return; }
      const t0 = performance.now();
      flight = {
        step(now) {
          const k = clip01((now - t0) / ms);
          set(smoothBoth(k));
          if (k >= 1) { flight = null; done(); }
        },
        done() { flight = null; done(); },
      };
    });
  }

  function setAssemble(t) {
    state.assemble = t;
    for (const p of Object.values(parts)) p.ay = -(p.size[1] + 0.3) * (1 - smoothEnd(clip01((t - p.asm) / 0.30)));
    place();
  }

  // 샷 한 번: 형체(0~1/6) → 주탕 → 사출 → 응고 → 형개 → 배출(5/6~1). 형개 거리 1.2, 사출 1.0(3.1절)
  function setCycle(t) {
    state.cycle = t;
    const open = 1 - phase(t, 0, 1 / 6) + phase(t, 4 / 6, 5 / 6);
    const inject = phase(t, 2 / 6, 3 / 6) - phase(t, 5 / 6, 1);
    const pour = Math.sin(Math.PI * phase(t, 1 / 6, 2 / 6));
    parts.moving_platen.cycle = [-1.2 * open, 0, 0];
    parts.die_top.cycle = [-1.2 * open, 0, 0];
    parts.plunger.cycle = [-1.0 * inject, 0, 0];
    parts.ladle.cycle = [0, 0.3 * pour, 0.6 * pour];
    place();
  }

  function setApart(t) {
    state.explode = t;
    for (const p of Object.values(parts)) p.ex = smoothBoth(clip01((t - p.exDelay) / 0.55));
    place();
  }

  // 발열: heat 6점 사이를 sRGB 로 직선 보간해 emissive 에 넣는다. null 이면 끈다.
  const heatColor = (v) => {
    const x = clip01(v) * (heat.length - 1);
    const i = Math.min(heat.length - 2, Math.floor(x));
    return new THREE.Color(heat[i]).lerp(new THREE.Color(heat[i + 1]), x - i);
  };
  function setHeat(part, v) {
    const p = parts[part];
    if (!p) throw new Error(`없는 부품: ${part}`);
    p.mesh.material.emissive = v == null ? new THREE.Color(0) : heatColor(v);
    p.mesh.material.emissiveIntensity = 1.0;
  }

  // 경보 링: 금형 두 쪽은 링 하나를 같이 쓴다.
  function setAlarm(part) {
    if (part != null && !parts[part]) throw new Error(`없는 부품: ${part}`);
    for (const p of Object.values(parts)) p.ring.visible = false;
    state.alarm = part;
    if (part) parts[part === 'die_bottom' ? 'die_top' : part].ring.visible = true;
  }

  // 앵커를 화면 CSS px 로 투영한다. 카메라 뒤·화면 밖이면 visible false.
  const v = new THREE.Vector3();
  function anchor(part) {
    const p = parts[part];
    if (!p) throw new Error(`없는 부품: ${part}`);
    v.copy(p.anchor).sub(new THREE.Vector3(...p.home)).add(p.mesh.position).project(camera);
    const w = canvas.clientWidth, h = canvas.clientHeight, { bw, bh, ox, oy } = boxOf(w, h);
    const x = (v.x + 1) / 2 * w - ox, y = (1 - v.y) / 2 * h - oy;
    return { x, y, visible: p.mesh.visible && v.z < 1 && x >= 0 && x <= bw && y >= 0 && y <= bh };
  }

  // 벨트(화면규격 3.6): 스텁은 벨트 제품을 그리지 않고 칸 수와 통 라벨만 기억해 규격 표의 앵커 자리를 투영한다
  const BELT_AT = { 0: [-0.3, 1.0, 1.7], 1: [-0.3, 1.0, 2.7], 2: [-0.3, 1.0, 3.7], good: [-0.65, 0.45, 4.6], defect: [0.05, 0.45, 4.6] };
  const belt = { n: 0, bin: null };
  function setBelt(alarms, dropped = null) {
    if (alarms == null) { Object.assign(belt, { n: 0, bin: null }); return; }
    if (!Array.isArray(alarms) || alarms.length > 3) throw new Error(`setBelt alarms 는 길이 0~3 배열: ${alarms}`);
    if (dropped != null && dropped !== 'good' && dropped !== 'defect') throw new Error(`setBelt dropped 는 'good'·'defect'·null: ${dropped}`);
    belt.n = alarms.length;
    if (dropped != null) belt.bin = dropped;
  }
  function beltAnchor(where) {
    const inBin = where === 'good' || where === 'defect';
    if (!inBin && ![0, 1, 2].includes(where)) throw new Error(`없는 벨트 자리: ${where}`);
    v.set(...BELT_AT[where]).project(camera);
    const w = canvas.clientWidth, h = canvas.clientHeight, { bw, bh, ox, oy } = boxOf(w, h);
    const x = (v.x + 1) / 2 * w - ox, y = (1 - v.y) / 2 * h - oy;
    const there = inBin ? belt.bin === where : where < belt.n;
    return { x, y, visible: there && v.z < 1 && x >= 0 && x <= bw && y >= 0 && y <= bh };
  }

  // 막대 벽(화면규격 3.7): 스텁은 막대·판을 그리지 않는다. 판 높이만 기억해 wall_plate 목표점이 따라간다(부른 뒤 샷부터)
  let plateV = data?.meta?.threshold ?? 0;
  function setWall(t, opts) { // opts.bars 는 막대만 끄는데 스텁은 막대가 없어 쓰지 않는다
    if (!Number.isFinite(t)) throw new Error(`setWall t 는 0~1 숫자: ${t}`);
  }
  function setPlate(v) {
    if (v == null) return;
    if (!Number.isFinite(v) || v < 0 || v > 1) throw new Error(`setPlate v 는 0~1 숫자 또는 null: ${v}`);
    plateV = v;
  }

  function reset() {
    // 기준 상태는 금형 닫힘·플런저 뒤. setCycle(0)은 형체 시작이라 열려 있으므로 쓰지 않는다.
    for (const p of Object.values(parts)) p.cycle = [0, 0, 0];
    state.cycle = null;
    setAssemble(1);
    setApart(0);
    for (const id of Object.keys(parts)) setHeat(id, null);
    setAlarm(null);
    setBelt(null);
    plateV = data?.meta?.threshold ?? 0;
    if (flight) flight.done();
    setCamera('cell_wide', { ms: 0 });
  }

  // ---- 프레임: 크기 → 카메라 비행 → 경보 맥박 → 그리기 → 등록 함수(라벨이 새 투영을 읽는다)
  const frameFns = new Set();
  let size = '';
  const fpsWin = { t0: 0, n: 0, fps: 0 }; // stats().fps: 1.5초 창 평균(진짜 월드와 같은 뜻, 화질 조절은 없다)
  const loop = (now) => {
    if (!fpsWin.t0) fpsWin.t0 = now;
    else if (++fpsWin.n && now - fpsWin.t0 >= 1500) Object.assign(fpsWin, { fps: (fpsWin.n * 1000) / (now - fpsWin.t0), t0: now, n: 0 });
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.min(2, devicePixelRatio);
    if (`${w}x${h}@${dpr}` !== size) { size = `${w}x${h}@${dpr}`; renderer.setPixelRatio(dpr); renderer.setSize(w, h, false); }
    flight?.step(now);
    applyCam();
    if (state.alarm) {
      const k = freeze() ? 1 : (1 - Math.cos(2 * Math.PI * now / alarmPulse.periodMs)) / 2;
      for (const p of Object.values(parts)) p.ring.material.opacity = alarmPulse.min + (alarmPulse.max - alarmPulse.min) * k;
    }
    renderer.render(scene, camera);
    for (const fn of frameFns) {
      try { fn(now); } catch (err) { frameFns.delete(fn); console.error(err); }
    }
    requestAnimationFrame(loop);
  };

  reset();
  requestAnimationFrame(loop);

  return {
    reset,
    setCamera,
    setAssemble,
    setCycle,
    setApart,
    setHeat,
    setAlarm,
    // 스텁은 진짜 월드와 이름만 맞춘다(월드함수.md). 핀·밝히기·회전은 그리지 않는다
    setPins() {},
    setHover() {},
    setOrbit() {},
    setBelt,
    beltAnchor,
    setWall,
    setPlate,
    barAt: () => -1,
    anchor,
    parts: Object.keys(parts),
    afterDraw(fn) { frameFns.add(fn); return () => frameFns.delete(fn); },
    stats: () => ({
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      fps: Math.round(fpsWin.fps * 10) / 10,
      pixelRatio: renderer.getPixelRatio(),
    }),
  };
}
