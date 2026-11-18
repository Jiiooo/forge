// Tombol kamera di topbar: Unduh PNG · Salin gambar · Buka di tab baru · Bagikan (bila didukung).
import { useEffect, useRef, useState } from 'react'
import { Camera, Download, Copy, ExternalLink, Share2, Paperclip } from 'lucide-react'
import { isDesktopApp } from '../desktop'
import { IconButton } from '../components/Button'
import { copyBlob, downloadBlob, openBlobTab, renderSnapshot, shareBlob, snapshotFileName, type SnapshotInfo } from './snapshot'

export type { SnapshotInfo }

export function SnapshotMenu({ info, onAttach }: { info: () => SnapshotInfo | null; onAttach?: (blob: Blob) => void }) {
  const [open, setOpen] = useState(false)
  const [toast, setToast] = useState<{ text: string; retry?: () => void } | null>(null)
  const [pos, setPos] = useState({ top: 46, right: 8 })
  const wrap = useRef<HTMLDivElement>(null)
  const btn = useRef<HTMLButtonElement>(null)
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function' && typeof navigator.canShare === 'function'
  useEffect(() => {
    if (!open) return
    const b = btn.current?.getBoundingClientRect()
    if (b) setPos({ top: b.bottom + 4, right: Math.max(8, window.innerWidth - b.right) })
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); btn.current?.focus() } }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    wrap.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus()
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])
  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(null), 6000)
    return () => window.clearTimeout(t)
  }, [toast])

  const run = async (kind: 'download' | 'copy' | 'tab' | 'share' | 'attach') => {
    setOpen(false)
    const i = info()
    if (!i) { setToast({ text: 'Chart belum siap untuk snapshot' }); return }
    const name = snapshotFileName(i.symbol, i.tf, new Date(), i.timezone)
    const win = kind === 'tab' ? window.open('', '_blank') : null   // sinkron saat klik
    try {
      if (kind === 'copy') {
        const p = renderSnapshot(i)
        try { await copyBlob(p) } catch {
          const blob = await p.catch(() => null)
          setToast({ text: 'Browser tidak mengizinkan salin gambar', retry: blob ? () => downloadBlob(blob, name) : undefined })
        }
        return
      }
      const blob = await renderSnapshot(i)
      if (kind === 'download') downloadBlob(blob, name)
      else if (kind === 'attach') onAttach?.(blob)
      else if (kind === 'tab') { if (!openBlobTab(win, blob)) setToast({ text: 'Popup diblokir browser', retry: () => downloadBlob(blob, name) }) }
      else if (!(await shareBlob(blob, name))) setToast({ text: 'Bagikan tidak didukung di perangkat ini', retry: () => downloadBlob(blob, name) })
    } catch (e) {
      win?.close()
      if ((e as Error).name !== 'AbortError') setToast({ text: (e as Error).message })
    }
  }

  return (
    <div className="menu-wrap" ref={wrap}>
      <IconButton ref={btn} aria-label="Snapshot chart" aria-haspopup="menu" aria-expanded={open} title="Snapshot chart (gambar PNG)"
                  icon={<Camera size={16} aria-hidden />} className={open ? 'on' : ''} onClick={() => setOpen(!open)} />
      {open && (
        <div className="menu snap-menu" role="menu" aria-label="Snapshot" style={pos}>
          <button role="menuitem" className="menu-item" onClick={() => void run('download')}><Download size={14} aria-hidden /><span className="grow">Unduh PNG</span></button>
          <button role="menuitem" className="menu-item" onClick={() => void run('copy')}><Copy size={14} aria-hidden /><span className="grow">Salin gambar</span></button>
          {!isDesktopApp() && <button role="menuitem" className="menu-item" onClick={() => void run('tab')}><ExternalLink size={14} aria-hidden /><span className="grow">Buka di tab baru</span></button>}
          {onAttach && <button role="menuitem" className="menu-item" onClick={() => void run('attach')}><Paperclip size={14} aria-hidden /><span className="grow">Lampirkan ke trade…</span></button>}
          {canShare && <button role="menuitem" className="menu-item" onClick={() => void run('share')}><Share2 size={14} aria-hidden /><span className="grow">Bagikan…</span></button>}
        </div>
      )}
      {toast && (
        <div className="snap-toast" role="status">
          <span>{toast.text}</span>
          {toast.retry && <button className="btn btn--secondary btn--sm" onClick={() => { toast.retry?.(); setToast(null) }}>Unduh</button>}
        </div>
      )}
    </div>
  )
}
