// 아직 연출이 없는 장면. "준비 중"만 띄운다.
export const empty = (id, name) => ({
  id,
  name,
  enter(ctx) {
    const el = document.createElement('div');
    el.className = 'empty-scene';
    el.textContent = `${id} ${name} · 준비 중`;
    ctx.ui.append(el);
  },
});
