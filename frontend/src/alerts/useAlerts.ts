// Alert akun aktif (Tahap 4 T5): dimuat lewat REST, dimuat ulang saat alerts_changed / resync / WS tersambung lagi;
// alert_fired → toast + beep di semua tab, dideduplikasi per id.
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, live, type AlertFired, type AlertRow } from '../api'
import { beep, showDesktopAlert } from './notify'

export interface AlertsState {
  alerts: AlertRow[]
  monitored: boolean
  toast: string
  dismissToast: () => void
  reload: () => void
  error: string
}

export const toastText = (e: AlertFired, display: (s: string) => string, digits: (s: string) => number) =>
  `⏰ ${display(e.symbol)} ${e.message ? `${e.message} ` : ''}@ ${e.price.toFixed(digits(e.symbol))}`

export function useAlerts(accountId: string, display: (s: string) => string = (s) => s,
                          digits: (s: string) => number = () => 2, sound: () => void = beep): AlertsState {
  const [alerts, setAlerts] = useState<AlertRow[]>([])
  const [monitored, setMonitored] = useState(true)
  const [toast, setToast] = useState('')
  const [error, setError] = useState('')
  const seen = useRef(new Set<string>())
  const fmt = useRef({ display, digits, sound })
  fmt.current = { display, digits, sound }

  const reload = useCallback(() => {
    if (!accountId) return
    api.alerts.list(accountId).then((r) => { setAlerts(r.alerts); setMonitored(r.monitored); setError('') },
                                    (e: Error) => setError(e.message))
  }, [accountId])

  useEffect(() => {
    setAlerts([]); setMonitored(true)
    reload()
    const offChanged = live.onAlertsChanged((e) => {
      if (e.account_id !== accountId) return
      setMonitored(e.monitored)
      reload()
    })
    const offResync = live.onResync(reload)
    const offFired = live.onAlertFired((e) => {
      const k = `${e.id}:${e.fired_at}`
      if (seen.current.has(k)) return            // resync/sambung ulang tidak memunculkan toast dua kali
      seen.current.add(k)
      setToast(toastText(e, fmt.current.display, fmt.current.digits))
      fmt.current.sound()
      showDesktopAlert(e, fmt.current.display)
      if (e.account_id === accountId) reload()
    })
    return () => { offChanged(); offResync(); offFired() }
  }, [accountId, reload])

  useEffect(() => {
    if (!toast) return
    const t = window.setTimeout(() => setToast(''), 8000)
    return () => window.clearTimeout(t)
  }, [toast])

  return { alerts, monitored, toast, dismissToast: () => setToast(''), reload, error }
}
