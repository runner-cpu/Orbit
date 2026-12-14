/** 对构建产物测试，ORBIT_SHOTS=1 时额外保存各步截图供人工视觉检查。 */
import { chromium } from 'playwright';
import { preview } from 'vite';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const server = await preview({preview:{host:'127.0.0.1',port: 4321,strictPort:false,open:false}});
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
const base = `http://127.0.0.1:${server.httpServer.address().port}/?qa=1`;
const errors = [];
const catalog = await readFile('public/data/catalog.bin');
const debris = await readFile('public/data/debris.bin');
const countThrough = year => {
  let total = 0;
  for (let i = 0; i < catalog.length; i += 32) if (catalog.readFloatLE(i+12) <= year) total++;
  return total;
};
const shot = async (page,name) => {
  if (process.env.ORBIT_SHOTS) await page.screenshot({path:`.playwright-mcp/check-${page.viewportSize().width}-${name}.png`});
};
async function testView(width,height) {
  const page = await browser.newPage({viewport:{width,height},reducedMotion:'reduce',hasTouch:width < 760});
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', msg => { if(msg.type()==='error') errors.push(msg.text()); });
  page.on('response', resp => { if(!resp.ok() && resp.status()!==304) errors.push(`${resp.status()} ${resp.url()}`); });
  page.setDefaultTimeout(8000);
  const click = s => page.locator(s).first().click();
  const key = s => page.keyboard.press(s);
  const ready = () => page.waitForFunction(() => window.__orbit && document.querySelector('#boot-veil.is-gone'));
  await page.goto(base,{waitUntil:'networkidle'});
  await ready();
  const state = () => page.evaluate(() => window.__orbit.explore.state());
  const checkFilterbar = async () => {
    if (width > 1080) return;
    const valid = await page.evaluate(() => {
      const rect = sel => document.querySelector(sel).getBoundingClientRect();
      const filter = rect('#scene-filterbar');
      const clear = rect('.filterbar-clear');
      return filter.height > 0 && filter.top >= rect('.hud-bottom').top &&
        filter.left >= rect('#chapter-open').right && filter.right <= rect('#chapter-prev').left &&
        document.elementFromPoint(clear.x+clear.width/2,clear.y+clear.height/2)?.matches('.filterbar-clear');
    });
    assert.ok(valid, '窄屏筛选条应停靠页脚，不能盖住标题、目录、翻页或被仪表遮挡');
  };
  const ids = await page.locator('#story .step').evaluateAll(steps => steps.map(s=>s.dataset.step));
  assert.equal(ids.length,20);
  const settle = async id => {
    await page.waitForFunction(id => window.__orbit.stats().step === id, id);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  };
  for(const [i,id] of ids.entries()) {
    if(i===1) await click('#read-start');
    else if(i!==0) await click('#chapter-next');
    await settle(id);
    const layout = await page.evaluate(id=>{
      const bounds = sel => document.querySelector(sel)?.getBoundingClientRect();
      const rail = bounds(`#step-${id} .rail`);
      const overlay = bounds('.instrument-slot:not([hidden]) .instrument');
      return {top:Math.round(rail.top),bottom:Math.round(rail.bottom),nav:bounds('.hud-top').bottom,
        limit:Math.round(innerWidth <= 1080 && overlay ? overlay.top : bounds('.hud-bottom').top),
        overflow:document.documentElement.scrollWidth-innerWidth};
    },id);
    assert.ok(layout.top >= layout.nav-1 && layout.bottom <= layout.limit+1,`${width} ${id} 正文被遮挡 ${JSON.stringify(layout)}`);
    assert.equal(layout.overflow,0);
    assert.equal(await page.locator('#scene-filterbar').isHidden(),true,`自动推进不应产生用户筛选 ${id}`);
    if (id === 'not-located') {
      const pairs = await page.locator('.instrument-composition .comp-row').evaluateAll(rows =>
        rows.map(row => [row.querySelector('.comp-label').textContent, Number(row.dataset.located), row.tagName]));
      assert.deepEqual(pairs, [['正常运行的载荷',15459,'BUTTON'],['碎片',2,'BUTTON'],['其他载荷',471,'BUTTON'],['火箭残骸',2,'BUTTON'],['未分类',0,'DIV']]);
      assert.equal(await page.locator('.comp-row[data-located="0"] .comp-fill').evaluate(el=>el.style.width),'0%');
      if (width > 1080) {
        await click('.comp-row[data-located="15459"]');
        assert.equal(await page.locator('.comp-row[data-active=true]').count(),1);
        await click('#scene-filterbar .filterbar-clear');
        assert.equal(await page.locator('.comp-row[data-active=true]').count(),0);
      }
    }
    await shot(page,id);
    if (id === 'fy-band') {
      const panel = '.instrument-perigee';
      if (width<=1080) await click(`${panel} .instrument-fold`);
      const peaks = page.locator(`${panel} .pg-peak`);
      const read = page.locator(`${panel} .instrument-read`);
      assert.deepEqual(await peaks.evaluateAll(buttons=>buttons.map(b=>[b.dataset.lo,b.querySelector('strong').textContent])), [['750','516'],['800','537']]);
      const [first, second] = await peaks.evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect()));
      assert.ok(first.right <= second.left || first.bottom <= second.top, '峰值不得重叠');
      if (width<=760) await peaks.first().tap();
      else await peaks.first().click();
      assert.match(await read.innerText(),/750–800 km · 516 个 · 已选中/);
      await key('ArrowRight');
      assert.match(await read.innerText(),/800–850 km · 537 个 · 已选中/);
      assert.equal(await peaks.last().getAttribute('aria-pressed'),'true');
      await checkFilterbar();
      await click('#scene-filterbar .filterbar-clear');
      assert.equal(await page.locator(`${panel} [aria-pressed=true]`).count(),0);
      if(width>1080) {
        const rail = page.locator('#step-fy-band [data-globe]').first();
        await rail.hover();
        assert.equal(await peaks.first().getAttribute('aria-pressed'),'true');
        await page.mouse.move(2,2);
        assert.equal(await peaks.first().getAttribute('aria-pressed'),'false');
        await rail.click();
        await peaks.last().click();
        assert.equal(await rail.getAttribute('aria-pressed'),'false');
        assert.equal(await peaks.last().getAttribute('aria-pressed'),'true');
        await key('Escape');
      } else await click(`${panel} .instrument-fold`);
    }
    if (id === 'decay-projection') {
      if (width<=1080) await click('.instrument-decay .instrument-fold');
      const slider = page.locator('.decay-track');
      const held = page.locator('.decay-assumption');
      await slider.focus();
      await key('Home');
      await page.waitForFunction(()=>document.querySelector('.instrument-decay .instrument-read').textContent.includes('2,311'));
      assert.match(await held.innerText(), /697 个.*30\.2%/);
      assert.equal(await page.locator('.decay-band.is-held').count(), 3);
      await key('End');
      await page.waitForFunction(()=>document.querySelector('.instrument-decay .instrument-read').textContent.includes('1,457'));
      assert.match(await held.innerText(), /697 个.*47\.8%/);
      assert.match(await slider.getAttribute('aria-valuetext'), /200 年.*1,457.*47\.8%/);
      await checkFilterbar();
      await shot(page,'projection-200');
      assert.equal(await slider.getAttribute('aria-valuenow'), '200');
      assert.equal(await page.locator('.decay-band-value').nth(5).innerText(),'565');
      assert.match(await page.innerText('#scene-filterbar'), /200/);
      await click('#scene-filterbar .filterbar-clear');
      assert.equal(await page.locator('#scene-filterbar').isHidden(), true);
      if(width<=1080) await click('.instrument-decay .instrument-fold');
    }
  }
  console.log(`${width} × ${height} 已遍历 ${ids.length} 步`);
  await click('#layers-toggle');
  await click('#methods-open');
  await page.waitForURL(/#methods$/);
  await page.getByText('页面内自检',{exact:true}).click();
  await click('#self-check');
  assert.equal(await page.locator('#self-check-list .is-bad').count(),0);
  assert.equal(await page.locator('#self-check-list .is-ok').count(),14);
  await click('#chapter-prev');
  await settle('conclusion');
  await page.waitForURL(/#conclusion$/);
  await click('#chapter-next');
  await page.waitForURL(/#methods$/);
  await page.waitForSelector('body.in-methods');
  await click('#chapter-open');
  await click('#stage-ticks button');
  await settle('intro');
  await click('#layers-toggle');
  await click('[name=paths]');
  await page.waitForSelector('#fly-labels[hidden]',{state:'attached'});
  await click('[name=paths]');
  await key('Escape');
  await click('#station-open');
  await page.waitForSelector('#model-figure:not([hidden])');
  await click('#model-expand');
  assert.equal(await page.evaluate(()=>document.activeElement.id),'object-model');
  await key('c');
  assert.equal((await state()).compare,false);
  const zoom = async () => parseFloat(await page.textContent('#model-magnification'));
  const activePart = () => page.locator('#model-parts [aria-pressed="true"]').getAttribute('data-part');
  assert.equal(await zoom(),1);
  await shot(page,'station');
  await click('[data-part="机械臂"]');
  assert.equal(await activePart(),'机械臂');
  const armZoom = await zoom();
  assert.ok(armZoom >= 2, `机械臂取景 ${armZoom}`);
  assert.match(await page.innerText('#model-hint'),/出舱/);
  await shot(page,'tiangong');
  const isolate = page.locator('#model-isolate');
  assert.ok(await isolate.isVisible(), '聚焦机械臂后可单独查看，避免舱体遮挡');
  await isolate.click();
  assert.equal(await isolate.getAttribute('aria-pressed'),'true');
  assert.equal(await zoom(),armZoom);
  await shot(page,'arm-only');
  assert.equal(new URL(page.url()).hash,'#object-48274/arm/solo');
  await page.evaluate(() => {
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async () => {throw Error('offline')}}});
  });
  await click('#model-share');
  const copied = new URL(await page.inputValue('#share-fallback'));
  assert.equal(copied.hash,'#object-48274/arm/solo');
  assert.equal(copied.search,'');
  assert.ok(await page.isVisible('#share-fallback'));
  await page.reload();
  await ready();
  await page.waitForSelector('#model-dialog[open]');
  assert.equal(await activePart(),'机械臂');
  assert.equal(await isolate.getAttribute('aria-pressed'),'true');
  await isolate.click();
  assert.equal(await isolate.getAttribute('aria-pressed'),'false');
  await click('#model-plus');
  assert.ok(await zoom() > armZoom);
  await click('[data-part=""]');
  assert.equal(await activePart(),'');
  assert.ok(await isolate.isHidden());
  assert.equal(await zoom(),1);
  await click('[data-part="对接口"]');
  assert.ok(await zoom() > armZoom);
  await shot(page,'port');
  await page.focus('#object-model');
  const beforeTurn = await zoom();
  await key('ArrowLeft');
  assert.equal(await zoom(),beforeTurn);
  await click('#model-reset');
  assert.equal(await zoom(),1);
  await click('[data-part="机械臂"]');
  await key('Escape');
  assert.equal(await zoom(),1);
  assert.equal(await activePart(),'');
  assert.equal(await page.isVisible('#pick-card'),true);
  await key('Escape');
  assert.equal((await state()).active,true);
  await key('/');
  await page.fill('#search-input','#object-999999/arm/solo');
  assert.equal(await page.locator('#search-results button').count(),0);
  await page.fill('#search-input','不存在的对象');
  assert.equal(await page.locator('#search-results button').count(),0);
  await page.fill('#search-input','哈勃');
  await key('Enter');
  await page.waitForURL(/#object-20580$/);
  await page.reload();
  await ready();
  assert.match(await page.innerText('#pick-name'),/哈勃/);
  assert.match(await page.innerText('#pick-rows'),/km\/s/);
  assert.ok(await page.evaluate(()=>{
    const details = document.querySelector('#pick-details');
    const actions = document.querySelector('.pick-actions');
    const card = document.querySelector('#pick-card');
    const last = document.querySelector('#pick-rows div:last-child dd');
    return last.getBoundingClientRect().bottom <= details.getBoundingClientRect().bottom + 1 &&
      details.getBoundingClientRect().bottom <= actions.getBoundingClientRect().top &&
      card.scrollWidth <= card.clientWidth && actions.getBoundingClientRect().bottom <= innerHeight;
  }), '对象卡应完整显示绕行周期，操作按钮应在滚动区下方');
  await shot(page,'hubble-card');
  const markerPosition = () => page.locator('#pick-marker').evaluate(el=>{
    const {x,y} = el.getBoundingClientRect();
    return {x,y,hidden:el.hidden,covered:!!document.elementFromPoint(x,y)?.closest('.pick-card,.explore-panel,.hud')};
  });
  const oblique = await markerPosition();
  assert.ok(!oblique.hidden && !oblique.covered, JSON.stringify(oblique));
  await click('#pick-plane');
  await page.waitForFunction(()=>document.getElementById('sr-status').textContent.includes('正视'));
  await settle('intro');
  const faceOn = await markerPosition();
  assert.ok(!faceOn.hidden && !faceOn.covered && Math.hypot(oblique.x-faceOn.x, oblique.y-faceOn.y)>12, JSON.stringify({oblique,faceOn}));
  await shot(page,'hubble-plane');
  await click('#pick-focus');
  await settle('intro');
  assert.deepEqual(await markerPosition(),oblique);
  await click('#model-expand');
  await shot(page,'hubble');
  await click('[data-part="光学系统"]');
  assert.equal(await isolate.getAttribute('aria-pressed'),'true');
  assert.match(await page.innerText('#model-hint'),/主镜.*次镜.*中央/);
  // 在缩减动态效果的第一帧也应直接对齐两个镜面，不能从画布左上角飞入。
  assert.ok(await page.locator('#model-labels span:visible').evaluateAll(tags => {
    if (tags.length !== 2) return false;
    const [a,b] = tags.map(tag => tag.getBoundingClientRect());
    return Math.hypot(a.x - b.x, a.y - b.y) > 60;
  }), '主镜与次镜的标签必须分开，分别对齐两个镜面');
  await shot(page,'hubble-optics');
  assert.equal(new URL(page.url()).hash,'#object-20580/optics');
  await page.reload();
  await ready();
  await page.waitForSelector('#model-dialog[open]');
  assert.equal(await activePart(),'光学系统');
  assert.equal(await isolate.getAttribute('aria-pressed'),'true');
  await isolate.click();
  assert.equal(await isolate.getAttribute('aria-pressed'),'false');
  assert.ok(await page.locator('#model-labels').isHidden());
  await click('[data-part="太阳翼"]');
  assert.equal(await isolate.getAttribute('aria-pressed'),'false');
  await isolate.click();
  await click('#model-reset');
  assert.ok(await isolate.isHidden());
  assert.equal(await activePart(),'');
  await key('Escape');
  for (const [q,expected] of [['ISS','国际空间站'],['49260','通用卫星'],['69095','火箭末级'],[String(debris.readFloatLE(28)),'碎片形态']]) {
    await click('#search-open');
    await page.fill('#search-input',q);
    await key('Enter');
    await page.waitForFunction(text=>document.getElementById('model-caption').textContent.includes(text),expected);
    await click('#model-expand');
    await shot(page,q);
    await key('Escape');
  }
  await key('Escape');
  await click('.explore-preset:nth-child(3)');
  let st = await state();
  assert.equal(st.catalog,0);
  assert.ok(st.debris>0 && st.debris === st.eventCount);
  // 汇总互斥高度档，确保外侧区间也能通过控件筛选。750 km 预设跨两档，不重复计入。
  const checkBands = async (label,prop,total,low,high) => {
    const menu = page.getByLabel(label,{exact:true});
    const bands = await menu.locator('option').evaluateAll(os => os.filter(o => o.value && !o.text.includes('750 km 及以上')).map(o => o.value));
    const counts = [];
    for(const value of bands) {
      await menu.selectOption(value);
      counts.push((await state())[prop]);
    }
    assert.equal(counts.reduce((a,b)=>a+b,0), total);
    assert.equal(counts[0],low);
    if(high !== undefined) assert.equal(counts.at(-1),high);
    await menu.selectOption('');
  };
  await checkBands('事件碎片近地点高度','debris',debris.length/32,1);
  await click('.explore-preset:first-child');
  await page.getByRole('tab',{name:'编目对象'}).click();
  const unknown = page.locator('.explore-chip').filter({hasText:'未分类'});
  assert.equal(await unknown.isDisabled(),true);
  assert.equal(await unknown.getAttribute('aria-pressed'),'false');
  await checkBands('编目近地点高度','catalog',catalog.length/32,5,1);
  await click('.explore-preset:first-child');
  assert.equal(await page.locator('.explore-preset').first().getAttribute('aria-pressed'),'true');
  await key('c');
  st = await state();
  assert.equal(st.compare,true);
  assert.equal(st.leftCount, countThrough(2015));
  assert.equal(st.catalog,st.visibleCount);
  assert.equal(st.debris,0);
  await shot(page,'compare');
  const y = Math.round(height*.31);
  await page.mouse.move(width/2,y);
  await page.mouse.down();
  await page.mouse.move(width*.62,y,{steps:5});
  await page.mouse.up();
  assert.ok(Math.abs((await state()).wipe-.62)<.02);
  for (const pct of [8,92]) {
    await page.getByLabel('分屏中缝位置').evaluate((e,v)=>{e.value=String(v);e.dispatchEvent(new Event('input'));},pct);
    const inBounds = await page.locator('.explore-split-label').evaluateAll(labels=>labels.every(label=>{
      const r=label.getBoundingClientRect();
      return r.left>=0 && r.right<=innerWidth;
    }));
    assert.ok(inBounds, `分屏标签越界 ${width} ${pct}`);
  }
  const range = page.getByLabel('发射年份上限');
  await range.evaluate(e=>{e.value='2009';e.dispatchEvent(new Event('input'));});
  st = await state();
  assert.equal(st.leftCount,countThrough(2009));
  assert.equal(st.visibleCount,st.leftCount);
  await click('.explore-preset:first-child');
  await click('.explore-fold');
  await page.waitForTimeout(240);
  const centerX = width/2, centerY = width>760 ? height/2 : height*.44;
  await page.mouse.move(centerX-30,centerY);
  await page.mouse.down();
  await page.mouse.move(centerX+30,centerY,{steps:5});
  await page.mouse.up();
  assert.equal(await page.isVisible('#pick-card'),false);
  for(let i=0;i<8 && !await page.isVisible('#pick-card');i++) await page.mouse.click(centerX+i*13,centerY);
  assert.equal(await page.isVisible('#pick-card'),true,'点云拾取');
  await key('Escape');
  await key('Escape');
  assert.equal((await state()).active,false);
  await key('t');
  for(const [index,id] of ['intro','how-many','not-located','growth-steps','fy-arrive','impact-arrive','decay-bands','decay-projection'].entries()) {
    if(index) await key('ArrowRight');
    await settle(id);
    if(width<=1080) {
      const clear = await page.evaluate(id=>document.querySelector(`#step-${id} .rail`).getBoundingClientRect().bottom <= document.querySelector('.tour-bar').getBoundingClientRect().top, id);
      assert.ok(clear,`字幕遮挡 ${id}`);
    }
    await shot(page,index===1?'tour':`tour-${id}`);
  }
  await key('Escape');
  await page.goto(`${base}#growth-intro`);
  await settle('growth-intro');
  console.log(`${width} × ${height} 已验证搜索、六种模型、点选、筛选、分屏、讲解与深链`);
  await page.close();
}
async function testLayout() {
  const page = await browser.newPage({ reducedMotion: 'reduce', viewport: {width:1280,height:720} });
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.waitForFunction(()=>window.__orbit);
  for (const [width, height, short] of [[1280,720],[1024,768],[820,1180],[360,740],[320,568,true],[844,390,true]]) {
    await page.setViewportSize({width,height});
    const issues = await page.evaluate(async allowScroll => {
      const wait = () => new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const rect = selector => document.querySelector(selector)?.getBoundingClientRect();
      const limit = () => {
        const panel = rect('.instrument-slot:not([hidden]) .instrument');
        return innerWidth <= 1080 && panel ? panel.top : rect('.hud-bottom').top;
      };
      await document.fonts.ready;
      await wait();
      const failures = [];
      for (const step of document.querySelectorAll('#story .step')) {
        const id = step.dataset.step;
        window.__orbit.goTo(id);
        await wait();
        const rail = step.querySelector('.rail');
        const start = rail.getBoundingClientRect();
        const nav = rect('.hud-top').bottom;
        if (start.top < nav - 2 || start.top >= limit() || document.documentElement.scrollWidth > innerWidth || window.__orbit.stats().step !== id) {
          failures.push([id,'标题或横向溢出',start.top,nav,limit(),window.__orbit.stats().step]);
        }
        const blocked = [start,rect('.hud-top'),rect('.hud-bottom'),rect('.instrument-slot:not([hidden]) .instrument')].filter(Boolean);
        for (const el of document.querySelectorAll('.anno[data-visible="true"]')) {
          const a = el.getBoundingClientRect();
          if (a.left < 0 || a.right > innerWidth || blocked.some(b=>a.right > b.left + 1 && a.left < b.right - 1 && a.bottom > b.top + 1 && a.top < b.bottom - 1)) {
            failures.push([id,'标注重叠或越界',el.innerText]);
          }
          blocked.push(a);
        }
        if (allowScroll && start.bottom > limit()) {
          window.scrollBy({top:Math.ceil(start.bottom - limit())+4,behavior:'instant'});
          await wait();
        }
        if (id === 'fy-band' && innerWidth <= 1080) {
          step.querySelector('[data-globe]').click();
          await wait();
          const bar = rect('#scene-filterbar');
          if (!bar.width || bar.top < rect('.hud-bottom').top || bar.right > rect('#chapter-prev').left ||
              bar.left < rect('#chapter-open').right || rect('#chapter-next').right > innerWidth) {
            failures.push([id,'筛选时页脚重叠或越界',bar.left,bar.top,bar.right]);
          }
          document.querySelector('.filterbar-clear').click();
        }
        const end = rail.getBoundingClientRect().bottom;
        if (end > limit() + 2 || end < nav) failures.push([id,'末行不可见',end,limit()]);
      }
      return failures;
    }, !!short);
    assert.deepEqual(issues,[],`${width} × ${height} 布局 ${JSON.stringify(issues)}`);
    console.log(`${width} × ${height} 已验证 20 步的标题、标注与${short ? '滚动可达性' : '全文可见性'}`);
  }
  // 选中后模拟旋转设备，核对侧栏让位、读数末行及触控操作区。
  await page.goto(`${base}#object-20580`,{waitUntil:'networkidle'});
  await page.waitForSelector('#pick-rows div:nth-child(7) dd');
  for (const [width, height, scroll] of [[360,740],[844,390,true],[320,568,true],[820,1180],[1280,720]]) {
    await page.setViewportSize({width,height});
    const status = await page.evaluate(async canScroll => {
      // 等媒体查询及动态视口高度生效后，再滚到底，否则读取的是上一视口的高度。
      await new Promise(resolve => requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      const details = document.querySelector('#pick-details');
      details.scrollTop = canScroll ? details.scrollHeight : 0;
      const bounds = selector => document.querySelector(selector).getBoundingClientRect();
      const last = bounds('#pick-rows div:last-child dd');
      const region = bounds('#pick-details');
      const actions = bounds('.pick-actions');
      const { x, y } = bounds('#pick-marker');
      return {
        period: last.top >= region.top - 1 && last.bottom <= region.bottom + 1,
        actions: actions.top >= region.bottom && actions.bottom <= innerHeight,
        marker: !document.querySelector('#pick-marker').hidden &&
          !document.elementFromPoint(x,y)?.closest('.pick-card,.explore-panel,.hud'),
      };
    }, !!scroll);
    assert.deepEqual(status, {period:true,actions:true,marker:true}, `${width} × ${height} 对象卡 ${JSON.stringify(status)}`);
  }
  console.log('横竖屏切换后，目标点可见且绕行周期和操作按钮可达');
  await page.goto(`${base}#object-20580/optics`);
  await page.waitForSelector('#model-dialog[open]');
  for(const [width,height] of [[844,390],[320,568],[390,844],[1440,900]]) {
    await page.setViewportSize({width,height});
    // 等到浏览器更新动态视口、弹窗布局和 ResizeObserver 的模型投影后再验收。
    await page.waitForFunction(([w,h]) => {
      const canvas = document.querySelector('#object-model');
      if (innerWidth !== w || innerHeight !== h || canvas.width !== canvas.clientWidth ||
          canvas.height !== canvas.clientHeight) return false;
      const view = canvas.getBoundingClientRect();
      const labels = Array.from(document.querySelectorAll('#model-labels span'));
      if (labels.length !== 2) return false;
      const [a,b] = labels.map(label => label.getBoundingClientRect());
      return Math.hypot(a.x - b.x, a.y - b.y) > 60 && labels.every(label => {
        const box = label.getBoundingClientRect();
        return box.width > 0 && box.top >= view.top && box.bottom <= view.bottom && box.left >= view.left && box.right <= view.right &&
          document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)?.matches('#object-model');
      });
    }, [width,height], {timeout:4000});
    if (width === 844) await shot(page,'hubble-optics');
  }
  await page.keyboard.press('Escape');
  await page.waitForURL(/#object-20580$/);
  await page.click('#pick-plane');
  await page.waitForSelector('#pick-marker .pick-marker-ring:visible',{timeout:4000});
  console.log('模型深链、横竖屏镜面标注与返回地球通过');
  await page.close();
}

async function testFallbacks() {
  const page = await browser.newPage({ reducedMotion:'reduce' });
  page.on('pageerror', e=>errors.push(e.message));
  let blocked = 0;
  await page.route('**/data/velocity.bin', route=>route.abort());
  await page.route('**/earth/*.webp', route=>{ blocked++; return route.abort(); });
  await page.goto(base, {waitUntil:'networkidle'});
  await page.waitForFunction(()=>window.__orbit);
  assert.equal(blocked,3);
  assert.equal(await page.locator('#layers [name=relief]').isDisabled(),true);
  assert.equal(await page.locator('#layers [name=clouds]').isDisabled(),true);
  await page.click('#search-open');
  await page.fill('#search-input','48274');
  await page.keyboard.press('Enter');
  await page.waitForURL(/#object-48274$/);
  assert.match(await page.innerText('#pick-name'),/天宫/);
  assert.equal(await page.isDisabled('#pick-plane'),true);
  assert.match(await page.innerText('#orbit-description'),/速度表不可用/);
  await page.close();
  // 数据被截去整行时仍能转成 Float32Array，不能让它以错误的读数继续运行。
  for (const [file, body, reason] of [
    ['catalog.bin', catalog.subarray(0, -32), 'catalog.bin 与元数据不匹配'],
    ['debris.bin', debris.subarray(0, -32), 'debris.bin 与元数据不匹配'],
    ['debris-meta.json', JSON.stringify({
      ...JSON.parse(await readFile('public/data/debris-meta.json', 'utf8')), epoch: '2000-01-01T00:00:00Z',
    }), '历元不同'],
  ]) {
    const broken = await browser.newPage();
    await broken.route(`**/data/${file}`, route => route.fulfill({body}));
    await broken.goto(base);
    await broken.waitForSelector('#boot-veil[role=alert] .boot-error');
    assert.ok((await broken.innerText('.boot-error')).includes(reason));
    await broken.close();
  }
  console.log('点云截断与历元错配会显示明确的恢复提示');
  const unsupported = await browser.newPage();
  await unsupported.addInitScript(()=>{
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function(kind,...rest) {
      return kind.startsWith('webgl') ? null : getContext.call(this,kind,...rest);
    };
  });
  await unsupported.goto(base);
  await unsupported.waitForSelector('#boot-veil[role=alert] .boot-error');
  assert.match(await unsupported.innerText('.boot-error p'), /WebGL 2/);
  await unsupported.close();
  console.log('三张地球影像与速度表同时缺失时仍可检索定位，无 WebGL 2 时显示恢复提示');
}

try {
  await testLayout();
  await testFallbacks();
  await testView(1440,900);
  await testView(390,844);
  assert.deepEqual(errors,[]);
} finally {
  if(errors.length) console.error(errors);
  await browser.close();
  server.httpServer.close();
}
