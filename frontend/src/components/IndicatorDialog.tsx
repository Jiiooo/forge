// Dialog indikator MT5: daftar per kelompok + cari, daftar instance aktif, form Parameter/Gaya dibangun dari skema.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Modal } from './Modal'
import { GROUP_LABEL, makeInstance, normalizeInputs, specOf, SPECS } from '../indicators/mt5/specs'
import { PineSection } from './PineSection'
import { pineSnapshot, subscribePine } from '../pine/chart'
import { scriptIdOf, scriptsStore } from '../pine/scripts'
import { pineSpec, withPlotStyles } from '../pine/spec'
import { MAX_INSTANCES, type BufferStyle, type IndicatorInstance, type IndicatorSpec, type InputDef, type InputValue } from '../indicators/mt5/types'
import { Bell, Eye, EyeOff, Settings, Trash2, X } from 'lucide-react'
import { Button, IconButton } from './Button'

const GROUPS: IndicatorSpec['group'][] = ['trend', 'oscillator', 'volume', 'billwilliams']
const DRAW_STYLES: { value: BufferStyle; label: string }[] = [
  { value: 'line', label: 'Garis' }, { value: 'histogram', label: 'Histogram' }, { value: 'dots', label: 'Titik' }, { value: 'arrow', label: 'Panah' },
]

function NumberField({ def, value, onCommit }: { def: InputDef; value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState(String(value))
  const [err, setErr] = useState('')
  const change = (t: string) => {
    setText(t)
    const x = Number(t)
    const bad = t.trim() === '' || !Number.isFinite(x) ? 'Isi angka'
      : def.type === 'int' && !Number.isInteger(x) ? 'Harus bilangan bulat'
      : def.min !== undefined && x < def.min ? `Minimal ${def.min}`
      : def.max !== undefined && x > def.max ? `Maksimal ${def.max}` : ''
    setErr(bad)
    if (!bad) onCommit(x)
  }
  return (
    <>
      <input type="number" inputMode="decimal" value={text} step={def.type === 'int' ? 1 : 'any'} min={def.min} max={def.max}
             aria-label={def.label} aria-invalid={!!err} onChange={(e) => change(e.target.value)} />
      {err && <span className="field-err" role="alert">{err}</span>}
    </>
  )
}

export function InputField({ def, value, onChange }: { def: InputDef; value: InputValue; onChange: (v: InputValue) => void }) {
  const off = def.disabled === true   // input Pine yang tidak terbaca pemindai: tampil dengan nilai bawaan, tidak bisa diubah
  if (def.type === 'bool') {
    return <input type="checkbox" aria-label={def.label} checked={value === true} disabled={off} onChange={(e) => onChange(e.target.checked)} />
  }
  if (def.type === 'color') {
    return <input type="color" aria-label={def.label} value={String(value)} disabled={off} onChange={(e) => onChange(e.target.value)} />
  }
  if (def.type === 'string') {
    return <input type="text" aria-label={def.label} value={String(value)} disabled={off} maxLength={200} onChange={(e) => onChange(e.target.value)} />
  }
  if (def.type === 'enum') {
    const opts = (def.options ?? []).filter((o) => !o.hidden || o.value === value)   // mis. volume Real disembunyikan
    return (
      <select aria-label={def.label} value={String(value)} disabled={off} onChange={(e) => onChange(e.target.value)}>
        {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )
  }
  if (off) return <input type="text" aria-label={def.label} value={String(value)} disabled />
  return <NumberField def={def} value={value as number} onCommit={onChange} />
}

function parseLevels(t: string): number[] | null {
  const xs = t.split(',').map((s) => s.trim()).filter(Boolean).map(Number)
  return xs.length <= 8 && xs.every((x) => Number.isFinite(x)) ? xs : null
}

function Editor({ inst, spec, onChange, onBack }: { inst: IndicatorInstance; spec: IndicatorSpec; onChange: (i: IndicatorInstance) => void; onBack: () => void }) {
  const [levelsText, setLevelsText] = useState((inst.style.levels ?? []).join(', '))
  const setInput = (key: string, v: InputValue) => onChange({ ...inst, inputs: normalizeInputs(spec, { ...inst.inputs, [key]: v }) })
  const setBuf = (key: string, patch: Partial<IndicatorInstance['style']['buffers'][string]>) =>
    onChange({ ...inst, style: { ...inst.style, buffers: { ...inst.style.buffers, [key]: { ...inst.style.buffers[key], ...patch } } } })
  return (
    <div className="ind-editor">
      <div className="ind-editor-head">
        <Button variant="secondary" size="sm" onClick={onBack}>← Kembali</Button>
        <b>{spec.label}</b>
      </div>
      <h4>Parameter</h4>
      <div className="ind-form">
        {spec.inputs.map((d) => (
          <label key={d.key} className="ind-field"><span>{d.label}</span>
            <InputField def={d} value={inst.inputs[d.key]} onChange={(v) => setInput(d.key, v)} />
          </label>
        ))}
      </div>
      <h4>Gaya</h4>
      <div className="ind-form">
        {spec.buffers.filter((b) => b.style !== 'none').map((b) => {
          const st = inst.style.buffers[b.key]
          return (
            <div key={b.key} className="ind-style-row">
              <label className="ind-vis"><input type="checkbox" aria-label={`Tampilkan ${b.label}`} checked={st.visible} onChange={(e) => setBuf(b.key, { visible: e.target.checked })} /> {b.label}</label>
              <input type="color" aria-label={`Warna ${b.label}`} value={st.color} onChange={(e) => setBuf(b.key, { color: e.target.value })} />
              <select aria-label={`Tebal ${b.label}`} value={st.width} onChange={(e) => setBuf(b.key, { width: Number(e.target.value) })}>
                {[1, 2, 3, 4, 5].map((w) => <option key={w} value={w}>{w}px</option>)}
              </select>
              <select aria-label={`Gaya ${b.label}`} value={st.style} onChange={(e) => setBuf(b.key, { style: e.target.value as BufferStyle })}>
                {DRAW_STYLES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
          )
        })}
        {spec.levels && (
          <label className="ind-field"><span>Level (pisah koma)</span>
            <input value={levelsText} aria-label="Level" onChange={(e) => {
              setLevelsText(e.target.value)
              const ls = parseLevels(e.target.value)
              if (ls) onChange({ ...inst, style: { ...inst.style, levels: ls } })
            }} />
          </label>
        )}
      </div>
    </div>
  )
}

export const summary = (inst: IndicatorInstance, spec: IndicatorSpec): string =>
  spec.inputs.map((d) => {
    const v = inst.inputs[d.key]
    return d.type === 'enum' ? (d.options?.find((o) => o.value === v)?.label ?? String(v)).split(' ')[0] : String(v)
  }).join(', ')

const MODE_LABEL = { full: 'penuh', tail: 'bar baru', tick: 'tick' } as const
/** waktu hitung Pine terakhir per instance, mis. "dihitung 43 ms, 1000 bar (bar baru)" */
export const formatPineStat = (st: { ms: number; bars: number; mode: keyof typeof MODE_LABEL } | undefined): string =>
  st ? `dihitung ${Math.round(st.ms)} ms, ${st.bars} bar (${MODE_LABEL[st.mode]})` : ''
const pineStat = (id: string): string => formatPineStat(pineSnapshot(id)?.stat)

export function IndicatorDialog({ value, onChange, onClose, note, onNoteSeen, onCreateAlert }: {
  value: IndicatorInstance[]; onChange: (v: IndicatorInstance[]) => void; onClose: () => void
  note?: 'macd'; onNoteSeen?: () => void
  /** tombol "Buat alert" per instance MT5 (T8B-1); Pine tidak punya alert (R1) */
  onCreateAlert?: (inst: IndicatorInstance) => void
}) {
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [msg, setMsg] = useState('')
  const [pineTab, setPineTab] = useState(false)
  const scriptsVersion = useSyncExternalStore(scriptsStore.subscribe, scriptsStore.getVersion)
  const [, setTick] = useState(0)
  useEffect(() => subscribePine(() => setTick((n) => n + 1)), [])
  useEffect(() => { void scriptsStore.load(true) }, [])   // segarkan tiap dialog dibuka: skrip dari perangkat lain
  const [showNote, setShowNote] = useState(note === 'macd')   // catatan sekali tampil: penanda di prefs dihapus saat dialog dibuka
  useEffect(() => { if (note) onNoteSeen?.() }, [])   // eslint-disable-line react-hooks/exhaustive-deps

  const add = (spec: IndicatorSpec) => {
    if (value.length >= MAX_INSTANCES) { setMsg(`Maksimal ${MAX_INSTANCES} indikator per chart. Hapus salah satu dulu.`); return }
    const inst = makeInstance(spec.type)
    if (!inst) return
    setMsg('')
    onChange([...value, inst])
    setEditing(inst.id)
  }
  const patch = (inst: IndicatorInstance) => onChange(value.map((v) => (v.id === inst.id ? inst : v)))
  const q = query.trim().toLowerCase()
  /** spec instance: MT5 dari daftar; Pine dari skrip tersimpan (null = skrip belum termuat / sudah terhapus) */
  const specFor = (inst: IndicatorInstance): IndicatorSpec | undefined => {
    const sid = scriptIdOf(inst.type)
    if (sid === null) return specOf(inst.type)
    const sc = scriptsStore.get(sid)
    return sc ? pineSpec(sc, pineSnapshot(inst.id)?.result?.plots) : undefined
  }
  const pineMissing = (): string =>
    scriptsStore.isLoaded() ? 'Pine: skrip tidak ditemukan' : 'Pine: memuat skrip…'
  const cur0 = editing ? value.find((v) => v.id === editing) : undefined
  const curSpec = cur0 ? specFor(cur0) : undefined
  const cur = cur0 && curSpec && scriptIdOf(cur0.type) !== null ? withPlotStyles({ ...cur0, inputs: normalizeInputs(curSpec, cur0.inputs) }, curSpec) : cur0
  void scriptsVersion

  return (
    <Modal title="Indikator" onClose={onClose} resizable>
      {cur && curSpec ? (
        <Editor inst={cur} spec={curSpec} onChange={patch} onBack={() => setEditing(null)} />
      ) : (
        <>
          {showNote && (
            <p className="ind-note" role="status">
              MACD kini mengikuti MT5: histogram (MACD) + garis Signal (SMA), bukan DIF/DEA/histogram gaya lama.
              <IconButton size="sm" aria-label="Tutup catatan" icon={<X size={14} aria-hidden />} onClick={() => setShowNote(false)} />
            </p>
          )}
          <h4>Aktif ({value.length}/{MAX_INSTANCES})</h4>
          {value.length === 0 && <p className="muted small">Belum ada indikator.</p>}
          {value.map((inst) => {
            const spec = specFor(inst)
            const name = spec ? spec.label : scriptIdOf(inst.type) !== null ? pineMissing() : inst.type
            return (
              <div key={inst.id} className="ind-row">
                <span className={`ind-name${inst.visible ? '' : ' off'}`}>
                  <b>{name}</b>{spec && <span className="muted"> ({summary(inst, spec)})</span>}
                  {pineStat(inst.id) && <span className="muted small pine-stat"> · {pineStat(inst.id)}</span>}
                </span>
                <span className="ind-actions">
                  <IconButton size="sm" onClick={() => patch({ ...inst, visible: !inst.visible })} aria-label={`${inst.visible ? 'Sembunyikan' : 'Tampilkan'} ${name}`} icon={inst.visible ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />} />
                  {onCreateAlert && spec && scriptIdOf(inst.type) === null && (
                    <Button variant="secondary" size="sm" className="ind-alert" onClick={() => onCreateAlert(inst)} aria-label={`Buat alert ${name}`}><Bell size={14} aria-hidden /> Buat alert</Button>
                  )}
                  {scriptIdOf(inst.type) !== null && <span className="muted small" title="Alert tidak tersedia untuk Pine">Alert tidak tersedia untuk Pine</span>}
                  {spec && <IconButton size="sm" onClick={() => setEditing(inst.id)} aria-label={`Ubah ${name}`} icon={<Settings size={14} aria-hidden />} />}
                  <IconButton size="sm" onClick={() => { setMsg(''); onChange(value.filter((v) => v.id !== inst.id)) }} aria-label={`Hapus ${name}`} icon={<Trash2 size={14} aria-hidden />} />
                </span>
              </div>
            )
          })}
          {msg && <p className="field-err" role="alert">{msg}</p>}
          <div className="ind-tabs" role="tablist">
            <button role="tab" aria-selected={!pineTab} className={pineTab ? '' : 'on'} onClick={() => setPineTab(false)}>MT5</button>
            <button role="tab" aria-selected={pineTab} className={pineTab ? 'on' : ''} onClick={() => setPineTab(true)}>Pine</button>
          </div>
          {pineTab && <PineSection scripts={scriptsStore.list()} loaded={scriptsStore.isLoaded()} value={value} onChange={onChange} onEdit={setEditing} onMsg={setMsg} />}
          {!pineTab && <>
          <h4>Tambah</h4>
          <input className="ind-search" placeholder="Cari indikator…" aria-label="Cari indikator" value={query} onChange={(e) => setQuery(e.target.value)} />
          {GROUPS.map((g) => {
            const list = SPECS.filter((s) => s.group === g && (!q || s.label.toLowerCase().includes(q)))
            if (!list.length) return null
            return (
              <div key={g} className="ind-group">
                <div className="ind-group-title">{GROUP_LABEL[g]}</div>
                {list.map((s) => (
                  <button key={s.type} className="ind-add" onClick={() => add(s)}>
                    {s.label}<span className="muted small"> {s.pane === 'main' ? 'di chart' : 'panel bawah'}</span>
                  </button>
                ))}
              </div>
            )
          })}
          </>}
        </>
      )}
    </Modal>
  )
}
