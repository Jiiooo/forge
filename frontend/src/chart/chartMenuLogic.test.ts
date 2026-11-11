import { describe, expect, it, vi } from 'vitest'
import type { Chart } from 'klinecharts'
import { markOverlayRightClick, menuItems, orderChoices, overlayRightClickRecent, priceAt, resetChartView, type MenuCtx } from './chartMenuLogic'

const BID = 100, ASK = 100.3
const ctx = (over: Partial<MenuCtx> = {}): MenuCtx => ({
  price: 101, digits: 2, bid: BID, ask: ASK, drawingCount: 3, indicatorCount: 2, replaying: false, templates: [], ...over,
})

describe('orderChoices (D2)', () => {
  it('di atas ask: Sell limit dan Buy stop', () => {
    expect(orderChoices(101, BID, ASK).map((c) => `${c.side} ${c.type}`)).toEqual(['sell limit', 'buy stop'])
  })
  it('di bawah bid: Buy limit dan Sell stop', () => {
    expect(orderChoices(99, BID, ASK).map((c) => `${c.side} ${c.type}`)).toEqual(['buy limit', 'sell stop'])
  })
  it('di antara bid dan ask, atau tanpa quote: tidak ada pilihan', () => {
    expect(orderChoices(100.1, BID, ASK)).toEqual([])
    expect(orderChoices(101, null, null)).toEqual([])
  })
})

describe('menuItems', () => {
  const ids = (c: MenuCtx) => menuItems(c).map((i) => i.id)
  it('berisi item order saat harga di luar spread', () => {
    expect(ids(ctx())).toContain('order-sell-limit')
    expect(ids(ctx())).toContain('order-buy-stop')
    expect(menuItems(ctx()).find((i) => i.id === 'order-sell-limit')!.label).toBe('Sell limit @ 101.00')
  })
  it('item order nonaktif dengan alasan: replay, terkunci, di antara bid-ask', () => {
    const lock = menuItems(ctx({ orderLock: 'Chart sedang replay' })).find((i) => i.id === 'order-none')!
    expect(lock.disabled).toBe(true)
    expect(lock.reason).toBe('Chart sedang replay')
    expect(menuItems(ctx({ price: 100.1 })).find((i) => i.id === 'order-none')!.reason).toContain('antara')
    expect(menuItems(ctx({ bid: null, ask: null })).find((i) => i.id === 'order-none')!.reason).toBe('Menunggu harga')
  })
  it('hapus nonaktif bila jumlah 0; alert nonaktif saat replay', () => {
    const items = menuItems(ctx({ drawingCount: 0, indicatorCount: 0, replaying: true }))
    expect(items.find((i) => i.id === 'rm-drawings')!.disabled).toBe(true)
    expect(items.find((i) => i.id === 'rm-indicators')!.disabled).toBe(true)
    expect(items.find((i) => i.id === 'alert')!.disabled).toBe(true)
  })
  it('submenu template berisi template; tanpa template ada penanda kosong', () => {
    const t = menuItems(ctx({ templates: [{ id: 'a', label: 'Garis — merah', isDefault: true }] })).find((i) => i.id === 'templates')!
    expect(t.submenu![0].label).toContain('bawaan')
    expect(menuItems(ctx()).find((i) => i.id === 'templates')!.submenu![0].disabled).toBe(true)
  })
})

function fakeChart(main = { left: 0, top: 0, width: 500, height: 300 }, value: number | undefined = 123.456) {
  return {
    getSize: vi.fn(() => main),
    convertFromPixel: vi.fn(() => [{ value }]),
    setBarSpace: vi.fn(), scrollToRealTime: vi.fn(),
  } as unknown as Chart & { convertFromPixel: ReturnType<typeof vi.fn>; setBarSpace: ReturnType<typeof vi.fn>; scrollToRealTime: ReturnType<typeof vi.fn> }
}

describe('priceAt (D3)', () => {
  it('membulatkan ke digits', () => { expect(priceAt(fakeChart(), 10, 10, 2)).toBe(123.46) })
  it('di luar area utama candle pane (sumbu/sub-pane): null, tanpa konversi', () => {
    const c = fakeChart()
    expect(priceAt(c, 600, 10, 2)).toBeNull()
    expect(priceAt(c, 10, 400, 2)).toBeNull()
    expect(c.convertFromPixel).not.toHaveBeenCalled()
  })
  it('nilai tidak valid: null', () => { expect(priceAt(fakeChart(undefined, NaN), 1, 1, 2)).toBeNull() })
})

describe('penanda klik kanan overlay (D7) dan reset', () => {
  it('recent hanya sebentar', () => {
    markOverlayRightClick()
    expect(overlayRightClickRecent()).toBe(true)
    expect(overlayRightClickRecent(performance.now() + 5000)).toBe(false)
  })
  it('resetChartView', () => {
    const c = fakeChart()
    resetChartView(c)
    expect(c.setBarSpace).toHaveBeenCalledWith(10)
    expect(c.scrollToRealTime).toHaveBeenCalled()
  })
})
