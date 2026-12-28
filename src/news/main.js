/* ══════════════════════════════════════════════════════════════
   NEWS — giornale, diretta, articoli, scrittura, redazioni
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26). La News di prima (il ticker fermo e
   raggruppato, src/app/newsView.js) è rimasta com'era ed è la scheda «In
   diretta»; davanti c'è il giornale del giorno. Scrivi e Redazioni si
   scaricano solo quando servono: l'editor da solo pesa più di tutto il
   resto della sezione.

   Indirizzi: ?section=news&tab=articles&article=<id>, &tab=paper&day=…

   In cima, fra le linguette e la scheda, sta sempre l'ultimo articolo di chi
   fa WarEra+ (richiesta del 2026-12-28): si legge dall'archivio del server,
   quindi uno nuovo compare da solo. Senza server il riquadro non c'è: l'API
   del gioco non sa filtrare per autore. Sparisce mentre si scrive o si legge.
   ══════════════════════════════════════════════════════════════ */

import '../styles/news.css';
import '../styles/newsPlus.css';
import { nT } from './i18n.js';
import { esc, fa } from './util.js';
import { leggiArticoli } from './api.js';
import { state } from '../diplomacy/state.js';
import { loadRegions } from '../diplomacy/regions.js';
import { loadModule } from '../shared/lazyModule.js';
import { wireTabKeys } from '../shared/insHead.js';
import { trackEvent } from '../shared/analytics.js';
import { dropBack, hasBack, pushBack, updateBackParams } from '../app/backNav.js';

const TABS = [['paper', 'tabPaper'], ['live', 'tabLive'], ['articles', 'tabArticles'], ['write', 'tabWrite'], ['rooms', 'tabRooms']];
let root = null; let tab = 'paper'; let articolo = null; let giorno; let legata = false;
const moduli = {};
const AUTORE = '69d2ed249f38d300d59a2af1';
let ultimo = null;   // { a: riga dell'archivio, nome }

export async function initNewsSection(container, link = {}) {
  root = container;
  if (link.tab && TABS.some((t) => t[0] === link.tab)) tab = link.tab;
  if (link.day !== undefined) giorno = /^\d{4}-\d{2}-\d{2}$/.test(link.day || '') ? link.day : null;
  root.innerHTML = `<div class="wp-nw"><nav class="wp-nw-tabs" role="tablist">${TABS.map(([id, k]) => `<button type="button" role="tab" data-tab="${id}">${esc(nT(k))}</button>`).join('')}</nav>
    <a class="wp-nw-mine" hidden></a>
    ${TABS.map(([id]) => `<div class="wp-nw-panel" data-panel="${id}" role="tabpanel" hidden></div>`).join('')}<div class="wp-nw-panel" data-panel="reader" hidden></div></div>`;
  root.querySelector('.wp-nw-tabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) vai(b.dataset.tab); });
  wireTabKeys(root);
  root.querySelector('.wp-nw-mine').addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.button || !ultimo) return;
    e.preventDefault();
    apriArticolo(ultimo.a.id);
  });
  disegnaUltimo();
  cercaUltimo();
  if (!legata) { legata = true; window.addEventListener('wareraplus:langchange', ritraduci); }
  // Da un link si arriva prima della mappa: nomi senza colore e nessuna nazione da scegliere. Appena è pronta si rimedia.
  if (!state.nationBaseColorMap?.size) window.addEventListener('wareraplus:diplomacy-ready', () => { if (tab === 'paper') moduli.paper?.ritraduciGiornale(); if (tab === 'live') moduli.live?.ridisegnaDiretta(); moduli.write?.aggiornaDati(); }, { once: true });
  // Il nome di una regione vive qui; sulla mappa si carica in ritardo.
  if (!Object.keys(state.regionData || {}).length) await loadRegions().catch(() => {});
  if (/^[0-9a-f]{24}$/i.test(link.article || '')) { segna('articles'); await apriArticolo(link.article); } else await vai(tab, link);
}

const pan = (id) => root.querySelector(`[data-panel="${id}"]`);
function mostra(id) {
  for (const p of root.querySelectorAll('.wp-nw-panel')) p.hidden = p.dataset.panel !== id;
  mostraUltimo(id);
}
function mostraUltimo(id = articolo ? 'reader' : tab) { root.querySelector('.wp-nw-mine').hidden = !ultimo || id === 'write' || id === 'reader'; }

async function cercaUltimo() {
  try {
    const r = await leggiArticoli({ author: AUTORE, sort: 'last' }, { limit: 1 });
    const a = r.items?.[0];
    if (r.ridotto || a?.author !== AUTORE) return;
    ultimo = { a, nome: r.users?.[AUTORE]?.[0] || 'frappa10' };
    disegnaUltimo();
  } catch (err) { console.warn('[news] ultimo articolo:', err.message); }
}

function disegnaUltimo() {
  const el = root.querySelector('.wp-nw-mine');
  if (ultimo) {
    const { a, nome } = ultimo;
    const img = a.img && /^https:/.test(a.img) ? `<img src="${esc(a.img)}" alt="" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
    el.href = `?section=news&tab=articles&article=${a.id}`;
    el.innerHTML = `${img}<span><small>${esc(nT('latestBy', { n: nome }))}<time>${esc(fa(a.pub))}</time></small><b dir="auto">${esc(a.title)}</b></span>`;
  }
  mostraUltimo();
}
function segna(id) {
  tab = id;
  for (const b of root.querySelectorAll('.wp-nw-tabs [data-tab]')) { const on = b.dataset.tab === id; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

export async function vai(id, link = {}) {
  if (tab === 'write' && id !== 'write' && moduli.write) moduli.write.lasciaScrivi?.();
  if (tab === 'paper' && id !== 'paper') moduli.paper?.stopPaperTab();
  chiudiArticolo({ torna: false });
  segna(id); mostra(id);
  updateBackParams('news', { tab: id === 'paper' ? null : id, day: id === 'paper' ? giorno || null : null, draft: null, paper: null });
  const el = pan(id);
  if (!el.dataset.on) el.innerHTML = `<p class="wp-nw-empty">${esc(nT('loading'))}</p>`;
  try {
    if (id === 'paper') { moduli.paper = await loadModule(() => import('./digest.js'), 'news'); await moduli.paper.initPaperTab(el, { day: giorno, vai, onOpen: apriArticolo, onEdit: modifica, onDay: (d) => { giorno = d; updateBackParams('news', { tab: null, day: d }); } }); }
    if (id === 'live') { moduli.live = await loadModule(() => import('../app/newsView.js'), 'news'); await moduli.live.initNewsView(el); }
    if (id === 'articles') { moduli.articles = await loadModule(() => import('./articles.js'), 'news'); if (!el.dataset.on) await moduli.articles.initArticlesTab(el, { onOpen: apriArticolo }); }
    if (id === 'write') { moduli.write = await loadModule(() => import('./write.js'), 'news'); await moduli.write.initWriteTab(el, { bozza: link.draft, vai }); }
    if (id === 'rooms') { moduli.rooms = await loadModule(() => import('./rooms.js'), 'news'); await moduli.rooms.initRoomsTab(el, { vai, onOpen: apriArticolo, giornale: link.paper }); }
    el.dataset.on = '1';
  } catch (err) {
    console.error('[news] scheda non caricata:', err);
    el.innerHTML = `<p class="wp-nw-empty">${esc(nT('loadError'))}<br><button type="button" class="wp-nw-btn">${esc(nT('retry'))}</button></p>`;
    el.querySelector('button').addEventListener('click', () => vai(id, link));
  }
  trackEvent(`news-tab-${id}`);
}

// ── L'articolo aperto sta sopra la scheda da cui viene ─────────────────
let daScheda = 'articles'; let scroll = 0;
async function apriArticolo(id) {
  const m = await loadModule(() => import('./reader.js'), 'news');
  if (!articolo) { daScheda = tab; scroll = root.scrollTop; }
  articolo = id;
  mostra('reader'); root.scrollTop = 0;
  if (hasBack('news/article')) updateBackParams('news/article', { tab: 'articles', article: id });
  else pushBack('news/article', () => chiudiArticolo(), () => Boolean(articolo), { tab: 'articles', article: id });
  await m.apriLettore(pan('reader'), id, {
    onBack: () => chiudiArticolo(),
    onEdit: modifica,
    onAuthor: async (a, nome) => { chiudiArticolo({ torna: false }); await vai('articles'); moduli.articles.mostraAutore(a, nome); },
  });
  trackEvent('news-article-open');
}
function chiudiArticolo({ torna = true } = {}) {
  if (!articolo) return;
  articolo = null;
  import('./reader.js').then((m) => m.chiudiLettore());
  dropBack('news/article');
  pan('reader').replaceChildren();
  if (!torna) return;
  if (!pan(daScheda).dataset.on) { vai(daScheda); return; }
  mostra(daScheda); root.scrollTop = scroll;
}

/** Un testo (articolo, edizione) come bozza nuova nell'editor. */
async function modifica(bozza) { await vai('write'); await moduli.write.nuovaDa(bozza); }

function ritraduci() {
  if (!root?.isConnected || !root.closest('.open')) return;
  for (const b of root.querySelectorAll('.wp-nw-tabs [data-tab]')) b.textContent = nT(TABS.find((t) => t[0] === b.dataset.tab)[1]);
  disegnaUltimo();
  if (articolo) { apriArticolo(articolo); }
  moduli.articles?.ritraduciArticoli();
  if (tab === 'paper') moduli.paper?.ritraduciGiornale();
  if (tab === 'write') moduli.write?.ritraduciScrivi();
  if (tab === 'rooms') moduli.rooms?.ritraduciRedazioni();
}

/** Alla chiusura dell'overlay: ferma i giri e salva la bozza aperta. */
export function fermaNews() { moduli.paper?.stopPaperTab(); moduli.write?.lasciaScrivi?.(); if (articolo) chiudiArticolo(); }
