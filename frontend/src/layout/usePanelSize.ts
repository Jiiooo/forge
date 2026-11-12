// Ukuran panel yang bisa diseret (T9-3). Saat seret hanya state lokal; prefs ditulis saat lepas (commit).
import { createContext, useCallback, useState } from 'react'
import type { LayoutPrefs } from '../store'

export type SizeKey = 'sideW' | 'splitRatio' | 'bottomH' | 'gridC' | 'gridR'
export type CollapseKey = 'sideCollapsed' | 'bottomCollapsed' | 'orderCollapsed'

export interface LayoutStore {
  layout: LayoutPrefs | undefined
  update: (f: (l: LayoutPrefs) => LayoutPrefs) => void
}

/** Dialog besar membaca/menulis ukuran lewat konteks ini; tanpa penyedia (tes) dialog tidak bisa diubah ukurannya. */
export const DialogSizeContext = createContext<{ size: { w: number; h: number } | undefined; set: (s: { w: number; h: number }) => void } | null>(null)

export const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), Math.max(min, max))

export function usePanelSize(key: SizeKey, def: number, min: number, max: number, store: LayoutStore, collapseKey?: CollapseKey) {
  const [drag, setDrag] = useState<number | null>(null)
  const stored = store.layout?.[key]
  const raw = drag ?? (typeof stored === 'number' && Number.isFinite(stored) ? stored : def)
  const size = clamp(raw, min, max)   // dikunci ulang tiap render: jendela mengecil → ukuran ikut turun
  const collapsed = collapseKey ? store.layout?.[collapseKey] === true : false
  const { update } = store

  const commit = useCallback((v: number) => {
    setDrag(null)
    update((l) => ({ ...l, [key]: clamp(v, min, max), ...(collapseKey ? { [collapseKey]: false } : {}) }))
  }, [update, key, collapseKey, min, max])
  const setCollapsed = useCallback((c: boolean) => {
    if (!collapseKey) return
    update((l) => ({ ...l, [collapseKey]: c }))
  }, [update, collapseKey])
  const reset = useCallback(() => {
    setDrag(null)
    update((l) => {
      const { [key]: _drop, ...rest } = l
      return collapseKey ? { ...rest, [collapseKey]: false } : rest
    })
  }, [update, key, collapseKey])

  return { size, collapsed, dragging: drag !== null, onDrag: setDrag, commit, setCollapsed, toggle: () => setCollapsed(!collapsed), reset }
}
