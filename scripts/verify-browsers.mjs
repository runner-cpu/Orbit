/** 站点与单文件版的三引擎冒烟检查。测试真实入口，不启用 ?qa。 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, firefox, webkit } from 'playwright';
import { preview } from 'vite';

const offline = pathToFileURL(resolve('output/Orbit.html')).href;
const server = await preview({ preview: { host: '127.0.0.1', port: 4322, open: false } });
const site = `http://127.0.0.1:${server.httpServer.address().port}/`;

async function verify(browser, root) {
  const single = root === offline;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'zh-CN' });
  const errors = [];
  try {
    // 单文件版仅允许入口文件和内嵌资源。站点版的运行资源全部在本地。
    await context.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(root) || /^(data|blob):/.test(url)) return route.continue();
      errors.push(`额外请求 ${url.slice(0,120)}`);
      return route.abort();
    });
    await context.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text().slice(0,200)); });
    page.on('response', r => { if (!r.ok() && r.status() !== 304) errors.push(`${r.status()} ${r.url().slice(0,120)}`); });
    await page.goto(root);
    await page.waitForSelector('#fly-labels button:visible');
    assert.equal(await page.locator('#story .step').count(), 20);
    assert.equal(await page.locator('#fly-labels button').count(), 2);
    for (const key of ['relief','clouds']) assert.ok(await page.isEnabled(`[name=${key}]`));
    await page.click('#station-open');
    await page.click('#model-expand');
    await page.click('[data-part="机械臂"]');
    await page.click('#model-isolate');
    const arm = '#object-48274/arm/solo';
    await page.waitForURL(root + arm);
    await page.click('#model-share');
    await page.waitForSelector('#share-fallback');
    const code = await page.inputValue('#share-fallback');
    assert.equal(code, single ? arm : root + arm);
    await page.reload();
    await page.waitForSelector('#model-dialog[open]');
    assert.equal(await page.getAttribute('[data-part="机械臂"]', 'aria-pressed'), 'true');
    assert.equal(await page.getAttribute('#model-isolate', 'aria-pressed'), 'true');
    await page.click('#pick-close');
    const optics = '#object-20580/optics';
    await page.click('#search-open');
    await page.fill('#search-input', single ? optics : root + optics);
    await page.keyboard.press('Enter');
    await page.waitForURL(root + optics);
    await page.waitForSelector('#model-labels span:visible');
    await page.reload();
    await page.waitForFunction(() => {
      const [primary,secondary] = Array.from(document.querySelectorAll('#model-labels span'), el => el.getBoundingClientRect());
      return primary?.width > 0 && secondary?.width > 0 && primary.left > secondary.right;
    });
    for (const id of ['#scene','#object-model']) {
      assert.ok(await page.locator(id).evaluate(c => c.width > 400 && !!c.getContext('webgl2')));
    }
    await page.focus('#object-model');
    await page.keyboard.press('ArrowLeft');
    await page.click('#pick-close');
    await page.waitForURL(root + '#object-20580');
    await page.waitForSelector('#pick-plane:enabled');
    const readings = await page.innerText('#pick-rows');
    assert.match(readings, /绕行周期/);
    await page.click('#pick-plane');
    await page.waitForFunction(() => document.getElementById('sr-status').textContent.includes('正视'));
    await page.waitForSelector('#pick-marker .pick-marker-ring:visible');
    assert.equal(await page.innerText('#pick-rows'), readings);
    await page.click('#pick-close');
    await page.click('#layers-toggle');
    await page.click('#methods-open');
    await page.getByText('页面内自检', {exact: true}).click();
    await page.click('#self-check');
    assert.equal(await page.locator('#self-check-list .is-ok').count(), 14);
    if (single) assert.ok((await page.textContent('#methods')).includes('three-LICENSE.txt'));
    assert.deepEqual(errors, []);
    console.log(`${browser.browserType().name()} ${browser.version()} · ${single ? '单文件' : '站点'} · 模型、定位码、轨道、14 项自检和无外网运行通过`);
  } catch (e) {
    console.error(browser.browserType().name(), root, errors);
    throw e;
  } finally {
    await context.close();
  }
}

try {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await engine.launch(engine === chromium ? { args:['--enable-unsafe-swiftshader'] } : {});
    try {
      await verify(browser, site);
      await verify(browser, offline);
    } finally {
      await browser.close();
    }
  }
} finally {
  server.httpServer.close();
}
