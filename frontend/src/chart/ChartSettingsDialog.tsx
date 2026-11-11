import { useEffect, useMemo, useRef, useState } from 'react'
import { Modal } from '../components/Modal'
import { Button } from '../components/Button'
import { chartStyles } from '../components/LiveChart'
import {
  FONT_MAX, FONT_MIN, MAX_CHART_TEMPLATES, PRECISION_MAX, isEmptySettings, mergeStyles, normalizeChartSettings, pcTimezone, splitColor, withOpacity,
  type ChartSettings, type ChartSettingTemplate, type LineStyleName, type PartColors,
} from './chartSettings'

type Tab = 'symbol' | 'canvas' | 'scale'
const TABS: [Tab, string][] = [['symbol', 'Simbol'], ['canvas', 'Kanvas'], ['scale', 'Skala & garis']]
const BG_DEFAULT = { dark: '#131722', light: '#ffffff' } as const

function zones(current: string | undefined): string[] {
  let list: string[] = []
  try { list = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [] } catch { /* daftar bawaan */ }
  if (!list.length) list = ['UTC', 'Asia/Jakarta', 'Asia/Singapore', 'Asia/Tokyo', 'Europe/London', 'America/New_York']
  if (!list.includes('UTC')) list = ['UTC', ...list]
  if (current && !list.includes(current)) list = [current, ...list]
  return list
}

/** Pemilih warna bawaan browser + slider opasitas; tombol ↺ menghapus override (ikut tema). */
function ColorField({ label, value, def, onChange }: { label: string; value: string | undefined; def: string; onChange: (v: string | undefined) => void }) {
  const { hex, opacity } = splitColor(value ?? def)
  return (
    <span className="cs-color">
      <input type="color" aria-label={label} value={hex} onChange={(e) => onChange(withOpacity(e.target.value, opacity))} />
      <input type="range" aria-label={`Opasitas ${label}`} min={0} max={100} value={Math.round(opacity * 100)}
             onChange={(e) => onChange(withOpacity(hex, Number(e.target.value) / 100))} />
      <button type="button" className="cs-reset" aria-label={`Kembalikan ${label} ke tema`} title="Kembalikan ke tema" disabled={value === undefined}
              onClick={() => onChange(undefined)}>↺</button>
    </span>
  )
}

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <label className="cs-check"><input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
}

function StyleSel({ label, value, onChange }: { label: string; value: LineStyleName; onChange: (v: LineStyleName) => void }) {
  return (
    <select className="select-sm" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as LineStyleName)}>
      <option value="solid">Solid</option><option value="dashed">Putus</option>
    </select>
  )
}

export interface ChartSettingsDialogProps {
  theme: 'dark' | 'light'
  initial: ChartSettings                         // snapshot saat dialog dibuka (Batal memulihkan ini)
  watermarkDefault: string                       // nama simbol + TF
  templates: ChartSettingTemplate[]
  onTemplates: (t: ChartSettingTemplate[]) => void
  onPreview: (s: ChartSettings) => void          // pratinjau langsung di chart
  onSave: (s: ChartSettings) => void             // OK
  onCancel: () => void                           // Batal / Esc / X
}

export function ChartSettingsDialog(p: ChartSettingsDialogProps) {
  const [tab, setTab] = useState<Tab>('symbol')
  const [draft, setDraft] = useState<ChartSettings>(p.initial)
  const [tplOpen, setTplOpen] = useState(false)
  const [naming, setNaming] = useState<string | null>(null)
  const previewRef = useRef(p.onPreview)
  previewRef.current = p.onPreview
  useEffect(() => { previewRef.current(draft) }, [draft])
  const base = useMemo(() => mergeStyles(chartStyles(p.theme), {}), [p.theme])
  const bar = base.candle.bar
  const patch = (f: (d: ChartSettings) => ChartSettings) => setDraft((d) => normalizeChartSettings(f(d)))
  const part = (key: 'body' | 'border' | 'wick', label: string, up: string, down: string) => {
    const v: PartColors = draft[key] ?? {}
    return (
      <div className="cs-row" key={key}>
        <Check label={label} checked={v.on !== false} onChange={(on) => patch((d) => ({ ...d, [key]: { ...d[key], on: on ? undefined : false } }))} />
        <ColorField label={`${label} naik`} value={v.up} def={up} onChange={(c) => patch((d) => ({ ...d, [key]: { ...d[key], up: c } }))} />
        <ColorField label={`${label} turun`} value={v.down} def={down} onChange={(c) => patch((d) => ({ ...d, [key]: { ...d[key], down: c } }))} />
      </div>
    )
  }
  const lineRow = (key: 'gridV' | 'gridH', label: string, defColor: string) => {
    const v = draft[key] ?? {}
    return (
      <div className="cs-row">
        <Check label={label} checked={v.on !== false} onChange={(on) => patch((d) => ({ ...d, [key]: { ...d[key], on: on ? undefined : false } }))} />
        <ColorField label={`Warna ${label}`} value={v.color} def={defColor} onChange={(c) => patch((d) => ({ ...d, [key]: { ...d[key], color: c } }))} />
        <StyleSel label={`Gaya ${label}`} value={v.style ?? 'dashed'} onChange={(s) => patch((d) => ({ ...d, [key]: { ...d[key], style: s } }))} />
      </div>
    )
  }
  const saveTemplate = () => {
    const name = (naming ?? '').trim()
    if (!name || name.length > 32) return
    const others = p.templates.filter((t) => t.name !== name)
    if (others.length >= MAX_CHART_TEMPLATES) return
    p.onTemplates([...others, { name, settings: draft }])
    setNaming(null)
    setTplOpen(false)
  }

  const watermark = draft.watermark ?? {}
  const scale = draft.scale ?? {}
  const bg = draft.bg ?? {}
  const tzNow = draft.timezone

  return (
    <Modal title="Pengaturan chart" onClose={p.onCancel}
           footer={
             <>
               <div className="cs-tpl grow">
                 <Button variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={tplOpen} onClick={() => { setTplOpen((v) => !v); setNaming(null) }}>Template ▾</Button>
                 {tplOpen && (
                   <div className="cs-tpl-menu menu" role="menu" aria-label="Template pengaturan chart">
                     {naming === null
                       ? <button role="menuitem" className="menu-item" onClick={() => setNaming('')} disabled={p.templates.length >= MAX_CHART_TEMPLATES}>Simpan sebagai…</button>
                       : (
                         <div className="cs-name">
                           <input autoFocus aria-label="Nama template" maxLength={32} value={naming} onChange={(e) => setNaming(e.target.value)}
                                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveTemplate() } }} />
                           <Button size="sm" variant="primary" disabled={!naming.trim()} onClick={saveTemplate}>Simpan</Button>
                         </div>
                       )}
                     <div className="menu-sep" role="separator" />
                     {p.templates.length === 0 && <div className="menu-title">Belum ada template</div>}
                     {p.templates.map((t) => (
                       <div className="cs-tpl-item" key={t.name}>
                         <button role="menuitem" className="menu-item grow" onClick={() => { setDraft(t.settings); setTplOpen(false) }}>Terapkan: {t.name}</button>
                         <button className="cs-reset" aria-label={`Hapus template ${t.name}`} onClick={() => p.onTemplates(p.templates.filter((x) => x.name !== t.name))}>✕</button>
                       </div>
                     ))}
                     <div className="menu-sep" role="separator" />
                     <button role="menuitem" className="menu-item" onClick={() => { setDraft({}); setTplOpen(false) }}>Bawaan aplikasi</button>
                   </div>
                 )}
               </div>
               <Button variant="ghost" onClick={() => setDraft({})} disabled={isEmptySettings(draft)} title="Hapus semua override, ikut tema">Kembalikan semua</Button>
               <Button variant="secondary" onClick={p.onCancel}>Batal</Button>
               <Button variant="primary" onClick={() => p.onSave(draft)}>OK</Button>
             </>
           }>
      <div className="cs">
        <div className="cs-tabs seg-ctl" role="tablist" aria-label="Bagian pengaturan">
          {TABS.map(([id, label]) => (
            <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)}>{label}</button>
          ))}
        </div>
        <div className="cs-pane" role="tabpanel">
          {tab === 'symbol' && (
            <>
              <div className="cs-row"><Check label="Warna bar berdasarkan close sebelumnya" checked={!!draft.prevClose} onChange={(v) => patch((d) => ({ ...d, prevClose: v ? true : undefined }))} /></div>
              {part('body', 'Body', bar.upColor, bar.downColor)}
              {part('border', 'Border', bar.upBorderColor, bar.downBorderColor)}
              {part('wick', 'Sumbu', bar.upWickColor, bar.downWickColor)}
              <div className="cs-row">
                <label>Presisi harga
                  <select className="select-sm" value={draft.precision ?? ''} onChange={(e) => patch((d) => ({ ...d, precision: e.target.value === '' ? undefined : Number(e.target.value) }))}>
                    <option value="">Bawaan simbol</option>
                    {Array.from({ length: PRECISION_MAX + 1 }, (_, i) => <option key={i} value={i}>{i} desimal</option>)}
                  </select>
                </label>
                <span className="muted">Hanya tampilan; harga order tetap memakai presisi simbol.</span>
              </div>
              <div className="cs-row">
                <label>Zona waktu
                  <select className="select-sm" value={tzNow ?? ''} onChange={(e) => patch((d) => ({ ...d, timezone: e.target.value || undefined }))}>
                    <option value="">Jam PC ({pcTimezone() || 'lokal'})</option>
                    {zones(tzNow).map((z) => <option key={z} value={z}>{z}</option>)}
                  </select>
                </label>
              </div>
            </>
          )}
          {tab === 'canvas' && (
            <>
              <div className="cs-row">
                <label>Latar
                  <select className="select-sm" aria-label="Jenis latar" value={bg.mode ?? 'solid'} onChange={(e) => patch((d) => ({ ...d, bg: { ...d.bg, mode: e.target.value as 'solid' | 'gradient' } }))}>
                    <option value="solid">Solid</option><option value="gradient">Gradien</option>
                  </select>
                </label>
                <ColorField label="Warna latar" value={bg.c1} def={BG_DEFAULT[p.theme]} onChange={(c) => patch((d) => ({ ...d, bg: { ...d.bg, c1: c } }))} />
                {bg.mode === 'gradient' && <ColorField label="Warna latar 2" value={bg.c2} def={BG_DEFAULT[p.theme]} onChange={(c) => patch((d) => ({ ...d, bg: { ...d.bg, c2: c } }))} />}
              </div>
              {lineRow('gridV', 'Grid vertikal', base.grid.vertical.color)}
              {lineRow('gridH', 'Grid horizontal', base.grid.horizontal.color)}
              <div className="cs-row">
                <span className="cs-lbl">Crosshair</span>
                <ColorField label="Warna crosshair" value={draft.cross?.color} def={base.crosshair.horizontal.line.color} onChange={(c) => patch((d) => ({ ...d, cross: { ...d.cross, color: c } }))} />
                <StyleSel label="Gaya crosshair" value={draft.cross?.style ?? 'dashed'} onChange={(s) => patch((d) => ({ ...d, cross: { ...d.cross, style: s } }))} />
              </div>
              <div className="cs-row">
                <Check label="Watermark" checked={!!watermark.on} onChange={(on) => patch((d) => ({ ...d, watermark: { ...d.watermark, on: on ? true : undefined } }))} />
                <input aria-label="Teks watermark" className="cs-text" maxLength={40} placeholder={p.watermarkDefault} value={watermark.text ?? ''}
                       onChange={(e) => patch((d) => ({ ...d, watermark: { ...d.watermark, text: e.target.value || undefined } }))} />
                <ColorField label="Warna watermark" value={watermark.color} def="#787b86" onChange={(c) => patch((d) => ({ ...d, watermark: { ...d.watermark, color: c } }))} />
              </div>
              <div className="cs-row">
                <span className="cs-lbl">Skala</span>
                <ColorField label="Warna teks skala" value={scale.textColor} def={base.yAxis.tickText.color} onChange={(c) => patch((d) => ({ ...d, scale: { ...d.scale, textColor: c } }))} />
                <select className="select-sm" aria-label="Ukuran font skala" value={scale.fontSize ?? 11}
                        onChange={(e) => patch((d) => ({ ...d, scale: { ...d.scale, fontSize: Number(e.target.value) === 11 ? undefined : Number(e.target.value) } }))}>
                  {Array.from({ length: FONT_MAX - FONT_MIN + 1 }, (_, i) => FONT_MIN + i).map((n) => <option key={n} value={n}>{n}px</option>)}
                </select>
                <ColorField label="Warna garis skala" value={scale.lineColor} def={base.yAxis.axisLine.color} onChange={(c) => patch((d) => ({ ...d, scale: { ...d.scale, lineColor: c } }))} />
              </div>
            </>
          )}
          {tab === 'scale' && (
            <>
              <div className="cs-row">
                <label>Posisi skala harga
                  <select className="select-sm" value={draft.yPos ?? 'right'} onChange={(e) => patch((d) => ({ ...d, yPos: e.target.value === 'left' ? 'left' : undefined }))}>
                    <option value="right">Kanan</option><option value="left">Kiri</option>
                  </select>
                </label>
              </div>
              <div className="cs-row">
                <label>Jenis skala harga
                  <select className="select-sm" value={draft.yType ?? 'normal'} onChange={(e) => patch((d) => ({ ...d, yType: e.target.value === 'normal' ? undefined : (e.target.value as 'logarithm' | 'percentage') }))}>
                    <option value="normal">Normal</option><option value="logarithm">Logaritmik</option><option value="percentage">Persen</option>
                  </select>
                </label>
              </div>
              <div className="cs-row"><Check label="Label harga terakhir" checked={draft.lastLabel !== false} onChange={(v) => patch((d) => ({ ...d, lastLabel: v ? undefined : false }))} /></div>
              <div className="cs-row"><Check label="Garis harga terakhir" checked={draft.lastLine !== false} onChange={(v) => patch((d) => ({ ...d, lastLine: v ? undefined : false }))} /></div>
              <div className="cs-row"><Check label="Label harga tertinggi / terendah" checked={draft.hiLow !== false} onChange={(v) => patch((d) => ({ ...d, hiLow: v ? undefined : false }))} /></div>
              <div className="cs-row muted">Garis order, posisi, dan alert tidak diatur di sini.</div>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
