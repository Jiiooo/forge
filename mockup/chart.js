/* Mesin chart mockup: data simulasi, indikator, render kanvas, interaksi.
   Di aplikasi nyata bagian ini digantikan KLineChart + data dari backend FastAPI/MT5. */
(function () {
  const { rgba, tag, FONT } = window.TOOL_UTIL;

  // ---------- simbol & timeframe ----------
  const SYMBOLS = {
    XAUUSD: { desc: 'Gold vs US Dollar', cat: 'Metal', price: 4180.7, digits: 2, pip: 0.1, contract: 100, spread: 0.16, vol: 0.00030, usdQuote: true },
    XAGUSD: { desc: 'Silver vs US Dollar', cat: 'Metal', price: 51.42, digits: 3, pip: 0.01, contract: 5000, spread: 0.02, vol: 0.00045, usdQuote: true },
    EURUSD: { desc: 'Euro vs US Dollar', cat: 'Forex', price: 1.16245, digits: 5, pip: 0.0001, contract: 100000, spread: 0.00007, vol: 0.00012, usdQuote: true },
    GBPUSD: { desc: 'Pound vs US Dollar', cat: 'Forex', price: 1.33810, digits: 5, pip: 0.0001, contract: 100000, spread: 0.00009, vol: 0.00014, usdQuote: true },
    USDJPY: { desc: 'US Dollar vs Yen', cat: 'Forex', price: 151.284, digits: 3, pip: 0.01, contract: 100000, spread: 0.009, vol: 0.00014, usdQuote: false },
    AUDUSD: { desc: 'Aussie vs US Dollar', cat: 'Forex', price: 0.65420, digits: 5, pip: 0.0001, contract: 100000, spread: 0.00008, vol: 0.00015, usdQuote: true },
    BTCUSD: { desc: 'Bitcoin vs US Dollar', cat: 'Crypto', price: 112450, digits: 2, pip: 1, contract: 1, spread: 18, vol: 0.00075, usdQuote: true },
    ETHUSD: { desc: 'Ethereum vs US Dollar', cat: 'Crypto', price: 4085.3, digits: 2, pip: 0.1, contract: 1, spread: 1.2, vol: 0.0009, usdQuote: true },
    US30: { desc: 'Dow Jones 30', cat: 'Indeks', price: 46210.5, digits: 1, pip: 1, contract: 1, spread: 2.4, vol: 0.00025, usdQuote: true },
    USTEC: { desc: 'Nasdaq 100', cat: 'Indeks', price: 24830.2, digits: 1, pip: 1, contract: 1, spread: 1.6, vol: 0.00032, usdQuote: true },
    USOIL: { desc: 'Crude Oil WTI', cat: 'Energi', price: 61.84, digits: 2, pip: 0.01, contract: 1000, spread: 0.03, vol: 0.0005, usdQuote: true },
  };
  const TF = {
    M1: { m: 1, l: '1m' }, M5: { m: 5, l: '5m' }, M15: { m: 15, l: '15m' }, M30: { m: 30, l: '30m' },
    H1: { m: 60, l: '1j' }, H4: { m: 240, l: '4j' }, D1: { m: 1440, l: '1H' }, W1: { m: 10080, l: '1M' }, MN: { m: 43200, l: '1B' },
  };

  function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  const hash = s => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261);
  function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  const live = Math.random;

  // ---------- pasar simulasi ----------
  const Market = {
    price: {}, open: {}, cache: new Map(), listeners: [],
    init() { for (const s in SYMBOLS) { this.price[s] = SYMBOLS[s].price; this.open[s] = SYMBOLS[s].price * (1 + (live() - 0.5) * 0.01); } },
    bid(s) { return this.price[s]; },
    ask(s) { return this.price[s] + SYMBOLS[s].spread; },
    series(sym, tf) {
      const k = sym + '|' + tf;
      if (!this.cache.has(k)) this.cache.set(k, this.gen(sym, tf));
      return this.cache.get(k);
    },
    gen(sym, tf) {
      const S = SYMBOLS[sym], m = TF[tf].m, ms = m * 60000, N = 600, r = rng(hash(sym + tf));
      const sig = S.vol * Math.sqrt(m), ph = r() * 10;
      const out = []; let p = 1;
      const last = Math.floor(Date.now() / ms) * ms;
      for (let i = 0; i < N; i++) {
        const tr = (Math.sin(i / 37 + ph) * 0.5 + Math.sin(i / 11 + ph * 2) * 0.25) * sig * 0.35;
        const o = p; let h = o, l = o, c = o;
        for (let k = 0; k < 4; k++) { c *= 1 + tr / 4 + gauss(r) * sig / 2.2; h = Math.max(h, c); l = Math.min(l, c); }
        h *= 1 + Math.abs(gauss(r)) * sig * 0.25; l *= 1 - Math.abs(gauss(r)) * sig * 0.25;
        const v = Math.round((800 + r() * 1600) * Math.sqrt(m) * (1 + Math.abs(c - o) / o / sig));
        out.push({ t: last - (N - 1 - i) * ms, o, h, l, c, v }); p = c;
      }
      const f = this.price[sym] / out[N - 1].c;
      for (const b of out) { b.o *= f; b.h *= f; b.l *= f; b.c *= f; }
      out[N - 1].c = this.price[sym];
      return out;
    },
    tick() {
      const now = Date.now();
      for (const s in SYMBOLS) {
        const S = SYMBOLS[s];
        this.price[s] = +(this.price[s] * (1 + gauss(live) * S.vol * 0.22)).toFixed(S.digits);
      }
      for (const [k, arr] of this.cache) {
        const [s, tf] = k.split('|'), ms = TF[tf].m * 60000, p = this.price[s];
        let b = arr[arr.length - 1];
        while (now >= b.t + ms) { b = { t: b.t + ms, o: b.c, h: b.c, l: b.c, c: b.c, v: 0 }; arr.push(b); }
        b.c = p; b.h = Math.max(b.h, p); b.l = Math.min(b.l, p); b.v += Math.round(live() * 40 * Math.sqrt(TF[tf].m));
      }
    },
  };
  Market.init();

  // ---------- indikator ----------
  function sma(a, n) { const o = new Array(a.length).fill(NaN); let s = 0; for (let i = 0; i < a.length; i++) { s += a[i]; if (i >= n) s -= a[i - n]; if (i >= n - 1) o[i] = s / n; } return o; }
  function ema(a, n) { const o = new Array(a.length).fill(NaN), k = 2 / (n + 1); let e; for (let i = 0; i < a.length; i++) { if (isNaN(a[i])) continue; e = e === undefined ? a[i] : a[i] * k + e * (1 - k); if (i >= n - 1) o[i] = e; } return o; }
  function stdev(a, n, m) { return a.map((_, i) => { if (i < n - 1) return NaN; let s = 0; for (let j = i - n + 1; j <= i; j++) s += (a[j] - m[i]) ** 2; return Math.sqrt(s / n); }); }
  function rma(a, n) { const o = new Array(a.length).fill(NaN); let r; for (let i = 0; i < a.length; i++) { if (i < n) { if (i === n - 1) { let s = 0; for (let j = 0; j < n; j++) s += a[j]; r = s / n; o[i] = r; } continue; } r = (r * (n - 1) + a[i]) / n; o[i] = r; } return o; }
  const C = d => d.map(b => b.c);

  const IND = {
    sma: { name: 'Moving Average (MA)', cat: 'Tren', overlay: true, p: { len: 20 }, col: ['#2962ff'], calc: (d, p) => ({ lines: [{ v: sma(C(d), p.len) }] }) },
    ema: { name: 'Exponential MA (EMA)', cat: 'Tren', overlay: true, p: { len: 50 }, col: ['#ff9800'], calc: (d, p) => ({ lines: [{ v: ema(C(d), p.len) }] }) },
    bb: {
      name: 'Bollinger Bands', cat: 'Volatilitas', overlay: true, p: { len: 20, mult: 2 }, col: ['#2962ff', '#f23645', '#089981'],
      calc(d, p) { const m = sma(C(d), p.len), s = stdev(C(d), p.len, m); return { lines: [{ v: m }, { v: m.map((x, i) => x + p.mult * s[i]) }, { v: m.map((x, i) => x - p.mult * s[i]) }], fill: [1, 2] }; }
    },
    donchian: {
      name: 'Donchian Channels', cat: 'Volatilitas', overlay: true, p: { len: 20 }, col: ['#2962ff', '#2962ff', '#ff9800'],
      calc(d, p) { const up = d.map((_, i) => i < p.len - 1 ? NaN : Math.max(...d.slice(i - p.len + 1, i + 1).map(b => b.h))), lo = d.map((_, i) => i < p.len - 1 ? NaN : Math.min(...d.slice(i - p.len + 1, i + 1).map(b => b.l))); return { lines: [{ v: up }, { v: lo }, { v: up.map((u, i) => (u + lo[i]) / 2) }], fill: [0, 1] }; }
    },
    vwap: {
      name: 'VWAP', cat: 'Volume', overlay: true, p: {}, col: ['#9c27b0'],
      calc(d) { let pv = 0, vv = 0, day = -1; return { lines: [{ v: d.map(b => { const dd = new Date(b.t).getDate(); if (dd !== day) { pv = 0; vv = 0; day = dd; } pv += (b.h + b.l + b.c) / 3 * b.v; vv += b.v; return pv / vv; }) }] }; }
    },
    psar: {
      name: 'Parabolic SAR', cat: 'Tren', overlay: true, p: { step: 0.02, max: 0.2 }, col: ['#2962ff'],
      calc(d, p) {
        const o = new Array(d.length).fill(NaN); if (d.length < 3) return { lines: [{ v: o, dots: true }] };
        let up = true, af = p.step, ep = d[0].h, sar = d[0].l;
        for (let i = 1; i < d.length; i++) {
          sar = sar + af * (ep - sar);
          if (up) { sar = Math.min(sar, d[i - 1].l, d[Math.max(0, i - 2)].l); if (d[i].l < sar) { up = false; sar = ep; ep = d[i].l; af = p.step; } else if (d[i].h > ep) { ep = d[i].h; af = Math.min(p.max, af + p.step); } }
          else { sar = Math.max(sar, d[i - 1].h, d[Math.max(0, i - 2)].h); if (d[i].h > sar) { up = true; sar = ep; ep = d[i].h; af = p.step; } else if (d[i].l < ep) { ep = d[i].l; af = Math.min(p.max, af + p.step); } }
          o[i] = sar;
        }
        return { lines: [{ v: o, dots: true }] };
      }
    },
    ichimoku: {
      name: 'Ichimoku Cloud', cat: 'Tren', overlay: true, p: { conv: 9, base: 26, span: 52 }, col: ['#2962ff', '#b71c1c', '#43a047', '#f23645'],
      calc(d, p) {
        const mid = n => d.map((_, i) => i < n - 1 ? NaN : (Math.max(...d.slice(i - n + 1, i + 1).map(b => b.h)) + Math.min(...d.slice(i - n + 1, i + 1).map(b => b.l))) / 2);
        const t = mid(p.conv), k = mid(p.base), sbRaw = mid(p.span), sh = p.base - 1;
        const a = d.map((_, i) => i - sh >= 0 ? (t[i - sh] + k[i - sh]) / 2 : NaN), b = d.map((_, i) => i - sh >= 0 ? sbRaw[i - sh] : NaN);
        return { lines: [{ v: t }, { v: k }, { v: a }, { v: b }], fill: [2, 3] };
      }
    },
    vol: { name: 'Volume', cat: 'Volume', overlay: 'vol', p: { ma: 20 }, col: ['#2962ff'], calc: (d, p) => ({ lines: [{ v: sma(d.map(b => b.v), p.ma) }] }) },
    rsi: {
      name: 'Relative Strength Index (RSI)', cat: 'Momentum', pane: true, p: { len: 14 }, col: ['#7e57c2'], range: [0, 100], levels: [30, 50, 70],
      calc(d, p) { const c = C(d), g = c.map((x, i) => i ? Math.max(0, x - c[i - 1]) : 0), l = c.map((x, i) => i ? Math.max(0, c[i - 1] - x) : 0), ag = rma(g, p.len), al = rma(l, p.len); return { lines: [{ v: ag.map((x, i) => al[i] === 0 ? 100 : 100 - 100 / (1 + x / al[i])) }] }; }
    },
    macd: {
      name: 'MACD', cat: 'Momentum', pane: true, p: { fast: 12, slow: 26, signal: 9 }, col: ['#2962ff', '#ff6d00', '#26a69a'], zero: true,
      calc(d, p) { const c = C(d), f = ema(c, p.fast), s = ema(c, p.slow), m = f.map((x, i) => x - s[i]), sg = ema(m.map(x => isNaN(x) ? NaN : x), p.signal); return { lines: [{ v: m.map((x, i) => x - sg[i]), hist: true }, { v: m }, { v: sg }] }; }
    },
    stoch: {
      name: 'Stochastic', cat: 'Momentum', pane: true, p: { k: 14, d: 3 }, col: ['#2962ff', '#ff6d00'], range: [0, 100], levels: [20, 80],
      calc(d, p) { const k = d.map((b, i) => { if (i < p.k - 1) return NaN; const s = d.slice(i - p.k + 1, i + 1), h = Math.max(...s.map(x => x.h)), l = Math.min(...s.map(x => x.l)); return (b.c - l) / ((h - l) || 1) * 100; }); return { lines: [{ v: sma(k.map(x => isNaN(x) ? 0 : x), p.d).map((x, i) => i < p.k + p.d ? NaN : x) }, { v: sma(sma(k.map(x => isNaN(x) ? 0 : x), p.d), p.d).map((x, i) => i < p.k + p.d * 2 ? NaN : x) }] }; }
    },
    atr: { name: 'Average True Range (ATR)', cat: 'Volatilitas', pane: true, p: { len: 14 }, col: ['#f23645'], calc: (d, p) => ({ lines: [{ v: rma(d.map((b, i) => i ? Math.max(b.h - b.l, Math.abs(b.h - d[i - 1].c), Math.abs(b.l - d[i - 1].c)) : b.h - b.l), p.len) }] }) },
    cci: { name: 'Commodity Channel Index (CCI)', cat: 'Momentum', pane: true, p: { len: 20 }, col: ['#2962ff'], levels: [-100, 0, 100], calc(d, p) { const tp = d.map(b => (b.h + b.l + b.c) / 3), m = sma(tp, p.len); return { lines: [{ v: tp.map((x, i) => { if (i < p.len - 1) return NaN; let md = 0; for (let j = i - p.len + 1; j <= i; j++) md += Math.abs(tp[j] - m[i]); return (x - m[i]) / (0.015 * md / p.len || 1); }) }] }; } },
    mom: { name: 'Momentum', cat: 'Momentum', pane: true, p: { len: 10 }, col: ['#00bcd4'], zero: true, calc: (d, p) => ({ lines: [{ v: d.map((b, i) => i < p.len ? NaN : b.c - d[i - p.len].c) }] }) },
    obv: { name: 'On Balance Volume (OBV)', cat: 'Volume', pane: true, p: {}, col: ['#2962ff'], calc(d) { let o = 0; return { lines: [{ v: d.map((b, i) => (o += i ? Math.sign(b.c - d[i - 1].c) * b.v : 0)) }] }; } },
  };

  function heikin(d) {
    const o = []; for (let i = 0; i < d.length; i++) {
      const b = d[i], c = (b.o + b.h + b.l + b.c) / 4, op = i ? (o[i - 1].o + o[i - 1].c) / 2 : (b.o + b.c) / 2;
      o.push({ t: b.t, o: op, c, h: Math.max(b.h, op, c), l: Math.min(b.l, op, c), v: b.v });
    } return o;
  }
  function niceStep(range, n) { const raw = range / n, mag = 10 ** Math.floor(Math.log10(raw)), f = raw / mag; return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * mag; }
  const pad2 = n => String(n).padStart(2, '0');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const DAY = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const AXIS_W = 70, TIME_H = 26;
  const dseg = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy; let t = l ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / l : 0; t = Math.max(0, Math.min(1, t)); return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy); };
  const extL = (a, b, back, fwd) => { const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, k = 6000 / L; return [back ? { x: a.x - dx * k, y: a.y - dy * k } : a, fwd ? { x: b.x + dx * k, y: b.y + dy * k } : b]; };
  let UID = 1; const uid = () => 'i' + (UID++) + Math.random().toString(36).slice(2, 6);

  // ---------- Chart ----------
  class Chart {
    constructor(app, host, opts = {}) {
      this.app = app;
      const el = this.el = document.createElement('div'); el.className = 'chart';
      el.innerHTML = `<canvas></canvas><div class="legend"></div>
        <div class="cbtns"><button data-a="zoomout" title="Zoom out">−</button><button data-a="zoomin" title="Zoom in">+</button><button data-a="reset" title="Reset skala">⟲</button><button data-a="live" title="Ke bar terakhir">⇥</button></div>`;
      host.appendChild(el);
      this.cv = el.querySelector('canvas'); this.ctx = this.cv.getContext('2d'); this.lg = el.querySelector('.legend');
      this.sym = opts.sym || 'XAUUSD'; this.tf = opts.tf || 'M15'; this.type = opts.type || 'candle';
      this.inds = (opts.inds || [{ type: 'vol' }, { type: 'ema' }, { type: 'sma' }, { type: 'rsi' }]).map(i => ({ id: uid(), type: i.type, p: { ...IND[i.type].p, ...(i.p || {}) }, hidden: false }));
      this.barW = 9; this.offset = null; this.auto = true; this.pmin = 0; this.pmax = 1;
      this.mouse = null; this.drag = null; this.creating = null; this.hot = []; this.tl = []; this.ptrs = new Map();
      this.bb = new WeakMap(); this.subs = []; this.lgKey = '';
      this.bind();
      new ResizeObserver(() => this.resize()).observe(el);
    }
    get full() { return Market.series(this.sym, this.tf); }
    get data() {
      const s = this.full, r = this.replay;
      if (!r) return s;
      if (r.idx == null) r.idx = Math.floor((r.t - s[0].t) / this.tfMs);
      if (!isFinite(r.idx)) r.idx = s.length - 150;
      r.idx = Math.max(30, Math.min(s.length - 2, r.idx));
      if (this._rk !== r.idx || this._rs !== s) { this._rd = s.slice(0, r.idx + 1); this._rk = r.idx; this._rs = s; }
      return this._rd;
    }
    lastPrice() { return this.replay ? this.data[this.data.length - 1].c : Market.price[this.sym]; }
    replayTime() { return this.replay ? this.data[this.data.length - 1].t : null; }
    get tfMs() { return TF[this.tf].m * 60000; }
    get S() { return SYMBOLS[this.sym]; }
    keepReplay() { if (this.replay) { this.replay.t = this.replayTime(); this.replay.idx = null; } }
    setSymbol(s) { this.keepReplay(); this.sym = s; this.offset = null; this.auto = true; this.lgKey = ''; this.dirty(); }
    setTf(tf) { this.keepReplay(); this.tf = tf; this.auto = true; this.lgKey = ''; this.offset = null; this.dirty(); }
    resize() {
      const r = this.el.getBoundingClientRect(); this.dpr = window.devicePixelRatio || 1;
      this.cw = Math.max(50, r.width); this.chh = Math.max(50, r.height);
      this.cv.width = this.cw * this.dpr; this.cv.height = this.chh * this.dpr;
      this.dirty();
    }
    dirty() { this.app.requestRender(this); }

    // koordinat
    xOf(i) { return this.W - (this.offset - i) * this.barW; }
    iOf(x) { return this.offset - (this.W - x) / this.barW; }
    yOf(p) { return (this.pmax - p) / (this.pmax - this.pmin) * this.H; }
    pOf(y) { return this.pmax - y / this.H * (this.pmax - this.pmin); }
    time(i) { return this.data[0].t + i * this.tfMs; }
    idx(t) { return (t - this.data[0].t) / this.tfMs; }
    fmt(p) { return (+p).toFixed(this.S.digits); }
    pips(dp) { return (dp / this.S.pip).toFixed(1); }
    risk(e, s) { return this.app.riskCalc(this.sym, e, s); }
    screenPts(d) { return d.pts.map(pt => ({ x: this.xOf(this.idx(pt.t)), y: this.yOf(pt.p) })); }
    layout() {
      this.W = this.cw - AXIS_W; this.plotH = this.chh - TIME_H;
      const subs = this.app.hide.indicators ? [] : this.inds.filter(i => IND[i.type].pane && !i.hidden);
      const subH = subs.length ? Math.max(56, Math.min(130, this.plotH * (subs.length > 2 ? 0.16 : 0.22))) : 0;
      this.subH = subH; this.H = Math.max(80, this.plotH - subH * subs.length); this.subs = subs;
    }
    setBarW(bw, ax) { const i = this.iOf(ax); this.barW = Math.max(1.5, Math.min(60, bw)); this.offset = i + (this.W - ax) / this.barW; }
    toLive() { this.offset = this.data.length - 1 + Math.max(4, Math.round(this.W / this.barW * 0.16)); }
    toWorld(m, snap) {
      let i = this.iOf(m.x), p = this.pOf(m.y);
      const spec = TOOLS[this.app.tool], mag = this.app.magnet;
      if (snap && mag && (!spec || spec.magnet !== false)) {
        const bi = Math.round(i), b = this.data[bi];
        if (b) { let best = null, bd = 1e9; for (const v of [b.o, b.h, b.l, b.c]) { const dy = Math.abs(this.yOf(v) - m.y); if (dy < bd) { bd = dy; best = v; } } if (mag === 2 || bd < 30) { p = best; i = bi; } }
      }
      return { t: this.time(i), p };
    }

    // ---------- render ----------
    render() {
      const A = this.app, K = A.colors, ctx = this.ctx, data = this.data, S = this.S;
      if (!this.cw) return;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      this.layout();
      if (this.offset == null) this.toLive();
      const W = this.W, H = this.H, n = data.length;
      const bars = this.type === 'ha' ? heikin(data) : data;
      const i0 = Math.max(0, Math.floor(this.iOf(0))), i1 = Math.min(n - 1, Math.ceil(this.offset));
      const showInd = !A.hide.indicators;
      const comp = this.inds.map(ind => ({ ind, def: IND[ind.type], r: IND[ind.type].calc(data, ind.p) }));
      this.comp = comp;
      if (this.auto) {
        let lo = Infinity, hi = -Infinity;
        for (let i = i0; i <= i1; i++) { lo = Math.min(lo, bars[i].l); hi = Math.max(hi, bars[i].h); }
        if (showInd) for (const c of comp) if (c.def.overlay === true && !c.ind.hidden) for (const L of c.r.lines) for (let i = i0; i <= i1; i++) { const v = L.v[i]; if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } }
        if (!isFinite(lo)) { lo = this.lastPrice() * 0.99; hi = this.lastPrice() * 1.01; }
        const pd = (hi - lo) * 0.1 || hi * 0.001; this.pmin = lo - pd; this.pmax = hi + pd;
      }
      ctx.fillStyle = K.chartBg; ctx.fillRect(0, 0, this.cw, this.chh);
      ctx.font = '11px ' + FONT;

      // grid
      const pst = niceStep(this.pmax - this.pmin, Math.max(3, H / 55));
      const ticks = []; for (let p = Math.ceil(this.pmin / pst) * pst; p <= this.pmax; p += pst) ticks.push(p);
      const tticks = this.timeTicks(Math.max(0, Math.floor(this.iOf(0))), Math.ceil(this.iOf(W)));
      ctx.strokeStyle = K.grid; ctx.lineWidth = 1; ctx.beginPath();
      for (const p of ticks) { const y = Math.round(this.yOf(p)) + .5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
      for (const t of tticks) { const x = Math.round(this.xOf(t.i)) + .5; ctx.moveTo(x, 0); ctx.lineTo(x, this.plotH); }
      ctx.stroke();

      // watermark
      ctx.save(); ctx.fillStyle = rgba(K.text, A.theme === 'dark' ? 0.04 : 0.05); ctx.font = `600 ${Math.min(64, W / 9)}px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(`${this.sym}, ${TF[this.tf].l}`, W / 2, H / 2); ctx.restore();

      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
      // volume
      const vc = comp.find(c => c.def.overlay === 'vol' && !c.ind.hidden);
      if (vc && showInd) {
        let vmax = 1; for (let i = i0; i <= i1; i++) vmax = Math.max(vmax, data[i].v);
        const vh = H * 0.18, bw = Math.max(1, this.barW * 0.7);
        for (let i = i0; i <= i1; i++) { const b = data[i], h = b.v / vmax * vh, x = this.xOf(i); ctx.fillStyle = rgba(b.c >= b.o ? K.up : K.down, .3); ctx.fillRect(x - bw / 2, H - h, bw, h); }
        ctx.strokeStyle = rgba(vc.ind.color || vc.def.col[0], .6); ctx.lineWidth = 1; this.pathOf(vc.r.lines[0].v, i0, i1, v => H - v / vmax * vh); ctx.stroke();
      }
      // overlays
      if (showInd) for (const c of comp) if (c.def.overlay === true && !c.ind.hidden) this.drawLines(c, i0, i1, v => this.yOf(v));
      // bars
      this.drawBars(bars, i0, i1);
      // drawings
      const axisLabels = [];
      const list = A.hide.drawings ? [] : A.drawingsFor(this);
      const extra = [];
      if (this.creating) extra.push(this.creating.d);
      if (A.temp && A.temp.chart === this) extra.push(A.temp.d);
      for (const d of [...list, ...extra]) {
        if (d.hidden) continue;
        const spec = TOOLS[d.tool]; if (!spec) continue;
        const P = this.screenPts(d);
        ctx.save(); ctx.strokeStyle = d.color; ctx.fillStyle = d.color; ctx.lineWidth = d.width; ctx.setLineDash(d.dash === 1 ? [6, 4] : d.dash === 2 ? [2, 3] : []);
        let bb = null; try { bb = spec.draw(ctx, P, d, this); } catch (e) { console.warn(d.tool, e); }
        ctx.restore();
        if (bb) this.bb.set(d, bb); else this.bb.delete(d);
        if (spec.axis) axisLabels.push({ p: d.pts[0].p, c: d.color });
        if (A.sel === d || (this.creating && this.creating.d === d)) this.drawHandles(P, d);
      }
      // trade lines
      this.hot = []; this.tl = [];
      if (!A.hide.positions) {
        for (const tl of A.tradeLines(this.sym, this)) {
          const price = this.drag && this.drag.type === 'tline' && this.drag.tl.id === tl.id ? this.drag.price : tl.price;
          const y = Math.round(this.yOf(price)) + .5;
          ctx.save(); ctx.strokeStyle = tl.color; ctx.lineWidth = 1; ctx.setLineDash(tl.dash ? [5, 4] : []);
          ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); ctx.restore();
          const text = tl.textFn ? tl.textFn(price) : tl.text;
          const r = tag(ctx, text, 60, y, { base: 'middle', bg: tl.color, size: 11, pad: 4, bold: true });
          if (tl.close) {
            const rx = r.x + r.w + 2;
            tag(ctx, '✕', rx, y, { base: 'middle', bg: tl.color, pad: 4, size: 11, bold: true });
            this.hot.push({ x: rx, y: r.y, w: 18, h: r.h, fn: tl.close });
          }
          this.tl.push({ ...tl, y });
          axisLabels.push({ p: price, c: tl.color, strong: true });
        }
      }
      ctx.restore();

      // bid line
      const bid = this.lastPrice(), last = data[n - 1];
      const by = Math.round(this.yOf(bid)) + .5, bc = last.c >= last.o ? K.up : K.down;
      ctx.save(); ctx.strokeStyle = bc; ctx.setLineDash([1, 2]); ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(W, by); ctx.stroke(); ctx.restore();

      // sub panes
      this.subPanes = [];
      this.subs.forEach((ind, k) => {
        const y0 = H + k * this.subH, h = this.subH, c = comp.find(x => x.ind === ind), def = c.def;
        ctx.strokeStyle = K.border; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, y0 + .5); ctx.lineTo(this.cw, y0 + .5); ctx.stroke();
        let lo = Infinity, hi = -Infinity;
        if (def.range) [lo, hi] = def.range;
        else { for (const L of c.r.lines) for (let i = i0; i <= i1; i++) { const v = L.v[i]; if (isFinite(v)) { lo = Math.min(lo, v); hi = Math.max(hi, v); } } if (def.zero) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); } if (!isFinite(lo)) { lo = 0; hi = 1; } const pd = (hi - lo) * 0.1 || 1; lo -= pd; hi += pd; }
        const ty = v => y0 + 6 + (hi - v) / (hi - lo) * (h - 12);
        this.subPanes.push({ ind, y0, h, lo, hi, ty });
        ctx.save(); ctx.beginPath(); ctx.rect(0, y0, W, h); ctx.clip();
        if (def.range && def.levels) { const a = ty(def.levels[def.levels.length - 1]), b = ty(def.levels[0]); ctx.fillStyle = rgba(def.col[0], .07); ctx.fillRect(0, a, W, b - a); }
        ctx.strokeStyle = K.muted; ctx.setLineDash([4, 4]); ctx.globalAlpha = .5; ctx.beginPath();
        for (const l of def.levels || (def.zero ? [0] : [])) { const y = Math.round(ty(l)) + .5; ctx.moveTo(0, y); ctx.lineTo(W, y); }
        ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        this.drawLines(c, i0, i1, ty, ty(0));
        ctx.restore();
        ctx.fillStyle = K.muted; ctx.textBaseline = 'middle';
        for (const v of def.levels || [hi - (hi - lo) * 0.15, lo + (hi - lo) * 0.15]) ctx.fillText(Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'K' : v.toFixed(Math.abs(v) < 10 ? 2 : 0), W + 8, ty(v));
      });

      // price axis
      ctx.fillStyle = K.chartBg; ctx.fillRect(W, 0, AXIS_W, H);
      ctx.strokeStyle = K.border; ctx.beginPath(); ctx.moveTo(W + .5, 0); ctx.lineTo(W + .5, this.plotH); ctx.stroke();
      ctx.fillStyle = K.muted; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      for (const p of ticks) { const y = this.yOf(p); if (y > 8 && y < H - 8) ctx.fillText(this.fmt(p), W + 8, y); }
      for (const l of axisLabels) this.axisLabel(l.p, l.c);
      const rem = Math.max(0, last.t + this.tfMs - Date.now()) / 1000;
      const cd = rem >= 3600 ? `${Math.floor(rem / 3600)}:${pad2(Math.floor(rem % 3600 / 60))}:${pad2(Math.floor(rem % 60))}` : `${pad2(Math.floor(rem / 60))}:${pad2(Math.floor(rem % 60))}`;
      this.axisLabel(bid, bc, this.replay ? 'REPLAY' : this.tf === 'W1' || this.tf === 'MN' ? null : cd);

      // time axis
      ctx.fillStyle = K.chartBg; ctx.fillRect(0, this.plotH, this.cw, TIME_H);
      ctx.strokeStyle = K.border; ctx.beginPath(); ctx.moveTo(0, this.plotH + .5); ctx.lineTo(this.cw, this.plotH + .5); ctx.stroke();
      ctx.fillStyle = K.muted; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const t of tticks) { const x = this.xOf(t.i); if (x > 20 && x < W - 20) { ctx.font = (t.bold ? '600 ' : '') + '11px ' + FONT; ctx.fillStyle = t.bold ? K.text : K.muted; ctx.fillText(t.label, x, this.plotH + TIME_H / 2); } }
      ctx.font = '11px ' + FONT;

      // mode pilih bar replay
      if (this.replayPick && this.mouse && this.mouse.x < W) {
        const x = this.xOf(Math.round(this.iOf(this.mouse.x)));
        ctx.fillStyle = rgba(K.chartBg, .72); ctx.fillRect(x, 0, W - x, this.plotH);
        ctx.save(); ctx.strokeStyle = '#2962ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.plotH); ctx.stroke(); ctx.restore();
        tag(ctx, '✂ Klik untuk mulai replay dari bar ini', x + 8, 40, { bg: '#2962ff', size: 12, pad: 6 });
      }
      // crosshair
      const m = this.mouse, cur = A.cursor;
      let hi = n - 1;
      if (m && m.x < W && m.y < this.plotH && cur !== 'arrowc' && !(this.drag && this.drag.type === 'pan')) {
        const snapI = Math.round(this.iOf(m.x)), cx = this.xOf(snapI);
        hi = Math.max(0, Math.min(n - 1, snapI));
        if (cur === 'dot' || cur === 'eraser') { ctx.fillStyle = K.cross; ctx.beginPath(); ctx.arc(m.x, m.y, 2.5, 0, 7); ctx.fill(); }
        else {
          ctx.save(); ctx.strokeStyle = K.cross; ctx.setLineDash([5, 4]); ctx.lineWidth = 1; ctx.beginPath();
          ctx.moveTo(Math.round(cx) + .5, 0); ctx.lineTo(Math.round(cx) + .5, this.plotH);
          ctx.moveTo(0, Math.round(m.y) + .5); ctx.lineTo(W, Math.round(m.y) + .5); ctx.stroke(); ctx.restore();
        }
        if (m.y < H) this.axisLabel(this.pOf(m.y), K.crossBg, null, true);
        else { const sp = this.subPanes.find(s => m.y >= s.y0 && m.y < s.y0 + s.h); if (sp) { const v = sp.hi - (m.y - sp.y0 - 6) / (sp.h - 12) * (sp.hi - sp.lo); this.axisLabel(v, K.crossBg, null, true, m.y, Math.abs(v) < 10 ? v.toFixed(2) : v.toFixed(0)); } }
        const dt = new Date(this.time(snapI)), lbl = `${DAY[dt.getDay()]} ${dt.getDate()} ${MON[dt.getMonth()]} '${String(dt.getFullYear()).slice(2)}` + (TF[this.tf].m < 1440 ? `  ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}` : '');
        const r = tag(ctx, lbl, cx, this.plotH + 3, { align: 'center', bg: K.crossBg, color: '#fff', pad: 5 });
      }
      this.updateLegend(comp, hi, bars);
    }
    axisLabel(p, color, sub, cross, yOverride, text) {
      const ctx = this.ctx, y = yOverride ?? this.yOf(p); if (y < -10 || y > this.H + 10 && yOverride == null) return;
      const h = sub ? 30 : 18;
      ctx.fillStyle = color; ctx.fillRect(this.W + 1, y - 9, AXIS_W - 1, h);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.font = (cross ? '' : '600 ') + '11px ' + FONT;
      ctx.fillText(text || this.fmt(p), this.W + 7, y);
      if (sub) { ctx.font = '10px ' + FONT; ctx.fillText(sub, this.W + 7, y + 13); }
      ctx.font = '11px ' + FONT;
    }
    pathOf(v, i0, i1, ty) { const ctx = this.ctx; ctx.beginPath(); let st = false; for (let i = i0; i <= i1; i++) { if (!isFinite(v[i])) { st = false; continue; } const x = this.xOf(i), y = ty(v[i]); st ? ctx.lineTo(x, y) : ctx.moveTo(x, y); st = true; } }
    drawLines(c, i0, i1, ty, zeroY) {
      const ctx = this.ctx, cols = c.ind.colors || c.def.col;
      if (c.r.fill) {
        const [a, b] = c.r.fill, A = c.r.lines[a].v, B = c.r.lines[b].v;
        ctx.beginPath(); let st = false;
        for (let i = i0; i <= i1; i++) if (isFinite(A[i])) { const x = this.xOf(i); st ? ctx.lineTo(x, ty(A[i])) : ctx.moveTo(x, ty(A[i])); st = true; }
        for (let i = i1; i >= i0; i--) if (isFinite(B[i])) ctx.lineTo(this.xOf(i), ty(B[i]));
        ctx.closePath(); ctx.fillStyle = rgba(cols[Math.min(a, cols.length - 1)], .08); ctx.fill();
      }
      c.r.lines.forEach((L, k) => {
        const col = cols[k % cols.length];
        if (L.hist) { const bw = Math.max(1, this.barW * 0.6); for (let i = i0; i <= i1; i++) { const v = L.v[i]; if (!isFinite(v)) continue; ctx.fillStyle = rgba(v >= 0 ? '#26a69a' : '#ef5350', .6); const y = ty(v); ctx.fillRect(this.xOf(i) - bw / 2, Math.min(y, zeroY), bw, Math.abs(zeroY - y) || 1); } return; }
        if (L.dots) { ctx.fillStyle = col; for (let i = i0; i <= i1; i++) if (isFinite(L.v[i])) { ctx.beginPath(); ctx.arc(this.xOf(i), ty(L.v[i]), 1.6, 0, 7); ctx.fill(); } return; }
        ctx.strokeStyle = col; ctx.lineWidth = 1.4; this.pathOf(L.v, i0, i1, ty); ctx.stroke();
      });
    }
    drawBars(bars, i0, i1) {
      const ctx = this.ctx, K = this.app.colors, bw = Math.max(1, Math.round(this.barW * 0.72)), t = this.type;
      if (t === 'line' || t === 'area' || t === 'baseline') {
        const v = bars.map(b => b.c);
        if (t === 'area') { this.pathOf(v, i0, i1, x => this.yOf(x)); ctx.lineTo(this.xOf(i1), this.H); ctx.lineTo(this.xOf(i0), this.H); ctx.closePath(); const g = ctx.createLinearGradient(0, 0, 0, this.H); g.addColorStop(0, rgba(K.accent, .35)); g.addColorStop(1, rgba(K.accent, 0)); ctx.fillStyle = g; ctx.fill(); }
        if (t === 'baseline') {
          const base = (this.pmax + this.pmin) / 2, by = this.yOf(base);
          for (const [col, clip] of [[K.up, [0, by]], [K.down, [by, this.H]]]) { ctx.save(); ctx.beginPath(); ctx.rect(0, clip[0], this.W, clip[1] - clip[0]); ctx.clip(); this.pathOf(v, i0, i1, x => this.yOf(x)); ctx.lineTo(this.xOf(i1), by); ctx.lineTo(this.xOf(i0), by); ctx.closePath(); ctx.fillStyle = rgba(col, .15); ctx.fill(); this.pathOf(v, i0, i1, x => this.yOf(x)); ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.stroke(); ctx.restore(); }
          ctx.save(); ctx.setLineDash([4, 4]); ctx.strokeStyle = K.muted; ctx.beginPath(); ctx.moveTo(0, by); ctx.lineTo(this.W, by); ctx.stroke(); ctx.restore(); return;
        }
        this.pathOf(v, i0, i1, x => this.yOf(x)); ctx.strokeStyle = K.accent; ctx.lineWidth = 2; ctx.stroke(); return;
      }
      for (let i = i0; i <= i1; i++) {
        const b = bars[i], up = b.c >= b.o, col = up ? K.up : K.down, x = Math.round(this.xOf(i));
        const yo = this.yOf(b.o), yc = this.yOf(b.c), yh = this.yOf(b.h), yl = this.yOf(b.l);
        ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 1;
        if (t === 'bars') { ctx.beginPath(); ctx.moveTo(x + .5, yh); ctx.lineTo(x + .5, yl); ctx.moveTo(x - bw / 2, Math.round(yo) + .5); ctx.lineTo(x + .5, Math.round(yo) + .5); ctx.moveTo(x + .5, Math.round(yc) + .5); ctx.lineTo(x + bw / 2 + 1, Math.round(yc) + .5); ctx.stroke(); continue; }
        ctx.beginPath(); ctx.moveTo(x + .5, Math.round(yh)); ctx.lineTo(x + .5, Math.round(yl)); ctx.stroke();
        const top = Math.round(Math.min(yo, yc)), h = Math.max(1, Math.round(Math.abs(yc - yo)));
        if (t === 'hollow' && up) { ctx.fillStyle = K.chartBg; ctx.fillRect(x - Math.floor(bw / 2), top, bw, h); ctx.strokeRect(x - Math.floor(bw / 2) + .5, top + .5, bw - 1, h - 1); }
        else ctx.fillRect(x - Math.floor(bw / 2), top, bw, h);
      }
    }
    drawHandles(P, d) {
      const ctx = this.ctx; if (TOOLS[d.tool].n === 'free') return;
      for (const p of P) { ctx.beginPath(); ctx.arc(p.x, p.y, 5, 0, 7); ctx.fillStyle = this.app.colors.chartBg; ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = d.locked || this.app.lockAll ? '#787b86' : '#2962ff'; ctx.stroke(); }
    }
    timeTicks(a, b) {
      const tfm = TF[this.tf].m, ms = this.tfMs, cands = [1, 5, 15, 30, 60, 120, 240, 360, 720, 1440, 2880, 10080, 43200, 129600, 525600];
      const step = cands.find(s => s >= tfm && (s / tfm) * this.barW >= 85) || 525600;
      const out = []; let prev = null; const t0 = this.data[0].t;
      for (let i = a - 1; i <= b; i++) {
        const t = t0 + i * ms, dt = new Date(t);
        const key = step < 43200 ? Math.floor((t - dt.getTimezoneOffset() * 60000) / (step * 60000)) : Math.floor((dt.getFullYear() * 12 + dt.getMonth()) / (step / 43200));
        if (prev !== null && key !== prev) {
          let label, bold = false;
          if (step >= 525600 || (step >= 43200 && dt.getMonth() === 0)) { label = String(dt.getFullYear()); bold = true; }
          else if (step >= 43200) label = MON[dt.getMonth()];
          else if (step >= 1440) { if (dt.getDate() <= Math.ceil(step / 1440) && step < 10080 || (step >= 10080 && dt.getDate() <= 7)) { label = MON[dt.getMonth()]; bold = true; } else label = String(dt.getDate()); }
          else if (dt.getHours() === 0 && dt.getMinutes() < tfm + 1) { label = `${dt.getDate()} ${MON[dt.getMonth()]}`; bold = true; }
          else label = `${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
          out.push({ i, label, bold });
        }
        prev = key;
      }
      return out;
    }
    updateLegend(comp, hi, bars) {
      const A = this.app, key = [this.sym, this.tf, this.type, A.hide.indicators, this.subs.length, this.subH | 0, this.H | 0, ...this.inds.map(i => i.id + i.hidden + JSON.stringify(i.p))].join('|');
      if (key !== this.lgKey) {
        this.lgKey = key;
        const row = c => `<div class="lg-row lg-ind ${c.ind.hidden ? 'off' : ''}" data-id="${c.ind.id}"><span class="nm">${IND[c.ind.type].name.replace(/ \(.+\)/, '')} ${Object.values(c.ind.p).join(' ')}</span><span class="v"></span><span class="btns"><button data-a="eye" title="Tampilkan/sembunyikan">${c.ind.hidden ? '◌' : '👁'}</button><button data-a="set" title="Pengaturan">⚙</button><button data-a="del" title="Hapus">✕</button></span></div>`;
        const mains = comp.filter(c => !IND[c.ind.type].pane);
        let h = `<div class="lg-grp" style="top:6px"><div class="lg-row lg-main"><span class="sym" data-a="sym">${this.sym} · ${TF[this.tf].l} · EXNESS</span><span class="ohlc"></span></div>${A.hide.indicators ? '' : mains.map(row).join('')}</div>`;
        this.subs.forEach((ind, k) => { const c = comp.find(x => x.ind === ind); h += `<div class="lg-grp" style="top:${this.H + k * this.subH + 4}px">${row(c)}</div>`; });
        this.lg.innerHTML = h;
      }
      const b = bars[hi], pv = bars[hi - 1] || b, col = b.c >= b.o ? 'up' : 'down', ch = b.c - pv.c;
      const o = this.lg.querySelector('.ohlc');
      if (o) o.innerHTML = `<span>O<b class="${col}">${this.fmt(b.o)}</b></span><span>H<b class="${col}">${this.fmt(b.h)}</b></span><span>L<b class="${col}">${this.fmt(b.l)}</b></span><span>C<b class="${col}">${this.fmt(b.c)}</b></span><b class="${ch >= 0 ? 'up' : 'down'}">${ch >= 0 ? '+' : ''}${this.fmt(ch)} (${(ch / pv.c * 100).toFixed(2)}%)</b>`;
      for (const c of comp) {
        const el = this.lg.querySelector(`[data-id="${c.ind.id}"] .v`); if (!el) continue;
        const cols = c.ind.colors || c.def.col;
        el.innerHTML = c.r.lines.map((L, k) => { const v = L.v[hi]; const s = !isFinite(v) ? '∅' : c.def.overlay === true ? this.fmt(v) : Math.abs(v) >= 1e4 ? (v / 1000).toFixed(1) + 'K' : v.toFixed(Math.abs(v) < 10 ? 3 : 2); return `<b style="color:${cols[k % cols.length]};font-weight:500">${s}</b>`; }).join(' ');
      }
    }

    // ---------- interaksi ----------
    pos(e) { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
    bind() {
      const cv = this.cv;
      cv.addEventListener('pointerdown', e => this.onDown(e));
      cv.addEventListener('pointermove', e => this.onMove(e));
      cv.addEventListener('pointerup', e => this.onUp(e));
      cv.addEventListener('pointercancel', e => { this.ptrs.delete(e.pointerId); this.drag = null; this.pinch = null; });
      cv.addEventListener('pointerleave', () => { if (!this.drag && !this.creating) { this.mouse = null; this.dirty(); } });
      cv.addEventListener('wheel', e => this.onWheel(e), { passive: false });
      cv.addEventListener('dblclick', e => this.onDbl(e));
      cv.addEventListener('contextmenu', e => { e.preventDefault(); this.onContext(e); });
      this.el.querySelector('.cbtns').addEventListener('click', e => { const a = e.target.closest('button')?.dataset.a; if (a) this.action(a); });
      this.lg.addEventListener('click', e => {
        const btn = e.target.closest('[data-a]'); if (!btn) return;
        if (btn.dataset.a === 'sym') return this.app.openSymbolSearch();
        const id = btn.closest('[data-id]')?.dataset.id, ind = this.inds.find(i => i.id === id); if (!ind) return;
        if (btn.dataset.a === 'eye') ind.hidden = !ind.hidden;
        if (btn.dataset.a === 'del') this.inds = this.inds.filter(i => i !== ind);
        if (btn.dataset.a === 'set') this.app.indicatorSettings(this, ind);
        this.app.saveSoon(); this.dirty();
      });
      this.lg.addEventListener('pointerdown', e => this.app.setActive(this));
    }
    action(a) {
      const W = this.W || 300;
      if (a === 'zoomin') this.setBarW(this.barW * 1.25, W * 0.7);
      if (a === 'zoomout') this.setBarW(this.barW / 1.25, W * 0.7);
      if (a === 'reset') { this.auto = true; this.barW = 9; this.toLive(); }
      if (a === 'live') { this.toLive(); this.auto = true; }
      this.dirty();
    }
    onWheel(e) {
      e.preventDefault(); const m = this.pos(e);
      if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.offset += (e.deltaX || e.deltaY) / this.barW * 0.6;
      else this.setBarW(this.barW * (e.deltaY < 0 ? 1.12 : 1 / 1.12), Math.min(m.x, this.W));
      this.dirty();
    }
    hitOne(d, m) {
      const spec = TOOLS[d.tool], P = this.screenPts(d), tol = 6, bb = this.bb.get(d);
      if (bb && m.x >= bb.x - 3 && m.x <= bb.x + bb.w + 3 && m.y >= bb.y - 3 && m.y <= bb.y + bb.h + 3) return true;
      const near = () => { for (let i = 1; i < P.length; i++) if (dseg(m, P[i - 1], P[i]) < tol) return true; return P.some(p => Math.hypot(p.x - m.x, p.y - m.y) < tol + 2); };
      const box = () => { const xs = P.map(p => p.x), ys = P.map(p => p.y); return m.x >= Math.min(...xs) - tol && m.x <= Math.max(...xs) + tol && m.y >= Math.min(...ys) - tol && m.y <= Math.max(...ys) + tol; };
      switch (spec.hit) {
        case 'hline': return Math.abs(m.y - P[0].y) < tol;
        case 'hray': return Math.abs(m.y - P[0].y) < tol && m.x >= P[0].x - tol;
        case 'vline': return Math.abs(m.x - P[0].x) < tol;
        case 'cross': return Math.abs(m.y - P[0].y) < tol || Math.abs(m.x - P[0].x) < tol;
        case 'ray': { const [a, b] = extL(P[0], P[1], false, true); return dseg(m, a, b) < tol; }
        case 'ext': { const [a, b] = extL(P[0], P[1], true, true); return dseg(m, a, b) < tol; }
        case 'circle': { const r = Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y); return Math.hypot(m.x - P[0].x, m.y - P[0].y) <= r + tol; }
        case 'circle2': { const r = Math.hypot(P[1].x - P[0].x, P[1].y - P[0].y); return Math.hypot(m.x - P[1].x, m.y - P[1].y) <= r + tol; }
        case 'box': return box();
        case 'point': return Math.hypot(m.x - P[0].x, m.y - P[0].y) < 16;
        default: return near();
      }
    }
    hitDrawing(m) {
      if (this.app.hide.drawings) return null;
      const list = this.app.drawingsFor(this);
      for (let k = list.length - 1; k >= 0; k--) if (!list[k].hidden && this.hitOne(list[k], m)) return list[k];
      return null;
    }
    hitHandle(m) {
      const d = this.app.sel; if (!d || !this.app.drawingsFor(this).includes(d) || TOOLS[d.tool].n === 'free') return null;
      const P = this.screenPts(d); for (let k = 0; k < P.length; k++) if (Math.hypot(P[k].x - m.x, P[k].y - m.y) < 9) return { d, k };
      return null;
    }
    hitTradeLine(m) { return this.tl.find(t => t.drag && Math.abs(t.y - m.y) < 5 && m.x < this.W) || null; }

    onDown(e) {
      const A = this.app; A.setActive(this); A.closePopups();
      const m = this.pos(e); this.mouse = m;
      if (e.button === 2) return;
      this.ptrs.set(e.pointerId, m);
      try { this.cv.setPointerCapture(e.pointerId); } catch (_) { }
      if (this.ptrs.size === 2 && !this.creating) {
        const [a, b] = [...this.ptrs.values()]; this.drag = null;
        this.pinch = { d: Math.abs(a.x - b.x) || 1, bw: this.barW, cx: (a.x + b.x) / 2 }; return;
      }
      if (m.x > this.W) { this.drag = { type: 'pscale', y0: m.y, min: this.pmin, max: this.pmax }; this.auto = false; return; }
      if (m.y > this.plotH) { this.drag = { type: 'tscale', x0: m.x, bw: this.barW }; return; }
      const hs = this.hot.find(h => m.x >= h.x && m.x <= h.x + h.w && m.y >= h.y && m.y <= h.y + h.h);
      if (hs) { hs.fn(); return; }
      const inMain = m.y < this.H;
      if (this.replayPick) { A.startReplay(this, Math.round(this.iOf(m.x))); return; }
      if (A.temp && !this.creating) { A.temp = null; this.dirty(); }
      let tool = A.tool;
      if (e.shiftKey && !TOOLS[tool]) tool = 'ruler';
      if (inMain && (TOOLS[tool] || this.creating)) { this.createDown(m, tool); this.dirty(); return; }
      if (tool === 'eraser') { const d = this.hitDrawing(m); if (d) A.removeDrawing(d); return; }
      if (inMain) {
        const tl = this.hitTradeLine(m); if (tl) { this.drag = { type: 'tline', tl, price: tl.price }; return; }
        const h = this.hitHandle(m);
        if (h && !(A.lockAll || h.d.locked)) { A.snapshot(); this.drag = { type: 'handle', d: h.d, k: h.k }; return; }
        const d = this.hitDrawing(m);
        if (d) { A.select(d, this); if (!(A.lockAll || d.locked)) { A.snapshot(); this.drag = { type: 'move', d, m0: m, orig: d.pts.map(p => ({ ...p })) }; } return; }
      }
      A.select(null);
      this.drag = { type: 'pan', x0: m.x, y0: m.y, off: this.offset, min: this.pmin, max: this.pmax };
    }
    createDown(m, tool) {
      const A = this.app;
      if (this.creating) {
        const c = this.creating, spec = TOOLS[c.d.tool], w = this.toWorld(m, true);
        c.d.pts[c.d.pts.length - 1] = w;
        if (spec.n === 'multi') { c.d.pts.push({ ...w }); return; }
        c.k++; if (c.k >= spec.n) this.finishCreate(); else c.d.pts.push({ ...w });
        return;
      }
      const spec = TOOLS[tool], w = this.toWorld(m, true);
      const d = A.newDrawing(tool); d.pts = [w];
      if (spec.n === 1) { this.creating = { d, k: 1 }; this.finishCreate(); return; }
      if (spec.n === 'free') { this.creating = { d, k: 1, free: true }; return; }
      d.pts.push({ ...w });
      this.creating = { d, k: 1, down: m, dragging: true, moved: false };
    }
    finishCreate() {
      const A = this.app, c = this.creating; if (!c) return; this.creating = null;
      const d = c.d, spec = TOOLS[d.tool];
      if (spec.n === 'multi') { d.pts.pop(); d.pts = d.pts.filter((p, i, a) => !i || p.t !== a[i - 1].t || p.p !== a[i - 1].p); if (d.pts.length < 2) { this.dirty(); return; } }
      if (spec.n === 'free' && d.pts.length < 2) return;
      if (spec.onCreate) spec.onCreate(d, this);
      if (d.tool === 'zoomin') {
        const a = this.idx(d.pts[0].t), b = this.idx(d.pts[1].t);
        if (Math.abs(b - a) >= 2) { this.barW = Math.max(1.5, Math.min(60, this.W / Math.abs(b - a))); this.offset = Math.max(a, b); this.auto = false; this.pmin = Math.min(d.pts[0].p, d.pts[1].p); this.pmax = Math.max(d.pts[0].p, d.pts[1].p); }
      } else if (spec.temp) A.temp = { chart: this, d };
      else { A.addDrawing(d, this); A.select(d, this); if (spec.text) A.editText(d, this); }
      if (!A.stay) A.setTool(A.cursor);
      this.dirty();
    }
    onMove(e) {
      const m = this.pos(e); this.mouse = m;
      if (this.ptrs.has(e.pointerId)) this.ptrs.set(e.pointerId, m);
      if (this.pinch && this.ptrs.size === 2) { const [a, b] = [...this.ptrs.values()]; this.barW = this.pinch.bw; this.setBarW(this.pinch.bw * (Math.abs(a.x - b.x) || 1) / this.pinch.d, this.pinch.cx); this.dirty(); return; }
      const dr = this.drag, c = this.creating;
      if (c) {
        const w = this.toWorld(m, true);
        if (c.free) { const l = c.d.pts[c.d.pts.length - 1]; if (Math.hypot(this.xOf(this.idx(l.t)) - m.x, this.yOf(l.p) - m.y) > 2) c.d.pts.push(w); }
        else { c.d.pts[c.d.pts.length - 1] = w; if (c.dragging && Math.hypot(m.x - c.down.x, m.y - c.down.y) > 6) c.moved = true; }
        if (TOOLS[c.d.tool].onEdit) TOOLS[c.d.tool].onEdit(c.d);
      } else if (dr) {
        if (dr.type === 'pan') {
          this.offset = dr.off - (m.x - dr.x0) / this.barW;
          if (!this.auto) { const dp = (m.y - dr.y0) / this.H * (dr.max - dr.min); this.pmin = dr.min + dp; this.pmax = dr.max + dp; }
        } else if (dr.type === 'pscale') {
          const f = Math.exp((m.y - dr.y0) / 160), mid = (dr.min + dr.max) / 2, h = (dr.max - dr.min) / 2 * f; this.pmin = mid - h; this.pmax = mid + h;
        } else if (dr.type === 'tscale') this.setBarW(dr.bw * Math.exp((m.x - dr.x0) / 160), this.W);
        else if (dr.type === 'move') {
          let di = this.iOf(m.x) - this.iOf(dr.m0.x); const dp = this.pOf(m.y) - this.pOf(dr.m0.y);
          if (this.app.magnet) di = Math.round(di);
          dr.d.pts = dr.orig.map(p => ({ t: p.t + di * this.tfMs, p: p.p + dp }));
          this.app.selChanged();
        } else if (dr.type === 'handle') {
          dr.d.pts[dr.k] = this.toWorld(m, true);
          const spec = TOOLS[dr.d.tool]; if (spec.onEdit) spec.onEdit(dr.d, dr.k);
        } else if (dr.type === 'tline') dr.price = this.pOf(m.y);
      } else this.updateCursor(m);
      this.dirty();
    }
    onUp(e) {
      this.ptrs.delete(e.pointerId); if (this.ptrs.size < 2) this.pinch = null;
      const c = this.creating;
      if (c) {
        const spec = TOOLS[c.d.tool];
        if (c.free) this.finishCreate();
        else if (c.dragging) {
          c.dragging = false;
          if (c.moved) {
            if (spec.n === 'multi') c.d.pts.push({ ...c.d.pts[c.d.pts.length - 1] });
            else { c.k = 2; if (c.k >= spec.n) this.finishCreate(); else c.d.pts.push({ ...c.d.pts[c.d.pts.length - 1] }); }
          }
        }
        this.dirty(); return;
      }
      const dr = this.drag; this.drag = null;
      if (dr) {
        if (dr.type === 'move' || dr.type === 'handle') this.app.commit();
        if (dr.type === 'tline' && Math.abs(dr.price - dr.tl.price) > 0) this.app.applyTradeLine(dr.tl, dr.price);
      }
      this.dirty();
    }
    onDbl(e) {
      const m = this.pos(e);
      if (this.creating && TOOLS[this.creating.d.tool].n === 'multi') { this.finishCreate(); return; }
      if (m.x > this.W) { this.auto = true; this.dirty(); return; }
      if (m.y > this.plotH) { this.barW = 9; this.toLive(); this.dirty(); return; }
      const d = this.hitDrawing(m);
      if (d && TOOLS[d.tool].text) this.app.editText(d, this);
      else if (d) this.app.drawingSettings(d);
    }
    onContext(e) {
      if (this.creating) { this.creating = null; this.dirty(); return; }
      const m = this.pos(e); if (m.y > this.H) return;
      this.app.contextMenu(this, e.clientX, e.clientY, this.pOf(m.y), this.hitDrawing(m));
    }
    updateCursor(m) {
      const A = this.app; let c = 'crosshair';
      if (A.cursor === 'arrowc') c = 'default';
      if (A.cursor === 'eraser') c = 'cell';
      if (m.x > this.W) c = 'ns-resize'; else if (m.y > this.plotH) c = 'ew-resize';
      else if (!TOOLS[A.tool] && m.y < this.H) {
        if (this.hot.some(h => m.x >= h.x && m.x <= h.x + h.w && m.y >= h.y && m.y <= h.y + h.h)) c = 'pointer';
        else if (this.hitTradeLine(m)) c = 'ns-resize';
        else if (this.hitHandle(m)) c = 'move';
        else if (this.hitDrawing(m)) c = A.cursor === 'eraser' ? 'cell' : 'pointer';
      }
      this.cv.style.cursor = c;
    }
    cancelCreate() { if (this.creating) { this.creating = null; this.dirty(); return true; } return false; }
  }

  window.SYMBOLS = SYMBOLS; window.TF = TF; window.Market = Market; window.IND = IND; window.Chart = Chart; window.uid = uid;
})();
