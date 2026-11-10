import { ToolGlyph } from './ToolGlyph'
import { useEffect, useRef } from 'react'
import { Check, Star } from 'lucide-react'
import type { ToolGroup } from './catalog'

/** Submenu grup alat (seperti TradingView): daftar alat per seksi, shortcut, dan bintang favorit. */
export function ToolFlyout({ group, active, favorites, onPick, onToggleFav, onClose, onEmoji }: {
  group: ToolGroup
  active: string | null
  favorites: string[]
  onPick: (toolId: string) => void
  onToggleFav: (toolId: string) => void
  onClose: () => void
  onEmoji?: (emoji: string) => void           // grup ikon: grid emoji
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { window.removeEventListener('mousedown', onDown); window.removeEventListener('keydown', onKey) }
  }, [onClose])

  return (
    <div className="flyout" ref={ref} role="menu" aria-label={group.title}>
      {group.emoji && onEmoji ? (
        <>
          <div className="flyout-title">{group.title.toUpperCase()}</div>
          <div className="emoji-grid">
            {group.emoji.map((e) => (
              <button key={e} role="menuitem" className="emoji-pick" aria-label={`Ikon ${e}`} onClick={() => onEmoji(e)}>{e}</button>
            ))}
          </div>
        </>
      ) : group.sections.map((s) => (
        <div key={s.title}>
          <div className="flyout-title">{s.title}</div>
          {s.tools.map((t) => (
            <div key={t.id} className={`flyout-row ${active === t.id ? 'on' : ''}`}>
              <button className="flyout-pick" role="menuitem" onClick={() => onPick(t.id)}>
                <span className="flyout-icon"><ToolGlyph tool={t} /></span>
                <span className="grow">{t.name}</span>
                {t.key && <span className="kbd">{t.key}</span>}
              </button>
              <button className={`fav ${favorites.includes(t.id) ? 'on' : ''}`} onClick={() => onToggleFav(t.id)}
                      aria-label={`${favorites.includes(t.id) ? 'Hapus' : 'Tambah'} favorit ${t.name}`}><Star size={14} aria-hidden /></button>
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Submenu sederhana untuk utilitas (magnet, zoom, sembunyikan, hapus). */
export function ActionFlyout({ title, items, onClose }: {
  title: string
  items: { id: string; label: string; on?: boolean; onClick: () => void }[]
  onClose: () => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose() }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [onClose])
  return (
    <div className="flyout" ref={ref} role="menu" aria-label={title}>
      <div className="flyout-title">{title.toUpperCase()}</div>
      {items.map((it) => (
        <button key={it.id} className={`flyout-pick wide ${it.on ? 'on' : ''}`} role="menuitem"
                onClick={() => { it.onClick(); onClose() }}>
          <span className="grow">{it.label}</span>{it.on && <Check size={14} aria-hidden />}
        </button>
      ))}
    </div>
  )
}
