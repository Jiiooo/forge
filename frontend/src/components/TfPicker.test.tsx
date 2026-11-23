import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { TfPicker, effectiveTfFavorites, toggleTfFavorite } from './TfPicker'
import { normalizePrefs } from '../store'

const FAVS = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1']

describe('TfPicker (T17-1)', () => {
  it('favorit bawaan = 9 TF lama; tersimpan menggantikan; nama asing dibuang', () => {
    expect(effectiveTfFavorites(undefined)).toEqual(FAVS)
    expect(effectiveTfFavorites(['H2', 'X9', 'H2'])).toEqual(['H2'])
    expect(toggleTfFavorite(['M1'], 'H2')).toEqual(['M1', 'H2'])
    expect(toggleTfFavorite(['M1', 'H2'], 'M1')).toEqual(['H2'])
  })
  it('preferensi: tfFavorites ikut tersimpan setelah muat ulang', () => {
    expect(normalizePrefs({ tfFavorites: ['H2', 'M3', 'zzz'] }).tfFavorites).toEqual(['H2', 'M3'])
    expect(normalizePrefs({}).tfFavorites).toBeUndefined()
  })
  it('daftar lengkap bergrup: pilih TF baru dan ☆ favorit', () => {
    const onChange = vi.fn(), onToggleFav = vi.fn()
    render(<TfPicker value="M15" favorites={['M15', 'H1']} onChange={onChange} onToggleFav={onToggleFav} />)
    fireEvent.click(screen.getByRole('button', { name: /Buka daftar lengkap/ }))
    expect(screen.getAllByRole('menuitemradio').length).toBe(21)
    expect(screen.getByRole('group', { name: 'Jam' })).toBeTruthy()
    fireEvent.click(screen.getByLabelText('Favorit H6'))
    expect(onToggleFav).toHaveBeenCalledWith('H6')
    fireEvent.click(screen.getByRole('menuitemradio', { name: /H12/ }))
    expect(onChange).toHaveBeenCalledWith('H12')
  })
  it('TF aktif yang bukan favorit tetap tampil sebagai tombol', () => {
    render(<TfPicker value="H6" favorites={['M1']} onChange={vi.fn()} onToggleFav={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'H6' }).getAttribute('aria-pressed')).toBe('true')
  })
  it('pintasan ketik 2 lalu h = H2, tidak aktif saat mengetik di kolom isian', () => {
    const onChange = vi.fn()
    render(<><input aria-label="isi" /><TfPicker value="M15" favorites={[]} onChange={onChange} onToggleFav={vi.fn()} /></>)
    fireEvent.keyDown(window, { key: '2' }); fireEvent.keyDown(window, { key: 'h' })
    expect(onChange).toHaveBeenCalledWith('H2')
    onChange.mockClear()
    const inp = screen.getByLabelText('isi')
    fireEvent.keyDown(inp, { key: '2' }); fireEvent.keyDown(inp, { key: 'h' })
    expect(onChange).not.toHaveBeenCalled()
  })
  it('Buat timeframe sendiri: pratinjau, pesan ramah, dipakai + jadi favorit (T17-2)', () => {
    cleanup()
    const onChange = vi.fn(), onToggleFav = vi.fn()
    render(<TfPicker value="M15" favorites={['M15']} onChange={onChange} onToggleFav={onToggleFav} />)
    fireEvent.click(screen.getByRole('button', { name: /Buka daftar lengkap/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: /Buat timeframe sendiri/ }))
    const num = screen.getByLabelText('Angka')
    fireEvent.change(num, { target: { value: '45' } })
    expect(screen.getByRole('status').textContent).toBe('1 candle = 45 menit')
    fireEvent.change(num, { target: { value: '2000' } })
    expect(screen.getByRole('status').textContent).toContain('1 sampai 1439')
    expect((screen.getByRole('button', { name: 'Pakai' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.change(num, { target: { value: '45' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pakai' }))
    expect(onToggleFav).toHaveBeenCalledWith('M45')
    expect(onChange).toHaveBeenCalledWith('M45')
  })
  it('TF kustom favorit tampil di grup "Buatan sendiri"; pintasan 45 lalu m = M45', () => {
    cleanup()
    const onChange = vi.fn()
    render(<TfPicker value="M45" favorites={['M45', 'M15']} onChange={onChange} onToggleFav={vi.fn()} />)
    fireEvent.click(screen.getByRole('button', { name: /Buka daftar lengkap/ }))
    expect(screen.getByRole('group', { name: 'Buatan sendiri' })).toBeTruthy()
    fireEvent.keyDown(window, { key: '4' }); fireEvent.keyDown(window, { key: '5' }); fireEvent.keyDown(window, { key: 'm' })
    expect(onChange).toHaveBeenCalledWith('M45')
  })
})
