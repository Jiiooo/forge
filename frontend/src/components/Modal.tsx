import { useContext, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { DialogSizeContext, clamp } from '../layout/usePanelSize'
import { LAYOUT_LIMITS } from '../store'
import { X } from 'lucide-react'
import { IconButton } from './Button'
import { createPortal } from 'react-dom'

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

/** Dialog bersama: overlay token, panel permukaan, header + tombol X, fokus terperangkap, Esc/klik luar menutup. */
export function Modal({ title, onClose, children, footer, resizable }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; resizable?: boolean }) {
  const box = useRef<HTMLDivElement>(null)
  const ctx = useContext(DialogSizeContext)
  const canResize = !!resizable && !!ctx
  const [drag, setDrag] = useState<{ w: number; h: number } | null>(null)
  const dragRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null)
  const lim = LAYOUT_LIMITS.dialog
  const fit = (w: number, h: number) => ({
    w: clamp(w, lim.w.min, window.innerWidth * 0.95),
    h: clamp(h, lim.h.min, window.innerHeight * 0.9),
  })
  const size = canResize ? fit((drag ?? ctx!.size ?? { w: lim.w.def, h: lim.h.def }).w, (drag ?? ctx!.size ?? { w: lim.w.def, h: lim.h.def }).h) : null
  const grabDown = (e: PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragRef.current = { x: e.clientX, y: e.clientY, w: size!.w, h: size!.h }
    document.body.classList.add('resizing', 'resizing-both')
  }
  const grabMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current
    if (!d) return
    // dialog berpusat: sudut bergerak 1/2 selisih sisi, jadi selisih pointer digandakan agar sudut mengikuti kursor
    setDrag(fit(d.w + (e.clientX - d.x) * 2, d.h + (e.clientY - d.y) * 2))
  }
  const grabUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return
    dragRef.current = null
    e.currentTarget.releasePointerCapture?.(e.pointerId)
    document.body.classList.remove('resizing', 'resizing-both')
    if (drag) ctx!.set(drag)
    setDrag(null)
  }
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { closeRef.current(); return }
      if (e.key !== 'Tab' || !box.current) return
      const els = Array.from(box.current.querySelectorAll<HTMLElement>(FOCUSABLE))
      if (!els.length) return
      const first = els[0], last = els[els.length - 1], cur = document.activeElement
      if (!box.current.contains(cur)) { e.preventDefault(); first.focus() }
      else if (e.shiftKey && cur === first) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && cur === last) { e.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null
    if (box.current && !box.current.contains(document.activeElement)) {
      (box.current.querySelector('.modal-body')?.querySelector<HTMLElement>(FOCUSABLE) ?? box.current).focus()
    }
    return () => { if (prev && document.contains(prev)) prev.focus() }
  }, [])
  // Portal ke body: induk ber-transform (mis. .float-props) membuat position:fixed relatif ke induk itu, dialog jadi terpotong.
  return createPortal(
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${canResize ? ' resizable' : ''}`} role="dialog" aria-label={title} ref={box} tabIndex={-1}
           style={size ? { width: size.w, height: size.h } : undefined}>
        <div className="modal-head">
          <b>{title}</b>
          <IconButton size="sm" aria-label="Tutup dialog" icon={<X size={16} aria-hidden />} onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
        {canResize && <div className="modal-grip" aria-hidden onPointerDown={grabDown} onPointerMove={grabMove} onPointerUp={grabUp} onPointerCancel={grabUp} />}
      </div>
    </div>,
    document.body,
  )
}
