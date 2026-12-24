// battleMarkers.js - versione completa con gestione 429 e cache

import { state } from './state.js';
import maplibregl from 'maplibre-gl';
import { fetchActiveBattles, setBattleHeatmap } from './battleHeatmap.js';
import { trpcBatch, escapeHtml, getNation } from './utils.js';
import { bT, clock, dmg, flagHtml, kindText, money, nameOf, rate, stakeText } from './battleTexts.js';
import { highlightBattleRegion, clearBattleRegionHighlight } from './map.js';
import { trackEvent } from '../shared/analytics.js';
// WarEra+: quando finisce il round e la battaglia, stesso calcolo della
// sezione Battaglie e delle Operazioni (src/shared/battleTiming.js).
import { stimaBattaglia, fraQuanto } from '../shared/battleTiming.js';
import { openBattlePanel, updateBattlePanel, closeBattlePanel, frameBattle, battlePanelId } from './battlePanel.js';
import { lT } from './legendI18n.js';

let markers = new Map(); // battleId -> { marker, el } — SOLO le battaglie attualmente nel viewport (vedi _syncMarkersToViewport)
let markersEnabled = true;
let lastSuccessfulBattles = [];

// WarEra+: con molte battaglie attive in giro per il mondo, prima si creava
// e aggiornava un vero Marker DOM (con tutto il markup di buildMarkerMarkup)
// per OGNUNA, comprese quelle dall'altra parte del mondo rispetto a quello
// che si sta guardando — inutile lavoro DOM ogni ~30s. Filtrate al viewport
// per alleggerire il tool, come richiesto. battleCache tiene i DATI di TUTTE le battaglie
// attive (serve comunque per sapere cosa è ancora attivo), ma i Marker DOM
// veri e propri (in `markers`, sopra) vengono creati SOLO per quelle il cui
// centroide ricade nel viewport corrente (state.map.getBounds()). Un
// listener 'moveend' risincronizza la lista ad ogni pan/zoom SENZA nuove
// chiamate di rete (usa i dati già in cache), rispettando il principio di
// non moltiplicare le fetch in loop (vedi CLAUDE.md).
let battleCache = new Map(); // battleId -> { battle, regionName, liveData, totalAttackerDmg, totalDefenderDmg, centroid }
let _viewportSyncBound = false;

// ==================== WarEra+: nelle viste tematiche le battaglie sono punti ====
// Le schede coprivano mezza Europa anche dove la domanda era un'altra
// (popolazione, produzione, migrazioni…). Lì ogni battaglia è un punto e
// quelle vicine un punto solo col numero. In Diplomazia e in Bonus battaglia,
// dove le battaglie SONO la domanda, sono segnaposto (vedi _placeMarkers).
const CARD_MODES = new Set(['diplomacy', 'battleBonus', 'battleHeatmap']);
const _dotsMode = () => !CARD_MODES.has(state.coloringMode);
let _styledAsDots = null;
const DOT_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M4 4l13 13M20 4L7 17M14.5 19.5l5-5M4.5 14.5l5 5"/></svg>';

function dotMarkup(battle, regionName) {
  const title = lT('dot', {
    a: getNation(battle.attacker?.country)?.name || '—',
    d: getNation(battle.defender?.country)?.name || '—', r: regionName || '—',
  });
  return `<span class="wp-bm-dot" role="button" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${DOT_SVG}</span>`;
}

/** Da setColoringMode: passa da schede a punti (o torna indietro). */
export function syncMarkerStyle() {
  const dots = _dotsMode();
  if (dots === _styledAsDots) return;
  _styledAsDots = dots;
  hideTip();
  _syncMarkersToViewport();
}

// WarEra+: solo nelle viste tematiche, il punto col numero al posto di un
// gruppo di battaglie vicine. Chiave = battleId della più grossa del gruppo.
// Ricostruiti a ogni _clusterDots (poche decine al massimo).
let clusterMarkers = new Map();

// WarEra+ perf: un maplibregl.Marker ATTACCATO alla mappa resta agganciato
// ai suoi eventi 'move'/'moveend' e viene riproiettato ad ogni movimento
// anche quando il suo elemento è display:none. Col decluttering per cluster
// la maggior parte dei marker è nascosta (misurato dal vivo: 23 su 34 in una
// situazione normale) e pagava quel costo per niente, oltre a tenere altri
// 23 nodi nel DOM sopra al canvas.
// Staccarli davvero — Marker.remove() sgancia i listener e toglie il nodo —
// e riattaccarli quando tornano visibili costa quanto il display:none di
// prima, ma azzera il lavoro per-movimento. Il display resta comunque
// allineato: è quello che il resto del file legge come "stato visibile".
// NB: Marker.addTo() chiama this.remove() come prima cosa, quindi è
// idempotente — riattaccare un marker già attaccato è sicuro.
// WarEra+ fix: idempotente sì, ma addTo() STACCA e riattacca il nodo, e
// _declutterMarkers lo chiamava a ogni moveend su tutti i marker già
// visibili — un clic premuto in quell'istante andava perso (vedi
// updateMarkerEl). Se il nodo è già nel documento si lascia dov'è.
function _setMarkerVisible(entry, visible) {
  if (!entry) return;
  entry.el.style.display = visible ? '' : 'none';
  if (visible) {
    if (state.map && !entry.el.isConnected) entry.marker.addTo(state.map);
    // maplibre, attaccandolo, lo chiama "Map marker".
    if (entry.el._label) entry.el.setAttribute('aria-label', entry.el._label);
  } else {
    try { entry.marker.remove(); } catch (e) {}
  }
}

function _inBounds(centroid) {
  if (!state.map || !centroid) return false;
  try {
    return state.map.getBounds().contains(centroid);
  } catch (e) {
    return true; // in caso di errore imprevisto, meglio mostrare che nascondere per sbaglio
  }
}

function _syncMarkersToViewport() {
  if (!markersEnabled || !state.map) return;
  battleCache.forEach((d, battleId) => {
    const inView = _inBounds(d.centroid);
    const existing = markers.get(battleId);
    if (inView) {
      if (existing) {
        existing.marker.setLngLat(d.centroid);
        existing.el._battleData = d;
      } else {
        const el = buildMarkerEl(d);
        markers.set(battleId, { marker: new maplibregl.Marker({ element: el }).setLngLat(d.centroid), el });
      }
    } else if (existing) {
      try { existing.marker.remove(); } catch (e) {}
      markers.delete(battleId);
    }
  });
  const zoom = state.map.getZoom();
  const spots = _dotsMode() ? _clusterDots()
    : zoom < FAR_ZOOM && !battlePanelId() ? _groupMarkers() : _placeMarkers(zoom);
  // WarEra+: dove stanno punti e segnaposto, perché i nomi li scansino invece
  // di finirci sotto a metà (labelLayout.js). Riquadro in pixel dal punto.
  if (JSON.stringify(spots) !== JSON.stringify(state.battleSpots || [])) {
    state.battleSpots = spots;
    state.map.triggerRepaint();
  }
}

/* ══ WarEra+ 2026-12-24 — da lontano gruppi, da vicino ognuna al suo posto ══
   Sotto FAR_ZOOM (la vista di partenza) la domanda è DOVE si combatte: ogni
   battaglia è un segnaposto minuscolo sul suo punto e quelle vicine stanno
   sotto la più combattuta, con la bolla "+N" che ci porta (_groupMarkers;
   richiesta dell'utente: da lontano sempre piccoli e raggruppati).
   Più da vicino i gruppi si sciolgono e il segnaposto ha tre misure; quale
   tocca a chi lo decide il posto:
     card   bandiere, punti, round vinti, barra del fronte e, se ci sono
            soldi da prendere, la taglia di ogni lato che la paga; da vicino
            anche regione e tempo che manca. Solo le battaglie grosse;
     mini   lo stesso in piccolo, con la sola taglia più alta. Le altre;
     medal  un tondo con le due bandiere e l'anello del fronte, dove una
            mini non ci sta.
   Per ognuna, dalla battaglia più combattuta in giù, si prova la misura più
   ricca nelle otto direzioni attorno al punto vero, a cui resta legata da un
   gambo, e poi quella sotto. Il puntino resta per chi non trova posto nemmeno
   da tondo e per le altre battaglie quando ne è aperta una. */
const FAR_ZOOM = 3.5;
const TINY = [96, 24];
const BIG_DAMAGE = 2e7;             // danno del round oltre cui si leggono i punti
const NEAR_ZOOM = 5, NEAR_ZOOM_PHONE = 5.5;
const SIZE = { card: [150, 32], mini: [114, 31], medal: [30, 30] };
const REGION_ROW = 18;              // riga in più col nome della regione
const PAY_ROW = { card: 11, mini: 8 }; // quanto alza la riga con taglia o tempo
const SOON_MS = 60 * 60000;         // il tempo si scrive solo nell'ultima ora
const STEM = 16;                    // dal punto al bordo del segnaposto
const AROUND = [[0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1]];
const _phone = () => window.innerWidth <= 768;

function _placeMarkers(zoom) {
  _clearClusters();
  const map = state.map, box = map.getContainer().getBoundingClientRect();
  const focus = battlePanelId();
  const near = zoom >= (_phone() ? NEAR_ZOOM_PHONE : NEAR_ZOOM);
  const top = _phone() ? 88 : 76;   // barra menù e ticker, che stanno sopra la mappa
  const list = [...markers].map(([id, m]) => {
    const d = battleCache.get(id);
    return d && { id, m, d, p: map.project(d.centroid), total: d.totalAttackerDmg + d.totalDefenderDmg };
  }).filter(Boolean).sort((a, b) => b.total - a.total);
  const busy = [], spots = [];
  const hit = (a, b) => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

  for (const e of list) {
    if (e.id === focus) { _setMarkerVisible(e.m, false); continue; }
    const r = roundDamage(e.d);
    const rich = near || (!_phone() && r.atk + r.def > BIG_DAMAGE);
    let off = null, kind = 'spot';
    // Con una battaglia aperta le altre stanno in disparte: solo puntini.
    search: for (const k of focus ? [] : rich ? ['card', 'mini', 'medal'] : ['mini', 'medal']) {
     const w = SIZE[k][0];
     const h = SIZE[k][1] + (k === 'medal' ? 0 : (near && k === 'card' ? REGION_ROW : 0) + (payRow(e.d, k, near) ? PAY_ROW[k] : 0));
     // Il tondo sta sul punto; di lato solo se lì è già occupato.
     for (const [dx, dy] of k === 'medal' ? [[0, 0], ...AROUND] : AROUND) {
      const cx = dx * (w / 2 + STEM), cy = dy * (h / 2 + STEM);
      const b = { x0: e.p.x + cx - w / 2 - 3, x1: e.p.x + cx + w / 2 + 3, y0: e.p.y + cy - h / 2 - 3, y1: e.p.y + cy + h / 2 + 3 };
      if (b.x0 < 4 || b.x1 > box.width - 4 || b.y0 < top || b.y1 > box.height - 4) continue;
      if (busy.some(o => hit(b, o))) continue;
      if (list.some(o => o !== e && o.p.x > b.x0 - 9 && o.p.x < b.x1 + 9 && o.p.y > b.y0 - 9 && o.p.y < b.y1 + 9)) continue;
      off = [cx, cy];
      kind = k;
      busy.push(b);
      spots.push({ at: e.d.centroid, card: true, x0: Math.round(cx - w / 2), x1: Math.round(cx + w / 2), y0: Math.round(cy - h / 2), y1: Math.round(cy + h / 2) });
      break search;
     }
    }
    busy.push({ x0: e.p.x - 10, x1: e.p.x + 10, y0: e.p.y - 10, y1: e.p.y + 10 });
    spots.push({ at: e.d.centroid, x0: -9, x1: 9, y0: -9, y1: 9 });
    renderMarker(e.m, kind, near, off);
    _setMarkerVisible(e.m, true);
  }
  return spots;
}

const _spotsNow = () => [...markers].map(([battleId, m]) => {
    const d = battleCache.get(battleId);
    return d && { battleId, m, d, total: d.totalAttackerDmg + d.totalDefenderDmg, p: state.map.project(d.centroid) };
  }).filter(Boolean);

/** Battaglie che si toccherebbero, dalla più combattuta (componenti connesse
 *  in pixel: A tocca B, B tocca C → un gruppo). */
function _groupsWithin(w, h) {
  const entries = _spotsNow();
  const parent = entries.map((_, i) => i);
  const find = (i) => { while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; } return i; };
  for (let i = 0; i < entries.length; i++) {
    for (let j = i + 1; j < entries.length; j++) {
      if (Math.abs(entries[i].p.x - entries[j].p.x) < w && Math.abs(entries[i].p.y - entries[j].p.y) < h) parent[find(i)] = find(j);
    }
  }
  const groups = new Map();
  entries.forEach((e, i) => {
    const r = find(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(e);
  });
  return [...groups.values()].map(g => g.sort((a, b) => b.total - a.total));
}

/** Da lontano: la più combattuta di ogni gruppo, e quante altre ne copre. */
function _groupMarkers() {
  _clearClusters();
  const [w, h] = TINY;
  // Ogni battaglia prende sotto di sé solo quelle che coprirebbe: a catena, dal
  // telefono, Europa, Medio Oriente e Africa diventavano un solo "+14".
  const groups = [];
  for (const e of _spotsNow().sort((a, b) => b.total - a.total)) {
    const near = groups.find(([g]) => Math.abs(g.p.x - e.p.x) < w + 12 && Math.abs(g.p.y - e.p.y) < h + 16);
    if (near) near.push(e); else groups.push([e]);
  }
  return groups.map((group) => {
    group.forEach((e, i) => {
      if (!i) renderMarker(e.m, 'tiny', false, null);
      _setMarkerVisible(e.m, !i);
    });
    if (group.length > 1) _createClusterBubble(group, [w / 2 - 1, -h / 2 - 1]);
    return { at: group[0].d.centroid, card: true, x0: -w / 2, x1: w / 2, y0: -h / 2, y1: h / 2 };
  });
}

/** Viste tematiche: punti, e un punto solo col numero dove sono vicini. */
function _clusterDots() {
  _clearClusters();
  return _groupsWithin(14 * 1.4, 14 * 1.4).map((group) => {
    group.forEach(e => {
      renderMarker(e.m, 'dot', false, null);
      _setMarkerVisible(e.m, group.length === 1);
    });
    if (group.length > 1) _createClusterBubble(group);
    return { at: group[0].d.centroid, x0: -11, x1: 11, y0: -11, y1: 11 };
  });
}

function _clearClusters() {
  clusterMarkers.forEach(({ marker }) => { try { marker.remove(); } catch (e) {} });
  clusterMarkers.clear();
}

/** @param offset da lontano la bolla "+N" sta sull'angolo del segnaposto; senza,
 *  è il punto col numero delle viste tematiche. */
function _createClusterBubble(group, offset) {
  const title = lT('dots', { n: group.length });
  const el = document.createElement('div');
  el.className = `battle-cluster-bubble ${offset ? 'is-corner' : 'wp-bm-dotwrap'}`;
  el.innerHTML = `<span class="${offset ? 'wp-bm-more' : 'wp-bm-dot is-many'}" role="button" title="${escapeHtml(title)}" aria-label="${escapeHtml(title)}">${offset ? `+${group.length - 1}` : group.length}</span>`;
  el.style.zIndex = offset ? '2060' : '1950';
  el.addEventListener('click', (e) => { e.stopPropagation(); e.preventDefault(); _zoomToCluster(group); });
  const marker = new maplibregl.Marker({ element: el, offset: offset || [0, 0] }).setLngLat(group[0].d.centroid).addTo(state.map);
  clusterMarkers.set(group[0].battleId, { marker, el });
}

// Zoom su tutto il gruppo, con un tetto (battaglie quasi nello stesso punto).
function _zoomToCluster(group) {
  if (!state.map || !group.length) return;
  const bounds = new maplibregl.LngLatBounds();
  group.forEach(e => bounds.extend(e.d.centroid));
  state.map.fitBounds(bounds, { padding: 80, maxZoom: 7, duration: 500 });
}

function _bindViewportSync() {
  if (_viewportSyncBound || !state.map) return;
  _viewportSyncBound = true;
  // 'moveend' copre sia il pan sia lo zoom (maplibre spara move/moveend per
  // qualunque cambio di camera, non solo il pan) — un solo listener basta
  // sia per il filtro al viewport sia per il refresh zoom-dependent sopra.
  state.map.on('moveend', _syncMarkersToViewport);
  // WarEra+: l'anteprima è ferma sullo schermo, la mappa sotto no.
  state.map.on('movestart', hideTip);
}

// ==================== BATTAGLIA APERTA ====================
/* WarEra+ 2026-12-24 — la scheda in basso al centro non c'è più: copriva
   proprio la regione contesa, e la legenda. Al suo posto un pannello a destra
   (battlePanel.js), foglio dal basso sul telefono. Il nome della funzione è
   rimasto perché la chiamano in molti: è il punto unico da cui si lascia una
   battaglia (✕, clic sulla mappa, Esc, Indietro, clic sullo stesso
   segnaposto), pannello e colori della mappa insieme. */
export function hideBattleTooltip() {
  hideTip();
  closeBattlePanel();
  showAllMarkers();
  clearBattleRegionHighlight();
  if (state.coloringMode === 'battleHeatmap') {
    import('./battleHeatmap.js').then(m => m.exitBattleHeatmap());
  }
}

// Click fuori per chiudere. "Fuori" vuol dire sulla mappa, non su un altro
// pannello dell'interfaccia: aprire il menu o toccare un interruttore non
// deve chiudere la battaglia (bug già segnalato una volta).
const BATTLE_KEEP_OPEN_SELECTORS = [
  '#wp-battle-panel',
  '#wp-battle-view',
  '.battle-marker',
  '#hamburger-menu',
  '#hamburger-btn',
  '#wp-top-controls',
  '#bloc-stats-btn',
  '#bloc-stats-page',
  '#wp-battles-toggle-btn',
  '#legend-container',
  '#wp-country-panel',
  '#wp-political-overlay',
  '#nation-tooltip',
  '#toast-container',
].join(', ');

document.addEventListener('click', (e) => {
  // isConnected: un clic che ridisegna il pannello toglie il suo bersaglio
  // dal documento prima di arrivare qui, e sembrerebbe "fuori".
  if (battlePanelId() && e.target.isConnected && !e.target.closest(BATTLE_KEEP_OPEN_SELECTORS)) hideBattleTooltip();
});

// ==================== ANTEPRIMA AL PASSAGGIO ====================
// Quello che il segnaposto non ha posto per dire: nomi interi, punti, chi ha
// il fronte, cosa vale il round e quando può finire. Solo con mouse e
// tastiera: col dito il tocco apre subito la battaglia.
let _tipFor = null;

function hideTip() {
  _tipFor = null;
  const el = document.getElementById('wp-battle-tip');
  if (el) el.hidden = true;
}

function showTip(el) {
  const d = el._battleData;
  if (!d || !el.isConnected) return;
  import('./nationTooltip.js').then(m => { if (_tipFor === el) m.hide(); });
  let tip = document.getElementById('wp-battle-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'wp-battle-tip';
    tip.setAttribute('role', 'tooltip');
    document.body.appendChild(tip);
  }
  _tipFor = el;
  const b = d.battle, est = stimaBattaglia(b), r = roundDamage(d);
  const def = b.defender?.country, atk = b.attacker?.country;
  const lead = r.atk + r.def > 0 ? bT('hasFront', { n: nameOf(r.def >= r.atk ? def : atk) }) : bT('noHits');
  const o = offers(d), R = b.roundsToWin || 2;
  const row = (id, cls, pts, won, hit, pay) => `<div class="wp-bt-row">${flagHtml(id)}<span>${escapeHtml(nameOf(id))}</span>${pips(won, R, cls)}<b class="${cls}">${pts}</b></div>
    <div class="wp-bt-more">${escapeHtml(bT('whoSide', { v: dmg(hit) }))}${pay ? `<span><i class="wp-bm-coin"></i>${rate(pay.per)}, ${escapeHtml(bT('left', { v: money(pay.pool) }))}</span>` : ''}</div>`;
  tip.innerHTML = `<h3>${escapeHtml(d.regionName || nameOf(def))}</h3><small>${escapeHtml(kindText(b, est.round))}</small>
    ${row(def, 'wp-c-def', est.pd, est.d, r.def, o.def)}${row(atk, 'wp-c-atk', est.pa, est.a, r.atk, o.atk)}
    <p>${escapeHtml(`${lead} ${stakeText(b, est.d, est.a)} ${bT('notBefore', { t: clock(est.fineRound) })}`)}</p>`;
  tip.hidden = false;
  const m = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  let x = m.right + 12;
  if (x + w > window.innerWidth - 10) x = m.left - 12 - w;
  tip.style.left = `${Math.round(Math.max(10, x))}px`;
  tip.style.top = `${Math.round(Math.max(10, Math.min(window.innerHeight - h - 10, m.top + m.height / 2 - h / 2)))}px`;
}

// ==================== TOGGLE ====================
export function toggleBattleMarkers(enabled) {
  markersEnabled = enabled;
  if (enabled) {
    updateBattleMarkers();
  } else {
    clearMarkers();
  }
  const toggle = document.getElementById('checkActiveBattles');
  if (toggle) toggle.checked = enabled;
}

// ==================== HELPER: REGION DATA ====================
// Batcha in un solo POST tutte le regioni non ancora in cache (era una
// fetch sequenziale per battaglia). Vedi warera-api-batching.md.
async function fetchRegionDataBatch(regionIds) {
  // WarEra+ perf: posizione e nome di TUTTE le regioni sono già in
  // state.regionData (region.getRegionsObject, caricata al boot prima del
  // primo giro dei marker): region.getById resta solo per un id che lì
  // manca (regione nuova fra due poll del server di cache).
  for (const id of new Set(regionIds)) {
    if (!id || state.regionCache.has(id)) continue;
    const region = state.regionData?.[id];
    if (!region?.position) continue;
    state.regionCache.set(id, {
      position: region.position,
      name: region.name || region.mainCity || '',
    });
  }
  const toFetch = [...new Set(regionIds)].filter(id => id && !state.regionCache.has(id));
  if (!toFetch.length) return;
  const calls = toFetch.map(id => ['region.getById', { regionId: id }]);
  const results = await trpcBatch(calls);
  toFetch.forEach((regionId, idx) => {
    const region = results[idx];
    if (!region) return;
    state.regionCache.set(regionId, {
      position: region.position || null,
      name: region.name || region.mainCity || '',
    });
  });
}

// ==================== LIVE BATTLE DATA ====================
// Batcha i dati live di tutte le battaglie in un solo POST (era Promise.all
// a gruppi di 5 -> ceil(N/5) richieste HTTP; ora 1 richiesta fino a 50
// battaglie, chunk automatico oltre). Vedi warera-api-batching.md.
async function fetchLiveBattleDataBatch(battleIds) {
  const liveDataMap = new Map();
  if (!battleIds.length) return liveDataMap;
  const calls = battleIds.map(id => ['battle.getLiveBattleData', { battleId: id }]);
  const results = await trpcBatch(calls, { useWorker: true });
  battleIds.forEach((battleId, idx) => {
    const live = results[idx];
    const round = live?.round || {};
    liveDataMap.set(battleId, live ? {
      attackerDmg: round.attackerDamages || 0,
      defenderDmg: round.defenderDamages || 0,
      round,
    } : null);
  });
  return liveDataMap;
}

// ==================== BUILD MARKER ELEMENT ====================
/** Danno del round in corso: dal vivo se c'è, se no dall'elenco battaglie. */
function roundDamage(d) {
  const l = d.liveData;
  if (l && (l.attackerDmg > 0 || l.defenderDmg > 0)) return { atk: l.attackerDmg, def: l.defenderDmg };
  const r = d.battle.currentRound;
  return { atk: r?.attacker?.damages || 0, def: r?.defender?.damages || 0 };
}

/** Taglia che si può incassare adesso, per lato: prezzo per 1.000 danni e
 *  soldi rimasti. Col salvadanaio vuoto il prezzo resta scritto nel gioco ma
 *  nessuno paga: non si mostra. */
function offers(d) {
  const l = d.liveData?.round, one = (s) => {
    const per = l?.[`${s}MoneyPer1kDamages`] ?? d.battle[s]?.moneyPer1kDamages;
    const pool = l?.[`${s}MoneyPool`] ?? d.battle[s]?.moneyPool;
    return per > 0 && pool >= per ? { per, pool } : null;
  };
  return { def: one('defender'), atk: one('attacker') };
}

/** «≥ 12 min»: prima di allora il round non può finire. Solo nell'ultima ora. */
function soon(d) {
  const t = stimaBattaglia(d.battle).fineRound, left = t - Date.now();
  return left > 0 && left < SOON_MS && d.battle.currentRound?.live?.nextTickAt ? `≥ ${fraQuanto(t)}` : '';
}
/** Riga sotto i punti: le taglie, o il tempo se non ce ne sono (da vicino il
 *  tempo sta già accanto alla regione). */
function payRow(d, kind, near) {
  const o = offers(d);
  // Nella piccola c'è posto per una taglia sola: la più alta.
  if (kind === 'mini' && o.def && o.atk) o[o.def.per >= o.atk.per ? 'atk' : 'def'] = null;
  const one = (x, cls) => `<span class="${cls}">${x ? `<i class="wp-bm-coin"></i>${rate(x.per)}` : ''}</span>`;
  // Due taglie: una moneta sola in mezzo ai due prezzi.
  if (o.def && o.atk) return `<span class="wp-bm-pay"><span class="wp-c-def">${rate(o.def.per)}</span><i class="wp-bm-coin"></i><span class="wp-c-atk">${rate(o.atk.per)}</span></span>`;
  if (o.def || o.atk) return `<span class="wp-bm-pay">${one(o.def, 'wp-c-def')}${one(o.atk, 'wp-c-atk')}</span>`;
  const t = near || kind === 'mini' ? '' : soon(d);
  return t ? `<span class="wp-bm-pay is-time">${t}</span>` : '';
}

const pips = (won, of, cls) => `<span class="wp-bm-pips ${cls}">${Array.from({ length: of }, (_, i) => `<i${i < won ? ' class="on"' : ''}></i>`).join('')}</span>`;

/** @param kind 'dot' vista tematica, 'spot' senza posto, 'medal', 'mini', 'card',
 *  'tiny' da lontano */
function markerMarkup(d, kind, near) {
  const b = d.battle;
  if (kind === 'dot') return dotMarkup(b, d.regionName);
  const r = roundDamage(d), tot = r.atk + r.def;
  const q = tot > 0 ? (r.def / tot * 100).toFixed(1) : 50;
  if (kind === 'spot') return `<span class="wp-bm-spot" style="--q:${q}%"></span>`;
  const def = b.defender?.country, atk = b.attacker?.country, card = kind === 'card';
  const o = offers(d), coin = (kind === 'medal' || kind === 'tiny') && (o.def || o.atk) ? '<i class="wp-bm-coin is-corner"></i>' : '';
  if (kind === 'medal') return `<i class="wp-bm-stem"></i><span class="wp-bm-medal" style="--q:${q}"><span>${flagHtml(def)}${flagHtml(atk)}</span></span>${coin}`;
  const pd = b.currentRound?.defender?.points || 0, pa = b.currentRound?.attacker?.points || 0, R = b.roundsToWin || 2;
  const score = (n, other, cls) => `<b class="${cls}${n < other ? ' is-behind' : ''}">${n}</b>`;
  if (kind === 'tiny') return `<span class="wp-bm-pill is-tiny"><span class="wp-bm-sides">${flagHtml(def)}<span class="wp-bm-score">${score(pd, pa, 'wp-c-def')}${score(pa, pd, 'wp-c-atk')}</span>${flagHtml(atk)}</span>
    <span class="wp-bm-bar"><i style="width:${q}%"></i></span></span>${coin}`;
  return `<i class="wp-bm-stem"></i><span class="wp-bm-pill is-${kind}">${card && near ? `<em><span>${escapeHtml(d.regionName || '')}</span>${soon(d)}</em>` : ''}
    <span class="wp-bm-sides">${flagHtml(def)}<span class="wp-bm-mid"><span class="wp-bm-score">${score(pd, pa, 'wp-c-def')}${pips(b.defender?.wonRoundsCount || 0, R, 'wp-c-def')}${pips(b.attacker?.wonRoundsCount || 0, R, 'wp-c-atk')}${score(pa, pd, 'wp-c-atk')}</span>${payRow(d, kind, near)}</span>${flagHtml(atk)}</span>
    <span class="wp-bm-bar"><i style="width:${q}%"></i></span></span>`;
}

// Aggiorna un marker già montato, senza ricrearlo.
// I dati correnti vivono su el._battleData: i listener (agganciati una volta
// sola alla creazione) li leggono da li', altrimenti resterebbero legati alla
// battaglia catturata nella closure al primo render.
// WarEra+ fix (segnalato: "non mi fa più cliccare le battaglie"): il
// contenuto si riscrive SOLO se è cambiato. Prima ogni moveend riscriveva
// l'innerHTML di tutti i marker visibili anche a dati identici, e se capitava
// fra la pressione e il rilascio del mouse (il clic stesso ferma un'inerzia
// o uno zoom a rotella ancora in corso, e la mappa spara moveend) il nodo
// premuto spariva: Chrome allora NON manda il click (verificato), il marker
// sembrava "trasparente" e restava il tooltip della nazione sotto.
function renderMarker({ marker, el }, kind, near, off) {
  const d = el._battleData, b = d.battle;
  const boxed = kind === 'dot' || kind === 'spot';
  el.classList.toggle('wp-bm-dotwrap', boxed);
  el.style.zIndex = boxed ? 1900 : 2000;
  // Dal segnaposto al punto vero: lunghezza e direzione del gambo.
  const [x, y] = off || [0, 0];
  marker.setOffset([x, y]);
  el.style.setProperty('--stem', `${Math.hypot(x, y).toFixed(1)}px`);
  el.style.setProperty('--turn', `${Math.atan2(x, -y).toFixed(3)}rad`);
  const label = bT('marker', { r: d.regionName || nameOf(b.defender?.country), d: nameOf(b.defender?.country), a: nameOf(b.attacker?.country) });
  el._label = label;
  if (el.isConnected) el.setAttribute('aria-label', label);
  const markup = markerMarkup(d, kind, near);
  if (el._markup === markup) return;
  el._markup = markup;
  el.innerHTML = markup;
}

function buildMarkerEl(d) {
  const el = document.createElement('div');
  el.className = 'battle-marker';
  el._battleData = d;
  el.setAttribute('role', 'button');
  el.tabIndex = 0;

  el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') showTip(el); });
  el.addEventListener('pointerleave', hideTip);
  el.addEventListener('focus', () => { if (el.matches(':focus-visible')) showTip(el); });
  el.addEventListener('blur', hideTip);
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    _activateMarker(el);
  });

  // Click handler: legge i dati correnti da el._battleData, non dalla closure
  // (che resterebbe ferma ai valori del primo render).
  el.addEventListener('click', (e) => {
    e.stopPropagation();
    e.preventDefault();
    el._clickSeen = true;
    // Già aperta dalla rete di sicurezza qui sotto: un secondo giro la
    // richiuderebbe (stessa battaglia = esci dalla heatmap).
    if (el._fallbackAt && Date.now() - el._fallbackAt < 800) return;
    _activateMarker(el);
  });

  // WarEra+ rete di sicurezza per lo stesso bug di renderMarker: il
  // contenuto CAMBIA davvero ogni ~30 s (numeri nuovi), e se succede fra
  // pressione e rilascio il click non arriva. Se il rilascio cade sullo
  // stesso marker, quasi fermo, e il click non è arrivato entro il turno
  // successivo, si apre da qui. Con un click normale non fa niente.
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    el._clickSeen = false;
    el._downAt = { x: e.clientX, y: e.clientY };
  });
  el.addEventListener('pointerup', (e) => {
    const down = el._downAt;
    el._downAt = null;
    if (!down || e.button !== 0) return;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
    // Col mouse il click segue subito il rilascio; col tocco il browser può
    // mandarlo un po' dopo, quindi si aspetta di più prima di supplire.
    setTimeout(() => {
      if (el._clickSeen) return;
      el._fallbackAt = Date.now();
      _activateMarker(el);
    }, e.pointerType === 'mouse' ? 0 : 400);
  });

  el.style.pointerEvents = 'auto';   // lo zIndex lo decide renderMarker
  return el;
}

function _activateMarker(el, camera = null) {
  const d = el._battleData;
  if (!d) return;
  const battleId = d.battle._id;
  hideTip();

  // Se la heatmap è già aperta su questa battaglia, esci
  if (state.coloringMode === 'battleHeatmap' &&
      state.battleHeatmapData?.battleId === battleId) {
    hideBattleTooltip();
    return;
  }

  // WarEra+ vista Bonus battaglia: niente pannello della battaglia (il posto è
  // di quello dei bonus) e gli altri segnaposto restano interi, così si passa
  // da una battaglia all'altra con un clic.
  const bonusView = state.coloringMode === 'battleBonus' || (state.coloringMode === 'battleHeatmap' && state.bonusHeatmap);
  if (!bonusView) {
    openBattlePanel(d, { onClose: hideBattleTooltip, camera });
    _syncMarkersToViewport();
  }
  const regionId = d.battle.regionId || d.battle.defender?.region || d.battle.attacker?.region;
  highlightBattleRegion(d.centroid, regionId, bonusView ? null : 0.5);
  setBattleHeatmap(battleId).then(() => {
    if (battlePanelId() === battleId) { _syncMarkersToViewport(); frameBattle(); }
    // Chiusa mentre le classifiche erano in viaggio: la mappa si colorerebbe
    // per una battaglia che nessuno sta più guardando.
    else if (!bonusView && !battlePanelId() && state.battleHeatmapData?.battleId === battleId) hideBattleTooltip();
  });
  trackEvent('battle-marker-click', { region: d.regionName });
}

// ==================== WarEra+: il marcatore che reagisce al sorpasso ====
// Richiesta dell'utente: quando in una battaglia cambia chi fa più danno
// nel round in corso, il marcatore lampeggia nel colore del lato che è
// passato avanti (sideColors.js). Nessun dato
// nuovo: il danno del round arriva già a ogni giro dei marcatori (live
// data, o currentRound di getBattles). Si confronta il segno con quello del
// giro prima, NELLO STESSO round (al cambio round il contatore riparte da
// zero e il primo vantaggio non è un sorpasso). Animazione CSS, quindi
// l'interruttore delle Impostazioni la spegne da sé (body.wp-no-motion).
/** WarEra+: l'elenco delle battaglie passa dalla cache del server e può avere
 *  qualche tick di ritardo; punti e prossimo tick si prendono dal dato vivo,
 *  già scaricato, così segnaposto e pannello dicono lo stesso punteggio. */
function _freshenRound(battle, live) {
  const cr = battle.currentRound;
  if (!live?.roundId || !cr || live.roundId !== cr._id) return;
  if (cr.attacker) cr.attacker.points = live.attackerPoints ?? cr.attacker.points;
  if (cr.defender) cr.defender.points = live.defenderPoints ?? cr.defender.points;
  const next = Date.parse(live.nextTickAt || ''), start = Date.parse(cr.createdAt || '');
  if (next > start) cr.live = { ...cr.live, nextTickAt: live.nextTickAt, ticksCount: Math.max(0, Math.round((next - start) / 120000) - 1) };
}

const _leadState = new Map();   // battleId → { round, sign }
const _pendingFlash = new Map(); // battleId → 'attacker' | 'defender'
const FLASH_MS = 2400;

function _trackLead(battle, liveData) {
  const live = liveData && (liveData.attackerDmg > 0 || liveData.defenderDmg > 0);
  const atk = live ? liveData.attackerDmg : (battle.currentRound?.attacker?.damages || 0);
  const def = live ? liveData.defenderDmg : (battle.currentRound?.defender?.damages || 0);
  const sign = Math.sign(atk - def);
  const round = battle.roundsHistory?.length ?? null;
  const prev = _leadState.get(battle._id);
  if (prev && prev.round === round && prev.sign && sign && sign !== prev.sign) {
    _pendingFlash.set(battle._id, sign > 0 ? 'attacker' : 'defender');
  }
  if (sign || !prev || prev.round !== round) _leadState.set(battle._id, { round, sign });
}

function _playLeadFlashes() {
  for (const [battleId, side] of _pendingFlash) {
    const el = markers.get(battleId)?.marker?.getElement?.();
    if (!el) continue;
    const cls = `wp-bm-flash-${side}`;
    el.classList.remove('wp-bm-flash-attacker', 'wp-bm-flash-defender');
    void el.offsetWidth;   // riparte l'animazione anche se la classe c'era
    el.classList.add(cls);
    setTimeout(() => el.classList.remove(cls), FLASH_MS);
  }
  _pendingFlash.clear();
}

// ==================== UPDATE MARKERS ====================
export async function updateBattleMarkers() {
  // Se i marker sono disabilitati, esci
  if (!markersEnabled) return;
  if (!state.map) return;
  _bindViewportSync();

  try {
    const battles = await fetchActiveBattles();
    
    // Se la risposta è vuota e abbiamo dati salvati, mantieni quelli
    if ((!battles || battles.length === 0) && lastSuccessfulBattles.length > 0) {
      // Non fare nulla, mantieni i marker esistenti
      return;
    }
    
    // Se abbiamo dati validi, aggiorna
    if (battles && battles.length > 0) {
      // Salva i dati validi
      lastSuccessfulBattles = battles;
      state.activeBattles = battles;   // le legge il riquadro della nazione

      // Dati live: 1 solo POST batch per tutte le battaglie.
      const battleIds = battles.map(b => b._id);
      const liveDataMap = await fetchLiveBattleDataBatch(battleIds);

      // Dati regione: 1 solo POST batch per tutte le regioni non in cache.
      const regionIds = battles
        .map(b => b.regionId || b.defender?.region || b.attacker?.region)
        .filter(Boolean);
      await fetchRegionDataBatch(regionIds);

      // DIFF invece di clearMarkers()+ricrea-tutto: qui si popola SOLO
      // battleCache con i dati aggiornati di TUTTE le battaglie attive.
      // Creazione/aggiornamento in place/rimozione dei Marker DOM veri e
      // propri, filtrata al viewport (+ decluttering), è delegata tutta a
      // _syncMarkersToViewport() in fondo (vedi nota su battleCache in
      // testa al file) — un solo punto che li tocca invece di due,
      // altrimenti questo giro e un moveend nel frattempo potevano pestarsi
      // i piedi aggiornando lo stesso marker con `zoom` diversi.
      const seen = new Set();

      for (const battle of battles) {
        const regionId = battle.regionId || battle.defender?.region || battle.attacker?.region;

        let centroid = null;
        let regionName = '';

        if (regionId) {
          const cached = state.regionCache?.get(regionId);
          if (cached) {
            centroid = cached.position;
            regionName = cached.name || '';
          }
        }

        if (!centroid) {
          const fallbackId = battle.defender?.country || battle.attacker?.country;
          if (fallbackId) centroid = state.centroids.get(fallbackId);
        }
        if (!centroid) continue;

        // WarEra+ FIX (bug segnalato: "Defender total" mostrava molto meno
        // del reale danno in corso): `battle.attacker.damages` /
        // `battle.defender.damages` (top-level) sono SOLO la somma dei
        // round GIA' COMPLETATI di questa battaglia — il round in corso non
        // ci finisce mai (resta a 0 finché il round non si chiude).
        // Verificato contro l'API reale (battle.getBattles): una battaglia
        // con `attacker.damages: 8058358` aveva contemporaneamente
        // `currentRound.attacker.damages: 4267936` di danno IN CORSO non
        // ancora incluso — quindi "Attacker total" mostrava 8M invece dei
        // reali ~12.3M. `battle.getBattles` include comunque sempre
        // `currentRound.{attacker,defender}.damages` inline nello stesso
        // oggetto (nessuna chiamata aggiuntiva necessaria): li sommiamo qui
        // per ottenere il vero totale cumulativo della battaglia.
        const totalAttackerDmg = (battle.attacker?.damages || 0) + (battle.currentRound?.attacker?.damages || 0);
        const totalDefenderDmg = (battle.defender?.damages || 0) + (battle.currentRound?.defender?.damages || 0);
        const liveData = liveDataMap.get(battle._id);
        _freshenRound(battle, liveData?.round);

        _trackLead(battle, liveData);   // WarEra+: sorpasso nel round → lampo

        seen.add(battle._id);
        battleCache.set(battle._id, { battle, regionName, liveData, totalAttackerDmg, totalDefenderDmg, centroid });
        // Creazione/aggiornamento/rimozione del Marker DOM è tutta delegata
        // a _syncMarkersToViewport() più sotto (una sola chiamata, dopo il
        // loop) — crearlo/aggiornarlo qui per ogni battaglia a prescindere
        // dal viewport sarebbe esattamente il lavoro che vogliamo evitare.
      }

      // Rimuovi dalla cache (e i relativi marker montati) le battaglie non
      // piu' attive.
      for (const [battleId] of battleCache) {
        if (seen.has(battleId)) continue;
        battleCache.delete(battleId);
        const entry = markers.get(battleId);
        if (entry) { try { entry.marker.remove(); } catch (e) {} markers.delete(battleId); }
      }

      _syncMarkersToViewport();
      _playLeadFlashes();
      // WarEra+: round vinti e tick del pannello aperto vengono da qui.
      const openNow = battleCache.get(battlePanelId());
      if (openNow) updateBattlePanel(openNow);
      for (const id of _leadState.keys()) if (!battleCache.has(id)) _leadState.delete(id);
    }
  } catch (err) {
    console.error('Error updating battle markers:', err);
    // In caso di errore, mantieni i marker esistenti
  }
}

// ==================== VISIBILITÀ MARKER (focus battaglia) ====================
// Con una battaglia aperta il suo segnaposto sparisce (la regione è già
// segnata) e le altre si riducono a puntini: non coprono la mappa del danno
// e con un clic si passa dall'una all'altra. Chi è aperta lo dice il
// pannello (battlePanelId), quindi qui basta ridisegnare.
export function showAllMarkers() {
  _syncMarkersToViewport();
}

export function clearMarkers() {
  markers.forEach(({ marker }) => {
    try { marker.remove(); } catch (e) {}
  });
  markers.clear();
  clusterMarkers.forEach(({ marker }) => {
    try { marker.remove(); } catch (e) {}
  });
  clusterMarkers.clear();
  battleCache.clear();
  hideTip();
}

// WarEra+ — link condivisibile ?battle=<id> (vedi src/app/backNav.js):
// apre la battaglia come un clic sul suo marker. I marker esistono solo per
// le battaglie nel viewport, quindi prima si porta lì la mappa. Aspetta
// (fino a ~15 s) il primo giro dei marker; false se la battaglia non è fra
// quelle in corso (chiusa, o marker spenti dalle impostazioni).
export async function openBattleById(battleId) {
  for (let i = 0; i < 30 && !battleCache.has(battleId); i++) {
    await new Promise(r => setTimeout(r, 500));
  }
  const d = battleCache.get(battleId);
  if (!d || !state.map) return false;
  // La vista di partenza va tenuta da parte: chiudendo si torna lì. Lo zoom
  // non si tocca, ci pensa il pannello a inquadrare chi combatte.
  const camera = { center: state.map.getCenter(), zoom: state.map.getZoom() };
  state.map.jumpTo({ center: d.centroid });
  _syncMarkersToViewport();
  const entry = markers.get(battleId);
  if (!entry) return false;
  _activateMarker(entry.el, camera);
  return true;
}

// ==================== FORCE UPDATE ====================
export function forceUpdateBattleMarkers() {
  lastSuccessfulBattles = [];
  updateBattleMarkers();
}

// NOTA: initBattleMarkers()/startMarkerUpdates() sono state rimosse.
// Non erano chiamate da nessun modulo e cercavano l'id 'toggle-battle-markers'
// che non esiste nell'HTML (l'id reale e' 'checkActiveBattles'). Il ciclo di
// aggiornamento e' gestito da main.js, il toggle da toggleBattleMarkers().