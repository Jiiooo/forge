import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, live, type SymbolSpec } from '../api'
import { OrderPanel } from '../trading/OrderPanel'
import { DEFAULT_PREFS } from '../store'
import { normalizeLayoutDoc, overlayPrefs, splitUpdate, updateSlot } from './layoutDoc'
import { useActiveSlot } from './useActiveSlot'
import type { LayoutState } from './useLayout'

const doc2 = () => normalizeLayoutDoc({
  v: 1, grid: '2v', autosave: true,
  slots: [{ id: 's1', account: 'acc1', symbol: 'EURUSD', tf: 'H1' }, { id: 's2', account: 'acc2', symbol: 'XAUUSD', tf: 'M5' }],
})
const prefs = { ...DEFAULT_PREFS, account: 'acc1', perAccount: { acc1: { symbol: 'EURUSD', tf: 'H1' as const } } }
const SPEC: SymbolSpec = {
  name: 'XAUUSD', digits: 2, point: 0.01, volume_min: 0.01, volume_max: 100, volume_step: 0.01, trade_stops_level: 0,
  trade_contract_size: 100, filling_mode: 2, bid: 4180, ask: 4180.3,
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('slot aktif (T13A-1)', () => {
  it('KESELAMATAN: panel order mengirim akun+simbol slot aktif (s2), bukan slot pertama', async () => {
    const view = overlayPrefs(prefs, doc2(), 's2')
    expect(view.account).toBe('acc2')
    expect(view.perAccount.acc2.symbol).toBe('XAUUSD')
    vi.spyOn(live, 'subscribeQuotes').mockImplementation(() => () => {})
    vi.spyOn(api, 'symbolInfo').mockResolvedValue(SPEC)
    vi.spyOn(api, 'calc').mockResolvedValue({ volume: 0.1, risk_money: 0, risk_pct: 0, margin: 0, currency: 'USD', note: '' })
    const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: { client_id: cid, status: 'QUEUED' } as never, created: true }))
    const accId = view.account!, sym = view.perAccount[accId].symbol
    render(<OrderPanel accountId={accId} symbol={sym} label={sym} tradeMode="demo" ready commands={[]}
                       settings={{ max_lot: 1, deviation: 10, one_click: false }} onSettings={vi.fn()} />)
    await waitFor(() => expect((screen.getByLabelText('BUY') as HTMLButtonElement).disabled).toBe(false))
    fireEvent.change(screen.getByLabelText('Lot'), { target: { value: '0.10' } })
    fireEvent.click(screen.getByLabelText('BUY'))
    fireEvent.click(await screen.findByText('Kirim BUY'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const [, acc, , req] = create.mock.calls[0]
    expect(acc).toBe('acc2')
    expect(req.symbol).toBe('XAUUSD')
  })

  it('splitUpdate dengan slot aktif s2 hanya mengubah s2', () => {
    const d = doc2()
    const { doc } = splitUpdate(prefs, d, (p) => ({ ...p, chartType: 'line' as never }), 's2')
    expect(doc.slots[0]).toBe(d.slots[0])
    expect(doc.slots[1].chartType).toBe('line')
  })

  const mkLayout = (d = doc2()) => {
    let cur = d
    const update = vi.fn((f: (x: typeof d) => typeof d) => { cur = f(cur) })
    const l = { ready: true, id: 'lay1', name: 'U', doc: cur, conflict: null, failed: false, getDoc: () => cur, update } as unknown as LayoutState
    return { l, update, get: () => cur }
  }

  it('mengganti activeSlotId tidak memicu update layout (tidak ada PUT) dan tersimpan per perangkat', () => {
    const { l, update } = mkLayout()
    const { result } = renderHook(() => useActiveSlot(l))
    expect(result.current.activeSlotId).toBe('s1')
    act(() => result.current.setActiveSlotId('s2'))
    expect(result.current.activeSlotId).toBe('s2')
    expect(update).not.toHaveBeenCalled()
    expect(localStorage.getItem('forge.activeSlot.lay1')).toBe('s2')
  })

  it('id slot tak dikenal → cadangan slot pertama', () => {
    localStorage.setItem('forge.activeSlot.lay1', 's9')
    const { result } = renderHook(() => useActiveSlot(mkLayout().l))
    expect(result.current.activeSlotId).toBe('s1')
  })

  it('setSymbol hanya mengubah slot aktif', () => {
    const m = mkLayout()
    localStorage.setItem('forge.activeSlot.lay1', 's2')
    const { result } = renderHook(() => useActiveSlot(m.l))
    act(() => result.current.setSymbol('GBPUSD'))
    const d = m.get()
    expect(d.slots[1].symbol).toBe('GBPUSD')
    expect(d.slots[0]).toEqual(doc2().slots[0])
  })

  it('updateSlot: id tak ada → dokumen sama', () => {
    const d = doc2()
    expect(updateSlot(d, 's9', { tf: 'H4' })).toBe(d)
  })
})
