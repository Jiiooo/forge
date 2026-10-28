import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { overrides, scanInputs } from './inputs'

const fx = (n: string) => readFileSync(resolve(import.meta.dirname, '__fixtures__', n + '.pine'), 'utf8')
const one = (line: string) => scanInputs('//@version=5\nindicator("t")\n' + line + '\n')

describe('scanInputs', () => {
  it('s01: enam jenis input terbaca dengan default/min/opsi/judul', () => {
    const r = scanInputs(fx('s01_inputs_ma'))
    expect(r.map((x) => x.def.key)).toEqual(['len', 'mult', 'useEma', 'kind', 'src', 'col'])
    expect(r.every((x) => x.readable)).toBe(true)
    expect(r[0].def).toMatchObject({ type: 'int', label: 'Length', default: 14, min: 1 })
    expect(r[1].def).toMatchObject({ type: 'float', default: 1.5 })
    expect(r[2].def).toMatchObject({ type: 'bool', default: true, label: 'Use EMA' })
    expect(r[3].def).toMatchObject({ type: 'enum', default: 'close', options: [{ value: 'close' }, { value: 'hl2' }, { value: 'ohlc4' }] })
    expect(r[4].def).toMatchObject({ type: 'enum', default: 'close' })
    expect(r[4].def.options?.map((o) => o.value)).toContain('hlcc4')
    expect(r[5].def).toMatchObject({ type: 'color', default: '#FF9800' })
    expect(r.map((x) => x.line)).toEqual([3, 4, 5, 6, 7, 8])
  })
  it('argumen bernama dan posisional bercampur', () => expect(one('n = input.int(defval=5, minval=2, maxval=9, title="N")')[0].def).toMatchObject({ default: 5, min: 2, max: 9, label: 'N' }))
  it('posisional: defval, title, minval, maxval', () => expect(one('n = input.int(5, "N", 2, 9)')[0].def).toMatchObject({ default: 5, min: 2, max: 9 }))
  it('default negatif dan desimal', () => expect(one('x = input.float(-0.5, "X")')[0].def.default).toBe(-0.5))
  it('tipe v6 `int n = input.int(...)` dan kualifier', () => {
    expect(one('int n = input.int(7, "n")')[0].def).toMatchObject({ key: 'n', default: 7 })
    expect(one('simple int m = input.int(8, "m")')[0].def).toMatchObject({ key: 'm', default: 8 })
  })
  it('judul memuat koma dan kurung tidak merusak pemisahan argumen', () => expect(one('n = input.int(5, "a, (b)", minval=1)')[0].def).toMatchObject({ default: 5, min: 1, label: 'a, (b)' }))
  it('input dalam komentar atau string diabaikan', () => expect(scanInputs('//@version=5\n// a = input.int(1)\nx = "b = input.int(2)"\nindicator("t")\n')).toEqual([]))
  it('default berupa ekspresi → tidak terbaca, nonaktif', () => {
    const r = one('n = input.int(math.max(1, 2), "n")')
    expect(r[0].readable).toBe(false)
    expect(r[0].def.disabled).toBe(true)
  })
  it('input.timeframe/symbol → tidak terbaca (tidak menebak)', () => {
    const r = one('tf = input.timeframe("D", "TF")\nsy = input.symbol("X", "S")')
    expect(r.map((x) => [x.def.key, x.readable])).toEqual([['tf', false], ['sy', false]])
  })
  it('string dengan default di luar options, atau options angka → tidak terbaca', () => {
    expect(one('s = input.string("c", "s", options=["a","b"])')[0].readable).toBe(false)
    expect(one('i = input.int(1, "i", options=[1,2,3])')[0].readable).toBe(false)
  })
  it('input.source default bukan sumber dasar → tidak terbaca', () => expect(one('s = input.source(close[1], "s")')[0].readable).toBe(false))
  it('warna #RRGGBB dan color.red; color.new tidak terbaca', () => {
    expect(one('c = input.color(#ff0000, "c")')[0].def.default).toBe('#FF0000')
    expect(one('c = input.color(color.red, "c")')[0].def.default).toBe('#F23645')
    expect(one('c = input.color(color.new(color.red, 50), "c")')[0].readable).toBe(false)
  })
  it('string bebas tanpa options', () => expect(one('s = input.string("abc", "s")')[0].def).toMatchObject({ type: 'string', default: 'abc' }))
  it('nama ganda: kemunculan pertama', () => expect(scanInputs('//@version=5\nindicator("t")\na = input.int(1)\na = input.int(2)\n')).toHaveLength(1))
})

describe('overrides', () => {
  const inputs = scanInputs(fx('s01_inputs_ma'))
  it('hanya nilai yang berbeda dari bawaan yang dikirim', () => {
    expect(overrides(inputs, { len: 14, mult: 2, useEma: true })).toEqual({ mult: 2 })
    expect(overrides(inputs, {})).toEqual({})
  })
  it('input tidak terbaca tidak pernah dikirim', () => {
    const r = one('n = input.int(math.max(1, 2), "n")')
    expect(overrides(r, { n: 99 })).toEqual({})
  })
})
