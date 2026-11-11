import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import * as apiMod from '../api'
import { api, live, type Command, type Quote, type SymbolSpec, type TradeSettings } from '../api'
import { OrderPanel, type OrderPrefill } from './OrderPanel'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const disabled = (el: HTMLElement) => (el as HTMLButtonElement).disabled

const SPEC: SymbolSpec = {
  name: 'XAUUSD', digits: 2, point: 0.01, volume_min: 0.01, volume_max: 100, volume_step: 0.01, trade_stops_level: 0,
  trade_contract_size: 100, filling_mode: 2, bid: 4180, ask: 4180.3,
}
const SETTINGS: TradeSettings = { max_lot: 1, deviation: 10, one_click: false }

function cmdOf(cid: string, status: Command['status'] = 'FILLED'): Command {
  return { client_id: cid, account_id: 'ex1', kind: 'open', request: { symbol: 'XAUUSD' }, status, created_at: 1,
           finished_at: null, retcode: null, retcode_text: null, order_ticket: null, deal_ticket: null, position_ticket: null,
           filled_volume: null, candidates: [], resolved_by: null }
}

function setup({ tradeMode = 'demo', settings = SETTINGS, commands = [] as Command[] } = {}) {
  let quoteL: ((q: Quote) => void) | undefined
  vi.spyOn(live, 'subscribeQuotes').mockImplementation((_a, _s, l) => { quoteL = l; return () => {} })
  vi.spyOn(api, 'symbolInfo').mockResolvedValue(SPEC)
  vi.spyOn(api, 'calc').mockResolvedValue({ volume: 0.1, risk_money: 80, risk_pct: 0.8, margin: 209, currency: 'USD', note: '' })
  const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: cmdOf(cid, 'QUEUED'), created: true }))
  const onSettings = vi.fn()
  render(<OrderPanel accountId="ex1" symbol="XAUUSD" label="XAUUSD" tradeMode={tradeMode} ready commands={commands}
                     settings={settings} onSettings={onSettings} />)
  const quote = (bid: number) => act(() => quoteL?.({ account_id: 'ex1', symbol: 'XAUUSD', bid, ask: bid + 0.3, time_ms: 0, detected_ms: 0, held_ms: 0 }))
  return { create, onSettings, quote }
}

describe('OrderPanel', () => {
  it('BUY membuka konfirmasi; Kirim mengirim satu perintah open dengan client_id 8 karakter', async () => {
    const { create } = setup()
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.change(screen.getByLabelText('Lot'), { target: { value: '0.10' } })
    fireEvent.change(screen.getByLabelText('SL'), { target: { value: '4170' } })
    fireEvent.click(screen.getByLabelText('BUY'))
    expect(create).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('DEMO')
    fireEvent.click(screen.getByText('Kirim BUY'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    const [cid, acc, kind, req] = create.mock.calls[0]
    expect(cid).toMatch(/^[a-z0-9]{8}$/)
    expect([acc, kind]).toEqual(['ex1', 'open'])
    expect(req).toEqual({ symbol: 'XAUUSD', side: 'buy', type: 'market', volume: 0.1, sl: 4170 })
  })

  it('validasi di browser: SL di sisi salah tidak membuka konfirmasi', async () => {
    const { create } = setup()
    await waitFor(() => expect(disabled(screen.getByLabelText('SELL'))).toBe(false))
    fireEvent.change(screen.getByLabelText('SL'), { target: { value: '4100' } })
    fireEvent.click(screen.getByLabelText('SELL'))
    expect(screen.getByRole('alert').textContent).toContain('SL')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })

  it('one-click (demo) mengirim langsung tanpa dialog', async () => {
    const { create } = setup({ settings: { ...SETTINGS, one_click: true } })
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.click(screen.getByLabelText('BUY'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('akun non-demo: tombol terkunci dan pesan blokir, tanpa opsi one-click', async () => {
    setup({ tradeMode: 'real' })
    expect(screen.getByRole('alert').textContent).toContain('diblokir')
    await waitFor(() => expect(api.symbolInfo).toHaveBeenCalled())
    expect(disabled(screen.getByLabelText('BUY'))).toBe(true)
    expect(screen.queryByText(/One-click/)).toBeNull()
  })

  it('perintah UNKNOWN untuk simbol ini mengunci kirim ulang', async () => {
    setup({ commands: [cmdOf('aaaa1111', 'UNKNOWN')] })
    await waitFor(() => expect(api.symbolInfo).toHaveBeenCalled())
    expect(disabled(screen.getByLabelText('BUY'))).toBe(true)
    expect(screen.getByText(/Ada perintah UNKNOWN/)).toBeTruthy()
  })

  it('tombol kirim terkunci selama permintaan berjalan (tanpa kirim ganda)', async () => {
    const { create } = setup()
    let resolve!: (v: { command: Command; created: boolean }) => void
    create.mockImplementation(() => new Promise((r) => { resolve = r }))
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.click(screen.getByLabelText('BUY'))
    fireEvent.click(await screen.findByText('Kirim BUY'))
    const sending = await screen.findByText('Mengirim…')
    expect(disabled(sending)).toBe(true)
    fireEvent.click(sending)
    expect(create).toHaveBeenCalledTimes(1)
    await act(async () => resolve({ command: cmdOf('x', 'QUEUED'), created: true }))
  })

  it('kirim ulang otomatis memakai client_id yang sama bila jaringan putus', async () => {
    const { create } = setup()
    create.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.click(screen.getByLabelText('BUY'))
    fireEvent.click(await screen.findByText('Kirim BUY'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2), { timeout: 2000 })
    expect(create.mock.calls[0][0]).toBe(create.mock.calls[1][0])
  })

  it('lot dari % risiko mengisi lot hasil server', async () => {
    setup()
    vi.mocked(api.calc).mockResolvedValue({ volume: 0.25, risk_money: 200, risk_pct: 2, margin: 500, currency: 'USD', note: '' })
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.change(screen.getByLabelText('SL'), { target: { value: '4170' } })
    fireEvent.change(screen.getByLabelText('Risiko %'), { target: { value: '2' } })
    fireEvent.click(screen.getByText('Lot dari %'))
    await waitFor(() => expect((screen.getByLabelText('Lot') as HTMLInputElement).value).toBe('0.25'))
    expect(vi.mocked(api.calc).mock.calls.at(-1)![0]).toMatchObject({ side: 'buy', sl: 4170, risk_pct: 2 })
  })

  it('stepper lot mengikuti volume_step', async () => {
    setup()
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.click(screen.getByLabelText('Tambah lot'))
    expect((screen.getByLabelText('Lot') as HTMLInputElement).value).toBe('0.02')
  })

  it('newClientId selalu 8 karakter [a-z0-9]', () => {
    for (let i = 0; i < 50; i++) expect(apiMod.newClientId()).toMatch(/^[a-z0-9]{8}$/)
  })
})

describe('OrderPanel akun real (T7A-5)', () => {
  const OPEN = { server_allowed: true, account_enabled: true, identity_ok: true }

  function setupReal(keys: typeof OPEN | undefined, settings = SETTINGS) {
    vi.spyOn(live, 'subscribeQuotes').mockImplementation(() => () => {})
    vi.spyOn(api, 'symbolInfo').mockResolvedValue(SPEC)
    vi.spyOn(api, 'calc').mockResolvedValue({ volume: 0.1, risk_money: 80, risk_pct: 0.8, margin: 209, currency: 'USD', note: '' })
    const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: cmdOf(cid, 'QUEUED'), created: true }))
    render(<OrderPanel accountId="ex1" symbol="XAUUSD" label="XAUUSD" tradeMode="real" realKeys={keys} ready commands={[]}
                       settings={settings} onSettings={vi.fn()} />)
    return { create }
  }

  it.each([
    [undefined], [{ ...OPEN, server_allowed: false }], [{ ...OPEN, account_enabled: false }], [{ ...OPEN, identity_ok: false }],
  ])('kunci kurang → tombol terkunci dan banner REAL tampil', async (keys) => {
    setupReal(keys)
    await waitFor(() => expect(api.symbolInfo).toHaveBeenCalled())
    expect(screen.getByText(/REAL — order memakai uang sungguhan/)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('diblokir')
    expect(disabled(screen.getByLabelText('BUY'))).toBe(true)
  })

  it('kunci lengkap → boleh, selalu lewat dialog "AKUN REAL" walau one-click menyala', async () => {
    const { create } = setupReal(OPEN, { ...SETTINGS, one_click: true })
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.click(screen.getByLabelText('BUY'))
    expect(create).not.toHaveBeenCalled()
    const dialog = await screen.findByRole('dialog')
    expect(dialog.textContent).toContain('AKUN REAL')
    fireEvent.click(screen.getByText('Kirim BUY'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1))
  })
})

describe('OrderPanel prefill dari menu chart (T10-1, D1/R1/R2)', () => {
  function mount(prefill: OrderPrefill | null, symbol = 'XAUUSD') {
    vi.spyOn(live, 'subscribeQuotes').mockImplementation(() => () => {})
    vi.spyOn(api, 'symbolInfo').mockResolvedValue(SPEC)
    vi.spyOn(api, 'calc').mockResolvedValue({ volume: 0.1, risk_money: 80, risk_pct: 0.8, margin: 209, currency: 'USD', note: '' })
    const create = vi.spyOn(api, 'createCommand')
    const ui = (pf: OrderPrefill | null) => (
      <OrderPanel prefill={pf} accountId="ex1" symbol={symbol} label={symbol} tradeMode="demo" ready commands={[]}
                  settings={SETTINGS} onSettings={vi.fn()} />)
    const r = render(ui(prefill))
    return { create, rerender: (pf: OrderPrefill | null) => r.rerender(ui(pf)) }
  }
  const PF: OrderPrefill = { accountId: 'ex1', symbol: 'XAUUSD', side: 'sell', type: 'limit', price: 4185.5, nonce: 1 }

  it('hanya mengisi tipe + harga; tidak ada perintah terkirim', async () => {
    const { create } = mount(PF)
    await waitFor(() => expect((screen.getByLabelText('Harga') as HTMLInputElement).value).toBe('4185.5'))
    expect(screen.getByRole('tab', { name: 'Limit' }).getAttribute('aria-selected')).toBe('true')
    expect(create).not.toHaveBeenCalled()
  })
  it('R1: prefill untuk simbol lain diabaikan', async () => {
    const { create } = mount({ ...PF, symbol: 'EURUSD' })
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    expect(screen.getByRole('tab', { name: 'Market' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.queryByLabelText('Harga')).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })
  it('R2: prefill salah sisi (Buy limit di atas ask) ditolak validasi, tidak terkirim', async () => {
    const { create } = mount({ ...PF, side: 'buy', type: 'limit', price: 4200, nonce: 2 })
    await waitFor(() => expect((screen.getByLabelText('Harga') as HTMLInputElement).value).toBe('4200'))
    await waitFor(() => expect(disabled(screen.getByLabelText('BUY'))).toBe(false))
    fireEvent.click(screen.getByLabelText('BUY'))
    expect(screen.getByRole('alert').textContent?.length).toBeGreaterThan(0)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })
  it('prefill yang sama (nonce sama) tidak diterapkan ulang setelah pengguna mengubah harga', async () => {
    const { rerender } = mount(PF)
    await waitFor(() => expect((screen.getByLabelText('Harga') as HTMLInputElement).value).toBe('4185.5'))
    fireEvent.change(screen.getByLabelText('Harga'), { target: { value: '4190' } })
    rerender({ ...PF })
    expect((screen.getByLabelText('Harga') as HTMLInputElement).value).toBe('4190')
  })
})
