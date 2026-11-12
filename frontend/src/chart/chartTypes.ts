// Katalog tipe chart (T12a). `render`: native = tipe bawaan KLineChart, series = indikator td_series,
// transform = transformasi data (Heikin Ashi). status 'soon' = T12b, tampil abu-abu di menu.
export type ChartType =
  | 'ohlc' | 'candle_solid' | 'candle_up_stroke' | 'volcandle'
  | 'line' | 'line_markers' | 'step' | 'area' | 'hlc_area' | 'baseline'
  | 'columns' | 'highlow' | 'heikin'
  | 'renko' | 'linebreak' | 'kagi' | 'pnf' | 'range' | 'footprint' | 'tpo'

export type SeriesMode = 'line' | 'markers' | 'step' | 'hlc' | 'baseline' | 'columns' | 'highlow' | 'volcandle'
export type Render = 'native' | 'series' | 'transform'
export type IconName = 'bars' | 'candle' | 'hollow' | 'volcandle' | 'line' | 'markers' | 'step' | 'area' | 'hlc' | 'baseline' | 'columns' | 'highlow' | 'heikin' | 'blocks'

export interface ChartTypeDef {
  id: ChartType
  label: string
  category: number            // pemisah antar kategori di menu
  icon: IconName
  status: 'ready' | 'soon'
  render: Render
  native?: 'ohlc' | 'candle_solid' | 'candle_up_stroke' | 'area'
  mode?: SeriesMode
  note?: string
}

export const CHART_TYPE_DEFS: ChartTypeDef[] = [
  { id: 'ohlc', label: 'Bars', category: 0, icon: 'bars', status: 'ready', render: 'native', native: 'ohlc' },
  { id: 'candle_solid', label: 'Candles', category: 0, icon: 'candle', status: 'ready', render: 'native', native: 'candle_solid' },
  { id: 'candle_up_stroke', label: 'Hollow candles', category: 0, icon: 'hollow', status: 'ready', render: 'native', native: 'candle_up_stroke' },
  { id: 'volcandle', label: 'Volume candles', category: 0, icon: 'volcandle', status: 'ready', render: 'series', mode: 'volcandle', note: 'lebar = tick volume' },
  { id: 'line', label: 'Line', category: 1, icon: 'line', status: 'ready', render: 'native', native: 'area' },
  { id: 'line_markers', label: 'Line with markers', category: 1, icon: 'markers', status: 'ready', render: 'series', mode: 'markers' },
  { id: 'step', label: 'Step line', category: 1, icon: 'step', status: 'ready', render: 'series', mode: 'step' },
  { id: 'area', label: 'Area', category: 2, icon: 'area', status: 'ready', render: 'native', native: 'area' },
  { id: 'hlc_area', label: 'HLC area', category: 2, icon: 'hlc', status: 'ready', render: 'series', mode: 'hlc' },
  { id: 'baseline', label: 'Baseline', category: 2, icon: 'baseline', status: 'ready', render: 'series', mode: 'baseline' },
  { id: 'columns', label: 'Columns', category: 3, icon: 'columns', status: 'ready', render: 'series', mode: 'columns' },
  { id: 'highlow', label: 'High-low', category: 3, icon: 'highlow', status: 'ready', render: 'series', mode: 'highlow' },
  { id: 'heikin', label: 'Heikin Ashi', category: 4, icon: 'heikin', status: 'ready', render: 'transform', native: 'candle_solid' },
  { id: 'renko', label: 'Renko', category: 5, icon: 'blocks', status: 'soon', render: 'native' },
  { id: 'linebreak', label: 'Line break', category: 5, icon: 'blocks', status: 'soon', render: 'native' },
  { id: 'kagi', label: 'Kagi', category: 5, icon: 'blocks', status: 'soon', render: 'native' },
  { id: 'pnf', label: 'Point & figure', category: 5, icon: 'blocks', status: 'soon', render: 'native' },
  { id: 'range', label: 'Range', category: 5, icon: 'blocks', status: 'soon', render: 'native' },
  { id: 'footprint', label: 'Volume footprint', category: 6, icon: 'blocks', status: 'soon', render: 'native', note: 'butuh data bid/ask' },
  { id: 'tpo', label: 'Time price opportunity', category: 6, icon: 'blocks', status: 'soon', render: 'native' },
]

export const MAX_FAV_TYPES = 4
export const DEFAULT_CHART_TYPE: ChartType = 'candle_solid'
export const defOf = (id: ChartType): ChartTypeDef => CHART_TYPE_DEFS.find((d) => d.id === id) ?? CHART_TYPE_DEFS[1]
const READY = new Set(CHART_TYPE_DEFS.filter((d) => d.status === 'ready').map((d) => d.id as string))
export const isReadyType = (x: unknown): x is ChartType => typeof x === 'string' && READY.has(x)

export function normalizeFavorites(raw: unknown): ChartType[] {
  if (!Array.isArray(raw)) return []
  return [...new Set(raw.filter(isReadyType))].slice(0, MAX_FAV_TYPES)
}
export function toggleFavorite(favs: ChartType[], id: ChartType): ChartType[] {
  if (favs.includes(id)) return favs.filter((f) => f !== id)
  return favs.length >= MAX_FAV_TYPES ? favs : [...favs, id]
}
