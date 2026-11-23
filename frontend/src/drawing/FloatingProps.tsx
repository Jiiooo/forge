import { useState, type ReactNode } from 'react'
import { TF_GROUPS, TIMEFRAMES, describeCustom, isCustomTf, tfMs, type CustomUnit, type Tf } from '../timeframes'
import { Modal } from '../components/Modal'
import { toolById } from './catalog'
import type { Drawing } from './store'
import type { DrawingsApi } from './useDrawings'
import { TemplateMenu } from './TemplateMenu'
import { DRAWING_ALERT_TOOLS } from '../alerts/alertLines'
import { Button } from '../components/Button'
import { Bell, Copy, Eye, Lock, Settings, Trash2 } from 'lucide-react'
import { Minus } from 'lucide-react'
import { IconButton } from '../components/Button'

export const COLORS = ['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0', '#d1d4dc']

/** Toolbar mengambang untuk gambar terpilih: warna, tebal, gaya garis, kunci, sembunyi, klon, hapus, ⚙. */
export function FloatingProps({ drawings, children, onAlert }: { drawings: DrawingsApi; children?: ReactNode; onAlert?: () => void }) {
  const [dialog, setDialog] = useState(false)
  const d = drawings.selected
  if (!d) return null
  const set = (patch: Partial<Drawing>) => drawings.update(d.id, patch)
  const style = (patch: Partial<Drawing['style']>) => set({ style: { ...d.style, ...patch } })
  return (
    <div className="float-props" role="toolbar" aria-label={`Properti ${toolById(d.tool)?.name ?? d.tool}`}>
      {COLORS.map((c) => (
        <button key={c} className={`swatch ${d.style.color === c ? 'on' : ''}`} style={{ background: c }}
                aria-label={`Warna ${c}`} onClick={() => style({ color: c })} />
      ))}
      <select value={d.style.width} aria-label="Tebal garis" onChange={(e) => style({ width: Number(e.target.value) })}>
        {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
      </select>
      <button className={`icon-btn icon-btn--sm${d.style.dashed ? ' on' : ''}`} aria-label="Garis putus-putus" title="Garis putus-putus"
              onClick={() => style({ dashed: !d.style.dashed })}><Minus size={14} strokeDasharray="3 2" aria-hidden /></button>
      <TemplateMenu d={d} onApply={(s) => set({ style: s })} />
      <IconButton size="sm" className={d.locked ? 'on' : ''} aria-label={d.locked ? 'Buka kunci' : 'Kunci'} title="Kunci"
              onClick={() => set({ locked: !d.locked })} icon={<Lock size={14} aria-hidden />} />
      <IconButton size="sm" aria-label="Sembunyikan" title="Sembunyikan" onClick={() => set({ visible: false })} icon={<Eye size={14} aria-hidden />} />
      <IconButton size="sm" aria-label="Klon" title="Klon" onClick={() => drawings.clone(d.id)} icon={<Copy size={14} aria-hidden />} />
      {onAlert && DRAWING_ALERT_TOOLS.has(d.tool) && (
        <IconButton size="sm" aria-label="Tambah alert pada gambar" title="Tambah alert pada gambar" onClick={onAlert} icon={<Bell size={14} aria-hidden />} />
      )}
      <IconButton size="sm" aria-label="Pengaturan" title="Pengaturan" onClick={() => setDialog(true)} icon={<Settings size={14} aria-hidden />} />
      <IconButton size="sm" className="danger" aria-label="Hapus gambar" title="Hapus (Delete)" onClick={() => drawings.remove(d.id)} icon={<Trash2 size={14} aria-hidden />} />
      {children}
      {dialog && <PropsDialog d={d} onSave={(patch) => { set(patch); setDialog(false) }} onClose={() => setDialog(false)} />}
    </div>
  )
}

/** Dialog properti: teks, warna, tebal, dan visibilitas timeframe (D5). */
export function PropsDialog({ d, onSave, onClose }: { d: Drawing; onSave: (patch: Partial<Drawing>) => void; onClose: () => void }) {
  const tool = toolById(d.tool)
  const [text, setText] = useState(d.style.text ?? '')
  const [color, setColor] = useState(d.style.color)
  const [width, setWidth] = useState(d.style.width)
  const [allTf, setAllTf] = useState(d.tf_visibility === 'all')
  const [tfs, setTfs] = useState<Tf[]>(d.tf_visibility === 'all' ? [...TIMEFRAMES] : d.tf_visibility)
  const [cUnit, setCUnit] = useState<CustomUnit>('M')
  const [cNum, setCNum] = useState('')
  const cDraft = describeCustom(cUnit, cNum)
  const customTfs = [...new Set(tfs.filter(isCustomTf))].sort((a, b) => tfMs(a) - tfMs(b))
  const addCustom = () => { const t = cDraft.tf; if (t) { setTfs((cur) => (cur.includes(t) ? cur : [...cur, t])); setCNum('') } }
  const toggle = (tf: Tf) => setTfs((cur) => (cur.includes(tf) ? cur.filter((x) => x !== tf) : [...cur, tf]))
  const valid = allTf || tfs.length > 0
  return (
    <Modal title={`Pengaturan ${tool?.name ?? d.tool}`} onClose={onClose}>
      {tool?.needsText && (
        <div className="fld"><label htmlFor="pd-text">Teks</label>
          <input id="pd-text" value={text} maxLength={500} onChange={(e) => setText(e.target.value)} /></div>
      )}
      <div className="fld"><label htmlFor="pd-color">Warna</label>
        <input id="pd-color" type="color" value={color} onChange={(e) => setColor(e.target.value)} /></div>
      <div className="fld"><label htmlFor="pd-width">Tebal</label>
        <select id="pd-width" value={width} onChange={(e) => setWidth(Number(e.target.value))}>
          {[1, 2, 3, 4].map((w) => <option key={w} value={w}>{w}px</option>)}
        </select></div>
      <div className="fld"><span className="muted small">Timeframe</span>
        <label className="op-check"><input type="checkbox" checked={allTf} onChange={(e) => setAllTf(e.target.checked)} /> Semua timeframe</label>
      </div>
      {!allTf && (
        <div className="tf-grid" role="group" aria-label="Timeframe yang menampilkan gambar">
          {TF_GROUPS.map((g) => (
            <div key={g.group} className="tf-group"><span className="muted small">{g.group}</span>
              {g.tfs.map((tf) => (
                <label key={tf} className="op-check"><input type="checkbox" checked={tfs.includes(tf)} onChange={() => toggle(tf)} /> {tf}</label>
              ))}
            </div>
          ))}
          <div className="tf-group"><span className="muted small">Buatan sendiri</span>
            {customTfs.map((tf) => (
              <label key={tf} className="op-check"><input type="checkbox" checked onChange={() => toggle(tf)} /> {tf}</label>
            ))}
            <input aria-label="Angka timeframe sendiri" inputMode="numeric" maxLength={4} placeholder="mis. 45" value={cNum} style={{ width: 64 }}
                   onChange={(e) => setCNum(e.target.value)} />
            <select aria-label="Satuan timeframe sendiri" value={cUnit} onChange={(e) => setCUnit(e.target.value as CustomUnit)}>
              <option value="M">menit</option><option value="H">jam</option><option value="D">hari</option>
            </select>
            <Button variant="secondary" size="sm" disabled={!cDraft.tf} onClick={addCustom}>Tambah</Button>
          </div>
          {cDraft.error && <p className="error small">{cDraft.error}</p>}
        </div>
      )}
      {!valid && <p className="error small">Pilih minimal satu timeframe</p>}
      <div className="confirm-actions">
        <Button variant="secondary" size="sm" onClick={onClose}>Batal</Button>
        <Button variant="primary" size="sm" disabled={!valid} onClick={() => onSave({
          style: { ...d.style, color, width, ...(tool?.needsText ? { text } : {}) },
          tf_visibility: allTf ? 'all' : [...TIMEFRAMES.filter((tf) => tfs.includes(tf)), ...customTfs],
        })}>Simpan</Button>
      </div>
    </Modal>
  )
}
