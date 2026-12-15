// 장면 관리자: 장면 전환, 키 조작, 주소 인자, window.__twin
import { mountWorld } from 'twin-world'; // build.mjs 가 진짜·스텁·없음(null) 중 하나로 잇는다
import { mockBadge } from './ui/index.js';
import { sceneNav } from './ui/nav.js';
import k0 from './scenes/k0.js';
import k1 from './scenes/k1.js';
import k2 from './scenes/k2.js';
import k3 from './scenes/k3.js';
import k5 from './scenes/k5.js';
import k6 from './scenes/k6.js';
import k7 from './scenes/k7.js';
import k8 from './scenes/k8.js';

// K4 는 만들지 않은 장면이라 뺐다. 탭 번호·숫자 키는 id 가 아니라 이 순서(1~8)를 따른다.
const SCENE_LIST = [k0, k1, k2, k3, k5, k6, k7, k8];
const AUTO_HOLD_MS = 8000;

const data = JSON.parse(document.getElementById('twin-data').textContent);
const q = new URLSearchParams(location.search);
const freeze = q.get('freeze') === '1' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const auto = q.get('auto') === '1';
if (freeze) document.documentElement.classList.add('freeze');

const ui = document.getElementById('ui');
const canvas = document.getElementById('stage');

const twin = {
  ready: false,
  scene: null,
  scenes: SCENE_LIST.map((s) => s.id),
  mock: data.meta?.mock === true,
  world: __WORLD__,
  freeze,
  errors: [],
  stats: () => (world ? world.stats() : { calls: 0, triangles: 0, fps: 0, pixelRatio: 0 }),
};
window.__twin = twin;

const report = (err) => {
  twin.errors.push(String(err?.stack || err));
  console.error(err);
};
addEventListener('error', (e) => report(e.error || e.message));
addEventListener('unhandledrejection', (e) => report(e.reason));

const world = mountWorld ? mountWorld(canvas, data) : null;
twin.worldApi = world; // 월드 객체(월드함수.md 의 함수). 검증에서 읽으려고 건다. twin.world 는 'real'|'stub'|'none' 문자열

const nav = sceneNav(SCENE_LIST, go);
ui.before(nav.el); // 화면 맨 위라 Tab 순서도 장면 조작보다 먼저
const badge = mockBadge(data);
if (badge) nav.right.append(badge);

// 장면 프레임 콜백. 예외가 나면 그 콜백만 빼고 기록한다(화면 전체는 계속 돈다).
const sceneFns = new Set();
const tick = (t) => {
  for (const fn of sceneFns) {
    try { fn(t); } catch (err) { sceneFns.delete(fn); report(err); }
  }
  requestAnimationFrame(tick);
};
requestAnimationFrame(tick);

let visit = 0;
let index = -1;
let leaving = [];
let autoTimer = 0;

const leave = () => {
  for (const fn of leaving) { try { fn(); } catch (err) { report(err); } }
  leaving = [];
  sceneFns.clear();
  clearTimeout(autoTimer);
};

async function go(i) {
  if (i < 0 || i >= SCENE_LIST.length) return;
  const mine = ++visit;
  leave();
  ui.replaceChildren();
  world?.reset();
  index = i;
  nav.set(i);
  const scene = SCENE_LIST[i];
  Object.assign(twin, { scene: scene.id, ready: false });

  const alive = () => mine === visit;
  const ctx = {
    world,
    data,
    ui,
    alive,
    d: (ms) => (freeze ? 0 : ms),
    wait: (ms) => new Promise((r) => setTimeout(r, freeze ? 0 : ms)),
    eachFrame: (fn) => { sceneFns.add(fn); return () => sceneFns.delete(fn); },
    onLeave: (fn) => { if (alive()) leaving.push(fn); else fn(); },
  };
  try {
    // enter 는 정리 함수를 돌려주거나, 연출이 끝날 때 정리 함수로 풀리는 Promise 를 돌려준다.
    const done = await scene.enter(ctx);
    if (typeof done === 'function') ctx.onLeave(done);
  } catch (err) {
    report(err);
  }
  if (!alive()) return;
  twin.ready = true;
  if (auto) autoTimer = setTimeout(() => alive() && go(index + 1), AUTO_HOLD_MS);
}

addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (e.key === 'ArrowRight' || e.key === ' ') {
    e.preventDefault();
    go(index + 1);
  } else if (e.key === 'ArrowLeft') {
    go(index - 1);
  } else if (/^[1-9]$/.test(e.key)) {
    go(Number(e.key) - 1); // 장면 수를 넘는 숫자는 go 가 무시한다. 0 은 아무것도 안 한다
  }
});

const start = SCENE_LIST.findIndex((s) => s.id === (q.get('scene') || '').toUpperCase());
go(start >= 0 ? start : 0);
