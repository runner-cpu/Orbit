#!/usr/bin/env node
/**
 * 数据一致性核对。
 *
 * 目的：页面上的每个数字都必须能追溯到数据文件，且各文件之间不能自相矛盾。
 * 本脚本把「页面用到的读数」重新算一遍，与数据包中记录的值逐项对比。
 *
 * 这一步对应参赛评审的「过程与结论可核验」要求：评委可以运行它，
 * 验证作品展示的数字确实来自原始数据，而不是手工填写的。
 *
 * 用法：node scripts/verify-data.mjs
 * 退出码：0 全部一致；1 存在不一致
 */
import * as satellite from 'satellite.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const RAW = path.join(ROOT, 'data', 'raw');
const PUB = path.join(ROOT, 'public', 'data');

const R_EARTH = 6378.137;
const MU = 398600.4418;

let failures = 0;
let checks = 0;

/** 断言两个数值相等（允许极小浮点误差），并打印对比结果。 */
function expectEqual(label, actual, expected, unit = '') {
  checks += 1;
  const ok = Math.abs(actual - expected) < 1e-6 || actual === expected;
  const shown = typeof actual === 'number' ? actual.toLocaleString('en-US') : String(actual);
  const want = typeof expected === 'number' ? expected.toLocaleString('en-US') : String(expected);
  if (ok) {
    console.log(`  ok    ${label.padEnd(38)} ${shown}${unit ? ' ' + unit : ''}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label.padEnd(38)} 实际 ${shown}${unit} / 期望 ${want}${unit}`);
  }
}

function expectTrue(label, cond, detail = '') {
  checks += 1;
  if (cond) {
    console.log(`  ok    ${label.padEnd(38)} ${detail}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label.padEnd(38)} ${detail}`);
  }
}

function splitTle(text) {
  const lines = text.split(/\r?\n/).map((s) => s.trimEnd()).filter(Boolean);
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startsWith('1 ') && lines[i + 1]?.startsWith('2 ')) {
      out.push({ line1: lines[i], line2: lines[i + 1] });
      i += 1;
    }
  }
  return out;
}

function perigeeOf(line2) {
  const ecc = parseFloat(`0.${line2.slice(26, 33).trim()}`);
  const nRev = parseFloat(line2.slice(52, 63));
  const n = (nRev * 2 * Math.PI) / 86400;
  const a = Math.cbrt(MU / (n * n));
  return a * (1 - ecc) - R_EARTH;
}

/** 与 perigeeOf 同源，但一次取齐三个量，供碎片点云逐点核对使用。 */
function elementsOf(line2) {
  const ecc = parseFloat(`0.${line2.slice(26, 33).trim()}`);
  const incl = parseFloat(line2.slice(8, 16));
  const nRev = parseFloat(line2.slice(52, 63));
  const n = (nRev * 2 * Math.PI) / 86400;
  const a = Math.cbrt(MU / (n * n));
  return {
    ecc,
    incl,
    perigee: a * (1 - ecc) - R_EARTH,
    apogee: a * (1 + ecc) - R_EARTH,
  };
}

function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i];
    if (c === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else quoted = !quoted;
      continue;
    }
    if (c === ',' && !quoted) {
      out.push(cur);
      cur = '';
      continue;
    }
    cur += c;
  }
  out.push(cur);
  return out;
}

async function main() {
  const catalogMeta = JSON.parse(await readFile(path.join(PUB, 'catalog-meta.json'), 'utf8'));
  const population = JSON.parse(await readFile(path.join(PUB, 'population.json'), 'utf8'));
  const debrisMeta = JSON.parse(await readFile(path.join(PUB, 'debris-meta.json'), 'utf8'));

  // ---------- 1. 点云二进制与元信息一致 ----------
  console.log('\n[1] 运行时点云 data/catalog.bin');
  const bin = await readFile(path.join(PUB, 'catalog.bin'));
  const f32 = new Float32Array(bin.buffer, bin.byteOffset, bin.byteLength / 4);
  expectEqual('float 数量', f32.length, catalogMeta.count * catalogMeta.stride);
  expectEqual('对象数', f32.length / catalogMeta.stride, catalogMeta.count, '个');

  const idx = (name) => {
    const i = catalogMeta.fields.indexOf(name);
    if (i < 0) throw new Error(`缺少字段 ${name}`);
    return i;
  };
  const s = catalogMeta.stride;

  let nan = 0;
  let leo = 0;
  let recent = 0;
  let working = 0;
  const yearCount = new Map();
  for (let i = 0; i < catalogMeta.count; i += 1) {
    const o = i * s;
    const px = f32[o + idx('ecefX')];
    if (!Number.isFinite(px)) {
      nan += 1;
      continue;
    }
    const perigee = f32[o + idx('perigeeKm')];
    const year = f32[o + idx('launchYear')];
    const category = f32[o + idx('category')];
    if (perigee < 2000) leo += 1;
    if (year > 0) {
      yearCount.set(year, (yearCount.get(year) ?? 0) + 1);
      if (year >= 2020) recent += 1;
    }
    if (category === 0) working += 1;
  }
  expectEqual('解算失败数', nan, catalogMeta.failed, '个');
  expectEqual('近地轨道(<2000km)', leo, catalogMeta.orbitClasses.LEO, '个');
  expectEqual('工作中载荷', working, catalogMeta.categories['正常运行的载荷'], '个');

  // 位置量级检查：地固坐标的模应落在合理区间。
  // 上限取 50 万公里：编目里含少量大偏心率科学卫星（例如 TESS 的月球共振轨道，
  // 远地点约 37.5 万公里），这是真实轨道，不是数据错误。
  let minR = Infinity;
  let maxR = 0;
  for (let i = 0; i < catalogMeta.count; i += 1) {
    const o = i * s;
    const x = f32[o + idx('ecefX')];
    if (!Number.isFinite(x)) continue;
    const r = Math.hypot(x, f32[o + idx('ecefY')], f32[o + idx('ecefZ')]);
    if (r < minR) minR = r;
    if (r > maxR) maxR = r;
  }
  expectTrue(
    '地心距下限 = 地球半径以上',
    minR > R_EARTH,
    `最低 ${(minR - R_EARTH).toFixed(0)} km 高度`
  );
  expectTrue('地心距上限在合理区间', maxR < 500000, `最高 ${maxR.toFixed(0)} km`);

  // ---------- 2. 编目分类与 SATCAT 一致 ----------
  console.log('\n[2] 编目分类 data/raw/satcat.csv');
  const satcatText = await readFile(path.join(RAW, 'satcat.csv'), 'utf8');
  const satLines = satcatText.split(/\r?\n/).filter(Boolean);
  const header = splitCsvLine(satLines[0]);
  const hi = Object.fromEntries(header.map((h, i) => [h, i]));
  let inOrbit = 0;
  let workingSatcat = 0;
  const current = new Map();
  const statuses = new Map();
  let earthOrbit = 0;
  for (let i = 1; i < satLines.length; i += 1) {
    const c = splitCsvLine(satLines[i]);
    if ((c[hi.DECAY_DATE] ?? '').trim()) continue;
    inOrbit += 1;
    current.set(Number(c[hi.NORAD_CAT_ID]), c);
    if (c[hi.ORBIT_CENTER] === 'EA' && c[hi.ORBIT_TYPE] === 'ORB') earthOrbit++;
    if (c[hi.OBJECT_TYPE] === 'PAY') {
      const code = c[hi.OPS_STATUS_CODE];
      statuses.set(code, 1 + (statuses.get(code) ?? 0));
    }
    if ((c[hi.OBJECT_TYPE] ?? '').trim() === 'PAY' && (c[hi.OPS_STATUS_CODE] ?? '').trim() === '+') {
      workingSatcat += 1;
    }
  }
  expectEqual('SATCAT 在轨总数', inOrbit, population.inOrbit, '个');
  expectEqual('SATCAT 正常运行的载荷', workingSatcat, population.workingPayloads, '个');
  expectEqual(
    '在轨构成合计 = 在轨总数',
    population.breakdownSum,
    population.inOrbit,
    '个'
  );
  expectEqual('独立绕地编目记录 EA/ORB', population.earthOrbit, earthOrbit);
  expectEqual('非运行载荷只计状态 −', population.failedPayloadsTracked, statuses.get('-'));
  expectEqual('延长任务载荷单列', population.breakdown.find(b => b.key === 'extended')?.count, statuses.get('X'));
  let missing = 0;
  let wrongCategory = 0;
  for (let i = 0; i < catalogMeta.count; i++) {
    const row = current.get(f32[i * s + idx('noradId')]);
    if (!row) { missing++; continue; }
    const type = row[hi.OBJECT_TYPE];
    const expected = type === 'PAY' ? Number(row[hi.OPS_STATUS_CODE] !== '+') :
      type === 'R/B' ? 2 : type === 'DEB' ? 3 : 4;
    if (f32[i * s + idx('category')] !== expected) wrongCategory++;
  }
  expectEqual('主点云未匹配到未再入编目记录', missing, 0, '个');
  expectEqual('主点云与 SATCAT 类别不一致', wrongCategory, 0, '个');
  expectTrue(
    '可定位数 < 在轨总数（页面核心论点）',
    catalogMeta.count < population.inOrbit,
    `${catalogMeta.count.toLocaleString()} < ${population.inOrbit.toLocaleString()}`
  );

  // ---------- 3. 高度分布合计与在轨总数相符 ----------
  console.log('\n[3] 高度分布 data/population.json');
  const alt = population.altitudeDistribution;
  expectEqual('分箱合计 + 无高度记录', alt.sum + alt.noPerigee, population.inOrbit, '个');
  const bandSum = alt.bands.reduce((s2, b) => s2 + b.total, 0);
  expectEqual('分箱内部合计一致', bandSum, alt.sum, '个');
  const typeSum = alt.bands.reduce(
    (s2, b) => s2 + b.PAY + b['R/B'] + b.DEB + b.UNK,
    0
  );
  expectEqual('分箱内对象类型合计一致', typeSum, alt.sum, '个');

  // ---------- 4. 碎片群统计 ----------
  console.log('\n[4] 碎片群 data/raw/*debris.tle');
  const groups = [
    { file: 'fengyun-1c-debris.tle', key: 'fengyun1c', parent: 25730, prefix: 'FENGYUN 1C DEB' },
    { file: 'cosmos-2251-debris.tle', key: 'cosmos2251', parent: 22675, prefix: 'COSMOS 2251 DEB' },
    { file: 'iridium-33-debris.tle', key: 'iridium33', parent: 24946, prefix: 'IRIDIUM 33 DEB' },
  ];
  function median(values) {
    const m = (values.length - 1) / 2;
    return (values[Math.floor(m)] + values[Math.ceil(m)]) * 0.5;
  }
  let debrisTotal = 0;
  for (const g of groups) {
    // 从原表独立剔除已知母体，随后逐条查验其余编号的类型、名称和在轨状态。
    const raw = splitTle(await readFile(path.join(RAW, g.file), 'utf8'));
    const recs = g.records = raw.filter(r => Number(r.line1.slice(2, 7)) !== g.parent);
    expectTrue(`${g.key} 每条均为该家族的在轨碎片`, recs.every(r => {
      const row = current.get(Number(r.line1.slice(2, 7)));
      return row?.[hi.OBJECT_TYPE] === 'DEB' && row[hi.OBJECT_NAME].startsWith(g.prefix);
    }));
    const meta = debrisMeta.groups.find((m) => m.key === g.key);
    expectTrue(`${g.key} 分组存在`, Boolean(meta), meta?.label ?? '');
    if (!meta) continue;
    expectEqual(`${g.key} 对象数`, recs.length, meta.count, '个');

    const perigees = recs.map((r) => perigeeOf(r.line2)).sort((a, b) => a - b);
    expectEqual(`${g.key} 近地点中位数`, +median(perigees).toFixed(1), meta.perigeeMedianKm, 'km');
    const above800 = perigees.filter((p) => p >= 800).length;
    expectEqual(`${g.key} ≥800km 数量`, above800, meta.above800km, '个');
    debrisTotal += recs.length;
  }
  expectEqual('碎片群合计', debrisTotal, debrisMeta.total, '个');

  // ---------- 5. 运行时 debris.tle 与分组一致 ----------
  console.log('\n[5] 运行时碎片数据 public/data/debris.tle');
  const runtimeDebris = splitTle(await readFile(path.join(PUB, 'debris.tle'), 'utf8'));
  expectEqual('运行时碎片条数', runtimeDebris.length, debrisMeta.total, '个');

  const rawDebris = groups.flatMap(g => g.records);
  expectTrue('运行时根数逐行对应原始碎片，无母体', runtimeDebris.every((r, i) =>
    r.line1 === rawDebris[i]?.line1 && r.line2 === rawDebris[i]?.line2));

  // ---------- 5b. 碎片点云 debris.bin 与根数一致 ----------
  //
  // 这一节核对的是第三章、第四章真正拿来画图的那份数据：
  // 逐点的近地点、远地点、倾角、所属群，全部从 debris.bin 读出来重算一遍。
  // 只要有一个字段对不上，页面上那张高度分布图就是错的，因此逐项核对。
  console.log('\n[5b] 碎片点云 public/data/debris.bin');
  const dbin = await readFile(path.join(PUB, 'debris.bin'));
  const df32 = new Float32Array(dbin.buffer, dbin.byteOffset, dbin.byteLength / 4);
  expectEqual('float 数量', df32.length, debrisMeta.total * debrisMeta.stride);
  const di = (name) => {
    const k = debrisMeta.fields.indexOf(name);
    if (k < 0) throw new Error(`debris.bin 缺少字段 ${name}`);
    return k;
  };
  const ds = debrisMeta.stride;

  // 逐点与原始 TLE 对照：按 group 顺序与行顺序一一对应
  let mismatchPerigee = 0;
  let mismatchIncl = 0;
  let mismatchNorad = 0;
  let groupMismatch = 0;
  let cursor = 0;
  const inclByGroup = new Map();
  const perigeeHist = new Map();
  for (const g of groups) {
    const recs = g.records;
    const gi = debrisMeta.groupKeys.indexOf(g.key);
    const incls = [];
    for (const r of recs) {
      const o = cursor * ds;
      const el = elementsOf(r.line2);
      if (Math.abs(df32[o + di('perigeeKm')] - el.perigee) > 0.05) mismatchPerigee += 1;
      if (Math.abs(df32[o + di('inclDeg')] - el.incl) > 0.005) mismatchIncl += 1;
      if (df32[o + di('groupId')] !== gi) groupMismatch += 1;
      if (df32[o + di('noradId')] !== Number.parseInt(r.line2.slice(2, 7).trim(), 10)) {
        mismatchNorad += 1;
      }
      incls.push(df32[o + di('inclDeg')]);
      // 第三章那张图直接从这份数据分箱，因此分箱结果也在这里核一遍。
      // 只有风云一号C 需要核：那一章只画这个群。
      if (g.key === 'fengyun1c') {
        const band = Math.floor(df32[o + di('perigeeKm')] / 50) * 50;
        perigeeHist.set(band, (perigeeHist.get(band) || 0) + 1);
      }
      cursor += 1;
    }
    incls.sort((a, b) => a - b);
    inclByGroup.set(g.key, {
      min: +incls[0].toFixed(1),
      max: +incls[incls.length - 1].toFixed(1),
      median: +median(incls).toFixed(1),
    });
  }
  expectEqual('近地点与根数不一致的点', mismatchPerigee, 0, '个');
  expectEqual('倾角与根数不一致的点', mismatchIncl, 0, '个');
  expectEqual('编目号与根数不一致的点', mismatchNorad, 0, '个');
  expectEqual('群编号错误的点', groupMismatch, 0, '个');
  expectEqual('点云点数', cursor, debrisMeta.total, '个');

  // 倾角范围必须与元信息一致（第四章用这两组数字论证两个轨道面朝向不同）
  for (const g of groups) {
    const meta = debrisMeta.groups.find((m) => m.key === g.key);
    const got = inclByGroup.get(g.key);
    expectEqual(`${g.key} 倾角下限`, got.min, meta.inclMinDeg, '°');
    expectEqual(`${g.key} 倾角上限`, got.max, meta.inclMaxDeg, '°');
    expectEqual(`${g.key} 倾角中位`, got.median, meta.inclMedianDeg, '°');
  }

  // 位置量级：碎片都应在近地轨道范围内。
  // 上限放到 3500 km：编目里确实有极少数被抛到更高轨道的碎片
  // （风云一号C 群最高近地点 1278 km，另有远地点更高的成员），
  // 这是真实的解体能量分布，不是数据错误。
  let badRadius = 0;
  let maxAlt = 0;
  for (let k = 0; k < debrisMeta.total; k += 1) {
    const o = k * ds;
    const r = Math.hypot(df32[o + di('ecefX')], df32[o + di('ecefY')], df32[o + di('ecefZ')]);
    if (!Number.isFinite(r)) badRadius += 1;
    else maxAlt = Math.max(maxAlt, r - R_EARTH);
  }
  expectEqual('位置无效的碎片', badRadius, 0, '个');
  expectTrue('碎片最高未超出低轨范围', maxAlt < 3500, `最高 ${maxAlt.toFixed(0)} km`);

  // summary.json 保留的是包含母体的原始统计。这里按碎片身份过滤后再独立分箱。
  const expectedBins = new Map();
  for (const r of groups[0].records) {
    const lo = Math.floor(perigeeOf(r.line2) / 50) * 50;
    expectedBins.set(lo, 1 + (expectedBins.get(lo) ?? 0));
  }
  const bounds = new Set([...perigeeHist.keys(), ...expectedBins.keys()]);
  expectEqual('风云一号C 高度分箱不一致数',
    [...bounds].filter(lo => expectedBins.get(lo) !== perigeeHist.get(lo)).length, 0, '箱');
  const peakLo = [...perigeeHist.entries()].sort((a, b) => b[1] - a[1])[0];
  expectTrue(
    '风云一号C 主峰高于 750 km',
    peakLo[0] >= 750,
    `主峰 ${peakLo[0]}-${peakLo[0] + 50} km，${peakLo[1]} 个`
  );

  // ---------- 6. NORAD 编号无重复 ----------
  console.log('\n[6] 编目去重检查');
  const catalogRecs = splitTle(await readFile(path.join(RAW, 'catalog.tle'), 'utf8'));
  const idSet = new Set();
  for (const r of catalogRecs) idSet.add(r.line2.slice(2, 7).trim());
  expectEqual('catalog.tle 唯一编号数', idSet.size, catalogRecs.length, '个');

  // 点云里的编目号必须与原始 TLE 逐行对齐：读数卡直接把它显示给读者，
  // 写错一位，读者拿去 CelesTrak 就查不到东西。名称附表同样逐行对齐。
  let badNorad = 0;
  for (let i = 0; i < catalogMeta.count; i += 1) {
    const got = f32[i * s + idx('noradId')];
    const want = Number.parseInt(catalogRecs[i].line2.slice(2, 7).trim(), 10);
    if (got !== want) badNorad += 1;
  }
  expectEqual('catalog.bin 编目号与 TLE 不一致数', badNorad, 0, '个');

  const nameLines = (await readFile(path.join(PUB, 'catalog-names.txt'), 'utf8')).split(/\r?\n/);
  if (nameLines[nameLines.length - 1] === '') nameLines.pop();
  expectEqual('catalog-names.txt 行数', nameLines.length, catalogMeta.count, '行');
  // 逐行核对名称：原点文件里名称在 line1 的上一行，splitTle 没保留它，
  // 因此这里重新按同样规则切一遍原文。
  let badName = 0;
  const rawLines = (await readFile(path.join(RAW, 'catalog.tle'), 'utf8')).split(/\r?\n/);
  let nameCursor = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    if (rawLines[i].startsWith('1 ') && rawLines[i + 1]?.startsWith('2 ')) {
      const prev = rawLines[i - 1];
      const want = prev && !prev.startsWith('1 ') && !prev.startsWith('2 ') ? prev.trim() : '';
      if ((nameLines[nameCursor] ?? '') !== want) badName += 1;
      nameCursor += 1;
      i += 1;
    }
  }
  expectEqual('名称附表与 TLE 不一致行', badName, 0, '行');

  let overlap = 0;
  for (const g of groups) {
    const recs = g.records;
    for (const r of recs) if (idSet.has(r.line2.slice(2, 7).trim())) overlap += 1;
  }
  expectEqual('碎片与编目重叠数', overlap, 0, '个');

  // ---------- 7. 海岸线数据可用 ----------
  console.log('\n[7] 地理参照 public/data/coastlines.json');
  const coast = JSON.parse(await readFile(path.join(PUB, 'coastlines.json'), 'utf8'));
  expectTrue('折线段数 > 0', coast.lines.length > 0, `${coast.lines.length} 段`);
  let badCoord = 0;
  let pts = 0;
  for (const line of coast.lines) {
    for (const [lon, lat] of line) {
      pts += 1;
      if (!(lon >= -180 && lon <= 180) || !(lat >= -90 && lat <= 90)) badCoord += 1;
    }
  }
  expectEqual('坐标越界点数', badCoord, 0, '个');
  console.log(`        坐标点总数 ${pts.toLocaleString()}`);

  // 岛屿覆盖：只画国界时，整岛同属一国的海岸线会被整体丢掉，
  // 表现为菲律宾、日本、英国一带球面空白。这里按经纬框抽查，
  // 每个框内都必须有海岸线点。
  const islandBoxes = [
    { name: '菲律宾', lon: [116, 127], lat: [4, 21] },
    { name: '日本', lon: [129, 146], lat: [30, 46] },
    { name: '英国', lon: [-11, 2], lat: [49, 61] },
    { name: '新西兰', lon: [166, 179], lat: [-48, -34] },
    { name: '印尼', lon: [95, 141], lat: [-11, 6] },
  ];
  const islandHits = islandBoxes.map((b) => {
    let n = 0;
    for (const line of coast.lines) {
      for (const [lon, lat] of line) {
        if (lon >= b.lon[0] && lon <= b.lon[1] && lat >= b.lat[0] && lat <= b.lat[1]) n += 1;
      }
    }
    return `${b.name} ${n}`;
  });
  const uncovered = islandBoxes.filter((_, i) => Number(islandHits[i].split(' ').pop()) === 0);
  expectEqual('主要岛屿海岸线均有覆盖', uncovered.length, 0, islandHits.join(' / '));

  // ---------- 8. 历史序列 public/data/history.json ----------
  //
  // 第二、五章的数字全部来自这个文件。这里从 SATCAT 原始 CSV 重算一遍，
  // 逐项与文件中的值对比，包括三个口径的碎片家族统计与各高度层的清除比例，
  // 因为页面正是靠这几组数字论证的。
  console.log('\n[8] 历史序列 public/data/history.json');
  const hist = JSON.parse(await readFile(path.join(PUB, 'history.json'), 'utf8'));

  // 逐年重建：发射年 ≤ Y 且（未再入 或 再入年 > Y）
  const histRecs = [];
  for (let i = 1; i < satLines.length; i += 1) {
    const c = splitCsvLine(satLines[i]);
    const ly = Number((c[hi.LAUNCH_DATE] ?? '').trim().slice(0, 4));
    if (!Number.isFinite(ly) || ly < 1900) continue;
    const dd = (c[hi.DECAY_DATE] ?? '').trim();
    histRecs.push({
      ly,
      dy: dd.length >= 4 ? Number(dd.slice(0, 4)) : null,
      type: (c[hi.OBJECT_TYPE] ?? '').trim(),
      name: (c[hi.OBJECT_NAME] ?? '').trim(),
      perigee: Number.parseFloat(c[hi.PERIGEE]),
    });
  }

  const lastYear = hist.lastYear;
  expectEqual('历史序列末年与点云历元一致', lastYear, new Date(catalogMeta.epoch).getUTCFullYear(), '年');
  const yearTotal = (y) =>
    histRecs.filter((r) => r.ly <= y && (r.dy === null || r.dy > y)).length;
  const yearDebris = (y) =>
    histRecs.filter((r) => r.ly <= y && (r.dy === null || r.dy > y) && r.type === 'DEB').length;

  const lastSeries = hist.series.find((s) => s.year === lastYear);
  expectEqual('末年序列在轨数 = SATCAT 重建值', lastSeries.inOrbit, yearTotal(lastYear), '个');
  expectEqual('末年序列碎片数 = SATCAT 重建值', lastSeries.debris, yearDebris(lastYear), '个');
  expectEqual('序列末年 = 文件 lastYear', hist.series[hist.series.length - 1].year, lastYear, '');

  // 逐年增量必须等于相邻两年之差
  let deltaMismatch = 0;
  for (let i = 1; i < hist.series.length; i += 1) {
    if (hist.series[i].delta !== hist.series[i].inOrbit - hist.series[i - 1].inOrbit) {
      deltaMismatch += 1;
    }
  }
  expectEqual('逐年增量与相邻差一致', deltaMismatch, 0, '处不一致');

  // 跃升点判据：增量 > 中位数 × 2.5 且 > 400
  const medianDelta = hist.medianDelta;
  const wantJumps = hist.series.filter((s) => s.delta > medianDelta * 2.5 && s.delta > 400);
  expectEqual('跃升点数量符合判据', hist.jumps.length, wantJumps.length, '个');
  expectTrue(
    '跃升点增量均高于中位数的 2.5 倍',
    hist.jumps.every((j) => j.delta > medianDelta * 2.5),
    `中位数 ${medianDelta}，最小跃升 ${Math.min(...hist.jumps.map((j) => j.delta))}`
  );

  // 三个碎片家族：SATCAT 前缀匹配，total 含已再入，alive 为再入日期为空
  const famPrefix = {
    fengyun1c: 'FENGYUN 1C DEB',
    cosmos2251: 'COSMOS 2251 DEB',
    iridium33: 'IRIDIUM 33 DEB',
  };
  for (const fam of hist.families) {
    const own = histRecs.filter((r) => r.name.startsWith(famPrefix[fam.key]));
    expectEqual(`${fam.key} 编目总数`, fam.total, own.length, '个');
    expectEqual(`${fam.key} 仍在轨`, fam.alive, own.filter((r) => r.dy === null).length, '个');
  }
  const famTotalSum = hist.families.reduce((s, f) => s + f.total, 0);
  const famAliveSum = hist.families.reduce((s, f) => s + f.alive, 0);
  expectEqual('三家族合计 = 文件记录', famTotalSum, hist.debrisSummary.total, '个');
  expectEqual('三家族仍在轨合计 = 文件记录', famAliveSum, hist.debrisSummary.alive, '个');
  expectEqual(
    '已清除 = 总数 − 仍在轨',
    hist.debrisSummary.decayed,
    hist.debrisSummary.total - hist.debrisSummary.alive,
    '个'
  );
  expectEqual(
    '清除比例与计数一致（0.1%）',
    Math.abs(hist.debrisSummary.decayedShare -
      (hist.debrisSummary.decayed / hist.debrisSummary.total) * 100) < 0.05,
    true,
    ''
  );

  // 高度层：风云一号C 全量碎片按近地点分箱，逐层核对在轨/已清除
  const fyRecs = histRecs.filter((r) => r.name.startsWith('FENGYUN 1C DEB') && Number.isFinite(r.perigee));
  let bandMismatch = 0;
  for (const b of hist.bandStats) {
    const hiB = b.hi === null ? Number.POSITIVE_INFINITY : b.hi;
    const own = fyRecs.filter((r) => r.perigee >= b.lo && r.perigee < hiB);
    const alive = own.filter((r) => r.dy === null).length;
    const decayed = own.filter((r) => r.dy !== null).length;
    if (alive !== b.alive || decayed !== b.decayed) bandMismatch += 1;
  }
  expectEqual('高度分箱与 SATCAT 一致', bandMismatch, 0, '箱不一致');
  expectEqual(
    '分箱合计 = 风云一号C 有近地点记录数',
    hist.bandTotal,
    fyRecs.length,
    '个'
  );

  // τ 的可用性判据：清除数不足 8 的层必须报「无法估计」，而不是给一个数字
  let tauMisuse = 0;
  for (const d of hist.bandDecay) {
    if (d.tauYears === null && !d.note) tauMisuse += 1;
    if (d.tauYears !== null && d.decayed < 8) tauMisuse += 1;
  }
  expectEqual('τ 只在清除数足够时给出', tauMisuse, 0, '处');
  const noTauBands = hist.bandDecay.filter((d) => d.tauYears === null);
  expectTrue(
    '高层被标为无法估计（页面结论）',
    noTauBands.every((d) => d.lo >= 800),
    noTauBands.map((d) => d.label).join('、')
  );

  // 外推：无法估计 τ 的层保持不变，其余按 exp(−h/τ) 下降。
  //
  // 注意不能断言「剩余量不低于当前在轨数」，当前在轨的那些对象本身
  // 也在继续衰减，所以外推值理应低于它。要断言的是两条：
  //   τ 为 null 的层必须原封不动（这是「高层几乎不清除」的量化表达）；
  //   τ 有值的层必须等于按 τ 算出的指数衰减值。
  let projMismatch = 0;
  for (const p of hist.projections) {
    for (const b of p.bands) {
      const d = hist.bandDecay.find((x) => x.label === b.label);
      if (!d) { projMismatch += 1; continue; }
      if (d.tauYears === null) {
        if (b.remaining !== d.alive || b.estimated !== false) projMismatch += 1;
        continue;
      }
      const expect = Math.round(d.alive * Math.exp(-p.years / d.tauYears));
      if (Math.abs(expect - b.remaining) > 1) projMismatch += 1;
      if (b.estimated !== true) projMismatch += 1;
    }
  }
  expectEqual('外推值与 τ 一致', projMismatch, 0, '处');
  expectTrue(
    '外推总量随时间单调不增',
    hist.projections.every((p, i) =>
      i === 0 || p.totalRemaining <= hist.projections[i - 1].totalRemaining
    ),
    hist.projections.map((p) => `+${p.years}年 ${p.totalRemaining}`).join(' / ')
  );
  // 第五章的核心读数：即使按各层实测清除速度外推 200 年，绝大多数碎片仍在。
  //
  // 分母必须用 bandDecay 的当前在轨合计，而不是三家族合计：
  // 外推只覆盖风云一号C（按高度分层需要逐点的近地点，只有这一群的
  // SATCAT 记录带完整近地点），因此分子分母必须同源。
  const lastProj = hist.projections[hist.projections.length - 1];
  const bandAlive = hist.bandDecay.reduce((s, d) => s + d.alive, 0);
  expectTrue(
    '+200 年后剩余量仍占当前在轨的六成以上（页面结论）',
    lastProj.totalRemaining > bandAlive * 0.6,
    `${lastProj.totalRemaining} / ${bandAlive}`
  );
  // 高层的分量：200 年后剩下的应该几乎全在 750 公里以上，
  // 否则「低层被清掉、高层留下来」这个结论就不成立。
  const highBands = hist.bandDecay.filter((d) => d.lo >= 750);
  const highRemain = lastProj.bands
    .filter((b) => highBands.some((d) => d.label === b.label))
    .reduce((s, b) => s + b.remaining, 0);
  expectTrue(
    '+200 年后剩余量集中在 750 km 以上（页面结论）',
    highRemain > lastProj.totalRemaining * 0.8,
    `${highRemain} / ${lastProj.totalRemaining}`
  );

  console.log('\n[轨道状态] public/data/velocity.bin');
  const vb = await readFile(path.join(PUB, 'velocity.bin'));
  const records = [...catalogRecs, ...runtimeDebris];
  expectEqual('速度表字节数', vb.byteLength, 12 * records.length);
  expectEqual('编目和事件群合并后编号唯一', new Set(records.map(r => r.line1.slice(2, 7))).size, records.length);
  expectTrue('位置及速度共用历元', catalogMeta.epoch === debrisMeta.epoch);
  const epoch = new Date(catalogMeta.epoch);
  const gmst = satellite.gstime(epoch);
  let badVelocity = 0;
  for (const [i, { line1, line2 }] of records.entries()) {
    const state = satellite.propagate(satellite.twoline2satrec(line1, line2), epoch);
    if (!state?.velocity || 12*(i+1) > vb.byteLength) { badVelocity++; continue; }
    // 只变换惯性速度的基向量。与生成器的手写矩阵分开，调用库的旋转函数复算。
    const v = satellite.eciToEcf(state.velocity, gmst);
    const error = Math.hypot(v.x-vb.readFloatLE(i*12), v.y-vb.readFloatLE(i*12+4), v.z-vb.readFloatLE(i*12+8));
    if (!(error < 1e-6)) badVelocity++;
  }
  expectEqual('逐条 SGP4 复算速度误差超限或无效', badVelocity, 0, '个');

  // ---------- 汇总 ----------
  console.log('\n' + '='.repeat(60));
  if (failures === 0) {
    console.log(`全部核对通过：${checks} 项`);
    console.log('已核对本版数据总量、分类、事件样本、历史与外推以及速度表。');
  } else {
    console.log(`${checks} 项核对中 ${failures} 项不一致，请检查数据生成流程。`);
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('核对脚本自身出错:', e);
  process.exit(1);
});
