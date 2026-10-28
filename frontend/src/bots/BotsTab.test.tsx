import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { BotListing, BotRow } from '../api'

const h = vi.hoisted(() => ({
  api: {
    bots: {
      list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn(), start: vi.fn(), pause: vi.fn(), events: vi.fn(),
      kill: vi.fn(), setKill: vi.fn(), closePositions: vi.fn(), allowReal: vi.fn(), unblock: vi.fn(),
    },
  },
}))
vi.mock('../api', () => ({ api: h.api }))

import { BotsTab } from './BotsTab'
import { KillSwitch } from './KillSwitch'

const bot = (over: Partial<BotRow> = {}): BotRow => ({
  id: 'abc123', strategy: 'sma_cross', account_id: 'a1', symbol: 'XAUUSD', tf: 'M5', params: { fast: 9 },
  limits: { lot_max: 0.1, risk_pct: 1, daily_loss_pct: 3, max_positions: 3 }, state: 'STOPPED', state_reason: '',
  updated_at: 1, resuming: false, open_count: 0, pnl_today: null, ...over,
})
const listing = (bots: BotRow[], killed = false): BotListing => ({
  bots, killed,
  defaults: { limits: { lot_max: 0.1, risk_pct: 1, daily_loss_pct: 3, max_positions: 3 }, strategies: { sma_cross: { fast: 9, slow: 21 } } },
})

beforeEach(() => {
  Object.values(h.api.bots).forEach((f) => f.mockReset())
  h.api.bots.events.mockResolvedValue({ events: [] })
})
afterEach(() => cleanup())

describe('BotsTab', () => {
  it('menampilkan state, alasan, dan P/L hari ini', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot({
      state: 'HALTED_DAILY_LOSS', state_reason: 'Batas rugi harian tercapai; lanjut otomatis di hari broker berikutnya',
      pnl_today: { realized: -310, floating: -20, total: -330, day: 1 },
    })]))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    expect(await screen.findByText('Berhenti: rugi harian')).toBeTruthy()
    expect(screen.getByText(/lanjut otomatis di hari broker berikutnya/)).toBeTruthy()
    expect(screen.getByText('-330.00')).toBeTruthy()
    expect(screen.queryByText('Mulai')).toBeNull()                 // HALTED tidak bisa dimulai manual
    expect(screen.queryByText('Jeda')).toBeNull()
  })

  it('Mulai memanggil API start; RUNNING menampilkan Jeda', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot()]))
    h.api.bots.start.mockResolvedValue({ bot: bot({ state: 'RUNNING' }) })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    const mulai = await screen.findByText('Mulai')
    h.api.bots.list.mockResolvedValue(listing([bot({ state: 'RUNNING' })]))      // daftar setelah start
    fireEvent.click(mulai)
    await waitFor(() => expect(h.api.bots.start).toHaveBeenCalledWith('abc123'))
    h.api.bots.pause.mockResolvedValue({ bot: bot({ state: 'PAUSED' }) })
    fireEvent.click(await screen.findByText('Jeda'))
    await waitFor(() => expect(h.api.bots.pause).toHaveBeenCalledWith('abc123'))
  })

  it('galat dari server (mis. 409) ditampilkan', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot()]))
    h.api.bots.start.mockRejectedValue(new Error('Akun bukan demo (real); bot diblokir'))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.click(await screen.findByText('Mulai'))
    expect((await screen.findByRole('alert')).textContent).toContain('Akun bukan demo')
  })

  it('batas terisi nilai bawaan/aktual dan disimpan', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot()]))
    h.api.bots.update.mockResolvedValue({ bot: bot() })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.click(await screen.findByText('Batas'))
    const risk = screen.getByLabelText('Risiko/order % bot abc123') as HTMLInputElement
    expect(risk.value).toBe('1')
    expect((screen.getByLabelText('Lot maks bot abc123') as HTMLInputElement).value).toBe('0.1')
    fireEvent.change(risk, { target: { value: '2' } })
    fireEvent.click(screen.getByText('Simpan batas'))
    await waitFor(() => expect(h.api.bots.update).toHaveBeenCalledWith('abc123', {
      limits: { lot_max: 0.1, risk_pct: 2, daily_loss_pct: 3, max_positions: 3 },
    }))
  })

  it('Tutup posisi bot butuh konfirmasi', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot({ state: 'RUNNING', open_count: 2 })]))
    h.api.bots.closePositions.mockResolvedValue({ sent: [{ client_id: 'x', ticket: 1 }], failed: [] })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    fireEvent.click(await screen.findByText('Tutup posisi bot'))
    expect(h.api.bots.closePositions).not.toHaveBeenCalled()       // belum dikonfirmasi
    fireEvent.click(await screen.findByText('Tutup posisi'))
    await waitFor(() => expect(h.api.bots.closePositions).toHaveBeenCalledWith('abc123'))
  })

  it('bot baru dibuat dengan bawaan rem dan simbol/TF chart', async () => {
    h.api.bots.list.mockResolvedValue(listing([]))
    h.api.bots.create.mockResolvedValue({ bot: bot() })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M15" />)
    fireEvent.click(await screen.findByText('Buat bot'))
    await waitFor(() => expect(h.api.bots.create).toHaveBeenCalledWith({
      strategy: 'sma_cross', account_id: 'a1', symbol: 'XAUUSD', tf: 'M15', params: { fast: 9, slow: 21 },
      limits: { lot_max: 0.1, risk_pct: 1, daily_loss_pct: 3, max_positions: 3 },
    }))
  })

  it('saklar mati aktif menampilkan peringatan', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot()], true))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    expect((await screen.findByRole('alert')).textContent).toContain('Saklar mati aktif')
  })
})

describe('KillSwitch (Matikan semua bot)', () => {
  it('menyala → Matikan semua bot → status MATI → Nyalakan bot', async () => {
    h.api.bots.kill.mockResolvedValue({ killed: false })
    h.api.bots.setKill.mockImplementation(async (k: boolean) => ({ killed: k }))
    render(<KillSwitch />)
    expect((await screen.findByRole('status')).textContent).toBe('Bot menyala')
    fireEvent.click(screen.getByText('Matikan semua bot'))
    await waitFor(() => expect(h.api.bots.setKill).toHaveBeenCalledWith(true))
    expect((await screen.findByRole('status')).textContent).toBe('Bot MATI')
    fireEvent.click(screen.getByText('Nyalakan bot'))
    await waitFor(() => expect(h.api.bots.setKill).toHaveBeenLastCalledWith(false))
    expect((await screen.findByRole('status')).textContent).toBe('Bot menyala')
  })

  describe('form Parameter', () => {
    it('tampil dengan nilai aktual dan disimpan lewat update', async () => {
      h.api.bots.list.mockResolvedValue(listing([bot({ params: { fast: 9, slow: 21, atr: 14, sl_atr: 1.5, tp_atr: 3 } })]))
      h.api.bots.update.mockResolvedValue({ bot: bot() })
      render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
      fireEvent.click(await screen.findByText('Parameter'))
      const fast = screen.getByLabelText('SMA cepat bot abc123') as HTMLInputElement
      expect(fast.value).toBe('9')
      expect(screen.queryByLabelText(/risk_pct/)).toBeNull()
      fireEvent.change(fast, { target: { value: '5' } })
      fireEvent.click(screen.getByText('Simpan parameter'))
      await waitFor(() => expect(h.api.bots.update).toHaveBeenCalledWith('abc123', {
        params: { fast: 5, slow: 21, atr: 14, sl_atr: 1.5, tp_atr: 3 },
      }))
    })

    it('galat validasi server ditampilkan', async () => {
      h.api.bots.list.mockResolvedValue(listing([bot()]))
      h.api.bots.update.mockRejectedValue(new Error('fast harus lebih kecil dari slow'))
      render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
      fireEvent.click(await screen.findByText('Parameter'))
      fireEvent.click(screen.getByText('Simpan parameter'))
      expect((await screen.findByRole('alert')).textContent).toContain('fast harus lebih kecil dari slow')
    })

    it('parameter bawaan terlihat saat membuat bot', async () => {
      h.api.bots.list.mockResolvedValue(listing([]))
      render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
      expect((await screen.findByText(/Parameter bawaan/)).textContent).toContain('SMA cepat 9')
    })
  })
})


describe('bot di akun REAL (T7A-5)', () => {
  it('banner REAL, saklar bot butuh ketik id', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot({ mode: 'real', allow_real: false })]))
    h.api.bots.allowReal.mockResolvedValue({ bot: bot({ mode: 'real', allow_real: true }) })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" realAccount />)
    expect((await screen.findAllByText(/REAL/)).length).toBeGreaterThan(0)
    expect(screen.queryByText('Buka blokir')).toBeNull()
    fireEvent.click(await screen.findByText('Izinkan bot di real'))
    const go = screen.getAllByText('Izinkan bot di real').pop() as HTMLButtonElement
    expect(go.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Ketik id bot'), { target: { value: 'abc123' } })
    expect(go.disabled).toBe(false)
    fireEvent.click(go)
    await waitFor(() => expect(h.api.bots.allowReal).toHaveBeenCalledWith('abc123', true, 'abc123'))
  })

  it('bot demo tidak punya saklar real', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot({ mode: 'demo' })]))
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" />)
    await screen.findByText('Mulai')
    expect(screen.queryByText('Izinkan bot di real')).toBeNull()
  })

  it('BLOCKED_REAL dengan saklar menyala menampilkan Buka blokir', async () => {
    h.api.bots.list.mockResolvedValue(listing([bot({ mode: 'real', allow_real: true, state: 'BLOCKED_REAL' })]))
    h.api.bots.unblock.mockResolvedValue({ bot: bot() })
    render(<BotsTab accountId="a1" symbol="XAUUSD" tf="M5" realAccount />)
    fireEvent.click(await screen.findByText('Buka blokir'))
    await waitFor(() => expect(h.api.bots.unblock).toHaveBeenCalledWith('abc123'))
  })
})
