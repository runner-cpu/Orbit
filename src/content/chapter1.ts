/**
 * 第一章的文案与结构。
 *
 * 为什么文案单独成模块：
 *   参赛要求「内容由团队负责」。把文案集中在一处，团队修订时不必碰渲染代码，
 *   也便于逐条核对每个数字的出处。这里出现的每个数值都来自 Figures，
 *   不在文案里硬编码数字，避免数据更新后文案与现实脱节。
 *
 * 每步的写作预算（全片一致，硬约束）：
 *   一个 h2（不超过 12 字）+ 一句 lead（不超过 40 字）+ 一个数据标注（不超过 20 字）。
 *   合计不超过 72 字。超出的内容一律不进正文，而是：
 *     1. 能画成图的，交给同章的仪器（instruments/）；
 *     2. 属于方法说明的，收进「依据」折叠块；
 *     3. 属于结论复述的，删掉。
 *
 * 为什么把方法说明折起来而不是删掉：
 *   参赛评审要求「涉及科学知识须注明资料来源」与「过程与结论可核验」，
 *   因此这些内容必须留在页面上，但不能占据正文的阅读动线。
 *   <details> 让它默认不占位、需要时可展开。
 */

import { int, fixed } from '../core/format';
import type { Figures } from './figures';

/** 一个叙事步骤：既有文案，也带有该步骤希望三维场景呈现的状态。 */
export interface StepCopy {
  id: string;
  /** 章节标签，用于底部刻度 */
  nav: string;
  /** 场景状态标识，由章节模块翻译成具体镜头与图层参数 */
  scene: string;
  /** 由数据生成 HTML 片段 */
  render(f: Figures): string;
  /** 这一步推进多少视口高度 */
  pinRatio: number;
}

/**
 * 把方法说明折起来。
 *
 * 默认 summary 只写「依据」两个字：它是全页反复出现的同一个动作，
 * 不需要每次换一个说法。少数步骤的折叠块内容不止于口径（例如还包含
 * 一个概念的出处），可以传 label 换一个更贴切的说法。
 */
export function fold(body: string, label = '依据'): string {
  return `<details class="fold"><summary>${label}</summary><div class="fold-body">${body}</div></details>`;
}

/** 章节末尾一行式过渡。替代原来的「小结」步，只给方向不给复述。 */
export function nextCue(text: string): string {
  return `<p class="next-cue"><span class="next-cue-k">下一节</span>${text}</p>`;
}

export const CHAPTER_ONE_STEPS: StepCopy[] = [
  {
    id: 'intro',
    nav: '开场',
    scene: 'establish',
    pinRatio: 1,
    render: (f) => `
      <h1>轨道之上</h1>
      <p class="cover-subtitle">一片正在增厚的碎片带</p>
      <p class="lead">公开编目中，<strong class="mono">${int(f.earthOrbit)}</strong> 个目标绕地球运行。<br>从一颗卫星出发，看看碎片如何在太空中积聚。</p>
      <div class="cover-actions">
        <button id="read-start">开始阅读<i data-icon="arrow-right"></i></button>
        <button id="station-open"><i data-icon="cube"></i>查看空间站</button>
      </div>
    `,
  },
  {
    id: 'how-many',
    nav: '有多少',
    scene: 'wide',
    pinRatio: 1,
    render: (f) => `
      <div class="chapter-mark"><b>第一节</b><span>现在头顶上有多少东西</span></div>
      <h2>约一半尚无再入记录</h2>
      <p class="lead">
        累计编目 ${int(f.cataloguedAllTime)} 个目标，其中 ${int(f.cataloguedInOrbit)} 个尚无再入记录。
      </p>
      <div class="readouts">
        <div class="readout" style="--frac:1">
          <span class="readout-k">历史累计编目</span>
          <span class="readout-v">${int(f.cataloguedAllTime)}<small>个</small></span>
        </div>
        <div class="readout" style="--frac:${(f.cataloguedInOrbit / f.cataloguedAllTime).toFixed(3)}">
          <span class="readout-k">尚无再入记录</span>
          <span class="readout-v">${int(f.cataloguedInOrbit)}<small>个</small></span>
        </div>
        <div class="readout" style="--frac:${(f.workingPayloads / f.cataloguedAllTime).toFixed(3)}">
          <span class="readout-k">其中正常运行的载荷</span>
          <span class="readout-v">${int(f.workingPayloads)}<small>个</small></span>
        </div>
      </div>
      <p class="try">展开构成尺，比较累计编目与在轨对象的数量。</p>
      ${fold(`
        <p>
          这三项取自 SATCAT（CelesTrak 卫星编目）。历史累计编目
          含已再入目标。后文简称「在轨」的记录中，有 ${int(f.earthOrbit)} 条为独立绕地目标，其余包括对接及绕其他天体的记录。
          下一步将对比本作收集的 GP 轨道根数样本。
        </p>`)}
    `,
  },
  {
    id: 'not-located',
    nav: '能看到什么',
    scene: 'locatable',
    pinRatio: 1,
    render: (f) => `
      <h2>有多少物体没画出来</h2>
      <p class="lead">
        主点云包含 ${int(f.located)} 个对象，比在轨编目少 ${int(f.notLocatable)} 个。
      </p>
      <div class="readouts">
        <div class="readout" style="--frac:${(f.located / f.cataloguedInOrbit).toFixed(3)}">
          <span class="readout-k">可定位对象</span>
          <span class="readout-v">${int(f.located)}<small>个</small></span>
          <div class="readout-note">
            占在轨编目的 ${fixed((f.located / f.cataloguedInOrbit) * 100)}%
          </div>
        </div>
        <div class="readout is-warn-line" style="--frac:${(f.notLocatable / f.cataloguedInOrbit).toFixed(3)}">
          <span class="readout-k">两种口径的数量差</span>
          <span class="readout-v is-warn">${int(f.notLocatable)}<small>个</small></span>
        </div>
      </div>
      <p class="try">点构成尺中的「碎片」，对比主点云与在轨编目的数量。</p>
      ${fold(`
        <p>
          主点云采用本作收集的 GP 根数集，与 SATCAT 在轨总数求差，
          即 ${int(f.cataloguedInOrbit)} − ${int(f.located)} = ${int(f.notLocatable)}。
          这里的差额只说明两个数据集的覆盖范围不同。第三至五章还会单独展示事件碎片群。
        </p>`)}
    `,
  },
  {
    id: 'crowding',
    nav: '挤在哪一层',
    scene: 'band',
    pinRatio: 1,
    render: (f) => {
      const rows = f.bands
        .filter((b) => b.count > 0)
        .map((b) => {
          const width = Math.max(1.5, (b.count / f.located) * 100);
          const hot = b.label === '400-600 km';
          return `
          <div class="band-row${hot ? ' is-hot' : ''}" data-globe="band:${b.lo}:${b.hi}" tabindex="0">
            <span class="band-label mono">${b.label}</span>
            <span class="band-track"><span class="band-fill" style="width:${width.toFixed(2)}%"></span></span>
            <span class="band-value mono">${int(b.count)}</span>
          </div>`;
        })
        .join('');

      return `
      <h2>挤在同一层</h2>
      <p class="lead">
        主点云中，约 ${fixed(f.leo.share)}% 的近地点低于 2,000 公里。数量最多的一层在 400 到 600 公里。
      </p>
      <div class="bands">${rows}</div>
      <div class="finding">
        <p>近地轨道不是空旷场地，而是一个有容量上限的有限空间。</p>
      </div>
      <p class="try">把指针放到任意一层上，球上只剩这一层；点一下锁定。</p>
      ${fold(`
        <p>
          高度为近地点高度，由 GP 轨道根数的平均运动与偏心率反算
          （a(1−e) − R⊕，R⊕ = 6378.137 km）。分层边界为统计方便选取。整个主点云中，${fixed(f.recentShare)}% 的对象在 2020 年或之后发射。
        </p>`)}
    `;
    },
  },
  {
    id: 'working-share',
    nav: '载荷运行状态',
    scene: 'status',
    pinRatio: 1,
    render: (f) => {
      // 五行与点云的五种颜色一一对应，未细分编码的状态只在依据里给出。
      const otherKeys = ['failed', 'partial', 'extended', 'unrecorded'];
      const other = f.breakdown.filter(r => otherKeys.includes(r.key));
      const categories: Record<string, number> = { working: 0, other: 1, rocket: 2, debris: 3, unknown: 4 };
      const otherRow = { key: 'other', label: '其他载荷', count: other.reduce((n,r) => n + r.count, 0) };
      const rows = [...f.breakdown.filter(r => !otherKeys.includes(r.key)), otherRow]
        .sort((a,b) => b.count - a.count)
        .filter((r) => r.count > 0)
        .map((r) => {
          const cat = categories[r.key];
          const on = f.locatedByCategory.some(c => c.key === cat && c.count > 0);
          return `
        <div class="legend-row${on ? ' is-control' : ''}"${
          on ? ` data-globe="category:${cat}" tabindex="0"` : ''
        }>
          <span class="legend-swatch ${swatchClass(r.key)}"></span>
          <span class="legend-label">${r.label}</span>
          <span class="legend-value">${int(r.count)}</span>
        </div>`;
        })
        .join('');

      return `
      <h2>正常运行的载荷占多少</h2>
      <p class="lead">
        标记为正常运行的载荷有 ${int(f.workingPayloads)} 个，占未再入编目的 ${fixed(100 * f.workingPayloads / f.cataloguedInOrbit)}%。
      </p>
      <div class="legend">${rows}</div>
      <p class="try">点选有对应样本的类别，提亮主点云中的对象。</p>
      ${fold(`
        <p>
          正常运行只统计 SATCAT 标为「+」的载荷。其他载荷包括
          ${other.map(r => `${r.label} ${int(r.count)} 个`).join('、')}。延长任务和部分运行的载荷仍可能在工作。
          是否离轨还取决于大气阻力、原有轨道与后续机动。
        </p>`)}
      ${nextCue('数量不是线性增长的')}
    `;
    },
  },
];

/** 类别键 → CSS 类名。与 style.css 中的 .swatch-* 一一对应。 */
function swatchClass(key: string): string {
  switch (key) {
    case 'working':
      return 'swatch-working';
    case 'other':
      return 'swatch-dead';
    case 'rocket':
      return 'swatch-rocket';
    case 'debris':
      return 'swatch-debris';
    default:
      return 'swatch-unknown';
  }
}
