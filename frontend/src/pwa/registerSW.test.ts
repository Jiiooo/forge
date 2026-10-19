import { describe, expect, it, vi } from 'vitest'
import { registerSW, type SwEnv } from './registerSW'

const env = (over: Partial<SwEnv> = {}) => {
  const register = vi.fn().mockResolvedValue({})
  const e: SwEnv = { dev: false, isSecureContext: true, serviceWorker: { register }, addLoad: (fn) => fn(), ...over }
  return { e, register }
}

describe('registerSW', () => {
  it('mendaftar /sw.js di konteks aman non-dev', () => {
    const { e, register } = env()
    expect(registerSW(e)).toBe(true)
    expect(register).toHaveBeenCalledWith('/sw.js')
  })
  it('tidak mendaftar saat konteks tidak aman', () => {
    const { e, register } = env({ isSecureContext: false })
    expect(registerSW(e)).toBe(false)
    expect(register).not.toHaveBeenCalled()
  })
  it('tidak mendaftar di mode dev', () => {
    const { e, register } = env({ dev: true })
    expect(registerSW(e)).toBe(false)
    expect(register).not.toHaveBeenCalled()
  })
  it('tidak mendaftar tanpa dukungan serviceWorker', () => {
    const { e } = env({ serviceWorker: undefined })
    expect(registerSW(e)).toBe(false)
  })
})
