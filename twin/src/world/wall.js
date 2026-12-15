// K7 막대 벽(화면규격 3.7): data.shots 전부를 막대로. 날짜마다 한 줄, 줄 안은 row_no 순서, 높이 = 확률 × 6, 색 = 실제 라벨.
// 실제 불량은 조명 없는 단색(hex 그대로), 양품은 조명을 받아 어둡게. 재질이 달라 InstancedMesh 가 둘이다
import * as THREE from 'three';
import { wallBar, wallPlate } from '../tokens.js';

const ROW_Z0 = -3.9, ROW_GAP = 0.6; // 줄 k 의 z. 첫 날짜가 뒤
const BAR_X0 = -12.7, BAR_GAP = 0.02; // 줄 안 j 번째 막대의 x. 짧은 줄은 왼쪽에 붙인다
const BAR_W = 0.018, BAR_D = 0.4, UNIT = 6, BAR_MIN = 0.01;
const PLATE = [26, 0.01, 9];
const RISE = { start: 0.35, spread: 0.35, len: 0.30 }; // 줄 k 시작 = start + spread × (마지막 − k) / 마지막
const riseCurve = (t) => 1 - (1 - t) ** 3; // index.js smoothEnd 와 같은 모양

export function buildWall(data) {
  const { d = [], p = [], y = [] } = data?.shots ?? {};
  const days = Math.max(1, data?.dates?.length ?? 0);
  const wallRoot = new THREE.Group();
  const barGeo = new THREE.BoxGeometry(BAR_W, 1, BAR_D).translate(0, 0.5, 0); // 바닥이 y 0, 높이는 인스턴스 배율로
  const sets = {
    defect: { mat: new THREE.MeshBasicMaterial({ color: wallBar.defect, toneMapped: false }), ids: [] },
    good: { mat: new THREE.MeshLambertMaterial({ color: wallBar.good }), ids: [] },
  };
  // 자리: x·z·높이·줄. shots 는 row_no 오름차순이라 날짜별로 나온 순서가 곧 줄 안 순서다
  const filled = new Array(days).fill(0);
  const footing = d.map((k, i) => {
    sets[y[i] === 1 ? 'defect' : 'good'].ids.push(i);
    return { x: BAR_X0 + BAR_GAP * filled[k]++, z: ROW_Z0 + ROW_GAP * k, h: Math.max(BAR_MIN, (Number(p[i]) || 0) * UNIT), k };
  });
  for (const s of Object.values(sets)) {
    s.mesh = new THREE.InstancedMesh(barGeo, s.mat, Math.max(1, s.ids.length));
    s.mesh.count = s.ids.length;
    s.mesh.frustumCulled = false; // 인스턴스가 원점 지오메트리 범위 밖에 있다
    s.mesh.userData.ids = s.ids; // 인스턴스 번호 → shots 번호
    wallRoot.add(s.mesh);
  }
  const meshes = [sets.defect.mesh, sets.good.mesh];

  const mtx = new THREE.Matrix4();
  // t 0~1: 앞줄부터 솟는다. 높이 배율 0 은 역행렬이 없어 레이캐스트가 깨지므로 아주 작게 두고,
  // 아직 안 솟은 막대는 바닥 원판(불투명) 밑에 넣어 바닥에 납작한 띠로 보이지 않게 한다
  function grow(t) {
    const lastRow = Math.max(1, days - 1);
    for (const s of Object.values(sets)) {
      s.ids.forEach((i, n) => {
        const b = footing[i], t0 = RISE.start + RISE.spread * (lastRow - b.k) / lastRow;
        const g = riseCurve(Math.min(1, Math.max(0, (t - t0) / RISE.len)));
        s.mesh.setMatrixAt(n, mtx.makeScale(1, Math.max(1e-4, b.h * g), 1).setPosition(b.x, g > 0 ? 0 : -1, b.z));
      });
      s.mesh.instanceMatrix.needsUpdate = true;
      s.mesh.boundingSphere = null; // 레이캐스트가 새 높이로 다시 잰다
      s.mesh.boundingBox = null;
    }
  }

  // 임계값 판: 반투명 면과 테두리선. 줄 범위(x ±12.7, z ±3.9)를 덮는다
  const plateGeo = new THREE.BoxGeometry(...PLATE);
  const plate = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({
    color: wallPlate.color, transparent: true, opacity: wallPlate.opacity, depthWrite: false, toneMapped: false,
  }));
  plate.add(new THREE.LineSegments(new THREE.EdgesGeometry(plateGeo), new THREE.LineBasicMaterial({ color: wallPlate.edge, toneMapped: false })));
  plate.renderOrder = 1; // 막대 뒤에 그려 막대가 판 너머로 비친다
  wallRoot.add(plate);
  const placePlate = (v) => { plate.position.y = v * UNIT; };

  // 광선이 처음 맞는 막대의 shots 번호, 없으면 -1
  function probe(raycaster) {
    const first = raycaster.intersectObjects(meshes, false)[0];
    return first ? first.object.userData.ids[first.instanceId] : -1;
  }

  grow(1);
  return { wallRoot, plate, meshes, grow, placePlate, probe, UNIT };
}
