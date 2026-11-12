// Dokumen layout tersimpan (Tahap 10, D10-1). `active` (slot/layout aktif) sengaja TIDAK ada di sini (E10-3):
// itu state per perangkat, bukan isi layout yang di-autosave.
import { TIMEFRAMES, type Tf } from '../api'
import {
  DEFAULT_PREFS, normalizeIndicators, normalizeLayout as normalizePanels,
  type ChartType, type IndicatorInstance, type LayoutPrefs, type UiPrefs,
} from '../store'
import { isReadyType } from '../chart/chartTypes'
import { normalizeChartSettings, type ChartSettings } from '../chart/chartSettings'

export const GRIDS = ['1', '2v', '2h', '3l', '3r', '4'] as const
export type GridKind = (typeof GRIDS)[number]
export const GRID_CELLS: Record<GridKind, number> = { '1': 1, '2v': 2, '2h': 2, '3l': 3, '3r': 3, '4': 4 }

export interface ChartSlot {
  id: string                       // 's1'..'s4'
  account?: string
  symbol?: string
  tf: Tf
  chartType: ChartType
  indicators: IndicatorInstance[]
  chartSettings?: ChartSettings
}

export interface LayoutSync { crosshair: boolean; symbol: boolean; tf: boolean; time: boolean }

export interface LayoutDoc {
  v: 1
  grid: GridKind
  slots: ChartSlot[]
  sync: LayoutSync
  panels?: LayoutPrefs
  autosave: boolean
  parked?: ChartSlot[]             // slot yang disembunyikan saat grid mengecil (dipakai tahap A)
}

const DEFAULT_SYNC: LayoutSync = { crosshair: false, symbol: false, tf: false, time: false }
const isTf = (x: unknown): x is Tf => (TIMEFRAMES as readonly string[]).includes(x as string)

export function normalizeSlot(raw: unknown, fallbackId: string): ChartSlot | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const cs = normalizeChartSettings(r.chartSettings)
  return {
    id: typeof r.id === 'string' && /^s[1-4]$/.test(r.id) ? r.id : fallbackId,
    ...(typeof r.account === 'string' && r.account ? { account: r.account } : {}),
    ...(typeof r.symbol === 'string' && r.symbol ? { symbol: r.symbol } : {}),
    tf: isTf(r.tf) ? r.tf : 'M15',
    chartType: isReadyType(r.chartType) ? r.chartType : DEFAULT_PREFS.chartType,
    indicators: normalizeIndicators(r.indicators).list,
    ...(Object.keys(cs).length ? { chartSettings: cs } : {}),
  }
}

/** Data rusak dibuang; hasil selalu LayoutDoc sah dengan jumlah slot = jumlah sel grid. */
export function normalizeLayoutDoc(raw: unknown): LayoutDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const grid: GridKind = (GRIDS as readonly string[]).includes(r.grid as string) ? (r.grid as GridKind) : '1'
  const cells = GRID_CELLS[grid]
  const slots: ChartSlot[] = []
  for (const s of Array.isArray(r.slots) ? r.slots : []) {
    const slot = normalizeSlot(s, `s${slots.length + 1}`)
    if (slot && !slots.some((x) => x.id === slot.id)) slots.push(slot)
    if (slots.length === cells) break
  }
  while (slots.length < cells) {
    const id = [1, 2, 3, 4].map((n) => `s${n}`).find((i) => !slots.some((x) => x.id === i))!
    slots.push(normalizeSlot({}, id)!)
  }
  const sy = (r.sync && typeof r.sync === 'object' ? r.sync : {}) as Record<string, unknown>
  const sync: LayoutSync = {
    crosshair: sy.crosshair === true, symbol: sy.symbol === true, tf: sy.tf === true, time: sy.time === true,
  }
  const panels = normalizePanels(r.panels)
  const parked = (Array.isArray(r.parked) ? r.parked : [])
    .map((s, i) => normalizeSlot(s, `s${i + 1}`)).filter((s): s is ChartSlot => !!s).slice(0, 3)
  return {
    v: 1, grid, slots, sync: { ...DEFAULT_SYNC, ...sync },
    ...(panels ? { panels } : {}),
    autosave: r.autosave !== false,
    ...(parked.length ? { parked } : {}),
  }
}

/** Layout "Utama" dari prefs lama (D10-4): 1 slot berisi akun, simbol/TF akun itu, tipe, indikator, pengaturan. */
export function migrateFromPrefs(prefs: UiPrefs): LayoutDoc {
  const per = prefs.account ? prefs.perAccount[prefs.account] : undefined
  const slot: ChartSlot = {
    id: 's1',
    ...(prefs.account ? { account: prefs.account } : {}),
    ...(per ? { symbol: per.symbol, tf: per.tf } : { tf: 'M15' as Tf }),
    chartType: prefs.chartType,
    indicators: prefs.indicators,
    ...(prefs.chartSettings ? { chartSettings: prefs.chartSettings } : {}),
  } as ChartSlot
  return normalizeLayoutDoc({
    v: 1, grid: '1', slots: [slot], sync: DEFAULT_SYNC, autosave: true,
    ...(prefs.layout ? { panels: prefs.layout } : {}),
  })
}

// ---- jembatan ke kode lama: UiPrefs "tampak" = prefs global ditimpa slot aktif + panel dari layout ----
const LAYOUT_OWNED = new Set(['account', 'perAccount', 'chartType', 'indicators', 'chartSettings', 'layout'])

/** Satu chart (T13C-1): slot pertama. Tampilan prefs dibentuk dari layout, sehingga konsumen lama tidak berubah. */
export function slotIndex(doc: LayoutDoc, activeId?: string | null): number {
  const i = activeId ? doc.slots.findIndex((x) => x.id === activeId) : 0
  return i < 0 ? 0 : i
}

/** Ganti satu slot saja (T13A-1); slot lain tidak berubah. */
export function updateSlot(doc: LayoutDoc, id: string, patch: Partial<ChartSlot> | ((s: ChartSlot) => ChartSlot)): LayoutDoc {
  const i = doc.slots.findIndex((x) => x.id === id)
  if (i < 0) return doc
  const old = doc.slots[i]
  const nu = typeof patch === 'function' ? patch(old) : { ...old, ...patch }
  if (nu === old) return doc
  return { ...doc, slots: doc.slots.map((x, j) => (j === i ? nu : x)) }
}

export function overlayPrefs(p: UiPrefs, doc: LayoutDoc, activeId?: string | null): UiPrefs {
  const s = doc.slots[slotIndex(doc, activeId)]
  const { chartSettings: _cs, layout: _l, account: _a, ...rest } = p
  return {
    ...rest,
    ...(s.account ? { account: s.account } : {}),
    perAccount: s.account && s.symbol ? { ...p.perAccount, [s.account]: { symbol: s.symbol, tf: s.tf } } : p.perAccount,
    chartType: s.chartType,
    indicators: s.indicators,
    ...(s.chartSettings ? { chartSettings: s.chartSettings } : {}),
    ...(doc.panels ? { layout: doc.panels } : {}),
  }
}

/** Terapkan pembaruan gaya lama `f(prefs)` ke layout (field milik layout) dan prefs global (sisanya). */
export function splitUpdate(raw: UiPrefs, doc: LayoutDoc, f: (p: UiPrefs) => UiPrefs, activeId?: string | null,
                           has?: (account: string | undefined, symbol: string) => boolean): { prefs: UiPrefs; doc: LayoutDoc } {
  const ai = slotIndex(doc, activeId)
  const view = overlayPrefs(raw, doc, activeId)
  const next = f(view)
  const s0 = doc.slots[ai]
  let s: ChartSlot = s0
  if (next.account !== view.account) {
    const per = next.account ? raw.perAccount[next.account] : undefined
    const { symbol: _sy, ...noSym } = s
    s = { ...noSym, ...(next.account ? { account: next.account } : {}), ...(per ? { symbol: per.symbol, tf: per.tf } : {}) } as ChartSlot
    if (!next.account) delete (s as { account?: string }).account
  }
  if (next.chartType !== view.chartType) s = { ...s, chartType: next.chartType }
  if (next.indicators !== view.indicators) s = { ...s, indicators: next.indicators }
  if (next.chartSettings !== view.chartSettings) {
    const { chartSettings: _x, ...rest } = s
    s = next.chartSettings ? { ...rest, chartSettings: next.chartSettings } : rest
  }
  const perAccount = { ...raw.perAccount }
  for (const [acc, v] of Object.entries(next.perAccount)) {
    const old = view.perAccount[acc]
    if (old && old.symbol === v.symbol && old.tf === v.tf) continue
    perAccount[acc] = v                                         // simbol terakhir per akun tetap di prefs
    if (acc === s.account) s = { ...s, symbol: v.symbol, tf: v.tf }
  }
  const prefs: UiPrefs = { ...raw, perAccount }
  const keys = new Set([...Object.keys(view), ...Object.keys(next)])
  for (const k of keys) {
    if (LAYOUT_OWNED.has(k)) continue
    const nv = (next as unknown as Record<string, unknown>)[k]
    if (nv === (view as unknown as Record<string, unknown>)[k]) continue
    if (nv === undefined) delete (prefs as unknown as Record<string, unknown>)[k]
    else (prefs as unknown as Record<string, unknown>)[k] = nv
  }
  let nd = doc
  if (s !== s0) nd = { ...nd, slots: nd.slots.map((x, j) => (j === ai ? s : x)) }
  if (s !== s0) nd = syncSlots(nd, ai, s0, s, has)
  if (next.layout !== view.layout) {
    const { panels: _p, ...rest } = nd
    nd = next.layout && Object.keys(next.layout).length ? { ...rest, panels: next.layout } : rest
  }
  return { prefs, doc: nd }
}

/** Sinkron simbol/TF (T13A-3, D10-7): perubahan slot aktif ikut ke slot lain dalam SATU dokumen baru.
 *  Slot memakai akunnya sendiri; bila simbol tak ada di akun itu (`has` false) slotnya tidak diubah. */
export function syncSlots(doc: LayoutDoc, ai: number, before: ChartSlot, after: ChartSlot,
                          has?: (account: string | undefined, symbol: string) => boolean): LayoutDoc {
  const symCh = doc.sync.symbol && after.symbol && after.symbol !== before.symbol && after.account === before.account
  const tfCh = doc.sync.tf && after.tf !== before.tf
  if (!symCh && !tfCh) return doc
  let changed = false
  const slots = doc.slots.map((x, j) => {
    if (j === ai) return x
    let n = x
    if (symCh && n.symbol !== after.symbol && (!has || has(n.account, after.symbol!))) n = { ...n, symbol: after.symbol }
    if (tfCh && n.tf !== after.tf) n = { ...n, tf: after.tf }
    if (n !== x) changed = true
    return n
  })
  return changed ? { ...doc, slots } : doc
}

/** Bentuk yang dikirim ke server: JSON kanonik tanpa `active` (E10-3), dipakai juga untuk membandingkan perubahan. */
export function serializeDoc(doc: LayoutDoc): string {
  const { active: _a, ...rest } = doc as LayoutDoc & { active?: unknown }
  return JSON.stringify(rest)
}

/** Ubah grid (T13A-2): slot berlebih diparkir (maks 3, LIFO) dan diambil lagi saat grid membesar.
 *  `seed` = sumber akun/simbol/TF untuk slot baru bila tak ada yang diparkir. Mengembalikan slot aktif baru. */
export function setGrid(doc: LayoutDoc, grid: GridKind, activeId: string | null, seed?: ChartSlot): { doc: LayoutDoc; activeId: string } {
  const cells = GRID_CELLS[grid]
  let slots = doc.slots.slice()
  let parked = (doc.parked ?? []).slice()
  if (slots.length > cells) {
    const moved = slots.slice(cells)
    slots = slots.slice(0, cells)
    parked = [...parked, ...moved.reverse()].slice(-3)         // slot terakhir diparkir dulu; yang paling atas kembali dulu
  }
  while (slots.length < cells) {
    const free = (i: string) => !slots.some((x) => x.id === i)
    const back = parked.pop()
    if (back) {
      slots.push(free(back.id) ? back : { ...back, id: [1, 2, 3, 4].map((n) => `s${n}`).find(free)! })
    } else {
      const id = [1, 2, 3, 4].map((n) => `s${n}`).find(free)!
      const base = seed ?? slots[0]
      slots.push(normalizeSlot({ account: base?.account, symbol: base?.symbol, tf: base?.tf, chartType: base?.chartType, id }, id)!)
    }
  }
  const act = activeId && slots.some((x) => x.id === activeId) ? activeId : slots[0].id
  const { parked: _p, ...rest } = doc
  return { doc: { ...rest, grid, slots, ...(parked.length ? { parked } : {}) }, activeId: act }
}
