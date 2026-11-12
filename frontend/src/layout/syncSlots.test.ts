import { describe, expect, it, vi, beforeEach } from 'vitest'
import { DEFAULT_PREFS } from '../store'
import { normalizeLayoutDoc, overlayPrefs, splitUpdate, type LayoutDoc } from './layoutDoc'
import { emitCrosshair, emitTime, registerChart, syncState } from './syncBus'

const mk = (sync: Partial<LayoutDoc['sync']>): LayoutDoc => normalizeLayoutDoc({
  v: 1, grid: '2v', sync, autosave: true,
  slots: [{ id: 's1', account: 'A', symbol: 'XAUUSD', tf: 'M15' }, { id: 's2', account: 'B', symbol: 'EURUSD', tf: 'H1' }],
})
const setSym = (sym: string) => (p: typeof DEFAULT_PREFS) => ({ ...p, perAccount: { ...p.perAccount, A: { symbol: sym, tf: p.perAccount.A?.tf ?? 'M15' } } })

describe('sync simbol/interval (doc)', () => {
  const raw = { ...DEFAULT_PREFS, account: 'A', perAccount: { A: { symbol: 'XAUUSD', tf: 'M15' as const } } }
  it('sync simbol: satu dokumen baru, semua slot ikut dan akunnya tetap', () => {
    const d = mk({ symbol: true })
    const r = splitUpdate(raw, d, setSym('GBPUSD'), 's1', () => true)
    expect(r.doc.slots.map((s) => s.symbol)).toEqual(['GBPUSD', 'GBPUSD'])
    expect(r.doc.slots.map((s) => s.account)).toEqual(['A', 'B'])
  })
  it('simbol tak ada di akun slot lain: slot itu tidak berubah', () => {
    const r = splitUpdate(raw, mk({ symbol: true }), setSym('BTCUSD'), 's1', (acc) => acc !== 'B')
    expect(r.doc.slots.map((s) => s.symbol)).toEqual(['BTCUSD', 'EURUSD'])
  })
  it('sync mati: hanya slot aktif berubah', () => {
    const r = splitUpdate(raw, mk({}), setSym('GBPUSD'), 's1', () => true)
    expect(r.doc.slots.map((s) => s.symbol)).toEqual(['GBPUSD', 'EURUSD'])
  })
  it('sync interval: semua slot', () => {
    const r = splitUpdate(raw, mk({ tf: true }), (p) => ({ ...p, perAccount: { A: { symbol: 'XAUUSD', tf: 'H4' } } }), 's1')
    expect(r.doc.slots.map((s) => s.tf)).toEqual(['H4', 'H4'])
    expect(r.doc.slots.map((s) => s.symbol)).toEqual(['XAUUSD', 'EURUSD'])
  })
  it('keselamatan: setelah sync, tampilan prefs (panel order) tetap akun slot aktif', () => {
    const r = splitUpdate(raw, mk({ symbol: true }), setSym('GBPUSD'), 's1', () => true)
    expect(overlayPrefs(raw, r.doc, 's1').account).toBe('A')
    expect(overlayPrefs(raw, r.doc, 's2').account).toBe('B')
  })
})

function fakeChart(list: { timestamp: number; close: number }[], x = 100) {
  return {
    getDataList: () => list, getVisibleRange: () => ({ to: list.length }),
    convertToPixel: vi.fn(() => ({ x, y: 5 })), executeAction: vi.fn(), scrollToTimestamp: vi.fn(),
  }
}
describe('syncBus', () => {
  const list = [10, 20, 30].map((t) => ({ timestamp: t, close: 1 }))
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 16)); Object.assign(syncState, { crosshair: true, time: true, replaying: false }) })
  it('crosshair: hanya pane lain yang diset; sumber tidak', () => {
    const a = fakeChart(list), b = fakeChart(list)
    const offs = [registerChart('s1', a as never), registerChart('s2', b as never)]
    emitCrosshair('s1', 25); emitCrosshair('s1', 26); vi.advanceTimersByTime(20)
    expect(a.executeAction).not.toHaveBeenCalled()
    expect(b.executeAction).toHaveBeenCalledTimes(1)                 // dibatasi rAF
    expect(b.convertToPixel).toHaveBeenCalledWith({ timestamp: 20, value: 1 }, { paneId: 'candle_pane' })
    offs.forEach((o) => o())
  })
  it('waktu: replay aktif mematikan sinkron', () => {
    const a = fakeChart(list), b = fakeChart(list)
    const offs = [registerChart('s1', a as never), registerChart('s2', b as never)]
    syncState.replaying = true; emitTime('s1'); vi.advanceTimersByTime(20)
    expect(b.scrollToTimestamp).not.toHaveBeenCalled()
    syncState.replaying = false; emitTime('s1'); vi.advanceTimersByTime(20)
    expect(b.scrollToTimestamp).toHaveBeenCalledWith(30)
    expect(a.scrollToTimestamp).not.toHaveBeenCalled()
    offs.forEach((o) => o())
  })
})
