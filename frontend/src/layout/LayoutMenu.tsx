// Menu layout di topbar (Tahap 10, T13C-2): pilih, simpan, simpan sebagai, ganti nama, default, autosave, hapus.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Star } from 'lucide-react'
import { type LayoutMeta } from '../api'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'
import { ConfirmDialog } from '../trading/ConfirmDialog'

export const MAX_LAYOUTS = 50
export const MAX_NAME = 60
const SHOW_CHARS = 24
export const shortName = (n: string) => (n.length > SHOW_CHARS ? `${n.slice(0, SHOW_CHARS)}…` : n)

export interface LayoutMenuProps {
  layouts: LayoutMeta[]
  activeId: string | null
  activeName: string
  defaultId?: string
  autosave: boolean
  dirty: boolean
  onSwitch: (id: string) => Promise<void>
  onSave: () => Promise<void>
  onSaveAs: (name: string) => Promise<void>
  onRename: (name: string) => Promise<void>
  onSetDefault: () => void
  onAutosave: (on: boolean) => void
  onDelete: (id: string, fallbackId?: string) => Promise<void>
}

type Dlg = null | { kind: 'saveas' | 'rename' | 'delete' } | { kind: 'switch'; id: string }

function NameDialog({ title, initial, onSubmit, onClose }: { title: string; initial: string; onSubmit: (n: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState(initial)
  const [err, setErr] = useState('')
  const [busy, setBusy] = useState(false)
  const trimmed = name.trim()
  const submit = async () => {
    if (!trimmed || trimmed.length > MAX_NAME) return
    setBusy(true); setErr('')
    try { await onSubmit(trimmed); onClose() } catch (e) { setErr(e instanceof Error ? e.message : 'Gagal'); setBusy(false) }
  }
  return (
    <Modal title={title} onClose={busy ? () => {} : onClose}>
      <form onSubmit={(e) => { e.preventDefault(); void submit() }}>
        <input autoFocus aria-label="Nama layout" value={name} maxLength={MAX_NAME} onChange={(e) => setName(e.target.value)} style={{ width: '100%' }} />
        {err && <p className="error" role="alert">{err}</p>}
        <div className="confirm-actions">
          <Button variant="secondary" size="sm" onClick={onClose} disabled={busy}>Batal</Button>
          <Button variant="primary" size="sm" type="submit" disabled={busy || !trimmed}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
      </form>
    </Modal>
  )
}

export function LayoutMenu(p: LayoutMenuProps) {
  const [open, setOpen] = useState(false)
  const [dlg, setDlg] = useState<Dlg>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const wrap = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState({ top: 46, left: 8 })
  useLayoutEffect(() => {
    const b = wrap.current?.getBoundingClientRect()
    if (open && b) setPos({ top: b.bottom + 4, left: Math.max(48, b.left) })
  }, [open])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    window.addEventListener('mousedown', onDown); window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [open])

  const atLimit = p.layouts.length >= MAX_LAYOUTS
  const onlyOne = p.layouts.length <= 1
  const run = (fn: () => void) => () => { setOpen(false); fn() }
  const pick = (id: string) => {
    setOpen(false)
    if (id === p.activeId) return
    if (p.dirty && !p.autosave) setDlg({ kind: 'switch', id }); else void p.onSwitch(id)
  }
  const fallback = p.layouts.find((l) => l.id !== p.activeId && l.id === p.defaultId)?.id ?? p.layouts.find((l) => l.id !== p.activeId)?.id
  const doDelete = async () => {
    setBusy(true); setErr('')
    try { await p.onDelete(p.activeId!, fallback); setDlg(null) } catch (e) { setErr(e instanceof Error ? e.message : 'Gagal menghapus') }
    setBusy(false)
  }
  return (
    <div className="menu-wrap layout-menu" ref={wrap}>
      <button className="btn btn--ghost btn--sm" aria-haspopup="menu" aria-expanded={open} title={p.activeName || 'Layout'} onClick={() => setOpen(!open)}>
        <span className="layout-name">{shortName(p.activeName || 'Layout')}</span>
        {p.dirty && !p.autosave && <span className="layout-dirty" role="img" aria-label="Belum disimpan" title="Perubahan belum disimpan" />}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div className="menu layout-panel" role="menu" aria-label="Menu layout" style={pos}>
          <div className="menu-title">Layout</div>
          <div className="layout-list">
            {p.layouts.map((l) => (
              <button key={l.id} role="menuitemradio" aria-checked={l.id === p.activeId} className="menu-item" title={l.name} onClick={() => pick(l.id)}>
                <span className="grow">{shortName(l.name)}</span>
                {l.id === p.defaultId && <Star size={12} aria-label="Default" />}
                {l.id === p.activeId && <Check size={14} aria-hidden />}
              </button>
            ))}
          </div>
          <div className="menu-sep" role="separator" />
          <button role="menuitem" className="menu-item" onClick={run(() => { void p.onSave() })}><span className="grow">Simpan</span><span className="muted">Ctrl+S</span></button>
          <button role="menuitem" className="menu-item" disabled={atLimit} title={atLimit ? `Batas ${MAX_LAYOUTS} layout tercapai` : undefined} onClick={run(() => setDlg({ kind: 'saveas' }))}>Simpan sebagai…</button>
          <button role="menuitem" className="menu-item" onClick={run(() => setDlg({ kind: 'rename' }))}>Ganti nama…</button>
          <button role="menuitem" className="menu-item" disabled={p.defaultId === p.activeId} onClick={run(p.onSetDefault)}>Jadikan default</button>
          <button role="menuitemcheckbox" aria-checked={p.autosave} className="menu-item" onClick={() => p.onAutosave(!p.autosave)}>
            <span className="grow">Autosave</span>{p.autosave && <Check size={14} aria-hidden />}
          </button>
          <button role="menuitem" className="menu-item" disabled={onlyOne} title={onlyOne ? 'Layout terakhir tidak bisa dihapus' : undefined} onClick={run(() => setDlg({ kind: 'delete' }))}>Hapus…</button>
        </div>
      )}
      {dlg?.kind === 'saveas' && <NameDialog title="Simpan sebagai layout baru" initial="" onSubmit={p.onSaveAs} onClose={() => setDlg(null)} />}
      {dlg?.kind === 'rename' && <NameDialog title="Ganti nama layout" initial={p.activeName} onSubmit={p.onRename} onClose={() => setDlg(null)} />}
      {dlg?.kind === 'switch' && (
        <ConfirmDialog title="Perubahan belum disimpan" rows={[{ label: 'Layout', value: p.activeName }]} confirmLabel="Buang & ganti" tone="neutral" busy={false}
                       onConfirm={() => { const id = dlg.id; setDlg(null); void p.onSwitch(id) }} onClose={() => setDlg(null)}>
          <p className="muted">Perubahan di layout ini akan hilang bila diganti tanpa menyimpan.</p>
        </ConfirmDialog>
      )}
      {dlg?.kind === 'delete' && (
        <ConfirmDialog title="Hapus layout?" rows={[{ label: 'Layout', value: p.activeName }]} confirmLabel="Hapus" tone="sell" busy={busy} error={err}
                       onConfirm={() => { void doDelete() }} onClose={() => { setDlg(null); setErr('') }}>
          <p className="muted">Layout dihapus permanen; tampilan pindah ke layout lain.</p>
        </ConfirmDialog>
      )}
    </div>
  )
}

/** Banner konflik versi (bukan modal). */
export function LayoutConflictBanner({ onReload, onOverwrite }: { onReload: () => void; onOverwrite: () => void }) {
  return (
    <div className="banner layout-banner" role="alert">
      <span>Layout diubah di perangkat lain.</span>
      <Button variant="secondary" size="sm" onClick={onReload}>Muat ulang</Button>
      <Button variant="danger" size="sm" onClick={onOverwrite}>Timpa</Button>
    </div>
  )
}
