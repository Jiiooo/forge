// Satu chart di grid (T13A-2). Slot aktif memakai data App (posisi/order/replay/gambar); slot lain mengambil
// posisi + order akunnya sendiri dan hanya menampilkan chart + indikator (tanpa replay, gambar, menu klik kanan, geser garis order).
import { useEffect, useState, type ComponentProps } from 'react'
import { api, type SymbolRow } from '../api'
import { LiveChart } from '../components/LiveChart'
import { useTrading } from '../trading/useTrading'

type LiveProps = ComponentProps<typeof LiveChart>

export function PaneData({ active, digits, ...rest }: Omit<LiveProps, 'digits' | 'active'> & { active: boolean; digits?: number }) {
  const { accountId, symbol, health } = rest
  const ready = health?.state === 'HEALTHY' || health?.state === 'DEGRADED'
  const [t] = useTrading(active ? '' : accountId)       // aktif: App yang memuat (hindari permintaan ganda)
  const [rows, setRows] = useState<SymbolRow[]>([])
  useEffect(() => {
    if (active || !ready) return
    let off = false
    api.symbols(accountId).then((r) => { if (!off) setRows(r) }, () => {})
    return () => { off = true }
  }, [active, accountId, ready])
  const d = digits ?? rows.find((r) => r.name === symbol)?.digits ?? (symbol.startsWith('XAU') ? 2 : 5)
  return (
    <LiveChart {...rest} active={active} digits={d}
               positions={active ? rest.positions : t.positions} orders={active ? rest.orders : t.orders}
               canTrade={active ? rest.canTrade : false} />
  )
}
