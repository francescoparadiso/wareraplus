/* ══════════════════════════════════════════════════════════════
   NEWS → Giornale — la prima pagina, scritta dai fatti
   ------------------------------------------------------------------
   Il server manda id e numeri (/digest); qui diventano titoli, nella
   lingua di chi legge. Ogni notizia è { testo, peso, … }: la più pesante
   fa l'apertura, le altre la fascia sotto e le rubriche. Il peso è il tipo
   di fatto (una guerra conta più di un patto) per quanto sono grandi le
   nazioni coinvolte, altrimenti l'apertura sarebbe sempre l'ultima cosa
   successa a chiunque.

   «Copia come articolo» usa le stesse notizie e le scrive nel formato
   degli articoli del gioco, con nazioni e regioni come entità vere.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { getLang } from '../shared/i18n.js';
import { nT } from './i18n.js';
import { leggiGiornale } from './api.js';
import { cartaArticolo, collegaCarte, traduciTitoli } from './articles.js';
import { autoOn, setAuto } from './translate.js';
import { bandiera, compatto, copiaHtml, esc, giorno, nomeNazione, nomeRegione, num, ora, quando, segno, tinta, tintaNazione } from './util.js';
import { apriNelTool, impara, vedi } from './entities.js';
import { hide as chiudiScheda, showTipFor } from '../diplomacy/nationTooltip.js';

let host = null; let ctx = null; let dati = null; let day = null; let giro = 0; let timer = null;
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
    dati = d;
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

// ── Dai fatti alle notizie ─────────────────────────────────────────────
/** Quanto è grande una nazione, da 0,5 a 1,5: posto nella classifica dei giocatori attivi. */
let _posti = null;
function taglia(id) {
  if (!_posti) {
    const o = [...(state.nazioniGlobal || [])].sort((a, b) => (b.rankings?.countryActivePopulation?.value || 0) - (a.rankings?.countryActivePopulation?.value || 0));
    if (!o.length) return 1;
    _posti = new Map(o.map((n, i) => [n._id, 1.5 - i / o.length]));
  }
  return _posti.get(id) ?? 0.6;
}

const N = (id) => ({ t: 'country', id }); const R = (id) => ({ t: 'region', id }); const U = (id, nome) => ({ t: 'user', id, nome });
const A = (id, nome) => ({ t: 'alliance', id, nome });

/** Una notizia: chiave della frase, pezzi da metterci dentro, ora, peso di partenza e nazioni in ballo. */
function notizia(sez, k, v, ts, peso, chi, extra = {}) {
  const t = chi.length ? chi.reduce((s, c) => s + taglia(c), 0) / chi.length : 1;
  return { sez, k, v, ts, peso: peso * t, chi, ...extra };
}

export function notizie(d) {
  const out = []; const e = d.events || {};
  for (const [a, b, ts] of e.wars || []) out.push(notizia('wars', 'hWar', { a: N(a), b: N(b) }, ts, 80, [a, b]));
  for (const [a, b, ts] of e.peace || []) out.push(notizia('wars', 'hPeace', { a: N(a), b: N(b) }, ts, 58, [a, b]));
  for (const [a, b, ts] of e.sworn || []) out.push(notizia('wars', 'hSworn', { a: N(a), b: N(b) }, ts, 46, [a, b]));
  for (const [a, b, ts] of e.pacts || []) out.push(notizia('pacts', 'hPact', { a: N(a), b: N(b) }, ts, 26, [a, b]));
  for (const [a, b, ts] of e.pactsBroken || []) out.push(notizia('pacts', 'hPactOff', { a: N(a), b: N(b) }, ts, 24, [a, b]));
  for (const [c, u, ts] of e.presidents || []) {
    const nome = d.names?.[u];
    out.push(notizia('govs', nome ? 'hPres' : 'hPresX', { a: N(c), u: U(u, nome) }, ts, 56, [c]));
  }
  for (const [c, ts] of e.revolutions || []) out.push(notizia('govs', 'hRev', { a: N(c) }, ts, 60, [c]));
  for (const [c, ts] of e.revolutionsEnded || []) out.push(notizia('govs', 'hRevEnd', { a: N(c) }, ts, 40, [c]));
  for (const [c, ts] of e.bankruptcies || []) out.push(notizia('govs', 'hBank', { a: N(c) }, ts, 52, [c]));
  for (const [tipo, c, id, ts, nome] of d.alliances || []) {
    if (!c || !nome) continue;
    out.push(notizia('alliances', tipo === 'j' ? 'hAllyJ' : tipo === 'x' ? 'hAllyX' : 'hAllyL', { a: N(c), b: A(id, nome) }, ts, 62, [c]));
  }
  // Una regione può passare di mano tre volte in un giorno: conta chi la tiene
  // alla fine, e solo se non era già sua all'inizio.
  const fine = new Map(); const inizio = new Map();
  for (const [r, da, a] of d.conquests?.items || []) { if (!fine.has(r)) fine.set(r, a); inizio.set(r, da); }
  const prese = new Map();
  for (const [r, a] of fine) if (a && inizio.get(r) !== a) prese.set(a, [...(prese.get(a) || []), R(r)]);
  for (const [c, regioni] of prese) {
    const n = regioni.length;
    if (n < 2) continue;
    out.push(notizia('conq', 'hGain', { a: N(c), n }, d.to, 40 + 14 * n, [c], { sotto: ['subConq', { l: regioni.slice(0, 4) }] }));
  }
  for (const b of d.battles?.biggest || []) {
    const vince = b.won === 'attacker' ? b.a : b.d; const perde = b.won === 'attacker' ? b.d : b.a;
    if (!b.won || !vince || !perde) continue;
    const tot = (b.ad || 0) + (b.dd || 0);
    out.push(notizia('battle', 'hBattle', { r: R(b.region), a: N(vince), b: N(perde) }, b.end, 36 + Math.min(36, 220 * tot / Math.max(1, d.battles.damage)), [vince, perde], { sotto: ['subBattle', { n: compatto(tot) }], battaglia: b.id }));
  }
  return out.sort((x, y) => y.peso - x.peso);
}

// ── Da notizia a testo: in pagina, o nel formato del gioco ─────────────
const nomeDi = (x) => (x.t === 'country' ? nomeNazione(x.id) : x.t === 'region' ? nomeRegione(x.id) : x.nome || '—');

/** Le stesse frasi per tutti e due gli usi: cambia solo come si scrive un'entità. */
function frase(k, v, scrivi) {
  // Il segnaposto passa dall'escape senza cambiare, poi diventa l'entità.
  const pezzi = [];
  const vars = {};
  for (const [n, x] of Object.entries(v)) {
    vars[n] = Array.isArray(x) ? x.map((y) => { pezzi.push(y); return `\u0001${pezzi.length - 1}\u0002`; }).join(', ')
      : typeof x === 'object' && x ? (pezzi.push(x), `\u0001${pezzi.length - 1}\u0002`) : String(x);
  }
  return esc(nT(k, vars)).replace(/\u0001(\d+)\u0002/g, (_, i) => scrivi(pezzi[i]));
}
/** Un nome da premere: la nazione ha bandiera e colore suoi, la regione il colore di
 *  chi la tiene oggi, l'alleanza il suo. `nudo` = senza figura (nell'apertura le
 *  bandiere sono già grandi lì sopra). */
function entita(t, id, nome, { figura = true } = {}) {
  const a = t === 'alliance' ? state.allianceMap?.get(id) : null;
  if (!id || (t === 'alliance' && !a) || (t === 'region' && !state.regionData?.[id])) return `<b>${esc(nome)}</b>`;
  const colore = t === 'country' ? tintaNazione(id) : t === 'region' ? tintaNazione(state.regionData[id].country) : a ? tinta(state.allianceColorMap?.get(id)) : '';
  const img = !figura ? '' : t === 'country' ? bandiera(id, 'wp-pp-fl') : a?.avatarUrl ? `<img class="wp-pp-fl sq" src="${esc(a.avatarUrl)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  // La figura e la prima parola non si separano a fine riga.
  const [prima, ...altre] = esc(nome).split(' ');
  return `<button type="button" class="wp-pp-ent t-${t}" data-t="${t}" data-i="${esc(id)}" ${colore}>${img ? `<span class="wp-pp-nb">${img}${prima}</span>` : prima}${altre.length ? ` ${altre.join(' ')}` : ''}</button>`;
}
const inPagina = (x) => entita(x.t, x.id, nomeDi(x));
const inTitolo = (x) => entita(x.t, x.id, nomeDi(x), { figura: false });
const nudo = (x) => esc(nomeDi(x));

const CHIAVE = { country: 'countryId', region: 'regionId', user: 'userId', alliance: 'allianceId', battle: 'battleId', article: 'articleId' };
export function spanEntita(tipo, id) {
  const url = `https://app.warera.io/${tipo}/${id}`;
  return `<span data-content-link="" data-content-type="${tipo}" data-content-data="${esc(JSON.stringify({ [CHIAVE[tipo] || `${tipo}Id`]: id, fullMatch: url }))}" data-original-text="${url}"></span>`;
}
const nelGioco = (x) => (x.id ? spanEntita(x.t, x.id) : esc(nomeDi(x)));

// ── La pagina ──────────────────────────────────────────────────────────
/** I fatti fra due nazioni, o su una regione, si possono vedere sulla mappa. */
const TONO = { hWar: 'war', hPeace: 'peace', hSworn: 'sworn', hPact: 'pact', hPactOff: 'war' };
const inMappa = (n) => (TONO[n.k] ? `<button type="button" class="wp-pp-map" data-m="${TONO[n.k]}" data-from="${n.v.a.id}" data-to="${n.v.b.id}" title="${esc(nT('onMap'))}" aria-label="${esc(nT('onMap'))}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M1.5 3.5 6 2l4 1.5L14.5 2v10.5L10 14l-4-1.5L1.5 14zM6 2v10.5M10 3.5V14"/></svg></button>` : '');
const riga = (n) => `<li class="wp-pp-li"${n.battaglia ? ` data-b="${n.battaglia}"` : ''}><span>${frase(n.k, n.v, inPagina)}</span>${inMappa(n)}<time>${ora(n.ts)}</time></li>`;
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
export const nomeMerce = (c) => c.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());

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
const orario = (n) => (n.k === 'hGain' ? '' : `<time>${ora(n.ts)}</time>`);

function apertura(n) {
  if (!n) return '';
  const chi = n.chi.slice(0, 2);
  return `<article class="wp-pp-lead" ${n.battaglia ? `data-b="${n.battaglia}"` : ''}>
    <div class="wp-pp-flags n${chi.length}" aria-hidden="true">${chi.map((c) => `<span class="wp-pp-ent" data-t="country" data-i="${c}" ${tintaNazione(c)}>${bandiera(c, '')}</span>`).join('')}</div>
    <div><h2>${frase(n.k, n.v, inTitolo)}</h2>${n.sotto ? `<p>${frase(...n.sotto, inPagina)}</p>` : ''}${orario(n)}${inMappa(n)}</div>
  </article>`;
}

const sposta = (d, n) => new Date(Date.parse(d) + n * 86400_000).toISOString().slice(0, 10);

function disegna() {
  const d = dati; const N1 = notizie(d);
  const oggi = new Date().toISOString().slice(0, 10);
  const lead = N1[0]; const seconde = N1.filter((n) => n !== lead && n.k !== lead?.k).slice(0, 1).concat(N1.filter((n) => n !== lead)).filter((n, i, a) => a.indexOf(n) === i).slice(0, 4);
  const resto = (sez) => N1.filter((n) => n.sez === sez && n !== lead && !seconde.includes(n)).sort((a, b) => b.ts - a.ts);
  const primo = d.editions?.first || d.day;
  const cifre = [['kConq', d.conquests && num(d.conquests.n)], ['kBattles', d.battles && num(d.battles.n)], ['kDamage', d.battles && compatto(d.battles.damage)], ['kTransfers', d.transfers?.n ? compatto(d.transfers.total) : null], ['kArticles', d.articles && num(d.articles.total)]].filter((x) => x[1] != null);
  const mia = getLang();
  const art = d.articles?.items || [];
  const miei = art.filter((a) => a.lang === mia).slice(0, 6); const altri = art.filter((a) => a.lang !== mia).slice(0, 6);
  const usr = d.articles?.users || {};
  const sez = (k, ...b) => { const c = b.filter(Boolean).join(''); return c ? `<section class="wp-pp-sec"><h3 class="wp-pp-h3">${esc(nT(k))}</h3><div class="wp-pp-cols">${c}</div></section>` : ''; };

  host.innerHTML = `<div class="wp-pp">
    <header class="wp-pp-mast">
      <h1>${esc(nT('mast'))}</h1>
      <p><span>${esc(d.live ? nT('liveEd') : giorno(Date.parse(d.day), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }))}</span>${d.live ? `<span>${esc(nT('updated', { t: ora(d.builtAt) }))}</span>` : ''}</p>
    </header>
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
    <div class="wp-pp-front">${apertura(lead)}<div class="wp-pp-seconds">${seconde.map((n) => `<article ${n.battaglia ? `data-b="${n.battaglia}"` : ''}><h2>${frase(n.k, n.v, inPagina)}</h2>${n.sotto ? `<p>${frase(...n.sotto, inPagina)}</p>` : ''}${orario(n)}${inMappa(n)}</article>`).join('')}</div></div>
    ${!N1.length ? `<p class="wp-nw-empty">${esc(nT('quiet'))}</p>` : ''}
    ${sez('secFront', blocco('conquests', conquiste(d.conquests)), blocco('bigBattles', elenco(resto('battle'))), blocco('topDamage', barre(d.damage, compatto)))}
    ${sez('secDiplo', blocco('wars', elenco(resto('wars'))), blocco('alliances', elenco(resto('alliances'))), blocco('pacts', elenco(resto('pacts').slice(0, 14))))}
    ${sez('secPolitics', blocco('govs', elenco(resto('govs'))), blocco('votes', elezioni(d.elections)))}
    ${sez('secEconomy', blocco('market', mercato(d.prices)), blocco('treasuries', saliScendi(d.treasury, (v) => segno(v))), blocco('transfers', frecce(d.transfers?.biggest, num)), blocco('donations', barre(d.donations, num)))}
    ${sez('secPeople', blocco('popul', saliScendi(d.population, (v) => segno(v))), blocco('migr', frecce(d.migrations, num)))}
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
}

// ── Al passaggio ───────────────────────────────────────────────────────
let _attesa = 0; let _su = null;
export function spegni() {
  clearTimeout(_attesa);
  if (!_su) return;
  _su = null; chiudiScheda();
  for (const x of host?.querySelectorAll('.wp-pp-ent.on') || []) x.classList.remove('on');
}
/** Un nome puntato apre la sua scheda (la stessa della mappa) e accende tutti gli altri
 *  punti della pagina in cui compare. Col dito no: lì il tocco apre la pagina. */
function anteprime(pp) {
  spegni();
  const accendi = (el) => {
    if (el === _su) return;
    spegni();
    if (!el) return;
    _su = el;
    const { t, i } = el.dataset;
    for (const x of pp.querySelectorAll(`.wp-pp-ent[data-i="${CSS.escape(i)}"]`)) x.classList.add('on');
    _attesa = setTimeout(() => {
      if (!el.isConnected || el !== _su) return;
      if (t === 'country') showTipFor(el, { country: i });
      if (t === 'region') showTipFor(el, { country: state.regionData?.[i]?.country, region: i });
      if (t === 'alliance') showTipFor(el, { alliance: i });
    }, 160);
  };
  pp.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') accendi(e.target.closest('.wp-pp-ent')); });
  pp.addEventListener('pointerleave', spegni);
  pp.addEventListener('focusin', (e) => { if (e.target.matches('.wp-pp-ent:focus-visible')) accendi(e.target); });
  pp.addEventListener('focusout', spegni);
  host.closest('#wp-news-root')?.addEventListener('scroll', spegni, { passive: true });
}

// ── Come articolo del gioco ────────────────────────────────────────────
/** @returns {{ titolo: string, html: string, lingua: string, categoria: string }} */
export function articoloEdizione(d, N1 = notizie(d)) {
  const p = (x) => `<p style="text-align: left;">${x}</p>`; const h = (x) => `<h2 style="text-align: left;">${esc(x)}</h2>`;
  const ul = (l) => `<ul class="tight" data-tight="true">${l.map((x) => `<li><p>${x}</p></li>`).join('')}</ul>`;
  const data = giorno(d.live ? d.to : Date.parse(d.day), { day: 'numeric', month: 'long', year: 'numeric' });
  const lead = N1[0]; const out = [];
  if (lead) out.push(`<h1 style="text-align: left;">${frase(lead.k, lead.v, nudo)}</h1>`, p(`${frase(lead.k, lead.v, nelGioco)}${lead.sotto ? `. ${frase(...lead.sotto, nelGioco)}` : ''}`));
  const gruppo = (k, sezioni, n) => { const l = N1.filter((x) => sezioni.includes(x.sez) && x !== lead).slice(0, n); if (l.length) out.push(h(nT(k)), ul(l.map((x) => frase(x.k, x.v, nelGioco)))); };
  gruppo('secFront', ['conq', 'battle'], 8); gruppo('secDiplo', ['wars', 'alliances', 'pacts'], 12); gruppo('secPolitics', ['govs'], 8);
  const eco = [...(d.prices?.up || []), ...(d.prices?.down || [])].map(([c, v, pct]) => `${esc(nomeMerce(c))}: ${v < 10 ? v.toFixed(3) : v.toFixed(2)} (${segno(pct, 1)}%)`);
  if (eco.length) out.push(h(nT('market')), ul(eco));
  const st = (d.articles?.items || []).slice(0, 5);
  if (st.length) out.push(h(nT('secPress')), ul(st.map((a) => spanEntita('article', a.id))));
  out.push('<hr>', p(`${esc(nT('footer'))}: <a target="_blank" rel="noopener noreferrer nofollow" class="tiptap-link" href="https://wareraplus.vercel.app/?section=news">wareraplus.vercel.app</a>`));
  return { titolo: `${nT('mast')} · ${data}`, html: out.join(''), lingua: getLang(), categoria: 'news' };
}
