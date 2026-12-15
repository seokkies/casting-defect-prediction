// 맨 위 공용 줄(y 24~68): 왼쪽 장면 탭, 오른쪽 칸(범례 → 목업 배지 순, 오른쪽 끝 x 1872).
// 장면이 바뀔 때 #ui 를 비우므로 #ui 밖(바로 앞)에 둔다. 상자는 #ui 와 같은 16:9 자리.
import { color, typeCss, rem, safe } from '../tokens.js';

const TOP = 24;
const H = 44;
// 탭 줄 오른쪽 끝 실측(1600×900 Pretendard). 오른쪽 칸은 여기서 24 띄운 곳까지만 쓴다(넘치면 범례 글이 줄임표로 준다)
const TABS_END = 1011;

const CSS = `
.tw-top{position:fixed;inset:0;margin:auto;width:min(100vw,calc(100vh * 16 / 9));height:min(100vh,calc(100vw * 9 / 16));
pointer-events:none;z-index:10}
.tw-top>*{position:absolute;top:${rem(TOP)};height:${rem(H)};display:flex;align-items:center;pointer-events:auto}
.tw-nav{left:${rem(safe.x)};gap:${rem(4)}}
.tw-top>.tw-top-r{right:${rem(safe.x)};left:${rem(TABS_END + 24)};justify-content:flex-end;gap:${rem(12)};pointer-events:none}
.tw-top-r>*{pointer-events:auto}
.tw-tab{box-sizing:border-box;height:${rem(H)};margin:0;padding:0 ${rem(14)};border:1px solid ${color['card.border']};
border-radius:${rem(H / 2)};background:${color['card.bg']};color:${color['text.secondary']};${typeCss('label')}
white-space:nowrap;cursor:pointer}
.tw-tab:hover{color:${color['text.primary']};border-color:${color['text.muted']}}
.tw-tab[aria-current]{background:${color['text.primary']};border-color:${color['text.primary']};color:#FFFFFF}
.tw-tab:focus-visible{outline:2px solid ${color['ui.focus']};outline-offset:2px}
`;

// scenes: [{ id, name }] 보이는 순서. onPick(i) 는 탭을 눌렀을 때. 돌려주는 right 는 공용 줄 오른쪽 칸.
export function sceneNav(scenes, onPick) {
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.append(s);

  const el = document.createElement('div');
  el.className = 'tw-top';
  const nav = document.createElement('nav');
  nav.className = 'tw-nav';
  nav.setAttribute('aria-label', '장면');
  const tabs = scenes.map((scene, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tw-tab';
    b.dataset.scene = scene.id;
    b.textContent = `${i + 1} ${scene.name}`;
    b.addEventListener('click', () => onPick(i));
    // 탭 위 Space·Enter 가 window 의 장면 넘김까지 가면 두 번 넘어간다
    b.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') e.stopPropagation(); });
    return b;
  });
  nav.append(...tabs);
  const right = document.createElement('div');
  right.className = 'tw-top-r';
  el.append(nav, right);

  // 지금 장면 표시. 포커스가 탭 줄 안에 있을 때만 새 탭으로 옮긴다(←/→·숫자 키로 넘긴 경우).
  const set = (i) => {
    const had = nav.contains(document.activeElement);
    tabs.forEach((b, j) => (j === i ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current')));
    if (had) tabs[i]?.focus();
  };
  return { el, right, set };
}

// 장면이 공용 줄 오른쪽 칸 맨 앞(목업 배지 왼쪽)에 조각을 끼운다. 공용 줄은 장면이 바뀌어도 안 비워지니 돌려주는 함수로 뗀다.
export function putTopRight(node) {
  document.querySelector('.tw-top-r')?.prepend(node);
  return () => node.remove();
}
