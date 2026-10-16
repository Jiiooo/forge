/* Katalog alat gambar + renderer.
   Setiap alat: { name, n: jumlah titik | 'free' | 'multi', hit, draw(ctx, P, d, ch) }
   P = titik dalam piksel, d = objek gambar ({tool, pts:[{t,p}], color, width, dash, text}), ch = chart. */
(function () {
  const FONT = '-apple-system, "Segoe UI", Roboto, Ubuntu, sans-serif';
  const LVL = ['#787b86', '#f23645', '#ff9800', '#4caf50', '#089981', '#00bcd4', '#787b86', '#2962ff', '#9c27b0', '#e91e63', '#f23645'];

  function rgba(c, a) {
    if (c.startsWith('rgb')) return c;
    let h = c.replace('#', '');
    if (h.length === 3) h = h.split('').map(x => x + x).join('');
    const n = parseInt(h, 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  const seg = (ctx, a, b) => { ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); };
  function poly(ctx, P, close) { ctx.beginPath(); P.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); if (close) ctx.closePath(); }
  function ext(a, b, back, fwd, L = 6000) {
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, ux = dx / len, uy = dy / len;
    return [back ? { x: a.x - ux * L, y: a.y - uy * L } : a, fwd ? { x: b.x + ux * L, y: b.y + uy * L } : b];
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function rr(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function head(ctx, a, b, s) {
    const g = Math.atan2(b.y - a.y, b.x - a.x);
    ctx.save(); ctx.setLineDash([]); ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - s * Math.cos(g - 0.45), b.y - s * Math.sin(g - 0.45));
    ctx.lineTo(b.x - s * Math.cos(g + 0.45), b.y - s * Math.sin(g + 0.45));
    ctx.closePath(); ctx.fill(); ctx.restore();
  }
  // Label kotak berisi teks. Mengembalikan kotak pembatas (dipakai untuk hit-test).
  function tag(ctx, text, x, y, o = {}) {
    if (o.mini) return null;
    ctx.save(); ctx.setLineDash([]);
    const size = o.size || 11;
    ctx.font = (o.bold ? '600 ' : '') + size + 'px ' + FONT;
    const lines = String(text).split('\n'), pad = o.pad ?? 5, lh = size + 4;
    const w = Math.max(...lines.map(l => ctx.measureText(l).width)) + pad * 2, h = lines.length * lh + pad * 2 - 4;
    const bx = o.align === 'center' ? x - w / 2 : o.align === 'right' ? x - w : x;
    const by = o.base === 'middle' ? y - h / 2 : o.base === 'bottom' ? y - h : y;
    if (o.bg) { ctx.fillStyle = o.bg; rr(ctx, bx, by, w, h, o.r ?? 3); ctx.fill(); }
    if (o.border) { ctx.strokeStyle = o.border; ctx.lineWidth = 1; rr(ctx, bx, by, w, h, o.r ?? 3); ctx.stroke(); }
    ctx.fillStyle = o.color || '#fff'; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
    lines.forEach((l, i) => ctx.fillText(l, bx + pad, by + pad + i * lh - 1));
    ctx.restore();
    return { x: bx, y: by, w, h };
  }
  const fill = (ctx, c, a = 0.14) => { ctx.fillStyle = rgba(c, a); ctx.fill(); };
  const bars = (d, ch, k) => Math.round((d.pts[k].t - d.pts[0].t) / ch.tfMs);
  const dur = (ms) => {
    const m = Math.abs(ms) / 60000;
    if (m < 60) return Math.round(m) + 'm';
    if (m < 1440) return Math.floor(m / 60) + 'j ' + Math.round(m % 60) + 'm';
    return Math.floor(m / 1440) + 'h ' + Math.round((m % 1440) / 60) + 'j';
  };
  function measureText(d, ch, a, b) {
    const dp = d.pts[b].p - d.pts[a].p, pct = dp / d.pts[a].p * 100;
    return `${dp >= 0 ? '+' : ''}${ch.fmt(dp)} (${pct.toFixed(2)}%) · ${ch.pips(dp)} pip`;
  }

  // ---------- fib helper ----------
  function fibH(ctx, ch, d, levels, yAt, x0, x1, opt = {}) {
    const ys = levels.map(yAt);
    levels.forEach((lv, k) => {
      const col = ch.mini ? d.color : LVL[k % LVL.length], y = ys[k];
      if (k > 0 && !ch.mini) { ctx.fillStyle = rgba(col, 0.07); ctx.fillRect(x0, Math.min(y, ys[k - 1]), x1 - x0, Math.abs(y - ys[k - 1])); }
      ctx.strokeStyle = col; seg(ctx, { x: x0, y }, { x: x1, y });
      tag(ctx, `${lv} (${ch.fmt(ch.pOf(y))})`, x0 - 4, y, { align: 'right', base: 'middle', color: col, pad: 2, mini: ch.mini });
    });
    ctx.strokeStyle = d.color;
  }

  // ---------- pola ----------
  function pattern(labels, opt = {}) {
    return {
      n: labels.length, hit: 'poly',
      draw(ctx, P, d, ch) {
        if (opt.fill) for (const tri of opt.fill) if (tri.every(i => P[i])) { poly(ctx, tri.map(i => P[i]), true); fill(ctx, d.color, 0.12); }
        poly(ctx, P); ctx.stroke();
        if (opt.neck && P[opt.neck[1]]) {
          const [a, b] = ext(P[opt.neck[0]], P[opt.neck[1]], true, true, ch.mini ? 6 : 400);
          ctx.save(); ctx.setLineDash([5, 4]); seg(ctx, a, b); ctx.restore();
        }
        if (opt.lines) for (const [a, b] of opt.lines) if (P[a] && P[b]) {
          const [p, q] = ext(P[a], P[b], true, true, ch.mini ? 4 : 200);
          seg(ctx, p, q);
        }
        if (opt.ratios && !ch.mini) {
          ctx.save(); ctx.setLineDash([3, 3]); ctx.globalAlpha = 0.8;
          for (const [a, b, c] of opt.ratios) if (P[c]) {
            seg(ctx, P[a], P[c]);
            const r = Math.abs(d.pts[c].p - d.pts[b].p) / (Math.abs(d.pts[b].p - d.pts[a].p) || 1);
            const m = mid(P[a], P[c]);
            tag(ctx, r.toFixed(3), m.x, m.y, { align: 'center', base: 'middle', bg: rgba(d.color, 0.85), pad: 3 });
          }
          ctx.restore();
        }
        P.forEach((p, i) => {
          if (!labels[i]) return;
          const nb = P[i - 1] || P[i + 1]; const up = nb ? p.y <= nb.y : true;
          tag(ctx, labels[i], p.x, up ? p.y - 6 : p.y + 6, { align: 'center', base: up ? 'bottom' : 'top', bg: d.color, pad: 3, bold: true, mini: ch.mini });
        });
      }
    };
  }

  // ---------- pitchfork ----------
  function fork(originFn) {
    return {
      n: 3, hit: 'poly',
      draw(ctx, P, d, ch) {
        if (P.length < 3) { poly(ctx, P); ctx.stroke(); return; }
        const O = originFn(P), M = mid(P[1], P[2]);
        const L = ch.mini ? 10 : 3000;
        const [, m2] = ext(O, M, false, true, L);
        const dx = m2.x - M.x, dy = m2.y - M.y;
        const a2 = { x: P[1].x + dx, y: P[1].y + dy }, b2 = { x: P[2].x + dx, y: P[2].y + dy };
        poly(ctx, [P[1], a2, b2, P[2]], true); fill(ctx, d.color, 0.08);
        ctx.save(); ctx.strokeStyle = '#f23645'; seg(ctx, O, m2); ctx.restore();
        seg(ctx, P[1], a2); seg(ctx, P[2], b2); seg(ctx, P[1], P[2]);
        if (O !== P[0]) { ctx.save(); ctx.setLineDash([3, 3]); seg(ctx, P[0], O); ctx.restore(); }
      }
    };
  }

  // ---------- posisi long/short ----------
  function position(isLong) {
    return {
      n: 2, hit: 'box', magnet: true,
      onCreate(d, ch) {
        const e = d.pts[0], t = d.pts[1];
        if (t.t - e.t < ch.tfMs * 5) t.t = e.t + ch.tfMs * 20;
        if (Math.abs(t.p - e.p) < e.p * 0.0004) t.p = e.p * (isLong ? 1.004 : 0.996);
        if (isLong && t.p < e.p) t.p = e.p + (e.p - t.p);
        if (!isLong && t.p > e.p) t.p = e.p - (t.p - e.p);
        d.pts[2] = { t: t.t, p: e.p - (t.p - e.p) / 2 };
      },
      onEdit(d) { if (d.pts[2]) d.pts[2].t = d.pts[1].t; },
      draw(ctx, P, d, ch) {
        if (!P[2]) { // pratinjau saat membuat
          const s = { x: P[1].x, y: P[0].y + (P[0].y - P[1].y) / 2 };
          P = [P[0], P[1], s];
        }
        const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x, x0 + 30);
        const ey = P[0].y, ty = P[1].y, sy = P[2].y;
        ctx.save(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(8,153,129,.22)'; ctx.fillRect(x0, Math.min(ey, ty), x1 - x0, Math.abs(ty - ey));
        ctx.fillStyle = 'rgba(242,54,69,.22)'; ctx.fillRect(x0, Math.min(ey, sy), x1 - x0, Math.abs(sy - ey));
        ctx.lineWidth = 1;
        ctx.strokeStyle = '#787b86'; seg(ctx, { x: x0, y: ey }, { x: x1, y: ey });
        ctx.strokeStyle = '#089981'; seg(ctx, { x: x0, y: ty }, { x: x1, y: ty });
        ctx.strokeStyle = '#f23645'; seg(ctx, { x: x0, y: sy }, { x: x1, y: sy });
        ctx.restore();
        if (ch.mini || !d.pts[2]) return { x: x0, y: Math.min(ty, sy), w: x1 - x0, h: Math.abs(ty - sy) };
        const e = d.pts[0].p, t = d.pts[1].p, s = d.pts[2].p;
        const rw = Math.abs(t - e) / (Math.abs(e - s) || 1);
        const risk = ch.risk(e, s);
        const cx = (x0 + x1) / 2;
        tag(ctx, `Target: ${ch.fmt(t)} (${((t - e) / e * 100).toFixed(2)}%) ${ch.pips(t - e)} pip, +$${(risk.usd * rw).toFixed(2)}`,
          cx, ty + (ty < ey ? -4 : 4), { align: 'center', base: ty < ey ? 'bottom' : 'top', bg: '#089981' });
        tag(ctx, `Stop: ${ch.fmt(s)} (${((s - e) / e * 100).toFixed(2)}%) ${ch.pips(s - e)} pip, -$${risk.usd.toFixed(2)}`,
          cx, sy + (sy > ey ? 4 : -4), { align: 'center', base: sy > ey ? 'top' : 'bottom', bg: '#f23645' });
        tag(ctx, `${isLong ? 'LONG' : 'SHORT'} · R:R ${rw.toFixed(2)} · Lot ${risk.lot.toFixed(2)} (risiko ${risk.pct}%)`,
          cx, ey, { align: 'center', base: 'middle', bg: rgba('#131722', 0.85), border: '#787b86' });
        return { x: x0, y: Math.min(ty, sy), w: x1 - x0, h: Math.abs(ty - sy) };
      }
    };
  }

  function textTool(drawFn, n = 1) { return { n, text: true, hit: 'point', draw: drawFn }; }
  const txt = d => d.text || 'Teks';

  // ---------- definisi alat ----------
  const T = {
    // LINES
    trendline: { name: 'Trend line', n: 2, key: 'Alt+T', draw(ctx, P) { seg(ctx, P[0], P[1]); } },
    ray: { name: 'Ray', n: 2, hit: 'ray', draw(ctx, P, d, ch) { const [a, b] = ext(P[0], P[1], false, true, ch.mini ? 4 : 6000); seg(ctx, a, b); } },
    infoline: {
      name: 'Info line', n: 2, draw(ctx, P, d, ch) {
        seg(ctx, P[0], P[1]);
        const ang = Math.atan2(P[0].y - P[1].y, P[1].x - P[0].x) * 180 / Math.PI;
        tag(ctx, `${measureText(d, ch, 0, 1)}\n${bars(d, ch, 1)} bar, ${dur(d.pts[1].t - d.pts[0].t)}\n${ang.toFixed(1)}°`,
          P[1].x + 8, P[1].y, { base: 'middle', bg: rgba('#131722', 0.9), border: d.color, mini: ch.mini });
      }
    },
    extended: { name: 'Extended line', n: 2, hit: 'ext', draw(ctx, P, d, ch) { const [a, b] = ext(P[0], P[1], true, true, ch.mini ? 4 : 6000); seg(ctx, a, b); } },
    trendangle: {
      name: 'Trend angle', n: 2, draw(ctx, P, d, ch) {
        seg(ctx, P[0], P[1]);
        const r = ch.mini ? 10 : 50, g = Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x);
        ctx.save(); ctx.setLineDash([4, 3]); seg(ctx, P[0], { x: P[0].x + r * 1.4, y: P[0].y }); ctx.restore();
        ctx.beginPath(); ctx.arc(P[0].x, P[0].y, r * 0.7, Math.min(0, g), Math.max(0, g)); ctx.stroke();
        tag(ctx, `${(-g * 180 / Math.PI).toFixed(1)}°`, P[0].x + r, P[0].y + (g < 0 ? -14 : 4), { color: d.color, mini: ch.mini });
      }
    },
    hline: { name: 'Horizontal line', n: 1, key: 'Alt+H', hit: 'hline', axis: true, draw(ctx, P, d, ch) { seg(ctx, { x: 0, y: P[0].y }, { x: ch.W, y: P[0].y }); } },
    hray: { name: 'Horizontal ray', n: 1, key: 'Alt+J', hit: 'hray', axis: true, draw(ctx, P, d, ch) { seg(ctx, P[0], { x: ch.W, y: P[0].y }); if (ch.mini) { ctx.beginPath(); ctx.arc(P[0].x, P[0].y, 2, 0, 7); ctx.stroke(); } } },
    vline: { name: 'Vertical line', n: 1, key: 'Alt+V', hit: 'vline', draw(ctx, P, d, ch) { seg(ctx, { x: P[0].x, y: 0 }, { x: P[0].x, y: ch.H }); } },
    crossline: { name: 'Cross line', n: 1, key: 'Alt+C', hit: 'cross', axis: true, draw(ctx, P, d, ch) { seg(ctx, { x: 0, y: P[0].y }, { x: ch.W, y: P[0].y }); seg(ctx, { x: P[0].x, y: 0 }, { x: P[0].x, y: ch.H }); } },
    // CHANNELS
    parallel: {
      name: 'Parallel channel', n: 3, hit: 'box', draw(ctx, P) {
        if (P.length < 3) { seg(ctx, P[0], P[1]); return; }
        const k = (P[1].y - P[0].y) / ((P[1].x - P[0].x) || 1), dy = P[2].y - (P[0].y + k * (P[2].x - P[0].x));
        const a = { x: P[0].x, y: P[0].y + dy }, b = { x: P[1].x, y: P[1].y + dy };
        poly(ctx, [P[0], P[1], b, a], true); fill(ctx, ctx.strokeStyle);
        seg(ctx, P[0], P[1]); seg(ctx, a, b);
        ctx.save(); ctx.setLineDash([4, 4]); ctx.globalAlpha = .7; seg(ctx, mid(P[0], a), mid(P[1], b)); ctx.restore();
      }
    },
    regression: {
      name: 'Regression trend', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        if (ch.mini || !ch.data) { [-5, 0, 5].forEach(o => seg(ctx, { x: P[0].x, y: P[0].y + o }, { x: P[1].x, y: P[1].y + o })); return; }
        let i0 = Math.round(ch.idx(d.pts[0].t)), i1 = Math.round(ch.idx(d.pts[1].t));
        if (i0 > i1) [i0, i1] = [i1, i0];
        i0 = Math.max(0, i0); i1 = Math.min(ch.data.length - 1, i1);
        const n = i1 - i0 + 1; if (n < 2) return;
        let sx = 0, sy = 0, sxy = 0, sxx = 0;
        for (let i = i0; i <= i1; i++) { const x = i - i0, y = ch.data[i].c; sx += x; sy += y; sxy += x * y; sxx += x * x; }
        const m = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), b = (sy - m * sx) / n;
        let sd = 0; for (let i = i0; i <= i1; i++) sd += (ch.data[i].c - (b + m * (i - i0))) ** 2;
        sd = Math.sqrt(sd / n) * 2;
        const X0 = ch.xOf(i0), X1 = ch.xOf(i1), y = (i, o) => ch.yOf(b + m * (i - i0) + o);
        poly(ctx, [{ x: X0, y: y(i0, sd) }, { x: X1, y: y(i1, sd) }, { x: X1, y: y(i1, -sd) }, { x: X0, y: y(i0, -sd) }], true);
        fill(ctx, d.color, 0.1);
        ctx.save(); ctx.strokeStyle = '#f23645'; seg(ctx, { x: X0, y: y(i0, 0) }, { x: X1, y: y(i1, 0) }); ctx.restore();
        seg(ctx, { x: X0, y: y(i0, sd) }, { x: X1, y: y(i1, sd) }); seg(ctx, { x: X0, y: y(i0, -sd) }, { x: X1, y: y(i1, -sd) });
      }
    },
    flattop: {
      name: 'Flat top/bottom', n: 3, hit: 'box', draw(ctx, P) {
        seg(ctx, P[0], P[1]); if (P.length < 3) return;
        const a = { x: P[0].x, y: P[2].y }, b = { x: P[1].x, y: P[2].y };
        poly(ctx, [P[0], P[1], b, a], true); fill(ctx, ctx.strokeStyle); seg(ctx, a, b);
      }
    },
    disjoint: {
      name: 'Disjoint channel', n: 3, hit: 'box', draw(ctx, P) {
        seg(ctx, P[0], P[1]); if (P.length < 3) return;
        const a = { x: P[0].x, y: P[2].y }, b = { x: P[1].x, y: P[2].y - (P[1].y - P[0].y) };
        poly(ctx, [P[0], P[1], b, a], true); fill(ctx, ctx.strokeStyle); seg(ctx, a, b);
      }
    },
    // PITCHFORKS
    pitchfork: Object.assign(fork(P => P[0]), { name: 'Pitchfork' }),
    schiff: Object.assign(fork(P => ({ x: P[0].x, y: (P[0].y + P[1].y) / 2 })), { name: 'Schiff pitchfork' }),
    mschiff: Object.assign(fork(P => mid(P[0], P[1])), { name: 'Modified Schiff pitchfork' }),
    insidefork: Object.assign(fork(P => mid(P[0], mid(P[1], P[2]))), { name: 'Inside pitchfork' }),

    // FIBONACCI
    fibret: {
      name: 'Fib retracement', n: 2, key: 'Alt+F', hit: 'box', draw(ctx, P, d, ch) {
        const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x);
        const L = ch.mini ? [0, 0.5, 1] : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618, 2.618];
        ctx.save(); ctx.setLineDash([4, 4]); ctx.globalAlpha = .6; seg(ctx, P[0], P[1]); ctx.restore();
        fibH(ctx, ch, d, L, lv => P[1].y + (P[0].y - P[1].y) * lv, x0, ch.mini ? x1 : Math.max(x1, x0 + 80));
      }
    },
    fibext: {
      name: 'Trend-based fib extension', n: 3, hit: 'box', draw(ctx, P, d, ch) {
        ctx.save(); ctx.setLineDash([4, 4]); poly(ctx, P); ctx.stroke(); ctx.restore();
        if (P.length < 3) return;
        const dy = P[1].y - P[0].y, x0 = P[2].x, x1 = P[2].x + Math.max(Math.abs(P[1].x - P[0].x), ch.mini ? 6 : 80);
        fibH(ctx, ch, d, ch.mini ? [0, 1] : [0, 0.382, 0.618, 1, 1.272, 1.618, 2, 2.618], lv => P[2].y + dy * lv, x0, x1);
      }
    },
    fibchannel: {
      name: 'Fib channel', n: 3, hit: 'box', draw(ctx, P, d, ch) {
        seg(ctx, P[0], P[1]); if (P.length < 3) return;
        const k = (P[1].y - P[0].y) / ((P[1].x - P[0].x) || 1), dy = P[2].y - (P[0].y + k * (P[2].x - P[0].x));
        const L = ch.mini ? [0, 0.5, 1] : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618];
        L.forEach((lv, i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i];
          const a = { x: P[0].x, y: P[0].y + dy * lv }, b = { x: P[1].x, y: P[1].y + dy * lv };
          seg(ctx, a, b); tag(ctx, String(lv), a.x - 4, a.y, { align: 'right', base: 'middle', color: LVL[i], pad: 2, mini: ch.mini });
        });
      }
    },
    fibtime: {
      name: 'Fib time zone', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const dx = P[1].x - P[0].x;
        [0, 1, 2, 3, 5, 8, 13, 21, 34, 55].forEach((n, i) => {
          const x = P[0].x + dx * n; if (Math.abs(x) > 8000) return;
          ctx.strokeStyle = ch.mini ? d.color : LVL[i % LVL.length];
          seg(ctx, { x, y: 0 }, { x, y: ch.H }); tag(ctx, String(n), x + 3, ch.H - 18, { color: LVL[i % LVL.length], mini: ch.mini });
        });
      }
    },
    fibfan: {
      name: 'Fib speed resistance fan', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1].forEach((lv, i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i];
          const b = { x: P[1].x, y: P[0].y + (P[1].y - P[0].y) * lv };
          const [p, q] = ext(P[0], b, false, true, ch.mini ? 2 : 3000); seg(ctx, p, q);
        });
        ctx.strokeStyle = d.color; ctx.strokeRect(Math.min(P[0].x, P[1].x), Math.min(P[0].y, P[1].y), Math.abs(P[1].x - P[0].x), Math.abs(P[1].y - P[0].y));
      }
    },
    fibcircles: {
      name: 'Fib circles', n: 2, hit: 'circle', draw(ctx, P, d, ch) {
        const r = dist(P[0], P[1]);
        (ch.mini ? [0.5, 1] : [0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.618]).forEach((lv, i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i + 1]; ctx.beginPath(); ctx.arc(P[0].x, P[0].y, r * lv, 0, Math.PI * 2); ctx.stroke();
        });
        ctx.strokeStyle = d.color; ctx.save(); ctx.setLineDash([4, 4]); seg(ctx, P[0], P[1]); ctx.restore();
      }
    },
    fibspiral: {
      name: 'Fib spiral', n: 2, draw(ctx, P, d, ch) {
        const R = dist(P[0], P[1]), a0 = Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x), b = Math.log(1.618) / (Math.PI / 2);
        ctx.beginPath();
        for (let th = -5 * Math.PI; th <= Math.PI * 1.2; th += 0.05) {
          const r = R * Math.exp(b * th), x = P[0].x + r * Math.cos(a0 + th), y = P[0].y + r * Math.sin(a0 + th);
          th === -5 * Math.PI ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke(); seg(ctx, P[0], P[1]);
      }
    },
    fibarcs: {
      name: 'Fib speed resistance arcs', n: 2, hit: 'circle2', draw(ctx, P, d, ch) {
        const r = dist(P[0], P[1]), up = P[0].y > P[1].y;
        (ch.mini ? [0.5, 1] : [0.236, 0.382, 0.5, 0.618, 0.786, 1]).forEach((lv, i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i + 1]; ctx.beginPath();
          ctx.arc(P[1].x, P[1].y, r * lv, up ? 0 : Math.PI, up ? Math.PI : Math.PI * 2); ctx.stroke();
        });
        ctx.strokeStyle = d.color; ctx.save(); ctx.setLineDash([4, 4]); seg(ctx, P[0], P[1]); ctx.restore();
      }
    },
    fibwedge: {
      name: 'Fib wedge', n: 3, draw(ctx, P, d, ch) {
        seg(ctx, P[0], P[1]); if (P.length < 3) return;
        const r = dist(P[0], P[1]), a1 = Math.atan2(P[1].y - P[0].y, P[1].x - P[0].x), a2 = Math.atan2(P[2].y - P[0].y, P[2].x - P[0].x);
        seg(ctx, P[0], { x: P[0].x + r * Math.cos(a2), y: P[0].y + r * Math.sin(a2) });
        (ch.mini ? [0.5, 1] : [0.236, 0.382, 0.5, 0.618, 0.786, 1]).forEach((lv, i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i + 1]; ctx.beginPath(); ctx.arc(P[0].x, P[0].y, r * lv, Math.min(a1, a2), Math.max(a1, a2)); ctx.stroke();
        });
      }
    },
    // GANN
    gannbox: {
      name: 'Gann box', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const x0 = P[0].x, y0 = P[0].y, w = P[1].x - P[0].x, h = P[1].y - P[0].y;
        const L = ch.mini ? [0, 0.5, 1] : [0, 0.25, 0.382, 0.5, 0.618, 0.75, 1];
        L.forEach((lv, i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i];
          seg(ctx, { x: x0 + w * lv, y: y0 }, { x: x0 + w * lv, y: y0 + h }); seg(ctx, { x: x0, y: y0 + h * lv }, { x: x0 + w, y: y0 + h * lv });
          tag(ctx, String(lv), x0 - 3, y0 + h * lv, { align: 'right', base: 'middle', color: LVL[i], pad: 1, mini: ch.mini });
        });
        ctx.strokeStyle = d.color; ctx.globalAlpha = .6; seg(ctx, P[0], P[1]); seg(ctx, { x: x0, y: y0 + h }, { x: x0 + w, y: y0 }); ctx.globalAlpha = 1;
      }
    },
    gannsquare: {
      name: 'Gann square', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const x0 = P[0].x, y0 = P[0].y, w = P[1].x - P[0].x, h = P[1].y - P[0].y;
        ctx.strokeRect(x0, y0, w, h);
        [1 / 3, 2 / 3].forEach(f => { seg(ctx, { x: x0 + w * f, y: y0 }, { x: x0 + w * f, y: y0 + h }); seg(ctx, { x: x0, y: y0 + h * f }, { x: x0 + w, y: y0 + h * f }); });
        ctx.globalAlpha = .7; seg(ctx, P[0], P[1]); seg(ctx, { x: x0, y: y0 + h }, { x: x0 + w, y: y0 });
        [0.5, 1].forEach(f => { ctx.beginPath(); ctx.ellipse(x0, y0 + h, Math.abs(w) * f, Math.abs(h) * f, 0, h > 0 ? -Math.PI / 2 : 0, h > 0 ? 0 : Math.PI / 2, false); ctx.stroke(); });
        ctx.globalAlpha = 1;
      }
    },
    gannfan: {
      name: 'Gann fan', n: 2, draw(ctx, P, d, ch) {
        const dx = P[1].x - P[0].x, dy = P[1].y - P[0].y;
        [[1, 8], [1, 4], [1, 3], [1, 2], [1, 1], [2, 1], [3, 1], [4, 1], [8, 1]].forEach(([a, b], i) => {
          ctx.strokeStyle = ch.mini ? d.color : LVL[i % LVL.length];
          const q = { x: P[0].x + dx * Math.min(1, a / b), y: P[0].y + dy * Math.min(1, b / a) };
          const [, e] = ext(P[0], q, false, true, ch.mini ? 2 : 3000); seg(ctx, P[0], e);
          if (!ch.mini) tag(ctx, `${a}x${b}`, q.x + 4, q.y, { color: LVL[i % LVL.length], base: 'middle', pad: 1 });
        });
      }
    },

    // PATTERNS
    xabcd: Object.assign(pattern(['X', 'A', 'B', 'C', 'D'], { fill: [[0, 1, 2], [2, 3, 4]], ratios: [[0, 1, 2], [1, 2, 3], [2, 3, 4], [0, 1, 4]] }), { name: 'XABCD pattern' }),
    cypher: Object.assign(pattern(['X', 'A', 'B', 'C', 'D'], { fill: [[0, 1, 2], [2, 3, 4]], ratios: [[0, 1, 2], [0, 1, 3], [0, 3, 4]] }), { name: 'Cypher pattern' }),
    headshoulders: Object.assign(pattern(['', 'Left Shoulder', '', 'Head', '', 'Right Shoulder', ''], { fill: [[0, 1, 2], [2, 3, 4], [4, 5, 6]], neck: [2, 4] }), { name: 'Head and shoulders' }),
    abcd: Object.assign(pattern(['A', 'B', 'C', 'D'], { ratios: [[0, 1, 2], [1, 2, 3]] }), { name: 'ABCD pattern' }),
    trianglepat: Object.assign(pattern(['A', 'B', 'C', 'D'], { fill: [[0, 1, 2], [1, 2, 3]], lines: [[0, 2], [1, 3]] }), { name: 'Triangle pattern' }),
    threedrives: Object.assign(pattern(['', '1', '', '2', '', '3', ''], {}), { name: 'Three drives pattern' }),
    elliott5: Object.assign(pattern(['(0)', '(1)', '(2)', '(3)', '(4)', '(5)']), { name: 'Elliott impulse wave (12345)' }),
    elliottabc: Object.assign(pattern(['(0)', '(A)', '(B)', '(C)']), { name: 'Elliott correction wave (ABC)' }),
    elliotttri: Object.assign(pattern(['(0)', '(A)', '(B)', '(C)', '(D)', '(E)']), { name: 'Elliott triangle wave (ABCDE)' }),
    elliottwxy: Object.assign(pattern(['(0)', '(W)', '(X)', '(Y)']), { name: 'Elliott double combo wave (WXY)' }),
    elliottwxyxz: Object.assign(pattern(['(0)', '(W)', '(X)', '(Y)', '(X)', '(Z)']), { name: 'Elliott triple combo wave (WXYXZ)' }),
    cyclic: {
      name: 'Cyclic lines', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const dx = P[1].x - P[0].x || 1;
        for (let k = 0; k < 40; k++) { const x = P[0].x + dx * k; if (x > ch.W + 10 || x < -10) { if (k) break; } seg(ctx, { x, y: 0 }, { x, y: ch.H }); }
      }
    },
    timecycles: {
      name: 'Time cycles', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const dx = Math.abs(P[1].x - P[0].x) || 1, r = dx / 2;
        for (let k = -1; k < 40; k++) {
          const cx = P[0].x + r + dx * k; if (cx - r > ch.W) break;
          ctx.beginPath(); ctx.arc(cx, P[0].y, r, Math.PI, 0); ctx.stroke(); fill(ctx, d.color, 0.06);
        }
      }
    },
    sine: {
      name: 'Sine line', n: 2, draw(ctx, P, d, ch) {
        const hp = (P[1].x - P[0].x) || 1, A = (P[1].y - P[0].y) / 2, cy = (P[0].y + P[1].y) / 2;
        ctx.beginPath();
        for (let x = ch.mini ? 0 : -50; x <= (ch.mini ? 28 : ch.W + 50); x += 2) {
          const y = cy - A * Math.cos(Math.PI * (x - P[0].x) / hp);
          x <= (ch.mini ? 0 : -50) ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    },

    // PROJECTION & MEASURE
    long: Object.assign(position(true), { name: 'Long position' }),
    short: Object.assign(position(false), { name: 'Short position' }),
    forecast: {
      name: 'Forecast', n: 2, draw(ctx, P, d, ch) {
        ctx.save(); ctx.setLineDash([6, 4]); seg(ctx, P[0], P[1]); ctx.restore(); head(ctx, P[0], P[1], ch.mini ? 5 : 10);
        ctx.beginPath(); ctx.arc(P[0].x, P[0].y, ch.mini ? 2 : 4, 0, 7); ctx.fillStyle = d.color; ctx.fill();
        const up = d.pts[1].p >= d.pts[0].p;
        tag(ctx, `${measureText(d, ch, 0, 1)}\n${dur(d.pts[1].t - d.pts[0].t)}`, P[1].x, P[1].y + (up ? -10 : 10),
          { align: 'center', base: up ? 'bottom' : 'top', bg: up ? '#089981' : '#f23645', mini: ch.mini });
      }
    },
    barspattern: {
      name: 'Bars pattern', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        if (ch.mini || !ch.data) { [4, 9, 14, 19, 24].forEach((x, i) => { const y = 20 - i * 3 + (i % 2) * 5; ctx.strokeRect(x - 1.5, y - 5, 3, 8); }); return; }
        let i0 = Math.round(ch.idx(d.pts[0].t)), i1 = Math.round(ch.idx(d.pts[1].t)); if (i0 > i1) [i0, i1] = [i1, i0];
        i0 = Math.max(0, i0); i1 = Math.min(ch.data.length - 1, i1); if (i1 <= i0) return;
        const shift = i1 - i0 + 1, dp = ch.data[i1].c - ch.data[i0].o;
        ctx.save(); ctx.globalAlpha = 0.55; ctx.lineWidth = 1; ctx.setLineDash([]);
        for (let i = i0; i <= i1; i++) {
          const b = ch.data[i], x = ch.xOf(i + shift), w = Math.max(1, ch.barW * 0.6);
          ctx.strokeStyle = ctx.fillStyle = d.color;
          seg(ctx, { x, y: ch.yOf(b.h + dp) }, { x, y: ch.yOf(b.l + dp) });
          const yo = ch.yOf(b.o + dp), yc = ch.yOf(b.c + dp);
          b.c >= b.o ? ctx.strokeRect(x - w / 2, Math.min(yo, yc), w, Math.abs(yc - yo) || 1) : ctx.fillRect(x - w / 2, Math.min(yo, yc), w, Math.abs(yc - yo) || 1);
        }
        ctx.restore();
        ctx.save(); ctx.setLineDash([3, 3]); ctx.globalAlpha = .5; ctx.strokeRect(ch.xOf(i0), Math.min(P[0].y, P[1].y), ch.xOf(i1) - ch.xOf(i0), Math.abs(P[1].y - P[0].y)); ctx.restore();
      }
    },
    ghostfeed: {
      name: 'Ghost feed', n: 'multi', draw(ctx, P, d, ch) {
        ctx.save(); ctx.setLineDash([4, 4]); ctx.globalAlpha = .5; poly(ctx, P); ctx.stroke(); ctx.restore();
        const step = ch.mini ? 5 : Math.max(4, ch.barW);
        ctx.save(); ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.setLineDash([]); let k = 0;
        for (let s = 1; s < P.length; s++) {
          const a = P[s - 1], b = P[s], n = Math.max(1, Math.floor(Math.abs(b.x - a.x) / step));
          for (let j = 0; j < n; j++, k++) {
            const x = a.x + (b.x - a.x) * j / n, y0 = a.y + (b.y - a.y) * j / n, y1 = a.y + (b.y - a.y) * (j + 1) / n;
            const wig = ((k * 7919) % 11 - 5) * (ch.mini ? 0.3 : 1.2), w = step * 0.6;
            ctx.strokeStyle = ctx.fillStyle = y1 < y0 ? '#089981' : '#f23645';
            seg(ctx, { x, y: Math.min(y0, y1) - Math.abs(wig) - 2 }, { x, y: Math.max(y0, y1) + Math.abs(wig) + 2 });
            ctx.fillRect(x - w / 2, Math.min(y0, y1), w, Math.max(1, Math.abs(y1 - y0)));
          }
        }
        ctx.restore();
      }
    },
    avwap: {
      name: 'Anchored VWAP', n: 1, magnet: true, draw(ctx, P, d, ch) {
        if (ch.mini || !ch.data) { ctx.beginPath(); ctx.moveTo(4, 22); ctx.bezierCurveTo(10, 10, 16, 18, 24, 6); ctx.stroke(); return; }
        const i0 = Math.max(0, Math.round(ch.idx(d.pts[0].t))); let pv = 0, vv = 0; ctx.beginPath();
        for (let i = i0; i < ch.data.length; i++) {
          const b = ch.data[i]; pv += (b.h + b.l + b.c) / 3 * b.v; vv += b.v;
          const x = ch.xOf(i), y = ch.yOf(pv / vv); i === i0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.beginPath(); ctx.arc(P[0].x, P[0].y, 4, 0, 7); ctx.fillStyle = d.color; ctx.fill();
        tag(ctx, 'VWAP', P[0].x + 6, P[0].y + 6, { color: d.color });
      }
    },
    volprofile: {
      name: 'Fixed range volume profile', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x);
        if (ch.mini || !ch.data) { [6, 10, 14, 18, 22].forEach((y, i) => { ctx.fillStyle = i === 2 ? '#f23645' : d.color; ctx.fillRect(4, y - 1.5, [8, 14, 20, 11, 6][i], 3); }); return; }
        let i0 = Math.round(ch.idx(d.pts[0].t)), i1 = Math.round(ch.idx(d.pts[1].t)); if (i0 > i1) [i0, i1] = [i1, i0];
        i0 = Math.max(0, i0); i1 = Math.min(ch.data.length - 1, i1); if (i1 <= i0) return;
        let lo = Infinity, hi = -Infinity; for (let i = i0; i <= i1; i++) { lo = Math.min(lo, ch.data[i].l); hi = Math.max(hi, ch.data[i].h); }
        const N = 24, up = new Array(N).fill(0), dn = new Array(N).fill(0), st = (hi - lo) / N || 1;
        for (let i = i0; i <= i1; i++) { const b = ch.data[i], k = Math.min(N - 1, Math.floor(((b.h + b.l) / 2 - lo) / st)); (b.c >= b.o ? up : dn)[k] += b.v; }
        const mx = Math.max(...up.map((u, k) => u + dn[k])) || 1, poc = up.map((u, k) => u + dn[k]).indexOf(mx), W = (ch.xOf(i1) - ch.xOf(i0)) * 0.5;
        const X0 = ch.xOf(i0);
        for (let k = 0; k < N; k++) {
          const yA = ch.yOf(lo + st * (k + 1)), yB = ch.yOf(lo + st * k), h = Math.max(1, yB - yA - 1);
          const wu = up[k] / mx * W, wd = dn[k] / mx * W;
          ctx.fillStyle = 'rgba(8,153,129,.45)'; ctx.fillRect(X0, yA, wu, h);
          ctx.fillStyle = 'rgba(242,54,69,.45)'; ctx.fillRect(X0 + wu, yA, wd, h);
        }
        ctx.save(); ctx.strokeStyle = '#f23645'; const py = ch.yOf(lo + st * (poc + 0.5)); seg(ctx, { x: X0, y: py }, { x: ch.xOf(i1), y: py }); ctx.restore();
        ctx.save(); ctx.setLineDash([3, 3]); ctx.globalAlpha = .4; ctx.strokeRect(X0, ch.yOf(hi), ch.xOf(i1) - X0, ch.yOf(lo) - ch.yOf(hi)); ctx.restore();
        tag(ctx, 'POC ' + ch.fmt(lo + st * (poc + 0.5)), ch.xOf(i1) + 4, py, { base: 'middle', bg: '#f23645' });
        return { x: X0, y: ch.yOf(hi), w: ch.xOf(i1) - X0, h: ch.yOf(lo) - ch.yOf(hi) };
      }
    },
    pricerange: {
      name: 'Price range', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const x0 = Math.min(P[0].x, P[1].x), x1 = Math.max(P[0].x, P[1].x), cx = (x0 + x1) / 2;
        ctx.fillStyle = rgba(d.color, .15); ctx.fillRect(x0, Math.min(P[0].y, P[1].y), x1 - x0, Math.abs(P[1].y - P[0].y));
        seg(ctx, { x: x0, y: P[0].y }, { x: x1, y: P[0].y }); seg(ctx, { x: x0, y: P[1].y }, { x: x1, y: P[1].y });
        seg(ctx, { x: cx, y: P[0].y }, { x: cx, y: P[1].y }); head(ctx, { x: cx, y: P[0].y }, { x: cx, y: P[1].y }, ch.mini ? 4 : 8);
        const up = P[1].y < P[0].y;
        tag(ctx, measureText(d, ch, 0, 1), cx, P[1].y + (up ? -6 : 6), { align: 'center', base: up ? 'bottom' : 'top', bg: d.color, mini: ch.mini });
      }
    },
    daterange: {
      name: 'Date range', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const y0 = Math.min(P[0].y, P[1].y), y1 = Math.max(P[0].y, P[1].y), cy = (y0 + y1) / 2;
        ctx.fillStyle = rgba(d.color, .15); ctx.fillRect(Math.min(P[0].x, P[1].x), y0, Math.abs(P[1].x - P[0].x), y1 - y0);
        seg(ctx, { x: P[0].x, y: y0 }, { x: P[0].x, y: y1 }); seg(ctx, { x: P[1].x, y: y0 }, { x: P[1].x, y: y1 });
        seg(ctx, { x: P[0].x, y: cy }, { x: P[1].x, y: cy }); head(ctx, { x: P[0].x, y: cy }, { x: P[1].x, y: cy }, ch.mini ? 4 : 8);
        let vol = 0;
        if (ch.data) { let a = Math.round(ch.idx(d.pts[0].t)), b = Math.round(ch.idx(d.pts[1].t)); if (a > b) [a, b] = [b, a]; for (let i = Math.max(0, a); i <= Math.min(ch.data.length - 1, b); i++) vol += ch.data[i].v; }
        tag(ctx, `${Math.abs(bars(d, ch, 1))} bar, ${dur(d.pts[1].t - d.pts[0].t)}\nVol ${Math.round(vol).toLocaleString('id-ID')}`, (P[0].x + P[1].x) / 2, y1 + 6, { align: 'center', bg: d.color, mini: ch.mini });
      }
    },
    dprange: {
      name: 'Date and price range', n: 2, hit: 'box', draw(ctx, P, d, ch) {
        const x0 = Math.min(P[0].x, P[1].x), y0 = Math.min(P[0].y, P[1].y), w = Math.abs(P[1].x - P[0].x), h = Math.abs(P[1].y - P[0].y);
        ctx.fillStyle = rgba(d.color, .15); ctx.fillRect(x0, y0, w, h); ctx.strokeRect(x0, y0, w, h);
        seg(ctx, { x: x0 + w / 2, y: P[0].y }, { x: x0 + w / 2, y: P[1].y }); head(ctx, { x: x0 + w / 2, y: P[0].y }, { x: x0 + w / 2, y: P[1].y }, ch.mini ? 4 : 8);
        seg(ctx, { x: P[0].x, y: y0 + h / 2 }, { x: P[1].x, y: y0 + h / 2 }); head(ctx, { x: P[0].x, y: y0 + h / 2 }, { x: P[1].x, y: y0 + h / 2 }, ch.mini ? 4 : 8);
        tag(ctx, `${measureText(d, ch, 0, 1)}\n${Math.abs(bars(d, ch, 1))} bar, ${dur(d.pts[1].t - d.pts[0].t)}`, x0 + w / 2, y0 + h + 6, { align: 'center', bg: d.color, mini: ch.mini });
      }
    },

    // BRUSHES & SHAPES
    brush: { name: 'Brush', n: 'free', draw(ctx, P) { ctx.lineJoin = ctx.lineCap = 'round'; poly(ctx, P); ctx.stroke(); } },
    highlighter: { name: 'Highlighter', n: 'free', style: { width: 14, color: '#ffeb3b' }, draw(ctx, P) { ctx.save(); ctx.globalAlpha = .35; ctx.lineJoin = ctx.lineCap = 'round'; poly(ctx, P); ctx.stroke(); ctx.restore(); } },
    arrow: { name: 'Arrow', n: 2, draw(ctx, P, d, ch) { seg(ctx, P[0], P[1]); head(ctx, P[0], P[1], ch.mini ? 5 : 8 + d.width * 2); } },
    arrowup: { name: 'Arrow mark up', n: 1, hit: 'point', style: { color: '#089981' }, draw(ctx, P, d, ch) { return markArrow(ctx, P[0], -1, d, ch); } },
    arrowdown: { name: 'Arrow mark down', n: 1, hit: 'point', style: { color: '#f23645' }, draw(ctx, P, d, ch) { return markArrow(ctx, P[0], 1, d, ch); } },
    rect: { name: 'Rectangle', n: 2, key: 'Alt+Shift+R', hit: 'box', draw(ctx, P, d) { ctx.beginPath(); ctx.rect(P[0].x, P[0].y, P[1].x - P[0].x, P[1].y - P[0].y); fill(ctx, d.color, .18); ctx.stroke(); } },
    rotrect: {
      name: 'Rotated rectangle', n: 3, hit: 'box', draw(ctx, P, d) {
        if (P.length < 3) { seg(ctx, P[0], P[1]); return; }
        const dx = P[1].x - P[0].x, dy = P[1].y - P[0].y, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
        const h = (P[2].x - P[0].x) * nx + (P[2].y - P[0].y) * ny;
        poly(ctx, [P[0], P[1], { x: P[1].x + nx * h, y: P[1].y + ny * h }, { x: P[0].x + nx * h, y: P[0].y + ny * h }], true); fill(ctx, d.color, .18); ctx.stroke();
      }
    },
    path: { name: 'Path', n: 'multi', draw(ctx, P, d, ch) { poly(ctx, P); ctx.stroke(); if (P.length > 1) head(ctx, P[P.length - 2], P[P.length - 1], ch.mini ? 5 : 10); } },
    circle: { name: 'Circle', n: 2, hit: 'circle', draw(ctx, P, d) { ctx.beginPath(); ctx.arc(P[0].x, P[0].y, dist(P[0], P[1]), 0, 7); fill(ctx, d.color, .18); ctx.stroke(); } },
    ellipse: { name: 'Ellipse', n: 2, hit: 'box', draw(ctx, P, d) { ctx.beginPath(); ctx.ellipse((P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2, Math.abs(P[1].x - P[0].x) / 2, Math.abs(P[1].y - P[0].y) / 2, 0, 0, 7); fill(ctx, d.color, .18); ctx.stroke(); } },
    polyline: { name: 'Polyline', n: 'multi', hit: 'box', draw(ctx, P, d) { poly(ctx, P, P.length > 2); fill(ctx, d.color, .15); ctx.stroke(); } },
    triangle: { name: 'Triangle', n: 3, hit: 'box', draw(ctx, P, d) { poly(ctx, P, true); fill(ctx, d.color, .18); ctx.stroke(); } },
    arc: { name: 'Arc', n: 3, draw(ctx, P, d) { if (P.length < 3) { seg(ctx, P[0], P[1]); return; } ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.quadraticCurveTo(P[2].x, P[2].y, P[1].x, P[1].y); ctx.closePath(); fill(ctx, d.color, .18); ctx.stroke(); } },
    curve: { name: 'Curve', n: 3, draw(ctx, P) { if (P.length < 3) { seg(ctx, P[0], P[1]); return; } ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.quadraticCurveTo(P[2].x, P[2].y, P[1].x, P[1].y); ctx.stroke(); } },
    dcurve: {
      name: 'Double curve', n: 3, draw(ctx, P) {
        if (P.length < 3) { seg(ctx, P[0], P[1]); return; }
        const m = mid(P[0], P[1]), c2 = { x: 2 * m.x - P[2].x, y: 2 * m.y - P[2].y };
        ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.bezierCurveTo(P[2].x, P[2].y, c2.x, c2.y, P[1].x, P[1].y); ctx.stroke();
      }
    },

    // TEXT & ANNOTATION
    text: Object.assign(textTool((ctx, P, d, ch) => ch.mini ? miniT(ctx) : tag(ctx, txt(d), P[0].x, P[0].y, { color: d.color, size: 12 + d.width * 2, base: 'middle', pad: 2 })), { name: 'Text', key: 'Alt+X' }),
    anchoredtext: Object.assign(textTool((ctx, P, d, ch) => ch.mini ? miniT(ctx, true) : tag(ctx, '📌 ' + txt(d), P[0].x, P[0].y, { color: d.color, size: 13, base: 'middle', border: d.color, bg: rgba('#131722', .8) })), { name: 'Anchored text' }),
    note: Object.assign(textTool((ctx, P, d, ch) => {
      ctx.save(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(P[0].x, P[0].y, ch.mini ? 5 : 8, 0, 7); ctx.fillStyle = d.color; ctx.fill(); ctx.restore();
      if (ch.mini) return;
      const r = tag(ctx, txt(d), P[0].x + 12, P[0].y - 10, { bg: rgba(d.color, .9), color: '#fff', size: 12, pad: 7 });
      return { x: P[0].x - 8, y: r.y, w: r.w + 20, h: r.h };
    }), { name: 'Note' }),
    pricenote: Object.assign(textTool((ctx, P, d, ch) => {
      seg(ctx, P[0], P[1]); ctx.beginPath(); ctx.arc(P[0].x, P[0].y, 3, 0, 7); ctx.fill();
      return tag(ctx, `${ch.fmt(d.pts[0].p)}${d.text ? '\n' + d.text : ''}`, P[1].x, P[1].y, { base: 'middle', align: P[1].x < P[0].x ? 'right' : 'left', bg: d.color, mini: ch.mini });
    }, 2), { name: 'Price note', hit: 'poly' }),
    callout: Object.assign(textTool((ctx, P, d, ch) => {
      if (ch.mini) { ctx.strokeRect(8, 4, 16, 10); seg(ctx, { x: 12, y: 14 }, { x: 5, y: 23 }); return; }
      ctx.save(); ctx.font = '12px ' + FONT; const w = ctx.measureText(txt(d)).width + 16; ctx.restore();
      const bx = P[1].x - w / 2, by = P[1].y - 13;
      ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(P[1].x - 6, by + 26); ctx.lineTo(P[1].x + 6, by + 26); ctx.closePath(); ctx.fillStyle = d.color; ctx.fill();
      return tag(ctx, txt(d), bx, by, { bg: d.color, pad: 8, size: 12 });
    }, 2), { name: 'Callout', hit: 'poly' }),
    comment: Object.assign(textTool((ctx, P, d, ch) => {
      if (ch.mini) { rr(ctx, 4, 5, 20, 13, 6); ctx.stroke(); seg(ctx, { x: 8, y: 18 }, { x: 6, y: 23 }); return; }
      const r = tag(ctx, txt(d), P[0].x, P[0].y - 34, { bg: d.color, pad: 8, size: 12, r: 12 });
      ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(P[0].x + 6, r.y + r.h - 1); ctx.lineTo(P[0].x + 16, r.y + r.h - 1); ctx.closePath(); ctx.fillStyle = d.color; ctx.fill();
      return r;
    }), { name: 'Comment' }),
    pricelabel: Object.assign(textTool((ctx, P, d, ch) => {
      if (ch.mini) { poly(ctx, [{ x: 4, y: 14 }, { x: 10, y: 8 }, { x: 24, y: 8 }, { x: 24, y: 20 }, { x: 10, y: 20 }], true); ctx.stroke(); return; }
      const r = tag(ctx, ch.fmt(d.pts[0].p), P[0].x + 10, P[0].y, { base: 'middle', bg: d.color, pad: 5 });
      ctx.beginPath(); ctx.moveTo(P[0].x, P[0].y); ctx.lineTo(r.x, r.y); ctx.lineTo(r.x, r.y + r.h); ctx.closePath(); ctx.fillStyle = d.color; ctx.fill();
      return r;
    }), { name: 'Price label', text: false }),
    signpost: Object.assign(textTool((ctx, P, d, ch) => {
      const top = P[0].y - (ch.mini ? 14 : 60);
      seg(ctx, P[0], { x: P[0].x, y: top });
      if (ch.mini) { ctx.strokeRect(P[0].x - 6, top - 4, 12, 6); return; }
      return tag(ctx, txt(d), P[0].x, top, { align: 'center', base: 'bottom', bg: d.color, pad: 6, size: 12, r: 10 });
    }), { name: 'Signpost' }),
    flag: Object.assign(textTool((ctx, P, d, ch) => {
      const s = ch.mini ? 0.6 : 1, x = P[0].x, y = P[0].y;
      ctx.save(); ctx.setLineDash([]); ctx.lineWidth = 2; seg(ctx, { x, y }, { x, y: y - 26 * s });
      ctx.beginPath(); ctx.moveTo(x, y - 26 * s); ctx.lineTo(x + 18 * s, y - 21 * s); ctx.lineTo(x, y - 15 * s); ctx.closePath(); ctx.fillStyle = d.color; ctx.fill(); ctx.restore();
      return { x: x - 4, y: y - 28, w: 24, h: 30 };
    }), { name: 'Flag mark', text: false }),
    table: Object.assign(textTool((ctx, P, d, ch) => {
      if (ch.mini) { ctx.strokeRect(4, 6, 20, 16); seg(ctx, { x: 4, y: 12 }, { x: 24, y: 12 }); seg(ctx, { x: 14, y: 6 }, { x: 14, y: 22 }); return; }
      const rows = (d.text || 'Level|Harga;Support|-;Resist|-').split(';').map(r => r.split('|'));
      ctx.save(); ctx.setLineDash([]); ctx.font = '12px ' + FONT;
      const cols = Math.max(...rows.map(r => r.length)), cw = [];
      for (let c = 0; c < cols; c++) cw[c] = Math.max(...rows.map(r => ctx.measureText(r[c] || '').width)) + 16;
      const rh = 22, W = cw.reduce((a, b) => a + b, 0), H = rows.length * rh;
      ctx.fillStyle = rgba('#131722', .92); ctx.fillRect(P[0].x, P[0].y, W, H);
      ctx.fillStyle = rgba(d.color, .35); ctx.fillRect(P[0].x, P[0].y, W, rh);
      ctx.strokeStyle = d.color; ctx.lineWidth = 1; ctx.strokeRect(P[0].x, P[0].y, W, H);
      ctx.fillStyle = '#d1d4dc'; ctx.textBaseline = 'middle';
      rows.forEach((r, i) => { let x = P[0].x; r.forEach((cell, c) => { ctx.fillText(cell, x + 8, P[0].y + i * rh + rh / 2); x += cw[c]; }); if (i) seg(ctx, { x: P[0].x, y: P[0].y + i * rh }, { x: P[0].x + W, y: P[0].y + i * rh }); });
      ctx.restore();
      return { x: P[0].x, y: P[0].y, w: W, h: H };
    }), { name: 'Table' }),

    // ICONS
    icon: {
      name: 'Ikon', n: 1, hit: 'point', draw(ctx, P, d, ch) {
        const s = ch.mini ? 16 : 18 + d.width * 6;
        ctx.save(); ctx.font = s + 'px "Segoe UI Emoji", "Apple Color Emoji", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = d.color; ctx.fillText(d.emoji || '⭐', P[0].x, P[0].y); ctx.restore();
        return { x: P[0].x - s / 2, y: P[0].y - s / 2, w: s, h: s };
      }
    },

    // UTILITAS
    ruler: {
      name: 'Measure', n: 2, temp: true, magnet: false, draw(ctx, P, d, ch) {
        const up = P[1].y <= P[0].y, col = up ? '#2962ff' : '#f23645';
        ctx.save(); ctx.strokeStyle = col; ctx.setLineDash([]); ctx.lineWidth = 1;
        const x0 = Math.min(P[0].x, P[1].x), y0 = Math.min(P[0].y, P[1].y);
        ctx.fillStyle = rgba(col, .2); ctx.fillRect(x0, y0, Math.abs(P[1].x - P[0].x), Math.abs(P[1].y - P[0].y));
        seg(ctx, { x: (P[0].x + P[1].x) / 2, y: P[0].y }, { x: (P[0].x + P[1].x) / 2, y: P[1].y }); head(ctx, { x: (P[0].x + P[1].x) / 2, y: P[0].y }, { x: (P[0].x + P[1].x) / 2, y: P[1].y }, 6);
        seg(ctx, { x: P[0].x, y: (P[0].y + P[1].y) / 2 }, { x: P[1].x, y: (P[0].y + P[1].y) / 2 }); head(ctx, { x: P[0].x, y: (P[0].y + P[1].y) / 2 }, { x: P[1].x, y: (P[0].y + P[1].y) / 2 }, 6);
        ctx.restore();
        if (!ch.mini) tag(ctx, `${measureText(d, ch, 0, 1)}\n${bars(d, ch, 1)} bar, ${dur(d.pts[1].t - d.pts[0].t)}`, (P[0].x + P[1].x) / 2, up ? y0 - 6 : y0 + Math.abs(P[1].y - P[0].y) + 6, { align: 'center', base: up ? 'bottom' : 'top', bg: col, size: 12 });
      }
    },
    zoomin: { name: 'Zoom in', n: 2, temp: true, magnet: false, draw(ctx, P) { ctx.save(); ctx.setLineDash([4, 3]); ctx.strokeStyle = '#787b86'; ctx.fillStyle = 'rgba(41,98,255,.1)'; ctx.fillRect(P[0].x, P[0].y, P[1].x - P[0].x, P[1].y - P[0].y); ctx.strokeRect(P[0].x, P[0].y, P[1].x - P[0].x, P[1].y - P[0].y); ctx.restore(); } },
  };

  function markArrow(ctx, p, dir, d, ch) {
    const s = ch.mini ? 0.6 : 1 + d.width * 0.2;
    const pts = [[0, 0], [9, 10 * -dir], [4, 10 * -dir], [4, 22 * -dir], [-4, 22 * -dir], [-4, 10 * -dir], [-9, 10 * -dir]].map(([x, y]) => ({ x: p.x + x * s, y: p.y + y * s }));
    ctx.save(); ctx.setLineDash([]); poly(ctx, pts, true); ctx.fillStyle = d.color; ctx.fill(); ctx.restore();
    return { x: p.x - 10 * s, y: Math.min(p.y, p.y - 22 * s * dir), w: 20 * s, h: 22 * s };
  }
  function miniT(ctx, box) {
    ctx.save(); ctx.font = 'bold 18px ' + FONT; ctx.fillStyle = ctx.strokeStyle; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('T', 14, 15); if (box) { ctx.lineWidth = 1; ctx.strokeRect(5, 4, 18, 20); } ctx.restore();
  }

  // ---------- grup toolbar ----------
  const EMOJI = ['😀', '😎', '🤔', '😱', '🚀', '🔥', '💰', '💎', '📈', '📉', '🐂', '🐻', '⚠️', '✅', '❌', '⭐', '🎯', '⏰', '🔔', '💡', '👀', '👍', '👎', '🏁', '⬆️', '⬇️', '➡️', '⬅️', '❤️', '💔', '⚡', '🌙'];
  const GROUPS = [
    { id: 'cursor', icon: 'cross', title: 'Kursor', sections: [{ title: 'KURSOR', items: [['cross', 'Cross'], ['dot', 'Dot'], ['arrowc', 'Arrow'], ['eraser', 'Eraser']] }] },
    {
      id: 'lines', icon: 'trend', title: 'Alat garis', sections: [
        { title: 'LINES', items: ['trendline', 'ray', 'infoline', 'extended', 'trendangle', 'hline', 'hray', 'vline', 'crossline'] },
        { title: 'CHANNELS', items: ['parallel', 'regression', 'flattop', 'disjoint'] },
        { title: 'PITCHFORKS', items: ['pitchfork', 'schiff', 'mschiff', 'insidefork'] }]
    },
    {
      id: 'fib', icon: 'fib', title: 'Fibonacci & Gann', sections: [
        { title: 'FIBONACCI', items: ['fibret', 'fibext', 'fibchannel', 'fibtime', 'fibfan', 'fibcircles', 'fibspiral', 'fibarcs', 'fibwedge'] },
        { title: 'GANN', items: ['gannbox', 'gannsquare', 'gannfan'] }]
    },
    {
      id: 'patterns', icon: 'pattern', title: 'Pola', sections: [
        { title: 'CHART PATTERNS', items: ['xabcd', 'cypher', 'headshoulders', 'abcd', 'trianglepat', 'threedrives'] },
        { title: 'ELLIOTT WAVES', items: ['elliott5', 'elliottabc', 'elliotttri', 'elliottwxy', 'elliottwxyxz'] },
        { title: 'CYCLES', items: ['cyclic', 'timecycles', 'sine'] }]
    },
    {
      id: 'forecast', icon: 'forecast', title: 'Prediksi & alat ukur', sections: [
        { title: 'PROJECTION', items: ['long', 'short', 'forecast', 'barspattern', 'ghostfeed'] },
        { title: 'VOLUME-BASED', items: ['avwap', 'volprofile'] },
        { title: 'MEASURERS', items: ['pricerange', 'daterange', 'dprange'] }]
    },
    {
      id: 'shapes', icon: 'brush', title: 'Bentuk & kuas', sections: [
        { title: 'BRUSHES', items: ['brush', 'highlighter'] },
        { title: 'ARROWS', items: ['arrow', 'arrowup', 'arrowdown'] },
        { title: 'SHAPES', items: ['rect', 'rotrect', 'path', 'circle', 'ellipse', 'polyline', 'triangle', 'arc', 'curve', 'dcurve'] }]
    },
    {
      id: 'text', icon: 'text', title: 'Teks & anotasi', sections: [
        { title: 'TEXT & NOTES', items: ['text', 'anchoredtext', 'note', 'pricenote', 'callout', 'comment', 'pricelabel', 'signpost', 'flag', 'table'] }]
    },
    { id: 'icons', icon: 'smile', title: 'Ikon', emoji: EMOJI },
    { sep: true },
    { id: 'measure', icon: 'ruler', title: 'Ukur (Shift + klik)', single: 'ruler' },
    { id: 'zoom', icon: 'zoom', title: 'Zoom', sections: [{ title: 'ZOOM', items: [['zoomin', 'Zoom in (seret area)'], ['@zoomout', 'Zoom out'], ['@reset', 'Reset tampilan chart']] }] },
    { sep: true },
    { id: 'magnet', icon: 'magnet', title: 'Magnet', toggle: 'magnet', sections: [{ title: 'MAGNET', items: [['@magnet1', 'Weak magnet'], ['@magnet2', 'Strong magnet']] }] },
    { id: 'stay', icon: 'pencilLock', title: 'Tetap di mode gambar', toggle: 'stay' },
    { id: 'lock', icon: 'lock', title: 'Kunci semua gambar', toggle: 'lockAll' },
    { id: 'hide', icon: 'eye', title: 'Sembunyikan', sections: [{ title: 'SEMBUNYIKAN', items: [['@hideDrawings', 'Sembunyikan gambar'], ['@hideIndicators', 'Sembunyikan indikator'], ['@hidePositions', 'Sembunyikan posisi & order'], ['@hideAll', 'Sembunyikan semua']] }] },
    { sep: true },
    { id: 'remove', icon: 'trash', title: 'Hapus', sections: [{ title: 'HAPUS', items: [['@removeDrawings', 'Hapus semua gambar'], ['@removeIndicators', 'Hapus semua indikator'], ['@removeAll', 'Hapus gambar & indikator']] }] },
    { id: 'more', icon: 'dots', title: 'Lainnya (lebih dari TradingView)', sections: [{ title: 'EKSTRA', items: [['@sync', 'Sinkron gambar antar-timeframe'], ['@favbar', 'Tampilkan bar favorit'], ['@objtree', 'Pohon objek (daftar gambar)'], ['@shortcuts', 'Daftar shortcut keyboard']] }] },
  ];

  // Ikon SVG grup (garis tipis ala TradingView)
  const SVG = {
    cross: '<path d="M14 3v9M14 16v9M3 14h9M16 14h9"/>',
    dot: '<circle cx="14" cy="14" r="2.5" fill="currentColor"/>',
    arrowc: '<path d="M9 5l12 9-6 1 3 6-2 1-3-6-4 4z"/>',
    eraser: '<path d="M11 22l-5-5 10-10 7 7-8 8zM6 22h16M10 13l6 6"/>',
    trend: '<path d="M6 22L22 6"/><circle cx="6" cy="22" r="2"/><circle cx="22" cy="6" r="2"/>',
    fib: '<path d="M4 7h20M4 12h20M4 17h20M4 22h20"/><circle cx="8" cy="7" r="1.6"/><circle cx="20" cy="22" r="1.6"/>',
    pattern: '<path d="M4 20l5-13 5 9 5-11 5 15M9 7l10-2M4 20l20-0"/>',
    forecast: '<path d="M5 6h3M5 10h10M5 14h6M5 18h12M5 22h8"/><path d="M19 9l4 4-4 4"/>',
    brush: '<path d="M4 22c3 0 4-2 4-4 0-2 2-3 3-2s1 3-1 4M11 16l11-11"/>',
    text: '<path d="M7 6h14M14 6v17M11 23h6"/>',
    smile: '<circle cx="14" cy="14" r="10"/><path d="M10 16.5c2 2.5 6 2.5 8 0"/><circle cx="10.5" cy="11.5" r="1" fill="currentColor"/><circle cx="17.5" cy="11.5" r="1" fill="currentColor"/>',
    ruler: '<path d="M4 18L18 4l6 6L10 24z"/><path d="M8 14l2 2M11 11l3 3M14 8l2 2M17 5l2 2"/>',
    zoom: '<circle cx="12" cy="12" r="7"/><path d="M17 17l6 6M12 9v6M9 12h6"/>',
    magnet: '<path d="M7 5v9a7 7 0 0014 0V5h-4v9a3 3 0 01-6 0V5z"/><path d="M7 9h4M17 9h4"/>',
    pencilLock: '<path d="M5 23l1-5L18 6l4 4L10 22z"/><rect x="17" y="18" width="8" height="6" rx="1"/><path d="M19 18v-2a2 2 0 014 0v2"/>',
    lock: '<rect x="7" y="13" width="14" height="11" rx="2"/><path d="M10 13V9a4 4 0 018 0"/>',
    lockC: '<rect x="7" y="13" width="14" height="11" rx="2"/><path d="M10 13V9a4 4 0 018 0v4"/>',
    eye: '<path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><circle cx="14" cy="14" r="3"/>',
    eyeOff: '<path d="M3 14s4-7 11-7 11 7 11 7-4 7-11 7S3 14 3 14z"/><path d="M5 23L23 5"/>',
    trash: '<path d="M6 8h16M11 8V5h6v3M8 8l1 16h10l1-16M12 12v8M16 12v8"/>',
    dots: '<circle cx="7" cy="14" r="1.5" fill="currentColor"/><circle cx="14" cy="14" r="1.5" fill="currentColor"/><circle cx="21" cy="14" r="1.5" fill="currentColor"/>',
    star: '<path d="M14 4l3 6.5 7 .8-5.2 4.8 1.4 7L14 19.6 7.8 23l1.4-7L4 11.3l7-.8z"/>',
  };
  const svg = (k, s = 28) => `<svg viewBox="0 0 28 28" width="${s}" height="${s}" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${SVG[k] || ''}</svg>`;

  // Ikon mini tiap alat = hasil render alat itu sendiri pada kanvas 28x28
  const MINI_PTS = {
    1: [[14, 16]], 2: [[5, 22], [23, 6]], 3: [[5, 20], [14, 7], [23, 16]], 4: [[3, 20], [10, 8], [17, 18], [25, 5]],
    5: [[3, 18], [8, 6], [14, 14], [19, 8], [25, 22]], 6: [[3, 22], [7, 14], [11, 18], [17, 5], [21, 12], [25, 6]],
    7: [[2, 22], [6, 13], [10, 18], [14, 5], [18, 18], [22, 13], [26, 22]],
  };
  function miniIcon(id, color) {
    const cv = document.createElement('canvas'), dpr = window.devicePixelRatio || 1;
    cv.width = cv.height = 28 * dpr; cv.style.width = cv.style.height = '28px';
    const ctx = cv.getContext('2d'); ctx.scale(dpr, dpr);
    const spec = T[id]; if (!spec) return cv;
    let n = spec.n; if (n === 'free') n = 'free'; if (n === 'multi') n = 4;
    let P = n === 'free' ? Array.from({ length: 12 }, (_, i) => ({ x: 4 + i * 2, y: 16 + Math.sin(i / 1.6) * 7 })) : (MINI_PTS[n] || MINI_PTS[2]).map(([x, y]) => ({ x, y }));
    if (id === 'long') P = [{ x: 5, y: 15 }, { x: 23, y: 5 }, { x: 23, y: 21 }];
    if (id === 'short') P = [{ x: 5, y: 13 }, { x: 23, y: 23 }, { x: 23, y: 7 }];
    if (['hline', 'hray', 'vline', 'crossline'].includes(id)) P = [{ x: 8, y: 14 }];
    if (['text', 'anchoredtext', 'callout', 'comment', 'pricelabel', 'table'].includes(id)) P = [{ x: 6, y: 20 }, { x: 18, y: 8 }];
    if (id === 'signpost') P = [{ x: 14, y: 24 }];
    if (id === 'flag') P = [{ x: 9, y: 25 }];
    if (id === 'note') P = [{ x: 14, y: 14 }];
    if (id === 'icon') P = [{ x: 14, y: 15 }];
    const ch = { mini: true, W: 28, H: 28, data: null, fmt: () => '', pips: () => 0, pOf: y => y, yOf: p => p, xOf: i => i, idx: t => t, tfMs: 1, barW: 3, risk: () => ({ lot: 0, usd: 0, pct: 0 }) };
    const d = { tool: id, color: color || '#b2b5be', width: 1, pts: P.map(p => ({ t: p.x, p: p.y })), text: '' };
    ctx.strokeStyle = d.color; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    try { spec.draw(ctx, P, d, ch); } catch (e) { /* abaikan */ }
    return cv;
  }

  window.TOOLS = T;
  window.TOOL_GROUPS = GROUPS;
  window.TOOL_UTIL = { rgba, svg, miniIcon, tag, rr, FONT, EMOJI };
})();
