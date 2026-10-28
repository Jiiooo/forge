import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PineBar, PineResult } from './host'
import { mergeTail, PineScheduler, TAIL_BARS, TICK_DEBOUNCE_MS, type JobSpec, type Runner } from './scheduler'

const bars = (n: number, start = 0): PineBar[] => Array.from({ length: n }, (_, i) => ({ openTime: (start + i) * 3600_000, open: 1, high: 1, low: 1, close: start + i, volume: 1 }))
const result = (b: PineBar[], tag = 0): PineResult => ({
  overlay: true, title: 't', warnings: [], ignored: [],
  plots: [{ key: 'a', title: 'a', kind: 'line', color: '#2962ff', values: b.map((x) => x.close + tag) }],
})
const spec = (over: Partial<JobSpec> = {}): JobSpec => ({ src: 's', inputs: {}, sig: 'v1', ...over })

let calls: { n: number; first: number }[] = []
let runner: Runner
let now = 0
let sched: PineScheduler
beforeEach(() => {
  vi.useFakeTimers()
  calls = []
  now = 1_000_000
  runner = { run: async (req) => { calls.push({ n: req.bars.length, first: req.bars[0].openTime }); return result(req.bars, calls.length * 1000) } }
  sched = new PineScheduler(runner, () => now)
})
afterEach(() => vi.useRealTimers())

const settle = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms) }

describe('PineScheduler: kapan menghitung', () => {
  it('pertama: hitung penuh semua bar', async () => {
    const p = sched.request('i1', spec(), bars(1500))
    await settle()
    const snap = await p
    expect(calls).toEqual([{ n: 1500, first: 0 }])
    expect(snap.result?.plots[0].values).toHaveLength(1500)
    expect(snap.times).toHaveLength(1500)
  })
  it('tick pada bar berjalan: tidak menghitung per tick, debounce ≥ 1 dtk', async () => {
    const b = bars(1500)
    const p = sched.request('i1', spec(), b); await settle(); await p
    expect(calls).toHaveLength(1)
    now += 10
    for (let i = 0; i < 50; i++) { void sched.request('i1', spec(), b); now += 5; await settle(5) }    // 50 tick dalam ~250 ms
    expect(calls).toHaveLength(1)                         // belum ada hitung baru
    now += TICK_DEBOUNCE_MS; await settle(TICK_DEBOUNCE_MS + 10)
    expect(calls).toHaveLength(2)                         // satu hitung untuk semua tick tadi
    expect(calls[1].n).toBe(TAIL_BARS)
  })
  it('bar baru tertutup: hitung ulang hanya 1000 bar terakhir, digabung ke hasil lama', async () => {
    const b = bars(1500)
    let p = sched.request('i1', spec(), b); await settle(); await p
    const b2 = bars(1501)
    p = sched.request('i1', spec(), b2); await settle()
    const snap = await p
    expect(calls[1]).toEqual({ n: TAIL_BARS, first: 501 * 3600_000 })
    expect(snap.times).toHaveLength(1501)
    expect(snap.result?.plots[0].values).toHaveLength(1501)
    const v = snap.result!.plots[0].values!
    expect(v[0]).toBe(0 + 1000)            // bar lama tetap dari hitung penuh (tag 1000)
    expect(v[1500]).toBe(1500 + 2000)      // bar baru dari hitung ekor (tag 2000)
  })
  it('input/skrip/simbol berubah (sig beda): hitung penuh lagi', async () => {
    const b = bars(1200)
    let p = sched.request('i1', spec(), b); await settle(); await p
    p = sched.request('i1', spec({ sig: 'v2', inputs: { len: 5 } }), b); await settle(); await p
    expect(calls.map((c) => c.n)).toEqual([1200, 1200])
  })
  it('riwayat lebih lama dimuat (bar awal berubah): hitung penuh', async () => {
    let p = sched.request('i1', spec(), bars(1000, 100)); await settle(); await p
    p = sched.request('i1', spec(), bars(1500, 0)); await settle(); await p
    expect(calls.map((c) => c.n)).toEqual([1000, 1500])
  })
  it('data awal sangat besar dibatasi 5000 bar', async () => {
    const p = sched.request('i1', spec(), bars(7000)); await settle(); await p
    expect(calls[0].n).toBe(5000)
  })
  it('permintaan saat hitung berjalan tidak menumpuk: satu hitung susulan', async () => {
    let release: (r: PineResult) => void = () => {}
    const slow: Runner = { run: (req) => { calls.push({ n: req.bars.length, first: 0 }); return new Promise((res) => { release = res }) } }
    const s = new PineScheduler(slow, () => now)
    const b = bars(100)
    const p1 = s.request('i1', spec(), b); await settle()
    const p2 = s.request('i1', spec(), bars(101)); const p3 = s.request('i1', spec(), bars(102))
    release(result(b)); await p1
    await settle(); release(result(bars(102))); await Promise.all([p2, p3])
    expect(calls.length).toBe(2)
  })
})

describe('PineScheduler: galat', () => {
  it('galat tercatat, hasil kosong, dan tidak dihitung ulang tiap permintaan sampai sig berubah', async () => {
    let n = 0
    const bad: Runner = { run: async () => { n++; throw new Error('Skrip Pine melewati batas waktu 3 detik') } }
    const s = new PineScheduler(bad, () => now)
    const b = bars(100)
    let p = s.request('i1', spec(), b); await settle(); let snap = await p
    expect(snap.result).toBeNull()
    expect(snap.error).toMatch(/batas waktu/)
    for (let i = 0; i < 5; i++) { snap = await s.request('i1', spec(), b); await settle(1500) }
    expect(n).toBe(1)
    p = s.request('i1', spec({ sig: 'v2' }), b); await settle(); await p
    expect(n).toBe(2)
  })
  it('dispose membuang keadaan', async () => {
    const p = sched.request('i1', spec(), bars(10)); await settle(); await p
    sched.dispose('i1')
    expect(sched.state('i1')).toBeNull()
  })
})

describe('mergeTail', () => {
  it('waktu awal ekor tidak ada di hasil lama → null (pemanggil memakai hasil ekor saja)', () => {
    const b = bars(10)
    expect(mergeTail(result(b), b.map((x) => x.openTime), result(bars(3, 50)), bars(3, 50).map((x) => x.openTime))).toBeNull()
  })
})
