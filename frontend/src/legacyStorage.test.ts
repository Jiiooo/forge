import { beforeEach, describe, expect, it } from 'vitest'
import { migrateLegacyStorage } from './legacyStorage'

describe('migrateLegacyStorage', () => {
  beforeEach(() => localStorage.clear())
  it('menyalin kunci td.* ke forge.* tanpa menimpa dan tanpa menghapus yang lama', () => {
    localStorage.setItem('td.activeLayout', 'A')
    localStorage.setItem('td.order.risk', '{"auto":true}')
    localStorage.setItem('forge.order.risk', '{"auto":false}')
    localStorage.setItem('lain', 'x')
    expect(migrateLegacyStorage()).toBe(1)
    expect(localStorage.getItem('forge.activeLayout')).toBe('A')
    expect(localStorage.getItem('forge.order.risk')).toBe('{"auto":false}')
    expect(localStorage.getItem('td.activeLayout')).toBe('A')
    expect(localStorage.getItem('forge.lain')).toBeNull()
  })
  it('aman bila storage tidak ada atau melempar', () => {
    expect(migrateLegacyStorage(undefined)).toBe(0)
    const bad = { get length(): number { throw new Error('x') } } as unknown as Storage
    expect(migrateLegacyStorage(bad)).toBe(0)
  })
})
