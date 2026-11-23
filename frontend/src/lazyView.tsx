// T16-2: pecah kode layar yang jarang dibuka (Jurnal, Bot, dialog) jadi potongan terpisah supaya
// memori dan waktu start awal lebih kecil. Potongan dimuat saat pertama kali layar itu tampil.
import { lazy, Suspense, type ComponentType } from 'react'

/** Bungkus komponen malas dengan Suspense lokal (tanpa tampilan sementara) agar sisa aplikasi tidak ikut berkedip. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyView<C extends ComponentType<any>>(load: () => Promise<{ default: C }>): C {
  const Inner = lazy(load) as unknown as ComponentType<Record<string, unknown>>
  const View = (props: Record<string, unknown>) => (
    <Suspense fallback={null}>
      <Inner {...props} />
    </Suspense>
  )
  return View as unknown as C
}
