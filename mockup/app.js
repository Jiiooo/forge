/* Logika UI mockup: toolbar + submenu, multi-chart, order/posisi simulasi, alert, modal, shortcut, tampilan HP.
   Semua data contoh — tidak ada koneksi ke akun mana pun. */
(function () {
  const { svg, miniIcon, EMOJI } = TOOL_UTIL;
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const LS = {
    get(k, d) { try { const v = localStorage.getItem('td_' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('td_' + k, JSON.stringify(v)); } catch (e) { /* storage tidak tersedia */ } },
  };
  const COLORS = ['#2962ff', '#f23645', '#089981', '#ff9800', '#9c27b0', '#00bcd4', '#ffeb3b', '#e91e63', '#787b86', '#d1d4dc'];
  const CURSORS = ['cross', 'dot', 'arrowc', 'eraser'];
  const isMobile = () => window.matchMedia('(max-width: 820px)').matches;
  const fmtTime = t => { const d = new Date(t); return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`; };
  const money = v => (v < 0 ? '-' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const toolGroup = {}; for (const g of TOOL_GROUPS) for (const s of g.sections || []) for (const it of s.items) toolGroup[Array.isArray(it) ? it[0] : it] = g.id;
  toolGroup.ruler = 'measure'; toolGroup.icon = 'icons';

  const ACCOUNTS = [
    { id: 'demo1', broker: 'Exness', login: '52xxxx01', server: 'Exness-MT5Trial9', type: 'demo', balance: 10000, lev: 500 },
    { id: 'demo2', broker: 'IC Markets', login: '51xxxx77', server: 'ICMarketsSC-Demo', type: 'demo', balance: 5000, lev: 200 },
    { id: 'real1', broker: 'Exness', login: '18xxxx42', server: 'Exness-MT5Real8', type: 'real', balance: 1250, lev: 200 },
  ];

  const App = {
    charts: [], active: null, tool: 'cross', cursor: 'cross', emoji: '🚀',
    magnet: LS.get('magnet', 0), magnetMode: 1, stay: LS.get('stay', false), lockAll: false, sync: LS.get('sync', false),
    hide: { drawings: false, indicators: false, positions: false },
    favs: LS.get('favs', ['trendline', 'hline', 'fibret', 'long', 'short', 'rect', 'text', 'brush']),
    showFav: LS.get('showFav', true), lastTool: LS.get('lastTool', {}), styles: LS.get('styles', {}),
    drawings: LS.get('drawings', null), sel: null, temp: null, undoS: [], redoS: [],
    theme: LS.get('theme', 'dark'), layout: LS.get('layout', 'l1'),
    acctId: LS.get('acct', 'demo1'), trade: LS.get('trade', null), ticket: 70100231,
    confirm: LS.get('confirm', true), riskPct: LS.get('riskPct', 1), orderType: 'market',
    colors: {},

    // ---------- start ----------
    init() {
      document.documentElement.dataset.theme = this.theme;
      this.readColors();
      if (!this.trade) this.trade = {};
      for (const a of ACCOUNTS) if (!this.trade[a.id]) this.trade[a.id] = { balance: a.balance, positions: [], orders: [], history: [], alerts: [], journal: [] };
      for (const a in this.trade) for (const k of ['positions', 'orders', 'history']) for (const x of this.trade[a][k]) this.ticket = Math.max(this.ticket, x.ticket + 1);
      const firstRun = !this.drawings; if (firstRun) this.drawings = {};
      this.buildTopbar(); this.buildToolbar(); this.buildSide(); this.buildOrderPanel(); this.buildBottom(); this.buildMobile();
      const saved = LS.get('charts', null);
      this.setLayout(this.layout, saved);
      if (firstRun) this.seedDemo();
      this.renderFavbar(); this.setTool('cross');
      this.bindKeys();
      document.addEventListener('pointerdown', e => { if (!e.target.closest('.dd, #flyout, .tgrp, #ctx, #favbar, #propbar, #textEd')) this.closePopups(); });
      window.addEventListener('resize', () => { this.placeFavbar(); this.closePopups(); });
      setInterval(() => this.tick(), 450);
      this.log('Terhubung ke terminal MT5 (simulasi) — akun ' + this.acct.broker + ' ' + this.acct.login);
      this.refreshAll();
    },
    get acct() { return ACCOUNTS.find(a => a.id === this.acctId) || ACCOUNTS[0]; },
    get T() { return this.trade[this.acctId]; },
    readColors() {
      const cs = getComputedStyle(document.documentElement), v = n => cs.getPropertyValue(n).trim();
      this.colors = { chartBg: v('--chart-bg'), grid: v('--grid'), text: v('--text'), muted: v('--muted'), border: v('--border'), up: v('--up'), down: v('--down'), accent: v('--accent'), cross: v('--cross'), crossBg: this.theme === 'dark' ? '#4c525e' : '#131722' };
    },
    requestRender(c) {
      c._dirty = true;
      if (this._raf) return;
      this._raf = requestAnimationFrame(() => { this._raf = 0; for (const ch of this.charts) if (ch._dirty) { ch._dirty = false; ch.render(); } this.placePropbar(); });
    },
    renderAll() { for (const c of this.charts) this.requestRender(c); },
    saveSoon() {
      clearTimeout(this._sv);
      this._sv = setTimeout(() => {
        const clean = {}; for (const k in this.drawings) clean[k] = this.drawings[k];
        LS.set('drawings', clean); LS.set('trade', this.trade); LS.set('styles', this.styles); LS.set('favs', this.favs); LS.set('lastTool', this.lastTool);
        LS.set('charts', this.charts.map(c => ({ sym: c.sym, tf: c.tf, type: c.type, inds: c.inds.map(i => ({ type: i.type, p: i.p })) })));
        LS.set('layout', this.layout); LS.set('theme', this.theme); LS.set('acct', this.acctId); LS.set('magnet', this.magnet); LS.set('stay', this.stay); LS.set('sync', this.sync); LS.set('showFav', this.showFav); LS.set('confirm', this.confirm); LS.set('riskPct', this.riskPct);
      }, 400);
    },

    // ---------- charts & layout ----------
    setLayout(l, saved) {
      this.layout = l; const host = $('#charts'); host.className = l;
      const need = { l1: 1, l2: 2, l2v: 2, l3: 3, l4: 4 }[l];
      const defs = [{ sym: 'XAUUSD', tf: 'M15' }, { sym: 'EURUSD', tf: 'H1', inds: [{ type: 'vol' }, { type: 'bb' }, { type: 'macd' }] }, { sym: 'BTCUSD', tf: 'H4', inds: [{ type: 'vol' }, { type: 'ichimoku' }] }, { sym: 'XAUUSD', tf: 'D1', inds: [{ type: 'vol' }, { type: 'sma', p: { len: 50 } }, { type: 'sma', p: { len: 200 } }] }];
      while (this.charts.length > need) { const c = this.charts.pop(); c.el.remove(); }
      while (this.charts.length < need) { const k = this.charts.length, c = new Chart(this, host, (saved && saved[k]) || defs[k]); c.el.addEventListener('pointerdown', () => this.setActive(c), true); this.charts.push(c); }
      if (!this.charts.includes(this.active)) this.setActive(this.charts[0]); else this.setActive(this.active);
      $('#layoutMenu').querySelectorAll('.mi').forEach(b => b.classList.toggle('on', b.dataset.l === l));
      this.saveSoon();
    },
    setActive(c) {
      if (this.active === c && c.el.classList.contains('active')) return;
      this.active = c;
      this.charts.forEach(x => x.el.classList.toggle('active', x === c));
      this.syncTopbar(); this.buildOrderPanel(); this.renderWatch(); this.renderObjTree();
    },
    key(c) { return `${this.acctId}|${c.sym}|${this.sync ? '*' : c.tf}`; },
    drawingsFor(c) { const k = this.key(c); return this.drawings[k] || (this.drawings[k] = []); },
    chartOf(d) { return this.charts.find(c => this.drawingsFor(c).includes(d)); },

    // ---------- drawings ----------
    newDrawing(tool) {
      const spec = TOOLS[tool], g = toolGroup[tool];
      const base = { color: '#2962ff', width: ['fib', 'patterns'].includes(g) ? 1 : 2, dash: 0, ...(spec.style || {}), ...(this.styles[tool] || {}) };
      return { id: uid(), tool, ...base, text: '', emoji: this.emoji, pts: [] };
    },
    snapshot() { this.undoS.push(JSON.stringify(this.drawings)); if (this.undoS.length > 60) this.undoS.shift(); this.redoS = []; },
    commit() { this.saveSoon(); this.renderObjTree(); this.renderAll(); },
    addDrawing(d, c) { this.snapshot(); this.drawingsFor(c).push(d); this.commit(); },
    removeDrawing(d) {
      for (const k in this.drawings) { const a = this.drawings[k], i = a.indexOf(d); if (i >= 0) { this.snapshot(); a.splice(i, 1); } }
      if (this.sel === d) this.select(null);
      this.commit();
    },
    undo() { if (!this.undoS.length) return this.toast('Tidak ada yang bisa di-undo'); this.redoS.push(JSON.stringify(this.drawings)); this.drawings = JSON.parse(this.undoS.pop()); this.select(null); this.commit(); },
    redo() { if (!this.redoS.length) return; this.undoS.push(JSON.stringify(this.drawings)); this.drawings = JSON.parse(this.redoS.pop()); this.select(null); this.commit(); },
    select(d) { this.sel = d; this.buildPropbar(); this.renderObjTree(); this.renderAll(); },
    selChanged() { },
    clone(d) { const c = this.chartOf(d) || this.active, n = JSON.parse(JSON.stringify(d)); n.id = uid(); n.pts.forEach(p => { p.t += c.tfMs * 5; }); this.addDrawing(n, c); this.select(n); },

    // ---------- tools ----------
    setTool(id) {
      for (const c of this.charts) c.cancelCreate();
      this.tool = id; if (CURSORS.includes(id)) this.cursor = id;
      const g = toolGroup[id] || (CURSORS.includes(id) ? 'cursor' : null);
      if (g) { this.lastTool[g] = id; this.saveSoon(); }
      this.updateToolbar(); this.renderFavbar();
      if (!CURSORS.includes(id) && isMobile()) document.body.dataset.m = 'chart', this.syncMobile();
      this.renderAll();
    },
    toolName(id) { if (TOOLS[id]) return TOOLS[id].name; return { cross: 'Cross', dot: 'Dot', arrowc: 'Arrow', eraser: 'Eraser' }[id] || id; },

    buildToolbar() {
      const tb = $('#toolbar'); tb.innerHTML = '';
      for (const g of TOOL_GROUPS) {
        if (g.sep) { tb.insertAdjacentHTML('beforeend', '<div class="tsep"></div>'); continue; }
        const b = document.createElement('button'); b.className = 'tgrp'; b.dataset.g = g.id; b.title = g.title;
        const hasMenu = !!(g.sections || g.emoji);
        b.innerHTML = `<span class="gi">${svg(g.icon)}</span>${hasMenu ? '<span class="arr">›</span>' : ''}`;
        b.addEventListener('click', e => {
          const touch = isMobile();
          if (hasMenu && (e.target.closest('.arr') || touch && !g.toggle || ['remove', 'more', 'icons', 'hide'].includes(g.id) && !e.target.closest('.gi') )) return this.openFlyout(g, b);
          this.groupClick(g, b);
        });
        tb.appendChild(b);
      }
    },
    groupClick(g, b) {
      if (g.single) return this.setTool(this.tool === g.single ? this.cursor : g.single);
      if (g.id === 'magnet') { this.magnet = this.magnet ? 0 : this.magnetMode; this.toast(this.magnet ? (this.magnet === 2 ? 'Strong magnet aktif' : 'Weak magnet aktif') : 'Magnet nonaktif'); }
      else if (g.id === 'stay') { this.stay = !this.stay; this.toast(this.stay ? 'Tetap di mode gambar: aktif' : 'Tetap di mode gambar: nonaktif'); }
      else if (g.id === 'lock') { this.lockAll = !this.lockAll; this.toast(this.lockAll ? 'Semua gambar dikunci' : 'Kunci gambar dibuka'); }
      else if (g.id === 'hide') { this.hide.drawings = !this.hide.drawings; }
      else if (g.id === 'zoom') return this.setTool('zoomin');
      else if (g.id === 'cursor') return this.setTool(this.lastTool.cursor || 'cross');
      else if (g.sections || g.emoji) {
        const last = this.lastTool[g.id];
        if (last && last !== this.tool) return this.setTool(last);
        return this.openFlyout(g, b);
      }
      this.updateToolbar(); this.saveSoon(); this.renderAll();
    },
    updateToolbar() {
      document.querySelectorAll('.tgrp').forEach(b => {
        const g = TOOL_GROUPS.find(x => x.id === b.dataset.g);
        const isCur = toolGroup[this.tool] === g.id || (g.id === 'cursor' && CURSORS.includes(this.tool)) || g.single === this.tool;
        b.classList.toggle('on', isCur);
        const tog = g.id === 'magnet' ? this.magnet : g.id === 'stay' ? this.stay : g.id === 'lock' ? this.lockAll : g.id === 'hide' ? (this.hide.drawings || this.hide.indicators || this.hide.positions) : false;
        b.classList.toggle('toggled', !!tog);
        const gi = b.querySelector('.gi');
        const want = g.id === 'cursor' ? this.lastTool.cursor || 'cross' : g.id === 'hide' && tog ? 'eyeOff' : g.id === 'lock' && tog ? 'lockC' : (g.sections && !['zoom', 'magnet', 'hide', 'remove', 'more'].includes(g.id) && this.lastTool[g.id]) ? 'mini:' + this.lastTool[g.id] : g.icon;
        if (gi.dataset.ic !== want) {
          gi.dataset.ic = want;
          if (want.startsWith('mini:')) { gi.innerHTML = ''; gi.appendChild(miniIcon(want.slice(5), getComputedStyle(b).color)); }
          else gi.innerHTML = svg(want);
        }
        const name = g.id === 'cursor' ? this.toolName(this.lastTool.cursor || 'cross') : this.lastTool[g.id] ? this.toolName(this.lastTool[g.id]) : '';
        b.title = g.title + (name ? ` — ${name}` : '');
      });
    },
    openFlyout(g, b) {
      const f = $('#flyout');
      if (!f.hidden && f.dataset.g === g.id) return this.closePopups();
      f.dataset.g = g.id; let h = '';
      if (g.emoji) {
        h = `<div class="fh">IKON & STIKER</div><div class="emoji-grid">${g.emoji.map(e => `<button data-emo="${e}" title="Tempel ${e}">${e}</button>`).join('')}</div><div class="fh">SIMBOL</div><div class="emoji-grid">${['▲', '▼', '●', '■', '◆', '★', '✔', '✖', '⚑', '⬤', '♦', '⚠'].map(e => `<button data-emo="${e}">${e}</button>`).join('')}</div>`;
      } else {
        g.sections.forEach((s, si) => {
          if (si) h += '<div class="fsep"></div>';
          h += `<div class="fh">${s.title}</div>`;
          for (const it of s.items) {
            const [id, nm] = Array.isArray(it) ? it : [it, TOOLS[it].name];
            const act = id.startsWith('@'), spec = TOOLS[id];
            const on = act ? this.actionState(id.slice(1)) : this.tool === id;
            const ico = CURSORS.includes(id) ? svg(id) : act ? `<span class="chk">${on ? '✓' : ''}</span>` : `<i data-mini="${id}"></i>`;
            const star = !act && !CURSORS.includes(id) ? `<span class="star ${this.favs.includes(id) ? 'fav' : ''}" data-star="${id}" title="Favorit">${svg('star', 18)}</span>` : '';
            h += `<button class="fi ${on && !act ? 'on' : ''}" data-it="${id}"><span class="ico">${ico}</span><span class="nm">${esc(nm)}</span><span class="k">${spec && spec.key || ''}</span>${star}</button>`;
          }
        });
      }
      f.innerHTML = h; f.hidden = false;
      f.querySelectorAll('[data-mini]').forEach(i => i.replaceWith(miniIcon(i.dataset.mini)));
      const r = b.getBoundingClientRect();
      f.style.left = r.right + 6 + 'px';
      f.style.top = Math.max(50, Math.min(r.top, window.innerHeight - f.offsetHeight - 10)) + 'px';
      f.onclick = e => {
        const st = e.target.closest('[data-star]');
        if (st) { e.stopPropagation(); this.toggleFav(st.dataset.star); st.classList.toggle('fav', this.favs.includes(st.dataset.star)); return; }
        const emo = e.target.closest('[data-emo]');
        if (emo) { this.emoji = emo.dataset.emo; this.lastTool.icons = 'icon'; this.closePopups(); return this.setTool('icon'); }
        const it = e.target.closest('[data-it]'); if (!it) return;
        const id = it.dataset.it; this.closePopups();
        if (id.startsWith('@')) return this.action(id.slice(1));
        this.lastTool[g.id] = id; this.setTool(id);
      };
    },
    closePopups() {
      $('#flyout').hidden = true; $('#ctx').hidden = true;
      document.querySelectorAll('.dd.open').forEach(d => d.classList.remove('open'));
    },
    toggleFav(id) { this.favs = this.favs.includes(id) ? this.favs.filter(x => x !== id) : [...this.favs, id]; this.renderFavbar(); this.saveSoon(); },
    actionState(a) {
      return { magnet1: this.magnet === 1, magnet2: this.magnet === 2, hideDrawings: this.hide.drawings, hideIndicators: this.hide.indicators, hidePositions: this.hide.positions, hideAll: this.hide.drawings && this.hide.indicators && this.hide.positions, sync: this.sync, favbar: this.showFav }[a] || false;
    },
    action(a) {
      const c = this.active;
      switch (a) {
        case 'zoomout': case 'reset': c.action(a); break;
        case 'magnet1': case 'magnet2': { const n = +a.slice(-1); this.magnet = this.magnet === n ? 0 : n; this.magnetMode = n; break; }
        case 'hideDrawings': this.hide.drawings = !this.hide.drawings; break;
        case 'hideIndicators': this.hide.indicators = !this.hide.indicators; break;
        case 'hidePositions': this.hide.positions = !this.hide.positions; break;
        case 'hideAll': { const all = this.actionState('hideAll'); this.hide.drawings = this.hide.indicators = this.hide.positions = !all; break; }
        case 'removeDrawings': return this.confirmBox('Hapus semua gambar?', `Semua gambar di ${c.sym} · ${TF[c.tf].l} akan dihapus. Bisa dibatalkan dengan Ctrl+Z.`, () => { this.snapshot(); this.drawings[this.key(c)] = []; this.select(null); this.commit(); });
        case 'removeIndicators': c.inds = []; this.saveSoon(); break;
        case 'removeAll': return this.confirmBox('Hapus gambar & indikator?', 'Semua gambar dan indikator di chart aktif akan dihapus.', () => { this.snapshot(); this.drawings[this.key(c)] = []; c.inds = []; this.select(null); this.commit(); });
        case 'sync': this.sync = !this.sync; this.select(null); this.toast(this.sync ? 'Gambar disinkronkan ke semua timeframe (satu set gambar per simbol)' : 'Gambar kembali terpisah per timeframe'); this.renderObjTree(); break;
        case 'favbar': this.showFav = !this.showFav; this.renderFavbar(); break;
        case 'objtree': this.sideTab('obj'); if (isMobile()) { document.body.dataset.m = 'watch'; this.syncMobile(); } break;
        case 'shortcuts': return this.showShortcuts();
      }
      this.updateToolbar(); this.saveSoon(); this.renderAll();
    },

    // favorites bar
    renderFavbar() {
      const fb = $('#favbar');
      fb.hidden = !this.showFav || !this.favs.length;
      fb.innerHTML = `<span class="grip" title="Geser">⋮⋮</span>` + this.favs.map(id => `<button data-f="${id}" class="${this.tool === id ? 'on' : ''}" title="${esc(this.toolName(id))}"></button>`).join('');
      fb.querySelectorAll('[data-f]').forEach(b => b.appendChild(miniIcon(b.dataset.f, '#d1d4dc')));
      fb.onclick = e => { const b = e.target.closest('[data-f]'); if (b) this.setTool(this.tool === b.dataset.f ? this.cursor : b.dataset.f); };
      const grip = fb.querySelector('.grip');
      grip.onpointerdown = e => {
        e.preventDefault(); const r = fb.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top;
        const mv = ev => { fb.style.left = ev.clientX - ox + 'px'; fb.style.top = ev.clientY - oy + 'px'; };
        const up = () => { document.removeEventListener('pointermove', mv); document.removeEventListener('pointerup', up); LS.set('favPos', { x: parseInt(fb.style.left), y: parseInt(fb.style.top) }); };
        document.addEventListener('pointermove', mv); document.addEventListener('pointerup', up);
      };
      this.placeFavbar();
    },
    placeFavbar() {
      const fb = $('#favbar'), p = LS.get('favPos', null), r = $('#charts').getBoundingClientRect();
      const x = p ? Math.min(p.x, window.innerWidth - 60) : r.left + 12, y = p ? Math.min(p.y, window.innerHeight - 50) : r.bottom - 84;
      fb.style.left = Math.max(0, x) + 'px'; fb.style.top = Math.max(50, y) + 'px';
    },

    // property bar of selected drawing
    buildPropbar() {
      const pb = $('#propbar'), d = this.sel;
      if (!d) { pb.hidden = true; return; }
      const spec = TOOLS[d.tool], isPos = d.tool === 'long' || d.tool === 'short';
      pb.innerHTML = `<span class="nm">${esc(spec.name)}</span><span class="vs"></span>
        ${COLORS.slice(0, 7).map(c => `<button class="pb" data-c="${c}" title="Warna"><span class="sw ${d.color === c ? 'on' : ''}" style="background:${c}"></span></button>`).join('')}
        <span class="vs"></span>
        <button class="pb" data-w title="Ketebalan garis">${d.width}px</button>
        <button class="pb" data-dash title="Gaya garis">${['━', '╍', '┉'][d.dash || 0]}</button>
        ${spec.text ? '<button class="pb" data-txt title="Ubah teks">✎ Teks</button>' : ''}
        ${isPos ? '<button class="pb send" data-send title="Isi panel order dari alat posisi ini">⇅ Kirim ke order</button>' : ''}
        <span class="vs"></span>
        <button class="pb" data-set title="Pengaturan (klik dua kali pada gambar)">⚙</button>
        <button class="pb" data-tpl title="Simpan gaya ini sebagai bawaan alat">☆ Template</button>
        <button class="pb" data-lock title="Kunci">${d.locked ? '🔒' : '🔓'}</button>
        <button class="pb" data-clone title="Duplikat">⧉</button>
        <button class="pb" data-del title="Hapus (Delete)">🗑</button>`;
      pb.hidden = false;
      pb.onclick = e => {
        const b = e.target.closest('.pb'); if (!b) return;
        this.snapshot();
        if (b.dataset.c) d.color = b.dataset.c;
        if ('w' in b.dataset) d.width = d.width % 4 + 1;
        if ('dash' in b.dataset) d.dash = ((d.dash || 0) + 1) % 3;
        if ('txt' in b.dataset) this.editText(d, this.chartOf(d));
        if ('send' in b.dataset) this.sendPositionTool(d);
        if ('set' in b.dataset) this.drawingSettings(d);
        if ('tpl' in b.dataset) { this.styles[d.tool] = { color: d.color, width: d.width, dash: d.dash }; this.toast('Gaya disimpan sebagai template ' + spec.name); }
        if ('lock' in b.dataset) d.locked = !d.locked;
        if ('clone' in b.dataset) return this.clone(d);
        if ('del' in b.dataset) return this.removeDrawing(d);
        this.buildPropbar(); this.commit();
      };
      this.placePropbar();
    },
    placePropbar() {
      const pb = $('#propbar'); if (pb.hidden || !this.sel) return;
      const c = this.chartOf(this.sel); if (!c) { pb.hidden = true; return; }
      const r = c.el.getBoundingClientRect();
      pb.style.left = Math.max(8, r.left + (r.width - 70 - pb.offsetWidth) / 2) + 'px';
      pb.style.top = r.top + 40 + 'px';
    },
    editText(d, c) {
      if (!c) return; const ta = $('#textEd'), P = c.screenPts(d)[d.tool === 'callout' || d.tool === 'pricenote' ? 1 : 0], r = c.el.getBoundingClientRect();
      ta.hidden = false; ta.value = d.text || ''; ta.placeholder = d.tool === 'table' ? 'Format tabel: kolom|kolom;baris2|..;baris3|..' : 'Ketik teks… (Enter = simpan, Shift+Enter = baris baru)';
      ta.style.left = Math.min(window.innerWidth - 240, r.left + P.x + 10) + 'px'; ta.style.top = Math.min(window.innerHeight - 90, r.top + P.y + 10) + 'px';
      setTimeout(() => ta.focus(), 0);
      const done = ok => { ta.hidden = true; ta.onkeydown = ta.onblur = null; if (ok) { this.snapshot(); d.text = ta.value; this.commit(); } };
      ta.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); done(true); } if (e.key === 'Escape') done(false); };
      ta.onblur = () => done(true);
    },
    drawingSettings(d) {
      const spec = TOOLS[d.tool], c = this.chartOf(d) || this.active;
      const body = `
        <div class="form-row"><label>Warna</label><input type="color" id="dsColor" value="${d.color.length === 7 ? d.color : '#2962ff'}"></div>
        <div class="form-row"><label>Ketebalan</label><select id="dsWidth">${[1, 2, 3, 4].map(w => `<option ${d.width === w ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
        <div class="form-row"><label>Gaya garis</label><select id="dsDash">${['Solid', 'Putus-putus', 'Titik-titik'].map((n, i) => `<option value="${i}" ${(d.dash || 0) === i ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        ${spec.text ? `<div class="form-row"><label>Teks</label><input id="dsText" value="${esc(d.text || '')}"></div>` : ''}
        <div class="lst-cat">KOORDINAT</div>
        ${d.pts.map((p, i) => `<div class="form-row"><label>Titik ${i + 1} · harga</label><input type="number" step="any" data-pt="${i}" value="${c.fmt(p.p)}"></div>`).join('')}
        <label class="op-check"><input type="checkbox" id="dsLock" ${d.locked ? 'checked' : ''}> Kunci gambar ini</label>
        <label class="op-check"><input type="checkbox" id="dsHide" ${d.hidden ? 'checked' : ''}> Sembunyikan</label>`;
      this.modal(`Pengaturan · ${spec.name}`, body, [{ label: 'Batal' }, {
        label: 'OK', cls: 'pri', fn: m => {
          this.snapshot();
          d.color = m.querySelector('#dsColor').value; d.width = +m.querySelector('#dsWidth').value; d.dash = +m.querySelector('#dsDash').value;
          if (spec.text) d.text = m.querySelector('#dsText').value;
          m.querySelectorAll('[data-pt]').forEach(i => { const v = parseFloat(i.value); if (isFinite(v)) d.pts[+i.dataset.pt].p = v; });
          if (spec.onEdit) spec.onEdit(d);
          d.locked = m.querySelector('#dsLock').checked; d.hidden = m.querySelector('#dsHide').checked;
          this.buildPropbar(); this.commit();
        }
      }]);
    },
    sendPositionTool(d) {
      const c = this.chartOf(d); if (!c) return;
      if (c !== this.active) this.setActive(c);
      const [e, t, s] = d.pts, r = this.riskCalc(c.sym, e.p, s.p), long = d.tool === 'long';
      const cur = long ? Market.ask(c.sym) : Market.bid(c.sym);
      const type = Math.abs(cur - e.p) / e.p < 0.0003 ? 'market' : (long ? (e.p < cur ? 'limit' : 'stop') : (e.p > cur ? 'limit' : 'stop'));
      this.setOrderType(type);
      $('#opLot').value = r.lot.toFixed(2); $('#opPrice').value = c.fmt(e.p);
      $('#opSlOn').checked = $('#opTpOn').checked = true; $('#opSl').value = c.fmt(s.p); $('#opTp').value = c.fmt(t.p);
      this.updateOrderInfo();
      this.toast(`Panel order terisi: ${long ? 'BUY' : 'SELL'} ${type.toUpperCase()} ${r.lot.toFixed(2)} lot (risiko ${this.riskPct}%). Tekan ${long ? 'BUY' : 'SELL'} untuk mengirim.`, 'ok');
      if (isMobile()) { document.body.dataset.m = 'order'; this.syncMobile(); }
      const btn = long ? $('#opBuy') : $('#opSell'); btn.animate([{ boxShadow: '0 0 0 0 rgba(41,98,255,.8)' }, { boxShadow: '0 0 0 8px rgba(41,98,255,0)' }], { duration: 700, iterations: 2 });
    },

    // ---------- topbar ----------
    buildTopbar() {
      const tfs = $('#tfs'); tfs.innerHTML = Object.keys(TF).map(k => `<button class="tb" data-tf="${k}" title="${k}">${TF[k].l}</button>`).join('');
      tfs.onclick = e => { const b = e.target.closest('[data-tf]'); if (b) { this.active.setTf(b.dataset.tf); this.syncTopbar(); this.select(null); this.renderObjTree(); this.saveSoon(); } };
      $('#symBtn').onclick = () => this.openSymbolSearch();
      const types = [['candle', 'Candles', '▮'], ['hollow', 'Hollow candles', '▯'], ['bars', 'Bars (OHLC)', '┤'], ['ha', 'Heikin Ashi', '▮'], ['line', 'Line', '⟋'], ['area', 'Area', '◢'], ['baseline', 'Baseline', '⫘']];
      this.ctypes = types;
      $('#ctypeMenu').innerHTML = `<div class="mh">Tipe chart</div>` + types.map(([k, n, i]) => `<button class="mi" data-ct="${k}"><span style="width:16px;text-align:center">${i}</span>${n}</button>`).join('');
      $('#ctypeMenu').onclick = e => { const b = e.target.closest('[data-ct]'); if (b) { this.active.type = b.dataset.ct; this.active.dirty(); this.syncTopbar(); this.closePopups(); this.saveSoon(); } };
      $('#layoutMenu').innerHTML = `<div class="mh">Layout chart</div>` + [['l1', '1 chart', '▣'], ['l2', '2 chart berdampingan', '◫'], ['l2v', '2 chart bertumpuk', '⊟'], ['l3', '3 chart', '▤'], ['l4', '4 chart (2×2)', '⊞']].map(([k, n, i]) => `<button class="mi" data-l="${k}"><span style="width:16px">${i}</span>${n}</button>`).join('') + `<div class="msep"></div><div class="mh">Tiap chart punya simbol, timeframe, indikator & gambar sendiri</div>`;
      $('#layoutMenu').onclick = e => { const b = e.target.closest('[data-l]'); if (b) { this.setLayout(b.dataset.l); this.closePopups(); } };
      document.querySelectorAll('.dd > button').forEach(b => b.addEventListener('click', e => { const dd = b.parentElement, was = dd.classList.contains('open'); this.closePopups(); if (!was) { dd.classList.add('open'); if (b.id === 'acctBtn') this.buildAcctMenu(); } }));
      $('#indBtn').onclick = () => this.openIndicators();
      $('#alertBtn').onclick = () => this.openAlert();
      $('#replayBtn').onclick = () => this.toggleReplay();
      $('#planBtn').onclick = () => this.openPlan();
      $('#undoBtn').onclick = () => this.undo(); $('#redoBtn').onclick = () => this.redo();
      $('#themeBtn').onclick = () => { this.theme = this.theme === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = this.theme; this.readColors(); this.updateToolbar(); this.renderFavbar(); for (const c of this.charts) c.lgKey = ''; this.renderAll(); this.saveSoon(); };
    },
    syncTopbar() {
      const c = this.active; if (!c) return;
      $('#symName').textContent = c.sym;
      document.querySelectorAll('[data-tf]').forEach(b => b.classList.toggle('on', b.dataset.tf === c.tf));
      const t = this.ctypes.find(x => x[0] === c.type); $('#ctypeBtn').innerHTML = `<span style="font-size:15px">${t[2]}</span><span class="lbl">${t[1]}</span>`;
      document.querySelectorAll('[data-ct]').forEach(b => b.classList.toggle('on', b.dataset.ct === c.type));
      const a = this.acct; $('#acctBadge').textContent = a.type.toUpperCase(); $('#acctBadge').className = 'badge ' + a.type; $('#acctName').textContent = `${a.broker} · ${a.login}`;
      $('#realBanner').hidden = a.type !== 'real';
    },
    buildAcctMenu() {
      $('#acctMenu').innerHTML = `<div class="mh">Akun MT5 (1 terminal per akun)</div>` + ACCOUNTS.map(a => `<button class="mi ${a.id === this.acctId ? 'on' : ''}" data-ac="${a.id}"><span class="badge ${a.type}">${a.type.toUpperCase()}</span><span><b>${a.broker} · ${a.login}</b><br><small class="muted">${a.server} · 1:${a.lev} · ${money(this.trade[a.id].balance)}</small></span></button>`).join('') +
        `<div class="msep"></div><button class="mi" data-ac="+">＋ Tambah akun / terminal MT5…</button><button class="mi" data-ac="info">ⓘ Info akun aktif</button>`;
      $('#acctMenu').onclick = e => {
        const b = e.target.closest('[data-ac]'); if (!b) return; this.closePopups();
        const id = b.dataset.ac;
        if (id === '+') return this.modal('Tambah akun MT5', `<p>Di aplikasi nyata, setiap akun memakai <b>satu instalasi terminal MT5</b> yang sudah login di Windows/VPS. Backend tersambung lewat paket resmi <code>MetaTrader5</code>.</p>
          <div class="form-row"><label>Nama tampilan</label><input placeholder="mis. Exness Demo 2"></div>
          <div class="form-row"><label>Folder terminal</label><input placeholder="C:\\Program Files\\MetaTrader 5 EXNESS 2\\terminal64.exe"></div>
          <p class="muted">Password <b>tidak</b> disimpan oleh aplikasi — login dilakukan langsung di terminal MT5. (Mockup: tombol di bawah tidak menyimpan apa pun.)</p>`, [{ label: 'Tutup' }]);
        if (id === 'info') return this.accountInfo();
        if (id === this.acctId) return;
        const go = () => { this.acctId = id; this.select(null); this.syncTopbar(); this.refreshAll(); this.log('Beralih ke akun ' + this.acct.broker + ' ' + this.acct.login + ' (' + this.acct.type.toUpperCase() + ')'); this.saveSoon(); };
        if (ACCOUNTS.find(a => a.id === id).type === 'real') this.confirmBox('Beralih ke akun REAL?', 'Order di akun REAL memakai uang sungguhan. Aplikasi akan menampilkan penanda merah dan selalu meminta konfirmasi. (Di mockup ini tetap simulasi.)', go, 'Ya, pakai akun REAL', 'dng');
        else go();
      };
    },
    accountInfo() {
      const a = this.acct, s = this.accountStats();
      this.modal(`Akun ${a.broker} · ${a.login}`, `<div class="kv">
        <div><span>Tipe</span><b>${a.type.toUpperCase()}</b></div><div><span>Server</span><b>${a.server}</b></div>
        <div><span>Leverage</span><b>1:${a.lev}</b></div><div><span>Mata uang</span><b>USD</b></div>
        <div><span>Balance</span><b>${money(s.balance)}</b></div><div><span>Equity</span><b>${money(s.equity)}</b></div>
        <div><span>Margin</span><b>${money(s.margin)}</b></div><div><span>Free margin</span><b>${money(s.free)}</b></div>
        <div><span>Margin level</span><b>${s.margin ? (s.equity / s.margin * 100).toFixed(0) + '%' : '—'}</b></div><div><span>Posisi terbuka</span><b>${this.T.positions.length}</b></div></div>`, [{ label: 'Tutup' }]);
    },

    // ---------- modal ----------
    modal(title, body, btns = [{ label: 'Tutup' }], onOpen) {
      const w = $('#modalWrap'), m = $('#modal');
      m.innerHTML = `<div class="mhd"><span>${title}</span><span class="grow"></span><button data-x>✕</button></div><div class="mbd">${body}</div>${btns.length ? `<div class="mft">${btns.map((b, i) => `<button class="btn ${b.cls || ''}" data-b="${i}">${b.label}</button>`).join('')}</div>` : ''}`;
      w.hidden = false;
      const close = () => { w.hidden = true; m.innerHTML = ''; document.removeEventListener('keydown', kd, true); };
      const kd = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && btns.length > 1) { const last = btns[btns.length - 1]; if (last.fn) { e.preventDefault(); e.stopPropagation(); if (last.fn(m) !== false) close(); } } };
      document.addEventListener('keydown', kd, true);
      m.querySelector('[data-x]').onclick = close;
      w.onclick = e => { if (e.target === w) close(); };
      m.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { const bt = btns[+b.dataset.b]; if (bt.fn && bt.fn(m) === false) return; close(); });
      if (onOpen) onOpen(m, close);
      return m;
    },
    confirmBox(t, msg, fn, okLabel = 'Ya', cls = 'pri') { this.modal(t, `<p>${msg}</p>`, [{ label: 'Batal' }, { label: okLabel, cls, fn }]); },
    toast(msg, kind = '') {
      const el = document.createElement('div'); el.className = 'toast ' + kind; el.innerHTML = msg;
      $('#toasts').appendChild(el); setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = 0; setTimeout(() => el.remove(), 300); }, 3200);
      while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
    },
    log(msg) { this.T.journal.unshift({ t: Date.now(), msg }); if (this.T.journal.length > 200) this.T.journal.pop(); if (this.btab === 'jour') this.renderBottom(); },

    openSymbolSearch(q0 = '') {
      const rows = q => { const Q = q.toUpperCase(); let h = '', cat = ''; for (const [s, S] of Object.entries(SYMBOLS)) { if (Q && !s.includes(Q) && !S.desc.toUpperCase().includes(Q)) continue; if (S.cat !== cat) { cat = S.cat; h += `<div class="lst-cat">${cat.toUpperCase()}</div>`; } h += `<div class="lst-row" data-s="${s}"><b style="width:80px">${s}</b><span class="muted">${S.desc}</span><span class="tagc">${S.cat}</span></div>`; } return h || '<div class="empty">Tidak ditemukan</div>'; };
      this.modal('Cari simbol', `<input class="search" id="symQ" placeholder="Ketik simbol, mis. XAU, EUR, BTC…" value="${esc(q0)}" autocomplete="off"><div id="symList">${rows(q0)}</div>`, [], (m, close) => {
        const q = m.querySelector('#symQ'); setTimeout(() => { q.focus(); q.setSelectionRange(q.value.length, q.value.length); }, 0);
        q.oninput = () => m.querySelector('#symList').innerHTML = rows(q.value);
        q.onkeydown = e => { if (e.key === 'Enter') { const f = m.querySelector('[data-s]'); if (f) { this.setSymbol(f.dataset.s); close(); } } };
        m.querySelector('#symList').onclick = e => { const r = e.target.closest('[data-s]'); if (r) { this.setSymbol(r.dataset.s); close(); } };
      });
    },
    setSymbol(s) { if (this.active.replay) this.replayFlat(this.active); this.active.setSymbol(s); this.select(null); this.syncTopbar(); this.buildOrderPanel(); this.renderWatch(); this.renderObjTree(); this.saveSoon(); },
    openIndicators() {
      const c = this.active;
      const rows = q => { const Q = q.toLowerCase(); let h = '', cats = {}; for (const [k, d] of Object.entries(IND)) { if (Q && !d.name.toLowerCase().includes(Q)) continue; (cats[d.cat] = cats[d.cat] || []).push([k, d]); } for (const cat in cats) { h += `<div class="lst-cat">${cat.toUpperCase()}</div>`; for (const [k, d] of cats[cat]) { const n = c.inds.filter(i => i.type === k).length; h += `<div class="lst-row" data-i="${k}"><span>${d.name}</span>${n ? `<span class="tagc" style="color:var(--accent)">aktif ×${n}</span>` : `<span class="tagc">${d.pane ? 'panel bawah' : 'di chart'}</span>`}</div>`; } } return h || '<div class="empty">Tidak ditemukan</div>'; };
      this.modal('Indikator', `<input class="search" id="indQ" placeholder="Cari indikator…" autocomplete="off"><div id="indList">${rows('')}</div><p class="muted" style="font-size:12px">Klik untuk menambah ke chart aktif (${c.sym} · ${TF[c.tf].l}). Indikator yang sama bisa ditambah lebih dari sekali dengan parameter berbeda. Di aplikasi nyata: indikator bawaan KLineChart + indikator kustom.</p>`, [{ label: 'Selesai' }], m => {
        const q = m.querySelector('#indQ'); setTimeout(() => q.focus(), 0);
        q.oninput = () => m.querySelector('#indList').innerHTML = rows(q.value);
        m.querySelector('#indList').onclick = e => { const r = e.target.closest('[data-i]'); if (!r) return; c.inds.push({ id: uid(), type: r.dataset.i, p: { ...IND[r.dataset.i].p }, hidden: false }); c.dirty(); this.renderObjTree(); this.saveSoon(); m.querySelector('#indList').innerHTML = rows(q.value); this.toast(IND[r.dataset.i].name + ' ditambahkan', 'ok'); };
      });
    },
    indicatorSettings(c, ind) {
      const def = IND[ind.type], cols = ind.colors || def.col;
      const body = Object.entries(ind.p).map(([k, v]) => `<div class="form-row"><label>${({ len: 'Periode', mult: 'Deviasi (×σ)', fast: 'Fast', slow: 'Slow', signal: 'Signal', k: '%K', d: '%D', step: 'Step', max: 'Maks', ma: 'MA volume', conv: 'Conversion', base: 'Base', span: 'Span B' })[k] || k}</label><input type="number" step="any" data-p="${k}" value="${v}"></div>`).join('') +
        cols.map((col, i) => `<div class="form-row"><label>Warna garis ${i + 1}</label><input type="color" data-c="${i}" value="${col}"></div>`).join('');
      this.modal(def.name, body || '<p class="muted">Tidak ada parameter.</p>', [{ label: 'Batal' }, {
        label: 'OK', cls: 'pri', fn: m => {
          m.querySelectorAll('[data-p]').forEach(i => { const v = parseFloat(i.value); if (isFinite(v) && v > 0) ind.p[i.dataset.p] = v; });
          ind.colors = [...m.querySelectorAll('[data-c]')].map(i => i.value);
          c.lgKey = ''; c.dirty(); this.saveSoon();
        }
      }]);
    },
    openAlert(price) {
      const c = this.active, p = price ?? Market.bid(c.sym);
      this.modal(`Buat alert · ${c.sym}`, `
        <div class="form-row"><label>Kondisi</label><select id="alC"><option value="cross">Harga memotong (crossing)</option><option value="up">Harga naik di atas</option><option value="down">Harga turun di bawah</option></select></div>
        <div class="form-row"><label>Harga</label><input id="alP" type="number" step="any" value="${c.fmt(p)}"></div>
        <div class="form-row"><label>Pesan</label><input id="alM" value="${c.sym} menyentuh level"></div>
        <div class="form-row"><label>Notifikasi</label><span class="muted">Popup di aplikasi · (nanti) push ke HP / Telegram</span></div>
        <p class="muted" style="font-size:12px">Garis alert muncul di chart (oranye) dan bisa digeser untuk mengubah harganya.</p>`,
        [{ label: 'Batal' }, { label: 'Buat alert', cls: 'pri', fn: m => { const v = parseFloat(m.querySelector('#alP').value); if (!isFinite(v)) return false; this.addAlert(c.sym, v, m.querySelector('#alC').value, m.querySelector('#alM').value); } }]);
    },
    addAlert(sym, price, cond = 'cross', msg = '') {
      this.T.alerts.push({ id: uid(), sym, price, cond, msg: msg || sym + ' menyentuh level', created: Date.now(), status: 'aktif', last: Market.bid(sym) });
      this.toast(`⏰ Alert dibuat: ${sym} @ ${(+price).toFixed(SYMBOLS[sym].digits)}`, 'ok'); this.log(`Alert dibuat ${sym} ${cond} ${(+price).toFixed(SYMBOLS[sym].digits)}`);
      this.renderBottom(); this.renderAll(); this.saveSoon();
    },
    showShortcuts() {
      const rows = [['Alt + T', 'Trend line'], ['Alt + H', 'Horizontal line'], ['Alt + J', 'Horizontal ray'], ['Alt + V', 'Vertical line'], ['Alt + C', 'Cross line'], ['Alt + F', 'Fib retracement'], ['Alt + Shift + R', 'Rectangle'], ['Alt + X', 'Text'], ['Alt + A', 'Buat alert'], ['Shift + klik/seret', 'Ukur cepat (ruler)'], ['Esc', 'Batal / kembali ke kursor'], ['Delete', 'Hapus gambar terpilih'], ['Ctrl + Z / Ctrl + Y', 'Undo / redo'], ['Enter / klik ganda', 'Selesaikan path / polyline / ghost feed'], ['/', 'Buka indikator'], ['Ketik huruf', 'Cari simbol'], ['Scroll / pinch', 'Zoom chart'], ['Seret skala harga', 'Ubah skala vertikal (klik ganda = otomatis)'], ['Klik kanan', 'Menu: order cepat, alert, pengaturan'], ['Spasi', 'Replay: play / pause'], ['Shift + → / ←', 'Replay: maju / mundur 1 bar']];
      this.modal('Shortcut keyboard', `<div class="kv" style="grid-template-columns:1fr">${rows.map(([k, v]) => `<div><span>${v}</span><span class="kbd">${k}</span></div>`).join('')}</div>`);
    },
    contextMenu(c, x, y, price, d) {
      const S = SYMBOLS[c.sym], lot = parseFloat($('#opLot').value) || 0.1, f = p => (+p).toFixed(S.digits), ask = Market.ask(c.sym), bid = Market.bid(c.sym);
      const bType = price < ask ? 'limit' : 'stop', sType = price > bid ? 'limit' : 'stop';
      const items = [
        ['buy', `Buy ${bType} ${lot.toFixed(2)} @ ${f(price)}`, () => this.placeOrder({ sym: c.sym, side: 'buy', type: bType, lot, price })],
        ['sell', `Sell ${sType} ${lot.toFixed(2)} @ ${f(price)}`, () => this.placeOrder({ sym: c.sym, side: 'sell', type: sType, lot, price })],
        ['alert', `⏰ Tambah alert @ ${f(price)}`, () => this.addAlert(c.sym, price)],
        ['hl', `Garis horizontal @ ${f(price)}`, () => { const dd = this.newDrawing('hline'); dd.pts = [{ t: c.time(c.data.length - 1), p: price }]; this.addDrawing(dd, c); }],
        '-',
      ];
      if (d) items.push(['', `⚙ Pengaturan ${TOOLS[d.tool].name}`, () => this.drawingSettings(d)], ['', d.locked ? '🔓 Buka kunci' : '🔒 Kunci', () => { d.locked = !d.locked; this.commit(); }], ['', '⧉ Duplikat', () => this.clone(d)], ['', '🗑 Hapus gambar', () => this.removeDrawing(d)], '-');
      items.push(['', '⟲ Reset tampilan chart', () => c.action('reset')], ['', '🗑 Hapus semua gambar', () => this.action('removeDrawings')], ['', '⌨ Shortcut keyboard', () => this.showShortcuts()]);
      const el = $('#ctx');
      el.innerHTML = items.map((it, i) => it === '-' ? '<div class="msep"></div>' : `<button class="mi" data-i="${i}" style="${it[0] === 'buy' ? 'color:var(--accent)' : it[0] === 'sell' ? 'color:var(--down)' : ''}">${it[1]}</button>`).join('');
      el.hidden = false;
      el.style.left = Math.min(x, window.innerWidth - el.offsetWidth - 8) + 'px'; el.style.top = Math.min(y, window.innerHeight - el.offsetHeight - 8) + 'px';
      el.onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; el.hidden = true; items[+b.dataset.i][2](); };
    },

    // ---------- side panel ----------
    buildSide() {
      document.querySelectorAll('.stabs button').forEach(b => b.onclick = () => this.sideTab(b.dataset.s));
      $('#watch').innerHTML = `<div class="wl-head"><span>Simbol</span><span>Harga</span><span>Chg%</span></div>` + Object.entries(SYMBOLS).map(([s, S]) => `<div class="wl-row" data-s="${s}"><span class="s"><b>${s}</b><small>${S.desc}</small></span><span class="p" data-p></span><span data-c></span></div>`).join('');
      $('#watch').onclick = e => { const r = e.target.closest('[data-s]'); if (r) { this.setSymbol(r.dataset.s); if (isMobile()) { document.body.dataset.m = 'chart'; this.syncMobile(); } } };
      $('#objtree').onclick = e => {
        const r = e.target.closest('[data-o]'); if (!r) return; const c = this.active;
        const d = this.drawingsFor(c).find(x => x.id === r.dataset.o), ind = c.inds.find(x => x.id === r.dataset.o), a = e.target.closest('[data-a]')?.dataset.a;
        if (d) { if (a === 'eye') { d.hidden = !d.hidden; this.commit(); } else if (a === 'lock') { d.locked = !d.locked; this.commit(); this.buildPropbar(); } else if (a === 'del') this.removeDrawing(d); else this.select(d); }
        if (ind) { if (a === 'eye') ind.hidden = !ind.hidden; else if (a === 'del') c.inds = c.inds.filter(x => x !== ind); else if (a === 'set') return this.indicatorSettings(c, ind); c.dirty(); this.renderObjTree(); this.saveSoon(); }
      };
      this.renderWatch();
    },
    sideTab(t) { document.querySelectorAll('.stabs button').forEach(b => b.classList.toggle('on', b.dataset.s === t)); $('#watch').hidden = t !== 'watch'; $('#objtree').hidden = t !== 'obj'; this.renderObjTree(); },
    renderWatch() {
      const cur = this.active && this.active.sym;
      document.querySelectorAll('.wl-row').forEach(r => {
        const s = r.dataset.s, S = SYMBOLS[s], p = Market.bid(s), ch = (p - Market.open[s]) / Market.open[s] * 100, pe = r.querySelector('[data-p]'), old = parseFloat(pe.dataset.v);
        r.classList.toggle('on', s === cur);
        pe.textContent = p.toFixed(S.digits); pe.dataset.v = p;
        if (isFinite(old) && old !== p) { pe.classList.remove('flash-up', 'flash-down'); void pe.offsetWidth; pe.classList.add(p > old ? 'flash-up' : 'flash-down'); clearTimeout(pe._t); pe._t = setTimeout(() => pe.classList.remove('flash-up', 'flash-down'), 500); }
        const ce = r.querySelector('[data-c]'); ce.textContent = (ch >= 0 ? '+' : '') + ch.toFixed(2) + '%'; ce.className = ch >= 0 ? 'up' : 'down';
      });
    },
    renderObjTree() {
      const el = $('#objtree'); if (el.hidden || !this.active) return;
      const c = this.active, list = this.drawingsFor(c);
      el.innerHTML = `<div class="lst-cat">GAMBAR · ${c.sym} · ${this.sync ? 'semua TF (sinkron)' : TF[c.tf].l}</div>` + (list.length ? [...list].reverse().map(d => `<div class="obj-row ${this.sel === d ? 'on' : ''}" data-o="${d.id}"><i data-mini="${d.tool}"></i><span class="nm">${esc(TOOLS[d.tool].name)}${d.text ? ' — ' + esc(d.text.slice(0, 18)) : ''}</span><button data-a="eye" title="Sembunyikan">${d.hidden ? '◌' : '👁'}</button><button data-a="lock" title="Kunci">${d.locked ? '🔒' : '🔓'}</button><button data-a="del" title="Hapus">✕</button></div>`).join('') : '<div class="obj-empty">Belum ada gambar. Pilih alat di toolbar kiri.</div>')
        + `<div class="lst-cat">INDIKATOR</div>` + (c.inds.length ? c.inds.map(i => `<div class="obj-row" data-o="${i.id}"><span style="width:28px;text-align:center">ƒ</span><span class="nm">${IND[i.type].name} ${Object.values(i.p).join(' ')}</span><button data-a="set" title="Pengaturan">⚙</button><button data-a="eye">${i.hidden ? '◌' : '👁'}</button><button data-a="del">✕</button></div>`).join('') : '<div class="obj-empty">Tidak ada indikator.</div>');
      el.querySelectorAll('[data-mini]').forEach(i => i.replaceWith(miniIcon(i.dataset.mini)));
    },

    // ---------- order panel ----------
    buildOrderPanel() {
      const c = this.active; if (!c) return; const S = SYMBOLS[c.sym];
      const keep = $('#opLot') ? $('#opLot').value : '0.10';
      $('#orderPanel').innerHTML = `
        <div class="op-sym"><b>${c.sym}</b><span class="muted">${S.desc}</span></div>
        <div class="seg" id="opType"><button data-v="market">Market</button><button data-v="limit">Limit</button><button data-v="stop">Stop</button></div>
        <div class="bs"><button class="sell" id="opSell"><small id="opSellL">SELL</small><b id="opBid"></b></button><div class="spr" id="opSpr"></div><button class="buy" id="opBuy"><small id="opBuyL">BUY</small><b id="opAsk"></b></button></div>
        <div class="fld" id="opPriceRow"><label>Harga</label><input id="opPrice" type="number" step="any"></div>
        <div class="fld"><label>Lot</label><div class="stepper"><button data-d="-1">−</button><input id="opLot" value="${keep}" inputmode="decimal"><button data-d="1">+</button></div></div>
        <div class="fld"><label><input type="checkbox" id="opSlOn"> SL</label><input id="opSl" type="number" step="any" placeholder="Harga stop loss"></div>
        <div class="fld"><label><input type="checkbox" id="opTpOn"> TP</label><input id="opTp" type="number" step="any" placeholder="Harga take profit"></div>
        <div class="fld"><label>Risiko %</label><div style="display:flex;gap:6px"><input id="opRisk" value="${this.riskPct}" style="width:56px" inputmode="decimal"><button class="btn" id="opCalc" style="flex:1;padding:6px" title="Hitung lot agar kerugian di SL = risiko % dari balance">Hitung lot dari SL</button></div></div>
        <div class="op-info" id="opInfo"></div>
        <label class="op-check"><input type="checkbox" id="opConfirm" ${this.confirm ? 'checked' : ''}> Konfirmasi sebelum kirim order</label>`;
      $('#opType').onclick = e => { const b = e.target.closest('[data-v]'); if (b) this.setOrderType(b.dataset.v); };
      document.querySelectorAll('.stepper button').forEach(b => b.onclick = () => { const i = $('#opLot'); i.value = Math.max(0.01, (parseFloat(i.value) || 0) + 0.01 * b.dataset.d).toFixed(2); this.updateOrderInfo(); });
      const def = (on, inp, sgn) => { if (on.checked && !inp.value) { const p = Market.bid(c.sym); inp.value = (p * (1 + sgn * 0.003)).toFixed(S.digits); } this.updateOrderInfo(); };
      $('#opSlOn').onchange = () => def($('#opSlOn'), $('#opSl'), -1);
      $('#opTpOn').onchange = () => def($('#opTpOn'), $('#opTp'), 1);
      ['opLot', 'opSl', 'opTp', 'opPrice'].forEach(id => $('#' + id).oninput = () => { if (id === 'opSl') $('#opSlOn').checked = !!$('#opSl').value; if (id === 'opTp') $('#opTpOn').checked = !!$('#opTp').value; this.updateOrderInfo(); });
      $('#opRisk').oninput = () => { this.riskPct = Math.max(0.01, parseFloat($('#opRisk').value) || 1); this.saveSoon(); this.renderAll(); this.updateOrderInfo(); };
      $('#opCalc').onclick = () => {
        if (!$('#opSlOn').checked || !$('#opSl').value) return this.toast('Isi harga SL dulu untuk menghitung lot', 'warn');
        const entry = this.orderType === 'market' ? Market.bid(c.sym) : parseFloat($('#opPrice').value);
        const r = this.riskCalc(c.sym, entry, parseFloat($('#opSl').value)); $('#opLot').value = r.lot.toFixed(2); this.updateOrderInfo();
        this.toast(`Lot ${r.lot.toFixed(2)} → risiko ${money(r.usd)} (${this.riskPct}% balance)`);
      };
      $('#opConfirm').onchange = () => { this.confirm = $('#opConfirm').checked; this.saveSoon(); };
      $('#opSell').onclick = () => this.submitPanel('sell');
      $('#opBuy').onclick = () => this.submitPanel('buy');
      this.setOrderType(this.orderType);
    },
    setOrderType(t) {
      this.orderType = t; document.querySelectorAll('#opType button').forEach(b => b.classList.toggle('on', b.dataset.v === t));
      $('#opPriceRow').hidden = t === 'market';
      if (t !== 'market' && !$('#opPrice').value) $('#opPrice').value = Market.bid(this.active.sym).toFixed(SYMBOLS[this.active.sym].digits);
      this.updateOrderInfo();
    },
    updateOrderInfo() {
      const c = this.active; if (!c || !$('#opBid')) return; const S = SYMBOLS[c.sym], bid = Market.bid(c.sym), ask = Market.ask(c.sym), t = this.orderType;
      $('#opBid').textContent = bid.toFixed(S.digits); $('#opAsk').textContent = ask.toFixed(S.digits); $('#opSpr').textContent = (S.spread / S.pip).toFixed(1);
      const tp = t === 'market' ? '' : ' ' + t.toUpperCase(), price = parseFloat($('#opPrice').value);
      $('#opSellL').textContent = 'SELL' + tp; $('#opBuyL').textContent = 'BUY' + tp;
      if (t !== 'market' && isFinite(price)) { $('#opBid').textContent = price.toFixed(S.digits); $('#opAsk').textContent = price.toFixed(S.digits); }
      const lot = parseFloat($('#opLot').value) || 0, entry = t === 'market' ? bid : price || bid;
      const pipVal = lot * S.contract * S.pip / (S.usdQuote ? 1 : bid), margin = this.marginFor(c.sym, lot, entry);
      const sl = $('#opSlOn').checked ? parseFloat($('#opSl').value) : NaN, tpp = $('#opTpOn').checked ? parseFloat($('#opTp').value) : NaN;
      const per = Math.abs(lot * S.contract / (S.usdQuote ? 1 : bid));
      $('#opInfo').innerHTML = `<span>Margin ≈ <b>${money(margin)}</b></span><span>Nilai pip <b>${money(pipVal)}</b></span>` + (isFinite(sl) ? `<span class="down">Risiko SL ≈ ${money(Math.abs(entry - sl) * per)}</span>` : '') + (isFinite(tpp) ? `<span class="up">Potensi TP ≈ ${money(Math.abs(tpp - entry) * per)}</span>` : '');
    },
    submitPanel(side) {
      const c = this.active, lot = parseFloat($('#opLot').value), t = this.orderType;
      const o = { sym: c.sym, side, type: t, lot, price: t === 'market' ? null : parseFloat($('#opPrice').value), sl: $('#opSlOn').checked ? parseFloat($('#opSl').value) : null, tp: $('#opTpOn').checked ? parseFloat($('#opTp').value) : null };
      this.placeOrder(o);
    },

    // ---------- trading simulasi ----------
    marginFor(sym, lot, price) { const S = SYMBOLS[sym]; return lot * S.contract * (S.usdQuote ? price : 1) / this.acct.lev; },
    plOf(p, cur) { const S = SYMBOLS[p.sym]; cur = cur ?? (p.side === 'buy' ? Market.bid(p.sym) : Market.ask(p.sym)); return (cur - p.open) * (p.side === 'buy' ? 1 : -1) * p.lot * S.contract / (S.usdQuote ? 1 : cur); },
    riskCalc(sym, e, s) {
      const S = SYMBOLS[sym], usd = this.T.balance * this.riskPct / 100, per = Math.abs(e - s) * S.contract / (S.usdQuote ? 1 : e) || 1e-9;
      const lot = Math.max(0.01, Math.floor(usd / per / 0.01) * 0.01);
      return { lot, usd: lot * per, pct: this.riskPct };
    },
    accountStats() {
      const T = this.T, pl = T.positions.reduce((a, p) => a + this.plOf(p), 0), margin = T.positions.reduce((a, p) => a + this.marginFor(p.sym, p.lot, p.open), 0);
      return { balance: T.balance, pl, equity: T.balance + pl, margin, free: T.balance + pl - margin };
    },
    validate(o) {
      const S = SYMBOLS[o.sym], f = p => (+p).toFixed(S.digits);
      if (!(o.lot >= 0.01)) return 'Lot minimal 0.01';
      const max = this.acct.type === 'real' ? 2 : 50; if (o.lot > max) return `Batas lot per order di akun ${this.acct.type.toUpperCase()} adalah ${max}`;
      const ref = o.type === 'market' ? (o.side === 'buy' ? Market.ask(o.sym) : Market.bid(o.sym)) : o.price;
      if (o.type !== 'market' && !isFinite(o.price)) return 'Isi harga untuk pending order';
      const cur = o.side === 'buy' ? Market.ask(o.sym) : Market.bid(o.sym);
      if (o.type === 'limit' && (o.side === 'buy' ? o.price >= cur : o.price <= cur)) return `${o.side === 'buy' ? 'Buy limit harus di bawah' : 'Sell limit harus di atas'} harga sekarang (${f(cur)})`;
      if (o.type === 'stop' && (o.side === 'buy' ? o.price <= cur : o.price >= cur)) return `${o.side === 'buy' ? 'Buy stop harus di atas' : 'Sell stop harus di bawah'} harga sekarang (${f(cur)})`;
      if (o.sl != null && isFinite(o.sl) && (o.side === 'buy' ? o.sl >= ref : o.sl <= ref)) return `SL tidak valid: untuk ${o.side.toUpperCase()} SL harus ${o.side === 'buy' ? 'di bawah' : 'di atas'} harga entry`;
      if (o.tp != null && isFinite(o.tp) && (o.side === 'buy' ? o.tp <= ref : o.tp >= ref)) return `TP tidak valid: untuk ${o.side.toUpperCase()} TP harus ${o.side === 'buy' ? 'di atas' : 'di bawah'} harga entry`;
      if (this.marginFor(o.sym, o.lot, ref) > this.accountStats().free) return 'Free margin tidak cukup';
      return null;
    },
    placeOrder(o) {
      if (o.sl != null && !isFinite(o.sl)) o.sl = null; if (o.tp != null && !isFinite(o.tp)) o.tp = null;
      const err = this.validate(o); if (err) { this.toast('✖ ' + err, 'err'); return; }
      const S = SYMBOLS[o.sym], f = p => p == null ? '—' : (+p).toFixed(S.digits), real = this.acct.type === 'real';
      const go = () => this.execOrder(o);
      if (this.confirm || real) {
        const px = o.type === 'market' ? (o.side === 'buy' ? Market.ask(o.sym) : Market.bid(o.sym)) : o.price;
        this.modal(`${real ? '⚠ AKUN REAL — ' : ''}Konfirmasi order`, `<div class="kv">
          <div><span>Akun</span><b>${this.acct.broker} ${this.acct.login} (${this.acct.type.toUpperCase()})</b></div><div><span>Simbol</span><b>${o.sym}</b></div>
          <div><span>Tipe</span><b class="side-b ${o.side}">${o.side.toUpperCase()} ${o.type.toUpperCase()}</b></div><div><span>Lot</span><b>${o.lot.toFixed(2)}</b></div>
          <div><span>Harga</span><b>${o.type === 'market' ? '≈ ' : ''}${f(px)}</b></div><div><span>Margin</span><b>${money(this.marginFor(o.sym, o.lot, px))}</b></div>
          <div><span>Stop loss</span><b>${f(o.sl)}</b></div><div><span>Take profit</span><b>${f(o.tp)}</b></div></div>
          ${real ? '<p class="down"><b>Ini akun REAL.</b> Di aplikasi nyata order ini memakai uang sungguhan.</p>' : '<p class="muted">Akun demo — order simulasi.</p>'}`,
          [{ label: 'Batal' }, { label: `Kirim ${o.side.toUpperCase()}`, cls: o.side === 'buy' ? 'pri' : 'dng', fn: go }]);
      } else go();
    },
    execOrder(o) {
      const S = SYMBOLS[o.sym], f = p => (+p).toFixed(S.digits), T = this.T;
      if (o.type === 'market') {
        const p = { id: uid(), ticket: this.ticket++, sym: o.sym, side: o.side, lot: o.lot, open: o.side === 'buy' ? Market.ask(o.sym) : Market.bid(o.sym), sl: o.sl, tp: o.tp, time: Date.now() };
        T.positions.push(p);
        this.toast(`✔ ${o.side.toUpperCase()} ${o.lot.toFixed(2)} ${o.sym} @ ${f(p.open)} — tiket #${p.ticket}`, 'ok');
        this.log(`Order dieksekusi #${p.ticket} ${o.side.toUpperCase()} ${o.lot.toFixed(2)} ${o.sym} @ ${f(p.open)} SL ${o.sl ? f(o.sl) : '—'} TP ${o.tp ? f(o.tp) : '—'}`);
      } else {
        const od = { id: uid(), ticket: this.ticket++, sym: o.sym, side: o.side, type: o.type, lot: o.lot, price: o.price, sl: o.sl, tp: o.tp, time: Date.now() };
        T.orders.push(od);
        this.toast(`Pending order #${od.ticket}: ${o.side.toUpperCase()} ${o.type.toUpperCase()} ${o.lot.toFixed(2)} @ ${f(o.price)}`, 'ok');
        this.log(`Pending order dibuat #${od.ticket} ${o.side.toUpperCase()} ${o.type.toUpperCase()} ${o.lot.toFixed(2)} ${o.sym} @ ${f(o.price)}`);
      }
      this.refreshAll();
    },
    closePosition(p, reason = 'Manual', part) {
      const T = this.T, S = SYMBOLS[p.sym], cur = p.side === 'buy' ? Market.bid(p.sym) : Market.ask(p.sym);
      const lot = part ? Math.max(0.01, Math.round(p.lot / 2 * 100) / 100) : p.lot;
      const pl = this.plOf({ ...p, lot }, cur);
      T.balance += pl;
      T.history.unshift({ ...p, lot, close: cur, closeTime: Date.now(), pl, reason });
      if (part && lot < p.lot) p.lot = Math.round((p.lot - lot) * 100) / 100; else T.positions = T.positions.filter(x => x !== p);
      this.toast(`${reason === 'SL' ? '🛑' : reason === 'TP' ? '🎯' : '✔'} Tutup #${p.ticket} ${lot.toFixed(2)} ${p.sym} @ ${cur.toFixed(S.digits)} → <b class="${pl >= 0 ? 'up' : 'down'}">${money(pl)}</b>${reason !== 'Manual' ? ' (' + reason + ')' : ''}`, pl >= 0 ? 'ok' : 'err');
      this.log(`Posisi ditutup #${p.ticket} ${lot.toFixed(2)} ${p.sym} @ ${cur.toFixed(S.digits)} P/L ${money(pl)} [${reason}]`);
      this.refreshAll();
    },
    askClose(p) { if (this.confirm || this.acct.type === 'real') this.confirmBox(`Tutup posisi #${p.ticket}?`, `${p.side.toUpperCase()} ${p.lot.toFixed(2)} ${p.sym} — P/L saat ini <b class="${this.plOf(p) >= 0 ? 'up' : 'down'}">${money(this.plOf(p))}</b>`, () => this.closePosition(p), 'Tutup posisi', 'dng'); else this.closePosition(p); },
    cancelOrder(o) { this.T.orders = this.T.orders.filter(x => x !== o); this.log(`Pending order #${o.ticket} dibatalkan`); this.toast(`Order #${o.ticket} dibatalkan`); this.refreshAll(); },
    tradeLines(sym, chart) {
      const T = this.T, out = [], S = SYMBOLS[sym], f = p => (+p).toFixed(S.digits);
      if (chart && chart.replay) {
        for (const p of chart.replay.pos) out.push({ id: 'r' + p.id, price: p.open, color: p.side === 'buy' ? '#2962ff' : '#f23645', textFn: () => { const pl = this.replayPL(chart, p); return `REPLAY ${p.side.toUpperCase()} ${p.lot.toFixed(2)}   ${pl >= 0 ? '+' : ''}${pl.toFixed(2)} USD`; }, close: () => this.replayClose(chart, p) });
        return out;
      }
      for (const p of T.positions.filter(x => x.sym === sym)) {
        const col = p.side === 'buy' ? '#2962ff' : '#f23645';
        out.push({ id: 'e' + p.id, price: p.open, color: col, textFn: () => { const pl = this.plOf(p); return `${p.side.toUpperCase()} ${p.lot.toFixed(2)}   ${pl >= 0 ? '+' : ''}${pl.toFixed(2)} USD`; }, close: () => this.askClose(p) });
        const plAt = px => this.plOf(p, px);
        if (p.sl != null) out.push({ id: 's' + p.id, kind: 'sl', ref: p, price: p.sl, color: '#f23645', dash: true, drag: true, textFn: px => `SL   ${plAt(px).toFixed(2)} USD`, close: () => { p.sl = null; this.log(`SL #${p.ticket} dihapus`); this.refreshAll(); } });
        if (p.tp != null) out.push({ id: 't' + p.id, kind: 'tp', ref: p, price: p.tp, color: '#089981', dash: true, drag: true, textFn: px => `TP   +${plAt(px).toFixed(2)} USD`, close: () => { p.tp = null; this.log(`TP #${p.ticket} dihapus`); this.refreshAll(); } });
      }
      for (const o of T.orders.filter(x => x.sym === sym)) {
        out.push({ id: 'o' + o.id, kind: 'order', ref: o, price: o.price, color: '#ff9800', dash: true, drag: true, textFn: px => `${o.side.toUpperCase()} ${o.type.toUpperCase()} ${o.lot.toFixed(2)} @ ${f(px)}`, close: () => this.cancelOrder(o) });
        if (o.sl != null) out.push({ id: 'os' + o.id, kind: 'sl', ref: o, price: o.sl, color: '#f23645', dash: true, drag: true, text: `SL #${o.ticket}` });
        if (o.tp != null) out.push({ id: 'ot' + o.id, kind: 'tp', ref: o, price: o.tp, color: '#089981', dash: true, drag: true, text: `TP #${o.ticket}` });
      }
      for (const a of T.alerts.filter(x => x.sym === sym && x.status === 'aktif')) out.push({ id: 'a' + a.id, kind: 'alert', ref: a, price: a.price, color: '#ff9800', drag: true, textFn: px => `⏰ ${f(px)}`, close: () => { this.T.alerts = this.T.alerts.filter(x => x !== a); this.refreshAll(); } });
      return out;
    },
    applyTradeLine(tl, price) {
      const r = tl.ref, S = SYMBOLS[r.sym], f = p => (+p).toFixed(S.digits), ref = r.open ?? r.price;
      price = +price.toFixed(S.digits);
      if (tl.kind === 'sl' || tl.kind === 'tp') {
        const buy = r.side === 'buy', ok = tl.kind === 'sl' ? (buy ? price < ref : price > ref) : (buy ? price > ref : price < ref);
        if (!ok) { this.toast(`✖ ${tl.kind.toUpperCase()} tidak valid di ${f(price)}`, 'err'); return this.renderAll(); }
        r[tl.kind] = price; this.log(`Modifikasi ${tl.kind.toUpperCase()} #${r.ticket} → ${f(price)}`); this.toast(`${tl.kind.toUpperCase()} #${r.ticket} → ${f(price)}`, 'ok');
      } else if (tl.kind === 'order') { r.price = price; this.log(`Modifikasi harga order #${r.ticket} → ${f(price)}`); this.toast(`Order #${r.ticket} → ${f(price)}`, 'ok'); }
      else if (tl.kind === 'alert') { r.price = price; r.last = Market.bid(r.sym); }
      this.refreshAll();
    },
    checkTrading() {
      const T = this.T;
      for (const p of [...T.positions]) {
        const cur = p.side === 'buy' ? Market.bid(p.sym) : Market.ask(p.sym);
        if (p.sl != null && (p.side === 'buy' ? cur <= p.sl : cur >= p.sl)) this.closePosition(p, 'SL');
        else if (p.tp != null && (p.side === 'buy' ? cur >= p.tp : cur <= p.tp)) this.closePosition(p, 'TP');
      }
      for (const o of [...T.orders]) {
        const ask = Market.ask(o.sym), bid = Market.bid(o.sym);
        const hit = o.side === 'buy' ? (o.type === 'limit' ? ask <= o.price : ask >= o.price) : (o.type === 'limit' ? bid >= o.price : bid <= o.price);
        if (hit) {
          T.orders = T.orders.filter(x => x !== o);
          const p = { id: uid(), ticket: o.ticket, sym: o.sym, side: o.side, lot: o.lot, open: o.side === 'buy' ? ask : bid, sl: o.sl, tp: o.tp, time: Date.now() };
          T.positions.push(p); this.toast(`⚡ Pending order #${o.ticket} terpicu @ ${p.open.toFixed(SYMBOLS[o.sym].digits)}`, 'ok'); this.log(`Pending order #${o.ticket} terpicu → posisi ${o.side.toUpperCase()} ${o.lot.toFixed(2)} ${o.sym}`); this.refreshAll();
        }
      }
      for (const a of T.alerts) {
        if (a.status !== 'aktif') continue;
        const p = Market.bid(a.sym), crossUp = a.last < a.price && p >= a.price, crossDn = a.last > a.price && p <= a.price;
        if ((a.cond === 'cross' && (crossUp || crossDn)) || (a.cond === 'up' && crossUp) || (a.cond === 'down' && crossDn)) {
          a.status = 'terpicu'; a.fired = Date.now(); this.toast(`⏰ <b>${a.sym}</b> ${a.msg} @ ${p.toFixed(SYMBOLS[a.sym].digits)}`, 'warn'); this.log(`Alert terpicu ${a.sym} @ ${p.toFixed(SYMBOLS[a.sym].digits)}`); this.refreshAll();
        }
        a.last = p;
      }
    },

    // ---------- bottom panel ----------
    buildBottom() {
      this.btab = 'pos';
      $('#btabs').onclick = e => { const b = e.target.closest('[data-t]'); if (b) { this.btab = b.dataset.t; document.querySelectorAll('#btabs [data-t]').forEach(x => x.classList.toggle('on', x === b)); $('#bottom').classList.remove('collapsed'); this.renderBottom(); } };
      $('#bottomToggle').onclick = () => $('#bottom').classList.toggle('collapsed');
      $('#bbody').onclick = e => {
        const b = e.target.closest('[data-act]'); if (!b) return; e.preventDefault(); const T = this.T, id = b.dataset.id;
        const p = T.positions.find(x => x.id === id), o = T.orders.find(x => x.id === id), a = T.alerts.find(x => x.id === id);
        if (b.dataset.act === 'close' && p) this.askClose(p);
        if (b.dataset.act === 'half' && p) this.closePosition(p, 'Manual', true);
        if (b.dataset.act === 'cancel' && o) this.cancelOrder(o);
        if (b.dataset.act === 'delalert' && a) { T.alerts = T.alerts.filter(x => x !== a); this.refreshAll(); }
        if (b.dataset.act === 'closeall') this.confirmBox('Tutup semua posisi?', `${T.positions.length} posisi akan ditutup pada harga pasar.`, () => [...T.positions].forEach(x => this.closePosition(x)), 'Tutup semua', 'dng');
        if (b.dataset.act === 'goto') { const s = b.dataset.sym; if (this.active.sym !== s) this.setSymbol(s); }
      };
    },
    renderBottom() {
      const T = this.T, el = $('#bbody'), t = this.btab;
      $('#cntPos').textContent = T.positions.length || ''; $('#cntOrd').textContent = T.orders.length || ''; $('#cntAlert').textContent = T.alerts.filter(a => a.status === 'aktif').length || '';
      const f = (s, p) => p == null ? '—' : (+p).toFixed(SYMBOLS[s].digits);
      let h = '';
      if (t === 'pos') h = T.positions.length ? `<table class="tt"><tr><th>Simbol</th><th>Tiket</th><th>Tipe</th><th>Lot</th><th>Harga buka</th><th>SL</th><th>TP</th><th>Harga kini</th><th>Waktu</th><th>Profit</th><th><button class="x" data-act="closeall">Tutup semua</button></th></tr>` +
        T.positions.map(p => `<tr><td><a href="#" data-act="goto" data-sym="${p.sym}" style="color:inherit"><b>${p.sym}</b></a></td><td>#${p.ticket}</td><td class="side-b ${p.side}">${p.side.toUpperCase()}</td><td>${p.lot.toFixed(2)}</td><td>${f(p.sym, p.open)}</td><td>${f(p.sym, p.sl)}</td><td>${f(p.sym, p.tp)}</td><td data-cur="${p.id}"></td><td>${fmtTime(p.time)}</td><td data-pl="${p.id}"></td><td><button class="x" data-act="half" data-id="${p.id}" title="Tutup sebagian (50%)">½</button> <button class="x" data-act="close" data-id="${p.id}" title="Tutup">✕</button></td></tr>`).join('') + '</table>'
        : '<div class="empty">Tidak ada posisi terbuka. Gunakan panel order di kanan, klik kanan di chart, atau alat Long/Short → “Kirim ke order”.</div>';
      if (t === 'ord') h = T.orders.length ? `<table class="tt"><tr><th>Simbol</th><th>Tiket</th><th>Tipe</th><th>Lot</th><th>Harga</th><th>SL</th><th>TP</th><th>Harga kini</th><th>Jarak</th><th></th></tr>` +
        T.orders.map(o => `<tr><td><b>${o.sym}</b></td><td>#${o.ticket}</td><td class="side-b ${o.side}">${o.side.toUpperCase()} ${o.type.toUpperCase()}</td><td>${o.lot.toFixed(2)}</td><td>${f(o.sym, o.price)}</td><td>${f(o.sym, o.sl)}</td><td>${f(o.sym, o.tp)}</td><td data-ocur="${o.id}"></td><td data-odist="${o.id}"></td><td><button class="x" data-act="cancel" data-id="${o.id}">Batal</button></td></tr>`).join('') + '</table>'
        : '<div class="empty">Tidak ada pending order. Garis order di chart bisa digeser untuk mengubah harga.</div>';
      if (t === 'hist') h = T.history.length ? `<table class="tt"><tr><th>Simbol</th><th>Tiket</th><th>Tipe</th><th>Lot</th><th>Buka</th><th>Tutup</th><th>Waktu tutup</th><th>Alasan</th><th>Profit</th></tr>` +
        T.history.map(x => `<tr><td><b>${x.sym}</b></td><td>#${x.ticket}</td><td class="side-b ${x.side}">${x.side.toUpperCase()}</td><td>${x.lot.toFixed(2)}</td><td>${f(x.sym, x.open)}</td><td>${f(x.sym, x.close)}</td><td>${fmtTime(x.closeTime)}</td><td>${x.reason}</td><td class="${x.pl >= 0 ? 'up' : 'down'}">${money(x.pl)}</td></tr>`).join('') + `</table><div class="empty" style="padding:10px">Total: <b class="${T.history.reduce((a, x) => a + x.pl, 0) >= 0 ? 'up' : 'down'}">${money(T.history.reduce((a, x) => a + x.pl, 0))}</b> dari ${T.history.length} transaksi · win rate ${(T.history.filter(x => x.pl > 0).length / T.history.length * 100).toFixed(0)}%</div>`
        : '<div class="empty">Belum ada riwayat transaksi.</div>';
      if (t === 'alert') h = T.alerts.length ? `<table class="tt"><tr><th>Simbol</th><th>Kondisi</th><th>Harga</th><th>Pesan</th><th>Status</th><th>Dibuat</th><th></th></tr>` +
        T.alerts.map(a => `<tr><td><b>${a.sym}</b></td><td>${{ cross: 'Crossing', up: 'Naik di atas', down: 'Turun di bawah' }[a.cond]}</td><td>${f(a.sym, a.price)}</td><td style="text-align:left">${esc(a.msg)}</td><td class="${a.status === 'aktif' ? 'up' : 'muted'}">${a.status}${a.fired ? ' ' + fmtTime(a.fired) : ''}</td><td>${fmtTime(a.created)}</td><td><button class="x" data-act="delalert" data-id="${a.id}">✕</button></td></tr>`).join('') + '</table>'
        : '<div class="empty">Belum ada alert. Klik tombol ⏰ Alert di atas atau klik kanan di chart.</div>';
      if (t === 'jour') h = `<div class="jour">${T.journal.map(j => `<div><time>${fmtTime(j.t)}</time>${esc(j.msg)}</div>`).join('')}</div>`;
      el.innerHTML = h; this.tickBottom();
    },
    tickBottom() {
      const T = this.T;
      for (const p of T.positions) {
        const pl = this.plOf(p), a = document.querySelector(`[data-pl="${p.id}"]`), c = document.querySelector(`[data-cur="${p.id}"]`);
        if (a) { a.textContent = money(pl); a.className = pl >= 0 ? 'up' : 'down'; }
        if (c) c.textContent = (p.side === 'buy' ? Market.bid(p.sym) : Market.ask(p.sym)).toFixed(SYMBOLS[p.sym].digits);
      }
      for (const o of T.orders) {
        const cur = o.side === 'buy' ? Market.ask(o.sym) : Market.bid(o.sym), S = SYMBOLS[o.sym];
        const a = document.querySelector(`[data-ocur="${o.id}"]`), b = document.querySelector(`[data-odist="${o.id}"]`);
        if (a) a.textContent = cur.toFixed(S.digits); if (b) b.textContent = (Math.abs(cur - o.price) / S.pip).toFixed(1) + ' pip';
      }
      const s = this.accountStats();
      $('#acctSum').innerHTML = `<span>Balance <b>${money(s.balance)}</b></span><span>Equity <b>${money(s.equity)}</b></span><span>Margin <b>${money(s.margin)}</b></span><span>Free <b>${money(s.free)}</b></span><span>P/L <b class="${s.pl >= 0 ? 'up' : 'down'}">${money(s.pl)}</b></span>`;
    },
    refreshAll() { this.renderBottom(); this.renderAll(); this.updateOrderInfo(); this.saveSoon(); },
    tick() { Market.tick(); this.checkTrading(); for (const c of this.charts) if (c.replay) this.renderRBar(c); this.renderAll(); this.renderWatch(); this.updateOrderInfo(); this.tickBottom(); },

    // ---------- halaman rencana ----------
    openPlan() {
      const v = $('#planView'); this.closePopups(); v.hidden = false;
      const st = LS.get('plan', {});
      if (!v.dataset.ready) {
        v.dataset.ready = 1;
        v.querySelectorAll('li[data-k]').forEach(li => { li.innerHTML = `<input type="checkbox" data-k="${li.dataset.k}"><span>${li.innerHTML}</span>`; });
        v.addEventListener('change', e => { const k = e.target.dataset.k; if (!k) return; const s = LS.get('plan', {}); s[k] = e.target.checked; LS.set('plan', s); this.planProgress(); });
        $('#planClose').onclick = () => { v.hidden = true; };
        v.addEventListener('keydown', e => { if (e.key === 'Escape') v.hidden = true; });
        $('#pvNav').onclick = e => { const a = e.target.closest('a'); if (!a) return; e.preventDefault(); $(a.getAttribute('href')).scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      }
      v.querySelectorAll('input[data-k]').forEach(i => { i.checked = !!st[i.dataset.k]; });
      this.planProgress(); v.tabIndex = -1; v.focus();
    },
    planProgress() {
      const v = $('#planView'), all = [...v.querySelectorAll('input[data-k]')], done = all.filter(i => i.checked).length;
      all.forEach(i => i.closest('li').classList.toggle('done', i.checked));
      v.querySelectorAll('.phase').forEach(p => { const b = [...p.querySelectorAll('input[data-k]')], d = b.filter(i => i.checked).length; p.querySelector('.ph-p').textContent = `${d}/${b.length} selesai`; });
      $('#pvProg').style.width = (done / all.length * 100) + '%';
      $('#pvProgTxt').textContent = `Progres ${done}/${all.length} tugas`;
    },

    // ---------- replay ----------
    toggleReplay() {
      const c = this.active;
      if (c.replay || c.replayPick) return this.exitReplay(c);
      c.replayPick = true; this.select(null); this.setTool(this.cursor);
      this.renderRBar(c); c.dirty();
      this.toast('✂ Mode replay: arahkan kursor lalu klik bar awal di chart (atau pilih tanggal di bar replay). Esc = batal.');
    },
    startReplay(c, i) {
      const n = c.full.length; if (!isFinite(i)) i = n - 150; i = Math.max(30, Math.min(n - 2, i));
      const speed = c.replay ? c.replay.speed : 1;
      if (c.replay) { this.replayFlat(c); clearInterval(c.replay.timer); }
      c.replayPick = false;
      c.replay = { idx: i, playing: false, speed, pos: [], closed: c.replay ? c.replay.closed : [], timer: 0 };
      c.auto = true; c.toLive(); c.lgKey = '';
      this.log(`Replay dimulai ${c.sym} ${c.tf} dari ${new Date(c.replayTime()).toLocaleString('id-ID')}`);
      this.renderRBar(c); c.dirty();
    },
    replayStep(c, k = 1) {
      const r = c.replay; if (!r) return;
      const n = c.full.length;
      if (k > 0 && r.idx >= n - 2) { this.replayPause(c); this.toast('Replay sampai di bar terakhir — tekan ⏩ untuk kembali ke realtime', 'warn'); return; }
      const before = r.idx;
      r.idx = Math.max(30, Math.min(n - 2, r.idx + k));
      c.offset += r.idx - before;
      this.renderRBar(c); c.dirty();
    },
    replayPlay(c) {
      const r = c.replay; if (!r) return;
      if (r.playing) return this.replayPause(c);
      r.playing = true; clearInterval(r.timer);
      r.timer = setInterval(() => this.replayStep(c, 1), 1000 / r.speed);
      this.renderRBar(c);
    },
    replayPause(c) { const r = c.replay; if (!r) return; r.playing = false; clearInterval(r.timer); this.renderRBar(c); },
    replayPL(c, p) { return this.plOf(p, p.side === 'buy' ? c.lastPrice() : c.lastPrice() + SYMBOLS[p.sym].spread); },
    replayOpen(c, side) {
      const lot = parseFloat(c.el.querySelector('[data-r="lot"]').value) || 0.1, px = c.lastPrice(), S = SYMBOLS[c.sym];
      c.replay.pos.push({ id: uid(), sym: c.sym, side, lot, open: side === 'buy' ? px + S.spread : px, t: c.replayTime() });
      this.renderRBar(c); c.dirty();
    },
    replayClose(c, p) {
      const r = c.replay, pl = this.replayPL(c, p);
      r.pos = r.pos.filter(x => x !== p); r.closed.push({ ...p, pl });
      this.toast(`Replay: tutup ${p.side.toUpperCase()} ${p.lot.toFixed(2)} → <b class="${pl >= 0 ? 'up' : 'down'}">${money(pl)}</b>`, pl >= 0 ? 'ok' : 'err');
      this.renderRBar(c); c.dirty();
    },
    replayFlat(c) { if (c.replay) [...c.replay.pos].forEach(p => this.replayClose(c, p)); },
    exitReplay(c) {
      if (c.replay) {
        this.replayFlat(c); clearInterval(c.replay.timer);
        const cl = c.replay.closed, tot = cl.reduce((a, x) => a + x.pl, 0);
        if (cl.length) {
          this.log(`Sesi replay ${c.sym} ${c.tf}: ${cl.length} transaksi, hasil ${money(tot)}, win rate ${(cl.filter(x => x.pl > 0).length / cl.length * 100).toFixed(0)}%`);
          this.toast(`Sesi replay selesai: ${cl.length} transaksi, hasil <b class="${tot >= 0 ? 'up' : 'down'}">${money(tot)}</b> (dicatat di Jurnal)`);
        }
      }
      c.replay = null; c.replayPick = false; c.offset = null; c.auto = true; c.lgKey = '';
      this.renderRBar(c); c.dirty();
    },
    renderRBar(c) {
      let bar = c.el.querySelector('.rbar');
      c.el.classList.toggle('replaying', !!(c.replay || c.replayPick));
      document.body.classList.toggle('replay-on', this.charts.some(x => x.replay || x.replayPick));
      $('#replayBtn').classList.toggle('on', !!(this.active && (this.active.replay || this.active.replayPick)));
      if (!c.replay && !c.replayPick) { if (bar) bar.remove(); return; }
      if (!bar) {
        bar = document.createElement('div'); bar.className = 'rbar'; c.el.appendChild(bar);
        bar.addEventListener('pointerdown', e => e.stopPropagation());
        bar.addEventListener('click', e => {
          const a = e.target.closest('[data-r]')?.dataset.r; if (!a) return;
          if (a === 'pick') { this.replayPause(c); c.replayPick = true; this.renderRBar(c); c.dirty(); }
          if (a === 'play') this.replayPlay(c);
          if (a === 'step') this.replayStep(c, 1);
          if (a === 'back') this.replayStep(c, -1);
          if (a === 'buy' || a === 'sell') this.replayOpen(c, a);
          if (a === 'flat') this.replayFlat(c);
          if (a === 'live') { this.exitReplay(c); this.toast('Kembali ke data realtime'); }
          if (a === 'exit') this.exitReplay(c);
        });
        bar.addEventListener('change', e => {
          const a = e.target.dataset.r;
          if (a === 'speed') { c.replay.speed = +e.target.value; if (c.replay.playing) { c.replay.playing = false; this.replayPlay(c); } }
          if (a === 'date' && e.target.value) { const t = new Date(e.target.value).getTime(), s = c.full; this.startReplay(c, Math.floor((t - s[0].t) / c.tfMs)); }
        });
      }
      const r = c.replay, pick = !r || c.replayPick;
      const d = new Date(r ? c.replayTime() : c.full[Math.max(0, c.full.length - 100)].t), loc = new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
      const sig = pick ? 'pick' : [r.playing, r.speed].join();
      if (bar.dataset.sig !== sig) {
        bar.dataset.sig = sig;
        const lot = bar.querySelector('[data-r="lot"]')?.value || '0.10';
        bar.innerHTML = pick
          ? `<span class="rb-tag">REPLAY</span><span class="rb-hint">✂ Klik bar awal di chart, atau lompat ke tanggal:</span><input type="datetime-local" data-r="date" value="${loc}"><button data-r="exit" title="Batal (Esc)">✕</button>`
          : `<span class="rb-tag">REPLAY</span>
             <button data-r="pick" title="Pilih bar awal lagi">✂</button><input type="datetime-local" data-r="date" value="${loc}" title="Lompat ke tanggal">
             <span class="vs"></span>
             <button data-r="back" title="Mundur 1 bar (Shift+←)">⏮</button><button data-r="play" class="rb-play" title="Play / pause (Spasi)">${r.playing ? '⏸' : '▶'}</button><button data-r="step" title="Maju 1 bar (Shift+→)">⏭</button>
             <select data-r="speed" title="Kecepatan">${[0.5, 1, 2, 3, 5, 10].map(v => `<option value="${v}" ${v === r.speed ? 'selected' : ''}>${v} bar/dtk</option>`).join('')}</select>
             <span class="rb-time"></span>
             <span class="vs"></span>
             <input data-r="lot" value="${lot}" title="Lot replay" inputmode="decimal">
             <button data-r="sell" class="rb-sell">SELL</button><button data-r="buy" class="rb-buy">BUY</button><button data-r="flat" title="Tutup semua posisi replay">Flat</button>
             <span class="rb-pl"></span>
             <span class="vs"></span>
             <button data-r="live" title="Kembali ke realtime">⏩</button><button data-r="exit" title="Keluar replay">✕</button>`;
      }
      if (!pick) {
        bar.querySelector('.rb-time').textContent = d.toLocaleString('id-ID', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit' });
        const open = r.pos.reduce((a, p) => a + this.replayPL(c, p), 0), real = r.closed.reduce((a, x) => a + x.pl, 0), wins = r.closed.filter(x => x.pl > 0).length;
        bar.querySelector('.rb-pl').innerHTML = `Terbuka <b class="${open >= 0 ? 'up' : 'down'}">${money(open)}</b> · Hasil <b class="${real >= 0 ? 'up' : 'down'}">${money(real)}</b>${r.closed.length ? ` · ${r.closed.length} trx, WR ${(wins / r.closed.length * 100).toFixed(0)}%` : ''}`;
      }
    },

    // ---------- mobile ----------
    buildMobile() {
      $('#mnav').onclick = e => { const b = e.target.closest('[data-m]'); if (!b) return; const m = b.dataset.m; document.body.dataset.m = document.body.dataset.m === m && m !== 'chart' ? 'chart' : m; if (m === 'watch') this.sideTab('watch'); this.closePopups(); this.syncMobile(); };
      $('#sheetShade').onclick = () => { document.body.dataset.m = 'chart'; this.closePopups(); this.syncMobile(); };
    },
    syncMobile() { const m = document.body.dataset.m; document.querySelectorAll('#mnav button').forEach(b => b.classList.toggle('on', b.dataset.m === m)); },

    // ---------- keyboard ----------
    bindKeys() {
      const map = { t: 'trendline', h: 'hline', j: 'hray', v: 'vline', c: 'crossline', f: 'fibret', x: 'text' };
      document.addEventListener('keydown', e => {
        const tag = e.target.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || !$('#modalWrap').hidden || !$('#planView').hidden) return;
        const k = e.key.toLowerCase();
        if (e.altKey && e.shiftKey && k === 'r') { e.preventDefault(); return this.setTool('rect'); }
        if (e.altKey && k === 'a') { e.preventDefault(); return this.openAlert(); }
        if (e.altKey && map[k]) { e.preventDefault(); return this.setTool(map[k]); }
        if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); return e.shiftKey ? this.redo() : this.undo(); }
        if ((e.ctrlKey || e.metaKey) && k === 'y') { e.preventDefault(); return this.redo(); }
        if (e.key === 'Escape' && this.active.replayPick) return this.exitReplay(this.active);
        if (e.key === 'Escape') { this.closePopups(); for (const c of this.charts) c.cancelCreate(); if (this.temp) { this.temp = null; } if (this.sel) this.select(null); else this.setTool(this.cursor); return this.renderAll(); }
        if ((e.key === 'Delete' || e.key === 'Backspace') && this.sel) { e.preventDefault(); return this.removeDrawing(this.sel); }
        if (e.key === 'Enter') { for (const c of this.charts) if (c.creating && TOOLS[c.creating.d.tool].n === 'multi') { c.finishCreate(); } return; }
        const rc = this.active && this.active.replay ? this.active : null;
        if (rc && e.key === ' ') { e.preventDefault(); return this.replayPlay(rc); }
        if (rc && e.shiftKey && e.key === 'ArrowRight') { e.preventDefault(); return this.replayStep(rc, 1); }
        if (rc && e.shiftKey && e.key === 'ArrowLeft') { e.preventDefault(); return this.replayStep(rc, -1); }
        if (e.key === '/') { e.preventDefault(); return this.openIndicators(); }
        if (!e.ctrlKey && !e.metaKey && !e.altKey && /^[a-z0-9]$/i.test(e.key)) { e.preventDefault(); return this.openSymbolSearch(e.key.toUpperCase()); }
      });
    },

    // ---------- contoh awal ----------
    seedDemo() {
      const c = this.charts[0]; if (!c || c.sym !== 'XAUUSD') return;
      const d = c.data, n = d.length, S = SYMBOLS[c.sym];
      let lo = n - 120, hi = n - 120;
      for (let i = n - 120; i < n - 10; i++) { if (d[i].l < d[lo].l) lo = i; if (d[i].h > d[hi].h) hi = i; }
      const mk = (tool, pts, extra = {}) => { const x = this.newDrawing(tool); x.pts = pts.map(([i, p]) => ({ t: c.time(i), p })); Object.assign(x, extra); this.drawingsFor(c).push(x); return x; };
      const [a, b] = lo < hi ? [lo, hi] : [hi, lo];
      mk('fibret', [[a, d[a] === d[lo] ? d[lo].l : d[hi].h], [b, d[b] === d[hi] ? d[hi].h : d[lo].l]], { width: 1 });
      let l2 = n - 260; for (let i = n - 260; i < n - 150; i++) if (d[i].l < d[l2].l) l2 = i;
      mk('trendline', [[l2, d[l2].l], [lo, d[lo].l]], { color: '#089981' });
      mk('hline', [[n - 50, d[hi].h]], { color: '#f23645', dash: 1, width: 1 });
      const e = Market.bid(c.sym), atr = (d[hi].h - d[lo].l) * 0.25;
      mk('long', [[n - 1, e], [n + 12, e + atr], [n + 12, e - atr / 2]]);
      mk('note', [[hi, d[hi].h + atr * 0.15]], { text: 'Resistance kuat — tunggu breakout', color: '#ff9800' });
      const T = this.trade.demo1;
      if (!T.positions.length) {
        T.positions.push({ id: uid(), ticket: this.ticket++, sym: 'XAUUSD', side: 'buy', lot: 0.10, open: +(e - atr * 0.3).toFixed(S.digits), sl: +(e - atr * 1.2).toFixed(S.digits), tp: +(e + atr * 1.4).toFixed(S.digits), time: Date.now() - 3600e3 });
        T.orders.push({ id: uid(), ticket: this.ticket++, sym: 'XAUUSD', side: 'sell', type: 'limit', lot: 0.05, price: +(e + atr * 0.8).toFixed(S.digits), sl: null, tp: null, time: Date.now() - 1800e3 });
        T.alerts.push({ id: uid(), sym: 'XAUUSD', price: +(e - atr * 0.7).toFixed(S.digits), cond: 'cross', msg: 'Gold tes support', created: Date.now(), status: 'aktif', last: e });
        T.positions.push({ id: uid(), ticket: this.ticket++, sym: 'EURUSD', side: 'sell', lot: 0.30, open: +(Market.bid('EURUSD') + 0.0012).toFixed(5), sl: null, tp: +(Market.bid('EURUSD') - 0.004).toFixed(5), time: Date.now() - 7200e3 });
      }
      this.log('Contoh gambar & posisi demo dimuat. Semua data di mockup adalah simulasi.');
      this.saveSoon();
    },
  };

  window.App = App;
  App.init();
})();
