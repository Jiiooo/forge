import { useState } from 'react'
import { AddAccountDialog } from './AddAccountDialog'

/** Layar saat belum ada akun (data baru / installer): tombol Tambah akun membuka dialog yang sama dengan panel Status. */
export function EmptyAccounts({ onAdded }: { onAdded: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="splash">
      <p>Belum ada akun. Tambahkan akun MT5 demo atau real dari terminal yang sudah login.</p>
      <button className="btn btn--primary" onClick={() => setOpen(true)}>Tambah akun</button>
      {open && <AddAccountDialog onClose={() => setOpen(false)} onAdded={onAdded} />}
    </div>
  )
}
