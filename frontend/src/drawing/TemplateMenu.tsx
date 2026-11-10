import { useState } from 'react'
import { ApiError } from '../api'
import type { Drawing } from './store'
import { applyTemplate, forTool, fromDrawing, removeTemplate, saveTemplate, useTemplates, type DrawingTemplate } from './templates'
import { Button } from '../components/Button'
import { Star, X } from 'lucide-react'
import { IconButton } from '../components/Button'

/** Menu "Template ▾" untuk gambar terpilih: terapkan, simpan sebagai template, jadikan bawaan, hapus. */
export function TemplateMenu({ d, onApply }: { d: Drawing; onApply: (style: Drawing['style']) => void }) {
  const all = useTemplates()
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [asDefault, setAsDefault] = useState(false)
  const [err, setErr] = useState('')
  const list = forTool(all, d.tool)
  const run = async (fn: () => Promise<void>) => {
    setErr('')
    try { await fn() } catch (e) { setErr(e instanceof ApiError || e instanceof Error ? e.message : 'Gagal') }
  }
  const save = () => run(async () => {
    const n = name.trim()
    if (!n) { setErr('Nama template wajib diisi'); return }
    await saveTemplate({ tool: d.tool, name: n, style: fromDrawing(d), is_default: asDefault })
    setName('')
  })
  const toggleDefault = (t: DrawingTemplate) => run(() => saveTemplate({ ...t, is_default: !t.is_default, version: t.version }))
  const del = (t: DrawingTemplate) => {
    if (window.confirm(`Hapus template "${t.name}"?`)) void run(() => removeTemplate(t.id))
  }
  return (
    <span className="tpl">
      <button aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Template ▾</button>
      {open && (
        <div className="tpl-menu" role="menu" aria-label="Template gambar">
          {list.length === 0 && <p className="muted small">Belum ada template untuk alat ini</p>}
          {list.map((t) => (
            <div key={t.id} className="tpl-row" role="none">
              <button role="menuitem" className="tpl-apply" onClick={() => { onApply(applyTemplate(d.style, t) as Drawing['style']); setOpen(false) }}>
                {t.name}{t.is_default ? ' ★' : ''}
              </button>
              <IconButton size="sm" aria-label={t.is_default ? `Lepas bawaan ${t.name}` : `Jadikan bawaan ${t.name}`}
                      title="Jadikan bawaan" className={t.is_default ? 'on' : ''} onClick={() => toggleDefault(t)} icon={<Star size={14} aria-hidden />} />
              <IconButton size="sm" aria-label={`Hapus template ${t.name}`} className="danger" onClick={() => del(t)} icon={<X size={14} aria-hidden />} />
            </div>
          ))}
          <div className="tpl-save">
            <input aria-label="Nama template" placeholder="Nama template" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
            <label className="op-check"><input type="checkbox" checked={asDefault} onChange={(e) => setAsDefault(e.target.checked)} /> Jadikan bawaan</label>
            <Button variant="primary" size="sm" onClick={save}>Simpan sebagai template…</Button>
          </div>
          {err && <p className="error small">{err}</p>}
        </div>
      )}
    </span>
  )
}
