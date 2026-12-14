/** 另建可双击的单文件版。保持网站的 dist/ 和按需加载策略不变。 */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'vite';

const { output } = await build({
  mode: 'portable', publicDir: false, logLevel: 'warn',
  build: {
    write: false, modulePreload: false, assetsInlineLimit: 1_000_000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const js = output.find(item => item.type === 'chunk');
const css = output.find(item => item.fileName.endsWith('.css'));
let html = output.find(item => item.fileName === 'index.html').source;
assert.ok(js && css && output.length === 3 && !js.imports.length && !js.dynamicImports.length,
  '单文件版只允许一份 JavaScript、一份 CSS 和首页');
assert.doesNotMatch(js.code, /<\/script|<!--/i);
assert.doesNotMatch(css.source, /<\/style/i);

// 只嵌入浏览器使用的资源。不引入原始 TLE、开发机目录或测试入口。
async function dataUrl(path, type) {
  const base64 = await readFile(`public/${path}`, 'base64');
  return `data:${type};base64,${base64}`;
}
const resources = {};
for (const name of ['catalog-meta.json', 'catalog.bin', 'catalog-names.txt', 'velocity.bin',
                    'debris-meta.json', 'debris.bin', 'population.json', 'history.json', 'coastlines.json']) {
  const path = `data/${name}`;
  resources[path] = await dataUrl(path, 'application/octet-stream');
}
for (const name of ['surface', 'cloud', 'night']) {
  const path = `earth/${name}.webp`;
  resources[path] = await dataUrl(path, 'image/webp');
}

// 即使只转发一个文件，接收方在「数据与方法」里也能读到随附许可。
const escapeHtml = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const notices = [];
for (const file of ['素材与数据来源.md', 'three-LICENSE.txt', 'phosphor-icons-LICENSE.txt',
                    'jetbrains-mono-LICENSE.txt', 'satellite.js-LICENSE.md', 'world-atlas-LICENSE.txt',
                    'topojson-client-LICENSE.txt']) {
  const text = await readFile(`THIRD_PARTY_LICENSES/${file}`, 'utf8');
  notices.push(`<h3>${escapeHtml(file)}</h3><pre style="white-space:pre-wrap;overflow-wrap:anywhere">${escapeHtml(text)}</pre>`);
}
const embedded = `<script type="application/json" id="orbit-assets">${JSON.stringify(resources)}</script>
  <template id="orbit-credits"><details class="fold"><summary>单文件版随附的素材来源与许可</summary>
  <div class="fold-body">${notices.join('\n')}</div></details></template>`;
const icon = await dataUrl('favicon.svg', 'image/svg+xml');
html = html.replace('./favicon.svg', () => icon)
  .replace(/<link rel="stylesheet"[^>]*>/, () => `<style>${css.source}</style>`)
  .replace(/<script type="module" [^>]+><\/script>/, () => `<script type="module">${js.code}</script>`)
  .replace('</body>', () => `${embedded}\n</body>`);
assert.ok(html.includes(js.code) && html.includes(css.source) && html.includes(embedded) && html.includes(icon));
await mkdir('output', {recursive: true});
await writeFile('output/Orbit.html', html);
console.log(`已生成 output/Orbit.html（${Buffer.byteLength(html).toLocaleString('en-US')} 字节），可用浏览器直接打开。`);
