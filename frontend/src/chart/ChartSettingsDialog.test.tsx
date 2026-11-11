import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChartSettingsDialog, type ChartSettingsDialogProps } from './ChartSettingsDialog'
import type { ChartSettings } from './chartSettings'

afterEach(cleanup)

function setup(over: Partial<ChartSettingsDialogProps> = {}, initial: ChartSettings = {}) {
  const p: ChartSettingsDialogProps = {
    theme: 'dark', initial, watermarkDefault: 'XAUUSD, M15', templates: [], onTemplates: vi.fn(),
    onPreview: vi.fn(), onSave: vi.fn(), onCancel: vi.fn(), ...over,
  }
  render(<ChartSettingsDialog {...p} />)
  return p
}
const last = (fn: unknown) => { const m = (fn as ReturnType<typeof vi.fn>).mock.calls; return m[m.length - 1][0] as ChartSettings }

describe('ChartSettingsDialog', () => {
  it('hanya tab Simbol, Kanvas, Skala & garis', () => {
    setup()
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Simbol', 'Kanvas', 'Skala & garis'])
  })

  it('pratinjau langsung, OK menyimpan draft', () => {
    const p = setup()
    fireEvent.click(screen.getByLabelText('Warna bar berdasarkan close sebelumnya'))
    expect(last(p.onPreview)).toEqual({ prevClose: true })
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(p.onSave).toHaveBeenCalledWith({ prevClose: true })
    expect(p.onCancel).not.toHaveBeenCalled()
  })

  it('Batal tidak menyimpan; Esc dan X sama dengan Batal', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByLabelText('Tutup dialog'))
    expect(p.onCancel).toHaveBeenCalledTimes(3)
    expect(p.onSave).not.toHaveBeenCalled()
  })

  it('centang mati dan reset warna ke tema', () => {
    const p = setup({}, { body: { up: '#00ff00' } })
    expect(screen.getByLabelText('Kembalikan Body naik ke tema')).toHaveProperty('disabled', false)
    fireEvent.click(screen.getByLabelText('Kembalikan Body naik ke tema'))
    expect(last(p.onPreview)).toEqual({})
    fireEvent.click(screen.getByLabelText('Border'))
    expect(last(p.onPreview)).toEqual({ border: { on: false } })
    fireEvent.click(screen.getByLabelText('Border'))
    expect(last(p.onPreview)).toEqual({})
  })

  it('warna dan presisi', () => {
    const p = setup()
    fireEvent.change(screen.getByLabelText('Body turun'), { target: { value: '#112233' } })
    expect(last(p.onPreview)).toEqual({ body: { down: '#112233' } })
    fireEvent.change(screen.getByDisplayValue('Bawaan simbol'), { target: { value: '3' } })
    expect(last(p.onPreview).precision).toBe(3)
  })

  it('Kembalikan semua mengosongkan override', () => {
    const p = setup({}, { prevClose: true, yType: 'logarithm' })
    fireEvent.click(screen.getByRole('button', { name: 'Kembalikan semua' }))
    expect(last(p.onPreview)).toEqual({})
    fireEvent.click(screen.getByRole('button', { name: 'OK' }))
    expect(p.onSave).toHaveBeenCalledWith({})
  })

  it('tab Kanvas: watermark dan grid; tab Skala: sumbu Y', () => {
    const p = setup()
    fireEvent.click(screen.getByRole('tab', { name: 'Kanvas' }))
    fireEvent.click(screen.getByLabelText('Watermark'))
    fireEvent.change(screen.getByLabelText('Teks watermark'), { target: { value: 'Emas' } })
    fireEvent.click(screen.getByLabelText('Grid vertikal'))
    expect(last(p.onPreview)).toEqual({ watermark: { on: true, text: 'Emas' }, gridV: { on: false } })
    fireEvent.click(screen.getByRole('tab', { name: 'Skala & garis' }))
    fireEvent.change(screen.getByLabelText('Posisi skala harga'), { target: { value: 'left' } })
    fireEvent.change(screen.getByLabelText('Jenis skala harga'), { target: { value: 'percentage' } })
    fireEvent.click(screen.getByLabelText('Garis harga terakhir'))
    expect(last(p.onPreview)).toMatchObject({ yPos: 'left', yType: 'percentage', lastLine: false })
  })

  it('template: simpan, terapkan, hapus, bawaan aplikasi', () => {
    const p = setup({ templates: [{ name: 'Gelap polos', settings: { prevClose: true } }] }, { yType: 'logarithm' })
    fireEvent.click(screen.getByRole('button', { name: /Template/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Simpan sebagai…' }))
    fireEvent.change(screen.getByLabelText('Nama template'), { target: { value: 'Baru' } })
    fireEvent.click(screen.getByRole('button', { name: 'Simpan' }))
    expect(p.onTemplates).toHaveBeenCalledWith([
      { name: 'Gelap polos', settings: { prevClose: true } }, { name: 'Baru', settings: { yType: 'logarithm' } }])
    fireEvent.click(screen.getByRole('button', { name: /Template/ }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Terapkan: Gelap polos' }))
    expect(last(p.onPreview)).toEqual({ prevClose: true })
    fireEvent.click(screen.getByRole('button', { name: /Template/ }))
    fireEvent.click(screen.getByLabelText('Hapus template Gelap polos'))
    expect(p.onTemplates).toHaveBeenLastCalledWith([])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bawaan aplikasi' }))
    expect(last(p.onPreview)).toEqual({})
  })
})
