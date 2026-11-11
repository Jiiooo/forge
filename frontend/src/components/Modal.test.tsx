import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Modal } from './Modal'

afterEach(cleanup)

describe('Modal', () => {
  it('dirender lewat portal ke body, bukan di dalam induk ber-transform (dialog pengaturan gambar terpotong)', () => {
    const { container } = render(<div style={{ transform: 'translateX(-50%)' }} className="float-props"><Modal title="Properti" onClose={() => {}}><input /></Modal></div>)
    const dlg = screen.getByRole('dialog')
    expect(container.querySelector('.float-props')!.contains(dlg)).toBe(false)
    expect(dlg.closest('.modal-wrap')!.parentElement).toBe(document.body)
  })
  it('menutup lewat X, Esc, dan klik overlay; fokus masuk ke kontrol pertama', () => {
    const onClose = vi.fn()
    render(<Modal title="Uji" onClose={onClose}><input aria-label="a" /><button>b</button></Modal>)
    expect(document.activeElement).toBe(screen.getByLabelText('a'))
    fireEvent.click(screen.getByLabelText('Tutup dialog'))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.mouseDown(document.body.querySelector('.modal-wrap')!)
    expect(onClose).toHaveBeenCalledTimes(3)
  })
  it('Tab dari kontrol terakhir kembali ke kontrol pertama (fokus terperangkap)', () => {
    render(<Modal title="Uji" onClose={() => {}}><button>b</button></Modal>)
    const last = screen.getByText('b')
    last.focus()
    fireEvent.keyDown(window, { key: 'Tab' })
    expect(document.activeElement).toBe(screen.getByLabelText('Tutup dialog'))
  })
})
