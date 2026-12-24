/* ══════════════════════════════════════════════════════════════
   WarEra+ — Time machine: il disegno, sulla mappa vera
   ------------------------------------------------------------------
   Fino al 2026-12-24 la time machine disegnava su una SECONDA mappa
   MapLibre, mostrata al posto della principale: era nata così perché
   ridisegnare dentro alla principale era lento. Il prezzo però era alto:
   un secondo contesto WebGL (2 secondi di blocco all'apertura, misurati),
   etichette senza bandiere ammucchiate una sull'altra, bordi diversi, il
   punto della mappa che si stava guardando perso. «Sembra una cosa a parte
   rispetto al tool» (l'utente).

   La lentezza non veniva dalla mappa principale: veniva dal rimandarle le
   geometrie a ogni fotogramma. Qui non si rimanda mai niente. Regioni e
   confini si caricano una volta e cambia solo il loro STATO
   (setFeatureState), che ridipinge senza ritassellare:

   · le REGIONI usano la sorgente che la mappa ha già (SRC_REGIONS, con
     promoteId sul regionId, vedi map.js), in un layer in più col colore di
     chi le possedeva. 'regions-fill' si spegne: così tacciono da soli
     tooltip e clic della mappa di oggi, che ascoltano quel layer;
   · i CONFINI sono un tratto per ogni coppia di regioni vicine (~2 mila).
     Se le due regioni sono della stessa nazione è un confine interno,
     nella sua tinta schiarita; se no è nazionale, col colore di quello che
     passava fra le due QUEL giorno. Stesso stile e stessi colori della
     mappa di oggi (borderStyle.js);
   · i NOMI li disegna labels.js, con bandiere e scelta di chi ci sta:
     gli si passa solo l'elenco di allora (state.timeMachineLabels).

   Uscendo i layer si spengono e la mappa di oggi torna con una
   dissolvenza, nello stesso punto e allo stesso zoom.
   ══════════════════════════════════════════════════════════════ */

import * as topojson from 'topojson-client';
import { state } from '../diplomacy/state.js';
import { THEMES, COLORS, LAYER_IDS } from '../diplomacy/config.js';
import { BORDER_COLORS, innerBorderStep } from '../diplomacy/borderStyle.js';
import { loadFlagImage, refreshLabelLayout, drawLabels } from '../diplomacy/labels.js';
import { clearHeatmapFade } from '../diplomacy/map.js';

export const TM_LYR_FILL = 'wp-tm-regions-fill';
const LYR_CASING = 'wp-tm-border-casing';
const LYR_LINE = 'wp-tm-border-line';
const SRC_EDGES = 'wp-tm-edges-src';
const OURS = [TM_LYR_FILL, LYR_CASING, LYR_LINE];
// I layer della mappa di oggi che la time machine sostituisce. Uscendo li
// rimette a posto renderMap(), che decide da sé quali servono.
const LIVE = [LAYER_IDS.LYR_FILL, LAYER_IDS.LYR_BORDER, LAYER_IDS.LYR_OUTLINE, LAYER_IDS.LYR_REGION_INNER,
  LAYER_IDS.LYR_BORDER_CASING, LAYER_IDS.LYR_BORDER_RELATION, LAYER_IDS.LYR_MULTI_BLOC, LAYER_IDS.LYR_DIPLOMACY_DUAL,
  'multi-bloc-pattern-original', 'original-borders-line'];
const FADE_MS = 350;
const OPACITY = 0.9;

let _on = false;
let _fadeTimer = null;
let _edges = null;                 // [{ a: regionId, b: regionId }], id del tratto = indice
let _edgesOf = null;               // regionId → [indici]
const _fillShown = new Map();      // regionId → colore scritto
const _edgeShown = [];             // indice → "n|colore" scritto
let _owners = {};
let _relationOf = () => null;      // (a, b) → colore del confine, o null
let _focusColors = null;           // Map countryId → colore, o null = colori delle nazioni

/** La mappa su cui disegnano conquiste, legami e battaglie. */
export function getTimeMachineMap() {
  return state.map || null;
}

const vis = (id, on) => { if (state.map.getLayer(id)) state.map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none'); };

// ==================== LAYER ====================

function _collectArcs(arcs, out) {
  if (typeof arcs === 'number') out.add(arcs < 0 ? ~arcs : arcs);
  else for (const a of arcs || []) _collectArcs(a, out);
}

/** Un tratto per coppia di regioni confinanti, dagli archi condivisi. */
function _buildEdges() {
  const topo = state.mapDataGlobal.map;
  const users = new Map();
  for (const g of topo.objects.regions.geometries) {
    const rid = g.properties?.regionId;
    if (!rid) continue;
    const arcs = new Set();
    _collectArcs(g.arcs, arcs);
    for (const i of arcs) { if (!users.has(i)) users.set(i, []); users.get(i).push(rid); }
  }
  const pairs = new Map();
  for (const [i, ids] of users) {
    if (ids.length !== 2) continue;    // uno solo = costa
    const key = ids[0] < ids[1] ? `${ids[0]}|${ids[1]}` : `${ids[1]}|${ids[0]}`;
    if (!pairs.has(key)) pairs.set(key, { a: ids[0], b: ids[1], arcs: [] });
    pairs.get(key).arcs.push([i]);
  }
  _edges = [...pairs.values()];
  _edgesOf = new Map();
  _edges.forEach((e, i) => {
    for (const r of [e.a, e.b]) { if (!_edgesOf.has(r)) _edgesOf.set(r, []); _edgesOf.get(r).push(i); }
  });
  return topojson.feature(topo, {
    type: 'GeometryCollection',
    geometries: _edges.map((e, id) => ({ type: 'MultiLineString', id, arcs: e.arcs, properties: {} })),
  });
}

function _ensureLayers() {
  const map = state.map;
  if (map.getLayer(TM_LYR_FILL)) return;
  if (!map.getSource(SRC_EDGES)) map.addSource(SRC_EDGES, { type: 'geojson', data: _buildEdges(), buffer: 32 });
  // Subito sopra ai colori di oggi, sotto a tutto il resto.
  const before = map.getLayer(LAYER_IDS.LYR_BATTLE_REGION_FILL) ? LAYER_IDS.LYR_BATTLE_REGION_FILL : undefined;
  const hidden = { visibility: 'none' };
  map.addLayer({
    id: TM_LYR_FILL, type: 'fill', source: LAYER_IDS.SRC_REGIONS, layout: hidden,
    paint: {
      'fill-color': ['to-color', ['coalesce', ['feature-state', 'tmColor'], COLORS.NEUTRAL_UNSELECTED]],
      'fill-opacity': 0, 'fill-opacity-transition': { duration: FADE_MS, delay: 0 },
    },
  }, before);
  // Le stesse misure di LYR_BORDER_CASING / _RELATION / _REGION_INNER (map.js).
  const national = ['boolean', ['feature-state', 'n'], false];
  const line = { ...hidden, 'line-join': 'round', 'line-cap': 'round' };
  map.addLayer({
    id: LYR_CASING, type: 'line', source: SRC_EDGES, layout: line,
    paint: {
      'line-color': '#05070d',
      'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2.0, 5, 3.6, 8, 5.6],
      'line-opacity': ['case', national, 0.9, 0],
    },
  }, before);
  map.addLayer({
    id: LYR_LINE, type: 'line', source: SRC_EDGES, layout: line,
    paint: {
      'line-color': ['to-color', ['coalesce', ['feature-state', 'c'], BORDER_COLORS.NEUTRAL]],
      'line-width': ['interpolate', ['linear'], ['zoom'],
        2, ['case', national, 0.9, 0.7], 5, ['case', national, 1.8, 1.4], 8, ['case', national, 3.0, 2.2]],
      'line-opacity': ['case', ['!=', ['feature-state', 'c'], null], 0.95, 0],
    },
  }, before);
}

// ==================== COLORI ====================

const _innerCache = new Map();
function _innerColor(fill) {
  const key = `${state.theme}|${fill}`;
  let c = _innerCache.get(key);
  if (!c) { c = innerBorderStep()(fill); _innerCache.set(key, c); }
  return c;
}

function _fillColor(owner) {
  const theme = THEMES[state.theme];
  if (_focusColors) return _focusColors.get(owner) || theme.NEUTRAL_UNSELECTED;
  return (owner && state.nationBaseColorMap.get(owner)) || theme.DEFAULT_LAND;
}

function _paintRegion(rid) {
  const color = _fillColor(_owners[rid]);
  if (_fillShown.get(rid) === color) return;
  _fillShown.set(rid, color);
  state.map.setFeatureState({ source: LAYER_IDS.SRC_REGIONS, id: rid }, { tmColor: color });
}

function _paintEdge(i) {
  const { a, b } = _edges[i];
  const oa = _owners[a], ob = _owners[b];
  const n = oa !== ob;
  const c = n ? (_relationOf(oa, ob) || BORDER_COLORS.NEUTRAL) : _innerColor(_fillColor(oa));
  const key = `${n ? 1 : 0}|${c}`;
  if (_edgeShown[i] === key) return;
  _edgeShown[i] = key;
  state.map.setFeatureState({ source: SRC_EDGES, id: i }, { n, c });
}

/** Ridipinge solo le regioni passate di mano, con i loro confini. */
export function paintOwners(owners, touched) {
  _owners = owners;
  if (!_on) return;
  const edges = new Set();
  for (const rid of touched) {
    _paintRegion(rid);
    for (const i of _edgesOf.get(rid) || []) edges.add(i);
  }
  edges.forEach(_paintEdge);
}

/** Ridipinge tutto: apertura, tema, nazione selezionata. */
export function repaintAll() {
  if (!_on) return;
  for (const f of state.baseGeoJSON.features) if (f.properties?.regionId) _paintRegion(f.properties.regionId);
  _edges.forEach((_, i) => _paintEdge(i));
}

/** Cambia i rapporti fra le nazioni (un altro giorno): solo i confini. */
export function setRelations(relationOf) {
  _relationOf = relationOf || (() => null);
  if (_on) _edges.forEach((_, i) => _paintEdge(i));
}

/** La diplomazia della nazione selezionata, con gli stessi colori della
 *  vista Diplomazia: { self, wars, pacts, sworn, allies, alliesColor }.
 *  null = colori normali. Se una nazione ricade in due gruppi vince il
 *  primo: lei, nemico giurato, guerra, alleanza, patto. */
export function setTimeMachineFocus(focus) {
  const colors = focus ? new Map() : null;
  const put = (ids, color) => { for (const id of ids || []) if (id && !colors.has(id)) colors.set(id, color); };
  if (focus) {
    put([focus.self], COLORS.SELECTED);
    put([focus.sworn], COLORS.SWORN_ENEMY);
    put(focus.wars, COLORS.WAR_DIRECT);
    put(focus.allies, focus.alliesColor || COLORS.ALLY_DIRECT);
    put(focus.pacts, COLORS.DEFENSIVE_PACT);
  }
  const sig = colors ? JSON.stringify([...colors]) : '';
  if (sig === _focusSig) return;
  _focusSig = sig;
  _focusColors = colors;
  state.timeMachineFocus = colors ? { self: focus.self, near: new Set(colors.keys()) } : null;
  repaintAll();
  refreshLabelLayout();
  if (_on) state.map.triggerRepaint();
}
let _focusSig = '';

// ==================== NOMI ====================
/* I punti possibili sono quelli che la mappa conosce già: le etichette di
   oggi più quelle di inizio partita (le nazioni che oggi non hanno più
   territorio). Ognuno sta in una regione, che non cambia mai: a ogni
   istante basta chiedersi di chi era quella regione. */
let _spots = null;       // [{ rid, coordinates, flagSize, textSize }]
let _sizes = null;       // countryId → { flagSize, textSize } della sua etichetta

function _inRings(pt, rings) {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi) inside = !inside;
    }
  }
  return inside;
}

function _ensureSpots() {
  if (_spots) return;
  const boxes = state.baseGeoJSON.features.filter(f => f.properties?.regionId && f.geometry).map(f => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of polys) for (const [x, y] of p[0]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { rid: f.properties.regionId, polys, x0, x1, y0, y1 };
  });
  _spots = [];
  _sizes = new Map();
  const seen = new Set();
  for (const l of [...(state.originalLabelsData || []), ...state.labelsData]) {
    const p = l.properties || {}, pt = l.coordinates;
    if (!pt) continue;
    const size = { flagSize: p.flagSize || 0, textSize: p.textSize || 10 };
    if (p.countryId && (_sizes.get(p.countryId)?.flagSize ?? -1) < size.flagSize) _sizes.set(p.countryId, size);
    const box = boxes.find(b => pt[0] >= b.x0 && pt[0] <= b.x1 && pt[1] >= b.y0 && pt[1] <= b.y1 && b.polys.some(r => _inRings(pt, r)));
    if (!box || seen.has(box.rid)) continue;
    seen.add(box.rid);
    _spots.push({ rid: box.rid, coordinates: pt });
  }
}

let _labelSig = '';
/** Rifà l'elenco dei nomi, solo se uno dei punti ha cambiato padrone. */
export function updateLabels() {
  _ensureSpots();
  const out = [], named = new Set();
  const add = (owner, rid, coordinates) => {
    const nation = state.nationMap.get(owner);
    if (!nation || !coordinates) return;
    named.add(owner);
    out.push({
      key: `${owner}:${rid}`, coordinates,
      properties: { countryId: owner, countryName: nation.name, countryCode: (nation.code || '').toLowerCase(), ...(_sizes.get(owner) || { flagSize: 0.2, textSize: 10 }) },
    });
  };
  for (const s of _spots) add(_owners[s.rid], s.rid, s.coordinates);
  // Chi ha solo regioni senza un punto suo prende la prima che possiede.
  for (const rid in _owners) {
    if (_owners[rid] && !named.has(_owners[rid])) add(_owners[rid], rid, state.regionData?.[rid]?.position);
  }
  const sig = out.map(l => l.key).join();
  if (sig === _labelSig && state.timeMachineLabels) return;
  _labelSig = sig;
  for (const l of out) if (l.properties.countryCode) loadFlagImage(l.properties.countryCode);
  state.timeMachineLabels = out;
  if (_on) state.map.triggerRepaint();
}

// ==================== ACCENDERE E SPEGNERE ====================

export function activateTimeMachineMap(owners) {
  clearTimeout(_fadeTimer);
  _ensureLayers();
  _on = true;
  _owners = owners;
  repaintAll();
  updateLabels();
  OURS.forEach(id => vis(id, true));
  state.map.setPaintProperty(TM_LYR_FILL, 'fill-opacity', OPACITY);
  LIVE.slice(1).forEach(id => vis(id, false));
  // I colori di oggi restano sotto finché la dissolvenza non li ha coperti.
  // Trasparenti ai clic no: 'regions-fill' è ancora lì, ma chi lo ascolta
  // guarda state.timeMachineActive.
  _fadeTimer = setTimeout(() => {
    if (!_on) return;
    vis(LIVE[0], false);
    clearHeatmapFade();
  }, FADE_MS + 250);
}

/** Torna alla mappa di oggi. Chi chiama fa renderMap() subito dopo. */
export function deactivateTimeMachineMap() {
  if (!_on) return;
  clearTimeout(_fadeTimer);
  _on = false;
  _focusColors = null;
  _focusSig = '';
  state.timeMachineFocus = null;
  state.timeMachineLabels = null;
  refreshLabelLayout();
  vis(LIVE[0], true);
  vis(LYR_CASING, false);
  vis(LYR_LINE, false);
  // Un attimo perché le campiture di oggi siano pronte sotto, poi si sfuma.
  _fadeTimer = setTimeout(() => {
    state.map.setPaintProperty(TM_LYR_FILL, 'fill-opacity', 0);
    _fadeTimer = setTimeout(() => vis(TM_LYR_FILL, false), FADE_MS + 50);
  }, 120);
}

/** Il fotogramma corrente (mappa + nomi) come canvas, per il PNG. */
export function captureFrame() {
  return new Promise((resolve) => {
    if (!state.map) { resolve(null); return; }
    // Il canvas WebGL si legge solo DENTRO al suo 'render', prima che il
    // browser scarichi il buffer.
    state.map.once('render', () => {
      try {
        drawLabels();
        const src = state.map.getCanvas();
        const out = document.createElement('canvas');
        out.width = src.width;
        out.height = src.height;
        const ctx = out.getContext('2d');
        ctx.drawImage(src, 0, 0);
        if (state.labelCanvas) ctx.drawImage(state.labelCanvas, 0, 0, out.width, out.height);
        resolve(out);
      } catch (err) {
        console.warn('WarEra+ time machine: cattura fallita:', err.message);
        resolve(null);
      }
    });
    state.map.triggerRepaint();
  });
}
