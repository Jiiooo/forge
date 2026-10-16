import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api } from '../api'
import { SymbolMap } from './SymbolMap'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('SymbolMap', () => {
  it('konfirmasi semua usulan mengirim hanya baris berstatus usulan, ambigu ditampilkan', async () => {
    vi.spyOn(api, 'symbolMap').mockResolvedValue({
      rows: [
        { broker_symbol: 'XAUUSDm', canonical: 'XAUUSD', status: 'proposed' },
        { broker_symbol: 'EURUSDm', canonical: 'EURUSD', status: 'confirmed' },
      ],
      ambiguous: ['GBPUSD'],
    })
    const put = vi.spyOn(api, 'putSymbolMap').mockResolvedValue({ rows: [] })
    const onSaved = vi.fn()
    render(<SymbolMap accountId="ex1" label="Exness" onClose={() => {}} onSaved={onSaved} />)
    expect(await screen.findByText(/Ambigu/)).toHaveProperty('textContent', expect.stringContaining('GBPUSD'))
    fireEvent.click(screen.getByText('Konfirmasi semua usulan (1)'))
    await waitFor(() => expect(put).toHaveBeenCalledWith('ex1', [{ broker_symbol: 'XAUUSDm', canonical: 'XAUUSD' }]))
    expect(onSaved).toHaveBeenCalled()
  })

  it('kanonik bisa diubah manual sebelum dikonfirmasi', async () => {
    vi.spyOn(api, 'symbolMap').mockResolvedValue({ rows: [{ broker_symbol: 'US30_i', canonical: 'US30', status: 'proposed' }], ambiguous: [] })
    const put = vi.spyOn(api, 'putSymbolMap').mockResolvedValue({ rows: [] })
    render(<SymbolMap accountId="ex1" label="Exness" onClose={() => {}} onSaved={() => {}} />)
    fireEvent.change(await screen.findByLabelText('Kanonik US30_i'), { target: { value: 'dj30' } })
    fireEvent.click(screen.getByText('Konfirmasi'))
    await waitFor(() => expect(put).toHaveBeenCalledWith('ex1', [{ broker_symbol: 'US30_i', canonical: 'DJ30' }]))
  })
})
