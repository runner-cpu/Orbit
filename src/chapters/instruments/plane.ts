/** 两个同节点参考环的正交投影。只比较中位倾角，不反演碰撞几何。 */
import type { Instrument, InstrumentIntent, InstrumentPayload } from '../../core/instrument';
import { attachDrag, attachKeys, el, pointerFraction, svgEl } from '../../core/instrument';
import { fixed } from '../../core/format';

const W = 300;
const H = 300;
const CX = W / 2;
const CY = H / 2;

/** 环的视觉半径。半径均相同以便对比。 */
const R = 104;

export function createPlaneInstrument(): Instrument {
  let root: HTMLElement;
  let svg: SVGSVGElement;
  const rings: { line: SVGPathElement; inclination: number }[] = [];
  let paintedAzimuth = NaN;
  let readHost: HTMLElement;
  let emitFn: (i: InstrumentIntent) => void;
  let dragging = false;
  let azimuth = 0.15; // 与场景表 impact-plane 的初始方位角一致
  function paint(p: InstrumentPayload) {
    if (rings.length) return;
    const c = p.figures.debris.find((d) => d.key === 'cosmos2251');
    const i = p.figures.debris.find((d) => d.key === 'iridium33');
    if (!c || !i) return;
    function add(inclination: number, color: string, equator = false) {
      const line = svgEl('path', { class: equator ? 'plane-cross-line' : 'plane-ring', stroke: color, fill: 'none' });
      rings.push({ line, inclination: inclination * Math.PI / 180 });
      svg.append(line);
    }
    add(0, 'currentColor', true);
    add(c.inclMedianDeg, '#4fc3f7');
    add(i.inclMedianDeg, '#ffd54f');
    const label = svgEl('text', { x: CX, y: 288, class: 'plane-angle-label mono', 'text-anchor': 'middle' });
    label.textContent = `倾角中位数相差 ${fixed(Math.abs(i.inclMedianDeg - c.inclMedianDeg))}°`;
    svg.append(label);
    readHost.textContent = `宇宙 2251 ${fixed(c.inclMedianDeg)}° · 铱星 33 ${fixed(i.inclMedianDeg)}°。虚线表示赤道，实线为倾角示意。`;
  }

  function sync() {
    root.dataset.userDriven = String(dragging);
    if (paintedAzimuth === azimuth || !rings.length) return;
    paintedAzimuth = azimuth;
    const cos = Math.cos(azimuth), sin = Math.sin(azimuth);
    // 使用与球上参考环相同的参数式，沿一条稍高于赤道的视线观察。
    for (const { line, inclination } of rings) {
      let path = '';
      for (let k = 0; k < 96; k++) {
        const t = k * 2 * Math.PI / 96;
        const x = R * Math.cos(t);
        const y = R * Math.sin(t) * Math.sin(inclination);
        const z = R * Math.sin(t) * Math.cos(inclination);
        const sx = CX + x * cos - z * sin;
        const sy = CY - y * Math.cos(.26) + (x * sin + z * cos) * Math.sin(.26);
        path += `${k ? 'L' : 'M'}${sx.toFixed(2)},${sy.toFixed(2)}`;
      }
      line.setAttribute('d', path + 'Z');
    }
  }

  return {
    id: 'plane',
    label: '轨道倾角示意',
    mount(host, emit) {
      emitFn = emit;
      root = el('div', 'instrument instrument-plane');
      root.setAttribute('role', 'group');
      root.setAttribute('aria-label', '轨道倾角示意：拖动可旋转视角');

      svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'plane-svg' });
      readHost = el('p', 'instrument-read mono');
      readHost.setAttribute('aria-live', 'polite');

      root.append(svg, readHost);
      host.append(root);

      const apply = (e: PointerEvent) => {
        // 横向拖动 1 个视口宽度 ≈ 转半圈，手感接近直接拨动转盘
        const f = pointerFraction(e, svg, 'x');
        azimuth = (f - 0.5) * Math.PI;
        emitFn({ kind: 'plane-angle', azimuth });
      };
      attachDrag(root, apply, (d) => {
        dragging = d;
      });

      root.tabIndex = 0;
      attachKeys(root, {
        step: (dir, big) => {
          azimuth = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, azimuth + dir * (big ? 0.3 : 0.08)));
          emitFn({ kind: 'plane-angle', azimuth });
        },
        reset: () => {
          azimuth = 0.15;
          emitFn({ kind: 'reset' });
        },
      });
    },
    update(p) {
      paint(p);
      sync();
    },
    setVisible(v) {
      root.hidden = !v;
    },
    resetUserState() {
      azimuth = 0.15;
    },
    get engaged() {
      return dragging;
    },
  };
}
