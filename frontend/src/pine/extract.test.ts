// @vitest-environment node
// Pemetaan keluaran PineTS ASLI (bukan tiruan): fungsi extractPlots yang sama dengan yang berjalan di iframe.
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { PineTS } from 'pinets'
import { EXTRACT_SRC } from './runner-src'
import { sanitizeResult, type PineBar, type PineResult } from './host'
import { overrides, scanInputs } from './inputs'

const extractPlots = new Function(`${EXTRACT_SRC}; return extractPlots`)() as (ctx: unknown, n: number, max: number) => PineResult
const fx = (n: string) => readFileSync(resolve(import.meta.dirname, '__fixtures__', n + '.pine'), 'utf8')

function loadBars(): PineBar[] {
  const t = gunzipSync(readFileSync(resolve(import.meta.dirname, '../indicators/mt5/__golden__/XAUUSD_H1_default.csv.gz'))).toString().trim().split('\n')
  return t.slice(1).map((l) => l.split(',')).map((r) => ({ openTime: Number(r[0]) * 1000, open: +r[1], high: +r[2], low: +r[3], close: +r[4], volume: +r[5] }))
}
const BARS = loadBars().slice(-300)

async function run(src: string, inputs: Record<string, number | string | boolean> = {}) {
  const p = new PineTS(BARS)
  let ctx = await p.run(src)
  if (Object.keys(inputs).length) ctx = await new PineTS(BARS).runPretranspiled(p.transpiledCode as Function, inputs)
  const raw = extractPlots(ctx, BARS.length, 64)
  return sanitizeResult(JSON.parse(JSON.stringify(raw)), BARS.length)   // lewat JSON = seperti postMessage
}
const last = (a: (number | null)[] | null) => (a as (number | null)[]).at(-1) as number

describe('pemetaan keluaran PineTS asli', () => {
  it('s01: plot garis berwarna; input mengubah hasil, sama dengan mengganti literal di source', async () => {
    const base = await run(fx('s01_inputs_ma'))
    expect(base.overlay).toBe(true)
    expect(base.plots.map((p) => [p.title, p.kind])).toEqual([['MA', 'line'], ['MAx', 'line'], ['WMA', 'line']])
    expect(base.plots[0].color?.toLowerCase()).toBe('#ff9800')
    const src = fx('s01_inputs_ma')
    const ov = overrides(scanInputs(src), { len: 5, useEma: false })
    expect(ov).toEqual({ len: 5, useEma: false })
    const viaInput = await run(src, ov)
    const viaLiteral = await run(src.replace('input.int(14', 'input.int(5').replace('input.bool(true', 'input.bool(false'))
    expect(last(viaInput.plots[0].values)).toBeCloseTo(last(viaLiteral.plots[0].values), 9)
    expect(Math.abs(last(viaInput.plots[0].values) - last(base.plots[0].values))).toBeGreaterThan(0.001)
  })
  it('s01: input.source memilih sumber', async () => {
    const src = fx('s01_inputs_ma')
    const viaInput = await run(src, { src: 'high', kind: 'close' })
    const viaLiteral = await run(src.replace('input.source(close', 'input.source(high'))
    expect(last(viaInput.plots[0].values)).toBeCloseTo(last(viaLiteral.plots[0].values), 9)
  })
  it('s03: hline → level, stepline, circles, fill antar dua hline', async () => {
    const r = await run(fx('s03_rsi_stoch'))
    expect(r.overlay).toBe(false)
    expect(r.plots.map((p) => p.kind)).toEqual(expect.arrayContaining(['line', 'hline', 'step', 'circles', 'fill']))
    expect(r.plots.filter((p) => p.kind === 'hline').map((p) => p.level)).toEqual([70, 30])
    const fill = r.plots.find((p) => p.kind === 'fill')!
    expect([fill.plot1, fill.plot2]).toEqual(['#1', '#2'])
    expect(fill.values).toBeNull()
    for (const p of r.plots.filter((x) => x.kind === 'line' || x.kind === 'step')) expect(p.values).toHaveLength(BARS.length)
  })
  it('s10: bgcolor, warna per bar, fill antar plot, plotshape label', async () => {
    const r = await run(fx('s10_visual'))
    const bg = r.plots.find((p) => p.kind === 'background')!
    expect(bg.values!.some((v) => v === 1)).toBe(true)
    expect(bg.colors!.some((c) => c !== null)).toBe(true)
    const fast = r.plots.find((p) => p.title === 'fast')!
    expect(fast.colors!.some((c) => c !== null && c !== fast.color)).toBe(true)   // warna per bar berbeda dari warna dasar (hijau vs merah)
    const fill = r.plots.find((p) => p.kind === 'fill')!
    expect([fill.plot1, fill.plot2]).toEqual(['fast', 'slow'])
    const buy = r.plots.find((p) => p.title === 'buy')!
    expect(buy).toMatchObject({ kind: 'shape', location: 'BelowBar', text: 'B', shape: 'shape_label_up' })
    expect(buy.values!.every((v) => v === 0 || v === 1 || v === null)).toBe(true)
    expect(buy.values!.some((v) => v === 1)).toBe(true)
  })
  it('s06: plotshape segitiga dan plotchar', async () => {
    const r = await run(fx('s06_pivots'))
    expect(r.plots.find((p) => p.title === 'PH')).toMatchObject({ kind: 'shape', location: 'AboveBar' })
    expect(r.plots.find((p) => p.title === 'XU')).toMatchObject({ kind: 'char', char: 'x' })
  })
  it('r3: objek gambar (line.new) tidak digambar, hanya dicatat', async () => {
    const r = await run(fx('r3_line'))
    expect(r.ignored.length).toBeGreaterThan(0)
    expect(r.plots.every((p) => !p.key.startsWith('__'))).toBe(true)
  })
  it('batas jumlah plot dihormati', () => {
    const plots: Record<string, unknown> = {}
    for (let i = 0; i < 70; i++) plots['p' + i] = { title: 'p' + i, options: {}, data: BARS.map((b) => ({ time: b.openTime, value: i })) }
    const r = extractPlots({ plots, indicator: {} }, BARS.length, 64)
    expect(r.plots).toHaveLength(64)
    expect(r.warnings.join()).toMatch(/64/)
  })
})

describe('sanitizeResult (hasil dari iframe tidak dipercaya)', () => {
  const ok = { overlay: true, title: 't', plots: [{ key: 'a', title: 'a', kind: 'line', color: '#ff0000', values: [1, 2] }], warnings: [], ignored: [] }
  it('menerima bentuk sah', () => expect(sanitizeResult(ok, 2).plots[0].values).toEqual([1, 2]))
  it('panjang data harus sama dengan jumlah bar', () => expect(() => sanitizeResult(ok, 3)).toThrow(/panjang/))
  it('lebih dari 64 plot ditolak', () => expect(() => sanitizeResult({ ...ok, plots: Array(65).fill(ok.plots[0]) }, 2)).toThrow(/64/))
  it('bukan objek ditolak', () => { expect(() => sanitizeResult(null, 2)).toThrow(); expect(() => sanitizeResult({ plots: 'x' }, 2)).toThrow() })
  it('warna janggal dibuang, kind tak dikenal dilewati, NaN jadi null', () => {
    const r = sanitizeResult({ ...ok, plots: [{ ...ok.plots[0], color: 'url(javascript:1)', values: [Number.NaN, 2] }, { key: 'z', kind: 'evil', values: [] }] }, 2)
    expect(r.plots).toHaveLength(1)
    expect(r.plots[0].color).toBeNull()
    expect(r.plots[0].values).toEqual([null, 2])
  })
})
