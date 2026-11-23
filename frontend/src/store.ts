// Preferensi tampilan, disimpan di backend (/api/settings/ui) dengan debounce 500 ms.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type Tf } from './api'
import { isTf } from './timeframes'
import { MAX_INSTANCES, type IndicatorInstance } from './indicators/mt5/types'
import { makeInstance, normalizeInstance, specOf } from './indicators/mt5/specs'
import { normalizeChartSettings, normalizeTemplates, type ChartSettings, type ChartSettingTemplate } from './chart/chartSettings'

import { DEFAULT_CHART_TYPE, isReadyType, normalizeFavorites, type ChartType } from './chart/chartTypes'
export type { ChartType }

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

/** Tata letak (T9-3): ukuran panel dalam px (splitRatio = bagian watchlist, 0..1), status lipat, ukuran dialog besar. */
export interface LayoutPrefs {
  sideW?: number
  splitRatio?: number
  bottomH?: number
  sideCollapsed?: boolean
  bottomCollapsed?: boolean
  orderCollapsed?: boolean
  gridC?: number                  // T13A-2: rasio kolom pertama grid multi-chart (0.2..0.8)
  gridR?: number                  // rasio baris pertama
  dialog?: { w: number; h: number }
}

/** Batas statis (D9-6). Batas dinamis (45% viewport, 70% tinggi body) dikunci ulang saat render. */
export const LAYOUT_LIMITS = {
  sideW: { def: 300, min: 220, max: 520 },
  splitRatio: { def: 0.55, min: 0.1, max: 0.9 },
  bottomH: { def: 240, min: 120, max: 2000 },
  grid: { def: 0.5, min: 0.2, max: 0.8 },
  dialog: { w: { def: 640, min: 420, max: 4000 }, h: { def: 560, min: 320, max: 4000 } },
} as const

export interface UiPrefs {
  theme: ThemePref
  account?: string
  perAccount: Record<string, { symbol: string; tf: Tf }>
  chartType: ChartType
  chartTypeFavorites?: ChartType[]   // T12a: tombol cepat di topbar (maks 4)
  tfFavorites?: string[]             // T17-1: TF tombol cepat di topbar; tidak ada = 9 TF bawaan
  indicators: IndicatorInstance[]
  indicatorNote?: 'macd'          // catatan sekali tampil: MACD lama diganti MACD gaya MT5 (dihapus saat dialog dibuka)
  drawing: DrawingPrefs
  layout?: LayoutPrefs
  candleTimer: boolean            // T9-4: hitung mundur tutup bar di bawah label harga
  chartSettings?: ChartSettings   // T10-2: override atas palet tema (hanya nilai yang diubah pengguna)
  chartSettingTemplates?: ChartSettingTemplate[]
  defaultLayoutId?: string        // T13C-1: cadangan layout aktif bila perangkat belum punya pilihan (localStorage)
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
export function normalizeIndicators(raw: unknown): { list: IndicatorInstance[]; macd: boolean } {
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
  chartType: DEFAULT_CHART_TYPE,
  indicators: defaultIndicators(),
  drawing: DEFAULT_DRAWING,
  candleTimer: true,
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

function num(x: unknown, min: number, max: number): number | undefined {
  return typeof x === 'number' && Number.isFinite(x) ? Math.min(max, Math.max(min, x)) : undefined
}

/** Layout: nilai non-angka/rusak dibuang, angka di-clamp ke batas tabel D9-6. */
export function normalizeLayout(raw: unknown): LayoutPrefs | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const r = raw as Record<string, unknown>
  const L = LAYOUT_LIMITS
  const out: LayoutPrefs = {}
  const sideW = num(r.sideW, L.sideW.min, L.sideW.max)
  const splitRatio = num(r.splitRatio, L.splitRatio.min, L.splitRatio.max)
  const bottomH = num(r.bottomH, L.bottomH.min, L.bottomH.max)
  if (sideW !== undefined) out.sideW = sideW
  if (splitRatio !== undefined) out.splitRatio = splitRatio
  if (bottomH !== undefined) out.bottomH = bottomH
  const gridC = num(r.gridC, L.grid.min, L.grid.max), gridR = num(r.gridR, L.grid.min, L.grid.max)
  if (gridC !== undefined) out.gridC = gridC
  if (gridR !== undefined) out.gridR = gridR
  if (r.sideCollapsed === true) out.sideCollapsed = true
  if (r.bottomCollapsed === true) out.bottomCollapsed = true
  if (r.orderCollapsed === true) out.orderCollapsed = true
  const d = r.dialog as { w?: unknown; h?: unknown } | null | undefined
  if (d && typeof d === 'object') {
    const w = num(d.w, L.dialog.w.min, L.dialog.w.max), h = num(d.h, L.dialog.h.min, L.dialog.h.max)
    if (w !== undefined && h !== undefined) out.dialog = { w, h }
  }
  return Object.keys(out).length ? out : undefined
}

/** Gabungkan data tersimpan dengan bawaan; nilai yang tidak dikenal diabaikan (data lama/rusak tidak merusak UI). */
export function normalizePrefs(raw: unknown): UiPrefs {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<UiPrefs>
  const perAccount: UiPrefs['perAccount'] = {}
  for (const [k, v] of Object.entries(r.perAccount ?? {})) {
    if (v && typeof v.symbol === 'string' && isTf(v.tf)) perAccount[k] = v
  }
  const ind = normalizeIndicators(r.indicators)
  const layout = normalizeLayout(r.layout)
  const cs = normalizeChartSettings(r.chartSettings)
  const favs = normalizeFavorites(r.chartTypeFavorites)
  const tpl = normalizeTemplates(r.chartSettingTemplates)
  const note = ind.macd || r.indicatorNote === 'macd'
  return {
    theme: THEME_PREFS.includes(r.theme as ThemePref) ? (r.theme as ThemePref) : 'system',
    account: typeof r.account === 'string' ? r.account : undefined,
    perAccount,
    chartType: isReadyType(r.chartType) ? r.chartType : DEFAULT_PREFS.chartType,
    ...(favs.length ? { chartTypeFavorites: favs } : {}),
    ...(Array.isArray(r.tfFavorites) ? { tfFavorites: [...new Set(r.tfFavorites.filter(isTf))] } : {}),
    indicators: ind.list,
    ...(note ? { indicatorNote: 'macd' as const } : {}),
    drawing: normalizeDrawing(r.drawing),
    candleTimer: typeof r.candleTimer === 'boolean' ? r.candleTimer : true,
    ...(layout ? { layout } : {}),
    ...(Object.keys(cs).length ? { chartSettings: cs } : {}),
    ...(tpl.length ? { chartSettingTemplates: tpl } : {}),
    ...(typeof r.defaultLayoutId === 'string' && r.defaultLayoutId ? { defaultLayoutId: r.defaultLayoutId } : {}),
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
