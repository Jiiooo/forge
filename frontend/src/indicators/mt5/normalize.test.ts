// Tabel bersama shared/normalize_cases.json: tes yang sama dijalankan di pytest (backend/tests/test_mt5ind_normalize.py).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { normalizeInputs, specOf } from './specs'

interface Case { type: string; raw: unknown; expected: Record<string, unknown>; note?: string }
const FILE = join(__dirname, '..', '..', '..', '..', 'shared', 'normalize_cases.json')
const cases = JSON.parse(readFileSync(FILE, 'utf8')) as Case[]

// JSON tak punya NaN/Infinity: {"$num": "NaN"} dipulihkan di sini (dan di sisi Python)
const decode = (v: unknown): unknown => {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>
    if (Object.keys(o).length === 1 && '$num' in o) return Number(o.$num)
    return Object.fromEntries(Object.entries(o).map(([k, x]) => [k, decode(x)]))
  }
  return v
}

describe('normalizeInputs (tabel bersama TS↔Python)', () => {
  it('punya ≥ 30 kasus, termasuk pembulatan .5', () => {
    expect(cases.length).toBeGreaterThanOrEqual(30)
    expect(cases.filter((c) => c.note?.includes('.5')).length).toBeGreaterThanOrEqual(4)
  })
  cases.forEach((c, n) => {
    it(`#${n} ${c.type}: ${c.note ?? JSON.stringify(c.raw)}`, () => {
      expect(normalizeInputs(specOf(c.type)!, decode(c.raw))).toEqual(c.expected)
    })
  })
})
