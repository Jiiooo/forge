import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

const h = vi.hoisted(() => ({ api: { setRealTrading: vi.fn() } }))
vi.mock('../api', () => ({ api: h.api }))

import { RealTradingDialog } from './RealTradingDialog'

afterEach(() => { cleanup(); h.api.setRealTrading.mockReset() })
const account = { id: 'r1', broker: 'Exness', login: 5, server: 'S', health: {} as never, real_trading: { server_allowed: false, account_enabled: false, identity_ok: false } }

describe('RealTradingDialog', () => {
  it('tombol aktif hanya bila id akun diketik benar dan password terisi', async () => {
    h.api.setRealTrading.mockResolvedValue({ server_allowed: true, account_enabled: true, identity_ok: true })
    const onDone = vi.fn(), onClose = vi.fn()
    render(<RealTradingDialog account={account} onClose={onClose} onDone={onDone} />)
    expect(screen.getAllByRole('alert')[0].textContent).toContain('uang Anda')
    const btn = screen.getByText('Izinkan trading real') as HTMLButtonElement
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Ketik id akun'), { target: { value: 'r' } })
    fireEvent.change(screen.getByLabelText('Password aplikasi'), { target: { value: 'rahasia-aman' } })
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Ketik id akun'), { target: { value: 'r1' } })
    expect(btn.disabled).toBe(false)
    fireEvent.click(btn)
    await waitFor(() => expect(h.api.setRealTrading).toHaveBeenCalledWith('r1', true, 'r1', 'rahasia-aman'))
    await waitFor(() => expect(onDone).toHaveBeenCalled())
  })

  it('galat server (password salah) ditampilkan dan dialog tetap terbuka', async () => {
    h.api.setRealTrading.mockRejectedValue(new Error('Password salah'))
    const onClose = vi.fn()
    render(<RealTradingDialog account={account} onClose={onClose} onDone={() => {}} />)
    fireEvent.change(screen.getByLabelText('Ketik id akun'), { target: { value: 'r1' } })
    fireEvent.change(screen.getByLabelText('Password aplikasi'), { target: { value: 'x' } })
    fireEvent.click(screen.getByText('Izinkan trading real'))
    await waitFor(() => expect(screen.getAllByRole('alert').map((e) => e.textContent).join()).toContain('Password salah'))
    expect(onClose).not.toHaveBeenCalled()
  })
})
