/* ══════════════════════════════════════════════════════════════
   WarEra+ — I lampi delle alleanze nella time machine
   ------------------------------------------------------------------
   Durante la riproduzione, un anello sulla capitale quando una nazione
   entra in un blocco (blu), ne esce (grigio) o ne viene espulsa (rosso),
   con l'etichetta. Dal registro eventi (timeMachineAlliances.js): una
   richiesta da ~80 KB per sessione.

   Qui stavano anche le conquiste, come frecce dalla capitale: tolte il
   2026-12-24 su richiesta dell'utente, adesso è il fronte che avanza
   (timeMachineFront.js).

   Un salto lungo (trascinamento, data scelta a mano) non anima niente
   oltre gli ultimi MAX_SPAN_MS; indietro nel tempo non si anima niente.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { countryAnchor } from '../diplomacy/flowGeometry.js';
import { getTimeMachineMap, TM_LYR_FILL } from './timeMachineMap.js';
import maplibregl from 'maplibre-gl';
import { allianceEventsBetween, allianceHistoryReady, loadAllianceHistory } from './timeMachineAlliances.js';
import { getLang } from '../shared/i18n.js';
import { escapeHtml } from '../diplomacy/utils.js';
import { animationsOn } from '../shared/motion.js';

const SRC = 'wp-tm-flash-src';
const LYR_RING = 'wp-tm-flash-ring';

export const MAX_SPAN_MS = 4 * 24 * 60 * 60 * 1000;
const MAX_LIVE = 8;
const ALLY_LABEL_GAP_MS = 1400;
const STAGGER_MS = 70;      // fra due lampi dello stesso fotogramma
const RING_MS = 1300;

let _capitals = null;
let _capitalsFrom = null;
let _effects = [];          // { start, to, color }
let _lastAllyLabel = 0;
let _raf = null;
let _on = false;

/** Capitale originaria per nazione, calcolata una volta per regionData. */
function originalCapital(countryId) {
  if (_capitalsFrom !== state.regionData) {
    _capitalsFrom = state.regionData;
    _capitals = new Map();
    for (const r of Object.values(state.regionData || {})) {
      if (r?.isCapital && r.initialCountry && Array.isArray(r.position)) _capitals.set(r.initialCountry, r.position);
    }
  }
  return _capitals.get(countryId) || countryAnchor(countryId);
}

function ensureLayers(map) {
  if (map.getSource(SRC)) return true;
  // Non isStyleLoaded(): torna false ogni volta che una sorgente sta
  // ricevendo dati, cioè a ogni fotogramma della riproduzione. Basta che
  // la mappa abbia i suoi layer (timeMachineMap.js li crea al 'load').
  if (!map.getLayer(TM_LYR_FILL)) return false;
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  map.addLayer({
    id: LYR_RING, type: 'circle', source: SRC,
    paint: {
      'circle-radius': ['get', 'r'],
      'circle-color': ['get', 'c'],
      'circle-opacity': ['*', ['get', 'o'], 0.35],
      'circle-stroke-color': ['get', 'c'],
      'circle-stroke-width': 3.5,
      'circle-stroke-opacity': ['get', 'o'],
    },
  });
  return true;
}

function frameFeatures(now) {
  _effects = _effects.filter(e => now - e.start < RING_MS);
  return _effects.filter(e => now >= e.start).map((e) => {
    const x = (now - e.start) / RING_MS;
    return { type: 'Feature', properties: { c: e.color, r: 6 + 44 * x, o: (1 - x) * (1 - x) }, geometry: { type: 'Point', coordinates: e.to } };
  });
}

function setData(features) {
  getTimeMachineMap()?.getSource(SRC)?.setData({ type: 'FeatureCollection', features });
  _on = features.length > 0;
}

let _tickAt = 0;
function tick() {
  _raf = null;
  if (!state.timeMachineActive) { clearFlashes(); return; }
  const now = performance.now();
  // Un fotogramma sì e uno no: ogni setData sveglia il worker della mappa, e
  // 30 al secondo bastano all'occhio.
  if (now - _tickAt < 30) { _raf = requestAnimationFrame(tick); return; }
  _tickAt = now;
  setData(frameFeatures(now));
  if (_effects.length) _raf = requestAnimationFrame(tick);
  else if (_on) setData([]);
}

/* ── Lampi delle alleanze ── */
const ORDINE = ['it', 'es', 'de', 'fr', 'nl', 'sv', 'pt', 'ar', 'hi'];
const AT = {
  '{a} joins {b}': ['{a} entra in {b}', '{a} se une a {b}', '{a} tritt {b} bei', '{a} rejoint {b}', '{a} treedt toe tot {b}', '{a} går med i {b}', '{a} entra em {b}', 'تنضم {a} إلى {b}', '{a} {b} में शामिल'],
  '{a} leaves {b}': ['{a} lascia {b}', '{a} abandona {b}', '{a} verlässt {b}', '{a} quitte {b}', '{a} verlaat {b}', '{a} lämnar {b}', '{a} sai de {b}', 'تغادر {a} {b}', '{a} ने {b} छोड़ा'],
  '{a} is expelled from {b}': ['{a} viene espulsa da {b}', '{a} es expulsada de {b}', '{a} wird aus {b} ausgeschlossen', '{a} est exclue de {b}', '{a} wordt uit {b} gezet', '{a} utesluts ur {b}', '{a} é expulsa de {b}', 'تُطرد {a} من {b}', '{a} को {b} से निकाला गया'],
};
function aT(k, vars) {
  const i = ORDINE.indexOf(getLang());
  let s = (i >= 0 && AT[k]?.[i]) || k;
  for (const [x, v] of Object.entries(vars)) s = s.split(`{${x}}`).join(String(v));
  return s;
}
const ALLY_COLORS = { join: '#58a6ff', leave: '#8b949e', kick: '#f85149' };
const MAX_ALLY_PER_FRAME = 4;
let _askedAlliances = false;

const _pills = new Set();      // etichette in vista: saltando altrove spariscono subito
function allyLabel(map, at, text, color) {
  const el = document.createElement('div');
  el.style.pointerEvents = 'none';
  el.style.zIndex = '600';   // sopra ai nomi (labels.js: canvas a 500)
  const inner = document.createElement('div');
  inner.className = 'wp-ping-label';
  inner.style.setProperty('--ping-c', color);
  inner.innerHTML = escapeHtml(text);
  el.appendChild(inner);
  const marker = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -14] }).setLngLat(at).addTo(map);
  _pills.add(marker);
  setTimeout(() => { marker.remove(); _pills.delete(marker); }, 3600);
}

/** Ingressi e uscite dai blocchi in (prevTs, ts]: anello + etichetta. */
export function animateAlliances(prevTs, ts) {
  const map = getTimeMachineMap();
  if (!map || !(ts > prevTs) || !animationsOn()) return;
  if (!allianceHistoryReady()) {
    if (!_askedAlliances) { _askedAlliances = true; loadAllianceHistory(); }
    return;
  }
  if (!ensureLayers(map)) return;
  const evs = allianceEventsBetween(Math.max(prevTs, ts - MAX_SPAN_MS), ts).slice(-MAX_ALLY_PER_FRAME);
  if (!evs.length) return;
  const now = performance.now();
  evs.forEach((e, i) => {
    const pos = originalCapital(e.country);
    if (!pos) return;
    const color = ALLY_COLORS[e.kind];
    _effects.push({ start: now + i * STAGGER_MS, to: pos, color });
    // L'anello sempre, l'etichetta solo se la precedente ha avuto il tempo
    // di farsi leggere: una pioggia di scritte non la legge nessuno.
    if (now - _lastAllyLabel < ALLY_LABEL_GAP_MS) return;
    _lastAllyLabel = now;
    const key = e.kind === 'join' ? '{a} joins {b}' : e.kind === 'kick' ? '{a} is expelled from {b}' : '{a} leaves {b}';
    allyLabel(map, pos, `🤝 ${aT(key, { a: state.nationMap.get(e.country)?.name || '—', b: e.name || '—' })}`, color);
  });
  if (_effects.length > MAX_LIVE) _effects = _effects.slice(-MAX_LIVE);
  if (!_raf) _raf = requestAnimationFrame(tick);
}

/** Chiusura della time machine (o salto indietro): via tutto. */
export function clearFlashes() {
  if (_raf) cancelAnimationFrame(_raf);
  _raf = null;
  _effects = [];
  for (const m of _pills) m.remove();
  _pills.clear();
  if (_on) setData([]);
}
