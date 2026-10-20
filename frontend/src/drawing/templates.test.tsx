import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api } from '../api'
import { TemplateMenu } from './TemplateMenu'
import type { Drawing } from './store'
import { _setTemplates, applyTemplate, defaultFor, fromDrawing, styleForNew, type DrawingTemplate } from './templates'

const tpl = (over: Partial<DrawingTemplate> = {}): DrawingTemplate => ({
  id: 't1', tool: 'trendline', name: 'Merah tebal', style: { color: '#f23645', width: 4, dashed: false },
  is_default: false, version: 1, ...over,
})
const drawing = (over: Partial<Drawing> = {}): Drawing => ({
  id: 'd1', tool: 'trendline', points: [{ t: 1, p: 10 }, { t: 2, p: 20 }],
  style: { color: '#2962ff', width: 1, dashed: true, text: 'catatan' }, locked: false, visible: true, z: 0, tf_visibility: 'all', ...over,
})

beforeEach(() => _setTemplates([]))
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('templates.ts (murni)', () => {
  it('applyTemplate menggabung kunci dikenal, mengabaikan kunci asing, tidak menyentuh teks', () => {
    const t = tpl({ style: { color: '#f23645', width: 4, text: 'DARI TEMPLATE', points: [1], evil: 1 } })
    const out = applyTemplate(drawing().style, t) as unknown as Record<string, unknown>
    expect(out).toEqual({ color: '#f23645', width: 4, dashed: true, text: 'catatan' })
  })

  it('fromDrawing hanya membawa kunci gaya (tanpa teks)', () => {
    expect(fromDrawing(drawing())).toEqual({ color: '#2962ff', width: 1, dashed: true })
  })

  it('gambar baru memakai template bawaan alat itu saja', () => {
    const list = [tpl({ is_default: true }), tpl({ id: 't2', tool: 'fibret', name: 'F', style: { color: '#000' }, is_default: true })]
    expect(defaultFor(list, 'trendline')?.id).toBe('t1')
    expect(styleForNew({ color: '#2962ff', width: 1, dashed: false }, 'trendline', list)).toEqual({ color: '#f23645', width: 4, dashed: false })
    expect(styleForNew({ color: '#2962ff', width: 1, dashed: false }, 'rect', list)).toEqual({ color: '#2962ff', width: 1, dashed: false })
  })
})

describe('TemplateMenu', () => {
  function fakeApi(initial: DrawingTemplate[] = []) {
    let rows = [...initial]
    vi.spyOn(api, 'drawingTemplates').mockImplementation(async () => ({ templates: rows }))
    const put = vi.spyOn(api, 'putDrawingTemplate').mockImplementation(async (id, t, version) => {
      const row = { id, ...t, version: (version ?? 0) + 1 }
      rows = [...rows.filter((r) => r.id !== id).map((r) => (t.is_default && r.tool === t.tool ? { ...r, is_default: false } : r)), row]
      return row
    })
    const del = vi.spyOn(api, 'deleteDrawingTemplate').mockImplementation(async (id) => { rows = rows.filter((r) => r.id !== id); return { deleted: true } })
    return { put, del }
  }

  it('simpan sebagai template (bawaan) memanggil API dengan gaya gambar', async () => {
    const { put } = fakeApi()
    render(<TemplateMenu d={drawing()} onApply={() => {}} />)
    fireEvent.click(screen.getByText('Template ▾'))
    fireEvent.change(screen.getByLabelText('Nama template'), { target: { value: 'Biru' } })
    fireEvent.click(screen.getByLabelText(/Jadikan bawaan/))
    fireEvent.click(screen.getByText('Simpan sebagai template…'))
    await waitFor(() => expect(put).toHaveBeenCalled())
    const [, body, version] = put.mock.calls[0]
    expect(body).toEqual({ tool: 'trendline', name: 'Biru', style: { color: '#2962ff', width: 1, dashed: true }, is_default: true })
    expect(version).toBeNull()
    expect(await screen.findByText('Biru ★')).toBeTruthy()
  })

  it('ketuk template menerapkan gaya ke gambar', async () => {
    fakeApi([tpl()])
    const onApply = vi.fn()
    render(<TemplateMenu d={drawing()} onApply={onApply} />)
    fireEvent.click(screen.getByText('Template ▾'))
    fireEvent.click(await screen.findByText('Merah tebal'))
    expect(onApply).toHaveBeenCalledWith({ color: '#f23645', width: 4, dashed: false, text: 'catatan' })
  })

  it('hapus meminta konfirmasi lalu memanggil API', async () => {
    const { del } = fakeApi([tpl()])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<TemplateMenu d={drawing()} onApply={() => {}} />)
    fireEvent.click(screen.getByText('Template ▾'))
    const x = await screen.findByLabelText('Hapus template Merah tebal')
    fireEvent.click(x)
    expect(del).not.toHaveBeenCalled()
    fireEvent.click(x)
    await waitFor(() => expect(del).toHaveBeenCalledWith('t1'))
    expect(confirm).toHaveBeenCalledTimes(2)
  })
})
