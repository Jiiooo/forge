import { cleanup, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api, live, type SymbolSpec } from '../api'
import { OrderPanel } from '../trading/OrderPanel'
import { DEFAULT_PREFS } from '../store'
import { ChartGrid } from './ChartGrid'
import { normalizeLayoutDoc, overlayPrefs, setGrid, type LayoutDoc } from './layoutDoc'
import { useSlotHotkeys } from './useSlotHotkeys'

const doc4 = () => normalizeLayoutDoc({
  v: 1, grid: '4', autosave: true,
  slots: [
    { id: 's1', account: 'acc1', symbol: 'EURUSD', tf: 'H1' }, { id: 's2', account: 'acc2', symbol: 'XAUUSD', tf: 'M5' },
    { id: 's3', account: 'acc1', symbol: 'GBPUSD', tf: 'M15' }, { id: 's4', account: 'acc2', symbol: 'USDJPY', tf: 'D1' },
  ],
})
const prefs = { ...DEFAULT_PREFS, account: 'acc1', perAccount: { acc1: { symbol: 'EURUSD', tf: 'H1' as const } } }
const store = { layout: undefined, update: vi.fn() }
const info = (s: { symbol?: string; tf: string }, i: number) => ({ title: `${s.symbol} · ${s.tf} · x`, account: 'A', aria: `Chart ${i + 1}: ${s.symbol} ${s.tf}` })
const SPEC: SymbolSpec = {
  name: 'XAUUSD', digits: 2, point: 0.01, volume_min: 0.01, volume_max: 100, volume_step: 0.01, trade_stops_level: 0,
  trade_contract_size: 100, filling_mode: 2, bid: 4180, ask: 4180.3,
}

beforeEach(() => localStorage.clear())
afterEach(() => { cleanup(); vi.restoreAllMocks() })

function Harness({ doc, initial, mobile = false, render: rc }: { doc: LayoutDoc; initial: string; mobile?: boolean; render?: (id: string) => void }) {
  const [active, setActive] = useState(initial)
  const view = overlayPrefs(prefs, doc, active)
  const acc = view.account ?? 'acc1', sym = view.perAccount[acc]?.symbol ?? 'EURUSD'
  return (
    <>
      <ChartGrid grid={doc.grid} slots={doc.slots} activeId={active} mobile={mobile} store={store} info={info} onActivate={setActive}
                 renderChart={(s) => { rc?.(s.id); return <div data-testid={`chart-${s.id}`} /> }} />
      <OrderPanel accountId={acc} symbol={sym} label={sym} tradeMode="demo" ready commands={[]}
                  settings={{ max_lot: 1, deviation: 10, one_click: false }} onSettings={vi.fn()} />
    </>
  )
}

async function sendBuy() {
  await waitFor(() => expect((screen.getByLabelText('BUY') as HTMLButtonElement).disabled).toBe(false))
  fireEvent.change(screen.getByLabelText('Lot'), { target: { value: '0.10' } })
  fireEvent.click(screen.getByLabelText('BUY'))
  fireEvent.click(await screen.findByText('Kirim BUY'))
}

describe('grid multi-chart (T13A-2)', () => {
  it('KESELAMATAN: klik pane ke-2 → order memakai akun+simbol slot ke-2; klik pane ke-1 → slot ke-1', async () => {
    vi.spyOn(live, 'subscribeQuotes').mockImplementation(() => () => {})
    vi.spyOn(api, 'symbolInfo').mockResolvedValue(SPEC)
    vi.spyOn(api, 'calc').mockResolvedValue({ volume: 0.1, risk_money: 0, risk_pct: 0, margin: 0, currency: 'USD', note: '' })
    const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: { client_id: cid, status: 'QUEUED' } as never, created: true }))
    const doc = normalizeLayoutDoc({ ...doc4(), grid: '2v', slots: doc4().slots.slice(0, 2) })
    render(<Harness doc={doc} initial="s1" />)
    fireEvent.pointerDown(screen.getByRole('region', { name: 'Chart 2: XAUUSD M5' }))
    expect(screen.getByRole('region', { name: 'Chart 2: XAUUSD M5' }).getAttribute('aria-current')).toBe('true')
    await sendBuy()
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create.mock.calls[0][1]).toBe('acc2')
    expect(create.mock.calls[0][3].symbol).toBe('XAUUSD')

    cleanup(); create.mockClear()
    render(<Harness doc={doc} initial="s2" />)
    fireEvent.pointerDown(screen.getByRole('region', { name: 'Chart 1: EURUSD H1' }))
    await sendBuy()
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create.mock.calls[0][1]).toBe('acc1')
    expect(create.mock.calls[0][3].symbol).toBe('EURUSD')
  })

  it('ubah grid 4 → 2 → 4 mengembalikan slot dari parked (urutan + isi)', () => {
    const d4 = doc4()
    const a = setGrid(d4, '2v', 's4')
    expect(a.doc.slots.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(a.doc.parked?.map((s) => s.id)).toEqual(['s4', 's3'])
    expect(a.activeId).toBe('s1')                       // aktif di-park → slot pertama
    const b = setGrid(a.doc, '4', a.activeId)
    expect(b.doc.slots).toEqual(d4.slots)
    expect(b.doc.parked).toBeUndefined()
    const c = setGrid(a.doc, '3l', 's1')                // 2 → 3 mengambil s3 dulu (LIFO)
    expect(c.doc.slots[2].symbol).toBe('GBPUSD')
  })

  it('slot baru tanpa parked menyalin akun/simbol/TF seed', () => {
    const d1 = normalizeLayoutDoc({ v: 1, grid: '1', slots: [{ id: 's1', account: 'acc1', symbol: 'EURUSD', tf: 'H1' }] })
    const r = setGrid(d1, '2h', 's1', d1.slots[0])
    expect(r.doc.slots[1]).toMatchObject({ id: 's2', account: 'acc1', symbol: 'EURUSD', tf: 'H1' })
  })

  it('grid 1 tidak menampilkan header pane; grid 4 menampilkannya', () => {
    const one = normalizeLayoutDoc({ v: 1, grid: '1', slots: [{ id: 's1', symbol: 'EURUSD' }] })
    const { container, unmount } = render(<Harness doc={one} initial="s1" />)
    expect(container.querySelector('.pane-head')).toBeNull()
    unmount()
    const r = render(<Harness doc={doc4()} initial="s1" />)
    expect(r.container.querySelectorAll('.pane-head')).toHaveLength(4)
    expect(r.container.querySelectorAll('[aria-current="true"]')).toHaveLength(1)
  })

  it('HP: hanya 1 chart dirender', () => {
    const rc = vi.fn()
    render(<Harness doc={doc4()} initial="s2" mobile render={rc} />)
    expect(rc).toHaveBeenCalledTimes(1)
    expect(rc).toHaveBeenCalledWith('s2')
    expect(within(screen.getByRole('tablist', { name: 'Chart' })).getAllByRole('tab')).toHaveLength(4)
  })

  it('Alt+2 mengganti slot aktif tanpa menulis layout; diabaikan di input', () => {
    const select = vi.fn()
    const put = vi.spyOn(api, 'putLayout').mockResolvedValue(undefined as never)
    renderHook(() => useSlotHotkeys(['s1', 's2', 's3'], 's1', select))
    fireEvent.keyDown(window, { altKey: true, code: 'Digit2', key: '2' })
    expect(select).toHaveBeenCalledWith('s2')
    fireEvent.keyDown(window, { altKey: true, code: 'Digit4', key: '4' })   // slot 4 tidak ada
    expect(select).toHaveBeenCalledTimes(1)
    const input = document.createElement('input'); document.body.appendChild(input)
    fireEvent.keyDown(input, { altKey: true, code: 'Digit3', key: '3' })
    expect(select).toHaveBeenCalledTimes(1)
    expect(put).not.toHaveBeenCalled()
    input.remove()
  })
})
