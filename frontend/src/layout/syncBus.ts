// Sinkron crosshair + waktu antar chart (T13A-3, D10-7). Jalur resmi KLineChart v10.1:
//  - crosshair: `chart.executeAction('onCrosshairChange', {x,y})` hanya menyetel crosshair (notExecuteAction) → tidak memicu
//    callback onCrosshairChange lagi, jadi tidak ada loop; callback hanya tembak untuk gerak mouse asli.
//  - waktu: `chart.scrollToTimestamp`. Hanya chart AKTIF yang memancarkan scroll/zoom; penerima tidak memancar.
import type { Chart } from 'klinecharts'

interface Reg { chart: Chart }
const charts = new Map<string, Reg>()
export const syncState = { crosshair: false, time: false, replaying: false }
let raf = 0
let pending = new Map<string, () => void>()   // satu tugas per jenis: emit beruntun digabung, yang terakhir menang
const schedule = (key: string, fn: () => void) => {
  pending.set(key, fn)
  if (raf) return
  const run = () => { raf = 0; const p = pending; pending = new Map(); p.forEach((f) => f()) }
  raf = typeof requestAnimationFrame === 'function' ? requestAnimationFrame(run) : (setTimeout(run, 16) as unknown as number)
}

export function registerChart(id: string, chart: Chart): () => void {
  charts.set(id, { chart })
  return () => { if (charts.get(id)?.chart === chart) charts.delete(id) }
}

/** Mouse bergerak di chart `from` pada `timestamp` (null = keluar). Pane lain menampilkan crosshair di bar terdekat ≤ waktu itu. */
export function emitCrosshair(from: string, timestamp: number | null): void {
  if (!syncState.crosshair) return
  const latest = { from, timestamp }
  schedule('x', () => {
    for (const [id, { chart }] of charts) {
      if (id === latest.from) continue
      try {
        if (latest.timestamp == null) { chart.executeAction('onCrosshairChange', null as never); continue }
        const list = chart.getDataList()
        let i = -1
        for (let lo = 0, hi = list.length - 1; lo <= hi;) { const m = (lo + hi) >> 1; if (list[m].timestamp <= latest.timestamp) { i = m; lo = m + 1 } else hi = m - 1 }
        if (i < 0) continue
        const pt = chart.convertToPixel({ timestamp: list[i].timestamp, value: list[i].close }, { paneId: 'candle_pane' }) as { x?: number; y?: number }
        if (typeof pt.x === 'number') chart.executeAction('onCrosshairChange', { x: pt.x, y: pt.y, paneId: 'candle_pane' })
      } catch { /* chart sedang dibongkar */ }
    }
  })
}

/** Chart aktif di-scroll/zoom: bar kanan yang terlihat diikuti pane lain. Mati bila replay berjalan. */
export function emitTime(from: string): void {
  if (!syncState.time || syncState.replaying) return
  schedule('t', () => {
    const src = charts.get(from)?.chart
    if (!src) return
    const list = src.getDataList()
    const r = src.getVisibleRange()
    const bar = list[Math.min(r.to - 1, list.length - 1)]
    if (!bar) return
    for (const [id, { chart }] of charts) if (id !== from) { try { chart.scrollToTimestamp(bar.timestamp) } catch { /* dibongkar */ } }
  })
}
