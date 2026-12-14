import * as THREE from 'three';
import { eclipsed } from './orbitPath';
import type { PointLayer } from './pointCloud';

export interface PickHit {
  index: number;
  distance2: number;
  screenX: number;
  screenY: number;
}

/** 以 CSS 像素比较目标，避免近地、地同步两个尺度共用固定世界半径。 */
export function createPicker() {
  const matrix = new THREE.Matrix4();
  return function pick(layer: PointLayer, camera: THREE.Camera, x: number, y: number,
    radius: number, acceptX?: (screenX: number) => boolean): PickHit | null {
    const positions = layer.geometry.getAttribute('position').array;
    const m = matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements;
    const hw = window.innerWidth / 2, hh = window.innerHeight / 2;
    let best: PickHit | null = null;
    let bestDistance = radius * radius;
    let bestDepth = Infinity;
    for (let i = 0; i < layer.size; i++) {
      const a = positions[3*i], b = positions[3*i+1], c = positions[3*i+2];
      const w = m[3]*a + m[7]*b + m[11]*c + m[15];
      if (!(w > 0)) continue;
      const sx = hw * (1 + (m[0]*a + m[4]*b + m[8]*c + m[12]) / w);
      if (Math.abs(sx - x) > radius) continue;
      const sy = hh * (1 - (m[1]*a + m[5]*b + m[9]*c + m[13]) / w);
      const d = (sx-x)**2 + (sy-y)**2;
      if (d > bestDistance || (d === bestDistance && w >= bestDepth)) continue;
      if (acceptX && !acceptX(sx)) continue;
      if (!layer.accepts(i) || eclipsed(camera.position, a, b, c)) continue;
      bestDistance = d;
      bestDepth = w;
      best = { index: i, distance2: d, screenX: sx, screenY: sy };
    }
    return best;
  };
}
