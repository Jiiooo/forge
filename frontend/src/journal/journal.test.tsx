import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api', async () => {
  const actual = await vi.importActual<typeof import('../api')>('../api')
  const j = { trades: vi.fn(), stats: vi.fn(), exportUrl: vi.fn(() => '/x.csv'), syncStatus: vi.fn(), syncNow: vi.fn(), putNote: vi.fn(),
              files: vi.fn(), sltp: vi.fn(), fileUrl: (id: string) => `/f/${id}`, upload: vi.fn(), deleteFile: vi.fn() }
  const orderish = { createCommand: vi.fn() }
  return { ...actual, api: { ...orderish, journal: j }, live: { onJournalSynced: () => () => {} } }
})

import { api, ApiError, journalQuery, type Account, type JournalStats, type JournalTrade } from '../api'
import { DEFAULT_PREFS } from '../store'
import { JournalPage } from './JournalPage'
import { TradeDetail } from './TradeDetail'
import { DEFAULT_FILTER, toApiFilter } from './filters'
import { openInChartPrefs } from './openChart'

const J = (api as any).journal as Record<string, ReturnType<typeof vi.fn>>
const accounts = [{ id: 'a1', broker: 'Exness', login: 1111 }, { id: 'a2', broker: 'Exness', login: 2222 }] as unknown as Account[]

const summary = (over: Record<string, unknown> = {}) => ({
  count: 2, wins: 1, losses: 1, win_rate: 0.5, profit_factor: 1.5, net: 10, expectancy: 5, avg_r: 0.5, r_count: 1,
  max_drawdown: 3, max_drawdown_pct: 1.5, equity: [[1, 5], [2, 10]], ...over,
})
const groups = { symbol: [], hour: [], weekday: [], session: [] }
const stats = (cur: Record<string, unknown>): JournalStats => ({ tz: 'UTC', sessions: { asia: [0, 8], london: [7, 16], newyork: [12, 21] },
  currencies: Object.fromEntries(Object.entries(cur).map(([k, v]) => [k, { summary: v, groups }])) } as unknown as JournalStats)
const trade = (over: Partial<JournalTrade> = {}): JournalTrade => ({
  account_id: 'a1', position_id: 7, seq: 0, symbol: 'XAUUSD', side: 'buy', open_ms: 1_700_000_000_000, close_ms: 1_700_000_900_000,
  volume: 0.1, open_price: 2000, close_price: 2010, initial_sl: null, net: 12.5, r_multiple: null, source: 'manual', status: 'closed',
  note: '', tags: [], note_version: 0, files: 0, currency: 'USD', ...over })

const renderPage = (onOpenChart = vi.fn()) =>
  render(<JournalPage accounts={accounts} health={{}} onClose={() => {}} onOpenChart={onOpenChart} />)

beforeEach(() => {
  Object.values(J).forEach((f) => f.mockReset?.())
  J.exportUrl.mockReturnValue('/x.csv')
  J.syncStatus.mockResolvedValue({ accounts: [] })
  J.stats.mockResolvedValue(stats({ USD: summary() }))
  J.trades.mockResolvedValue({ trades: [trade()], next_cursor: null })
  J.files.mockResolvedValue({ files: [] })
  J.sltp.mockResolvedValue({ changes: [], compacted: false })
  localStorage.clear()
})
afterEach(cleanup)

describe('filter', () => {
  it('membentuk query accounts/from/to/tz/source/tag', async () => {
    const f = toApiFilter({ ...DEFAULT_FILTER, accounts: ['a1', 'a2'], period: 'custom', customFrom: '2026-01-01', customTo: '2026-01-31', source: 'bot', tag: 'fomo', symbol: 'XAUUSD' })
    const qs = new URLSearchParams(journalQuery(f, { tz: 'Asia/Jakarta' }))
    expect(qs.get('accounts')).toBe('a1,a2')
    expect(Number(qs.get('from'))).toBe(new Date(2026, 0, 1).getTime())
    expect(Number(qs.get('to'))).toBe(new Date(2026, 0, 31).getTime() + 86_400_000 - 1)
    expect(qs.get('tz')).toBe('Asia/Jakarta')
    expect([qs.get('source'), qs.get('tag'), qs.get('symbol')]).toEqual(['bot', 'fomo', 'XAUUSD'])
  })
  it('halaman memanggil stats dengan tz perangkat dan filter', async () => {
    renderPage()
    await waitFor(() => expect(J.stats).toHaveBeenCalled())
    const [f, tz] = J.stats.mock.calls[0]
    expect(tz).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone)
    expect(f.from).not.toBeNull()
  })
})

describe('strip ringkasan', () => {
  it('PF null tampil "—" dan net bertanda warna', async () => {
    J.stats.mockResolvedValue(stats({ USD: summary({ profit_factor: null, net: -20 }) }))
    renderPage()
    const strip = await screen.findByTestId('jr-strip')
    expect(strip.textContent).toContain('PF—')
    expect(screen.getByText('−20.00').className).toContain('down')
    expect(strip.textContent).toContain('dari 1 trade ber-R')
  })
  it('mata uang campuran → 2 strip', async () => {
    J.stats.mockResolvedValue(stats({ USD: summary(), USC: summary({ net: 100 }) }))
    renderPage()
    await waitFor(() => expect(screen.getAllByTestId('jr-strip')).toHaveLength(2))
  })
  it('net positif memakai kelas up', async () => {
    renderPage()
    await screen.findByTestId('jr-strip')
    expect(screen.getAllByText('+10.00')[0].className).toContain('up')
  })
})

describe('keadaan', () => {
  it('kosong: pesan + tombol Ubah periode', async () => {
    J.trades.mockResolvedValue({ trades: [], next_cursor: null })
    J.stats.mockResolvedValue(stats({}))
    renderPage()
    expect(await screen.findByText('Belum ada trade tertutup di periode ini')).toBeTruthy()
    fireEvent.click(screen.getByText('Ubah periode'))
    await waitFor(() => expect((screen.getByLabelText('Periode') as HTMLSelectElement).value).toBe('year'))
  })
  it('sinkron pertama menampilkan progres per akun, statistik tetap tampil', async () => {
    J.syncStatus.mockResolvedValue({ accounts: [{ account_id: 'a1', last_ms: null, last_run_ms: null, error: null, initial_done: false, progress_pct: 40, deals: 0 }] })
    renderPage()
    const bar = await screen.findByRole('progressbar', { name: /Sinkron Exness 1111/ })
    expect(bar.getAttribute('aria-valuenow')).toBe('40')
    expect(await screen.findByTestId('jr-strip')).toBeTruthy()
  })
  it('galat sinkron: banner + Coba lagi memanggil POST sync; 429 tampil pesan tunggu', async () => {
    J.syncStatus.mockResolvedValue({ accounts: [{ account_id: 'a1', last_ms: 1, last_run_ms: 1, error: 'MT5 mati', initial_done: true, progress_pct: 100, deals: 3 }] })
    J.syncNow.mockRejectedValue(new ApiError(429, 'coba lagi 20 dtk lagi'))
    renderPage()
    expect((await screen.findByRole('alert')).textContent).toContain('MT5 mati')
    fireEvent.click(screen.getByText('Coba lagi'))
    await waitFor(() => expect(J.syncNow).toHaveBeenCalledWith('a1'))
    expect(await screen.findByText(/Tunggu sebentar/)).toBeTruthy()
  })
})

describe('detail trade', () => {
  const setup = (t = trade()) => {
    const onChanged = vi.fn(), onOpenChart = vi.fn()
    render(<TradeDetail trade={t} accountName="Exness 1111" tagSuggestions={['fomo']} onClose={() => {}} onChanged={onChanged} onOpenChart={onOpenChart} />)
    return { onChanged, onOpenChart }
  }
  it('catatan 409 menampilkan pesan dan tidak menimpa teks', async () => {
    J.putNote.mockRejectedValue(new ApiError(409, 'konflik', { current: {} }))
    setup()
    const ta = screen.getByLabelText('Catatan trade') as HTMLTextAreaElement
    fireEvent.change(ta, { target: { value: 'tulisanku' } })
    fireEvent.click(screen.getByText('Simpan catatan'))
    expect((await screen.findByRole('status')).textContent).toContain('diubah di perangkat lain')
    expect(ta.value).toBe('tulisanku')
    expect(screen.getByText('Muat ulang')).toBeTruthy()
  })
  it('catatan tersimpan mengirim versi', async () => {
    J.putNote.mockResolvedValue({ note: 'x', tags: [], version: 1 })
    const { onChanged } = setup(trade({ note_version: 0 }))
    fireEvent.change(screen.getByLabelText('Catatan trade'), { target: { value: 'x' } })
    fireEvent.click(screen.getByText('Simpan catatan'))
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith({ note: 'x', tags: [], note_version: 1 }))
    expect(J.putNote).toHaveBeenCalledWith('a1', 7, 0, { note: 'x', tags: [], version: 0 })
  })
  it.each([[413, 'Maks 2 MB'], [415, 'File bukan PNG/JPEG'], [409, 'Maks 5 lampiran per trade']])('unggah galat %i tampil sebagai pesan', async (status, text) => {
    J.upload.mockRejectedValue(new ApiError(status, 'x'))
    setup()
    const file = new File([new Uint8Array(10)], 'a.png', { type: 'image/png' })
    fireEvent.change(screen.getByTestId('jr-file'), { target: { files: [file] } })
    expect((await screen.findByRole('alert')).textContent).toBe(text)
  })
  it('"Buka di chart" memanggil handler dengan trade', () => {
    const { onOpenChart } = setup()
    fireEvent.click(screen.getByText('Buka di chart'))
    expect(onOpenChart).toHaveBeenCalledWith(expect.objectContaining({ account_id: 'a1', symbol: 'XAUUSD' }))
  })
})

describe('buka di chart + tanpa order', () => {
  it('hanya mengubah akun dan simbol', () => {
    const p = { ...DEFAULT_PREFS, account: 'a1', perAccount: { a1: { symbol: 'EURUSD', tf: 'H1' as const } } }
    const r = openInChartPrefs(p, 'a2', 'XAUUSD')
    expect(r.account).toBe('a2')
    expect(r.perAccount.a2.symbol).toBe('XAUUSD')
    expect(r.perAccount.a1).toEqual(p.perAccount.a1)
  })
  it('halaman Jurnal tidak me-render komponen order dan tidak memanggil API order', async () => {
    const { container } = renderPage()
    await screen.findByTestId('jr-strip')
    fireEvent.click(await screen.findByText('XAUUSD'))
    expect(container.querySelector('.order-panel')).toBeNull()
    expect(screen.queryByText(/^(Buy|Sell) (Market|Limit|Stop)/i)).toBeNull()
    expect((api as any).createCommand).not.toHaveBeenCalled()
  })
})

describe('T15B-1 riwayat SL/TP dan disiplin', () => {
  const ch = (o: Record<string, unknown>) => ({ id: 1, time_ms: 1_700_000_000_000, sl: 1990, tp: 2020, prev_sl: null, prev_tp: null, source: 'awal', client_id: null, exact: 1, compacted: 0, ...o })
  const detail = () => render(<TradeDetail trade={trade({ sl_widened: 1 })} accountName="Exness 1111" tagSuggestions={[]} onClose={() => {}} onChanged={() => {}} onOpenChart={() => {}} />)

  it('menampilkan riwayat, sumber, dan label tidak pasti/dipadatkan', async () => {
    J.sltp.mockResolvedValue({ changes: [ch({}), ch({ id: 2, prev_sl: 1990, sl: 1980, source: 'luar', exact: 0 })], compacted: true })
    detail()
    expect(await screen.findByText('Luar')).toBeTruthy()
    expect(screen.getByText('Awal')).toBeTruthy()
    expect(screen.getByText('SL 1990 → 1980')).toBeTruthy()
    expect(screen.getByText('waktu tidak pasti (server mati)')).toBeTruthy()
    expect(screen.getByText('riwayat dipadatkan')).toBeTruthy()
    expect(screen.getByText('SL dilebarkan')).toBeTruthy()
  })
  it('riwayat kosong menampilkan pesan', async () => {
    detail()
    expect(await screen.findByText(/Belum ada riwayat/)).toBeTruthy()
  })
  it('filter disiplin masuk query dan statistik tampil', async () => {
    J.stats.mockResolvedValue({ ...stats({ USD: summary() }), discipline: { sl_widened: 3, sl_to_be: 2 } })
    renderPage()
    expect((await screen.findByTestId('jr-discipline')).textContent).toContain('SL dilebarkan 3 trade')
    fireEvent.click(screen.getByLabelText('Hanya SL dilebarkan'))
    await waitFor(() => expect(J.stats.mock.calls.some((c) => c[0].slWidened === true)).toBe(true))
    const qs = new URLSearchParams(journalQuery({ slWidened: true, slToBe: true }))
    expect([qs.get('sl_widened'), qs.get('sl_to_be')]).toEqual(['true', 'true'])
  })
})
