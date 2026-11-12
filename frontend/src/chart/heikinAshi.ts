// Heikin Ashi (T12a): fungsi murni atas SELURUH daftar bar (berantai). Lazy-load riwayat lama
// dihitung ulang dari seluruh daftar, jadi hasil tidak bergantung pada urutan kedatangan data.
export interface Ohlc { timestamp: number; open: number; high: number; low: number; close: number; volume?: number }

export function toHeikinAshi<T extends Ohlc>(bars: readonly T[]): T[] {
  const out: T[] = []
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]
    const close = (b.open + b.high + b.low + b.close) / 4
    const p = out[i - 1]
    const open = p ? (p.open + p.close) / 2 : (b.open + b.close) / 2
    out.push({ ...b, open, close, high: Math.max(b.high, open, close), low: Math.min(b.low, open, close) })
  }
  return out
}

/** Bar live: ganti bar terakhir bila timestamp sama, selain itu tambah. */
export function mergeBar<T extends Ohlc>(list: T[], bar: T): T[] {
  const last = list[list.length - 1]
  if (last && last.timestamp === bar.timestamp) return [...list.slice(0, -1), bar]
  return [...list, bar]
}
