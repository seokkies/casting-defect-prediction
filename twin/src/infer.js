// 브라우저 LightGBM 계산(K8). DOM·three 없는 순수 모듈. 규칙은 twin_model.json meta 의 node_rule·child_rule 그대로다.
// 비교는 JS number(64비트)로 한다. LightGBM 은 64비트로 비교하므로 Math.fround 를 쓰지 않는다.

const ZERO = 1e-35;

// 나무 하나의 잎 값. x 는 피처 순서의 값 배열, 빈칸은 null.
export function treeValue(tree, x) {
  const { feat, thr, left, right, dleft, miss, leaf } = tree;
  if (feat.length === 0) return leaf[0];
  let j = 0;
  // 분기 수만큼 내려가면 반드시 잎에 닿는다. 못 닿으면 나무 배열이 깨진 것이다.
  for (let step = 0; step <= feat.length; step++) {
    let v = x[feat[j]];
    const empty = v === null || v === undefined || Number.isNaN(v);
    if (empty && miss[j] !== 2) v = 0;
    let goLeft;
    if ((miss[j] === 1 && Math.abs(v) <= ZERO) || (miss[j] === 2 && empty)) goLeft = dleft[j] === 1;
    else goLeft = v <= thr[j];
    const c = goLeft ? left[j] : right[j];
    if (c < 0) return leaf[~c];
    j = c;
  }
  throw new Error('infer: 나무 순회가 잎에 닿지 않음(배열이 깨짐)');
}

// 불량 확률. 잎 값을 나무 순서대로 더하고 시그모이드.
export function infer(model, x) {
  const nf = model.meta.features.length;
  if (!Array.isArray(x) || x.length !== nf) throw new Error(`infer: 입력 길이 ${x && x.length} != 피처 ${nf}`);
  let z = 0;
  for (const t of model.trees) z += treeValue(t, x);
  return 1 / (1 + Math.exp(-z));
}

// selfcheck 전부를 계산해 Python predict_proba 와 견준다. 오차 허용과 경보 판정을 같이 본다.
export function matchPython(model) {
  const tol = model.meta.selfcheck_tolerance ?? 1e-9;
  const T = model.meta.threshold;
  let pass = 0, maxErr = 0;
  const fails = [];
  for (const c of model.selfcheck) {
    const q = infer(model, c.x);
    const err = Math.abs(q - c.p);
    if (err > maxErr) maxErr = err;
    if (err <= tol && (q >= T) === c.alarm) pass++;
    else fails.push({ row_no: c.row_no, tag: c.tag, q, p: c.p });
  }
  return { pass, total: model.selfcheck.length, maxErr, fails };
}
