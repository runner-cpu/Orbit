/**
 * 尾页「数据与方法」。
 *
 * 参赛评审要求「涉及科学知识须注明资料来源」与「过程与结论可核验」，
 * 因此数据来源、处理口径、已知局限与复算方式必须出现在页面上，
 * 而不是只放在交付文档里。
 *
 * 但它不该占据正文的阅读动线。因此这一页的结构是：
 *   顶部一行来源与历元（读者扫一眼就够），
 *   其余全部收进可展开的折叠块（评审与复核时需要）。
 * 默认状态下这一页只有不到十行字。
 */

import { int, fixed } from '../core/format';
import type { Figures } from './figures';

export interface MethodSpec {
  key: string;
  value: string;
}

export function renderMethods(f: Figures, specs: MethodSpec[]): string {
  const specHtml = specs
    .map(
      (s) => `
      <div class="spec">
        <div class="spec-k">${s.key}</div>
        <div class="spec-v">${s.value}</div>
      </div>`
    )
    .join('');

  return `
    <div class="methods-inner">
      <p class="kicker">数据与方法</p>
      <h2>这一页的数字是怎么来的</h2>
      <p class="lead">
        数据来自 CelesTrak 公开发布的卫星编目与轨道根数，历元
        ${'2026-10-13'}（UTC）。轨道位置在构建数据包时解算一次，
        页面运行时不访问任何外部服务。
      </p>

      <div class="spec-grid">${specHtml}</div>

      <div class="method-folds">
        <details class="fold">
          <summary>阅读、检索与课堂演示</summary>
          <div class="fold-body">
            <p>本作面向公众、中学生和科普场馆。五章共 20 步，适合独立阅读，也可以用八步讲解串起主要证据。</p>
            <ul>
              <li>点选亮点或按 <kbd>/</kbd> 搜索常用中文名、英文名或 NORAD 编号。定位会打开自由探索，并在必要时重置筛选。用「看轨道」正视轨道面，选「定位」回到斜视角。搜索框也能打开部件定位码，如 <code>#object-48274/arm/solo</code>。</li>
              <li>拖动地球旋转，双击复位。键盘聚焦画布后可用方向键旋转、加减号缩放、<kbd>0</kbd> 复位。放大模型后点选部件会自动聚焦。用「只看部件」移开遮挡，选「整体」恢复全景，按 <kbd>Esc</kbd> 收起。模型右上角可复制部件链接。双击打开单文件版时只复制定位码。</li>
              <li>按 <kbd>E</kbd> 打开自由探索。按 <kbd>C</kbd> 切换时间对照，拖动中缝调整画面。左侧给当前筛选结果再加一道发射年份上限，默认为 2015 年。两侧统计皆为完整样本数，和分屏面积无关。</li>
              <li>按 <kbd>T</kbd> 讲解，左右方向键切换步骤，空格暂停或继续，<kbd>Esc</kbd> 退出。滚动会暂停播放。开启系统减少动态效果后，讲解默认暂停。</li>
              <li>底部目录可直达章节。复制地址栏中的 <code>#decay-projection</code> 等锚点即可分享当前步骤。手机上的仪器默认折叠，点标题可展开。</li>
            </ul>
          </div>
        </details>
        <details class="fold">
          <summary>编目总数、可定位样本和碎片群</summary>
          <div class="fold-body">
            <p>CelesTrak SATCAT 记录 ${int(f.cataloguedAllTime)} 个历史编目目标，其中 ${int(f.cataloguedInOrbit)} 条的再入日期为空，文中简称「在轨」。按 EA/ORB 筛选，独立绕地记录有 ${int(f.earthOrbit)} 条。其余包括对接以及绕太阳、月球等天体的记录。编目不能覆盖所有小碎片。</p>
            <p>未再入记录里有 ${int(f.workingPayloads)} 个载荷标为正常运行（+）。<a href="https://celestrak.org/satcat/status.php">CelesTrak 的 Active 定义</a>还包含部分运行、备用、待启用备份和延长任务（X）。其他载荷的颜色不表示全部失效。</p>
            <p>本作收集的 GP 轨道根数构成 ${int(f.located)} 个对象的主点云。它和在轨编目的数量差为 ${int(f.notLocatable)} 个。差额反映本次数据集的覆盖范围，不能据此判断有多少对象缺少公开根数。</p>
            <p>另有 ${int(f.debrisTotal)} 个可定位碎片，来自两次事件的三个群。只保留名称匹配事件、类型为 DEB 且无再入记录的对象，排除三颗母体。按 NORAD 编号去重后，两层共有 ${int(f.located + f.debrisTotal)} 个目标。两层的合计不能再与在轨编目相加。</p>
            <p>按名称前缀统计，SATCAT 三群累计 ${int(f.debrisAlive + f.debrisCleared)} 个，仍在轨 ${int(f.debrisAlive)} 个。这个数包含本次未取得可用根数的记录。正文的事件分布图使用可定位样本，清除比例使用编目记录。</p>
          </div>
        </details>
        <details class="fold">
          <summary>位置、高度和轨道曲线</summary>
          <div class="fold-body">
            <p>构建时用 satellite.js 将各条 TLE 传播到同一时刻，按格林尼治恒星时把坐标旋转到地固轴，再按地球半径 6378.137 km 归一化。速度也旋转到同一组轴，保留惯性速度的大小，没有减去地球自转项。每条根数的原始历元与展示时刻可能不同，时间间隔会影响精度。</p>
            <p>对象卡的快照高度等于地心距离减去参考半径。主点云与事件点云的近地点取平均根数估算的 a(1−e) − R，分箱采用左闭右开区间。平均根数与瞬时状态有差异，所以这两个高度不能直接当作同一条椭圆的读数比较。</p>
            <p>选中对象的亮线、绕行周期与倾角依据快照位置和速度，以二体模型求得瞬时密切椭圆。轨道线没有展示地表轨迹，不能用于过境预报、交会预警或机动决策。</p>
            <p>第四章的两条参考环特意对齐升交点方向，比较两群碎片的倾角中位数。倾角差不足以确定实际轨道面夹角、相对速度或碰撞原因。</p>
          </div>
        </details>
        <details class="fold">
          <summary>颜色、比例和三维模型</summary>
          <div class="fold-body">
            <p>光点用位置编码快照坐标，用颜色区分类别或事件。选择类别可突出显示，年份轴上的淡影表示发射年份尚未到达的快照样本。点大小为便于辨认而放大。比例尺以穿过地心的视平面为基准，透视画面不同深度的比例会变化。</p>
            <p>天宫、国际空间站、哈勃、通用卫星、火箭末级和不规则碎片均为程序化结构示意，独立视口不按地球比例绘制。通用模型不代表具体型号。轨道数据无法还原对象外观、姿态或碎片尺寸。</p>
            <p>选哈勃的「光学系统」可转动光路示意。蓝色箭头表示入射光，暖色箭头表示两次反射。参照 NASA 的 <a href="https://science.nasa.gov/mission/hubble/observatory/design/optics/">Hubble Optics</a>，镜面位置、曲率与光线均作了简化。</p>
            <p>地球用 NASA Earth Observatory 三组历史合成影像作地理背景。光源和大气高光用于辅助辨认轮廓，地表、云层、夜光和星空均不代表快照时刻的观测。可在图层中关闭地表或云层。</p>
          </div>
        </details>
        <details class="fold">
          <summary>如何阅读年份轴</summary>
          <div class="fold-body">
            <p>历史曲线按 SATCAT 记录逐年回溯，纳入发射年不晚于该年、再入年晚于该年或没有再入日期的记录。净增超过年度增量中位数的 2.5 倍且超过 400 个时，脚本将其标为跃升。${f.historyLastYear} 年只统计到快照日。</p>
            <p>解体碎片通常沿用母体发射年，因此回溯会把一部分碎片提前计入，不能用曲线峰值判断解体年份。虚线按已知事件日期标出 2007 年和 2009 年。另一条曲线显示主点云按发射年份累积的数量。年份变化时点的位置始终固定。</p>
          </div>
        </details>
        <details class="fold">
          <summary>风云一号 C 的分层、拟合和局限</summary>
          <div class="fold-body">
            <p>分层仅用风云一号 C 的 SATCAT 记录。${int(f.bandFigures.reduce((sum, b) => sum + b.initial, 0))} 条记录有可用于分箱的近地点。已再入碎片按末次记录归类，低层的再入比例会受此影响，不能解释为从这一高度出发的再入概率。</p>
            <p>按再入年份回溯 2007 年后的各层剩余量，在年末剩余量至少 20 个的年份拟合 ln N = a − t/τ。有效年份不足 4 个、再入不足 8 个时不估计 τ。经过一个时间常数，曲线降至原来的约 37%。</p>
            <p>以目前的在轨数为起点，逐层计算 N(t) = N(0) exp(−t/τ)，各层四舍五入后相加。无法拟合的层暂按数量不变。外推最多 200 年，远超原始观测时长，结果对假设敏感，也没有模拟太阳活动、后续发射或新碰撞。</p>
            <p>球上只显示有根数的样本，用固定的伪随机取样逐点淡出，亮点数量与编目外推总数使用不同样本。自由探索允许把同一模型套用到其他群，供比较假设的影响，不代表另两个群的实测时标。</p>
          </div>
        </details>
        <details class="fold">
          <summary>页面内自检</summary>
          <div class="fold-body">
            <p>
              下面这组检查在浏览器里现场重算，与页面上的读数比对。它是
              <code>npm run verify</code> 的轻量子集，用于现场演示时快速证明
              「页面显示的数字与数据文件一致」，不需要打开终端。
            </p>
            <button class="self-check-btn mono" type="button" id="self-check">运行页面内自检</button>
            <ul class="self-check-list" id="self-check-list"></ul>
          </div>
        </details>
        <details class="fold">
          <summary>离线复核与资源体积</summary>
          <div class="fold-body">
            <p>运行 <code>npm run verify</code> 可复核 93 项数据断言、轨道起点、筛选与外推。<code>npm run verify:ui</code> 构建后用 Chromium 测试主要操作。页面内自检仅核对其中一部分。</p>
            <p>从项目已有冻结数据重建时，依次使用 <code>npm run satcat</code>、<code>npm run runtime-data</code> 和 <code>npm run history</code>。重新抓取在线数据会得到其他日期的记录，复核本版时请保留原快照。</p>
            <p>上方体积统计包含主点云、碎片层、编目统计、历史和海岸线。另有约 1.71 MiB 地球影像、218 KiB 速度表。名称表约 223 KiB。站点版在检索或选中时加载名称表，选中后再加载模型代码。单文件版直接包含运行资源，可在电脑上双击打开。</p>
          </div>
        </details>
        <details class="fold">
          <summary>资源署名、原创工作与 AI 辅助</summary>
          <div class="fold-body">
            <ul>
              <li>编目和根数来自 <a href="https://celestrak.org/">CelesTrak</a>。海岸线来自 Natural Earth，经 world-atlas 提供。</li>
              <li>地表来自 NASA Earth Observatory 的 <a href="https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-topography-bathymetry/">Blue Marble Next Generation</a>，Reto Stöckli，2004 年 10 月。</li>
              <li>云层来自 NASA Earth Observatory 的 <a href="https://science.nasa.gov/earth/earth-observatory/the-blue-marble-true-color-global-imagery-at-1km-resolution/">Blue Marble 2002</a>。夜光来自 <a href="https://science.nasa.gov/earth/earth-observatory/earth-at-night/maps/">Black Marble 2016</a>，NASA Earth Observatory，Suomi NPP / VIIRS。影像已缩放、转码并在着色器内调色。</li>
              <li>渲染使用 three.js，解算使用 satellite.js，界面使用 Phosphor Icons，均采用 MIT 许可。JetBrains Mono 字体使用 SIL OFL 1.1。</li>
            </ul>
            <p>项目完成了叙事编排、数据处理、结构建模、着色和交互设计。开发使用了大模型辅助编程与文案修订。编目、轨道和统计读数来自数据文件与计算脚本。</p>
          </div>
        </details>
      </div>

      <div class="colophon">
        <p>
          《轨道之上：一片正在增厚的碎片带》<br />
          数据历元 ${'2026-10-13'}（UTC）｜ 数据来源 CelesTrak ｜
          主点云 ${int(f.located)} 个对象，另有 ${int(f.debrisTotal)} 个碎片群对象
        </p>
        <p>
          数据快照与结构示意仅用于科普。请结合各图的统计口径阅读。
        </p>
      </div>
    </div>
  `;
}

/** 尾页顶部的规格网格。 */
export function methodSpecs(f: Figures, dataSizeKb: number): MethodSpec[] {
  return [
    { key: '数据历元', value: '2026-10-13' },
    { key: '尚无再入记录', value: `${int(f.cataloguedInOrbit)} 个` },
    { key: '主点云对象', value: `${int(f.located)} 个` },
    { key: '碎片群对象', value: `${int(f.debrisTotal)} 个` },
    { key: '轨道解算模型', value: 'SGP4 / SDP4' },
    // 这个值由加载器统计本次实际下载的字节数得出，不是写死的常量
    { key: '核心数据与海岸线', value: `约 ${fixed(dataSizeKb / 1024, 2)} MiB` },
    { key: '网络依赖', value: '本地静态资源' },
    { key: '许可', value: '详见下方资源署名' },
  ];
}
