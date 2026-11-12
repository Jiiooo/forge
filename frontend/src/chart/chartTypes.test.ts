import { describe, expect, it } from 'vitest'
import { CHART_TYPE_DEFS, MAX_FAV_TYPES, defOf, isReadyType, normalizeFavorites, toggleFavorite } from './chartTypes'
import { normalizePrefs } from '../store'
import { toHeikinAshi, mergeBar } from './heikinAshi'
import { candleStylesFor } from './seriesIndicator'

describe('katalog & prefs', () => {
  it('id unik; tipe T12b yang dibatalkan tidak ada dan tidak valid', () => {
    const ids = CHART_TYPE_DEFS.map((d) => d.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(isReadyType('renko')).toBe(false)
    expect(isReadyType('heikin')).toBe(true)
    for (const x of ['renko', 'linebreak', 'kagi', 'pnf', 'range', 'footprint', 'tpo', 'svp']) {
      expect(isReadyType(x)).toBe(false)
      expect(ids).not.toContain(x)
    }
    expect(CHART_TYPE_DEFS).toHaveLength(13)
  })
  it('nilai lama tetap valid, tidak dikenal kembali ke Candles', () => {
    expect(normalizePrefs({ chartType: 'area' }).chartType).toBe('area')
    expect(normalizePrefs({ chartType: 'ohlc' }).chartType).toBe('ohlc')
    expect(normalizePrefs({ chartType: 'pie' }).chartType).toBe('candle_solid')
    expect(normalizePrefs({ chartType: 'renko' }).chartType).toBe('candle_solid')
    expect(normalizePrefs({ chartType: 'footprint', chartTypeFavorites: ['kagi', 'tpo', 'line'] })).toMatchObject({ chartType: 'candle_solid', chartTypeFavorites: ['line'] })
  })
  it('favorit: id asing dibuang, unik, maks 4', () => {
    expect(normalizeFavorites(['line', 'line', 'x', 'renko', 'area'])).toEqual(['line', 'area'])
    expect(normalizeFavorites(['line', 'area', 'step', 'columns', 'highlow'])).toHaveLength(MAX_FAV_TYPES)
    expect(normalizePrefs({ chartTypeFavorites: ['line', 'zzz'] }).chartTypeFavorites).toEqual(['line'])
    expect(normalizePrefs({}).chartTypeFavorites).toBeUndefined()
  })
  it('toggleFavorite menambah, menghapus, dan menahan di batas', () => {
    expect(toggleFavorite([], 'line')).toEqual(['line'])
    expect(toggleFavorite(['line'], 'line')).toEqual([])
    const full = ['line', 'area', 'step', 'columns'] as const
    expect(toggleFavorite([...full], 'highlow')).toEqual([...full])
  })
  it('gaya candle: seri = area transparan, line = area tanpa isi, native = tipe bawaan', () => {
    const c = (id: Parameters<typeof defOf>[0]) => candleStylesFor(defOf(id)) as { candle: { type: string; area?: { lineSize: number } } }
    expect(c('hlc_area').candle.type).toBe('area')
    expect(c('hlc_area').candle.area?.lineSize).toBe(0)
    expect(c('line').candle.area?.lineSize).toBe(2)
    expect(c('ohlc').candle.type).toBe('ohlc')
    expect(c('heikin').candle.type).toBe('candle_solid')
  })
})

const bar = (t: number, o: number, h: number, l: number, c: number) => ({ timestamp: t, open: o, high: h, low: l, close: c })
describe('Heikin Ashi', () => {
  const raw = [bar(1, 10, 12, 9, 11), bar(2, 11, 13, 10, 12), bar(3, 12, 12.5, 8, 9)]
  it('berantai dari bar sebelumnya', () => {
    const ha = toHeikinAshi(raw)
    expect(ha[0].close).toBeCloseTo((10 + 12 + 9 + 11) / 4)
    expect(ha[0].open).toBeCloseTo(10.5)
    expect(ha[1].open).toBeCloseTo((ha[0].open + ha[0].close) / 2)
    expect(ha[2].high).toBeGreaterThanOrEqual(Math.max(ha[2].open, ha[2].close))
    expect(ha[2].low).toBeLessThanOrEqual(Math.min(ha[2].open, ha[2].close))
  })
  it('bar live (timestamp sama) memperbarui bar terakhir, bukan menambah', () => {
    const upd = mergeBar(raw, bar(3, 12, 14, 8, 13))
    expect(upd).toHaveLength(3)
    expect(toHeikinAshi(upd)[2].close).toBeCloseTo((12 + 14 + 8 + 13) / 4)
    expect(mergeBar(raw, bar(4, 9, 10, 8, 9))).toHaveLength(4)
  })
  it('riwayat lama (forward) dihitung ulang dari seluruh daftar, hasil sama dengan sekali hitung', () => {
    const older = [bar(-1, 9, 10, 8, 9.5), bar(0, 9.5, 11, 9, 10.5)]
    const all = toHeikinAshi([...older, ...raw])
    expect(all).toHaveLength(5)
    expect(all.slice(2).map((b) => b.timestamp)).toEqual([1, 2, 3])
    expect(all[2].open).toBeCloseTo((all[1].open + all[1].close) / 2)
  })
  it('tidak mengubah data masukan; daftar kosong aman', () => {
    toHeikinAshi(raw)
    expect(raw[0].open).toBe(10)
    expect(toHeikinAshi([])).toEqual([])
  })
})
