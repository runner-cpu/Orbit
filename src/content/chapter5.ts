/** 三群总量取 SATCAT。分层、拟合、外推仅使用风云一号 C。 */
import { heldCount, remainingAt } from '../core/decay';
import { int, fixed } from '../core/format';
import type { Figures } from './figures';
import { fold, nextCue, type StepCopy } from './chapter1';
export const CHAPTER_FIVE_STEPS: StepCopy[] = [
  {
    id: 'decay-total',
    nav: '还剩多少',
    scene: 'decay-now',
    pinRatio: 1.2,
    render: (f) => {
      const GID: Record<string, number> = { fengyun1c: 0, cosmos2251: 1, iridium33: 2 };
      const rows = f.familySummary
        .map(
          (s) => `
        <div class="legend-row is-control" data-globe="group:${GID[s.key] ?? 0}" tabindex="0">
          <span class="legend-swatch" style="background:${swatchFor(s.key)}"></span>
          <span class="legend-label">${s.label}</span>
          <span class="legend-value">${int(s.remaining)}<small> / ${int(s.total)}</small></span>
        </div>`
        )
        .join('');

      return `
      <div class="chapter-mark"><b>第五节</b><span>碎片会留多久</span></div>
      <h2>已再入的还不到一半</h2>
      <p class="lead">
        三个碎片群一共 ${int(f.debrisAlive + f.debrisCleared)} 个。截至快照，已再入 ${fixed(f.debrisClearedShare)}%。
      </p>
      <div class="legend">${rows}</div>
      <p class="try">点一个群，球上只留这个群的碎片。</p>
      ${fold(`
        <p>
          这里的三个群取自 SATCAT 编目记录（按对象名称前缀归类），因此包含已再入的对象；
          而第三、四节的高度分布图用的是 GP 轨道根数集合，只含仍可定位的部分。
          两者不能互相加减：${int(f.debrisAlive + f.debrisCleared)} 个是两次事件的三群编目总数，
          ${int(f.debrisTotal)} 个是其中位置仍可解算的部分。
          三个群的清除比例差别很大（风云一号C ${fixed(familyDecayedShare(f, 'fengyun1c'))}%、
          宇宙 2251 ${fixed(familyDecayedShare(f, 'cosmos2251'))}%、
          铱星 33 ${fixed(familyDecayedShare(f, 'iridium33'))}%），
          高度、形状与面积质量比都可能影响轨道衰减。
        </p>`)}
    `;
    },
  },
  {
    id: 'decay-bands',
    nav: '按层看',
    scene: 'decay-observe',
    pinRatio: 1.6,
    render: (f) => {
      const rows = f.bandFigures
        .map((b) => {
          const share = b.removedShare ?? 0;
          // 填充长度按再入记录占比绘制，零值不留假柱。
          const hot = share < 10;
          // 最上一层没有上界，用一个足够大的数封口：碎片近地点不会接近它。
          const hi = b.hi ?? 100000;
          return `
          <div class="band-row is-control${hot ? ' is-hot' : ''}" data-globe="bin:${b.lo}:${hi}" tabindex="0">
            <span class="band-label mono">${b.label}</span>
            <span class="band-track"><span class="band-fill" style="width:${share.toFixed(1)}%"></span></span>
            <span class="band-value mono">${fixed(share)}%</span>
          </div>`;
        })
        .join('');

      return `
      <h2>风云一号 C 的再入记录</h2>
      <p class="lead">
        按末次记录的近地点分组，低于 400 公里的记录中，${fixed(bandShare(f, '400 km 以下'))}% 已再入。
      </p>
      <div class="bands">${rows}</div>
      <div class="finding is-warn">
        <p>900 公里及以上只有两条记录，其中一条已再入。小样本的百分比容易误导。</p>
      </div>
      <p class="try">点某一层，球上只留这一层的碎片；再点一次取消。</p>
      ${fold(`
        <p>
          分层依据是编目记录中的近地点。已再入对象的近地点是它最后一次被记录到的轨道，
          已接近再入。这会使再入记录集中在较低的高度档。本次样本缺少解体时的轨道，
          无法反推碎片最初的高度分布或各层的再入概率。
        </p>`)}
    `;
    },
  },
  {
    id: 'decay-tau',
    nav: '时间常数',
    scene: 'decay-observe',
    pinRatio: 1.2,
    render: (f) => {
      // 只有「无法估计」的两层带注释。
      //
      // 有年数的层不需要再写一句「样本足以拟合」：年数本身就是结论，
      // 八行各配一句会让右栏比一屏还高。反过来，年数给不出来的两层
      // 必须给出理由，否则读者会以为是我方没算。
      const rows = f.bandFigures
        .filter((b) => b.initial >= 20)
        .map(
          (b) => `
        <div class="readout is-control" data-globe="bin:${b.lo}:${b.hi ?? 100000}" tabindex="0"${
          b.tauYears === null ? '' : ` style="--frac:${Math.min(1, b.tauYears / 1700).toFixed(3)}"`
        }>
          <span class="readout-k">${b.label}${b.estimated ? '' : ` <span class="tau-note">仅再入 ${int(b.decayed)} 个</span>`}</span>
          <span class="readout-v${b.estimated ? '' : ' is-warn'}">${
            b.tauYears === null ? '无法估计' : `${int(b.tauYears)}<small>年</small>`
          }</span>
        </div>`
        )
        .join('');

      return `
      <h2>风云一号 C 的拟合时标</h2>
      <p class="lead">
        按指数模型降到原来的 37%，400 公里以下约需 ${int(bandTau(f, '400 km 以下'))} 年，750 到 800 公里约需 ${int(bandTau(f, '750-800 km'))} 年。
      </p>
      <div class="readouts">${rows}</div>
      <div class="finding">
        <p>
          高度越高，观测期内能看到的清除越少。
        </p>
      </div>
      <p class="try">点选一层查看可定位的碎片。仪表可推演剩余数。</p>
      ${fold(`
        <p>
          用 2007 至 ${f.historyLastYear} 年的再入记录回溯各层剩余量，
          对 ln N 与年份做最小二乘拟合，用负斜率的绝对值取倒数估算时间常数，
          不含任何大气模型。清除量不足 8 个的高度层直接判为「无法估计」，
          而不是报一个数学上成立、物理上没有意义的年数。
          这是拟合外推，不是轨道演化仿真：它给出的是量级，不是某一年会发生什么。
          800 公里以上连一个年数都给不出来，不是「很久」，
          而是在这十几年的观测里，它连足以拟合的清除量都没有出现过。
        </p>`)}
    `;
    },
  },
  {
    id: 'decay-projection',
    nav: '往后推',
    scene: 'decay-project',
    pinRatio: 1.4,
    render: (f) => {
      const rows = f.projections
        .map(
          (p) => `
        <div class="readout is-control" data-globe="horizon:${p.years}" tabindex="0"
             style="--frac:${(p.bands.reduce((s, b) => s + b.remaining, 0) / Math.max(1, remainingAt(f.bandFigures, 0))).toFixed(3)}">
          <span class="readout-k">再过 ${p.years} 年</span>
          <span class="readout-v">${int(p.bands.reduce((s, b) => s + b.remaining, 0))}<small>个仍在轨</small></span>
          <div class="readout-note">${highBandRemain(f, p.years)}</div>
        </div>`
        )
        .join('');

      const last = f.projections[f.projections.length - 1];

      return `
      <h2>如果趋势延续两百年</h2>
      <p class="lead">
        风云一号 C 现存 ${int(remainingAt(f.bandFigures, 0))} 个。按分层曲线外推，两百年后约剩 ${int(last ? last.totalRemaining : 0)} 个。
      </p>
      <div class="readouts">${rows}</div>
      <div class="finding is-warn">
        <p>其中 ${int(heldCount(f.bandFigures))} 个来自无法拟合的高度层，暂按数量不变处理。球上仅示意可定位样本。</p>
      </div>
      <p class="try">点选年份查看数量，也可以拖动时间滑块。</p>
      ${fold(`
        <p>
          计算方式：每层取上一步拟合的时间常数，对仍在轨数量做 N(t) = N₀·e^(−t/τ)。
          样本按末次近地点分组，无法重建碎片刚产生时的高度。这会放大低层与再入记录的关联。
          暂时固定高层的数量是一项情景假设，无法据此判断具体碎片会停留多久。
          真实演化还会受到太阳活动周期、后续发射与碰撞的影响，均不在本作范围内。
          ${
            last
              ? `第 ${last.years} 年仍在轨的 ${int(last.totalRemaining)} 个碎片中，有 ${highBandCount(
                  f,
                  last.years
                )} 个归在 750 公里及以上各层。`
              : ''
          }
          另一项风险是碰撞引起的连锁反应，常称凯斯勒综合征。这个机制由
          Donald Kessler 与 Burton Cour-Palais 在 1978 年提出。其核心判断是：
          当在轨物体密度足够高时，碰撞产生的碎片会使后续碰撞的概率上升，
          从而形成一个自我维持的过程。本作只引用这一机制本身，
          不复述任何具体年份的预测，那类预测依赖大量本作未建模的参数。
        </p>`, '依据与机制')}
      ${nextCue('四条结论')}
    `;
    },
  },
  {
    id: 'conclusion',
    nav: '结论',
    scene: 'recap',
    pinRatio: 1,
    render: (f) => `
      <div class="chapter-mark"><b>结论</b><span>四件可以被复核的事</span></div>
      <h2>四条结论</h2>
      <p class="lead">
        点选结论，回到对应的数据与图表。
      </p>
      <div class="conclusions">
        <button class="conclusion" type="button" data-jump="not-located">
          <span class="conclusion-n mono">01</span>
          <span class="conclusion-body">
            <span class="conclusion-h">主点云只覆盖部分编目</span>
            <span class="conclusion-t">在轨 ${int(f.cataloguedInOrbit)} 个，主点云收录 ${int(f.located)} 个。</span>
          </span>
        </button>
        <button class="conclusion" type="button" data-jump="growth-steps">
          <span class="conclusion-n mono">02</span>
          <span class="conclusion-body">
            <span class="conclusion-h">每年的增量有起伏</span>
            <span class="conclusion-t">按母体发射年回溯，部分年份的增量中有大量碎片。</span>
          </span>
        </button>
        <button class="conclusion" type="button" data-jump="decay-bands">
          <span class="conclusion-n mono">03</span>
          <span class="conclusion-body">
            <span class="conclusion-h">低近地点记录中再入比例高</span>
            <span class="conclusion-t">风云一号 C 末次近地点低于 400 公里的记录中，${fixed(bandShare(f, '400 km 以下'))}% 已再入。</span>
          </span>
        </button>
        <button class="conclusion" type="button" data-jump="decay-projection">
          <span class="conclusion-n mono">04</span>
          <span class="conclusion-body">
            <span class="conclusion-h">外推结果取决于高层假设</span>
            <span class="conclusion-t">按本页假设，风云一号 C 外推两百年后，八成以上剩余量集中在 750 公里及以上。</span>
          </span>
        </button>
      </div>

      ${fold(`
        <p>
          这四条不是四个独立的观点，而是同一条证据链上的四步：
          先确认画面只覆盖了编目的一部分（第 01 条），
          再说明这一部分是怎么变成今天这个样子的（第 02 条），
          然后核对不同高度层的再入比例（第 03 条），
          最后将拟合曲线外推到两百年（第 04 条）。
          每一步的原始数字都能用 <code>npm run verify</code> 复算。
        </p>`)}
      ${nextCue('数据与方法')}
    `,
  },
];

/** 某个高度层的清除比例，找不到时返回 0。 */
function bandShare(f: Figures, label: string): number {
  return f.bandFigures.find((b) => b.label === label)?.removedShare ?? 0;
}

/** 某个高度层的时间常数，找不到或无法估计时返回 0。 */
function bandTau(f: Figures, label: string): number {
  return f.bandFigures.find((b) => b.label === label)?.tauYears ?? 0;
}

/** 图例色，与 scenes.ts 的 DEBRIS_PALETTE 对应。 */
function swatchFor(key: string): string {
  switch (key) {
    case 'fengyun1c':
      return '#ff7a45';
    case 'cosmos2251':
      return '#4fc3f7';
    case 'iridium33':
      return '#ffd54f';
    default:
      return '#5a6b78';
  }
}

function familyDecayedShare(f: Figures, key: string): number {
  return f.familySummary.find((x) => x.key === key)?.decayedShare ?? 0;
}

/** 某个外推时刻，750 公里以上的剩余数量。 */
function highBandCount(f: Figures, years: number): number {
  return remainingAt(f.bandFigures, years, 750);
}

/** 一行说明：到该时刻，剩下的里面有多少在高处。 */
function highBandRemain(f: Figures, years: number): string {
  const p = f.projections.find((x) => x.years === years);
  if (!p) return '';
  const high = highBandCount(f, years);
  const total = p.bands.reduce((s, b) => s + b.remaining, 0);
  if (total === 0) return '全部清空。';
  return `≥750 公里 ${int(high)} 个，占 ${fixed((high / total) * 100)}%`;
}
