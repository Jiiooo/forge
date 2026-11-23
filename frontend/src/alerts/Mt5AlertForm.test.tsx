// T8B-1: form alert indikator MT5: 4 op, AD/OBV, pembanding lintas instance, warna, kunci dari chart, galat 422.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => {
  class ApiError extends Error {
    status: number
    constructor(status: number, message: string) { super(message); this.status = status }
  }
  return { ApiError, api: { alerts: { create: vi.fn() }, templates: { list: vi.fn().mockResolvedValue({ templates: [] }) } } }
})
vi.mock('../api', () => ({
  api: h.api, live: { subscribeQuotes: () => () => {} }, ApiError: h.ApiError,
  TIMEFRAMES: ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'],
}))

import { Mt5AlertForm } from './Mt5AlertForm'
import { makeInstance } from '../indicators/mt5/specs'
import type { IndicatorInstance } from '../indicators/mt5/types'

const onCreated = vi.fn()
const onClose = vi.fn()
const inst = (type: string, inputs?: Record<string, unknown>, id = type): IndicatorInstance => makeInstance(type, inputs, id) as IndicatorInstance
const mount = (p: { instance?: IndicatorInstance; instances?: IndicatorInstance[]; chartTf?: string } = {}) =>
  render(<Mt5AlertForm accountId="ex1" symbol="XAUUSD" chartTf={p.chartTf ?? 'H1'} instance={p.instance} instances={p.instances ?? []}
                       onClose={onClose} onCreated={onCreated} />)
const pickType = (t: string) => fireEvent.change(screen.getByLabelText('Indikator alert'), { target: { value: t } })
const setOp = (o: string) => fireEvent.change(screen.getByLabelText('Jenis kondisi'), { target: { value: o } })
const submit = () => fireEvent.click(screen.getByText('Buat alert'))
const sent = async () => {
  await waitFor(() => expect(h.api.alerts.create).toHaveBeenCalledTimes(1))
  return h.api.alerts.create.mock.calls[0][0]
}

beforeEach(() => { h.api.alerts.create.mockResolvedValue({ alert: {}, created: true }) })
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('Mt5AlertForm: TF kustom (T17-3)', () => {
  it('TF chart kustom dipakai apa adanya, tidak kembali ke H1', async () => {
    mount({ chartTf: 'M45' })
    expect((screen.getByLabelText('Timeframe indikator') as HTMLSelectElement).value).toBe('M45')
    fireEvent.change(screen.getByLabelText('Nilai alert'), { target: { value: '70' } })
    submit()
    expect(await sent()).toMatchObject({ ref: { tf: 'M45' } })
  })
  it('TF kustom dari favorit muncul di grup Buatan sendiri dan bisa dipilih', async () => {
    render(<Mt5AlertForm accountId="ex1" symbol="XAUUSD" chartTf="H1" customTfs={['H5']} instances={[]} onClose={onClose} onCreated={onCreated} />)
    fireEvent.change(screen.getByLabelText('Timeframe indikator'), { target: { value: 'H5' } })
    fireEvent.change(screen.getByLabelText('Nilai alert'), { target: { value: '70' } })
    submit()
    expect(await sent()).toMatchObject({ ref: { tf: 'H5' } })
  })
})

describe('Mt5AlertForm: 4 op', () => {
  it('cross_value: RSI melewati nilai, TF chart, input default', async () => {
    mount({ chartTf: 'M15' })
    fireEvent.change(screen.getByLabelText('Nilai alert'), { target: { value: '70' } })
    fireEvent.change(screen.getByLabelText('Arah'), { target: { value: 'down' } })
    submit()
    expect(await sent()).toMatchObject({
      cond: 'down', kind: 'indicator',
      ref: { type: 'MT5_RSI', inputs: { period: 14, price: 'CLOSE' }, tf: 'M15', buffer: 'RSI', op: 'cross_value', value: 70 } })
  })

  it('cross_buffer: MACD main x signal pada indikator yang sama', async () => {
    mount()
    pickType('MT5_MACD')
    setOp('cross_buffer')
    fireEvent.change(screen.getByLabelText('Arah'), { target: { value: 'up' } })
    submit()
    expect(await sent()).toMatchObject({
      cond: 'up', ref: { type: 'MT5_MACD', buffer: 'MAIN', op: 'cross_buffer', other: { buffer: 'SIGNAL' }, tf: 'H1' } })
  })

  it('color_change: hanya untuk spec berwarna; kirim cond cross dan warna terpilih', async () => {
    mount()
    expect((screen.getByRole('option', { name: 'Berubah warna' }) as HTMLOptionElement).disabled).toBe(true)   // RSI tanpa buffer warna
    pickType('MT5_AO')
    expect((screen.getByRole('option', { name: 'Berubah warna' }) as HTMLOptionElement).disabled).toBe(false)
    setOp('color_change')
    expect(screen.queryByLabelText('Arah')).toBeNull()
    fireEvent.click(screen.getByLabelText('warna 2'))
    submit()
    expect(await sent()).toMatchObject({ cond: 'cross', ref: { type: 'MT5_AO', buffer: 'AO', op: 'color_change', color: 1 } })
  })

  it('direction_change: tanpa field tambahan', async () => {
    mount()
    pickType('MT5_MA')
    setOp('direction_change')
    expect(screen.queryByLabelText('Nilai alert')).toBeNull()
    fireEvent.change(screen.getByLabelText('Arah'), { target: { value: 'up' } })
    submit()
    expect(await sent()).toMatchObject({ cond: 'up', ref: { type: 'MT5_MA', buffer: 'MA', op: 'direction_change' } })
  })
})

describe('Mt5AlertForm: AD/OBV (R6)', () => {
  it('cross_value nonaktif dengan pesan; bawaan jatuh ke op lain', async () => {
    mount()
    pickType('MT5_OBV')
    expect((screen.getByRole('option', { name: 'Melewati nilai' }) as HTMLOptionElement).disabled).toBe(true)
    expect(screen.getByRole('note').textContent).toMatch(/Level AD\/OBV bergantung bar pertama/)
    expect((screen.getByLabelText('Jenis kondisi') as HTMLSelectElement).value).toBe('direction_change')
    submit()
    expect(await sent()).toMatchObject({ ref: { type: 'MT5_OBV', op: 'direction_change' } })
  })

  it('cross_buffer AD tidak menawarkan instance MA', () => {
    mount({ instances: [inst('MT5_MA')] })
    pickType('MT5_AD')
    expect((screen.getByRole('option', { name: 'Memotong garis lain' }) as HTMLOptionElement).disabled).toBe(true)   // AD satu buffer, pembanding hanya yang sama
  })
})

describe('Mt5AlertForm: cross_buffer dengan instance lain', () => {
  it('MA 9 x MA 21: other berisi type, inputs, buffer', async () => {
    const ma9 = inst('MT5_MA', { period: 9 }, 'a')
    const ma21 = inst('MT5_MA', { period: 21 }, 'b')
    mount({ instance: ma9, instances: [ma9, ma21] })
    setOp('cross_buffer')
    const sel = screen.getByLabelText('Garis pembanding') as HTMLSelectElement
    expect(sel.options.length).toBe(1)              // ma9 sendiri tidak ditawarkan; MA hanya punya satu buffer
    expect(sel.options[0].text).toBe('MA(21,0)')
    submit()
    expect(await sent()).toMatchObject({
      ref: { type: 'MT5_MA', inputs: { period: 9 }, op: 'cross_buffer', buffer: 'MA',
             other: { type: 'MT5_MA', inputs: { period: 21 }, buffer: 'MA' } } })
  })
})

describe('Mt5AlertForm: jalan dari chart', () => {
  it('tipe dan input terkunci; ringkasan instance tampil', async () => {
    const macd = inst('MT5_MACD', { fast: 8, slow: 21, signal: 5 })
    mount({ instance: macd, instances: [macd] })
    expect(screen.queryByLabelText('Indikator alert')).not.toBeNull()   // ringkasan terkunci (bukan select)
    expect(screen.queryByRole('combobox', { name: 'Indikator alert' })).toBeNull()
    expect(screen.getByText('MACD', { selector: 'b' })).toBeTruthy()
    expect(screen.getByText(/\(8, 21, 5, Close\)/)).toBeTruthy()
    setOp('cross_buffer')
    submit()
    expect(await sent()).toMatchObject({ ref: { type: 'MT5_MACD', inputs: { fast: 8, slow: 21, signal: 5, price: 'CLOSE' } } })
  })
})

describe('Mt5AlertForm: galat', () => {
  it('422 dari server tampil apa adanya, dialog tidak ditutup', async () => {
    h.api.alerts.create.mockRejectedValue(new h.ApiError(422, 'Buffer tidak ada pada indikator ini'))
    mount()
    submit()
    expect((await screen.findByRole('alert')).textContent).toBe('Buffer tidak ada pada indikator ini')
    expect(onClose).not.toHaveBeenCalled()
  })

  it('503 memakai pesan menunggu data', async () => {
    h.api.alerts.create.mockRejectedValue(new h.ApiError(503, 'x'))
    mount()
    submit()
    expect((await screen.findByRole('alert')).textContent).toMatch(/Menunggu harga/)
  })

  it('nilai bukan angka ditolak di klien', () => {
    mount()
    fireEvent.change(screen.getByLabelText('Nilai alert'), { target: { value: 'abc' } })
    submit()
    expect(screen.getByRole('alert').textContent).toMatch(/angka/)
    expect(h.api.alerts.create).not.toHaveBeenCalled()
  })
})
