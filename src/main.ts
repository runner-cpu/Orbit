import { remainingAt } from './core/decay';
/**
 * 《轨道之上》应用入口。
 *
 * 装配顺序：
 *   1. 建三维场景（地球、编目点云、碎片点云、相机）
 *   2. 载入离线数据（编目、碎片、历史序列）
 *   3. 用数据生成文案 DOM（文案里的数字全部来自数据，不写死）
 *   4. 订阅滚动叙事，把步骤状态转成场景参数
 *   5. 起渲染循环，并驱动仪表读数
 *
 * 章节接入方式：每章一个 content/chapterN.ts（文案）+ 共用 chapters/scenes.ts
 * （镜头与图层状态表）。主循环与引擎层不认识任何具体章节，
 * 新增章节只需往场景表里加键、往步骤表里加项。
 */
import * as THREE from 'three';
import './style.css';
import './observatory.css';

import { createGlobe, SCENE_EARTH_RADIUS } from './core/globe';
import { PointLayer } from './core/pointCloud';
import { createCameraRig } from './core/camera';
import { createScrollStory, type StoryStep } from './core/scrollStory';
import { loadSceneData, loadDebrisData, loadHistoryData } from './core/data';
import { cameraDistanceKm, int, isoDate, scaled } from './core/format';
import { createInstrumentHost, type Instrument, type InstrumentId } from './core/instrument';
import { createInspector, parseObjectAnchor } from './core/inspector';
import { message, mountControls, setIcon } from './core/controls';
import { mountRailControls } from './core/railControl';
import { createStarfield } from './core/starfield';
import { createAnnotationLayer } from './core/annotations';
import { createOverlayLayer } from './core/overlays';
import { createLegend, type LegendPayload } from './core/legend';
import { createTour, type TourStep } from './core/tour';
import { createExplore, OPEN_HEIGHT, type ExploreFilters } from './core/explore';

import { buildFigures, type DebrisGroupFigures } from './content/figures';
import { CHAPTER_ONE_STEPS, type StepCopy } from './content/chapter1';
import { CHAPTER_TWO_STEPS } from './content/chapter2';
import { CHAPTER_THREE_STEPS } from './content/chapter3';
import { CHAPTER_FOUR_STEPS } from './content/chapter4';
import { CHAPTER_FIVE_STEPS } from './content/chapter5';
import { renderMethods, methodSpecs } from './content/methods';
import { createChapterScenes, DEBRIS_PALETTE, PALETTE } from './chapters/scenes';
import { buildAnnotations } from './chapters/annotations';
import { createAltitudeInstrument } from './chapters/instruments/altitude';
import { createCompositionInstrument } from './chapters/instruments/composition';
import { createYearInstrument } from './chapters/instruments/year';
import { createPerigeeInstrument } from './chapters/instruments/perigee';
import { createFamilyInstrument } from './chapters/instruments/family';
import { createPlaneInstrument } from './chapters/instruments/plane';
import { createDecayInstrument } from './chapters/instruments/decay';

/** 全部章节的步骤，按叙事顺序拼接。刻度条与滚动区间都从这里来。 */
const ALL_STEPS: StepCopy[] = [
  ...CHAPTER_ONE_STEPS,
  ...CHAPTER_TWO_STEPS,
  ...CHAPTER_THREE_STEPS,
  ...CHAPTER_FOUR_STEPS,
  ...CHAPTER_FIVE_STEPS,
];

/**
 * 时间对照的参照年份。
 *
 * 不取更早的 1980：catalog.bin 里 1980 年及以前发射、今天仍有公开根数的
 * 对象只剩 13 个，左半边会几乎全空，读者会以为是渲染出错。2015 年这一批
 * 有 813 个，与今天的 15,934 个相比是二十倍差距，密度差在画面上真实可见。
 */
const COMPARE_PAST_YEAR = 2015;
const CHAPTER_STARTS = [0];
for (const chapter of [CHAPTER_ONE_STEPS, CHAPTER_TWO_STEPS, CHAPTER_THREE_STEPS, CHAPTER_FOUR_STEPS]) {
  CHAPTER_STARTS.push(CHAPTER_STARTS[CHAPTER_STARTS.length - 1] + chapter.length);
}

/**
 * 讲解模式的八个关键画面。
 *
 * 为什么不把 20 步全部放进来：答辩只有几分钟，这条路线要保证每一格
 * 都承担一句可被记住的论证，而不是把过渡页也念一遍。八步分别对应
 * 「有多大 / 有多少画不出来 / 怎么长出来的 / 一次解体 / 一次相撞 /
 * 高处不衰减 / 两百年后」。
 *
 * 字幕里的数字全部省略，改成定性表述：数字在页面正文与读数里都有，
 * 写死在这里会随数据更新而过时。
 */
const TOUR_STEPS: TourStep[] = [
  { id: 'intro', title: '开场：头顶上的一层', note: '先看全景。每一颗光点都是编目里有记录的一个物体。' },
  { id: 'how-many', title: '有多少', note: '编目在轨三万五千余个，主点云收录其中约四成半。' },
  { id: 'not-located', title: '主点云覆盖了多少', note: '主点云只呈现本次收集到的轨道根数，未覆盖全部在轨编目。' },
  { id: 'growth-steps', title: '看历年净增的变化', note: '比较几个净增较大的年份。碎片归在母体发射年。' },
  { id: 'fy-arrive', title: '一次主动解体', note: '风云一号C：一次试验留下了一条长期不散的碎片壳层。' },
  { id: 'impact-arrive', title: '一次意外相撞', note: '宇宙 2251 与铱星 33：两个轨道面交叉，后果落在同一条高度带。' },
  { id: 'decay-bands', title: '不同高度的再入记录', note: '风云一号 C 的低近地点记录中，已再入比例更高。' },
  { id: 'decay-projection', title: '把曲线延伸两百年', note: '按风云一号 C 分层外推，高层无法拟合时暂按数量不变处理。' },
];

/** 载入遮罩上的进度文字 */
function setBootStatus(text: string): void {
  const el = document.getElementById('boot-status');
  if (el) el.textContent = text;
}

function failBoot(err: unknown): void {
  const veil = document.getElementById('boot-veil');
  const message = err instanceof Error ? err.message : String(err);
  if (!veil) return;
  veil.classList.remove('is-gone');
  const graphics = /webgl|graphics context/i.test(message);
  veil.setAttribute('role', 'alert');
  veil.innerHTML = `<div class="boot-error"><h3>${graphics ? '无法启动三维场景' : '页面载入失败'}</h3>
    <p>${graphics
      ? '三维视图需要 WebGL 2。请启用浏览器硬件加速并重启浏览器，或在支持 WebGL 2 的设备上打开链接。'
      : import.meta.env.MODE === 'portable' ? '请重新打开完整的 Orbit.html 文件，或使用随包的站点版。'
        : '请检查本地静态服务器是否可以读取 data/ 目录，并通过 HTTP 地址打开作品。'}</p><pre></pre></div>`;
  veil.querySelector('pre')!.textContent = message;
}

/** 把步骤 DOM 插到 main 中，尾页固定在最后 */
function mountSteps(steps: { id: string; html: string }[]): HTMLElement[] {
  const main = document.getElementById('story');
  if (!main) throw new Error('缺少 #story 容器');
  const created: HTMLElement[] = [];
  for (const s of steps) {
    const section = document.createElement('section');
    section.className = s.id === 'intro' ? 'step intro' : 'step';
    section.id = `step-${s.id}`;
    section.dataset.step = s.id;
    const rail = document.createElement('div');
    rail.className = 'rail';
    rail.innerHTML = s.html;
    section.appendChild(rail);
    main.appendChild(section);
    created.push(section);
  }
  return created;
}

/** 底部章节刻度。步骤变多之后按章节分组，避免刻度挤成一条线。 */
function mountStageTicks(
  steps: { id: string; nav: string }[],
  onJump: (id: string) => void
): Map<string, HTMLButtonElement> {
  const host = document.getElementById('stage-ticks');
  if (!host) throw new Error('缺少 #stage-ticks 容器');
  const map = new Map<string, HTMLButtonElement>();
  for (const s of steps) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'stage-tick';
    b.dataset.state = 'idle';
    b.textContent = s.nav;
    b.addEventListener('click', () => onJump(s.id));
    host.appendChild(b);
    map.set(s.id, b);
  }
  return map;
}

async function main(): Promise<void> {
  setBootStatus('正在准备渲染环境');

  const canvas = document.getElementById('scene');
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error('缺少 #scene 画布');

  // ---------- 三维场景 ----------
  const scene = new THREE.Scene();
  // 深空底色：接近纯黑但略偏冷。纯黑会让地球轮廓消失，偏一点的冷色能把球体边缘衬出来。
  scene.background = new THREE.Color(0x04070d);

  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
    // 加 ?qa=1 时保留绘制缓冲，使画面可被截图与像素校验。
    // 默认关闭：保留缓冲会带来额外拷贝开销，正常浏览与答辩演示不需要。
    preserveDrawingBuffer: new URLSearchParams(window.location.search).has('qa'),
  });
  const dprCap = window.devicePixelRatio > 1.5 ? 1.6 : window.devicePixelRatio || 1;
  renderer.setPixelRatio(Math.min(2, dprCap));
  renderer.setSize(window.innerWidth, window.innerHeight);

  document.addEventListener('orbit:map-error', e => {
    const key = (e as CustomEvent<string>).detail;
    const relief = document.querySelector<HTMLInputElement>('#layers [name=relief]')!;
    const clouds = document.querySelector<HTMLInputElement>('#layers [name=clouds]')!;
    if (key === 'surface') {
      relief.checked = false;
      relief.disabled = true;
    }
    if (key === 'surface' || key === 'cloud') {
      clouds.checked = false;
      clouds.disabled = true;
      clouds.dataset.unavailable = 'true';
    }
    message('部分地球影像加载失败，轨道编目仍可使用。');
  });
  const globe = createGlobe(scene);
  const rig = createCameraRig(canvas, window.innerWidth / window.innerHeight);
  const starfield = createStarfield(scene);

  // ---------- 数据 ----------
  setBootStatus('正在载入轨道编目');
  const [data, debris, history] = await Promise.all([
    loadSceneData(),
    loadDebrisData(),
    loadHistoryData(),
  ]);

  if (data.catalogMeta.epoch !== debris.meta.epoch) {
    throw new Error('主点云与事件碎片的历元不同，请使用同一版本的完整数据包。');
  }

  setBootStatus('正在解析海岸线');
  // 海岸线只影响地理参照，缺失不应阻断作品，因此单独 catch；
  // 它同样计入运行时数据量，所以把字节数留下来。
  let coastlineBytes = 0;
  const coastlineReady = globe
    .loadCoastlines('data/coastlines.json')
    .then((bytes) => {
      coastlineBytes = bytes;
    })
    .catch((err) => {
      console.warn('海岸线加载失败，地理参照层将保持空白：', err);
    });

  setBootStatus('正在铺开点云');

  // ---------- 编目点云 ----------
  const { catalog, catalogMeta, offset } = data;
  const stride = catalogMeta.stride;
  const count = catalogMeta.count;

  // 类别数组直接从数据包取出，着色在着色器里完成
  const categories = new Float32Array(count);
  const sizes = new Float32Array(count);
  const positions = new Float32Array(count * 3);
  const launchYears = new Float32Array(count);
  // 近地点高度。第一章的高度剖面尺按它筛选：
  // 仪器只发「只看 400-600 这一层」，落到着色器上是一次区间比较，
  // 因此这一列必须真的存在，否则筛选条件与 0 比较会把整层点全部藏起来。
  const catalogMetrics = new Float32Array(count);
  // 轨道类型码（0=LEO,1=GEO,2=HEO,3=MEO,4=OTHER）。自由探索按轨道类型筛选用它。
  const orbitClasses = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    const o = i * stride;
    categories[i] = catalog[o + offset.category];
    positions[i * 3] = catalog[o + offset.x];
    positions[i * 3 + 1] = catalog[o + offset.y];
    positions[i * 3 + 2] = catalog[o + offset.z];
    catalogMetrics[i] = catalog[o + offset.perigeeKm];
    orbitClasses[i] = catalog[o + offset.orbitClass];
    // 年份用于第二章的「按时间逐步出现」。没有年份的对象给一个极大的
    // 负数，任何时间切片都会把它们包含进来，它们确实无法定年，
    // 但也不该被静默丢弃。
    const y = catalog[o + offset.launchYear];
    launchYears[i] = y > 0 ? y : -1e6;
    // 尺寸按对象类别微调：碎片与残骸略小，载荷略大，
    // 让「哪一类是主体」在密度高的区域也能分辨
    const cat = catalog[o + offset.category];
    sizes[i] = cat === 3 ? 0.82 : cat === 2 ? 0.9 : 1;
  }

  const layer = new PointLayer({
    count,
    categories,
    sizes,
    launchYears,
    metrics: catalogMetrics,
    orbits: orbitClasses,
    // 点保持小而离散：16,000 个点若各自画大，叠加后会糊成一团。
    // 目标观感是「能数得清的光点」，而不是一片发光的云。
    baseSizePx: 1.35,
    maxSizePx: 4.5,
    referenceDistance: SCENE_EARTH_RADIUS * 4.2,
    opacity: 0.7,
  });
  layer.updateFromEcef(positions);
  scene.add(layer.points);

  // ---------- 2015 年参照层 ----------
  //
  // 时间对照模式要同时画出「2015 年及以前发射、今天仍可定位」与「现在」两批点。
  // 从同一份位置与属性建立参照层，默认参照年为 COMPARE_PAST_YEAR：
  // 两半画面因此是同一个机位、同一批对象，唯一的变量是时间。
  // 只在分屏左半参与绘制与拾取。
  const pastLayer = new PointLayer({
    count,
    categories,
    sizes,
    launchYears,
    metrics: catalogMetrics,
    orbits: orbitClasses,
    baseSizePx: 1.5,
    maxSizePx: 4.8,
    referenceDistance: SCENE_EARTH_RADIUS * 4.2,
    opacity: 0.85,
  });
  pastLayer.updateFromEcef(positions);
  pastLayer.setYearMax(COMPARE_PAST_YEAR);
  pastLayer.setGhost(false);
  pastLayer.points.visible = false;
  scene.add(pastLayer.points);

  // ---------- 碎片点云 ----------
  //
  // 与编目点云分开成两个图层，而不是合并成一个：
  //   着色规则不同（编目按对象类别，碎片按所属碎片群）
  //   筛选维度不同（编目按发射年，碎片按群与寿命）
  //   章节切换时需要独立显隐，合并后每次都要重传两万条属性。
  // 两个图层共享同一套着色器，开销只是多一次 draw call。
  const dCount = debris.meta.total;
  const dCategories = new Float32Array(dCount);
  const dPositions = new Float32Array(dCount * 3);
  const dMetrics = new Float32Array(dCount); // 近地点，第三、四章按它筛选
  const dIncl = new Float32Array(dCount); // 倾角，自由探索按它筛选
  const dSizes = new Float32Array(dCount);
  const dLifetimes = new Float32Array(dCount);

  // 第五章的时间外推：给每个碎片分配一个归一化寿命。
  //
  // 做法：按近地点落到 history.json 里的高度层，取该层拟合出的时间常数 τ，
  // 然后对每一个碎片抽一个指数分布下的示意寿命 t = -τ·ln(u)（u 为确定性哈希）。
  // 点云只示意衰减趋势。外推读数用编目样本逐层计算，不直接统计亮点。
  //
  // τ 为 null 的层（800 公里以上）给一个大于时间轴跨度的常数，
  // 对应无法拟合时暂保持数量不变的假设。
  const MAX_HORIZON = 200;
  const bandTau = history.bandDecay
    .map((b) => ({
      lo: b.lo,
      hi: b.hi ?? Number.POSITIVE_INFINITY,
      tau: b.tauYears,
    }))
    .sort((a, b) => a.lo - b.lo);

  /** 确定性哈希：同一个索引永远得到同一个 [0,1) 值，保证画面可复现。 */
  function hash01(i: number): number {
    let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
    x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
    x ^= x >>> 16;
    return (x >>> 0) / 4294967296;
  }

  function lifetimeOf(perigee: number, index: number): number {
    const band = bandTau.find((b) => perigee >= b.lo && perigee < b.hi);
    const tau = band?.tau ?? null;
    if (tau === null || tau === undefined) {
      // 观测期内没有可测清除：给 1.5 倍时间轴跨度，200 年推不完。
      return 1.5;
    }
    const u = Math.max(1e-6, hash01(index));
    const years = -tau * Math.log(u);
    return Math.min(1.5, years / MAX_HORIZON);
  }

  for (let i = 0; i < dCount; i += 1) {
    const o = i * debris.meta.stride;
    dPositions[i * 3] = debris.points[o + debris.offset.x];
    dPositions[i * 3 + 1] = debris.points[o + debris.offset.y];
    dPositions[i * 3 + 2] = debris.points[o + debris.offset.z];
    dCategories[i] = debris.points[o + debris.offset.groupId];
    const pg = debris.points[o + debris.offset.perigeeKm];
    dMetrics[i] = pg;
    dIncl[i] = debris.points[o + debris.offset.inclDeg];
    dSizes[i] = 1.15;
    dLifetimes[i] = Number.isFinite(pg) ? lifetimeOf(pg, i) : 1.5;
  }

  const debrisLayer = new PointLayer({
    count: dCount,
    categories: dCategories,
    sizes: dSizes,
    metrics: dMetrics,
    metrics2: dIncl,
    // 群号单走一条筛选通道。它与近地点那条互不覆盖：
    // 群由场景表定（第三章只留风云一号C，第四章留两个撞击群），
    // 层由用户在直方图上点，两者要能同时成立。
    groups: dCategories,
    lifetimes: dLifetimes,
    // 三个碎片群各自的颜色。第三到五章要看的是碎片内部的差异，
    // 统一用橙色不够用。
    palette: [DEBRIS_PALETTE.fengyun1c, DEBRIS_PALETTE.cosmos2251, DEBRIS_PALETTE.iridium33],
    baseSizePx: 1.9,
    maxSizePx: 5.5,
    referenceDistance: SCENE_EARTH_RADIUS * 3.2,
    opacity: 1,
  });
  debrisLayer.updateFromEcef(dPositions);
  debrisLayer.setCategoryMix(1);
  debrisLayer.points.visible = false;
  scene.add(debrisLayer.points);

  // ---------- 文案与统计 ----------
  const debrisFigures: DebrisGroupFigures[] = debris.meta.groups.map((g) => ({
    key: g.key,
    label: g.label,
    event: g.event,
    color: g.color,
    count: g.count,
    perigeeMedianKm: g.perigeeMedianKm,
    perigeeMinKm: g.perigeeMinKm,
    perigeeMaxKm: g.perigeeMaxKm,
    above800km: g.above800km,
    inclMinDeg: g.inclMinDeg,
    inclMedianDeg: g.inclMedianDeg,
    inclMaxDeg: g.inclMaxDeg,
  }));

  const figures = buildFigures(data, debrisFigures, debris, history);

  const stepEls = mountSteps(ALL_STEPS.map((s) => ({ id: s.id, html: s.render(figures) })));
  const storySteps: StoryStep[] = ALL_STEPS.map((s, i) => ({
    el: stepEls[i],
    id: s.id,
    pinRatio: s.pinRatio,
  }));

  /**
   * 页面内自检。
   *
   * 与 scripts/verify-data.mjs 的区别：那个脚本从原始 TLE 重新解算，
   * 面向离线复算；这里只核对「已经载入内存的缓冲区」与「页面上显示的读数」
   * 是否一致，用于答辩现场证明画面上的数字确实来自数据文件。
   * 两者不重复：脚本证明数据源可信，这里证明页面没有多算或少算。
   */
  function mountSelfCheck(host: HTMLElement): void {
    const btn = host.querySelector<HTMLButtonElement>('#self-check');
    const list = host.querySelector<HTMLElement>('#self-check-list');
    if (!btn || !list) return;

    btn.addEventListener('click', () => {
      const { catalog, catalogMeta } = data;
      const s = catalogMeta.stride;
      const n = catalogMeta.count;
      const idx = offset;
      const rows: { label: string; ok: boolean; detail: string }[] = [];

      const push = (label: string, ok: boolean, detail: string) => rows.push({ label, ok, detail });

      push(
        '点云缓冲区与元信息一致',
        catalog.length === n * s,
        `${catalog.length.toLocaleString()} = ${n.toLocaleString()} × ${s}`
      );

      let nan = 0;
      let leo = 0;
      let catSum = 0;
      let perigeeSum = 0;
      const idSet = new Set<number>();
      let dup = 0;
      for (let i = 0; i < n; i += 1) {
        const o = i * s;
        if (!Number.isFinite(catalog[o + idx.x])) {
          nan += 1;
          continue;
        }
        const perigee = catalog[o + idx.perigeeKm];
        if (perigee < 2000) leo += 1;
        perigeeSum += Number.isFinite(perigee) ? perigee : 0;
        const id = Math.round(catalog[o + idx.noradId]);
        if (idSet.has(id)) dup += 1;
        else idSet.add(id);
      }
      for (const c of figures.locatedByCategory) catSum += c.count;

      push('解算失败的点', nan === catalogMeta.failed, `${nan} 个`);
      push('近地轨道计数与页面一致', leo === figures.leo.count, `${leo.toLocaleString()} 个`);
      push(
        '类别合计与页面一致',
        catSum === n,
        `${catSum.toLocaleString()} = ${n.toLocaleString()}`
      );
      push('编目号无重复', dup === 0, `${dup} 个重复`);
      push(
        '可定位数一致',
        n === figures.located,
        `${n.toLocaleString()} 个`
      );
      push(
        '编目元信息与页面口径一致',
        catalogMeta.categories['正常运行的载荷'] === figures.locatedWorking,
        `正常运行且可定位 ${figures.locatedWorking.toLocaleString()} 个`
      );

      // 碎片层：总数、群计数、近地点均值量级
      let dSum = 0;
      let dPerigee = 0;
      let dMaxAlt = 0;
      const dN = debris.meta.total;
      const ds = debris.meta.stride;
      for (let i = 0; i < dN; i += 1) {
        const o = i * ds;
        dPerigee += debris.points[o + debris.offset.perigeeKm];
        const r = Math.hypot(
          debris.points[o + debris.offset.x],
          debris.points[o + debris.offset.y],
          debris.points[o + debris.offset.z]
        );
        if (Number.isFinite(r)) dMaxAlt = Math.max(dMaxAlt, r - 6378.137);
      }
      for (const g of figures.debris) dSum += g.count;
      push('碎片总数与页面一致', dSum === dN, `${dSum.toLocaleString()} 个`);
      push(
        '碎片高度在低轨范围',
        dMaxAlt < 3500,
        `最高 ${Math.round(dMaxAlt)} km`
      );
      push(
        '碎片近地点均值合理',
        dPerigee / Math.max(1, dN) > 200 && dPerigee / Math.max(1, dN) < 2000,
        `均值 ${Math.round(dPerigee / Math.max(1, dN))} km`
      );
      push(
        '三个碎片群合计与编目一致',
        figures.debrisTotal === dN,
        `${figures.debrisTotal.toLocaleString()} 个`
      );
      push(
        '历史序列末值与在轨编目总数一致',
        figures.historySeries[figures.historySeries.length - 1]?.inOrbit === figures.cataloguedInOrbit,
        `${figures.historyLastYear} 年 · ${int(figures.cataloguedInOrbit)} 个`
      );

      const fyAlive = figures.familySummary.find(f => f.key === 'fengyun1c')?.alive;
      push('外推起点与风云一号 C 在轨数一致', remainingAt(figures.bandFigures, 0) === fyAlive, `${int(fyAlive ?? 0)} 个`);
      push('各年分层外推和数据包一致', figures.projections.every(p => remainingAt(figures.bandFigures, p.years) === p.totalRemaining), '50 / 100 / 200 年');
      list.replaceChildren();
      for (const r of rows) {
        const li = document.createElement('li');
        li.className = r.ok ? 'is-ok' : 'is-bad';
        const mark = document.createElement('span');
        mark.className = 'self-check-mark mono';
        mark.textContent = r.ok ? '通过' : '不符';
        const label = document.createElement('span');
        label.className = 'self-check-label';
        label.textContent = r.label;
        const detail = document.createElement('span');
        detail.className = 'self-check-detail mono';
        detail.textContent = r.detail;
        li.append(mark, label, detail);
        list.append(li);
      }
      const failed = rows.filter((r) => !r.ok).length;
      btn.textContent = failed === 0 ? `全部通过 · ${rows.length} 项` : `${failed} 项不符`;
      btn.dataset.done = failed === 0 ? 'ok' : 'bad';
    });
  }

  // ---------- 尾页 ----------
  const methodsHost = document.getElementById('methods');
  if (methodsHost) {
    // 运行时数据量按本次实际下载的字节数统计，而不是写死的常量：
    // 编目会更新，写死的体积迟早与实际不符。
    // 海岸线是异步加载且允许失败，这里等它落定再统计，否则会漏算。
    await coastlineReady;
    const dataSizeKb = (data.bytes + debris.bytes + history.bytes + coastlineBytes) / 1024;
    methodsHost.innerHTML = renderMethods(figures, methodSpecs(figures, dataSizeKb));
    if (import.meta.env.MODE === 'portable') {
      const credits = document.querySelector<HTMLTemplateElement>('#orbit-credits');
      if (credits) methodsHost.querySelector('.method-folds')!.append(credits.content);
    }
    mountSelfCheck(methodsHost);
  }

  // ---------- 滚动叙事 ----------
  const story = createScrollStory(storySteps);
  const scenes = createChapterScenes(rig, layer, debrisLayer, globe, history);
  /**
   * 自由探索是否占据画面。
   *
   * 探索期间叙事层不能再把镜头与筛选拉回当前章节，
   * 否则读者每动一次筛选都会被下一帧覆盖。
   */
  let exploreActive = false;
  let inMethods = false;
  let rotating = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  function setSpin(on: boolean) {
    rotating = on;
    rig.pauseSpin(!on);
    exploreRef?.syncSpin(on);
    setIcon(document.getElementById('spin-toggle')!, on ? 'pause' : 'play', on ? '暂停自转' : '开启自转');
  }

  // ---------- 球上标注 ----------
  //
  // 标注与场景表是两条并行的表达：场景表决定「哪些点可见、机位在哪」，
  // 标注决定「读者应该看哪一圈、哪一层」。两者用同一个 scene 键索引，
  // 切步骤时一起换，因此不会出现「镜头已经贴到 800 公里、标签还写着 400」。
  const annoHost = document.getElementById('anno-layer');
  if (!annoHost) throw new Error('缺少 #anno-layer 容器');
  const annotations = createAnnotationLayer(annoHost);
  const overlays = createOverlayLayer(scene);
  const annoByScene = buildAnnotations(figures);

  // ---------- 比例尺 ----------
  //
  // 屏幕上一段固定长度的线，对应多少公里，随视距实时换算。
  // 这样「这条轨道离地面 800 公里」不必靠读者自己乘地球半径。
  const scaleRule = document.getElementById('scale-rule');
  const scaleLabel = document.getElementById('scale-label');
  let lastScaleText = '';

  function updateScaleBar() {
    if (!scaleRule || !scaleLabel) return;
    // 目标：尺子代表一个「整数感」的距离。候选取 100/200/500/1000/2000…
    // 再按当前视距换算成像素，取最接近 64px 的那一档。
    const vFov = (rig.camera.fov * Math.PI) / 180;
    const worldPerPixel =
      (2 * Math.tan(vFov / 2) * rig.distance * SCENE_EARTH_RADIUS) / window.innerHeight;
    const kmPerPixel = worldPerPixel * (6378.137 / SCENE_EARTH_RADIUS);
    const candidates = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
    let best = candidates[0];
    let bestErr = Infinity;
    for (const km of candidates) {
      const px = km / kmPerPixel;
      const err = Math.abs(px - 64);
      if (err < bestErr) {
        bestErr = err;
        best = km;
      }
    }
    const px = Math.max(18, Math.min(160, best / kmPerPixel));
    scaleRule.style.width = `${px.toFixed(1)}px`;
    const text = `${int(best)} km`;
    if (text !== lastScaleText) {
      lastScaleText = text;
      scaleLabel.textContent = text;
    }
  }

  // ---------- 仪器层 ----------
  //
  // 七台仪器首次用到时创建，之后切换只需显隐：切场景时不重建 SVG，
  // 也不会有一次布局抖动。仪器发出的意图统一交给 scenes.applyIntent，
  // 由场景层决定怎么落到点云与镜头上。
  const instrumentLayer = document.getElementById('instrument-layer');
  if (!instrumentLayer) throw new Error('缺少 #instrument-layer 容器');

  const instruments = createInstrumentHost(
    instrumentLayer,
    {
      altitude: createAltitudeInstrument,
      category: createCompositionInstrument,
      year: createYearInstrument,
      perigee: createPerigeeInstrument,
      family: createFamilyInstrument,
      plane: createPlaneInstrument,
      decay: createDecayInstrument,
    } satisfies Record<InstrumentId, () => Instrument>,
    (intent) => {
      if (railLocked || railPreview) rail.reset();
      scenes.applyIntent(intent);
      // 用户操作后立刻把新状态推回仪器，避免下一次 update 前读数还是旧的
      instruments.update(instrumentPayload());
      legend.update(legendPayload());
      announceIntent(intent);
    }
  );

  // ---------- 常驻图例与筛选回显 ----------
  //
  // 与仪器分开成两个入口，因为它们回答的是两个问题：
  // 仪器说「这一步可以怎么操作」，图例说「画面上的颜色是什么、现在筛了什么」。
  // 图例常驻，仪器随场景换。
  const legendHost = document.getElementById('legend-layer');
  if (!legendHost) throw new Error('缺少 #legend-layer 容器');
  const legend = createLegend(legendHost, (intent) => {
    if (railLocked || railPreview) rail.reset();
    instruments.resetUserState();
    scenes.applyIntent(intent);
    instruments.update(instrumentPayload());
    legend.update(legendPayload());
    announceIntent(intent);
  });
  // 图例展开/收起会改变它的高度，标注层需要重算避让矩形
  window.addEventListener('orbit:legend-resize', () => reportBottomInset());

  let tourRef: ReturnType<typeof createTour> | null = null;
  let exploreRef: ReturnType<typeof createExplore> | null = null;

  // ---------- 讲解模式 ----------
  //
  // 八个关键画面，每 7 秒推进一格。字幕只给定性描述，数字留在页面里，
  // 这样数据更新时讲解词不会过期。
  //
  // 落点必须让「当前这一步」恰好占满一整屏。
  //
  // 普通叙事的正文在整屏里垂直居中，如果把正文顶边对到页眉下方，步骤顶边
  // 就会跑到视口上方，下一步的开头从底部露出来——读者看到的是「上一页和
  // 下一页中间」。讲解模式由 CSS 把 .step 改为顶部对齐（一屏一步），这里
  // 只需把步骤顶边对到视口顶边：视口里就只有当前这一步。
  // 窄屏字幕条横贯底部，正文底部由 --tour-h 让开，落点同样是步骤顶边。
  let tourNavToken = 0;
  function tourGoTo(id: string): void {
    const token = ++tourNavToken;
    // 讲解模式会收起折叠块、改变正文让位高度，步骤在文档里的区间随之变化。
    // 先重测再算落点，否则读到的还是上一节的高度，滚动位置与步骤判定会错位。
    story.remeasure();
    const step = document.getElementById(`step-${id}`);
    const rail = step?.querySelector<HTMLElement>('.rail');
    if (!step || !rail) {
      story.goTo(id);
      return;
    }

    /** 当前布局下，页面应该滚到哪。 */
    const target = () => {
      const top = step.getBoundingClientRect().top + window.scrollY;
      return Math.max(0, Math.round(top));
    };

    // 用瞬时滚动而不是平滑滚动：页面主线程要跑三维渲染（答辩机器上实测
    // 10fps 左右），浏览器的平滑滚动会被拖成三到四秒，讲解条 7 秒的节拍
    // 里有一半时间停在两页之间。镜头本身有插值过渡，硬切页面看起来仍是
    // 一次连贯的运镜，而不像被拽走。
    window.scrollTo({ top: target(), behavior: 'instant' });

    // 场景切换会改仪器面板高度，后面所有步骤的文档位置随之整体平移，
    // 原先算出的落点会差几十像素。连续几拍按同一套规则复量：只有偏差
    // 超过 6px 才补一次瞬时滚动，避免落定后还在微动。
    let tries = 0;
    const settle = () => {
      if (token !== tourNavToken || !tourRef?.active) return;
      const want = target();
      if (Math.abs(window.scrollY - want) > 6) {
        window.scrollTo({ top: want, behavior: 'instant' });
      }
      tries += 1;
      if (tries < 5) window.setTimeout(settle, 220);
    };
    window.setTimeout(settle, 220);
  }

  tourRef = createTour({
    steps: TOUR_STEPS,
    goTo: (id) => tourGoTo(id),
    onOpen: () => {
      exploreRef?.close();
      closePickCard?.();
      // 讲解时图例与仪器收起、折叠块隐藏，步骤高度会变。两种变化都不会
      // 触发 IntersectionObserver 的重测，必须显式重量一次文档区间；
      // 否则步骤判定仍按旧坐标走，画面会停在上一节。
      requestAnimationFrame(() => {
        story.remeasure();
        reportBottomInset();
      });
      syncModeNav();
      announce('讲解模式：按左右方向键切换画面，空格暂停，Esc 退出。');
    },
    onClose: () => {
      syncModeNav();
      requestAnimationFrame(() => {
        story.remeasure();
        reportBottomInset();
      });
      announce('已退出讲解模式，可以继续自由滚动。');
    },
  });


  // ---------- 自由探索 ----------
  //
  // 叙事模式给的是作者排好的路径；自由探索把同一份点云交给读者：
  // 类别、高度、年份、碎片群、时间五个维度都能自己筛，球可以直接转与缩放。
  //
  // 进入时先把画面切到「全部对象、中性机位」，之后不再受叙事层影响
  // （story.onStep 在 exploreActive 时直接返回）。退出时重跑当前场景，
  // 因为场景表是画面状态的唯一真相，逐项还原迟早会漏字段。
  const EXPLORE_CATEGORIES = figures.locatedByCategory.map((c) => ({
    cat: c.key,
    label: c.label,
    color: `#${(PALETTE.category[c.key] ?? 0x5a6b78).toString(16).padStart(6, '0')}`,
    count: c.count,
  }));

  /** 轨道类型：名称与计数都从数据包现取，不写死。 */
  const EXPLORE_ORBITS = [
    { code: 0, label: 'LEO', count: catalogMeta.orbitClasses.LEO ?? 0 },
    { code: 1, label: 'GEO', count: catalogMeta.orbitClasses.GEO ?? 0 },
    { code: 2, label: 'HEO', count: catalogMeta.orbitClasses.HEO ?? 0 },
    { code: 3, label: 'MEO', count: catalogMeta.orbitClasses.MEO ?? 0 },
    { code: 4, label: '其它', count: catalogMeta.orbitClasses.OTHER ?? 0 },
  ].filter((r) => r.count > 0);

  /** 探索里的筛选 → 点云 uniform。面板每次变化调用一次。 */
  function applyExploreFilters(f: ExploreFilters): void {
    layer.points.visible = f.catalogVisible;
    debrisLayer.points.visible = f.debrisVisible;

    // 类别：全选等价于不筛，一个都不选时给掩码 0（什么都不画）。
    // 用掩码而不是强调，因为探索要的是「真的不显示」。
    if (f.categories.size >= EXPLORE_CATEGORIES.length) layer.setCategoryMask(null);
    else {
      let mask = 0;
      for (const c of f.categories) mask |= 1 << c;
      layer.setCategoryMask(mask);
    }

    // 轨道类型：与类别同一套位掩码。全选时清掉，避免多一次 uniform 判断。
    const orbitTotal = EXPLORE_ORBITS.length;
    if (f.orbits.size >= orbitTotal) layer.setOrbitMask(null);
    else {
      let mask = 0;
      for (const o of f.orbits) mask |= 1 << o;
      layer.setOrbitMask(mask);
    }

    layer.setMetricRange(f.band ? f.band.lo : null, f.band ? f.band.hi : null);
    layer.setYearMin(f.yearMin);
    layer.setYearMax(f.yearMax);
    layer.setGhost(false);

    // 两侧共享所有编目筛选，左半多一道参照年份上限。-1 表示没有位掩码。
    pastLayer.points.visible = false;
    pastLayer.setCategoryMask(layer.categoryMask < 0 ? null : layer.categoryMask);
    pastLayer.setOrbitMask(layer.orbitMask < 0 ? null : layer.orbitMask);
    pastLayer.setMetricRange(f.band ? f.band.lo : null, f.band ? f.band.hi : null);
    pastLayer.setYearMin(f.yearMin);
    pastLayer.setYearMax(Math.min(f.compareYear, f.yearMax ?? Infinity));
    pastLayer.setCategoryMix(.92);

    if (f.groups.size >= figures.debris.length) debrisLayer.setGroupMask(null);
    else {
      let mask = 0;
      for (const g of f.groups) mask |= 1 << g;
      debrisLayer.setGroupMask(mask);
    }
    debrisLayer.setMetricRange(
      f.debrisBand ? f.debrisBand.lo : null,
      f.debrisBand ? f.debrisBand.hi : null
    );
    debrisLayer.setMetric2Range(f.incl ? f.incl.lo : null, f.incl ? f.incl.hi : null);
    debrisLayer.setHorizon(f.horizonYears / 200);
    // 探索是一个「看全部数据」的视图，碎片层不按场景群区间筛。
    debrisLayer.setGroupRange(null, null);
    // 对照是编目层的时间比较，碎片层在这期间让位，避免两组点混在一起。
    if (f.compare) debrisLayer.points.visible = false;
  }

  /**
   * 按探索筛选统计画面里还剩多少。
   *
   * 与 GPU 的筛选规则保持一致（类别掩码 / 轨道掩码 / 近地点 / 年份区间 /
   * 群掩码 / 倾角 / 寿命），否则面板上的数字会和画面里看到的点对不上。
   */
  function countExplore(f: ExploreFilters): { catalog: number; debris: number } {
    let cc = 0;
    if (f.catalogVisible) {
      for (let i = 0; i < count; i += 1) {
        if (!f.categories.has(categories[i])) continue;
        const oc = Math.round(orbitClasses[i]);
        if (!f.orbits.has(oc)) continue;
        if (f.band) {
          const p = catalogMetrics[i];
          if (!(p >= f.band.lo && p < f.band.hi)) continue;
        }
        const y = launchYears[i];
        if (f.yearMin !== null && y < f.yearMin) continue;
        if (f.yearMax !== null && y > f.yearMax) continue;
        cc += 1;
      }
    }
    let dc = 0;
    if (f.debrisVisible && !f.compare) {
      const h = f.horizonYears / 200;
      for (let i = 0; i < dCount; i += 1) {
        if (!f.groups.has(dCategories[i])) continue;
        if (f.debrisBand) {
          const p = dMetrics[i];
          if (!(p >= f.debrisBand.lo && p < f.debrisBand.hi)) continue;
        }
        if (f.incl) {
          const a = dIncl[i];
          if (!(a >= f.incl.lo && a < f.incl.hi)) continue;
        }
        if (dLifetimes[i] <= h) continue;
        dc += 1;
      }
    }
    return { catalog: cc, debris: dc };
  }

  /** 时间对照左半的编目计数：与主层同一套条件，再加「发射年 ≤ 参照年」。 */
  function countCompareLeft(year: number, f: ExploreFilters): number {
    if (!f.catalogVisible) return 0;
    let n = 0;
    for (let i = 0; i < count; i += 1) {
      if (!f.categories.has(categories[i])) continue;
      if (!f.orbits.has(Math.round(orbitClasses[i]))) continue;
      if (f.band) {
        const p = catalogMetrics[i];
        if (!(p >= f.band.lo && p < f.band.hi)) continue;
      }
      const y = launchYears[i];
      if (y > year || (f.yearMax !== null && y > f.yearMax)) continue;
      if (f.yearMin !== null && y < f.yearMin) continue;
      n += 1;
    }
    return n;
  }

  exploreRef = createExplore({
    years: {
      min: Math.max(1957, figures.historyFirstYear),
      max: figures.historyLastYear,
    },
    categoryRows: EXPLORE_CATEGORIES,
    orbitRows: EXPLORE_ORBITS,
    groupRows: figures.debris.map((g, i) => ({
      id: i,
      label: g.label,
      color: g.color,
      count: g.count,
    })),
    bands: [
      { label: '低于 200 km', lo: -OPEN_HEIGHT, hi: 200 },
      ...figures.bands,
      { label: '40,000 km 及以上', lo: 40000, hi: OPEN_HEIGHT },
    ],
    debrisBands: [
      { label: '低于 300 km', lo: -OPEN_HEIGHT, hi: 300 },
      { label: '300–500 km', lo: 300, hi: 500 },
      { label: '500–650 km', lo: 500, hi: 650 },
      { label: '650–750 km', lo: 650, hi: 750 },
      { label: '750–850 km', lo: 750, hi: 850 },
      { label: '850 km 及以上', lo: 850, hi: OPEN_HEIGHT },
    ],
    inclBands: [
      { label: '0°–30°（近赤道）', lo: 0, hi: 30 },
      { label: '30°–60°', lo: 30, hi: 60 },
      { label: '60°–80°', lo: 60, hi: 80 },
      { label: '80°–90°（极轨）', lo: 80, hi: 90 },
      { label: '90° 以上（逆行）', lo: 90, hi: 180 },
    ],
    compareYears: { min: 1960, max: figures.historyLastYear, initial: COMPARE_PAST_YEAR },
    counts: (f) => countExplore(f),
    compareLeftCount: (year, f) => countCompareLeft(year, f),
    apply: (f) => applyExploreFilters(f),
    zoom: (factor) => rig.zoomBy(factor),
    resetView: () => rig.resetView(),
    setSpin,
    onResize: () => reportBottomInset(),
  });

  /** 页眉导航的当前模式回显。三种模式互斥，只有一个亮。 */
  function syncModeNav(): void {
    const mode = exploreActive ? 'explore' : tourRef?.active ? 'tour' : 'story';
    const nav = document.querySelector<HTMLElement>('#mode-nav');
    if (!nav) return;
    for (const b of nav.querySelectorAll<HTMLButtonElement>('.mode-btn')) {
      b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    }
  }

  /** 进入 / 退出自由探索时，图层与机位的整体布置。 */
  function setExploreMode(on: boolean): void {
    const explore = exploreRef;
    if (!explore) return;
    if (on === exploreActive) return;
    exploreActive = on;
    document.body.classList.toggle('is-exploring', on);

    syncModeNav();
    closePickCard?.();
    overlays.setMuted(on || inMethods);
    if (on) {
      tourRef?.close();
      // 探索从「全部对象」开始：不继承当前章节的筛选，否则读者一进来
      // 看到的是上一页的残局，会以为面板坏了。
      layer.points.visible = true;
      layer.setYearMin(null);
      layer.setYearMax(null);
      layer.setGhost(false);
      layer.setMetricRange(null, null);
      layer.setCategoryMask(null);
      layer.setOrbitMask(null);
      layer.setCategoryMix(0.92);
      layer.setDim(0);
      layer.clearEmphasis();
      layer.setOpacity(0.9);
      debrisLayer.setGroupMask(null);
      debrisLayer.setGroupRange(null, null);
      debrisLayer.setMetricRange(null, null);
      debrisLayer.setMetric2Range(null, null);
      debrisLayer.setCategoryMix(1);
      debrisLayer.setHorizon(0);
      pastLayer.points.visible = false;

      rig.setFreeMode(true);
      rig.setWheelZoom(true);
      rig.releaseUserControl();
      rig.setSpin(0.035);
      rig.resetView();
      rig.setPose({ azimuth: -1.88, elevation: .38, distance: 4.78, screenShift: .21 });
      globe.setReferenceLayersVisible(true);
      debrisLayer.setOpacity(1);
      rig.setBottomInset(0);

      // 面板可能在打开前就带着读者上次的筛选；上面把图层归了零，
      // 这里按面板状态重放一次，两边始终一致。
      exploreRef?.reapply();

      instruments.setMuted(true);
      legend.update(legendPayload());
      reportBottomInset();
      announce('自由探索：左侧面板可筛类别、高度、年份、碎片群与时间；拖拽旋转，滚轮缩放。');
    } else {
      rig.setFreeMode(false);
      rig.setWheelZoom(false);
      rig.releaseUserControl();
      layer.setCategoryMask(null);
      layer.setOrbitMask(null);
      layer.setYearMin(null);
      layer.setCategoryMix(0.85);
      debrisLayer.setGroupMask(null);
      debrisLayer.setMetric2Range(null, null);
      pastLayer.points.visible = false;
      instruments.setMuted(inMethods);
      scenes.refresh();
      scenes.apply(story.state, scenes.currentSceneId);
      instruments.update(instrumentPayload());
      legend.update(legendPayload());
      reportBottomInset();
      announce('已退出自由探索，回到叙事。');
    }
  }

  /**
   * 探索里的时间对照渲染。
   *
   * 与旧的独立对照模式同一套 scissor 做法，但不再接管整页：
   * 左半画 pastLayer（≤ 参照年），右半画主层（全量），两半共用同一机位。
   * 中缝位置由面板滑块给出，面板本身不会被切开。
   */
  function exploreRender(): void {
    if (!exploreRef) return;
    const st = exploreRef.view;
    const W = window.innerWidth;
    const H = window.innerHeight;
    const x = Math.round(Math.max(1, Math.min(W - 1, st.wipe * W)));

    const autoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.clear();
    renderer.setScissorTest(true);

    // 左半：参照年及以前
    layer.points.visible = false;
    pastLayer.points.visible = st.catalogVisible;
    renderer.setScissor(0, 0, x, H);
    renderer.render(scene, rig.camera);

    // 右半：全部
    pastLayer.points.visible = false;
    layer.points.visible = st.catalogVisible;
    renderer.setScissor(x, 0, W - x, H);
    renderer.render(scene, rig.camera);

    renderer.setScissorTest(false);
    renderer.autoClear = autoClear;
    layer.points.visible = st.catalogVisible;
    pastLayer.points.visible = false;
  }

  // createExplore 在内部负责 body 类与面板显隐，但图层与相机的布置
  // 只在这里知道。用事件把两者接起来，避免探索模块反向依赖主循环。
  window.addEventListener('orbit:explore-toggle', (e) => {
    const on = (e as CustomEvent<{ on: boolean }>).detail?.on;
    setExploreMode(Boolean(on));
  });
  // 面板的「关闭」按钮与 Esc 走同一条路。
  window.addEventListener('orbit:explore', () => {
    if (!exploreRef) return;
    if (exploreRef.active) exploreRef.close();
    else exploreRef.open();
  });

  // 导航按钮
  document.querySelectorAll<HTMLButtonElement>('#mode-nav .mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.mode;
      if (mode === 'explore') {
        if (exploreRef?.active) exploreRef.close();
        else exploreRef?.open();
      } else if (mode === 'tour') {
        if (tourRef?.active) tourRef.close();
        else tourRef?.open();
      } else {
        exploreRef?.close();
        tourRef?.close();
      }
    });
  });

  window.addEventListener('orbit:tour', () => tourRef?.open());


  // 键盘入口：T 开始讲解，E 进出自由探索。输入框里不触发。
  // C 保留为「在自由探索里开关时间对照」的快捷键，不再进入独立模式。
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || document.querySelector('dialog[open]')) return;
    const t = e.target;
    // target 可能是 document（合成事件）或非 Element 节点，先确认再查 closest。
    if (t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.defaultPrevented) return;
    if (e.key === 'Escape' && !exploreActive && !tourRef?.active && document.getElementById('pick-card')?.hidden) {
      rail.reset();
      instruments.resetUserState();
      railEmit(null);
      announce('已清除叙事筛选。');
    } else if (e.key === 'c' || e.key === 'C') {
      if (!exploreRef?.active) return;
      e.preventDefault();
      exploreRef.toggleCompare();
    } else if (e.key === 't' || e.key === 'T') {
      e.preventDefault();
      if (tourRef?.active) tourRef.close();
      else tourRef?.open();
    } else if (e.key === 'e' || e.key === 'E') {
      e.preventDefault();
      if (exploreRef?.active) exploreRef.close();
      else exploreRef?.open();
    }
  });

  /** 读屏公告：把画面上发生的筛选说成一句短句。 */
  const srStatus = document.getElementById('sr-status');
  function announce(text: string) {
    if (srStatus) srStatus.textContent = text;
  }

  function announceIntent(intent: Parameters<typeof scenes.applyIntent>[0]) {
    switch (intent.kind) {
      case 'reset':
        announce('已清除筛选，画面恢复当前章节的默认视图。');
        break;
      case 'category': {
        const label = catalogMeta.categoryLabels[intent.category ?? -1] ?? '某类对象';
        announce(intent.category === null ? '已清除类别筛选。' : `只看${label}。`);
        break;
      }
      case 'debris-group': {
        const g = intent.group === null ? null : figures.debris[intent.group];
        announce(g ? `只看${g.label}。` : '已清除碎片群筛选。');
        break;
      }
      case 'altitude-band':
        announce(
          intent.hi === null
            ? `只看 ${intent.lo} 公里以上。`
            : `只看 ${intent.lo} 至 ${intent.hi} 公里。`
        );
        break;
      case 'perigee-bin':
        announce(`只看近地点 ${intent.lo} 至 ${intent.hi} 公里的碎片。`);
        break;
      case 'year':
        announce(`时间切到 ${intent.year} 年${intent.year === figures.historyLastYear ? '快照' : '末'}。`);
        break;
      case 'horizon':
        announce(intent.years === 0 ? '时间回到现在。' : `时间推进到第 ${intent.years} 年。`);
        break;
      case 'plane-angle':
        announce(`观察视角转到 ${Math.round((intent.azimuth * 180) / Math.PI)} 度方位。`);
        break;
    }
  }

  function legendPayload(): LegendPayload {
    return {
      step: story.state.id,
      figures,
      catalogVisible: layer.points.visible,
      debrisVisible: debrisLayer.points.visible,
      categoryMix: scenes.categoryMix,
      debrisGroups: scenes.debrisGroups,
      yearMax: scenes.selectedYear,
      category: scenes.category,
      group: scenes.group,
      band: scenes.band,
      bin: scenes.bin,
      horizonYears: scenes.selectedHorizon,
    };
  }

  function instrumentPayload() {
    return {
      figures,
      scene: scenes.currentSceneId,
      progress: story.state.progress,
      yearMax: scenes.yearMax,
      horizon: scenes.horizon,
      debrisGroups: scenes.debrisGroups,
      category: scenes.category,
      group: scenes.group,
      band: scenes.band,
      bin: scenes.bin,
    };
  }

  // ---------- 叙事栏里的直接操作 ----------
  //
  // 左栏的每一行原本只是「标签 + 数字」。把它们接上球体之后，
  // 读者不必去找右下角那块面板，视线停在哪个数字上就在哪里操作。
  // 悬停是预览（移出即还原），点击是锁定（再点取消）。
  let railLocked = false;
  let railPreview = false;
  // 最近一次滚动的时间戳。悬停预览要能分辨「指针主动移进来」与
  // 「内容被滚到指针下面」—— 后者不该触发预览。
  let lastScrollAt = 0;
  window.addEventListener(
    'wheel',
    () => {
      lastScrollAt = performance.now();
    },
    { passive: true }
  );
  window.addEventListener(
    'touchmove',
    () => {
      lastScrollAt = performance.now();
    },
    { passive: true }
  );
  const railEmit = (intent: Parameters<typeof scenes.applyIntent>[0] | null) => {
    scenes.applyIntent(intent ?? { kind: 'reset' });
    instruments.update(instrumentPayload());
    legend.update(legendPayload());
  };
  const rail = mountRailControls(stepEls, {
    activeStep: () => stepEls[story.state.index] ?? null,
    lock: (intent) => {
      if (intent) instruments.resetUserState();
      railPreview = false;
      railLocked = intent !== null;
      railEmit(intent);
    },
    preview: (intent) => {
      railPreview = intent !== null;
      railEmit(intent);
    },
    hasLock: () => railLocked || scenes.bin !== null || scenes.category !== null || scenes.band !== null ||
      scenes.group !== null || scenes.selectedHorizon !== null || scenes.selectedYear !== null,
    isScrolling: () => performance.now() - lastScrollAt < 260,
  });

  // 结论页的四条结论各带一个 data-jump，点它就滚回对应那一节。
  // 在末尾复述数字只是重复，能跳回去核对才是「可验证」。
  document.querySelectorAll<HTMLElement>('[data-jump]').forEach((node) => {
    node.addEventListener('click', () => {
      const id = node.dataset.jump;
      if (id) story.goTo(id);
    });
    node.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      const id = node.dataset.jump;
      if (id) story.goTo(id);
    });
  });

  /**
   * 把「视口被固定条带占掉多少」报给相机与标注层。
   *
   * 相机不知道 DOM 的存在，面板高度只有这里知道。三个时刻各报一次即可：
   * 换仪器、读者折叠或展开、窗口尺寸变化。相机每帧只做一次换算，
   * 于是球体的纵向位置始终跟着面板走：面板高，球抬起来；收起了，球落回去。
   *
   * 标注层需要避让正文、工具和上下栏。标签跟着球投影走，
   * 球边缘的标签会正好落在页眉或页脚上，只避让面板时实测仍有两条
   * 标签被压住（impact-arrive 压在页眉下、impact-planes 压在页脚上）。
   */
  function reportBottomInset() {
    // 探索模式隐藏了标注与仪器：面板虽仍在 DOM 里（只是 muted），
    // 若照旧按它报净空，球会被顶到画面下半部。探索时球居中即可。
    if (exploreActive) {
      rig.setBottomInset(0);
      document.documentElement.style.setProperty('--instrument-h', '0px');
      document.documentElement.style.setProperty('--instrument-inset', '0px');
      annotations.setAvoidRects([]);
      return;
    }
    // 讲解模式下图例与仪器都收起了（CSS 只改 opacity），它们仍占着原来的
    // 矩形，标注若照旧避让就会留下一块看不见的禁区。改为只避让页眉页脚
    // 和字幕条本身。
    const touring = document.body.classList.contains('is-touring');
    const rects: { left: number; top: number; right: number; bottom: number }[] = [];
    for (const sel of ['.hud-top', '.hud-bottom', '#camera-tools']) {
      const el = document.querySelector<HTMLElement>(sel);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width && r.height && getComputedStyle(el).visibility !== 'hidden') rects.push(r);
    }

    // 正文随滚动移动。沿用故事进度的更新时机，静止时无须逐帧量尺寸。
    const text = stepEls[story.state.index]?.querySelector('.rail')?.getBoundingClientRect();
    if (text?.width) {
      rects.push({ left: text.left - 12, right: text.right + 12, top: text.top - 8, bottom: text.bottom + 8 });
    }

    // 左上角的图例也是固定面板。它比标注层高一层，标签压在它下面会丢字。
    if (!touring) {
      const legendRect = legend?.visibleRect();
      if (legendRect) rects.push(legendRect);
    }

    // 字幕条压在右下角，球边缘的标注会正好落在它后面。它比标注层高，
    // 只能让标注自己让开。
    if (touring) {
      const bar = document.querySelector<HTMLElement>('.tour-bar');
      if (bar && !bar.hidden) {
        const r = bar.getBoundingClientRect();
        rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
      }
    }

    const layer = instrumentLayer;
    if (!layer || touring) {
      rig.setBottomInset(0);
      document.documentElement.style.setProperty('--instrument-h', '0px');
      document.documentElement.style.setProperty('--instrument-inset', '0px');
      annotations.setAvoidRects(rects);
      return;
    }
    const inst = layer.querySelector('.instrument-slot:not([hidden]) .instrument');
    if (!inst) {
      rig.setBottomInset(0);
      document.documentElement.style.setProperty('--instrument-h', '0px');
      document.documentElement.style.setProperty('--instrument-inset', '0px');
      annotations.setAvoidRects(rects);
      return;
    }
    const r = inst.getBoundingClientRect();
    // 面板顶到视口下沿的那一段，就是被占掉的高度
    const inset = Math.max(0, window.innerHeight - r.top);
    rig.setBottomInset(inset);
    // 同一份高度也交给排版：窄屏时正文要整体让开面板，
    // 否则两者会压在同一块区域（实测 390×844 下正文上沿被面板盖住 180px）。
    document.documentElement.style.setProperty('--instrument-h', `${Math.round(r.height)}px`);
    // 比例尺要用「面板顶边」而不是「面板高度」定位：面板高度会随仪器内容
    // 二次变化（读数填进来、折叠展开），而顶边是量出来的绝对位置。
    document.documentElement.style.setProperty('--instrument-inset', `${Math.round(inset)}px`);
    // 球上的标签也要知道面板在哪：镜头压低时下半球的标签会正好落到
    // 面板背后，光靠 CSS 层级救不回来，只能让标签自己让开。
    rects.push({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const scale = document.querySelector<HTMLElement>('.scale-bar')?.getBoundingClientRect();
    if (scale?.width) rects.push(scale);
    annotations.setAvoidRects(rects);
  }

  const ticks = mountStageTicks(
    ALL_STEPS.map((s) => ({ id: s.id, nav: s.nav })),
    (id) => story.goTo(id)
  );

  // 步骤标识 → 镜头状态标识。文案层已经声明了每步想要的镜头（StepCopy.scene），
  // 这里做一次查表，避免场景层去猜叙事步骤的名字。
  const sceneById = new Map(ALL_STEPS.map((s) => [s.id, s.scene]));

  let lastTickState = '';
  let lastScene = '';
  let lastStepId = '';
  // 读数卡的关闭函数要等卡片 DOM 与状态就位后才存在，而 onStep 的
  // 首帧回调在那之前就会跑一次。用一个可空引用过渡，避免在
  // 声明之前访问 const（会直接抛 ReferenceError，整页起不来）。
  let closePickCard: (() => void) | null = null;
  story.onStep((state) => {
    if (exploreActive) return;
    const scene = sceneById.get(state.id) ?? 'establish';
    scenes.apply(state, scene);

    // 仪器跟随场景切换。
    //
    // 两台仪器会连续挂在同一章的几步上（第三到五章各有这种情况）。
    // 这时 instruments.set 收到的 id 与当前相同、直接早退，但场景层已经
    // 把用户输入清掉了：仪器上还留着上一步拖过的游标或锁定的档位，
    // 而画面上是全部。所以场景一换就让仪器也回到默认，两边始终一致。
    if (scene !== lastScene) {
      lastScene = scene;
      instruments.resetUserState();
      // 标注与环一起换。同一场景的连续步骤不重建：重建会让标签闪一下。
      const specs = annoByScene[scene] ?? [];
      annotations.setSpecs(specs);
      overlays.setSpecs(specs);
    }
    // 正文里的锁定按「步」失效，而不是按「场景」。
    //
    // 有些相邻步骤共用同一个场景（第五章的「按层看」与「时间常数」都停在
    // decay-observe）。只按场景判断时，读者在上一页锁了一层高度、翻到下一页
    // 仍带着这个筛选，而那一页的正文已经在讲时间常数了。
    if (state.id !== lastStepId) {
      lastStepId = state.id;
      rail.reset();
      // 换页就收起读数卡。卡片描述的是上一页那个点，镜头与筛选都换了之后
      // 它还挂在屏幕上，读者会以为它说的是新画面里的东西。
      closePickCard?.();
    }
    instruments.set(scenes.instrument);
    instruments.update(instrumentPayload());
    legend.update(legendPayload());
    reportBottomInset();

    // 刻度状态：只在与上次不同时写 DOM
    const key = `${state.index}`;
    if (key !== lastTickState) {
      lastTickState = key;
      let i = 0;
      for (const [, btn] of ticks) {
        btn.dataset.state = i < state.index ? 'past' : i === state.index ? 'active' : 'idle';
        i += 1;
      }
    }
  });

  // 折叠按钮在宿主内部，那里拿不到相机，因此在这里用委托监听一次。
  instrumentLayer.addEventListener('click', (e) => {
    if ((e.target as HTMLElement | null)?.closest('.instrument-fold')) {
      // 面板高度在这一帧之后才更新，等一次布局再量
      requestAnimationFrame(reportBottomInset);
    }
  });

  // ---------- 尾页静音 ----------
  //
  // 仪器层固定在右下角，而尾页是全宽的文字页。读者滚到尾页时，
  // 上一章的仪器还留在原位压着正文，两条信息叠在一起谁都读不清。
  // 用 IntersectionObserver 判断尾页是否进入视口，进入就把整层淡出。
  //
  // 为什么不用「滚过最后一步」来判断：尾页前面还有一段滚动余量，
  // 按步骤判断会让仪器在读者开始读尾页之前就消失，出现一段空窗。
  const methodsEl = document.getElementById('methods');
  function openMethods() {
    tourRef?.close();
    inspector.close();
    exploreRef?.close();
    document.getElementById('layers')!.hidden = true;
    document.getElementById('layers-toggle')!.setAttribute('aria-expanded', 'false');
    if (!methodsEl) return;
    methodsEl.tabIndex = -1;
    methodsEl.focus({ preventScroll: true });
    methodsEl.scrollIntoView({ behavior: 'instant' });
    window.history.replaceState(null, '', '#methods');
  }
  if (methodsEl) {
    document.getElementById('methods-open')!.onclick = openMethods;
    const muteObserver = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (inMethods && !e.isIntersecting && location.hash === '#methods') {
            window.history.replaceState(null, '', `#${story.state.id}`);
          }
          inMethods = e.isIntersecting;
          document.body.classList.toggle('in-methods', inMethods);
          if (inMethods && !exploreActive) closePickCard?.();
          instruments.setMuted(exploreActive || inMethods);
          annotations.setMuted(e.isIntersecting);
          overlays.setMuted(exploreActive || inMethods);
          legend.setMuted(e.isIntersecting);
        }
      },
      // 尾页顶部越过视口下沿一小段之后才静音，避免与正文末步争抢
      { rootMargin: '0px 0px -12% 0px' }
    );
    muteObserver.observe(methodsEl);
  }

  // ---------- 仪表读数 ----------
  const epochEl = document.getElementById('epoch-value');
  if (epochEl) epochEl.textContent = isoDate(catalogMeta.epoch);

  const readDist = document.getElementById('readout-distance');
  const readFps = document.getElementById('readout-fps');
  const readPoints = document.getElementById('readout-points');
  const readQuality = document.getElementById('readout-quality');
  if (readPoints) readPoints.textContent = int(count + dCount);
  if (readQuality) readQuality.textContent = `${renderer.getPixelRatio().toFixed(2)}x`;

  // 顶栏右侧补一个「当前时间切片」读数：第二章之后它是画面状态的直接解释，
  // 没有它观众会以为点变少是渲染出问题。
  const readYear = document.getElementById('readout-year');
  const yearField = document.getElementById('field-year');

  const inspector = createInspector({
    canvas, rig, scene, data, debris, layer, pastLayer, debrisLayer, positions, dPositions,
    explore: exploreRef, step: () => story.state.id, touring: () => !!tourRef?.active,
    setSpin, message,
  });
  closePickCard = inspector.close;
  mountControls({
    openMethods,
    rig, story, globe, steps: ALL_STEPS, starts: CHAPTER_STARTS,
    stars: show => { starfield.points.visible = show; }, paths: inspector.setPaths,
    toggleSpin: () => setSpin(!rotating),
  });
  setSpin(rotating);
  const pointLayers = [layer, pastLayer, debrisLayer];
  for (const points of pointLayers) points.pixelRatio = renderer.getPixelRatio();

  // ---------- 渲染循环 ----------
  // THREE.Clock 在新版本里已标记弃用（控制台每次启动都会警告一次）。
  // Timer 用同一套秒为单位的时间差，额外接了 Page Visibility：
  // 切到后台再回来时不会给出一段几十秒的 delta，动画不会跳。
  const timer = new THREE.Timer();
  timer.connect(document);
  let frames = 0;
  let fpsAccum = 0;
  let fps = 0;
  let hudAccum = 0;

  /**
   * 自适应画质。
   *
   * 评审现场的设备不可控，集成显卡上 16,000 个点加辉光可能掉到 25 帧。
   * 掉帧时分档降像素比，点的屏幕尺寸和透明度保持不变，
   * 而构图的判断力保留。只降不升，避免在阈值附近来回抖。
   *
   * 判定用连续两次采样（约 2 秒）都低于 42 帧才动手，避免加载瞬间的
   * 一次低帧率就把画质永久压下去。
   */
  let lowStreak = 0;
  let qualityStep = 0;
  function adaptQuality(measured: number) {
    if (qualityStep >= 2) return;
    // 前两秒不参与判断：纹理与字体还在解码，帧率不可信。
    if (timer.getElapsed() < 2.5) return;
    lowStreak = measured < 42 ? lowStreak + 1 : 0;
    if (lowStreak < 2) return;
    lowStreak = 0;
    qualityStep += 1;
    const ratio = Math.min(qualityStep === 1 ? 1.25 : 1, renderer.getPixelRatio());
    renderer.setPixelRatio(ratio);
    for (const points of pointLayers) points.pixelRatio = ratio;
    if (readQuality) readQuality.textContent = `${ratio.toFixed(2)}x`;
  }

  const modelDialog = document.getElementById('model-dialog') as HTMLDialogElement;
  function frame(timestamp?: number): void {
    // 放大窗口有自己的按需渲染器。此时暂停后方地球，关闭后从新时刻继续。
    if (modelDialog.open) {
      modelDialog.addEventListener('close', () => {
        timer.reset();
        requestAnimationFrame(frame);
      }, { once: true });
      return;
    }
    timer.update(timestamp);
    const dt = Math.min(0.1, timer.getDelta());

    if (!exploreActive) story.update();
    // 探索模式下叙事层已经退场，相机由读者控制；这里只推进插值与自转。
    rig.update(dt);
    if (rotating) starfield.update(dt);
    overlays.update(dt);
    inspector.update();
    if (!exploreActive) annotations.update(rig.camera, {
      yearMax: scenes.yearMax,
      years: scenes.horizon * 200,
      remaining: remainingAt(figures.bandFigures, Math.round(scenes.horizon * 200)),
    });
    if (exploreActive && exploreRef?.view.compare) exploreRender();
    else renderer.render(scene, rig.camera);

    frames += 1;
    fpsAccum += timer.getDelta();
    if (fpsAccum >= 0.5) {
      fps = frames / fpsAccum;
      frames = 0;
      fpsAccum = 0;
      adaptQuality(fps);
    }

    // 读数每秒更新一次。刷新太快会让数字无法被读，
    // 而「能读出读数」本身是这类仪器式页面可信度的一部分。
    hudAccum += dt;
    if (hudAccum >= 0.5) {
      hudAccum = 0;
      if (readDist) readDist.textContent = cameraDistanceKm(rig.distance);
      if (readFps) readFps.textContent = fps.toFixed(0);
      // 面板位置也按同一个节拍重报一次。
      //
      // 换步时已经报过一次，但仪器内容会在之后才落定：读数填进来、
      // 直方图挂上柱子、字体载入完成，都会让面板再长高几像素。
      // 只报一次时标注层记的是旧矩形，实测 impact-planes 的轨道面标签
      // 会压在面板上沿 4px。2Hz 重读三个固定元素的矩形，代价可以忽略。
      reportBottomInset();
      updateScaleBar();
      if (readYear && yearField) {
        const y = exploreActive ? null : scenes.yearMax;
        if (y === null) {
          // 不筛选时这一格没有信息量，收起来而不是显示「全部」，
          // 仪器面板上不出现空转的字段。
          yearField.setAttribute('hidden', '');
        } else {
          yearField.removeAttribute('hidden');
          readYear.textContent = `${y} 年${y === figures.historyLastYear ? '快照' : '末'}`;
        }
      }
    }

    requestAnimationFrame(frame);
  }
  window.addEventListener('resize', () => {
    rig.camera.aspect = window.innerWidth / window.innerHeight;
    rig.camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    reportBottomInset();
  });

  // 首帧渲染完成后再撤遮罩，避免出现空场景一闪
  renderer.render(scene, rig.camera);
  story.update();
  requestAnimationFrame(() => {
    const veil = document.getElementById('boot-veil');
    if (veil) {
      veil.classList.add('is-gone');
      window.setTimeout(() => veil.setAttribute('hidden', ''), 800);
    }
    document.body.classList.remove('is-veiled');
  });

  // 仅在切步时更新地址，保留正在查看的对象锚点。避免定时器打断手动滚动。
  function followHash() {
    const id = location.hash.slice(1);
    const target = parseObjectAnchor(location.hash);
    if (id === 'methods') openMethods();
    else if (target) inspector.locate(target.id, target.view);
    else if (sceneById.has(id)) {
      inspector.close();
      exploreRef?.close();
      tourRef?.close();
      story.jumpTo(id);
    }
  }
  followHash();
  window.addEventListener('hashchange', followHash);
  let previousId = story.state.id;
  story.onStep(({ id }) => {
    if (id === previousId || exploreActive) return;
    previousId = id;
    if (location.hash === '#methods' && methodsEl && methodsEl.getBoundingClientRect().top <= 1) return;
    if (id && !location.hash.startsWith('#object-')) window.history.replaceState(null, '', `#${id}`);
  });

  frame();

  // 调试与自动化校验入口：?qa=1 时暴露运行状态
  if (new URLSearchParams(window.location.search).has('qa')) {
    (window as unknown as { __orbit: unknown }).__orbit = {
      stats: () => ({
        calls: renderer.info.render.calls,
        points: renderer.info.render.points,
        programs: renderer.info.programs?.length ?? 0,
        fps: +fps.toFixed(1),
        cameraDistanceEarthRadii: +rig.distance.toFixed(3),
        step: story.state.id,
        scene: scenes.currentSceneId,
        stepProgress: +story.state.progress.toFixed(3),
        yearMax: scenes.yearMax,
        catalogVisible: layer.points.visible,
        debrisVisible: debrisLayer.points.visible,
        horizon: debrisLayer.horizon,
        categories: catalogMeta.categories,
        // 仪器状态。筛选在顶点着色器里完成，不改变 draw call 数，
        // 因此只有把 uniform 读出来才能验证「点了某一层」真的生效。
        instrument: instruments.current,
        instrumentEngaged: instruments.engaged,
        catalogMetricRange: layer.metricRange,
        debrisMetricRange: debrisLayer.metricRange,
        debrisGroupRange: debrisLayer.groupRange,
        categoryEmphasis: scenes.category,
        debrisGroupPicked: scenes.group,
        ghost: layer.ghost,
        legendVisible: Boolean(legend.visibleRect()),
        exploreActive,
        tourActive: Boolean(tourRef?.active),
        tourIndex: tourRef?.index ?? -1,
      }),
      goTo: (id: string) => story.goTo(id),
      /** 自动化校验用：直接开关两个演示模式。 */
      tour: {
        open: () => tourRef?.open(),
        close: () => tourRef?.close(),
        state: () => ({ active: Boolean(tourRef?.active), index: tourRef?.index ?? -1 }),
      },
      explore: {
        open: () => exploreRef?.open(),
        close: () => exploreRef?.close(),
        state: () => {
          const s = exploreRef?.state();
          return {
            active: Boolean(exploreRef?.active),
            catalog: s?.catalog ?? 0,
            debris: s?.debris ?? 0,
            categories: s ? [...s.categories] : [],
            groups: s ? [...s.groups] : [],
            band: s?.band ?? null,
            yearMax: s?.yearMax ?? null,
            horizonYears: s?.horizonYears ?? 0,
            metricRange: layer.metricRange,
            groupMask: debrisLayer.groupMask,
            categoryMask: layer.categoryMask,
            zoom: +rig.distance.toFixed(3),
            compare: s?.compare,
            wipe: s?.wipe,
            leftCount: s?.compare ? launchYears.reduce((n, _, i) => n + Number(pastLayer.accepts(i)), 0) : null,
            visibleCount: s?.catalogVisible ? launchYears.reduce((n, _, i) => n + Number(layer.accepts(i)), 0) : 0,
            eventCount: debrisLayer.points.visible ? dIncl.reduce((n, _, i) => n + Number(debrisLayer.accepts(i)), 0) : 0,
          };
        },
      },
      figures,
      ranges: () => story.debugRanges(),
      /** 自动化校验用：模拟点选与图例操作，验证球面真的改变了。 */
      intent: (i: Parameters<typeof scenes.applyIntent>[0]) => {
        scenes.applyIntent(i);
        instruments.update(instrumentPayload());
        legend.update(legendPayload());
      },
    };
  }

  void scaled;
}

main().catch((err) => {
  console.error(err);
  failBoot(err);
});
