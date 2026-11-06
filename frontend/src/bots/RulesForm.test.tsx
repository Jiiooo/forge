import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { BotListing, BotRow } from '../api'

const h = vi.hoisted(() => ({
  api: {
    bots: {
      list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), start: vi.fn(), pause: vi.fn(), events: vi.fn(),
      kill: vi.fn(), setKill: vi.fn(), closePositions: vi.fn(), allowReal: vi.fn(), unblock: vi.fn(), preview: vi.fn(),
    },
  },
}))
vi.mock('../api', () => ({ api: h.api }))

import { BotsTab } from './BotsTab'
import { buildParams, describeBot, emptyRules, newDraft, rulesFromParams } from './botRules'

const LIM = { lot_max: 0.1, risk_pct: 1, daily_loss_pct: 3, max_positions: 3 }
const rulesParams = {
  entry_buy: [
    { type: 'MT5_MACD', inputs: { fast: 12, slow: 26, signal: 9, price: 'CLOSE' }, buffer: 'MAIN', op: 'cross_buffer', dir: 'up', other: { buffer: 'SIGNAL' } },
    { type: 'MT5_RSI', inputs: { period: 14, price: 'CLOSE' }, buffer: 'RSI', op: 'above_value', value: 50 },
  ],
  sl: { kind: 'atr', period: 14, mult: 1.5 }, exit_on_opposite: true,
}
const bot = (over: Partial<BotRow> = {}): BotRow => ({
  id: 'abc123', strategy: 'indicator_rules', account_id: 'a1', symbol: 'XAUUSD', tf: 'M5', params: rulesParams,
  limits: LIM, state: 'STOPPED', state_reason: '', updated_at: 1, resuming: false, open_count: 0, pnl_today: null, ...over,
})
const listing = (bots: BotRow[]): BotListing => ({
  bots, killed: false, defaults: { limits: LIM, strategies: { sma_cross: { fast: 9, slow: 21 }, indicator_rules: { exit_on_opposite: false, tp: null } } },
})

beforeEach(() => {
  Object.values(h.api.bots).forEach((f) => f.mockReset())
  h.api.bots.events.mockResolvedValue({ events: [] })
})
afterEach(() => cleanup())

describe('botRules (murni)', () => {
  it('0 kondisi ditolak', () => {
    expect(buildParams(emptyRules()).error).toMatch(/minimal satu kondisi/)
  })
  it('bentuk parameter sesuai backend', () => {
    const r = emptyRules()
    r.buy = [newDraft('MT5_RSI')]
    r.buy[0] = { ...r.buy[0], op: 'above_value', value: '50' }
    r.exitOpposite = true
    const { params, error } = buildParams(r)
    expect(error).toBeNull()
    expect(params).toEqual({
      entry_buy: [{ type: 'MT5_RSI', inputs: { period: 14, price: 'CLOSE' }, buffer: expect.any(String), op: 'above_value', value: 50 }],
      sl: { kind: 'atr', period: 14, mult: 1.5 }, exit_on_opposite: true,
    })
  })
  it('SL jarak harga + TP; nilai salah ditolak', () => {
    const r = emptyRules()
    r.sell = [{ ...newDraft('MT5_RSI'), op: 'below_value', value: '50' }]
    r.sl = { kind: 'price', period: '14', mult: '1.5', dist: '2,5' }
    r.tp = { kind: 'atr', period: '14', mult: '3', dist: '' }
    expect(buildParams(r).params).toMatchObject({ sl: { kind: 'price', dist: 2.5 }, tp: { kind: 'atr', period: 14, mult: 3 } })
    r.sl.dist = ''
    expect(buildParams(r).error).toMatch(/SL/)
  })
  it('parameter bertingkat bolak-balik tidak rusak', () => {
    const { params } = buildParams(rulesFromParams(rulesParams))
    expect(params).toEqual(expect.objectContaining({ sl: rulesParams.sl, exit_on_opposite: true }))
    expect((params!.entry_buy as unknown[])[0]).toMatchObject({ op: 'cross_buffer', dir: 'up', other: { buffer: 'SIGNAL' } })
    expect((params!.entry_buy as unknown[])[1]).toMatchObject({ op: 'above_value', value: 50 })
  })
  it('ringkasan bot', () => {
    const s = describeBot('indicator_rules', rulesParams)!
    expect(s).toContain('Beli: ')
    expect(s).toContain(' DAN ')
    expect(s).toContain('SL 1.5×ATR(14)')
    expect(s).toContain('tutup saat berlawanan')
    expect(describeBot('sma_cross', { fast: 9 })).toBeNull()
  })
})

describe('form indicator_rules di tab Bot', () => {
  it('maksimal 2 kondisi per sisi, 0 kondisi ditolak di UI', async () => {
    h.api.bots.list.mockResolvedValue(listing([]))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.change(await screen.findByLabelText('Strategi'), { target: { value: 'indicator_rules' } })
    fireEvent.click(screen.getByText('Buat bot'))
    expect((await screen.findByRole('alert')).textContent).toMatch(/minimal satu kondisi/)
    expect(h.api.bots.create).not.toHaveBeenCalled()
    const add = screen.getByText('Tambah kondisi Beli') as HTMLButtonElement
    fireEvent.click(add); fireEvent.click(add)
    expect(add.disabled).toBe(true)
    expect(screen.getAllByRole('group', { name: /^Beli kondisi/ })).toHaveLength(2)
  })

  it('buat bot mengirim parameter bentuk backend', async () => {
    h.api.bots.list.mockResolvedValue(listing([]))
    h.api.bots.create.mockResolvedValue({ bot: bot() })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.change(await screen.findByLabelText('Strategi'), { target: { value: 'indicator_rules' } })
    fireEvent.click(screen.getByText('Tambah kondisi Beli'))
    fireEvent.change(screen.getByLabelText('Nilai Beli kondisi 1'), { target: { value: '50' } })
    fireEvent.click(screen.getByText('Buat bot'))
    await waitFor(() => expect(h.api.bots.create).toHaveBeenCalled())
    const arg = h.api.bots.create.mock.calls[0][0]
    expect(arg.strategy).toBe('indicator_rules')
    expect(arg.params.entry_buy).toHaveLength(1)
    expect(arg.params.entry_sell).toBeUndefined()
    expect(arg.params.sl).toEqual({ kind: 'atr', period: 14, mult: 1.5 })
    expect(arg.params.exit_on_opposite).toBe(false)
    expect(arg.limits).toEqual(LIM)
  })

  it('pratinjau menampilkan 20 baris, konflik, dan peringatan pemanasan', async () => {
    h.api.bots.list.mockResolvedValue(listing([]))
    const entries = Array.from({ length: 20 }, (_, i) => ({
      t: 1_700_000_000_000 + i * 300_000, conflict: i === 3,
      intents: i === 5 ? [{ action: 'open', side: 'buy', sl: 1.1, tp: null }] : i === 6 ? [{ action: 'close', side: 'sell', sl: null, tp: null }] : [],
    }))
    h.api.bots.preview.mockResolvedValue({ entries, warmup_ok: false, min_bars: 300, bars: 120 })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.change(await screen.findByLabelText('Strategi'), { target: { value: 'indicator_rules' } })
    fireEvent.click(screen.getByText('Tambah kondisi Beli'))
    fireEvent.change(screen.getByLabelText('Nilai Beli kondisi 1'), { target: { value: '50' } })
    fireEvent.click(screen.getByText('Pratinjau'))
    const box = await screen.findByLabelText('Hasil pratinjau')
    expect(box.querySelectorAll('tr')).toHaveLength(20)
    expect(box.textContent).toContain('sinyal bertentangan')
    expect(box.textContent).toContain('Beli · SL 1.1')
    expect(box.textContent).toContain('Tutup jual')
    expect(box.textContent).toContain('Data pemanasan kurang')
    expect(h.api.bots.preview.mock.calls[0][0]).toMatchObject({ strategy: 'indicator_rules', account_id: 'a1', symbol: 'XAUUSD', tf: 'M5' })
    expect(h.api.bots.create).not.toHaveBeenCalled()
  })

  it('galat 422 dari pratinjau tampil apa adanya', async () => {
    h.api.bots.list.mockResolvedValue(listing([]))
    h.api.bots.preview.mockRejectedValue(new Error('entry_buy harus berisi 1–2 kondisi'))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.change(await screen.findByLabelText('Strategi'), { target: { value: 'indicator_rules' } })
    fireEvent.click(screen.getByText('Tambah kondisi Beli'))
    fireEvent.change(screen.getByLabelText('Nilai Beli kondisi 1'), { target: { value: '50' } })
    fireEvent.click(screen.getByText('Pratinjau'))
    expect((await screen.findByRole('alert')).textContent).toContain('entry_buy harus berisi')
  })

  it('daftar menampilkan ringkasan; ubah mengirim parameter bertingkat utuh', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot()]))
    h.api.bots.update.mockResolvedValue({ bot: bot() })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    expect((await screen.findByTestId('bot-summary')).textContent).toContain('SL 1.5×ATR(14)')
    fireEvent.click(screen.getByText('Parameter'))
    fireEvent.change(screen.getByLabelText('Kali ATR SL'), { target: { value: '2' } })
    fireEvent.click(screen.getByText('Simpan parameter'))
    await waitFor(() => expect(h.api.bots.update).toHaveBeenCalled())
    const [id, body] = h.api.bots.update.mock.calls[0]
    expect(id).toBe('abc123')
    expect(body.params.sl).toEqual({ kind: 'atr', period: 14, mult: 2 })
    expect(body.params.entry_buy).toEqual(rulesParams.entry_buy.map((c) => expect.objectContaining({ type: c.type, op: c.op, buffer: c.buffer })))
    expect(body.params.entry_buy[0].other).toEqual({ buffer: 'SIGNAL' })
    expect(body.params.exit_on_opposite).toBe(true)
  })

  it('sma_cross tetap memakai form angka datar', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot({ strategy: 'sma_cross', params: { fast: 9, slow: 21 } })]))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.click(await screen.findByText('Parameter'))
    expect((screen.getByLabelText('SMA cepat bot abc123') as HTMLInputElement).value).toBe('9')
    expect(screen.queryByText('Tambah kondisi Beli')).toBeNull()
    expect(screen.queryByTestId('bot-summary')).toBeNull()
  })
})
