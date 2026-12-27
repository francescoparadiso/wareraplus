/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — la mia nazione
   ------------------------------------------------------------------
   Quello che un CITTADINO può vedere della sua nazione, senza bisogno
   di cariche: prima l'area riservata mostrava solo a chi aveva un
   potere quello che poteva fare, e a un cittadino semplice il suo
   profilo e basta. Il server (server/plusApi/nazione.js) decide quale
   nazione; qui si disegna e basta.

   Cinque schede, in quest'ordine, che è l'ordine delle domande:

     1. LA NAZIONE   tesoro, classifiche, relazioni, governo
     2. ALLARMI      cosa si è acceso ai nostri confini — sale in
                     CIMA a tutto quando c'è qualcosa di nuovo
     3. NEMICI       pillole, danno fatto, danno che potrebbero fare
     4. ATTIVITÀ     le nostre battaglie, le ultime 48 ore, i bonifici
     5. REGIONI      le nostre, e quelle straniere che le toccano, con
                     basi e bunker
     6. ACCESSI      solo al governo: chi altro vede questa pagina, e
                     la ricerca per aggiungere un cittadino

   ── CHI LA VEDE ────────────────────────────────────────────────────
   Il governo per carica, i cittadini che il governo sceglie, gli
   amministratori (vedi server/plusApi/nazione.js). Agli altri il server
   risponde 403 `accesso_nazione_negato` con dentro i nomi del governo,
   e la scheda diventa "chiedi a loro" invece di un errore.

   ── "NUOVO" SI RICORDA NEL BROWSER ─────────────────────────────────
   Quali allarmi uno ha già visto è una comodità di chi guarda, non uno
   stato condiviso: sta in localStorage, per nazione. Un browser nuovo
   rivede come nuovi gli ultimi 14 giorni, che è il verso giusto in cui
   sbagliare.
   ══════════════════════════════════════════════════════════════ */

import { levelingLabel, levelingNote } from '../mu/playstyle.js';
import { nzT } from './i18nNazione.js';
import { crT } from './i18nCruscotto.js';
import { fronti, ordinaNemici } from './fronti.js';
import { pvT, pvErr } from './i18n.js';
import {
  leggiNazione, leggiNemici, impostaCanaleConfini, impostaCanaleAlleanza, ApiError,
  leggiAccessi, cercaCittadini, aggiungiAccesso, togliAccesso, leggiGiocatoriNemico, leggiAziendeEstero,
} from './api.js';
import { nomeNazione, urlBandiera, coloreNazione, nomeRegione } from './battles.js';
import { state } from '../diplomacy/state.js';
import { getLang, t as tShared } from '../shared/i18n.js';
import { trackEvent } from '../shared/analytics.js';

const CHIAVE_VISTI = 'wp_pv_confini_visti';
// La scheda interna aperta (Adesso, Fronte, …): comodità di chi guarda.
const CHIAVE_VISTA = 'wp_pv_nz_vista';
const EVENTI_ACCENSIONE = new Set(['attivazione', 'attivo', 'costruzione', 'livello_su']);
const OSTILI = new Set(['guerra', 'nemico_giurato']);
const ORDINE_RELAZIONI = ['nemico_giurato', 'guerra', 'neutrale', 'nap', 'patto', 'alleato'];
const MAX_EVENTI = 20;

/** L'etichetta di una carica di governo. WarEra+ 2026-11-08: il presidente
 *  può dare a un ministro un titolo suo ("Vice Ministro degli Esteri"), che
 *  vince sul nome della carica; una carica che il dizionario non conosce
 *  (server più nuovo del client) mostra la sua chiave invece di sparire. */
function etichettaCarica(c) {
  if (c?.titolo) return c.titolo;
  const k = `gov_${c?.carica}`;
  const s = nzT(k);
  return s === k ? String(c?.carica || '') : s;
}

/** nzT con variabili fra graffe: t('hdWars', { n: 2 }). */
function t(key, vars) {
  let s = nzT(key);
  for (const [k, v] of Object.entries(vars || {})) s = s.split(`{${k}}`).join(String(v));
  return s;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function bottone(cls, testo, onClick) {
  const b = el('button', `wp-pv-btn ${cls}`, testo);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

// ── Numeri e tempi ──────────────────────────────────────────────────
const num = (n) => (n == null ? '—' : Math.round(Number(n)).toLocaleString());
const compatto = (n) => (n == null ? '—'
  : new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n)));
const ora = (ms) => (ms ? new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }) : '—');
const quando = (ms) => (ms ? new Date(ms).toLocaleString(undefined,
  { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—');
/** L'ora di una lettura, col giorno se non è di stamattina: "letti alle
 *  02:30" di una lettura di ieri sembrava di poco fa. */
const oraLettura = (ms) => (ms && Date.now() - ms > 12 * 3600_000 ? quando(ms) : ora(ms));
const giornoBreve = (iso) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString(undefined, { day: '2-digit', month: '2-digit' }) : '—');

/** "fra 3 ore" / "20 min fa", nella lingua scelta: RelativeTimeFormat sa
 *  dove va la parola in ciascuna delle nove, cosa che un "fa" appeso in
 *  coda sbaglierebbe in metà di esse. */
function relativo(ms) {
  if (!ms) return '';
  let rtf;
  try { rtf = new Intl.RelativeTimeFormat(getLang(), { numeric: 'auto', style: 'short' }); }
  catch { rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto', style: 'short' }); }
  const min = Math.round((ms - Date.now()) / 60000);
  if (Math.abs(min) < 90) return rtf.format(min, 'minute');
  return rtf.format(Math.round(min / 60), 'hour');
}

function bandiera(countryId, cls = 'wp-pv-nz-flag') {
  const url = urlBandiera(countryId);
  if (!url) return null;
  const i = el('img', cls);
  i.src = url; i.alt = ''; i.loading = 'lazy';
  i.addEventListener('error', () => { i.style.display = 'none'; });
  return i;
}

/** Bandiera + nome, la forma in cui una nazione compare ovunque qui. */
function gettonePaese(countryId, extra) {
  const g = el('span', 'wp-pv-nz-paese');
  const f = bandiera(countryId); if (f) g.appendChild(f);
  g.appendChild(el('span', null, nomeNazione(countryId) || '?'));
  if (extra) g.appendChild(el('span', 'wp-pv-nz-paese-extra', extra));
  return g;
}

/** Faccia e nome di un giocatore, con un'etichetta accanto. */
function personaEl(avatar, nome, extra) {
  const chi = el('span', 'wp-pv-nz-gov-chi');
  if (avatar) {
    const a = el('img', 'wp-pv-nz-avatar'); a.src = avatar; a.alt = ''; a.loading = 'lazy';
    a.addEventListener('error', () => { a.style.display = 'none'; });
    chi.appendChild(a);
  }
  chi.appendChild(el('strong', null, nome || '?'));
  if (extra) chi.appendChild(el('span', 'wp-pv-suggerimento', extra));
  return chi;
}

function badgeRelazione(rel) {
  return el('span', `wp-pv-nz-rel wp-pv-nz-rel-${rel}`, nzT(`rel_${rel}`));
}

// ── Grafici in SVG scritto a mano ───────────────────────────────────
// Come quelli di Statistiche nazioni: niente Chart.js per una linea e
// quattordici barre. Tutte le misure stanno nel viewBox, la larghezza la
// decide il riquadro: il grafico si stira con lo schermo.

const NS_SVG = 'http://www.w3.org/2000/svg';

function svgVuoto(W, H, etichetta) {
  const s = document.createElementNS(NS_SVG, 'svg');
  s.setAttribute('viewBox', `0 0 ${W} ${H}`);
  // Proporzioni fisse (niente preserveAspectRatio none): stirato, il
  // testo dentro l'SVG si deformerebbe con la larghezza della scheda.
  s.setAttribute('class', 'wp-pv-nz-grafico');
  s.setAttribute('role', 'img');
  if (etichetta) s.setAttribute('aria-label', etichetta);
  return s;
}

function nodoSvg(s, tag, attrs, testo) {
  const n = document.createElementNS(NS_SVG, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (testo != null) n.textContent = testo;
  s.appendChild(n);
  return n;
}

function titoloSvg(n, testo) {
  const t = document.createElementNS(NS_SVG, 'title');
  t.textContent = testo;
  n.appendChild(t);
}

// ── Il riquadro che segue il mouse ──────────────────────────────────
// Richiesta: passando sopra un grafico si deve poter LEGGERE il dato, e
// sapere cosa si sta guardando. Il `title` nativo dell'SVG non basta:
// compare dopo un secondo, senza stile, e su una barra sottile da 20px
// non ci si arriva nemmeno. Un solo riquadro per tutta la pagina, attaccato
// al body (fuori dagli overflow delle schede), che segue il puntatore e
// si gira da solo vicino ai bordi. Con i pointer event funziona anche col
// dito: il tocco lo mostra.

let _tip = null;

function tipEl() {
  if (_tip && document.body.contains(_tip)) return _tip;
  _tip = el('div', 'wp-pv-nz-tip');
  _tip.hidden = true;
  _tip.setAttribute('role', 'tooltip');
  document.body.appendChild(_tip);
  return _tip;
}

/** `contenuto`: { titolo, righe: [[etichetta, valore, colore?]], nota } */
function mostraTip(e, contenuto) {
  const t = tipEl();
  t.textContent = '';
  if (contenuto.titolo) t.appendChild(el('strong', 'wp-pv-nz-tip-titolo', contenuto.titolo));
  for (const [etichetta, valore, colore] of contenuto.righe || []) {
    const r = el('div', 'wp-pv-nz-tip-riga');
    if (colore) { const i = el('i', 'wp-pv-nz-tip-colore'); i.style.background = colore; r.appendChild(i); }
    r.appendChild(el('span', null, etichetta));
    r.appendChild(el('strong', null, valore));
    t.appendChild(r);
  }
  if (contenuto.nota) t.appendChild(el('span', 'wp-pv-nz-tip-nota', contenuto.nota));
  t.hidden = false;
  const pad = 14;
  const w = t.offsetWidth; const h = t.offsetHeight;
  let x = e.clientX + pad; let y = e.clientY + pad;
  if (x + w > window.innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > window.innerHeight - 8) y = e.clientY - h - pad;
  t.style.left = `${Math.max(8, x)}px`;
  t.style.top = `${Math.max(8, y)}px`;
}

function nascondiTip() { if (_tip) _tip.hidden = true; }

/** Lega il riquadro a un elemento: `contenuto(e)` dice cosa mostrare in
 *  quel punto (null = niente). */
function legaTip(nodo, contenuto) {
  const muovi = (e) => { const c = contenuto(e); if (c) mostraTip(e, c); else nascondiTip(); };
  nodo.addEventListener('pointermove', muovi);
  nodo.addEventListener('pointerdown', muovi);
  nodo.addEventListener('pointerleave', nascondiTip);
}

const GUIDA_COLORE = 'var(--pv-accent)';

/**
 * Una serie nel tempo, a linea con l'area sotto.
 * `gradino` per le serie che cambiano a scatti (la popolazione attiva
 * arriva solo quando varia): fra due valori il dato resta fermo, e una
 * diagonale inventerebbe un andamento che nessuno ha misurato.
 *
 * Al passaggio del mouse: una linea verticale sul punto più vicino, il
 * punto evidenziato, e il riquadro con quando, quanto, e la differenza
 * col punto prima.
 */
function graficoLinea(serie, { etichetta, nome, formato = compatto, gradino = false } = {}) {
  const wrap = el('div', 'wp-pv-nz-grafico-wrap');
  if (!serie?.length) { wrap.appendChild(el('p', 'wp-pv-note', nzT('histEmpty'))); return wrap; }
  const W = 600; const H = 150; const SU = 14; const GIU = 18; const DX = 4;
  const t0 = serie[0].t; const t1 = Math.max(serie[serie.length - 1].t, t0 + 1);
  const vs = serie.map((p) => p.v);
  let lo = Math.min(...vs); let hi = Math.max(...vs);
  if (hi === lo) { hi += 1; lo -= 1; }
  const margine = (hi - lo) * 0.08; lo -= margine; hi += margine;
  const x = (t) => DX + ((t - t0) / (t1 - t0)) * (W - DX * 2);
  const y = (v) => SU + (1 - (v - lo) / (hi - lo)) * (H - SU - GIU);
  const s = svgVuoto(W, H, etichetta);

  // Una tacca per giorno (ogni due se la finestra è lunga), sulla
  // mezzanotte UTC: il giorno di gioco comincia lì.
  const G = 86400000;
  const passo = t1 - t0 > 8 * G ? 2 * G : G;
  for (let t = Math.ceil(t0 / G) * G; t < t1; t += passo) {
    nodoSvg(s, 'line', { x1: x(t), x2: x(t), y1: SU, y2: H - GIU, class: 'wp-pv-nz-tacca' });
    nodoSvg(s, 'text', { x: x(t) + 2, y: H - 5, class: 'wp-pv-nz-testo' }, giornoBreve(new Date(t).toISOString().slice(0, 10)));
  }

  const punti = [];
  serie.forEach((p, i) => {
    if (gradino && i) punti.push(`${x(p.t).toFixed(1)},${y(serie[i - 1].v).toFixed(1)}`);
    punti.push(`${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`);
  });
  const ultimo = serie[serie.length - 1];
  nodoSvg(s, 'polygon', { points: `${x(t0).toFixed(1)},${H - GIU} ${punti.join(' ')} ${x(ultimo.t).toFixed(1)},${H - GIU}`, class: 'wp-pv-nz-area' });
  nodoSvg(s, 'polyline', { points: punti.join(' '), class: 'wp-pv-nz-linea-serie' });
  nodoSvg(s, 'circle', { cx: x(ultimo.t), cy: y(ultimo.v), r: 3.2, class: 'wp-pv-nz-punto' });
  nodoSvg(s, 'text', { x: DX, y: 11, class: 'wp-pv-nz-testo' }, `max ${formato(Math.max(...vs))}`);
  nodoSvg(s, 'text', { x: DX, y: H - GIU - 3, class: 'wp-pv-nz-testo' }, `min ${formato(Math.min(...vs))}`);

  const guida = nodoSvg(s, 'line', { x1: 0, x2: 0, y1: SU, y2: H - GIU, class: 'wp-pv-nz-guida', visibility: 'hidden' });
  const segno = nodoSvg(s, 'circle', { cx: 0, cy: 0, r: 4.5, class: 'wp-pv-nz-segno', visibility: 'hidden' });
  const xs = serie.map((p) => x(p.t));
  legaTip(s, (e) => {
    const m = s.getScreenCTM();
    if (!m) return null;
    const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
    const loc = pt.matrixTransform(m.inverse());
    let a = 0; let b = xs.length - 1;
    while (b - a > 1) { const mid = (a + b) >> 1; if (xs[mid] < loc.x) a = mid; else b = mid; }
    const i = Math.abs(xs[a] - loc.x) <= Math.abs(xs[b] - loc.x) ? a : b;
    const p = serie[i];
    guida.setAttribute('x1', xs[i]); guida.setAttribute('x2', xs[i]); guida.setAttribute('visibility', 'visible');
    segno.setAttribute('cx', xs[i]); segno.setAttribute('cy', y(p.v)); segno.setAttribute('visibility', 'visible');
    const prec = i ? serie[i - 1] : null;
    const diff = prec ? p.v - prec.v : null;
    return {
      titolo: nome || etichetta,
      righe: [[quando(p.t), formato(p.v), GUIDA_COLORE]],
      nota: prec ? `${diff > 0 ? '▲ +' : diff < 0 ? '▼ −' : '= '}${formato(Math.abs(diff))} ${nzT('tipVsPrev')} ${quando(prec.t)}` : null,
    };
  });
  s.addEventListener('pointerleave', () => {
    guida.setAttribute('visibility', 'hidden');
    segno.setAttribute('visibility', 'hidden');
  });
  wrap.appendChild(s);
  return wrap;
}

/**
 * Barre, anche impilate: `valori` è un array, una fetta per colore
 * (`classi`). Una barra `parziale` è un giorno misurato solo in parte, e
 * si vede più chiara invece di sembrare un giorno di calma.
 *
 * Il riquadro al passaggio del mouse sta su tutta la COLONNA, non solo
 * sulla barra: una barra bassa alta tre pixel non la prenderebbe nessuno.
 * `p.suggerimento` = { titolo, righe } dice cosa scriverci.
 */
function graficoBarre(punti, { etichetta, formato = compatto, classi = ['wp-pv-nz-barra'] } = {}) {
  const wrap = el('div', 'wp-pv-nz-grafico-wrap');
  if (!punti?.length || !punti.some((p) => p.valori.some((v) => v))) {
    wrap.appendChild(el('p', 'wp-pv-note', nzT('histEmpty')));
    return wrap;
  }
  const W = 600; const H = 150; const SU = 14; const GIU = 18;
  const max = Math.max(1, ...punti.map((p) => p.valori.reduce((t, v) => t + (v || 0), 0)));
  const larga = W / punti.length;
  const s = svgVuoto(W, H, etichetta);
  punti.forEach((p, i) => {
    let base = H - GIU;
    p.valori.forEach((v, k) => {
      if (!v) return;
      const h = (v / max) * (H - SU - GIU);
      nodoSvg(s, 'rect', {
        x: i * larga + larga * 0.14, y: base - h, width: larga * 0.72, height: h,
        class: `${classi[k] || classi[0]}${p.parziale ? ' wp-pv-nz-parziale' : ''}`,
      });
      base -= h;
    });
    if (punti.length <= 16 || i % 2 === 0) {
      nodoSvg(s, 'text', { x: i * larga + larga / 2, y: H - 5, class: 'wp-pv-nz-testo', 'text-anchor': 'middle' }, p.etichetta);
    }
  });
  // Le colonne sensibili vanno disegnate DOPO le barre, sopra di loro.
  punti.forEach((p, i) => {
    const col = nodoSvg(s, 'rect', { x: i * larga, y: SU, width: larga, height: H - SU - GIU, class: 'wp-pv-nz-colonna' });
    legaTip(col, () => p.suggerimento || { titolo: p.etichetta, righe: p.valori.map((v) => ['', formato(v)]) });
  });
  nodoSvg(s, 'text', { x: 2, y: 11, class: 'wp-pv-nz-testo' }, formato(max));
  wrap.appendChild(s);
  return wrap;
}

/** Barra divisa in fette colorate con la sua legenda sotto. */
function barraFette(fette) {
  const box = el('div', 'wp-pv-nz-fette');
  const tot = fette.reduce((t, f) => t + (f.n || 0), 0);
  const barra = el('div', 'wp-pv-nz-pillbar');
  for (const f of fette) {
    if (!f.n) continue;
    const s = el('span', f.cls);
    s.style.width = `${(f.n / (tot || 1)) * 100}%`;
    legaTip(s, () => ({ titolo: f.etichetta, righe: [[nzT('tipPlayers'), `${num(f.n)} · ${Math.round((f.n / (tot || 1)) * 100)}%`]] }));
    barra.appendChild(s);
  }
  box.appendChild(barra);
  const legenda = el('div', 'wp-pv-nz-legenda');
  for (const f of fette) {
    const v = el('span', 'wp-pv-nz-legenda-voce');
    v.appendChild(el('i', f.cls));
    v.appendChild(el('span', null, `${f.etichetta} ${num(f.n)}${tot ? ` · ${Math.round((f.n / tot) * 100)}%` : ''}`));
    legenda.appendChild(v);
  }
  box.appendChild(legenda);
  return box;
}

/** Le pillole di una nazione: titolo, barra e conti con le scadenze.
 *  La stessa per i nemici e per noi, così si confrontano a colpo d'occhio. */
function bloccoPillole(n) {
  const frag = document.createDocumentFragment();
  // Una popolazione sola: i giocatori visti nelle ultime 72 ore, ognuno
  // col suo stato. La prima versione mescolava i 90 più forti con un
  // conto nazionale fatto in un altro modo, e i numeri sembravano non
  // tornare (segnalato: "42 sotto pillola… 152 in tutta la nazione").
  const pl = n.pillole || {};
  const tot = (pl.buff || 0) + (pl.malus || 0) + (pl.pulito || 0) + (pl.ignoto || 0);
  frag.appendChild(el('p', 'wp-pv-nz-pill-titolo', nzT('enemyActiveTitle')
    .replace('{n}', num(n.attivi72h)).replace('{tot}', num(n.censiti))));
  if (tot) {
    const barra = el('div', 'wp-pv-nz-pillbar');
    const nomi = { buff: nzT('pillOn'), malus: nzT('pillHangover'), pulito: nzT('pillClean'), ignoto: nzT('pillUnknown') };
    for (const [k, v] of [['buff', pl.buff], ['malus', pl.malus], ['pulito', pl.pulito], ['ignoto', pl.ignoto]]) {
      if (!v) continue;
      const s = el('span', `wp-pv-nz-pill-${k}`);
      s.style.width = `${(v / tot) * 100}%`;
      legaTip(s, () => ({ titolo: nomi[k], righe: [[nzT('tipPlayers'), `${num(v)} · ${Math.round((v / tot) * 100)}%`]] }));
      barra.appendChild(s);
    }
    frag.appendChild(barra);
  }
  const pill = el('div', 'wp-pv-nz-pill-righe');
  const vocePill = (cls, n2, etichetta, dettaglio) => {
    const v = el('span', `wp-pv-nz-pill-voce wp-pv-nz-pv-${cls}`);
    v.appendChild(el('strong', null, num(n2 ?? 0)));
    v.appendChild(el('span', null, ` ${etichetta}`));
    if (dettaglio) v.appendChild(el('span', 'wp-pv-suggerimento', ` · ${dettaglio}`));
    pill.appendChild(v);
  };
  const primo = (l) => (l?.length ? `${ora(l[0])} (${relativo(l[0])})` : null);
  vocePill('buff', pl.buff, nzT('pillOn'), primo(pl.fineBuff) && `${nzT('pillFirstEnd')} ${primo(pl.fineBuff)}`);
  vocePill('malus', pl.malus, nzT('pillHangover'), primo(pl.fineMalus) && `${nzT('pillFirstClean')} ${primo(pl.fineMalus)}`);
  vocePill('pulito', pl.pulito, nzT('pillClean'));
  // Chi non si è riusciti a leggere né dal vivo né dal censimento: un
  // buco dichiarato, mai un "pulito".
  if (pl.ignoto) vocePill('ignoto', pl.ignoto, nzT('pillUnknown'));
  frag.appendChild(pill);
  return frag;
}

// Oltre questa età quello che si vede va riletto (vedi caricaNemici).
const VECCHIO_MS = 10 * 60_000;

const TIER_ORDINE = ['diamond', 'platinum', 'gold', 'silver', 'bronze'];

// ── Allarmi già visti (per nazione, in questo browser) ─────────────
function leggiVisti() {
  try { return JSON.parse(localStorage.getItem(CHIAVE_VISTI) || '{}') || {}; } catch { return {}; }
}
function segnaVisti(countryId, idMax) {
  try {
    const v = leggiVisti(); v[countryId] = idMax;
    localStorage.setItem(CHIAVE_VISTI, JSON.stringify(v));
  } catch { /* modalita' privata: si rivedranno come nuovi, pazienza */ }
}

// ═════════════════════════════════════════════════════════════════════

/**
 * @param {object} ctx
 * @param {Function} ctx.ridisegna  richiama il render di tutta la vista
 * @param {Function} ctx.lente      () => id account guardato, o null
 */
export function creaQuadroNazione(ctx) {
  let dati = null;
  let nemici = null;
  let caricamento = false;
  let caricamentoNemici = false;
  let errore = null;
  let erroreNemici = null;
  let paeseScelto = null;         // solo l'amministratore lo cambia
  let occupato = false;
  let esitoCanale = null;
  // Le tabelle "tutti i giocatori" aperte, per nemico, e i loro nodi (che
  // sopravvivono ai ridisegni: vedi tabellaGiocatori).
  const tabelleAperte = new Set();
  const tabelle = new Map();
  // Le aziende all'estero: un nodo che sopravvive ai ridisegni, come le
  // tabelle dei giocatori (vedi cardAziendeEstero).
  let nodoEstero = null;
  // Il 403 di chi non ha accesso, con dentro i nomi del governo.
  let negato = null;
  // Chi altro vede la pagina: lo legge solo il governo.
  let accessi = null;
  let erroreAccessi = null;
  // La ricerca è un nodo che sopravvive ai ridisegni: ricrearla ad ogni
  // render le toglierebbe il fuoco a metà parola.
  let cercaWidget = null;
  // Quando è arrivato il quadro, e la sua prima scheda: serve a sapere se
  // la vista è ancora a schermo prima di rileggerla da sola.
  let lettoIl = 0;
  let radice = null;
  let riprovaNemici = null;
  let tentativiNemici = 0;
  // La scheda interna (vedi VISTE), i nemici aperti nel Fronte, e dove
  // portare lo sguardo dopo il prossimo disegno.
  let vista = (() => { try { return localStorage.getItem(CHIAVE_VISTA) || 'adesso'; } catch { return 'adesso'; } })();
  const apertiFronte = new Set();
  let scorriA = null;

  async function carica() {
    caricamento = true; errore = null;
    // Le tabelle dei giocatori si rileggono con tutto il resto: una tabella
    // di un'ora fa accanto a un riepilogo di adesso direbbe due cose diverse.
    tabelle.clear();
    nodoEstero = null;
    ctx.ridisegna();
    try {
      dati = await leggiNazione({ asAccount: ctx.lente(), paese: paeseScelto });
      lettoIl = Date.now();
      negato = null;
    } catch (err) {
      if (err instanceof ApiError && err.codice === 'accesso_nazione_negato') {
        // Non è un guasto: è la regola. Si dice a chi chiedere.
        negato = err.dati || {};
        dati = null;
        return;
      }
      // Un server che la rotta non ce l'ha ancora (rideploy di
      // warera-plus-api non fatto) risponde 404 `rotta_sconosciuta`: detto
      // come "errore del server" sembrava un guasto, ed è solo un'attesa.
      errore = !(err instanceof ApiError) ? pvT('errErrore_server')
        : err.codice === 'nazione_sconosciuta' ? nzT('natNoCountry')
          : err.codice === 'rotta_sconosciuta' ? nzT('natServerOld')
            : pvErr(err.codice);
    } finally {
      caricamento = false; ctx.ridisegna();
    }
    // I nemici dopo, e senza aspettarli: sono la parte lenta (giocatori
    // letti dal vivo) e il resto del quadro non deve restare in bianco.
    if (dati) caricaNemici();
    if (dati && (dati.governa || dati.amministra)) caricaAccessi();
  }

  async function caricaAccessi() {
    try {
      accessi = (await leggiAccessi({ asAccount: ctx.lente(), paese: paeseScelto })).accessi || [];
      erroreAccessi = null;
    } catch (err) { erroreAccessi = messaggioErrore(err); }
    ctx.ridisegna();
  }

  /** Aggiunge o toglie, e rilegge l'elenco dalla risposta. Vero se è
   *  andata: la ricerca si svuota solo allora, così un errore non fa
   *  perdere quello che si stava cercando. */
  async function azioneAccessi(fn) {
    if (occupato) return false;
    occupato = true; erroreAccessi = null; ctx.ridisegna();
    try { accessi = (await fn()).accessi || []; return true; }
    catch (err) { erroreAccessi = messaggioErrore(err); return false; }
    finally { occupato = false; ctx.ridisegna(); }
  }

  function messaggioErrore(err) {
    if (!(err instanceof ApiError)) return pvT('errErrore_server');
    const k = `accErr_${err.codice}`;
    const t = nzT(k);
    return t !== k ? t : pvErr(err.codice);
  }

  async function caricaNemici({ ripresa = false } = {}) {
    clearTimeout(riprovaNemici);
    if (!ripresa) tentativiNemici = 0;
    caricamentoNemici = true; erroreNemici = null; ctx.ridisegna();
    try {
      nemici = await leggiNemici({ asAccount: ctx.lente(), paese: paeseScelto });
      // Il server risponde SUBITO con l'ultima lettura che ha — anche di un
      // giorno e mezzo fa, se nel frattempo nessuno guardava — e intanto
      // rilegge in sottofondo. Prima la si mostrava e basta: la nuova non
      // arrivava mai (segnalato il 2026-10-13: "4 sotto pillola, la prima
      // scade alle 02:50, 34 ore fa"). Si ripassa a prenderla.
      const letture = [nemici?.noi, ...(nemici?.nemici || [])].map((n) => n?.letto).filter(Boolean);
      if (letture.length && Date.now() - Math.min(...letture) > VECCHIO_MS && tentativiNemici < 6) {
        tentativiNemici++;
        riprovaNemici = setTimeout(() => { if (aSchermo()) caricaNemici({ ripresa: true }); }, 20_000);
      }
    } catch {
      // Un nuovo tentativo fallito non cancella la lettura che c'è.
      if (!ripresa) { erroreNemici = nzT('enemiesError'); nemici = null; }
    } finally { caricamentoNemici = false; ctx.ridisegna(); }
  }

  /** La vista è davvero davanti a qualcuno: area aperta, su questa pagina,
   *  scheda del browser in primo piano. */
  function aSchermo() {
    return !document.hidden && Boolean(radice?.isConnected && radice.getClientRects().length);
  }

  // Una vista lasciata aperta — l'app sul telefono che si riprende dopo
  // una notte — mostrava il quadro di quando era stata aperta. Si rilegge
  // da sola quando torna in primo piano e, finché resta a schermo, ogni
  // dieci minuti: la stessa cadenza con cui il server rilegge i giocatori.
  const seVecchio = () => {
    if (dati && !caricamento && aSchermo() && Date.now() - lettoIl > VECCHIO_MS) carica();
  };
  document.addEventListener('visibilitychange', seVecchio);
  setInterval(seVecchio, 60_000);

  /** Quanti allarmi di accensione non ancora visti: main.js lo mostra
   *  anche a quadro chiuso. */
  function nuovi() {
    const ev = dati?.confini?.eventi || [];
    const visto = leggiVisti()[dati?.paese?.id] || 0;
    return ev.filter((e) => e.id > visto && EVENTI_ACCENSIONE.has(e.evento));
  }

  function render() {
    try { return disegna(); }
    catch (err) {
      console.error('[mia nazione] disegno fallito:', err);
      const f = document.createDocumentFragment();
      f.appendChild(el('p', 'wp-pv-error', pvT('errErrore_server')));
      f.appendChild(el('p', 'wp-pv-note', String(err?.message || err)));
      return f;
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  //  STRUTTURA (2026-10-15) — sei schede invece di sedici riquadri
  // ───────────────────────────────────────────────────────────────────
  //  Richiesta dell'utente: «l'area nazionale è strana, non dà le info
  //  utili o comunque non di primo impatto». Prima tutto stava in una
  //  griglia sola, ogni riquadro con lo stesso peso: la parte che serve a
  //  chi governa (nemici, pillole, potenziale) era la nona, dopo dodici
  //  numeri e lo storico. Ora la pagina è ordinata per DOMANDE, nell'ordine
  //  in cui uno se le fa:
  //
  //    ADESSO     cosa succede e cosa devo fare: una frase sola in cima
  //               (vedi sintesi()), quattro numeri, chi ci minaccia, i
  //               confini delle ultime 24 ore, le cose da fare;
  //    FRONTE     per ogni nemico una riga, che si apre su tutto quello
  //               che lo riguarda (pillole, potenziale, battaglie contro
  //               di lui, le sue regioni al nostro confine, i suoi
  //               cambi) — prima erano quattro schede diverse;
  //    NAZIONE    i numeri, per gruppo, ognuno con la sua curva;
  //    PERSONE    chi abbiamo; POLITICA governo, elezioni, relazioni;
  //    IMPOSTAZIONI  accessi e canali Discord, che servono una volta.
  //
  //  I componenti sono gli stessi di prima (pillole, potenziale, tabella
  //  dei giocatori, battaglie, confini): è cambiato dove stanno e che
  //  cosa li introduce, non come si calcolano.
  // ═══════════════════════════════════════════════════════════════════

  const VISTE = ['adesso', 'fronte', 'nazione', 'persone', 'politica', 'impostazioni'];

  function visteDisponibili() {
    const conImpostazioni = ((dati.canaleConfini || dati.canaleAlleanza) && !ctx.lente()) || dati.governa || dati.amministra;
    return VISTE.filter((v) => v !== 'impostazioni' || conImpostazioni);
  }

  /** Cambia scheda. `nemico`: apre la sua riga nel Fronte e ci porta lo
   *  sguardo (il clic su una minaccia in Adesso). */
  /** `via` serve solo a Umami: la barra delle schede o una scorciatoia
   *  (pillole in testa, voci di Adesso, riga di una minaccia). */
  function cambiaVista(v, { nemico = null, via = 'shortcut' } = {}) {
    trackEvent('private-nation-view', { view: v, via });
    vista = v;
    try { localStorage.setItem(CHIAVE_VISTA, v); } catch { /* resta per questa apertura */ }
    if (nemico) { apertiFronte.add(nemico); scorriA = `nemico-${nemico}`; } else scorriA = 'barra';
    ctx.ridisegna();
  }

  function disegna() {
    // Il riquadro del mouse sta sul body: se la vista si ridisegna mentre
    // è aperto, l'elemento sotto il puntatore sparisce senza pointerleave
    // e il riquadro resterebbe appeso a metà schermo.
    nascondiTip();
    const frag = document.createDocumentFragment();
    if (!dati && !caricamento && !errore && !negato) carica();

    if (negato) { frag.appendChild(cardNegato()); return frag; }

    if (!dati) {
      const card = el('div', 'wp-pv-card');
      card.appendChild(el('h2', 'wp-pv-h2', nzT('natTitle')));
      if (errore) {
        card.appendChild(el('p', 'wp-pv-note', errore));
        card.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('retry'), () => carica()));
      } else card.appendChild(el('p', 'wp-pv-note', nzT('natLoading')));
      frag.appendChild(card);
      return frag;
    }

    const disponibili = visteDisponibili();
    if (!disponibili.includes(vista)) vista = 'adesso';

    frag.appendChild(testata());
    frag.appendChild(barraViste(disponibili));
    const corpo = {
      adesso: vistaAdesso, fronte: vistaFronte, nazione: vistaNazione,
      persone: vistaPersone, politica: vistaPolitica, impostazioni: vistaImpostazioni,
    }[vista]();
    frag.appendChild(corpo);

    // Dopo un cambio di scheda: lo sguardo va sulla barra (o sul nemico
    // cliccato), non resta a metà di una pagina che non c'è più.
    if (scorriA) {
      const dove = scorriA;
      scorriA = null;
      requestAnimationFrame(() => {
        const n = dove === 'barra' ? document.querySelector('.wp-pv-nz-viste') : document.querySelector(`[data-nz-ancora="${dove}"]`);
        n?.scrollIntoView({ block: dove === 'barra' ? 'nearest' : 'start', behavior: 'smooth' });
      });
    }
    return frag;
  }

  /** Una griglia a 12 colonne: `metti(card, span)` (vedi .wp-pv-nz-span-*). */
  function griglia() {
    const g = el('div', 'wp-pv-nz-griglia');
    g.metti = (card, span) => { if (card) { card.classList.add(`wp-pv-nz-span-${span}`); g.appendChild(card); } };
    return g;
  }

  // ── Testata: chi, quando, e lo stato in tre parole ─────────────────
  // Resta in cima mentre si scorre (CSS sticky): la nazione, l'ora della
  // lettura e i tre numeri che cambiano il tono di tutta la pagina.
  function testata() {
    const p = dati.paese;
    const box = el('div', 'wp-pv-nz-testata');
    radice = box;
    const f = bandiera(p.id, 'wp-pv-nz-flag-grande'); if (f) box.appendChild(f);
    const nomi = el('div', 'wp-pv-nz-testa-nomi');
    nomi.appendChild(el('span', 'wp-pv-label', nzT('natTitle')));
    nomi.appendChild(el('strong', 'wp-pv-nz-nome', p.nome || nomeNazione(p.id) || '?'));
    // Da dove viene il dato e quanti anni ha: "in diretta" e "dalla cache"
    // non sono la stessa promessa, e un tesoro di dieci minuti fa è già
    // un'altra cifra.
    nomi.appendChild(el('span', 'wp-pv-suggerimento',
      `${nzT('natAsOf')} ${oraLettura(p.letto || dati.generatoIl)} · ${p.fonte === 'live' ? nzT('natLive') : nzT('natCache')}`));
    box.appendChild(nomi);

    const stato = el('div', 'wp-pv-nz-stato');
    const guerre = (p.guerre || []).length;
    if (guerre) stato.appendChild(pillola('alto', t('hdWars', { n: guerre }), () => cambiaVista('fronte')));
    const nb = (dati.battaglie || []).length;
    if (nb) stato.appendChild(pillola('medio', t('hdBattles', { n: nb }), () => cambiaVista('fronte')));
    const nn = nuovi().length;
    if (nn) stato.appendChild(pillola('alto', t('hdAlerts', { n: nn }), () => cambiaVista('fronte')));
    if (!guerre && !nb && !nn) stato.appendChild(pillola('ok', nzT('nowAllClear')));
    box.appendChild(stato);

    const azioni = el('div', 'wp-pv-nz-meta');
    if (dati.amministra && dati.ammesse?.length) azioni.appendChild(sceltaPaese());
    const agg = bottone('wp-pv-btn-quiet wp-pv-btn-small', nzT('natRefresh'), () => carica());
    agg.disabled = caricamento;
    azioni.appendChild(agg);
    box.appendChild(azioni);
    // Un accesso che qualcuno ha dato si può togliere: chi lo usa deve
    // saperlo, e sapere da chi viene.
    if (dati.via === 'delega') box.appendChild(el('p', 'wp-pv-note wp-pv-nz-testata-nota', nzT('accYouDelegate')));
    return box;
  }

  /** Un'etichetta di stato: alto = ostile o urgente, medio = da tenere
   *  d'occhio, ok = tutto a posto. Gli stessi tre colori in tutta la pagina. */
  function pillola(livello, testo, onClick) {
    const s = el(onClick ? 'button' : 'span', `wp-pv-nz-stato-pill wp-pv-nz-liv-${livello}`, testo);
    if (onClick) { s.type = 'button'; s.addEventListener('click', onClick); }
    return s;
  }

  function sceltaPaese() {
    const s = el('select', 'wp-pv-select wp-pv-select-piccola');
    s.setAttribute('aria-label', nzT('natPick'));
    for (const id of dati.ammesse) {
      const o = el('option', null, nomeNazione(id) || id);
      o.value = id;
      if (id === dati.paese.id) o.selected = true;
      s.appendChild(o);
    }
    s.addEventListener('change', () => {
      paeseScelto = s.value; nemici = null; tabelleAperte.clear(); apertiFronte.clear();
      accessi = null; cercaWidget = null;
      carica();
    });
    return s;
  }

  function barraViste(disponibili) {
    const nav = el('nav', 'wp-pv-nz-viste');
    nav.setAttribute('role', 'tablist');
    const etichette = {
      adesso: nzT('viewNow'), fronte: nzT('viewFront'), nazione: nzT('viewNation'),
      persone: nzT('viewPeople'), politica: nzT('viewPolitics'), impostazioni: nzT('viewSettings'),
    };
    for (const v of disponibili) {
      const b = el('button', `wp-pv-nz-vista-btn${vista === v ? ' attiva' : ''}`);
      b.type = 'button';
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(vista === v));
      b.appendChild(el('span', null, etichette[v]));
      // Gli allarmi nuovi si vedono anche da un'altra scheda: stanno nel Fronte.
      if (v === 'fronte' && nuovi().length) b.appendChild(el('span', 'wp-pv-scheda-n wp-pv-scheda-n-allarme', String(nuovi().length)));
      b.addEventListener('click', () => cambiaVista(v, { via: 'tab' }));
      nav.appendChild(b);
    }
    return nav;
  }

  // ═══ ADESSO ════════════════════════════════════════════════════════
  function vistaAdesso() {
    const g = griglia();
    g.metti(cardSintesi(), 12);
    g.metti(cardMinacce(), 12);
    if ((dati.battaglie || []).length) g.metti(cardBattaglieOra(false), 12);
    g.metti(cardConfini24(), 6);
    g.metti(cardDaFare(), 6);
    return g;
  }

  /**
   * LA FRASE IN CIMA. Le cose che possono succedere, ognuna con un
   * livello; vince la più grave, le altre seguono sotto in una riga.
   * La regola, dalla più alla meno urgente:
   *   1. una base o un bunker che si accende in casa di chi è in guerra
   *      con noi (o è nostro nemico giurato), non ancora visto — alto;
   *   2. una battaglia che stiamo perdendo: il round in corso a loro di
   *      più del 20%, alto se un altro round perso la chiude;
   *   3. un nemico con molti più pillati di noi ADESSO: almeno 20 e il
   *      doppio dei nostri = alto, almeno 10 e una volta e mezza = medio;
   *   4. accensioni non viste di nazioni non ostili — medio;
   *   5. disordini oltre il 60% — medio.
   * Niente di tutto questo: "nessuna minaccia immediata", con i numeri
   * che lo dicono. Le soglie sono dichiarate qui e solo qui.
   */
  /** «battaglie aperte adesso: 1, concluse in 7 giorni: 5». */
  const contaFronte = (f, completo) => [
    f?.aperte ? crT('frOpen', { n: f.aperte }) : null,
    f?.battaglie ? `${crT('frWeek', { n: f.battaglie })}${completo ? '' : '+'}` : null,
  ].filter(Boolean).join(', ');

  function sintesi() {
    const out = [];
    const p = dati.paese;

    const nuoviEv = nuovi();
    const ostili = nuoviEv.filter((e) => OSTILI.has(e.relazione));
    if (ostili.length) {
      const e = ostili[0];
      out.push({
        livello: 'alto', peso: 100,
        titolo: t('nowBorderTitle', { n: ostili.length }),
        testo: `${e.regionNome || e.regionId} (${nomeNazione(e.ownerId) || '?'}): ${descriviEvento(e)}`,
        vai: () => cambiaVista('fronte', { nemico: e.ownerId }),
      });
    }

    for (const b of dati.battaglie || []) {
      const r = b.dannoRound || b.danno;
      if (!r || !(r.loro > r.noi * 1.2)) continue;
      const ultimo = b.round?.perVincere && b.round.loro >= b.round.perVincere - 1;
      out.push({
        livello: ultimo ? 'alto' : 'medio', peso: ultimo ? 90 : 60,
        titolo: t('nowRoundTitle', { regione: b.regione || '?', paese: nomeNazione(b.avversario) || '?' }),
        testo: [t('nowRoundBody', { noi: compatto(r.noi), loro: compatto(r.loro) }), ultimo ? nzT('nowRoundLast') : null].filter(Boolean).join(' '),
        vai: () => cambiaVista('fronte', { nemico: b.avversario }),
      });
    }

    const noiBuff = nemici?.noi?.pillole?.buff ?? null;
    if (noiBuff != null) {
      // Il fronte più acceso si dice sempre; un nemico con cui non si combatte
      // da una settimana può avere mille pillati, ma non apre la pagina. Se
      // non si combatte con nessuno restano le soglie sui pillati.
      const f = fronti(dati);
      const lista = ordinaNemici(nemici.nemici, dati);
      const caldo = f.per.get(lista[0]?.id) ? lista[0] : null;
      for (const n of lista) {
        const suo = f.per.get(n.id);
        const loro = n.pillole?.buff || 0;
        const alto = loro >= 20 && loro >= noiBuff * 2;
        const medio = loro >= 10 && loro >= noiBuff * 1.5;
        if (!alto && !medio && n !== caldo) continue;
        const testo = [];
        if (n === caldo) testo.push(crT('frMain', { b: contaFronte(suo, f.completo) }));
        else if (!suo && caldo && f.completo) testo.push(crT('frIdle'));
        if (n.osservato?.piccoOra?.t) testo.push(t('nowPillsPeak', { ora: ora(n.osservato.piccoOra.t) }));
        const potLoro = n.potenziale?.scenari?.adesso?.finestra;
        const potNoi = nemici.noi.potenziale?.scenari?.adesso?.finestra;
        if (potLoro != null && potNoi != null) {
          testo.push(t('nowPillsPot', { h: n.potenziale.finestraOre, loro: compatto(potLoro), noi: compatto(potNoi) }));
        }
        out.push({
          livello: caldo && !suo ? 'medio' : alto ? 'alto' : medio || loro > noiBuff ? 'medio' : 'ok',
          peso: caldo && !suo ? 20 : n === caldo ? 85 : alto ? 80 : 50,
          titolo: t('nowPillsTitle', { paese: nomeNazione(n.id) || '?', n: loro, m: noiBuff }),
          testo: testo.join(' '),
          vai: () => cambiaVista('fronte', { nemico: n.id }),
        });
      }
    }

    const altri = nuoviEv.filter((e) => !OSTILI.has(e.relazione) && EVENTI_ACCENSIONE.has(e.evento));
    if (altri.length) {
      const e = altri[0];
      out.push({
        livello: 'medio', peso: 40,
        titolo: t('nowBorderTitle', { n: altri.length }),
        testo: `${e.regionNome || e.regionId} (${nomeNazione(e.ownerId) || '?'}): ${descriviEvento(e)}`,
        vai: () => cambiaVista('fronte'),
      });
    }

    const dis = p.disordini?.max ? Math.round((p.disordini.barra / p.disordini.max) * 100) : null;
    if (dis != null && dis >= 60) {
      out.push({ livello: 'medio', peso: 30, titolo: t('nowUnrestTitle', { p: dis }), testo: '', vai: () => cambiaVista('nazione') });
    }

    out.sort((a, b) => b.peso - a.peso);
    return out;
  }

  /** "Base militare liv 4 si sta accendendo": la stessa frase della riga
   *  di un allarme, senza ora e regione. */
  function descriviEvento(e) {
    const lv = e.livelloA ? ` ${nzT('lv')}${e.livelloA}` : '';
    return `${nzT(`tipo_${e.tipo}`)}${lv} ${nzT(`ev_${e.evento}`)}`;
  }

  function cardSintesi() {
    const card = el('div', 'wp-pv-card wp-pv-nz-card wp-pv-nz-sintesi');
    const voci = sintesi();
    const prima = voci[0];
    const eroe = el(prima?.vai ? 'button' : 'div', `wp-pv-nz-eroe wp-pv-nz-liv-${prima ? prima.livello : 'ok'}`);
    if (prima?.vai) { eroe.type = 'button'; eroe.addEventListener('click', prima.vai); }
    if (prima) {
      eroe.appendChild(el('strong', 'wp-pv-nz-eroe-titolo', prima.titolo));
      if (prima.testo) eroe.appendChild(el('span', 'wp-pv-nz-eroe-testo', prima.testo));
    } else {
      eroe.appendChild(el('strong', 'wp-pv-nz-eroe-titolo', nzT('nowAllClear')));
      const sommaNemici = (nemici?.nemici || []).reduce((s, n) => s + (n.pillole?.buff || 0), 0);
      eroe.appendChild(el('span', 'wp-pv-nz-eroe-testo', t('nowAllClearBody', {
        b: (dati.battaglie || []).length,
        a: nemici?.noi?.pillole?.buff != null ? num(nemici.noi.pillole.buff) : '…',
        e: nemici ? num(sommaNemici) : '…',
      })));
    }
    card.appendChild(eroe);
    if (voci.length > 1) {
      const altre = el('div', 'wp-pv-nz-anche');
      for (const v of voci.slice(1, 4)) {
        const r = el('button', `wp-pv-nz-anche-riga wp-pv-nz-liv-${v.livello}`);
        r.type = 'button';
        r.appendChild(el('i', 'wp-pv-nz-pallino'));
        r.appendChild(el('span', null, v.titolo));
        if (v.vai) r.addEventListener('click', v.vai);
        altre.appendChild(r);
      }
      card.appendChild(altre);
    }
    card.appendChild(numeriAdesso());
    return card;
  }

  /** I quattro numeri di Adesso: ognuno con il suo confronto, e un clic
   *  che porta dove c'è il resto. */
  function numeriAdesso() {
    const box = el('div', 'wp-pv-totali wp-pv-nz-tessere wp-pv-nz-tessere-4');
    const vv = dati.variazioni || {};
    const bt = dati.battaglie || [];
    const avanti = bt.filter((b) => { const r = b.dannoRound || b.danno; return r && r.noi > r.loro; }).length;
    tesseraVar(box, nzT('tileBattles'), num(bt.length), bt.length ? t('tileLead', { n: avanti }) : nzT('tileNoBattles'),
      { vai: () => cambiaVista('fronte'), tono: bt.length && avanti < bt.length ? 'medio' : null });

    const noi = nemici?.noi?.pillole?.buff;
    const loro = ordinaNemici(nemici?.nemici, dati).map((n) => ({ id: n.id, n: n.pillole?.buff || 0 }));
    const somma = loro.reduce((s, x) => s + x.n, 0);
    // Contro chi si combatte davvero; senza un fronte acceso, contro tutti.
    const caldo = fronti(dati).per.has(loro[0]?.id) ? loro[0] : null;
    const contro = caldo ? caldo.n : somma;
    tesseraVar(box, nzT('tilePills'), nemici ? `${num(noi)} / ${num(contro)}` : '…',
      caldo ? crT('frTile', { p: nomeNazione(caldo.id) || '?', n: num(somma) })
        : loro[0]?.n ? t('tilePillsTop', { paese: nomeNazione(loro[0].id) || '?', n: loro[0].n }) : null,
      { vai: () => cambiaVista('fronte'), tono: nemici && contro > (noi || 0) * 1.5 && contro >= 10 ? 'alto' : null });

    tesseraVar(box, nzT('kDamageToday'), compatto(dati.oggi?.danno), null,
      { v: vv.dannoOggi, formato: compatto, esatto: num(dati.oggi?.danno), vai: () => cambiaVista('nazione') });
    tesseraVar(box, nzT('kTreasury'), compatto(dati.paese.tesoro), null,
      { v: vv.tesoro, formato: compatto, esatto: num(dati.paese.tesoro), vai: () => cambiaVista('nazione') });
    return box;
  }

  /**
   * Una tessera con il suo numero, la freccia rispetto a prima (vedi
   * formaVariazioni sul server) e, se c'è, la mini-curva. Al passaggio
   * del mouse: prima, adesso, differenza, posizione.
   *   v: { delta, prima, da, ieri, reset, rank }   meglioSeSale / neutro: il colore
   *   serie: [numeri] per la mini-curva   vai: clic   tono: alto|medio (bordo)
   */
  function tesseraVar(box, etichetta, valore, sotto, { v = null, formato = num, meglioSeSale = true, neutro = false, esatto = null, serie = null, vai = null, tono = null } = {}) {
    const GIORNO = 24 * 3600_000;
    const rif = (x) => (x.ieri ? nzT('varYesterday')
      : Math.abs(x.da - (Date.now() - GIORNO)) < 2 * 3600_000 ? nzT('var24h') : `${nzT('varSince')} ${quando(x.da)}`);
    const segnato = (d) => `${d > 0 ? '+' : d < 0 ? '−' : ''}${formato(Math.abs(d))}`;
    const tile = el(vai ? 'button' : 'div', `wp-pv-totale-voce${vai ? ' wp-pv-nz-tessera-link' : ''}${tono ? ` wp-pv-nz-tono-${tono}` : ''}`);
    if (vai) { tile.type = 'button'; tile.addEventListener('click', vai); }
    tile.appendChild(el('span', 'wp-pv-label', etichetta));
    const riga = el('div', 'wp-pv-nz-tessera-riga');
    riga.appendChild(el('strong', 'wp-pv-totale-val', valore));
    if (serie && serie.length > 1) riga.appendChild(miniCurva(serie));
    tile.appendChild(riga);
    if (v && v.delta != null && !v.reset) {
      const su = v.delta > 0; const giu = v.delta < 0;
      const buono = neutro ? null : su ? meglioSeSale : giu ? !meglioSeSale : null;
      const d = el('span', `wp-pv-nz-delta ${buono === true ? 'wp-pv-nz-delta-buono' : buono === false ? 'wp-pv-nz-delta-cattivo' : 'wp-pv-nz-delta-piatto'}`);
      d.appendChild(el('span', 'wp-pv-nz-delta-freccia', su ? '▲' : giu ? '▼' : '='));
      d.appendChild(el('span', null, segnato(v.delta)));
      d.appendChild(el('span', 'wp-pv-nz-delta-rif', rif(v)));
      tile.appendChild(d);
    }
    if (sotto) tile.appendChild(el('span', 'wp-pv-suggerimento', sotto));
    if (v || esatto) {
      legaTip(tile, () => {
        const righe = [[nzT('tipNow'), esatto ?? valore]];
        if (v && v.prima != null) {
          righe.push([v.ieri ? nzT('varYesterday') : quando(v.da), formato(v.prima)]);
          if (!v.reset) righe.push([nzT('tipChange'), segnato(v.delta)]);
        }
        if (v?.rank) righe.push([nzT('rank'), `#${v.rank.prima} → #${v.rank.adesso}`]);
        return { titolo: etichetta, righe, nota: v ? null : nzT('varNoHistory') };
      });
    }
    box.appendChild(tile);
    return tile;
  }

  /** Una curva piccola dentro una tessera: solo la forma, senza assi. */
  function miniCurva(valori) {
    const W = 90; const H = 26;
    const vs = valori.filter((x) => x != null && Number.isFinite(x));
    if (vs.length < 2) return el('span');
    let lo = Math.min(...vs); let hi = Math.max(...vs);
    if (hi === lo) { hi += 1; lo -= 1; }
    const s = svgVuoto(W, H);
    s.setAttribute('class', 'wp-pv-nz-mini');
    s.setAttribute('aria-hidden', 'true');
    const pts = vs.map((v, i) => `${((i / (vs.length - 1)) * (W - 4) + 2).toFixed(1)},${(H - 3 - ((v - lo) / (hi - lo)) * (H - 6)).toFixed(1)}`);
    nodoSvg(s, 'polyline', { points: pts.join(' '), class: 'wp-pv-nz-mini-linea' });
    const [ux, uy] = pts[pts.length - 1].split(',');
    nodoSvg(s, 'circle', { cx: ux, cy: uy, r: 2.2, class: 'wp-pv-nz-mini-punto' });
    return s;
  }

  /**
   * Chi ci minaccia adesso: una riga per nemico, dal fronte più acceso
   * (battaglie e danno di 7 giorni, vedi fronti.js). Pillati
   * loro contro i nostri (due barre sulla stessa scala), quanto potrebbero
   * fare nella finestra di una pillola contro quanto noi, la loro ora più
   * forte di recente, le battaglie aperte contro di loro. Il clic apre il
   * loro dettaglio nel Fronte.
   */
  function cardMinacce() {
    const card = scheda(nzT('threatsTitle'));
    if (erroreNemici) { card.appendChild(el('p', 'wp-pv-note', erroreNemici)); return card; }
    if (!nemici) { card.appendChild(el('p', 'wp-pv-note', caricamentoNemici ? nzT('enemiesLoading') : '…')); return card; }
    const lista = ordinaNemici(nemici.nemici, dati);
    if (!lista.length) { card.appendChild(el('p', 'wp-pv-note', nzT('threatsNone'))); return card; }
    card.appendChild(tabellaMinacce(lista, (n) => cambiaVista('fronte', { nemico: n.id })));
    return card;
  }

  /** La tabella delle minacce, usata in Adesso e in testa al Fronte.
   *  `onRiga(n)` = cosa fa il clic su un nemico. */
  function tabellaMinacce(lista, onRiga, { piega = null } = {}) {
    const noi = nemici.noi || {};
    const front = fronti(dati);
    const noiBuff = noi.pillole?.buff || 0;
    const max = Math.max(1, noiBuff, ...lista.map((n) => n.pillole?.buff || 0));
    const finestra = lista.find((n) => n.potenziale?.finestraOre)?.potenziale.finestraOre || noi.potenziale?.finestraOre || 8;
    const tab = el('div', `wp-pv-nz-minacce${piega != null ? ' wp-pv-nz-minacce-piega' : ''}`);
    const testa = el('div', 'wp-pv-nz-minaccia wp-pv-nz-tab-testa');
    for (const [txt, cls] of [[''], [nzT('thColPills')], [t('thColPot', { h: finestra }), 1], [nzT('thColPeak'), 1], [nzT('thColBattles'), 1]]) {
      testa.appendChild(el('span', cls ? 'wp-pv-nz-tab-num' : null, txt));
    }
    if (piega != null) testa.appendChild(el('span'));
    tab.appendChild(testa);
    for (const n of lista) {
      const r = el('button', 'wp-pv-nz-minaccia');
      r.type = 'button';
      r.addEventListener('click', () => onRiga(n));
      const chi = el('span', 'wp-pv-nz-minaccia-chi');
      chi.appendChild(gettonePaese(n.id));
      if (n.giurato) chi.appendChild(badgeRelazione('nemico_giurato'));
      else if (n.inGuerra) chi.appendChild(badgeRelazione('guerra'));
      r.appendChild(chi);

      const loro = n.pillole?.buff || 0;
      const barre = el('span', 'wp-pv-nz-minaccia-barre');
      // Loro sempre in rosso, noi nel nostro colore: il colore della mappa
      // (blu scuro per la Francia) sullo scuro quasi non si vedeva.
      const b1 = el('span', 'wp-pv-nz-mb-loro'); b1.style.width = `${(loro / max) * 100}%`;
      const col = coloreNazione(n.id);
      const b2 = el('span', 'wp-pv-nz-mb-noi'); b2.style.width = `${(noiBuff / max) * 100}%`;
      barre.appendChild(b1); barre.appendChild(b2);
      const pill = el('span', 'wp-pv-nz-minaccia-pill');
      pill.appendChild(barre);
      pill.appendChild(el('span', `wp-pv-nz-tab-num${loro > noiBuff * 1.5 && loro >= 10 ? ' wp-pv-nz-rosso' : ''}`, `${num(loro)} vs ${num(noiBuff)}`));
      r.appendChild(pill);

      const potLoro = n.potenziale?.scenari?.adesso?.finestra;
      const potNoi = noi.potenziale?.scenari?.adesso?.finestra;
      r.appendChild(el('span', 'wp-pv-nz-tab-num', potLoro != null ? `${compatto(potLoro)}${potNoi != null ? ` / ${compatto(potNoi)}` : ''}` : '—'));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', n.osservato?.piccoOra?.t ? ora(n.osservato.piccoOra.t) : '—'));

      const suo = front.per.get(n.id);
      const contro = (dati.battaglie || []).filter((b) => b.avversario === n.id);
      const vinti = contro.reduce((s, b) => s + (b.round?.noi || 0), 0);
      const persi = contro.reduce((s, b) => s + (b.round?.loro || 0), 0);
      r.appendChild(el('span', `wp-pv-nz-tab-num${contro.length && persi > vinti ? ' wp-pv-nz-rosso' : ''}`,
        [contro.length ? t('battlesOpenN', { n: contro.length, noi: vinti, loro: persi }) : null,
          suo?.battaglie ? contaFronte({ battaglie: suo.battaglie }, front.completo) : null].filter(Boolean).join(', ') || nzT('battlesNone')));
      if (piega != null) r.appendChild(el('span', 'wp-pv-nz-piega', piega ? nzT('frontHide') : nzT('frontDetails')));

      legaTip(r, () => ({
        titolo: nomeNazione(n.id) || '?',
        righe: [
          [nzT('pillOn'), num(loro), col || 'var(--pv-danger)'],
          [`${nzT('pillOn')} · ${nzT('forceUs')}`, num(noiBuff), 'var(--pv-accent)'],
          ...(potLoro != null ? [[t('thColPot', { h: finestra }), num(potLoro)]] : []),
          ...(n.osservato?.piccoOra ? [[nzT('dmgPeak'), `${compatto(n.osservato.piccoOra.allOra)} · ${quando(n.osservato.piccoOra.t)}`]] : []),
        ],
        nota: nzT('potNote'),
      }));
      tab.appendChild(r);
    }
    return tab;
  }

  /** Le battaglie in corso. `conOrario`: anche il grafico delle 48 ore
   *  (solo nel Fronte; in Adesso basta sapere come stanno andando). */
  function cardBattaglieOra(conOrario) {
    const card = scheda(nzT('liveTitle'));
    const bt = dati.battaglie;
    if (bt == null) card.appendChild(el('p', 'wp-pv-note', pvT('errErrore_server')));
    else if (!bt.length) card.appendChild(el('p', 'wp-pv-note', nzT('noOurBattles')));
    else {
      const lista = el('div', 'wp-pv-nz-battaglie');
      for (const b of bt) lista.appendChild(rigaBattaglia(b));
      card.appendChild(lista);
    }
    if (conOrario) {
      const ore = el('div', 'wp-pv-nz-sezione');
      ore.appendChild(el('h3', 'wp-pv-h3', nzT('hourlyTitle')));
      ore.appendChild(graficoOrario(dati.orario));
      ore.appendChild(el('p', 'wp-pv-suggerimento', nzT('hourlyHint')));
      card.appendChild(ore);
    }
    return card;
  }

  /** Cosa è cambiato ai confini nelle ultime 24 ore, in breve. */
  function cardConfini24() {
    const card = scheda(nzT('borders24Title'));
    const conf = dati.confini;
    if (!conf) return nonDisponibile(card);
    if (!conf.sorvegliata) { card.appendChild(el('p', 'wp-pv-note', nzT('alertsNotWatched'))); return card; }
    const da = Date.now() - 24 * 3600_000;
    const visto = leggiVisti()[dati.paese.id] || 0;
    const ev = (conf.eventi || []).filter((e) => e.at >= da);
    if (!ev.length) card.appendChild(el('p', 'wp-pv-note', nzT('borders24None')));
    else {
      const lista = el('div', 'wp-pv-nz-brevi');
      for (const e of ev.slice(0, 6)) {
        const accende = EVENTI_ACCENSIONE.has(e.evento);
        const peso = accende && OSTILI.has(e.relazione) ? 'alto' : accende ? 'medio' : 'ok';
        const r = el('div', `wp-pv-nz-breve wp-pv-nz-liv-${peso}`);
        r.appendChild(el('i', 'wp-pv-nz-pallino'));
        const testo = el('span', 'wp-pv-nz-breve-testo');
        if (e.id > visto && accende) testo.appendChild(el('span', 'wp-pv-nz-nuovo', nzT('alertsNew')));
        testo.appendChild(el('strong', null, e.regionNome || e.regionId));
        testo.appendChild(el('span', null, ` · ${nomeNazione(e.ownerId) || '?'} · ${descriviEvento(e)}`));
        r.appendChild(testo);
        r.appendChild(el('span', 'wp-pv-suggerimento', ora(e.at)));
        lista.appendChild(r);
      }
      card.appendChild(lista);
    }
    card.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', nzT('seeAll'), () => cambiaVista('fronte')));
    return card;
  }

  /** Le cose che aspettano qualcuno, calcolate dai dati: niente da
   *  configurare, sparisce da sola quando è fatta. */
  function cardDaFare() {
    const card = scheda(nzT('todoTitle'));
    const voci = [];
    const n = nuovi().length;
    if (n) {
      voci.push({ livello: 'alto', testo: t('todoAlerts', { n }), azione: [nzT('alertsSeen'), () => {
        const ev = dati.confini?.eventi || [];
        if (ev.length) segnaVisti(dati.paese.id, Math.max(...ev.map((e) => e.id)));
        ctx.ridisegna();
      }] });
    }
    const e = dati.elezioni;
    const tipo = (x) => (x === 'president' ? nzT('elPresident') : nzT('elCongress'));
    for (const x of e?.inCorso || []) voci.push({ livello: 'medio', testo: t('todoVoteNow', { tipo: tipo(x.tipo), quando: quando(x.fine) }) });
    const tre = Date.now() + 3 * 24 * 3600_000;
    for (const [k, quandoMs] of [['president', e?.prossime?.presidente], ['congress', e?.prossime?.congresso]]) {
      if (quandoMs && quandoMs < tre && !(e.inCorso || []).some((x) => x.tipo === k)) {
        voci.push({ livello: 'ok', testo: t('todoVoteSoon', { tipo: tipo(k), quando: quando(quandoMs) }) });
      }
    }
    if (dati.canaleConfini && !dati.canaleConfini.configurato && !ctx.lente()) {
      voci.push({ livello: 'medio', testo: nzT('todoChannel'), azione: [nzT('todoChannelGo'), () => cambiaVista('impostazioni')] });
    }
    const scollegate = (dati.confini?.proprie || []).filter((r) => r.collegataCapitale === false);
    if (scollegate.length) {
      voci.push({ livello: 'medio', testo: t('todoNotLinked', { n: scollegate.length, nomi: scollegate.slice(0, 3).map((r) => r.nome).join(', ') }) });
    }
    const p = dati.paese;
    const dis = p.disordini?.max ? Math.round((p.disordini.barra / p.disordini.max) * 100) : null;
    if (dis != null && dis >= 50) voci.push({ livello: dis >= 75 ? 'alto' : 'medio', testo: t('todoUnrest', { p: dis }) });

    if (!voci.length) { card.appendChild(el('p', 'wp-pv-note', nzT('todoNone'))); return card; }
    const lista = el('div', 'wp-pv-nz-brevi');
    for (const v of voci) {
      const r = el('div', `wp-pv-nz-breve wp-pv-nz-liv-${v.livello}`);
      r.appendChild(el('i', 'wp-pv-nz-pallino'));
      r.appendChild(el('span', 'wp-pv-nz-breve-testo', v.testo));
      if (v.azione) r.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', v.azione[0], v.azione[1]));
      lista.appendChild(r);
    }
    card.appendChild(lista);
    return card;
  }

  // ═══ FRONTE ════════════════════════════════════════════════════════
  function vistaFronte() {
    const g = griglia();
    const daVedere = nuovi();
    // Un allarme nuovo passa davanti a tutto: è l'unica cosa di questa
    // pagina che può non aspettare.
    if (daVedere.length) g.metti(cardAllarmi(true), 12);
    if (nemici?.nemici?.length) {
      for (const n of ordinaNemici(nemici.nemici, dati)) {
        g.metti(pannelloNemico(n), 12);
      }
    } else g.metti(cardMinacce(), 12);
    g.metti(cardForza(), 12);
    g.metti(cardBattaglieOra(true), 12);
    if (!daVedere.length) g.metti(cardAllarmi(false), 12);
    g.metti(cardRegioni(), 12);
    g.metti(cardGuerra(), 12);
    return g;
  }

  /**
   * Un nemico, tutto in un posto. Chiuso: la stessa riga di Adesso.
   * Aperto: pillole, danno, potenziale, giocatori (schedaNemico, com'era),
   * più le battaglie aperte contro di lui, le sue regioni al nostro
   * confine con basi e bunker, e i suoi ultimi cambi — prima stavano in
   * quattro schede diverse, e per sapere "cosa sta facendo la Francia"
   * bisognava cercarla in ognuna.
   */
  function pannelloNemico(n) {
    const aperto = apertiFronte.has(n.id);
    const card = el('div', `wp-pv-card wp-pv-nz-card wp-pv-nz-pannello-nemico${aperto ? ' aperto' : ''}`);
    card.dataset.nzAncora = `nemico-${n.id}`;
    const colore = coloreNazione(n.id);
    if (colore) card.style.borderLeftColor = colore;
    card.appendChild(tabellaMinacce([n], () => {
      if (apertiFronte.has(n.id)) apertiFronte.delete(n.id); else apertiFronte.add(n.id);
      ctx.ridisegna();
    }, { piega: aperto }));
    if (!aperto) return card;

    card.appendChild(schedaNemico(n));

    const contro = (dati.battaglie || []).filter((b) => b.avversario === n.id);
    const sb = el('div', 'wp-pv-nz-sezione');
    sb.appendChild(el('h3', 'wp-pv-h3', nzT('frontVs')));
    if (!contro.length) sb.appendChild(el('p', 'wp-pv-note', nzT('frontNoneVs')));
    else {
      const lista = el('div', 'wp-pv-nz-battaglie');
      for (const b of contro) lista.appendChild(rigaBattaglia(b));
      sb.appendChild(lista);
    }
    card.appendChild(sb);

    const conf = dati.confini;
    const sue = (conf?.confinanti || []).filter((c) => c.ownerId === n.id);
    if (sue.length) {
      const sr = el('div', 'wp-pv-nz-sezione');
      sr.appendChild(el('h3', 'wp-pv-h3', nzT('frontTheirBorder')));
      for (const r of sue) sr.appendChild(rigaRegione(r, conf.pendingOre, true));
      card.appendChild(sr);
    }
    const ev = (conf?.eventi || []).filter((e) => e.ownerId === n.id);
    if (ev.length) {
      const se = el('div', 'wp-pv-nz-sezione');
      se.appendChild(el('h3', 'wp-pv-h3', nzT('frontTheirEvents')));
      const visto = leggiVisti()[dati.paese.id] || 0;
      const lista = el('div', 'wp-pv-nz-eventi');
      for (const e of ev.slice(0, 8)) lista.appendChild(rigaEvento(e, e.id > visto));
      se.appendChild(lista);
      card.appendChild(se);
    }
    return card;
  }

  // ═══ NAZIONE ═══════════════════════════════════════════════════════
  function vistaNazione() {
    const g = griglia();
    g.metti(cardNumeri(), 12);
    g.metti(cardStorico(), 12);
    g.metti(cardClassifiche(), 6);
    if (dati.bonifici) {
      const c = scheda(nzT('transfersTitle'));
      c.appendChild(bloccoBonifici(dati.bonifici));
      g.metti(c, 6);
    }
    return g;
  }

  /**
   * I numeri della nazione in tre gruppi, ognuno una domanda: quanti
   * soldi, quanta gente, quanta forza. Le tessere sono quelle di prima
   * (freccia rispetto a ieri, posizione in classifica), con dentro la loro
   * curva dove l'archivio la ha: tesoro e attivi ora per ora, danno giorno
   * per giorno.
   */
  function cardNumeri() {
    const p = dati.paese;
    const vv = dati.variazioni || {};
    const card = scheda(nzT('numbersTitle'));
    const posizione = (r, v) => {
      if (!r?.rank) return null;
      let txt = `#${r.rank}`;
      const prima = v?.rank?.prima;
      if (prima != null && prima !== r.rank) txt += prima > r.rank ? ` ▲${prima - r.rank}` : ` ▼${r.rank - prima}`;
      return txt;
    };
    const serie = (arr) => (arr || []).map((x) => x.v);
    const giorni = (dati.orario?.giorni || []).slice(-14).filter((g) => !g.parziale && g.d != null).map((g) => g.d);

    const gruppi = el('div', 'wp-pv-nz-gruppi');
    const gruppo = (titolo, riempi) => {
      const box = el('div', 'wp-pv-nz-gruppo');
      box.appendChild(el('h3', 'wp-pv-h3', titolo));
      const tess = el('div', 'wp-pv-totali wp-pv-nz-tessere wp-pv-nz-tessere-col');
      riempi(tess);
      box.appendChild(tess);
      gruppi.appendChild(box);
    };

    gruppo(nzT('grpEconomy'), (b) => {
      tesseraVar(b, nzT('kTreasury'), num(p.tesoro), [posizione(p.tesoroRank, vv.tesoro), nzT('kTreasuryHint')].filter(Boolean).join(' · '),
        { v: vv.tesoro, serie: serie(dati.storico?.tesoro) });
      if (p.bonusProduzione?.valore != null) {
        tesseraVar(b, nzT('kProduction'), `${p.bonusProduzione.valore}%`, posizione(p.bonusProduzione, vv.bonusProd),
          { v: vv.bonusProd, formato: (x) => `${x} pp` });
      }
      // v0.27: la tassa sul lavoro in proprio non esiste più, arriva quella
      // sui manager. Lo dice il dato (`taxes.manager`), non la data.
      if (p.tasse) {
        const v27 = p.tasse.manager != null;
        tesseraVar(b, nzT('kTaxes'), `${p.tasse.income ?? '—'}% · ${p.tasse.market ?? '—'}% · ${(v27 ? p.tasse.manager : p.tasse.selfWork) ?? '—'}%`, nzT(v27 ? 'kTaxesHintV27' : 'kTaxesHint'),
          { v: vv.tassaReddito, formato: (x) => `${x} pp`, neutro: true });
      }
      // v0.27: rendita giornaliera del tesoro (il gioco la dà ORARIA, vedi
      // src/diplomacy/productionHeatmap.js) e tipo di governo. Non ci sono
      // finché warera-plus-api non è rideployato: le tessere non compaiono.
      if (p.rendita) {
        const g = (x) => Math.round((Number(x) || 0) * 24);
        tesseraVar(b, nzT('kRevenue'), num(g(p.rendita.total)), t('kRevenueHint', {
          d: num(g(p.rendita.development)),
          s: num(g(p.rendita.strategicResourcesBonus)),
          t: num(g(p.rendita.employeeIncomeTax) + g(p.rendita.managerIncomeTax)),
        }));
      }
      if (p.governo) {
        // I nomi dei tipi di governo stanno nel dizionario condiviso (li usa
        // anche il pannello nazione).
        tesseraVar(b, nzT('kGovType'), tShared('gov_' + p.governo),
          p.governoDal && p.governo !== 'provisional' ? quando(Date.parse(p.governoDal)) : '');
      }
    });
    gruppo(nzT('grpPeople'), (b) => {
      tesseraVar(b, nzT('kActivePop'), num(p.popolazioneAttiva?.valore),
        [posizione(p.popolazioneAttiva, vv.attivi), p.popolazione != null ? `${num(p.popolazione)} ${nzT('kPopulation')}` : null].filter(Boolean).join(' · '),
        { v: vv.attivi, serie: serie(dati.storico?.popolazione) });
      const c = dati.cittadini;
      if (c) {
        tesseraVar(b, nzT('citTotal'), num(c.censiti),
          c.nuovi7g != null ? `+${num(c.nuovi24h)} ${nzT('in24h')} · +${num(c.nuovi7g)} ${nzT('in7d')}` : null);
      }
      if (p.disordini?.max) {
        tesseraVar(b, nzT('kUnrest'), `${Math.round((p.disordini.barra / p.disordini.max) * 100)}%`, null,
          { v: vv.disordini, formato: (x) => `${Number(x).toFixed(1)} pp`, meglioSeSale: false });
      }
    });
    gruppo(nzT('grpMilitary'), (b) => {
      tesseraVar(b, nzT('kDamageToday'), compatto(dati.oggi?.danno), nzT('kDamageTodayHint'),
        { v: vv.dannoOggi, formato: compatto, esatto: num(dati.oggi?.danno), serie: giorni });
      tesseraVar(b, nzT('kDamageWeek'), compatto(p.dannoSettimana?.valore), posizione(p.dannoSettimana, vv.dannoSett),
        { v: vv.dannoSett, formato: compatto, esatto: num(p.dannoSettimana?.valore) });
      tesseraVar(b, nzT('kPerCitizen'), compatto(p.dannoPerCittadino?.valore), posizione(p.dannoPerCittadino, vv.perCitt),
        { v: vv.perCitt, formato: compatto });
      tesseraVar(b, nzT('kDevelopment'), p.sviluppo?.valore != null ? Number(p.sviluppo.valore).toFixed(1) : '—',
        posizione(p.sviluppo, vv.sviluppo), { v: vv.sviluppo, formato: (x) => Number(x).toFixed(1) });
    });
    card.appendChild(gruppi);
    return card;
  }

  // ═══ PERSONE ═══════════════════════════════════════════════════════
  function vistaPersone() {
    const g = griglia();
    g.metti(cardCittadini(), 6);
    g.metti(cardTop(), 6);
    g.metti(cardDannoLivelli(), 12);
    g.metti(cardUnita(), 6);
    g.metti(cardAziendeEstero(), 12);
    return g;
  }

  // ═══ POLITICA ══════════════════════════════════════════════════════
  function vistaPolitica() {
    const g = griglia();
    if (dati.governo) {
      const c = scheda(nzT('govTitle'));
      const b = bloccoGoverno(dati.governo);
      b.querySelector('h3')?.remove();
      c.appendChild(b);
      g.metti(c, 6);
    }
    g.metti(cardElezioni(), 6);
    const rel = scheda(nzT('relTitle'));
    rel.appendChild(bloccoRelazioni(dati.paese));
    g.metti(rel, 12);
    return g;
  }

  // ═══ IMPOSTAZIONI ══════════════════════════════════════════════════
  function vistaImpostazioni() {
    const g = griglia();
    if ((dati.canaleConfini || dati.canaleAlleanza) && !ctx.lente()) {
      const c = scheda(nzT('channelsTitle'), nzT('alertsBody'));
      if (dati.canaleConfini) c.appendChild(bloccoCanale('canaleConfini'));
      // Il canale di alleanza: solo a chi la guida in gioco (il server manda
      // `canaleAlleanza` null a tutti gli altri).
      if (dati.canaleAlleanza) c.appendChild(bloccoCanale('canaleAlleanza'));
      g.metti(c, 12);
    }
    if (dati.governa || dati.amministra) g.metti(cardAccessi(), 12);
    return g;
  }

  // ── 0. Senza accesso ──────────────────────────────────────────────
  function cardNegato() {
    const card = el('div', 'wp-pv-card');
    card.appendChild(el('h2', 'wp-pv-h2', nzT('natTitle')));
    card.appendChild(el('p', 'wp-pv-body', nzT('natDenied')));
    const persone = (negato.governo?.cariche || []).filter((c) => c.persona);
    if (persone.length) {
      card.appendChild(el('p', 'wp-pv-note', nzT('natDeniedAsk')));
      const lista = el('div', 'wp-pv-nz-chips');
      for (const c of persone) {
        lista.appendChild(personaEl(c.persona.avatar, c.persona.nome, etichettaCarica(c)));
      }
      card.appendChild(lista);
    }
    card.appendChild(el('p', 'wp-pv-note', nzT('natDeniedHow')));
    return card;
  }

  // ── 6. Chi vede questa pagina ─────────────────────────────────────
  function cardAccessi() {
    const card = el('div', 'wp-pv-card wp-pv-nz-card');
    card.appendChild(el('h2', 'wp-pv-h2', nzT('accTitle')));
    card.appendChild(el('p', 'wp-pv-body', nzT('accBody')));

    // Il governo non si aggiunge né si toglie: c'è per carica, e lo si
    // mostra accanto perché l'elenco risponda per intero a "chi la vede".
    const carica = el('div', 'wp-pv-nz-sezione');
    carica.appendChild(el('h3', 'wp-pv-h3', nzT('accByOffice')));
    const chips = el('div', 'wp-pv-nz-chips');
    for (const c of dati.governo?.cariche || []) {
      if (c.persona) chips.appendChild(personaEl(c.persona.avatar, c.persona.nome, etichettaCarica(c)));
    }
    carica.appendChild(chips);
    card.appendChild(carica);

    const sez = el('div', 'wp-pv-nz-sezione');
    sez.appendChild(el('h3', 'wp-pv-h3', nzT('accDelegates')));
    if (erroreAccessi) sez.appendChild(el('p', 'wp-pv-error', erroreAccessi));
    if (accessi == null) sez.appendChild(el('p', 'wp-pv-note', '…'));
    else if (!accessi.length) sez.appendChild(el('p', 'wp-pv-note', nzT('accNone')));
    else {
      const lista = el('div', 'wp-pv-nz-acc-lista');
      for (const a of accessi) {
        const r = el('div', 'wp-pv-nz-acc-riga');
        r.appendChild(personaEl(a.avatar, a.nome || a.warUserId));
        // "Non ancora entrato" risponde in anticipo a "gliel'ho dato e non
        // vede niente": l'accesso c'è, manca il suo login.
        r.appendChild(el('span', `wp-pv-nz-tag${a.entrato ? '' : ' wp-pv-nz-tag-avviso'}`,
          a.entrato ? nzT('accSignedIn') : nzT('accNotSignedIn')));
        r.appendChild(el('span', 'wp-pv-suggerimento',
          [a.aggiuntoDa ? `${nzT('accAddedBy')} ${a.aggiuntoDa}` : null, a.aggiuntoIl ? quando(a.aggiuntoIl) : null]
            .filter(Boolean).join(' · ')));
        if (!ctx.lente()) {
          const via = bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('remove'),
            () => azioneAccessi(() => togliAccesso(a.warUserId, { paese: paeseScelto })));
          via.disabled = occupato;
          r.appendChild(via);
        }
        lista.appendChild(r);
      }
      sez.appendChild(lista);
    }
    card.appendChild(sez);

    if (!ctx.lente()) card.appendChild(widgetRicerca());
    return card;
  }

  /** La ricerca dei cittadini da aggiungere. Aggiorna i suoi risultati sul
   *  posto, senza ridisegnare la vista: è il modo per non perdere il fuoco
   *  del campo a ogni tasto (vedi il filtro di board.js). */
  function widgetRicerca() {
    if (cercaWidget) return cercaWidget;
    const wrap = el('div', 'wp-pv-nz-acc-cerca');
    const input = el('input', 'wp-pv-input');
    input.type = 'search'; input.placeholder = nzT('accSearchPh'); input.autocomplete = 'off';
    input.maxLength = 40;
    const nota = el('p', 'wp-pv-note');
    const lista = el('div', 'wp-pv-nz-acc-lista');

    let tick = null;
    let ultimo = '';
    const esegui = async () => {
      const q = input.value.trim();
      ultimo = q;
      if (q.length < 2) { lista.textContent = ''; nota.textContent = ''; return; }
      let r;
      try { r = await cercaCittadini(q, { paese: paeseScelto }); }
      catch (err) {
        if (q !== ultimo) return;
        lista.textContent = ''; nota.textContent = messaggioErrore(err);
        return;
      }
      // Una risposta lenta non deve scrivere sopra quella di una ricerca
      // più recente.
      if (q !== ultimo) return;
      disegnaTrovati(r);
    };
    input.addEventListener('input', () => { clearTimeout(tick); tick = setTimeout(esegui, 350); });
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

    function disegnaTrovati(r) {
      lista.textContent = '';
      nota.textContent = (r.noti != null && r.censiti != null && r.noti < r.censiti) ? nzT('accPartial') : '';
      if (!r.trovati?.length) { lista.appendChild(el('p', 'wp-pv-note', nzT('accNoResults'))); return; }
      for (const c of r.trovati) {
        const riga = el('div', 'wp-pv-nz-acc-riga');
        riga.appendChild(personaEl(c.avatar, c.nome, c.livello != null ? `${nzT('lv')}${c.livello}` : null));
        if (c.perCarica) riga.appendChild(el('span', 'wp-pv-nz-tag', nzT('accByOfficeTag')));
        else if (c.delegato) riga.appendChild(el('span', 'wp-pv-nz-tag', nzT('accAlready')));
        else {
          const b = bottone('wp-pv-btn-primary wp-pv-btn-small', nzT('accGive'), async () => {
            b.disabled = true;
            const ok = await azioneAccessi(() => aggiungiAccesso(c.id, { paese: paeseScelto }));
            if (ok) { input.value = ''; lista.textContent = ''; nota.textContent = ''; } else b.disabled = false;
          });
          riga.appendChild(b);
        }
        lista.appendChild(riga);
      }
    }

    wrap.appendChild(input);
    wrap.appendChild(nota);
    wrap.appendChild(lista);
    cercaWidget = wrap;
    return wrap;
  }

  function bloccoRelazioni(p) {
    const box = el('div', 'wp-pv-nz-relazioni');
    const riga = (etichetta, ids, extra) => {
      const r = el('div', 'wp-pv-nz-rel-riga');
      r.appendChild(el('span', 'wp-pv-label', etichetta));
      const lista = el('div', 'wp-pv-nz-chips');
      if (!ids.length) lista.appendChild(el('span', 'wp-pv-note', nzT('relNone')));
      for (const id of ids) lista.appendChild(gettonePaese(id, extra?.(id)));
      r.appendChild(lista);
      box.appendChild(r);
    };
    riga(nzT('relWars'), p.guerre || []);
    riga(nzT('relSworn'), p.nemicoGiurato ? [p.nemicoGiurato] : []);
    riga(nzT('relAllies'), p.alleati || []);
    if (p.patti?.length) riga(nzT('relPacts'), p.patti);
    if (p.nap?.length) {
      const fino = new Map(p.nap.map((n) => [n.id, n.fino]));
      riga(nzT('relNaps'), p.nap.map((n) => n.id), (id) => `${nzT('until')} ${quando(fino.get(id))}`);
    }
    return box;
  }

  function bloccoGoverno(g) {
    const box = el('div', 'wp-pv-nz-governo');
    box.appendChild(el('h3', 'wp-pv-h3', nzT('govTitle')));
    const lista = el('div', 'wp-pv-nz-gov-lista');
    for (const c of g.cariche) {
      const { persona } = c;
      const r = el('div', 'wp-pv-nz-gov-riga');
      r.appendChild(el('span', 'wp-pv-label', etichettaCarica(c)));
      const chi = el('span', 'wp-pv-nz-gov-chi');
      if (persona?.avatar) {
        const a = el('img', 'wp-pv-nz-avatar'); a.src = persona.avatar; a.alt = ''; a.loading = 'lazy';
        a.addEventListener('error', () => { a.style.display = 'none'; });
        chi.appendChild(a);
      }
      chi.appendChild(el('strong', null, persona ? (persona.nome || '?') : nzT('vacant')));
      r.appendChild(chi);
      lista.appendChild(r);
    }
    const c = el('div', 'wp-pv-nz-gov-riga');
    c.appendChild(el('span', 'wp-pv-label', nzT('govCongress')));
    c.appendChild(el('strong', null, `${g.congresso} ${nzT('seats')}`));
    lista.appendChild(c);
    box.appendChild(lista);
    return box;
  }

  // ── 2. Allarmi dai confini ────────────────────────────────────────
  function cardAllarmi(inEvidenza) {
    const conf = dati.confini;
    const card = el('div', `wp-pv-card wp-pv-nz-allarmi${inEvidenza ? ' wp-pv-nz-allarmi-caldi' : ''}`);
    const testa = el('div', 'wp-pv-nz-card-testa');
    testa.appendChild(el('h2', 'wp-pv-h2', nzT('alertsTitle')));
    const daVedere = nuovi();
    if (daVedere.length) testa.appendChild(el('span', 'wp-pv-nz-nuovi', `${daVedere.length} · ${nzT('alertsNew')}`));
    card.appendChild(testa);
    card.appendChild(el('p', 'wp-pv-body', nzT('alertsBody')));

    if (!conf) { card.appendChild(el('p', 'wp-pv-note', pvT('errErrore_server'))); return card; }

    if (!conf.sorvegliata) card.appendChild(el('p', 'wp-pv-note', nzT('alertsNotWatched')));
    else {
      const meta = [];
      if (conf.ultimoGiro) meta.push(`${nzT('alertsLast')} ${ora(conf.ultimoGiro)}`);
      if (conf.sorvegliateDal) meta.push(`${nzT('alertsSince')} ${quando(conf.sorvegliateDal)}`);
      if (meta.length) card.appendChild(el('p', 'wp-pv-note', meta.join(' · ')));
    }

    const eventi = conf.eventi || [];
    const visto = leggiVisti()[dati.paese.id] || 0;
    if (conf.sorvegliata && !eventi.length) card.appendChild(el('p', 'wp-pv-note', nzT('alertsNone')));
    if (eventi.length) {
      const lista = el('div', 'wp-pv-nz-eventi');
      for (const e of eventi.slice(0, MAX_EVENTI)) lista.appendChild(rigaEvento(e, e.id > visto));
      card.appendChild(lista);
    }

    if (daVedere.length) {
      card.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', nzT('alertsSeen'), () => {
        segnaVisti(dati.paese.id, Math.max(...eventi.map((e) => e.id)));
        ctx.ridisegna();
      }));
    }

    // I canali Discord stanno in Impostazioni dal 2026-10-15.
    return card;
  }

  function rigaEvento(e, nuovo) {
    // Il peso: una base che si accende in casa di chi ci ha dichiarato
    // guerra non è la stessa notizia di un bunker spento da un alleato.
    const accende = EVENTI_ACCENSIONE.has(e.evento);
    const peso = accende && OSTILI.has(e.relazione) ? 'alta' : accende ? 'media' : 'bassa';
    const r = el('div', `wp-pv-nz-evento wp-pv-nz-peso-${peso}`);

    const testa = el('div', 'wp-pv-nz-evento-testa');
    if (nuovo && accende) testa.appendChild(el('span', 'wp-pv-nz-nuovo', nzT('alertsNew')));
    testa.appendChild(el('span', 'wp-pv-nz-evento-quando', quando(e.at)));
    testa.appendChild(el('strong', 'wp-pv-nz-evento-regione', e.regionNome || e.regionId));
    testa.appendChild(gettonePaese(e.ownerId));
    if (e.relazione) testa.appendChild(badgeRelazione(e.relazione));
    r.appendChild(testa);

    const lv = e.livelloA ? ` ${nzT('lv')}${e.livelloA}` : '';
    let testo = `${nzT(`tipo_${e.tipo}`)}${lv} ${nzT(`ev_${e.evento}`)}`;
    if (e.effettoIl) testo += ` — ${nzT('activeFrom')} ${ora(e.effettoIl)} (${relativo(e.effettoIl)})`;
    r.appendChild(el('div', 'wp-pv-nz-evento-cosa', testo));

    const sotto = [];
    if (e.confinaCon?.length) sotto.push(`${nzT('bordersWith')} ${e.confinaCon.join(', ')}`);
    sotto.push(nzT(e.tipo === 'base' ? 'baseEffect' : 'bunkerEffect'));
    r.appendChild(el('div', 'wp-pv-suggerimento', sotto.join(' · ')));
    return r;
  }

  // Due canali con la stessa forma: quello della nazione (governo) e quello
  // dell'alleanza (chi la guida). `chiave` è il campo di `dati`.
  function bloccoCanale(chiave) {
    const diAlleanza = chiave === 'canaleAlleanza';
    const canale = dati[chiave];
    const box = el('div', 'wp-pv-canale wp-pv-nz-canale');
    const testa = el('div', 'wp-pv-canale-testa');
    const titolo = diAlleanza && canale.alleanza ? `${nzT('allyChannelTitle')} — ${canale.alleanza}` : nzT(diAlleanza ? 'allyChannelTitle' : 'channelTitle');
    testa.appendChild(el('strong', null, titolo));
    testa.appendChild(el('span', `wp-pv-badge${canale.configurato ? ' wp-pv-badge-ok' : ''}`,
      canale.configurato ? pvT('channelSet') : pvT('channelNone')));
    box.appendChild(testa);
    box.appendChild(el('p', 'wp-pv-suggerimento', nzT(diAlleanza ? 'allyChannelBody' : 'channelBody')));

    const form = el('form', 'wp-pv-riga');
    const url = el('input', 'wp-pv-input');
    url.type = 'url'; url.placeholder = pvT('channelPh'); url.autocomplete = 'off';
    const salva = el('button', 'wp-pv-btn wp-pv-btn-primary wp-pv-btn-small', pvT('channelSave'));
    salva.type = 'submit'; salva.disabled = occupato;
    const invia = async (valore) => {
      if (occupato) return;
      occupato = true; esitoCanale = null; ctx.ridisegna();
      try {
        const imposta = diAlleanza ? impostaCanaleAlleanza : impostaCanaleConfini;
        const r = await imposta(valore, { paese: paeseScelto });
        dati[chiave] = { ...dati[chiave], configurato: Boolean(r.configurato) };
      } catch (err) {
        esitoCanale = { chiave, msg: err instanceof ApiError ? pvErr(err.codice) : pvT('errErrore_server') };
      } finally { occupato = false; ctx.ridisegna(); }
    };
    form.addEventListener('submit', (ev) => { ev.preventDefault(); invia(url.value.trim()); });
    form.appendChild(url); form.appendChild(salva);
    if (canale.configurato) {
      const via = bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('channelClear'), () => invia(''));
      via.disabled = occupato;
      form.appendChild(via);
    }
    box.appendChild(form);
    if (esitoCanale?.chiave === chiave) box.appendChild(el('p', 'wp-pv-error', esitoCanale.msg));
    return box;
  }

  // ── 3. Nemici ─────────────────────────────────────────────────────
  function cardNemici() {
    const card = el('div', 'wp-pv-card wp-pv-nz-card');
    card.appendChild(el('h2', 'wp-pv-h2', nzT('enemiesTitle')));
    card.appendChild(el('p', 'wp-pv-body', nzT('enemiesBody')));

    if (erroreNemici) { card.appendChild(el('p', 'wp-pv-note', erroreNemici)); return card; }
    if (!nemici) { card.appendChild(el('p', 'wp-pv-note', caricamentoNemici ? nzT('enemiesLoading') : '…')); return card; }
    if (!nemici.nemici?.length) { card.appendChild(el('p', 'wp-pv-note', nzT('enemiesNone'))); return card; }

    const lista = el('div', 'wp-pv-nz-nemici');
    for (const n of ordinaNemici(nemici.nemici, dati)) lista.appendChild(schedaNemico(n));
    card.appendChild(lista);
    card.appendChild(el('p', 'wp-pv-note', nzT('potNote')));
    return card;
  }

  function schedaNemico(n) {
    const box = el('div', 'wp-pv-nz-nemico');
    const colore = coloreNazione(n.id);
    if (colore) box.style.borderLeftColor = colore;

    const testa = el('div', 'wp-pv-nz-nemico-testa');
    testa.appendChild(gettonePaese(n.id));
    if (n.giurato) testa.appendChild(badgeRelazione('nemico_giurato'));
    if (n.inGuerra) testa.appendChild(badgeRelazione('guerra'));
    if (n.danno?.settimanaRank) testa.appendChild(el('span', 'wp-pv-note', `#${n.danno.settimanaRank} ${nzT('dmgWeek')}`));
    box.appendChild(testa);

    if (n.errore && !n.pillole) { box.appendChild(el('p', 'wp-pv-note', nzT('enemiesError'))); return box; }

    box.appendChild(bloccoPillole(n));

    // ── Danno fatto, colpo di tutti ──────────────────────────────────
    const griglia = el('div', 'wp-pv-nz-numeri');
    const cella = (etichetta, valore, sotto, titolo) => {
      const c = el('div', 'wp-pv-nz-cella');
      c.appendChild(el('span', 'wp-pv-label', etichetta));
      const s = el('strong', null, valore);
      if (titolo) s.title = titolo;
      c.appendChild(s);
      if (sotto) c.appendChild(el('span', 'wp-pv-suggerimento', sotto));
      griglia.appendChild(c);
    };
    const oss = n.osservato || {};
    cella(nzT('dmgWeek'), compatto(n.danno?.settimana), null, num(n.danno?.settimana));
    cella(nzT('dmg24h'), compatto(oss.ultime24h),
      oss.ultime24h != null && oss.oreMisurate24h < 24 ? `${oss.oreMisurate24h} ${nzT('hours')} / 24` : null, num(oss.ultime24h));
    if (oss.piccoOra) {
      cella(nzT('dmgPeak'), compatto(oss.piccoOra.allOra), `${quando(oss.piccoOra.t)} · ${nzT('dmgPeakHint')}`, num(oss.piccoOra.allOra));
    }
    if (oss.giornoMax) cella(nzT('dmgBestDay'), compatto(oss.giornoMax.d), giornoBreve(oss.giornoMax.giorno), num(oss.giornoMax.d));
    const salva = n.salva || {};
    cella(nzT('volleyNow'), compatto(salva.adesso), nzT('volleyNowHint'), num(salva.adesso));
    cella(nzT('volleyMax'), compatto(salva.massimo), nzT('volleyMaxHint'), num(salva.massimo));
    box.appendChild(griglia);
    // Un server di prima non manda `potenziale` (undefined): niente
    // sezione. `null` invece vuol dire "ore misurate troppo poche".
    if (n.potenziale !== undefined) box.appendChild(bloccoPotenziale(n));

    const piede = el('div', 'wp-pv-nz-nemico-piede');
    piede.appendChild(el('span', 'wp-pv-note', nzT('sourceNote')
      .replace('{n}', num(n.live)).replace('{ora}', oraLettura(n.letto))));
    const aperto = tabelleAperte.has(n.id);
    piede.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small',
      aperto ? nzT('hidePlayers') : `${nzT('allPlayers')} (${num(n.censiti)})`, () => {
        if (aperto) tabelleAperte.delete(n.id); else { tabelleAperte.add(n.id); trackEvent('private-nation-enemy-players'); }
        ctx.ridisegna();
      }));
    box.appendChild(piede);
    if (aperto) box.appendChild(tabellaGiocatori(n.id));
    return box;
  }

  /**
   * Il potenziale stimato dai pillati (server/plusApi/nemici.js,
   * modelloPillole): richiesta del 2026-10-06, «sapendo che con X pillati
   * hanno fatto Y danno, quanto possono fare?». Una frase col quanto rende
   * un pillato, il grafico a punti da cui viene quel numero — ogni punto è
   * un'ora vera, così chi legge vede da sé quanto la retta ci prende — e i
   * due scenari sulla finestra di una pillola. Per noi e per i nemici, con
   * lo stesso calcolo.
   */
  function bloccoPotenziale(n) {
    const pot = n.potenziale;
    const sez = el('div', 'wp-pv-nz-sezione wp-pv-nz-pot');
    sez.appendChild(el('h3', 'wp-pv-h3', nzT('estTitle')));
    if (!pot) { sez.appendChild(el('p', 'wp-pv-note', nzT('estNone'))); return sez; }
    const m = pot.modello;
    sez.appendChild(el('p', 'wp-pv-body', nzT('estLead')
      .replace('{k}', compatto(m.perPillatoOra)).replace('{fondo}', compatto(m.fondoOra))));
    sez.appendChild(graficoDispersione(pot));

    const tab = el('div', 'wp-pv-nz-pot-tab');
    const testa = el('div', 'wp-pv-nz-pot-riga wp-pv-nz-tab-testa');
    for (const [t, numerica] of [[nzT('estColScenario')], [nzT('estColPilled'), 1], [nzT('estColHour'), 1],
      [nzT('estColWindow').replace('{h}', pot.finestraOre), 1]]) {
      testa.appendChild(el('span', numerica ? 'wp-pv-nz-tab-num' : null, t));
    }
    tab.appendChild(testa);
    const riga = (chiave, s, nota) => {
      if (!s) return;
      const r = el('div', `wp-pv-nz-pot-riga wp-pv-nz-pot-${chiave}`);
      const nome = el('span', 'wp-pv-nz-pot-nome');
      nome.appendChild(el('strong', null, nzT(`estSc_${chiave}`)));
      if (nota) nome.appendChild(el('span', 'wp-pv-suggerimento', nota));
      r.appendChild(nome);
      r.appendChild(el('span', 'wp-pv-nz-tab-num', num(s.pillati)));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(s.ora)));
      const f = el('span', 'wp-pv-nz-tab-num wp-pv-nz-pot-fin');
      f.appendChild(el('strong', null, compatto(s.finestra)));
      if (s.finestraBassa != null) f.appendChild(el('span', 'wp-pv-suggerimento', `${compatto(s.finestraBassa)}–${compatto(s.finestraAlta)}`));
      r.appendChild(f);
      legaTip(r, () => ({
        titolo: nzT(`estSc_${chiave}`),
        righe: [
          [nzT('estColPilled'), num(s.pillati), '#f0b429'],
          [nzT('estColHour'), num(s.ora), 'var(--pv-accent)'],
          [nzT('estColWindow').replace('{h}', pot.finestraOre), num(s.finestra)],
          ...(s.finestraBassa != null ? [[nzT('estRange'), `${num(s.finestraBassa)} – ${num(s.finestraAlta)}`]] : []),
          ...(s.fatto != null ? [[nzT('estDid'), num(s.fatto)]] : []),
        ],
        nota: nota || null,
      }));
      tab.appendChild(r);
    };
    const sc = pot.scenari || {};
    riga('adesso', sc.adesso, nzT('estSc_adessoHint'));
    riga('picco', sc.picco, sc.picco ? `${quando(sc.picco.dal)} · ${nzT('estDid')} ${compatto(sc.picco.fatto)}` : null);
    sez.appendChild(tab);
    sez.appendChild(el('p', 'wp-pv-suggerimento', nzT('estFit')
      .replace('{ore}', num(m.ore)).replace('{r2}', m.r2 != null ? m.r2.toFixed(2) : '—')));
    sez.appendChild(el('p', 'wp-pv-note', nzT('estNote')));
    return sez;
  }

  /**
   * Un punto per ogni ora misurata: quanti erano pillati (x) e quanto
   * danno ha fatto la nazione (y), con la retta del modello sopra e il
   * segno di dove sono ADESSO. Al passaggio del mouse, per quel numero di
   * pillati: la stima, e quante ore vere ci sono state lì vicino con la
   * loro mediana — il "con X pillati hanno fatto Y" letto direttamente.
   */
  function graficoDispersione(pot) {
    const m = pot.modello;
    const punti = m.punti || [];
    const wrap = el('div', 'wp-pv-nz-grafico-wrap');
    if (!punti.length) return wrap;
    const W = 600; const H = 170; const SX = 4; const SU = 14; const GIU = 18;
    const adesso = pot.scenari?.adesso?.pillati ?? null;
    // Lo scenario "tutti" resta fuori dall'asse: centinaia di pillati mai
    // visti schiaccerebbero tutti i punti veri in un angolo.
    const xMax = Math.max(1, ...punti.map((p) => p[0]), adesso || 0) * 1.06;
    const stima = (x) => m.fondoOra + m.perPillatoOra * x;
    const yMax = Math.max(1, ...punti.map((p) => p[1]), stima(xMax)) * 1.05;
    const x = (v) => SX + (v / xMax) * (W - SX * 2);
    const y = (v) => SU + (1 - v / yMax) * (H - SU - GIU);
    const s = svgVuoto(W, H, nzT('estTitle'));

    nodoSvg(s, 'line', { x1: SX, x2: W - SX, y1: H - GIU, y2: H - GIU, class: 'wp-pv-nz-asse' });
    const passo = xMax > 120 ? 50 : xMax > 50 ? 20 : xMax > 20 ? 10 : 5;
    // Le tacche troppo vicine al bordo destro no: l'etichetta uscirebbe
    // tagliata a metà ("25" per 250).
    for (let v = passo; x(v) < W - 18; v += passo) {
      nodoSvg(s, 'line', { x1: x(v), x2: x(v), y1: SU, y2: H - GIU, class: 'wp-pv-nz-tacca' });
      nodoSvg(s, 'text', { x: x(v), y: H - 5, class: 'wp-pv-nz-testo', 'text-anchor': 'middle' }, String(v));
    }
    for (const [px, py] of punti) nodoSvg(s, 'circle', { cx: x(px).toFixed(1), cy: y(py).toFixed(1), r: 2.4, class: 'wp-pv-nz-disp-punto' });
    nodoSvg(s, 'line', { x1: x(0), y1: y(stima(0)), x2: x(xMax), y2: y(stima(xMax)), class: 'wp-pv-nz-disp-retta' });
    if (adesso != null) {
      nodoSvg(s, 'line', { x1: x(adesso), x2: x(adesso), y1: SU, y2: H - GIU, class: 'wp-pv-nz-disp-adesso' });
      nodoSvg(s, 'circle', { cx: x(adesso), cy: y(stima(adesso)), r: 4.5, class: 'wp-pv-nz-disp-adesso-punto' });
      nodoSvg(s, 'text', { x: x(adesso) + 4, y: SU + 9, class: 'wp-pv-nz-testo wp-pv-nz-testo-pill' }, nzT('estSc_adesso'));
    }
    nodoSvg(s, 'text', { x: SX, y: 10, class: 'wp-pv-nz-testo' }, `${compatto(yMax)} ${nzT('estChartY')}`);
    nodoSvg(s, 'text', { x: W - SX, y: H - GIU - 4, class: 'wp-pv-nz-testo', 'text-anchor': 'end' }, nzT('estChartX'));

    const guida = nodoSvg(s, 'line', { x1: 0, x2: 0, y1: SU, y2: H - GIU, class: 'wp-pv-nz-guida', visibility: 'hidden' });
    legaTip(s, (e) => {
      const ctm = s.getScreenCTM();
      if (!ctm) return null;
      const pt = s.createSVGPoint(); pt.x = e.clientX; pt.y = e.clientY;
      const loc = pt.matrixTransform(ctm.inverse());
      const nP = Math.max(0, Math.round(((loc.x - SX) / (W - SX * 2)) * xMax));
      guida.setAttribute('x1', x(nP)); guida.setAttribute('x2', x(nP)); guida.setAttribute('visibility', 'visible');
      const vicini = punti.filter((p) => Math.abs(p[0] - nP) <= 2).map((p) => p[1]).sort((a, b) => a - b);
      const righe = [[nzT('estTipFit'), `${num(stima(nP))} / h`, 'var(--pv-accent)']];
      if (vicini.length) {
        righe.push([nzT('estTipSeen'), num(vicini.length)]);
        righe.push([nzT('estTipMedian'), `${num(vicini[vicini.length >> 1])} / h`, '#f0b429']);
      }
      return { titolo: `${num(nP)} ${nzT('estChartX')}`, righe, nota: vicini.length ? null : nzT('estTipNone') };
    });
    s.addEventListener('pointerleave', () => guida.setAttribute('visibility', 'hidden'));
    wrap.appendChild(s);
    return wrap;
  }

  /**
   * Tutti i giocatori di un nemico, in una tabella che si cerca, si filtra
   * e si ordina. È un nodo che sopravvive ai ridisegni della vista e
   * ridisegna solo sé stesso: ricrearlo a ogni render toglierebbe il fuoco
   * al campo di ricerca a metà parola, e rileggerebbe centinaia di righe.
   * L'elenco arriva solo quando la si apre (la Germania ha 1.131 cittadini).
   */
  function tabellaGiocatori(nemicoId) {
    if (tabelle.has(nemicoId)) return tabelle.get(nemicoId);
    const PAGINA = 60;
    const st = { dati: null, errore: null, filtro: 'attivi', pill: 'tutte', ordine: 'colpo', q: '', mostra: PAGINA };
    const nodo = el('div', 'wp-pv-nz-tab');

    const barra = el('div', 'wp-pv-nz-tab-barra');
    const cerca = el('input', 'wp-pv-input');
    cerca.type = 'search'; cerca.placeholder = nzT('searchPlayer'); cerca.autocomplete = 'off'; cerca.maxLength = 40;
    const scelta = (opzioni, valore, imposta) => {
      const s = el('select', 'wp-pv-select wp-pv-select-piccola');
      for (const [v, t] of opzioni) {
        const o = el('option', null, t); o.value = v;
        if (v === valore) o.selected = true;
        s.appendChild(o);
      }
      s.addEventListener('change', () => { imposta(s.value); st.mostra = PAGINA; disegnaCorpo(); });
      return s;
    };
    barra.appendChild(cerca);
    barra.appendChild(scelta([['attivi', nzT('fltActive72')], ['tutti', nzT('fltAllPlayers')]], st.filtro, (v) => { st.filtro = v; }));
    barra.appendChild(scelta([['tutte', nzT('fltPillAny')], ['buff', nzT('pillOn')], ['malus', nzT('pillHangover')], ['pulito', nzT('pillClean')]],
      st.pill, (v) => { st.pill = v; }));
    barra.appendChild(scelta([['colpo', nzT('sortHit')], ['danno', nzT('sortWeek')], ['pillola', nzT('sortPill')]],
      st.ordine, (v) => { st.ordine = v; }));
    const corpo = el('div');
    nodo.appendChild(barra);
    nodo.appendChild(corpo);

    let tick = null;
    cerca.addEventListener('input', () => {
      clearTimeout(tick);
      tick = setTimeout(() => { st.q = cerca.value.trim().toLowerCase(); st.mostra = PAGINA; disegnaCorpo(); }, 150);
    });
    cerca.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

    const PESO = { buff: 0, malus: 1, pulito: 2, ignoto: 3 };
    const ORDINI = {
      colpo: (a, b) => (b.perColpo ?? -1) - (a.perColpo ?? -1),
      danno: (a, b) => (b.settimana ?? -1) - (a.settimana ?? -1),
      // Prima chi è sotto pillola, dalla scadenza più vicina: è chi cambia
      // forza per primo. Poi i malus, dal primo che torna normale.
      pillola: (a, b) => ((PESO[a.pillola] ?? 9) - (PESO[b.pillola] ?? 9)) || ((a.fine ?? Infinity) - (b.fine ?? Infinity)),
    };

    function disegnaCorpo() {
      corpo.textContent = '';
      if (st.errore) { corpo.appendChild(el('p', 'wp-pv-error', st.errore)); return; }
      if (!st.dati) { corpo.appendChild(el('p', 'wp-pv-note', '…')); return; }
      let righe = st.dati.giocatori || [];
      if (st.filtro === 'attivi') righe = righe.filter((g) => g.attivo);
      if (st.pill !== 'tutte') righe = righe.filter((g) => g.pillola === st.pill);
      if (st.q) righe = righe.filter((g) => String(g.nome || '').toLowerCase().includes(st.q));
      righe = [...righe].sort(ORDINI[st.ordine] || ORDINI.colpo);

      const lista = el('div', 'wp-pv-nz-tab-lista');
      const testa = el('div', 'wp-pv-nz-tab-riga wp-pv-nz-tab-testa');
      for (const [t, numerica] of [[nzT('colPlayer')], [nzT('colPill')], [nzT('colHit'), 1],
        [nzT('colHitMax'), 1], [nzT('colWeek'), 1], [nzT('colSeen'), 1]]) {
        testa.appendChild(el('span', numerica ? 'wp-pv-nz-tab-num' : null, t));
      }
      lista.appendChild(testa);
      for (const g of righe.slice(0, st.mostra)) lista.appendChild(rigaGiocatore(g));
      corpo.appendChild(lista);

      const piede = el('div', 'wp-pv-nz-tab-piede');
      piede.appendChild(el('span', 'wp-pv-note', nzT('shownOf')
        .replace('{n}', num(Math.min(st.mostra, righe.length))).replace('{tot}', num(righe.length))));
      if (righe.length > st.mostra) {
        piede.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', nzT('showMore'), () => { st.mostra += PAGINA * 2; disegnaCorpo(); }));
      }
      corpo.appendChild(piede);
    }

    leggiGiocatoriNemico(nemicoId, { asAccount: ctx.lente(), paese: paeseScelto })
      .then((d) => { st.dati = d; disegnaCorpo(); })
      .catch((err) => { st.errore = messaggioErrore(err); disegnaCorpo(); });
    disegnaCorpo();
    tabelle.set(nemicoId, nodo);
    return nodo;
  }

  function rigaGiocatore(g) {
    const r = el('div', 'wp-pv-nz-tab-riga');
    const chi = personaEl(g.avatar, g.nome, g.livello != null ? `${nzT('lv')}${g.livello}` : null);
    // Tutti si leggono dal vivo; chi non ha risposto viene dal censimento,
    // che può avere ore, e si segna: la sua pillola potrebbe essere cambiata.
    if (g.fonte === 'censimento') chi.appendChild(el('span', 'wp-pv-nz-tag wp-pv-nz-tag-avviso', nzT('censusTag')));
    r.appendChild(chi);

    const pill = el('span', 'wp-pv-nz-tab-pill');
    const etichette = { buff: nzT('pillOn'), malus: nzT('pillHangover'), pulito: nzT('pillClean'), ignoto: nzT('pillUnknown') };
    pill.appendChild(el('span', `wp-pv-nz-pill-tag wp-pv-nz-pill-tag-${g.pillola}`, etichette[g.pillola] || g.pillola));
    if (g.fine) {
      const f = el('span', 'wp-pv-suggerimento', `→ ${ora(g.fine)}`);
      f.title = relativo(g.fine);
      pill.appendChild(f);
    }
    r.appendChild(pill);
    r.appendChild(el('span', 'wp-pv-nz-tab-num', g.perColpo == null ? '—' : num(g.perColpo)));
    r.appendChild(el('span', 'wp-pv-nz-tab-num', g.perColpoMax == null ? '—' : num(g.perColpoMax)));
    r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(g.settimana)));
    r.appendChild(el('span', 'wp-pv-nz-tab-num wp-pv-suggerimento', g.visto ? relativo(g.visto) : '—'));
    return r;
  }

  // ── Schede aggiunte l'11/09: più numeri sulla nazione ─────────────
  // Tutte da dati che il server ha già (vedi le forma* in nazione.js):
  // nessuna di queste costa una chiamata al gioco. Ognuna, se il suo pezzo
  // manca, scrive "non disponibile" al posto suo senza portarsi dietro le
  // altre.

  const nonDisponibile = (card) => { card.appendChild(el('p', 'wp-pv-note', pvT('errErrore_server'))); return card; };

  function scheda(titolo, corpo) {
    const card = el('div', 'wp-pv-card wp-pv-nz-card');
    card.appendChild(el('h2', 'wp-pv-h2', titolo));
    if (corpo) card.appendChild(el('p', 'wp-pv-body', corpo));
    return card;
  }

  function tessere(voci, cls = '') {
    const box = el('div', `wp-pv-totali wp-pv-nz-tessere ${cls}`);
    for (const [etichetta, valore, sotto, titolo] of voci) {
      const v = el('div', 'wp-pv-totale-voce');
      v.appendChild(el('span', 'wp-pv-label', etichetta));
      const s = el('strong', 'wp-pv-totale-val', valore);
      if (titolo) s.title = titolo;
      v.appendChild(s);
      if (sotto) v.appendChild(el('span', 'wp-pv-suggerimento', sotto));
      box.appendChild(v);
    }
    return box;
  }

  /** Tesoro, giocatori attivi e danno al giorno, due settimane. */
  function cardStorico() {
    const card = scheda(nzT('histTitle'));
    const st = dati.storico;
    const p = dati.paese;
    const tre = el('div', 'wp-pv-nz-tre');

    const pannello = (titolo, valore, variazioni, grafico) => {
      const b = el('div', 'wp-pv-nz-pannello');
      const t = el('div', 'wp-pv-nz-pannello-testa');
      t.appendChild(el('span', 'wp-pv-label', titolo));
      t.appendChild(el('strong', 'wp-pv-nz-pannello-val', valore));
      for (const [etich, v] of variazioni || []) {
        if (v == null) continue;
        t.appendChild(el('span', `wp-pv-nz-var${v > 0 ? ' wp-pv-nz-var-su' : v < 0 ? ' wp-pv-nz-var-giu' : ''}`,
          `${v > 0 ? '+' : ''}${num(v)} ${etich}`));
      }
      b.appendChild(t);
      b.appendChild(grafico);
      return b;
    };

    tre.appendChild(pannello(nzT('kTreasury'), num(p.tesoro),
      [[nzT('in24h'), st?.tesoro24h], [nzT('in7d'), st?.tesoro7g]],
      graficoLinea(st?.tesoro, { etichetta: nzT('kTreasury'), formato: num })));
    tre.appendChild(pannello(nzT('kActivePop'), num(p.popolazioneAttiva?.valore),
      [[nzT('in7d'), st?.popolazione7g]],
      graficoLinea(st?.popolazione, { etichetta: nzT('kActivePop'), formato: num, gradino: true })));

    const giorni = (dati.orario?.giorni || []).slice(-14);
    const pieni = giorni.filter((g) => !g.parziale && g.d != null);
    const media = pieni.length ? pieni.reduce((t, g) => t + g.d, 0) / pieni.length : null;
    tre.appendChild(pannello(nzT('histDailyDamage'), media != null ? `${compatto(media)} ${nzT('perDay')}` : '—', null,
      graficoBarre(giorni.map((g) => ({
        etichetta: giornoBreve(g.giorno),
        valori: [g.d || 0],
        parziale: g.parziale,
        suggerimento: {
          titolo: `${nzT('histDailyDamage')} · ${giornoBreve(g.giorno)}`,
          righe: [
            [nzT('tipDamage'), g.d == null ? nzT('tipNotMeasured') : num(g.d), 'var(--pv-accent)'],
            [nzT('tipMeasured'), `${g.ore}/24 ${nzT('hours')}`],
          ],
          nota: g.parziale ? nzT('tipPartialDay') : null,
        },
      })), { etichetta: nzT('histDailyDamage') })));

    card.appendChild(tre);
    card.appendChild(el('p', 'wp-pv-suggerimento', nzT('histHint')));
    return card;
  }

  /** Chi c'è, chi gioca, come: dal censimento. */
  function cardCittadini() {
    const c = dati.cittadini;
    const card = scheda(nzT('citTitle'));
    if (!c) return nonDisponibile(card);
    card.appendChild(tessere([
      [nzT('citTotal'), num(c.censiti), c.nuovi7g != null ? `+${num(c.nuovi24h)} ${nzT('in24h')} · +${num(c.nuovi7g)} ${nzT('in7d')}` : null],
      [nzT('citActive'), num(c.attivi24h), `${nzT('in24h')} · ${num(c.attivi72h)} ${nzT('in72h')} · ${num(c.attivi7g)} ${nzT('in7d')}`],
      [nzT('citWealth'), compatto(c.ricchezzaTotale), `${nzT('citWealthAvg')} ${compatto(c.ricchezzaMedia)}`, num(c.ricchezzaTotale)],
    ], 'wp-pv-nz-tessere-strette'));

    const stile = el('div', 'wp-pv-nz-sezione');
    stile.appendChild(el('h3', 'wp-pv-h3', nzT('citStyle')));
    // `stile20` (dal livello 20 in su) da plusApi del 2026-12-24; senza, com'era.
    const s20 = c.stile20, st = s20 || c.stile;
    stile.appendChild(barraFette([
      { n: st.war, etichetta: nzT('ps_war'), cls: 'wp-pv-nz-f-guerra' },
      { n: st.mixed, etichetta: nzT('ps_mixed'), cls: 'wp-pv-nz-f-misto' },
      { n: st.eco, etichetta: nzT('ps_eco'), cls: 'wp-pv-nz-f-eco' },
      ...(s20 ? [] : [{ n: st.undecided, etichetta: nzT('ps_undecided'), cls: 'wp-pv-nz-f-nessuno' }]),
    ]));
    if (s20) stile.appendChild(el('p', 'wp-pv-note', `${levelingLabel()}: ${num(s20.leveling)}. ${levelingNote()}`));
    card.appendChild(stile);

    const liv = el('div', 'wp-pv-nz-sezione');
    liv.appendChild(el('h3', 'wp-pv-h3', nzT('citLevels')));
    const max = Math.max(1, ...c.livelli.map((l) => l.n));
    const isto = el('div', 'wp-pv-nz-isto');
    for (const l of c.livelli) {
      const col = el('div', 'wp-pv-nz-isto-col');
      legaTip(col, () => ({
        titolo: `${nzT('citLevels')} ${l.da}${l.a ? `–${l.a}` : '+'}`,
        // Sui LETTI, non sui censiti: le fasce contano solo chi il
        // cache-server ha già risolto, e con i censiti al denominatore le
        // percentuali non arrivavano a 100.
        righe: [[nzT('tipPlayers'), `${num(l.n)} · ${Math.round((l.n / (c.letti || c.censiti || 1)) * 100)}%`]],
      }));
      col.appendChild(el('span', 'wp-pv-nz-isto-n', num(l.n)));
      const b = el('span', 'wp-pv-nz-isto-barra');
      b.style.height = `${Math.round((l.n / max) * 100)}%`;
      col.appendChild(b);
      col.appendChild(el('span', 'wp-pv-nz-isto-et', l.a ? `${l.da}–${l.a}` : `${l.da}+`));
      isto.appendChild(col);
    }
    liv.appendChild(isto);
    card.appendChild(liv);
    if (c.aggiornatoIl) card.appendChild(el('p', 'wp-pv-suggerimento', `${nzT('citCensus')} ${quando(c.aggiornatoIl)}`));
    return card;
  }

  /**
   * Il danno della settimana diviso per fascia di livello (richiesta
   * dell'8/10). Dallo stesso censimento di cardCittadini, calcolato dal
   * server (formaDannoLivelli in server/plusApi/nazione.js): qui solo la
   * tabella. Media e mediana affiancate apposta — la loro distanza dice
   * se una fascia combatte tutta o se la tirano su in pochi.
   */
  function cardDannoLivelli() {
    const L = dati.cittadini?.dannoLivelli;
    const card = scheda(nzT('lvdTitle'), nzT('lvdBody'));
    if (!L || !L.fasce?.length) return nonDisponibile(card);
    const pct = (x) => `${Math.round((x || 0) * 100)}%`;
    const maxQuota = Math.max(0.01, ...L.fasce.map((f) => f.quota));

    const lista = el('div', 'wp-pv-nz-lvd');
    const testa = el('div', 'wp-pv-nz-lvd-riga wp-pv-nz-tab-testa');
    for (const [t, cls] of [[nzT('lvdBand')], [nzT('lvdPlayers'), 1], [nzT('lvdHitters'), 1], [nzT('lvdWeek'), 1],
      [nzT('lvdShare')], [nzT('lvdAvg'), 1], [nzT('lvdMedian'), 1], [nzT('lvdAllTime'), 1], [nzT('lvdWar'), 1]]) {
      testa.appendChild(el('span', cls ? 'wp-pv-nz-tab-num' : null, t));
    }
    lista.appendChild(testa);
    for (const f of L.fasce) {
      const r = el('div', 'wp-pv-nz-lvd-riga');
      r.appendChild(el('strong', null, f.a ? `${f.da}–${f.a}` : `${f.da}+`));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', `${num(f.n)} · ${pct(f.n / (L.giocatori || 1))}`));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', pct(f.n ? f.colpiscono / f.n : 0)));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(f.settimana)));
      // Percentuale a larghezza fissa, poi la barra: col numero dopo la
      // barra la colonna dei numeri ballava con la lunghezza della barra.
      const q = el('span', 'wp-pv-nz-lvd-quota');
      q.appendChild(el('span', 'wp-pv-nz-tab-num', pct(f.quota)));
      const pista = el('span', 'wp-pv-nz-lvd-pista');
      const b = el('span', 'wp-pv-nz-lvd-barra');
      b.style.width = `${Math.round((f.quota / maxQuota) * 100)}%`;
      pista.appendChild(b);
      q.appendChild(pista);
      r.appendChild(q);
      r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(f.media)));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(f.mediana)));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', pct(f.quotaStorico)));
      r.appendChild(el('span', 'wp-pv-nz-tab-num', pct(f.n ? f.guerra / f.n : 0)));
      lista.appendChild(r);
    }
    card.appendChild(lista);

    if (L.stili?.length) {
      const sez = el('div', 'wp-pv-nz-sezione');
      sez.appendChild(el('h3', 'wp-pv-h3', nzT('lvdStyleTitle')));
      const t2 = el('div', 'wp-pv-nz-lvd wp-pv-nz-lvd-stili');
      const h2 = el('div', 'wp-pv-nz-lvd-riga wp-pv-nz-tab-testa');
      for (const [t, cls] of [[''], [nzT('lvdPlayers'), 1], [nzT('lvdWeek'), 1], [nzT('lvdShare'), 1], [nzT('lvdAvg'), 1], [nzT('lvdMedian'), 1]]) {
        h2.appendChild(el('span', cls ? 'wp-pv-nz-tab-num' : null, t));
      }
      t2.appendChild(h2);
      const fetta = { war: 'wp-pv-nz-f-guerra', mixed: 'wp-pv-nz-f-misto', eco: 'wp-pv-nz-f-eco', undecided: 'wp-pv-nz-f-nessuno' };
      for (const s of L.stili) {
        const r = el('div', 'wp-pv-nz-lvd-riga');
        const chi = el('span', 'wp-pv-nz-lvd-stile');
        chi.appendChild(el('i', fetta[s.stile] || ''));
        chi.appendChild(el('span', null, nzT(`ps_${s.stile}`)));
        r.appendChild(chi);
        r.appendChild(el('span', 'wp-pv-nz-tab-num', num(s.n)));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(s.settimana)));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', pct(s.quota)));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(s.media)));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(s.mediana)));
        t2.appendChild(r);
      }
      sez.appendChild(t2);
      card.appendChild(sez);
    }

    const note = [];
    if (L.metaDanno) note.push(nzT('lvdHalf').replace('{n}', num(L.metaDanno)));
    note.push(nzT('lvdMedianHint'));
    if (L.copertura != null) note.push(nzT('lvdCoverage').replace('{p}', String(Math.round(L.copertura * 100))));
    if (dati.cittadini.aggiornatoIl) note.push(`${nzT('citCensus')} ${quando(dati.cittadini.aggiornatoIl)}`);
    card.appendChild(el('p', 'wp-pv-suggerimento', note.join(' ')));
    return card;
  }

  /**
   * La nostra forza accanto a quella di ogni nemico: pillole e un colpo a
   * testa, letti nello stesso modo e nello stesso momento. È la domanda
   * che la pagina dei nemici non poteva fare da sola: "tanti" rispetto a
   * che cosa.
   */
  function cardForza() {
    const card = scheda(nzT('forceTitle'), nzT('forceBody'));
    if (erroreNemici) { card.appendChild(el('p', 'wp-pv-note', erroreNemici)); return card; }
    if (!nemici) { card.appendChild(el('p', 'wp-pv-note', caricamentoNemici ? nzT('enemiesLoading') : '…')); return card; }
    const noi = nemici.noi;
    if (!noi) { card.appendChild(el('p', 'wp-pv-note', nzT('enemiesError'))); return card; }

    card.appendChild(bloccoPillole(noi));

    const righe = [{ ...noi, noi: true }, ...(nemici.nemici || []).filter((n) => n.salva)];
    const max = Math.max(1, ...righe.map((r) => r.salva?.massimo || 0));
    const confronto = el('div', 'wp-pv-nz-confronto');
    const testa = el('div', 'wp-pv-nz-confronto-riga wp-pv-nz-confronto-testa');
    for (const t of ['', nzT('volleyNow'), nzT('pillOn'), nzT('pillHangover'), nzT('citActive')]) testa.appendChild(el('span', null, t));
    confronto.appendChild(testa);
    for (const r of righe) {
      const riga = el('div', `wp-pv-nz-confronto-riga${r.noi ? ' wp-pv-nz-noi' : ''}`);
      const chi = gettonePaese(r.id);
      if (r.noi) chi.appendChild(el('span', 'wp-pv-nz-tag', nzT('forceUs')));
      riga.appendChild(chi);
      // Due barre sovrapposte: piena = adesso, chiara = con la pillola.
      const barra = el('div', 'wp-pv-nz-confronto-barra');
      legaTip(riga, () => ({
        titolo: nomeNazione(r.id) || '?',
        righe: [
          [nzT('volleyNow'), num(r.salva?.adesso), 'var(--pv-accent)'],
          [nzT('volleyMax'), num(r.salva?.massimo)],
          [nzT('pillOn'), num(r.pillole?.buff), '#f0b429'],
          [nzT('pillHangover'), num(r.pillole?.malus), 'var(--pv-danger)'],
          [nzT('citActive'), num(r.attivi72h)],
        ],
        nota: nzT('volleyNowHint'),
      }));
      const pieno = el('span', 'wp-pv-nz-confronto-max');
      pieno.style.width = `${((r.salva?.massimo || 0) / max) * 100}%`;
      const ora2 = el('span', 'wp-pv-nz-confronto-ora');
      ora2.style.width = `${((r.salva?.adesso || 0) / max) * 100}%`;
      const col = r.noi ? null : coloreNazione(r.id);
      if (col) ora2.style.background = col;
      barra.appendChild(pieno); barra.appendChild(ora2);
      const cella = el('div', 'wp-pv-nz-confronto-cella');
      cella.appendChild(barra);
      cella.appendChild(el('span', 'wp-pv-nz-tab-num', `${compatto(r.salva?.adesso)} → ${compatto(r.salva?.massimo)}`));
      riga.appendChild(cella);
      riga.appendChild(el('span', 'wp-pv-nz-tab-num wp-pv-nz-pv-buff', num(r.pillole?.buff)));
      riga.appendChild(el('span', 'wp-pv-nz-tab-num wp-pv-nz-pv-malus', num(r.pillole?.malus)));
      riga.appendChild(el('span', 'wp-pv-nz-tab-num', num(r.attivi72h)));
      confronto.appendChild(riga);
    }
    card.appendChild(confronto);
    card.appendChild(el('p', 'wp-pv-suggerimento', `${nzT('volleyNowHint')} · ${nzT('volleyMax')}: ${nzT('volleyMaxHint')}`));
    // Lo stesso calcolo dei nemici, su di noi: il loro "12 M l'ora" si
    // legge solo accanto al nostro.
    if (noi.potenziale !== undefined) card.appendChild(bloccoPotenziale(noi));

    const piede = el('div', 'wp-pv-nz-nemico-piede');
    piede.appendChild(el('span', 'wp-pv-note', nzT('sourceNote').replace('{n}', num(noi.live)).replace('{ora}', oraLettura(noi.letto))));
    const aperto = tabelleAperte.has(noi.id);
    piede.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small',
      aperto ? nzT('hidePlayers') : `${nzT('ourPlayers')} (${num(noi.censiti)})`, () => {
        if (aperto) tabelleAperte.delete(noi.id); else tabelleAperte.add(noi.id);
        ctx.ridisegna();
      }));
    card.appendChild(piede);
    if (aperto) card.appendChild(tabellaGiocatori(noi.id));
    return card;
  }

  /** I nostri che fanno più danno, e i più ricchi. */
  function cardTop() {
    const c = dati.cittadini;
    const card = scheda(nzT('topTitle'));
    if (!c) return nonDisponibile(card);
    const elenco = (titolo, righe, valore) => {
      const sez = el('div', 'wp-pv-nz-sezione');
      sez.appendChild(el('h3', 'wp-pv-h3', titolo));
      const lista = el('div', 'wp-pv-nz-classifica');
      righe.forEach((g, i) => {
        const r = el('div', 'wp-pv-nz-classifica-riga');
        r.appendChild(el('span', 'wp-pv-nz-pos', String(i + 1)));
        r.appendChild(personaEl(g.avatar, g.nome, g.livello != null ? `${nzT('lv')}${g.livello}` : null));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', valore(g)));
        lista.appendChild(r);
      });
      sez.appendChild(lista);
      return sez;
    };
    card.appendChild(elenco(nzT('topDamage'), c.topDanno, (g) => compatto(g.settimana)));
    card.appendChild(elenco(nzT('topWealth'), c.topRicchezza, (g) => compatto(g.ricchezza)));
    return card;
  }

  /** Le unità militari: registrate da noi e nostre di fatto. */
  function cardUnita() {
    const u = dati.unita;
    const card = scheda(nzT('muTitle'));
    if (!u) return nonDisponibile(card);
    card.appendChild(tessere([
      [nzT('muUnits'), num(u.n), `${num(u.registrate)} ${nzT('muRegistered')} · ${num(u.deFatto)} ${nzT('muDeFacto')}`],
      [nzT('muMembers'), num(u.membri), `${compatto(u.dannoSettimana)} ${nzT('dmgWeek')}`],
    ], 'wp-pv-nz-tessere-strette'));
    const lista = el('div', 'wp-pv-nz-classifica');
    u.top.forEach((m, i) => {
      const r = el('div', 'wp-pv-nz-classifica-riga');
      r.appendChild(el('span', 'wp-pv-nz-pos', String(i + 1)));
      const chi = personaEl(m.avatar, m.nome, `${num(m.membri)} ${nzT('muMembers')}`);
      // "Di fatto": registrata altrove ma coi membri in maggioranza nostri.
      if (!m.registrata) chi.appendChild(el('span', 'wp-pv-nz-tag', nzT('deFactoTag')));
      r.appendChild(chi);
      r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(m.dannoSettimana)));
      lista.appendChild(r);
    });
    card.appendChild(lista);
    return card;
  }

  /**
   * AZIENDE ALL'ESTERO (2026-10-26) — i nostri cittadini con aziende in
   * regioni di altre nazioni: lì vanno le tasse sui salari, e lì si
   * produce. Una riga per giocatore, le sue aziende come gettoni con la
   * bandiera di chi ospita (rossa se ci siamo in guerra). Il dato è la
   * fotografia notturna del censimento aziende, quindi la scheda dice di
   * quando è e su quanti cittadini attivi; la nazione ospite è di adesso
   * (vedi quadroAziendeEstero in server/plusApi/nazione.js).
   * Nodo persistente: la ricerca non perde il fuoco a ogni ridisegno.
   */
  function cardAziendeEstero() {
    if (nodoEstero) return nodoEstero;
    const PAGINA = 40;
    const st = { dati: null, errore: null, q: '', ospite: '', mostra: PAGINA };
    const card = scheda(nzT('abrTitle'), nzT('abrBody'));
    const corpo = el('div', 'wp-pv-nz-estero');
    card.appendChild(corpo);
    const guerre = new Set(dati.paese.guerre || []);

    const cerca = el('input', 'wp-pv-input');
    cerca.type = 'search'; cerca.placeholder = nzT('searchPlayer'); cerca.autocomplete = 'off'; cerca.maxLength = 40;
    let tick = null;
    cerca.addEventListener('input', () => {
      clearTimeout(tick);
      tick = setTimeout(() => { st.q = cerca.value.trim().toLowerCase(); st.mostra = PAGINA; disegnaCorpo(); }, 150);
    });
    cerca.addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });
    const sceltaOspite = el('select', 'wp-pv-select wp-pv-select-piccola');
    sceltaOspite.setAttribute('aria-label', nzT('abrHost'));
    sceltaOspite.addEventListener('change', () => { st.ospite = sceltaOspite.value; st.mostra = PAGINA; disegnaCorpo(); });
    const barra = el('div', 'wp-pv-nz-tab-barra');
    barra.appendChild(cerca);
    barra.appendChild(sceltaOspite);
    const lista = el('div');

    function gettoneAzienda(a) {
      const g = el('span', `wp-pv-nz-az${guerre.has(a.ospite) ? ' wp-pv-nz-az-guerra' : ''}${a.disabilitata ? ' wp-pv-nz-az-spenta' : ''}`);
      const f = a.ospite ? bandiera(a.ospite) : null; if (f) g.appendChild(f);
      g.appendChild(el('span', null, a.nomeRegione || nomeRegione(a.regione) || '?'));
      g.appendChild(el('span', 'wp-pv-nz-az-item', a.item));
      g.title = [nomeNazione(a.ospite) || '?', a.item, `${nzT('abrValue')}: ${num(a.valore)}`,
        a.dipendenti ? t('abrEmployees', { n: num(a.dipendenti) }) : null,
        a.ptsOra != null ? t('abrHourly', { p: a.ptsOra.toFixed(2), w: a.salariOra.toFixed(3) }) : null,
        a.disabilitata ? nzT('abrDisabled') : null, guerre.has(a.ospite) ? nzT('abrAtWar') : null].filter(Boolean).join(' · ');
      return g;
    }

    function disegnaCorpo() {
      corpo.textContent = '';
      if (st.errore) { corpo.appendChild(el('p', 'wp-pv-error', st.errore)); return; }
      if (!st.dati) { corpo.appendChild(el('p', 'wp-pv-note', '…')); return; }
      if (!st.dati.disponibile) {
        corpo.appendChild(el('p', 'wp-pv-note', st.dati.motivo === 'attesa' ? nzT('abrWaiting') : nzT('abrNoServer')));
        return;
      }
      const tutti = st.dati.giocatori || [];
      const aziende = tutti.flatMap((g) => g.aziende);
      const ospiti = new Map();
      for (const a of aziende) if (a.ospite) ospiti.set(a.ospite, (ospiti.get(a.ospite) || 0) + 1);
      corpo.appendChild(tessere([
        [nzT('abrPlayers'), num(tutti.length), st.dati.guardati ? t('abrOfActive', { n: num(st.dati.guardati) }) : null],
        [nzT('abrCompanies'), num(aziende.length), t('abrAtWarN', { n: num(aziende.filter((a) => guerre.has(a.ospite)).length) })],
        [nzT('abrHosts'), num(ospiti.size)],
        [nzT('abrValue'), compatto(aziende.reduce((s, a) => s + a.valore, 0))],
      ], 'wp-pv-nz-tessere-strette'));
      // Dal 2026-10-28: quanto lavoro va all'estero ADESSO (stima oraria del
      // gioco, vedi quadroAziendeEstero in server/plusApi/nazione.js). I
      // salari pagati là li tassa la nazione ospite, con la sua aliquota.
      const lv = st.dati.lavoro;
      if (lv) {
        corpo.appendChild(tessere([
          [nzT('abrWagesDay'), compatto(lv.salariGiorno), t('abrTaxLost', { n: compatto(lv.tasseGiorno) })],
          [nzT('abrPtsHour'), num(Math.round(lv.ptsOra)), lv.dipendenti ? t('abrEmployees', { n: num(lv.dipendenti) }) : null],
        ], 'wp-pv-nz-tessere-strette'));
        if (lv.stimate < lv.daStimare) {
          corpo.appendChild(el('p', 'wp-pv-note', t('abrPartial', { n: num(lv.stimate), tot: num(lv.daStimare) })));
        }
      }
      if (!tutti.length) { corpo.appendChild(el('p', 'wp-pv-note', nzT('abrNone'))); return; }

      // Le nazioni ospiti, le più frequenti prima: il filtro si rifà sui
      // dati a ogni lettura, mantenendo la scelta se c'è ancora.
      sceltaOspite.textContent = '';
      const tutte = el('option', null, nzT('abrAllHosts')); tutte.value = '';
      sceltaOspite.appendChild(tutte);
      for (const [id, n] of [...ospiti].sort((a, b) => b[1] - a[1])) {
        const o = el('option', null, `${nomeNazione(id) || id} (${n})`); o.value = id;
        if (id === st.ospite) o.selected = true;
        sceltaOspite.appendChild(o);
      }
      corpo.appendChild(barra);

      let righe = tutti;
      if (st.q) righe = righe.filter((g) => String(g.nome || '').toLowerCase().includes(st.q));
      if (st.ospite) righe = righe.filter((g) => g.aziende.some((a) => a.ospite === st.ospite));

      lista.textContent = '';
      lista.className = 'wp-pv-nz-tab-lista';
      const testa = el('div', 'wp-pv-nz-az-riga wp-pv-nz-tab-testa');
      for (const [tx, numerica] of [[nzT('colPlayer')], [nzT('abrCompanies'), 1], [nzT('abrWhere')], [nzT('abrValue'), 1]]) {
        testa.appendChild(el('span', numerica ? 'wp-pv-nz-tab-num' : null, tx));
      }
      lista.appendChild(testa);
      for (const g of righe.slice(0, st.mostra)) {
        const r = el('div', 'wp-pv-nz-az-riga');
        r.appendChild(personaEl(g.avatar, g.nome || '?', g.livello != null ? `${nzT('lv')}${g.livello}` : null));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', num(g.aziende.length)));
        const dove = el('span', 'wp-pv-nz-az-dove');
        for (const a of g.aziende) if (!st.ospite || a.ospite === st.ospite) dove.appendChild(gettoneAzienda(a));
        r.appendChild(dove);
        r.appendChild(el('span', 'wp-pv-nz-tab-num', compatto(g.valore)));
        lista.appendChild(r);
      }
      corpo.appendChild(lista);

      const piede = el('div', 'wp-pv-nz-tab-piede');
      piede.appendChild(el('span', 'wp-pv-note', nzT('shownOf')
        .replace('{n}', num(Math.min(st.mostra, righe.length))).replace('{tot}', num(righe.length))));
      if (righe.length > st.mostra) {
        piede.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', nzT('showMore'), () => { st.mostra += PAGINA * 2; disegnaCorpo(); }));
      }
      corpo.appendChild(piede);
      corpo.appendChild(el('p', 'wp-pv-suggerimento', t('abrFoot', { giorno: quando(st.dati.aggiornatoIl) })));
    }

    leggiAziendeEstero({ asAccount: ctx.lente(), paese: paeseScelto })
      .then((d) => { st.dati = d; disegnaCorpo(); })
      .catch((err) => { st.errore = messaggioErrore(err); disegnaCorpo(); });
    disegnaCorpo();
    nodoEstero = card;
    return card;
  }

  /** Tutte le classifiche della nazione, e le risorse strategiche. */
  function cardClassifiche() {
    const p = dati.paese;
    const card = scheda(nzT('rankTitle'));
    const totale = state_nazioni();
    const voci = [
      ['kTreasury', p.tesoroRank, num],
      ['kActivePop', p.popolazioneAttiva, num],
      ['kDevelopment', p.sviluppo, (v) => Number(v).toFixed(1)],
      ['kDamageWeek', p.dannoSettimana, compatto],
      ['kPerCitizen', p.dannoPerCittadino, compatto],
      ['rkDamageTotal', p.dannoTotale, compatto],
      ['kProduction', p.bonusProduzione, (v) => `${v}%`],
      ['rkRegions', p.regioniDiff, (v) => `${v > 0 ? '+' : ''}${v}`],
    ];
    const lista = el('div', 'wp-pv-nz-classifica');
    for (const [chiave, r, formato] of voci) {
      if (!r) continue;
      const riga = el('div', 'wp-pv-nz-classifica-riga');
      riga.appendChild(el('span', `wp-pv-nz-tier wp-pv-nz-tier-${TIER_ORDINE.includes(r.tier) ? r.tier : 'bronze'}`, r.rank ? `#${r.rank}` : '—'));
      riga.appendChild(el('span', 'wp-pv-nz-classifica-nome', nzT(chiave)));
      riga.appendChild(el('span', 'wp-pv-nz-tab-num', r.valore != null ? formato(r.valore) : '—'));
      if (totale && r.rank) riga.title = `#${r.rank} / ${totale}`;
      lista.appendChild(riga);
    }
    card.appendChild(lista);

    const ris = el('div', 'wp-pv-nz-sezione');
    ris.appendChild(el('h3', 'wp-pv-h3', nzT('resTitle')));
    const chips = el('div', 'wp-pv-nz-chips');
    for (const [codice, n] of Object.entries(p.risorse || {})) {
      if (n) chips.appendChild(el('span', 'wp-pv-nz-tag', `${codice} ×${n}`));
    }
    if (!chips.childElementCount) chips.appendChild(el('span', 'wp-pv-note', nzT('relNone')));
    ris.appendChild(chips);
    const bonus = p.bonusStrategici || {};
    const righe = [];
    if (bonus.productionPercent) righe.push(`${nzT('kProduction')} +${bonus.productionPercent}%`);
    if (bonus.developmentPercent) righe.push(`${nzT('kDevelopment')} +${bonus.developmentPercent}%`);
    if (p.specializzazione) righe.push(`${nzT('specialized')}: ${p.specializzazione}`);
    if (righe.length) ris.appendChild(el('p', 'wp-pv-suggerimento', righe.join(' · ')));
    card.appendChild(ris);
    return card;
  }

  // Quante nazioni ci sono, per scrivere "#9 su 180": già in memoria dal
  // boot della mappa, nessuna richiesta.
  function state_nazioni() {
    return state.nationMap?.size || null;
  }

  /** Trenta giorni di guerra: come sono andate, contro chi, quanto è costata. */
  function cardGuerra() {
    const g = dati.guerra;
    const card = scheda(nzT('warTitle'));
    if (!g) return nonDisponibile(card);
    card.appendChild(tessere([
      [nzT('warBattles'), num(g.battaglie), `${num(g.vinte)} ${nzT('warWon')} · ${num(g.perse)} ${nzT('warLost')}`],
      [nzT('warAttacks'), num(g.attacchi), `${num(g.difese)} ${nzT('warDefenses')}`],
      [nzT('warDmgDone'), compatto(g.dannoFatto), `${compatto(g.dannoSubito)} ${nzT('warDmgTaken')}`, num(g.dannoFatto)],
      [nzT('warSpend'), compatto(g.spese.ultimi30g), `${compatto(g.spese.ultimi7g)} ${nzT('warSpend7')}`, num(g.spese.ultimi30g)],
    ], 'wp-pv-nz-tessere-strette'));

    if (g.avversari.length) {
      const sez = el('div', 'wp-pv-nz-sezione');
      sez.appendChild(el('h3', 'wp-pv-h3', nzT('warOpponents')));
      for (const a of g.avversari) {
        const r = el('div', 'wp-pv-nz-avversario');
        r.appendChild(gettonePaese(a.paese));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', `${a.vinte}–${a.battaglie - a.vinte}`));
        // Il danno dei due lati in una barra sola: dove sta il confine fra
        // i due colori è chi ha picchiato di più.
        const tot = (a.dannoNoi + a.dannoLoro) || 1;
        const barra = el('div', 'wp-pv-nz-scontro');
        const noi = el('span', 'wp-pv-nz-scontro-noi'); noi.style.width = `${(a.dannoNoi / tot) * 100}%`;
        const loro = el('span', 'wp-pv-nz-scontro-loro'); loro.style.width = `${(a.dannoLoro / tot) * 100}%`;
        const col = coloreNazione(a.paese); if (col) loro.style.background = col;
        legaTip(r, () => ({
          titolo: `${nzT('warOpponents')}: ${nomeNazione(a.paese) || '?'}`,
          righe: [
            [nzT('warBattles'), `${num(a.battaglie)} · ${num(a.vinte)} ${nzT('warWon')} · ${num(a.battaglie - a.vinte)} ${nzT('warLost')}`],
            [nzT('forceUs'), num(a.dannoNoi), 'var(--pv-accent)'],
            [nomeNazione(a.paese) || '?', num(a.dannoLoro), col || 'var(--pv-danger)'],
          ],
        }));
        barra.appendChild(noi); barra.appendChild(loro);
        r.appendChild(barra);
        sez.appendChild(r);
      }
      card.appendChild(sez);
    }

    const spese = el('div', 'wp-pv-nz-sezione');
    spese.appendChild(el('h3', 'wp-pv-h3', nzT('warSpend')));
    spese.appendChild(graficoBarre(g.spese.giorni.map((d) => ({
      etichetta: giornoBreve(d.giorno),
      valori: [d.taglie, d.contratti],
      suggerimento: {
        titolo: `${nzT('warSpend')} · ${giornoBreve(d.giorno)}`,
        righe: [
          [nzT('warBounty'), num(d.taglie), '#d99a0b'],
          [`${nzT('warContracts')} (${num(d.nContratti)})`, num(d.contratti), 'var(--pv-accent)'],
          [nzT('warBattles'), num(d.battaglie)],
        ],
      },
    })), { etichetta: nzT('warSpend'), classi: ['wp-pv-nz-barra-taglie', 'wp-pv-nz-barra-contratti'] }));
    const leg = el('div', 'wp-pv-nz-legenda');
    for (const [cls, t] of [['wp-pv-nz-barra-taglie', nzT('warBounty')], ['wp-pv-nz-barra-contratti', nzT('warContracts')]]) {
      const v = el('span', 'wp-pv-nz-legenda-voce'); v.appendChild(el('i', cls)); v.appendChild(el('span', null, t)); leg.appendChild(v);
    }
    spese.appendChild(leg);
    card.appendChild(spese);

    if (g.ultime.length) {
      const sez = el('div', 'wp-pv-nz-sezione');
      sez.appendChild(el('h3', 'wp-pv-h3', nzT('warLast')));
      for (const b of g.ultime) {
        const r = el('div', 'wp-pv-nz-ultima');
        r.appendChild(el('span', 'wp-pv-suggerimento', quando(b.fine)));
        r.appendChild(el('strong', null, b.regione || '?'));
        r.appendChild(el('span', `wp-pv-nz-lato wp-pv-nz-lato-${b.lato}`, b.lato === 'attacker' ? nzT('weAttack') : nzT('weDefend')));
        r.appendChild(gettonePaese(b.avversario));
        r.appendChild(el('span', `wp-pv-nz-esito ${b.vinta ? 'wp-pv-nz-esito-v' : 'wp-pv-nz-esito-p'}`, b.vinta ? nzT('warWin') : nzT('warLoss')));
        r.appendChild(el('span', 'wp-pv-nz-tab-num', `${compatto(b.dannoNoi)} / ${compatto(b.dannoLoro)}`));
        sez.appendChild(r);
      }
      card.appendChild(sez);
    }
    return card;
  }

  /** Le ultime elezioni, quelle in corso e le prossime (stimate). */
  function cardElezioni() {
    const e = dati.elezioni;
    const card = scheda(nzT('elTitle'));
    if (!e) return nonDisponibile(card);
    for (const x of e.inCorso || []) {
      card.appendChild(el('p', 'wp-pv-nz-in-corso',
        `${nzT('elNow')}: ${x.tipo === 'president' ? nzT('elPresident') : nzT('elCongress')} · ${quando(x.inizio)} → ${quando(x.fine)}`));
    }
    const blocco = (titolo, x, righe) => {
      const b = el('div', 'wp-pv-nz-elezione');
      const t = el('div', 'wp-pv-nz-elezione-testa');
      t.appendChild(el('strong', null, titolo));
      if (x?.inizio) t.appendChild(el('span', 'wp-pv-suggerimento', giornoBreve(new Date(x.inizio).toISOString().slice(0, 10))));
      b.appendChild(t);
      for (const r of righe) if (r) b.appendChild(r);
      return b;
    };
    if (e.presidente) {
      const v = e.presidente.vincitore;
      card.appendChild(blocco(nzT('elPresident'), e.presidente, [
        v ? personaEl(v.avatar, v.nome, `${nzT('elWinner')} · ${num(v.voti)} / ${num(e.presidente.voti)} ${nzT('elVotes')}`) : null,
        el('span', 'wp-pv-suggerimento', `${num(e.presidente.candidati)} ${nzT('elCandidates')}`),
      ]));
    }
    if (e.congresso) {
      card.appendChild(blocco(nzT('elCongress'), e.congresso, [
        el('span', null, `${num(e.congresso.eletti)} ${nzT('elElected')} · ${num(e.congresso.voti)} ${nzT('elVotes')} · ${num(e.congresso.candidati)} ${nzT('elCandidates')}`),
      ]));
    }
    const prossime = [];
    if (e.prossime?.presidente) prossime.push(`${nzT('elPresident')} ${quando(e.prossime.presidente)}`);
    if (e.prossime?.congresso) prossime.push(`${nzT('elCongress')} ${quando(e.prossime.congresso)}`);
    if (prossime.length) card.appendChild(el('p', 'wp-pv-note', `${nzT('elNext')}: ${prossime.join(' · ')}`));
    return card;
  }

  function rigaBattaglia(b) {
    const box = el('div', 'wp-pv-nz-battaglia');
    const testa = el('div', 'wp-pv-nz-battaglia-testa');
    testa.appendChild(el('strong', null, b.regione || '?'));
    testa.appendChild(el('span', `wp-pv-nz-lato wp-pv-nz-lato-${b.lato}`, b.lato === 'attacker' ? nzT('weAttack') : nzT('weDefend')));
    testa.appendChild(gettonePaese(b.avversario));
    testa.appendChild(el('span', 'wp-pv-nz-round',
      `${b.round.noi}–${b.round.loro}${b.round.perVincere ? ` / ${b.round.perVincere}` : ''} ${nzT('rounds')}`));
    box.appendChild(testa);

    const massimo = Math.max(1, b.danno.noi, b.danno.loro);
    for (const [countryId, danno, noi] of [[dati.paese.id, b.danno.noi, true], [b.avversario, b.danno.loro, false]]) {
      const riga = el('div', 'wp-pv-btl-parte');
      const capo = el('div', 'wp-pv-btl-capo');
      const f = bandiera(countryId, 'wp-pv-btl-bandiera'); if (f) capo.appendChild(f);
      capo.appendChild(el('strong', 'wp-pv-btl-nazione', nomeNazione(countryId) || '?'));
      riga.appendChild(capo);
      const barra = el('div', 'wp-pv-btl-barra');
      const dentro = el('div', 'wp-pv-btl-barra-piena');
      dentro.style.width = `${Math.round((danno / massimo) * 100)}%`;
      const col = noi ? null : coloreNazione(countryId);
      if (col) dentro.style.background = col;
      barra.appendChild(dentro);
      riga.appendChild(barra);
      riga.appendChild(el('span', 'wp-pv-btl-danno', num(danno)));
      box.appendChild(riga);
    }
    // Il danno sopra è di tutta la battaglia; quello del round in corso,
    // che decide il prossimo punto, a parte. Un server di prima non lo
    // manda, e lì `danno` era già quello del round.
    if (b.dannoRound) {
      box.appendChild(el('span', 'wp-pv-suggerimento',
        `${nzT('roundNow')}: ${num(b.dannoRound.noi)} / ${num(b.dannoRound.loro)}`));
    }
    return box;
  }

  /**
   * Le ultime 48 ore in un SVG scritto a mano, come i grafici di
   * Statistiche nazioni (niente Chart.js per venti barre). Barre = danno
   * dello slot, linea = pillati, su due scale diverse e dichiarate ai due
   * lati. Un secchio senza misura resta un BUCO, mai una barra a zero.
   */
  function graficoOrario(orario) {
    const serie = orario?.serie || [];
    if (!serie.some((p) => p.d != null || p.p != null)) return el('p', 'wp-pv-note', nzT('hourlyEmpty'));

    const NS = 'http://www.w3.org/2000/svg';
    const W = 640; const H = 130; const SU = 14; const GIU = 18;
    const t0 = serie[0].t; const t1 = serie[serie.length - 1].to;
    const x = (t) => ((t - t0) / Math.max(1, t1 - t0)) * W;
    const maxD = Math.max(1, ...serie.map((p) => p.d ?? 0));
    const maxP = Math.max(1, ...serie.map((p) => p.p ?? 0));
    const y = (v, max) => H - GIU - (v / max) * (H - SU - GIU);

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('class', 'wp-pv-nz-grafico');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', nzT('hourlyTitle'));
    const nodo = (tag, attrs, testo) => {
      const n = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
      if (testo != null) n.textContent = testo;
      svg.appendChild(n);
      return n;
    };

    nodo('line', { x1: 0, x2: W, y1: H - GIU, y2: H - GIU, class: 'wp-pv-nz-asse' });

    for (const p of serie) {
      if (p.d == null) continue;
      nodo('rect', {
        x: x(p.t) + 0.5, y: y(p.d, maxD),
        width: Math.max(1, x(p.to) - x(p.t) - 1), height: Math.max(0, H - GIU - y(p.d, maxD)),
        class: 'wp-pv-nz-barra',
      });
    }

    // La linea si spezza dove manca la misura: congiungere due punti
    // lontani inventerebbe un andamento che nessuno ha visto.
    let tratto = [];
    const chiudi = () => {
      if (tratto.length > 1) nodo('polyline', { points: tratto.join(' '), class: 'wp-pv-nz-linea' });
      tratto = [];
    };
    for (const p of serie) {
      if (p.p == null) { chiudi(); continue; }
      tratto.push(`${((x(p.t) + x(p.to)) / 2).toFixed(1)},${y(p.p, maxP).toFixed(1)}`);
    }
    chiudi();

    // Una tacca ogni sei ore, sull'ora locale di chi guarda.
    const SEI = 6 * 3600_000;
    for (let t = Math.ceil(t0 / SEI) * SEI; t < t1; t += SEI) {
      nodo('line', { x1: x(t), x2: x(t), y1: SU, y2: H - GIU, class: 'wp-pv-nz-tacca' });
      nodo('text', { x: x(t) + 2, y: H - 5, class: 'wp-pv-nz-testo' }, ora(t));
    }
    nodo('text', { x: 2, y: 10, class: 'wp-pv-nz-testo' }, compatto(maxD));
    nodo('text', { x: W - 2, y: 10, class: 'wp-pv-nz-testo wp-pv-nz-testo-pill', 'text-anchor': 'end' }, `${maxP} ${nzT('pillOn')}`);

    // Una colonna sensibile per ora, sopra tutto il resto: al passaggio del
    // mouse la finestra, il danno e i pillati di QUELL'ora.
    for (const p of serie) {
      const col = nodo('rect', { x: x(p.t), y: SU, width: Math.max(1, x(p.to) - x(p.t)), height: H - SU - GIU, class: 'wp-pv-nz-colonna' });
      legaTip(col, () => ({
        titolo: `${quando(p.t)} – ${ora(p.to)}`,
        righe: [
          [nzT('tipDamage'), p.d == null ? nzT('tipNotMeasured') : num(p.d), 'var(--pv-accent)'],
          ...(p.p != null ? [[nzT('pillOn'), num(p.p), '#f0b429']] : []),
        ],
      }));
    }

    const wrap = el('div', 'wp-pv-nz-grafico-wrap');
    wrap.appendChild(svg);
    return wrap;
  }

  function bloccoBonifici(b) {
    const box = el('div', 'wp-pv-nz-sezione');
    box.appendChild(el('h3', 'wp-pv-h3', `${nzT('transfersTitle')} · ${b.finestraOre} ${nzT('hours')}`));
    if (!b.entrati.length && !b.usciti.length) {
      box.appendChild(el('p', 'wp-pv-note', nzT('transfersNone')));
      box.appendChild(bloccoQuattordici(b));
      return box;
    }
    const due = el('div', 'wp-pv-nz-bonifici');
    for (const [titolo, righe, totale] of [
      [nzT('transfersIn'), b.entrati, b.totaleEntrati],
      [nzT('transfersOut'), b.usciti, b.totaleUsciti],
    ]) {
      const col = el('div', 'wp-pv-nz-bonifici-col');
      const t = el('div', 'wp-pv-nz-bonifici-testa');
      t.appendChild(el('span', 'wp-pv-label', titolo));
      t.appendChild(el('strong', null, num(totale)));
      col.appendChild(t);
      for (const r of righe.slice(0, 8)) {
        const riga = el('div', 'wp-pv-nz-bonifico');
        riga.appendChild(gettonePaese(r.paese));
        riga.appendChild(el('strong', null, num(r.soldi)));
        riga.appendChild(el('span', 'wp-pv-suggerimento', quando(r.at)));
        col.appendChild(riga);
      }
      due.appendChild(col);
    }
    box.appendChild(due);
    box.appendChild(bloccoQuattordici(b));
    return box;
  }

  /** Due settimane di bonifici per nazione: con chi scambiamo soldi, non
   *  solo le ultime righe. */
  function bloccoQuattordici(b) {
    const q = el('div', 'wp-pv-nz-bonifici-14');
    const t = b.quattordici;
    if (!t) return q;
    q.appendChild(el('span', 'wp-pv-label',
      `${nzT('trf14')} · ${nzT('transfersIn')} ${num(t.entrati)} · ${nzT('transfersOut')} ${num(t.usciti)}`));
    const chips = el('div', 'wp-pv-nz-chips');
    for (const p of t.partner || []) {
      chips.appendChild(gettonePaese(p.paese,
        [p.usciti ? `→ ${num(p.usciti)}` : null, p.entrati ? `← ${num(p.entrati)}` : null].filter(Boolean).join(' ')));
    }
    q.appendChild(chips);
    return q;
  }

  // ── 5. Regioni e confini ──────────────────────────────────────────
  function cardRegioni() {
    const conf = dati.confini;
    const card = el('div', 'wp-pv-card wp-pv-nz-card');
    card.appendChild(el('h2', 'wp-pv-h2', nzT('regionsTitle')));
    if (!conf) { card.appendChild(el('p', 'wp-pv-note', pvT('errErrore_server'))); return card; }

    // Le nostre a sinistra, le confinanti a destra: è la frontiera vista
    // dai due lati, e sullo schermo largo sta tutta in una schermata.
    const due = el('div', 'wp-pv-nz-due');
    const proprie = el('div', 'wp-pv-nz-regioni');
    for (const r of conf.proprie) proprie.appendChild(rigaRegione(r, conf.pendingOre));
    due.appendChild(proprie);
    card.appendChild(due);

    const sez = el('div', 'wp-pv-nz-sezione wp-pv-nz-sezione-affiancata');
    sez.appendChild(el('h3', 'wp-pv-h3', nzT('bordersTitle')));
    sez.appendChild(el('p', 'wp-pv-suggerimento', nzT('bordersBody')));

    // Per nazione proprietaria, nemici in cima: è l'ordine in cui si
    // guarda una frontiera.
    const gruppi = new Map();
    for (const c of conf.confinanti) {
      if (!gruppi.has(c.ownerId)) gruppi.set(c.ownerId, { ownerId: c.ownerId, relazione: c.relazione, regioni: [] });
      gruppi.get(c.ownerId).regioni.push(c);
    }
    const ordinati = [...gruppi.values()].sort((a, b) =>
      (ORDINE_RELAZIONI.indexOf(a.relazione) - ORDINE_RELAZIONI.indexOf(b.relazione))
      || String(nomeNazione(a.ownerId) || '').localeCompare(String(nomeNazione(b.ownerId) || '')));

    for (const g of ordinati) {
      const gr = el('div', `wp-pv-nz-confine wp-pv-nz-confine-${g.relazione}`);
      const t = el('div', 'wp-pv-nz-confine-testa');
      t.appendChild(gettonePaese(g.ownerId));
      t.appendChild(badgeRelazione(g.relazione));
      gr.appendChild(t);
      for (const r of g.regioni) gr.appendChild(rigaRegione(r, conf.pendingOre, true));
      sez.appendChild(gr);
    }
    due.appendChild(sez);
    return card;
  }

  function rigaRegione(r, pendingOre, straniera = false) {
    const riga = el('div', 'wp-pv-nz-regione');
    const nome = el('div', 'wp-pv-nz-regione-nome');
    nome.appendChild(el('strong', null, r.nome));
    if (r.capitale) nome.appendChild(el('span', 'wp-pv-nz-tag', nzT('capital')));
    if (r.battaglia) nome.appendChild(el('span', 'wp-pv-nz-tag wp-pv-nz-tag-battaglia', nzT('inBattle')));
    if (!straniera && r.collegataCapitale === false) nome.appendChild(el('span', 'wp-pv-nz-tag wp-pv-nz-tag-avviso', nzT('notLinked')));
    riga.appendChild(nome);

    const dett = [];
    if (straniera && r.confinaCon?.length) dett.push(`${nzT('bordersWith')} ${r.confinaCon.join(', ')}`);
    if (!straniera) {
      if (r.sviluppo != null) dett.push(`${nzT('kDevelopment')} ${Number(r.sviluppo).toFixed(1)}`);
      if (r.resistenzaMax) dett.push(`${nzT('resistance')} ${Math.round((r.resistenza / r.resistenzaMax) * 100)}%`);
      if (r.giacimento) dett.push(`${nzT('deposit')} ${r.giacimento.tipo}${r.giacimento.bonus ? ` +${r.giacimento.bonus}%` : ''}`);
    }
    riga.appendChild(el('span', 'wp-pv-suggerimento wp-pv-nz-regione-dett', dett.join(' · ')));

    const difese = el('div', 'wp-pv-nz-difese');
    for (const tipo of ['base', 'bunker']) difese.appendChild(chipDifesa(tipo, r.difese?.[tipo], pendingOre));
    riga.appendChild(difese);
    return riga;
  }

  function chipDifesa(tipo, d, pendingOre) {
    // 'ignoto' arriva per le nazioni fuori sorveglianza, dove si sa solo
    // cosa è acceso: una costruzione spenta lì non si vede, e non la si
    // spaccia per "nessuna costruzione".
    const assente = !d || d.stato === 'assente' || d.stato === 'ignoto';
    const cls = assente ? 'none' : d.inCostruzione && !d.stato ? 'building' : (d.stato || 'none');
    const chip = el('span', `wp-pv-nz-df wp-pv-nz-df-${cls}`);
    chip.appendChild(el('span', 'wp-pv-nz-df-tipo', nzT(`tipo_${tipo}`)));
    if (assente) chip.appendChild(el('span', null, nzT('df_none')));
    else {
      let testo = `${nzT('lv')}${d.livello} ${nzT(`df_${cls === 'building' ? 'building' : (d.stato || 'none')}`)}`;
      if (d.bonus) testo += ` +${d.bonus}%`;
      if (d.inCostruzione && d.stato) testo += ` · ${nzT('df_building')}`;
      // L'ora in cui si accende la scrive il gioco (willBeActiveAt); la
      // stima da "cambio di stato + 12 ore" resta solo come ripiego.
      const acceso = d.attivoDal || (d.dal ? d.dal + pendingOre * 3600_000 : null);
      if (d.stato === 'pending' && acceso) testo += ` → ${ora(acceso)}`;
      chip.appendChild(el('span', null, testo));
    }
    chip.title = nzT(tipo === 'base' ? 'baseEffect' : 'bunkerEffect');
    return chip;
  }

  /** Carica senza disegnare: main.js la chiama quando si guarda un'altra
   *  pagina dell'area, perché gli allarmi nuovi compaiano sul bottone. */
  function precarica() {
    if (!dati && !caricamento && !errore && !negato) carica();
  }

  return {
    render, ricarica: carica, precarica, nuovi: () => (dati ? nuovi().length : 0),
    // Per la pagina Operazioni (main.js): la vede chi vede questa, sulla
    // stessa nazione. null = non si sa ancora (quadro non arrivato).
    accesso: () => (dati ? true : negato ? false : null),
    paese: () => dati?.paese?.id || paeseScelto || null,
    // Per la plancia (cruscotto.js): gli stessi dati, senza una seconda
    // lettura, e la strada per aprire una scheda precisa di questa pagina.
    dati: () => dati, nemici: () => nemici, errore: () => errore,
    paeseScelto: () => paeseScelto,
    vai: (v, nemico = null) => cambiaVista(v, { nemico, via: 'dashboard' }),
  };
}
