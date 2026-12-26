/* ══════════════════════════════════════════════════════════════
   NEWS — la traduzione automatica
   ------------------------------------------------------------------
   Il gioco non traduce gli articoli e un servizio a pagamento non c'è.
   Due motori, in ordine:
     1. il traduttore DEL BROWSER (Translator API, Chrome ed Edge da
        computer): gratis, senza limiti e senza spedire il testo a nessuno.
        La prima volta scarica la coppia di lingue;
     2. MyMemory, chiamato dal browser di chi legge: gratuito ma con ~5.000
        caratteri al giorno per indirizzo, 500 byte a richiesta. Quando
        finisce, quello che è già tradotto resta e lo si dice.
   Oltre, c'è il link a Google Traduttore.

   Quello che è tradotto resta in memoria per la sessione, e i titoli in
   localStorage: riaprire un articolo non ricompra niente.
   ══════════════════════════════════════════════════════════════ */

import { getLang } from '../shared/i18n.js';
import { ricorda, ricordato } from './util.js';

const base = (l) => (l || '').split('-')[0];
const perBrowser = (l) => (l === 'zh-Hant-TW' ? 'zh-Hant' : l);
const perMyMemory = (l) => (l === 'zh-Hant-TW' ? 'zh-TW' : l);
export const daTradurre = (lang) => Boolean(lang) && lang !== 'meow' && base(lang) !== getLang();

const entro = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('tempo')), ms))]);
const _motori = new Map();     // "da>a" → Translator | null

/** Il traduttore del browser per questa coppia, o null. Va chiamato dentro un clic: il primo scaricamento lo pretende. */
async function delBrowser(da, a, avanza) {
  if (!('Translator' in self)) return null;
  const k = `${da}>${a}`;
  if (_motori.has(k)) return _motori.get(k);
  try {
    const c = { sourceLanguage: perBrowser(da), targetLanguage: a };
    const stato = await entro(self.Translator.availability(c), 4000);
    if (stato === 'unavailable') { _motori.set(k, null); return null; }
    const t = await entro(self.Translator.create({ ...c, monitor: (m) => m.addEventListener('downloadprogress', (e) => avanza?.('scarica', e.loaded)) }), stato === 'available' ? 8000 : 90_000);
    _motori.set(k, t);
    return t;
  } catch { _motori.set(k, null); return null; }   // niente clic, niente spazio, API spenta: si passa a MyMemory
}

const BYTE = new TextEncoder();
const peso = (s) => BYTE.encode(s).length;

/** Pezzi sotto i 480 byte, tagliati a fine frase e solo se serve a fine parola. */
export function spezza(testo, max = 480) {
  if (peso(testo) <= max) return [testo];
  const out = []; let ora = '';
  const metti = (p) => {
    if (peso(ora + p) <= max) { ora += p; return; }
    if (ora) out.push(ora);
    ora = p;
  };
  for (const frase of testo.match(/[^.!?。؟।]+[.!?。؟।]*\s*/gu) || [testo]) {
    if (peso(frase) <= max) { metti(frase); continue; }
    for (const parola of frase.match(/\S+\s*/g) || []) {
      if (peso(parola) <= max) metti(parola);
      else for (const c of parola) metti(c);          // cinese e giapponese non hanno spazi
    }
  }
  if (ora) out.push(ora);
  return out;
}

let _finito = false;
async function myMemory(testo, da, a) {
  if (_finito) throw new Error('limite');
  const u = new URLSearchParams({ q: testo, langpair: `${perMyMemory(da)}|${a}` });
  const r = await fetch(`https://api.mymemory.translated.net/get?${u}`, { signal: AbortSignal.timeout(12_000), referrerPolicy: 'no-referrer' });
  const d = await r.json().catch(() => ({}));
  const t = d?.responseData?.translatedText || '';
  if (r.status === 429 || d.quotaFinished || /MYMEMORY WARNING/i.test(t)) { _finito = true; throw new Error('limite'); }
  if (!r.ok || !t || Number(d.responseStatus) >= 400) throw new Error('mymemory');
  // La risposta è testo con le entità HTML scritte per esteso.
  return new DOMParser().parseFromString(t, 'text/html').documentElement.textContent;
}

const memo = new Map();
const TITOLI = 'we_news_titles_tr';
let _titoli = null;

/** @returns {Promise<{ testo: string, motore: 'browser'|'mymemory' }>} */
export async function traduci(testo, da, { avanza, a = getLang() } = {}) {
  const k = `${da}>${a}|${testo}`;
  if (memo.has(k)) return memo.get(k);
  const t = await delBrowser(da, a, avanza);
  let r;
  if (t) r = { testo: await t.translate(testo), motore: 'browser' };
  else {
    const pezzi = [];
    for (const p of spezza(testo)) pezzi.push(/\p{L}/u.test(p) ? `${(await myMemory(p, da, a)).trim()}${/\s$/.test(p) ? ' ' : ''}` : p);
    r = { testo: pezzi.join(''), motore: 'mymemory' };
  }
  memo.set(k, r);
  return r;
}

/** Un titolo, ricordato fra una visita e l'altra. */
export async function traduciTitolo(id, testo, da) {
  const a = getLang();
  _titoli ??= ricordato(TITOLI, {});
  const k = `${id}|${a}`;
  if (_titoli[k]) return _titoli[k];
  const { testo: t } = await traduci(testo, da);
  _titoli[k] = t;
  const ks = Object.keys(_titoli);
  if (ks.length > 600) for (const x of ks.slice(0, 200)) delete _titoli[x];
  ricorda(TITOLI, _titoli);
  return t;
}

// ── Un articolo intero ─────────────────────────────────────────────────
const BLOCCHI = 'p,h2,h3,h4,h5,h6,li,td,th,summary,blockquote,pre,div';
const CONFINE = new Set(['A', 'IMG', 'BR', 'IFRAME', 'CODE', 'PRE', 'UL', 'OL', 'TABLE', 'DETAILS', 'P', 'DIV']);

/** I tratti di testo di seguito dentro lo stesso blocco: si traducono interi, non parola in grassetto per parola in grassetto. */
export function tratti(radice) {
  const out = []; let ora = null;
  const chiudi = () => { if (ora?.nodi.length && /\p{L}/u.test(ora.nodi.map((n) => n.data).join(''))) out.push(ora); ora = null; };
  const cammina = (n) => {
    for (const c of n.childNodes) {
      if (c.nodeType === Node.TEXT_NODE) { if (c.data) (ora ??= { nodi: [] }).nodi.push(c); continue; }
      if (c.nodeType !== Node.ELEMENT_NODE) continue;
      if (c.hasAttribute('data-content-link') || c.classList.contains('wp-art-ent') || c.classList.contains('wp-art-emote') || c.classList.contains('wp-art-chan') || c.classList.contains('wp-art-gioco')) { chiudi(); continue; }
      const taglia = CONFINE.has(c.tagName) || c.matches(BLOCCHI);
      if (taglia) chiudi();
      if (c.tagName !== 'CODE' && c.tagName !== 'PRE') cammina(c);
      if (taglia) chiudi();
    }
  };
  cammina(radice); chiudi();
  return out;
}

/** Mette la traduzione nel tratto. Lo stile resta quello del nodo che portava la maggior parte del testo. */
function posa(tratto, testo) {
  const { nodi } = tratto;
  const tot = nodi.reduce((s, n) => s + n.data.length, 0);
  const grosso = nodi.reduce((x, y) => (y.data.length > x.data.length ? y : x));
  const intero = nodi.map((n) => n.data).join('');
  const t = (/^\s/.test(intero) ? ' ' : '') + testo.trim() + (/\s$/.test(intero) ? ' ' : '');
  const dove = grosso.data.length >= tot * 0.5 ? grosso : nodi[0];
  for (const n of nodi) n.data = n === dove ? t : '';
}

/**
 * Traduce il corpo (un clone di quello mostrato) sul posto.
 * @returns {Promise<{ motore: string|null, parziale: boolean }>}
 */
export async function traduciCorpo(corpo, da, { avanza, fermo, a } = {}) {
  const lista = tratti(corpo);
  let fatti = 0; let motore = null; let parziale = false;
  // Uno alla volta fino al primo esito (può servire lo scaricamento), poi a quattro.
  const uno = async (t) => {
    if (fermo?.()) return;
    const testo = t.nodi.map((n) => n.data).join('');
    try { const r = await traduci(testo.trim(), da, { avanza, a }); motore ??= r.motore; posa(t, r.testo); } catch { parziale = true; }
    avanza?.('traduci', ++fatti / lista.length);
  };
  if (lista.length) await uno(lista[0]);
  let i = 1;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < lista.length && !fermo?.()) await uno(lista[i++]); }));
  return { motore, parziale };
}

export const limiteFinito = () => _finito;
export const googleUrl = (testo, da) => `https://translate.google.com/?${new URLSearchParams({ sl: base(da) || 'auto', tl: getLang(), op: 'translate', text: testo.slice(0, 4500) })}`;

const AUTO = 'we_news_autotr';
export const autoOn = () => ricordato(AUTO, false) === true;
export const setAuto = (v) => ricorda(AUTO, Boolean(v));
