import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Login } from './Login'
import { api, SERVER_DOWN_MSG, SetupExists } from './api'

afterEach(() => { cleanup(); vi.restoreAllMocks() })
const hasPw = () => vi.spyOn(api, 'authState').mockResolvedValue({ has_password: true, can_setup: false })

describe('Login', () => {
  it('menampilkan pesan error dan mengosongkan password saat salah', async () => {
    hasPw()
    vi.spyOn(api, 'login').mockRejectedValue(new Error('Password salah'))
    const onLoggedIn = vi.fn()
    render(<Login onLoggedIn={onLoggedIn} />)
    const input = (await screen.findByLabelText('Password aplikasi')) as HTMLInputElement
    fireEvent.change(input, { target: { value: 'salah' } })
    fireEvent.click(screen.getByText('Masuk'))
    expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Password salah')
    expect(input.value).toBe('')
    expect(onLoggedIn).not.toHaveBeenCalled()
  })

  it('memanggil onLoggedIn saat berhasil', async () => {
    hasPw()
    const spy = vi.spyOn(api, 'login').mockResolvedValue()
    const onLoggedIn = vi.fn()
    render(<Login onLoggedIn={onLoggedIn} />)
    fireEvent.change(await screen.findByLabelText('Password aplikasi'), { target: { value: 'rahasia-aman' } })
    fireEvent.click(screen.getByText('Masuk'))
    await waitFor(() => expect(onLoggedIn).toHaveBeenCalledOnce())
    expect(spy).toHaveBeenCalledWith('rahasia-aman')
  })

  it('tombol nonaktif bila password kosong', async () => {
    hasPw()
    render(<Login onLoggedIn={() => {}} />)
    expect(((await screen.findByText('Masuk')) as HTMLButtonElement).disabled).toBe(true)
  })

  it('fetch gagal jaringan → pesan "Server TradeDesk tidak berjalan"', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))
    try {
      render(<Login onLoggedIn={() => {}} />)
      fireEvent.change(await screen.findByLabelText('Password aplikasi'), { target: { value: 'apa-saja' } })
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

  describe('password pertama', () => {
    const setupState = () => vi.spyOn(api, 'authState').mockResolvedValue({ has_password: false, can_setup: true })
    const fill = async (a: string, b: string) => {
      fireEvent.change(await screen.findByLabelText('Password baru'), { target: { value: a } })
      fireEvent.change(screen.getByLabelText('Ulangi password'), { target: { value: b } })
    }

    it('cocok → membuat password lalu masuk', async () => {
      setupState()
      const spy = vi.spyOn(api, 'setupPassword').mockResolvedValue()
      const onLoggedIn = vi.fn()
      render(<Login onLoggedIn={onLoggedIn} />)
      expect(await screen.findByText('Buat password aplikasi')).toBeTruthy()
      await fill('rahasia-aman', 'rahasia-aman')
      fireEvent.click(screen.getByText('Simpan dan masuk'))
      await waitFor(() => expect(onLoggedIn).toHaveBeenCalledOnce())
      expect(spy).toHaveBeenCalledWith('rahasia-aman')
    })

    it('tidak cocok atau terlalu pendek → pesan ramah, tidak memanggil server', async () => {
      setupState()
      const spy = vi.spyOn(api, 'setupPassword').mockResolvedValue()
      render(<Login onLoggedIn={() => {}} />)
      await fill('rahasia-aman', 'rahasia-beda')
      fireEvent.click(screen.getByText('Simpan dan masuk'))
      expect((await screen.findByRole('alert')).textContent).toContain('belum sama')
      await fill('pendek', 'pendek')
      fireEvent.click(screen.getByText('Simpan dan masuk'))
      await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('minimal 8'))
      expect(spy).not.toHaveBeenCalled()
    })

    it('409 (sudah ada password) → pindah ke layar masuk dengan pesan', async () => {
      setupState()
      vi.spyOn(api, 'setupPassword').mockRejectedValue(new SetupExists('Password sudah dibuat. Silakan masuk.'))
      render(<Login onLoggedIn={() => {}} />)
      await fill('rahasia-aman', 'rahasia-aman')
      fireEvent.click(screen.getByText('Simpan dan masuk'))
      expect(await screen.findByText('Password sudah dibuat. Silakan masuk.')).toBeTruthy()
      expect(screen.getByLabelText('Password aplikasi')).toBeTruthy()
    })

    it('dari HP (tidak bisa setup) → diminta membuka PC dulu', async () => {
      vi.spyOn(api, 'authState').mockResolvedValue({ has_password: false, can_setup: false })
      render(<Login onLoggedIn={() => {}} />)
      expect(await screen.findByText(/Buka TradeDesk di PC terlebih dahulu/)).toBeTruthy()
      expect(screen.queryByLabelText('Password aplikasi')).toBeNull()
    })
  })
})
