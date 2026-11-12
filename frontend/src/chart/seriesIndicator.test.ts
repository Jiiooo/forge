import { describe, expect, it } from 'vitest'
import { drawSeries, type SeriesBar } from './seriesIndicator'
import type { SeriesMode } from './chartTypes'

function mockCtx() {
  const calls: Record<string, number> = {}
  const log: string[] = []
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (t, k: string) => (k in t ? t[k] : (...a: unknown[]) => { calls[k] = (calls[k] ?? 0) + 1; log.push(`${k}(${a.join(',')})`) }),
    set: (t, k: string, v) => { t[k] = v; return true },
  }) as unknown as CanvasRenderingContext2D
  return { ctx, calls, log }
}
const data: SeriesBar[] = [
  { open: 10, high: 12, low: 9, close: 11, volume: 100 },
  { open: 11, high: 13, low: 10, close: 10.5, volume: 300 },
  { open: 10.5, high: 12, low: 9.5, close: 12, volume: 50 },
]
const run = (mode: SeriesMode, extra = {}) => {
  const m = mockCtx()
  drawSeries({ ctx: m.ctx, mode, data, from: 0, to: 5, x: (i) => i * 10, y: (v) => 100 - v, barW: 8, height: 100,
               colors: { up: '#0f0', down: '#f00', line: '#00f' }, ...extra })
  return m
}

describe('drawSeries (mode seri T12a)', () => {
  it('line: satu garis tersambung melalui semua bar terlihat', () => {
    const { calls } = run('line')
    expect(calls.moveTo).toBe(1)
    expect(calls.lineTo).toBe(2)
    expect(calls.stroke).toBe(1)
  })
  it('markers: garis + satu titik per close', () => {
    const { calls } = run('markers')
    expect(calls.arc).toBe(3)
  })
  it('step: tiap bar kecuali pertama menambah satu titik siku', () => {
    expect(run('step').calls.lineTo).toBe(4)   // 1 + 2*2 titik = 5 titik, 4 lineTo
  })
  it('hlc: dua isi (H-C hijau, C-L merah) dan tiga garis', () => {
    const { calls } = run('hlc')
    expect(calls.fill).toBe(2)
    expect(calls.stroke).toBe(3)
  })
  it('baseline: dua wilayah terpotong + garis dasar, memakai baseline yang diberikan', () => {
    const { calls, log } = run('baseline', { baseline: 11 })
    expect(calls.clip).toBe(2)
    expect(calls.fill).toBe(2)
    expect(log.some((l) => l.startsWith('moveTo(0,89)'))).toBe(true)   // y(11) = 89
  })
  it('columns: satu kolom per bar dari dasar pane', () => {
    const { log } = run('columns')
    const rects = log.filter((l) => l.startsWith('fillRect'))
    expect(rects).toHaveLength(3)
    expect(rects[0]).toBe('fillRect(-3,89,6,11)')
  })
  it('highlow: satu batang per bar', () => {
    expect(run('highlow').log.filter((l) => l.startsWith('fillRect'))).toHaveLength(3)
  })
  it('volcandle: lebar badan sebanding tick volume', () => {
    const w = run('volcandle').log.filter((l) => l.startsWith('fillRect')).map((l) => Number(l.split(',')[2]))
    expect(w[1]).toBeGreaterThan(w[0])
    expect(w[0]).toBeGreaterThan(w[2])
  })
  it('rentang kosong/di luar data tidak menggambar apa pun', () => {
    const m = mockCtx()
    drawSeries({ ctx: m.ctx, mode: 'line', data, from: 10, to: 20, x: (i) => i, y: (v) => v, barW: 8, height: 100, colors: { up: 'a', down: 'b', line: 'c' } })
    expect(m.calls.stroke).toBeUndefined()
  })
})
