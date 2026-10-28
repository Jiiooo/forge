import type { Bar, Inputs, Series } from './types'
import type { InputDef } from './types'
import { APPLIED_PRICES, MA_METHODS } from './types'

export type MaMethod = 'SMA' | 'EMA' | 'SMMA' | 'LWMA'
export type PriceKind = 'CLOSE' | 'OPEN' | 'HIGH' | 'LOW' | 'MEDIAN' | 'TYPICAL' | 'WEIGHTED'

export function appliedPrice(bars: Bar[], kind: PriceKind): number[] {
  return bars.map((b) => {
    switch (kind) {
      case 'OPEN': return b.o
      case 'HIGH': return b.h
      case 'LOW': return b.l
      case 'MEDIAN': return (b.h + b.l) / 2
      case 'TYPICAL': return (b.h + b.l + b.c) / 3
      case 'WEIGHTED': return (b.h + b.l + 2 * b.c) / 4
      default: return b.c
    }
  })
}

const firstValid = (x: Series): number => { const i = x.findIndex((v) => v !== null); return i < 0 ? x.length : i }

export function sma(x: Series, p: number): Series {
  const out: Series = new Array(x.length).fill(null)
  const f = firstValid(x)
  let sum = 0
  for (let i = f; i < x.length; i++) {
    sum += x[i] as number
    if (i - f >= p) sum -= x[i - p] as number
    if (i - f >= p - 1) out[i] = sum / p
  }
  return out
}

/** EMA dengan bibit SMA(p) di bar ke-p pertama yang valid (sama dengan kalibrasi G2). */
export function ema(x: Series, p: number): Series {
  const out: Series = new Array(x.length).fill(null)
  const f = firstValid(x)
  if (x.length - f < p) return out
  const k = 2 / (p + 1)
  let prev = 0
  for (let i = f; i < f + p; i++) prev += x[i] as number
  prev /= p
  out[f + p - 1] = prev
  for (let i = f + p; i < x.length; i++) { prev = (x[i] as number) * k + prev * (1 - k); out[i] = prev }
  return out
}

/** SMMA (Wilder / RMA): bibit SMA(p), lalu (prev*(p-1)+x)/p. */
export function smma(x: Series, p: number): Series {
  const out: Series = new Array(x.length).fill(null)
  const f = firstValid(x)
  if (x.length - f < p) return out
  let prev = 0
  for (let i = f; i < f + p; i++) prev += x[i] as number
  prev /= p
  out[f + p - 1] = prev
  for (let i = f + p; i < x.length; i++) { prev = (prev * (p - 1) + (x[i] as number)) / p; out[i] = prev }
  return out
}

export function lwma(x: Series, p: number): Series {
  const out: Series = new Array(x.length).fill(null)
  const f = firstValid(x)
  const wsum = (p * (p + 1)) / 2
  for (let i = f + p - 1; i < x.length; i++) {
    let s = 0
    for (let k = 0; k < p; k++) s += (x[i - k] as number) * (p - k)
    out[i] = s / wsum
  }
  return out
}

export function ma(x: Series, p: number, method: MaMethod): Series {
  switch (method) {
    case 'EMA': return ema(x, p)
    case 'SMMA': return smma(x, p)
    case 'LWMA': return lwma(x, p)
    default: return sma(x, p)
  }
}

/** Geser seri: baris t = x[t - k] (k>0 ke kanan/masa depan, k<0 ke kiri). Keluaran sepanjang n + horizon. */
export function shiftSeries(x: Series, k: number, horizon: number): Series {
  const n = x.length
  const out: Series = new Array(n + horizon).fill(null)
  for (let t = 0; t < n + horizon; t++) {
    const s = t - k
    if (s >= 0 && s < n) out[t] = x[s]
  }
  return out
}

export const padTo = (x: Series, len: number): Series =>
  x.length >= len ? x : [...x, ...new Array<null>(len - x.length).fill(null)]

// ---- pembantu definisi input ----
export const intIn = (key: string, label: string, def: number, min = 1, max = 5000): InputDef =>
  ({ key, label, type: 'int', default: def, min, max })
export const floatIn = (key: string, label: string, def: number, min: number, max: number): InputDef =>
  ({ key, label, type: 'float', default: def, min, max })
export const shiftIn = (key: string, label: string, def = 0): InputDef => intIn(key, label, def, -500, 500)
export const methodIn = (def: MaMethod = 'SMA', key = 'method', label = 'Metode MA'): InputDef =>
  ({ key, label, type: 'enum', default: def, options: MA_METHODS })
export const priceIn = (def: PriceKind = 'CLOSE', key = 'price', label = 'Applied price'): InputDef =>
  ({ key, label, type: 'enum', default: def, options: APPLIED_PRICES })

export const num = (i: Inputs, k: string): number => i[k] as number
export const str = (i: Inputs, k: string): string => i[k] as string
export const horizonOf = (...shifts: number[]): number => Math.max(0, ...shifts)
