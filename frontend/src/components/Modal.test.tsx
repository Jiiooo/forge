import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Modal } from './Modal'

afterEach(cleanup)

describe('Modal', () => {
  it('menutup lewat X, Esc, dan klik overlay; fokus masuk ke kontrol pertama', () => {
    const onClose = vi.fn()
    const { container } = render(<Modal title="Uji" onClose={onClose}><input aria-label="a" /><button>b</button></Modal>)
    expect(document.activeElement).toBe(screen.getByLabelText('a'))
    fireEvent.click(screen.getByLabelText('Tutup dialog'))
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.mouseDown(container.querySelector('.modal-wrap')!)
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
