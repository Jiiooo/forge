// Bagian "Pine" di dialog indikator: skrip tersimpan, skrip baru/ubah (nama + source + Periksa), pasang, hapus.
// Server hanya menyimpan source; validasi di sini untuk UX (keamanan ada di sandbox).
import { useState } from 'react'
import type { CustomIndicator } from '../api'
import { defaultInputs, newInstanceId } from '../indicators/mt5/specs'
import { MAX_INSTANCES, type IndicatorInstance } from '../indicators/mt5/types'
import { newScriptId, PINE_ENGINE_VERSION, scriptIdOf, scriptsStore } from '../pine/scripts'
import { pineSpec } from '../pine/spec'
import { validatePine, type PineIssue } from '../pine/validate'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { Button, IconButton } from './Button'

const MAX_NAME = 60
const MAX_SOURCE = 64 * 1024

interface Draft { id: string; name: string; source: string }

export function PineSection({ scripts, loaded, value, onChange, onEdit, onMsg }: {
  scripts: CustomIndicator[]; loaded: boolean
  value: IndicatorInstance[]; onChange: (v: IndicatorInstance[]) => void
  onEdit: (instanceId: string) => void; onMsg: (m: string) => void
}) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [issues, setIssues] = useState<PineIssue[] | null>(null)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const [confirmDel, setConfirmDel] = useState<string | null>(null)

  const countUsing = (id: string) => value.filter((v) => scriptIdOf(v.type) === id).length
  const check = (d: Draft): PineIssue[] => {
    const found = validatePine(d.source)
    if (new TextEncoder().encode(d.source).length > MAX_SOURCE) found.push({ line: 1, message: 'Source melebihi 64 KB' })
    setIssues(found)
    return found
  }
  const save = async () => {
    if (!draft) return
    setErr('')
    if (!draft.name.trim()) { setErr('Isi nama skrip'); return }
    if (check(draft).length) return
    setSaving(true)
    try {
      await scriptsStore.save(draft.id, draft.name.trim().slice(0, MAX_NAME), draft.source)
      setDraft(null); setIssues(null)
    } catch (e) {
      setErr((e as Error).message)
    } finally { setSaving(false) }
  }
  const install = (s: CustomIndicator) => {
    if (value.length >= MAX_INSTANCES) { onMsg(`Maksimal ${MAX_INSTANCES} indikator per chart. Hapus salah satu dulu.`); return }
    const spec = pineSpec(s)
    const inst: IndicatorInstance = { id: newInstanceId(), type: spec.type, inputs: defaultInputs(spec), style: { buffers: {} }, visible: true }
    onMsg('')
    onChange([...value, inst])
    onEdit(inst.id)
  }
  const remove = async (s: CustomIndicator) => {
    setErr('')
    try {
      await scriptsStore.remove(s.id)
      onChange(value.filter((v) => scriptIdOf(v.type) !== s.id))   // instance yang memakai skrip ikut dihapus
      setConfirmDel(null)
    } catch (e) { setErr((e as Error).message) }
  }

  if (draft) {
    return (
      <div className="pine-draft">
        <div className="ind-editor-head">
          <Button variant="secondary" size="sm" onClick={() => { setDraft(null); setIssues(null); setErr('') }}>← Batal</Button>
          <b>{scripts.some((s) => s.id === draft.id) ? 'Ubah skrip' : 'Skrip baru'}</b>
        </div>
        <label className="ind-field"><span>Nama</span>
          <input aria-label="Nama skrip" value={draft.name} maxLength={MAX_NAME} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </label>
        <textarea className="pine-source" aria-label="Source Pine" spellCheck={false} rows={14} placeholder={'//@version=5\nindicator("Contoh", overlay=true)\nplot(ta.sma(close, 20))'}
                  value={draft.source} onChange={(e) => { setDraft({ ...draft, source: e.target.value }); setIssues(null) }} />
        <div className="pine-actions">
          <Button variant="secondary" size="sm" onClick={() => check(draft)}>Periksa</Button>
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
        </div>
        {issues && issues.length === 0 && <p className="muted small" role="status">Tidak ada masalah yang terdeteksi.</p>}
        {issues && issues.length > 0 && (
          <ul className="pine-issues" role="alert">
            {issues.map((x, i) => <li key={i}>Baris {x.line}: {x.message}</li>)}
          </ul>
        )}
        {err && <p className="field-err" role="alert">{err}</p>}
      </div>
    )
  }

  return (
    <div className="pine-list">
      <h4>Skrip Pine tersimpan</h4>
      {!loaded && <p className="muted small">Memuat skrip…</p>}
      {loaded && scripts.length === 0 && <p className="muted small">Belum ada skrip. Tempel skrip Pine v5/v6 (indicator saja).</p>}
      {scripts.map((s) => (
        <div key={s.id} className="ind-row">
          <span className="ind-name"><b>{s.name}</b><span className="muted small"> v{s.version}</span></span>
          <span className="ind-actions">
            <IconButton size="sm" onClick={() => install(s)} aria-label={`Pasang ${s.name}`} icon={<Plus size={14} aria-hidden />} />
            <IconButton size="sm" onClick={() => { setErr(''); setIssues(null); setDraft({ id: s.id, name: s.name, source: s.source }) }} aria-label={`Ubah skrip ${s.name}`} icon={<Pencil size={14} aria-hidden />} />
            {confirmDel === s.id ? (
              <>
                <span className="small">{countUsing(s.id) > 0 ? `Dipakai ${countUsing(s.id)} indikator, ikut dihapus.` : 'Hapus skrip?'}</span>
                <Button variant="danger" size="sm" onClick={() => void remove(s)} aria-label={`Ya, hapus ${s.name}`}>Ya</Button>
                <Button variant="secondary" size="sm" onClick={() => setConfirmDel(null)} aria-label="Batal hapus">Batal</Button>
              </>
            ) : (
              <IconButton size="sm" onClick={() => setConfirmDel(s.id)} aria-label={`Hapus skrip ${s.name}`} icon={<Trash2 size={14} aria-hidden />} />
            )}
          </span>
        </div>
      ))}
      <button className="ind-add" onClick={() => { setErr(''); setIssues(null); setDraft({ id: newScriptId(), name: '', source: '' }) }}>＋ Skrip baru</button>
      {err && <p className="field-err" role="alert">{err}</p>}
      <p className="muted small">Mesin Pine: PineTS {PINE_ENGINE_VERSION} (AGPL-3.0). Hanya <code>indicator()</code>; skrip dijalankan di sandbox terisolasi di browser ini.</p>
    </div>
  )
}
