// Kode yang berjalan DI DALAM iframe sandbox (JavaScript biasa, dalam bentuk teks). Dipisah dari host.ts supaya tes Node
// bisa menjalankan fungsi yang sama dengan PineTS asli. Isinya tidak boleh memakai backtick atau `${`.

/** Ubah Context PineTS → hasil yang bisa dikirim lewat postMessage (angka/teks/null saja). */
export const EXTRACT_SRC = `
function extractPlots(ctx, n, maxPlots) {
  var STYLE = { undefined: 'line', style_line: 'line', style_linebr: 'line', style_area: 'line', style_areabr: 'line',
    style_stepline: 'step', style_stepline_diamond: 'step', style_circles: 'circles', style_cross: 'circles',
    style_histogram: 'histogram', style_columns: 'columns', hline: 'hline', fill: 'fill', background: 'background',
    shape: 'shape', char: 'char' };
  var plots = [], warnings = [], ignored = [];
  var keys = Object.keys(ctx.plots || {});
  for (var k = 0; k < keys.length; k++) {
    var key = keys[k], p = ctx.plots[key];
    if (key.indexOf('__') === 0) { if (p && p.data && p.data.length) ignored.push(key.replace(/_/g, '')); continue; }
    var o = p.options || {};
    var st = String(o.style);
    if (st.indexOf('drawing_') === 0) { ignored.push(st); continue; }
    var kind = Object.prototype.hasOwnProperty.call(STYLE, st) ? STYLE[st] : 'line';
    if (plots.length >= maxPlots) { warnings.push('Jumlah plot melebihi ' + maxPlots + ': sisanya diabaikan'); break; }
    var out = { key: key, title: String(p.title === undefined ? key : p.title), kind: kind, color: typeof o.color === 'string' ? o.color : null };
    var d = p.data || [];
    if (kind === 'fill') { out.plot1 = String(o.plot1); out.plot2 = String(o.plot2); }
    if (kind === 'shape') { out.shape = String(o.shape || 'shape_circle'); out.location = String(o.location || 'AboveBar'); out.text = o.text === undefined ? '' : String(o.text); }
    if (kind === 'char') { out.char = String(o.char || '*'); out.location = String(o.location || 'AboveBar'); }
    if (kind === 'hline') {
      var lv = null;
      for (var j = d.length - 1; j >= 0; j--) { if (typeof d[j].value === 'number') { lv = d[j].value; break; } }
      out.level = lv;
      plots.push(out);
      continue;
    }
    var vals = new Array(n), cols = new Array(n), anyCol = false;
    for (var i = 0; i < n; i++) {
      var pt = d[i];
      var v = pt ? pt.value : null;
      if (kind === 'shape' || kind === 'char' || kind === 'background') vals[i] = v === true || (typeof v === 'number' && v !== 0 && isFinite(v)) ? 1 : (v === null || v === undefined ? null : 0);
      else vals[i] = typeof v === 'number' && isFinite(v) ? v : null;
      var c = pt && pt.options && typeof pt.options.color === 'string' ? pt.options.color : null;
      cols[i] = c === out.color ? null : c;
      if (cols[i] !== null) anyCol = true;
    }
    if (kind !== 'fill') out.values = vals; else out.values = null;
    if (anyCol) out.colors = cols;
    plots.push(out);
  }
  var w = ctx.warnings;
  if (w && w.length) for (var q = 0; q < w.length && q < 20; q++) warnings.push(String(w[q]).slice(0, 200));
  var ind = ctx.indicator || {};
  return { overlay: ind.overlay === true, title: String(ind.title || ''), plots: plots, warnings: warnings, ignored: ignored };
}
`

/** Pelari di iframe (dipakai bersama EXTRACT_SRC): terima {id, type:'run', src, bars, inputs}, balas {id, ok, result|error}. Hanya membalas ke induk. */
export const RUNNER_SRC = `
(function () {
  var PT = PineTSLib.PineTS;
  var cache = new Map();
  var MAX_PLOTS = 64;
  function reply(m) { parent.postMessage(m, '*'); }
  function nonEmpty(o) { for (var k in o) return true; return false; }
  addEventListener('message', async function (ev) {
    if (ev.source !== parent) return;
    var m = ev.data;
    if (!m || m.type !== 'run' || typeof m.id !== 'number') return;
    try {
      var t0 = performance.now();
      var fn = cache.get(m.src);
      var p = new PT(m.bars);
      var ctx;
      if (!fn) {
        ctx = await p.run(m.src);
        fn = p.transpiledCode;
        if (cache.size > 20) cache.clear();
        cache.set(m.src, fn);
        if (nonEmpty(m.inputs)) ctx = await new PT(m.bars).runPretranspiled(fn, m.inputs);
      } else {
        ctx = await p.runPretranspiled(fn, m.inputs);
      }
      var result = extractPlots(ctx, m.bars.length, MAX_PLOTS);
      reply({ id: m.id, ok: true, ms: performance.now() - t0, result: result });
    } catch (e) {
      reply({ id: m.id, ok: false, error: String((e && e.message) || e).slice(0, 300) });
    }
  });
  reply({ id: 0, ready: true });
})();
`
