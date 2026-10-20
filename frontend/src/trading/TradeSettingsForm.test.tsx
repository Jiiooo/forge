import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api, ApiError } from '../api'
import { TradeSettingsForm } from './TradeSettingsForm'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const S = { max_lot: 1, deviation: 10, one_click: false }

describe('TradeSettingsForm', () => {
  it('menampilkan nilai sekarang lalu menyimpan nilai baru', async () => {
    vi.spyOn(api, 'tradeSettings').mockResolvedValue(S)
    const put = vi.spyOn(api, 'putTradeSettings').mockResolvedValue({ ...S, deviation: 200 })
    render(<TradeSettingsForm accountId="a" />)
    await waitFor(() => expect((screen.getByLabelText('Deviation') as HTMLInputElement).value).toBe('10'))
    expect((screen.getByLabelText('Batas lot') as HTMLInputElement).value).toBe('1')
    fireEvent.change(screen.getByLabelText('Deviation'), { target: { value: '200' } })
    fireEvent.click(screen.getByText('Simpan'))
    await waitFor(() => expect(screen.getByText('Tersimpan')).toBeTruthy())
    expect(put).toHaveBeenCalledWith('a', { max_lot: 1, deviation: 200 })
  })

  it('menampilkan galat 422 dari server', async () => {
    vi.spyOn(api, 'tradeSettings').mockResolvedValue(S)
    vi.spyOn(api, 'putTradeSettings').mockRejectedValue(new ApiError(422, 'Deviation harus bilangan bulat 0–1000 point'))
    render(<TradeSettingsForm accountId="a" />)
    await waitFor(() => expect((screen.getByLabelText('Deviation') as HTMLInputElement).value).toBe('10'))
    fireEvent.click(screen.getByText('Simpan'))
    await waitFor(() => expect(screen.getByText(/Deviation harus bilangan bulat/)).toBeTruthy())
  })

  it('menonaktifkan Simpan bila input di luar rentang', async () => {
    vi.spyOn(api, 'tradeSettings').mockResolvedValue(S)
    render(<TradeSettingsForm accountId="a" />)
    await waitFor(() => expect((screen.getByLabelText('Deviation') as HTMLInputElement).value).toBe('10'))
    fireEvent.change(screen.getByLabelText('Deviation'), { target: { value: '1001' } })
    expect((screen.getByText('Simpan') as HTMLButtonElement).disabled).toBe(true)
  })
})
