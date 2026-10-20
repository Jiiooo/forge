import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { api, live, type CockpitRow, type Command } from '../api'
import { CockpitPanel, OpenRiskBar } from './CockpitPanel'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const row = (id: string, over: Partial<CockpitRow> = {}): CockpitRow => ({
  account_id: id, label: `${id} · Exness`, broker_symbol: 'BTCUSD', entry: 70000, lot: 0.01, risk_usd: 10,
  risk_pct_real: 0.1, margin: 35, free_margin_after: 9965, spread_points: 12, blocked: null, ...over,
})
const cmd = (cid: string, status: Command['status'] = 'FILLED', text: string | null = null): Command => ({
  client_id: cid, account_id: 'x', kind: 'open', request: {}, status, created_at: 1, finished_at: null, retcode: null,
  retcode_text: text, order_ticket: null, deal_ticket: null, position_ticket: null, filled_volume: null, candidates: [], resolved_by: null,
})

function setup(rows: CockpitRow[]) {
  vi.spyOn(live, 'onTrade').mockReturnValue(() => {})
  vi.spyOn(live, 'onResync').mockReturnValue(() => {})
  vi.spyOn(api, 'cockpitOpenRisk').mockResolvedValue({ accounts: [], total_usd: 0 })
  vi.spyOn(api, 'symbolMap').mockResolvedValue({ rows: [{ broker_symbol: 'BTCUSD', canonical: 'BTCUSD', status: 'confirmed' }], ambiguous: [] })
  const idea = { canonical: 'BTCUSD', side: 'buy' as const, entry_type: 'market' as const, sl: 69000, tp: 71000, risk: { pct: 1 } }
  vi.spyOn(api, 'cockpitPreview').mockResolvedValue({ idea, accounts: rows })
  const create = vi.spyOn(api, 'createCommand').mockImplementation(async (cid) => ({ command: cmd(cid), created: true }))
  render(<CockpitPanel accountId="a1" />)
  return { create }
}

async function calc() {
  await screen.findByDisplayValue('BTCUSD')
  fireEvent.change(screen.getByLabelText('SL'), { target: { value: '69000' } })
  fireEvent.click(screen.getByText('Hitung'))
  await screen.findByText('a1 · Exness')
}

async function calcAndCheck(ids: string[]) {
  await calc()
  for (const id of ids) fireEvent.click(screen.getByLabelText(`Pilih ${id}`))
}

describe('CockpitPanel', () => {
  it('baris blocked tidak bisa dicentang dan menampilkan alasan', async () => {
    setup([row('a1'), row('r1', { blocked: 'akun REAL diblokir', lot: null })])
    await calc()
    fireEvent.click(screen.getByLabelText('Pilih a1'))
    expect((screen.getByLabelText('Pilih r1') as HTMLInputElement).disabled).toBe(true)
    expect((screen.getByLabelText('Pilih a1') as HTMLInputElement).disabled).toBe(false)
    expect(screen.getByText(/akun REAL diblokir/)).toBeTruthy()
    expect(screen.getByText('Kirim ke 1 akun')).toBeTruthy()
  })

  it('konfirmasi satu baris per akun; kirim memanggil /commands sekali per akun dengan client_id berbeda', async () => {
    const { create } = setup([row('a1'), row('a2')])
    await calcAndCheck(['a1', 'a2'])
    fireEvent.click(screen.getByText('Kirim ke 2 akun'))
    expect(screen.getByTestId('confirm-a1')).toBeTruthy()
    expect(screen.getByTestId('confirm-a2')).toBeTruthy()
    fireEvent.click(screen.getByText('Konfirmasi semua yang dicentang'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    const [c1, c2] = create.mock.calls
    expect(c1[0]).not.toBe(c2[0])
    expect([c1[1], c2[1]].sort()).toEqual(['a1', 'a2'])
    expect(c1[2]).toBe('open')
    expect(c1[3]).toMatchObject({ symbol: 'BTCUSD', side: 'buy', type: 'market', volume: 0.01, sl: 69000, tp: 71000 })
    await waitFor(() => expect(screen.getAllByText(/Terkirim/).length).toBe(2))
  })

  it('satu akun gagal: akun lain tetap tampil hasilnya, tanpa retry otomatis', async () => {
    const { create } = setup([row('a1'), row('a2')])
    create.mockImplementation(async (cid, acc) => {
      if (acc === 'a1') throw new TypeError('network')
      return { command: cmd(cid), created: true }
    })
    await calcAndCheck(['a1', 'a2'])
    fireEvent.click(screen.getByText('Kirim ke 2 akun'))
    fireEvent.click(screen.getByText('Konfirmasi semua yang dicentang'))
    await waitFor(() => expect(within(screen.getByTestId('confirm-a1')).getByText(/Gagal/)).toBeTruthy())
    expect(within(screen.getByTestId('confirm-a2')).getByText(/Terkirim/)).toBeTruthy()
    expect(create).toHaveBeenCalledTimes(2)  // a1 hanya sekali: tidak ada retry otomatis
  })

  it('ditekan ulang pada baris yang gagal memakai client_id yang sama', async () => {
    const { create } = setup([row('a1')])
    create.mockImplementationOnce(async () => { throw new TypeError('network') })
    await calcAndCheck(['a1'])
    fireEvent.click(screen.getByText('Kirim ke 1 akun'))
    fireEvent.click(screen.getByLabelText('Konfirmasi a1'))
    await waitFor(() => expect(screen.getByText(/Gagal/)).toBeTruthy())
    fireEvent.click(screen.getByLabelText('Konfirmasi a1'))
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2))
    expect(create.mock.calls[0][0]).toBe(create.mock.calls[1][0])
  })

  it('tombol terkunci selama mengirim', async () => {
    const { create } = setup([row('a1'), row('a2')])
    let release: (c: Command) => void = () => {}
    create.mockImplementationOnce(() => new Promise((res) => { release = (c) => res({ command: c, created: true }) }))
    await calcAndCheck(['a1', 'a2'])
    fireEvent.click(screen.getByText('Kirim ke 2 akun'))
    fireEvent.click(screen.getByLabelText('Konfirmasi a1'))
    await waitFor(() => expect((screen.getByLabelText('Konfirmasi a2') as HTMLButtonElement).disabled).toBe(true))
    expect((screen.getByLabelText('Konfirmasi a1') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByRole('button', { name: 'Mengirim…' }) as HTMLButtonElement).disabled).toBe(true)
    release(cmd('x'))
    await waitFor(() => expect((screen.getByLabelText('Konfirmasi a2') as HTMLButtonElement).disabled).toBe(false))
    expect(create).toHaveBeenCalledTimes(1)
  })
})

describe('CockpitPanel: centang dan preview basi', () => {
  it('tidak ada akun tercentang setelah Hitung', async () => {
    setup([row('a1'), row('a2')])
    await calc()
    expect((screen.getByLabelText('Pilih a1') as HTMLInputElement).checked).toBe(false)
    expect((screen.getByLabelText('Pilih a2') as HTMLInputElement).checked).toBe(false)
    expect((screen.getByText('Kirim ke 0 akun') as HTMLButtonElement).disabled).toBe(true)
  })

  it('setelah 60 dtk tombol kirim dan konfirmasi terkunci dengan pesan hitung ulang', async () => {
    setup([row('a1')])
    let staleTimer: () => void = () => {}
    const real = window.setTimeout.bind(window)
    vi.spyOn(window, 'setTimeout').mockImplementation(((fn: () => void, ms?: number, ...a: unknown[]) => {
      if (ms === 60_000) { staleTimer = fn; return 0 }
      return real(fn, ms, ...a)
    }) as typeof window.setTimeout)
    await calc()
    fireEvent.click(screen.getByLabelText('Pilih a1'))
    fireEvent.click(screen.getByText('Kirim ke 1 akun'))
    expect((screen.getByLabelText('Konfirmasi a1') as HTMLButtonElement).disabled).toBe(false)
    act(() => { staleTimer() })  // timer 60 dtk milik preview ini dipicu langsung
    expect(screen.getAllByText(/Hitung ulang: harga\/lot sudah lebih dari 60 detik/).length).toBeGreaterThan(0)
    expect((screen.getByLabelText('Konfirmasi a1') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByText('Konfirmasi semua yang dicentang') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByText('Tutup'))
    expect((screen.getByText('Kirim ke 1 akun') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('OpenRiskBar', () => {
  it('menandai posisi tanpa SL sebagai risiko tak terbatas', async () => {
    vi.spyOn(live, 'onTrade').mockReturnValue(() => {})
    vi.spyOn(live, 'onResync').mockReturnValue(() => {})
    vi.spyOn(api, 'cockpitOpenRisk').mockResolvedValue({
      total_usd: 100, accounts: [{ account_id: 'a1', label: 'a1', currency: 'USD', risk_usd: 100, no_sl_count: 1, ready: true,
        items: [] }],
    })
    render(<OpenRiskBar />)
    expect(await screen.findByText(/1 tanpa SL \(risiko tak terbatas\)/)).toBeTruthy()
  })
})
