// Slot chart aktif per perangkat (T13A-1, E10-3): id slot di localStorage `forge.activeSlot.<layoutId>`, TIDAK ke server.
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Tf } from '../api'
import type { ChartType, IndicatorInstance } from '../store'
import type { ChartSettings } from '../chart/chartSettings'
import { slotIndex, updateSlot, type ChartSlot } from './layoutDoc'
import type { LayoutState } from './useLayout'

const key = (layoutId: string) => `forge.activeSlot.${layoutId}`
function read(layoutId: string | null): string | null {
  if (!layoutId) return null
  try { return localStorage.getItem(key(layoutId)) } catch { return null }
}
function write(layoutId: string, slotId: string) {
  try { localStorage.setItem(key(layoutId), slotId) } catch { /* diblokir */ }
}

export function useActiveSlot(layout: LayoutState) {
  const { id: layoutId, doc, update } = layout
  const [stored, setStored] = useState<string | null>(() => read(layoutId))
  useEffect(() => { setStored(read(layoutId)) }, [layoutId])
  const activeSlotId = doc ? doc.slots[slotIndex(doc, stored)].id : null   // cadangan: slot pertama
  const slot: ChartSlot | null = doc && activeSlotId ? doc.slots.find((s) => s.id === activeSlotId) ?? null : null

  const setActiveSlotId = useCallback((sid: string) => {
    setStored(sid)
    if (layoutId) write(layoutId, sid)
  }, [layoutId])

  const patch = useCallback((p: Partial<ChartSlot>) => {
    if (activeSlotId) update((d) => updateSlot(d, activeSlotId, p))
  }, [activeSlotId, update])

  return useMemo(() => ({
    activeSlotId, setActiveSlotId, slot,
    setSymbol: (symbol: string) => patch({ symbol }),
    setTf: (tf: Tf) => patch({ tf }),
    setAccount: (account: string) => activeSlotId && update((d) => updateSlot(d, activeSlotId, (s) => {
      const { symbol: _sy, ...rest } = s
      return { ...rest, account }
    })),
    setChartType: (chartType: ChartType) => patch({ chartType }),
    setIndicators: (indicators: IndicatorInstance[]) => patch({ indicators }),
    setChartSettings: (chartSettings: ChartSettings | undefined) => activeSlotId && update((d) => updateSlot(d, activeSlotId, (s) => {
      const { chartSettings: _c, ...rest } = s
      return chartSettings ? { ...rest, chartSettings } : rest
    })),
  }), [activeSlotId, setActiveSlotId, slot, patch, update])
}
