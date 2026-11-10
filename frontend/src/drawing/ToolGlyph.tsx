import { Anchor, Brush, Flag, Highlighter, MessageCircle, MessageSquare, MessagesSquare, MoveUpRight, Pin, StickyNote, Tag, Signpost, Smile, type LucideIcon } from 'lucide-react'
import type { ToolDef } from './catalog'

/** Alat yang glyph katalognya emoji → ikon lucide. Sisanya memakai glyph geometri teks dari katalog. */
const MAP: Record<string, LucideIcon> = {
  avwap: Anchor, brush: Brush, highlighter: Highlighter, arrow: MoveUpRight, anchoredtext: Pin, note: StickyNote,
  pricenote: MessageCircle, callout: MessageSquare, comment: MessagesSquare, pricelabel: Tag, signpost: Signpost,
  flag: Flag, icon: Smile,
}

export function ToolGlyph({ tool, size = 14 }: { tool: Pick<ToolDef, 'id' | 'icon'>; size?: number }) {
  const I = MAP[tool.id]
  return I ? <I size={size} aria-hidden /> : <>{tool.icon}</>
}
