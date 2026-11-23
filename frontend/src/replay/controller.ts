// Pengendali bar replay (Tahap 4 T3): murni, tanpa React/kanvas. Menyimpan bar TF dasar + kursor, dan menyajikan bar
// TF mana pun hingga kursor (bar terakhir parsial untuk TF lebih besar). Invarian: tidak ada bar dengan timestamp > kursor.
import type { Tf } from '../timeframes'
import { tfMs } from '../timeframes'

export interface RBar { timestamp: number; open: number; high: number; low: number; close: number; volume: number }
/** Ambil maks `limit` bar TF `tf` terbaru dengan waktu buka <= `to` (UTC ms); naik menurut waktu. */
export type FetchBars = (tf: Tf, limit: number, to?: number) => Promise<RBar[]>
/** Setara setInterval/clearInterval. */
export interface Timer { set: (fn: () => void, ms: number) => unknown; clear: (id: unknown) => void }

export const SPEEDS = [0.5, 1, 2, 3, 5, 10] as const
export const CONTEXT_BARS = 1000
export const LOAD_BLOCK = 2000
export const AHEAD_MIN = 500
const DAY = 86_400_000
export { tfMs }

/** Awal periode TF yang memuat `ts` (UTC ms), disejajarkan seperti MT5 pada jam broker (`offsetMs` = jam broker − UTC):
 *  M/H dari awal hari broker (kotak terakhir hari itu boleh lebih pendek), D1/D<n> kelipatan hari dari 1 Jan 1970,
 *  W1 Senin, MN1 awal bulan. Cermin backend/forge/aggregate.py. */
export function bucketStart(ts: number, tf: Tf, offsetMs = 0): number {
  const local = ts + offsetMs
  if (tf === 'MN1') { const d = new Date(local); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1) - offsetMs }
  if (tf === 'W1') { const days = Math.floor(local / DAY); return (days - ((days + 3) % 7)) * DAY - offsetMs }  // 1 Jan 1970 = Kamis
  const p = tfMs(tf)
  if (p >= DAY) return Math.floor(local / p) * p - offsetMs
  const day = Math.floor(local / DAY) * DAY
  return day + Math.floor((local - day) / p) * p - offsetMs
}

/** append = kursor maju 1 bar; reset = data berubah total (mundur, lompat, mulai, keluar); state = hanya play/kecepatan. */
export type ReplayEvent = 'append' | 'reset' | 'state'

export interface ReplayState {
  active: boolean; playing: boolean; speed: number; baseTf: Tf; cursorTime: number | null; atEnd: boolean
  loading: boolean; message: string; version: number
}

export class ReplayController {
  private bars: RBar[] = []
  private idx = -1
  private endReached = false
  private gen = 0
  private aheadJob: Promise<void> | null = null
  private baseTf: Tf = 'M1'
  /** Selisih jam broker − UTC (ms); diisi dari jawaban /candles sebelum bar disusun. */
  offsetMs = 0
  private caches = new Map<Tf, RBar[]>()
  private timerId: unknown = null
  private listeners = new Set<(kind: ReplayEvent) => void>()
  active = false
  playing = false
  speed = 1
  loading = false
  message = ''
  version = 0   // naik tiap perubahan data; dipakai React untuk memicu render

  private fetchBars: FetchBars
  private timer: Timer
  private now: () => number

  constructor(fetchBars: FetchBars, timer: Timer, now: () => number = Date.now) {
    this.fetchBars = fetchBars
    this.timer = timer
    this.now = now
  }

  subscribe(fn: (kind: ReplayEvent) => void): () => void {
    this.listeners.add(fn)
    return () => { this.listeners.delete(fn) }
  }
  private emit(kind: ReplayEvent) { this.version++; this.listeners.forEach((f) => f(kind)) }

  get state(): ReplayState {
    return { active: this.active, playing: this.playing, speed: this.speed, baseTf: this.baseTf, cursorTime: this.cursorTime,
             atEnd: this.atEnd, loading: this.loading, message: this.message, version: this.version }
  }
  get cursorTime(): number | null { return this.idx >= 0 ? this.bars[this.idx].timestamp : null }
  get atEnd(): boolean { return this.idx >= this.bars.length - 1 && this.endReached }
  get base(): Tf { return this.baseTf }
  /** Bar TF dasar di kursor (untuk simulasi SL/TP). */
  get baseBar(): RBar | null { return this.idx >= 0 ? { ...this.bars[this.idx] } : null }
  get ahead(): number { return this.bars.length - 1 - this.idx }

  // ---------- memulai / keluar ----------
  /** Mulai replay di bar terakhir dengan waktu buka <= t0 pada TF `tf`. */
  async start(tf: Tf, t0: number): Promise<void> {
    this.stop()
    const gen = ++this.gen
    this.active = true
    this.loading = true
    this.message = ''
    this.baseTf = tf
    this.bars = []; this.idx = -1; this.endReached = false; this.caches.clear()
    this.emit('reset')
    let ctx: RBar[]
    try { ctx = await this.fetchBars(tf, CONTEXT_BARS, t0) } catch (e) { if (gen === this.gen) this.fail(e); return }
    if (gen !== this.gen) return
    if (ctx.length === 0) {
      // tanggal lebih tua dari riwayat terminal: mulai di bar tertua yang ada
      this.bars = []
      this.idx = -1
      const got = await this.loadForward(gen, t0 - 1)
      if (gen !== this.gen) return
      if (this.bars.length === 0 || !got) { this.loading = false; this.message = 'Tidak ada riwayat untuk simbol ini'; this.emit('reset'); return }
      this.idx = 0
      this.message = `Riwayat terminal hanya sampai ${new Date(this.bars[0].timestamp).toISOString().slice(0, 16).replace('T', ' ')} UTC`
    } else {
      this.bars = ctx
      this.idx = ctx.length - 1
    }
    this.loading = false
    this.emit('reset')
    void this.ensureAhead()
  }

  stop(): void {
    this.pause()
    this.gen++
    this.active = false
    this.bars = []; this.idx = -1; this.endReached = false; this.caches.clear()
    this.message = ''
    this.loading = false
    this.aheadJob = null
    this.emit('reset')
  }

  private fail(e: unknown) {
    this.loading = false
    this.message = (e as Error)?.message || 'Gagal memuat data replay'
    this.emit('reset')
  }

  // ---------- memuat bar ke depan ----------
  /** Muat satu blok bar setelah bar terakhir yang dimiliki (atau setelah `afterT`). Mengembalikan true bila ada bar baru. */
  private async loadForward(gen: number, afterT?: number): Promise<boolean> {
    const lastT = afterT ?? this.bars[this.bars.length - 1]?.timestamp ?? 0
    const p = tfMs(this.baseTf)
    const nowMs = this.now()
    for (let span = LOAD_BLOCK * p; ; span *= 8) {
      const to = lastT + span
      let got: RBar[]
      try { got = await this.fetchBars(this.baseTf, LOAD_BLOCK, to) } catch (e) { if (gen === this.gen) this.fail(e); return false }
      if (gen !== this.gen) return false
      const fresh = got.filter((b) => b.timestamp > lastT)
      if (fresh.length > 0) {
        this.bars = afterT !== undefined && this.bars.length === 0 ? fresh : this.bars.concat(fresh)
        return true
      }
      if (to >= nowMs) { this.endReached = true; return false }   // sudah sampai bar live terakhir
      if (span > 4000 * LOAD_BLOCK * p) { this.endReached = true; return false }   // pengaman: tidak ada data sama sekali
    }
  }

  /** Muat blok berikutnya bila sisa bar di depan kursor < 500; tidak menjeda play (P2). */
  ensureAhead(): Promise<void> {
    if (this.aheadJob) return this.aheadJob
    if (!this.active || this.endReached || this.ahead >= AHEAD_MIN || this.bars.length === 0) return Promise.resolve()
    const gen = this.gen
    const job = (async () => {
      while (gen === this.gen && !this.endReached && this.ahead < AHEAD_MIN) {
        if (!(await this.loadForward(gen))) break
      }
    })().finally(() => { if (this.aheadJob === job) this.aheadJob = null })
    this.aheadJob = job
    return job
  }

  // ---------- data yang boleh dilihat ----------
  private aggregate(tf: Tf, upto: number): RBar[] {
    const out: RBar[] = []
    for (let i = 0; i <= upto; i++) this.addToBuckets(out, tf, this.bars[i])
    return out
  }
  private addToBuckets(out: RBar[], tf: Tf, b: RBar): RBar {
    const start = bucketStart(b.timestamp, tf, this.offsetMs)
    const last = out[out.length - 1]
    if (last && last.timestamp === start) {
      last.high = Math.max(last.high, b.high); last.low = Math.min(last.low, b.low)
      last.close = b.close; last.volume += b.volume
      return last
    }
    const nb = { timestamp: start, open: b.open, high: b.high, low: b.low, close: b.close, volume: b.volume }
    out.push(nb)
    return nb
  }
  /** TF yang bisa disajikan tanpa memuat ulang: sama dengan atau lebih besar dari TF dasar. */
  canServe(tf: Tf): boolean { return this.active && tfMs(tf) >= tfMs(this.baseTf) && (tf === 'MN1' || tf === 'W1' || tfMs(tf) % tfMs(this.baseTf) === 0) }

  /** Semua bar yang terlihat pada TF `tf` (kosong bila TF lebih kecil dari TF dasar: panggil `rebase` dulu). */
  visibleBars(tf: Tf): RBar[] {
    if (!this.active || this.idx < 0 || !this.canServe(tf)) return []
    if (tf === this.baseTf) return this.bars.slice(0, this.idx + 1)
    let c = this.caches.get(tf)
    if (!c) { c = this.aggregate(tf, this.idx); this.caches.set(tf, c) }
    return c.slice()
  }
  /** Bar terakhir yang terlihat pada TF `tf` (bar parsial untuk TF besar). */
  lastBar(tf: Tf): RBar | null {
    if (!this.active || this.idx < 0 || !this.canServe(tf)) return null
    if (tf === this.baseTf) return { ...this.bars[this.idx] }
    let c = this.caches.get(tf)
    if (!c) { c = this.aggregate(tf, this.idx); this.caches.set(tf, c) }
    const l = c[c.length - 1]
    return l ? { ...l } : null
  }

  // ---------- gerak kursor ----------
  step(dir: 1 | -1): boolean {
    if (!this.active) return false
    if (dir === 1) {
      if (this.idx >= this.bars.length - 1) { if (this.endReached) this.pause(); return false }
      this.idx++
      const b = this.bars[this.idx]
      for (const [tf, c] of this.caches) this.addToBuckets(c, tf, b)   // inkremental (P3): hanya bar terakhir yang berubah
      this.emit('append')
      void this.ensureAhead()
      if (this.atEnd) this.pause()
      return true
    }
    if (this.idx <= 0) return false
    this.idx--
    this.caches.clear()
    this.emit('reset')
    return true
  }

  /** Lompat ke bar terakhir dengan waktu <= t (memuat ke depan bila perlu, mulai ulang bila lebih tua dari yang dimuat). */
  async seekTime(t: number): Promise<void> {
    if (!this.active) return
    this.pause()
    if (this.bars.length === 0 || t < this.bars[0].timestamp) { await this.start(this.baseTf, t); return }
    const gen = this.gen
    while (this.bars[this.bars.length - 1].timestamp < t && !this.endReached) {
      if (!(await this.loadForward(gen)) || gen !== this.gen) break
    }
    if (gen !== this.gen) return
    let lo = 0, hi = this.bars.length - 1
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.bars[mid].timestamp <= t) lo = mid; else hi = mid - 1 }
    this.idx = lo
    this.caches.clear()
    this.emit('reset')
    void this.ensureAhead()
  }

  /** Ganti ke TF lebih kecil: data TF baru dimuat sampai waktu kursor; kursor = bar terakhir dengan waktu <= kursor lama. */
  async rebase(tf: Tf): Promise<void> {
    if (!this.active || tf === this.baseTf) return
    const t = this.cursorTime
    if (t === null) return
    this.pause()
    await this.start(tf, t)
  }

  // ---------- putar ----------
  private interval() { return Math.round(1000 / this.speed) }
  play(): void {
    if (!this.active || this.playing || this.atEnd) return
    this.playing = true
    this.arm()
    this.emit('state')
  }
  private arm() {
    if (this.timerId !== null) this.timer.clear(this.timerId)
    this.timerId = this.timer.set(() => this.tickTimer(), this.interval())
  }
  private tickTimer() {
    if (!this.playing) return
    this.step(1)   // bila data belum termuat, langkah dilewati dan timer lanjut
  }
  pause(): void {
    if (this.timerId !== null) { this.timer.clear(this.timerId); this.timerId = null }
    if (this.playing) { this.playing = false; this.emit('state') }
  }
  setSpeed(speed: number): void {
    this.speed = speed
    if (this.playing) this.arm()
    this.emit('state')
  }
}
