import * as THREE from 'three';
import { SCENE_EARTH_RADIUS } from './globe';

/**
 * 相机机位。
 *
 * 用球坐标描述：方位角（绕极轴）、仰角、视距。这样章节之间的镜头变化
 * 都可以表达成这几个标量的插值，不需要处理位置向量的万向节问题。
 * 视距以地球半径为单位，便于内容层用「几倍地球半径」的方式描述取景。
 */
export interface CameraPose {
  /** 方位角（弧度）。0 = 正对本初子午线方向 */
  azimuth: number;
  /** 仰角（弧度）。0 = 赤道面高度，PI/2 = 正上方俯视 */
  elevation: number;
  /** 视距，单位：地球半径 */
  distance: number;
  /**
   * 画面横向偏移，单位：视口半宽的比例。
   * 正值把地球推向画面右侧，为左侧的文字栏让出净空。
   * 这是相机取景，不动地球本身的位置，因此不会影响任何数据。
   */
  screenShift?: number;
  cover?: boolean;
}

/** 交互式相机：滚动驱动 + 手动拖拽，两者可随时接管。 */
export interface CameraRig {
  camera: THREE.PerspectiveCamera;
  /** 由滚动叙事写入：目标机位 */
  setPose(pose: CameraPose): void;
  focusObject(position: THREE.Vector3, orbit?: { planeNormal: THREE.Vector3; apoapsisRadius: number } | null, faceOn?: boolean): void;
  pauseSpin(paused: boolean): void;
  /** 写入自动旋转量（弧度/秒），0 = 停止 */
  setSpin(radPerSec: number): void;
  /** 每帧调用 */
  update(dt: number): void;
  /** 当前实际视距（地球半径倍数），供读数使用 */
  get distance(): number;
  /** 用户是否正在手动操作 */
  get isUserDriving(): boolean;
  /**
   * 上一次按下到抬起之间指针移动的总距离（像素）。
   *
   * 为什么要暴露这个数：画布上同时有两种点击语义，「拖一下转视角」与
   * 「点一个点看它是谁」。两者的区分只能靠位移：位移小到阈值以内才算点击。
   * 这个判断必须由相机提供，因为只有它在跟踪位移。
   */
  get lastDragDistance(): number;
  /** 把当前机位写回目标，用于用户操作后避免镜头跳回 */
  commitUserPose(): void;
  /** 重置手动偏移 */
  releaseUserControl(): void;
  /**
   * 自由探索模式。
   *
   * 打开后不做「停手 2.5 秒缓缓回叙事机位」的收拢：探索时读者转到的角度
   * 与缩放就是他想看的画面，镜头自己漂回去会让操作像没生效。
   */
  setFreeMode(enabled: boolean): void;
  /**
   * 普通滚轮直接缩放（不需要 Shift / Ctrl）。
   *
   * 只在自由探索里打开：叙事页的滚轮必须留给页面滚动，
   * 否则读者无法继续往下读。
   */
  setWheelZoom(enabled: boolean): void;
  /** 按倍率缩放（<1 拉近，>1 拉远），供探索面板的按钮使用 */
  zoomBy(factor: number): void;
  /** 视角归位：撤掉旋转与缩放偏移，回到当前场景机位 */
  resetView(): void;
  /**
   * 告诉相机：视口底部有这么多像素被面板占掉了，球体不要压在上面。
   *
   * 为什么由外部告知而不是相机自己测：占用高度只有 DOM 知道，
   * 而相机是纯数学层。面板收起、换仪器、窗口缩放都会改变这个数，
   * 调用方在这些时刻各报一次即可，相机每帧只做一次换算。
   */
  setBottomInset(px: number): void;
}

export function createCameraRig(
  canvas: HTMLCanvasElement,
  aspect: number
): CameraRig {
  const camera = new THREE.PerspectiveCamera(38, aspect, 0.005, 4000);

  // 目标机位与当前机位分离：滚动只改目标值，渲染用当前值追赶。
  // 这样章节切换是平滑的，不会因为滚动速度突变而跳动。
  const target: Required<CameraPose> = { azimuth: -1.88, elevation: 0.38, distance: 4.78, screenShift: 0.32, cover: true };
  const current: Required<CameraPose> = { azimuth: -1.88, elevation: 0.38, distance: 4.78, screenShift: 0.32, cover: true };
  /** 由底部净空推出的抬升量，单独缓动，保证收起面板时球是滑回去的 */
  let lift = 0;
  let paused = false;
  let initial = true;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');

  let spin = 0;
  let spinAccum = 0;
  /**
   * 平滑后的旋转速率。
   *
   * 直接用 spin 会在按下瞬间把画面「钉住」，抬起瞬间又突然开始转，
   * 两次都是速度阶跃。这里让实际速率以较高时间常数追上目标值，
   * 停与启都只有几十毫秒，读者感觉不到，但画面不会顿一下。
   */
  let spinRate = 0;

  /**
   * 视口底部被面板占掉的高度（像素）。
   *
   * 球体的纵向构图由它决定：净空越大，球心越往上抬。这样不论当前
   * 挂的是哪一台仪器、面板有多高、读者有没有把它收起来，球体都尽量
   * 避开面板，而不是被压掉一截。面板收起后净空变小，球自己落回来。
   */
  let bottomInsetPx = 0;

  /**
   * 由底部净空换算球体的抬升量（单位：视口半高）。
   *
   * 不做成「把球完整抬到面板之上」：视距最近的那几个场景里球本身就比
   * 视口高，硬抬会把球顶出画面。这里用一条有上限的曲线，抬到一定程度
   * 就停，宁可让面板压住球的下缘一小块，也不破坏构图。
   */
  function liftFromInset(): number {
    const H = window.innerHeight;
    if (H <= 0) return 0;
    // 扣掉底部仪表条与安全间距：面板低于这个高度时不需要抬。
    const free = bottomInsetPx - 140;
    if (free <= 0) return 0;
    return Math.min(0.16, (free / H) * 0.34);
  }

  // 用户手动操作的增量，叠加在滚动驱动的机位之上
  const userOffset = { azimuth: 0, elevation: 0, zoom: 1 };
  const userTarget = { azimuth: 0, elevation: 0, zoom: 1 };
  let userActive = false;
  let dragging = false;
  let freeMode = false;
  let wheelZoom = false;
  let lastX = 0;
  let lastY = 0;
  let dragDistance = 0;
  let settleTimer = 0;

  const minDistance = SCENE_EARTH_RADIUS * 1.22;
  // 最远样本在约 58 个地球半径之外，小屏俯视整条轨道还要留出取景距离。
  const maxDistance = SCENE_EARTH_RADIUS * 900;
  let focusRadius = 1;

  const pointers = new Map<number, { x: number; y: number }>();
  function pinchDistance() {
    const [a, b] = [...pointers.values()];
    return Math.max(1, Math.hypot(a.x-b.x, a.y-b.y));
  }
  const onPointerDown = (e: PointerEvent) => {
    if (e.button !== 0 || pointers.size >= 2) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragging = userActive = true;
    lastX = e.clientX;
    lastY = e.clientY;
    dragDistance = pointers.size === 1 ? 0 : 10;
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('is-grabbing');
  };
  const onPointerMove = (e: PointerEvent) => {
    const pointer = pointers.get(e.pointerId);
    if (!pointer) return;
    const pinch = pointers.size === 2 ? pinchDistance() : 0;
    pointer.x = e.clientX;
    pointer.y = e.clientY;
    settleTimer = 0;
    if (pinch) {
      userTarget.zoom = THREE.MathUtils.clamp(userTarget.zoom * pinch / pinchDistance(), .28, 6);
      return;
    }
    const dx = e.clientX - lastX, dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    dragDistance += Math.abs(dx) + Math.abs(dy);
    userTarget.azimuth -= dx * 0.005;
    userTarget.elevation = THREE.MathUtils.clamp(userTarget.elevation + dy * .004, -3, 3);
  };
  const endDrag = (e: PointerEvent) => {
    if (!pointers.delete(e.pointerId)) return;
    const [remaining] = pointers.values();
    if (remaining) {
      lastX = remaining.x;
      lastY = remaining.y;
      return;
    }
    dragging = false;
    canvas.classList.remove('is-grabbing');
  };

  const onWheel = (e: WheelEvent) => {
    // 自由探索：普通滚轮就是缩放，滚轮不再传递给页面（页面此时已锁滚动）。
    // 叙事模式：只拦截落在画布上的滚轮，需要缩放时按住 Shift 或 Ctrl，
    // 避免与滚动叙事冲突。
    if (!wheelZoom && !e.shiftKey && !e.ctrlKey) return;
    e.preventDefault();
    userActive = true;
    let factor: number;
    if (wheelZoom) {
      // 触控板的 deltaY 可能很小，按 deltaMode 归一后走指数曲线：
      // 轻推是一小步，重滚是一大步，缩放不会一顿一顿。
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
      const delta = Math.max(-120, Math.min(120, e.deltaY * unit));
      factor = Math.exp(delta * 0.0012);
    } else {
      // 叙事模式的 Shift/Ctrl 缩放保持原样：一格一档，避免误触改变构图。
      factor = 1 + Math.sign(e.deltaY) * 0.09;
    }
    userTarget.zoom = Math.max(0.28, Math.min(6, userTarget.zoom * factor));
    settleTimer = 0;
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('dblclick', () => {
    // 双击归位：回到滚动叙事给定的机位
    userTarget.azimuth = 0;
    userTarget.elevation = 0;
    userTarget.zoom = 1;
    settleTimer = 0;
  });

  // 画布要能拿到焦点，键盘操作才有落点。tabIndex 在这里设而不是写在
  // HTML 上：canvas 默认不可聚焦，忘了设的话下面这段键盘处理永远不触发。
  canvas.tabIndex = 0;
  canvas.setAttribute(
    'aria-label',
    '三维轨道场景。方向键旋转视角，加减号缩放，0 键复位；用 Tab 切到右侧仪器可筛选对象。'
  );

  /**
   * 键盘操作。
   *
   * 拖拽与滚轮是鼠标手势，键盘与辅助技术用户没有任何入口能改动视角，
   * 而「这个球可以转」本身是作品的主要交互之一。方向键一次转 7°、
   * Shift 加速到 22°；+ / − 缩放；0 或 Home 归位。
   * 键盘接手时同样置 userActive，于是松手 2.5 秒后镜头会缓缓回到叙事机位，
   * 不会把视角永远留在读者随手转到的位置。
   */
  canvas.addEventListener('keydown', (e) => {
    const key = e.key;
    const big = e.shiftKey;
    const azStep = big ? 0.38 : 0.12;
    const elStep = big ? 0.3 : 0.1;
    let handled = true;
    switch (key) {
      case 'ArrowLeft':
        userTarget.azimuth += azStep;
        break;
      case 'ArrowRight':
        userTarget.azimuth -= azStep;
        break;
      case 'ArrowUp':
        userTarget.elevation = Math.max(-1.45, Math.min(1.45, userTarget.elevation + elStep));
        break;
      case 'ArrowDown':
        userTarget.elevation = Math.max(-1.45, Math.min(1.45, userTarget.elevation - elStep));
        break;
      case '+':
      case '=':
        userTarget.zoom = Math.max(0.28, Math.min(6, userTarget.zoom * 0.9));
        break;
      case '-':
      case '_':
        userTarget.zoom = Math.max(0.28, Math.min(6, userTarget.zoom * 1.1));
        break;
      case '0':
      case 'Home':
        userTarget.azimuth = 0;
        userTarget.elevation = 0;
        userTarget.zoom = 1;
        break;
      default:
        handled = false;
    }
    if (!handled) return;
    e.preventDefault();
    userActive = true;
    settleTimer = 0;
  });

  const origin = new THREE.Vector3();
  let viewDistance = 4.78;

  function update(dt: number) {
    // 自动旋转：让静止的点云与地表参考系的关系可见。
    // 但读者按住拖动时暂停：点云与地球一起转是同一套刚体，
    // 手上正在对位，画面自己还在漂会让人觉得「拖不住」。
    // 松手后按 3 倍时间常数缓慢恢复，不出现速度突变。
    if (paused) spinRate = 0;
    else spinRate += ((dragging ? 0 : spin) - spinRate) * (1 - Math.exp(-dt * (dragging ? 18 : 1.6)));
    spinAccum += spinRate * dt;

    // 用户增量向目标缓动
    const k = reduced.matches ? 1 : 1 - Math.exp(-dt * 9);
    userOffset.azimuth += (userTarget.azimuth - userOffset.azimuth) * k;
    userOffset.elevation += (userTarget.elevation - userOffset.elevation) * k;
    userOffset.zoom += (userTarget.zoom - userOffset.zoom) * k;

    // 手动操作停止 2.5 秒后，自动缓缓回到叙事机位。
    // 自由探索里不做收拢：读者转到的角度与缩放就是他要看的画面。
    if (userActive && !dragging && !freeMode) {
      settleTimer += dt;
      if (settleTimer > 2.5) {
        userTarget.azimuth *= 1 - Math.min(1, dt * 0.7);
        userTarget.elevation *= 1 - Math.min(1, dt * 0.7);
        userTarget.zoom += (1 - userTarget.zoom) * Math.min(1, dt * 0.5);
        if (
          Math.abs(userTarget.azimuth) < 0.002 &&
          Math.abs(userTarget.elevation) < 0.002 &&
          Math.abs(userTarget.zoom - 1) < 0.002
        ) {
          userTarget.azimuth = 0;
          userTarget.elevation = 0;
          userTarget.zoom = 1;
          userActive = false;
        }
      }
    }

    // 当前机位追赶目标机位。时间常数让镜头有质量感，不会瞬移。
    const follow = reduced.matches || initial ? 1 : 1 - Math.exp(-dt * 4);
    initial = false;
    // 沿最短方向转到新目标。小屏给文字、工具和球各自留出空间。
    const delta = target.azimuth - current.azimuth;
    current.azimuth += Math.atan2(Math.sin(delta), Math.cos(delta)) * follow;
    current.elevation += (target.elevation - current.elevation) * follow;
    const w = window.innerWidth, h = window.innerHeight;
    const narrow = w <= 760;
    let shift = target.screenShift, vertical = liftFromInset();
    let distance = target.distance;
    if (target.cover || freeMode) {
      const selected = freeMode && document.body.classList.contains('has-selection');
      const folded = freeMode && document.body.classList.contains('filters-folded');
      const shortSideView = selected && !narrow && h <= 620;
      // 给筛选面板和对象卡留出空间，正视轨道时圆周也在可见区域内。
      const edge = THREE.MathUtils.clamp(w * .036, 24, 80);
      const available = w < 1250 ? w - 440 : w - 2*(Math.max(340, Math.min(.24*w,384)) + edge + 16);
      const diameter = narrow
        ? Math.min(w*.78, h*(selected ? .355 : freeMode && !folded ? .305 : .39))
        : Math.min(w*.49, h*.695, selected ? available : w, shortSideView ? Math.max(100, h - 112) : h);
      const fit = Math.hypot(1, h / (Math.tan(camera.fov * Math.PI / 360) * diameter));
      distance = Math.max(distance, fit * (selected ? focusRadius : 1));
      if (narrow) {
        shift = 0;
        vertical = freeMode ? (selected ? .39 : folded ? .12 : .45) : .36;
      } else if (freeMode) {
        shift = selected ? (w < 1250 ? -355/w : 0) : folded ? 0 : Math.max(.19, 300/w);
        if (shortSideView) vertical = -64/h;
      }
    } else if (narrow) {
      vertical = .38;
      distance *= Math.max(1, h / w * .81);
    }
    viewDistance += (distance - viewDistance) * follow;
    current.screenShift += (shift - current.screenShift) * follow;
    lift += (vertical - lift) * follow;
    const az = current.azimuth + userOffset.azimuth + spinAccum;
    const el = THREE.MathUtils.clamp(current.elevation + userOffset.elevation, -1.565, 1.565);
    const dist = THREE.MathUtils.clamp(viewDistance * userOffset.zoom, minDistance, maxDistance);
    const horizontal = Math.cos(el) * dist;
    camera.position.set(Math.cos(az) * horizontal, Math.sin(el) * dist, Math.sin(az) * horizontal);
    camera.lookAt(origin);
    // 偏轴投影保留圆形轮廓。拾取和标签与 GPU 共用这份投影矩阵。
    camera.setViewOffset(w, h, -w * current.screenShift / 2, h * lift / 2, w, h);
    camera.updateMatrixWorld();
  }

  return {
    camera,
    setPose(pose: CameraPose) {
      target.cover = pose.cover ?? false;
      target.azimuth = pose.azimuth;
      target.elevation = pose.elevation;
      target.distance = pose.distance;
      target.screenShift = pose.screenShift ?? 0;
    },
    focusObject(pos, orbit, faceOn = false) {
      // 从径向朝轨道法线倾斜，避免轨道投影退化成穿过地心的直线。
      // 正视轨道时按远地点取景，窄屏和桌面共用上面的视口适配逻辑。
      const direction = pos.clone().normalize();
      if (orbit) {
        if (faceOn) direction.copy(orbit.planeNormal);
        else direction.addScaledVector(orbit.planeNormal, .68).normalize();
      }
      focusRadius = faceOn && orbit ? orbit.apoapsisRadius : pos.length();
      userActive = false;
      spinAccum = spinRate = 0;
      userTarget.azimuth = userOffset.azimuth = 0;
      userTarget.elevation = userOffset.elevation = 0;
      userTarget.zoom = userOffset.zoom = 1;
      target.azimuth = Math.atan2(direction.z, direction.x);
      target.elevation = Math.atan2(direction.y, Math.hypot(direction.x, direction.z));
      target.distance = Math.max(4.5, focusRadius * 3.65);
    },
    pauseSpin(v) { paused = v; },
    setSpin(v: number) {
      spin = v;
    },
    update,
    get distance() {
      return camera.position.length() / SCENE_EARTH_RADIUS;
    },
    get isUserDriving() {
      return userActive;
    },
    get lastDragDistance() {
      return dragDistance;
    },
    commitUserPose() {
      userTarget.azimuth = userOffset.azimuth;
      userTarget.elevation = userOffset.elevation;
      userTarget.zoom = userOffset.zoom;
    },
    releaseUserControl() {
      userActive = false;
      userTarget.azimuth = 0;
      userTarget.elevation = 0;
      userTarget.zoom = 1;
      userOffset.azimuth = 0;
      userOffset.elevation = 0;
      userOffset.zoom = 1;
    },
    setFreeMode(v: boolean) {
      freeMode = v;
      // 进入探索时把手动增量归零，机位从当前场景的构图开始，
      // 而不是把上一章节残留的旋转叠加上去。
      if (v) {
        userActive = false;
        userTarget.azimuth = 0;
        userTarget.elevation = 0;
        userTarget.zoom = 1;
        userOffset.azimuth = 0;
        userOffset.elevation = 0;
        userOffset.zoom = 1;
      }
    },
    setWheelZoom(v: boolean) {
      wheelZoom = v;
    },
    zoomBy(factor: number) {
      userActive = true;
      userTarget.zoom = Math.max(0.28, Math.min(6, userTarget.zoom * factor));
      settleTimer = 0;
    },
    resetView() {
      // 复位是一次明确的「回到全景」操作，允许瞬时归位：
      // 自转累积的角度与旋转偏移一起清掉，否则转了一分钟后「复位」
      // 只会回到当前自转相位，看起来像没生效。
      focusRadius = 1;
      if (freeMode) {
        target.azimuth = -1.88;
        target.elevation = .38;
        target.distance = 4.78;
      }
      spinRate = 0;
      spinAccum = 0;
      userActive = false;
      userTarget.azimuth = 0;
      userTarget.elevation = 0;
      userTarget.zoom = 1;
      userOffset.azimuth = 0;
      userOffset.elevation = 0;
      userOffset.zoom = 1;
      settleTimer = 0;
    },
    setBottomInset(px) {
      bottomInsetPx = Math.max(0, px);
    },
  };
}
