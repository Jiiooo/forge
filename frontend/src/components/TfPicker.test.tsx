import { fireEvent, render, screen } from '@testing-library/react'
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
})
