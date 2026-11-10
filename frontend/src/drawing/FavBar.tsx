import { ToolGlyph } from './ToolGlyph'
import { toolById } from './catalog'
import type { DrawingsApi } from './useDrawings'
import { X } from 'lucide-react'
import { IconButton } from '../components/Button'

/** Bar favorit mengambang di atas chart: satu klik untuk alat yang ditandai ★ (mockup "Tampilkan bar favorit"). */
export function FavBar({ drawings, favorites, onClose }: { drawings: DrawingsApi; favorites: string[]; onClose: () => void }) {
  const tools = favorites.map((id) => toolById(id)).filter((t) => t !== undefined)
  const disabled = !!drawings.blockedReason
  return (
    <div className="favbar" role="toolbar" aria-label="Bar favorit">
      {tools.length === 0 && <span className="small muted">Tandai ★ di menu alat</span>}
      {tools.map((t) => (
        <button key={t.id} className={drawings.activeTool === t.id ? 'on' : ''} disabled={disabled}
                title={t.name} aria-label={`Favorit ${t.name}`} onClick={() => drawings.startTool(t.id)}><ToolGlyph tool={t} /></button>
      ))}
      <IconButton size="sm" className="ghost" aria-label="Tutup bar favorit" title="Tutup" onClick={onClose} icon={<X size={14} aria-hidden />} />
    </div>
  )
}
