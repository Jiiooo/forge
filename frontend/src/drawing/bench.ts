// Halaman uji kinerja spike 3a: buka aplikasi dengan ?bench=500.
// Membuat N gambar campuran di chart aktif, lalu menggeser chart bolak-balik selama 5 dtk sambil
// mencatat waktu antar-frame (requestAnimationFrame). Hasil: p50/p95/maks dalam ms (kriteria rencana §1).
import type { Chart } from 'klinecharts'
import { overlayName, registerDrawingOverlays } from './overlays'

export interface BenchResult {
  objects: number      // objek yang benar-benar ada di chart (getOverlays), bukan jumlah yang diminta
  visible: number      // objek yang titik pertamanya ada di rentang bar yang tampil saat selesai
  frames: number; p50: number; p95: number; max: number; ua: string; width: number
}

const MIX = ['fibret', 'pitchfork', 'long', 'short', 'path'] as const

export function benchCount(search: string): number | null {
  const n = Number(new URLSearchParams(search).get('bench'))
  return Number.isInteger(n) && n > 0 && n <= 5000 ? n : null
}

/** Sebar N gambar di atas data yang termuat (deterministik: seed tetap agar hasil antar-perangkat sebanding). */
/** visibleOnly: semua objek di ±140 bar terakhir (kasus terburuk: semuanya tampil di layar sekaligus). */
export function placeBenchObjects(chart: Chart, n: number, digits: number, visibleOnly = false): number {
  registerDrawingOverlays()
  const data = chart.getDataList()
  if (data.length < 30) return 0
  let seed = 42
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2 ** 31; return seed / 2 ** 31 }
  chart.removeOverlay({ groupId: 'td-bench' })
  for (let i = 0; i < n; i++) {
    const tool = MIX[i % MIX.length]
    const lo = visibleOnly ? Math.max(0, data.length - 140) : 0
    const j = lo + Math.floor(rnd() * (data.length - 25 - lo))
    const a = data[j], b = data[j + 8], c = data[j + 16]
    const pts = tool === 'fibret' ? [{ timestamp: a.timestamp, value: a.low }, { timestamp: b.timestamp, value: b.high }]
      : tool === 'pitchfork' ? [{ timestamp: a.timestamp, value: a.low }, { timestamp: b.timestamp, value: b.high }, { timestamp: c.timestamp, value: c.low }]
      : tool === 'long' ? [{ timestamp: a.timestamp, value: a.close }, { timestamp: a.timestamp, value: a.low }, { timestamp: c.timestamp, value: a.high }]
      : tool === 'short' ? [{ timestamp: a.timestamp, value: a.close }, { timestamp: a.timestamp, value: a.high }, { timestamp: c.timestamp, value: a.low }]
      : [a, b, c, data[j + 24]].map((k) => ({ timestamp: k.timestamp, value: k.close }))
    chart.createOverlay({ name: overlayName(tool), groupId: 'td-bench', points: pts, extendData: { digits } })
  }
  return chart.getOverlays({ groupId: 'td-bench' }).length
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]

/** null bila chart dibuang/diganti di tengah pengukuran (hasil tidak sah). */
export async function runBench(chart: Chart, n: number, digits: number, isAlive: () => boolean,
                               durationMs = 5000): Promise<BenchResult | null> {
  // data dari callback getBars baru masuk ke chart setelah itu; tunggu sampai bar tersedia (maks 10 dtk)
  for (let i = 0; i < 100 && chart.getDataList().length < 30; i++) await new Promise((r) => setTimeout(r, 100))
  placeBenchObjects(chart, n, digits, new URLSearchParams(window.location.search).get('visible') === '1')
  await new Promise((r) => setTimeout(r, 500))  // biarkan render awal selesai
  const deltas: number[] = []
  const start = performance.now()
  let last = start, dir = 1, moved = 0
  await new Promise<void>((done) => {
    const step = (now: number) => {
      deltas.push(now - last)
      last = now
      chart.scrollByDistance(dir * 6)  // pan 6 px per frame, balik arah tiap 300 px
      moved += 6
      if (moved >= 300) { dir = -dir; moved = 0 }
      if (now - start < durationMs) requestAnimationFrame(step)
      else done()
    }
    requestAnimationFrame(step)
    // Tab tersembunyi tidak menjalankan requestAnimationFrame: jangan menunggu selamanya
    setTimeout(done, durationMs + 3000)
  })
  if (!isAlive()) return null
  const s = deltas.slice(1).sort((x, y) => x - y)
  const range = chart.getVisibleRange()
  const data = chart.getDataList()
  const t0 = data[range.from]?.timestamp ?? 0, t1 = data[Math.max(0, range.to - 1)]?.timestamp ?? 0
  const visible = chart.getOverlays({ groupId: 'td-bench' })
    .filter((o) => { const t = o.points[0]?.timestamp ?? -1; return t >= t0 && t <= t1 }).length
  const res: BenchResult = {
    objects: chart.getOverlays({ groupId: 'td-bench' }).length, visible, frames: s.length, p50: round(pct(s, 0.5)), p95: round(pct(s, 0.95)), max: round(s[s.length - 1] ?? 0),
    ua: navigator.userAgent, width: window.innerWidth,
  }
  ;(window as unknown as { __tdBench?: BenchResult }).__tdBench = res
  console.info('TradeDesk bench', res)
  return res
}

const round = (v: number) => Math.round(v * 10) / 10
