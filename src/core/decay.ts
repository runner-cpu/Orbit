/** 只适用于 history.json 的风云一号 C 分层样本。与构建脚本一样逐层取整后再求和。 */
export interface DecayBand {
  lo: number;
  alive: number;
  tauYears: number | null;
}

export function survivors(band: DecayBand, years: number): number {
  // 无法拟合的层按数量不变的情景展示，不表示已知其寿命无限长。
  return band.tauYears === null ? band.alive : Math.round(band.alive * Math.exp(-years / band.tauYears));
}

/** 无法估计时间常数的层。在整个情景中，这部分沿用快照计数。 */
export function heldCount(bands: DecayBand[]): number {
  return bands.reduce((sum, b) => sum + (b.tauYears === null ? b.alive : 0), 0);
}

export function remainingAt(bands: DecayBand[], years: number, minKm = 0): number {
  let total = 0;
  for (const band of bands) if (band.lo >= minKm) total += survivors(band, years);
  return total;
}
