// Katalog alat gambar (mengikuti GROUPS di mockup/tools.js). Batch 3b–3d aktif;
// grup lain tampil nonaktif dengan keterangan batch-nya.
export type PointSpec = number | 'free' | 'brush'

export interface ToolDef {
  id: string
  name: string
  points: PointSpec            // jumlah titik; 'free' = selesai dengan dobel-klik / tombol Selesai; 'brush' = goresan
  key?: string                 // shortcut, mis. 'Alt+T'
  icon: string
  needsText?: boolean          // minta teks saat dibuat
}

export interface ToolGroup {
  id: string
  title: string
  icon: string
  sections: { title: string; tools: ToolDef[] }[]
  batch?: string               // grup belum aktif: batch yang akan mengaktifkannya
  emoji?: string[]             // grup ikon: flyout berupa grid emoji untuk alat 'icon'
}

const T = (id: string, name: string, points: PointSpec, icon: string, extra: Partial<ToolDef> = {}): ToolDef =>
  ({ id, name, points, icon, ...extra })

export const EMOJI = ['😀', '😎', '🤔', '😱', '🚀', '🔥', '💰', '💎', '📈', '📉', '🐂', '🐻', '⚠️', '✅', '❌', '⭐',
                      '🎯', '⏰', '🔔', '💡', '👀', '👍', '👎', '🏁', '⬆️', '⬇️', '➡️', '⬅️', '❤️', '💔', '⚡', '🌙']

export const GROUPS: ToolGroup[] = [
  { id: 'lines', title: 'Alat garis', icon: '╱', sections: [
    { title: 'LINES', tools: [
      T('trendline', 'Trend line', 2, '╱', { key: 'Alt+T' }), T('ray', 'Ray', 2, '↗'), T('infoline', 'Info line', 2, 'ℹ'),
      T('extended', 'Extended line', 2, '⟷'), T('trendangle', 'Trend angle', 2, '∠'),
      T('hline', 'Horizontal line', 1, '―', { key: 'Alt+H' }), T('hray', 'Horizontal ray', 1, '→', { key: 'Alt+J' }),
      T('vline', 'Vertical line', 1, '│', { key: 'Alt+V' }), T('crossline', 'Cross line', 1, '┼', { key: 'Alt+C' }),
    ] },
    { title: 'CHANNELS', tools: [
      T('parallel', 'Parallel channel', 3, '▱'), T('regression', 'Regression trend', 2, '≋'),
      T('flattop', 'Flat top/bottom', 3, '⊓'), T('disjoint', 'Disjoint channel', 3, '⋰'),
    ] },
    { title: 'PITCHFORKS', tools: [
      T('pitchfork', 'Pitchfork', 3, '⑂'), T('schiff', 'Schiff pitchfork', 3, 'Ψ'),
      T('mschiff', 'Modified Schiff pitchfork', 3, 'ψ'), T('insidefork', 'Inside pitchfork', 3, '⫛'),
    ] },
  ] },
  { id: 'fib', title: 'Fibonacci & Gann', icon: 'Ϝ', sections: [
    { title: 'FIBONACCI', tools: [
      T('fibret', 'Fib retracement', 2, 'Ϝ'), T('fibext', 'Trend-based fib extension', 3, 'ϝ'),
      T('fibchannel', 'Fib channel', 3, '⫽'), T('fibtime', 'Fib time zone', 2, '⦀'),
      T('fibfan', 'Fib speed resistance fan', 2, '⟋'), T('fibcircles', 'Fib circles', 2, '◎'),
      T('fibspiral', 'Fib spiral', 2, '֍'), T('fibarcs', 'Fib speed resistance arcs', 2, '◠'),
      T('fibwedge', 'Fib wedge', 3, '◺'),
    ] },
    { title: 'GANN', tools: [
      T('gannbox', 'Gann box', 2, '▦'), T('gannsquare', 'Gann square', 2, '⊞'), T('gannfan', 'Gann fan', 2, '⋔'),
    ] },
  ] },
  { id: 'patterns', title: 'Pola', icon: '⋈', sections: [
    { title: 'CHART PATTERNS', tools: [
      T('xabcd', 'XABCD pattern', 5, '⋈'), T('cypher', 'Cypher pattern', 5, '⋉'), T('headshoulders', 'Head and shoulders', 7, '⩚'),
      T('abcd', 'ABCD pattern', 4, '⩘'), T('trianglepat', 'Triangle pattern', 4, '◁'), T('threedrives', 'Three drives pattern', 7, '⩙'),
    ] },
    { title: 'ELLIOTT WAVES', tools: [
      T('elliott5', 'Elliott impulse wave (12345)', 6, '⑤'), T('elliottabc', 'Elliott correction wave (ABC)', 4, 'Ⓒ'),
      T('elliotttri', 'Elliott triangle wave (ABCDE)', 6, 'Ⓔ'), T('elliottwxy', 'Elliott double combo wave (WXY)', 4, 'Ⓨ'),
      T('elliottwxyxz', 'Elliott triple combo wave (WXYXZ)', 6, 'Ⓩ'),
    ] },
    { title: 'CYCLES', tools: [
      T('cyclic', 'Cyclic lines', 2, '⫴'), T('timecycles', 'Time cycles', 2, '⌒'), T('sine', 'Sine line', 2, '∿'),
    ] },
  ] },
  { id: 'forecast', title: 'Prediksi & alat ukur', icon: '⊟', sections: [
    { title: 'PROJECTION', tools: [
      T('long', 'Long position', 3, '▲'), T('short', 'Short position', 3, '▼'), T('forecast', 'Forecast', 2, '⇢'),
      T('barspattern', 'Bars pattern', 2, '⫼'), T('ghostfeed', 'Ghost feed', 'free', '⋯'),
    ] },
    { title: 'VOLUME-BASED', tools: [T('avwap', 'Anchored VWAP', 1, '⚓'), T('volprofile', 'Fixed range volume profile', 2, '▤'),
      T('tickprofile', 'Volume profile (rentang, tick)', 2, '▥')] },
    { title: 'MEASURERS', tools: [T('pricerange', 'Price range', 2, '↕'), T('daterange', 'Date range', 2, '↔'),
                                  T('dprange', 'Date & price range', 2, '⤡')] },
  ] },
  { id: 'shapes', title: 'Bentuk & kuas', icon: '✎', sections: [
    { title: 'BRUSHES', tools: [T('brush', 'Brush', 'brush', '🖌'), T('highlighter', 'Highlighter', 'brush', '🖍')] },
    { title: 'ARROWS', tools: [T('arrow', 'Arrow', 2, '➚'), T('arrowup', 'Arrow mark up', 1, '⬆'), T('arrowdown', 'Arrow mark down', 1, '⬇')] },
    { title: 'SHAPES', tools: [
      T('rect', 'Rectangle', 2, '▭', { key: 'Alt+Shift+R' }), T('rotrect', 'Rotated rectangle', 3, '◇'), T('path', 'Path', 'free', '⌇'),
      T('circle', 'Circle', 2, '○'), T('ellipse', 'Ellipse', 2, '⬭'), T('polyline', 'Polyline', 'free', '⬠'),
      T('triangle', 'Triangle', 3, '△'), T('arc', 'Arc', 3, '◠'), T('curve', 'Curve', 3, '⌒'), T('dcurve', 'Double curve', 3, '∾'),
    ] },
  ] },
  { id: 'text', title: 'Teks & anotasi', icon: 'T', sections: [
    { title: 'TEXT & NOTES', tools: [
      T('text', 'Text', 1, 'T', { needsText: true }), T('anchoredtext', 'Anchored text', 1, '📌', { needsText: true }),
      T('note', 'Note', 1, '🗒', { needsText: true }), T('pricenote', 'Price note', 2, '💬'),
      T('callout', 'Callout', 2, '🗨', { needsText: true }), T('comment', 'Comment', 1, '💭', { needsText: true }),
      T('pricelabel', 'Price label', 1, '🏷'), T('signpost', 'Signpost', 1, '🪧', { needsText: true }),
      T('flag', 'Flag mark', 1, '⚑'), T('table', 'Table', 1, '▦', { needsText: true }),
    ] },
  ] },
  { id: 'icons', title: 'Ikon', icon: '☺', sections: [{ title: 'IKON', tools: [T('icon', 'Ikon', 1, '☺')] }], emoji: EMOJI },
]

export const TOOLS: ToolDef[] = GROUPS.flatMap((g) => g.sections.flatMap((s) => s.tools))
export const toolById = (id: string) => TOOLS.find((t) => t.id === id)
export const groupOf = (toolId: string) => GROUPS.find((g) => g.sections.some((s) => s.tools.some((t) => t.id === toolId)))

/** Shortcut keyboard → id alat (Alt+T, Alt+H, ...). */
export function toolForKey(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean; key: string }): string | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null
  const k = `Alt+${e.shiftKey ? 'Shift+' : ''}${e.key.toUpperCase()}`
  return TOOLS.find((t) => t.key === k)?.id ?? null
}

export const CURSORS = [
  { id: 'cross', name: 'Cross', icon: '✛' }, { id: 'dot', name: 'Dot', icon: '•' },
  { id: 'arrow', name: 'Arrow', icon: '➤' }, { id: 'eraser', name: 'Eraser', icon: '⌫' },
] as const
export type CursorMode = (typeof CURSORS)[number]['id']
