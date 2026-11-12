import { useEffect, useState } from 'react'
import { Eraser, Eye, Lock, Magnet, MousePointer2, Pencil, Plus, Redo2, Ruler, Search, Shapes, Smile, Spline, Star, Target, Trash2, TrendingUp, Type, Undo2, Waypoints, Dot, AlignJustify, type LucideIcon } from 'lucide-react'
import type { Chart } from 'klinecharts'
import type { DrawingPrefs } from '../store'
import { CURSORS, GROUPS, groupOf, toolById, toolForKey, type CursorMode } from './catalog'
import { ActionFlyout, ToolFlyout } from './ToolFlyout'
import type { DrawingsApi } from './useDrawings'
import { resetChartView } from '../chart/chartMenuLogic'

export interface Hidden { drawings: boolean; indicators: boolean; positions: boolean }

interface Props {
  chart: Chart | null
  drawings: DrawingsApi
  prefs: DrawingPrefs
  onPrefs: (patch: Partial<DrawingPrefs>) => void
  cursor: CursorMode
  onCursor: (c: CursorMode) => void
  lockAll: boolean
  onLockAll: (v: boolean) => void
  hidden: Hidden
  onHidden: (h: Hidden) => void
  onRemoveIndicators: () => void
  open: boolean                     // HP: laci terbuka
}

const GROUP_ICON: Record<string, LucideIcon> = {
  lines: TrendingUp, fib: AlignJustify, patterns: Waypoints, forecast: Target, shapes: Shapes, text: Type, icons: Smile,
}
const CURSOR_ICON: Record<string, LucideIcon> = { cross: Plus, dot: Dot, arrow: MousePointer2, eraser: Eraser }
const IC = 18
/** Segitiga kecil di pojok kanan bawah ikon: tanda tombol punya submenu (gaya TradingView). */
const Caret = () => <span className="tool-caret" aria-hidden data-testid="tool-caret" />

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)

/** Toolbar alat gambar kiri: grup dengan flyout, alat terakhir per grup, favorit, utilitas, shortcut keyboard. */
export function DrawingToolbar(p: Props) {
  const [menu, setMenu] = useState<string | null>(null)
  const [emoji, setEmoji] = useState('⭐')            // ikon terakhir dipilih (isi alat Ikon, bukan ikon antarmuka)
  const d = p.drawings
  const disabled = !!d.blockedReason

  const pick = (toolId: string) => {
    const g = groupOf(toolId)
    if (g) p.onPrefs({ lastByGroup: { ...p.prefs.lastByGroup, [g.id]: toolId } })
    setMenu(null)
    d.startTool(toolId, toolId === 'icon' ? { text: emoji } : undefined)
  }
  const pickEmoji = (e: string) => {
    setEmoji(e)
    p.onPrefs({ lastByGroup: { ...p.prefs.lastByGroup, icons: 'icon' } })
    setMenu(null)
    d.startTool('icon', { text: e })
  }

  // ---------- shortcut keyboard ----------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target)) return
      const tool = toolForKey(e)
      if (tool && !disabled) { e.preventDefault(); pick(tool); return }
      if (e.key === 'Escape') { d.cancel(); d.select(null); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && d.selected) { e.preventDefault(); d.remove(d.selected.id); return }
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); d.undo(); return }
      if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); d.redo() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const toggleFav = (id: string) => {
    const f = p.prefs.favorites
    p.onPrefs({ favorites: f.includes(id) ? f.filter((x) => x !== id) : [...f, id] })
  }
  const zoom = (scale: number) => p.chart?.zoomAtCoordinate(scale)
  const reset = () => resetChartView(p.chart)
  const cur = CURSORS.find((c) => c.id === p.cursor) ?? CURSORS[0]
  const CurIcon = CURSOR_ICON[cur.id] ?? Spline

  return (
    <nav className={`toolbar ${p.open ? 'open' : ''}`} aria-label="Alat gambar">
      <div className="tool-wrap">
        <button className={`tool on-able ${menu === 'cursor' ? 'on' : ''}`} title={`Kursor: ${cur.name}`} aria-label="Kursor"
                aria-haspopup="menu" aria-expanded={menu === 'cursor'}
                onClick={() => setMenu(menu === 'cursor' ? null : 'cursor')}><CurIcon size={IC} aria-hidden /><Caret /></button>
        {menu === 'cursor' && (
          <ActionFlyout title="Kursor" onClose={() => setMenu(null)}
                        items={CURSORS.map((c) => ({ id: c.id, label: `${c.icon}  ${c.name}`, on: p.cursor === c.id, onClick: () => p.onCursor(c.id) }))} />
        )}
      </div>
      {GROUPS.map((g) => {
        const last = toolById(p.prefs.lastByGroup[g.id] ?? '') ?? g.sections[0]?.tools[0]
        const inGroup = !!d.activeTool && groupOf(d.activeTool)?.id === g.id
        const GIcon = GROUP_ICON[g.id] ?? Spline
        if (g.batch || !last) {
          return <button key={g.id} className="tool" disabled title={`${g.title} — batch ${g.batch}`} aria-label={g.title}><GIcon size={IC} aria-hidden /></button>
        }
        return (
          <div key={g.id} className="tool-wrap">
            <button className={`tool on-able ${inGroup ? 'on' : ''}`} disabled={disabled} title={`${last.name}${last.key ? ` (${last.key})` : ''}`}
                    aria-label={last.name} onClick={() => pick(last.id)}>{last.id === 'icon' ? emoji : <GIcon size={IC} aria-hidden />}</button>
            <button className="tool-more" disabled={disabled} aria-label={`Menu ${g.title}`} title={g.title}
                    aria-haspopup="menu" aria-expanded={menu === g.id}
                    onClick={() => setMenu(menu === g.id ? null : g.id)}><Caret /></button>
            {menu === g.id && (
              <ToolFlyout group={g} active={d.activeTool} favorites={p.prefs.favorites} onPick={pick}
                          onToggleFav={toggleFav} onClose={() => setMenu(null)} onEmoji={g.emoji ? pickEmoji : undefined} />
            )}
          </div>
        )
      })}
      <button className={`tool on-able ${p.prefs.favbar ? 'on' : ''}`} title="Bar favorit" aria-label="Bar favorit"
              aria-pressed={p.prefs.favbar} onClick={() => p.onPrefs({ favbar: !p.prefs.favbar })}><Star size={IC} aria-hidden /></button>
      <span className="tool-sep" />
      <button className="tool on-able" disabled={disabled} title="Ukur (date & price range)" aria-label="Ukur"
              onClick={() => pick('dprange')}><Ruler size={IC} aria-hidden /></button>
      <div className="tool-wrap">
        <button className="tool on-able" title="Zoom" aria-label="Zoom" aria-haspopup="menu" aria-expanded={menu === 'zoom'}
                onClick={() => setMenu(menu === 'zoom' ? null : 'zoom')}><Search size={IC} aria-hidden /><Caret /></button>
        {menu === 'zoom' && <ActionFlyout title="Zoom" onClose={() => setMenu(null)} items={[
          { id: 'in', label: 'Zoom in', onClick: () => zoom(1.25) },
          { id: 'out', label: 'Zoom out', onClick: () => zoom(0.8) },
          { id: 'reset', label: 'Reset tampilan chart', onClick: reset },
        ]} />}
      </div>
      <div className="tool-wrap">
        <button className={`tool on-able ${p.prefs.magnet !== 'off' ? 'on' : ''}`} title="Magnet" aria-label="Magnet"
                aria-haspopup="menu" aria-expanded={menu === 'magnet'}
                onClick={() => setMenu(menu === 'magnet' ? null : 'magnet')}><Magnet size={IC} aria-hidden /><Caret /></button>
        {menu === 'magnet' && <ActionFlyout title="Magnet" onClose={() => setMenu(null)} items={[
          { id: 'off', label: 'Mati', on: p.prefs.magnet === 'off', onClick: () => p.onPrefs({ magnet: 'off' }) },
          { id: 'weak', label: 'Weak magnet', on: p.prefs.magnet === 'weak', onClick: () => p.onPrefs({ magnet: 'weak' }) },
          { id: 'strong', label: 'Strong magnet', on: p.prefs.magnet === 'strong', onClick: () => p.onPrefs({ magnet: 'strong' }) },
        ]} />}
      </div>
      <button className={`tool on-able ${p.prefs.stay ? 'on' : ''}`} title="Tetap di mode gambar" aria-label="Tetap di mode gambar"
              aria-pressed={p.prefs.stay} onClick={() => p.onPrefs({ stay: !p.prefs.stay })}><Pencil size={IC} aria-hidden /></button>
      <button className={`tool on-able ${p.lockAll ? 'on' : ''}`} title="Kunci semua gambar" aria-label="Kunci semua gambar"
              aria-pressed={p.lockAll} onClick={() => p.onLockAll(!p.lockAll)}><Lock size={IC} aria-hidden /></button>
      <div className="tool-wrap">
        <button className={`tool on-able ${Object.values(p.hidden).some(Boolean) ? 'on' : ''}`} title="Sembunyikan" aria-label="Sembunyikan"
                aria-haspopup="menu" aria-expanded={menu === 'hide'}
                onClick={() => setMenu(menu === 'hide' ? null : 'hide')}><Eye size={IC} aria-hidden /><Caret /></button>
        {menu === 'hide' && <ActionFlyout title="Sembunyikan" onClose={() => setMenu(null)} items={[
          { id: 'd', label: 'Sembunyikan gambar', on: p.hidden.drawings, onClick: () => p.onHidden({ ...p.hidden, drawings: !p.hidden.drawings }) },
          { id: 'i', label: 'Sembunyikan indikator', on: p.hidden.indicators, onClick: () => p.onHidden({ ...p.hidden, indicators: !p.hidden.indicators }) },
          { id: 'p', label: 'Sembunyikan posisi & order', on: p.hidden.positions, onClick: () => p.onHidden({ ...p.hidden, positions: !p.hidden.positions }) },
          { id: 'a', label: 'Sembunyikan semua', on: p.hidden.drawings && p.hidden.indicators && p.hidden.positions,
            onClick: () => { const all = !(p.hidden.drawings && p.hidden.indicators && p.hidden.positions); p.onHidden({ drawings: all, indicators: all, positions: all }) } },
        ]} />}
      </div>
      <div className="tool-wrap">
        <button className="tool on-able" title="Hapus" aria-label="Hapus" aria-haspopup="menu" aria-expanded={menu === 'remove'}
                onClick={() => setMenu(menu === 'remove' ? null : 'remove')}><Trash2 size={IC} aria-hidden /><Caret /></button>
        {menu === 'remove' && <ActionFlyout title="Hapus" onClose={() => setMenu(null)} items={[
          { id: 'd', label: `Hapus semua gambar (${d.count})`, onClick: () => { if (window.confirm(`Hapus ${d.count} gambar di simbol ini?`)) d.removeAll() } },
          { id: 'i', label: 'Hapus semua indikator', onClick: () => { if (window.confirm('Hapus semua indikator?')) p.onRemoveIndicators() } },
          { id: 'a', label: 'Hapus gambar & indikator', onClick: () => { if (window.confirm('Hapus semua gambar dan indikator?')) { d.removeAll(); p.onRemoveIndicators() } } },
        ]} />}
      </div>
      <span className="tool-sep" />
      <button className="tool on-able" disabled={!d.canUndo} title="Undo (Ctrl+Z)" aria-label="Undo" onClick={d.undo}><Undo2 size={IC} aria-hidden /></button>
      <button className="tool on-able" disabled={!d.canRedo} title="Redo (Ctrl+Y)" aria-label="Redo" onClick={d.redo}><Redo2 size={IC} aria-hidden /></button>
      {d.failing > 0 && (
        <span className="unsaved" role="status" title="Akan dikirim ulang otomatis">Belum tersimpan ({d.unsaved})</span>
      )}
    </nav>
  )
}
