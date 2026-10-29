// Anti-beda: shared/mt5_specs.json (dibaca server Python) harus sama dengan hasil ekspor specs.ts saat ini.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildSpecsJson, SPECS_JSON } from '../../../scripts/export-specs'
import { SPECS } from './specs'

describe('shared/mt5_specs.json', () => {
  it('sama dengan ekspor specs.ts (jalankan npm run export-specs bila gagal)', () => {
    const onDisk = readFileSync(SPECS_JSON, 'utf8').replace(/\r\n/g, '\n')
    expect(onDisk, 'jalankan npm run export-specs').toBe(buildSpecsJson(SPECS))
  })
})
