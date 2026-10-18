import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api, live, type Command, type SymbolSpec, type TradeSettings } from '../api'
import { PositionOrder } from './PositionOrder'
import type { Drawing } from './store'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const SPEC: SymbolSpec = {
  name: 'XAUUSD', digits: 2, point: 0.01, volume_min: 0.01, volume_max: 100, volume_step: 0.01, trade_stops_level: 0,
  trade_contract_size: 100, filling_mode: 2, bid: 4180, ask: 4180.3,
}
const ONE_CLICK: TradeSettings = { max_lot: 1, deviation: 10, one_click: true }

const drawing = (tool: string, e: number, s: number, t: number): Drawing => ({
  id: 'd1', tool, points: [{ t: 1, p: e }, { t: 1, p: s }, { t: 2, p: t }],
  style: { color: '#2962ff', width: 1, dashed: false }, locked: false, visible: true, z: 0, tf_visibility: 'all',
} as Drawing)

function cmdOf(cid: string): Command {
  return { client_id: cid, account_id: 'ex1', kind: 'open', request: {}, status: 'QUEUED', created_at: 1, finished_at: null,
           retcode: null, retcode_text: null, order_ticket: null, deal_ticket: null, position_ticket: null,
           filled_volume: null, candidates: [], resolved_by: null }
}

function setup(d: Drawing, tradeMode = 'demo') {
  vi.spyOn(live, 'subscribeQuotes').mockImplementation(() => () => {})
  vi.spyOn(api, 'symbolInfo').mockResolvedValue(SPEC)
  const calc = vi.spyOn(api, 'calc').mockResolvedValue({ volume: 0.12, risk_money: 10, risk_pct: 1, margin: 50, currency: 'USD', note: '' })
  const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: cmdOf(cid), created: true }))
  const setExtra = vi.fn()
  render(<PositionOrder drawing={d} accountId="ex1" symbol="XAUUSD" label="XAUUSD" tradeMode={tradeMode} ready
                        commands={[]} settings={ONE_CLICK} setExtra={setExtra} />)
  return { calc, create, setExtra }
}

describe('PositionOrder (Long/Short → order)', () => {
  it('lot dari 1 % risiko, label di gambar, selalu konfirmasi walau one-click; limit buy dengan SL/TP gambar', async () => {
    const { calc, create, setExtra } = setup(drawing('long', 4170, 4160, 4200))
    const btn = await screen.findByText('Kirim order')
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false))
    expect(calc.mock.calls[0][0]).toMatchObject({ side: 'buy', price: 4170, sl: 4160, risk_pct: 1 })
    expect(setExtra).toHaveBeenLastCalledWith('d1', expect.stringContaining('Lot 0.12'))
    fireEvent.click(btn)
    expect(create).not.toHaveBeenCalled()               // one-click aktif tetapi tetap minta konfirmasi
    expect(screen.getByText('Konfirmasi order dari gambar')).toBeTruthy()
    fireEvent.click(screen.getByText('Kirim BUY'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create.mock.calls[0][3]).toEqual({ symbol: 'XAUUSD', side: 'buy', type: 'limit', volume: 0.12, price: 4170, sl: 4160, tp: 4200 })
  })

  it('short dengan sisi salah: tombol nonaktif, tanpa hitung lot', async () => {
    const { calc } = setup(drawing('short', 4170, 4160, 4200))
    await screen.findByText('Sisi salah')
    expect((screen.getByText('Kirim order') as HTMLButtonElement).disabled).toBe(true)
    expect(calc).not.toHaveBeenCalled()
  })

  it('akun non-demo diblokir', async () => {
    setup(drawing('long', 4170, 4160, 4200), 'real')
    await screen.findByText('Lot 0.12')
    expect((screen.getByText('Kirim order') as HTMLButtonElement).disabled).toBe(true)
  })
})
