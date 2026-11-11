import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, normalizeLayout, normalizePrefs } from './store'

describe('normalizePrefs', () => {
  it('data kosong/rusak kembali ke bawaan', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS)
    expect(normalizePrefs('rusak')).toEqual(DEFAULT_PREFS)
  })

  it('membuang nilai yang tidak dikenal tanpa merusak yang valid', () => {
    const p = normalizePrefs({
      account: 'ex1',
      perAccount: { ex1: { symbol: 'XAUUSD', tf: 'H1' }, ex2: { symbol: 'EURUSD', tf: 'X9' } },
      chartType: 'pie',
      indicators: [{ name: 'MA', params: [5, 10] }, { name: 'HACK', params: [1] }],
    })
    expect(p.account).toBe('ex1')
    expect(p.perAccount).toEqual({ ex1: { symbol: 'XAUUSD', tf: 'H1' } })
    expect(p.chartType).toBe('candle_solid')
    expect(p.indicators.map((i) => [i.type, i.inputs.period, i.inputs.method])).toEqual([['MT5_MA', 5, 'SMA'], ['MT5_MA', 10, 'SMA']])
  })
})

describe('migrasi indikator lama → instance MT5 (T7B-1)', () => {
  const mig = (indicators: unknown) => normalizePrefs({ indicators })
  const brief = (p: ReturnType<typeof normalizePrefs>) => p.indicators.map((i) => [i.type, ...Object.values(i.inputs)])

  it('MA 5,10,30,60 → 4 MT5_MA Simple Close, warna berbeda', () => {
    const p = mig([{ name: 'MA', params: [5, 10, 30, 60] }])
    expect(p.indicators).toHaveLength(4)
    expect(p.indicators.map((i) => i.inputs)).toEqual([5, 10, 30, 60].map((period) => ({ period, shift: 0, method: 'SMA', price: 'CLOSE' })))
    expect(new Set(p.indicators.map((i) => i.style.buffers.MA.color)).size).toBe(4)
  })

  it('EMA → MT5_MA Exponential per periode; RSI → satu per periode', () => {
    expect(mig([{ name: 'EMA', params: [6, 12] }]).indicators.map((i) => [i.inputs.period, i.inputs.method])).toEqual([[6, 'EMA'], [12, 'EMA']])
    expect(mig([{ name: 'RSI', params: [6, 12, 24] }]).indicators.map((i) => [i.type, i.inputs.period])).toEqual([['MT5_RSI', 6], ['MT5_RSI', 12], ['MT5_RSI', 24]])
  })

  it('BOLL, MACD, VOL', () => {
    const p = mig([{ name: 'BOLL', params: [30, 2.5] }, { name: 'MACD', params: [8, 17, 5] }, { name: 'VOL', params: [5, 10, 20] }])
    expect(p.indicators.map((i) => i.type)).toEqual(['MT5_BANDS', 'MT5_MACD', 'MT5_VOLUMES'])
    expect(p.indicators[0].inputs).toMatchObject({ period: 30, deviation: 2.5 })
    expect(p.indicators[1].inputs).toMatchObject({ fast: 8, slow: 17, signal: 5 })
    expect(p.indicators[2].inputs).toEqual({ volume: 'TICK' })
    expect(p.indicatorNote).toBe('macd')
  })

  it('catatan MACD hanya bila ada MACD lama', () => {
    expect(mig([{ name: 'MA', params: [5] }]).indicatorNote).toBeUndefined()
  })

  it('bawaan: VOL + MA 5/10/30/60 dalam bentuk baru', () => {
    expect(brief(DEFAULT_PREFS).map((r) => r[0])).toEqual(['MT5_VOLUMES', 'MT5_MA', 'MT5_MA', 'MT5_MA', 'MT5_MA'])
    expect(normalizePrefs({}).indicators).toEqual(DEFAULT_PREFS.indicators)
  })

  it('campuran bentuk lama dan baru; instance baru dipertahankan', () => {
    const fresh = normalizePrefs({ indicators: [{ name: 'RSI', params: [14] }] }).indicators[0]
    const p = mig([{ ...fresh, id: 'keep', inputs: { ...fresh.inputs, period: 21 } }, { name: 'MA', params: [20] }])
    expect(p.indicators.map((i) => [i.id, i.type, i.inputs.period])).toEqual([['keep', 'MT5_RSI', 21], ['MA-0', 'MT5_MA', 20]])
  })

  it('pine:x dipertahankan apa adanya; tipe asing dibuang', () => {
    const pine = { id: 'p1', type: 'pine:abc', inputs: { len: 9 }, style: { buffers: {} }, visible: true }
    const p = mig([pine, { id: 'x', type: 'EVIL', inputs: {}, style: { buffers: {} }, visible: true }, { name: 'HACK', params: [1] }, 'rusak', null])
    expect(p.indicators).toEqual([pine])
  })

  it('input rusak → bawaan spec', () => {
    const p = mig([{ id: 'a', type: 'MT5_MA', inputs: { period: -3, shift: 'x', method: 'ZZZ', price: 7 }, style: { buffers: { MA: { color: 'merah', width: 99, style: 'wow' } } } }])
    expect(p.indicators[0].inputs).toEqual({ period: 14, shift: 0, method: 'SMA', price: 'CLOSE' })
    expect(p.indicators[0].style.buffers.MA).toEqual({ color: '#ef5350', width: 1, style: 'line', visible: true })
    expect(mig([{ name: 'MA', params: [-1, 'x'] }]).indicators.map((i) => i.inputs.period)).toEqual([14])
  })

  it('idempoten: normalisasi dua kali = sama (semua jenis lama)', () => {
    const once = mig([
      { name: 'VOL', params: [5] }, { name: 'MA', params: [5, 10] }, { name: 'EMA', params: [12] }, { name: 'BOLL', params: [20, 2] },
      { name: 'RSI', params: [6, 12] }, { name: 'MACD', params: [12, 26, 9] }, { id: 'p', type: 'pine:q', inputs: {}, style: {}, visible: true },
    ])
    expect(normalizePrefs(once)).toEqual(once)
  })

  it('id kembar dibuat unik', () => {
    const one = normalizePrefs({ indicators: [{ name: 'RSI', params: [14] }] }).indicators[0]
    const p = mig([one, one, one])
    expect(new Set(p.indicators.map((i) => i.id)).size).toBe(3)
  })

  it('batas 20 instance', () => {
    const p = mig([{ name: 'MA', params: Array.from({ length: 30 }, (_, i) => i + 1) }])
    expect(p.indicators).toHaveLength(20)
  })
})

describe('normalizePrefs theme', () => {
  it('bawaan system; nilai valid dipertahankan; rusak kembali ke system', () => {
    expect(normalizePrefs({}).theme).toBe('system')
    expect(normalizePrefs({ theme: 'light' }).theme).toBe('light')
    expect(normalizePrefs({ theme: 'dark' }).theme).toBe('dark')
    expect(normalizePrefs({ theme: 'neon' }).theme).toBe('system')
    expect(normalizePrefs({ theme: 5 }).theme).toBe('system')
  })
})

describe('normalizeLayout (T9-3)', () => {
  it('tanpa layout → tidak ada field layout', () => {
    expect(normalizePrefs({}).layout).toBeUndefined()
    expect(normalizeLayout('x')).toBeUndefined()
  })
  it('membuang non-angka dan meng-clamp ke batas', () => {
    expect(normalizeLayout({ sideW: 9999, bottomH: 5, splitRatio: 0.99, sideCollapsed: 'ya', bottomCollapsed: true }))
      .toEqual({ sideW: 520, bottomH: 120, splitRatio: 0.9, bottomCollapsed: true })
    expect(normalizeLayout({ sideW: 'x', bottomH: NaN, splitRatio: null })).toBeUndefined()
  })
  it('dialog harus lengkap; ukuran di-clamp', () => {
    expect(normalizeLayout({ dialog: { w: 100, h: 100 } })).toEqual({ dialog: { w: 420, h: 320 } })
    expect(normalizeLayout({ dialog: { w: 500 } })).toBeUndefined()
  })
  it('masuk lewat normalizePrefs', () => {
    expect(normalizePrefs({ layout: { sideW: 400 } }).layout).toEqual({ sideW: 400 })
  })
})

describe('candleTimer (T9-4)', () => {
  it('bawaan true; boolean tersimpan dipertahankan; nilai lain → true', () => {
    expect(normalizePrefs({}).candleTimer).toBe(true)
    expect(normalizePrefs({ candleTimer: false }).candleTimer).toBe(false)
    expect(normalizePrefs({ candleTimer: 'x' }).candleTimer).toBe(true)
  })
})

describe('chartSettings di prefs (T10-2)', () => {
  it('bertahan lewat normalizePrefs; nilai rusak dibuang', () => {
    const p = normalizePrefs({ chartSettings: { prevClose: true, precision: 99, body: { up: 'x', down: '#ff0000' } },
      chartSettingTemplates: [{ name: 'a', settings: { yType: 'logarithm' } }, { name: '' }] })
    expect(p.chartSettings).toEqual({ prevClose: true, body: { down: '#ff0000' } })
    expect(p.chartSettingTemplates).toEqual([{ name: 'a', settings: { yType: 'logarithm' } }])
  })
  it('tanpa pengaturan: field tidak ada', () => {
    const p = normalizePrefs({})
    expect(p.chartSettings).toBeUndefined()
    expect(p.chartSettingTemplates).toBeUndefined()
  })
})
