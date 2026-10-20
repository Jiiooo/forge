import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../api'
import type { Ctx, Figure, Px } from './geometry/common'
import { tickProfile } from './geometry/forecast'
import { clearProfileCache, getProfile, setProfileSource, type ProfileData } from './tickProfile'

const ctx: Ctx = { width: 800, height: 400, priceToY: (p) => 4200 - p, digits: 2, color: '#2962ff' }
const P: Px[] = [{ x: 100, y: 50 }, { x: 300, y: 50 }]
const texts = (f: Figure[]) => f.filter((x) => x.type === 'text').map((x) => (x.attrs as { text: string }).text)
const fills = (f: Figure[]) => f.filter((x) => x.type === 'polygon').map((x) => (x.styles as { color: string }).color)

const data = (kind: ProfileData['volume_kind']): ProfileData => ({
  bins: [{ lo: 4000, hi: 4010, vol: 1 }, { lo: 4010, hi: 4020, vol: 10 }, { lo: 4020, hi: 4030, vol: 4 }, { lo: 4030, hi: 4040, vol: 0 }],
  poc_index: 1, va_lo_index: 1, va_hi_index: 2, ticks: 15, volume_kind: kind, price_min: 4000, price_max: 4040, from_ms: 0, to_ms: 1,
})

describe('T5-5: volume profile tick', () => {
  afterEach(() => { clearProfileCache(); setProfileSource(null); vi.restoreAllMocks() })

  it('menggambar POC, value area lebih terang, dan label tick count', () => {
    const f = tickProfile(P, { ...ctx, profile: { status: 'ready', data: data('tick_count') } })
    expect(texts(f)).toEqual(['POC', 'tick count'])
    const c = fills(f)                       // ember vol 0 tidak digambar
    expect(c).toHaveLength(3)
    expect(c[0]).toContain('0.22')           // di luar VA
    expect(c[1]).toContain('0.55')           // VA (POC)
    expect(c[2]).toContain('0.55')
    const poc = f.find((x) => x.type === 'line')!.attrs as { coordinates: Px[] }
    expect(poc.coordinates[0].y).toBe(4200 - 4015)
  })

  it('volume nyata: tanpa label tick count; memuat dan error punya label sendiri', () => {
    expect(texts(tickProfile(P, { ...ctx, profile: { status: 'ready', data: data('real') } }))).toEqual(['POC'])
    expect(texts(tickProfile(P, { ...ctx, profile: { status: 'loading' } }))).toEqual(['Memuat…'])
    expect(texts(tickProfile(P, { ...ctx, profile: { status: 'error', message: 'x' } }))).toEqual(['Gagal memuat profil'])
    expect(texts(tickProfile(P, { ...ctx, profile: { status: 'ready', data: { ...data('real'), bins: [], ticks: 0 } } }))).toEqual(['Tidak ada tick'])
  })

  it('getProfile: memuat sekali, lalu data; error API → onError (toast)', async () => {
    const onError = vi.fn(), onChange = vi.fn()
    setProfileSource({ accountId: 'a1', symbol: 'XAUUSD', onError })
    const spy = vi.spyOn(api, 'volumeProfile').mockResolvedValueOnce(data('real'))
    expect(getProfile(2000, 1000, onChange)).toEqual({ status: 'loading' })   // urutan titik dibalik → dinormalkan
    expect(getProfile(1000, 2000, onChange)).toEqual({ status: 'loading' })
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy).toHaveBeenCalledWith('a1', 'XAUUSD', 1000, 2000)
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledTimes(1))
    expect(getProfile(1000, 2000, onChange)).toMatchObject({ status: 'ready' })

    spy.mockRejectedValueOnce(new Error('Rentang terlalu besar, persempit'))
    getProfile(5000, 9000, onChange)
    await vi.waitFor(() => expect(onError).toHaveBeenCalledWith('Volume profile: Rentang terlalu besar, persempit'))
    expect(getProfile(5000, 9000, onChange)).toMatchObject({ status: 'error' })
  })
})
