/** 快照只用于比较两群碎片的倾角分布，不能反演 2009 年的碰撞。 */
import { int, fixed } from '../core/format';
import { fold, nextCue, type StepCopy } from './chapter1';

/**
 * 碎片群号。与 scenes.ts 的 GROUP 一致，也与点云的分组编码一致。
 *
 * 文案层原本直接写 group:1 / group:2，读起来是两个没有含义的数字。
 * 这里给一次命名，改编码时只需要改这一处。
 */
const GID = { cosmos2251: 1, iridium33: 2 } as const;

export const CHAPTER_FOUR_STEPS: StepCopy[] = [
  {
    id: 'impact-arrive',
    nav: '一次意外',
    scene: 'impact-dual',
    pinRatio: 1.2,
    render: (f) => {
      const c = f.debris.find((d) => d.key === 'cosmos2251');
      const i = f.debris.find((d) => d.key === 'iridium33');
      if (!c || !i) return '';
      return `
      <div class="chapter-mark"><b>第四节</b><span>2009 年 2 月 10 日</span></div>
      <h2>一次意外相撞</h2>
      <p class="lead">
        已经失效的宇宙 2251 与仍在工作的铱星 33，在 790 公里高处撞上了。
      </p>
      <div class="readouts">
        <div class="readout is-control" data-globe="group:${GID.cosmos2251}" tabindex="0" style="--frac:1; --bar:rgba(79,195,247,.7)">
          <span class="readout-k">宇宙 2251 碎片</span>
          <span class="readout-v mono-value" style="color:#4fc3f7">${int(c.count)}<small>个</small></span>
          <div class="readout-note">近地点中位数 ${fixed(c.perigeeMedianKm)} 公里</div>
        </div>
        <div class="readout is-control" data-globe="group:${GID.iridium33}" tabindex="0" style="--frac:${(i.count / c.count).toFixed(3)}; --bar:rgba(255,213,79,.7)">
          <span class="readout-k">铱星 33 碎片</span>
          <span class="readout-v mono-value" style="color:#ffd54f">${int(i.count)}<small>个</small></span>
          <div class="readout-note">
            近地点中位数 ${fixed(i.perigeeMedianKm)} 公里。两个群产生在同一次事件、
            高度接近，前者数量是后者的 ${fixed(c.count / i.count, 1)} 倍
          </div>
        </div>
      </div>
      <p class="try">点任一栏，球上只留那一个群的碎片；再点一次回到两个群。</p>
      ${fold(`
        <p>
          两个群来自 CelesTrak 的两份独立碎片根数表，按 NORAD 编号与在轨编目去重后无重叠。
          这里只比较快照中可定位的数量，不能由此推断碰撞时两颗卫星分别产生了多少碎片。
        </p>`)}
    `;
    },
  },
  {
    id: 'impact-planes',
    nav: '倾角差',
    scene: 'impact-plane',
    pinRatio: 1.3,
    render: (f) => {
      const c = f.debris.find((d) => d.key === 'cosmos2251');
      const i = f.debris.find((d) => d.key === 'iridium33');
      if (!c || !i) return '';
      const diff = fixed(Math.abs(i.inclMedianDeg - c.inclMedianDeg));
      return `
      <h2>两群碎片沿不同方向绕行</h2>
      <p class="lead">
        两群碎片的轨道倾角中位数相差 ${diff}°。倾角反映轨道面相对赤道面的倾斜程度。
      </p>
      <div class="readouts">
        <div class="readout" style="--frac:${(c.inclMedianDeg / 90).toFixed(3)}">
          <span class="readout-k">宇宙 2251 倾角中位数</span>
          <span class="readout-v mono-value" style="color:#4fc3f7">${fixed(c.inclMedianDeg)}<small>°</small></span>
        </div>
        <div class="readout" style="--frac:${(i.inclMedianDeg / 90).toFixed(3)}">
          <span class="readout-k">铱星 33 倾角中位数</span>
          <span class="readout-v mono-value" style="color:#ffd54f">${fixed(i.inclMedianDeg)}<small>°</small></span>
        </div>
      </div>
      <div class="finding">
        <p>仅凭倾角差，无法确定两颗卫星相撞时的轨道面夹角。</p>
      </div>
      <p class="try">拖动转盘，从不同方向观察两条倾角示意环。</p>
      ${fold(`
        <p>
          倾角取自 GP 轨道根数，逐点统计后给出区间与中位数。
          宇宙 2251 的碎片集中在 ${fixed(c.inclMinDeg)} 至 ${fixed(c.inclMaxDeg)} 度，
          铱星 33 的碎片集中在 ${fixed(i.inclMinDeg)} 至 ${fixed(i.inclMaxDeg)} 度。
          轨道面的朝向还取决于升交点赤经。为便于比较，示意环使用相同的升交点方向和半径。
          两个轨道面相交并不能保证两条轨道相交，发生碰撞还需要两个物体同时抵达相同位置。
        </p>`)}
    `;
    },
  },
  {
    id: 'impact-speed',
    nav: '碰撞之后',
    scene: 'impact-plane',
    pinRatio: 1.3,
    render: (f) => {
      const c = f.debris.find((d) => d.key === 'cosmos2251');
      const i = f.debris.find((d) => d.key === 'iridium33');
      if (!c || !i) return '';
      const total = c.count + i.count;
      return `
      <h2>一次碰撞留下了多少碎片</h2>
      <p class="lead">
        碰撞发生十多年后，仍能从这两组轨道根数中定位 ${int(total)} 个碎片。
      </p>
      <div class="readouts">
        <div class="readout">
          <span class="readout-k">两个群合计（可定位）</span>
          <span class="readout-v is-warn">${int(total)}<small>个</small></span>
          <div class="readout-note">
            占三个可定位碎片群的 ${fixed((total / f.debrisTotal) * 100, 1)}%
          </div>
        </div>
      </div>
      <div class="finding is-warn">
        <p>两群碎片的近地点中位数都接近 700 公里。它们有多少已经再入？</p>
      </div>
      <p class="try">拖动转盘比较倾角，点选光点查看单个碎片的轨道。</p>
      ${fold(`
        <p>
          碰撞时的相对速度需要当时两颗卫星的速度矢量。这里使用的是后来的碎片快照，
          不能从这些碎片的倾角中位数推断碰撞速度、数量差异的成因或碰撞概率。
        </p>`)}
      ${nextCue('碎片会留多久')}
    `;
    },
  },
];
