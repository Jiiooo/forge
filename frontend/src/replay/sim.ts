// Simulasi trading di bar replay (Tahap 4 T4): murni, tidak pernah menyentuh MT5 maupun jalur perintah nyata.
// Harga: BUY diisi di close + spread, SELL di close; BUY ditutup di bid (close), SELL di ask (close + spread).
// SL/TP dicek terhadap high/low mulai bar BERIKUTNYA setelah entry; keduanya di satu bar → SL dulu (ambiguous).

export interface SimBar { timestamp: number; open: number; high: number; low: number; close: number }
export interface SimSpec {
  tickValue: number       // nilai satu tick dalam mata uang akun (trade_tick_value)
  tickSize: number
  spread: number          // dalam harga, tetap sepanjang sesi
  volumeMin: number
  volumeMax: number
  volumeStep: number
  digits: number
}
export type SimSide = 'buy' | 'sell'
export interface SimPos { id: string; side: SimSide; lot: number; open: number; sl?: number; tp?: number; t: number }
export type CloseReason = 'manual' | 'sl' | 'tp' | 'flat'
export interface SimTrade {
  id: string; side: SimSide; lot: number; open: number; close: number; sl?: number; tp?: number
  t_open: number; t_close: number; pl: number; reason: CloseReason; ambiguous?: boolean
}
export interface Summary { n: number; result: number; winRate: number | null; profitFactor: number | null; maxDrawdown: number }

export const DEFAULT_LOT = 0.1

/** Nilai uang per 1.0 selisih harga untuk 1 lot. */
export const moneyPerPrice = (spec: SimSpec) => (spec.tickSize > 0 ? spec.tickValue / spec.tickSize : 0)

/** Pesan galat untuk lot yang tidak sesuai volume_min/max/step simbol; null bila valid. */
export function validateLot(lot: number, spec: SimSpec): string | null {
  if (!Number.isFinite(lot) || lot <= 0) return 'Lot harus angka lebih dari 0'
  if (lot < spec.volumeMin - 1e-9) return `Lot minimal ${spec.volumeMin}`
  if (lot > spec.volumeMax + 1e-9) return `Lot maksimal ${spec.volumeMax}`
  const steps = (lot - spec.volumeMin) / spec.volumeStep
  if (spec.volumeStep > 0 && Math.abs(steps - Math.round(steps)) > 1e-6) return `Lot harus kelipatan ${spec.volumeStep}`
  return null
}

export function summarize(trades: SimTrade[]): Summary {
  const n = trades.length
  const result = trades.reduce((a, t) => a + t.pl, 0)
  const wins = trades.filter((t) => t.pl > 0)
  const grossWin = wins.reduce((a, t) => a + t.pl, 0)
  const grossLoss = trades.filter((t) => t.pl < 0).reduce((a, t) => a - t.pl, 0)
  let eq = 0, peak = 0, dd = 0
  for (const t of trades) {                       // kurva ekuitas dari trade tertutup, urut waktu tutup
    eq += t.pl
    peak = Math.max(peak, eq)
    dd = Math.max(dd, peak - eq)
  }
  return {
    n, result, winRate: n ? (wins.length / n) * 100 : null,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : null,   // null = tanpa kerugian (JSON tidak bisa Infinity)
    maxDrawdown: dd,
  }
}

export class Sim {
  spec: SimSpec
  positions: SimPos[] = []
  trades: SimTrade[] = []
  private seq = 0

  constructor(spec: SimSpec) { this.spec = spec }

  get hasOpen() { return this.positions.length > 0 }

  private plOf(p: SimPos, exit: number): number {
    const diff = p.side === 'buy' ? exit - p.open : p.open - exit
    return diff * p.lot * moneyPerPrice(this.spec)
  }
  /** Harga tutup manual: BUY di bid (close), SELL di ask (close + spread). */
  private exitPrice(side: SimSide, close: number) { return side === 'buy' ? close : close + this.spec.spread }

  /** P/L mengambang satu posisi pada close `close`. */
  floating(p: SimPos, close: number): number { return this.plOf(p, this.exitPrice(p.side, close)) }
  floatingTotal(close: number): number { return this.positions.reduce((a, p) => a + this.floating(p, close), 0) }

  /** Buka posisi di close bar kursor. Mengembalikan galat (teks) atau posisi. */
  open(side: SimSide, lot: number, bar: SimBar, sl?: number, tp?: number): { error: string } | { pos: SimPos } {
    const lotErr = validateLot(lot, this.spec)
    if (lotErr) return { error: lotErr }
    const entry = side === 'buy' ? bar.close + this.spec.spread : bar.close
    for (const [name, v] of [['SL', sl], ['TP', tp]] as const) {
      if (v !== undefined && (!Number.isFinite(v) || v <= 0)) return { error: `${name} harus harga lebih dari 0` }
    }
    if (side === 'buy') {
      if (sl !== undefined && sl >= entry) return { error: 'SL BUY harus di bawah harga masuk' }
      if (tp !== undefined && tp <= entry) return { error: 'TP BUY harus di atas harga masuk' }
    } else {
      if (sl !== undefined && sl <= entry) return { error: 'SL SELL harus di atas harga masuk' }
      if (tp !== undefined && tp >= entry) return { error: 'TP SELL harus di bawah harga masuk' }
    }
    const pos: SimPos = { id: `s${++this.seq}`, side, lot, open: entry, sl, tp, t: bar.timestamp }
    this.positions.push(pos)
    return { pos }
  }

  private finish(p: SimPos, exit: number, t: number, reason: CloseReason, ambiguous = false): SimTrade {
    this.positions = this.positions.filter((x) => x !== p)
    const tr: SimTrade = { id: p.id, side: p.side, lot: p.lot, open: p.open, close: exit, t_open: p.t, t_close: t,
                           pl: this.plOf(p, exit), reason, ...(p.sl !== undefined ? { sl: p.sl } : {}),
                           ...(p.tp !== undefined ? { tp: p.tp } : {}), ...(ambiguous ? { ambiguous: true } : {}) }
    this.trades.push(tr)
    return tr
  }

  close(id: string, bar: SimBar, reason: CloseReason = 'manual'): SimTrade | null {
    const p = this.positions.find((x) => x.id === id)
    return p ? this.finish(p, this.exitPrice(p.side, bar.close), bar.timestamp, reason) : null
  }

  flat(bar: SimBar): SimTrade[] {
    return [...this.positions].map((p) => this.finish(p, this.exitPrice(p.side, bar.close), bar.timestamp, 'flat'))
  }

  /** Bar baru (TF dasar): periksa SL/TP semua posisi yang dibuka SEBELUM bar ini. */
  onBar(bar: SimBar): SimTrade[] {
    const closed: SimTrade[] = []
    for (const p of [...this.positions]) {
      if (bar.timestamp <= p.t) continue            // bar entry (atau lebih lama) tidak dicek
      const buy = p.side === 'buy'
      // gap: bar dibuka di luar level → isi di open bar itu (SL diprioritaskan)
      if (p.sl !== undefined && (buy ? bar.open <= p.sl : bar.open >= p.sl)) { closed.push(this.finish(p, bar.open, bar.timestamp, 'sl')); continue }
      if (p.tp !== undefined && (buy ? bar.open >= p.tp : bar.open <= p.tp)) { closed.push(this.finish(p, bar.open, bar.timestamp, 'tp')); continue }
      const slHit = p.sl !== undefined && (buy ? bar.low <= p.sl : bar.high >= p.sl)
      const tpHit = p.tp !== undefined && (buy ? bar.high >= p.tp : bar.low <= p.tp)
      if (slHit) closed.push(this.finish(p, p.sl!, bar.timestamp, 'sl', tpHit))
      else if (tpHit) closed.push(this.finish(p, p.tp!, bar.timestamp, 'tp'))
    }
    return closed
  }

  summary(): Summary { return summarize(this.trades) }
}
