/* ══════════════════════════════════════════════════════════════
   NEWS → Articoli — l'elenco di tutto quello che si scrive nel gioco
   ------------------------------------------------------------------
   Filtri (lingua, nazionalità dell'autore, categoria, periodo, autore),
   ricerca nel testo e quattro ordinamenti, tutti sull'archivio del server
   (vedi api.js). I filtri restano fra una visita e l'altra; un link
   condiviso porta l'articolo aperto, non i filtri di chi lo manda.
   ══════════════════════════════════════════════════════════════ */

import { categoria, lingua, nT } from './i18n.js';
import { leggiArticoli, leggiFacets, salvati } from './api.js';
import { bandiera, compatto, dopo, esc, fa, giorno, nomeNazione, num, ricorda, ricordato, ICO } from './util.js';
import { menuFiltro } from './filterMenu.js';
import { autoOn, daTradurre, setAuto, traduciTitolo } from './translate.js';
import { impara } from './entities.js';
import { getLang } from '../shared/i18n.js';

const FILTRI = 'we_news_filters';
const VUOTI = { lang: [], cat: [], country: [], author: '', authorName: '', q: '', days: 7, sort: 'last', saved: false };

let host = null; let apri = null;
let f = { ...VUOTI };
let righe = []; let users = {}; let totale = 0; let cursore = null; let ridotto = false;
let giro = 0;

export async function initArticlesTab(el, { onOpen }) {
  host = el; apri = onOpen;
  f = { ...VUOTI, ...ricordato(FILTRI, {}), q: '', author: '', authorName: '' };
  await disegna();
}

/** «Altri di questo autore»: tutti i suoi, senza gli altri filtri. */
export async function mostraAutore(id, nome) {
  f = { ...VUOTI, author: id, authorName: nome || '', days: 0 };
  await disegna();
}

const tieni = () => ricorda(FILTRI, { lang: f.lang, cat: f.cat, country: f.country, days: f.days, sort: f.sort });

async function disegna() {
  if (!host) return;
  host.innerHTML = `
    <div class="wp-nw-filters">
      <input type="search" class="wp-nw-in wp-nw-q" value="${esc(f.q)}" placeholder="${esc(nT('searchPh'))}" aria-label="${esc(nT('searchPh'))}" autocomplete="off">
      <span data-p="menu" class="wp-nw-fmenus"></span>
      <label class="wp-nw-sel"><span>${esc(nT('period'))}</span><select data-p="days">${[1, 7, 30, 0].map((d) => `<option value="${d}"${f.days === d ? ' selected' : ''}>${esc(nT(`d${d}`))}</option>`).join('')}</select></label>
      <label class="wp-nw-sel"><span>${esc(nT('sort'))}</span><select data-p="sort">${[['last', 'sLast'], ['likes', 'sLikes'], ['views', 'sViews'], ['comments', 'sComments']].map(([v, k]) => `<option value="${v}"${f.sort === v ? ' selected' : ''}>${esc(nT(k))}</option>`).join('')}</select></label>
      <button type="button" class="wp-nw-chip${f.saved ? ' on' : ''}" data-p="saved" aria-pressed="${f.saved}">${esc(nT('savedOnly'))}</button>
      <label class="wp-nw-switch" title="${esc(nT('autoTrHint'))}"><input type="checkbox" data-p="auto"${autoOn() ? ' checked' : ''}><i></i><span>${esc(nT('autoTr'))}</span></label>
    </div>
    <div class="wp-nw-meta" data-p="meta" aria-live="polite"></div>
    <div class="wp-nw-list" data-p="list"></div>
    <div class="wp-nw-foot" data-p="foot"></div>`;

  const p = (k) => host.querySelector(`[data-p="${k}"]`);
  host.querySelector('.wp-nw-q').addEventListener('input', dopo((e) => { f.q = e.target.value.trim(); carica(); }, 300));
  p('days').addEventListener('change', (e) => { f.days = Number(e.target.value); tieni(); menu(); carica(); });
  p('sort').addEventListener('change', (e) => { f.sort = e.target.value; tieni(); carica(); });
  p('saved').addEventListener('click', (e) => { f.saved = !f.saved; e.currentTarget.classList.toggle('on', f.saved); e.currentTarget.setAttribute('aria-pressed', f.saved); carica(); });
  p('auto').addEventListener('change', (e) => { setAuto(e.target.checked); lista(); });
  menu();
  await carica();
}

async function menu() {
  let fc = null;
  try { fc = await leggiFacets(f.days); } catch { /* i filtri si fanno con quello che si sa senza server */ }
  const dove = host?.querySelector('[data-p="menu"]');
  if (!dove) return;
  const con = (o, scelte) => { const k = Object.entries(o || {}); for (const s of scelte) if (!o?.[s]) k.push([s, 0]); return k; };
  const cambia = (k) => (s) => { f[k] = s; tieni(); carica(); };
  const lingue = con(fc?.lang || Object.fromEntries(['en', 'it', 'es', 'de', 'fr', 'nl', 'sv', 'pt', 'ar', 'hi', 'tr', 'pl', 'ro', 'lt', 'lv', 'ru', 'uk'].map((l) => [l, null])), f.lang);
  const mia = getLang();
  dove.replaceChildren(
    menuFiltro({ nome: nT('fLang'), scelte: f.lang, onChange: cambia('lang'),
      voci: lingue.map(([v, n]) => ({ v, n, l: lingua(v) })).sort((a, b) => (b.v === mia) - (a.v === mia)) }),
    ...(fc ? [menuFiltro({ nome: nT('fNation'), scelte: f.country, cerca: true, onChange: cambia('country'),
      voci: con(fc.country, f.country).map(([v, n]) => ({ v, n, l: nomeNazione(v), icona: bandiera(v) })) })] : []),
    menuFiltro({ nome: nT('fCat'), scelte: f.cat, onChange: cambia('cat'),
      voci: con(fc?.cat || Object.fromEntries(['news', 'politics', 'military', 'economy', 'guide', 'stats', 'election', 'entertainment', 'giveaway', 'begging', 'other', 'official'].map((c) => [c, null])), f.cat).map(([v, n]) => ({ v, n, l: categoria(v) })) }),
  );
  const nota = host.querySelector('[data-p="foot"]');
  if (nota && fc) nota.dataset.nota = [nT('nationNote'), fc.complete ? '' : nT('archiveFrom', { d: giorno(fc.coverageFrom, { day: 'numeric', month: 'long', year: 'numeric' }) })].filter(Boolean).join(' ');
}

async function carica(altri = false) {
  const mio = ++giro;
  const el = host.querySelector('[data-p="list"]');
  if (!altri) { righe = []; cursore = null; el.setAttribute('aria-busy', 'true'); if (!el.children.length) el.innerHTML = scheletro(); }
  const q = f.saved ? { ids: salvati(), days: 0, sort: f.sort, q: f.q, lang: f.lang, cat: f.cat, country: f.country } : f;
  try {
    if (f.saved && !q.ids.length) { totale = 0; ridotto = false; el.removeAttribute('aria-busy'); el.innerHTML = `<p class="wp-nw-empty">${esc(nT('noneSaved'))}</p>`; meta(); return; }
    const r = await leggiArticoli(q, { offset: righe.length, cursor: altri ? cursore : null });
    if (mio !== giro || !host.isConnected) return;
    const visti = new Set(righe.map((a) => a.id));
    righe = [...righe, ...r.items.filter((a) => !visti.has(a.id))];
    users = { ...users, ...r.users }; totale = r.total; cursore = r.cursor || null; ridotto = r.ridotto;
    for (const [id, [n, i]] of Object.entries(r.users)) impara('user', id, n, i);
    el.removeAttribute('aria-busy');
    lista(altri ? righe.length - r.items.length : 0);
  } catch (err) {
    if (mio !== giro) return;
    console.warn('[news] articoli:', err.message);
    el.removeAttribute('aria-busy');
    el.innerHTML = `<p class="wp-nw-empty">${esc(nT('loadError'))}<br><button type="button" class="wp-nw-btn">${esc(nT('retry'))}</button></p>`;
    el.querySelector('button').addEventListener('click', () => carica());
  }
}

const scheletro = () => '<div class="wp-nw-card wp-nw-sk"><span></span><b></b><p></p></div>'.repeat(6);

export function cartaArticolo(a, users, { grande = false } = {}) {
  const [nome, avatar] = users[a.author] || [];
  const img = a.img && /^https:/.test(a.img) ? `<img class="wp-nw-cimg" src="${esc(a.img)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  return `<a class="wp-nw-card${grande ? ' big' : ''}" href="?section=news&tab=articles&article=${a.id}" data-id="${a.id}" data-lang="${esc(a.lang || '')}">
    <span class="wp-nw-ckick">${esc(categoria(a.cat || 'other'))}<i>${esc(lingua(a.lang || 'en'))}</i></span>
    ${img}
    <b class="wp-nw-ctit" dir="auto">${esc(a.title)}</b>
    ${a.excerpt ? `<p class="wp-nw-cex" dir="auto">${esc(a.excerpt)}</p>` : ''}
    <span class="wp-nw-cby">${avatar ? `<img class="wp-nw-ava" src="${esc(avatar)}" alt="" loading="lazy" onerror="this.remove()">` : ''}${a.country ? bandiera(a.country) : ''}<bdi>${esc(nome || '…')}</bdi><time>${esc(fa(a.pub))}</time></span>
    <span class="wp-nw-cnum"><span title="${esc(nT('likes'))}">${ICO.voti} ${compatto(a.likes)}</span><span title="${esc(nT('views'))}">${ICO.viste} ${compatto(a.views)}</span><span title="${esc(nT('comments'))}">${ICO.commenti} ${compatto(a.comments)}</span></span>
  </a>`;
}

/** Il clic normale apre qui dentro; con Ctrl o tasto centrale il link vero apre una scheda. */
export function collegaCarte(el, onOpen) {
  el.addEventListener('click', (e) => {
    const c = e.target.closest('.wp-nw-card[data-id], [data-art]');
    if (!c || e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;
    e.preventDefault();
    onOpen(c.dataset.id || c.dataset.art);
  });
}

function lista(da = 0) {
  const el = host.querySelector('[data-p="list"]');
  if (!righe.length) { el.innerHTML = `<p class="wp-nw-empty">${esc(nT('none'))}</p>`; meta(); return; }
  const html = righe.slice(da).map((a) => cartaArticolo(a, users)).join('');
  if (da) el.insertAdjacentHTML('beforeend', html); else el.innerHTML = html;
  if (!el.dataset.on) { el.dataset.on = '1'; collegaCarte(el, (id) => apri(id, righe.find((a) => a.id === id))); }
  if (autoOn()) traduciTitoli(el);
  meta();
}

/** Uno alla volta: con MyMemory venti richieste insieme si fanno rifiutare. */
export async function traduciTitoli(el) {
  for (const c of [...el.querySelectorAll('.wp-nw-card[data-id]:not([data-tr])')]) {
    if (!el.isConnected || !autoOn()) return;
    c.dataset.tr = '1';
    if (!daTradurre(c.dataset.lang)) continue;
    const b = c.querySelector('.wp-nw-ctit');
    const prima = b.textContent;
    try { b.textContent = await traduciTitolo(c.dataset.id, prima, c.dataset.lang); b.title = prima; } catch { return; }
  }
}

function meta() {
  const m = host.querySelector('[data-p="meta"]'); const foot = host.querySelector('[data-p="foot"]');
  const attivi = f.lang.length || f.cat.length || f.country.length || f.q || f.author;
  m.innerHTML = `${totale != null ? `<span>${esc(nT('count', { n: num(totale) }))}</span>` : ''}
    ${f.author ? `<span class="wp-nw-chip on">${esc(nT('fAuthor'))}: ${esc(f.authorName || '…')}</span>` : ''}
    ${attivi ? `<button type="button" class="wp-nw-link">${esc(nT('clearAll'))}</button>` : ''}
    ${ridotto ? `<p class="wp-nw-warn">${esc(nT('noServer'))}</p>` : ''}`;
  m.querySelector('button')?.addEventListener('click', () => { f = { ...VUOTI, days: f.days || 7, sort: f.sort }; tieni(); disegna(); });
  const altro = ridotto ? cursore : righe.length < (totale || 0);
  foot.innerHTML = `${altro ? `<button type="button" class="wp-nw-btn">${esc(nT('more'))}</button>` : ''}${foot.dataset.nota ? `<p class="wp-nw-dim">${esc(foot.dataset.nota)}</p>` : ''}`;
  foot.querySelector('button')?.addEventListener('click', (e) => { e.currentTarget.disabled = true; carica(true); });
}

export const ritraduciArticoli = () => disegna();
