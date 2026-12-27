/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — i pezzi della plancia
   ------------------------------------------------------------------
   Elementi, numeri e grafici che le prospettive (cruscottoScene.js)
   mettono insieme. Niente dati e niente stato: chi chiama porta i numeri
   e i testi già tradotti.

   I grafici seguono le regole comuni del tool: testo del mouse in
   `data-tip` (shared/chartTip.js) e una colonna `wp-tip-hit` per punto,
   così il cursore condiviso (shared/chartCursor.js) li riconosce da sé.
   Si disegnano in PIXEL VERI sulla larghezza del riquadro: un viewBox
   stirato rimpicciolirebbe i testi sul telefono.
   ══════════════════════════════════════════════════════════════ */

import { getLang } from '../shared/i18n.js';
import { nomeNazione, urlBandiera } from './battles.js';

export function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
export function con(nodo, ...figli) { nodo.append(...figli.filter((f) => f != null && f !== false)); return nodo; }

/** Bottone di testo: l'azione secondaria di tutta la plancia. */
export function legame(testo, onClick, cls = 'wp-cr-legame') {
  const b = el('button', cls, testo);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

// ── Numeri e tempi ──────────────────────────────────────────────────
const loc = () => getLang();
export const num = (n) => (n == null || !Number.isFinite(Number(n)) ? '—' : Math.round(Number(n)).toLocaleString(loc()));
export const compatto = (n) => (n == null || !Number.isFinite(Number(n)) ? '—'
  : new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0)); // «|| 0»: un -0 sull'asse si leggerebbe «-0»
export const conSegno = (n) => (n == null || !Number.isFinite(Number(n)) ? '—'
  : new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1, signDisplay: 'exceptZero' }).format(Number(n)));
export const percento = (x) => new Intl.NumberFormat(loc(), { style: 'percent', maximumFractionDigits: 0 }).format(x);
export const giorno = (ms) => new Date(ms).toLocaleDateString(loc(), { day: 'numeric', month: 'short' });
export const quando = (ms) => new Date(ms).toLocaleString(loc(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export function relativo(ms) {
  if (!ms) return '';
  const rtf = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto' });
  const min = Math.round((ms - Date.now()) / 60000);
  if (Math.abs(min) < 90) return rtf.format(min, 'minute');
  if (Math.abs(min) < 48 * 60) return rtf.format(Math.round(min / 60), 'hour');
  return rtf.format(Math.round(min / 1440), 'day');
}

// ── Nazioni e persone ───────────────────────────────────────────────
export function bandiera(id) {
  const url = urlBandiera(id);
  if (!url) return null;
  const i = el('img', 'wp-cr-bandiera');
  i.src = url; i.alt = ''; i.loading = 'lazy';
  i.addEventListener('error', () => i.remove());
  return i;
}
export const paese = (id) => con(el('span', 'wp-cr-paese'), bandiera(id), el('span', null, nomeNazione(id) || '?'));
export function persona(avatar, nome) {
  const s = el('span', 'wp-cr-paese');
  if (avatar) {
    const i = el('img', 'wp-cr-faccia');
    i.src = avatar; i.alt = ''; i.loading = 'lazy';
    i.addEventListener('error', () => i.remove());
    s.appendChild(i);
  }
  s.appendChild(el('span', null, nome || '?'));
  return s;
}

/** Il segno di una costruzione: scudo per il bunker, freccia in su per la
 *  base. Stesso segno su mappa, striscia e tabelle. */
export function segnoDifesa(tipo) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('aria-hidden', 'true');
  s.setAttribute('class', `wp-cr-ico wp-cr-ico-${tipo}`);
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', tipo === 'bunker' ? 'M8 1.500 14 4v4c0 3.400-2.600 5.600-6 6.700C4.600 13.600 2 11.400 2 8V4z' : 'M8 1.500 14.500 9H11v5.500H5V9H1.500z');
  s.appendChild(p);
  return s;
}

// ── Sezioni e tabelle ───────────────────────────────────────────────
/** Una sezione: titolo, nota e corpo. `chiave` la rende stabile per
 *  shared/sections.js (chiudi e sposta), che altrimenti conterebbe. */
export function sezione(chiave, titolo, corpo, { nota = null, azione = null, larga = false } = {}) {
  const s = el('section', `wp-cr-sez${larga ? ' larga' : ''}`);
  const h = el('h3', 'wp-cr-h3', titolo);
  h.dataset.sec = chiave;
  con(s, h, nota && el('p', 'wp-cr-nota', nota));
  con(s, ...[].concat(corpo), azione);
  return s;
}
export const vuoto = (testo) => el('p', 'wp-cr-vuoto', testo);

/**
 * @param {Array<[string, boolean?]>} colonne  [titolo, è un numero]
 * @param {Array<Array>} righe  celle: testo, nodo, o { v: valore per ordinare, n: testo o nodo }
 * @param {{onRiga?: (i:number)=>void}} opz
 */
export function tabella(colonne, righe, { onRiga = null, scelta = -1 } = {}) {
  const w = el('div', 'wp-cr-tab-scorri');
  const t = el('table', 'wp-cr-tab');
  const tr = el('tr');
  for (const [nome, numerica] of colonne) tr.appendChild(el('th', numerica ? 'num' : null, nome));
  const corpo = el('tbody');
  righe.forEach((r, i) => {
    const riga = el('tr', `${onRiga ? 'clic' : ''}${i === scelta ? ' scelta' : ''}`.trim() || null);
    r.forEach((c, k) => {
      const td = el('td', colonne[k]?.[1] ? 'num' : null);
      const v = c && typeof c === 'object' && 'n' in c && !(c instanceof Node) ? c : { n: c };
      if (v.v != null) td.dataset.sort = v.v;
      td.append(v.n instanceof Node ? v.n : String(v.n ?? '—'));
      riga.appendChild(td);
    });
    if (onRiga) {
      riga.tabIndex = 0;
      riga.addEventListener('click', () => onRiga(i));
      riga.addEventListener('keydown', (e) => { if (e.key === 'Enter') onRiga(i); });
    }
    corpo.appendChild(riga);
  });
  con(w, con(t, con(el('thead'), tr), corpo));
  return w;
}

/** Righe con una barra: chi, quanto, e la lunghezza che lo dice prima. */
export function barre(voci, { formato = compatto, colore = null } = {}) {
  const max = Math.max(1, ...voci.map((v) => (v.parti || [v.v]).reduce((a, b) => a + b, 0)));
  const box = el('div', 'wp-cr-barre');
  for (const v of voci) {
    const r = el('div', `wp-cr-barra${v.noi ? ' noi' : ''}`);
    const chi = el('div', 'wp-cr-barra-chi');
    chi.append(v.chi instanceof Node ? v.chi : String(v.chi));
    const pista = el('div', 'wp-cr-barra-pista');
    (v.parti || [v.v]).forEach((p, i) => {
      if (!p) return;
      const f = el('i', `serie-${i}`);
      f.style.width = `${(p / max) * 100}%`;
      if (v.colore || colore) f.style.background = v.colore || colore;
      pista.appendChild(f);
    });
    if (v.tip) r.dataset.tip = v.tip;
    con(r, chi, pista, el('strong', 'wp-cr-barra-n', formato(v.v)));
    if (v.clic) { r.classList.add('clic'); r.tabIndex = 0; r.addEventListener('click', v.clic); r.addEventListener('keydown', (e) => { if (e.key === 'Enter') v.clic(); }); }
    box.appendChild(r);
  }
  return box;
}

export function legenda(voci) {
  const l = el('div', 'wp-cr-legenda');
  for (const [cls, testo] of voci) con(l, con(el('span'), typeof cls === 'string' ? el('i', cls) : cls, el('span', null, testo)));
  return l;
}

/** Scelta fra due o tre voci. */
export function scelta(voci, attiva, onCambio, nome) {
  const g = el('div', 'wp-cr-scelta');
  g.setAttribute('role', 'group');
  if (nome) g.setAttribute('aria-label', nome);
  for (const [k, testo] of voci) {
    const b = legame(testo, () => { if (k !== attiva) onCambio(k); }, k === attiva ? 'attiva' : '');
    b.setAttribute('aria-pressed', String(k === attiva));
    g.appendChild(b);
  }
  return g;
}

// ── Grafici ─────────────────────────────────────────────────────────
const NS = 'http://www.w3.org/2000/svg';
export function svg(tag, attrs, padre, testo) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v);
  if (testo != null) n.textContent = testo;
  padre?.appendChild(n);
  return n;
}

/**
 * Un riquadro che ridisegna il suo SVG quando cambia larghezza.
 * @param {number} H
 * @param {(s: SVGElement, W: number, H: number) => void} disegna
 */
export function tela(H, disegna, etichetta) {
  const box = el('div', 'wp-cr-graf');
  if (typeof H === 'number') box.style.minHeight = `${H}px`;
  let W = 0;
  const oss = new ResizeObserver(() => {
    if (!box.isConnected) return;
    const w = Math.round(box.clientWidth);
    if (!w || w === W) return;
    W = w;
    const s = document.createElementNS(NS, 'svg');
    const h = typeof H === 'function' ? H(w) : H;
    for (const [k, v] of Object.entries({ width: w, height: h, viewBox: `0 0 ${w} ${h}`, role: 'img', 'aria-label': etichetta || '' })) s.setAttribute(k, v);
    disegna(s, w, h);
    box.replaceChildren(s);
  });
  oss.observe(box);
  return box;
}

/** Tre valori tondi per l'asse. */
function tacche(lo, hi) {
  const passo = 10 ** Math.floor(Math.log10((hi - lo) || 1));
  const p = [1, 2, 5, 10].map((m) => m * passo).find((x) => (hi - lo) / x <= 4) || passo * 10;
  const out = [];
  for (let v = Math.ceil(lo / p) * p; v <= hi; v += p) out.push(v);
  return out;
}

/** Una serie nel tempo: [{ t, v }]. L'asse NON parte da zero (è un livello,
 *  non un totale) e lo dicono le tacche. */
export function linea(serie, { nome, H = 200, formato = compatto } = {}) {
  return tela(H, (s, W) => {
    const B = 22; const S = 10; const D = 46;
    const vs = serie.map((p) => p.v);
    let lo = Math.min(...vs); let hi = Math.max(...vs);
    if (hi === lo) { hi += 1; lo -= 1; }
    const m = (hi - lo) * 0.1; lo -= m; hi += m;
    const t0 = serie[0].t; const t1 = Math.max(serie[serie.length - 1].t, t0 + 1);
    const x = (t) => 2 + ((t - t0) / (t1 - t0)) * (W - D - 4);
    const y = (v) => S + (1 - (v - lo) / (hi - lo)) * (H - S - B);
    for (const v of tacche(lo, hi)) {
      svg('line', { x1: 0, x2: W - D, y1: y(v), y2: y(v), class: 'wp-cr-asse' }, s);
      svg('text', { x: W - D + 8, y: y(v) + 4, class: 'wp-cr-tacca' }, s, formato(v));
    }
    const pts = serie.map((p) => `${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ');
    svg('polygon', { points: `${x(t0)},${H - B} ${pts} ${x(serie[serie.length - 1].t).toFixed(1)},${H - B}`, class: 'wp-cr-area' }, s);
    svg('polyline', { points: pts, class: 'wp-cr-linea' }, s);
    const n = Math.max(2, Math.min(6, Math.floor(W / 130)));
    for (let i = 0; i < n; i++) {
      const p = serie[Math.round((i / (n - 1)) * (serie.length - 1))];
      svg('text', { x: x(p.t), y: H - 5, class: 'wp-cr-tacca', 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, s, giorno(p.t));
    }
    serie.forEach((p, i) => {
      const a = i ? (x(serie[i - 1].t) + x(p.t)) / 2 : 0;
      const b = i < serie.length - 1 ? (x(p.t) + x(serie[i + 1].t)) / 2 : W - D;
      const diff = i ? `\n${conSegno(p.v - serie[i - 1].v)}` : '';
      svg('rect', { x: a, y: 0, width: Math.max(1, b - a), height: H - B, class: 'wp-tip-hit', 'data-tip': `${giorno(p.t)}\n${nome}\t${formato(p.v)}${diff}` }, s);
    });
  }, nome);
}

/** Colonne impilate: [{ t, parti: [a, b] }], `nomi` una voce per parte. */
export function colonne(punti, { nomi, H = 200, formato = compatto } = {}) {
  return tela(H, (s, W) => {
    const B = 22; const S = 10; const D = 46;
    const tot = (p) => p.parti.reduce((a, b) => a + b, 0);
    const hi = Math.max(1, ...punti.map(tot)) * 1.05;
    const y = (v) => S + (1 - v / hi) * (H - S - B);
    for (const v of tacche(0, hi)) {
      svg('line', { x1: 0, x2: W - D, y1: y(v), y2: y(v), class: 'wp-cr-asse' }, s);
      svg('text', { x: W - D + 8, y: y(v) + 4, class: 'wp-cr-tacca' }, s, formato(v));
    }
    const l = (W - D) / punti.length;
    const w = Math.min(24, Math.max(2, l - 3));
    const ogni = Math.ceil(punti.length / Math.max(2, Math.floor(W / 90)));
    punti.forEach((p, i) => {
      let base = 0;
      p.parti.forEach((v, k) => {
        if (!v) return;
        const h = Math.max(1, y(base) - y(base + v) - (k ? 2 : 0));
        svg('rect', { x: i * l + (l - w) / 2, y: y(base + v), width: w, height: h, rx: Math.min(3, w / 3), class: `serie-${k}` }, s);
        base += v;
      });
      if (i % ogni === 0) svg('text', { x: i * l + l / 2, y: H - 5, class: 'wp-cr-tacca', 'text-anchor': 'middle' }, s, giorno(p.t));
      svg('rect', { x: i * l, y: 0, width: l, height: H - B, class: 'wp-tip-hit', 'data-tip': `${giorno(p.t)}\n${nomi.map((n, k) => `${n}\t${formato(p.parti[k])}`).join('\n')}` }, s);
    });
  }, nomi.join(', '));
}
