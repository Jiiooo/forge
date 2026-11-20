import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api, ApiError, type Account, type Health, type PendingAccount } from '../api'
import { StatusPanel } from '../components/StatusPanel'
import { AddAccountDialog } from './AddAccountDialog'
import { DeleteAccountDialog } from './DeleteAccountDialog'
import { EmptyAccounts } from './EmptyAccounts'

afterEach(() => { cleanup(); vi.useRealTimers(); vi.restoreAllMocks() })

const hl = (id: string): Health => ({
  type: 'health', account_id: id, state: 'HEALTHY', detail: '', restarts: 0, offset_known: true, trade_mode: 'demo', last_tick_age_ms: 10,
})
const acc = (id: string, deletable = true): Account => ({ id, broker: 'Exness', login: 1, server: 'S', health: hl(id), deletable })
const pend = (p: Partial<PendingAccount>): PendingAccount => ({ id: 'baru', state: 'COPYING', attempts: 0, detail: '', ...p })

describe('StatusPanel akun', () => {
  it('Hapus nonaktif untuk akun terakhir dengan tooltip, dan tombol Tambah akun memanggil onAdd', () => {
    const onAdd = vi.fn(); const onDelete = vi.fn()
    render(<StatusPanel accounts={[acc('a', false)]} health={{ a: hl('a') }} onRetry={() => {}} onAdd={onAdd} onDelete={onDelete} />)
    const del = screen.getByText('Hapus') as HTMLButtonElement
    expect(del.disabled).toBe(true)
    expect(del.title).toBe('Minimal satu akun harus tersisa')
    fireEvent.click(screen.getByText('Tambah akun'))
    expect(onAdd).toHaveBeenCalled()
  })

  it('Hapus aktif memanggil onDelete dengan akunnya', () => {
    const onDelete = vi.fn()
    render(<StatusPanel accounts={[acc('a'), acc('b')]} health={{}} onRetry={() => {}} onDelete={onDelete} />)
    fireEvent.click(screen.getAllByText('Hapus')[1])
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
  })
})

describe('EmptyAccounts', () => {
  const mt = { name: 'MetaTrader 5 EXNESS', path: 'C:/Program Files/MetaTrader 5 EXNESS', broker: 'EXNESS' }

  it('MT5 belum terpasang: langkah 1 + Periksa lagi, Tambah akun nonaktif', async () => {
    const spy = vi.spyOn(api, 'terminalsSetup').mockResolvedValue({ template_ok: false, installed: [] })
    const { container } = render(<EmptyAccounts onAdded={() => {}} />)
    expect(await screen.findByText(/Pasang aplikasi MetaTrader 5/)).toBeTruthy()
    expect(container.textContent).not.toContain('accounts.example.json')
    expect((screen.getByText('Tambah akun') as HTMLButtonElement).disabled).toBe(true)
    spy.mockResolvedValue({ template_ok: false, installed: [mt] })
    fireEvent.click(screen.getByRole('button', { name: 'Periksa lagi' }))
    expect(await screen.findByText('Siapkan')).toBeTruthy()
  })

  it('MT5 ada tapi belum disiapkan: Siapkan → Tambah akun aktif → dialog terbuka', async () => {
    vi.spyOn(api, 'terminalsSetup').mockResolvedValue({ template_ok: false, installed: [mt] })
    const setup = vi.spyOn(api, 'setupTerminals').mockResolvedValue({ template_ok: true, installed: [] })
    render(<EmptyAccounts onAdded={() => {}} />)
    fireEvent.click(await screen.findByText('Siapkan'))
    await waitFor(() => expect((screen.getByText('Tambah akun') as HTMLButtonElement).disabled).toBe(false))
    expect(setup).toHaveBeenCalledWith(mt.path)
    fireEvent.click(screen.getByText('Tambah akun'))
    expect(screen.getByLabelText('Nama akun')).toBeTruthy()
  })

  it('sudah siap: langsung bisa Tambah akun', async () => {
    vi.spyOn(api, 'terminalsSetup').mockResolvedValue({ template_ok: true, installed: [] })
    render(<EmptyAccounts onAdded={() => {}} />)
    await waitFor(() => expect((screen.getByText('Tambah akun') as HTMLButtonElement).disabled).toBe(false))
    expect(screen.getByText(/Belum ada akun/)).toBeTruthy()
    fireEvent.click(screen.getByText('Tambah akun'))
    expect(screen.getByLabelText('Nama akun')).toBeTruthy()
  })

  it('galat gagal Siapkan tampil sebagai pesan, tanpa jalan buntu', async () => {
    vi.spyOn(api, 'terminalsSetup').mockResolvedValue({ template_ok: false, installed: [mt] })
    vi.spyOn(api, 'setupTerminals').mockRejectedValue(new Error('Ruang penyimpanan kurang'))
    render(<EmptyAccounts onAdded={() => {}} />)
    fireEvent.click(await screen.findByText('Siapkan'))
    expect((await screen.findByRole('alert')).textContent).toContain('Ruang penyimpanan kurang')
    expect((screen.getByText('Siapkan') as HTMLButtonElement).disabled).toBe(false)
  })
})

function typeName(v: string) {
  fireEvent.change(screen.getByLabelText('Nama akun'), { target: { value: v } })
}

describe('AddAccountDialog', () => {
  it('menolak nama tidak valid, memulai alur, dan menampilkan WAITING_LOGIN dari poll', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const start = vi.spyOn(api, 'startAddAccount').mockResolvedValue(pend({ state: 'COPYING' }))
    const poll = vi.spyOn(api, 'pendingAccount').mockResolvedValue(pend({ state: 'WAITING_LOGIN', attempts: 3 }))
    render(<AddAccountDialog onClose={() => {}} onAdded={() => {}} />)
    const mulai = screen.getByText('Mulai') as HTMLButtonElement
    typeName('A_')
    expect(mulai.disabled).toBe(true)
    typeName('baru')
    fireEvent.click(mulai)
    await screen.findByText('Menyalin terminal…')
    expect(start).toHaveBeenCalledWith('baru', '')
    await act(async () => { await vi.advanceTimersByTimeAsync(1100) })
    await screen.findByText(/percobaan 3/)
    expect(screen.getByText(/di layar PC/)).toBeTruthy()
    expect(screen.getByText('Batal')).toBeTruthy()
    expect(poll).toHaveBeenCalled()
  })

  it('IDENTIFIED demo: Simpan memanggil API dan menampilkan hasil', async () => {
    const ident = { login: 777, server: 'Srv', company: 'Exness', name: 'N', trade_mode: 'demo', currency: 'USD' }
    vi.spyOn(api, 'startAddAccount').mockResolvedValue(pend({ state: 'IDENTIFIED', identity: ident }))
    const confirm = vi.spyOn(api, 'confirmAddAccount').mockResolvedValue(pend({ state: 'ADDED' }))
    const onAdded = vi.fn()
    render(<AddAccountDialog onClose={() => {}} onAdded={onAdded} />)
    typeName('baru')
    fireEvent.click(screen.getByText('Mulai'))
    await screen.findByText('777')
    expect(screen.getByText('DEMO')).toBeTruthy()
    fireEvent.click(screen.getByText('Simpan'))
    await screen.findByText('Akun berhasil ditambahkan.')
    expect(confirm).toHaveBeenCalled()
    expect(onAdded).toHaveBeenCalled()
  })

  it('IDENTIFIED real: badge REAL merah dengan catatan terkunci; Batal membatalkan', async () => {
    const ident = { login: 9, server: 'Srv', company: 'X', name: 'N', trade_mode: 'real', currency: 'USD' }
    vi.spyOn(api, 'startAddAccount').mockResolvedValue(pend({ state: 'IDENTIFIED', identity: ident }))
    const cancel = vi.spyOn(api, 'cancelAddAccount').mockResolvedValue(pend({ state: 'CANCELLED' }))
    render(<AddAccountDialog onClose={() => {}} onAdded={() => {}} />)
    typeName('real1')
    fireEvent.click(screen.getByText('Mulai'))
    const badge = await screen.findByText('REAL')
    expect(badge.className).toContain('real')
    expect(screen.getByText(/masih terkunci/)).toBeTruthy()
    fireEvent.click(screen.getByText('Batal'))
    await screen.findByText(/dibatalkan/)
    expect(cancel).toHaveBeenCalled()
    expect(screen.getByText('Tutup')).toBeTruthy()
  })

  it('state akhir gagal menampilkan detail dan tanpa tombol Batal', async () => {
    vi.spyOn(api, 'startAddAccount').mockResolvedValue(pend({ state: 'FAILED', detail: 'Ruang disk kurang' }))
    render(<AddAccountDialog onClose={() => {}} onAdded={() => {}} />)
    typeName('baru')
    fireEvent.click(screen.getByText('Mulai'))
    await screen.findByText('Ruang disk kurang')
    expect(screen.queryByText('Batal')).toBeNull()
  })

  it('menampilkan error 409 dari server', async () => {
    vi.spyOn(api, 'startAddAccount').mockRejectedValue(new ApiError(409, 'Sedang menambah akun lain'))
    render(<AddAccountDialog onClose={() => {}} onAdded={() => {}} />)
    typeName('baru')
    fireEvent.click(screen.getByText('Mulai'))
    await screen.findByText('Sedang menambah akun lain')
  })
})

describe('DeleteAccountDialog', () => {
  it('menampilkan path folder yang akan dihapus permanen', () => {
    render(<DeleteAccountDialog account={{ ...acc('d2'), terminal_dir: 'D:\MT5\exness-demo-2' }} onClose={() => {}} onDeleted={() => {}} />)
    expect(screen.getByText('D:\MT5\exness-demo-2')).toBeTruthy()
  })

  it('tombol Hapus aktif hanya bila nama diketik persis', () => {
    render(<DeleteAccountDialog account={acc('d2')} onClose={() => {}} onDeleted={() => {}} />)
    const btn = screen.getByText('Hapus') as HTMLButtonElement
    expect(screen.getByText(/dihapus permanen/)).toBeTruthy()
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Ketik nama akun'), { target: { value: 'd' } })
    expect(btn.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Ketik nama akun'), { target: { value: 'd2' } })
    expect(btn.disabled).toBe(false)
  })

  it('kotak force muncul setelah penolakan akun tidak tersambung dan dikirim sebagai force_unverified', async () => {
    const del = vi.spyOn(api, 'deleteAccount')
      .mockRejectedValueOnce(new ApiError(409, 'Posisi tidak bisa diperiksa karena akun tidak tersambung.', { needs_force: true }))
      .mockResolvedValueOnce({ ok: true, folder_deleted: true, folder_detail: 'Folder terminal dihapus permanen.', from_file: false })
    const onDeleted = vi.fn()
    render(<DeleteAccountDialog account={acc('d2')} onClose={() => {}} onDeleted={onDeleted} />)
    expect(screen.queryByText(/Saya sudah memastikan/)).toBeNull()
    fireEvent.change(screen.getByLabelText('Ketik nama akun'), { target: { value: 'd2' } })
    fireEvent.click(screen.getByText('Hapus'))
    await screen.findByText(/Saya sudah memastikan/)
    expect(del).toHaveBeenLastCalledWith('d2', 'd2', false)
    expect((screen.getByText('Hapus') as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByText('Hapus'))
    await screen.findByText('Folder terminal dihapus permanen.')
    expect(del).toHaveBeenLastCalledWith('d2', 'd2', true)
    expect(onDeleted).toHaveBeenCalled()
  })

  it('menampilkan sisa folder bila folder_deleted=false dan saran accounts.json', async () => {
    vi.spyOn(api, 'deleteAccount').mockResolvedValue({ ok: true, folder_deleted: false, folder_detail: 'folder X tidak terhapus: terkunci', from_file: true })
    render(<DeleteAccountDialog account={acc('d2')} onClose={() => {}} onDeleted={() => {}} />)
    fireEvent.change(screen.getByLabelText('Ketik nama akun'), { target: { value: 'd2' } })
    fireEvent.click(screen.getByText('Hapus'))
    await waitFor(() => screen.getByText(/tidak terhapus: terkunci/))
    expect(screen.getByText(/accounts\.json/)).toBeTruthy()
  })
})

describe("WS accounts_changed", () => {
  it("memanggil pendengar onAccountsChanged (App memuat ulang daftar akun)", async () => {
    const { live } = await import("../api")
    const l = vi.fn()
    const off = live.onAccountsChanged(l)
    ;(live as unknown as { onMessage: (e: object) => void }).onMessage({ type: "accounts_changed" })
    expect(l).toHaveBeenCalledTimes(1)
    off()
    ;(live as unknown as { onMessage: (e: object) => void }).onMessage({ type: "accounts_changed" })
    expect(l).toHaveBeenCalledTimes(1)
  })
})

describe('AddAccountDialog galat template', () => {
  it('template belum ada → teks ramah + langkah siapkan, tanpa pesan teknis; siap → kembali ke isian', async () => {
    vi.spyOn(api, 'startAddAccount').mockResolvedValue(pend({ state: 'FAILED', detail: 'Template terminal tidak bersih: terminal64.exe tidak ada di template' }))
    vi.spyOn(api, 'terminalsSetup').mockResolvedValue({ template_ok: false, installed: [] })
    const { container } = render(<AddAccountDialog onClose={() => {}} onAdded={() => {}} />)
    typeName('baru')
    fireEvent.click(screen.getByText('Mulai'))
    expect(await screen.findByText(/belum disiapkan memakai MetaTrader 5/)).toBeTruthy()
    expect(container.textContent).not.toContain('terminal64.exe')
    expect(await screen.findByText(/Pasang aplikasi MetaTrader 5/)).toBeTruthy()
  })
})
