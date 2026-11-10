// Preferensi tampilan, disimpan di backend (/api/settings/ui) dengan debounce 500 ms.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, TIMEFRAMES, type Tf } from './api'
import { MAX_INSTANCES, type IndicatorInstance } from './indicators/mt5/types'
import { makeInstance, normalizeInstance, specOf } from './indicators/mt5/specs'

export type ChartType = 'candle_solid' | 'candle_up_stroke' | 'ohlc' | 'area'
export const CHART_TYPES: { id: ChartType; label: string }[] = [
  { id: 'candle_solid', label: 'Candles' },
  { id: 'candle_up_stroke', label: 'Hollow candles' },
  { id: 'ohlc', label: 'Bars (OHLC)' },
  { id: 'area', label: 'Area' },
]

export type { IndicatorInstance } from './indicators/mt5/types'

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

export type ThemePref = 'system' | 'dark' | 'light'
export const THEME_PREFS: ThemePref[] = ['system', 'dark', 'light']

export interface UiPrefs {
  theme: ThemePref
  account?: string
  perAccount: Record<string, { symbol: string; tf: Tf }>
  chartType: ChartType
  indicators: IndicatorInstance[]
  indicatorNote?: 'macd'          // catatan sekali tampil: MACD lama diganti MACD gaya MT5 (dihapus saat dialog dibuka)
  drawing: DrawingPrefs
}

export const DEFAULT_DRAWING: DrawingPrefs = { favorites: [], lastByGroup: {}, color: '#2962ff', width: 1, magnet: 'off', stay: false, favbar: false }

const MA_COLORS = ['#f5a623', '#4a90e2', '#bd10e0', '#50e3c2', '#f8e71c', '#ff6f61']

function withColor(inst: IndicatorInstance | null, color: string): IndicatorInstance | null {
  if (inst) inst.style.buffers[Object.keys(inst.style.buffers)[0]].color = color
  return inst
}

function defaultIndicators(): IndicatorInstance[] {
  return migrateLegacy([{ name: 'VOL', params: [5, 10, 20] }, { name: 'MA', params: [5, 10, 30, 60] }]).list
}

/** Bentuk lama {name, params} → instance MT5 (7B.4). Param tidak valid dibuang; tanpa param valid → bawaan spec. */
function migrateLegacy(raw: unknown[]): { list: IndicatorInstance[]; macd: boolean } {
  const out: IndicatorInstance[] = []
  let macd = false
  const periods = (params: unknown): (number | undefined)[] => {
    const ok = Array.isArray(params) ? params.filter((p): p is number => typeof p === 'number' && Number.isFinite(p) && p > 0) : []
    return ok.length ? ok : [undefined]
  }
  const push = (inst: IndicatorInstance | null) => { if (inst) out.push(inst) }
  for (const e of raw) {
    const r = e as { name?: unknown; params?: unknown }
    const ps = Array.isArray(r.params) ? r.params : []
    switch (r.name) {
      case 'MA': case 'EMA': {
        const method = r.name === 'MA' ? 'SMA' : 'EMA'
        periods(r.params).forEach((period, i) =>
          push(withColor(makeInstance('MT5_MA', { period, method, price: 'CLOSE' }, `${r.name}-${i}`), MA_COLORS[i % MA_COLORS.length])))
        break
      }
      case 'RSI': periods(r.params).forEach((period, i) => push(makeInstance('MT5_RSI', { period }, `RSI-${i}`))); break
      case 'BOLL': push(makeInstance('MT5_BANDS', { period: ps[0], deviation: ps[1] }, 'BOLL-0')); break
      case 'MACD': push(makeInstance('MT5_MACD', { fast: ps[0], slow: ps[1], signal: ps[2] }, 'MACD-0')); macd = true; break
      case 'VOL': push(makeInstance('MT5_VOLUMES', undefined, 'VOL-0')); break
    }
  }
  return { list: out, macd }
}

/** Indikator di prefs: bentuk baru dipertahankan (tipe `pine:` apa adanya), bentuk lama dimigrasi, tipe asing dibuang. */
function normalizeIndicators(raw: unknown): { list: IndicatorInstance[]; macd: boolean } {
  if (!Array.isArray(raw)) return { list: defaultIndicators(), macd: false }
  const list: IndicatorInstance[] = []
  const legacy: unknown[] = []
  const seen = new Set<string>()
  const add = (inst: IndicatorInstance) => {
    let id = inst.id
    for (let n = 2; seen.has(id); n++) id = `${inst.id}~${n}`
    seen.add(id)
    list.push(id === inst.id ? inst : { ...inst, id })
  }
  for (const e of raw) {
    if (!e || typeof e !== 'object') continue
    const r = e as Record<string, unknown>
    if (typeof r.type === 'string') {
      if (specOf(r.type)) { const inst = normalizeInstance(r); if (inst) add(inst) }
      else if (r.type.startsWith('pine:') && typeof r.id === 'string' && r.id) add(r as unknown as IndicatorInstance)
    } else if (typeof r.name === 'string') legacy.push(r)
  }
  const m = migrateLegacy(legacy)
  m.list.forEach(add)
  return { list: list.slice(0, MAX_INSTANCES), macd: m.macd }
}

export const DEFAULT_PREFS: UiPrefs = {
  theme: 'system',
  perAccount: {},
  chartType: 'candle_solid',
  indicators: defaultIndicators(),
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
  const perAccount: UiPrefs['perAccount'] = {}
  for (const [k, v] of Object.entries(r.perAccount ?? {})) {
    if (v && typeof v.symbol === 'string' && (TIMEFRAMES as readonly string[]).includes(v.tf)) perAccount[k] = v
  }
  const ind = normalizeIndicators(r.indicators)
  const note = ind.macd || r.indicatorNote === 'macd'
  return {
    theme: THEME_PREFS.includes(r.theme as ThemePref) ? (r.theme as ThemePref) : 'system',
    account: typeof r.account === 'string' ? r.account : undefined,
    perAccount,
    chartType: CHART_TYPES.some((c) => c.id === r.chartType) ? (r.chartType as ChartType) : DEFAULT_PREFS.chartType,
    indicators: ind.list,
    ...(note ? { indicatorNote: 'macd' as const } : {}),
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
