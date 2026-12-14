import { Vector3 } from 'three';

const GM = 398600.4418; // km³/s²
export const RADIUS_KM = 6378.137;

/** 同一历元的惯性状态向量，轴向已旋转至快照的地固轴。仅用于绘制空间曲线。 */
export function osculatingOrbit(r: Vector3, v: Vector3, segments = 384) {
  const radius = r.length();
  const normal = new Vector3().crossVectors(r, v);
  const p = normal.lengthSq() / GM;
  const radial = r.clone().normalize();
  const eccentricity = new Vector3().crossVectors(v, normal).divideScalar(GM).sub(radial);
  const e2 = eccentricity.lengthSq();
  if (!(radius > 0 && p > 0 && e2 < 1) || !Number.isFinite(p)) return null;
  const a = p / (1 - e2);
  normal.normalize();
  const transverse = new Vector3().crossVectors(normal, radial);
  // 以当前方向作为角度零点，即使是近圆轨道也不需要确定近地点幅角。
  const er = eccentricity.dot(radial);
  const et = eccentricity.dot(transverse);
  const points: Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const angle = 2 * Math.PI * i / segments;
    const x = Math.cos(angle), y = Math.sin(angle);
    const distance = p / (1 + er * x + et * y);
    const pos = radial.clone().multiplyScalar(x).addScaledVector(transverse, y);
    points.push(new Vector3(pos.x, pos.z, -pos.y).multiplyScalar(distance / RADIUS_KM));
  }
  return {
    points, speed: v.length(), altitude: radius - RADIUS_KM,
    // 与点云相同的三维场景坐标，供观察轨道面和整条椭圆取景。
    planeNormal: new Vector3(normal.x, normal.z, -normal.y),
    apoapsisRadius: a * (1 + Math.sqrt(e2)) / RADIUS_KM,
    period: 2 * Math.PI * Math.sqrt(a ** 3 / GM) / 60,
    inclination: Math.acos(Math.max(-1, Math.min(1, normal.z))) * 180 / Math.PI,
  };
}

/** 视线线段与单位球相交。地平线外仍可看见一部分远端高轨目标。 */
export function eclipsed(eye: Vector3, x: number, y: number, z: number): boolean {
  const dx = x - eye.x, dy = y - eye.y, dz = z - eye.z;
  const length2 = dx * dx + dy * dy + dz * dz;
  const dot = -(dx * eye.x + dy * eye.y + dz * eye.z);
  if (dot <= 0 || dot >= length2) return false;
  return dot * dot > (eye.lengthSq() - 1) * length2;
}
