/* ══════════════════════════════════════════════════════════════
   WarEra+ — i nomi distesi sui territori
   (src/diplomacy/territoryNames.js, dal 2026-12-26)
   ══════════════════════════════════════════════════════════════
   Richiesta dell'utente, sul modello della nuova mappa del gioco: il nome
   segue la forma del territorio, grande quanto ci sta, curvo e spaziato,
   e ogni pezzo staccato ha il suo. Prima erano etichette di misura fissa
   sopra la capitale, con la bandiera (labels.js, ancora lì per le viste
   che scrivono un numero sotto il nome e per chi spegne l'interruttore
   «Nomi lungo i territori»).

   ── COME SI TROVA IL POSTO ─────────────────────────────────────────────
   1. TERRITORI: regioni dello stesso padrone unite da un confine di terra
      (archi condivisi del topojson, non i `neighbors` del gioco, che
      contano anche il mare).
   2. SAGOMA: ogni territorio si riempie in un quadratino di 80 px.
   3. Per undici inclinazioni si guarda, colonna per colonna, dove passa il
      tratto pieno più alto: i punti di mezzo sono la spina, ci si adatta
      una parabola, e l'altezza libera lungo la parabola dice quanto può
      essere grande il testo. Vince la misura più grande, con una
      preferenza per l'orizzontale.
   Il risultato è una curva in coordinate di mondo: si calcola una volta per
   sagoma e resta in memoria, poi ogni fotogramma la proietta soltanto.

   ── ALLEANZE ───────────────────────────────────────────────────────────
   Nelle viste per alleanza (mappa di oggi e time machine), da lontano il
   padrone di una regione è l'alleanza: i territori dei membri si uniscono e
   portano il suo nome. Avvicinandosi tornano le nazioni.
   ══════════════════════════════════════════════════════════════ */

import * as topojson from 'topojson-client';
import { state } from './state.js';
import { animationsOn } from '../shared/motion.js';

const SIDE = 80;                       // px della sagoma
const ANGLES = [0, 13, -13, 26, -26, 39, -39, 52, -52, 65, -65].map(a => a * Math.PI / 180);
const CAP = 0.72;                      // altezza di una maiuscola rispetto al corpo
const MAX_TRACK = 2.6;                 // quanto si può allargare il nome rispetto al naturale
export const GROUPS_UNTIL = 3.6;       // zoom oltre il quale un'alleanza lascia il posto alle sue nazioni

const _mx = lng => (lng + 180) / 360;
function _my(lat) {
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180);
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
}

// ══════════════════ GEOMETRIA ══════════════════
let _geo = null, _polys = null, _near = null;

/** I poligoni di ogni regione in coordinate di mondo, e chi confina con chi. */
function _prepare() {
  if (_geo === state.baseGeoJSON && _polys) return;
  _geo = state.baseGeoJSON;
  _shapes.clear();
  _polys = new Map();
  for (const f of _geo.features) {
    const rid = f.properties?.regionId;
    if (!rid || !f.geometry) continue;
    const list = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    _polys.set(rid, list.map(([ring]) => {
      const pts = new Float64Array(ring.length * 2);
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      ring.forEach(([lng, lat], i) => {
        const x = pts[i * 2] = _mx(lng), y = pts[i * 2 + 1] = _my(lat);
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      });
      return { pts, x0, x1, y0, y1, box: (x1 - x0) * (y1 - y0) };
    }));
  }
  const geoms = state.mapDataGlobal?.map?.objects?.regions?.geometries || [];
  const ids = geoms.map(g => g.properties?.regionId);
  _near = new Map();
  topojson.neighbors(geoms).forEach((l, i) => { if (ids[i]) _near.set(ids[i], l.map(j => ids[j]).filter(Boolean)); });
}

let _pen = null;
/** Sagoma del territorio: { mask, x0, y0, k } — k = pixel per unità di mondo. */
function _mask(rids) {
  const polys = rids.flatMap(r => _polys.get(r) || []);
  if (!polys.length) return null;
  const big = polys.reduce((a, b) => (b.box > a.box ? b : a));
  const cx = (big.x0 + big.x1) / 2;
  // Le isolette lontane allargherebbero il quadro fino a non vedere più il resto.
  // A cavallo dell'antimeridiano un pezzo sta dall'altra parte del mondo: si riporta vicino.
  const use = polys.filter(p => p.box > big.box * 0.004)
    .map(p => ({ p, dx: Math.round(cx - (p.x0 + p.x1) / 2) }));
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const { p, dx } of use) { x0 = Math.min(x0, p.x0 + dx); x1 = Math.max(x1, p.x1 + dx); y0 = Math.min(y0, p.y0); y1 = Math.max(y1, p.y1); }
  const k = (SIDE - 6) / Math.max(x1 - x0, y1 - y0, 1e-9);
  x0 -= 3 / k; y0 -= 3 / k;
  if (!_pen) {
    const c = document.createElement('canvas');
    c.width = c.height = SIDE;
    _pen = c.getContext('2d', { willReadFrequently: true });
  }
  _pen.clearRect(0, 0, SIDE, SIDE);
  _pen.beginPath();
  for (const { p, dx } of use) {
    let lx = -9, ly = -9;
    for (let i = 0; i < p.pts.length; i += 2) {
      const x = (p.pts[i] + dx - x0) * k, y = (p.pts[i + 1] - y0) * k;
      // Mezzo pixel di sagoma è abbastanza: i punti fitti delle coste si saltano.
      if (i && Math.abs(x - lx) + Math.abs(y - ly) < 0.5) continue;
      if (i) _pen.lineTo(x, y); else _pen.moveTo(x, y);
      lx = x; ly = y;
    }
    _pen.closePath();
  }
  _pen.fillStyle = _pen.strokeStyle = '#000';
  _pen.lineWidth = 1;
  _pen.fill('nonzero');
  _pen.stroke();
  const px = _pen.getImageData(0, 0, SIDE, SIDE).data;
  const on = new Uint8Array(SIDE * SIDE);
  for (let i = 0; i < on.length; i++) on[i] = px[i * 4 + 3] > 110 ? 1 : 0;
  // Resta solo il pezzo più grande: il nome non attraversa un golfo.
  const seen = new Uint8Array(on.length), stack = [];
  let best = null;
  for (let s = 0; s < on.length; s++) {
    if (!on[s] || seen[s]) continue;
    const part = [];
    stack.push(s); seen[s] = 1;
    while (stack.length) {
      const i = stack.pop(), x = i % SIDE;
      part.push(i);
      for (const j of [x ? i - 1 : -1, x < SIDE - 1 ? i + 1 : -1, i - SIDE, i + SIDE]) if (j >= 0 && j < on.length && on[j] && !seen[j]) { seen[j] = 1; stack.push(j); }
    }
    if (!best || part.length > best.length) best = part;
  }
  if (!best) return null;
  const mask = new Uint8Array(on.length);
  for (const i of best) mask[i] = 1;
  return { mask, x0, y0, k };
}

const D = Math.ceil(SIDE * 0.71) * 2, HALF = D / 2, MID = SIDE / 2;

/** Dove e quanto grande sta un nome largo `wide` corpi in una sagoma. */
function _fit(m, wide) {
  const top = new Float32Array(D), len = new Float32Array(D);
  let best = null;
  for (const a of ANGLES) {
    const cos = Math.cos(a), sin = Math.sin(a);
    let max = 0;
    for (let u = 0; u < D; u++) {
      let run = 0, start = 0, bl = 0, bt = 0;
      for (let v = 0; v <= D; v++) {
        let on = 0;
        if (v < D) {
          const x = Math.round((u - HALF) * cos - (v - HALF) * sin + MID), y = Math.round((u - HALF) * sin + (v - HALF) * cos + MID);
          on = x >= 0 && y >= 0 && x < SIDE && y < SIDE ? m.mask[y * SIDE + x] : 0;
        }
        if (on) { if (!run) start = v; run++; } else { if (run > bl) { bl = run; bt = start; } run = 0; }
      }
      top[u] = bt; len[u] = bl;
      if (bl > max) max = bl;
    }
    for (const t of [0.16, 0.28, 0.4, 0.55, 0.72, 0.88]) {
      const min = Math.max(2, max * t);
      for (let u = 0; u < D; u++) {
        if (len[u] < min) continue;
        const from = u;
        while (u + 1 < D && len[u + 1] >= min && Math.abs((top[u + 1] + len[u + 1] / 2) - (top[u] + len[u] / 2)) < Math.max(3, min * 0.6)) u++;
        const L = u - from + 1;
        if (L < 4) continue;
        const r = _curve(top, len, from, L, wide);
        if (!r) continue;
        const spread = Math.min(1.6, L * 0.84 / (r.f * wide)) - 1;
        const score = r.f * (1 + 0.22 * spread) * (1 - 0.3 * Math.abs(a) / 1.13) * (1 - Math.min(0.25, Math.abs(r.sag) * 0.5));
        if (!best || score > best.score) best = { score, cos, sin, from, L, ...r };
      }
    }
  }
  if (!best) return null;
  // Dalle colonne alla mappa: una parabola è già una Bézier di secondo grado.
  const back = (u, v) => {
    const x = (u - HALF) * best.cos - (v - HALF) * best.sin + MID, y = (u - HALF) * best.sin + (v - HALF) * best.cos + MID;
    return [m.x0 + x / m.k, m.y0 + y / m.k];
  };
  const { from, L, a0, a1, a2 } = best, at = s => a0 + a1 * s + a2 * s * s;
  const p0 = back(from, at(-1)), p2 = back(from + L - 1, at(1)), p1 = back(from + (L - 1) / 2, a0 - a2);
  return [...p0, ...p1, ...p2, best.f / m.k, L / m.k];
}

/** Parabola di mezzo su un tratto (s da -1 a 1), e il corpo che ci passa. */
function _curve(top, len, from, L, wide) {
  let S0 = 0, S1 = 0, S2 = 0, S3 = 0, S4 = 0, Y0 = 0, Y1 = 0, Y2 = 0;
  for (let i = 0; i < L; i++) {
    const s = L > 1 ? 2 * i / (L - 1) - 1 : 0, y = top[from + i] + (len[from + i] - 1) / 2, w = len[from + i];
    S0 += w; S1 += w * s; S2 += w * s * s; S3 += w * s ** 3; S4 += w * s ** 4; Y0 += w * y; Y1 += w * s * y; Y2 += w * s * s * y;
  }
  const det = S0 * (S2 * S4 - S3 * S3) - S1 * (S1 * S4 - S3 * S2) + S2 * (S1 * S3 - S2 * S2);
  if (Math.abs(det) < 1e-9) return null;
  let a0 = (Y0 * (S2 * S4 - S3 * S3) - S1 * (Y1 * S4 - S3 * Y2) + S2 * (Y1 * S3 - S2 * Y2)) / det;
  const a1 = (S0 * (Y1 * S4 - S3 * Y2) - Y0 * (S1 * S4 - S3 * S2) + S2 * (S1 * Y2 - Y1 * S2)) / det;
  let a2 = (S0 * (S2 * Y2 - Y1 * S3) - S1 * (S1 * Y2 - Y1 * S2) + Y0 * (S1 * S3 - S2 * S2)) / det;
  const lim = L * 0.16, c2 = Math.max(-lim, Math.min(lim, a2));   // più curvo di così non si legge
  a0 += (a2 - c2) * S2 / S0; a2 = c2;
  // Lo spazio libero sopra e sotto la curva, nella parte che il testo occupa davvero.
  const free = [];
  for (let i = Math.floor(L * 0.08); i < Math.ceil(L * 0.92); i++) {
    const s = 2 * i / (L - 1) - 1, y = a0 + a1 * s + a2 * s * s, t = top[from + i];
    free.push(2 * Math.min(y - t + 0.5, t + len[from + i] - 0.5 - y));
  }
  free.sort((x, y) => x - y);
  const h = free[Math.floor(free.length * 0.08)];
  if (!(h > 0.8)) return null;
  return { a0, a1, a2, f: Math.min(h * 0.74 / CAP, L * 0.84 / wide), sag: a2 / L };
}

// ══════════════════ TERRITORI ══════════════════
const _shapes = new Map();             // "regioni|nome" → curva, o null se non ci sta niente

function _clusters(ownerOf) {
  const owner = new Map(), out = [];
  for (const rid of _polys.keys()) { const o = ownerOf(rid); if (o) owner.set(rid, o); }
  for (const [start, o] of owner) {
    owner.delete(start);
    const rids = [start];
    for (let i = 0; i < rids.length; i++) for (const n of _near.get(rids[i]) || []) if (owner.get(n) === o) { owner.delete(n); rids.push(n); }
    out.push({ owner: o, rids: rids.sort() });
  }
  return out;
}

// Sul tema chiaro i caratteri Fell del Seicento, in corsivo e SENZA contorno
// (scelta dell'utente: col contorno le lettere sembravano doppie e in grassetto).
const _font = () => (state.theme === 'light' ? 'italic 100px "IM Fell English", Georgia, serif' : '700 100px "Inter", system-ui, sans-serif');
const _letters = new Map();
const _cut = globalThis.Intl?.Segmenter ? new Intl.Segmenter() : null;
/** Le lettere di un nome con la loro larghezza, in corpi. */
function _spell(ctx, name, font) {
  const key = `${font}|${name}`;
  if (!_letters.has(key)) {
    ctx.font = font;
    // Per lettera intera, non per codice: una faccina o una bandiera sono più codici insieme.
    const chars = _cut ? Array.from(_cut.segment(name.toUpperCase()), x => x.segment) : [...name.toUpperCase()], w = chars.map(c => ctx.measureText(c).width / 100);
    _letters.set(key, { chars, w, wide: w.reduce((a, b) => a + b, 0) + 0.05 * (chars.length - 1) });
  }
  return _letters.get(key);
}

let _names = [];                       // quelli in scena, anche se stanno sfumando
let _sig = '', _last = 0, _rev = 0;
export function resetTerritoryNames() { _sig = ''; _letters.clear(); _shapes.clear(); state.map?.triggerRepaint(); }
// Il font arriva dalla rete dopo il primo disegno: le misure prese prima sono di un altro.
document.fonts?.ready.then(resetTerritoryNames);
// E quello dell'altro tema arriva al primo cambio di tema.
document.fonts?.addEventListener?.('loadingdone', resetTerritoryNames);

/**
 * Ricalcola i nomi se i padroni sono cambiati.
 * @param ownerOf (regionId) → id del padrone, `null` = nessun nome
 * @param nameOf  (id) → testo
 * @returns vero se il conto non è finito: va richiamata al prossimo fotogramma
 */
export function layTerritoryNames(ctx, ownerOf, nameOf) {
  _prepare();
  const font = _font();
  let sig = font;
  const owners = new Set();
  for (const rid of _polys.keys()) { const o = ownerOf(rid); sig += `${o || ''},`; if (o) owners.add(o); }
  for (const o of owners) sig += `|${nameOf(o)}`;   // un'alleanza cambia nome senza cambiare territorio
  if (sig === _sig) return false;
  const first = !_names.length;
  if (_shapes.size > 4000) _shapes.clear();
  const old = new Map();
  for (const n of _names) if (n.to) { if (!old.has(n.owner)) old.set(n.owner, []); old.get(n.owner).push(n); }
  const next = [];
  // Il primo giro sono ~180 sagome, un quarto di secondo in tutto: a rate di
  // 30 ms, dal territorio più grande, invece di fermare la mappa all'apertura.
  const until = performance.now() + 30;
  let late = false;
  const list = _clusters(ownerOf).sort((a, b) => b.rids.length - a.rids.length);
  for (const { owner, rids } of list) {
    const name = nameOf(owner);
    if (!name) continue;
    const sp = _spell(ctx, name, font), key = `${name}|${font[6]}|${rids.join()}`;
    if (!_shapes.has(key)) {
      if (performance.now() > until) { late = true; continue; }
      const m = _mask(rids); _shapes.set(key, m && _fit(m, sp.wide));
    }
    const to = _shapes.get(key);
    if (!to) continue;
    // Lo stesso territorio cresciuto o ridotto: il nome ci si riadatta, non riappare.
    // Solo se è lo stesso nome: la curva è misurata su quello, un nome più lungo ci si accavalla.
    const was = (old.get(owner) || []).filter(n => n.name === name).map(n => [n, Math.hypot(n.to[2] - to[2], n.to[3] - to[3])]).sort((a, b) => a[1] - b[1])[0];
    if (was && was[1] < 0.06) { old.set(owner, old.get(owner).filter(n => n !== was[0])); was[0].to = to; next.push(was[0]); }
    else next.push({ owner, name, to, at: [...to], a: first ? 1 : 0 });
  }
  // A metà strada i nomi di prima restano dove sono: spariranno a conti finiti.
  if (late) for (const l of old.values()) for (const n of l) if (!next.includes(n)) next.push(n);
  _sig = late ? '' : sig;
  _rev++;
  const keep = new Set(next);
  _names = [...next, ..._names.filter(n => !keep.has(n) && n.a > 0.02).map(n => { n.to = null; return n; })];
  return late;
}

/** Il nome di chi si allarga o si stringe scivola in un terzo di secondo. */
function _step() {
  // Dopo una pausa si riparte da un passo solo; coi fotogrammi lenti si recupera, invece di sfumare per secondi.
  const now = performance.now(), gone = now - _last, k = animationsOn() ? Math.min(1, (gone > 600 ? 16 : gone) / 110) : 1;
  _last = now;
  let moving = false;
  for (const n of _names) {
    const a = n.to ? 1 : 0;
    if (n.a !== a) { n.a = Math.abs(a - n.a) < 0.03 ? a : n.a + (a - n.a) * k; moving ||= n.a !== a; }
    if (!n.to) continue;
    for (let i = 0; i < n.at.length; i++) {
      const d = n.to[i] - n.at[i];
      if (d) { n.at[i] = Math.abs(d) < 1e-5 ? n.to[i] : n.at[i] + d * k; moving ||= n.at[i] !== n.to[i]; }
    }
  }
  if (_names.some(n => !n.to && n.a <= 0.02)) _names = _names.filter(n => n.to || n.a > 0.02);
  return moving;
}

// Scrivere 180 nomi lettera per lettera costa ~16 ms: a ogni fotogramma di un
// trascinamento sarebbe tutto il tempo che c'è. Si scrive su una tela più larga
// dello schermo, e finché la mappa si muove la si sposta e si scala; da ferma
// si riscrive nitida. La tela vive solo mentre serve: a 2560×1440 sono 25 MB
// di pagina e altrettanti di scheda grafica, e la mappa sta quasi sempre ferma.
const PAD = 0.15, FREE_AFTER_MS = 3000;
let _sheet = null, _pic = null;        // _pic = { key, W, H, ratio, m: matrice }
let _freeTimer = 0;
function _free() {
  if (state.map?.isMoving()) { _freeTimer = setTimeout(_free, FREE_AFTER_MS); return; }
  if (_sheet) _sheet.width = _sheet.height = 1;
  _pic = null;
}

/** Dal mondo allo schermo: sei numeri, finché la mappa non è inclinata. */
function _matrix() {
  const o = state.map.project([-180, 0]), ex = state.map.project([0, 0]), ey = state.map.project([-180, 66.51326044311186]);
  return { a: (ex.x - o.x) * 2, b: (ex.y - o.y) * 2, c: (o.x - ey.x) * 4, d: (o.y - ey.y) * 4, x: o.x, y: o.y };
}

/**
 * Disegna i nomi. @param colorOf (id) → colore; @param alphaOf (id) → 0..1
 * @returns vero se qualcosa si sta ancora muovendo
 */
export function drawTerritoryNames(ctx, W, H, ratio, colorOf, alphaOf) {
  const moving = _step(), looks = new Map();
  for (const n of _names) if (!looks.has(n.owner)) looks.set(n.owner, [colorOf(n.owner), alphaOf(n.owner)]);
  if (state.map.getPitch() > 0) {
    // Inclinata (tasto destro): la prospettiva non è una matrice, si proietta punto per punto.
    const lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
    _write(ctx, W, H, ratio, looks, (x, y) => { const p = state.map.project([x * 360 - 180, lat(y)]); return [p.x, p.y]; });
    _pic = null;
    return moving;
  }
  const m = _matrix();
  let key = `${state.theme}|${_rev}|${_names.length}`;
  for (const [id, l] of looks) key += id + l;
  let t = _pic && !moving && _pic.key === key && _pic.W === W && _pic.H === H && _pic.ratio === ratio ? _move(_pic.m, m) : null;
  if (t && !_covers(t, W, H, state.map.isMoving())) t = null;
  if (!t) {
    const w = Math.round(W * (1 + 2 * PAD) * ratio), h = Math.round(H * (1 + 2 * PAD) * ratio);
    _sheet ||= document.createElement('canvas');
    if (_sheet.width !== w || _sheet.height !== h) { _sheet.width = w; _sheet.height = h; }
    const pen = _sheet.getContext('2d');
    pen.setTransform(1, 0, 0, 1, 0, 0);
    pen.clearRect(0, 0, w, h);
    const ox = m.x + W * PAD, oy = m.y + H * PAD;
    _write(pen, W * (1 + 2 * PAD), H * (1 + 2 * PAD), ratio, looks, (x, y) => [ox + m.a * x + m.c * (y - 0.5), oy + m.b * x + m.d * (y - 0.5)]);
    _pic = { key, W, H, ratio, m };
    clearTimeout(_freeTimer); _freeTimer = setTimeout(_free, FREE_AFTER_MS);
    t = { a: 1, b: 0, c: 0, d: 1, x: 0, y: 0 };
  }
  ctx.setTransform(t.a * ratio, t.b * ratio, t.c * ratio, t.d * ratio, t.x * ratio, t.y * ratio);
  ctx.drawImage(_sheet, -W * PAD, -H * PAD, W * (1 + 2 * PAD), H * (1 + 2 * PAD));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  return moving;
}

/** Lo spostamento che porta la mappa di prima su quella di adesso. */
function _move(p, m) {
  const det = p.a * p.d - p.b * p.c;
  const a = (m.a * p.d - m.c * p.b) / det, c = (m.c * p.a - m.a * p.c) / det;
  const b = (m.b * p.d - m.d * p.b) / det, d = (m.d * p.a - m.b * p.c) / det;
  return { a, b, c, d, x: m.x - a * p.x - c * p.y, y: m.y - b * p.x - d * p.y };
}

/** Da ferma l'immagine vale solo se è al suo posto; in movimento finché copre lo schermo. */
function _covers(t, W, H, inMotion) {
  const k = Math.hypot(t.a, t.b);
  if (!inMotion) return Math.abs(k - 1) < 1e-4 && Math.abs(t.b) < 1e-4 && Math.abs(t.x) + Math.abs(t.y) < 0.05;
  if (k < 0.8 || k > 1.3) return false;
  const det = t.a * t.d - t.b * t.c;
  return [[0, 0], [W, 0], [0, H], [W, H]].every(([X, Y]) => {
    const x = ((X - t.x) * t.d - (Y - t.y) * t.c) / det, y = ((Y - t.y) * t.a - (X - t.x) * t.b) / det;
    return x >= -W * PAD && x <= W * (1 + PAD) && y >= -H * PAD && y <= H * (1 + PAD);
  });
}

function _write(ctx, W, H, ratio, looks, at) {
  const font = _font(), small = W < 1050 ? 6 : 7;
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(5,8,14,.72)';
  const passes = state.theme === 'light' ? [1] : [0, 1];   // 0 = contorno, 1 = lettera
  for (const n of _names) {
    const [x0, y0, x1, y1, x2, y2, , L] = n.at, [color, seen] = looks.get(n.owner);
    const sp = _spell(ctx, n.name, font);
    const f = Math.min(n.at[6], L * 0.84 / sp.wide);   // mai più grande di quanto ci sta: le lettere non si toccano
    const run = Math.min(L * 0.84, sp.wide * f * MAX_TRACK), track = sp.chars.length > 1 ? (run / f - sp.wide) / (sp.chars.length - 1) + 0.05 : 0;
    for (let copy = -1; copy <= 1; copy++) {
      let [Ax, Ay] = at(x0 + copy, y0), [Cx, Cy] = at(x2 + copy, y2);
      const [Bx, By] = at(x1 + copy, y1), px = f * Math.hypot(Cx - Ax, Cy - Ay) / Math.hypot(x2 - x0, y2 - y0);
      if (!(px >= small)) continue;
      if (Math.max(Ax, Bx, Cx) < -px || Math.min(Ax, Bx, Cx) > W + px || Math.max(Ay, By, Cy) < -px || Math.min(Ay, By, Cy) > H + px) continue;
      // Un nome più grande dello schermo non si legge più: resta in filigrana.
      const alpha = n.a * seen * Math.min(1, (px - small) / 1.5 + 0.35) * (px > 110 ? Math.max(0.3, 1 - (px - 110) / 200) : 1);
      if (alpha < 0.02) continue;
      if (Cx < Ax - 1) { [Ax, Cx] = [Cx, Ax]; [Ay, Cy] = [Cy, Ay]; }   // mappa ruotata: mai a testa in giù
      ctx.globalAlpha = alpha;
      ctx.fillStyle = color;
      ctx.lineWidth = Math.min(13, 280 / px);   // due o tre pixel di contorno, a qualunque misura
      const s = px / 100 * ratio;
      for (const pass of passes) {
        let t = 0.5 - run / L / 2;
        sp.chars.forEach((c, i) => {
          const half = sp.w[i] * f / L / 2;
          t += half;
          if (c !== ' ') {
            const q = 1 - t, dx = 2 * q * (Bx - Ax) + 2 * t * (Cx - Bx), dy = 2 * q * (By - Ay) + 2 * t * (Cy - By), d = Math.hypot(dx, dy) || 1;
            const cos = dx / d, sin = dy / d, x = q * q * Ax + 2 * q * t * Bx + t * t * Cx, y = q * q * Ay + 2 * q * t * By + t * t * Cy;
            ctx.setTransform(cos * s, sin * s, -sin * s, cos * s, x * ratio, y * ratio);
            if (pass) ctx.fillText(c, 0, CAP * 50); else ctx.strokeText(c, 0, CAP * 50);
          }
          t += half + track * f / L;
        });
      }
    }
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.globalAlpha = 1;
}

/** Per le prove: quanto spazio resta fra le lettere di ogni nome in scena, in corpi (0,05 = naturale). */
export function territoryNamesCheck() {
  const ctx = document.createElement('canvas').getContext('2d'), font = _font();
  return _names.map(n => {
    const sp = _spell(ctx, n.name, font), L = n.at[7], f = n.at[6];
    return { name: n.name, on: Boolean(n.to), gap: sp.chars.length > 1 ? (Math.min(L * 0.84, sp.wide * f * MAX_TRACK) / f - sp.wide) / (sp.chars.length - 1) + 0.05 : 0.05 };
  });
}
