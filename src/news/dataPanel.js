/* ══════════════════════════════════════════════════════════════
   NEWS → Scrivi — i dati del tool a portata di clic
   ------------------------------------------------------------------
   Tre porte sugli stessi dati (blocks.js, autoArticles.js), perché si scrive in tre modi:
   · il foglio bianco propone articoli già stesi (`partenze`);
   · la colonna accanto tiene un soggetto, le sue notizie della settimana già
     in frase e i suoi pezzi, un clic l'uno;
   · nel testo «/» li cerca per nome senza lasciare la tastiera (`comandi`).
   Il soggetto scelto resta fra una bozza e l'altra: chi scrive della sua
   nazione scrive quasi sempre della sua nazione.
   ══════════════════════════════════════════════════════════════ */

import { showToast } from '../diplomacy/utils.js';
import { state } from '../diplomacy/state.js';
import { delGiorno, fattiDi, scriviArticolo } from './autoArticles.js';
import { battaglieDaScegliere, nomeSogg, numeri, pezziPer, scriviPezzo } from './blocks.js';
import { notiziaInVista, paragrafoGioco, titoloNotizia } from './digest.js';
import { chiudiPop, finestrella } from './editor.js';
import { etichetta, noto } from './entities.js';
import { dT } from './i18nData.js';
import { inLingua } from './i18n.js';
import { wT } from './i18nWrite.js';
import { bandiera, compatto, dopo, esc, giorno, nomeNazione, nomeRegione, num, ricorda, ricordato } from './util.js';

const CHIAVE = 'we_news_subj';
const norma = (s) => s.toLocaleLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
const svg = (d) => `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${d}"/></svg>`;
const ICONA = {
  mondo: svg('M10 2.500a7.500 7.500 0 1 0 0 15 7.500 7.500 0 0 0 0-15M2.500 10h15M10 2.500c5 5 5 10 0 15M10 2.500c-5 5-5 10 0 15'),
  uno: svg('M4.500 17.500v-15M4.500 3.500c4-2 7 2 11 0v8c-4 2-7-2-11 0'),
  due: svg('M10 2.500v15M3 5.500h4.500v9H3zM12.500 5.500H17v9h-4.500z'),
  battaglia: svg('m3 3 10 10M17 3 7 13M11.500 14.500l3-3M8.500 14.500l-3-3M14 14l3 3M6 14l-3 3'),
  alleanza: svg('M10 2.500 16.500 6v8L10 17.500 3.500 14V6zM10 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6'),
  mercato: svg('M2.500 14.500 7.500 9l3.500 3 6.500-7M13 5h4.500v4.500'),
};
const PIU = svg('M10 4v12M4 10h12');

/** Nazioni e alleanze il cui nome contiene il testo: dalla memoria, quindi subito. */
function trova(q, tipi, fuori = []) {
  const t = norma(q.trim()); const out = [];
  if (tipi.includes('country')) for (const n of state.nazioniGlobal || []) if (norma(n.name || '').includes(t)) out.push({ t: 'country', id: n._id, n: n.name, peso: n.rankings?.countryActivePopulation?.value || 0 });
  if (tipi.includes('alliance')) for (const [id, a] of state.allianceMap || []) if (norma(a.name || '').includes(t)) out.push({ t: 'alliance', id, n: a.name, peso: 500 });
  const inizia = (x) => (norma(x.n).startsWith(t) ? 1 : 0);
  return out.filter((x) => !fuori.some((y) => y.id === x.id)).sort((a, b) => (t ? inizia(b) - inizia(a) : 0) || b.peso - a.peso).slice(0, 8);
}
const voce = (x) => `<button type="button" role="option" data-t="${x.t}" data-i="${x.id}">${etichetta(x.t, x.id)}</button>`;

/** Casella con elenco. Senza testo mostra le più popolose: si può scegliere senza scrivere. */
function casella(el, { ph, tipi, fuori = () => [], scelta, subito = true }) {
  el.innerHTML = `<input class="wp-nw-in" type="search" autocomplete="off" placeholder="${esc(ph)}" aria-label="${esc(ph)}"><div class="wp-ed-res" role="listbox"></div>`;
  const [inp, res] = el.children;
  const mostra = () => { const l = trova(inp.value, tipi, fuori()); res.innerHTML = l.map(voce).join('') || `<p class="wp-nw-dim">${esc(wT('nothing'))}</p>`; };
  inp.addEventListener('input', dopo(mostra, 80));
  inp.addEventListener('focus', mostra);
  if (!subito) el.addEventListener('focusout', (e) => { if (!el.contains(e.relatedTarget)) res.replaceChildren(); });
  el.addEventListener('keydown', (e) => {
    const b = document.activeElement;
    if (e.key === 'Enter' && b === inp) { e.preventDefault(); res.querySelector('button')?.click(); }
    if (e.key === 'ArrowDown') { e.preventDefault(); (b === inp ? res.querySelector('button') : b.nextElementSibling)?.focus(); }
    if (e.key === 'ArrowUp' && b !== inp) { e.preventDefault(); (b.previousElementSibling || inp).focus(); }
    if (e.key === 'Escape' && !subito && res.children.length) { e.stopPropagation(); res.replaceChildren(); }
  });
  // Safari non dà il fuoco a un bottone premuto: senza questo l'elenco sparirebbe prima del clic.
  res.addEventListener('mousedown', (e) => e.preventDefault());
  res.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) scelta({ t: b.dataset.t, id: b.dataset.i }); });
  if (subito) mostra();
}

/**
 * @param {{ lingua: () => string, puo: () => boolean, inserisci: (html: string) => void, testo: (t: string) => void, articolo: (a: object) => void, modelli: () => Array<[string, () => void]> }} ctx
 */
export function creaDati(ctx) {
  const leggi = () => (ricordato(CHIAVE, []) || []).filter((s) => s?.id && noto(s.t, s.id)).slice(0, 2);
  let sogg = leggi();
  let col = null;
  const tieni = () => ricorda(CHIAVE, sogg);

  /** Il bottone lavora: gli altri aspettano, e un guasto si dice. */
  async function lavora(btn, fn) {
    if (btn?.getAttribute('aria-busy') === 'true') return;
    btn?.setAttribute('aria-busy', 'true');
    try { if (await fn() === false) showToast(dT('noData'), 'info'); } catch (err) { console.warn('[news] dati:', err.message); showToast(dT('noData'), 'error'); } finally { btn?.removeAttribute('aria-busy'); }
  }
  const pezzo = (id, btn, l = sogg) => lavora(btn, async () => { const h = await scriviPezzo(id, l, ctx.lingua()); if (!h) return false; ctx.inserisci(h); return true; });

  // ── Le notizie già scritte ───────────────────────────────────────────
  let fatti = []; let giroF = 0;
  /** Del soggetto scelto, gli ultimi sette giorni; senza, il mondo di oggi. Nella lingua dell'articolo. */
  async function novita(el) {
    const n = ++giroF; fatti = [];
    try { fatti = (await (sogg.length ? fattiDi(sogg) : delGiorno())).slice(0, sogg.length ? 8 : 6); } catch (err) { console.warn('[news] notizie:', err.message); }
    if (n !== giroF || !el.isConnected) return;
    el.innerHTML = fatti.length ? inLingua(ctx.lingua(), () => fatti.map((f, i) => `<li><button type="button" data-f="${i}" dir="auto">${PIU}<span>${notiziaInVista(f)}${sogg.length ? `<small>${esc(quandoE(f))}</small>` : ''}</span></button></li>`).join('')) : `<li class="wp-nw-dim">${esc(dT('noNews'))}</li>`;
  }
  const quandoE = (f) => giorno(f.giornata ? f.ts - 1 : f.ts, { day: 'numeric', month: 'long' });
  const mettiFatto = (f) => ctx.inserisci(inLingua(ctx.lingua(), () => `<p>${paragrafoGioco(f, { data: sogg.length ? quandoE(f) : '' })}</p>`));
  const articolo = (tipo, x, btn) => lavora(btn, async () => { ctx.articolo(await scriviArticolo(tipo, x, ctx.lingua())); return true; });

  // ── Scelte che chiedono un soggetto ──────────────────────────────────
  function chiediUno(btn, tipi, ph, poi) { finestrella(btn, (el) => casella(el, { ph, tipi, scelta: (s) => { chiudiPop(); poi(s); } }), 'wp-ed-cerca'); }
  function chiediDue(btn) {
    finestrella(btn, (el) => casella(el, { ph: dT('pickFirst'), tipi: ['country', 'alliance'], scelta: (a) => {
      casella(el, { ph: dT('pickSecond', { a: nomeSogg(a) }), tipi: ['country', 'alliance'], fuori: () => [a], scelta: (b) => { chiudiPop(); sogg = [a, b]; tieni(); colonna(); articolo('soggetti', [a, b], btn); } });
      el.querySelector('input').focus();
    } }), 'wp-ed-cerca');
  }
  function chiediBattaglia(btn, l = []) {
    finestrella(btn, (el) => {
      el.innerHTML = `<h6>${esc(dT('pickBattle'))}</h6><p class="wp-nw-dim">…</p>`;
      battaglieDaScegliere(l).then((b) => {
        if (!el.isConnected) return;
        el.innerHTML = `<h6>${esc(dT('pickBattle'))}</h6>${b.length ? `<div class="wp-dt-batt">${b.map((x) => `<button type="button" data-id="${x.id}"><b>${esc(nomeRegione(x.regionId))}</b><span>${bandiera(x.attacker.countryId)}${esc(nomeNazione(x.attacker.countryId))} – ${bandiera(x.defender.countryId)}${esc(nomeNazione(x.defender.countryId))}</span><small>${x.live ? `<em>${esc(dT('underway'))}</em>` : esc(giorno(x.endedAt))} · ${esc(compatto(x.attacker.damages + x.defender.damages))}</small></button>`).join('')}</div>` : `<p class="wp-nw-dim">${esc(dT('noData'))}</p>`}`;
        el.addEventListener('click', (e) => { const id = e.target.closest('[data-id]')?.dataset.id; if (id) { chiudiPop(); articolo('battaglia', { id }, btn); } });
        el.scrollIntoView({ block: 'nearest' });
      }, () => { if (el.isConnected) el.querySelector('p').textContent = dT('noData'); });
    }, 'wp-ed-pub');
  }
  const PARTENZE = [
    ['mondo', 'aDay', (b) => articolo('mondo', null, b)],
    ['uno', 'aNation', (b) => chiediUno(b, ['country'], dT('aNation'), (s) => { sogg = [s]; tieni(); colonna(); articolo('soggetti', [s], b); })],
    ['due', 'aVs', chiediDue],
    ['battaglia', 'aBattle', (b) => chiediBattaglia(b)],
    ['alleanza', 'aAlly', (b) => chiediUno(b, ['alliance'], dT('aAlly'), (s) => { sogg = [s]; tieni(); colonna(); articolo('soggetti', [s], b); })],
    ['mercato', 'aMarket', (b) => articolo('mercato', null, b)],
  ];

  /** Il foglio bianco: articoli già stesi, e sotto le tracce vuote di prima. */
  function partenze(el) {
    const vuote = ctx.modelli();
    el.innerHTML = `<h3>${esc(dT('start'))}</h3><ul>${PARTENZE.map(([ic, k], i) => `<li><button type="button" data-p="${i}">${ICONA[ic]}<b>${esc(dT(k))}</b><span>${esc(dT(`${k}D`))}</span></button></li>`).join('')}</ul>
      <p class="wp-dt-vuote"><span>${esc(dT('orEmpty'))}</span>${vuote.map(([n], i) => `<button type="button" class="wp-nw-link" data-v="${i}">${esc(n)}</button>`).join('')}</p>`;
    el.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.p) PARTENZE[b.dataset.p][2](b); else vuote[b.dataset.v][1]();
    };
  }

  // ── La colonna ───────────────────────────────────────────────────────
  function colonna(el = col) {
    col = el; if (!el) return;
    const puo = ctx.puo(); const { suoi, mondo } = pezziPer(sogg);
    const riga = (z) => { const n = z.quanto?.(sogg); return n === 0 ? '' : `<li><button type="button" data-z="${z.id}">${PIU}<span>${esc(dT(z.id))}</span>${n ? `<small>${num(n)}</small>` : ''}</button></li>`; };
    const chip = sogg.map((s, i) => `<span class="wp-dt-chi">${etichetta(s.t, s.id)}<button type="button" data-x="${i}" aria-label="${esc(`${wT('remove')}: ${nomeSogg(s)}`)}">${svg('m5 5 10 10M15 5 5 15')}</button></span>`).join('');
    el.classList.toggle('ferma', !puo);
    el.innerHTML = `<section class="wp-dt-sogg"><h6>${esc(dT('subject'))}</h6><div class="wp-dt-chips">${chip || `<span class="wp-dt-chi mondo">${ICONA.mondo}<b>${esc(dT('world'))}</b></span>`}</div>
        ${sogg.length < 2 ? '<div class="wp-dt-cerca"></div>' : ''}</section>
      <button type="button" class="wp-nw-btn primary wp-dt-tutto" data-a="tutto">${esc(dT('whole'))}</button>
      ${sogg.length ? `<button type="button" class="wp-nw-btn wp-dt-tutto" data-a="battaglia">${esc(dT('aBattle'))}…</button>` : ''}
      ${puo ? '' : `<p class="wp-nw-dim">${esc(dT('readOnlyHint'))}</p>`}
      <h6>${esc(dT(sogg.length ? 'news7' : 'news1'))}</h6><ul class="wp-dt-fatti"><li class="wp-nw-dim">…</li></ul>
      ${suoi.length ? `<h6>${esc(dT('blocks'))}</h6><ul>${suoi.map(riga).join('')}</ul>` : ''}
      ${sogg.map((s) => `<h6>${esc(dT('numbers'))}${sogg.length > 1 ? ` · ${esc(nomeSogg(s))}` : ''}</h6><div class="wp-dt-num">${numeri(s).map(([k, v], i) => `<button type="button" data-n="${s.id}:${i}"><b>${esc(v)}</b><span>${esc(k)}</span></button>`).join('')}</div>`).join('')}
      <h6>${esc(dT(sogg.length ? 'fromWorld' : 'blocks'))}</h6><ul>${mondo.map(riga).join('')}</ul>
      <p class="wp-nw-dim">${esc(dT('hint'))}</p>`;
    novita(el.querySelector('.wp-dt-fatti'));
    const c = el.querySelector('.wp-dt-cerca');
    if (c) casella(c, { ph: dT(sogg.length ? 'secondSubj' : 'addSubj'), tipi: ['country', 'alliance'], fuori: () => sogg, subito: false, scelta: (s) => { sogg = [...sogg, s].slice(0, 2); tieni(); colonna(); } });
    el.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.x) { sogg = sogg.filter((_, i) => i !== Number(b.dataset.x)); tieni(); colonna(); }
      else if (b.dataset.f) { if (ctx.puo()) mettiFatto(fatti[b.dataset.f]); }
      else if (b.dataset.z) { if (ctx.puo()) pezzo(b.dataset.z, b); }
      else if (b.dataset.n) { const [id, i] = b.dataset.n.split(':'); if (ctx.puo()) ctx.testo(numeri(sogg.find((s) => s.id === id), ctx.lingua())[i][1]); }
      else if (b.dataset.a === 'tutto') articolo(sogg.length ? 'soggetti' : 'mondo', sogg, b);
      else if (b.dataset.a === 'battaglia') chiediBattaglia(b, sogg);
    };
  }

  /** Quello che «/» trova: pezzi e numeri del soggetto, poi il mondo. */
  function comandi(q) {
    const t = norma(q.trim()); const { suoi, mondo } = pezziPer(sogg); const chi = sogg.map(nomeSogg).join(' – ');
    const l = [...suoi.map((z) => [z, chi]), ...mondo.map((z) => [z, dT('world')])].filter(([z]) => z.quanto?.(sogg) !== 0)
      .map(([z, dove]) => ({ n: dT(z.id), html: `<b>${esc(dT(z.id))}</b><small>${esc(dove)}</small>`, fai: () => pezzo(z.id, null) }));
    for (const f of fatti) { const n = inLingua(ctx.lingua(), () => titoloNotizia(f)); l.push({ n, html: `<b>${esc(n)}</b><small>${esc(dT('news1'))}</small>`, fai: () => mettiFatto(f) }); }
    for (const s of sogg) for (const [k, v] of numeri(s, ctx.lingua())) l.push({ n: `${k} ${nomeSogg(s)}`, html: `<b>${esc(k)}: ${esc(v)}</b><small>${esc(nomeSogg(s))}</small>`, fai: () => ctx.testo(v) });
    // Prima chi comincia così: «/gio» vuol dire giocatori, non «regioni».
    const posto = (x) => { const i = norma(x.n).indexOf(t); return i <= 0 ? i : norma(x.n)[i - 1] === ' ' ? 1 : 2; };
    return l.map((x) => [posto(x), x]).filter(([i]) => i >= 0).sort((x, y) => x[0] - y[0]).map(([, x]) => x);
  }

  /** Aperti da un link le nazioni arrivano dopo l'editor: main.js richiama qui quando ci sono. */
  const aggiorna = () => { sogg = leggi(); colonna(); };
  return { partenze, colonna, comandi, aggiorna };
}
