// Hapus skrip probe (id probe-iso) dan tampilkan daftar skrip tersisa.
(async () => {
  const r = await fetch('/api/custom-indicators/probe-iso', { method: 'DELETE', credentials: 'include', headers: { 'X-TradeDesk': '1' } });
  console.log('hapus:', r.status, await r.text());
  const l = await (await fetch('/api/custom-indicators', { credentials: 'include' })).json();
  console.log('skrip tersisa:', l.scripts.map(s => s.id + ' / ' + s.name));
})();
