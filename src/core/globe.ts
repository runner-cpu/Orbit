import { atmosphere, earthMaterial } from './earthMaterial';
import * as THREE from 'three';
import { resourceUrl } from './resources';

/** 场景尺度：地球半径归一为 1，所有距离按此换算。 */
export const SCENE_EARTH_RADIUS = 1;

/** 地球赤道半径（km），用于把 ECEF 坐标换算到场景尺度。 */
const EARTH_RADIUS_KM = 6378.137;

/** 经度/纬度（度）→ 场景坐标。用于海岸线与经纬网格。 */
export function lonLatToScene(lonDeg: number, latDeg: number, radius = SCENE_EARTH_RADIUS): THREE.Vector3 {
  const lon = (lonDeg * Math.PI) / 180;
  const lat = (latDeg * Math.PI) / 180;
  const cl = Math.cos(lat);
  // ECEF: X 指向本初子午线与赤道交点，Y 指向东经 90°，Z 指向北极
  // three（Y 轴朝上）: X = ecefX, Y = ecefZ, Z = -ecefY
  return new THREE.Vector3(
    cl * Math.cos(lon) * radius,
    Math.sin(lat) * radius,
    -cl * Math.sin(lon) * radius
  );
}

/** 地固坐标（km）→ 场景坐标。点云与地球使用同一套换算。 */
export function ecefKmToScene(x: number, y: number, z: number): THREE.Vector3 {
  const s = SCENE_EARTH_RADIUS / EARTH_RADIUS_KM;
  return new THREE.Vector3(x * s, z * s, -y * s);
}

interface CoastlinePayload {
  source: string;
  boundaryCount: number;
  lines: number[][][];
}

/** 球体、地图与地理参考层共用与点云一致的坐标与比例。 */
export interface Globe {
  group: THREE.Group;
  /** 随地球一起自转的层（海岸线、经纬网格、赤道环） */
  spins: THREE.Group;
  /** 不随地球自转的层（大气辉光） */
  static: THREE.Group;
  /** 载入海岸线数据，返回该文件的字节数（用于统计运行时数据量） */
  loadCoastlines(url: string): Promise<number>;
  /** 交互式地层显隐 */
  setReferenceLayersVisible(v: boolean): void;
  setLayer(key: 'relief' | 'clouds' | 'grid', show: boolean): void;
}

export function createGlobe(scene: THREE.Scene): Globe {
  const group = new THREE.Group();
  const spins = new THREE.Group();
  const statics = new THREE.Group();

  const surface = earthMaterial();
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 192, 128), surface);
  spins.add(body);

  // ---------- 经纬网格 ----------
  // 每 15° 一条。用于读出轨道倾角、判断空间方位，也是「仪器感」的主要来源。
  //
  // 合并成单个 LineSegments：若每条线各建一个 Line 对象，光是网格就有 35 次
  // draw call，加上点云与地球本体，首帧开销被无谓地拉高。合并后网格只占一次。
  const graticulePositions: number[] = [];
  const pushLine = (pts: THREE.Vector3[]) => {
    for (let i = 0; i < pts.length - 1; i += 1) {
      graticulePositions.push(pts[i].x, pts[i].y, pts[i].z, pts[i + 1].x, pts[i + 1].y, pts[i + 1].z);
    }
  };

  // 网格色：比海岸线更暗一档，保证海岸线始终是地理参照层里最清楚的一条
  const GRID_COLOR = 0x1d3d55;

  // 经线：每 15° 一条半圆
  for (let lon = -180; lon < 180; lon += 15) {
    const pts: THREE.Vector3[] = [];
    for (let lat = -90; lat <= 90; lat += 3) {
      pts.push(lonLatToScene(lon, lat, SCENE_EARTH_RADIUS * 1.0006));
    }
    pushLine(pts);
  }
  // 纬线：每 15° 一条整圆
  for (let lat = -75; lat <= 75; lat += 15) {
    const pts: THREE.Vector3[] = [];
    for (let lon = -180; lon <= 180; lon += 3) {
      pts.push(lonLatToScene(lon, lat, SCENE_EARTH_RADIUS * 1.0006));
    }
    pushLine(pts);
  }

  const graticuleGeo = new THREE.BufferGeometry();
  graticuleGeo.setAttribute('position', new THREE.Float32BufferAttribute(graticulePositions, 3));
  const graticule = new THREE.LineSegments(
    graticuleGeo,
    // 网格只作方位参照，压到刚好可见：贴近地表观察时，过亮的网格会和点云
    // 混成一片噪点，反而看不清点本身。
    new THREE.LineBasicMaterial({ color: GRID_COLOR, transparent: true, opacity: 0.21, depthWrite: false })
  );
  spins.add(graticule);

  // ---------- 赤道参考环 ----------
  // 比赤道纬线更亮：轨道倾角都以它为基准读数。
  const equatorPts: THREE.Vector3[] = [];
  for (let lon = -180; lon <= 180; lon += 1.5) {
    equatorPts.push(lonLatToScene(lon, 0, SCENE_EARTH_RADIUS * 1.0015));
  }
  const equator = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(equatorPts),
    new THREE.LineBasicMaterial({ color: 0x4a90b8, transparent: true, opacity: 0.8 })
  );
  spins.add(equator);

  // ---------- 海岸线 ----------
  const coastGroup = new THREE.Group();
  coastGroup.name = 'coastlines';
  spins.add(coastGroup);

  statics.add(atmosphere());
  group.add(spins, statics);
  scene.add(group);

  async function loadCoastlines(url: string): Promise<number> {
    const res = await fetch(resourceUrl(url));
    if (!res.ok) throw new Error(`海岸线数据加载失败：HTTP ${res.status}`);
    const text = await res.text();
    const payload = JSON.parse(text) as CoastlinePayload;

    const positions: number[] = [];
    for (const line of payload.lines) {
      // 折线转成两两相连的线段：LineSegments 比多条 Line 少 158 次 draw call
      for (let i = 0; i < line.length - 1; i += 1) {
        const a = lonLatToScene(line[i][0], line[i][1], SCENE_EARTH_RADIUS * 1.0016);
        const b = lonLatToScene(line[i + 1][0], line[i + 1][1], SCENE_EARTH_RADIUS * 1.0016);
        positions.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    const mat = new THREE.LineBasicMaterial({
      color: 0x85c9ed,
      depthWrite: false,
      transparent: true,
      opacity: 0.26,
    });
    coastGroup.add(new THREE.LineSegments(geo, mat));
    return new TextEncoder().encode(text).byteLength;
  }

  let reference = true;
  let grid = false;
  function setReferenceLayersVisible(v: boolean) {
    reference = v;
    graticule.visible = equator.visible = coastGroup.visible = grid || (!surface.uniforms.relief.value && v);
  }
  function setLayer(key: 'relief' | 'clouds' | 'grid', show: boolean) {
    if (key === 'grid') grid = show;
    else surface.uniforms[key].value = show;
    setReferenceLayersVisible(reference);
  }
  document.addEventListener('orbit:map-error', () => setReferenceLayersVisible(reference));
  setReferenceLayersVisible(true);
  return { group, spins, static: statics, loadCoastlines, setReferenceLayersVisible, setLayer };
}
