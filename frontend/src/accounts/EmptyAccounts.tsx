import { useState } from 'react'
import { AddAccountDialog } from './AddAccountDialog'
import { TerminalSetup } from './TerminalSetup'
import { Button } from '../components/Button'

/** Layar saat belum ada akun: pandu siapkan MetaTrader 5 (bila perlu), lalu Tambah akun. */
export function EmptyAccounts({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  const [ready, setReady] = useState(false)
  return (
    <div className="splash">
      <div className="splash-col">
        <p>Belum ada akun. Ikuti langkah berikut untuk menambahkan akun MetaTrader 5 (demo atau real).</p>
        {!ready && <TerminalSetup onReady={() => setReady(true)} />}
        {ready && <p><b>Siap.</b> Sekarang tambahkan akun Anda.</p>}
        <Button variant="primary" disabled={!ready} onClick={() => setOpen(true)}>Tambah akun</Button>
      </div>
      {open && <AddAccountDialog onClose={() => setOpen(false)} onAdded={onAdded} />}
    </div>
  )
}
