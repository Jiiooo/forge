// T5-6: alert indikator di dialog, alert pada gambar (menu gambar + dialog), ringkasan di tab Alert.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { AlertRow } from '../api'

const h = vi.hoisted(() => {
  class ApiError extends Error {
    status: number
    constructor(status: number, message: string) { super(message); this.status = status }
  }
  return {
    ApiError,
    api: {
      alerts: { list: vi.fn(), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
      templates: { list: vi.fn().mockResolvedValue({ templates: [] }), save: vi.fn(), remove: vi.fn() },
    },
    live: { subscribeQuotes: () => () => {} },
  }
})
vi.mock('../api', () => ({
  api: h.api, live: h.live, ApiError: h.ApiError,
  TIMEFRAMES: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
}))

import { AlertDialog } from './AlertDialog'
import { AlertsTab } from './AlertsTab'
import { DrawingAlertDialog } from './DrawingAlertDialog'
import { alertLinesFor, alertSummary, checkIndicator } from './alertLines'
import { FloatingProps } from '../drawing/FloatingProps'
import type { DrawingsApi } from '../drawing/useDrawings'

const row = (over: Partial<AlertRow> = {}): AlertRow => ({
  id: 'alert0001', account_id: 'ex1', symbol: 'BTCUSD', cond: 'cross', price: 100, ref_side: -1, message: '', status: 'active',
  version: 1, created_at: 1_000, updated_at: 1_000, fired_at: null, fired_price: null, kind: 'price', ref: null, ...over })
const drawingRef = (over: Record<string, unknown> = {}) =>
  ({ drawing_id: 'd1d1d1d1', tool: 'trendline', tf: 'M15', points: [], line: 'main', ...over }) as AlertRow['ref']

beforeEach(() => { h.api.alerts.create.mockResolvedValue({ alert: row(), created: true }) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('alertLines T5-6 (murni)', () => {
  it('garis alert di chart hanya untuk alert harga', () => {
    const lines = alertLinesFor([row(), row({ id: 'g', kind: 'drawing', ref: drawingRef() }),
                                 row({ id: 'i', kind: 'indicator', ref: { ind: 'sma', n: 20, tf: 'H1' } })], 'BTCUSD', true)
    expect(lines.map((l) => l.id)).toEqual(['alert0001'])
  })

  it('ringkasan: gambar, kanal, RSI, MA', () => {
    expect(alertSummary(row())).toBeNull()
    expect(alertSummary(row({ kind: 'drawing', ref: drawingRef() }))).toBe('Trendline · M15')
    expect(alertSummary(row({ kind: 'drawing', ref: drawingRef({ tool: 'parallel', line: 'upper' }) }))).toBe('Kanal paralel (garis atas) · M15')
    expect(alertSummary(row({ kind: 'indicator', cond: 'down', ref: { ind: 'rsi', n: 14, tf: 'H1', value: 30 } }))).toBe('RSI(14) H1 < 30')
    expect(alertSummary(row({ kind: 'indicator', cond: 'up', ref: { ind: 'sma', n: 20, tf: 'H1' } }))).toBe('SMA(20) H1 · harga naik di atas')
  })

  it('validasi indikator: periode 2–500, RSI wajib nilai 0–100', () => {
    expect(checkIndicator({ ind: 'sma', n: '1', tf: 'H1', value: '' }, '').error).toBeTruthy()
    expect(checkIndicator({ ind: 'sma', n: '501', tf: 'H1', value: '' }, '').error).toBeTruthy()
    expect(checkIndicator({ ind: 'rsi', n: '14', tf: 'H1', value: '' }, '').error).toBeTruthy()
    expect(checkIndicator({ ind: 'rsi', n: '14', tf: 'H1', value: '101' }, '').error).toBeTruthy()
    expect(checkIndicator({ ind: 'rsi', n: '14', tf: 'H1', value: '30' }, '')).toEqual({ ref: { ind: 'rsi', n: 14, tf: 'H1', value: 30 }, error: null })
    expect(checkIndicator({ ind: 'ema', n: '20', tf: 'M5', value: '' }, '').ref).toEqual({ ind: 'ema', n: 20, tf: 'M5' })
  })
})

describe('AlertDialog: pilihan jenis', () => {
  it('jenis Indikator → POST kind indicator dengan ref', async () => {
    const onCreated = vi.fn()
    render(<AlertDialog accountId="ex1" symbol="BTCUSD" label="BTCUSD" digits={2} onClose={vi.fn()} onCreated={onCreated} />)
    fireEvent.change(screen.getByLabelText('Jenis alert'), { target: { value: 'indicator' } })
    expect(screen.queryByLabelText('Harga alert')).toBeNull()
    fireEvent.change(screen.getByLabelText('Kondisi alert'), { target: { value: 'down' } })
    fireEvent.change(screen.getByLabelText('Nilai RSI'), { target: { value: '30' } })
    fireEvent.click(screen.getByText('Buat alert'))
    await waitFor(() => expect(h.api.alerts.create).toHaveBeenCalledTimes(1))
    expect(h.api.alerts.create.mock.calls[0][0]).toMatchObject({
      account_id: 'ex1', symbol: 'BTCUSD', cond: 'down', kind: 'indicator', ref: { ind: 'rsi', n: 14, tf: 'H1', value: 30 } })
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
  })

  it('periode tidak valid menonaktifkan tombol', () => {
    render(<AlertDialog accountId="ex1" symbol="BTCUSD" label="BTCUSD" digits={2} onClose={vi.fn()} onCreated={vi.fn()} />)
    fireEvent.change(screen.getByLabelText('Jenis alert'), { target: { value: 'indicator' } })
    fireEvent.change(screen.getByLabelText('Periode indikator'), { target: { value: '1' } })
    expect((screen.getByText('Buat alert') as HTMLButtonElement).disabled).toBe(true)
  })
})

describe('alert pada gambar', () => {
  const drawing = (tool: string) => ({ id: 'd1d1d1d1', tool, points: [], style: { color: '#2962ff', width: 1 },
    tf_visibility: 'all', locked: false, visible: true, z: 0 }) as never
  const drawings = (tool: string) => ({ selected: drawing(tool), update: vi.fn(), clone: vi.fn(), remove: vi.fn() }) as unknown as DrawingsApi

  it('menu gambar: item muncul untuk alat yang didukung dan memanggil onAlert', () => {
    const onAlert = vi.fn()
    render(<FloatingProps drawings={drawings('trendline')} onAlert={onAlert} />)
    fireEvent.click(screen.getByLabelText('Tambah alert pada gambar'))
    expect(onAlert).toHaveBeenCalled()
  })

  it('tidak ada item untuk alat yang tidak didukung (mis. fib)', () => {
    render(<FloatingProps drawings={drawings('fibret')} onAlert={vi.fn()} />)
    expect(screen.queryByLabelText('Tambah alert pada gambar')).toBeNull()
  })

  it('dialog: kanal punya pilihan garis; POST kind drawing dengan drawing_id + tf', async () => {
    const onCreated = vi.fn()
    render(<DrawingAlertDialog accountId="ex1" symbol="BTCUSD" label="BTCUSD" drawing={drawing('parallel')} tf="M15"
                               onClose={vi.fn()} onCreated={onCreated} />)
    fireEvent.change(screen.getByLabelText('Garis kanal'), { target: { value: 'upper' } })
    fireEvent.click(screen.getByText('Buat alert'))
    await waitFor(() => expect(h.api.alerts.create).toHaveBeenCalledTimes(1))
    expect(h.api.alerts.create.mock.calls[0][0]).toMatchObject({
      kind: 'drawing', cond: 'cross', ref: { drawing_id: 'd1d1d1d1', tf: 'M15', line: 'upper' } })
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
  })

  it('dialog trendline tidak menampilkan pilihan garis', () => {
    render(<DrawingAlertDialog accountId="ex1" symbol="BTCUSD" label="BTCUSD" drawing={drawing('trendline')} tf="M15"
                               onClose={vi.fn()} onCreated={vi.fn()} />)
    expect(screen.queryByLabelText('Garis kanal')).toBeNull()
  })
})

describe('AlertsTab: jenis + ringkasan', () => {
  it('menampilkan ringkasan alert gambar/indikator dan status dibatalkan', () => {
    const alerts = [
      row({ id: 'a', kind: 'drawing', ref: drawingRef() }),
      row({ id: 'b', kind: 'indicator', cond: 'down', ref: { ind: 'rsi', n: 14, tf: 'H1', value: 30 } }),
      row({ id: 'c', kind: 'drawing', status: 'cancelled', ref: drawingRef() }),
      row({ id: 'd', price: 123.4 }),
    ]
    render(<AlertsTab alerts={alerts} monitored accountId="ex1" display={(s) => s} digits={() => 2} reload={vi.fn()} />)
    expect(screen.getAllByText('Trendline · M15').length).toBe(2)
    expect(screen.getByText('RSI(14) H1 < 30')).toBeTruthy()
    expect(screen.getByText('123.40')).toBeTruthy()
    expect(screen.getByText('Dibatalkan (gambar dihapus)')).toBeTruthy()
  })
})
