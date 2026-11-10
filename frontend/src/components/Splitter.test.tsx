import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Splitter } from './Splitter'

function setup(over: Partial<Parameters<typeof Splitter>[0]> = {}) {
  const p = { onDrag: vi.fn(), onCommit: vi.fn(), onCollapse: vi.fn(), onReset: vi.fn() }
  render(<Splitter orientation="vertical" label="Lebar kolom kanan" value={300} min={220} max={520} invert {...p} {...over} />)
  return { p, sep: screen.getByRole('separator', { name: 'Lebar kolom kanan' }) }
}

afterEach(cleanup)

describe('Splitter', () => {
  it('ARIA lengkap', () => {
    const { sep } = setup()
    expect(sep.getAttribute('aria-orientation')).toBe('vertical')
    expect(sep.getAttribute('aria-valuenow')).toBe('300')
    expect(sep.getAttribute('aria-valuemin')).toBe('220')
    expect(sep.getAttribute('aria-valuemax')).toBe('520')
  })
  it('panah menggeser 16 px (invert: kiri = membesar) dan dikunci ke batas', () => {
    const { p, sep } = setup()
    fireEvent.keyDown(sep, { key: 'ArrowLeft' })
    expect(p.onCommit).toHaveBeenLastCalledWith(316)
    fireEvent.keyDown(sep, { key: 'ArrowRight' })
    expect(p.onCommit).toHaveBeenLastCalledWith(284)
  })
  it('Home melipat, dobel-klik mereset', () => {
    const { p, sep } = setup()
    fireEvent.keyDown(sep, { key: 'Home' })
    expect(p.onCollapse).toHaveBeenCalled()
    fireEvent.doubleClick(sep)
    expect(p.onReset).toHaveBeenCalled()
  })
  it('seret: drag selama gerak, commit saat lepas, kelas body dibersihkan', () => {
    const { p, sep } = setup()
    fireEvent.pointerDown(sep, { clientX: 500, pointerId: 1, button: 0 })
    expect(document.body.classList.contains('resizing')).toBe(true)
    fireEvent.pointerMove(sep, { clientX: 450, pointerId: 1 })
    expect(p.onDrag).toHaveBeenLastCalledWith(350)
    fireEvent.pointerUp(sep, { clientX: 450, pointerId: 1 })
    expect(p.onCommit).toHaveBeenCalledWith(350)
    expect(document.body.classList.contains('resizing')).toBe(false)
  })
  it('tombol lipat/buka punya aria-label', () => {
    const onToggleCollapse = vi.fn()
    setup({ onToggleCollapse, collapsed: true })
    fireEvent.click(screen.getByRole('button', { name: 'Buka Lebar kolom kanan' }))
    expect(onToggleCollapse).toHaveBeenCalled()
  })
})
