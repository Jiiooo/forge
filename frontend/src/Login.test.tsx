import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Login } from './Login'
import { api, SERVER_DOWN_MSG } from './api'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('Login', () => {
  it('menampilkan pesan error dan mengosongkan password saat salah', async () => {
    vi.spyOn(api, 'login').mockRejectedValue(new Error('Password salah'))
    const onLoggedIn = vi.fn()
    render(<Login onLoggedIn={onLoggedIn} />)
    const input = screen.getByLabelText('Password aplikasi') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'salah' } })
    fireEvent.click(screen.getByText('Masuk'))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Password salah')
    expect(input.value).toBe('')
    expect(onLoggedIn).not.toHaveBeenCalled()
  })

  it('memanggil onLoggedIn saat berhasil', async () => {
    const spy = vi.spyOn(api, 'login').mockResolvedValue()
    const onLoggedIn = vi.fn()
    render(<Login onLoggedIn={onLoggedIn} />)
    fireEvent.change(screen.getByLabelText('Password aplikasi'), { target: { value: 'rahasia-aman' } })
    fireEvent.click(screen.getByText('Masuk'))
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalledOnce())
    expect(spy).toHaveBeenCalledWith('rahasia-aman')
  })

  it('tombol nonaktif bila password kosong', () => {
    render(<Login onLoggedIn={() => {}} />)
    expect((screen.getByText('Masuk') as HTMLButtonElement).disabled).toBe(true)
  })

  it('fetch gagal jaringan → pesan "Server TradeDesk tidak berjalan"', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    try {
      render(<Login onLoggedIn={() => {}} />)
      fireEvent.change(screen.getByLabelText('Password aplikasi'), { target: { value: 'apa-saja' } })
      fireEvent.click(screen.getByText('Masuk'))
      const alert = await screen.findByRole('alert')
      expect(alert.textContent).toBe(SERVER_DOWN_MSG)
      expect(alert.textContent).toContain('Server TradeDesk tidak berjalan')
    } finally { vi.unstubAllGlobals() }
  })

  it('5xx memakai awalan "Server error" dan detail server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ detail: 'db terkunci' }), { status: 500 })))
    try {
      await expect(api.login('x')).rejects.toThrow('Server error (500): db terkunci')
    } finally { vi.unstubAllGlobals() }
  })
})
