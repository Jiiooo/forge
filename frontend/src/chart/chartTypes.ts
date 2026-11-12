// Katalog tipe chart (T12a). `render`: native = tipe bawaan KLineChart, series = indikator td_series,
// transform = transformasi data (Heikin Ashi). Tipe T12b (Renko dkk.) dibatalkan pengguna 2026-11-12.
export type ChartType =
  | 'ohlc' | 'candle_solid' | 'candle_up_stroke' | 'volcandle'
  | 'line' | 'line_markers' | 'step' | 'area' | 'hlc_area' | 'baseline'
  | 'columns' | 'highlow' | 'heikin'

export type SeriesMode = 'line' | 'markers' | 'step' | 'hlc' | 'baseline' | 'columns' | 'highlow' | 'volcandle'
export type Render = 'native' | 'series' | 'transform'
export type IconName = 'bars' | 'candle' | 'hollow' | 'volcandle' | 'line' | 'markers' | 'step' | 'area' | 'hlc' | 'baseline' | 'columns' | 'highlow' | 'heikin'

export interface ChartTypeDef {
  id: ChartType
  label: string
  category: number            // pemisah antar kategori di menu
  icon: IconName
  render: Render
  native?: 'ohlc' | 'candle_solid' | 'candle_up_stroke' | 'area'
  mode?: SeriesMode
  note?: string
}

export const CHART_TYPE_DEFS: ChartTypeDef[] = [
  { id: 'ohlc', label: 'Bars', category: 0, icon: 'bars', render: 'native', native: 'ohlc' },
  { id: 'candle_solid', label: 'Candles', category: 0, icon: 'candle', render: 'native', native: 'candle_solid' },
  { id: 'candle_up_stroke', label: 'Hollow candles', category: 0, icon: 'hollow', render: 'native', native: 'candle_up_stroke' },
  { id: 'volcandle', label: 'Volume candles', category: 0, icon: 'volcandle', render: 'series', mode: 'volcandle', note: 'lebar = tick volume' },
  { id: 'line', label: 'Line', category: 1, icon: 'line', render: 'native', native: 'area' },
  { id: 'line_markers', label: 'Line with markers', category: 1, icon: 'markers', render: 'series', mode: 'markers' },
  { id: 'step', label: 'Step line', category: 1, icon: 'step', render: 'series', mode: 'step' },
  { id: 'area', label: 'Area', category: 2, icon: 'area', render: 'native', native: 'area' },
  { id: 'hlc_area', label: 'HLC area', category: 2, icon: 'hlc', render: 'series', mode: 'hlc' },
  { id: 'baseline', label: 'Baseline', category: 2, icon: 'baseline', render: 'series', mode: 'baseline' },
  { id: 'columns', label: 'Columns', category: 3, icon: 'columns', render: 'series', mode: 'columns' },
  { id: 'highlow', label: 'High-low', category: 3, icon: 'highlow', render: 'series', mode: 'highlow' },
  { id: 'heikin', label: 'Heikin Ashi', category: 4, icon: 'heikin', render: 'transform', native: 'candle_solid' },
]

export const MAX_FAV_TYPES = 4
export const DEFAULT_CHART_TYPE: ChartType = 'candle_solid'
export const defOf = (id: ChartType): ChartTypeDef => CHART_TYPE_DEFS.find((d) => d.id === id) ?? CHART_TYPE_DEFS[1]
const READY = new Set(CHART_TYPE_DEFS.map((d) => d.id as string))
export const isReadyType = (x: unknown): x is ChartType => typeof x === 'string' && READY.has(x)

export function normalizeFavorites(raw: unknown): ChartType[] {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.filter(isReadyType))].slice(0, MAX_FAV_TYPES)
}
export function toggleFavorite(favs: ChartType[], id: ChartType): ChartType[] {
  if (favs.includes(id)) return favs.filter((f) => f !== id)
  return favs.length >= MAX_FAV_TYPES ? favs : [...favs, id]
}
