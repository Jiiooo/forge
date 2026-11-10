import { Eye, EyeOff } from 'lucide-react'
import { ToolGlyph } from './ToolGlyph'
import { toolById } from './catalog'
import type { DrawingsApi } from './useDrawings'
import { Lock, X } from 'lucide-react'
import { IconButton } from '../components/Button'

/** Pohon objek: daftar gambar simbol ini (pilih, sembunyikan, kunci, hapus). */
export function ObjectTree({ drawings, digits }: { drawings: DrawingsApi; digits: number }) {
  if (!drawings.list.length) return <div className="empty">Belum ada gambar di simbol ini</div>
  return (
    <div className="objtree">
      {[...drawings.list].reverse().map((d) => {
        const tool = toolById(d.tool)
        const price = d.points[0]?.p
        return (
          <div key={d.id} className={`obj-row ${drawings.selected?.id === d.id ? 'on' : ''}`} onClick={() => drawings.select(d.id)}>
            <span className="obj-icon" style={{ color: d.style.color }}>{tool ? <ToolGlyph tool={tool} size={12} /> : '•'}</span>
            <span className="grow">
              {tool?.name ?? d.tool}
              {d.style.text ? ` — ${d.style.text}` : ''}
              {price !== undefined ? <span className="muted small"> @ {price.toFixed(digits)}</span> : null}
              {d.tf_visibility !== 'all' ? <span className="tag">{d.tf_visibility.join(', ')}</span> : null}
              {drawings.isPending(d.id) ? <span className="tag">menyimpan…</span> : null}
            </span>
            <button className="icon-btn icon-btn--sm" aria-label={d.visible ? `Sembunyikan ${tool?.name}` : `Tampilkan ${tool?.name}`} title={d.visible ? 'Sembunyikan' : 'Tampilkan'}
                    onClick={(e) => { e.stopPropagation(); drawings.update(d.id, { visible: !d.visible }) }}>{d.visible ? <Eye size={14} aria-hidden /> : <EyeOff size={14} aria-hidden />}</button>
            <IconButton size="sm" aria-label={d.locked ? `Buka kunci ${tool?.name}` : `Kunci ${tool?.name}`} className={d.locked ? 'on' : ''}
                    onClick={(e) => { e.stopPropagation(); drawings.update(d.id, { locked: !d.locked }) }} icon={<Lock size={14} aria-hidden />} />
            <IconButton size="sm" aria-label={`Hapus ${tool?.name}`} onClick={(e) => { e.stopPropagation(); drawings.remove(d.id) }} icon={<X size={14} aria-hidden />} />
          </div>
        )
      })}
    </div>
  )
}
