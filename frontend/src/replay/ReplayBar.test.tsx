import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { OrderPanel } from '../trading/OrderPanel'
import { ReplayBar } from './ReplayBar'
import type { ReplayApi } from './useReplay'

afterEach(cleanup)

function api(over: Partial<ReplayApi> = {}, state: Partial<ReplayApi['state']> = {}): ReplayApi {
  return {
    mode: 'play',
    state: { active: true, playing: false, speed: 1, baseTf: 'M15', cursorTime: Date.UTC(2026, 0, 5, 10, 15), atEnd: false,
             loading: false, message: '', version: 1, ...state },
    source: undefined, notice: '', savedCount: 0, clearNotice: vi.fn(),
    sim: { ready: true, spec: null, currency: 'USD', positions: [], floating: 0, hasOpen: false, message: '',
           summary: { n: 0, result: 0, winRate: null, profitFactor: null, maxDrawdown: 0 } },
    trade: vi.fn(() => null), closePos: vi.fn(), flat: vi.fn(), startPick: vi.fn(), cancelPick: vi.fn(), pickBar: vi.fn(), jumpTo: vi.fn(), repick: vi.fn(),
    exit: vi.fn(), toggle: vi.fn(), step: vi.fn(), togglePlay: vi.fn(), setSpeed: vi.fn(), ...over,
  }
}

describe('ReplayBar', () => {
  it('tombol memanggil aksi yang benar', () => {
    const r = api()
    render(<ReplayBar replay={r} />)
    fireEvent.click(screen.getByLabelText('Putar'))
    fireEvent.click(screen.getByLabelText('Maju 1 bar'))
    fireEvent.click(screen.getByLabelText('Mundur 1 bar'))
    fireEvent.click(screen.getByLabelText('Pilih bar awal lagi'))
    fireEvent.click(screen.getByLabelText('Kembali ke realtime'))
    fireEvent.click(screen.getByLabelText('Keluar replay'))
    fireEvent.change(screen.getByLabelText('Kecepatan'), { target: { value: '5' } })
    expect(r.togglePlay).toHaveBeenCalled()
    expect(r.step).toHaveBeenNthCalledWith(1, 1)
    expect(r.step).toHaveBeenNthCalledWith(2, -1)
    expect(r.repick).toHaveBeenCalled()
    expect(r.exit).toHaveBeenCalledTimes(2)
    expect(r.setSpeed).toHaveBeenCalledWith(5)
  })

  it('tombol berubah jadi jeda saat memutar', () => {
    render(<ReplayBar replay={api({}, { playing: true })} />)
    expect(screen.getByLabelText('Jeda')).toBeTruthy()
  })

  it('Spasi dan Shift+→/← bekerja', () => {
    const r = api()
    render(<ReplayBar replay={r} />)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    fireEvent.keyDown(window, { key: 'ArrowRight', shiftKey: true })
    fireEvent.keyDown(window, { key: 'ArrowLeft', shiftKey: true })
    fireEvent.keyDown(window, { key: 'ArrowRight' })   // tanpa Shift: diabaikan
    expect(r.togglePlay).toHaveBeenCalledTimes(1)
    expect(r.step).toHaveBeenCalledTimes(2)
    expect(r.step).toHaveBeenLastCalledWith(-1)
  })

  it('shortcut diabaikan saat mengetik di input', () => {
    const r = api()
    render(<ReplayBar replay={r} />)
    fireEvent.keyDown(screen.getByLabelText('Lompat ke tanggal'), { key: ' ', code: 'Space' })
    fireEvent.keyDown(screen.getByLabelText('Kecepatan'), { key: 'ArrowRight', shiftKey: true })
    expect(r.togglePlay).not.toHaveBeenCalled()
    expect(r.step).not.toHaveBeenCalled()
  })

  it('mode pilih: Esc membatalkan, tanggal melompat, ✕ keluar', () => {
    const r = api({ mode: 'pick' })
    render(<ReplayBar replay={r} />)
    expect(screen.getByText(/Klik bar awal di chart/)).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(r.cancelPick).toHaveBeenCalled()
    fireEvent.change(screen.getByLabelText('Tanggal mulai'), { target: { value: '2026-01-05T10:15' } })
    expect(r.jumpTo).toHaveBeenCalledWith(new Date('2026-01-05T10:15').getTime())
    fireEvent.click(screen.getByLabelText('Batal'))
    expect(r.exit).toHaveBeenCalled()
  })

  it('mode pilih tidak menanggapi Spasi/Shift+→', () => {
    const r = api({ mode: 'pick' })
    render(<ReplayBar replay={r} />)
    fireEvent.keyDown(window, { key: ' ', code: 'Space' })
    expect(r.togglePlay).not.toHaveBeenCalled()
  })

  it('menampilkan pesan riwayat dan tidak merender apa pun saat off', () => {
    const { rerender, container } = render(<ReplayBar replay={api({}, { message: 'Riwayat terminal hanya sampai 2026-04-15 00:00 UTC' })} />)
    expect(screen.getByRole('status').textContent).toMatch(/Riwayat terminal hanya sampai/)
    rerender(<ReplayBar replay={api({ mode: 'off' })} />)
    expect(container.firstChild).toBeNull()
  })
})

describe('panel order saat replay', () => {
  it('OrderPanel menampilkan "Chart sedang replay" dan menonaktifkan tombol order', () => {
    render(<OrderPanel accountId="ex1" symbol="BTCUSD" label="BTCUSD" tradeMode="demo" ready={false} commands={[]}
                       settings={null} onSettings={vi.fn()} lockedReason="Chart sedang replay" />)
    expect(screen.getByText('Chart sedang replay')).toBeTruthy()
    for (const b of screen.getAllByRole('button', { name: /BUY|SELL|Beli|Jual/i })) expect((b as HTMLButtonElement).disabled).toBe(true)
  })
})
