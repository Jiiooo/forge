// Menu tipe chart bergaya TradingView (T12a): kategori, ikon, bintang favorit, tipe T12b abu-abu "segera".
import { createPortal } from 'react-dom'
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Star } from 'lucide-react'
import { CHART_TYPE_DEFS, defOf, type ChartType, type IconName } from './chartTypes'

const P: Record<IconName, string> = {
  bars: 'M5 3v14M5 7H2M5 13h3M12 5v13M12 9H9M12 14h3M19 2v12M19 6h-3M19 11h3',
  candle: 'M6 3v3M6 15v3M3 6h6v9H3zM15 2v3M15 14v4M12 5h6v9h-6z',
  hollow: 'M6 3v3M6 15v3M3.5 6.5h5v8h-5zM16 2v3M16 14v4M13.5 5.5h5v8h-5z',
  volcandle: 'M6 3v15M3 8h6v6H3zM16 2v16M13 5h6v8h-6z',
  line: 'M2 16l5-6 4 3 5-8 4 2',
  markers: 'M2 16l5-6 4 3 5-8 4 2M7 10h.01M11 13h.01M16 5h.01',
  step: 'M2 15h4V9h5v5h5V5h4',
  area: 'M2 17l5-6 4 3 5-8 4 2v9z',
  hlc: 'M2 8l5-4 5 3 5-4 4 2M2 17l5-3 5 2 5-4 4 1',
  baseline: 'M2 10h20M2 14l5-3 4 4 5-8 4 5',
  columns: 'M4 17V10M9 17V6M14 17V12M19 17V4',
  highlow: 'M5 4v13M12 7v10M19 3v9',
  heikin: 'M6 3v15M3 7h6v8H3zM16 2v14M13 6h6v7h-6z',
  blocks: 'M4 4h6v6H4zM10 10h6v6h-6z',
}
export function TypeIcon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={P[name]} />
    </svg>
  )
}

interface Props {
  value: ChartType
  favorites: ChartType[]
  onChange: (t: ChartType) => void
  onToggleFav: (t: ChartType) => void
}

export function ChartTypeMenu({ value, favorites, onChange, onToggleFav }: Props) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState({ top: 46, left: 8 })
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const cur = defOf(value)
  useLayoutEffect(() => {
    if (!open) return
    const b = btn.current?.getBoundingClientRect()
    if (b) setPos({ top: b.bottom + 4, left: Math.max(8, Math.min(b.left, window.innerWidth - 260)) })
  }, [open])
  const items = () => Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]:not([disabled])') ?? [])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { const t = e.target as Node
      if (!wrap.current?.contains(t) && !menu.current?.contains(t)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    ;(items().find((i) => i.getAttribute('aria-checked') === 'true') ?? items()[0])?.focus()
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])
  const onMenuKey = (e: React.KeyboardEvent) => {
    const list = items()
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
    else if (e.key === 'Home') go(0)
    else if (e.key === 'End') go(list.length - 1)
    else if (e.key === 'Tab') setOpen(false)
  }
  return (
    <div className="ctype-wrap" ref={wrap} style={{ flex: 'none' }}>
      <button ref={btn} type="button" className={`btn btn--ghost btn--sm ctype-btn${open ? ' on' : ''}`} aria-haspopup="menu" aria-expanded={open}
              aria-label={`Tipe chart: ${cur.label}`} title="Tipe chart" onClick={() => setOpen(!open)}>
        <TypeIcon name={cur.icon} /><span className="hide-m"> {cur.label}</span><ChevronDown size={12} aria-hidden />
      </button>
      {open && createPortal(
        <div className="menu ctype-menu" ref={menu} role="menu" aria-label="Tipe chart" style={pos} onKeyDown={onMenuKey}>
          {CHART_TYPE_DEFS.map((d, i) => {
            const soon = d.status === 'soon'
            const fav = favorites.includes(d.id)
            return (
              <Fragment key={d.id}>
                {i > 0 && CHART_TYPE_DEFS[i - 1].category !== d.category && <div className="menu-sep" role="separator" />}
                <div className="ctype-row">
                  <button type="button" role="menuitemradio" aria-checked={value === d.id} disabled={soon} className="menu-item grow"
                          title={d.note} onClick={() => { onChange(d.id); setOpen(false); btn.current?.focus() }}>
                    <TypeIcon name={d.icon} /><span className="grow">{d.label}</span>
                    {soon ? <span className="muted ctype-soon">{d.note ?? 'segera'}</span> : value === d.id && <Check size={14} aria-hidden />}
                  </button>
                  {!soon && (
                    <button type="button" className={`ctype-star${fav ? ' on' : ''}`} aria-pressed={fav} aria-label={`Favorit ${d.label}`}
                            title={fav ? 'Hapus dari favorit' : 'Tambah ke favorit (maks 4)'} onClick={() => onToggleFav(d.id)}>
                      <Star size={14} aria-hidden fill={fav ? 'currentColor' : 'none'} />
                    </button>
                  )}
                </div>
              </Fragment>
            )
          })}
        </div>,
        document.body,
      )}
    </div>
  )
}

/** Tombol cepat favorit di topbar. */
export function ChartTypeFavs({ value, favorites, onChange }: { value: ChartType; favorites: ChartType[]; onChange: (t: ChartType) => void }) {
  return (
    <>
      {favorites.map((f) => (
        <button key={f} type="button" className={`icon-btn icon-btn--sm hide-m${value === f ? ' on' : ''}`} aria-pressed={value === f}
                aria-label={defOf(f).label} title={defOf(f).label} onClick={() => onChange(f)}>
          <TypeIcon name={defOf(f).icon} size={16} />
        </button>
      ))}
    </>
  )
}
