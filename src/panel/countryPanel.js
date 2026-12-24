/* ══════════════════════════════════════════════════════════════
   WarEra+ — Pannello laterale nazione
   ------------------------------------------------------------------
   Componente NUOVO (non esiste in Political né in Diplomacy).
   Si aggancia al click sul layer 'regions-fill' della mappa,
   esattamente come fa nationTooltip.js (stesso layer, stesso modo
   di estrarre l'id nazione), ma senza modificare quel file: sono
   due listener indipendenti sullo stesso evento MapLibre, che
   MapLibre supporta nativamente in parallelo.

   Tutti i dati mostrati vengono da state (già popolato da
   diplomacy/main.js: refreshData()) — zero fetch aggiuntive.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { productionInfo, revenueOf } from '../diplomacy/productionHeatmap.js';
import { activeEthics, fetchCountryEthics } from '../diplomacy/countryEthics.js';
import {
  getAllianceAllies, getDefensivePactAllies,
  getBlocMemberIds, getBlocWarTargets, getBlocExternalDefensivePacts, getBlocRelations,
} from '../diplomacy/diplomacy.js';
import { escapeHtml, fmtNumber, withAlpha } from '../diplomacy/utils.js';
import { openPoliticalView } from '../app/politicalOverlay.js';
import { renderParliamentChart, renderParliamentSeats, renderParliamentAvatars, fetchGroupSeatsData, fetchGroupUserData, hasParliamentSeatsCached } from './parliamentChart.js';
import { initPanelResize } from './panelResize.js';
import { t } from '../shared/i18n.js';
import { lT } from '../diplomacy/legendI18n.js';
import { trackEvent } from '../shared/analytics.js';
import { highlightOnMap } from '../diplomacy/nationTooltip.js';
import '../styles/viewPanel.css';
import { isPinned, togglePin } from '../app/pins.js';
import { ensureDailyDamage, sumCountryDamageToday, dailyDamageLabel } from '../shared/dailyDamage.js';
import { allianceDamageBonus, formatBonus, isPenalty, curveTooltip } from '../shared/allianceBonus.js';
import { govIncomeModel, GOV_NEUTRAL_TYPES } from '../shared/govIncome.js';
import { fetchStrategic } from '../shared/strategicResources.js';
// getFlagUrl/getNationCode vivevano qui: spostate in nationFlag.js perche'
// le usa anche viewOverview.js (import circolare, altrimenti).
import { getFlagUrl, getNationCode } from './nationFlag.js';
import { buildViewOverviewHtml, hasViewOverview, trendDaysLabel } from './viewOverview.js';
// WarEra+ — il blocco "sotto osservazione" in cima al pannello (sfera e
// proxy, guerra/eco, chi entra e chi esce). Vedi il blocco in testa a
// nationWatch.js per il perché sta in CIMA e non in fondo.
import { nationWatchHtml, paintNationWatch, wireNationWatch, refreshSphereWatch } from './nationWatch.js';
// WarEra+ radar dei proxy: le sfere mostrate sono solo le sue (il CSV è stato tolto).
import { mergedSphereGroups, proxiesOfPrimary, isSpherePrimary, patronOf, runRadar, isRadarReady, MAP_THRESHOLD } from '../proxy/radar.js';
import { IS_WALLPAPER } from '../shared/wallpaper.js';
import { syncBack, dropBack } from '../app/backNav.js';

// Stella di pin per l'intestazione del pannello (nazione o alleanza).
function pinStarHtml(type, id) {
  const on = isPinned(type, id);
  return `<button class="wp-panel-pin${on ? ' pinned' : ''}" id="wp-panel-pin"
            data-pin-type="${type}" data-pin-id="${id}"
            title="${on ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}"
            aria-label="Preferiti">${on ? '★' : '☆'}</button>`;
}
function wirePinStar() {
  const btn = document.getElementById('wp-panel-pin');
  if (!btn) return;
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    const type = btn.dataset.pinType;
    const id = btn.dataset.pinId;
    const on = togglePin(type, id);
    btn.classList.toggle('pinned', on);
    btn.textContent = on ? '★' : '☆';
    btn.title = on ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti';
    trackEvent('pin-toggle', { type, id, pinned: on, source: 'panel' });
  });
}

// WarEra+: quante alleate dirette si vedono prima del bottone "+ N altre".
// Le restanti sono già nel DOM (nascoste), quindi aprirle non costa nulla.
const ALLIES_PREVIEW = 6;

let panelEl, contentEl, closeBtn;
let currentNationId = null;
let currentBlocId = null;

/* ── Pannello a comparsa su mobile (WarEra+) ──
   Su telefono il pannello è largo quanto lo schermo: aperto da solo copre
   la mappa, che è il motivo per cui si sta guardando una vista. Per nazione
   e alleanza il ripiego era già il tooltip leggero (nationTooltip.js); per
   la sfera, che di tooltip non ne ha, si mostra invece una linguetta in
   basso "Vedi dettagli": il contenuto è già disegnato e pronto, la
   linguetta si limita a farlo scorrere dentro.

   Larghezza sola, non 'ontouchstart': un portatile touch resta un desktop
   (stessa correzione già fatta in diplomacy/ui.js per la legenda). */
function isMobileView() {
  return window.innerWidth <= 768;
}

/* WarEra+ sfondo: entrando in una vista il riepilogo resta dietro la
   linguetta anche su desktop. Lo sfondo cambia vista da solo (rotazione)
   e un pannello che si riapre ogni dieci minuti coprirebbe la mappa, che
   è il motivo per cui uno se la mette come sfondo. Vale solo per le
   aperture AUTOMATICHE: un clic su una nazione o una sfera apre come
   sempre. */
function keepOverviewClosed() {
  return isMobileView() || IS_WALLPAPER;
}

let peekEl = null;
function ensurePeekEl() {
  if (peekEl) return peekEl;
  peekEl = document.createElement('button');
  peekEl.type = 'button';
  peekEl.id = 'wp-panel-peek';
  peekEl.className = 'wp-panel-peek';
  peekEl.hidden = true;
  peekEl.addEventListener('click', () => {
    hidePanelPeek();
    openPanelNow();
  });
  document.body.appendChild(peekEl);
  return peekEl;
}

function showPanelPeek(title) {
  const el = ensurePeekEl();
  el.innerHTML = `<span class="wp-panel-peek-title">${escapeHtml(title)}</span>
                  <span class="wp-panel-peek-cta">${t('see_details')} ›</span>`;
  el.hidden = false;
  syncPanelBack();
}

function hidePanelPeek() {
  if (peekEl) peekEl.hidden = true;
}

function openPanelNow() {
  panelEl.classList.add('open');
  panelEl.setAttribute('aria-hidden', 'false');
  document.body.classList.add('wp-panel-open');
  updateBackBar();
  syncPanelBack();
}

/* ── Tasto Indietro del browser/telefono (WarEra+, vedi app/backNav.js) ──
   Il pannello è un livello solo quando mostra una SELEZIONE (nazione,
   alleanza, sfera). Il riepilogo che si apre da solo entrando in una vista
   mappa appartiene alla vista: lì Indietro esce dalla vista in un colpo,
   e il riepilogo si chiude con lei — non servono due pressioni.
   Indietro fa la stessa risalita della barra "Indietro" mobile. */
function panelHasSelection() {
  return !!(currentNationId || currentBlocId || currentSphereId);
}
function panelShown() {
  return !!panelEl?.classList.contains('open') || (!!peekEl && !peekEl.hidden);
}
function syncPanelBack() {
  // Nel link: la selezione del pannello (?country= / ?alliance= / ?sphere=).
  const params = currentSphereId ? { sphere: currentSphereId }
    : currentBlocId ? { alliance: currentBlocId }
    : { country: currentNationId };
  syncBack('panel', panelHasSelection(), onPanelBack, () => panelShown() && panelHasSelection(), params);
}
function onPanelBack() {
  if (panelEl.classList.contains('open')) panelGoBack('browser-back');
  else closePanel(); // solo la linguetta "Vedi dettagli" (mobile)
  // Risalendo al riepilogo la selezione non c'è più e il livello cade;
  // dalla sfera al riepilogo delle sfere idem.
  if (panelShown()) syncPanelBack();
}

/** Un livello su: dal dettaglio di una sfera al riepilogo delle sfere, dal
 *  dettaglio di una nazione/alleanza al riepilogo della vista da cui si
 *  era arrivati; altrimenti si chiude il pannello. */
function panelGoBack(via) {
  if (currentSphereId) { renderSphereOverviewPanel(); return; }
  // Stessa risalita di un livello per le altre viste: dal dettaglio di
  // una nazione/alleanza si torna al riepilogo della vista che si stava
  // guardando, non alla mappa nuda.
  if (overviewOrigin && (currentNationId || currentBlocId)) {
    renderViewOverviewPanel(overviewOrigin);
    return;
  }
  trackEvent('nation-panel-close', { via });
  closePanel();
}

/* ── Barra "Indietro" in cima al pannello (WarEra+, solo mobile) ──
   Su telefono il pannello copre tutto lo schermo e l'unica via d'uscita era
   la ✕ da 32px in alto a destra — piccola, e nel posto dove su mobile non
   si cerca. Qui c'è una barra piena in cima, appiccicata mentre si scorre,
   con la stessa idea del "← Torna alla mappa" delle altre sotto-viste.

   Dove porta dipende da dov'è: dal dettaglio di una sfera si risale al
   riepilogo delle sfere (che è il livello sopra), da tutto il resto si
   chiude il pannello e si torna alla mappa. Su desktop non compare: lì il
   pannello è una sidebar e la mappa è già visibile accanto. */
let backBarEl = null, backLabelEl = null;
function ensureBackBar() {
  if (backBarEl || !panelEl) return;
  backBarEl = document.createElement('div');
  backBarEl.id = 'wp-panel-back';
  backBarEl.className = 'wp-panel-back';

  // La ✕ originale (#wp-panel-close) è in posizione assoluta in cima al
  // pannello: una barra a tutta larghezza le finirebbe sopra e sparirebbe
  // (segnalato dall'utente). Su mobile quindi la ✕ NON resta dietro la
  // barra ma ci entra dentro, a destra — un solo posto per uscire, dove
  // entrambe le abitudini (freccia a sinistra, croce a destra) funzionano.
  backLabelEl = document.createElement('button');
  backLabelEl.type = 'button';
  backLabelEl.className = 'wp-panel-back-btn';
  backLabelEl.addEventListener('click', () => panelGoBack('mobile-back'));

  const closeInBar = document.createElement('button');
  closeInBar.type = 'button';
  closeInBar.className = 'wp-panel-back-close';
  closeInBar.setAttribute('aria-label', 'Close');
  closeInBar.textContent = '✕';
  closeInBar.addEventListener('click', () => {
    trackEvent('nation-panel-close', { via: 'mobile-x' });
    closePanel();
  });

  backBarEl.appendChild(backLabelEl);
  backBarEl.appendChild(closeInBar);
  panelEl.insertBefore(backBarEl, panelEl.firstChild);
}

function updateBackBar() {
  if (!backLabelEl) return;
  // back_to_map porta già la freccia dentro la traduzione, sphere_all_label no.
  const upToOverview = overviewOrigin && (currentNationId || currentBlocId);
  backLabelEl.textContent = currentSphereId ? `← ${t('sphere_all_label')}`
    : upToOverview ? `← ${t('vo_back_to_overview')}`
    : t('back_to_map');
}

function fmt(n) {
  if (n == null || isNaN(n)) return '—';
  return fmtNumber(n);
}


/* ── Danno di oggi nel pannello (WarEra+) ──
   Il cumulato settimanale dice quanto si è picchiato in una settimana, ma
   la domanda di chi guarda una nazione o un'alleanza durante una guerra è
   quasi sempre "oggi quanto stanno spingendo": è quella la cifra che si
   muove. Il conto (e i suoi casi limite) sta in src/shared/dailyDamage.js.

   La casella si disegna VUOTA e si riempie quando lo scatto arriva dal
   server di cache: il resto del pannello viene tutto da `state` ed è già
   pronto, non deve aspettare una richiesta di rete per comparire. Se il
   server non ha il dato, la casella resta nascosta e il pannello è quello
   di prima. */
/* ── Cittadini (WarEra+) ──
   La casella "popolazione" mostra `rankings.countryActivePopulation`, cioè
   gli ATTIVI: è il numero che il gioco mette in classifica, non quanti
   cittadini ha davvero il paese. Il censimento del server
   (server/warera-cache-server.js: pollCitizens, che pagina
   user.getUsersByCountry) dà quello vero — misurato, gli iscritti sono
   ~1,07 volte gli attivi — più quanti si sono registrati oggi.

   Come per il danno di oggi la casella nasce vuota e si riempie quando la
   risposta arriva: il resto del pannello viene da `state` ed è già pronto.

   Dal 2026-09-29 (richiesta dell'utente) il numero è quello dei cittadini
   di LIVELLO 10 O PIÙ (`n10`, più chi ha fatto il prestigio, che azzera il
   livello): sotto il 10 ci sono soprattutto account appena aperti o
   abbandonati, e gonfiano le nazioni che ne raccolgono tanti — la stessa
   trappola di `currentPopulation`. Il totale resta sotto, in piccolo: sono
   i cittadini ATTIVI, perché il censimento del gioco elenca solo quelli
   (3 giorni offline e si esce dall'elenco, vedi pollCitizens). Un server che non manda ancora `n10` = niente casella, mai
   il totale spacciato per i 10+. */
function citizensStatHtml() {
  return `<div class="wp-stat" id="wp-stat-citizens" hidden>
    <div class="wp-stat-label">${t('citizens_label')}</div>
    <div class="wp-stat-value" id="wp-stat-citizens-value">—</div>
    <div class="wp-stat-sub" id="wp-stat-citizens-new"></div>
  </div>`;
}

/** Riempie la casella sommando le nazioni date (una sola per il pannello
 *  nazione, tutti i membri per alleanza e sfera). */
function paintCitizens(nationIds, stillCurrent) {
  import('../diplomacy/cacheClient.js')
    .then(m => m.fetchCitizensViaCache())
    .then(byCountry => {
      if (!byCountry || !stillCurrent()) return;
      let n10 = 0, all = 0, found = 0;
      for (const id of nationIds) {
        const row = byCountry[id];
        if (!row || row.n10 == null) continue;
        found++; n10 += row.n10; all += row.n || 0;
      }
      if (!found) return;
      const box = document.getElementById('wp-stat-citizens');
      const value = document.getElementById('wp-stat-citizens-value');
      const sub = document.getElementById('wp-stat-citizens-new');
      if (!box || !value) return;
      value.textContent = fmt(n10);
      if (sub) sub.textContent = t('citizens_total_sub', { n: fmt(all) });
      box.hidden = false;
    })
    .catch(() => { /* niente casella cittadini, nient'altro cambia */ });
}

function dailyDamageStatHtml() {
  return `<div class="wp-stat" id="wp-stat-today" hidden>
    <div class="wp-stat-label">🔥 <span id="wp-stat-today-label"></span></div>
    <div class="wp-stat-value" id="wp-stat-today-value">—</div>
  </div>`;
}

/** Riempie la casella per l'insieme di nazioni dato (una sola per il
 *  pannello nazione, tutti i membri per alleanza e sfera). `stillCurrent`
 *  evita di scrivere su un pannello che nel frattempo è cambiato. */
function paintDailyDamage(nations, stillCurrent) {
  ensureDailyDamage().then(baseline => {
    if (!baseline || !stillCurrent()) return;
    const today = sumCountryDamageToday(nations);
    if (today == null) return; // nessuna delle nazioni era nello scatto
    const box = document.getElementById('wp-stat-today');
    const label = document.getElementById('wp-stat-today-label');
    const value = document.getElementById('wp-stat-today-value');
    if (!box || !label || !value) return;
    label.textContent = dailyDamageLabel(t);
    value.textContent = fmt(today);
    box.hidden = false;
  });
}

/* ══════════════════════════════════════════════════════════════
   Espansione territoriale (saldo regioni)
   ------------------------------------------------------------------
   `rankings.countryRegionDiff` arriva già dentro l'oggetto nazione di
   country.getAllCountries, come gli altri rankings che il pannello legge:
   nessuna fetch in più, nessuna dipendenza dal cache-server.

   Semantica verificata contro region.getRegionsObject (campo `country`
   contro `initialCountry`): è regioni attuali − regioni iniziali.
   Combaciava su 178 nazioni su 180; le due differenze erano di 1 e si
   riallineano al giro di aggiornamento successivo del ranking.

   Il segno va mostrato sempre: "29" da solo non dice se quella nazione
   ha conquistato o perso. Zero resta neutro, senza colore.
   ══════════════════════════════════════════════════════════════ */
function regionDiffStatHtml(v, rank) {
  const label = t('expansion_label');
  if (v == null) {
    return `<div class="wp-stat"><div class="wp-stat-label">${label}</div><div class="wp-stat-value">—</div></div>`;
  }
  const cls = v > 0 ? ' up' : v < 0 ? ' down' : '';
  const txt = v > 0 ? `+${v}` : String(v);
  const title = rank ? ` title="#${rank}"` : '';
  return `<div class="wp-stat"${title}><div class="wp-stat-label">${label}</div><div class="wp-stat-value${cls}">${txt}</div></div>`;
}

/** Espansione di un blocco: somma dei saldi regioni dei membri. Positiva =
 *  l'alleanza ha guadagnato territorio da inizio partita. Nessun rank: le
 *  classifiche di WarEra sono per nazione, non per blocco. */
function blocRegionDiff(members) {
  return members.reduce((s, n) => s + (n?.rankings?.countryRegionDiff?.value || 0), 0);
}

/** Bonus danno d'alleanza (vedi src/shared/allianceBonus.js per la regola e
 *  la verifica contro la schermata di gioco). Il title riporta quota e
 *  sviluppo core: senza quei due numeri il bonus da solo non si spiega. */
function allianceBonusStatHtml(members) {
  const label = t('alliance_bonus_label');
  const b = allianceDamageBonus(members, state.nazioniGlobal);
  if (!b) {
    return `<div class="wp-stat"><div class="wp-stat-label">${label}</div><div class="wp-stat-value">—</div></div>`;
  }
  // Numeri interi e non formattati con fmt(): lo sviluppo core sta sulle
  // migliaia, e "3.0K / 14.9K" perde proprio le cifre che spiegano la quota.
  // Dal ribilanciamento del 1 settembre 2026 il bonus puo' essere una
  // PENALITA': il valore va in rosso e il title spiega la curva in vigore,
  // altrimenti un -12% verde si legge come un guadagno.
  const title = `${b.share.toFixed(2)}% · core dev ${Math.round(b.core)} / ${Math.round(b.world)} — ${curveTooltip()}`;
  const cls = isPenalty(b.bonus) ? 'down' : 'up';
  return `<div class="wp-stat" title="${title}"><div class="wp-stat-label">${label}</div><div class="wp-stat-value ${cls}">${formatBonus(b.bonus)}</div></div>`;
}

/* WarEra+ — bonus produzione dalle risorse strategiche. Nessuna richiesta:
   country.getAllCountries lo porta già, sia come
   `strategicResources.bonuses.productionPercent` sia come classifica
   `countryProductionBonus` (stesso numero). La pastiglia con la posizione
   segue la stessa regola delle altre: compare solo dove il gioco classifica
   davvero. */
function productionBonusStatHtml(nation) {
  // WarEra+ v0.27 — il bonus non c'è più: la stessa casella dice la rendita
  // giornaliera del tesoro, con le voci nel title (vedi productionHeatmap.js).
  if (nation?.income) return revenueStatHtml(nation);
  const info = productionInfo(nation);
  if (!info) {
    return `<div class="wp-stat" id="wp-stat-production"><div class="wp-stat-label">${t('production_bonus_label')}</div><div class="wp-stat-value">—</div></div>`;
  }
  // QUALI risorse, non solo quanto: le icone stanno accanto alla
  // percentuale (una per tipo, col numero solo se le regioni sono più di
  // una), e posizione e bonus sviluppo nel title — stessa economia di
  // spazio di regionDiffStatHtml.
  const bits = [];
  if (info.rank) bits.push(`#${info.rank}`);
  if (info.dev != null) bits.push(`${t('development_label')} +${info.dev}%`);
  bits.push(...info.types.map(x => `${x.icon} ${x.key} ×${x.regions}`));
  const icons = info.types.map(x => `${x.icon}${x.regions > 1 ? x.regions : ''}`).join(' ');
  return `<div class="wp-stat" id="wp-stat-production" title="${bits.join(' · ')}"><div class="wp-stat-label">${t('production_bonus_label')}</div>` +
    `<div class="wp-stat-value up">+${info.bonus}%</div>` +
    (icons ? `<div class="wp-stat-sub">${icons}</div>` : '') +
    `</div>`;
}

function revenueStatHtml(nation) {
  const r = revenueOf(nation);
  if (!r) return `<div class="wp-stat" id="wp-stat-production"><div class="wp-stat-label">${t('revenue_label')}</div><div class="wp-stat-value">—</div></div>`;
  const types = productionInfo(nation)?.types || [];
  const icons = types.map(x => `${x.icon}${x.regions > 1 ? x.regions : ''}`).join(' ');
  const voci = [
    `🏗 ${fmt(r.development)}`,
    r.strategic ? `💎 ${fmt(r.strategic)}` : '',
    `💼 ${fmt(r.employeeTax + r.managerTax)}`,
    r.govType ? `🏛 ${fmt(r.govType)}` : '',
  ].filter(Boolean).join(' · ');
  return `<div class="wp-stat" id="wp-stat-production" title="${voci}"><div class="wp-stat-label">${t('revenue_label')}</div>` +
    `<div class="wp-stat-value">${fmt(r.total)}</div>` +
    (icons ? `<div class="wp-stat-sub">${icons}</div>` : '') +
    `</div>`;
}

/* WarEra+ v0.27 — il tipo di governo prende il posto delle etiche del
   partito al governo: è sulla nazione (`govType`, `dates.govTypeChangedAt`),
   quindi niente richieste. Senza `govType` una nazione v0.27 è ancora
   Provvisoria (le note: "every country starts as Provisional"); un valore
   che non conosciamo si mostra com'è, invece di sparire. Il cambio ha 30
   giorni di attesa dopo la prima scelta. */
const GOV_TYPES = ['provisional', 'republic', 'nationalistState', 'homelandFront', 'federation', 'plutocracy', 'autocracy', 'mercenaryState'];
const GOV_ICONS = { provisional: '⏳', republic: '🏛️', nationalistState: '🦅', homelandFront: '🛡️', federation: '🤝', plutocracy: '💰', autocracy: '👑', mercenaryState: '⚔️' };
const GOV_COOLDOWN_MS = 30 * 864e5;

function govTypeHtml(nation) {
  const type = nation.govType || 'provisional';
  const known = GOV_TYPES.includes(type);
  const name = known ? t('gov_' + type) : type.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase());
  const lang = (localStorage.getItem('we_lang') || navigator.language || 'en').slice(0, 2);
  const day = (ms) => new Date(ms).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  const changed = Date.parse(nation.dates?.govTypeChangedAt) || 0;
  const unlock = changed ? changed + GOV_COOLDOWN_MS : 0;
  const meta = [
    changed && type !== 'provisional' ? t('gov_since', { d: day(changed) }) : '',
    unlock > Date.now() ? t('gov_locked', { d: day(unlock) }) : '',
  ].filter(Boolean).join(' · ');
  return `
    <div class="wp-panel-section-title">${t('gov_title')}</div>
    <div class="wp-eth-box">
      <div class="wp-eth-party">${GOV_ICONS[type] || '🏛️'} ${escapeHtml(name)}</div>
      ${known ? `<div class="wp-eth-spec">${escapeHtml(t('govd_' + type))}</div>` : ''}
      ${meta ? `<div class="wp-eth-spec">${escapeHtml(meta)}</div>` : ''}
    </div>`;
}

/* WarEra+ v0.27 — quanto renderebbe ogni tipo di governo, e quante tasse
   servono perché la Plutocrazia batta la Repubblica. Il calcolo (e le sue
   regole, prese dalle note e verificate sui dati) sta in
   src/shared/govIncome.js; qui solo il disegno. Senza regioni in memoria
   la sezione non c'è: il pannello resta quello di prima. */
function govCompareHtml(nation) {
  const m = govIncomeModel(nation, state.regionData);
  if (!m) return '';
  const name = (type) => t('gov_' + type);
  // Cifre intere e non fmt(): "+1.0K" contro "+1.1K" nasconde proprio la
  // differenza che la tabella esiste per mostrare.
  const int = (v) => Math.round(v).toLocaleString();
  const signed = (v) => {
    const r = Math.round(v);
    return r > 0 ? `+${int(r)}` : r < 0 ? `−${int(-r)}` : '0';
  };
  const cls = (v) => (Math.round(v) > 0 ? ' up' : Math.round(v) < 0 ? ' down' : '');

  const rows = m.rows.map(r => `
    <tr class="${r.isCurrent ? 'wp-govinc-now' : ''}${r.best ? ' wp-govinc-best' : ''}">
      <td>${GOV_ICONS[r.type]} ${escapeHtml(name(r.type))}${r.isCurrent ? ` <span class="wp-govinc-tag">${t('govc_now')}</span>` : ''}${r.best ? ` <span class="wp-govinc-tag wp-govinc-tag-best">${t('govc_best')}</span>` : ''}${r.check === 'mismatch' ? ` <span class="wp-govinc-warn" title="${escapeHtml(t('govc_rule_changed'))}">⚠️</span>` : ''}</td>
      <td class="wp-govinc-num${cls(r.effect)}">${signed(r.effect)}</td>
      <td class="wp-govinc-num${cls(r.vsNow)}">${r.isCurrent ? '—' : signed(r.vsNow)}</td>
    </tr>`).join('');

  const neutral = GOV_NEUTRAL_TYPES.map(name).join(', ');

  // Barra della soglia: tasse di oggi (pallino) contro tasse che servono
  // (tacca). Scala sul più grande dei due, con un po' di margine.
  const p = m.pluto;
  let pluto;
  if (p.free) {
    pluto = `<div class="wp-eth-spec">${escapeHtml(t('govc_pluto_free'))}</div>`;
  } else {
    const max = Math.max(p.threshold, p.tax) * 1.15 || 1;
    const pct = (v) => Math.min(100, (v / max) * 100).toFixed(1);
    pluto = `
      <div class="wp-govinc-bar" role="img" aria-label="${escapeHtml(t(p.reached ? 'govc_pluto_reached' : 'govc_pluto_need', { x: int(p.threshold), y: int(p.tax) }))}">
        <div class="wp-govinc-bar-fill${p.reached ? ' reached' : ''}" style="width:${pct(p.tax)}%"></div>
        <div class="wp-govinc-bar-mark" style="left:${pct(p.threshold)}%"></div>
      </div>
      <div class="wp-eth-spec">${escapeHtml(t(p.reached ? 'govc_pluto_reached' : 'govc_pluto_need', { x: int(p.threshold), y: int(p.tax) }))}</div>`;
  }

  const conq = m.conquered.count
    ? `<div class="wp-eth-spec">${escapeHtml(t('govc_conq_note', { n: m.conquered.count, x: int(m.conquered.dev) }))}</div>`
    : '';

  return `
    <div class="wp-panel-section-title">${t('govc_title')}</div>
    <div class="wp-eth-box wp-govinc-box">
      <table class="wp-govinc-table">
        <thead><tr><th></th><th>${t('govc_vs_none')}</th><th>${t('govc_vs_now')}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <div class="wp-eth-spec">${escapeHtml(t('govc_neutral', { types: neutral }))}</div>
      ${conq}
      <div class="wp-govinc-sub">${t('govc_pluto_title')}</div>
      ${pluto}
      <div class="wp-eth-spec wp-govinc-note">${escapeHtml(t('govc_note'))}</div>
    </div>`;
}

function buildPanelHtml(nation) {
  const code = getNationCode(nation._id, nation);
  const flagUrl = getFlagUrl(code);

  const pop = nation?.rankings?.countryActivePopulation?.value || 0;
  const wealth = nation?.rankings?.countryWealth?.value ?? nation.money ?? 0;
  const dmg = nation?.rankings?.weeklyCountryDamages?.value || 0;
  const dev = nation?.rankings?.countryDevelopment?.value;
  const wars = nation?.warsWith?.length || 0;

  const allies = getAllianceAllies(nation._id);
  const defensivePacts = getDefensivePactAllies(nation._id);
  const dipl = state.diplomacyData.get(nation._id);
  let swornEnemyName = '';
  if (dipl?.swornEnemy) {
    const enemy = state.nationMap.get(dipl.swornEnemy);
    if (enemy) swornEnemyName = enemy.name;
  }

  const blocColor = state.blocColorMap.get(nation._id);
  const blocInfo = blocColor ? state.externalBlocsInfo.find(b => b.color === blocColor) : null;

  return `
    <div class="wp-panel-header">
      ${flagUrl
        ? `<img class="wp-panel-flag" src="${flagUrl}" alt="" onerror="this.style.display='none'">`
        : ''}
      <div>
        <div class="wp-panel-name">${escapeHtml(nation.name)}</div>
        ${blocInfo ? `<span class="wp-panel-bloc" style="background:${withAlpha(blocInfo.color, .13)};color:${blocInfo.color}">${escapeHtml(blocInfo.name)}</span>` : ''}
      </div>
      ${pinStarHtml('nation', nation._id)}
    </div>

    <div class="wp-political-actions" role="group" aria-label="${t('explore_political_title')}">
      <button class="wp-political-action-btn" id="wp-open-elections-btn">
        <span class="wp-political-action-icon">🗳️</span>${t('elections_btn')}
      </button>
      <button class="wp-political-action-btn" id="wp-open-senate-btn">
        <span class="wp-political-action-icon">🏛️</span>${t('senate_btn')}
      </button>
      <button class="wp-political-action-btn" id="wp-open-stats-btn">
        <span class="wp-political-action-icon">📊</span>${t('nation_stats_btn')}
      </button>
    </div>

    ${nationWatchHtml(nation._id)}

    <div class="wp-panel-section-title">${t('parliament_government')}</div>
    <div class="wp-parliament-embed" id="wp-parliament-container">
      <div class="wp-parliament-loading">${t('loading_parliament')}</div>
    </div>

    <div class="wp-panel-grid">
      <div class="wp-stat"><div class="wp-stat-label">${t('population_label')}</div><div class="wp-stat-value">${fmt(pop)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('wealth_label')}</div><div class="wp-stat-value">${fmt(wealth)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('weekly_damage_label')}</div><div class="wp-stat-value">${fmt(dmg)}</div></div>
      ${citizensStatHtml()}
      ${dailyDamageStatHtml()}
      <div class="wp-stat"><div class="wp-stat-label">${t('development_label')}</div><div class="wp-stat-value">${dev != null ? dev.toFixed(1) : '—'}</div></div>
      ${regionDiffStatHtml(nation?.rankings?.countryRegionDiff?.value, nation?.rankings?.countryRegionDiff?.rank)}
      <div class="wp-stat"><div class="wp-stat-label">${t('defensive_pacts_label')}</div><div class="wp-stat-value">${defensivePacts.length}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('active_wars_label')}</div><div class="wp-stat-value">${wars}</div></div>
      ${productionBonusStatHtml(nation)}
    </div>

    <div id="wp-panel-ethics"></div>
    <div id="wp-panel-strategic"></div>

    ${swornEnemyName ? `
      <div class="wp-panel-section-title">${t('sworn_enemy_label')}</div>
      <div class="wp-panel-row"><span>⚡ ${escapeHtml(swornEnemyName)}</span></div>
    ` : ''}

    ${allies.length ? `
      <div class="wp-panel-section-title">${t('direct_allies_label')} (${allies.length})</div>
      <div id="wp-allies-list">
        ${allies.map((id, i) => {
          const a = state.nationMap.get(id);
          // WarEra+: le alleate oltre la sesta sono nel DOM ma nascoste
          // (classe wp-panel-row-extra) — il bottone "+ N altre" qui sotto
          // le scopre senza rifetch e senza ricostruire il pannello.
          return a ? `<div class="wp-panel-row${i >= ALLIES_PREVIEW ? ' wp-panel-row-extra' : ''}"><span>${escapeHtml(a.name)}</span></div>` : '';
        }).join('')}
      </div>
      ${allies.length > ALLIES_PREVIEW ? `<button type="button" class="wp-panel-more" id="wp-allies-more" aria-expanded="false" aria-controls="wp-allies-list">${t('plus_others', { n: allies.length - ALLIES_PREVIEW })} <span class="wp-panel-more-caret">▾</span></button>` : ''}
    ` : ''}
  `;
}

/* WarEra+ 2026-11-08 — risorse strategiche: dal 7 novembre non pagano più
   soldi ma danno abilità a ogni cittadino, condivise nell'alleanza (regole
   e fonti in src/shared/strategicResources.js). Una richiesta pubblica
   (api6) quando il pannello si apre, col calcolo locale come ripiego: il
   pannello resta quello di prima se non arriva niente. */
function strategicHtml(s) {
  // Tutte e sei, anche a zero copie: "cosa ci manca" è metà della risposta.
  const rows = s.rows;
  const any = rows.some(r => r.copies > 0);
  const who = s.allianceId && s.countryIds.length > 1
    ? t('sr_alliance', { n: s.countryIds.length })
    : t('sr_solo');
  if (!any) {
    return `<div class="wp-panel-section-title">${t('sr_title')}</div>
      <div class="wp-eth-box"><div class="wp-eth-spec">${escapeHtml(t('sr_none'))}</div></div>`;
  }
  const dots = (l) => `<span class="wp-sr-dots" aria-label="${l}/3">${[1, 2, 3].map(i => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</span>`;
  const body = rows.map(r => {
    const own = s.allianceId && s.countryIds.length > 1 && r.own > 0 && r.own !== r.copies ? ` · ${t('sr_own', { n: r.own })}` : '';
    const next = r.toNext == null ? t('sr_max') : t('sr_next', { n: r.toNext, l: r.level + 1 });
    return `<tr class="${r.level ? '' : 'wp-sr-off'}">
      <td>${r.icon} ${escapeHtml(t('sr_res_' + r.key))}<div class="wp-sr-sub">×${r.copies}${escapeHtml(own)} · ${escapeHtml(next)}</div></td>
      <td>${dots(r.level)}</td>
      <td class="wp-govinc-num${r.bonus ? ' up' : ''}">${r.bonus ? `+${r.bonus}` : '0'} ${escapeHtml(t('sr_sk_' + r.skill))}</td>
    </tr>`;
  }).join('');
  return `<div class="wp-panel-section-title">${t('sr_title')}</div>
    <div class="wp-eth-box wp-govinc-box">
      <table class="wp-govinc-table wp-sr-table"><tbody>${body}</tbody></table>
      <div class="wp-eth-spec">${escapeHtml(who)} ${escapeHtml(t('sr_levels'))}</div>
      ${s.source === 'local' ? `<div class="wp-eth-spec">${escapeHtml(t('sr_local'))}</div>` : ''}
    </div>`;
}

function paintStrategic(nation) {
  const host = document.getElementById('wp-panel-strategic');
  if (!host) return;
  fetchStrategic(nation, state.nazioniGlobal).then(s => {
    if (currentNationId !== nation._id || !s) return;
    const el = document.getElementById('wp-panel-strategic');
    if (el) el.innerHTML = strategicHtml(s);
  }).catch(() => {});
}

/* WarEra+ — etiche del partito al governo. Due chiamate, solo quando il
   pannello si apre davvero, e in fondo alla griglia: il pannello resta
   utile anche se non arrivano (o se la nazione non ha un governo). Vedi
   src/diplomacy/countryEthics.js per la regola del +30%. */
function paintEthics(nation) {
  const host = document.getElementById('wp-panel-ethics');
  if (!host) return;
  // WarEra+ v0.27 — le etiche non contano più (il dato `party.ethics` c'è
  // ancora, ma il gioco non lo usa): al loro posto il tipo di governo.
  if (nation?.income) {
    host.innerHTML = govTypeHtml(nation) + govCompareHtml(nation);
    paintStrategic(nation);
    return;
  }
  fetchCountryEthics(nation._id).then(info => {
    // Pannello già passato a un'altra nazione mentre la richiesta era in
    // volo: non si scrive niente.
    if (currentNationId !== nation._id) return;
    // Il bonus produzione in cima alla griglia è stato scritto PRIMA che le
    // etiche atterrassero, quindi contava le sole risorse strategiche: ora
    // che il +30% dell'industrialismo è nella mappa condivisa
    // (countryEthics.js:_publish) la casella si riscrive col totale, e i due
    // numeri della stessa scheda tornano a dire la stessa cosa.
    const prod = document.getElementById('wp-stat-production');
    if (prod) prod.outerHTML = productionBonusStatHtml(nation);

    const el = document.getElementById('wp-panel-ethics');
    if (!el || !info?.party) return;

    const axes = activeEthics(info.party.ethics)
      .map(e => `<span class="wp-eth-tag wp-eth-${e.value > 0 ? 'pos' : 'neg'}">${t('ethic_' + e.axis + (e.value > 0 ? '_pos' : '_neg'))}</span>`)
      .join('');

    const spec = info.specializedItem
      ? `<div class="wp-eth-spec">${t('ethic_specialization')}: <strong>${escapeHtml(info.specializedItem)}</strong>` +
        (info.specBonus
          ? ` <span class="wp-eth-bonus">+${info.specBonus}%</span>`
          : ` <span class="wp-eth-none">${t('ethic_no_bonus')}</span>`) +
        '</div>'
      : `<div class="wp-eth-spec">${t('ethic_no_specialization')}</div>`;

    el.innerHTML = `
      <div class="wp-panel-section-title">${t('ethic_title')}</div>
      <div class="wp-eth-box">
        <div class="wp-eth-party">${escapeHtml(info.party.name || '—')}</div>
        ${axes ? `<div class="wp-eth-tags">${axes}</div>` : ''}
        ${spec}
      </div>`;
  }).catch(() => { /* nessun governo o API muta: la sezione resta vuota */ });
}

function render(nationId) {
  const nation = state.nationMap.get(nationId);
  if (!nation) return;
  currentNationId = nationId;
  currentBlocId = null;
  _setSphere(null);
  sphereOverviewOpen = false;
  currentOverviewMode = null;
  contentEl.innerHTML = overviewBackHtml() + buildPanelHtml(nation);
  paintEthics(nation);
  hidePanelPeek();   // si arriva qui da una scelta esplicita: niente linguetta
  openPanelNow();
  wirePinStar();
  wireOverviewBack();

  // WarEra+: le scorciatoie in cima al pannello. Elezioni e Senato aprono
  // Political View direttamente sulla vista giusta (vedi initPoliticalView
  // in src/political/main.js); la terza, che era "Partiti", dal 2026-10-23
  // apre la scheda della nazione in Statistiche nazioni (richiesta
  // dell'utente: i partiti si raggiungono comunque da Elezioni).
  const electionsBtn = document.getElementById('wp-open-elections-btn');
  if (electionsBtn) {
    electionsBtn.addEventListener('click', () => {
      openPoliticalView(nationId, nation.name);
    });
  }

  const senateBtn = document.getElementById('wp-open-senate-btn');
  if (senateBtn) {
    senateBtn.addEventListener('click', () => {
      openPoliticalView(nationId, nation.name, { openSenate: true });
    });
  }

  const statsBtn = document.getElementById('wp-open-stats-btn');
  if (statsBtn) {
    statsBtn.addEventListener('click', () => {
      trackEvent('nation-panel-stats', { id: nationId });
      import('../app/nationsOverlay.js').then(m => m.openNationsView(nationId)).catch(() => {});
    });
  }

  const parliamentContainer = document.getElementById('wp-parliament-container');
  if (parliamentContainer) {
    renderParliamentChart(parliamentContainer, nationId);
  }

  wireAlliesMore(getAllianceAllies(nationId).length);

  renderPlaystyle(nationId);
  paintDailyDamage([nation], () => currentNationId === nationId);
  paintCitizens([nationId], () => currentNationId === nationId);

  // WarEra+ — blocco "sotto osservazione". I proxy sono già disegnati
  // (sono in memoria); qui arrivano i movimenti dal server di cache e si
  // agganciano i click delle nazioni nominate nel blocco.
  wireNationWatch(contentEl, (id) => selectNationInPanel(id));
  paintNationWatch(nationId, () => currentNationId === nationId,
    (id) => selectNationInPanel(id));

  // Il radar dei proxy finora si accendeva solo entrando in vista Sfera.
  // Ma i proxy RILEVATI sono metà di quello che questo blocco promette, e
  // chi apre il pannello di una nazione non passa per forza da quella
  // vista. Costa una richiesta per SESSIONE (e nel caso normale è
  // l'indice già calcolato dal VPS, una manciata di KB — la directory MU
  // da 550 KB è il ripiego); quando finisce si ridisegna il solo blocco,
  // non tutto il pannello.
  if (!isRadarReady()) {
    runRadar().then(detections => {
      if (!detections?.size || currentNationId !== nationId) return;
      // Si ridisegna la SOLA sezione sfera, non tutto il blocco: guerra/eco
      // e movimenti arrivano per conto loro e non c'entrano col radar.
      // Vedi il ⚠️ su refreshSphereWatch.
      refreshSphereWatch(nationId, (id) => selectNationInPanel(id));
    }).catch(() => {});
  }
}

/* WarEra+ — "+ N altre" cliccabile (richiesto: la lista alleate si fermava
   a sei e il resto restava un numero muto). Nessuna fetch: le righe oltre
   la sesta sono già scritte nel pannello con .wp-panel-row-extra, qui si
   ribalta solo una classe sul contenitore. */
function wireAlliesMore(total) {
  const btn = document.getElementById('wp-allies-more');
  const list = document.getElementById('wp-allies-list');
  if (!btn || !list) return;
  btn.addEventListener('click', () => {
    const open = list.classList.toggle('wp-allies-open');
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    btn.innerHTML = open
      ? `${t('plus_others_less')} <span class="wp-panel-more-caret">▴</span>`
      : `${t('plus_others', { n: total - ALLIES_PREVIEW })} <span class="wp-panel-more-caret">▾</span>`;
  });
}

/* ── Stile di gioco dei cittadini (WarEra+) ──
   Quanti giocano di guerra e quanti di economia, letto dalla
   distribuzione dei loro punti abilità (vedi src/mu/playstyle.js per il
   metodo e le soglie, verificate su 900 utenti).

   ⚠️ È un CAMPIONE, non un censimento, ed è etichettato come tale: sono
   i cittadini tesserati in una unità militare, gli unici di cui si
   conoscano le skill. WarEra non espone l'elenco dei cittadini di un
   paese, quindi non c'è modo di allargarlo — e il campione pende verso
   la guerra, visto da dove è preso.

   L'aggregato lo calcola il server di cache (endpoint
   /mu-playstyle-by-country) riusando le stesse risposte user.getUserLite
   che scarica già per la nazionalità dei membri: costo zero in chiamate.
   Se il server non risponde, la sezione semplicemente non compare. */
const PLAYSTYLE_DELTA_WINDOW_MS = 24 * 60 * 60 * 1000;

async function renderPlaystyle(nationId) {
  const host = document.getElementById('wp-panel-playstyle');
  if (!host) return;
  const { fetchPlaystyleByCountry, fetchPlaystyleHistory } = await import('../mu/api.js');
  const { playstyleDelta } = await import('../mu/playstyle.js');
  const byCountry = await fetchPlaystyleByCountry();
  // Il pannello può essere già passato a un'altra nazione nel frattempo.
  if (!byCountry || currentNationId !== nationId) return;
  const counts = byCountry[nationId];
  if (!(counts?.all ?? counts?.known)) return;

  // La nota dice la copertura VERA: quanti cittadini hanno skill note su
  // quanti ne ha il paese (censimento del server, campo `total`). Prima
  // diceva "sui cittadini tesserati in una unità militare", che era il modo
  // di dire "non lo sappiamo per tutti" quando l'unico insieme misurabile
  // erano i tesserati.
  await paintPlaystyle(host, counts, t('playstyle_note', { n: counts.all ?? counts.known, m: counts.total ?? counts.all ?? counts.known }));

  // Il movimento nelle ultime 24 ore, in una seconda fetch: la fotografia
  // deve comparire subito, la tendenza può arrivare un istante dopo.
  const series = await fetchPlaystyleHistory(nationId, Date.now() - PLAYSTYLE_DELTA_WINDOW_MS);
  if (currentNationId !== nationId) return;
  paintPlaystyleDelta(playstyleDelta(series), counts.known);
}

/* ── Stile di gioco di un'ALLEANZA (WarEra+) ──
   Stessa lettura del pannello nazione, sommata su tutte le nazioni membre:
   la domanda su un blocco è se sia una macchina da guerra o un cartello
   economico, e la risposta sta nella somma, non in dieci barre da leggere
   una per una.

   La fotografia costa ZERO fetch: /mu-playstyle-by-country è già in memoria
   dalla prima apertura di un pannello qualsiasi, contiene tutte le nazioni,
   e qui si sommano solo le voci dei membri. La tendenza a 24 ore invece è
   UNA richiesta per l'intero blocco (parametro `countryIds`), non una per
   nazione — vedi fetchPlaystyleHistoryMany. */
async function renderBlocPlaystyle(allianceId, memberIds) {
  const host = document.getElementById('wp-panel-bloc-playstyle');
  if (!host || !memberIds.length) return;
  const { fetchPlaystyleByCountry, fetchPlaystyleHistoryMany } = await import('../mu/api.js');
  const { sumPlaystyleCounts, sumPlaystyleDeltas } = await import('../mu/playstyle.js');
  const byCountry = await fetchPlaystyleByCountry();
  if (!byCountry || currentBlocId !== allianceId) return;

  // WarEra+ la stessa barra, nazione per nazione, sotto il nome di ogni
  // membro (richiesta dell'utente). Stesso dato già in memoria: zero fetch.
  // La legenda resta solo nella barra dell'alleanza qui sopra, ripeterla
  // tredici volte non aggiunge niente. Un membro senza skill note resta
  // senza barra, mai uno 0% inventato.
  paintMemberPlaystyles(memberIds, byCountry);

  const counts = sumPlaystyleCounts(memberIds.map(id => byCountry[id]));
  if (!(counts.all ?? counts.known)) return;

  await paintPlaystyle(host, counts, t('playstyle_bloc_note', { n: counts.countries, m: memberIds.length }));

  const seriesByCountry = await fetchPlaystyleHistoryMany(memberIds, Date.now() - PLAYSTYLE_DELTA_WINDOW_MS);
  if (currentBlocId !== allianceId) return;
  paintPlaystyleDelta(sumPlaystyleDeltas(seriesByCountry), counts.known);
}

async function paintMemberPlaystyles(memberIds, byCountry) {
  const { playstyleBarHtml } = await import('../mu/playstyle.js');
  const labels = {
    war: t('ps_war'), eco: t('ps_eco'),
    mixed: t('ps_mixed'), undecided: t('ps_undecided'),
  };
  for (const id of memberIds) {
    const host = document.getElementById(`wp-bloc-ps-${id}`);
    const counts = byCountry[id];
    if (host && (counts?.all ?? counts?.known)) host.innerHTML = playstyleBarHtml(counts, labels);
  }
}

/** Disegno comune a nazione e alleanza: titolo, barra, posto per la
 *  tendenza, nota sul campione. L'id del contenitore della tendenza è unico
 *  nel documento perché i due pannelli non sono mai aperti insieme (uno
 *  sostituisce l'altro nello stesso contentEl). */
async function paintPlaystyle(host, counts, note) {
  const { playstyleBarHtml, noteOf } = await import('../mu/playstyle.js');
  const labels = {
    war: t('ps_war'), eco: t('ps_eco'),
    mixed: t('ps_mixed'), undecided: t('ps_undecided'),
  };
  host.innerHTML = `
    <div class="wp-panel-section-title">${t('playstyle_label')} <span class="wp-panel-ps-count">${counts.all ?? counts.known}</span></div>
    ${playstyleBarHtml(counts, labels)}
    <div id="wp-panel-ps-delta"></div>
    <div class="wp-panel-ps-note">${note}${noteOf(counts) ? `. ${noteOf(counts)}` : ''}</div>`;
}

/* `base` è il `known` attuale, serve solo alla percentuale di chi ha
   cambiato scuola. Sul pannello alleanza il travaso è calcolato sui delta
   GIÀ SOMMATI del blocco, non nazione per nazione: così il numero resta
   coerente con i due totali che gli stanno accanto (un +2 / −7 di blocco non
   può convivere con "nove passati", che verrebbe fuori sommando movimenti
   opposti di nazioni diverse). */
async function paintPlaystyleDelta(delta, base) {
  if (!delta || (!delta.war && !delta.eco)) return; // niente da dire se non si è mosso niente
  const { playstyleSwitch } = await import('../mu/playstyle.js');
  const deltaEl = document.getElementById('wp-panel-ps-delta');
  if (!deltaEl) return;
  // Il colore dice DI COSA si parla (rosso guerra, verde economia, come i
  // segmenti della barra sopra), il segno dice se sale o scende. Colorare
  // per direzione farebbe uscire "+5 economia" in rosso.
  const chip = (n, group, key) => {
    if (!n) return '';
    return `<span class="wp-panel-ps-delta-chip wp-panel-ps-chip-${group}">${n > 0 ? '+' : '−'}${Math.abs(n)} ${t(key)}</span>`;
  };
  // Il travaso netto sta PRIMA dei due totali: è la lettura vera del
  // movimento ("due sono passati alla guerra"), i totali sono il dettaglio.
  const sw = playstyleSwitch(delta, base);
  const swChip = sw
    ? `<span class="wp-panel-ps-delta-chip wp-panel-ps-chip-switch wp-panel-ps-chip-${sw.to}">⇄ ${sw.n} ${t('ps_switched_to')} ${t(sw.to === 'war' ? 'ps_war' : 'ps_eco')}${sw.pct != null ? ` · ${formatSwitchPct(sw.pct)}%` : ''}</span>`
    : '';
  deltaEl.innerHTML = `
    <div class="wp-panel-ps-delta">
      <span class="wp-panel-ps-delta-label">${t('playstyle_delta_24h')}</span>
      ${swChip}${chip(delta.war, 'war', 'ps_war')}${chip(delta.eco, 'eco', 'ps_eco')}
    </div>`;
}

/** Una cifra decimale finché la percentuale è sotto il 10%: su campioni da
 *  qualche centinaio di persone due passaggi valgono 0,5%, e arrotondare a
 *  "0%" cancellerebbe proprio il fatto che si vuole raccontare. */
function formatSwitchPct(pct) {
  return pct < 10 ? pct.toFixed(1) : Math.round(pct).toString();
}

/* ══════════════════════════════════════════════════════════════
   PANNELLO SFERA D'INFLUENZA (WarEra+)
   ------------------------------------------------------------------
   In modalità 'sphere' la mappa colorava i proxy col colore della loro
   potenza di riferimento, ma chi fossero — e quanto pesassero messi
   insieme — non si leggeva da nessuna parte: bisognava passare il mouse
   nazione per nazione. Qui la sfera si apre come già fanno nazione e
   blocco, nello STESSO pannello a scomparsa da destra (uno sostituisce
   l'altro in contentEl: non sono mai aperti insieme).

   Struttura: la potenza in testa, il totale della sfera subito sotto
   (somma di primaria + proxy, che è la ragione per cui si guarda una
   sfera), poi i proxy uno per riga con i loro numeri. Ogni riga proxy è
   cliccabile e apre il pannello di quella nazione.

   Dati: il radar dei proxy (src/proxy/radar.js) — zero fetch in più.
   ══════════════════════════════════════════════════════════════ */
// WarEra+: modalità di cui il pannello sta mostrando il riepilogo
// (viewOverview.js), oppure null. Vale per le viste elencate in
// OVERVIEW_MODES; le sfere hanno il loro riepilogo dedicato, più vecchio.
let currentOverviewMode = null;
// Da quale riepilogo si e' scesi al dettaglio (nazione o alleanza). Diverso
// da currentOverviewMode, che dice cosa il pannello sta mostrando ADESSO:
// questo sopravvive alla discesa, ed e' quello che alimenta il bottone
// "torna al riepilogo" — su desktop dentro il pannello (come fa da sempre
// il dettaglio sfera con #wp-sphere-back), non solo nella barra mobile.
let overviewOrigin = null;
let currentSphereId = null;
// WarEra+: la sfera aperta è anche in state.selectedSphereId, perché i fili
// sulla mappa (diplomacy/sphereLinks.js) disegnano di partenza solo quella.
function _setSphere(id) {
  currentSphereId = id;
  if (state.selectedSphereId === id) return;
  state.selectedSphereId = id;
  if (state.coloringMode === 'sphereOfInfluence') import('../diplomacy/sphereLinks.js').then(m => m.syncSphereLinks()).catch(() => {});
}
let sphereOverviewOpen = false;   // il riepilogo di TUTTE le sfere è quello aperto

function sphereStats(nation) {
  return {
    pop: nation?.rankings?.countryActivePopulation?.value || 0,
    wealth: nation?.rankings?.countryWealth?.value ?? nation?.money ?? 0,
    dmg: nation?.rankings?.weeklyCountryDamages?.value || 0,
    wars: nation?.warsWith?.length || 0,
  };
}

/** La sfera a cui appartiene una nazione: se stessa se è una potenza,
 *  altrimenti la potenza di cui è proxy. null se sta fuori da ogni sfera. */
export function getSphereOf(nationId) {
  if (isSpherePrimary(nationId)) return nationId;
  // patronOf guarda il radar, così cliccare un proxy con una sicurezza bassa
  // apre comunque la sfera del suo patrono.
  return patronOf(nationId);
}

/* ── Marchio di una riga (WarEra+) ──
   Ogni proxy nell'elenco porta la sicurezza del radar: è una stima, non una
   fonte, e la percentuale lo dice. */
function proxyBadgeHtml(proxy) {
  const pct = Math.round(proxy.p * 100);
  const weak = proxy.p < MAP_THRESHOLD ? ' weak' : '';
  return `<span class="wp-proxy-badge radar${weak}" title="${escapeHtml(t('radar_detected_title'))}">${pct}%</span>`;
}

function buildSpherePanelHtml(primaryId) {
  const primary = state.nationMap.get(primaryId);
  // I proxy sono quelli che il radar ha rilevato per questa potenza.
  const entries = proxiesOfPrimary(primaryId)
    .map(meta => ({ meta, nation: state.nationMap.get(meta.id) }))
    .filter(e => e.nation)
    .sort((a, b) => sphereStats(b.nation).pop - sphereStats(a.nation).pop);
  if (!primary || !entries.length) return `<div class="wp-panel-empty">Sphere not found.</div>`;

  const color = state.nationBaseColorMap.get(primaryId) || '#888888';
  const proxies = entries.map(e => e.nation);
  const metaById = new Map(entries.map(e => [e.nation._id, e.meta]));

  // Il totale include la potenza: la domanda su una sfera è quanto pesa
  // tutta insieme, non quanto pesano i satelliti da soli. Il peso dei soli
  // proxy si legge comunque per differenza dalla riga della primaria.
  const all = [primary, ...proxies];
  const tot = all.reduce((s, n) => {
    const x = sphereStats(n);
    return { pop: s.pop + x.pop, wealth: s.wealth + x.wealth, dmg: s.dmg + x.dmg, wars: s.wars + x.wars };
  }, { pop: 0, wealth: 0, dmg: 0, wars: 0 });
  const dmgPerPlayer = tot.pop > 0 ? tot.dmg / tot.pop : 0;

  const primaryCode = getNationCode(primaryId, primary);
  const primaryFlag = getFlagUrl(primaryCode);
  const p = sphereStats(primary);

  const row = (nation, isPrimary) => {
    const s = sphereStats(nation);
    const code = getNationCode(nation._id, nation);
    const flag = getFlagUrl(code);
    // Quota di danno settimanale sulla sfera: dice se la potenza fa tutto
    // da sola o se i proxy contano davvero.
    const share = tot.dmg > 0 ? (s.dmg / tot.dmg) * 100 : 0;
    return `
      <div class="wp-sphere-row${isPrimary ? ' primary' : ''}" data-sphere-nation="${nation._id}">
        <div class="wp-sphere-row-head">
          ${flag ? `<img class="wp-sphere-flag" src="${flag}" alt="" onerror="this.style.display='none'">` : ''}
          <span class="wp-sphere-name">${escapeHtml(nation.name)}</span>
          ${isPrimary ? '' : proxyBadgeHtml(metaById.get(nation._id) || { p: 0 })}
          <span class="wp-sphere-share">${share.toFixed(0)}%</span>
        </div>
        <div class="wp-sphere-row-stats">
          <span>👥 ${fmt(s.pop)}</span>
          <span>💥 ${fmt(s.dmg)}</span>
          <span>💰 ${fmt(s.wealth)}</span>
          <span>⚔ ${s.wars}</span>
        </div>
      </div>`;
  };

  return `
    <button class="wp-sphere-back" id="wp-sphere-back">← ${t('sphere_all_label')}</button>

    <div class="wp-panel-header">
      ${primaryFlag ? `<img class="wp-panel-flag" src="${primaryFlag}" alt="" onerror="this.style.display='none'">` : ''}
      <div>
        <div class="wp-panel-name">${escapeHtml(primary.name)}</div>
        <span class="wp-panel-bloc" style="background:${withAlpha(color, .13)};color:${color}">${t('sphere_proxies_label')} · ${proxies.length}</span>
      </div>
      ${pinStarHtml('nation', primaryId)}
    </div>

    <div id="wp-panel-sphere-playstyle"></div>

    <div class="wp-panel-section-title">${t('sphere_total_label')} <span class="wp-panel-ps-count">${all.length}</span></div>
    <div class="wp-panel-grid">
      <div class="wp-stat"><div class="wp-stat-label">${t('population_label')}</div><div class="wp-stat-value">${fmt(tot.pop)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('wealth_label')}</div><div class="wp-stat-value">${fmt(tot.wealth)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('weekly_damage_label')}</div><div class="wp-stat-value">${fmt(tot.dmg)}</div></div>
      ${citizensStatHtml()}
      ${dailyDamageStatHtml()}
      <div class="wp-stat"><div class="wp-stat-label">${t('damage_per_player_label')}</div><div class="wp-stat-value">${dmgPerPlayer >= 1000 ? fmt(dmgPerPlayer) : dmgPerPlayer.toFixed(1)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('active_wars_label')}</div><div class="wp-stat-value">${tot.wars}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('sphere_primary_share_label')}</div><div class="wp-stat-value">${tot.dmg > 0 ? Math.round((p.dmg / tot.dmg) * 100) : 0}%</div></div>
    </div>

    <div class="wp-panel-section-title">${t('sphere_primary_label')}</div>
    ${row(primary, true)}

    <div class="wp-panel-section-title">${t('sphere_proxies_label')} <span class="wp-panel-ps-count">${proxies.length}</span></div>
    ${proxies.length
      ? proxies.map(n => row(n, false)).join('')
      : `<div class="wp-panel-row"><span style="color:#8b949e;">—</span></div>`}
  `;
}

function renderSpherePanel(primaryId) {
  // WarEra+: vale anche per le potenze che esistono solo grazie al radar.
  if (!mergedSphereGroups().some(g => g.primaryId === primaryId)) return;
  _setSphere(primaryId);
  currentNationId = null;
  currentBlocId = null;
  sphereOverviewOpen = false;
  currentOverviewMode = null;
  overviewOrigin = null;
  contentEl.innerHTML = buildSpherePanelHtml(primaryId);
  // Su mobile il pannello resta chiuso dietro alla linguetta: la mappa
  // colorata per sfere è proprio quello che si sta guardando.
  if (isMobileView() && !panelEl.classList.contains('open')) {
    showPanelPeek(state.nationMap.get(primaryId)?.name || t('sphere_all_label'));
  } else {
    openPanelNow();
  }
  wirePinStar();

  // WarEra+: i comandi dei fili sulla mappa, subito sotto l'intestazione.
  import('../diplomacy/sphereLinks.js').then(m => {
    if (currentSphereId !== primaryId) return;
    const head = contentEl.querySelector('.wp-panel-header');
    if (!head || contentEl.querySelector('.wp-sphere-links-ctl')) return;
    head.insertAdjacentHTML('afterend', m.sphereLinksControlHtml());
    // Ridisegna solo il riquadro dei comandi (i bottoni accesi), non la
    // scheda: si ricollega ogni volta il riquadro nuovo, e basta.
    const remount = () => {
      const old = contentEl.querySelector('.wp-sphere-links-ctl');
      if (!old) return;
      old.outerHTML = m.sphereLinksControlHtml();
      m.wireSphereLinkControls(contentEl.querySelector('.wp-sphere-links-ctl'), remount);
    };
    m.wireSphereLinkControls(contentEl.querySelector('.wp-sphere-links-ctl'), remount);
  }).catch(() => {});

  // Ogni riga apre il pannello della SINGOLA nazione: è il livello di
  // dettaglio sotto la sfera (parlamento, alleanze, guerre della nazione).
  // Per tornare indietro c'è il click sulla mappa, che in questa modalità
  // riapre la sfera.
  contentEl.querySelectorAll('[data-sphere-nation]').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.dataset.sphereNation;
      trackEvent('sphere-proxy-click', { via: 'panel' });
      selectNationInPanel(id);
    });
  });

  const backBtn = document.getElementById('wp-sphere-back');
  if (backBtn) backBtn.addEventListener('click', () => renderSphereOverviewPanel());

  renderSpherePlaystyle(primaryId);
  const sphereNations = [primaryId, ...proxiesOfPrimary(primaryId).map(p => p.id)].map(id => state.nationMap.get(id)).filter(Boolean);
  paintDailyDamage(sphereNations, () => currentSphereId === primaryId);
  paintCitizens(sphereNations.map(n => n._id), () => currentSphereId === primaryId);
}

/* ── Riepilogo di TUTTE le sfere (WarEra+) ──
   È il primo livello della modalità: si apre da solo appena si entra in
   vista Sphere (vedi setColoringMode in src/diplomacy/map.js), perché la
   domanda iniziale non è "com'è fatta la sfera russa" ma "quali sfere ci
   sono". Ogni sfera è un blocco: la potenza in evidenza con i suoi numeri
   aggregati, sotto i proxy in piccolo — cliccando qualunque nazione si
   scende al pannello di quella sfera.

   Le sfere sono ordinate per danno settimanale totale: è il criterio che
   mette in cima quelle che contano davvero nella guerra in corso. */
/* Profilo WarEra dell'autore, lo stesso di #wp-author-pill in index.html:
   nel disclaimer serve a dire chi ha raccolto i dati, e a chi scrivere se
   una sfera è sbagliata o vecchia. La traduzione contiene {author}: il nome
   è l'unico pezzo di markup, il resto resta testo tradotto. */

function sphereDisclaimerHtml() {
  return escapeHtml(t('sphere_disclaimer'));
}

function buildSphereOverviewHtml() {
  // Il conteggio dei rilevati serve al testo del toggle, che deve dire
  // quanti ne sta nascondendo.
  const groups = mergedSphereGroups();
  if (!groups.length) {
    return `<div class="wp-panel-empty">${t('sphere_none')}</div>`;
  }

  const spheres = groups.map(group => {
    const primary = state.nationMap.get(group.primaryId);
    const entries = group.proxies
      .map(meta => ({ meta, nation: state.nationMap.get(meta.id) }))
      .filter(e => e.nation);
    const tot = [primary, ...entries.map(e => e.nation)].filter(Boolean).reduce((s, n) => {
      const x = sphereStats(n);
      return { pop: s.pop + x.pop, dmg: s.dmg + x.dmg };
    }, { pop: 0, dmg: 0 });
    return { group, primary, entries, tot };
  }).filter(s => s.primary && s.entries.length).sort((a, b) => b.tot.dmg - a.tot.dmg);

  const detected = spheres.flatMap(s => s.entries).filter(e => e.meta.source === 'radar');
  const hiddenOnMap = detected.filter(e => e.meta.p < MAP_THRESHOLD).length;

  const chip = ({ nation, meta }) => {
    const code = getNationCode(nation._id, nation);
    const flag = getFlagUrl(code);
    const weak = meta.source === 'radar' && meta.p < MAP_THRESHOLD ? ' weak' : '';
    return `
      <button class="wp-sphere-chip${weak}" data-sphere-open="${nation._id}" title="${escapeHtml(nation.name)}">
        ${flag ? `<img class="wp-sphere-chip-flag" src="${flag}" alt="" onerror="this.style.display='none'">` : ''}
        <span>${escapeHtml(nation.name)}</span>
        ${proxyBadgeHtml(meta)}
      </button>`;
  };

  // Il toggle sta QUI, in testa all'elenco che governa: la stessa schermata
  // in cui si leggono le percentuali è quella da cui si decide quali far
  // vedere sulla mappa. Compare solo se c'è davvero qualcosa da mostrare in
  // più, e finché il radar sta calcolando dice che sta calcolando.
  const radarControlHtml = !isRadarReady()
    ? `<div class="wp-radar-bar loading">${t('radar_loading')}</div>`
    : (detected.length
      ? `<label class="wp-radar-bar${state.showAllDetectedProxies ? ' on' : ''}">
           <span class="wp-radar-bar-text">
             <span class="wp-radar-bar-title"><span class="wp-radar-dot"></span>${t('radar_show_uncertain')}</span>
             <span class="wp-radar-bar-sub">${(state.showAllDetectedProxies
               ? t('radar_show_uncertain_hint_on')
               : t('radar_show_uncertain_hint'))
               .replace('{hidden}', hiddenOnMap)
               .replace('{total}', detected.length)}</span>
           </span>
           <span class="switch">
             <input type="checkbox" id="wp-checkAllDetected" ${state.showAllDetectedProxies ? 'checked' : ''}>
             <span class="slider"></span>
           </span>
         </label>`
      : '');

  const topDmg = spheres[0]?.tot.dmg || 1;
  return `<div class="wp-vo" data-mode="sphereOfInfluence">
    <div class="wp-panel-header wp-vo-head"><div class="wp-panel-name">${t('sphere_all_label')}</div></div>
    <div class="wp-vo-sphere-anchor"></div>
    ${radarControlHtml}
    <details class="wp-vo-about" open><summary>${escapeHtml(lT('how'))}</summary><p>${sphereDisclaimerHtml()}</p></details>
    <div class="wp-vo-listhead">${escapeHtml(t('vo_stat_week_damage'))}</div>

    ${spheres.map(({ group, primary, entries, tot }) => {
      const color = state.nationBaseColorMap.get(group.primaryId) || '#888888';
      const proxies = entries;
      const code = getNationCode(primary._id, primary);
      const flag = getFlagUrl(code);
      // Cliccabile TUTTO il riquadro, non solo i nomi: il bersaglio grosso è
      // quello che si tenta per primo. Le pastiglie dei proxy restano
      // cliccabili per conto loro (stessa destinazione, vedi getSphereOf).
      return `
      <div class="wp-sphere-group" style="--c:${color};--w:${Math.round(tot.dmg / topDmg * 100)}%" data-sphere-open="${primary._id}">
        <button type="button" class="wp-sphere-group-head" data-sphere-open="${primary._id}">
          ${flag ? `<img class="wp-vo-flag" src="${flag}" alt="" onerror="this.style.visibility='hidden'">` : '<span></span>'}
          <span class="wp-sphere-name">${escapeHtml(primary.name)}</span>
          <b>${fmt(tot.dmg)}</b>
        </button>
        <div class="wp-sphere-row-stats">${fmt(tot.pop)} ${escapeHtml(t('vo_stat_active').toLocaleLowerCase())}, ${proxies.length} proxy</div>
        <div class="wp-sphere-chips">${proxies.map(chip).join('')}</div>
      </div>`;
    }).join('')}
  </div>`;
}

export function renderSphereOverviewPanel() {
  if (!contentEl) return;
  _setSphere(null);
  currentNationId = null;
  currentBlocId = null;
  sphereOverviewOpen = true;
  currentOverviewMode = null;
  overviewOrigin = null;
  contentEl.innerHTML = buildSphereOverviewHtml();
  if (keepOverviewClosed() && !panelEl.classList.contains('open')) {
    showPanelPeek(t('sphere_all_label'));
  } else {
    openPanelNow();
  }
  // WarEra+: i comandi dei fili sulla mappa (sphereLinks.js), sopra l'elenco.
  import('../diplomacy/sphereLinks.js').then(m => {
    if (!sphereOverviewOpen || contentEl.querySelector('.wp-sphere-links-ctl')) return;
    const anchor = contentEl.querySelector('.wp-vo-sphere-anchor');
    if (!anchor) return;
    anchor.insertAdjacentHTML('afterend', m.sphereLinksControlHtml({ inOverview: true }));
    m.wireSphereLinkControls(contentEl.querySelector('.wp-sphere-links-ctl'), () => renderSphereOverviewPanel());
  }).catch(() => {});

  contentEl.querySelectorAll('[data-sphere-open]').forEach(el => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const sphereId = getSphereOf(el.dataset.sphereOpen);
      if (sphereId) {
        trackEvent('sphere-click', { via: 'overview' });
        renderSpherePanel(sphereId);
      }
    });
  });

  wireRadarControl();
  wireRowHighlight();

  // WarEra+: il radar si calcola la prima volta che si entra in vista Sphere
  // (una fetch della directory MU per sessione, condivisa con la vista Unità
  // Militari). Finché non è pronto la vista non ha sfere da mostrare; quando
  // finisce, pannello, mappa e legenda si ridisegnano.
  if (!isRadarReady()) {
    runRadar().then(detections => {
      if (!detections?.size) return;
      if (sphereOverviewOpen) renderSphereOverviewPanel();
      else if (currentSphereId) renderSpherePanel(currentSphereId);
      repaintSphereMap();
    });
  }
}

/** Ridisegna mappa e legenda dopo un cambiamento del radar o del toggle.
 *  Import dinamico: map.js importa a sua volta questo modulo, e un import
 *  statico incrociato chiuderebbe il cerchio. */
function repaintSphereMap() {
  if (state.coloringMode !== 'sphereOfInfluence') return;
  Promise.all([import('../diplomacy/map.js'), import('../diplomacy/ui.js')])
    .then(([map, ui]) => { map.renderMap(); ui.updateDynamicLegend(); })
    .catch(() => {});
}

function wireRadarControl() {
  const checkbox = document.getElementById('wp-checkAllDetected');
  if (!checkbox) return;
  checkbox.addEventListener('change', () => {
    state.showAllDetectedProxies = checkbox.checked;
    trackEvent('proxy-radar-toggle', { showAll: checkbox.checked });
    repaintSphereMap();
    // Ridisegna anche l'elenco: cambia il conteggio dei nascosti nel
    // sottotitolo del toggle, e le pastiglie deboli cambiano stato.
    if (sphereOverviewOpen) renderSphereOverviewPanel();
  });
}

export function isSphereOverviewOpen() {
  return sphereOverviewOpen;
}

/* ── Riepilogo della vista corrente (WarEra+) ──
   Fratello di renderSphereOverviewPanel: stessa idea (entrando in una
   vista il pannello dice subito COSA si sta guardando, non aspetta un
   click), estesa alle altre viste della mappa — alleanze, popolazione,
   danni settimanali, regioni contese, storico bellico, guerra vs eco.
   Il contenuto sta in viewOverview.js; qui c'è solo il pannello.

   Su desktop si apre da solo, su mobile resta dietro la linguetta "Vedi
   dettagli" — identico al riepilogo sfere, e per lo stesso motivo: su
   telefono il pannello copre la mappa, che è quello che si è appena
   chiesto di vedere. */
function overviewBackHtml() {
  if (!overviewOrigin) return '';
  return `<button class="wp-sphere-back" id="wp-vo-back">← ${escapeHtml(t('vo_back_to_overview'))}</button>`;
}

function wireOverviewBack() {
  const btn = document.getElementById('wp-vo-back');
  if (btn) btn.addEventListener('click', () => renderViewOverviewPanel(overviewOrigin));
}

/** WarEra+ 2026-12-24 — le righe dei riepiloghi parlano con la mappa: passarci
 *  sopra (o arrivarci col Tab) accende la nazione, la regione o l'alleanza.
 *  Un ascoltatore solo sul contenitore, che resta lo stesso fra i ridisegni. */
let _hiRow = null;
function wireRowHighlight() {
  if (contentEl._voHi) return;
  contentEl._voHi = true;
  const on = (e) => {
    const el = e.target.closest?.('.wp-vo [data-nation-id], .wp-vo [data-bloc-id], .wp-vo [data-vo-political], .wp-vo .wp-vo-row[data-mig-country], .wp-vo [data-fund-country], .wp-vo [data-sphere-open]') || null;
    if (el === _hiRow) return;
    _hiRow = el;
    if (!el) { highlightOnMap(); return; }
    const d = el.dataset;
    if (d.regionId) highlightOnMap({ region: d.regionId });
    else if (d.blocId) highlightOnMap({ nations: (state.allianceMap.get(d.blocId)?.memberCountries || []).map(m => m.country) });
    else highlightOnMap({ nations: [d.nationId || d.voPolitical || d.migCountry || d.fundCountry || d.sphereOpen] });
  };
  const off = () => { if (_hiRow) { _hiRow = null; highlightOnMap(); } };
  contentEl.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') on(e); });
  contentEl.addEventListener('focusin', on);
  contentEl.addEventListener('pointerleave', off);
  contentEl.addEventListener('focusout', off);
  contentEl.addEventListener('click', off);
}

export function renderViewOverviewPanel(mode) {
  if (!contentEl || !hasViewOverview(mode)) return;
  const html = buildViewOverviewHtml(mode);
  if (!html) return;

  currentOverviewMode = mode;
  overviewOrigin = mode;
  currentNationId = null;
  currentBlocId = null;
  _setSphere(null);
  sphereOverviewOpen = false;
  contentEl.innerHTML = html;

  if (keepOverviewClosed() && !panelEl.classList.contains('open')) {
    showPanelPeek(contentEl.querySelector('.wp-panel-name')?.textContent || '');
  } else {
    openPanelNow();
  }
  updateBackBar();
  wireRowHighlight();
  contentEl.querySelector('[data-vo-all]')?.addEventListener('click', (e) => {
    trackEvent('view-overview-all', { mode });
    const first = e.currentTarget.nextElementSibling?.firstElementChild;
    contentEl.querySelector('.wp-vo').classList.add('show-all');
    first?.focus({ preventScroll: true });
  });

  contentEl.querySelectorAll('.wp-vo-row[data-nation-id]').forEach(el => {
    el.addEventListener('click', () => {
      trackEvent('view-overview-click', { mode, target: 'nation' });
      render(el.dataset.nationId);
    });
  });

  // WarEra+ vista Migrazioni: finestra, metrica, direzione delle frecce e
  // righe che mettono a fuoco una nazione (non aprono il suo pannello).
  if (mode === 'migration') import('../diplomacy/migrationFlows.js').then(m => m.wireMigrationOverview(contentEl));
  if (mode === 'funding') import('../diplomacy/fundingFlows.js').then(m => m.wireFundingOverview(contentEl));
  // WarEra+ vista Bonus battaglia: il bottone per impostare "Sono io".
  contentEl.querySelector('[data-bv-players]')?.addEventListener('click', () => {
    import('../app/playersOverlay.js').then(m => m.openPlayersView());
  });

  // WarEra+ vista Elezioni: la riga apre la situazione politica della
  // nazione, non il suo pannello.
  contentEl.querySelectorAll('.wp-vo-row[data-vo-political]').forEach(el => {
    el.addEventListener('click', () => {
      const id = el.dataset.voPolitical;
      trackEvent('view-overview-click', { mode, target: 'political' });
      openPoliticalView(id, state.nationMap.get(id)?.name || '');
    });
  });
  // WarEra+ "Appena chiuse": la riga rifà sulla mappa l'esito dell'elezione.
  contentEl.querySelectorAll('.wp-vo-row[data-vo-result]').forEach(el => {
    el.addEventListener('click', () => {
      trackEvent('view-overview-click', { mode, target: 'election-result' });
      import('../diplomacy/electionsLive.js').then(m => m.replayResult(el.dataset.voResult));
    });
  });

  // WarEra+ — toggle "fotografia / variazione 7 giorni" della vista Guerra
  // vs Eco: cambia insieme la mappa e questo riepilogo, perché sono due
  // letture dello stesso dato, non due viste.
  contentEl.querySelectorAll('[data-vo-playstyle-mode]').forEach(el => {
    el.addEventListener('click', () => {
      const wantTrend = el.dataset.voPlaystyleMode === 'trend';
      if (wantTrend === !!state.playstyleTrendMode) return;
      state.playstyleTrendMode = wantTrend;
      trackEvent('playstyle-trend-toggle', { on: wantTrend });
      import('../diplomacy/map.js').then(m => m.renderMap());
      renderViewOverviewPanel('playstyle');
      // Lo storico si scarica solo se qualcuno guarda davvero la variazione:
      // sono tre richieste al server di cache, inutili per chi resta sulla
      // fotografia.
      if (wantTrend && !state.playstyleHistory) loadPlaystyleTrend();
    });
  });

  // Slider dei giorni: l'estremo destro del confronto resta adesso, questo
  // sposta quello sinistro fra ieri e una settimana fa. Nessuna fetch — lo
  // storico in memoria copre già sette giorni, si ri-affetta e basta.
  const daysRange = contentEl.querySelector('#wp-vo-days');
  if (daysRange) {
    // Durante il trascinamento si aggiorna solo l'etichetta: ridisegnare il
    // pannello ad ogni pixel toglierebbe il focus allo slider stesso.
    daysRange.addEventListener('input', () => {
      const label = contentEl.querySelector('#wp-vo-days-label');
      if (label) label.textContent = trendDaysLabel(Number(daysRange.value));
    });
    daysRange.addEventListener('change', () => {
      const days = Number(daysRange.value);
      if (!days || days === state.playstyleTrendDays) return;
      state.playstyleTrendDays = days;
      trackEvent('playstyle-trend-days', { days });
      rebuildPlaystyleTrend();
    });
  }

  // Una riga alleanza fa esattamente quello che fa il click sulla voce
  // corrispondente in legenda: mette a fuoco il blocco sulla mappa (con
  // il flash di conferma) e apre il suo pannello.
  contentEl.querySelectorAll('.wp-vo-row[data-bloc-id]').forEach(el => {
    el.addEventListener('click', () => {
      const blocId = el.dataset.blocId;
      state.selectedBlocId = blocId;
      import('../diplomacy/map.js').then(m => {
        m.renderMap();
        m.flashBlocOnMap(blocId);
      });
      trackEvent('bloc-click', { bloc: state.allianceMap.get(blocId)?.name, via: 'view-overview' });
      renderBlocPanel(blocId);
    });
  });
}

/** Scarica lo storico guerra/eco e costruisce la scala della variazione.
 *  Sta qui e non in diplomacy/main.js perché non è più una vista con un
 *  pulsante suo: parte dal toggle del riepilogo, cioè da questo pannello. */
async function loadPlaystyleTrend() {
  try {
    const { fetchPlaystyleByCountry, fetchPlaystyleHistoryAll } = await import('../mu/api.js');
    const { TREND_WINDOW_MS } = await import('../diplomacy/playstyleTrendHeatmap.js');
    const byCountry = await fetchPlaystyleByCountry();
    if (byCountry) state.nationPlaystyle = byCountry;
    // Si scaricano SEMPRE sette giorni, qualunque sia la posizione dello
    // slider: è la finestra massima, e averla tutta in memoria rende ogni
    // spostamento successivo istantaneo e gratis.
    state.playstyleHistory = await fetchPlaystyleHistoryAll(Object.keys(byCountry || {}), Date.now() - TREND_WINDOW_MS);
  } catch (err) {
    console.warn('[playstyle-trend] storico non disponibile:', err.message);
    state.playstyleHistory = {};
  }
  await rebuildPlaystyleTrend();
}

/** Ricostruisce la scala dallo storico già in memoria — è quello che fa lo
 *  slider dei giorni. */
async function rebuildPlaystyleTrend() {
  const { buildTrendScale } = await import('../diplomacy/playstyleTrendHeatmap.js');
  const trend = buildTrendScale(state.playstyleHistory || {}, state.nationPlaystyle, state.playstyleTrendDays || 7);
  state.playstyleTrend = trend;
  state.playstyleTrendError = trend.rows.length ? null
    : 'Playstyle history not available yet (cache server not updated).';

  if (state.coloringMode !== 'playstyle' || !state.playstyleTrendMode) return;
  const m = await import('../diplomacy/map.js');
  m.renderMap();
  refreshViewOverviewPanel('playstyle');
}

/** Ridisegna il riepilogo se è quello aperto e riguarda questa vista —
 *  serve alle tre viste storiche, che aprono il pannello PRIMA che la
 *  fetch dei loro dati sia tornata (vedi diplomacy/main.js). */
export function refreshViewOverviewPanel(mode) {
  if (!currentOverviewMode) return;
  if (mode && mode !== currentOverviewMode) return;
  renderViewOverviewPanel(currentOverviewMode);
}

/** Ri-esportata dal pannello cosi' chi la usa (map.js) non deve conoscere
 *  anche viewOverview.js: il pannello resta l'unico interlocutore. */
export function hasViewOverviewMode(mode) {
  return hasViewOverview(mode);
}

export function isViewOverviewOpen() {
  return currentOverviewMode !== null;
}

/** Stile di gioco dell'intera sfera: stessa lettura del pannello alleanza
 *  (vedi renderBlocPlaystyle), sommata su potenza + proxy. */
async function renderSpherePlaystyle(primaryId) {
  const host = document.getElementById('wp-panel-sphere-playstyle');
  const proxies = proxiesOfPrimary(primaryId);
  if (!host || !proxies.length) return;
  const memberIds = [primaryId, ...proxies.map(p => p.id)];

  const { fetchPlaystyleByCountry, fetchPlaystyleHistoryMany } = await import('../mu/api.js');
  const { sumPlaystyleCounts, sumPlaystyleDeltas } = await import('../mu/playstyle.js');
  const byCountry = await fetchPlaystyleByCountry();
  if (!byCountry || currentSphereId !== primaryId) return;

  const counts = sumPlaystyleCounts(memberIds.map(id => byCountry[id]));
  if (!(counts.all ?? counts.known)) return;
  await paintPlaystyle(host, counts, t('playstyle_bloc_note', { n: counts.countries, m: memberIds.length }));

  const seriesByCountry = await fetchPlaystyleHistoryMany(memberIds, Date.now() - PLAYSTYLE_DELTA_WINDOW_MS);
  if (currentSphereId !== primaryId) return;
  paintPlaystyleDelta(sumPlaystyleDeltas(seriesByCountry), counts.known);
}

/** Chiamata da map.js in modalità 'sphere'. `primaryId` null chiude. */
export function selectSphereInPanel(primaryId) {
  if (primaryId) renderSpherePanel(primaryId);
  else closePanel();
}

export function getCurrentSphereId() {
  return currentSphereId;
}

/* ── PANNELLO BLOCCO (WarEra+) ──
   Mostrato al posto del pannello nazione quando in modalità 'blocs' si
   seleziona un blocco (vedi map.js:_onRegionClick, che chiama
   selectBlocInPanel). Dati aggregati del blocco, poi in fondo i
   parlamenti di OGNI nazione membro, uno per uno (non aggregati) —
   ognuno è un'istanza indipendente di renderParliamentChart, resa
   possibile dal fix del token anti-race-condition (era un contatore
   globale, ora per-contenitore: vedi parliamentChart.js). */
function buildBlocPanelHtml(allianceId) {
  const alliance = state.allianceMap.get(allianceId);
  if (!alliance) return `<div class="wp-panel-empty">Bloc not found.</div>`;

  const memberIds = getBlocMemberIds(allianceId);
  // WarEra+: ordinati per popolazione attiva decrescente — sia per la
  // lista visualizzata sia per l'ordine di caricamento dei parlamenti
  // (vedi renderBlocPanel), così le nazioni più rilevanti si riempiono
  // per prime.
  const members = memberIds
    .map(id => state.nationMap.get(id))
    .filter(Boolean)
    .sort((a, b) => (b?.rankings?.countryActivePopulation?.value || 0) - (a?.rankings?.countryActivePopulation?.value || 0));
  const color = state.allianceColorMap.get(allianceId) || '#888888';

  const totalPop = members.reduce((s, n) => s + (n?.rankings?.countryActivePopulation?.value || 0), 0);
  const totalWealth = members.reduce((s, n) => s + (n?.rankings?.countryWealth?.value ?? n?.money ?? 0), 0);
  const totalWeeklyDamage = members.reduce((s, n) => s + (n?.rankings?.weeklyCountryDamages?.value || 0), 0);
  // WarEra+: danno settimanale medio per player attivo — utile per
  // confrontare l'intensità militare di blocchi con popolazioni molto
  // diverse (un blocco piccolo ma aggressivo può avere un valore più
  // alto di uno grande ma passivo).
  const damagePerPlayer = totalPop > 0 ? totalWeeklyDamage / totalPop : 0;
  const totalRegionDiff = blocRegionDiff(members);
  const warTargets = getBlocWarTargets(allianceId);
  const defTargets = getBlocExternalDefensivePacts(allianceId);
  const { wars: warBlocs, allies: defactoAllies } = getBlocRelations(allianceId);

  return `
    <div class="wp-panel-header">
      ${alliance.avatarUrl
        ? `<img class="wp-bloc-avatar" src="${alliance.avatarUrl}" alt="" onerror="this.style.display='none'; this.nextElementSibling.style.display='block';">
           <div class="wp-bloc-swatch" style="background:${color}; display:none;"></div>`
        : `<div class="wp-bloc-swatch" style="background:${color};"></div>`}
      <div>
        <div class="wp-panel-name">${escapeHtml(alliance.name)}</div>
        <span class="wp-panel-bloc" style="background:${withAlpha(color, .13)};color:${color}">${members.length} nations</span>
      </div>
      ${pinStarHtml('alliance', allianceId)}
    </div>

    <div id="wp-panel-bloc-playstyle"></div>

    <div class="wp-panel-grid">
      <div class="wp-stat"><div class="wp-stat-label">${t('population_label')}</div><div class="wp-stat-value">${fmt(totalPop)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('wealth_label')}</div><div class="wp-stat-value">${fmt(totalWealth)}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('weekly_damage_label')}</div><div class="wp-stat-value">${fmt(totalWeeklyDamage)}</div></div>
      ${citizensStatHtml()}
      ${dailyDamageStatHtml()}
      <div class="wp-stat"><div class="wp-stat-label">${t('damage_per_player_label')}</div><div class="wp-stat-value">${damagePerPlayer >= 1000 ? fmt(damagePerPlayer) : damagePerPlayer.toFixed(1)}</div></div>
      ${regionDiffStatHtml(totalRegionDiff)}
      ${allianceBonusStatHtml(members)}
      <div class="wp-stat"><div class="wp-stat-label">${t('active_wars_label')}</div><div class="wp-stat-value">${warTargets.length}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">${t('defensive_pacts_label')}</div><div class="wp-stat-value">${defTargets.length}</div></div>
      <div class="wp-stat"><div class="wp-stat-label">🤝 ${t('defacto_allies_title')}</div><div class="wp-stat-value">${defactoAllies.length}</div></div>
    </div>

    ${warBlocs.length ? `
      <div class="wp-panel-section-title">${t('defacto_wars_title')}</div>
      ${warBlocs.map(b => `
        <div class="wp-panel-row"><span>${escapeHtml(b.name)}</span><span style="color:#e05252;">${b.warCount}/${b.memberCount} ${t('at_war_label')}</span></div>
      `).join('')}
    ` : ''}

    ${defactoAllies.length ? `
      <div class="wp-panel-section-title">${t('defacto_allies_title')}</div>
      ${defactoAllies.map(b => `
        <div class="wp-panel-row"><span>${escapeHtml(b.name)}</span><span style="color:#2ecc71;">${b.pactedCount}/${b.memberCount} ${t('pacted_label')}</span></div>
      `).join('')}
    ` : ''}

    <div class="wp-panel-section-title">${t('parliament_government')} — ${t('current')}</div>
    <div id="wp-bloc-parliaments">
      ${members.map(m => {
        const code = getNationCode(m._id, m);
        const flagUrl = getFlagUrl(code);
        return `
        <div class="wp-bloc-member-block">
          <div class="wp-bloc-member-header">
            ${flagUrl ? `<img class="wp-bloc-member-flag" src="${flagUrl}" alt="" onerror="this.style.display='none'">` : ''}
            <span>${escapeHtml(m.name)}</span>
          </div>
          <div class="wp-bloc-member-ps" id="wp-bloc-ps-${m._id}"></div>
          <div class="wp-parliament-embed" id="wp-parliament-bloc-${m._id}">
            <div class="wp-parliament-loading wp-parliament-queued">⏳ ${t('queued_parliament')}</div>
          </div>
        </div>`;
      }).join('')}
    </div>
  `;
}

// WarEra+: caricamento a gruppi dei parlamenti del blocco. Prima versione
// (scaglionava l'avvio di ogni singola nazione) restava comunque a ~3
// richieste HTTP per nazione, quindi con un blocco di 21 membri il totale
// restava alto anche distribuito nel tempo — "non davvero raggruppato",
// come giustamente segnalato. Ora fetchGroupSeatsData/fetchGroupUserData
// (parliamentChart.js) raggruppano la STESSA fase su un intero gruppo di
// nazioni in poche richieste fisse, indipendentemente da quante nazioni
// contiene il gruppo.
//
// La versione precedente divideva i membri in due gruppi (primi 10
// subito, resto dopo 1 minuto di pausa) per stare ancora più larghi col
// rate limit. Rimossa su richiesta per verificare se il solo batching di
// gruppo (poche richieste fisse invece che una per nazione) basta da
// solo: se il 429 dovesse ripresentarsi con blocchi molto numerosi, la
// divisione in due gruppi con pausa è la prima cosa da reintrodurre.
let _blocQueueToken = 0;

async function _renderMemberGroup(myQueueToken, members) {
  const ids = members.map(m => m._id);

  await fetchGroupSeatsData(ids);
  if (myQueueToken !== _blocQueueToken) return; // un altro blocco è stato selezionato nel frattempo
  members.forEach(m => {
    const container = document.getElementById(`wp-parliament-bloc-${m._id}`);
    // renderParliamentSeats trova i dati già in cache (appena popolati da
    // fetchGroupSeatsData): nessuna nuova fetch, solo disegno del grafico.
    if (container) renderParliamentSeats(container, m._id);
  });

  await fetchGroupUserData(ids);
  if (myQueueToken !== _blocQueueToken) return;
  members.forEach(m => {
    const container = document.getElementById(`wp-parliament-bloc-${m._id}`);
    if (container) renderParliamentAvatars(container, m._id);
  });
}

async function _renderBlocParliamentsQueued(members) {
  const myQueueToken = ++_blocQueueToken;
  await _renderMemberGroup(myQueueToken, members);
}

function renderBlocPanel(allianceId) {
  const alliance = state.allianceMap.get(allianceId);
  if (!alliance) return;
  currentBlocId = allianceId;
  currentNationId = null;
  _setSphere(null);
  sphereOverviewOpen = false;
  currentOverviewMode = null;
  contentEl.innerHTML = overviewBackHtml() + buildBlocPanelHtml(allianceId);
  hidePanelPeek();
  openPanelNow();
  wireOverviewBack();
  wirePinStar();

  // Stesso ordine (popolazione decrescente) usato per costruire l'HTML
  // in buildBlocPanelHtml, così il primo gruppo caricato è anche quello
  // mostrato per primo nella lista.
  const members = getBlocMemberIds(allianceId)
    .map(id => state.nationMap.get(id))
    .filter(Boolean)
    .sort((a, b) => (b?.rankings?.countryActivePopulation?.value || 0) - (a?.rankings?.countryActivePopulation?.value || 0));

  renderBlocPlaystyle(allianceId, members.map(m => m._id));
  paintDailyDamage(members, () => currentBlocId === allianceId);
  paintCitizens(members.map(m => m._id), () => currentBlocId === allianceId);
  _renderBlocParliamentsQueued(members);
}

/** Chiamata da map.js quando si seleziona/deseleziona un blocco in modalità 'blocs'. */
export function selectBlocInPanel(allianceId) {
  if (allianceId) {
    renderBlocPanel(allianceId);
  } else if (state.coloringMode === 'blocs') {
    // Deselezionare un blocco restando in vista alleanze non e' "chiudi il
    // pannello" ma "torna all'elenco": il livello sopra esiste, da quando
    // la vista ha un riepilogo suo (viewOverview.js).
    renderViewOverviewPanel('blocs');
  } else {
    closePanel();
  }
}

export function closePanel() {
  hidePanelPeek();
  // WarEra+ fix: `panelEl` si popola in initCountryPanel(), ma closePanel può
  // arrivare PRIMA — map.js:setColoringMode chiama selectBlocInPanel(null) via
  // import() dinamico, e in boot quella catena si risolve mentre il pannello
  // non è ancora montato. Il risultato era un "Cannot read properties of
  // undefined (reading 'classList')" a ogni avvio: invisibile all'utente
  // (rejection non gestita dentro una .then) ma reale, e interrompeva il resto
  // della funzione — comprese le variabili di stato qui sotto, che restavano
  // a puntare una selezione ormai chiusa. Lo stato si azzera comunque.
  if (panelEl) {
    panelEl.classList.remove('open');
    panelEl.setAttribute('aria-hidden', 'true');
  }
  document.body.classList.remove('wp-panel-open');
  currentNationId = null;
  currentBlocId = null;
  _setSphere(null);
  sphereOverviewOpen = false;
  currentOverviewMode = null;
  overviewOrigin = null;
  _blocQueueToken++; // interrompe qualunque coda di caricamento parlamenti in corso
  dropBack('panel');
}

export function getCurrentNationId() {
  return currentNationId;
}

/**
 * Aggancia il pannello alla mappa. Va chiamato dopo che la mappa è
 * pronta e i layer esistono (evento 'wareraplus:diplomacy-ready').
 */
export function initCountryPanel() {
  panelEl = document.getElementById('wp-country-panel');
  contentEl = document.getElementById('wp-panel-content');
  closeBtn = document.getElementById('wp-panel-close');

  closeBtn.addEventListener('click', () => {
    // Tracciato QUI, non dentro closePanel(): quella è condivisa anche da
    // selectBlocInPanel(null) (side-effect di un cambio modalità/
    // deselezione blocco, non una vera chiusura voluta dall'utente) — in
    // quel percorso il click sulla ✕ non c'è mai stato.
    trackEvent('nation-panel-close');
    closePanel();
  });
  ensureBackBar();
  initPanelResize();

  // Ri-renderizza il pannello (stringhe tradotte) se la lingua cambia
  // mentre una nazione o un blocco è già selezionato.
  window.addEventListener('wareraplus:langchange', () => {
    if (currentNationId) render(currentNationId);
    else if (currentBlocId) renderBlocPanel(currentBlocId);
    else if (currentSphereId) renderSpherePanel(currentSphereId);
    else if (sphereOverviewOpen) renderSphereOverviewPanel();
    else if (currentOverviewMode) renderViewOverviewPanel(currentOverviewMode);
  });

  // Ri-renderizza SOLO i grafici parlamento (non l'intero pannello, che
  // perderebbe inutilmente scroll/focus) quando il pannello viene
  // ridimensionato o la finestra cambia dimensione — i dati restano gli
  // stessi (cache), cambia solo il layout SVG per la nuova larghezza.
  // In modalità blocco, ri-renderizza il grafico di OGNI membro.
  window.addEventListener('wareraplus:panel-resized', () => {
    if (currentNationId) {
      const parliamentContainer = document.getElementById('wp-parliament-container');
      if (parliamentContainer) renderParliamentChart(parliamentContainer, currentNationId);
    } else if (currentBlocId) {
      // Solo le nazioni già caricate (in cache): il secondo gruppo,
      // ancora in attesa del ritardo di un minuto, non deve scattare in
      // anticipo solo perché l'utente ha ridimensionato il pannello.
      getBlocMemberIds(currentBlocId).forEach(id => {
        if (!hasParliamentSeatsCached(id)) return;
        const container = document.getElementById(`wp-parliament-bloc-${id}`);
        if (container) renderParliamentChart(container, id);
      });
    }
  });

  if (!state.map) {
    console.warn('WarEra+ countryPanel: state.map non pronto, riprovo tra poco');
    setTimeout(initCountryPanel, 300);
    return;
  }

  const layerId = 'regions-fill';
  state.map.on('click', layerId, (e) => {
    if (!e.features?.[0]) return;
    // WarEra+: mentre la time machine è aperta, il click mostra il
    // proprietario storico (src/app/timeMachine.js, listener separato sullo
    // stesso layer) — non deve aprire ANCHE il pannello nazione live. Stesso
    // guard di map.js:_onRegionClick, ma questo listener è indipendente
    // (bindato qui, non passa da _onRegionClick) quindi va ripetuto.
    if (state.timeMachineActive) return;
    // In modalità 'blocs' la selezione è gestita da map.js:_onRegionClick,
    // che chiama selectBlocInPanel() per mostrare il pannello blocco —
    // altrimenti questo listener e quello di map.js, entrambi agganciati
    // allo stesso evento click MapLibre, andrebbero in conflitto (uno
    // mostrerebbe la singola nazione, l'altro il blocco).
    if (state.coloringMode === 'blocs') return;
    // WarEra+: in vista Migrazioni il click mette a fuoco la nazione nel
    // riepilogo della vista (map.js → migrationFlows.js); aprire qui il
    // pannello nazione lo sostituirebbe, frecce senza spiegazione.
    if (state.coloringMode === 'migration' || state.coloringMode === 'funding') return;
    // WarEra+ (feedback utente): su mobile il pannello a schermo intero non
    // si apre più da solo al click — nasconderebbe mappa/diplomazia sotto
    // finché non lo si chiude. nationTooltip.js mostra un tooltip leggero
    // con un bottone esplicito "Full Details" che chiama selectNationInPanel
    // (sotto) quando l'utente vuole davvero i dettagli estesi. Su desktop
    // resta automatico com'era: lì il pannello è una sidebar, non copre la
    // mappa, niente da nascondere.
    const isMobile = window.innerWidth <= 768 || 'ontouchstart' in window;
    if (isMobile) return;
    const props = e.features[0].properties;
    const nid = state.mapSource === 'original' ? props.initialCountryId : props.countryId;
    if (nid) render(nid);
  });
}

/** Permette a Political View (via postMessage) o ad altri moduli di aprire il pannello per id */
export function selectNationInPanel(nationId) {
  if (nationId && state.nationMap?.has(nationId)) render(nationId);
}
