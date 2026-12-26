/* ══════════════════════════════════════════════════════════════
   NEWS — dall'HTML di un articolo a nodi sicuri
   ------------------------------------------------------------------
   Il testo lo scrive un giocatore qualunque, e in questa pagina c'è il
   token dell'area riservata: l'HTML altrui NON entra mai con innerHTML.
   Si legge in un documento inerte (DOMParser: niente script, niente
   immagini) e si RICOSTRUISCE da zero solo quello che è in elenco. Un tag
   sconosciuto perde il guscio e tiene il testo; un attributo sconosciuto
   sparisce. Non è una lista di cose vietate, è una lista di cose ammesse.

   Uniche cornici esterne: YouTube (dominio senza cookie) e TikTok, con
   l'indirizzo ricomposto dall'id e mai copiato. Le immagini solo https.
   ══════════════════════════════════════════════════════════════ */

import { nT } from './i18n.js';
import { daSpan, daUrl, etichetta, indirizzo, risolvi } from './entities.js';
import { ID_RE } from './util.js';

const SEMPLICI = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'STRONG', 'B', 'EM', 'I', 'U', 'S', 'DEL', 'SUB', 'SUP', 'CODE', 'PRE', 'HR', 'BR', 'BLOCKQUOTE', 'UL', 'OL', 'LI', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TD', 'TH']);
const VIA = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'OBJECT', 'EMBED', 'FORM', 'INPUT', 'BUTTON', 'TEXTAREA', 'SELECT', 'SVG', 'MATH', 'LINK', 'META', 'BASE', 'HEAD', 'TITLE', 'AUDIO', 'VIDEO']);
const ALLINEA = new Set(['left', 'right', 'center', 'justify']);
const COLORE = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|hsla?\([\d\s.,%/a-z]+\)|[a-z]{3,20})$/i;
const MISURA = /^(\d{1,2}(\.\d+)?)(em|rem|px|%)$/;
export const EVIDENZE = ['red', 'gray', 'lightBlue', 'deepPink', 'green', 'yellow', 'lightOrange', 'blue', 'emerald', 'indigo', 'teal', 'amber', 'lightGreen', 'pink', 'violet', 'orange', 'sand', 'olive', 'deepOrange', 'cyan', 'purple', 'brown', 'lime'];
const PROFONDITA = 60;

export function httpsUrl(v) {
  try { const u = new URL(String(v || '').trim()); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
}
export function linkUrl(v) {
  try { const u = new URL(String(v || '').trim(), 'https://app.warera.io'); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; }
}

const nuovo = (tag, cls) => { const e = document.createElement(tag); if (cls) e.className = cls; return e; };

function stile(da, a) {
  const s = da.style;
  if (ALLINEA.has(s.textAlign)) a.style.textAlign = s.textAlign;
  if (s.color && COLORE.test(s.color)) { a.style.color = s.color; a.classList.add('wp-art-ink'); }
  if (s.backgroundColor && COLORE.test(s.backgroundColor)) a.style.backgroundColor = s.backgroundColor;
  if (s.fontFamily && s.fontFamily.length < 80 && !/[;{}()<>\\]/.test(s.fontFamily)) a.style.fontFamily = s.fontFamily;
  const m = MISURA.exec(s.fontSize || '');
  if (m) {
    // Un testo a 90px spacca la colonna: le misure restano fra 0,7 e 2,4 volte il corpo.
    const em = m[3] === 'px' ? m[1] / 16 : m[3] === '%' ? m[1] / 100 : Number(m[1]);
    a.style.fontSize = `${Math.min(2.4, Math.max(0.7, em))}em`;
  }
}

function entita(el, ctx) {
  const tipo = el.getAttribute('data-content-type') || '';
  let dati = {};
  try { dati = JSON.parse(el.getAttribute('data-content-data') || '{}') || {}; } catch { /* span rotto: resta il testo originale */ }
  const testo = el.getAttribute('data-original-text') || dati.fullMatch || '';
  if (tipo === 'image') { const src = httpsUrl(dati.url); return src ? immagine(src) : null; }
  if (tipo === 'emote') { const e = nuovo('span', 'wp-art-emote'); e.textContent = `:${String(dati.emoteName || '').slice(0, 40)}:`; return e; }
  if (tipo === 'channelMention') { const e = nuovo('span', 'wp-art-chan'); e.textContent = `#${String(dati.tag || '').slice(0, 60)}`; return e; }
  const x = daSpan(tipo, dati);
  if (!x) return document.createTextNode(testo.slice(0, 300));
  return pillola(x.tipo, x.id, ctx);
}

function pillola(tipo, id, ctx) {
  const a = nuovo('a', 'wp-art-ent');
  a.href = indirizzo(tipo, id); a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.dataset.t = tipo; a.dataset.i = id;
  a.innerHTML = etichetta(tipo, id);
  ctx.entita.push({ tipo, id });
  return a;
}

function immagine(src, alt = '') {
  const i = nuovo('img', 'wp-art-img');
  i.src = src; i.alt = alt.slice(0, 200); i.loading = 'lazy'; i.decoding = 'async'; i.referrerPolicy = 'no-referrer';
  i.addEventListener('error', () => { i.classList.add('rotta'); }, { once: true });
  return i;
}

function cornice(el) {
  const src = el.getAttribute('src') || '';
  const yt = /^https:\/\/(?:www\.)?youtube(?:-nocookie)?\.com\/embed\/([\w-]{6,20})/.exec(src);
  const tk = /^https:\/\/www\.tiktok\.com\/embed\/(?:v2\/)?(\d{8,25})/.exec(src);
  if (!yt && !tk) return null;
  const box = nuovo('div', yt ? 'wp-art-yt' : 'wp-art-tk');
  const f = document.createElement('iframe');
  f.src = yt ? `https://www.youtube-nocookie.com/embed/${yt[1]}?modestbranding=1&rel=0` : `https://www.tiktok.com/embed/v2/${tk[1]}`;
  f.loading = 'lazy'; f.allowFullscreen = true; f.title = yt ? 'YouTube' : 'TikTok';
  f.referrerPolicy = 'strict-origin-when-cross-origin';
  f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-presentation');
  box.append(f);
  return box;
}

function figli(da, a, ctx, liv) { for (const n of da.childNodes) { const x = pulisci(n, ctx, liv + 1); if (x) a.append(x); } return a; }

function pulisci(n, ctx, liv) {
  if (n.nodeType === Node.TEXT_NODE) return document.createTextNode(n.data);
  if (n.nodeType !== Node.ELEMENT_NODE || liv > PROFONDITA) return null;
  const tag = n.tagName.toUpperCase();
  if (VIA.has(tag)) return null;
  if (n.hasAttribute('data-content-link') || n.hasAttribute('data-content-type')) return entita(n, ctx);
  if (n.hasAttribute('data-poll-id') || n.hasAttribute('data-giveaway-id')) {
    const poll = n.hasAttribute('data-poll-id');
    const b = nuovo('div', 'wp-art-gioco'); b.textContent = nT(poll ? 'poll' : 'giveaway');
    return b;
  }
  if (tag === 'IFRAME') return cornice(n);
  if (tag === 'IMG') { const src = httpsUrl(n.getAttribute('src')); return src ? immagine(src, n.getAttribute('alt') || '') : null; }
  if (tag === 'A') {
    const href = linkUrl(n.getAttribute('href'));
    const e = href && daUrl(href);
    // Un link nudo a una pagina del gioco si legge come l'entità che è.
    if (e && (n.textContent.trim() === n.getAttribute('href') || !n.textContent.trim())) return pillola(e.tipo, e.id, ctx);
    const a = nuovo(href ? 'a' : 'span', href ? 'wp-art-a' : '');
    if (href) { a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; }
    return figli(n, a, ctx, liv);
  }
  if (tag === 'MARK') {
    const m = nuovo('mark', 'wp-art-mark');
    const c = n.getAttribute('data-color') || '';
    if (EVIDENZE.includes(c)) m.dataset.c = c; else if (COLORE.test(c)) m.style.backgroundColor = c;
    return figli(n, m, ctx, liv);
  }
  if (tag === 'SPAN' || tag === 'FONT') {
    if (n.hasAttribute('data-spoiler')) {
      const s = nuovo('span', 'wp-art-spoiler'); s.tabIndex = 0; s.setAttribute('role', 'button');
      return figli(n, s, ctx, liv);
    }
    const s = nuovo('span'); stile(n, s);
    return figli(n, s, ctx, liv);
  }
  if (tag === 'DETAILS') { const d = nuovo('details', 'wp-art-det'); d.open = n.hasAttribute('open'); return figli(n, d, ctx, liv); }
  if (tag === 'SUMMARY') return figli(n, nuovo('summary'), ctx, liv);
  if (tag === 'DIV') {
    const c = n.getAttribute('data-callout');
    const d = nuovo('div', c && ['info', 'warning', 'error', 'success'].includes(c) ? `wp-art-call ${c}` : '');
    return figli(n, d, ctx, liv);
  }
  if (!SEMPLICI.has(tag)) return figli(n, document.createDocumentFragment(), ctx, liv);

  const e = nuovo(tag === 'H1' ? 'h2' : tag.toLowerCase(), tag === 'H1' ? 'wp-art-h1' : '');
  stile(n, e);
  if (tag === 'OL') { const s = Number(n.getAttribute('start')); if (s > 1 && s < 10000) e.start = s; }
  if (tag === 'TD' || tag === 'TH') {
    for (const k of ['colspan', 'rowspan']) { const v = Number(n.getAttribute(k)); if (v > 1 && v <= 50) e.setAttribute(k, v); }
    const c = n.getAttribute('data-color'); if (EVIDENZE.includes(c)) e.dataset.c = c;
  }
  figli(n, e, ctx, liv);
  if (tag !== 'TABLE') return e;
  if (n.hasAttribute('data-pin-row') && n.getAttribute('data-pin-row') !== 'false') e.classList.add('pin-r');
  if (n.hasAttribute('data-pin-column') && n.getAttribute('data-pin-column') !== 'false') e.classList.add('pin-c');
  // Le tabelle di un articolo non sono nostre: niente ordinamento automatico (viewTools).
  const box = nuovo('div', 'wp-art-table'); box.dataset.nosort = ''; box.append(e);
  return box;
}

/** @returns {HTMLElement} il corpo dell'articolo, con i nomi delle entità che arrivano dopo. */
export function corpoArticolo(html, { cls = '' } = {}) {
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const ctx = { entita: [] };
  const box = figli(doc.body, nuovo('div', `wp-art ${cls}`), ctx, 0);
  box.dataset.nosections = '';
  box.addEventListener('click', (e) => { const s = e.target.closest('.wp-art-spoiler'); if (s) s.classList.toggle('on'); });
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList?.contains('wp-art-spoiler')) e.target.classList.toggle('on'); });
  if (ctx.entita.length) risolvi(ctx.entita).then(() => {
    for (const a of box.querySelectorAll('.wp-art-ent')) if (ID_RE.test(a.dataset.i)) a.innerHTML = etichetta(a.dataset.t, a.dataset.i);
  });
  return box;
}
