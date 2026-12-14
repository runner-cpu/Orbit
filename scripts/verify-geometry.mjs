/** 从 Vite 加载实际 TypeScript 模块，覆盖轨道、遮挡、拾取和硬筛选。 */
import { strict as assert } from 'node:assert';
import { readFile } from 'node:fs/promises';
import { createServer } from 'vite';
import { Vector3, PerspectiveCamera } from 'three';
const app = await createServer({server: {middlewareMode: true, hmr: false, ws: false}, optimizeDeps: {noDiscovery: true}});
try {
  const { osculatingOrbit, eclipsed, RADIUS_KM } = await app.ssrLoadModule('/src/core/orbitPath.ts');
  const { PointLayer } = await app.ssrLoadModule('/src/core/pointCloud.ts');
  const { createPicker } = await app.ssrLoadModule('/src/core/picking.ts');
  const read = async file => {
    const buf = await readFile(`public/data/${file}.bin`);
    return new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength/4);
  };
  const { heldCount, remainingAt } = await app.ssrLoadModule('/src/core/decay.ts');
  const history = JSON.parse(await readFile('public/data/history.json','utf8'));
  const fy = history.families.find(x => x.key === 'fengyun1c');
  assert.equal(remainingAt(history.bandDecay, 0), fy.alive);
  assert.equal(heldCount(history.bandDecay), 697);
  assert.equal(heldCount(history.bandDecay.filter(b => b.tauYears !== null)), 0);
  for (const stop of history.projections) {
    assert.equal(remainingAt(history.bandDecay, stop.years), stop.totalRemaining);
    const high = stop.bands.filter(b=>history.bandDecay.find(band=>band.label === b.label).lo >= 750);
    assert.equal(remainingAt(history.bandDecay, stop.years, 750), high.reduce((sum,b)=>sum+b.remaining,0));
  }
  for (let i=1; i<=200; i++) assert.ok(remainingAt(history.bandDecay,i) <= remainingAt(history.bandDecay,i-1));
  console.log('已核对风云一号 C 起点、全部外推节点、750 km 下界及 200 年逐年单调性。');
  const v = await read('velocity');
  let checked = 0;
  for (const file of ['catalog','debris']) {
    const positions = await read(file);
    for (let i = 0; i < positions.length; i += 8) {
      const r = new Vector3().fromArray(positions, i);
      const orbit = osculatingOrbit(r, new Vector3().fromArray(v, 3*checked), 8);
      assert.ok(orbit && orbit.period > 0 && orbit.inclination >= 0 && orbit.inclination <= 180, `bad orbit ${checked}`);
      const expected = new Vector3(r.x,r.z,-r.y).divideScalar(RADIUS_KM);
      assert.ok(orbit.points[0].distanceTo(expected) < 1e-6, `position mismatch ${checked}`);
      assert.ok(Math.abs(orbit.planeNormal.length() - 1) < 1e-9);
      for (const p of orbit.points) {
        assert.ok(Math.abs(orbit.planeNormal.dot(p)) < 1e-8);
        assert.ok(p.length() <= orbit.apoapsisRadius + 1e-8);
      }
      checked++;
    }
  }
  assert.equal(checked * 3, v.length);
  const circular = osculatingOrbit(new Vector3(7000,0,0), new Vector3(0,Math.sqrt(398600.4418/7000),0));
  assert.ok(Math.abs(circular.period - 97.142) < .001 && circular.inclination === 0);
  assert.equal(osculatingOrbit(new Vector3(7000,0,0),new Vector3(0,20,0)), null);
  const eye = new Vector3(0,0,5);
  assert.ok(eclipsed(eye,0,0,-1.1));
  assert.ok(!eclipsed(eye,0,0,1.1) && !eclipsed(eye,2,0,-1.1));
  globalThis.window = { devicePixelRatio: 1, innerWidth: 800, innerHeight: 600 };
  const cam = new PerspectiveCamera(38,4/3,.005,4000);
  cam.position.copy(eye);
  cam.lookAt(0,0,0);
  cam.updateMatrixWorld();
  const a = (...items) => Float32Array.from(items);
  const layer = new PointLayer({count:2,categories:a(1,0),metrics:a(600,400),metrics2:a(90,80),
    orbits:a(2,0),groups:a(1,2),lifetimes:a(1,.5),launchYears:a(2010,2020)});
  layer.updateFromEcef(a(0,7000,0,0,-7000,0));
  const pick = createPicker();
  assert.equal(pick(layer,cam,400,300,8)?.index, 1);
  assert.equal(pick(layer,cam,400,300,8, x => x < 390), null);
  layer.setMetricRange(400,600);
  layer.setMetric2Range(80,90);
  assert.ok(!layer.accepts(0) && layer.accepts(1));
  layer.setMetricRange(null,null);
  assert.ok(!layer.accepts(0));
  layer.setMetric2Range(null,null);
  for (const [method, value] of [['setYearMax',2015],['setGroupMask',2],['setCategoryMask',2],['setOrbitMask',4]]) {
    layer[method](value);
    assert.ok(layer.accepts(0) && !layer.accepts(1), method);
    assert.equal(pick(layer,cam,400,300,8), null);
    layer[method](null);
  }
  layer.setHorizon(.5);
  assert.ok(layer.accepts(0) && !layer.accepts(1));
  console.log(`已复核 ${checked} 条密切轨道的起点，以及周期、地球遮挡、拾取与筛选边界。`);
} finally { await app.close(); }
