// T16-1: kunci localStorage berganti dari `td.*` ke `forge.*`. Salin nilai lama sekali (kunci lama dibiarkan), tanpa menimpa yang baru.
export function migrateLegacyStorage(store: Storage | undefined = typeof localStorage === 'undefined' ? undefined : localStorage): number {
  if (!store) return 0
  let n = 0
  try {
    const old: string[] = []
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i)
      if (k && k.startsWith('td.')) old.push(k)
    }
    for (const k of old) {
      const nk = 'forge.' + k.slice(3)
      if (store.getItem(nk) === null) {
        const v = store.getItem(k)
        if (v !== null) { store.setItem(nk, v); n++ }
      }
    }
  } catch { /* diblokir (mode privat) */ }
  return n
}
