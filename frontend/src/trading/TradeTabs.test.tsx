import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { api, live, type Command, type Position, type TradeEvent } from '../api'
import { TradeTabs } from './TradeTabs'
import { useTrading, type TradingState } from './useTrading'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const POS: Position = { ticket: 70, symbol: 'XAUUSD', side: 'buy', volume: 0.3, price_open: 4180, price_current: 4185,
                        sl: 4100, tp: 0, swap: 0, profit: 150, time_ms: 0, comment: 'td:abcd1234', magic: 1 }

function cmd(over: Partial<Command>): Command {
  return { client_id: 'abcd1234', account_id: 'ex1', kind: 'open', request: { symbol: 'XAUUSD', side: 'buy', volume: 0.1 },
           status: 'FILLED', created_at: 1, finished_at: null, retcode: null, retcode_text: null, order_ticket: null,
           deal_ticket: null, position_ticket: null, filled_volume: null, candidates: [], resolved_by: null, ...over }
}

function renderTabs(state: Partial<TradingState>, canTrade = true) {
  vi.spyOn(api, 'symbolInfo').mockResolvedValue({ name: 'XAUUSD', digits: 2, point: 0.01, volume_min: 0.01, volume_max: 100,
    volume_step: 0.01, trade_stops_level: 0, trade_contract_size: 100, filling_mode: 2, bid: 4185, ask: 4185.3 })
  const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: cmd({ client_id: cid, status: 'QUEUED' }), created: true }))
  const full: TradingState = { account: null, positions: [], orders: [], commands: [], ...state }
  render(<TradeTabs accountId="ex1" state={full} digits={() => 2} display={(s) => s} canTrade={canTrade}
                    accountsPanel={<div>panel akun</div>} />)
  return { create }
}

describe('TradeTabs', () => {
  it('tutup sebagian: dialog konfirmasi mengirim perintah close dengan lot yang diisi', async () => {
    const { create } = renderTabs({ positions: [POS] })
    expect(screen.getByText('150,00')).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Tutup 70'))
    fireEvent.change(screen.getByLabelText('Lot tutup'), { target: { value: '0.1' } })
    fireEvent.click(screen.getByText('Tutup'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const [cid, acc, kind, req] = create.mock.calls[0]
    expect(cid).toMatch(/^[a-z0-9]{8}$/)
    expect([acc, kind, req]).toEqual(['ex1', 'close', { symbol: 'XAUUSD', ticket: 70, side: 'buy', volume: 0.1 }])
  })

  it('lot tutup melebihi posisi ditolak di browser', async () => {
    const { create } = renderTabs({ positions: [POS] })
    fireEvent.click(screen.getByLabelText('Tutup 70'))
    fireEvent.change(screen.getByLabelText('Lot tutup'), { target: { value: '0.5' } })
    fireEvent.click(screen.getByText('Tutup'))
    expect(screen.getByRole('alert').textContent).toContain('Lot tutup')
    expect(create).not.toHaveBeenCalled()
  })

  it('ubah SL/TP mengirim modify_sltp; SL kosong = hapus', async () => {
    const { create } = renderTabs({ positions: [POS] })
    fireEvent.click(screen.getByLabelText('Ubah SL/TP 70'))
    fireEvent.change(screen.getByLabelText('SL'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('TP'), { target: { value: '4300' } })
    fireEvent.click(screen.getByText('Simpan'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(create.mock.calls[0].slice(2)).toEqual(['modify_sltp', { symbol: 'XAUUSD', ticket: 70, side: 'buy', sl: 0, tp: 4300 }])
  })

  it('tombol aksi nonaktif bila akun tidak boleh trading', () => {
    renderTabs({ positions: [POS] }, false)
    expect((screen.getByLabelText('Tutup 70') as HTMLButtonElement).disabled).toBe(true)
  })

  it('jurnal: UNKNOWN tampil di atas dengan kandidat; "Sudah tereksekusi" mengirim tiket terpilih', async () => {
    const resolve = vi.spyOn(api, 'resolve').mockResolvedValue({ command: cmd({ status: 'FILLED' }) })
    renderTabs({ commands: [
      cmd({ client_id: 'done0001', created_at: 5 }),
      cmd({ client_id: 'unkn0001', status: 'UNKNOWN', retcode_text: 'Kandidat ditemukan', candidates: [{ ticket: 77, source: 'deal', volume: 0.1 }] }),
    ] })
    fireEvent.click(screen.getByText(/^Jurnal/))
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('Status order belum pasti — cek posisi di terminal')
    fireEvent.click(screen.getByText('Sudah tereksekusi'))
    await waitFor(() => expect(resolve).toHaveBeenCalledWith('unkn0001', true, 77))
  })

  it('jurnal: "Tidak tereksekusi" tanpa tiket', async () => {
    const resolve = vi.spyOn(api, 'resolve').mockResolvedValue({ command: cmd({ status: 'NOT_EXECUTED' }) })
    renderTabs({ commands: [cmd({ client_id: 'unkn0001', status: 'UNKNOWN' })] })
    fireEvent.click(screen.getByText(/^Jurnal/))
    fireEvent.click(screen.getByText('Sudah tereksekusi'))
    expect(screen.getByText('Pilih atau ketik tiket yang tereksekusi')).toBeTruthy()
    fireEvent.click(screen.getByText('Tidak tereksekusi'))
    await waitFor(() => expect(resolve).toHaveBeenCalledWith('unkn0001', false, undefined))
  })

  it('tab Akun memakai panel status yang diberikan', () => {
    renderTabs({})
    fireEvent.click(screen.getByText('Akun'))
    expect(screen.getByText('panel akun')).toBeTruthy()
  })
})

describe('useTrading', () => {
  function mockApi() {
    vi.spyOn(api, 'positions').mockResolvedValue([])
    vi.spyOn(api, 'orders').mockResolvedValue([])
    vi.spyOn(api, 'commands').mockResolvedValue([])
    vi.spyOn(api, 'accountSnapshot').mockRejectedValue(new Error('belum ada'))
    let trade: ((e: TradeEvent) => void) | undefined
    let resync: (() => void) | undefined
    vi.spyOn(live, 'onTrade').mockImplementation((l) => { trade = l; return () => {} })
    vi.spyOn(live, 'onResync').mockImplementation((l) => { resync = l; return () => {} })
    return { emit: (e: TradeEvent) => act(() => trade!(e)), resync: () => act(() => resync!()) }
  }

  it('event WS memperbarui keadaan akun yang aktif saja', async () => {
    const { emit } = mockApi()
    const { result } = renderHook(() => useTrading('ex1'))
    await waitFor(() => expect(api.positions).toHaveBeenCalledTimes(1))
    emit({ type: 'positions', account_id: 'ex1', items: [POS] })
    emit({ type: 'positions', account_id: 'ic1', items: [] })
    emit({ type: 'command', account_id: 'ex1', command: cmd({ status: 'SENDING' }) })
    emit({ type: 'command', account_id: 'ex1', command: cmd({ status: 'FILLED' }) })
    expect(result.current[0].positions).toEqual([POS])
    expect(result.current[0].commands.map((c) => c.status)).toEqual(['FILLED'])
  })

  it('resync memuat ulang semua data lewat REST (D7)', async () => {
    const { resync } = mockApi()
    renderHook(() => useTrading('ex1'))
    await waitFor(() => expect(api.commands).toHaveBeenCalledTimes(1))
    resync()
    await waitFor(() => expect(api.commands).toHaveBeenCalledTimes(2))
    expect(api.positions).toHaveBeenCalledTimes(2)
    expect(api.orders).toHaveBeenCalledTimes(2)
  })
})
