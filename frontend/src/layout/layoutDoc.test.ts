import { describe, expect, it } from 'vitest'
import { DEFAULT_PREFS, normalizePrefs, type UiPrefs } from '../store'
import { migrateFromPrefs, normalizeLayoutDoc, overlayPrefs, serializeDoc, splitUpdate } from './layoutDoc'

const prefs = (over: Partial<UiPrefs> = {}): UiPrefs => normalizePrefs({
  ...DEFAULT_PREFS, account: 'acc1', perAccount: { acc1: { symbol: 'XAUUSD', tf: 'H1' }, acc2: { symbol: 'EURUSD', tf: 'M5' } },
  chartType: 'heikin_ashi', chartSettings: { timezone: 'Asia/Jakarta' }, layout: { sideW: 333, bottomCollapsed: true }, ...over,
})

describe('migrateFromPrefs', () => {
  it('membuat 1 slot identik dengan prefs lama', () => {
    const p = prefs()
    const doc = migrateFromPrefs(p)
    expect(doc.grid).toBe('1')
    expect(doc.slots).toHaveLength(1)
    expect(doc.slots[0]).toMatchObject({ id: 's1', account: 'acc1', symbol: 'XAUUSD', tf: 'H1', chartType: p.chartType })
    expect(doc.slots[0].indicators).toEqual(p.indicators)
    expect(doc.slots[0].chartSettings).toEqual(p.chartSettings)
    expect(doc.panels).toEqual(p.layout)
    expect(doc.autosave).toBe(true)
  })

  it('overlay hasilnya sama dengan prefs lama (tampilan tidak berubah)', () => {
    const p = prefs()
    const v = overlayPrefs(p, migrateFromPrefs(p))
    for (const k of ['account', 'chartType', 'indicators', 'chartSettings', 'layout', 'perAccount'] as const) {
      expect(v[k]).toEqual(p[k])
    }
  })
})

describe('normalizeLayoutDoc', () => {
  it('membuang data rusak dan menjaga jumlah slot = sel grid', () => {
    const doc = normalizeLayoutDoc({
      grid: 'aneh', slots: [{ tf: 'ZZ', chartType: 'nope', indicators: 'x', account: 5 }, null, 7], sync: { crosshair: 'ya' },
      panels: { sideW: 'besar' }, autosave: 'x',
    })
    expect(doc.grid).toBe('1')
    expect(doc.slots).toHaveLength(1)
    expect(doc.slots[0]).toMatchObject({ tf: 'M15', chartType: DEFAULT_PREFS.chartType })
    expect(doc.slots[0].account).toBeUndefined()
    expect(doc.sync).toEqual({ crosshair: false, symbol: false, tf: false, time: false })
    expect(doc.panels).toBeUndefined()
    expect(doc.autosave).toBe(true)
  })

  it('grid 2v menghasilkan 2 slot dengan id unik', () => {
    const doc = normalizeLayoutDoc({ grid: '2v', slots: [{ id: 's1', tf: 'H4' }] })
    expect(doc.slots.map((s) => s.id)).toEqual(['s1', 's2'])
    expect(doc.slots[0].tf).toBe('H4')
  })
})

describe('serializeDoc', () => {
  it('tidak pernah menyertakan `active` (E10-3)', () => {
    const doc = { ...migrateFromPrefs(prefs()), active: 's1' }
    expect(serializeDoc(doc as never)).not.toContain('"active"')
  })
})

describe('splitUpdate', () => {
  it('perubahan chart masuk ke slot, prefs global tidak tersentuh', () => {
    const p = prefs(), doc = migrateFromPrefs(p)
    const r = splitUpdate(p, doc, (x) => ({ ...x, chartType: 'candle_solid', indicators: [] }))
    expect(r.doc.slots[0].chartType).toBe('candle_solid')
    expect(r.doc.slots[0].indicators).toEqual([])
    expect(r.prefs.theme).toBe(p.theme)
  })

  it('ganti simbol/TF memperbarui slot dan perAccount; ganti akun memakai simbol terakhir akun itu', () => {
    const p = prefs(), doc = migrateFromPrefs(p)
    const a = splitUpdate(p, doc, (x) => ({ ...x, perAccount: { ...x.perAccount, acc1: { symbol: 'GBPUSD', tf: 'M30' } } }))
    expect(a.doc.slots[0]).toMatchObject({ symbol: 'GBPUSD', tf: 'M30' })
    expect(a.prefs.perAccount.acc1).toEqual({ symbol: 'GBPUSD', tf: 'M30' })
    const b = splitUpdate(a.prefs, a.doc, (x) => ({ ...x, account: 'acc2' }))
    expect(b.doc.slots[0]).toMatchObject({ account: 'acc2', symbol: 'EURUSD', tf: 'M5' })
  })

  it('field global (tema) masuk prefs, ukuran panel masuk layout, penghapusan chartSettings berlaku', () => {
    const p = prefs(), doc = migrateFromPrefs(p)
    const r = splitUpdate(p, doc, ({ chartSettings: _c, ...x }) => ({ ...x, theme: 'dark', layout: { ...x.layout, sideW: 400 } }))
    expect(r.prefs.theme).toBe('dark')
    expect(r.doc.panels?.sideW).toBe(400)
    expect(r.doc.slots[0].chartSettings).toBeUndefined()
  })

  it('pembaruan tanpa perubahan mengembalikan doc yang sama (tidak memicu simpan)', () => {
    const p = prefs(), doc = migrateFromPrefs(p)
    expect(splitUpdate(p, doc, (x) => x).doc).toBe(doc)
  })
})
