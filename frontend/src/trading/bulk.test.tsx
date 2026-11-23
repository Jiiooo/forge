import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api, type BulkRun, type PendingOrder, type Position } from '../api'
import { TradeTabs } from './TradeTabs'
import type { TradingState } from './useTrading'
import { BulkDialog } from './BulkDialog'
import { bulkMenuItems, bulkTargets, closeByPairs, summarize } from './bulk'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const P = (ticket: number, over: Partial<Position> = {}): Position => ({
  ticket, symbol: 'XAUUSD', side: 'buy', volume: 0.01, price_open: 4180, price_current: 4181, sl: 0, tp: 0, swap: 0, profit: 0,
  time_ms: ticket, comment: '', magic: 0, ...over,
})
const O = (ticket: number, type: PendingOrder['type'], over: Partial<PendingOrder> = {}): PendingOrder => ({
  ticket, symbol: 'XAUUSD', side: 'buy', type, volume: 0.01, price_open: 4000, sl: 0, tp: 0, time_setup_ms: 1, comment: '', magic: 0, ...over,
})

const POSITIONS = [P(1, { profit: 5 }), P(2, { side: 'sell', profit: -3 }), P(3, { symbol: 'EURUSD', profit: -1, swap: 2 }), P(4, { bot: true, profit: -9 })]
const ORDERS = [O(10, 'limit'), O(11, 'stop'), O(12, 'stop_limit'), O(13, 'limit', { bot: true })]

describe('bulkTargets', () => {
  const t = (spec: Parameters<typeof bulkTargets>[0]) => bulkTargets(spec, POSITIONS, ORDERS).targets.map((x) => x.ticket)
  it('sasaran tiap aksi; milik bot dikecualikan dan dihitung', () => {
    expect(t({ action: 'close_all' })).toEqual([1, 2, 3])
    expect(bulkTargets({ action: 'close_all' }, POSITIONS, ORDERS).botExcluded).toBe(1)
    expect(t({ action: 'close_profit' })).toEqual([1, 3])            // profit+swap: tiket 3 = +1
    expect(t({ action: 'close_loss' })).toEqual([2])
    expect(t({ action: 'close_side', side: 'sell' })).toEqual([2])
    expect(t({ action: 'close_symbol', symbol: 'EURUSD' })).toEqual([3])
    expect(t({ action: 'close_symbol_side', symbol: 'XAUUSD', side: 'buy' })).toEqual([1])
    expect(t({ action: 'delete_all' })).toEqual([10, 11, 12])
    expect(t({ action: 'delete_limit' })).toEqual([10])
    expect(t({ action: 'delete_stop' })).toEqual([11])
    expect(t({ action: 'delete_stop_limit' })).toEqual([12])
  })
  it('ringkasan: jumlah, simbol, lot, perkiraan P/L = profit+swap', () => {
    const s = summarize(bulkTargets({ action: 'close_all' }, POSITIONS, ORDERS).targets)
    expect(s).toEqual({ count: 3, symbols: ['XAUUSD', 'EURUSD'], lots: 0.03, pnl: 3 })
  })
  it('close by: jumlah pasangan memakai volume sisa', () => {
    expect(closeByPairs([P(1, { volume: 0.02 }), P(2, { side: 'sell', volume: 0.01 }), P(3, { side: 'sell', volume: 0.01 })])).toBe(2)
    expect(closeByPairs([P(1), P(2)])).toBe(0)
  })
})

describe('bulkMenuItems', () => {
  it('item tanpa sasaran nonaktif dengan (0); Close by hanya hedging; lock menonaktifkan semua', () => {
    const items = bulkMenuItems([P(1)], [], { symbol: 'XAUUSD' }, { hedging: false })
    expect(items[0]).toMatchObject({ label: 'Tutup semua posisi (1)', disabled: false })
    expect(items.find((i) => i.id === 'close_sell')).toMatchObject({ label: 'Tutup semua Sell (0)', disabled: true })
    expect(items.find((i) => i.id === 'sym')!.submenu!.some((i) => i.id === 'close_by')).toBe(false)
    expect(bulkMenuItems([P(1)], [], { symbol: 'XAUUSD' }, { hedging: true }).find((i) => i.id === 'sym')!.submenu!.some((i) => i.id === 'close_by')).toBe(true)
    expect(bulkMenuItems([P(1)], [], {}, { hedging: true, lock: 'Tidak tersedia saat replay' }).every((i) => i.submenu || i.disabled)).toBe(true)
  })
})

const RUN = (over: Partial<BulkRun> = {}): BulkRun => ({
  bulk_id: 'abcd1234', account_id: 'ex1', action: 'close_all', status: 'RUNNING', summary: '', total: 2, done: 0, ok: 0, failed: 0,
  items: [
    { id: 1, ticket: 1, ticket_by: null, client_id: 'c1', status: 'SENDING', reason: '', pnl: null, volume: 0.01, symbol: 'XAUUSD' },
    { id: 2, ticket: 2, ticket_by: null, client_id: 'c2', status: 'PENDING', reason: '', pnl: null, volume: 0.01, symbol: 'XAUUSD' },
  ], ...over,
})

function renderDialog(real = false, targets: Position[] = [P(1, { profit: 2 }), P(2, { profit: -1 })]) {
  const onClose = vi.fn()
  render(<BulkDialog accountId="ex1" spec={{ action: 'close_all' }} targets={targets} botExcluded={2} real={real}
                     display={(s) => s} digits={() => 2} onClose={onClose} />)
  return { onClose }
}

describe('BulkDialog', () => {
  it('tidak mengirim apa pun sebelum klik konfirmasi; menampilkan ringkasan dan jumlah milik bot', () => {
    const bulk = vi.spyOn(api, 'bulk')
    renderDialog()
    expect(bulk).not.toHaveBeenCalled()
    expect(screen.getByText('2 posisi')).toBeTruthy()
    expect(screen.getByText(/2 posisi milik bot tidak ikut/)).toBeTruthy()
    expect(screen.getByText(/P\/L hanya perkiraan/)).toBeTruthy()
  })

  it('konfirmasi mengirim tiket yang tampil + bulk_id 8 karakter, lalu menampilkan hasil per tiket', async () => {
    const done = RUN({ status: 'DONE', summary: '2 berhasil, 0 gagal, 0 dilewati', done: 2, ok: 2,
      items: RUN().items.map((i) => ({ ...i, status: 'OK' as const, reason: 'Tereksekusi' })) })
    const bulk = vi.spyOn(api, 'bulk').mockResolvedValue({ run: done, created: true })
    renderDialog()
    fireEvent.click(screen.getByText('Tutup 2 posisi'))
    await waitFor(() => expect(bulk).toHaveBeenCalledTimes(1))
    const body = bulk.mock.calls[0][0]
    expect(body.bulk_id).toMatch(/^[a-z0-9]{8}$/)
    expect({ ...body, bulk_id: '' }).toEqual({ account_id: 'ex1', bulk_id: '', action: 'close_all', tickets: [1, 2] })
    expect(await screen.findAllByText('Berhasil')).toHaveLength(2)
    expect(screen.getByText(/Selesai: 2 berhasil/)).toBeTruthy()
  })

  it('kemajuan lewat polling selama RUNNING', async () => {
    vi.spyOn(api, 'bulk').mockResolvedValue({ run: RUN(), created: true })
    const get = vi.spyOn(api, 'getBulk').mockResolvedValue(RUN({ status: 'DONE', summary: 'selesai', done: 2, ok: 2,
      items: RUN().items.map((i) => ({ ...i, status: 'FAILED' as const, reason: 'Pasar tutup' })) }))
    renderDialog()
    fireEvent.click(screen.getByText('Tutup 2 posisi'))
    await screen.findByText(/Berjalan: 0 dari 2/)
    await waitFor(() => expect(get).toHaveBeenCalled(), { timeout: 2000 })
    expect((await screen.findAllByText('Pasar tutup')).length).toBe(2)
  })

  it('jaringan putus: kirim ulang dengan bulk_id yang sama', async () => {
    const bulk = vi.spyOn(api, 'bulk').mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValue({ run: RUN({ status: 'DONE', summary: 'x' }), created: false })
    renderDialog()
    fireEvent.click(screen.getByText('Tutup 2 posisi'))
    await waitFor(() => expect(bulk).toHaveBeenCalledTimes(2), { timeout: 3000 })
    expect(bulk.mock.calls[0][0].bulk_id).toBe(bulk.mock.calls[1][0].bulk_id)
  })

  it('akun real: wajib mengetik jumlah tiket', () => {
    const bulk = vi.spyOn(api, 'bulk').mockResolvedValue({ run: RUN(), created: true })
    renderDialog(true)
    const btn = screen.getByText('Tutup 2 posisi') as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Ketik jumlah tiket'), { target: { value: '2' } })
    expect(btn.disabled).toBe(false)
    expect(bulk).not.toHaveBeenCalled()
  })

  it('lebih dari 50 tiket: tombol terkunci dengan pesan', () => {
    renderDialog(false, Array.from({ length: 51 }, (_, i) => P(i + 1)))
    expect((screen.getByText('Tutup 51 posisi') as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('alert').textContent).toContain('Maksimal 50')
  })

  it('galat server (403/409) tampil, dialog tetap bisa ditutup', async () => {
    vi.spyOn(api, 'bulk').mockRejectedValue(Object.assign(new Error('Bulk lain masih berjalan di akun ini')))
    const { onClose } = renderDialog()
    fireEvent.click(screen.getByText('Tutup 2 posisi'))
    expect((await screen.findByRole('alert')).textContent).toContain('Bulk lain masih berjalan')
    fireEvent.click(screen.getByText('Batal'))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('TradeTabs + Bulk', () => {
  const state = (): TradingState => ({ account: { account_id: 'ex1', balance: 1, equity: 1, margin: 0, margin_free: 1, margin_level: 0, profit: 0,
    currency: 'USD', leverage: 100, trade_mode: 'demo', margin_mode: 'hedging' }, positions: POSITIONS, orders: ORDERS, commands: [] })
  const tabs = (over: { canTrade?: boolean; bulkLock?: string } = {}) =>
    render(<TradeTabs accountId="ex1" state={state()} digits={() => 2} display={(s) => s} canTrade={over.canTrade ?? true}
                      bulkLock={over.bulkLock} chartSymbol="XAUUSD" accountsPanel={<div />} />)

  it('klik kanan baris membuka menu dengan jumlah; pilihan membuka dialog tanpa mengirim', async () => {
    const bulk = vi.spyOn(api, 'bulk')
    tabs()
    const row = screen.getByText('EURUSD').closest('tr')!
    fireEvent.contextMenu(row)
    expect(screen.getByRole('menu', { name: 'Bulk Operations' })).toBeTruthy()
    fireEvent.click(screen.getByText('Simbol EURUSD'))
    fireEvent.click(screen.getByText('Tutup posisi EURUSD (1)'))
    expect(await screen.findByText('Tutup 1 posisi')).toBeTruthy() // dialog dimuat malas (T16-2)
    expect(bulk).not.toHaveBeenCalled()
  })

  it('tombol Bulk membuka menu; nonaktif saat replay (lock) atau akun tidak bisa trading', () => {
    tabs({ bulkLock: 'Tidak tersedia saat replay' })
    fireEvent.click(screen.getByText('Bulk'))
    expect((screen.getByText('Tutup semua posisi (3)').closest('button') as HTMLButtonElement).disabled).toBe(true)
    cleanup()
    tabs({ canTrade: false })
    fireEvent.click(screen.getByText('Bulk'))
    expect((screen.getByText('Tutup semua posisi (3)').closest('button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('Esc menutup menu tanpa efek', () => {
    tabs()
    fireEvent.click(screen.getByText('Bulk'))
    act(() => { fireEvent.keyDown(window, { key: 'Escape' }) })
    expect(screen.queryByRole('menu', { name: 'Bulk Operations' })).toBeNull()
  })
})
