// Notifikasi alert (Tahap 4 T5): beep WebAudio untuk toast dan pendaftaran Web Push (D2 = A).
import type { AlertFired, PushSubscriptionBody } from '../api'
import { isDesktopApp } from '../desktop'

export type PushSupport = 'ok' | 'insecure' | 'unsupported'

export const INSECURE_TEXT = 'Notifikasi HP butuh alamat https://<nama-tailscale>; buka lewat alamat itu.'
export const PENDING_TEXT = 'Menunggu izin… (cek ikon di bilah alamat Chrome)'
export const PERMISSION_HELP = 'Izin notifikasi belum diberikan. Ketuk ikon di kiri alamat → Permissions → Notifications → Allow, lalu coba lagi.'
export const PERMISSION_TIMEOUT_MS = 15_000
export const UNSUPPORTED_TEXT = 'Browser ini tidak mendukung notifikasi push.'

/** Lingkungan yang bisa diganti di tes. */
export interface PushEnv {
  isSecureContext: boolean
  serviceWorker?: {
    register: (url: string) => Promise<{ pushManager: PushManagerLike }>
    ready: Promise<{ pushManager: PushManagerLike }>
    getRegistration: () => Promise<{ pushManager: PushManagerLike } | undefined>
  }
  hasPushManager: boolean
  requestPermission: () => Promise<string>
  /** Status izin saat ini ('default' | 'granted' | 'denied'); opsional di tes. */
  permission?: () => string
  userAgent: string
}
export interface PushManagerLike {
  subscribe: (o: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => Promise<{ toJSON: () => unknown; unsubscribe: () => Promise<boolean> }>
  getSubscription: () => Promise<{ endpoint: string; unsubscribe: () => Promise<boolean> } | null>
}
export interface PushApi {
  key: () => Promise<{ public_key: string }>
  subscribe: (b: PushSubscriptionBody) => Promise<unknown>
  unsubscribe: (endpoint: string) => Promise<unknown>
  test: () => Promise<{ sent_to: number }>
}

export function browserEnv(): PushEnv {
  return {
    isSecureContext: window.isSecureContext,
    serviceWorker: 'serviceWorker' in navigator ? (navigator.serviceWorker as unknown as PushEnv['serviceWorker']) : undefined,
    hasPushManager: 'PushManager' in window,
    requestPermission: () => Notification.requestPermission(),
    permission: () => Notification.permission,
    userAgent: navigator.userAgent,
  }
}

export function pushSupport(env: PushEnv): PushSupport {
  if (!env.isSecureContext) return 'insecure'
  if (!env.serviceWorker || !env.hasPushManager) return 'unsupported'
  return 'ok'
}

/** Label perangkat pendek dari user agent. */
export function deviceLabel(ua: string): string {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad/i.test(ua) ? 'iOS' : /Windows/i.test(ua) ? 'Windows' : /Mac OS/i.test(ua) ? 'Mac' : /Linux/i.test(ua) ? 'Linux' : 'Perangkat'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return `${br} · ${os}`.slice(0, 100)
}

export function urlBase64ToUint8Array(b64: string): Uint8Array {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4)
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, (c) => c.charCodeAt(0))
}

export interface PushResult { ok: boolean; message: string }

export async function enablePush(api: PushApi, env: PushEnv): Promise<PushResult> {
  const sup = pushSupport(env)
  if (sup === 'insecure') return { ok: false, message: INSECURE_TEXT }
  if (sup === 'unsupported') return { ok: false, message: UNSUPPORTED_TEXT }
  try {
    const perm = await env.requestPermission()
    if (perm !== 'granted') return { ok: false, message: 'Izin notifikasi ditolak di browser.' }
    await env.serviceWorker!.register('/sw.js')
    const reg = await env.serviceWorker!.ready
    const { public_key } = await api.key()
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(public_key) })
    const json = sub.toJSON() as PushSubscriptionBody
    await api.subscribe({ endpoint: json.endpoint, keys: json.keys, label: deviceLabel(env.userAgent) })
    return { ok: true, message: 'Notifikasi aktif di perangkat ini.' }
  } catch (e) {
    return { ok: false, message: `Gagal mengaktifkan notifikasi: ${(e as Error).message}` }
  }
}

export async function disablePush(api: PushApi, env: PushEnv): Promise<PushResult> {
  try {
    const reg = await env.serviceWorker?.getRegistration()
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await api.unsubscribe(sub.endpoint)
      await sub.unsubscribe()
    }
    return { ok: true, message: 'Notifikasi dimatikan di perangkat ini.' }
  } catch (e) {
    return { ok: false, message: `Gagal mematikan notifikasi: ${(e as Error).message}` }
  }
}

/** Apakah perangkat ini sudah berlangganan push. */
export async function isSubscribed(env: PushEnv): Promise<boolean> {
  if (pushSupport(env) !== 'ok') return false
  try {
    const reg = await env.serviceWorker!.getRegistration()
    return !!(await reg?.pushManager.getSubscription())
  } catch { return false }
}

let audio: AudioContext | null = null
/** Beep pendek tanpa file suara; diam bila browser menolak audio sebelum ada interaksi. */
export function beep() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!Ctx) return
    audio ??= new Ctx()
    void audio.resume()
    const o = audio.createOscillator()
    const g = audio.createGain()
    o.type = 'sine'
    o.frequency.value = 880
    g.gain.setValueAtTime(0.15, audio.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.35)
    o.connect(g).connect(audio.destination)
    o.start()
    o.stop(audio.currentTime + 0.35)
  } catch { /* audio tidak tersedia */ }
}

export const DESKTOP_NOTIFY_TEXT = 'Notifikasi Windows aktif selama aplikasi terbuka.'

/** Aplikasi desktop: Web Push gagal di WebView2, jadi alert_fired ditampilkan lewat service worker (tag = id alert, tidak dobel).
 *  Di browser biasa tidak melakukan apa-apa (Web Push tetap jalan). */
export function showDesktopAlert(e: AlertFired, display: (s: string) => string = (s) => s): void {
  try {
    if (!isDesktopApp() || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    if (!('serviceWorker' in navigator)) return
    void navigator.serviceWorker.ready.then((r) => r.showNotification(`⏰ ${display(e.symbol)} ${e.price.toFixed(2)}`, {
      body: e.message || 'Alert harga terpicu', tag: `alert-${e.id}`, icon: '/icon-192.png',
    })).catch(() => {})
  } catch { /* notifikasi tidak tersedia */ }
}
