/* ══════════════════════════════════════════════════════════════
   NEWS → Giornale — la prima pagina, scritta dai fatti
   ------------------------------------------------------------------
   Il server manda id e numeri (/digest); facts.js li fa diventare notizie
   (un fatto e le frasi che gli danno un senso), qui prendono posto: la più
   pesante apre, sei le stanno accanto, le altre vanno nelle rubriche, con
   il loro contesto finché c'è posto e in elenco dopo.

   «Copia come articolo» usa le stesse notizie e le scrive nel formato
   degli articoli del gioco, con nazioni e regioni come entità vere.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { getLang } from '../shared/i18n.js';
import { linguaAttiva, nT } from './i18n.js';
import { fT } from './i18nFacts.js';
import { contesto, nomeMerce, notizie } from './facts.js';
import { leggiGiornale } from './api.js';
import { cartaArticolo, collegaCarte, traduciTitoli } from './articles.js';
import { autoOn, setAuto } from './translate.js';
import { bandiera, compatto, copiaHtml, esc, giorno, nomeNazione, nomeRegione, num, ora, quando, segno, tintaNazione } from './util.js';
import { apriNelTool, entita, impara, vedi } from './entities.js';
import { anteprime, spegni } from './hover.js';
import { campo, fascia } from './live.js';

let host = null; let ctx = null; let dati = null; let sfondo = null; let day = null; let giro = 0; let timer = null;
const OGNI = 5 * 60_000;

export async function initPaperTab(el, c) {
  host = el; ctx = c;
  if (c.day !== undefined) day = c.day || null;
  await carica();
  clearInterval(timer);
  // L'edizione in corso si rifà da sola; quella di un giorno finito no. A scheda nascosta si aspetta.
  timer = setInterval(() => { if (!day && !document.hidden && host?.offsetParent) carica({ zitto: true }); }, OGNI);
}
export const stopPaperTab = () => { clearInterval(timer); spegni(); };
export const ritraduciGiornale = () => { if (dati) disegna(); };

async function carica({ zitto = false } = {}) {
  const mio = ++giro;
  if (!zitto) { if (!dati) host.innerHTML = `<p class="wp-nw-empty">${esc(nT('loading'))}</p>`; else host.setAttribute('aria-busy', 'true'); }
  try {
    const d = await leggiGiornale(day);
    if (mio !== giro) return;
    // Il contesto sono archivi più grandi: se tarda, la pagina esce senza e si completa.
    const c = contesto(d); let puntuale = await Promise.race([c, new Promise((ok) => { setTimeout(ok, 2500, null); })]);
    if (mio !== giro) return;
    dati = d; sfondo = puntuale;
    if (!puntuale) c.then((x) => { if (mio === giro && host?.isConnected) { sfondo = x; disegna(); } });
    for (const [id, [n, i]] of Object.entries(d.articles?.users || {})) impara('user', id, n, i);
    disegna();
  } catch (err) {
    if (mio !== giro || zitto) return;
    console.warn('[news] giornale:', err.message);
    dati = null;
    host.innerHTML = `<p class="wp-nw-empty">${esc(nT('noDigest'))}<br><button type="button" class="wp-nw-btn" data-a="live">${esc(nT('tabLive'))}</button> <button type="button" class="wp-nw-btn" data-a="art">${esc(nT('tabArticles'))}</button> <button type="button" class="wp-nw-btn" data-a="r">${esc(nT('retry'))}</button></p>`;
    host.querySelector('[data-a=live]').addEventListener('click', () => ctx.vai('live'));
    host.querySelector('[data-a=art]').addEventListener('click', () => ctx.vai('articles'));
    host.querySelector('[data-a=r]').addEventListener('click', () => carica());
  } finally { host?.removeAttribute('aria-busy'); }
}

// ── Da notizia a testo: in pagina, o nel formato del gioco ─────────────
const nomeDi = (x) => (x.t === 'country' ? nomeNazione(x.id) : x.t === 'region' ? nomeRegione(x.id) : x.nome || '—');

/** Le stesse frasi per tutti e due gli usi: cambia solo come si scrive un'entità. */
export function frase(k, v, scrivi) {
  // Il segnaposto passa dall'escape senza cambiare, poi diventa l'entità.
  const pezzi = [];
  const vars = {};
  for (const [n, x] of Object.entries(v)) {
    vars[n] = Array.isArray(x) ? x.map((y) => { pezzi.push(y); return `\u0001${pezzi.length - 1}\u0002`; }).join(', ')
      : typeof x === 'object' && x ? (pezzi.push(x), `\u0001${pezzi.length - 1}\u0002`) : String(x);
  }
  const t = esc(fT(k, vars))
  // «P.A.S.T.A.» ha già il suo punto: quello della frase sarebbe il secondo.
    .replace(/\u0001(\d+)\u0002\./g, (m, i) => (nomeDi(pezzi[i]).endsWith('.') ? m.slice(0, -1) : m));
  // Un nome con la bandiera è una scatola: senza questo il punto che lo segue va a capo da solo.
  return (scrivi === inPagina ? t.replace(/(\u0001\d+\u0002)([.,:;।،]+)/g, '<span class="wp-pp-nb">$1$2</span>') : t).replace(/\u0001(\d+)\u0002/g, (_, i) => scrivi(pezzi[i]));
}
const inPagina = (x) => entita(x.t, x.id, nomeDi(x));
const inTitolo = (x) => entita(x.t, x.id, nomeDi(x), { figura: false });
const nudo = (x) => esc(nomeDi(x));
/** Le frasi di contesto di una notizia, una dopo l'altra. */
export const contesti = (n, scrivi, max = 9) => n.sotto.slice(0, max).map(([k, v]) => frase(k, v, scrivi)).join(' ');
const punto = () => (linguaAttiva() === 'hi' ? '।' : '.');

const CHIAVE = { country: 'countryId', region: 'regionId', user: 'userId', alliance: 'allianceId', battle: 'battleId', article: 'articleId' };
export function spanEntita(tipo, id) {
  const url = `https://app.warera.io/${tipo}/${id}`;
  return `<span data-content-link="" data-content-type="${tipo}" data-content-data="${esc(JSON.stringify({ [CHIAVE[tipo] || `${tipo}Id`]: id, fullMatch: url }))}" data-original-text="${url}"></span>`;
}
export const nelGioco = (x) => (x.id ? spanEntita(x.t, x.id) : esc(nomeDi(x)));
export const rigaGioco = (n) => frase(n.k, n.v, nelGioco);
/** La notizia intera, da mettere in un articolo: il fatto e perché conta. */
export const paragrafoGioco = (n, { data = '', max = 9 } = {}) => `<strong>${rigaGioco(n)}${data ? ` (${esc(data)})` : ''}${punto()}</strong> ${contesti(n, nelGioco, max)}`.trim();
/** La stessa come testo semplice: per il titolo. */
export function titoloNotizia(n) { const e = document.createElement('i'); e.innerHTML = frase(n.k, n.v, nudo); return e.textContent; }
/** La stessa per l'interfaccia, coi nomi colorati ma senza collegamenti. */
export const notiziaInVista = (n) => frase(n.k, n.v, nudo);

// ── La pagina ──────────────────────────────────────────────────────────
/** I fatti fra due nazioni, o su una regione, si possono vedere sulla mappa. */
const TONO = { hWar: 'war', hPeace: 'peace', hSworn: 'sworn', hPact: 'pact', hPactOff: 'war' };
const inMappa = (n) => (TONO[n.k] ? `<button type="button" class="wp-pp-map" data-m="${TONO[n.k]}" data-from="${n.v.a.id}" data-to="${n.v.b.id}" title="${esc(nT('onMap'))}" aria-label="${esc(nT('onMap'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.5 6 2l4 1.5L14.5 2v10.5L10 14l-4-1.5L1.5 14zM6 2v10.5M10 3.5V14"/></svg></button>` : '');
const riga = (n) => `<li class="wp-pp-li"${n.battaglia ? ` data-b="${n.battaglia}"` : ''}><span>${frase(n.k, n.v, inPagina)}</span>${inMappa(n)}${orario(n)}</li>`;
const blocco = (titolo, corpo) => (corpo ? `<section class="wp-pp-block"><h4 class="wp-pp-h4">${esc(nT(titolo))}</h4>${corpo}</section>` : '');
const elenco = (l) => (l.length ? `<ul class="wp-pp-ul">${l.map(riga).join('')}</ul>` : '');
const naz = (id) => entita('country', id, nomeNazione(id));

/** Barre su una scala sola: la più lunga è il massimo dell'elenco. */
function barre(righe, fmt) {
  if (!righe?.length) return '';
  const max = Math.max(...righe.map((r) => Math.abs(r[1]))) || 1;
  return `<ol class="wp-pp-bars">${righe.map(([id, v]) => `<li><span>${naz(id)}</span><b>${esc(fmt(v))}</b><i ${tintaNazione(id).replace(/"$/, `;inline-size:${(Math.abs(v) / max * 100).toFixed(1)}%"`) || `style="inline-size:${(Math.abs(v) / max * 100).toFixed(1)}%"`}></i></li>`).join('')}</ol>`;
}
const saliScendi = (s, fmt) => {
  if (!s || !(s.up?.length || s.down?.length)) return '';
  const col = (l, k, c) => (l?.length ? `<div><h5>${esc(nT(k))}</h5><ul class="wp-pp-ul">${l.map(([id, v]) => `<li class="wp-pp-li"><span>${naz(id)}</span><b class="${c}">${esc(fmt(v))}</b></li>`).join('')}</ul></div>` : '');
  return `<div class="wp-pp-two">${col(s.up, 'up', 'su')}${col(s.down, 'down', 'giu')}</div>`;
};

function mercato(p) {
  if (!p || !(p.up.length || p.down.length)) return '';
  return `<ul class="wp-pp-ul">${[...p.up, ...p.down].map(([c, prezzo, pct]) => `<li class="wp-pp-li"><span><img class="wp-pp-item" src="https://media.warera.io/images/items/${esc(c)}.png?v=16" alt="" loading="lazy" onerror="this.remove()">${esc(nomeMerce(c))}</span><span class="wp-pp-price">${prezzo < 10 ? prezzo.toFixed(3) : prezzo.toFixed(2)}</span><b class="${pct > 0 ? 'su' : 'giu'}">${segno(pct, 1)}%</b></li>`).join('')}</ul>`;
}

function conquiste(c) {
  if (!c?.items.length) return '';
  return `<ul class="wp-pp-ul">${c.items.slice(0, 14).map(([r, da, a, ts]) => `<li class="wp-pp-li"><span>${entita('region', r, nomeRegione(r))}<em>${da ? naz(da) : '—'} <span class="wp-pp-nb">→ ${a ? naz(a) : '—'}</span></em></span><time>${ora(ts)}</time></li>`).join('')}</ul>`;
}

function elezioni(v) {
  const r = [
    ...(v?.upcoming || []).map(([c, t, da, a]) => [c, t, da <= Date.now() && a > Date.now() ? nT('vOpen') : nT('vFrom', { t: quando(da) })]),
    ...(v?.closed || []).map(([c, t, , n]) => [c, t, nT('vDone', { n: num(n) })]),
  ];
  return r.length ? `<ul class="wp-pp-ul">${r.slice(0, 12).map(([c, t, s]) => `<li class="wp-pp-li"><span>${naz(c)} <em>${esc(nT(t === 'president' ? 'vPresident' : 'vCongress'))}</em></span><time>${esc(s)}</time></li>`).join('')}</ul>` : '';
}

const frecce = (righe, fmt) => (righe?.length ? `<ul class="wp-pp-ul">${righe.map(([a, b, v]) => `<li class="wp-pp-li"><span>${naz(a)} → ${naz(b)}</span><b>${esc(fmt(v))}</b></li>`).join('')}</ul>` : '');

/** Un totale di giornata non ha un'ora sua. */
const orario = (n) => (n.giornata ? '' : `<time>${ora(n.ts)}</time>`);

function apertura(n) {
  if (!n) return '';
  const chi = n.chi.slice(0, 2);
  return `<article class="wp-pp-lead" ${n.battaglia ? `data-b="${n.battaglia}"` : ''}>
    <div class="wp-pp-flags n${chi.length}" aria-hidden="true">${chi.map((c) => `<span class="wp-pp-ent" data-t="country" data-i="${c}" ${tintaNazione(c)}>${bandiera(c, '')}</span>`).join('')}</div>
    <div><h2>${frase(n.k, n.v, inTitolo)}</h2>${corpo(n)}${orario(n)}${inMappa(n)}</div>
  </article>`;
}
const corpo = (n) => (n.sotto.length ? `<p>${contesti(n, inPagina)}</p>` : '');
const pezzo = (n) => `<article ${n.battaglia ? `data-b="${n.battaglia}"` : ''}><h2>${frase(n.k, n.v, inPagina)}</h2>${corpo(n)}${orario(n)}${inMappa(n)}</article>`;

const sposta = (d, n) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);

function disegna() {
  const d = dati; const N1 = notizie(d, sfondo || {});
  const oggi = new Date().toISOString().slice(0, 10);
  const lead = N1[0]; const seconde = N1.slice(1, 7); const dentro = new Set([lead, ...seconde]);
  // In ogni rubrica le prime notizie hanno il loro contesto; le altre una riga, dalla più recente.
  const resto = (...sezioni) => N1.filter((n) => sezioni.includes(n.sez) && !dentro.has(n));
  const pezzi = (...sezioni) => { const l = resto(...sezioni).filter((n) => n.sotto.length).slice(0, 6); for (const n of l) dentro.add(n); return l.length ? `<div class="wp-pp-pezzi">${l.map(pezzo).join('')}</div>` : ''; };
  const righe = (...sezioni) => elenco(resto(...sezioni).sort((a, b) => b.ts - a.ts).slice(0, 14));
  const primo = d.editions?.first || d.day;
  const cifre = [['kConq', d.conquests && num(d.conquests.n)], ['kBattles', d.battles && num(d.battles.n)], ['kDamage', d.battles && compatto(d.battles.damage)], ['kTransfers', d.transfers?.n ? compatto(d.transfers.total) : null], ['kArticles', d.articles && num(d.articles.total)]].filter((x) => x[1] != null);
  const mia = getLang();
  const art = d.articles?.items || [];
  const miei = art.filter((a) => a.lang === mia).slice(0, 6); const altri = art.filter((a) => a.lang !== mia).slice(0, 6);
  const usr = d.articles?.users || {};
  const sez = (k, storie, ...b) => { const c = b.filter(Boolean).join(''); return c || storie ? `<section class="wp-pp-sec"><h3 class="wp-pp-h3">${esc(nT(k))}</h3>${storie}${c ? `<div class="wp-pp-cols">${c}</div>` : ''}</section>` : ''; };

  host.innerHTML = `<div class="wp-pp">
    <header class="wp-pp-mast">
      <h1>${esc(nT('mast'))}</h1>
      <p><span>${esc(d.live ? nT('liveEd') : giorno(Date.parse(d.day), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))}</span>${d.live ? `<span>${esc(nT('updated', { t: ora(d.builtAt) }))}</span>` : ''}</p>
    </header>
    ${d.live ? '<div class="wp-pp-flashes" hidden></div>' : ''}
    <nav class="wp-pp-nav">
      <button type="button" class="wp-nw-btn" data-a="prec" ${(day || oggi) <= primo ? 'disabled' : ''}>← ${esc(nT('older'))}</button>
      <input type="date" class="wp-nw-in" aria-label="${esc(nT('pickDay'))}" min="${primo}" max="${oggi}" value="${day || oggi}">
      <button type="button" class="wp-nw-btn" data-a="succ" ${day ? '' : 'disabled'}>${esc(nT('newer'))} →</button>
      ${day ? `<button type="button" class="wp-nw-btn primary" data-a="oggi">${esc(nT('today'))}</button>` : ''}
      <span class="wp-pp-sp"></span>
      <button type="button" class="wp-nw-btn" data-a="copia">${esc(nT('copyArticle'))}</button>
      <button type="button" class="wp-nw-btn" data-a="edit">${esc(nT('editEdition'))}</button>
    </nav>
    ${d.partial ? `<p class="wp-nw-warn">${esc(nT('partial'))}</p>` : ''}
    <dl class="wp-pp-nums">${cifre.map(([k, v]) => `<div><dt>${esc(nT(k))}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
    <div class="wp-pp-front"><div>${apertura(lead)}${seconde.length > 4 ? `<div class="wp-pp-pezzi">${seconde.slice(0, 2).map(pezzo).join('')}</div>` : ''}</div><div class="wp-pp-seconds">${seconde.slice(seconde.length > 4 ? 2 : 0).map(pezzo).join('')}</div></div>
    ${!N1.length ? `<p class="wp-nw-empty">${esc(nT('quiet'))}</p>` : ''}
    ${d.live ? '<section class="wp-pp-sec wp-pp-adesso" hidden></section>' : ''}
    ${sez('secFront', pezzi('conq', 'battle'), blocco('conquests', conquiste(d.conquests)), blocco('bigBattles', righe('conq', 'battle')), blocco('topDamage', barre(d.damage, compatto)))}
    ${sez('secDiplo', pezzi('wars', 'alliances', 'pacts'), blocco('wars', righe('wars')), blocco('alliances', righe('alliances')), blocco('pacts', righe('pacts')))}
    ${sez('secPolitics', pezzi('govs'), blocco('govs', righe('govs')), blocco('votes', elezioni(d.elections)))}
    ${sez('secEconomy', pezzi('eco'), blocco('market', mercato(d.prices)), blocco('treasuries', saliScendi(d.treasury, (v) => segno(v))), blocco('transfers', frecce(d.transfers?.biggest, num)), blocco('donations', barre(d.donations, num)))}
    ${sez('secPeople', pezzi('people'), blocco('popul', saliScendi(d.population, (v) => segno(v))), blocco('migr', frecce(d.migrations, num)))}
    <section class="wp-pp-sec wp-pp-press"><h3 class="wp-pp-h3">${esc(nT('secPress'))}
      <label class="wp-nw-switch" title="${esc(nT('autoTrHint'))}"><input type="checkbox" data-a="auto"${autoOn() ? ' checked' : ''}><i></i><span>${esc(nT('autoTr'))}</span></label></h3>
      ${d.articles?.official?.length ? `<h4 class="wp-pp-h4">${esc(nT('official'))}</h4><div class="wp-nw-list">${d.articles.official.map((a) => cartaArticolo(a, usr)).join('')}</div>` : ''}
      ${miei.length ? `<h4 class="wp-pp-h4">${esc(nT('secPressMine'))}</h4><div class="wp-nw-list">${miei.map((a) => cartaArticolo(a, usr)).join('')}</div>` : ''}
      ${altri.length ? `<h4 class="wp-pp-h4">${esc(nT('secPressOther'))}</h4><div class="wp-nw-list">${altri.map((a) => cartaArticolo(a, usr)).join('')}</div>` : ''}
      <button type="button" class="wp-nw-btn" data-a="tutti">${esc(nT('allArticles'))} →</button>
    </section>
  </div>`;

  const b = (k) => host.querySelector(`[data-a="${k}"]`);
  const vai = (x) => { day = x && x < oggi ? x : null; ctx.onDay(day); carica().then(() => host.closest('#wp-news-root')?.scrollTo({ top: 0 })); };
  b('prec').addEventListener('click', () => vai(sposta(day || oggi, -1)));
  b('succ').addEventListener('click', () => vai(sposta(day, 1)));
  b('oggi')?.addEventListener('click', () => vai(null));
  host.querySelector('input[type=date]').addEventListener('change', (e) => { if (e.target.value >= primo && e.target.value <= oggi) vai(e.target.value); });
  b('copia').addEventListener('click', async (e) => { const t = e.currentTarget; const ok = await copiaHtml(articoloEdizione(d, N1).html); t.textContent = nT(ok ? 'copied' : 'copyFail'); setTimeout(() => { t.textContent = nT('copyArticle'); }, 1600); });
  b('edit').addEventListener('click', () => ctx.onEdit(articoloEdizione(d, N1)));
  b('auto').addEventListener('change', (e) => { setAuto(e.target.checked); if (e.target.checked) traduciTitoli(host); else disegna(); });
  b('tutti').addEventListener('click', () => ctx.vai('articles'));
  collegaCarte(host.querySelector('.wp-pp-press'), (id) => ctx.onOpen(id));
  const pp = host.querySelector('.wp-pp');
  anteprime(pp);
  pp.addEventListener('click', (e) => {
    const m = e.target.closest('.wp-pp-map');
    if (m) { spegni(); vedi({ kind: 'link', a: m.dataset.from, b: m.dataset.to, tone: m.dataset.m }, m.closest('li, article').querySelector('h2, span').textContent); return; }
    const x = e.target.closest('.wp-pp-ent');
    if (x) { spegni(); apriNelTool(x.dataset.t, x.dataset.i); return; }
    const bt = e.target.closest('[data-b]');
    if (bt) apriNelTool('battle', bt.dataset.b);
  });
  if (autoOn()) traduciTitoli(host);
  if (d.live) { fascia(pp.querySelector('.wp-pp-flashes')); campo(pp.querySelector('.wp-pp-adesso')); }
}

// ── Come articolo del gioco ────────────────────────────────────────────
/** @returns {{ titolo: string, html: string, lingua: string, categoria: string }} */
export function articoloEdizione(d, N1) {
  const p = (x) => `<p style="text-align: left;">${x}</p>`; const h = (x) => `<h2 style="text-align: left;">${esc(x)}</h2>`;
  const ul = (l) => `<ul class="tight" data-tight="true">${l.map((x) => `<li><p>${x}</p></li>`).join('')}</ul>`;
  const data = giorno(d.live ? d.to : Date.parse(d.day), { day: 'numeric', month: 'long', year: 'numeric' });
  const lead = N1[0]; const out = [];
  if (lead) out.push(`<h1 style="text-align: left;">${rigaGioco(lead)}</h1>`, lead.sotto.length ? p(contesti(lead, nelGioco)) : '');
  // Per ogni capitolo: i fatti che hanno qualcosa da spiegare in un paragrafo l'uno, gli altri in fila.
  const gruppo = (k, sezioni, estesi, brevi) => {
    const l = N1.filter((x) => sezioni.includes(x.sez) && x !== lead); const lunghi = l.filter((x) => x.sotto.length).slice(0, estesi);
    const corti = l.filter((x) => !lunghi.includes(x)).slice(0, brevi);
    if (l.length) out.push(h(nT(k)), ...lunghi.map((x) => p(paragrafoGioco(x))), corti.length ? ul(corti.map(rigaGioco)) : '');
  };
  gruppo('secFront', ['conq', 'battle'], 4, 4); gruppo('secDiplo', ['wars', 'alliances', 'pacts'], 3, 5); gruppo('secPolitics', ['govs'], 2, 4);
  gruppo('secEconomy', ['eco'], 4, 0); gruppo('secPeople', ['people'], 2, 2);
  const st = (d.articles?.items || []).slice(0, 5);
  if (st.length) out.push(h(nT('secPress')), ul(st.map((a) => spanEntita('article', a.id))));
  out.push('<hr>', p(`${esc(nT('footer'))}: <a target="_blank" rel="noopener noreferrer nofollow" class="tiptap-link" href="https://wareraplus.vercel.app/?section=news">wareraplus.vercel.app</a>`));
  return { titolo: `${nT('mast')} · ${data}`, html: out.join(''), lingua: linguaAttiva(), categoria: 'news' };
}
