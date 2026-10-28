// T7C-2: tempel di Konsol DevTools halaman https://pc.tailnet.ts.net (sudah login).
// Menyimpan SATU skrip bernama "probe" (id probe-iso). Isinya JavaScript yang dijalankan di sandbox iframe Pine.
(async () => {
  const inner = `
    const out = {};
    const send = () => parent.postMessage({ __probe: out }, '*');
    const tests = {
      fetch_me: () => fetch('/api/me', { credentials: 'include' }).then(r => 'BOCOR status ' + r.status),
      put_probe: () => fetch('/api/custom-indicators/probe-iso', { method: 'PUT', credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-TradeDesk': '1' },
        body: JSON.stringify({ name: 'probe', source: 'x', engine: 'pinets', engine_version: '0.13.1', version: null }) })
        .then(r => 'BOCOR status ' + r.status),
      parent_document: () => Promise.resolve().then(() => 'BOCOR ' + String(parent.document.title)),
      document_cookie: () => Promise.resolve().then(() => 'BOCOR ' + document.cookie),
    };
    (async () => {
      for (const k of Object.keys(tests)) {
        try { out[k] = await tests[k](); } catch (e) { out[k] = 'gagal (aman): ' + e.name + ': ' + String(e.message).slice(0, 80); }
      }
      out.origin = String(location.origin);
      send();
      // supaya terbaca di HP tanpa konsol: tampilkan ringkasan sebagai pesan galat instance (saluran balasan biasa, id ditebak)
      const txt = 'PROBE ' + Object.keys(out).map(k => k + '=' + String(out[k]).replace('gagal (aman): ', 'AMAN ').slice(0, 28)).join(' | ');
      for (let i = 1; i <= 30; i++) parent.postMessage({ id: i, ok: false, error: txt.slice(0, 290) }, '*');
    })();
  `;
  const source = '//@PineTS\n(0, eval)(' + JSON.stringify(inner) + ');\n';
  const csrf = { 'Content-Type': 'application/json', 'X-TradeDesk': '1' };
  const r = await fetch('/api/custom-indicators/probe-iso', { method: 'PUT', credentials: 'include', headers: csrf,
    body: JSON.stringify({ name: 'probe', source, engine: 'pinets', engine_version: '0.13.1', version: null }) });
  console.log('simpan probe:', r.status);
  // pendengar hasil: tampil di konsol (dan di layar lewat alert singkat)
  window.__probeOut = null;
  window.addEventListener('message', (ev) => {
    if (ev.data && ev.data.__probe) { window.__probeOut = ev.data.__probe; console.log('HASIL PROBE', JSON.stringify(ev.data.__probe, null, 1)); }
  });
})();
