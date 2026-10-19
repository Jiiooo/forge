// Pengaman: modul replay tidak boleh punya jalur ke perintah/order nyata.
import { describe, expect, it } from 'vitest'

const modules = import.meta.glob(['./*.ts', './*.tsx', '!./*.test.ts', '!./*.test.tsx'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('replay tidak menyentuh order nyata', () => {
  it('ada berkas sumber yang diperiksa', () => { expect(Object.keys(modules).length).toBeGreaterThan(5) })
  for (const [file, src] of Object.entries(modules)) {
    it(`${file} tidak mengimpor sendCommand/createCommand/trading`, () => {
      expect(src).not.toMatch(/sendCommand|createCommand|newClientId|api\.resolve|\/commands/)
      expect(src).not.toMatch(/from\s+['"]\.\.\/trading\//)
    })
  }
})
