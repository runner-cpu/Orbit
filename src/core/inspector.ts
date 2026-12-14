import * as THREE from 'three';
import { loadCatalogNames, loadVelocities, type SceneData, type DebrisData } from './data';
import type { CameraRig } from './camera';
import type { Explore } from './explore';
import type { PointLayer } from './pointCloud';
import type { Shape, createMiniature } from './miniature';
import { setIcon } from './controls';
import { createPicker } from './picking';
import { eclipsed, osculatingOrbit, RADIUS_KM } from './orbitPath';

const featured = new Map<number, [string, Shape, string]>([
  [48274, ['天宫空间站', 'tiangong', '中国空间站 天和核心舱 CSS Tiangong Tianhe']],
  [25544, ['国际空间站', 'iss', 'ISS Zarya']],
  [20580, ['哈勃空间望远镜', 'hubble', 'Hubble HST']],
  [49260, ['陆地卫星 9 号', 'satellite', 'Landsat 9']],
  [37214, ['风云三号 B 星', 'satellite', 'Fengyun 3B FY3B']],
]);
const orbitNames = ['近地轨道 LEO', '地球同步轨道 GEO', '大椭圆轨道 HEO', '中地球轨道 MEO', '其他轨道'];
const byId = (id: string) => document.getElementById(id)!;
type Target = { index: number; id: number; fragment: boolean };
type Orbit = NonNullable<ReturnType<typeof osculatingOrbit>>;
interface Options {
  canvas: HTMLCanvasElement;
  scene: THREE.Scene;
  rig: CameraRig;
  data: SceneData;
  debris: DebrisData;
  layer: PointLayer;
  debrisLayer: PointLayer;
  pastLayer: PointLayer;
  positions: Float32Array;
  dPositions: Float32Array;
  explore: Explore;
  step: () => string;
  touring: () => boolean;
  setSpin: (on: boolean) => void;
  message: (text: string) => void;
}

/** 只读取站内对象锚点，粘贴完整链接也不会打开外部页面。 */
export function parseObjectAnchor(text: string) {
  const match = /#object-(\d+)(?:\/([a-z]+(?:\/(?:solo|context))?))?$/.exec(text.trim());
  return match ? { id: Number(match[1]), view: match[2] } : null;
}

/** 对象身份始终用 NORAD 编号，数组下标只在同一数据包内部使用。 */
export function createInspector(opts: Options) {
  const { canvas, rig, scene, layer, pastLayer, debrisLayer, data, debris, explore, message } = opts;
  const { catalog, catalogMeta: meta, offset } = data;
  const card = byId('pick-card'), title = byId('pick-name'), rows = byId('pick-rows');
  const details = byId('pick-details');
  const modelDialog = byId('model-dialog') as HTMLDialogElement;
  const marker = byId('pick-marker'), probe = byId('probe'), labels = byId('fly-labels');
  const dialog = byId('catalog-search') as HTMLDialogElement;
  const input = byId('search-input') as HTMLInputElement;
  const results = byId('search-results'), status = byId('search-status');
  const fallback = byId('share-fallback') as HTMLInputElement;
  const localFile = location.protocol === 'file:';
  if (localFile) {
    // 离线复制不能带上用户的本机目录。另一台电脑可在搜索框输入同一个定位码。
    const share = byId('pick-share');
    share.querySelector('span')!.textContent = '复制定位码';
    share.title = '复制对象定位码';
    share.setAttribute('aria-label', share.title);
    const modelShare = byId('model-share');
    modelShare.title = '复制部件定位码';
    modelShare.setAttribute('aria-label', modelShare.title);
    fallback.setAttribute('aria-label', '手动复制定位码');
    input.placeholder = '天宫、ISS、编目号或粘贴定位码';
  }
  const model = byId('object-model') as HTMLCanvasElement;
  const pick = createPicker();
  const targets = new Map<number, Target>();
  const at = (i: number, fragment: boolean) => {
    const id = fragment ? debris.points[i * debris.meta.stride + debris.offset.noradId]
      : catalog[i * meta.stride + offset.noradId];
    return { id, index: i, fragment };
  };
  for (const fragment of [false, true]) {
    const length = fragment ? debris.meta.total : meta.count;
    for (let i = 0; i < length; i++) {
      const t = at(i, fragment);
      targets.set(t.id, t);
    }
  }
  let names: string[] = [];
  let namesPending = false;
  let selected: Target | null = null;
  const selectedPosition = new THREE.Vector3();
  let renderer: ReturnType<typeof createMiniature> | undefined;
  let track: ReturnType<typeof makeTrack> | null = null;
  let selectedOrbit: Orbit | null = null;
  let refocusWhenReady = false;
  const planeButton = byId('pick-plane') as HTMLButtonElement;
  let velocities: Float32Array | undefined;
  let paths = true;
  const category = (t: Target) => catalog[t.index * meta.stride + offset.category];
  const group = (t: Target) => debris.meta.groups[debris.points[t.index * debris.meta.stride + debris.offset.groupId]];
  const name = (t: Target) => featured.get(t.id)?.[0] || (t.fragment ? group(t).label : names[t.index]) || `编目号 ${t.id}`;
  const kind = (t: Target) => t.fragment ? '事件碎片' : meta.categoryLabels[category(t)] ?? '未分类';
  const targetLayer = (t: Target) => t.fragment ? debrisLayer : layer;
  const position = (t: Target) => new THREE.Vector3().fromBufferAttribute(targetLayer(t).geometry.attributes.position, t.index);
  const included = (t: Target) => targetLayer(t).points.visible && targetLayer(t).accepts(t.index);
  const compare = () => explore.active && explore.view.compare;
  const leftHalf = (x: number) => x < Math.round(explore.view.wipe * innerWidth);
  function ensureNames() {
    if (names.length || namesPending) return;
    namesPending = true;
    void loadCatalogNames().then(table => {
      if (table.length !== meta.count) throw new Error('名称表和编目数量不一致');
      names = table;
      if (selected) title.textContent = name(selected);
    }).catch(() => message('名称表不可用，仍可按编目号查询。')).finally(() => {
      namesPending = false;
      if (dialog.open) search();
    });
  }

  function orbit(t: Target) {
    if (!velocities) return null;
    const r = new THREE.Vector3().fromArray(t.fragment ? opts.dPositions : opts.positions, t.index * 3);
    const v = new THREE.Vector3().fromArray(velocities, (t.index + (t.fragment ? meta.count : 0)) * 3);
    return osculatingOrbit(r, v);
  }
  function makeTrack(o: Orbit, color: number, opacity: number) {
    const line = new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(o.points),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    scene.add(line);
    return line;
  }
  function clearTrack() {
    if (!track) return;
    scene.remove(track);
    track.geometry.dispose();
    track.material.dispose();
    track = null;
  }
  const examples: { pos: THREE.Vector3; button: HTMLButtonElement; line: ReturnType<typeof makeTrack> }[] = [];
  function addExample(id: number, label: string, color: number) {
    const t = targets.get(id);
    if (!t) return;
    const o = orbit(t);
    if (!o) return;
    const button = document.createElement('button');
    button.style.setProperty('--orbit-color', `#${color.toString(16)}`);
    button.textContent = label;
    const altitude = document.createElement('span');
    altitude.textContent = `${Math.round(o.altitude)} km`;
    button.append(altitude);
    button.addEventListener('click', () => locate(id));
    labels.append(button);
    const line = makeTrack(o, color, .64);
    line.visible = false;
    examples.push({ pos: position(t), button, line });
  }
  void loadVelocities(meta.count + debris.meta.total).then(table => {
    velocities = table;
    addExample(25544, '国际空间站', 0xffbf70);
    addExample(20580, '哈勃望远镜', 0x81e9ff);
    if (selected) {
      showOrbit(selected);
      if (refocusWhenReady && !rig.isUserDriving) rig.focusObject(selectedPosition, selectedOrbit);
    }
  }).catch(() => {
    byId('orbit-description').textContent = '速度表不可用，仅显示编目读数。';
    message('轨道曲线暂不可用，仍可查看位置与编目。');
  });

  function row(key: string, value: string) {
    const dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = key;
    dd.textContent = value;
    const pair = document.createElement('div');
    pair.append(dt, dd);
    rows.append(pair);
  }
  function showOrbit(t: Target) {
    clearTrack();
    const i = t.index, d = i * debris.meta.stride, c = i * meta.stride;
    const o = orbit(t);
    selectedOrbit = o;
    planeButton.disabled = !o;
    rows.replaceChildren();
    const altitude = (position(t).length() - 1) * RADIUS_KM;
    row('快照高度', `${altitude.toFixed(1)} km`);
    row('根数近地点', `${(t.fragment ? debris.points[d + debris.offset.perigeeKm] : catalog[c + offset.perigeeKm]).toFixed(1)} km`);
    if (t.fragment) {
      row('远地点高度', `${debris.points[d + debris.offset.apogeeKm].toFixed(1)} km`);
      row('事件日期', group(t).event);
    } else {
      row('轨道类型', orbitNames[catalog[c + offset.orbitClass]] || '其他');
      row('发射年份', String(catalog[c + offset.launchYear] || '未记录'));
    }
    if (o) {
      row('惯性速度', `${o.speed.toFixed(2)} km/s`);
      row('轨道倾角', `${o.inclination.toFixed(2)}°`);
      row('绕行周期', `${o.period.toFixed(1)} 分钟`);
      track = makeTrack(o, 0xffbe67, .97);
    } else if (t.fragment) row('轨道倾角', `${debris.points[d + debris.offset.inclDeg].toFixed(2)}°`);
    if (velocities) byId('orbit-description').textContent = o
      ? '平均根数近地点可略高于快照高度。轨道线和周期为二体近似。' : '当前状态无法拟合闭合轨道。';
  }
  function setView(view = '') {
    if (!selected) return;
    const hash = `#object-${selected.id}${view ? `/${view}` : ''}`;
    if (location.hash !== hash) history.replaceState(null, '', hash);
    fallback.hidden = true;
    byId('model-share-result').textContent = '';
  }
  let request = 0;
  async function showModel(t: Target, view?:string) {
    const revision = ++request;
    const shape = featured.get(t.id)?.[1] ?? (t.fragment || category(t) === 3 ? 'fragment' : category(t) === 2 ? 'stage' : 'satellite');
    const figure = byId('model-figure');
    figure.hidden = true;
    try {
      const module = await import('./miniature');
      if (selected !== t || revision !== request) return;
      figure.hidden = false;
      renderer ??= module.createMiniature(model, value => {
        if (modelDialog.open) setView(value);
      });
      byId('model-caption').textContent = renderer.show(shape);
      if (view) {
        enlarge(true);
        if (!renderer.restore(view)) byId('model-hint').textContent = '该模型没有这个部件，已显示整体。';
      }
    } catch {
      if (selected === t && revision === request) {
        setView();
        figure.hidden = true;
        message('三维模型暂不可用，轨道读数仍可查看。');
      }
    }
  }
  function enlarge(on: boolean) {
    if (modelDialog.open === on) return;
    document.body.classList.toggle('model-large', on);
    byId('pick-close').setAttribute('aria-label',on ? '返回读数卡' : '关闭读数卡');
    setView(on ? 'model' : '');
    if (on) {
      details.scrollTop = 0;
      modelDialog.append(card);
      modelDialog.showModal();
      card.scrollTop = 0;
      model.focus({ preventScroll: true });
    } else {
      modelDialog.close();
      modelDialog.after(card);
      renderer?.reset();
      if (selected) byId('model-expand').focus({ preventScroll: true });
    }
    setIcon(byId('model-expand'), on ? 'arrows-in' : 'arrows-out', on ? '收起模型' : '放大模型');
  }
  modelDialog.oncancel = e => { e.preventDefault(); enlarge(false); };
  modelDialog.onclick = e => { if (e.target === modelDialog) enlarge(false); };
  byId('model-expand').onclick = () => enlarge(!document.body.classList.contains('model-large'));
  function close() {
    if (!selected) return;
    selected = null;
    selectedOrbit = null;
    for (const cloud of [layer, pastLayer, debrisLayer]) cloud.setInspecting(false);
    clearTrack();
    marker.hidden = card.hidden = true;
    enlarge(false);
    document.body.classList.remove('has-selection');
    if (location.hash.startsWith('#object-')) history.replaceState(null, '', `#${opts.step()}`);
  }
  // 旋转设备或改变窗口宽度后也应为已选对象让出球面视野。
  const singleSidebar = matchMedia('(min-width: 761px) and (max-width: 1249px)');
  function fitSidebar() {
    if (explore.active && singleSidebar.matches) explore.setFolded(true);
  }
  singleSidebar.addEventListener('change', () => { if (selected) fitSidebar(); });
  function select(t: Target, focus: boolean, view?:string) {
    if (modelDialog.open) enlarge(false);
    opts.setSpin(false);
    fitSidebar();
    selected = t;
    for (const cloud of [layer, pastLayer, debrisLayer]) cloud.setInspecting(true);
    selectedPosition.copy(position(t));
    card.hidden = false;
    card.scrollTop = details.scrollTop = 0;
    document.body.classList.add('has-selection');
    fallback.hidden = probe.hidden = true;
    title.textContent = name(t);
    byId('pick-kind').textContent = `${kind(t)}  ·  NORAD ${t.id}`;
    ensureNames();
    showOrbit(t);
    setView(view);
    void showModel(t,view);
    refocusWhenReady = focus && !velocities;
    if (focus) {
      rig.focusObject(selectedPosition, selectedOrbit);
      byId('pick-close').focus({ preventScroll: true });
    }
    byId('sr-status').textContent = `已选中${name(t)}，编目号 ${t.id}。自转已暂停。`;
  }
  function locate(id: number, view?: string) {
    const t = targets.get(id);
    if (!t) { message('当前快照中没有这个编目号。'); return; }
    dialog.close();
    explore.open();
    if (compare()) explore.toggleCompare();
    if (!included(t)) {
      explore.resetFilters();
      message('已重置筛选，显示所选对象。');
    }
    select(t, true, view);
  }
  function orient(faceOn: boolean) {
    if (!selected) return;
    if (!explore.active || compare()) locate(selected.id);
    opts.setSpin(false);
    rig.focusObject(selectedPosition, selectedOrbit, faceOn);
    byId('sr-status').textContent = faceOn ? '正在正视轨道面，可拖动地球查看其他角度。' : '已定位快照中的目标。';
  }
  byId('pick-focus').onclick = () => orient(false);
  planeButton.onclick = () => orient(true);
  byId('pick-close').onclick = () => modelDialog.open ? enlarge(false) : close();
  byId('station-open').onclick = () => locate(48274);
  byId('model-share').onclick = byId('pick-share').onclick = async () => {
    const url = new URL(location.href);
    url.searchParams.delete('qa');
    const status = byId('model-share-result');
    try {
      await navigator.clipboard.writeText(localFile ? url.hash : url.href);
      if (location.hash !== url.hash) return;
      fallback.hidden = true;
      const note = localFile ? '已复制定位码，粘贴到作品的搜索框即可打开。'
        : modelDialog.open ? '已复制模型链接' : '已复制这个对象的链接。';
      if (modelDialog.open) status.textContent = note;
      else message(note);
    } catch {
      if (location.hash !== url.hash) return;
      const note = localFile ? '复制下方定位码，粘贴到作品的搜索框即可打开。' : '请手动复制下方链接';
      if (modelDialog.open) status.textContent = note;
      else message(note);
      fallback.hidden = false;
      fallback.value = localFile ? url.hash : url.href;
      fallback.select();
    }
  };

  // 搜索只访问本地数据。先精确匹配编号，再按名称或常用别名匹配。
  const normalize = (s: string) => s.toLowerCase().replace(/[\s()_-]/g, '');
  function search() {
    const anchor = parseObjectAnchor(input.value);
    const query = normalize(input.value);
    const list: Target[] = [];
    let total = 0;
    if (anchor) {
      const t = targets.get(anchor.id);
      if (t) list.push(t);
      status.textContent = t ? '打开定位码对应的视图' : '当前快照中没有这个编目号。';
    } else if (!query) {
      for (const id of featured.keys()) {
        const t = targets.get(id);
        if (t) list.push(t);
      }
      const example = targets.get(69095);
      if (example) list.push(example);
      list.push(at(0, true));
      status.textContent = '推荐观察';
    } else {
      const number = /^\d+$/.test(query);
      // 特殊对象的常用名优先，例如 ISS 在 MISSION 和 ISS OBJECT 之前。
      const featuredMatch = [...featured].find(([, [label, , aliases]]) =>
        normalize(label).includes(query) || aliases.split(' ').some(alias => normalize(alias) === query));
      const exact = number ? targets.get(Number(query)) : featuredMatch && targets.get(featuredMatch[0]);
      if (exact) { list.push(exact); total++; }
      for (const t of targets.values()) {
        if (t === exact) continue;
        const match = number ? String(t.id).startsWith(query) :
          normalize(`${name(t)} ${featured.get(t.id)?.[2] ?? ''} ${t.fragment ? '' : names[t.index] ?? ''}`).includes(query);
        if (!match) continue;
        if (list.length < 32) list.push(t);
        total++;
      }
      status.textContent = total ? `找到 ${total.toLocaleString()} 个对象${total > list.length ? '，显示前 32 个，请细化关键词' : ''}`
        : namesPending ? '正在载入名称表…' : '没有匹配项，试试英文名称或编目号。';
    }
    results.replaceChildren();
    for (const t of list) {
      const button = document.createElement('button');
      const text = document.createElement('span');
      text.textContent = `NORAD ${t.id}`;
      button.textContent = name(t);
      button.append(text);
      button.onclick = () => locate(t.id, anchor?.view);
      results.append(button);
    }
    results.scrollTop = 0;
  }
  function openSearch() {
    ensureNames();
    input.value = '';
    search();
    dialog.showModal();
    input.focus();
  }
  byId('search-open').onclick = openSearch;
  byId('search-close').onclick = () => dialog.close();
  input.oninput = search;
  input.onkeydown = e => {
    if (e.isComposing) return;
    if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button')?.click(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); results.querySelector('button')?.focus(); }
  };
  results.onkeydown = e => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const button = (e.target as HTMLElement).closest('button');
    const next = e.key === 'ArrowDown' ? button?.nextElementSibling : button?.previousElementSibling ?? input;
    if (next instanceof HTMLElement) next.focus();
  };
  window.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || dialog.open || modelDialog.open || opts.touring() || e.defaultPrevented) return;
    if (e.key === '/' && !(e.target instanceof HTMLInputElement)) {
      e.preventDefault();
      openSearch();
    } else if (e.key === 'Escape' && !e.defaultPrevented) {
      if (selected) close();
      else explore.close();
    }
  });

  function hit(x: number, y: number, radius: number) {
    const split = compare(), left = split && leftHalf(x);
    const visible = left ? pastLayer : layer;
    const a = layer.points.visible ? pick(visible, rig.camera, x, y, radius, split ? sx => leftHalf(sx) === left : undefined) : null;
    const b = !split && debrisLayer.points.visible ? pick(debrisLayer, rig.camera, x, y, radius) : null;
    if (b && (!a || b.distance2 < a.distance2)) return at(b.index, true);
    return a ? at(a.index, false) : null;
  }
  let hover: { x: number; y: number } | null = null;
  canvas.addEventListener('pointermove', e => {
    if (e.buttons || e.pointerType !== 'mouse' || opts.touring()) return;
    hover = { x: e.clientX, y: e.clientY };
  });
  function clearHover() { hover = null; probe.hidden = true; }
  canvas.addEventListener('pointerleave', clearHover);
  canvas.addEventListener('pointerdown', clearHover);
  canvas.addEventListener('click', e => {
    if (rig.lastDragDistance > 5 || opts.touring() || e.detail > 1) return;
    const t = hit(e.clientX, e.clientY, (e as PointerEvent).pointerType === 'touch' ? 17 : 8);
    if (t) select(t, false);
    else close();
  });
  const projected = new THREE.Vector3();
  function project(pos: THREE.Vector3, node: HTMLElement, example = false) {
    projected.copy(pos).project(rig.camera);
    const x = (projected.x + 1) * innerWidth / 2, y = (1 - projected.y) * innerHeight / 2;
    const outside = projected.z < -1 || projected.z > 1 || x < 0 || x > innerWidth || y < 0 || y > innerHeight;
    const compact = innerWidth <= 760;
    if (example) node.classList.toggle('backward', x > innerWidth - (compact ? 146 : 188));
    const blocked = example ? x < innerWidth * (compact ? .10 : .37) || x > innerWidth - 50 || y < 105 || y > innerHeight * (compact ? .49 : .84)
      : compare() && leftHalf(x) && selected && !pastLayer.accepts(selected.index);
    node.hidden = !!(outside || blocked || eclipsed(rig.camera.position, pos.x, pos.y, pos.z));
    if (!node.hidden) node.style.transform = `translate3d(${x.toFixed(1)}px,${y.toFixed(1)}px,0)`;
  }
  return {
    close, locate,
    setPaths(show: boolean) { paths = show; },
    update() {
      if (hover) {
        const {x,y} = hover;
        hover = null;
        const t = hit(x,y,6);
        probe.hidden = !t;
        if (t) {
          byId('probe-label').textContent = `${name(t)} · ${t.id}`;
          probe.style.left = `${Math.min(x + 14, innerWidth - probe.offsetWidth - 12)}px`;
          probe.style.top = `${y + 14}px`;
        }
      }
      const cover = paths && !explore.active && !selected && opts.step() === 'intro' && scrollY < innerHeight * .28;
      labels.hidden = !cover;
      for (const ex of examples) {
        ex.line.visible = cover;
        if (cover) project(ex.pos, ex.button, true);
      }
      if (selected) {
        if (!included(selected)) { close(); return; }
        project(selectedPosition, marker);
      }
    },
  };
}
