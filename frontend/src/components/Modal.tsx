import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from './Button'

const FOCUSABLE = 'button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])'

/** Dialog bersama: overlay token, panel permukaan, header + tombol X, fokus terperangkap, Esc/klik luar menutup. */
export function Modal({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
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
  return (
    <div className="modal-wrap" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title} ref={box} tabIndex={-1}>
        <div className="modal-head">
          <b>{title}</b>
          <IconButton size="sm" aria-label="Tutup dialog" icon={<X size={16} aria-hidden />} onClick={onClose} />
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  )
}
