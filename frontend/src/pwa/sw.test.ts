// Memuat public/sw.js dengan self/caches/fetch palsu (D6 = A: cache kerangka saja).
import { beforeEach, describe, expect, it, vi } from 'vitest'
import src from '../../public/sw.js?raw'

type Handler = (e: any) => void

function setup() {
  const handlers: Record<string, Handler> = {}
  const stores = new Map<string, Map<string, Response>>()
  const key = (r: Request | string) => (typeof r === 'string' ? r : new URL(r.url).pathname)
  const caches = {
    keys: async () => [...stores.keys()],
    delete: async (k: string) => stores.delete(k),
    open: async (name: string) => {
      if (!stores.has(name)) stores.set(name, new Map())
      const m = stores.get(name)!
      return {
        match: async (r: Request | string) => m.get(key(r))?.clone(),
        put: async (r: Request | string, res: Response) => { m.set(key(r), res) },
      }
    },
  }
  const fetchFn = vi.fn()
  const self = {
    location: { origin: 'https://td.test' },
    addEventListener: (t: string, h: Handler) => { handlers[t] = h },
    skipWaiting: vi.fn(),
    clients: { claim: vi.fn().mockResolvedValue(undefined), matchAll: vi.fn(), openWindow: vi.fn() },
    registration: { showNotification: vi.fn() },
  }
  new Function('self', 'caches', 'fetch', 'Response', 'URL', src)(self, caches, fetchFn, Response, URL)
  return { handlers, stores, fetchFn, self }
}

const reqOf = (url: string, over: { method?: string; mode?: string } = {}) => {
  const r = new Request(url, { method: over.method ?? 'GET' })
  if (over.mode) Object.defineProperty(r, 'mode', { value: over.mode })
  return r
}
async function fire(h: Handler, request: Request) {
  let out: Promise<Response> | undefined
  h({ request, respondWith: (p: Promise<Response>) => { out = p } })
  return out ? await out : undefined
}

let ctx: ReturnType<typeof setup>
beforeEach(() => { ctx = setup() })

describe('sw.js', () => {
  it('tidak mencegat /api/*, non-GET, atau origin lain', async () => {
    expect(await fire(ctx.handlers.fetch, reqOf('https://td.test/api/accounts'))).toBeUndefined()
    expect(await fire(ctx.handlers.fetch, reqOf('https://td.test/assets/a-123.js', { method: 'POST' }))).toBeUndefined()
    expect(await fire(ctx.handlers.fetch, reqOf('https://lain.test/assets/a-123.js'))).toBeUndefined()
    expect(ctx.fetchFn).not.toHaveBeenCalled()
    expect(ctx.stores.size).toBe(0)
  })

  it('/assets/* cache-first: jaringan sekali saja', async () => {
    ctx.fetchFn.mockImplementation(async () => new Response('js', { status: 200 }))
    const a = await fire(ctx.handlers.fetch, reqOf('https://td.test/assets/a-123.js'))
    expect(await a!.text()).toBe('js')
    const b = await fire(ctx.handlers.fetch, reqOf('https://td.test/assets/a-123.js'))
    expect(await b!.text()).toBe('js')
    expect(ctx.fetchFn).toHaveBeenCalledTimes(1)
  })

  it('navigasi online menyimpan index; offline memberi index dari cache', async () => {
    ctx.fetchFn.mockResolvedValueOnce(new Response('<html>app</html>', { status: 200 }))
    const on = await fire(ctx.handlers.fetch, reqOf('https://td.test/', { mode: 'navigate' }))
    expect(await on!.text()).toBe('<html>app</html>')
    ctx.fetchFn.mockRejectedValueOnce(new TypeError('offline'))
    const off = await fire(ctx.handlers.fetch, reqOf('https://td.test/', { mode: 'navigate' }))
    expect(await off!.text()).toBe('<html>app</html>')
  })

  it('navigasi offline tanpa cache memberi halaman offline', async () => {
    ctx.fetchFn.mockRejectedValueOnce(new TypeError('offline'))
    const off = await fire(ctx.handlers.fetch, reqOf('https://td.test/', { mode: 'navigate' }))
    const t = await off!.text()
    expect(t).toContain('Server tidak terjangkau')
    expect(t).toContain('Coba lagi')
  })

  it('activate menghapus cache shell versi lama (td-shell dan forge-shell) saja', async () => {
    ctx.stores.set('td-shell-v0', new Map())
    ctx.stores.set('td-shell-v1', new Map())
    ctx.stores.set('forge-shell-v0', new Map())
    ctx.stores.set('lain', new Map())
    let p: Promise<unknown> = Promise.resolve()
    ctx.handlers.activate({ waitUntil: (x: Promise<unknown>) => { p = x } })
    await p
    expect([...ctx.stores.keys()]).toEqual(['lain'])
    expect(ctx.self.clients.claim).toHaveBeenCalled()
  })

  it('handler push dan notificationclick lama masih terpasang', () => {
    expect(ctx.handlers.push).toBeTypeOf('function')
    expect(ctx.handlers.notificationclick).toBeTypeOf('function')
    ctx.handlers.push({ data: { json: () => ({ title: 'T', body: 'B', tag: 'x' }) }, waitUntil: () => {} })
    expect(ctx.self.registration.showNotification).toHaveBeenCalledWith('T', expect.objectContaining({ body: 'B', tag: 'x' }))
  })
})
