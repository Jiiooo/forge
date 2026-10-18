// Preferensi tampilan, disimpan di backend (/api/settings/ui) dengan debounce 500 ms.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, TIMEFRAMES, type Tf } from './api'

export type ChartType = 'candle_solid' | 'candle_up_stroke' | 'ohlc' | 'area'
export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: 'candle_solid', label: 'Candles' },
  { id: 'candle_up_stroke', label: 'Hollow candles' },
  { id: 'ohlc', label: 'Bars (OHLC)' },
  { id: 'area', label: 'Area' },
]

export interface IndicatorDef { name: string; label: string; params: number[]; main: boolean }
export const INDICATORS: IndicatorDef[] = [
  { name: 'VOL', label: 'Volume', params: [5, 10, 20], main: false },
  { name: 'MA', label: 'Moving Average', params: [5, 10, 30, 60], main: true },
  { name: 'EMA', label: 'Exponential MA', params: [6, 12, 20], main: true },
  { name: 'BOLL', label: 'Bollinger Bands', params: [20, 2], main: true },
  { name: 'RSI', label: 'RSI', params: [6, 12, 24], main: false },
  { name: 'MACD', label: 'MACD', params: [12, 26, 9], main: false },
]

export interface IndicatorPref { name: string; params: number[] }

/** Preferensi alat gambar: favorit, alat terakhir per grup, gaya bawaan, magnet, tetap di mode gambar. */
export interface DrawingPrefs {
  favorites: string[]
  lastByGroup: Record<string, string>
  color: string
  width: number
  magnet: 'off' | 'weak' | 'strong'
  stay: boolean
  favbar: boolean                 // tampilkan bar favorit di chart
}

export interface UiPrefs {
  account?: string
  perAccount: Record<string, { symbol: string; tf: Tf }>
  chartType: ChartType
  indicators: IndicatorPref[]
  drawing: DrawingPrefs
}

export const DEFAULT_DRAWING: DrawingPrefs = { favorites: [], lastByGroup: {}, color: '#2962ff', width: 1, magnet: 'off', stay: false, favbar: false }

export const DEFAULT_PREFS: UiPrefs = {
  perAccount: {},
  chartType: 'candle_solid',
  indicators: [{ name: 'VOL', params: [5, 10, 20] }, { name: 'MA', params: [5, 10, 30, 60] }],
  drawing: DEFAULT_DRAWING,
}

const isStr = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && x.length <= 32

function normalizeDrawing(raw: unknown): DrawingPrefs {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<DrawingPrefs>
  const last: Record<string, string> = {}
  for (const [k, v] of Object.entries(d.lastByGroup ?? {})) if (isStr(k) && isStr(v)) last[k] = v
  return {
    favorites: Array.isArray(d.favorites) ? [...new Set(d.favorites.filter(isStr))].slice(0, 30) : [],
    lastByGroup: last,
    color: typeof d.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(d.color) ? d.color : DEFAULT_DRAWING.color,
    width: typeof d.width === 'number' && d.width >= 1 && d.width <= 4 ? Math.round(d.width) : 1,
    magnet: d.magnet === 'weak' || d.magnet === 'strong' ? d.magnet : 'off',
    stay: d.stay === true,
    favbar: d.favbar === true,
  }
}

/** Gabungkan data tersimpan dengan bawaan; nilai yang tidak dikenal diabaikan (data lama/rusak tidak merusak UI). */
export function normalizePrefs(raw: unknown): UiPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<UiPrefs>
  const known = new Set(INDICATORS.map((i) => i.name))
  const perAccount: UiPrefs['perAccount'] = {}
  for (const [k, v] of Object.entries(r.perAccount ?? {})) {
    if (v && typeof v.symbol === 'string' && (TIMEFRAMES as readonly string[]).includes(v.tf)) perAccount[k] = v
  }
  return {
    account: typeof r.account === 'string' ? r.account : undefined,
    perAccount,
    chartType: CHART_TYPES.some((c) => c.id === r.chartType) ? (r.chartType as ChartType) : DEFAULT_PREFS.chartType,
    indicators: Array.isArray(r.indicators)
      ? r.indicators.filter((i) => i && known.has(i.name) && Array.isArray(i.params) && i.params.every((p) => typeof p === 'number' && p > 0))
      : DEFAULT_PREFS.indicators,
    drawing: normalizeDrawing(r.drawing),
  }
}

export function usePrefs(): [UiPrefs | null, (f: (p: UiPrefs) => UiPrefs) => void] {
  const [prefs, setPrefs] = useState<UiPrefs | null>(null)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    api.uiSettings().then((raw) => setPrefs(normalizePrefs(raw)), () => setPrefs(DEFAULT_PREFS))
  }, [])

  const update = useCallback((f: (p: UiPrefs) => UiPrefs) => {
    setPrefs((cur) => {
      const next = f(cur ?? DEFAULT_PREFS)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => { api.putUiSettings(next).catch(() => {}) }, 500)
      return next
    })
  }, [])

  return [prefs, update]
}
