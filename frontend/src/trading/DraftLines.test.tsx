import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render } from '@testing-library/react'
import { DraftLines, type DraftLine } from './DraftLines'

afterEach(cleanup)
function fakeChart() {
  const overlays: any[] = []
  const chart = {
    getDataList: () => [{ timestamp: 1000 }],
    removeOverlay: vi.fn(() => { overlays.length = 0 }),
    createOverlay: vi.fn((cfg: any) => { overlays.push(cfg); return cfg.id }),
    overrideOverlay: vi.fn(),
  }
  return { chart: chart as never, overlays, spy: chart }
}
const L: DraftLine[] = [{ kind: 'sl', price: 100, label: 'DRAF SL' }, { kind: 'tp', price: 110, label: 'DRAF TP' }]

describe('DraftLines', () => {
  it('membuat overlay draf per garis; tersembunyi saat replay', () => {
    const f = fakeChart()
    const { rerender } = render(<DraftLines chart={f.chart} lines={L} digits={2} hidden={false} locked={false} onMove={vi.fn()} />)
    expect(f.overlays.map((o) => o.id)).toEqual(['draft-sl', 'draft-tp'])
    expect(f.overlays[0]).toMatchObject({ name: 'tdDraftLine', groupId: 'td-draft', lock: false })
    rerender(<DraftLines chart={f.chart} lines={L} digits={2} hidden locked={false} onMove={vi.fn()} />)
    expect(f.overlays).toHaveLength(0)
  })
  it('geser memanggil onMove dengan harga dibulatkan ke digits', () => {
    const f = fakeChart()
    const onMove = vi.fn()
    render(<DraftLines chart={f.chart} lines={L} digits={2} hidden={false} locked={false} onMove={onMove} />)
    f.overlays[0].onPressedMoveEnd({ overlay: { id: 'draft-sl', points: [{ timestamp: 1000, value: 98.7654 }] } })
    expect(onMove).toHaveBeenCalledWith('sl', 98.77)
  })
  it('tidak bergeser = tidak onMove; alat gambar aktif = terkunci', () => {
    const f = fakeChart()
    const onMove = vi.fn()
    render(<DraftLines chart={f.chart} lines={L} digits={2} hidden={false} locked onMove={onMove} />)
    expect(f.overlays[0].lock).toBe(true)
    f.overlays[0].onPressedMoveEnd({ overlay: { id: 'draft-sl', points: [{ timestamp: 1000, value: 100.001 }] } })
    expect(onMove).not.toHaveBeenCalled()
  })
})
