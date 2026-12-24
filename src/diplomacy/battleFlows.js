/* ══════════════════════════════════════════════════════════════
   WarEra+ — Frecce del danno quando si apre una battaglia
   ------------------------------------------------------------------
   Richiesta dell'utente, dopo le frecce della vista Migrazioni:
   cliccando una battaglia, frecce animate che vanno da ogni nazione
   verso la regione contesa, proporzionali alla sua quota di danno. Con
   un'animazione DIVERSA dalle comete delle migrazioni.

   Zero fetch: chi ha combattuto e quanto lo sa già la heatmap della
   battaglia (battleHeatmap.js → state.battleHeatmapData, rinfrescato
   ogni 10 s con la battaglia aperta). Il punto di partenza è la
   capitale (flowGeometry.js), quello d'arrivo la `position` della
   regione (state.regionData).

   ── CHI HA UNA FRECCIA (feedback utente: «troppo cluttered») ────
   La prima versione ne tirava una per ogni nazione colorata dalla
   heatmap (≥1% del lato): 24 frecce e 24 numeri su una battaglia
   grande, un groviglio. Ora solo chi pesa davvero: al massimo
   MAX_PER_SIDE per lato, e solo sopra MIN_SIDE_SHARE del proprio lato.
   Le altre restano colorate dalla heatmap e nell'elenco "All
   contributors", senza freccia.
   Niente numeri sulle frecce: la quota di lato la scrive già la heatmap
   sull'etichetta della nazione (labels.js), da cui la freccia parte.
   Lo SPESSORE segue il danno vero (√ danno / danno del primo), non la
   quota di lato: così le frecce dei due lati si confrontano fra loro.

   ── ANIMAZIONE ─────────────────────────────────────────────────
   Niente comete (quelle sono delle migrazioni). Qui il danno SCORRE:
     · ogni arco è una linea a trattini che avanzano verso la regione
       (line-dasharray ciclata a ogni passo: si cambia una proprietà di
       stile, nessuna setData sulle frecce);
     · sulla regione si allargano onde d'impatto, tre anelli sfasati
       nella tinta di chi sta facendo più danno in quel momento.
   Arco sollevato con l'ombra a terra sotto, come nelle migrazioni: è
   quello che l'utente ha chiamato "il 3D". Fermo con la scheda
   nascosta, la time machine e gli overlay (mapIdle.js).
   ══════════════════════════════════════════════════════════════ */

import { state } from './state.js';
import { countryAnchor, arc } from './flowGeometry.js';
import { animationsOn } from '../shared/motion.js';
import { setFx } from './fxCanvas.js';
import { ATTACKER_COLOR, DEFENDER_COLOR } from './sideColors.js';

// Le stesse due famiglie della heatmap e della sua legenda (ui.js):
// difensori azzurri, attaccanti arancio (sideColors.js).
export { ATTACKER_COLOR, DEFENDER_COLOR };
const MAX_PER_SIDE = 5;
const MIN_SIDE_SHARE = 0.05;
// Sotto questa distanza (gradi) la capitale è praticamente sulla regione
// contesa — la classica nazione che si difende in casa: niente arco.
const MIN_ARC_DEG = 1.2;

const SRC = 'wp-bflow-src';
const FX = 'battle';
const LYR_GROUND = 'wp-bflow-ground';
const LYR_BASE = 'wp-bflow-base';
const LYR_DASH = 'wp-bflow-dash';
const LYR_ORIGIN = 'wp-bflow-origin';
const LYR_TARGET = 'wp-bflow-target';

function regionPosition(d) {
  const id = d?.regionId;
  if (!id) return null;
  const p = state.regionData?.[id]?.position || state.regionCache?.get(id)?.position;
  return Array.isArray(p) ? p : null;
}

// Chi sta facendo più danno: decide la tinta delle onde d'impatto.
let _leader = 'attacker';

function overlayFeatures() {
  const d = state.battleHeatmapData;
  if (!d?.nations?.length) return [];
  const target = regionPosition(d);
  if (!target) return [];
  let total = 0, atk = 0;
  for (const n of d.nations) {
    total += n.totalDamage;
    if (n.side === 'attacker') atk += n.totalDamage;
  }
  if (!total) return [];
  const sideTotal = { attacker: atk, defender: total - atk };
  _leader = atk >= total - atk ? 'attacker' : 'defender';

  // `nations` arriva già ordinato per danno decrescente (buildNationRanking).
  const taken = { attacker: 0, defender: 0 };
  const rows = d.nations.filter(n => {
    if (!n.totalDamage || taken[n.side] >= MAX_PER_SIDE) return false;
    if (n.totalDamage / (sideTotal[n.side] || total) < MIN_SIDE_SHARE) return false;
    taken[n.side]++;
    return true;
  });
  // Durante il replay (battleReplay.js) lo spessore si misura sul danno
  // FINALE del primo: le frecce crescono col tempo invece di restare
  // sempre piene rispetto a chi è primo in quel momento.
  const maxDmg = state.battleReplay?.maxDamage || (rows.length ? rows[0].totalDamage : 1);
  const feats = [];
  for (const r of rows) {
    const from = countryAnchor(r.countryId);
    if (!from || Math.hypot(from[0] - target[0], from[1] - target[1]) < MIN_ARC_DEG) continue;
    const props = { id: r.countryId, side: r.side, w: Math.sqrt(r.totalDamage / maxDmg) };
    const { coords } = arc(from, target);
    feats.push({ type: 'Feature', properties: { ...props, role: 'ground' }, geometry: { type: 'LineString', coordinates: [from, target] } });
    feats.push({ type: 'Feature', properties: { ...props, role: 'arc' }, geometry: { type: 'LineString', coordinates: coords } });
    feats.push({ type: 'Feature', properties: { ...props, role: 'origin' }, geometry: { type: 'Point', coordinates: from } });
  }
  if (feats.length) feats.push({ type: 'Feature', properties: { role: 'target' }, geometry: { type: 'Point', coordinates: target } });
  return feats;
}

function ensureLayers(map) {
  if (map.getSource(SRC)) return;
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const sideColor = ['match', ['get', 'side'], 'attacker', ATTACKER_COLOR, DEFENDER_COLOR];
  const role = r => ['==', ['get', 'role'], r];
  const width = (lo, hi) => ['interpolate', ['linear'], ['zoom'],
    1, ['+', lo, ['*', hi, ['get', 'w']]],
    5, ['+', lo * 1.8, ['*', hi * 1.8, ['get', 'w']]]];
  map.addLayer({
    id: LYR_GROUND, type: 'line', source: SRC, filter: role('ground'),
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': '#000000', 'line-width': width(1, 2.5), 'line-blur': 2.5, 'line-opacity': 0.25 },
  });
  // Sotto, la linea piena e tenue: dice dove va la freccia anche fra un
  // trattino e l'altro. Sopra, i trattini che scorrono.
  map.addLayer({
    id: LYR_BASE, type: 'line', source: SRC, filter: role('arc'),
    layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: { 'line-color': sideColor, 'line-width': width(1, 4), 'line-opacity': 0.22 },
  });
  map.addLayer({
    id: LYR_DASH, type: 'line', source: SRC, filter: role('arc'),
    layout: { 'line-cap': 'butt', 'line-join': 'round' },
    paint: { 'line-color': sideColor, 'line-width': width(1, 4), 'line-opacity': 0.9, 'line-dasharray': DASH_SEQ[0] },
  });
  map.addLayer({
    id: LYR_ORIGIN, type: 'circle', source: SRC, filter: role('origin'),
    paint: { 'circle-radius': 3, 'circle-color': sideColor, 'circle-stroke-color': '#0b1c33', 'circle-stroke-width': 1 },
  });
  map.addLayer({
    id: LYR_TARGET, type: 'circle', source: SRC, filter: role('target'),
    paint: { 'circle-radius': 6, 'circle-color': '#ffffff', 'circle-stroke-color': '#0b1c33', 'circle-stroke-width': 2.5 },
  });
}

/* ── Animazione ──
   La sequenza di line-dasharray è quella classica della "ant path": 14
   passi di mezzo trattino ciascuno, e ogni passo sposta il disegno verso
   la FINE della linea — qui la regione, perché gli archi partono dalla
   capitale. Misurato sul disegno: [0,4,3] → [0.5,4,2.5] sposta il
   trattino da [4,7) a [4.5,7.5). */
const DASH_SEQ = [
  [0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
  [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5],
];
const FX_FRAME_MS = 33;
const DASH_STEP_MS = 55;
const RING_PERIOD_MS = 1800;
const RINGS = 3;
let _raf = null;
let _last = 0;
let _dashStep = -1;
let _paused = false;
let _target = null;

function tick(now) {
  _raf = null;
  const map = state.map;
  if (_paused || !animationsOn() || state.timeMachineActive || state.coloringMode !== 'battleHeatmap' || !_target || !map?.getLayer(LYR_DASH)) {
    setFx(FX, []);
    return;
  }
  if (now - _last >= FX_FRAME_MS) {
    _last = now;
    const step = Math.floor(now / DASH_STEP_MS) % DASH_SEQ.length;
    if (step !== _dashStep) {
      _dashStep = step;
      map.setPaintProperty(LYR_DASH, 'line-dasharray', DASH_SEQ[step]);
    }
    const color = _leader === 'attacker' ? ATTACKER_COLOR : DEFENDER_COLOR;
    const rings = [];
    for (let i = 0; i < RINGS; i++) {
      const t = (now / RING_PERIOD_MS + i / RINGS) % 1;
      const o = 0.85 * (1 - t) * (1 - t);
      rings.push({ at: _target, r: 7 + 38 * t, fill: color, fo: o * 0.12, stroke: color, sw: 2.5, so: o });
    }
    setFx(FX, rings);
  }
  _raf = requestAnimationFrame(tick);
}

function start() {
  if (_raf || _paused || !animationsOn()) return;
  _raf = requestAnimationFrame(tick);
}

function stop() {
  if (_raf) cancelAnimationFrame(_raf);
  _raf = null;
  setFx(FX, []);
}

/** Da dove partono le frecce accese adesso: il pannello della battaglia
 *  (battlePanel.js) ci inquadra la mappa. [lon, lat][] */
export function battleFlowPoints() {
  return overlayFeatures().filter(f => f.properties.role === 'origin').map(f => f.geometry.coordinates);
}

/** Tiene accesa la freccia di UNA nazione e spegne le altre (elenco "Chi
 *  combatte" del pannello). null = tutte come prima. */
export function focusBattleFlow(countryId) {
  const map = state.map;
  if (!map?.getLayer(LYR_DASH)) return;
  const on = countryId && overlayFeatures().some(f => f.properties.id === countryId);
  const pick = (full, dim) => (on ? ['case', ['==', ['get', 'id'], countryId], full, dim] : full);
  map.setPaintProperty(LYR_BASE, 'line-opacity', on ? pick(0.45, 0.05) : 0.22);
  map.setPaintProperty(LYR_DASH, 'line-opacity', on ? pick(1, 0.08) : 0.9);
}

/** Overlay a tutto schermo aperto sopra la mappa (src/app/mapIdle.js). */
export function pauseBattleFlowFx() {
  _paused = true;
  stop();
}

export function resumeBattleFlowFx() {
  _paused = false;
  if (state.coloringMode === 'battleHeatmap' && _target) start();
}

/** Chiamata da renderMap a ogni ridisegno (anche dal giro live della
 *  heatmap ogni 10 s): accende, aggiorna o spegne le frecce. */
export function syncBattleFlowOverlay() {
  const map = state.map;
  if (!map?.getLayer('regions-fill')) return;
  // WarEra+: nella vista Bonus battaglia le frecce del DANNO non c'entrano.
  const on = state.coloringMode === 'battleHeatmap' && !!state.battleHeatmapData && !state.bonusHeatmap;
  if (!on && !map.getSource(SRC)) return;
  if (on) ensureLayers(map);
  const feats = on ? overlayFeatures() : [];
  map.getSource(SRC)?.setData({ type: 'FeatureCollection', features: feats });
  _target = feats.length ? regionPosition(state.battleHeatmapData) : null;
  if (_target) start();
  else stop();
}
