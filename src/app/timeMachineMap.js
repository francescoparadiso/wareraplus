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
   · chi passa di mano durante la riproduzione si riempie poco a poco:
     lo disegna timeMachineFront.js, e finché dura qui la regione è
     trasparente;
   · i NOMI li disegna labels.js, con bandiere e scelta di chi ci sta:
     gli si passa solo l'elenco di allora (state.timeMachineLabels).

   Uscendo i layer si spengono e la mappa di oggi torna con una
   dissolvenza, nello stesso punto e allo stesso zoom.
   ══════════════════════════════════════════════════════════════ */

import * as topojson from 'topojson-client';
import { state } from '../diplomacy/state.js';
import { THEMES, COLORS, LAYER_IDS } from '../diplomacy/config.js';
import { BORDER_COLORS, innerBorderStep } from '../diplomacy/borderStyle.js';
import { geometricMedian } from '../diplomacy/alliances.js';
import { loadFlagImage, refreshLabelLayout, drawLabels } from '../diplomacy/labels.js';
import { clearHeatmapFade } from '../diplomacy/map.js';
import { fronts, startFront, frontLayer, frontProgress, nearestShore, LYR_FRONT } from './timeMachineFront.js';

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
let _edgeLines = null;             // indice → [linee lng/lat]
const _drawn = new Map();          // regionId → padrone col cui colore è dipinta
const _fillShown = new Map();      // regionId → colore scritto
const _edgeShown = [];             // indice → "n|colore" scritto
let _owners = {};
let _relationOf = () => null;      // (a, b) → colore del confine, o null
let _focusColors = null;           // Map countryId → colore, o null = colori delle nazioni
let _groupColors = null;           // vista «Alleanze»: Map countryId → colore dell'alleanza, o null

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
  const fc = topojson.feature(topo, {
    type: 'GeometryCollection',
    geometries: _edges.map((e, id) => ({ type: 'MultiLineString', id, arcs: e.arcs, properties: {} })),
  });
  _edgeLines = fc.features.map(f => f.geometry.coordinates);
  return fc;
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
  map.addLayer(frontLayer(_fillColor, OPACITY), before);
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
  if (_groupColors) return _groupColors.get(owner) || theme.NEUTRAL_UNSELECTED;
  return (owner && state.nationBaseColorMap.get(owner)) || theme.DEFAULT_LAND;
}

function _paintRegion(rid) {
  // In corso: la disegna il fronte, qui sotto non deve vedersi niente.
  const color = fronts.has(rid) ? 'rgba(0,0,0,0)' : _fillColor(_owners[rid]);
  _drawn.set(rid, _owners[rid]);
  if (_fillShown.get(rid) === color) return;
  _fillShown.set(rid, color);
  state.map.setFeatureState({ source: LAYER_IDS.SRC_REGIONS, id: rid }, { tmColor: color });
}

/** Di chi è una regione guardata dalla vicina: mentre passa di mano è già
 *  del conquistatore dal lato da cui lui arriva (quel confine non c'è più),
 *  ancora del vecchio padrone da tutti gli altri. */
function _sideOwner(rid, other) {
  const f = fronts.get(rid);
  if (!f) return _owners[rid];
  return !fronts.has(other) && _owners[other] === f.to ? f.to : f.from;
}

function _paintEdge(i) {
  const { a, b } = _edges[i];
  const oa = _sideOwner(a, b), ob = _sideOwner(b, a);
  const n = oa !== ob;
  const c = n ? (_relationOf(oa, ob) || BORDER_COLORS.NEUTRAL) : _innerColor(_fillColor(oa));
  const key = `${n ? 1 : 0}|${c}`;
  if (_edgeShown[i] === key) return;
  _edgeShown[i] = key;
  state.map.setFeatureState({ source: SRC_EDGES, id: i }, { n, c });
}

// ==================== IL FRONTE ====================

const MAX_FRONTS = 80;       // oltre, le altre cambiano colore e basta
let _frontRaf = 0;

/** Le linee da cui il conquistatore entra in `rid`, e quando può partire.
 *  `pending`: prese nello stesso istante e non ancora avviate; se il fronte
 *  può arrivare solo da una di loro torna 'wait'. */
function _entry(rid, to, now, dur, pending) {
  const ready = [], coming = [];
  let wait = false;
  let start = now;
  for (const i of _edgesOf.get(rid) || []) {
    const other = _edges[i].a === rid ? _edges[i].b : _edges[i].a;
    if (_owners[other] !== to) continue;
    if (pending.has(other)) { wait = true; continue; }
    const f = fronts.get(other);
    (f ? coming : ready).push(..._edgeLines[i]);
    // Presa subito dopo la vicina: si aspetta che il fronte ci arrivi.
    if (f && !ready.length) start = Math.max(start, Math.min(now + dur, f.start + f.dur * 0.75));
  }
  if (ready.length) return { lines: ready, start: now };
  if (coming.length) return { lines: coming, start };
  if (wait) return 'wait';
  return _landing(rid, to, now);
}

function _landing(rid, to, now) {
  // Nessun confine: uno sbarco parte dalla costa più vicina alle sue terre,
  // una rivolta (non aveva più niente) dal centro.
  const at = state.regionData?.[rid]?.position;
  if (!Array.isArray(at)) return null;
  let best = null, bestD = Infinity;
  for (const r in _owners) {
    if (_owners[r] !== to || r === rid) continue;
    const p = state.regionData?.[r]?.position;
    if (!Array.isArray(p)) continue;
    const d = (p[0] - at[0]) ** 2 + (p[1] - at[1]) ** 2;
    if (d < bestD) { bestD = d; best = p; }
  }
  return { lines: [[(best && nearestShore(rid, best)) || at]], start: now };
}

/** Falso se deve aspettare che parta prima una vicina. */
function _launch(rid, now, dur, pending) {
  const to = _owners[rid], old = fronts.get(rid);
  // Ripresa a metà strada: si riparte dal colore che prevaleva.
  const from = old ? (frontProgress(old, now) > 0.5 ? old.to : old.from) : _drawn.get(rid);
  fronts.delete(rid);
  if (fronts.size >= MAX_FRONTS || !from || !to || _fillColor(from) === _fillColor(to)) return true;
  const entry = _entry(rid, to, now, dur, pending);
  if (entry === 'wait') return false;
  if (entry) startFront(rid, { from, to, dur, ...entry });
  return true;
}

function _repaintWithEdges(rids) {
  const edges = new Set();
  for (const rid of rids) {
    _paintRegion(rid);
    for (const i of _edgesOf.get(rid) || []) edges.add(i);
  }
  edges.forEach(_paintEdge);
}

function _frontTick() {
  _frontRaf = 0;
  if (!_on) return;
  const now = performance.now(), done = [];
  for (const [rid, f] of fronts) if (now >= f.start + f.dur) done.push(rid);
  for (const rid of done) fronts.delete(rid);
  if (done.length) _repaintWithEdges(done);
  state.map.triggerRepaint();
  if (fronts.size) _frontRaf = requestAnimationFrame(_frontTick);
}

/** Salto o trascinamento: chi stava avanzando è arrivato. */
export function settleFronts() {
  if (!fronts.size) return;
  const rids = [...fronts.keys()];
  fronts.clear();
  if (_on) _repaintWithEdges(rids);
}

/** Il confine fra una regione e chi l'attacca, come linee; [] se non si toccano. */
export function borderWith(rid, countryId) {
  const out = [];
  for (const i of _edgesOf?.get(rid) || []) {
    const other = _edges[i].a === rid ? _edges[i].b : _edges[i].a;
    if (_owners[other] === countryId) out.push(..._edgeLines[i]);
  }
  return out;
}

/** Ridipinge solo le regioni passate di mano, con i loro confini.
 *  `frontMs`: quanto ci mette il fronte ad attraversarle; 0 = di colpo. */
export function paintOwners(owners, touched, frontMs = 0) {
  _owners = owners;
  if (!_on) return;
  if (frontMs) {
    const now = performance.now();
    // Più regioni prese insieme: prima quelle a contatto, poi quelle dietro.
    const pending = new Set(touched);
    for (let moved = true; moved && pending.size;) {
      moved = false;
      for (const rid of pending) if (_launch(rid, now, frontMs, pending)) { pending.delete(rid); moved = true; }
    }
    // Un gruppo che confina solo con sé stesso: uno sbarco ciascuna.
    for (const rid of [...pending]) { pending.clear(); _launch(rid, now, frontMs, pending); }
    if (fronts.size && !_frontRaf) _frontRaf = requestAnimationFrame(_frontTick);
  }
  _repaintWithEdges(touched);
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

/** Vista «Alleanze»: ogni nazione col colore della sua, le altre spente.
 *  null = colori delle nazioni. Una nazione selezionata vince su questi. */
export function setGroupColors(colors) {
  const sig = colors ? JSON.stringify([...colors]) : '';
  if (sig === _groupSig) return;
  _groupSig = sig;
  _groupColors = colors;
  state.timeMachineGroups = colors;      // i nomi prendono lo stesso colore (labels.js)
  repaintAll();
  refreshLabelLayout();
  if (_on) state.map.triggerRepaint();
}
let _groupSig = '';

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

// ── I nomi delle alleanze ──────────────────────────────────────────────
/* Un nome per alleanza, sul grosso del suo territorio DI QUEL GIORNO: fra le
   regioni dei membri si prende il gruppo confinante più esteso, e dentro
   quello la regione più vicina al suo centro. Il centro di tutte le regioni
   cadrebbe spesso in mare o in casa d'altri. */
let _shapes = null;      // rid → { x, y, area }
let _anchors = new Map();   // alleanza → rid, per non far saltare il nome a ogni scatto
let _groupNamesSig = '';

function _ensureShapes() {
  if (_shapes) return;
  _shapes = new Map();
  for (const f of state.baseGeoJSON.features) {
    const rid = f.properties?.regionId;
    if (!rid || !f.geometry) continue;
    let best = null, area = 0;
    for (const [ring] of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates) {
      let a = 0, x = 0, y = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const k = ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1];
        a += k; x += (ring[j][0] + ring[i][0]) * k; y += (ring[j][1] + ring[i][1]) * k;
      }
      if (!a) continue;
      area += Math.abs(a / 2);
      if (!best || Math.abs(a) > best.a) best = { a: Math.abs(a), x: x / (3 * a), y: y / (3 * a) };
    }
    if (best) _shapes.set(rid, { x: best.x, y: best.y, area });
  }
}

/** Il gruppo di regioni confinanti più esteso fra quelle date. */
function _mainCluster(rids) {
  const left = new Set(rids);
  let best = [], bestArea = 0;
  for (const start of rids) {
    if (!left.delete(start)) continue;
    const group = [start];
    let area = 0;
    for (let i = 0; i < group.length; i++) {
      area += _shapes.get(group[i]).area;
      for (const n of state.regionData?.[group[i]]?.neighbors || []) if (left.delete(n)) group.push(n);
    }
    if (area > bestArea) { best = group; bestArea = area; }
  }
  return best;
}

/** `groups`: [{ id, name, color, nations: Set, solo }] o null (nomi delle nazioni). */
export function setGroupNames(groups) {
  if (!groups?.length) {
    if (!state.timeMachineBlocs) return;
    state.timeMachineBlocs = null; _groupNamesSig = ''; _anchors.clear();
    refreshLabelLayout();
    if (_on) state.map.triggerRepaint();
    return;
  }
  _ensureShapes();
  const of = new Map(groups.flatMap(g => [...g.nations].map(n => [n, g.id])));
  const lands = new Map();
  for (const rid in _owners) {
    const g = of.get(_owners[rid]);
    if (g && _shapes.has(rid)) lands.set(g, [...(lands.get(g) || []), rid]);
  }
  const out = [];
  for (const g of groups) {
    const rids = lands.get(g.id);
    if (!rids) continue;
    const main = _mainCluster(rids), at = main.map(r => _shapes.get(r));
    const [cx, cy] = geometricMedian(at.map(s => [s.x, s.y]), at.map(s => s.area));
    const far = r => { const s = _shapes.get(r); return Math.hypot(s.x - cx, s.y - cy); };
    let rid = main.reduce((a, b) => (far(b) < far(a) ? b : a));
    const old = _anchors.get(g.id);
    if (old && main.includes(old) && far(old) < far(rid) + 10) rid = old;
    _anchors.set(g.id, rid);
    const s = _shapes.get(rid);
    out.push({ id: g.id, name: g.name, color: g.color, labelLng: s.x, labelLat: s.y, memberCount: rids.length, solo: g.solo, nations: [...g.nations] });
  }
  const sig = JSON.stringify(out);
  if (sig === _groupNamesSig) return;
  _groupNamesSig = sig;
  state.timeMachineBlocs = out;
  refreshLabelLayout();
  if (_on) state.map.triggerRepaint();
}

let _labelSig = '';
const _ownersMoved = () => { for (const r in _owners) if (_owners[r] !== state.timeMachineOwners?.[r]) return true; return false; };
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
  if (sig === _labelSig && state.timeMachineLabels) { if (_ownersMoved()) { state.timeMachineOwners = { ..._owners }; if (_on) state.map.triggerRepaint(); } return; }
  _labelSig = sig;
  for (const l of out) if (l.properties.countryCode) loadFlagImage(l.properties.countryCode);
  state.timeMachineLabels = out;
  state.timeMachineOwners = { ..._owners };   // copia: i nomi distesi cambiano al passo dei nomi, non a ogni conquista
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
  settleFronts();
  _on = false;
  _focusColors = _groupColors = null;
  _focusSig = _groupSig = '';
  state.timeMachineFocus = state.timeMachineGroups = null;
  state.timeMachineLabels = state.timeMachineBlocs = state.timeMachineOwners = null;
  _groupNamesSig = '';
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
