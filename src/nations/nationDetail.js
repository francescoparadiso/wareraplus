/* ══════════════════════════════════════════════════════════════
   WarEra+ — Statistiche nazioni: scheda di una nazione
   ------------------------------------------------------------------
   Tre strati, dal generale al singolo:

     1. le METRICS della nazione, ognuna con la sua posizione in
        classifica quando il gioco la fornisce (le `rankings` arrivano
        già dentro country.getAllCountries, zero richieste);
     2. i grafici: come si distribuiscono i cittadini fra guerra ed
        economia, e chi porta il danno settimanale;
     3. l'elenco cittadini con le loro statistiche, in LISTA o in CARD —
        stessa doppia vista dei membri di un'unità militare, e stessa
        regola: due disegni degli stessi dati, nessuna richiesta in più
        per passare dall'una all'altra.

   Le metriche stanno sempre in cima; grafici, danno nel tempo, lavoro e
   tasse ed elenco cittadini sono SCHEDE, una visibile alla volta (vedi
   NAT_TABS).

   L'elenco cittadini è l'unico pezzo che dipende dal server di cache
   (/country-citizens): senza, si ricade su una risoluzione diretta
   limitata e lo si dichiara in chiaro invece di fingere una lista
   completa. Vedi src/nations/api.js.
   ══════════════════════════════════════════════════════════════ */

import { natT } from './i18n.js';
import { scrollHintHtml } from '../shared/scrollHint.js';
import { METRICS, amount } from './metrics.js';
import { fetchCountryCitizens } from './api.js';
import { barsHtml, donutHtml } from './charts.js';
import { classifyPlaystyle } from '../mu/playstyle.js';
import { renderLevelPlaystyle } from './levelPlaystyle.js';
import { renderDamageCurves } from './damageCurves.js';
import { renderPlaystyleTrend } from './playstyleTrend.js';
import { renderLabour } from './labourSection.js';
import { renderMuSection } from './muSection.js';
import { renderEco } from './ecoSection.js';
import { ecoT } from './i18nEco.js';
import { trpcCall } from '../shared/trpcClient.js';
import { avatarImg, escapeHtml, flagImg, fmtCompact, fmtRelative } from '../mu/ui.js';
import { countryDamageToday, dailyDamageLabel, ensureDailyDamage } from '../shared/dailyDamage.js';
import { t as sharedT } from '../shared/i18n.js';
import { populationSlotHtml, paintPopulation } from './populationChart.js';

const APP_BASE = 'https://app.warera.io';

/* Un solo elenco di criteri per il selettore E per le intestazioni
   cliccabili della lista: due liste separate sarebbero divergenti al primo
   campo aggiunto. `text: true` = ordinamento alfabetico crescente, tutto
   il resto è numerico decrescente (il primo clic mostra sempre i più
   grandi, che è quello che si cerca; il secondo inverte).

   `then` è il criterio di pareggio, nello stesso verso del criterio
   principale. Serve al prestigio,
   che è quasi sempre 0 o 1: senza, l'elenco sarebbe due blocchi ordinati a
   caso dentro. Il pareggio si rompe sul LIVELLO, non sul danno — chi ha
   prestigiato riparte da zero e ricomincia a salire, quindi "prestigio più
   livello" è la misura di quanta strada ha fatto in tutto; sotto, i non
   prestigiati scendono dal 50 in giù. */
const CITIZEN_SORTS = [
  { key: 'wk',   label: 'weekly',   get: c => c.wk || 0 },
  { key: 'dmg',  label: 'total',    get: c => c.dmg || 0 },
  { key: 'w',    label: 'wealth',   get: c => c.w || 0 },
  { key: 'b',    label: 'bounty',   get: c => c.b || 0 },
  { key: 'lv',   label: 'level',    get: c => c.lv || 0 },
  // Prestigio: la colonna ★ della lista (vedi CITIZEN_COLS). A parità —
  // cioè quasi sempre, il prestigio è 0 o 1 — decide il livello.
  { key: 'pr',   label: 'prestigeShort', get: c => Number(c.pr) || 0, then: c => c.lv || 0 },
  { key: 'mr',   label: 'mrank',    get: c => c.mr || 0 },
  // Lo stile di gioco è una categoria, non una scala: si ordina A→Z sul nome
  // della categoria (eco, guerra, misto, indeciso), così i simili stanno insieme.
  { key: 'ps',   label: 'playstyle', get: c => c.ps || (c.skills ? classifyPlaystyle(c).mode : '') || '', text: true },
  { key: 'seen', label: 'lastSeen', get: c => c.seen || 0 },
  { key: 'u',    label: 'citizen',  get: c => c.u || '', text: true },
];

const VIEW_KEY = 'we_nat_citizen_view';

/* Le schede della pagina nazione. Prima le sezioni stavano una sotto
   l'altra e la pagina dell'Italia era alta ~14.500px, di cui 12.000
   l'elenco dei 340 cittadini: per arrivare a "Lavoro e tasse" si
   scorrevano grafici che non si cercavano. Le metriche in cima restano
   sempre visibili; sotto, una scheda alla volta. La scelta resta passando
   da una nazione all'altra (chi confronta i cittadini di tre nazioni li
   vuole vedere tutte e tre le volte). */
const NAT_TABS = [
  { id: 'style',    label: 'playstyle' },
  { id: 'damage',   label: 'tabDamage' },
  { id: 'labour',   label: 'tabLabour' },
  { id: 'eco',      label: 'tabEco',  dict: 'eco' },
  { id: 'mu',       label: 'tabMu',   dict: 'eco' },
  { id: 'citizens', label: 'citizenList' },
];
let _ntab = 'style';
let _painted = new Set();   // schede già disegnate per la nazione aperta
// Cittadini mostrati prima del "mostra tutti": l'Italia ne ha 340, e da
// soli facevano 12.000px di tabella anche dentro la loro scheda.
const CIT_TOP = 50;
let _citAll = false;

let _host = null;
let _nation = null;
let _citizens = null;      // { rows, total, known, partial }
let _sort = 'wk';
let _sortDir = -1;          // -1 = dal più grande, 1 = dal più piccolo
let _view = (() => {
  try { return localStorage.getItem(VIEW_KEY) === 'cards' ? 'cards' : 'list'; }
  catch { return 'list'; }
})();

export function renderNationDetail(host, nation, ctx) {
  _host = host;
  if (_nation?._id !== nation._id) { _citizens = null; _citAll = false; }
  _nation = nation;

  host.innerHTML = `
    <button type="button" class="wp-nat-back" id="wp-nat-back">← ${escapeHtml(natT('back'))}</button>

    <header class="wp-nat-head">
      ${flagImg(nation._id, 'wp-nat-head-flag')}
      <div>
        <h2 class="wp-nat-head-name">${escapeHtml(nation.name || '—')}</h2>
        <div class="wp-nat-head-meta" id="wp-nat-today"></div>
      </div>
      <!-- WarEra+: il ponte inverso di quello in Political ("Statistiche
           nazione"): da qui alle sue elezioni, partiti e storia. -->
      <button type="button" class="wp-nat-back wp-nat-political" id="wp-nat-political">🏛️ ${escapeHtml(natT('politicalView'))}</button>
    </header>

    ${statsHtml(nation)}

    <nav class="wp-nat-dtabs" id="wp-nat-dtabs" role="tablist">
      ${NAT_TABS.map(t => `<button type="button" role="tab" class="wp-nat-dtab${_ntab === t.id ? ' active' : ''}"
        aria-selected="${_ntab === t.id}" data-ntab="${t.id}">${escapeHtml(t.dict === 'eco' ? ecoT(t.label) : natT(t.label))}${
        t.id === 'citizens' ? '<span class="wp-nat-dtab-n" id="wp-nat-dtab-cit"></span>' : ''}</button>`).join('')}
    </nav>

    <div data-npanel="style"${_ntab === 'style' ? '' : ' hidden'}>
      <section class="wp-nat-charts" id="wp-nat-charts"></section>
      <section class="wp-nat-trend" id="wp-nat-trend"></section>
      <section class="wp-nat-lv" id="wp-nat-levels"></section>
    </div>

    <section class="wp-nat-curves" id="wp-nat-curves" data-npanel="damage"${_ntab === 'damage' ? '' : ' hidden'}></section>

    <section class="wp-nat-labour" id="wp-nat-labour" data-npanel="labour"${_ntab === 'labour' ? '' : ' hidden'}></section>

    <section class="wp-nat-labour" id="wp-nat-eco" data-npanel="eco"${_ntab === 'eco' ? '' : ' hidden'}></section>

    <section class="wp-nat-labour" id="wp-nat-mu" data-npanel="mu"${_ntab === 'mu' ? '' : ' hidden'}></section>

    <section class="wp-nat-citizens" data-npanel="citizens"${_ntab === 'citizens' ? '' : ' hidden'}>
      <!-- WarEra+ (2026-11-20): la popolazione attiva della nazione nel tempo
           (populationChart.js), sopra l'elenco di chi la compone. -->
      ${populationSlotHtml()}
      <h3 class="wp-nat-section-title">
        ${escapeHtml(natT('citizenList'))}
        <span class="wp-nat-count" id="wp-nat-citizen-count"></span>
        <div class="wp-nat-tools">
          <label class="wp-nat-sort">
            <span>${escapeHtml(natT('sortBy'))}</span>
            <select id="wp-nat-citizen-sort">
              ${CITIZEN_SORTS.map(s => `<option value="${s.key}"${s.key === _sort ? ' selected' : ''}>${escapeHtml(natT(s.label))}</option>`).join('')}
            </select>
          </label>
          <div class="wp-nat-viewswitch" id="wp-nat-citizen-view" role="group">
            <button type="button" data-view="list" class="${_view === 'list' ? 'active' : ''}">${escapeHtml(natT('viewList'))}</button>
            <button type="button" data-view="cards" class="${_view === 'cards' ? 'active' : ''}">${escapeHtml(natT('viewCards'))}</button>
          </div>
        </div>
      </h3>
      <div id="wp-nat-citizen-list"><div class="wp-nat-empty">${escapeHtml(natT('citizensLoading'))}</div></div>
    </section>`;

  host.querySelector('#wp-nat-back').addEventListener('click', () => ctx.onBack());
  host.querySelector('#wp-nat-dtabs').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-ntab]');
    if (btn) showTab(btn.dataset.ntab);
  });
  // Political è il PRIMO overlay nel DOM: aprirlo con Statistiche nazioni
  // ancora aperta lo lascerebbe sotto, invisibile. Si chiude questa prima.
  host.querySelector('#wp-nat-political').addEventListener('click', async () => {
    const [nat, pol] = await Promise.all([import('../app/nationsOverlay.js'), import('../app/politicalOverlay.js')]);
    nat.closeNationsView();
    pol.openPoliticalView(nation._id, nation.name || '');
  });
  host.querySelector('#wp-nat-citizen-sort').addEventListener('change', (e) => {
    _sort = e.target.value;
    _sortDir = -1;
    renderCitizens();
  });
  host.querySelector('#wp-nat-citizen-view').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-view]');
    if (!btn || btn.dataset.view === _view) return;
    _view = btn.dataset.view;
    try { localStorage.setItem(VIEW_KEY, _view); } catch { /* storage negato */ }
    host.querySelectorAll('#wp-nat-citizen-view button').forEach(b => b.classList.toggle('active', b.dataset.view === _view));
    renderCitizens();
  });

  paintToday(nation);
  paintRankTrend(nation);
  paintPopulation(host.querySelector('[data-npanel="citizens"]'), nation);
  _painted = new Set();
  paintTab(_ntab);
  loadCitizens(nation);
}

function showTab(id) {
  if (!_host || !NAT_TABS.some(t => t.id === id)) return;
  _ntab = id;
  _host.querySelectorAll('[data-ntab]').forEach(b => {
    const on = b.dataset.ntab === id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
  });
  _host.querySelectorAll('[data-npanel]').forEach(p => { p.hidden = p.dataset.npanel !== id; });
  paintTab(id);
}

/* Danno e Lavoro si disegnano alla PRIMA apertura della loro scheda, non
   prima: le curve misurano la larghezza del contenitore al momento del
   disegno (damageCurves.js), e dentro una scheda nascosta varrebbe zero —
   uscirebbero al minimo di 320px. In più chi non le apre non scarica
   /damage-timeline e /labour-history. Stile di gioco e Cittadini dipendono
   dall'elenco cittadini e si disegnano quando arriva (loadCitizens). */
function paintTab(id) {
  if (!_nation || _painted.has(id)) return;
  if (id === 'style') { _painted.add(id); paintTrend(_nation); }
  else if (id === 'damage') { _painted.add(id); paintCurves(_nation); }
  else if (id === 'labour') { _painted.add(id); paintLabour(_nation); }
  else if (id === 'eco') { _painted.add(id); paintEco(_nation); }
  else if (id === 'mu') { _painted.add(id); paintMu(_nation); }
}

/* Se il server non ha quella sezione il modulo la lascia vuota (degrado
   voluto, vedi i due moduli): in una scheda a sé una pagina bianca
   sembrerebbe un guasto, quindi lo si dice. */
function markIfEmpty(el) {
  if (el && !el.innerHTML.trim()) {
    el.innerHTML = `<div class="wp-nat-empty">${escapeHtml(natT('tabUnavailable'))}</div>`;
  }
}

/* Le misure in cima alla scheda (2026-12-22). Erano 17 tessere identiche:
   nessuna diceva di essere più importante delle altre. Ora cinque numeri
   grandi e, sotto, le altre dodici in tre elenchi per argomento. Una metrica
   nuova di metrics.js non elencata qui finisce nel gruppo «state», così non
   sparisce in silenzio. */
const STAT_HEADS = ['weekly', 'pop', 'wealth', 'dev', 'regions'];
const STAT_GROUPS = [
  { title: 'war',      keys: ['total', 'perCit', 'dmgCore', 'bounty'] },
  { title: 'grpState', keys: ['wars', 'allies', 'coreDev', 'unrest'], rest: true },
  { title: 'eco',      keys: ['prod', 'taxes', 'companies', 'compActive'] },
];

function statsHtml(nation) {
  const byKey = new Map(METRICS.map(m => [m.key, m]));
  const listed = new Set([...STAT_HEADS, ...STAT_GROUPS.flatMap(g => g.keys)]);
  const others = METRICS.filter(m => !listed.has(m.key)).map(m => m.key);
  const cards = keys => keys.map(k => byKey.get(k)).filter(Boolean).map(m => statCard(nation, m)).join('');
  return `
    <section class="wp-nat-heads">${cards(STAT_HEADS)}</section>
    <section class="wp-nat-groups">
      ${STAT_GROUPS.map(g => `
        <div class="wp-nat-group">
          <div class="wp-nat-group-title">${escapeHtml(natT(g.title))}</div>
          ${cards(g.rest ? [...g.keys, ...others] : g.keys)}
        </div>`).join('')}
    </section>`;
}

/** Aziende: arrivano dal server dopo il disegno (main.js). Si riscrivono i soli
 *  valori, perché ridisegnare la scheda rifarebbe tutte le sue richieste. */
export function refreshCompanyStats() {
  if (!_host || !_nation) return;
  for (const m of METRICS.filter(x => x.key === 'companies' || x.key === 'compActive')) {
    const el = _host.querySelector(`[data-metric="${m.key}"]`);
    if (el) el.textContent = m.fmt(m.get(_nation));
  }
}

function statCard(nation, m) {
  // La posizione in classifica esiste solo per le metriche che il gioco
  // classifica davvero: per le altre (guerre, alleati, tasse) la riga
  // resta senza pastiglia invece di inventarne una.
  const rankKey = {
    pop: 'countryActivePopulation', weekly: 'weeklyCountryDamages', total: 'countryDamages',
    wealth: 'countryWealth', dev: 'countryDevelopment', regions: 'countryRegionDiff',
    perCit: 'weeklyCountryDamagesPerCitizen', bounty: 'countryBounty',
    prod: 'countryProductionBonus',
  }[m.key];
  const rank = rankKey ? nation.rankings?.[rankKey]?.rank : null;

  return `
    <div class="wp-nat-statcard">
      <div class="wp-nat-statcard-label">${escapeHtml(natT(m.label))}</div>
      <div class="wp-nat-statcard-value ${m.cls || ''}" data-metric="${m.key}">${escapeHtml(m.fmt(m.get(nation)))}</div>
      ${rank ? `<div class="wp-nat-statcard-rank" data-rk="${rankKey}" data-rank="${rank}">#${rank}</div>` : ''}
    </div>`;
}

/* v0.28.3: la posizione di IERI accanto a quella di oggi. Il gioco tiene da
   quel giorno una fotografia quotidiana delle classifiche
   (`rankingSnapshot.getEntityRecentRanks {entityId}`, pubblica: gli ultimi
   11 giorni di tutte le classifiche della nazione in una richiesta, `null`
   dove non c'è la fotografia). La prima è del 16 novembre 2026: prima di
   allora non esiste, e la freccia semplicemente non compare. Il confronto
   è con l'ultima fotografia PRIMA di oggi, contro la posizione di adesso. */
async function paintRankTrend(nation) {
  let d;
  try { d = await trpcCall('rankingSnapshot.getEntityRecentRanks', { entityId: nation._id }); }
  catch { return; }
  if (_nation?._id !== nation._id || !d?.days || !d.ranks) return;
  const today = new Date().toISOString().slice(0, 10);
  _host?.querySelectorAll('.wp-nat-statcard-rank[data-rk]').forEach(el => {
    const arr = d.ranks[el.dataset.rk];
    if (!Array.isArray(arr)) return;
    let prev = null, prevDay = null;
    for (let i = d.days.length - 1; i >= 0; i--) {
      if (d.days[i] < today && arr[i] != null) { prev = arr[i]; prevDay = d.days[i]; break; }
    }
    const now = Number(el.dataset.rank);
    if (prev == null || !now) return;
    const delta = prev - now;   // posizioni guadagnate
    const tip = ecoT('rankWas', { r: prev, d: prevDay });
    el.title = tip;
    el.insertAdjacentHTML('beforeend', delta
      ? ` <span class="wp-nat-rank-move ${delta > 0 ? 'up' : 'down'}">${delta > 0 ? '▲' : '▼'}${Math.abs(delta)}</span>`
      : ' <span class="wp-nat-rank-move same">=</span>');
  });
}

function paintToday(nation) {
  const el = _host?.querySelector('#wp-nat-today');
  if (!el) return;
  ensureDailyDamage().then(() => {
    if (_nation?._id !== nation._id) return;
    const today = countryDamageToday(nation);
    const target = _host?.querySelector('#wp-nat-today');
    if (!target || today == null) return;
    target.innerHTML = `<span>${escapeHtml(dailyDamageLabel(sharedT))}</span> <strong>${escapeHtml(fmtCompact(today))}</strong>`;
  });
}

/* Danno ora per ora + giocatori sotto pillola, e la curva a 14 giorni.
   Indipendente dall'elenco cittadini (viene da un altro endpoint e non
   aspetta la sua risposta): se il server non ce l'ha, la sezione resta
   vuota e la scheda e' quella di prima. Vedi src/nations/damageCurves.js. */
function paintCurves(nation) {
  const el = _host?.querySelector('#wp-nat-curves');
  if (!el) return;
  renderDamageCurves(el, nation).catch(err => {
    console.warn('WarEra+ nations: curve del danno non disegnate:', err.message);
    el.innerHTML = '';
  }).then(() => markIfEmpty(el));
}

/* Giocatori guerra / economia nel tempo: viene dallo storico che il server
   salva già per il "da ieri" del pannello mappa (/mu-playstyle-history),
   quindi indipendente dall'elenco cittadini. Senza storico la sezione resta
   vuota e la scheda è quella di prima. Vedi src/nations/playstyleTrend.js. */
function paintTrend(nation) {
  const el = _host?.querySelector('#wp-nat-trend');
  if (!el) return;
  renderPlaystyleTrend(el, nation).catch(err => {
    console.warn('WarEra+ nations: andamento guerra/eco non disegnato:', err.message);
    el.innerHTML = '';
  });
}

/* Lavoro e tasse: archivio CHIUSO (29 lug - 17 set 2026), nessun poll che
   lo alimenti — vedi src/nations/labourSection.js. Come le curve: se il
   server non ce l'ha, la sezione resta vuota e la scheda e' quella di
   prima. */
function paintLabour(nation) {
  const el = _host?.querySelector('#wp-nat-labour');
  if (!el) return;
  renderLabour(el, nation).catch(err => {
    console.warn('WarEra+ nations: sezione lavoro non disegnata:', err.message);
    el.innerHTML = '';
  }).then(() => markIfEmpty(el));
}

/* Economia e Unità militari: come Lavoro, alla prima apertura della scheda
   (le curve misurano il contenitore, e chi non le apre non scarica
   /donations né la directory delle unità). Gli errori restano dentro la
   scheda: una sezione che si rompe non deve portarsi dietro la pagina. */
function paintEco(nation) {
  const el = _host?.querySelector('#wp-nat-eco');
  if (!el) return;
  renderEco(el, nation).catch(err => {
    console.warn('WarEra+ nations: sezione economia non disegnata:', err.message);
    el.innerHTML = '';
  }).then(() => markIfEmpty(el));
}

function paintMu(nation) {
  const el = _host?.querySelector('#wp-nat-mu');
  if (!el) return;
  renderMuSection(el, nation).catch(err => {
    console.warn('WarEra+ nations: sezione unità non disegnata:', err.message);
    el.innerHTML = '';
  }).then(() => markIfEmpty(el));
}

async function loadCitizens(nation) {
  const data = await fetchCountryCitizens(nation._id);
  if (_nation?._id !== nation._id) return;   // nazione cambiata nel frattempo
  _citizens = data;
  paintCharts();
  paintLevels(nation);
  renderCitizens();
}

function paintCharts() {
  const el = _host?.querySelector('#wp-nat-charts');
  if (!el || !_citizens) return;

  const rows = _citizens.rows;
  const styles = { war: 0, eco: 0, mixed: 0, undecided: 0 };
  for (const c of rows) {
    // Dal server arriva già classificato; dal fallback diretto abbiamo le
    // skill e si classifica qui, con lo stesso identico criterio.
    const mode = c.ps || (c.skills ? classifyPlaystyle(c).mode : null);
    if (mode && styles[mode] != null) styles[mode]++;
  }

  const styleDonut = donutHtml({
    title: natT('playstyle'),
    slices: [
      { label: natT('war'), value: styles.war, color: '#e5484d' },
      { label: natT('eco'), value: styles.eco, color: '#3fb950' },
      { label: natT('mixed'), value: styles.mixed, color: '#e3b341' },
      { label: natT('undecided'), value: styles.undecided, color: '#6e7681' },
    ],
    totalFmt: v => String(v),
  });

  const top = rows.slice().sort((a, b) => (b.wk || 0) - (a.wk || 0)).slice(0, 10);
  const topBars = barsHtml({
    title: natT('weekly'),
    rows: top.map(c => ({ label: c.u || '—', value: c.wk || 0 })),
  });

  el.innerHTML = styleDonut + topBars;
}

/* Livelli × stile di gioco: stessa materia della ciambella qui sopra,
   incrociata con il livello. Vive in un modulo suo (comandi, confronto fra
   nazioni, storia sua) — qui si passa solo quello che è già stato
   scaricato. Vedi src/nations/levelPlaystyle.js. */
function paintLevels(nation) {
  const el = _host?.querySelector('#wp-nat-levels');
  if (!el || !_citizens) return;
  renderLevelPlaystyle(el, nation, _citizens);
}

/* Età del dato. Il server risolve i cittadini a fette (vedi
   REFRESH_WINDOW_MS nel cache-server): righe diverse sono state scattate in
   momenti diversi, e finché una riga non viene riscattata i suoi numeri
   restano quelli di allora — compreso il danno settimanale, che il gioco
   azzera ogni settimana. Si dichiara quindi la MEDIANA dell'età, con
   l'estremo più vecchio nel tooltip: nascondere questa differenza fa
   sembrare "sbagliata" una classifica che è solo vecchia. */
function freshnessHtml(rows) {
  const stamps = rows.map(r => r.ts).filter(Boolean).sort((a, b) => a - b);
  if (!stamps.length) return '';
  const median = stamps[Math.floor(stamps.length / 2)];
  const oldest = stamps[0];
  const title = `${natT('oldestRow')} ${fmtRelative(new Date(oldest).toISOString())}`;
  return ` <span class="wp-nat-fresh" title="${escapeHtml(title)}">· ${escapeHtml(natT('updated'))} ${escapeHtml(fmtRelative(new Date(median).toISOString()))}</span>`;
}

function renderCitizens() {
  const listEl = _host?.querySelector('#wp-nat-citizen-list');
  const countEl = _host?.querySelector('#wp-nat-citizen-count');
  if (!listEl || !_citizens) return;

  const { rows, total, known, partial } = _citizens;
  const tabN = _host?.querySelector('#wp-nat-dtab-cit');
  if (tabN) tabN.textContent = rows.length ? String(rows.length) : '';
  if (countEl) {
    const base = total
      ? `${known} ${natT('citizensKnown')} ${natT('of')} ${total}`
      : String(rows.length);
    countEl.innerHTML = `${escapeHtml(base)}${freshnessHtml(rows)}`;
  }

  if (!rows.length) {
    listEl.innerHTML = `<div class="wp-nat-empty">${escapeHtml(natT('citizensEmpty'))}</div>`;
    return;
  }

  const sorted = sortCitizens(rows);
  // Primi CIT_TOP secondo l'ordinamento scelto: si ordina l'elenco INTERO
  // e poi si taglia, quindi "i 50 più ricchi" sono davvero quelli.
  const shown = _citAll ? sorted : sorted.slice(0, CIT_TOP);
  const more = sorted.length > CIT_TOP
    ? `<button type="button" class="wp-nat-more" id="wp-nat-cit-more">${escapeHtml(
        (_citAll ? natT('showTopCitizens') : natT('showAllCitizens'))
          .replace('{n}', String(_citAll ? CIT_TOP : sorted.length)))}</button>`
    : '';

  const notice = partial ? `<p class="wp-nat-notice">${escapeHtml(natT('citizensPartial'))}</p>` : '';
  listEl.innerHTML = notice + (_view === 'cards'
    ? `<div class="wp-nat-citizen-grid">${shown.map(citizenCard).join('')}</div>`
    : citizenTable(shown)) + more;

  listEl.querySelectorAll('.wp-nat-cth-btn[data-sort]').forEach(btn => {
    btn.addEventListener('click', () => sortByHeader(btn.dataset.sort));
  });
  // WarEra+: un clic su un cittadino apre il suo RIEPILOGO (sezione
  // Giocatori) invece del profilo sul sito del gioco, che resta il link
  // vero della riga: Ctrl/Cmd/clic centrale lo aprono ancora in una scheda
  // nuova. onclick e non addEventListener: listEl sopravvive ai ridisegni
  // e un listener per giro si moltiplicherebbe.
  listEl.onclick = (e) => {
    const a = e.target.closest('a[data-player]');
    if (!a || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    import('../app/playersOverlay.js').then(m => m.openPlayersView(a.dataset.player)).catch(() => window.open(a.href, '_blank', 'noopener'));
  };
  listEl.querySelector('#wp-nat-cit-more')?.addEventListener('click', () => {
    _citAll = !_citAll;
    renderCitizens();
  });
}

// `sort` = chiave in CITIZEN_SORTS: le colonne che ce l'hanno diventano
// intestazioni cliccabili. Anche lo stile di gioco (2026-11-13: «tutte le
// colonne ordinabili»): raggruppa per categoria, non è una scala.
const CITIZEN_COLS = [
  { label: 'citizen',  sort: 'u' },
  { label: 'level',    num: true, sort: 'lv',   get: c => c.lv ?? '—' },
  // Colonna del prestigio: la stellina esce dal nome e viene qui, cosi' ha
  // un'intestazione cliccabile come le altre e non compare due volte sulla
  // stessa riga. Nelle CARD, che non hanno colonne, resta accanto al nome.
  { label: 'prestigeShort', head: '★', titleKey: 'prestige', num: true, sort: 'pr', get: c => prestigeStar(c) || '—' },
  { label: 'mrank',    num: true, sort: 'mr',   get: c => c.mr ?? '—' },
  { label: 'playstyle', sort: 'ps', get: c => psPill(c) },
  { label: 'weekly',   num: true, sort: 'wk',   get: c => fmtCompact(c.wk || 0), cls: 'wk' },
  { label: 'total',    num: true, sort: 'dmg',  get: c => fmtCompact(c.dmg || 0) },
  { label: 'wealth',   num: true, sort: 'w',    get: c => amount(c.w || 0), cls: 'money' },
  { label: 'bounty',   num: true, sort: 'b',    get: c => amount(c.b || 0) },
  { label: 'lastSeen', num: true, sort: 'seen', get: c => (c.seen ? fmtRelative(new Date(c.seen).toISOString()) : '—'), cls: 'when' },
];

/* Prestigio: una stellina viola accanto al nome. Serve perché il prestigio
   AZZERA il livello — un livello 29 che ha già fatto un giro completo e un
   livello 29 appena arrivato hanno lo stesso numero in colonna e non sono la
   stessa persona. Il livello del prestigio è nel titolo (oggi è sempre 1,
   ma il campo è un contatore e prima o poi qualcuno farà il secondo).

   Vuoto quando il dato non c'è: `pr` arriva null dalle righe risolte dal
   server prima che questo campo esistesse (vedi citizenStats nel
   cache-server), e "nessuna stellina" è la lettura giusta anche lì —
   sbagliata solo per le poche ore che servono al refresh. */
function prestigeStar(c) {
  const n = Number(c.pr) || 0;
  if (n <= 0) return '';
  const label = n > 1 ? `${natT('prestige')} ×${n}` : natT('prestige');
  return `<span class="wp-nat-prestige" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}">★${n > 1 ? n : ''}</span>`;
}

function psPill(c) {
  const mode = c.ps || (c.skills ? classifyPlaystyle(c).mode : null);
  if (!mode) return '—';
  return `<span class="wp-nat-ps wp-nat-ps-${mode}">${escapeHtml(natT(mode === 'war' ? 'war' : mode === 'eco' ? 'eco' : mode === 'mixed' ? 'mixed' : 'undecided'))}</span>`;
}

function sortCitizens(rows) {
  const s = CITIZEN_SORTS.find(o => o.key === _sort) || CITIZEN_SORTS[0];
  // Il testo si legge in ordine alfabetico: per il nome il verso "naturale"
  // (primo clic) è A→Z, per i numeri è dal più grande.
  const dir = s.text ? -_sortDir : _sortDir;
  return rows.slice().sort((a, b) => {
    const r = s.text
      ? String(s.get(a)).localeCompare(String(s.get(b)), undefined, { sensitivity: 'base' }) * dir
      : (s.get(a) - s.get(b)) * dir;
    if (r || !s.then) return r;
    // Il pareggio segue lo stesso verso del criterio principale, altrimenti
    // invertendo la colonna la seconda chiave resterebbe girata al contrario.
    return ((s.then(a) || 0) - (s.then(b) || 0)) * dir;
  });
}

/** Clic su un'intestazione: nuova colonna = si riparte dal verso
 *  naturale, stessa colonna = si inverte. Il selettore resta sincronizzato,
 *  così i due comandi non raccontano due ordinamenti diversi. */
function sortByHeader(key) {
  if (_sort === key) _sortDir = -_sortDir;
  else { _sort = key; _sortDir = -1; }
  const sel = _host?.querySelector('#wp-nat-citizen-sort');
  if (sel) sel.value = _sort;
  renderCitizens();
}

function citizenTable(rows) {
  // `head` = intestazione corta al posto dell'etichetta per esteso (oggi solo
  // il prestigio), `titleKey` = spiegazione nel tooltip di quella colonna.
  const head = CITIZEN_COLS.map(c => {
    const txt = c.head || escapeHtml(natT(c.label));
    const ttl = c.titleKey ? ` title="${escapeHtml(natT(c.titleKey))}"` : '';
    return c.sort
      ? `<button type="button" class="wp-nat-cth wp-nat-cth-btn${c.num ? ' wp-nat-num' : ''}${c.sort === _sort ? ' active' : ''}"
               data-sort="${c.sort}" data-dir="${_sortDir}"${ttl}>${txt}</button>`
      : `<span class="wp-nat-cth${c.num ? ' wp-nat-num' : ''}"${ttl}>${txt}</span>`;
  }).join('');

  const body = rows.map(c => `
    <a class="wp-nat-crow" data-player="${escapeHtml(c.id)}" href="${APP_BASE}/user/${encodeURIComponent(c.id)}" target="_blank" rel="noopener noreferrer"
       ${c.ts ? `title="${escapeHtml(`${natT('updated')} ${fmtRelative(new Date(c.ts).toISOString())}`)}"` : ''}>
      <span class="wp-nat-cname">
        ${avatarImg(c.a, c.u || '', 'wp-mu-avatar wp-mu-avatar-xs')}
        <span class="wp-nat-cnick">${escapeHtml(c.u || '—')}</span>
      </span>
      ${CITIZEN_COLS.slice(1).map(col => `<span class="${col.num ? 'wp-nat-num ' : ''}${col.cls || ''}${col.num && col.sort === _sort ? ' is-sorted' : ''}">${col.get(c)}</span>`).join('')}
    </a>`).join('');

  return `${scrollHintHtml(900)}<div class="wp-nat-ctable-wrap"><div class="wp-nat-ctable">
    <div class="wp-nat-cthead">${head}</div>
    ${body}
  </div></div>`;
}

function citizenCard(c) {
  const cell = (label, value, cls = '') => `
    <div class="wp-nat-ccell">
      <span class="wp-nat-ccell-k">${escapeHtml(label)}</span>
      <span class="wp-nat-ccell-v ${cls}">${value}</span>
    </div>`;

  return `
    <a class="wp-nat-ccard" data-player="${escapeHtml(c.id)}" href="${APP_BASE}/user/${encodeURIComponent(c.id)}" target="_blank" rel="noopener noreferrer">
      <div class="wp-nat-ccard-top">
        ${avatarImg(c.a, c.u || '', 'wp-mu-avatar wp-mu-avatar-sm')}
        <div class="wp-nat-ccard-main">
          <span class="wp-nat-ccard-name"><span class="wp-nat-cnick">${escapeHtml(c.u || '—')}</span>${prestigeStar(c)}</span>
          <span class="wp-nat-ccard-sub">${escapeHtml(natT('level'))} ${c.lv ?? '—'} · ${escapeHtml(natT('mrank'))} ${c.mr ?? '—'}</span>
        </div>
        ${psPill(c)}
      </div>
      <div class="wp-nat-ccard-stats">
        ${cell(natT('weekly'), escapeHtml(fmtCompact(c.wk || 0)), 'wk')}
        ${cell(natT('total'), escapeHtml(fmtCompact(c.dmg || 0)))}
        ${cell(natT('wealth'), escapeHtml(amount(c.w || 0)), 'money')}
        ${cell(natT('bounty'), escapeHtml(amount(c.b || 0)))}
        ${cell(natT('lastSeen'), c.seen ? escapeHtml(fmtRelative(new Date(c.seen).toISOString())) : '—', 'when')}
      </div>
    </a>`;
}
