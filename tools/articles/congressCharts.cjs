// ═══════════════════════════════════════════════════════════════════════════
// Grafici per gli articoli sul congresso a LISTE (dal 7 dicembre 2026).
//
// Perché esiste: il congresso non si elegge più per candidato (`type:
// 'congress'`) ma per lista di partito (`type: 'congressList'`), e la Political
// View di WarEra+ non lo conosce ancora: filtra `e.type === 'congress'` e quindi
// non mostra il Parlamento di dicembre. Finché non lo impara, gli screenshot
// del tool non servono e README (sezione "Screenshot e grafici") autorizza il
// ripiego: un grafico nello stile di WarEra+ (sfondo #0b0e14, oro, Playfair
// Display) con i dati verificati, dichiarato come tale nella didascalia.
//
// Produce pagine HTML statiche (nessuna dipendenza) che si fotografano con
// Edge headless: `msedge --headless=new --screenshot=… --window-size=W,H
// --force-device-scale-factor=1.5 file:///…`.
//
// Input: il modello di `model.json` (una voce per nazione, vedi
// congressModel.js). Uscita: un .html per grafico in `outDir`, più la lista
// `{file, w, h}` stampata a video per lo script di scatto.
// ═══════════════════════════════════════════════════════════════════════════
'use strict';
const fs = require('fs');
const path = require('path');

const PALETTE = ['#e0b84a', '#4aa3df', '#e2574c', '#5dbb63', '#a77bd6', '#f08a3c', '#3fc1c9', '#e56fa8', '#9fb35a', '#7f8fa6', '#c78f62', '#b8c4d6'];
const NOSEAT = '#4b5263';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const trunc = (s, n) => { s = String(s || '?'); const a = [...s]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : s; };
const flagImg = (m) => `<img src="https://flagcdn.com/w80/${m.k.toLowerCase()}.png" style="height:26px;border-radius:3px;vertical-align:-3px;margin-right:6px">`;
const fmt = (n) => Number(n).toLocaleString('en-US');

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Playfair+Display:wght@600;700&family=Inter:wght@400;500;600;700&display=swap');
*{box-sizing:border-box;margin:0;padding:0}
body{background:#0b0e14;color:#e6e1d3;font-family:'Inter','Segoe UI',system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.card{background:linear-gradient(180deg,#10141d 0%,#0b0e14 100%);border:1px solid #2a2f3d;border-radius:14px;padding:26px 30px 20px;position:relative;overflow:hidden}
h1{font-family:'Playfair Display',Georgia,serif;font-weight:700;font-size:34px;color:#e0b84a;letter-spacing:.2px}
.sub{color:#9aa1b2;font-size:15px;margin-top:6px}
.sub b{color:#e6e1d3;font-weight:600}
.row{display:grid;grid-template-columns:18px 1fr 66px 150px 56px 64px;align-items:center;gap:10px;height:40px;border-bottom:1px solid #1c212d}
.narrow .row{grid-template-columns:18px 1fr 48px 70px 54px 38px;gap:8px}
.narrow .nm small{display:none}
.row.head{height:26px;color:#6f7789;font-size:11px;text-transform:uppercase;letter-spacing:.9px;border-bottom:1px solid #2a2f3d}
.sw{width:14px;height:14px;border-radius:4px}
.nm{font-size:15px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;direction:ltr}
.nm small{color:#6f7789;font-weight:400;margin-left:6px;font-size:12px}
.num{text-align:right;font-variant-numeric:tabular-nums;font-size:15px;color:#cfd3dd}
.bar{height:9px;background:#1a1f2b;border-radius:5px;overflow:hidden}
.bar i{display:block;height:100%;border-radius:5px}
.seats{text-align:right;font-family:'Playfair Display',Georgia,serif;font-size:24px;font-weight:700;color:#f3ecd6;font-variant-numeric:tabular-nums}
.was{text-align:right;font-size:13px;color:#6f7789;font-variant-numeric:tabular-nums}
.foot{display:flex;justify-content:space-between;color:#6f7789;font-size:12px;margin-top:12px}
.foot b{color:#e0b84a;font-weight:600}
.none{color:#8a91a3;font-size:13px;padding-top:10px}
`;

// ── emiciclo ────────────────────────────────────────────────────────────────
// Righe concentriche con i posti ripartiti in proporzione al raggio, poi tutti
// i posti ordinati per angolo e colorati partito per partito da sinistra.
function hemicycle(seatsByList, total, size) {
  const R = total <= 12 ? 2 : total <= 28 ? 3 : 4;
  const cx = size / 2, cy = size / 2 + 6, rOut = size / 2 - 34, rIn = rOut * (total <= 12 ? 0.55 : 0.5);
  const radii = Array.from({ length: R }, (_, i) => (R === 1 ? rOut : rIn + (rOut - rIn) * i / (R - 1)));
  const sum = radii.reduce((a, x) => a + x, 0);
  let per = radii.map((r) => Math.floor(total * r / sum));
  let left = total - per.reduce((a, x) => a + x, 0);
  for (let i = R - 1; left > 0; i = (i - 1 + R) % R) { per[i]++; left--; }
  const seats = [];
  radii.forEach((r, j) => {
    const n = per[j];
    for (let k = 0; k < n; k++) {
      const a = Math.PI - (n === 1 ? Math.PI / 2 : (Math.PI * k) / (n - 1));
      seats.push({ a, x: cx + r * Math.cos(a), y: cy - r * Math.sin(a), r });
    }
  });
  seats.sort((p, q) => q.a - p.a || p.r - q.r);
  const gap = R > 1 ? (rOut - rIn) / (R - 1) : rOut;
  const arc = Math.min(...radii.map((r, j) => (per[j] > 1 ? (Math.PI * r) / (per[j] - 1) : 999)));
  const dot = Math.max(5, Math.min(22, Math.min(gap, arc) * 0.46));
  let idx = 0;
  const circles = [];
  seatsByList.forEach((l) => {
    for (let s = 0; s < l.seats; s++) {
      const p = seats[idx++];
      if (!p) break;
      circles.push(`<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${dot.toFixed(1)}" fill="${l.color}"/>`);
    }
  });
  return `<svg width="${size}" height="${size / 2 + 40}" viewBox="0 0 ${size} ${size / 2 + 40}">${circles.join('')}
    <text x="${cx}" y="${cy - 18}" text-anchor="middle" font-family="Playfair Display,Georgia,serif" font-size="${Math.round(size / 7.5)}" font-weight="700" fill="#f3ecd6">${total}</text>
    <text x="${cx}" y="${cy + 4}" text-anchor="middle" font-family="Inter,sans-serif" font-size="14" letter-spacing="2" fill="#8a91a3">SEATS</text></svg>`;
}

// ── scheda di una nazione ───────────────────────────────────────────────────
function lists(m) {
  const withSeats = m.lists.filter((l) => l.seats > 0);
  withSeats.forEach((l, i) => { l.color = PALETTE[i % PALETTE.length]; });
  return withSeats;
}
function card(m, width, maxRows) {
  const ws = lists(m);
  const shown = ws.slice(0, maxRows);
  const more = ws.slice(maxRows);
  const nos = m.lists.filter((l) => l.seats === 0);
  const nosVotes = nos.reduce((a, l) => a + l.votes, 0);
  const top = Math.max(...m.lists.map((l) => l.votes));
  const rows = shown.map((l) => `
    <div class="row"><div class="sw" style="background:${l.color}"></div>
      <div class="nm"><bdi>${esc(trunc(l.name, 34))}</bdi><small>${l.names} on list</small></div>
      <div class="num">${fmt(l.votes)}</div>
      <div class="bar"><i style="width:${(100 * l.votes / top).toFixed(1)}%;background:${l.color}"></i></div>
      <div class="num">${l.share.toFixed(1)}%</div>
      <div class="seats">${l.seats}</div></div>`).join('');
  const moreRow = more.length ? `<div class="row"><div class="sw" style="background:#7f8fa6"></div><div class="nm">${more.length} more lists with seats<small>${more.reduce((a, l) => a + l.seats, 0)} seats</small></div><div class="num">${fmt(more.reduce((a, l) => a + l.votes, 0))}</div><div></div><div class="num">${(more.reduce((a, l) => a + l.share, 0)).toFixed(1)}%</div><div class="seats">${more.reduce((a, l) => a + l.seats, 0)}</div></div>` : '';
  const noneLine = nos.length ? `<div class="none">${nos.length} list${nos.length > 1 ? 's' : ''} won no seat: ${fmt(nosVotes)} vote${nosVotes === 1 ? "" : "s"} (${(100 * nosVotes / m.votes).toFixed(1)}% of the ballot)</div>` : `<div class="none">Every list on the ballot won a seat</div>`;
  const size = width >= 1300 ? 520 : 380;
  const hemi = hemicycle(ws.map((l) => ({ seats: l.seats, color: l.color })), m.seats, size);
  return `<div class="card${width < 1300 ? " narrow" : ""}" style="width:${width}px">
    <h1>${flagImg(m)} ${esc(m.name)} <span style="color:#6f7789;font-weight:600;font-size:22px">- Congress, 7 December 2026</span></h1>
    <div class="sub"><b>${fmt(m.votes)}</b> votes · <b>${m.seats}</b> seats · <b>${m.lists.length}</b> list${m.lists.length > 1 ? 's' : ''} · effective number of parties <b>${m.enpSeats.toFixed(2)}</b></div>
    <div style="display:flex;gap:26px;margin-top:14px;align-items:center">
      <div style="flex:0 0 ${size}px;width:${size}px">${hemi}</div>
      <div style="flex:1;min-width:0">
        <div class="row head"><div></div><div>List</div><div class="num">Votes</div><div></div><div class="num">Share</div><div class="num">Seats</div></div>
        ${rows}${moreRow}${noneLine}
      </div>
    </div>
    <div class="foot"><span>Seats by the D'Hondt method, capped by the number of names on each list</span><span><b>WarEra+</b> · wareraplus.vercel.app</span></div>
  </div>`;
}
function page(inner, w, h) {
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}body{width:${w}px;height:${h}px;padding:0}</style></head><body>${inner}</body></html>`;
}

// ── panoramica delle dodici camere ──────────────────────────────────────────
function overview(models) {
  const W = 1500, rowH = 52;
  const rows = models.map((m) => {
    const ws = lists(m);
    const segs = ws.map((l) => `<div title="${esc(l.name)}" style="width:${(100 * l.seats / m.seats).toFixed(2)}%;background:${l.color};${l.id === m.winParty ? 'outline:2px solid #fff;outline-offset:-2px;' : ''}"></div>`).join('');
    const pr = ws.find((l) => l.id === m.winParty);
    return `<div style="display:grid;grid-template-columns:200px 1fr 90px 90px;gap:16px;align-items:center;height:${rowH}px;border-bottom:1px solid #1c212d">
      <div style="font-size:17px;font-weight:600">${flagImg(m)} ${esc(m.name)}</div>
      <div style="display:flex;height:26px;border-radius:6px;overflow:hidden;gap:2px">${segs}</div>
      <div class="num" style="font-size:16px">${m.seats} <span style="color:#6f7789;font-size:12px">seats</span></div>
      <div class="num" style="font-size:16px">${m.turnout.toFixed(1)}%<span style="color:#6f7789;font-size:12px"> voted</span></div></div>`;
  }).join('');
  const h = 190 + rowH * models.length;
  const inner = `<div class="card" style="width:${W}px;height:${h}px">
    <h1>The twelve congresses of 7 December 2026</h1>
    <div class="sub">Share of seats by list, largest first. A white outline marks the list that holds the presidency since 3 December. Right: votes cast as a share of today's active citizens.</div>
    <div style="margin-top:16px">${rows}</div>
    <div class="foot"><span>First congresses elected by party lists · seats by D'Hondt</span><span><b>WarEra+</b> · wareraplus.vercel.app</span></div></div>`;
  return { html: page(inner, W, h), w: W, h };
}

// ── il partito del presidente: voti per presidente → voti di lista ─────────
function carryOver(models) {
  const W = 1500, rowH = 50;
  const data = models.map((m) => {
    const l = m.lists.find((x) => x.id === m.winParty);
    return { m, pres: l ? l.presVotes : 0, list: l ? l.votes : 0, seats: l ? l.seats : 0 };
  }).sort((a, b) => (b.list / (b.pres || 1)) - (a.list / (a.pres || 1)));
  const max = Math.max(...data.flatMap((d) => [d.pres, d.list]));
  const rows = data.map((d) => `<div style="display:grid;grid-template-columns:200px 1fr 130px;gap:16px;align-items:center;height:${rowH}px;border-bottom:1px solid #1c212d">
      <div style="font-size:17px;font-weight:600">${flagImg(d.m)} ${esc(d.m.name)}</div>
      <div>
        <div style="display:flex;align-items:center;gap:8px;height:18px"><div style="height:12px;width:${(82 * d.pres / max).toFixed(1)}%;background:#7f8fa6;border-radius:4px"></div><span class="num" style="font-size:13px;color:#9aa1b2">${d.pres}</span></div>
        <div style="display:flex;align-items:center;gap:8px;height:18px"><div style="height:12px;width:${(82 * d.list / max).toFixed(1)}%;background:#e0b84a;border-radius:4px"></div><span class="num" style="font-size:13px;color:#e0b84a">${d.list}</span></div>
      </div>
      <div class="num" style="font-size:15px">${d.pres ? Math.round(100 * d.list / d.pres) : '-'}% <span style="color:#6f7789;font-size:12px">· ${d.seats}/${d.m.seats} seats</span></div></div>`).join('');
  const h = 215 + rowH * models.length;
  const inner = `<div class="card" style="width:${W}px;height:${h}px">
    <h1>The president's party: from the presidency to the chamber</h1>
    <div class="sub"><span style="color:#7f8fa6">■</span> votes for its presidential candidates on 3 December &nbsp; <span style="color:#e0b84a">■</span> votes for its list on 7 December. Right: list votes as a share of presidential votes, and seats won.</div>
    <div style="margin-top:16px">${rows}</div>
    <div class="foot"><span>Presidential and list votes counted by party, from the WarEra election archive</span><span><b>WarEra+</b> · wareraplus.vercel.app</span></div></div>`;
  return { html: page(inner, W, h), w: W, h };
}

// ── generazione ─────────────────────────────────────────────────────────────
function build(models, outDir, full, short) {
  fs.mkdirSync(outDir, { recursive: true });
  const out = [];
  const put = (name, html, w, h) => { const f = path.join(outDir, name + '.html'); fs.writeFileSync(f, html); out.push({ file: f, name, w, h }); };
  const by = Object.fromEntries(models.map((m) => [m.k, m]));
  for (const k of full) {
    const m = by[k]; const rows = Math.min(9, m.lists.filter((l) => l.seats > 0).length);
        const H = Math.max(440, 214 + rows * 40);
    put(`congress-${k}`, page(card(m, 1400, 9), 1400, H), 1400, H);
  }
  // collage delle sezioni brevi: schede strette, due colonne
  const sh = short.map((k) => by[k]);
  const cw = 980, ch = 455;
  const cells = sh.map((m) => card(m, cw, 6)).join('');
  const rowsN = Math.ceil(sh.length / 2);
  const H = rowsN * (ch + 20) + 20;
  put('congress-short', page(`<div style="display:grid;grid-template-columns:${cw}px ${cw}px;gap:20px;padding:10px;width:${cw * 2 + 40}px">${cells}</div>`, cw * 2 + 40, H), cw * 2 + 40, H);
  const ov = overview(models.filter((m) => true).sort((a, b) => b.pop - a.pop));
  put('overview', ov.html, ov.w, ov.h);
  const co = carryOver(models);
  put('carryover', co.html, co.w, co.h);
  return out;
}

module.exports = { build, PALETTE };

if (require.main === module) {
  const [, , modelPath, outDir] = process.argv;
  const M = JSON.parse(fs.readFileSync(modelPath, 'utf8'));
  const models = Object.values(M);
  const full = ['DZ', 'MA', 'DE', 'PT', 'NL', 'SE', 'IT'];
  const short = ['LT', 'EG', 'IQ', 'SY', 'MV'];
  console.log(JSON.stringify(build(models, outDir, full, short)));
}
