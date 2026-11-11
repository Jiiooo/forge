// Menu Bulk Operations (T11), gaya MT5. Tidak pernah mengirim apa pun: memilih item hanya membuka dialog konfirmasi.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ChevronRight } from 'lucide-react'
import type { BulkSpec } from './bulk'
import type { BulkMenuItem } from './bulk'

export function BulkMenu({ x, y, items, onPick, onClose }: {
  x: number; y: number; items: BulkMenuItem[]; onPick: (spec: BulkSpec) => void; onClose: () => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [pos, setPos] = useState({ x, y })
  const box = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const b = box.current?.getBoundingClientRect()
    if (!b) return
    setPos({ x: Math.max(8, Math.min(x, window.innerWidth - b.width - 8)), y: Math.max(8, Math.min(y, window.innerHeight - b.height - 8)) })
  }, [x, y, open, items.length])

  useEffect(() => {
    const onDown = (e: Event) => { if (box.current && !box.current.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('wheel', onClose, { passive: true })
    window.addEventListener('keydown', onKey, true)
    box.current?.querySelector<HTMLElement>('button:not([disabled])')?.focus()
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('wheel', onClose)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [])  // eslint-disable-line react-hooks/exhaustive-deps

  const run = (it: BulkMenuItem) => {
    if (it.disabled) return
    if (it.submenu) { setOpen((v) => (v === it.id ? null : it.id)); return }
    if (it.spec) { onPick(it.spec); onClose() }
  }

  const onKeys = (e: React.KeyboardEvent) => {
    const list = Array.from(box.current?.querySelectorAll<HTMLElement>('button:not([disabled])') ?? [])
    const i = list.indexOf(document.activeElement as HTMLElement)
    const go = (n: number) => { e.preventDefault(); list[(n + list.length) % list.length]?.focus() }
    if (e.key === 'ArrowDown') go(i + 1)
    else if (e.key === 'ArrowUp') go(i - 1)
  }

  const row = (it: BulkMenuItem, nested = false) => {
    const expanded = open === it.id
    return (
      <div key={it.id} role="none">
        {it.sep && <div className="menu-sep" role="separator" />}
        <button role="menuitem" className={`menu-item${nested ? ' nested' : ''}`} disabled={it.disabled && !it.submenu}
                aria-haspopup={it.submenu ? 'menu' : undefined} aria-expanded={it.submenu ? expanded : undefined}
                title={it.reason} onClick={() => run(it)}>
          <span className="grow">{it.label}</span>
          {it.submenu && <ChevronRight size={14} aria-hidden style={{ transform: expanded ? 'rotate(90deg)' : undefined }} />}
        </button>
        {it.submenu && expanded && <div role="menu" className="menu-sub">{it.submenu.map((s) => row(s, true))}</div>}
      </div>
    )
  }

  return (
    <div className="chart-menu menu" role="menu" aria-label="Bulk Operations" ref={box} onKeyDown={onKeys}
         style={{ '--mx': `${pos.x}px`, '--my': `${pos.y}px` } as CSSProperties} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it) => row(it))}
    </div>
  )
}
