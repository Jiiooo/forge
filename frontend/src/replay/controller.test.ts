import { describe, expect, it } from 'vitest'
import type { Tf } from '../api'
import { AHEAD_MIN, ReplayController, bucketStart, tfMs, type FetchBars, type RBar, type Timer } from './controller'

const T0 = Date.UTC(2026, 0, 5, 0, 0)   // Senin 00:00 UTC
const bar = (ts: number): RBar => ({ timestamp: ts, open: ts / 1e6, high: ts / 1e6 + 2, low: ts / 1e6 - 2, close: ts / 1e6 + 1, volume: 1 })

/** Riwayat tiap TF: `count` bar mulai `first`, dan fetch meniru API (maks `limit` bar terakhir dengan waktu <= to). */
function makeFetch(first: number, count: number, log: { tf: Tf; limit: number; to?: number }[] = []): FetchBars {
  return async (tf, limit, to) => {
    log.push({ tf, limit, to })
    const p = tfMs(tf)
    const all: RBar[] = []
    for (let i = 0; i < count; i++) all.push(bar(first + i * p))
    const upto = to === undefined ? all : all.filter((b) => b.timestamp <= to)
    return upto.slice(-limit)
  }
}

class FakeTimer implements Timer {
  fn: (() => void) | null = null
  ms = 0
  cleared = 0
  set(fn: () => void, ms: number) { this.fn = fn; this.ms = ms; return 1 }
  clear() { this.fn = null; this.cleared++ }
}

const NOW = Date.UTC(2030, 0, 1)
function make(count = 5000, first = T0, log?: { tf: Tf; limit: number; to?: number }[]) {
  const timer = new FakeTimer()
  const c = new ReplayController(makeFetch(first, count, log), timer, () => NOW)
  return { c, timer }
}

describe('bucketStart', () => {
  it('M1…H4 memakai pembagian epoch UTC', () => {
    expect(bucketStart(Date.UTC(2026, 0, 5, 10, 15), 'H1')).toBe(Date.UTC(2026, 0, 5, 10))
    expect(bucketStart(Date.UTC(2026, 0, 5, 10, 59), 'M30')).toBe(Date.UTC(2026, 0, 5, 10, 30))
    expect(bucketStart(Date.UTC(2026, 0, 5, 10, 15), 'H4')).toBe(Date.UTC(2026, 0, 5, 8))
  })
  it('D1 = hari UTC, W1 = Senin UTC, MN1 = awal bulan UTC', () => {
    expect(bucketStart(Date.UTC(2026, 0, 7, 23, 59), 'D1')).toBe(Date.UTC(2026, 0, 7))
    expect(bucketStart(Date.UTC(2026, 0, 11, 23, 0), 'W1')).toBe(Date.UTC(2026, 0, 5))   // Minggu → Senin sebelumnya
    expect(bucketStart(Date.UTC(2026, 0, 5, 0, 0), 'W1')).toBe(Date.UTC(2026, 0, 5))
    expect(bucketStart(Date.UTC(2026, 0, 4, 23, 0), 'W1')).toBe(Date.UTC(2025, 11, 29))
    expect(bucketStart(Date.UTC(2026, 1, 28, 23, 0), 'MN1')).toBe(Date.UTC(2026, 1, 1))
    expect(bucketStart(Date.UTC(2026, 11, 31, 23, 0), 'MN1')).toBe(Date.UTC(2026, 11, 1))
  })
})

describe('bucketStart sejajar jam broker (T17-2)', () => {
  const H = 3_600_000, OFF = 3 * H           // broker UTC+3
  const day = Date.UTC(2026, 0, 5) - OFF      // awal hari broker 5 Jan 2026
  it('H4 resmi mulai dari 00:00 jam broker, bukan epoch UTC', () => {
    expect(bucketStart(day + 5 * H, 'H4', OFF)).toBe(day + 4 * H)
    expect(bucketStart(day + 5 * H, 'H4', 0)).not.toBe(day + 4 * H)
  })
  it('TF kustom: hari baru memulai kotak baru, kotak terakhir lebih pendek', () => {
    expect(bucketStart(day + 22 * H, 'H5', OFF)).toBe(day + 20 * H)
    expect(bucketStart(day + 24 * H + H, 'H5', OFF)).toBe(day + 24 * H)
    expect(bucketStart(day + 100 * 60_000, 'M45', OFF)).toBe(day + 90 * 60_000)
  })
  it('D1 dan D<n> pada hari broker, kelipatan dari epoch', () => {
    expect(bucketStart(day + 10 * H, 'D1', OFF)).toBe(day)
    const n = Math.floor((day + OFF) / 86_400_000)
    const start = Math.floor(n / 2) * 2 * 86_400_000 - OFF
    expect(bucketStart(day + 10 * H, 'D2', OFF)).toBe(start)
  })
  it('replay M45: canServe habis dibagi, M45 dari M15 tersusun benar', async () => {
    const { c } = make()
    c.offsetMs = OFF
    await c.start('M15', Date.UTC(2026, 0, 5, 10, 15))
    expect(c.canServe('M45')).toBe(true)
    expect(c.canServe('M20')).toBe(false)
    expect(c.canServe('M7')).toBe(false)
    const bars = c.visibleBars('M45')
    for (const b of bars) expect((b.timestamp + OFF) % (15 * 60_000)).toBe(0)
  })
})

describe('ReplayController', () => {
  it('H1 dari M15 di kursor 10:15 → bar H1 10:00 parsial sampai 10:15', async () => {
    const { c } = make()
    await c.start('M15', Date.UTC(2026, 0, 5, 10, 15))
    const h1 = c.visibleBars('H1')
    const last = h1[h1.length - 1]
    const m = [10 * 60, 10 * 60 + 15].map((min) => bar(T0 + min * 60_000))
    expect(last.timestamp).toBe(Date.UTC(2026, 0, 5, 10))
    expect(last.open).toBe(m[0].open)
    expect(last.high).toBe(Math.max(m[0].high, m[1].high))
    expect(last.low).toBe(Math.min(m[0].low, m[1].low))
    expect(last.close).toBe(m[1].close)           // bar 10:30 dan 10:45 belum ikut
    expect(last.volume).toBe(2)
  })

  it('tidak pernah memperlihatkan bar masa depan (kursor + TF acak)', async () => {
    const { c } = make(3000)
    await c.start('M5', T0 + 3000 * 60_000)
    let seed = 7
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    const tfs: Tf[] = ['M5', 'M15', 'H1', 'H4', 'D1', 'W1', 'MN1']
    for (let i = 0; i < 60; i++) {
      c.step(1)
      if (rnd() < 0.3) c.step(-1)
      const tf = tfs[Math.floor(rnd() * tfs.length)]
      const cur = c.cursorTime!
      for (const b of c.visibleBars(tf)) expect(b.timestamp).toBeLessThanOrEqual(cur)
      expect(c.lastBar(tf)!.timestamp).toBeLessThanOrEqual(cur)
    }
  })

  it('agregasi inkremental sama dengan hitung penuh', async () => {
    const { c } = make()
    await c.start('M15', T0 + 15 * 60_000)
    c.visibleBars('H4'); c.visibleBars('D1'); c.visibleBars('H1')   // isi cache
    for (let i = 0; i < 300; i++) c.step(1)
    const incremental = ['H1', 'H4', 'D1'].map((tf) => c.visibleBars(tf as Tf))
    const { c: fresh } = make()
    await fresh.start('M15', c.cursorTime!)
    const full = ['H1', 'H4', 'D1'].map((tf) => fresh.visibleBars(tf as Tf))
    // jendela konteks berbeda (1000 bar), jadi bandingkan bar yang dimiliki keduanya
    for (let k = 0; k < 3; k++) {
      const a = new Map(incremental[k].map((b) => [b.timestamp, b]))
      for (const b of full[k].slice(1)) expect(a.get(b.timestamp)).toEqual(b)
    }
  })

  it('step maju/mundur di batas', async () => {
    const { c } = make(10)
    await c.start('M15', T0 + 15 * 60_000 * 2)
    await c.ensureAhead()
    expect(c.step(-1)).toBe(true)
    expect(c.step(-1)).toBe(true)
    expect(c.step(-1)).toBe(false)               // sudah di bar pertama
    expect(c.cursorTime).toBe(T0)
    while (c.step(1));
    expect(c.cursorTime).toBe(T0 + 9 * 15 * 60_000)
    expect(c.atEnd).toBe(true)
  })

  it('kecepatan menentukan interval timer; play berhenti di ujung', async () => {
    const { c, timer } = make(5)
    await c.start('M15', T0)
    await c.ensureAhead()
    c.play()
    expect(timer.ms).toBe(1000)
    c.setSpeed(10)
    expect(timer.ms).toBe(100)
    c.setSpeed(0.5)
    expect(timer.ms).toBe(2000)
    for (let i = 0; i < 10 && c.playing; i++) timer.fn?.()
    expect(c.playing).toBe(false)
    expect(c.atEnd).toBe(true)
    c.play()
    expect(c.playing).toBe(false)                // di ujung: play tidak mulai
  })

  it('pause menghentikan timer', async () => {
    const { c, timer } = make()
    await c.start('M15', T0 + 3_600_000)
    c.play(); c.pause()
    expect(timer.fn).toBeNull()
    expect(c.playing).toBe(false)
  })

  it('ganti ke TF lebih kecil mempertahankan waktu kursor', async () => {
    const { c } = make()
    await c.start('M15', T0 + 5 * 3_600_000 + 15 * 60_000)
    expect(c.canServe('M5')).toBe(false)
    expect(c.visibleBars('M5')).toEqual([])
    await c.rebase('M5')
    expect(c.base).toBe('M5')
    expect(c.cursorTime).toBe(T0 + 5 * 3_600_000 + 15 * 60_000)
    expect(c.canServe('M15')).toBe(true)
    const last = c.visibleBars('M5').at(-1)!
    expect(last.timestamp).toBe(c.cursorTime)
  })

  it('memuat blok berikutnya saat sisa bar < 500 tanpa menjeda play', async () => {
    const log: { tf: Tf; limit: number; to?: number }[] = []
    const { c, timer } = make(6000, T0, log)
    await c.start('M15', T0 + 100 * 15 * 60_000)
    await c.ensureAhead()
    expect(c.ahead).toBeGreaterThanOrEqual(AHEAD_MIN)
    const calls = log.length
    c.play()
    for (let k = 0; k < 40; k++) {                // jauh melewati blok pertama; pemuatan berjalan di sela-sela
      for (let i = 0; i < 100; i++) timer.fn?.()
      await new Promise((r) => setTimeout(r, 0))
    }
    expect(log.length).toBeGreaterThan(calls)     // blok baru diminta
    expect(c.cursorTime! - T0).toBeGreaterThan(2500 * 15 * 60_000)
    expect(c.playing).toBe(true)                  // tidak dijeda saat memuat
  })

  it('tanggal lebih tua dari riwayat → mulai di bar tertua + pesan', async () => {
    const { c } = make(2000, T0 + 100 * 86_400_000)
    await c.start('M15', T0)
    expect(c.cursorTime).toBe(T0 + 100 * 86_400_000)
    expect(c.message).toMatch(/^Riwayat terminal hanya sampai 2026-04-15/)
  })

  it('kesenjangan panjang (akhir pekan) tidak dianggap akhir data', async () => {
    const first = T0
    const fetchBars: FetchBars = async (tf, limit, to) => {
      const p = tfMs(tf)
      const all = [...Array.from({ length: 50 }, (_, i) => bar(first + i * p)),
                   ...Array.from({ length: 50 }, (_, i) => bar(first + 50 * p + 5000 * p + i * p))]
      return all.filter((b) => to === undefined || b.timestamp <= to).slice(-limit)
    }
    const c = new ReplayController(fetchBars, new FakeTimer(), () => NOW)
    await c.start('M15', first + 49 * 15 * 60_000)
    await c.ensureAhead()
    expect(c.ahead).toBe(50)
    expect(c.atEnd).toBe(false)
  })

  it('seekTime melompat ke bar terakhir <= t', async () => {
    const { c } = make()
    await c.start('M15', T0 + 3_600_000)
    await c.seekTime(T0 + 3 * 86_400_000 + 7 * 60_000)
    expect(c.cursorTime).toBe(T0 + 3 * 86_400_000)
    await c.seekTime(T0 + 3_600_000)             // mundur masih dalam konteks
    expect(c.cursorTime).toBe(T0 + 3_600_000)
  })

  it('stop mengosongkan data', async () => {
    const { c } = make()
    await c.start('M15', T0 + 3_600_000)
    c.stop()
    expect(c.active).toBe(false)
    expect(c.visibleBars('M15')).toEqual([])
  })
})
