// T10-2: pengaturan chart ala TradingView. Hanya nilai yang diubah pengguna yang disimpan (override atas palet tema, E1).

export type LineStyleName = 'solid' | 'dashed'
export type YType = 'normal' | 'logarithm' | 'percentage'
export type YPos = 'left' | 'right'

export interface PartColors { on?: boolean; up?: string; down?: string }
export interface LineOpt { on?: boolean; color?: string; style?: LineStyleName }

export interface ChartSettings {
  // Simbol
  prevClose?: boolean
  body?: PartColors
  border?: PartColors
  wick?: PartColors
  precision?: number            // 0..8; kosong = bawaan simbol
  timezone?: string             // IANA; kosong = jam PC
  // Kanvas
  bg?: { mode?: 'solid' | 'gradient'; c1?: string; c2?: string }
  gridV?: LineOpt
  gridH?: LineOpt
  cross?: { color?: string; style?: LineStyleName }
  watermark?: { on?: boolean; text?: string; color?: string }
  scale?: { textColor?: string; fontSize?: number; lineColor?: string }
  // Skala & garis
  yPos?: YPos
  yType?: YType
  lastLabel?: boolean
  lastLine?: boolean
  hiLow?: boolean
}

export const MAX_CHART_TEMPLATES = 20
export interface ChartSettingTemplate { name: string; settings: ChartSettings }

export const FONT_MIN = 10, FONT_MAX = 16, PRECISION_MAX = 8

const COLOR_RE = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
export const isColor = (x: unknown): x is string => typeof x === 'string' && COLOR_RE.test(x)
export function isTimezone(x: unknown): x is string {
  if (typeof x !== 'string' || !x || x.length > 64) return false
  try { new Intl.DateTimeFormat('en-US', { timeZone: x }); return true } catch { return false }
}

const color = (x: unknown) => (isColor(x) ? x : undefined)
const bool = (x: unknown) => (typeof x === 'boolean' ? x : undefined)
const lstyle = (x: unknown): LineStyleName | undefined => (x === 'solid' || x === 'dashed' ? x : undefined)
function pick<T extends object>(o: T): T | undefined {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v
  return Object.keys(out).length ? (out as T) : undefined
}
const obj = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {})

/** Validasi dari prefs (E5): nilai tidak valid dibuang tanpa error. */
export function normalizeChartSettings(raw: unknown): ChartSettings {
  const r = obj(raw)
  const part = (x: unknown): PartColors | undefined => { const o = obj(x); return pick({ on: bool(o.on), up: color(o.up), down: color(o.down) }) }
  const line = (x: unknown): LineOpt | undefined => { const o = obj(x); return pick({ on: bool(o.on), color: color(o.color), style: lstyle(o.style) }) }
  const bgR = obj(r.bg), crR = obj(r.cross), wmR = obj(r.watermark), scR = obj(r.scale)
  const fs = typeof scR.fontSize === 'number' && Number.isFinite(scR.fontSize) && scR.fontSize >= FONT_MIN && scR.fontSize <= FONT_MAX ? Math.round(scR.fontSize) : undefined
  const prec = typeof r.precision === 'number' && Number.isInteger(r.precision) && r.precision >= 0 && r.precision <= PRECISION_MAX ? r.precision : undefined
  const text = typeof wmR.text === 'string' && wmR.text.length <= 40 ? wmR.text : undefined
  return pick<ChartSettings>({
    prevClose: bool(r.prevClose),
    body: part(r.body), border: part(r.border), wick: part(r.wick),
    precision: prec,
    timezone: isTimezone(r.timezone) ? r.timezone : undefined,
    bg: pick({ mode: bgR.mode === 'solid' || bgR.mode === 'gradient' ? bgR.mode : undefined, c1: color(bgR.c1), c2: color(bgR.c2) }),
    gridV: line(r.gridV), gridH: line(r.gridH),
    cross: pick({ color: color(crR.color), style: lstyle(crR.style) }),
    watermark: pick({ on: bool(wmR.on), text, color: color(wmR.color) }),
    scale: pick({ textColor: color(scR.textColor), fontSize: fs, lineColor: color(scR.lineColor) }),
    yPos: r.yPos === 'left' || r.yPos === 'right' ? r.yPos : undefined,
    yType: r.yType === 'normal' || r.yType === 'logarithm' || r.yType === 'percentage' ? r.yType : undefined,
    lastLabel: bool(r.lastLabel), lastLine: bool(r.lastLine), hiLow: bool(r.hiLow),
  }) ?? {}
}

export function normalizeTemplates(raw: unknown): ChartSettingTemplate[] {
  if (!Array.isArray(raw)) return []
  const out: ChartSettingTemplate[] = []
  const seen = new Set<string>()
  for (const t of raw) {
    const o = obj(t)
    if (typeof o.name !== 'string' || !o.name.trim() || o.name.length > 32 || seen.has(o.name)) continue
    seen.add(o.name)
    out.push({ name: o.name, settings: normalizeChartSettings(o.settings) })
  }
  return out.slice(0, MAX_CHART_TEMPLATES)
}

type Dict = Record<string, any>   // eslint-disable-line @typescript-eslint/no-explicit-any
function deepMerge(a: Dict, b: Dict): Dict {
  const out: Dict = { ...a }
  for (const [k, v] of Object.entries(b)) {
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? deepMerge(a[k], v) : v
  }
  return out
}

const TRANSPARENT = 'transparent'

/** Pengaturan gabungan di atas gaya dasar tema. Kunci yang dikendalikan dialog selalu diberi nilai eksplisit
 *  agar menghapus override (kembali ke tema) benar-benar memulihkan chart yang sama. */
export function mergeStyles(base: Dict, s: ChartSettings): Dict {
  const bar = base.candle?.bar ?? {}
  const pickC = (p: PartColors | undefined, up: string, down: string, nc: string) => (p?.on === false
    ? { up: TRANSPARENT, down: TRANSPARENT, nc: TRANSPARENT } : { up: p?.up ?? up, down: p?.down ?? down, nc })
  const body = pickC(s.body, bar.upColor, bar.downColor, bar.noChangeColor)
  const border = pickC(s.border, bar.upBorderColor, bar.downBorderColor, bar.noChangeBorderColor)
  const wick = pickC(s.wick, bar.upWickColor, bar.downWickColor, bar.noChangeWickColor)
  // label harga terakhir mengikuti warna naik/turun Body (E7); bila Body mati, ikut warna dasar
  const lastUp = s.body?.on === false ? bar.upColor : (s.body?.up ?? bar.upColor)
  const lastDown = s.body?.on === false ? bar.downColor : (s.body?.down ?? bar.downColor)
  const lineOf = (o: LineOpt | undefined, baseLine: Dict | undefined, defStyle: LineStyleName) => ({
    show: o?.on ?? true, style: o?.style ?? defStyle, color: o?.color ?? baseLine?.color,
  })
  const sc = s.scale
  const axisOver = (a: Dict | undefined) => ({
    axisLine: { color: sc?.lineColor ?? a?.axisLine?.color },
    tickLine: { color: sc?.lineColor ?? a?.tickLine?.color },
    tickText: { color: sc?.textColor ?? a?.tickText?.color, size: sc?.fontSize ?? a?.tickText?.size ?? 11 },
  })
  const crossLine = { color: s.cross?.color ?? base.crosshair?.horizontal?.line?.color, style: s.cross?.style ?? 'dashed' }
  const over: Dict = {
    grid: { horizontal: lineOf(s.gridH, base.grid?.horizontal, 'dashed'), vertical: lineOf(s.gridV, base.grid?.vertical, 'dashed') },
    xAxis: axisOver(base.xAxis),
    yAxis: axisOver(base.yAxis),
    crosshair: { horizontal: { line: crossLine }, vertical: { line: crossLine } },
    candle: {
      bar: {
        compareRule: s.prevClose ? 'previous_close' : 'current_open',
        upColor: body.up, downColor: body.down, noChangeColor: body.nc,
        upBorderColor: border.up, downBorderColor: border.down, noChangeBorderColor: border.nc,
        upWickColor: wick.up, downWickColor: wick.down, noChangeWickColor: wick.nc,
      },
      priceMark: {
        last: { upColor: lastUp, downColor: lastDown, line: { show: s.lastLine ?? true }, text: { show: s.lastLabel ?? true } },
        high: { show: s.hiLow ?? true },
        low: { show: s.hiLow ?? true },
      },
    },
  }
  return deepMerge(base, over)
}

export interface ExtraSettings { pricePrecision: number | undefined; timezone: string; yPos: YPos; yType: YType }
/** Pengaturan non-gaya: presisi tampilan, zona waktu (kosong = jam PC), sumbu Y. */
export function extraSettings(s: ChartSettings): ExtraSettings {
  return { pricePrecision: s.precision, timezone: s.timezone ?? '', yPos: s.yPos ?? 'right', yType: s.yType ?? 'normal' }
}

export function pcTimezone(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || '' } catch { return '' }
}

/** Latar kontainer chart (CSS): padat atau gradien vertikal 2 warna. Kosong = ikut tema (var(--bg)). */
export function backgroundCss(s: ChartSettings): string | undefined {
  const b = s.bg
  if (!b || (!b.c1 && !b.c2)) return undefined
  const c1 = b.c1 ?? b.c2!
  if (b.mode === 'gradient') return `linear-gradient(to bottom, ${c1}, ${b.c2 ?? c1})`
  return c1
}

export function watermarkText(s: ChartSettings, label: string): string | null {
  if (!s.watermark?.on) return null
  const t = s.watermark.text?.trim()
  return t || label
}

/** `#rrggbb` + opasitas 0..1 → `#rrggbbaa` (atau `#rrggbb` bila penuh). */
export function withOpacity(hex: string, opacity: number): string {
  const h = hex.slice(0, 7)
  const a = Math.round(Math.min(1, Math.max(0, opacity)) * 255)
  return a >= 255 ? h : `${h}${a.toString(16).padStart(2, '0')}`
}
/** Pecah warna menjadi `#rrggbb` + opasitas (untuk `<input type=color>` + slider). Warna 3 digit diperluas. */
export function splitColor(c: string): { hex: string; opacity: number } {
  let h = c.slice(1)
  if (h.length === 3) h = h.split('').map((x) => x + x).join('')
  const opacity = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1
  return { hex: `#${h.slice(0, 6).toLowerCase()}`, opacity }
}

export const isEmptySettings = (s: ChartSettings) => Object.keys(s).length === 0
