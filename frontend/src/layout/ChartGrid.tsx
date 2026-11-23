// Grid multi-chart (Tahap 10, T13A-2): 1–4 sel, ChartPane per slot, splitter antar sel, picker grid, tab HP.
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Columns2, LayoutGrid, PanelLeft, PanelRight, Rows2, Square, type LucideIcon } from 'lucide-react'
import { Splitter } from '../components/Splitter'
import { LAYOUT_LIMITS } from '../store'
import { usePanelSize, type LayoutStore } from './usePanelSize'
import { GRIDS, GRID_CELLS, type ChartSlot, type GridKind, type LayoutSync } from './layoutDoc'

export interface PaneInfo { title: string; account: string; aria: string; hint?: string }

const SPLIT_PX = 4

// penempatan sel di grid CSS: kolom 1/3 (2 = splitter), baris 1/3
type Cell = { c: string; r: string }
const FULL = '1 / -1'
const PLACE: Record<GridKind, Cell[]> = {
  '1': [{ c: FULL, r: FULL }],
  '2v': [{ c: '1', r: FULL }, { c: '3', r: FULL }],
  '2h': [{ c: FULL, r: '1' }, { c: FULL, r: '3' }],
  '3l': [{ c: '1', r: FULL }, { c: '3', r: '1' }, { c: '3', r: '3' }],
  '3r': [{ c: '1', r: '1' }, { c: '1', r: '3' }, { c: '3', r: FULL }],
  '4': [{ c: '1', r: '1' }, { c: '3', r: '1' }, { c: '1', r: '3' }, { c: '3', r: '3' }],
}
const HAS_V: Record<GridKind, boolean> = { '1': false, '2v': true, '2h': false, '3l': true, '3r': true, '4': true }
const HAS_H: Record<GridKind, boolean> = { '1': false, '2v': false, '2h': true, '3l': true, '3r': true, '4': true }
// rentang splitter horizontal / vertikal
const H_COL: Record<GridKind, string> = { '1': FULL, '2v': FULL, '2h': FULL, '3l': '3', '3r': '1', '4': FULL }
const V_ROW: Record<GridKind, string> = { '1': FULL, '2v': FULL, '2h': FULL, '3l': FULL, '3r': FULL, '4': FULL }

export const GRID_META: Record<GridKind, { icon: LucideIcon; label: string }> = {
  '1': { icon: Square, label: '1 chart' },
  '2v': { icon: Columns2, label: '2 chart berdampingan' },
  '2h': { icon: Rows2, label: '2 chart bertumpuk' },
  '3l': { icon: PanelLeft, label: '3 chart, besar di kiri' },
  '3r': { icon: PanelRight, label: '3 chart, besar di kanan' },
  '4': { icon: LayoutGrid, label: '4 chart' },
}

const SYNC_LABELS: [keyof LayoutSync, string][] = [['crosshair', 'Crosshair'], ['symbol', 'Simbol'], ['tf', 'Interval'], ['time', 'Waktu']]

export function GridPicker({ grid, onPick, sync, onSync, maxCells = 4 }: {
  grid: GridKind; onPick: (g: GridKind) => void; sync?: LayoutSync; onSync?: (k: keyof LayoutSync, v: boolean) => void
  maxCells?: number              // Mode hemat membatasi jumlah chart (T16-2)
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ x: 0, y: 0 })   // popover fixed: topbar punya overflow-x yang memotong
  useEffect(() => {
    if (!open) return
    const off = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('pointerdown', off)
    document.addEventListener('keydown', esc)
    return () => { document.removeEventListener('pointerdown', off); document.removeEventListener('keydown', esc) }
  }, [open])
  const Cur = GRID_META[grid].icon
  return (
    <div className="grid-picker" ref={box}>
      <button className="tb" aria-label="Tata letak chart" aria-haspopup="true" aria-expanded={open} title="Tata letak chart" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPos({ x: r.left, y: r.bottom + 4 }); setOpen((v) => !v) }}>
        <Cur size={16} aria-hidden />
      </button>
      {open && (
        <div className="grid-pop" style={{ left: pos.x, top: pos.y }} role="menu" aria-label="Pilih tata letak chart">
          {GRIDS.filter((g) => GRID_CELLS[g] <= maxCells).map((g) => {
            const I = GRID_META[g].icon
            return (
              <button key={g} role="menuitemradio" aria-checked={g === grid} aria-label={GRID_META[g].label} title={GRID_META[g].label}
                      className={g === grid ? 'on' : ''} onClick={() => { onPick(g); setOpen(false) }}>
                <I size={18} aria-hidden />
              </button>
            )
          })}
          {grid !== '1' && sync && onSync && (
            <fieldset className="sync-opts" aria-label="Sinkronkan antar chart">
              <legend className="muted">Sinkronkan</legend>
              {SYNC_LABELS.map(([k, label]) => (
                <label key={k}><input type="checkbox" checked={sync[k]} onChange={(e) => onSync(k, e.target.checked)} /> {label}</label>
              ))}
            </fieldset>
          )}
        </div>
      )}
    </div>
  )
}

export function ChartPane({ index, active, header, info, onActivate, children }: {
  index: number; active: boolean; header: boolean; info: PaneInfo; onActivate: () => void; children: ReactNode
}) {
  return (
    <section className={`chart-pane${active ? ' active' : ''}`} role="region" aria-label={info.aria}
             aria-current={active ? 'true' : undefined} data-slot={index + 1} onPointerDownCapture={onActivate}>
      {header && <div className="pane-head"><span className="pane-title">{info.title}</span><span className="pane-acct muted">{info.account}</span>{info.hint && <span className="pane-hint">{info.hint}</span>}</div>}
      <div className="pane-body">{children}</div>
    </section>
  )
}

export function MobileChartTabs({ slots, activeId, labels, onPick }: {
  slots: ChartSlot[]; activeId: string; labels: string[]; onPick: (id: string) => void
}) {
  if (slots.length < 2) return null
  return (
    <div className="chart-tabs" role="tablist" aria-label="Chart">
      {slots.map((s, i) => (
        <button key={s.id} role="tab" aria-selected={s.id === activeId} className={s.id === activeId ? 'on' : ''} onClick={() => onPick(s.id)}>{labels[i]}</button>
      ))}
    </div>
  )
}

interface GridProps {
  grid: GridKind
  slots: ChartSlot[]
  activeId: string
  mobile: boolean
  store: LayoutStore
  info: (slot: ChartSlot, index: number) => PaneInfo
  onActivate: (id: string) => void
  renderChart: (slot: ChartSlot, active: boolean) => ReactNode
}

export function ChartGrid({ grid, slots, activeId, mobile, store, info, onActivate, renderChart }: GridProps) {
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 800, h: 600 })
  useEffect(() => {
    const el = box.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth || 800, h: el.clientHeight || 600 }))
    ro.observe(el)
    return () => ro.disconnect()
  })
  const G = LAYOUT_LIMITS.grid
  const col = usePanelSize('gridC', G.def, G.min, G.max, store)
  const row = usePanelSize('gridR', G.def, G.min, G.max, store)

  if (mobile) {   // HP: hanya slot aktif dirender (tidak mengubah grid)
    const s = slots.find((x) => x.id === activeId) ?? slots[0]
    const i = slots.indexOf(s)
    return (
      <div className="chart-grid mobile">
        <MobileChartTabs slots={slots} activeId={s.id} labels={slots.map((x, j) => info(x, j).title.replace(/ · [^·]*$/, ''))} onPick={onActivate} />
        <ChartPane index={i} active header={false} info={info(s, i)} onActivate={() => {}}>{renderChart(s, true)}</ChartPane>
      </div>
    )
  }

  const single = grid === '1'
  const style: CSSProperties = single ? {} : {
    gridTemplateColumns: `${col.size}fr ${SPLIT_PX}px ${1 - col.size}fr`,
    gridTemplateRows: `${row.size}fr ${SPLIT_PX}px ${1 - row.size}fr`,
  }
  const place = PLACE[grid]
  return (
    <div className={`chart-grid grid-${grid}`} ref={box} style={style}>
      {slots.slice(0, place.length).map((s, i) => (
        <div key={s.id} className="grid-cell" style={{ gridColumn: place[i].c, gridRow: place[i].r }}>
          <ChartPane index={i} active={s.id === activeId} header={!single} info={info(s, i)} onActivate={() => onActivate(s.id)}>
            {renderChart(s, s.id === activeId)}
          </ChartPane>
        </div>
      ))}
      {HAS_V[grid] && (
        <div className="grid-split" style={{ gridColumn: '2', gridRow: V_ROW[grid] }}>
          <Splitter orientation="vertical" label="Lebar kolom chart" value={col.size} min={G.min} max={G.max} scale={size.w}
                    onDrag={col.onDrag} onCommit={col.commit} onReset={col.reset} />
        </div>
      )}
      {HAS_H[grid] && (
        <div className="grid-split h" style={{ gridColumn: H_COL[grid], gridRow: '2' }}>
          <Splitter orientation="horizontal" label="Tinggi baris chart" value={row.size} min={G.min} max={G.max} scale={size.h}
                    onDrag={row.onDrag} onCommit={row.commit} onReset={row.reset} />
        </div>
      )}
    </div>
  )
}
