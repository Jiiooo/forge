import { TF_GROUPS, isCustomTf, tfLabel, tfMs, type Tf } from '../timeframes'

/** Dropdown timeframe bergrup (Menit / Jam / Hari), dipakai di form alert dan tempat lain yang butuh memilih TF. */
export function TfSelect({ value, onChange, ariaLabel, extra = [] }: { value: Tf; onChange: (tf: Tf) => void; ariaLabel: string; extra?: readonly Tf[] }) {
  const customs = [...new Set([value, ...extra].filter(isCustomTf))].sort((a, b) => tfMs(a) - tfMs(b))
  return (
    <select value={value} aria-label={ariaLabel} onChange={(e) => onChange(e.target.value)}>
      {TF_GROUPS.map((g) => (
        <optgroup key={g.group} label={g.group}>
          {g.tfs.map((t) => <option key={t} value={t}>{t} · {tfLabel(t)}</option>)}
        </optgroup>
      ))}
      {customs.length > 0 && (
        <optgroup label="Buatan sendiri">
          {customs.map((t) => <option key={t} value={t}>{t} · {tfLabel(t)}</option>)}
        </optgroup>
      )}
    </select>
  )
}
