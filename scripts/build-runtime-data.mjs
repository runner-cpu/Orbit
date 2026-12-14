#!/usr/bin/env node
/**
 * 生成作品运行时使用的数据包。
 *
 * 设计背景：
 *   第一章需要「此刻在轨目标的真实位置」，共 15,934 个。若运行期用 SGP4 解算，
 *   需要携带 2.4 MB 的 TLE 文本；而这些目标在第一章的时间轴上并不移动，
 *   因此把位置在构建期解算好，写成二进制点云，运行期直接上传 GPU。
 *
 *   事件文件同时收录母体和碎片。仅保留 SATCAT 类型、名称和在轨状态
 *   都符合事件定义的碎片。两层点云按相同顺序另存速度表，供对象卡拟合轨道。
 *
 * 用法：node scripts/build-runtime-data.mjs
 * 产出：public/data/catalog.bin        在轨编目点云（构建期解算，运行期不解算）
 *       public/data/catalog-meta.json
 *       public/data/debris.bin         三个碎片群的点云（含倾角和近、远地点）
 *       public/data/velocity.bin       主点云和事件层的同历元惯性速度
 *       public/data/debris.tle         碎片轨道根数原文（留档与复算用）
 *       public/data/debris-meta.json
 */
import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as satellite from 'satellite.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const RAW = path.join(ROOT, 'data', 'raw');
const OUT = path.join(ROOT, 'public', 'data');

// 数据历元：作品时间轴的锚点。所有快照位置都在此刻解算。
// 2026-10-13 是本次数据获取日，每组根数的原始历元和精度仍有差别。
const EPOCH = new Date('2026-10-13T00:00:00Z');

const DEBRIS_FILES = [
  { file: 'fengyun-1c-debris.tle', key: 'fengyun1c', prefix: 'FENGYUN 1C DEB', label: '风云一号C碎片', event: '2007-01-11' },
  { file: 'cosmos-2251-debris.tle', key: 'cosmos2251', prefix: 'COSMOS 2251 DEB', label: '宇宙2251碎片', event: '2009-02-10' },
  { file: 'iridium-33-debris.tle', key: 'iridium33', prefix: 'IRIDIUM 33 DEB', label: '铱星33碎片', event: '2009-02-10' },
];

/**
 * 对象类别编码。载荷按是否明确标记为正常运行分组。
 * 取值顺序即渲染时的分组顺序。
 */
const CATEGORY = {
  WORKING_PAYLOAD: 0, // 有效载荷，运行状态为正常
  OTHER_PAYLOAD: 1, // 有效载荷，状态非 + 或未记录
  ROCKET_BODY: 2, // 火箭残骸
  DEBRIS: 3, // 碎片
  UNKNOWN: 4, // 未分类
};

const CATEGORY_LABEL = {
  0: '正常运行的载荷',
  1: '其他载荷',
  2: '火箭残骸',
  3: '碎片',
  4: '未分类',
};

/** 解析 TLE 文本为 { name, line1, line2 } 数组。 */
function parseTle(text) {
  const lines = text.split(/\r?\n/).map((s) => s.trimEnd()).filter((s) => s.length > 0);
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    if (lines[i].startsWith('1 ') && lines[i + 1]?.startsWith('2 ')) {
      const prev = lines[i - 1];
      const name = prev && !prev.startsWith('1 ') && !prev.startsWith('2 ') ? prev.trim() : '';
      out.push({ name, line1: lines[i], line2: lines[i + 1] });
      i += 1;
    }
  }
  return out;
}

/** 按 RFC 4180 拆分一行 CSV（OBJECT_NAME 可能含逗号）。 */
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

/** 读取 SATCAT，返回 NORAD 编号 → 状态信息的表。 */
async function loadSatcat() {
  const file = path.join(RAW, 'satcat.csv');
  const lines = (await readFile(file, 'utf8')).split(/\r?\n/).filter((l) => l.length > 0);
  const header = splitCsvLine(lines[0]);
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));

  const map = new Map();
  for (let i = 1; i < lines.length; i += 1) {
    const c = splitCsvLine(lines[i]);
    const id = (c[idx.NORAD_CAT_ID] ?? '').trim();
    if (!id) continue;
    map.set(Number(id), {
      name: c[idx.OBJECT_NAME].trim(),
      decay: c[idx.DECAY_DATE].trim(),
      type: (c[idx.OBJECT_TYPE] ?? '').trim(),
      status: (c[idx.OPS_STATUS_CODE] ?? '').trim(),
      owner: (c[idx.OWNER] ?? '').trim(),
    });
  }
  return map;
}

/** 把 SATCAT 记录映射为类别编码。 */
function categoryOf(satcat) {
  if (!satcat) return CATEGORY.UNKNOWN;
  switch (satcat.type) {
    case 'PAY':
      return satcat.status === '+' ? CATEGORY.WORKING_PAYLOAD : CATEGORY.OTHER_PAYLOAD;
    case 'R/B':
      return CATEGORY.ROCKET_BODY;
    case 'DEB':
      return CATEGORY.DEBRIS;
    default:
      return CATEGORY.UNKNOWN;
  }
}

/**
 * 从 TLE 第一行取国际编号，推出发射年份。
 * 第一行第 10-17 字符为国际编号，格式如 "98067A" → 1998 年。
 */
function launchYear(line1) {
  const desig = line1.slice(9, 17).trim();
  const m = desig.match(/^(\d{2})(\d{3})/);
  if (!m) return null;
  const yy = parseInt(m[1], 10);
  return yy >= 57 ? 1900 + yy : 2000 + yy;
}

/**
 * 从 TLE 第二行取轨道要素。
 * 近地点高度是决定碎片大气寿命的关键量，因此单独保留。
 */
function elements(line2) {
  const R_EARTH = 6378.137;
  const MU = 398600.4418;
  const ecc = parseFloat(`0.${line2.slice(26, 33).trim()}`);
  const incl = parseFloat(line2.slice(8, 16));
  const nRevPerDay = parseFloat(line2.slice(52, 63));
  const n = (nRevPerDay * 2 * Math.PI) / 86400;
  const a = Math.cbrt(MU / (n * n));
  return {
    ecc,
    incl,
    perigee: a * (1 - ecc) - R_EARTH,
    apogee: a * (1 + ecc) - R_EARTH,
  };
}

/** 轨道类型编码：供着色与统计使用。 */
function orbitClass(perigee, apogee) {
  if (perigee < 2000) return 0; // LEO
  if (apogee - perigee < 200 && perigee > 30000) return 1; // GEO
  if (perigee > 30000) return 2; // HEO
  if (perigee >= 2000 && perigee < 30000) return 3; // MEO
  return 4;
}

const ORBIT_CLASS_LABEL = ['LEO', 'GEO', 'HEO', 'MEO', 'OTHER'];

function median(sorted) {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

async function main() {
  await mkdir(OUT, { recursive: true });
  const satcat = await loadSatcat();

  // ---------- 第一章：在轨编目点云 ----------
  const catalog = parseTle(await readFile(path.join(RAW, 'catalog.tle'), 'utf8'));

  // 地心惯性系 → 地固系的旋转角（格林尼治恒星时）。
  //
  // 为什么必须转换：SGP4 输出的是惯性系坐标，而地球在自转。若直接把惯性系
  // 坐标画在会自转的地球上，卫星相对地面会持续漂移，看起来「卫星在动」，
  // 实际是把地球自转重复计了一次。转到地固系后，位置与地理的对应关系
  // 在历元时刻是真实成立的，地球与点云可以作为一个整体旋转。
  const gmst = satellite.gstime(EPOCH);
  const cosG = Math.cos(gmst);
  const sinG = Math.sin(gmst);

  // 每个对象 8 个 float32：地固坐标 xyz + 发射年 + 轨道类别 + 近地点 + 对象类别
  // + NORAD 编号。位置用三维坐标而非经纬度，避免极区收敛与高轨分辨率问题。
  //
  // NORAD 编号为什么放进二进制：读数卡要报「这是编目里的哪一个」。
  // 之前卡片显示的是行号，标签却写着「编号」，读者会当成真实编目号。
  // 编号最大 69998，远小于 float32 能精确表示的 2^24，因此用 float 无损。
  const FIELDS = [
    'ecefX',
    'ecefY',
    'ecefZ',
    'launchYear',
    'orbitClass',
    'perigeeKm',
    'category',
    'noradId',
  ];
  const stride = FIELDS.length;
  const buf = new Float32Array(catalog.length * stride);
  // 名称单独写一个按行对齐的文本文件，并在首次点选时才取。
  // 放进二进制要按 4 字节对齐，24 字符的名称平均只用到 13 字节，浪费一半；
  // 文本文件 gzip 后约 53 KB，且不占首屏关键路径。
  const catalogNames = [];

  let failed = 0;
  let satcatMatched = 0;
  const yearHist = {};
  // 顺序与 catalog.bin + debris.bin 相同。仅将惯性速度旋转到快照的轴向，
  // 不扣除地球自转速度。与位置配对后可重建该时刻的二体密切轨道。
  const velocities = [];
  function saveVelocity(pv) {
    if (!pv?.velocity) return velocities.push(NaN, NaN, NaN);
    const { x, y, z } = pv.velocity;
    velocities.push(x * cosG + y * sinG, -x * sinG + y * cosG, z);
  }

  const classHist = {};
  const catHist = {};

  for (let i = 0; i < catalog.length; i += 1) {
    const { name, line1, line2 } = catalog[i];
    const o = i * stride;
    catalogNames.push(name);

    const rec = satellite.twoline2satrec(line1, line2);
    const pv = satellite.propagate(rec, EPOCH);
    saveVelocity(pv);
    if (pv?.position && Number.isFinite(pv.position.x)) {
      // 绕 Z 轴旋转 -GMST：把惯性系坐标转到随地球自转的地固系
      const { x, y, z } = pv.position;
      buf[o] = x * cosG + y * sinG;
      buf[o + 1] = -x * sinG + y * cosG;
      buf[o + 2] = z;
    } else {
      buf[o] = buf[o + 1] = buf[o + 2] = NaN;
      failed += 1;
    }

    const yr = launchYear(line1) ?? 0;
    buf[o + 3] = yr;
    yearHist[yr] = (yearHist[yr] || 0) + 1;

    const el = elements(line2);
    const cls = orbitClass(el.perigee, el.apogee);
    buf[o + 4] = cls;
    classHist[ORBIT_CLASS_LABEL[cls]] = (classHist[ORBIT_CLASS_LABEL[cls]] || 0) + 1;
    buf[o + 5] = el.perigee;

    const norad = Number(line2.slice(2, 7));
    const sc = satcat.get(norad);
    if (sc) satcatMatched += 1;
    const cat = categoryOf(sc);
    buf[o + 6] = cat;
    catHist[CATEGORY_LABEL[cat]] = (catHist[CATEGORY_LABEL[cat]] || 0) + 1;
    buf[o + 7] = norad;
  }

  await writeFile(path.join(OUT, 'catalog.bin'), Buffer.from(buf.buffer));
  // 名称按行存放，行号与 catalog.bin 的对象顺序一一对应。
  // 用换行而不是逗号分隔：CelesTrak 的对象名里确实有逗号
  // （例如 "OBJECT A, ..."），逗号分隔会拆错列；名称本身不含换行。
  await writeFile(path.join(OUT, 'catalog-names.txt'), catalogNames.join('\n') + '\n', 'utf8');
  await writeFile(
    path.join(OUT, 'catalog-meta.json'),
    JSON.stringify(
      {
        epoch: EPOCH.toISOString(),
        source: 'CelesTrak',
        count: catalog.length,
        failed,
        stride,
        fields: FIELDS,
        orbitClassLabels: ORBIT_CLASS_LABEL,
        categoryLabels: CATEGORY_LABEL,
        orbitClasses: classHist,
        categories: catHist,
        yearHistogram: yearHist,
        units: { position: 'km', perigee: 'km' },
      },
      null,
      2
    ),
    'utf8'
  );

  // ---------- 第三、四章：碎片轨道根数 ----------
  //
  // 这里同时产出两种形态，因为两章要的东西不同：
  //   debris.tle  根数原文，留档与复算用，也是「数据可核验」的直接凭据
  //   debris.bin  逐点地固坐标 + 近地点 + 倾角 + 所属群，运行时直接上传 GPU
  //
  // 碎片本身在章节时间轴上不移动（时间轴只驱动「显示多少、怎么着色」），
  // 因此位置同样在构建期解算。这样运行期不需要携带 TLE 解析与 SGP4 调用，
  // 首屏也少一次 400 KB 的网络等待。
  const GROUP_KEY = ['fengyun1c', 'cosmos2251', 'iridium33'];
  const DEBRIS_FIELDS = [
    'ecefX',
    'ecefY',
    'ecefZ',
    'perigeeKm',
    'apogeeKm',
    'inclDeg',
    'groupId',
    'noradId',
  ];
  const debrisStride = DEBRIS_FIELDS.length;

  const debrisLines = [];
  const debrisMeta = [];
  const perGroupRecords = [];

  for (let gi = 0; gi < DEBRIS_FILES.length; gi += 1) {
    const d = DEBRIS_FILES[gi];
    const objs = parseTle(await readFile(path.join(RAW, d.file), 'utf8'));
    const recs = [];
    for (const o of objs) {
      const row = satcat.get(Number(o.line2.slice(2, 7)));
      if (!row) throw new Error(`SATCAT 中未找到 ${o.line2.slice(2, 7)}，无法核实碎片身份`);
      if (row.type !== 'DEB' || row.decay || !row.name.startsWith(d.prefix)) continue;
      debrisLines.push(o.line1, o.line2);
      recs.push(o);
    }
    if (!recs.length) throw new Error(`${d.label} 没有匹配的在轨碎片`);
    perGroupRecords.push(recs);

    const perigees = recs.map((o) => elements(o.line2).perigee);
    const incls = recs.map((o) => elements(o.line2).incl);
    perigees.sort((a, b) => a - b);
    incls.sort((a, b) => a - b);

    // 倾角范围写进元信息：第四章要论证的正是「两个群的轨道面朝向不同」，
    // 这个差值必须在页面上能被引到具体数字，而不是靠观众目测。
    debrisMeta.push({
      key: d.key,
      label: d.label,
      event: d.event,
      color: d.key === 'fengyun1c' ? '#ff7a45' : d.key === 'cosmos2251' ? '#4fc3f7' : '#ffd54f',
      count: recs.length,
      perigeeMinKm: +perigees[0].toFixed(1),
      perigeeMedianKm: +median(perigees).toFixed(1),
      perigeeMaxKm: +perigees[perigees.length - 1].toFixed(1),
      above800km: perigees.filter((x) => x >= 800).length,
      inclMinDeg: +incls[0].toFixed(1),
      inclMedianDeg: +median(incls).toFixed(1),
      inclMaxDeg: +incls[incls.length - 1].toFixed(1),
    });
  }

  const debrisBuf = new Float32Array(
    perGroupRecords.reduce((s, r) => s + r.length, 0) * debrisStride
  );
  {
    let k = 0;
    for (let gi = 0; gi < perGroupRecords.length; gi += 1) {
      for (const o of perGroupRecords[gi]) {
        const oi = k * debrisStride;
        const rec = satellite.twoline2satrec(o.line1, o.line2);
        const pv = satellite.propagate(rec, EPOCH);
        saveVelocity(pv);
        if (pv?.position && Number.isFinite(pv.position.x)) {
          const { x, y, z } = pv.position;
          debrisBuf[oi] = x * cosG + y * sinG;
          debrisBuf[oi + 1] = -x * sinG + y * cosG;
          debrisBuf[oi + 2] = z;
        } else {
          debrisBuf[oi] = debrisBuf[oi + 1] = debrisBuf[oi + 2] = NaN;
        }
        const el = elements(o.line2);
        debrisBuf[oi + 3] = el.perigee;
        debrisBuf[oi + 4] = el.apogee;
        debrisBuf[oi + 5] = el.incl;
        debrisBuf[oi + 6] = gi;
        debrisBuf[oi + 7] = Number.parseInt(o.line2.slice(2, 7).trim(), 10);
        k += 1;
      }
    }
  }

  await writeFile(path.join(OUT, 'velocity.bin'), Buffer.from(new Float32Array(velocities).buffer));
  await writeFile(path.join(OUT, 'debris.bin'), Buffer.from(debrisBuf.buffer));
  await writeFile(path.join(OUT, 'debris.tle'), debrisLines.join('\n') + '\n', 'utf8');
  await writeFile(
    path.join(OUT, 'debris-meta.json'),
    JSON.stringify(
      {
        epoch: EPOCH.toISOString(),
        source: 'CelesTrak',
        total: debrisBuf.length / debrisStride,
        stride: debrisStride,
        fields: DEBRIS_FIELDS,
        groupKeys: GROUP_KEY,
        groups: debrisMeta,
        units: { position: 'km', perigee: 'km', apogee: 'km', inclination: 'deg' },
      },
      null,
      2
    ),
    'utf8'
  );

  // ---------- 报告 ----------
  const catalogBin = (await stat(path.join(OUT, 'catalog.bin'))).size;
  const catalogNamesBytes = (await stat(path.join(OUT, 'catalog-names.txt'))).size;
  const debrisBin = (await stat(path.join(OUT, 'debris.bin'))).size;
  const debrisTle = (await stat(path.join(OUT, 'debris.tle'))).size;
  const gz = async (p) => gzipSync(await readFile(p), { level: 9 }).length;

  console.log('=== 第一章：在轨编目点云 ===');
  console.log(`  对象数        ${catalog.length.toLocaleString()}`);
  console.log(`  解算失败      ${failed}`);
  console.log(`  状态匹配      ${satcatMatched.toLocaleString()} / ${catalog.length.toLocaleString()}`);
  console.log(`  二进制体积    ${(catalogBin / 1024).toFixed(1)} KB (未压缩)`);
  console.log(
    `  名称附表      ${(catalogNamesBytes / 1024).toFixed(1)} KB (未压缩，首次点选才取)`
  );
  console.log('  轨道类型      ' + Object.entries(classHist).map(([k, v]) => `${k} ${v}`).join(' / '));
  console.log('  对象类别      ' + Object.entries(catHist).map(([k, v]) => `${k} ${v}`).join(' / '));
  const years = Object.keys(yearHist).map(Number).filter((y) => y > 0).sort();
  console.log(`  发射年份范围  ${years[0]} - ${years[years.length - 1]}`);

  console.log('\n=== 第三、四章：碎片 ===');
  for (const g of debrisMeta) {
    console.log(
      `  ${g.label.padEnd(14)} ${String(g.count).padStart(5)} 个 | 近地点中位 ${g.perigeeMedianKm} km | ` +
        `倾角 ${g.inclMinDeg}-${g.inclMaxDeg}° | ≥800km ${g.above800km}`
    );
  }
  console.log(`  点云体积      ${(debrisBin / 1024).toFixed(1)} KB (未压缩)`);
  console.log(`  TLE 留档      ${(debrisTle / 1024).toFixed(1)} KB (未压缩)`);

  console.log('\n=== 运行时数据总量 ===');
  const gzTotal =
    (await gz(path.join(OUT, 'catalog.bin'))) + (await gz(path.join(OUT, 'debris.bin')));
  const gzNames = await gz(path.join(OUT, 'catalog-names.txt'));
  console.log(`  未压缩        ${((catalogBin + debrisBin) / 1024).toFixed(0)} KB`);
  console.log(`  gzip 后       ${(gzTotal / 1024).toFixed(0)} KB`);
  console.log(`  名称附表 gzip ${(gzNames / 1024).toFixed(0)} KB (按需) `);
  console.log('\n已写入 public/data/');
}

main().catch((e) => {
  console.error('失败:', e);
  process.exit(1);
});
