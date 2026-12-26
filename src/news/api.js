/* ══════════════════════════════════════════════════════════════
   NEWS — da dove arrivano articoli e giornale
   ------------------------------------------------------------------
   L'elenco viene dall'archivio del nostro server (/articles): è lì che
   esistono nazionalità, ricerca nel testo e ordinamenti. Se non
   risponde si ricade sull'API del gioco, che sa filtrare solo lingua e
   categoria, e la vista lo dichiara.

   L'articolo INTERO si legge sempre dal gioco, dal browser di chi apre:
   così la lettura conta per chi l'ha scritto.
   ══════════════════════════════════════════════════════════════ */

import { WARERA_CACHE_BASE } from '../diplomacy/config.js';
import { trpcBatchManual } from '../shared/trpcClient.js';
import { ricorda, ricordato } from './util.js';

async function server(path, ms = 12_000) {
  const res = await fetch(`${WARERA_CACHE_BASE}${path}`, { signal: AbortSignal.timeout(ms) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

let _giuFino = 0;       // server muto: non si riprova a ogni tasto premuto

/**
 * @param {{ lang?:string[], cat?:string[], country?:string[], author?:string, ids?:string[], q?:string, days?:number, sort?:string }} f
 * @returns {Promise<{ items: object[], users: object, total: number|null, ridotto: boolean, cursor?: string }>}
 */
export async function leggiArticoli(f, { offset = 0, cursor = null, limit = 24 } = {}) {
  if (Date.now() > _giuFino && !cursor) {
    const p = new URLSearchParams({ limit, offset });
    for (const k of ['lang', 'cat', 'country', 'ids']) if (f[k]?.length) p.set(k, f[k].join(','));
    if (f.author) p.set('author', f.author);
    if (f.q) p.set('q', f.q);
    if (f.days) p.set('days', f.days);
    if (f.sort) p.set('sort', f.sort);
    try { return { ...await server(`/articles?${p}`), ridotto: false }; } catch { _giuFino = Date.now() + 60_000; }
  }
  return dalGioco(f, cursor, limit);
}

async function dalGioco(f, cursor, limit) {
  const type = f.days === 1 ? 'daily' : f.days === 7 ? 'weekly' : f.sort && f.sort !== 'last' ? 'top' : 'last';
  const [r] = await trpcBatchManual([['article.getArticlesPaginated', {
    type, limit, ...(cursor ? { cursor } : {}), ...(f.lang?.length ? { languages: f.lang } : {}), ...(f.cat?.length ? { categories: f.cat } : {}),
  }]]);
  if (!r) throw new Error('articoli');
  const items = (r.items || []).map(rigaDaArticolo);
  const ids = [...new Set(items.map((a) => a.author).filter(Boolean))];
  const u = ids.length ? await trpcBatchManual(ids.map((userId) => ['user.getUserLite', { userId }])).catch(() => []) : [];
  const users = {};
  ids.forEach((id, i) => { if (u[i]) users[id] = [u[i].username, u[i].avatarUrl || null]; });
  for (const a of items) a.country = u[ids.indexOf(a.author)]?.country || null;
  return { items, users, total: null, ridotto: true, cursor: r.nextCursor || null };
}

/** L'articolo del gioco nella forma dell'archivio. */
export function rigaDaArticolo(a) {
  const doc = new DOMParser().parseFromString(a.content || '', 'text/html');
  const testo = (doc.body.textContent || '').replace(/\s+/g, ' ').trim();
  const s = a.stats || {};
  return {
    id: a._id, title: a.title, lang: a.language, cat: a.category, author: a.author, country: null, pub: Date.parse(a.publishedAt || a.createdAt) || 0,
    likes: s.likes || 0, dislikes: s.dislikes || 0, views: s.views || 0, comments: s.comments || 0, tips: s.tips || 0,
    img: doc.querySelector('img[src^="https:"]')?.getAttribute('src') || null, excerpt: testo.slice(0, 260), len: testo.length,
  };
}

let _facets = null;
export function leggiFacets(days) {
  if (_facets?.days !== days) {
    const p = server(`/articles/facets?days=${days || 0}`).catch((e) => { _facets = null; throw e; });
    _facets = { days, p };
  }
  return _facets.p;
}

/** Il documento intero, contandolo come lettura. `null` se nel gioco non c'è più. */
export async function leggiArticolo(id) {
  const [a] = await trpcBatchManual([['article.getArticleById', { articleId: id }]]);
  return a || null;
}

export const leggiGiornale = (day) => server(`/digest${day ? `?day=${day}` : ''}`, 20_000);

/** Chi teneva ogni regione a `ts`: { regione: nazione }. Il passato non cambia: si legge una volta. */
const _possesso = new Map();
export function leggiPossesso(ts) {
  if (!_possesso.has(ts)) _possesso.set(ts, server(`/region-history/at?ts=${ts}`).then((r) => r.regions || null).catch((e) => { _possesso.delete(ts); throw e; }));
  return _possesso.get(ts);
}

export async function leggiUtente(id) {
  const [u] = await trpcBatchManual([['user.getUserLite', { userId: id }]]).catch(() => []);
  return u || null;
}

// ── Articoli salvati: solo in questo browser ───────────────────────────
const SALVATI = 'we_news_saved';
export const salvati = () => ricordato(SALVATI, []);
export const eSalvato = (id) => salvati().includes(id);
export function salvaArticolo(id) {
  const s = salvati();
  ricorda(SALVATI, s.includes(id) ? s.filter((x) => x !== id) : [id, ...s].slice(0, 100));
  return eSalvato(id);
}
