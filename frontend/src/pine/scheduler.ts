// Jadwal hitung Pine per instance (tanpa hitung per tick):
//  - penuh : saat dipasang, input/skrip/simbol/TF berubah, atau bar awal berubah (riwayat lebih lama dimuat) → semua bar (≤ 5000)
//  - ekor  : saat bar baru tertutup → hitung ulang 1000 bar terakhir, digabung ke hasil lama
//  - tick  : bar berjalan berubah → debounce ≥ 1 dtk sejak hitung terakhir, juga 1000 bar terakhir
// Hitung berjalan di sandbox (async): chart tidak menunggu, indikator kosong sampai hasil pertama datang.
import type { PineBar, PinePlot, PineResult } from './host'

export const FULL_CAP = 5000
export const TAIL_BARS = 1000
export const TICK_DEBOUNCE_MS = 1000

export type Mode = 'tick' | 'tail' | 'full'
const RANK: Record<Mode, number> = { tick: 0, tail: 1, full: 2 }

export interface Snapshot { result: PineResult | null; times: number[]; error: string | null; stat?: { ms: number; bars: number; mode: Mode } }
export interface Runner { run(req: { src: string; bars: PineBar[]; inputs: Record<string, number | string | boolean> }): Promise<PineResult> }
export interface JobSpec { src: string; inputs: Record<string, number | string | boolean>; sig: string }

interface State {
  sig: string; result: PineResult | null; times: number[]; error: string | null
  lastRun: number; running: boolean; mode: Mode | null
  timer: ReturnType<typeof setTimeout> | null
  latest: { spec: JobSpec; bars: PineBar[] } | null
  waiters: ((s: Snapshot) => void)[]
  lastMs: number
  stat: { ms: number; bars: number; mode: Mode } | null
}

const indexOfTime = (times: number[], t: number): number => {
  let lo = 0, hi = times.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (times[mid] === t) return mid
    if (times[mid] < t) lo = mid + 1; else hi = mid - 1
  }
  return -1
}

const padNull = <T>(n: number): (T | null)[] => new Array<T | null>(n).fill(null)

/** Gabungkan hasil ekor ke hasil lama: bar sebelum `k` dari lama, bar mulai `k` dari baru. */
export function mergeTail(prev: PineResult, prevTimes: number[], next: PineResult, nextTimes: number[]): { result: PineResult; times: number[] } | null {
  const k = indexOfTime(prevTimes, nextTimes[0])
  if (k < 0) return null
  const prevBy = new Map(prev.plots.map((p) => [p.key, p]))
  const plots: PinePlot[] = next.plots.map((p) => {
    if (p.kind === 'hline') return p
    const o = prevBy.get(p.key)
    const ov = o && o.kind === p.kind && o.values ? o.values.slice(0, k) : padNull<number>(k)
    const merged: PinePlot = { ...p, values: p.values ? [...ov, ...p.values] : null }
    if (p.colors || o?.colors) {
      const oc = o?.colors ? o.colors.slice(0, k) : padNull<string>(k)
      merged.colors = [...oc, ...(p.colors ?? padNull<string>(nextTimes.length))]
    }
    return merged
  })
  return { result: { ...next, plots }, times: [...prevTimes.slice(0, k), ...nextTimes] }
}

export class PineScheduler {
  private st = new Map<string, State>()

  private runner: Runner
  private now: () => number

  constructor(runner: Runner, now: () => number = Date.now) {
    this.runner = runner
    this.now = now
  }

  state(id: string): Snapshot | null {
    const s = this.st.get(id)
    return s ? { result: s.result, times: s.times, error: s.error, ...(s.stat ? { stat: s.stat } : {}) } : null
  }

  dispose(id: string): void {
    const s = this.st.get(id)
    if (s?.timer) clearTimeout(s.timer)
    this.st.delete(id)
  }

  /** Minta hasil terbaru untuk instance; janji selesai ketika hitung yang menyusul permintaan ini selesai. */
  request(id: string, spec: JobSpec, bars: PineBar[]): Promise<Snapshot> {
    let s = this.st.get(id)
    if (!s) {
      s = { sig: '', result: null, times: [], error: null, lastRun: 0, running: false, mode: null, timer: null, latest: null, waiters: [], lastMs: 0, stat: null }
      this.st.set(id, s)
    }
    s.latest = { spec, bars }
    if (s.error && s.sig === spec.sig && !s.running) return Promise.resolve({ result: null, times: [], error: s.error })   // galat tetap sampai skrip/input berubah
    const mode = this.classify(s, spec, bars)
    s.mode = s.mode && RANK[s.mode] > RANK[mode] ? s.mode : mode
    return new Promise<Snapshot>((resolve) => {
      s.waiters.push(resolve)
      this.schedule(id, s)
    })
  }

  private classify(s: State, spec: JobSpec, bars: PineBar[]): Mode {
    if (s.sig !== spec.sig || !s.result || bars.length === 0 || s.times.length === 0) return 'full'
    if (bars[0].openTime !== s.times[0]) return 'full'
    if (bars[bars.length - 1].openTime !== s.times[s.times.length - 1]) return 'tail'
    return 'tick'
  }

  private schedule(id: string, s: State): void {
    if (s.running) return           // selesai → jadwalkan ulang bila s.mode terisi
    if (s.timer) clearTimeout(s.timer)
    const delay = s.mode === 'tick' ? Math.max(0, s.lastRun + TICK_DEBOUNCE_MS - this.now()) : 0
    s.timer = setTimeout(() => { s.timer = null; void this.exec(id, s) }, delay)
  }

  private async exec(id: string, s: State): Promise<void> {
    if (this.st.get(id) !== s || !s.latest || !s.mode) return
    const { spec, bars } = s.latest
    const mode = s.mode
    s.mode = null
    const waiters = s.waiters.splice(0)
    s.running = true
    const slice = mode === 'full' ? bars.slice(-FULL_CAP) : bars.slice(-TAIL_BARS)
    const times = slice.map((b) => b.openTime)
    const t0 = this.now()
    try {
      const r = await this.runner.run({ src: spec.src, bars: slice, inputs: spec.inputs })
      if (this.st.get(id) === s) {
        const merged = mode !== 'full' && s.result && s.sig === spec.sig ? mergeTail(s.result, s.times, r, times) : null
        if (mode === 'full' || !merged) {
          s.result = r; s.times = times
        } else { s.result = merged.result; s.times = merged.times }
        s.sig = spec.sig
        s.error = null
      }
    } catch (e) {
      if (this.st.get(id) === s) { s.result = null; s.times = []; s.error = (e as Error).message; s.sig = spec.sig }
    }
    s.running = false
    s.lastRun = this.now()
    s.lastMs = s.lastRun - t0
    s.stat = { ms: s.lastMs, bars: slice.length, mode }   // waktu dinding: kirim ke sandbox + hitung + terima hasil
    const snap: Snapshot = { result: s.result, times: s.times, error: s.error, stat: s.stat }
    waiters.forEach((w) => w(snap))
    if (s.mode && this.st.get(id) === s) this.schedule(id, s)
    else if (s.waiters.length && this.st.get(id) === s) { s.mode = s.mode ?? 'tick'; this.schedule(id, s) }
  }

  lastComputeMs(id: string): number { return this.st.get(id)?.lastMs ?? 0 }
}
