// Editor satu kondisi bot (T8C-1). Pemilih indikator/input dipakai bersama dengan form alert (Mt5Picker).
import { useMemo } from 'react'
import { ABSOLUTE_LEVEL, ABSOLUTE_MSG, colorBuffers, otherOptions, valueBuffers } from '../alerts/Mt5AlertForm'
import { Mt5Picker } from '../alerts/Mt5Picker'
import { colorName } from '../alerts/alertLines'
import { defaultInputs, normalizeInputs, specOf } from '../indicators/mt5/specs'
import type { InputValue } from '../indicators/mt5/types'
import { type CondDraft, isBufferOp, isColorOp, isValueOp, needsDir, RULE_OP_LABEL, RULE_OPS, type RuleOp } from './botRules'
import { Button } from '../components/Button'

export function ConditionEditor({ draft, label, onChange, onRemove }: {
  draft: CondDraft; label: string; onChange: (d: CondDraft) => void; onRemove: () => void
}) {
  const spec = specOf(draft.type)!
  const inputs = useMemo(() => normalizeInputs(spec, draft.inputs), [spec, draft.inputs])
  const others = useMemo(() => otherOptions(draft.type, inputs, draft.buffer, draft.ext), [draft.type, inputs, draft.buffer, draft.ext])
  const absolute = ABSOLUTE_LEVEL.includes(draft.type)
  const cbufs = colorBuffers(spec)
  const avail = (op: RuleOp) => isValueOp(op) ? !absolute : isBufferOp(op) ? others.length > 0 : isColorOp(op) ? cbufs.length > 0 : true
  const effOp: RuleOp = avail(draft.op) ? draft.op : (RULE_OPS.find(avail) ?? 'direction_change')
  const pool = isColorOp(effOp) ? cbufs : valueBuffers(spec)
  const effBuffer = pool.some((b) => b.key === draft.buffer) ? draft.buffer : pool[0].key
  const effOther = others.some((o) => o.value === draft.otherKey) ? draft.otherKey : (others[0]?.value ?? '')
  const colorDef = cbufs.find((b) => b.key === effBuffer)
  const nColors = colorDef?.palette?.length ?? 2
  // draft selalu dikirim ke atas dalam bentuk efektif, agar yang tampil = yang dikirim
  const set = (p: Partial<CondDraft>) => onChange({ ...draft, op: effOp, buffer: effBuffer, otherKey: effOther, ...p })

  const pickType = (t: string) => {
    const s = specOf(t)
    if (!s) return
    onChange({ ...draft, type: t, inputs: defaultInputs(s), buffer: valueBuffers(s)[0].key, value: String(s.levels?.[0] ?? ''), otherKey: '', color: 0, ext: [] })
  }
  const pickInput = (key: string, v: InputValue) => set({ inputs: normalizeInputs(spec, { ...draft.inputs, [key]: v }) })

  return (
    <div className="cond-editor" role="group" aria-label={label}>
      <div className="cond-head"><b>{label}</b>
        <Button variant="secondary" size="sm" type="button" aria-label={`Hapus ${label}`} onClick={onRemove}>Hapus</Button>
      </div>
      <Mt5Picker type={draft.type} spec={spec} inputs={draft.inputs} ariaLabel={`Indikator ${label}`} onType={pickType} onInput={pickInput} />
      <label>Kondisi
        <select value={effOp} aria-label={`Jenis ${label}`} onChange={(e) => set({ op: e.target.value as RuleOp })}>
          {RULE_OPS.map((o) => <option key={o} value={o} disabled={!avail(o)}>{RULE_OP_LABEL[o]}</option>)}
        </select>
      </label>
      {absolute && <span className="muted small" role="note">Nilai tetap nonaktif: {ABSOLUTE_MSG}.</span>}
      {pool.length > 1 && (
        <label>Buffer
          <select value={effBuffer} aria-label={`Buffer ${label}`} onChange={(e) => set({ buffer: e.target.value })}>
            {pool.map((b) => <option key={b.key} value={b.key}>{b.label}</option>)}
          </select>
        </label>
      )}
      {isValueOp(effOp) && (
        <label>Nilai
          <input value={draft.value} inputMode="decimal" aria-label={`Nilai ${label}`} onChange={(e) => set({ value: e.target.value })} />
        </label>
      )}
      {isBufferOp(effOp) && (
        <label>Garis pembanding
          <select value={effOther} aria-label={`Pembanding ${label}`} onChange={(e) => set({ otherKey: e.target.value })}>
            {others.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
      )}
      {isColorOp(effOp) && (
        <fieldset className="mt5-colors"><legend>Warna</legend>
          {Array.from({ length: nColors }, (_, i) => (
            <label key={i} className="mt5-color">
              <input type="radio" name={`color-${label}`} aria-label={`${colorName(i)} ${label}`} checked={draft.color === i} onChange={() => set({ color: i })} />
              <span className="swatch" style={{ background: colorDef?.palette?.[i] ?? 'var(--muted)' }} />{colorName(i)}
            </label>
          ))}
        </fieldset>
      )}
      {needsDir(effOp) && (
        <label>Arah
          <select value={draft.dir} aria-label={`Arah ${label}`} onChange={(e) => set({ dir: e.target.value as 'up' | 'down' })}>
            <option value="up">Naik / ke atas</option><option value="down">Turun / ke bawah</option>
          </select>
        </label>
      )}
    </div>
  )
}
