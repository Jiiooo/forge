// Mode hemat (T16-2): status dari server (disimpan di pengaturan aplikasi desktop), diterapkan ke tampilan.
import { useCallback, useEffect, useState } from 'react'
import { api, type EcoState } from '../api'

export const ECO_MAX_CHARTS = 2
const NONE: EcoState = { available: false, on: false, applied: false, offer: false, ram_gb: null }

/** Matikan animasi dan transisi lewat atribut di <html> (aturan CSS ada di index.css). */
export function applyEcoAttr(on: boolean): void {
  if (on) document.documentElement.setAttribute('data-eco', '1')
  else document.documentElement.removeAttribute('data-eco')
}

export function useEco(enabled: boolean) {
  const [st, setSt] = useState<EcoState>(NONE)
  useEffect(() => {
    if (!enabled) return
    let live = true
    api.eco().then((s) => { if (live) setSt(s) }).catch(() => { /* server lama / tidak tersedia: abaikan */ })
    return () => { live = false }
  }, [enabled])
  useEffect(() => { applyEcoAttr(st.available && st.on) }, [st.available, st.on])
  const setOn = useCallback(async (on: boolean) => {
    const s = await api.putEco({ on })
    setSt(s)
  }, [])
  const dismissOffer = useCallback(async () => {
    setSt((s) => ({ ...s, offer: false }))
    try { setSt(await api.putEco({ asked: true })) } catch { /* tawaran muncul lagi lain kali: tidak masalah */ }
  }, [])
  return { eco: st, setOn, dismissOffer }
}
