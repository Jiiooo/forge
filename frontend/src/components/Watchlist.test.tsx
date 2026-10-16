import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api, live, type Quote } from '../api'
import { Watchlist } from './Watchlist'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

function setup() {
  const listeners: Record<string, (q: Quote) => void> = {}
  vi.spyOn(live, 'subscribeQuotes').mockImplementation((_a, sym, l) => { listeners[sym] = l; return () => delete listeners[sym] })
  vi.spyOn(api, 'candles').mockResolvedValue({ offset_known: true, bars: [{ t: 0, o: 4000, h: 0, l: 0, c: 0, v: 0 }] })
  const onSelect = vi.fn()
  const onChange = vi.fn()
  render(<Watchlist accountId="ex1" symbols={['XAUUSD', 'EURUSD']} display={(s) => s} digits={(s) => (s === 'XAUUSD' ? 2 : 5)}
                    available={['XAUUSD', 'EURUSD', 'GBPUSD']} active="XAUUSD" onSelect={onSelect} onChange={onChange} />)
  const quote = (sym: string, bid: number) =>
    act(() => listeners[sym]({ account_id: 'ex1', symbol: sym, bid, ask: bid + 0.1, time_ms: 0, detected_ms: 0, held_ms: 0 }))
  return { quote, onSelect, onChange }
}

describe('Watchlist', () => {
  it('menampilkan bid dengan digit benar, Chg% dari open D1, dan kedip arah', async () => {
    const { quote } = setup()
    await waitFor(() => expect(api.candles).toHaveBeenCalledTimes(2))
    quote('XAUUSD', 4100)
    quote('XAUUSD', 4120)
    const row = screen.getByTestId('row-XAUUSD')
    expect(row.textContent).toContain('4120.00')
    expect(row.textContent).toContain('+3.00%')
    expect(row.querySelector('.flash-up')).not.toBeNull()
    quote('XAUUSD', 4110)
    expect(screen.getByTestId('row-XAUUSD').querySelector('.flash-down')).not.toBeNull()
  })

  it('klik baris memilih simbol, ✕ menghapus, tambah hanya simbol yang tersedia', () => {
    const { onSelect, onChange } = setup()
    fireEvent.click(screen.getByTestId('row-EURUSD'))
    expect(onSelect).toHaveBeenCalledWith('EURUSD')
    fireEvent.click(screen.getByLabelText('Hapus EURUSD'))
    expect(onChange).toHaveBeenCalledWith(['XAUUSD'])
    const input = screen.getByLabelText('Tambah simbol')
    fireEvent.change(input, { target: { value: 'NOPE' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.change(input, { target: { value: 'GBPUSD' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenLastCalledWith(['XAUUSD', 'EURUSD', 'GBPUSD'])
    expect(onChange).toHaveBeenCalledTimes(2)
  })
})
