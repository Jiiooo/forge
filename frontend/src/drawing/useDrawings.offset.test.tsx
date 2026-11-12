// Regresi: aplikasi baru dibuka → GET gambar menjawab offset_known=false. Saat offset terdeteksi
// (health WS), toolbar gambar harus aktif tanpa ganti akun.
import { describe, expect, it, vi } from 'vitest'
import { act, renderHook, waitFor } from '@testing-library/react'

const drawingsMock = vi.fn()
vi.mock('../api', () => ({
  api: {
    drawings: (...a: unknown[]) => drawingsMock(...a),
    putDrawing: vi.fn(), deleteDrawing: vi.fn(),
  },
  live: { onDrawingsChanged: () => () => undefined, onResync: () => () => undefined },
}))
vi.mock('./templates', () => ({ refreshTemplates: () => Promise.resolve(), styleForNew: (s: unknown) => s }))
vi.mock('./tickProfile', () => ({ setProfileSource: () => undefined }))
vi.mock('./overlays', () => ({
  DEFAULT_STYLE: {}, overlayName: (t: string) => t, registerDrawingOverlays: () => undefined,
  setDrawingCount: () => undefined, toolOfOverlay: () => null,
}))

import { useDrawings } from './useDrawings'
import type { Chart } from 'klinecharts'

const chart = { removeOverlay: vi.fn(), overrideOverlay: vi.fn(), createOverlay: vi.fn(), getOverlays: () => [] } as unknown as Chart
const opts = { cursor: 'cross', magnet: 'off', stay: false, lockAll: false, hidden: false,
               style: { color: '#fff', width: 1, dashed: false } } as const

describe('useDrawings: offset jam broker datang belakangan', () => {
  it('toolbar aktif begitu offset terdeteksi, tanpa ganti akun', async () => {
    let known = false
    drawingsMock.mockImplementation(() => Promise.resolve({ symbol_key: 'XAUUSD', offset_known: known, drawings: [] }))
    const { result, rerender } = renderHook(({ off }) => useDrawings(chart, 'a1', 'XAUUSD', 'M30', 3, off, opts as never),
                                           { initialProps: { off: false } })
    await waitFor(() => expect(drawingsMock).toHaveBeenCalledTimes(1))
    expect(result.current.blockedReason).toBe('Menunggu jam server broker terdeteksi')

    known = true
    await act(async () => { rerender({ off: true }) })
    await waitFor(() => expect(result.current.blockedReason).toBe(''))
    expect(drawingsMock).toHaveBeenCalledTimes(2)
  })
})
