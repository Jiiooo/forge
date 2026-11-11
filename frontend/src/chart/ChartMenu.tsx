// Menu klik kanan / tekan lama chart (T10-1). Tidak pernah mengirim order: item order memanggil onPrefill saja.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ChevronRight } from 'lucide-react'
import { toolById } from '../drawing/catalog'
import { saveTemplate, useTemplates } from '../drawing/templates'
import { menuItems, type MenuItem, type OrderChoice } from './chartMenuLogic'

export interface ChartMenuProps {
  x: number; y: number; price: number; digits: number
  bid: number | null; ask: number | null
  drawingCount: number; indicatorCount: number
  replaying: boolean; orderLock?: string
  onClose: () => void
  onReset: () => void
  onAlert: (price: number) => void
  onPrefill: (c: OrderChoice, price: number) => void
  onRemoveDrawings: () => void
  onRemoveIndicators: () => void
  onSettings: () => void
}

export function ChartMenu(p: ChartMenuProps) {
  const tpls = useTemplates()
  const [sub, setSub] = useState(false)
  const [pos, setPos] = useState({ x: p.x, y: p.y })
  const box = useRef<HTMLDivElement>(null)
  const templates = useMemo(() => tpls.map((t) => ({ id: t.id, label: `${toolById(t.tool)?.name ?? t.tool} — ${t.name}`, isDefault: t.is_default })), [tpls])
  const items = menuItems({ price: p.price, digits: p.digits, bid: p.bid, ask: p.ask, drawingCount: p.drawingCount, indicatorCount: p.indicatorCount,
                            orderLock: p.orderLock, replaying: p.replaying, templates })

  // jepit ke viewport setelah ukuran menu diketahui
  useLayoutEffect(() => {
    const b = box.current?.getBoundingClientRect()
    if (!b) return
    setPos({ x: Math.max(8, Math.min(p.x, window.innerWidth - b.width - 8)), y: Math.max(8, Math.min(p.y, window.innerHeight - b.height - 8)) })
  }, [p.x, p.y, sub, items.length])

  useEffect(() => {   // D9: Esc, klik di luar, scroll menutup
    const onDown = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) p.onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); p.onClose() } }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('wheel', p.onClose, { passive: true })
    window.addEventListener('keydown', onKey, true)
    box.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('wheel', p.onClose)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const run = (it: MenuItem) => {
    if (it.disabled) return
    if (it.submenu) { setSub((v) => !v); return }
    if (it.choice) { p.onPrefill(it.choice, p.price); p.onClose(); return }
    if (it.id.startsWith('tpl:')) {
      const t = tpls.find((x) => `tpl:${x.id}` === it.id)
      if (t) void saveTemplate({ ...t, is_default: true, version: t.version }).catch(() => undefined)
      p.onClose()
      return
    }
    switch (it.id) {
      case 'reset': p.onReset(); break
      case 'copy': void navigator.clipboard?.writeText(p.price.toFixed(p.digits)).catch(() => undefined); break
      case 'alert': p.onAlert(p.price); break
      case 'rm-drawings': p.onClose(); if (window.confirm(`Hapus ${p.drawingCount} gambar di simbol ini?`)) p.onRemoveDrawings(); return
      case 'rm-indicators': p.onClose(); if (window.confirm('Hapus semua indikator?')) p.onRemoveIndicators(); return
      case 'settings': p.onSettings(); break
    }
    p.onClose()
  }

  const onKeys = (e: React.KeyboardEvent) => {
    const list = Array.from(box.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
  }

  const row = (it: MenuItem, nested = false) => (
    <div key={it.id} role="none">
      {it.sep && <div className="menu-sep" role="separator" />}
      <button role="menuitem" className={`menu-item${nested ? ' nested' : ''}`} aria-disabled={it.disabled || undefined} disabled={it.disabled}
              aria-haspopup={it.submenu ? 'menu' : undefined} aria-expanded={it.submenu ? sub : undefined}
              title={it.reason} onClick={() => run(it)}>
        <span className="grow">{it.label}{it.disabled && it.reason ? <small className="muted"> · {it.reason}</small> : null}</span>
        {it.shortcut && <kbd className="menu-kbd">{it.shortcut}</kbd>}
        {it.submenu && <ChevronRight size={14} aria-hidden style={{ transform: sub ? 'rotate(90deg)' : undefined }} />}
      </button>
      {it.submenu && sub && <div role="menu" className="menu-sub">{it.submenu.map((s) => row(s, true))}</div>}
    </div>
  )

  return (
    <div className="chart-menu menu" role="menu" aria-label="Menu chart" ref={box} onKeyDown={onKeys}
         style={{ '--mx': `${pos.x}px`, '--my': `${pos.y}px` } as CSSProperties} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it) => row(it))}
    </div>
  )
}
