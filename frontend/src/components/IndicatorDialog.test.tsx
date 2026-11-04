import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { api } from '../api'
import { scriptsStore } from '../pine/scripts'
import { formatPineStat, IndicatorDialog } from './IndicatorDialog'
import { makeInstance } from '../indicators/mt5/specs'
import { MAX_INSTANCES, type IndicatorInstance } from '../indicators/mt5/types'

afterEach(cleanup)

let latest: IndicatorInstance[] = []
function Host({ initial = [], note, onNoteSeen }: { initial?: IndicatorInstance[]; note?: 'macd'; onNoteSeen?: () => void }) {
  const [v, setV] = useState(initial)
  latest = v
  return <IndicatorDialog value={v} onChange={setV} onClose={() => {}} note={note} onNoteSeen={onNoteSeen} />
}
const setPeriod = (n: string) => fireEvent.change(screen.getByLabelText('Periode'), { target: { value: n } })

describe('formatPineStat (T7C-2)', () => {
  it('menampilkan ms, jumlah bar, dan mode hitung; kosong bila belum dihitung', () => {
    expect(formatPineStat({ ms: 42.6, bars: 1000, mode: 'tail' })).toBe('dihitung 43 ms, 1000 bar (bar baru)')
    expect(formatPineStat({ ms: 180, bars: 5000, mode: 'full' })).toBe('dihitung 180 ms, 5000 bar (penuh)')
    expect(formatPineStat(undefined)).toBe('')
  })
})

describe('IndicatorDialog', () => {
  it('menambah dua MA dengan periode berbeda, mengubah input, lalu menghapus', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /^Moving Average/ }))
    setPeriod('10')
    fireEvent.click(screen.getByText('← Kembali'))
    fireEvent.click(screen.getByRole('button', { name: /^Moving Average/ }))
    setPeriod('50')
    fireEvent.change(screen.getByLabelText('Metode MA'), { target: { value: 'EMA' } })
    fireEvent.click(screen.getByText('← Kembali'))
    expect(latest.map((i) => [i.type, i.inputs.period, i.inputs.method])).toEqual([['MT5_MA', 10, 'SMA'], ['MT5_MA', 50, 'EMA']])
    expect(new Set(latest.map((i) => i.id)).size).toBe(2)
    expect(screen.getByText('Aktif (2/20)')).toBeTruthy()

    fireEvent.click(screen.getAllByRole('button', { name: 'Hapus Moving Average' })[0])
    expect(latest.map((i) => i.inputs.period)).toEqual([50])
  })

  it('validasi min/max: nilai di luar batas tidak disimpan dan menampilkan pesan', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /^Relative Strength Index/ }))
    setPeriod('0')
    expect(screen.getByRole('alert').textContent).toMatch(/Minimal 1/)
    expect(latest[0].inputs.period).toBe(14)
    setPeriod('7.5')
    expect(screen.getByRole('alert').textContent).toMatch(/bulat/)
    setPeriod('21')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(latest[0].inputs.period).toBe(21)
  })

  it('menolak instance ke-21 dengan pesan', () => {
    const full = Array.from({ length: MAX_INSTANCES }, (_, i) => makeInstance('MT5_RSI', undefined, `r${i}`) as IndicatorInstance)
    render(<Host initial={full} />)
    fireEvent.click(screen.getByRole('button', { name: /^Moving Average/ }))
    expect(screen.getByRole('alert').textContent).toMatch(/Maksimal 20/)
    expect(latest).toHaveLength(MAX_INSTANCES)
  })

  it('opsi volume Real tersembunyi', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /^Volumes/ }))
    const sel = screen.getByRole('combobox', { name: 'Volume' }) as HTMLSelectElement
    expect([...sel.options].map((o) => o.value)).toEqual(['TICK'])
  })

  it('form dibangun dari skema: enum, level, gaya', () => {
    render(<Host />)
    fireEvent.click(screen.getByRole('button', { name: /^Relative Strength Index/ }))
    fireEvent.change(screen.getByLabelText('Applied price'), { target: { value: 'WEIGHTED' } })
    fireEvent.change(screen.getByLabelText('Level'), { target: { value: '25, 75' } })
    fireEvent.change(screen.getByLabelText('Warna RSI'), { target: { value: '#ff0000' } })
    fireEvent.change(screen.getByLabelText('Tebal RSI'), { target: { value: '3' } })
    fireEvent.click(screen.getByLabelText('Tampilkan RSI'))
    const i = latest[0]
    expect(i.inputs.price).toBe('WEIGHTED')
    expect(i.style.levels).toEqual([25, 75])
    expect(i.style.buffers.RSI).toEqual({ color: '#ff0000', width: 3, style: 'line', visible: false })
  })

  it('sembunyikan/tampilkan instance dan cari indikator', () => {
    render(<Host initial={[makeInstance('MT5_MACD') as IndicatorInstance]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Sembunyikan MACD' }))
    expect(latest[0].visible).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: 'Tampilkan MACD' }))
    expect(latest[0].visible).toBe(true)
    fireEvent.change(screen.getByLabelText('Cari indikator'), { target: { value: 'alli' } })
    const add = screen.getAllByRole('button').filter((b) => b.className === 'ind-add')
    expect(add.map((b) => b.textContent)).toEqual([expect.stringContaining('Alligator')])
  })

  it('catatan MACD tampil sekali dan penanda dihapus saat dialog dibuka', () => {
    const seen = vi.fn()
    render(<Host note="macd" onNoteSeen={seen} />)
    expect(seen).toHaveBeenCalledTimes(1)
    const note = screen.getByRole('status')
    expect(note.textContent).toMatch(/MACD kini mengikuti MT5/)
    fireEvent.click(within(note).getByLabelText('Tutup catatan'))
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('instance pine:* tanpa skrip tampil "skrip tidak ditemukan" dan bisa dihapus, tanpa tombol ubah (T7C-1)', async () => {
    vi.spyOn(api, 'customIndicators').mockResolvedValue({ scripts: [] })
    scriptsStore._reset()
    const pine = { id: 'p', type: 'pine:abc', inputs: {}, style: { buffers: {} }, visible: true } as IndicatorInstance
    render(<Host initial={[pine]} />)
    await screen.findByText('Pine: skrip tidak ditemukan')
    expect(screen.queryByRole('button', { name: /^Ubah/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Hapus Pine: skrip tidak ditemukan' }))
    expect(latest).toEqual([])
  })
  it('memuat 38 indikator MT5: Trend 13, Oscillator 15, Volume 4, Bill Williams 6', () => {
    render(<Host />)
    const count = (title: string) => {
      const group = screen.getByText(title).closest('.ind-group') as HTMLElement
      return within(group).getAllByRole('button').filter((b) => b.className === 'ind-add').length
    }
    expect([count('Trend'), count('Oscillator'), count('Volume'), count('Bill Williams')]).toEqual([13, 15, 4, 6])
  })

  it('cari "fractal" menemukan Fractals', () => {
    render(<Host />)
    fireEvent.change(screen.getByLabelText('Cari indikator'), { target: { value: 'fractal' } })
    const add = screen.getAllByRole('button').filter((b) => b.className === 'ind-add')
    // "Fractal Adaptive Moving Average" ikut cocok; keduanya harus muncul
    expect(add.map((b) => b.textContent)).toEqual([expect.stringContaining('Fractal Adaptive'), expect.stringContaining('Fractals')])
  })
})

describe('IndicatorDialog: Buat alert (T8B-1)', () => {
  it('tombol per instance MT5 memanggil onCreateAlert dengan instance itu', () => {
    const macd = makeInstance('MT5_MACD', undefined, 'm1') as IndicatorInstance
    const onCreateAlert = vi.fn()
    render(<IndicatorDialog value={[macd]} onChange={() => {}} onClose={() => {}} onCreateAlert={onCreateAlert} />)
    fireEvent.click(screen.getByRole('button', { name: 'Buat alert MACD' }))
    expect(onCreateAlert).toHaveBeenCalledWith(macd)
  })

  it('Pine tanpa tombol, dengan teks "Alert tidak tersedia untuk Pine" (R1)', () => {
    const pine = { id: 'p', type: 'pine:abc', inputs: {}, style: { buffers: {} }, visible: true } as IndicatorInstance
    render(<IndicatorDialog value={[pine]} onChange={() => {}} onClose={() => {}} onCreateAlert={vi.fn()} />)
    expect(screen.queryByRole('button', { name: /Buat alert/ })).toBeNull()
    expect(screen.getByText('Alert tidak tersedia untuk Pine')).toBeTruthy()
  })
})

