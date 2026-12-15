// dist/twin.html 한 장을 만든다. node build.mjs [--world=real|stub] [--data=mock|data] [--out=dist/다른이름.html]
// --out: 설정을 바꾼 빌드를 dist/twin.html 과 따로 두고 견줄 때
import { build } from 'esbuild';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const at = (...p) => join(ROOT, ...p);
const read = (...p) => readFileSync(at(...p), 'utf8');

// 데이터: 인자 > data/READY 유무(내보내기가 다 끝나 READY 가 있을 때만 진짜).
const dataArg = process.argv.find((a) => a.startsWith('--data='))?.slice(7);
if (dataArg && dataArg !== 'mock' && dataArg !== 'data') throw new Error(`--data=mock|data 만 된다: ${dataArg}`);
const dataDir = dataArg ?? (existsSync(at('data', 'READY')) ? 'data' : 'mock');
if (dataDir === 'data' && !existsSync(at('data', 'READY'))) throw new Error('--data=data 인데 data/READY 가 없다(내보내기가 안 끝남)');
if (dataDir === 'mock' && !['twin_data.json', 'twin_model.json'].every((f) => existsSync(at('mock', f)))) {
  await import('./export/make_mock.mjs');
}
const dataJson = read(dataDir, 'twin_data.json');
const isMock = JSON.parse(dataJson).meta?.mock === true;
// 모델(K8): 데이터와 같은 폴더. 없으면 null 을 싣는다(K8 이 처음 JSON.parse 할 때 안다).
const modelJson = existsSync(at(dataDir, 'twin_model.json')) ? read(dataDir, 'twin_model.json') : 'null';
const modelTag = modelJson === 'null' ? 'none' : `${dataDir}${JSON.parse(modelJson).meta?.mock === true ? '(mock)' : ''}`;

// 월드: 인자 > world/READY 유무. 고른 파일이 없으면 빈 캔버스(mountWorld = null).
const arg = process.argv.find((a) => a.startsWith('--world='))?.slice(8);
if (arg && arg !== 'real' && arg !== 'stub') throw new Error(`--world=real|stub 만 된다: ${arg}`);
const want = arg ?? (existsSync(at('src', 'world', 'READY')) ? 'real' : 'stub');
const worldSrc = want === 'real' ? at('src', 'world', 'index.js') : at('src', 'world_boxes.js');
const world = existsSync(worldSrc) ? want : 'none';

const worldPlugin = {
  name: 'twin-world',
  setup(b) {
    b.onResolve({ filter: /^twin-world$/ }, () =>
      world === 'none' ? { path: 'none', namespace: 'twin-world' } : { path: worldSrc });
    b.onLoad({ filter: /.*/, namespace: 'twin-world' }, () => ({ contents: 'export const mountWorld = null;' }));
  },
};

const js = (await build({
  entryPoints: [at('src', 'main.js')],
  bundle: true,
  format: 'iife',
  minify: true,
  write: false,
  target: 'es2020',
  define: { __WORLD__: JSON.stringify(world) },
  plugins: [worldPlugin],
  logLevel: 'warning',
})).outputFiles[0].text;

// 공용 style.css 다음에 장면별 style_*.css 를 이름순으로 붙인다.
const styleFiles = ['style.css', ...readdirSync(ROOT).filter((f) => /^style_.+\.css$/.test(f)).sort()];
const font = readFileSync(at('fonts', 'PretendardVariable.woff2')).toString('base64');
const css = `@font-face{font-family:"Pretendard Variable";font-weight:45 920;font-display:block;`
  + `src:url(data:font/woff2;base64,${font}) format("woff2")}\n`
  + styleFiles.map((f) => read(f)).join('\n');

const licenses = ['three.js-MIT.txt', 'Pretendard-OFL.txt'].map((f) => read('LICENSES', f).replaceAll('--', '- -')).join('\n\n');

// 넣을 문자열에 $ 가 있어도 치환 기호로 읽히지 않게 둘째 인자는 함수로 준다.
const slots = {
  LICENSES: licenses,
  CSS: css.replace(/<\/style/gi, '<\\/style'),
  DATA: dataJson.replace(/</g, '\\u003c'),
  MODEL: modelJson.replace(/</g, '\\u003c'),
  JS: js.replace(/<\/script/gi, '<\\/script'),
};
const html = read('template.html').replace(/\{\{(LICENSES|CSS|DATA|MODEL|JS)\}\}/g, (_, k) => slots[k]);

const out = process.argv.find((a) => a.startsWith('--out='))?.slice(6) || 'dist/twin.html';
mkdirSync(dirname(at(out)), { recursive: true });
writeFileSync(at(out), html);
console.log(`${out} ${(html.length / 1e6).toFixed(2)}MB data=${dataDir}${isMock ? '(mock)' : ''} model=${modelTag} world=${world}`);
