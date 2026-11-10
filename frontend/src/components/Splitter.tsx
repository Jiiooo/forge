import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from 'lucide-react'

const STEP = 16

interface Props {
  /** 'vertical' = batang tegak (mengubah lebar), 'horizontal' = batang datar (mengubah tinggi). */
  orientation: 'vertical' | 'horizontal'
  label: string
  value: number          // ukuran panel (satuan sama dengan min/max)
  min: number
  max: number
  /** px per satuan nilai (mis. rasio 0..1 → tinggi kolom). */
  scale?: number
  /** true bila panel yang diubah ada di sisi akhir (kanan/bawah): seret ke kiri/atas = membesar. */
  invert?: boolean
  collapsed?: boolean
  onDrag: (v: number) => void
  onCommit: (v: number) => void
  onCollapse?: () => void
  onToggleCollapse?: () => void
  toggleLabel?: string
  onReset: () => void
}

const clampV = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max))

export function Splitter({ orientation, label, value, min, max, scale = 1, invert, collapsed, onDrag, onCommit, onCollapse, onToggleCollapse, toggleLabel, onReset }: Props) {
  const vertical = orientation === 'vertical'
  const sign = invert ? -1 : 1
  const start = useRef<{ pos: number; val: number } | null>(null)
  const last = useRef(value)
  const pct = scale !== 1   // rasio ditampilkan sebagai persen di ARIA
  const aria = (v: number) => Math.round(pct ? v * 100 : v)

  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture?.(e.pointerId)
    start.current = { pos: vertical ? e.clientX : e.clientY, val: collapsed ? min : value }
    last.current = start.current.val
    document.body.classList.add('resizing', vertical ? 'resizing-v' : 'resizing-h')
  }
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    const d = ((vertical ? e.clientX : e.clientY) - start.current.pos) * sign
    last.current = clampV(start.current.val + d / scale, min, max)
    onDrag(last.current)
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return
    start.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    document.body.classList.remove('resizing', 'resizing-v', 'resizing-h')
    onCommit(last.current)
  }
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Home') { e.preventDefault(); onCollapse?.(); return }
    const fwd = e.key === 'ArrowRight' || e.key === 'ArrowDown'
    const back = e.key === 'ArrowLeft' || e.key === 'ArrowUp'
    if (!fwd && !back) return
    e.preventDefault()
    const base = collapsed ? min : value
    onCommit(clampV(base + (fwd ? 1 : -1) * sign * STEP / scale, min, max))
  }

  const Open = collapsed ? (vertical ? ChevronLeft : ChevronUp) : (vertical ? ChevronRight : ChevronDown)
  return (
    <div className={`splitter splitter-${orientation}${collapsed ? ' is-collapsed' : ''}`}>
      <div className="splitter-bar" role="separator" tabIndex={0} aria-orientation={vertical ? 'vertical' : 'horizontal'}
           aria-label={label} aria-valuenow={collapsed ? 0 : aria(value)} aria-valuemin={aria(min)} aria-valuemax={aria(max)}
           onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
           onKeyDown={key} onDoubleClick={onReset} />
      {onToggleCollapse && (
        <button type="button" className="splitter-toggle" aria-label={toggleLabel ?? (collapsed ? `Buka ${label}` : `Lipat ${label}`)}
                title={toggleLabel ?? (collapsed ? `Buka ${label}` : `Lipat ${label}`)} onClick={onToggleCollapse}>
          <Open size={12} aria-hidden />
        </button>
      )}
    </div>
  )
}
