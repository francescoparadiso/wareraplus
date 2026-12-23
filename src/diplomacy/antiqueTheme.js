// antiqueTheme.js
//
// WarEra+ — estetica "mappa antica" per il SOLO tema chiaro (che ha già
// la palette seppia: theme.light.OCEAN = #a2986f, DEFAULT_LAND = #ffe7a6,
// vedi config.js). Quattro pezzi, attivi/disattivi insieme col tema:
//
// 1. Rotte marittime commerciali "color seppia" — STESSA geometria del
//    tema scuro (chokepoint reali, unwrap dell'antimeridiano, pallini
//    animati — vedi oceanRoutes.js, condiviso con oceanBackground.js),
//    solo ridipinta in marroncino/inchiostro invece che ciano futuristico.
// 2. Easter egg da mappa antica: le 3 illustrazioni fornite dall'utente
//    (nave, mostro marino, relitto — vedi oceanImages.js) piazzate come
//    marker statici in punti di mare aperto "remoti" (uno per oceano:
//    nave nell'Atlantico, mostro nell'Indiano, relitto nel Pacifico).
//    Puramente decorative: SOLO immagini sulla mappa, nessun popup/hover al
//    passaggio del mouse (tolto su richiesta esplicita — "devono essere
//    solo immagini sulla mappa").
//    Crescono con la mappa, come stampate sulla carta (richiesto: a
//    dimensione fissa, zoomando sembravano rimpicciolire). Vedi oceanImages.js.
// 3. Texture "onda" (wave-1/wave-2, vedi oceanImages.js): pochi punti
//    sparsi sull'oceano (vedi WAVE_TEXTURE più sotto), dimensione/opacità
//    più basse dei marker sopra — un dettaglio della carta, non un
//    easter egg da notare. Stesso schema dei marker.
// 4. La bussola decorativa e la vignettatura ai bordi sono invece overlay
//    HTML/CSS puri (non layer mappa) — vedi #wp-compass/#wp-vignette in
//    index.html e shell.css: qui non se ne occupa questo file.
//
// NB: c'era anche una texture "grana pergamena" (pattern procedurale su
// oceano/terra) — TOLTA su richiesta esplicita: il tile che si ripete
// visibilmente creava un effetto "a cubetti"/macchiato che non piaceva,
// non una texture di carta. Il tema chiaro resta con la sua palette
// seppia piatta (config.js), senza pattern sopra.
//
// Tutto qui dentro è un layer NUOVO sopra LYR_FILL (rotte: SOTTO, con
// beforeId, stesso principio di oceanBackground.js) — non modifica mai
// fill-color, confini, proiezione o UI.

// Rinominato in import per evitare confusione con il parametro `state`
// di applyAntiqueTheme(state) qui sotto (stesso nome, scope diverso).
import { state as globalState } from './state.js';
import { LAYER_IDS } from './config.js';
import { addOceanDrawings } from './oceanImages.js';

const { SRC_REGIONS } = LAYER_IDS;
import { buildRoutesData } from './oceanRoutes.js';
// WarEra+: le navi sono un canvas a parte condiviso col tema scuro
// (shipOverlay.js — vedi lì il perché), non più un layer di questo tema.
import { initShipOverlay, showShips, hideShips, runShips, freezeShips } from './shipOverlay.js';
// WarEra+: l'interruttore unico delle animazioni (Impostazioni).
import { animationsOn } from '../shared/motion.js';

const SRC_PREFIX = 'wp-antique-';
const LYR_LAND_MUTE = 'wp-antique-land-mute';

// Tinta piatta (NIENT'affatto un pattern/texture — quello dava l'effetto
// "a cubetti" tolto sopra) per smorzare leggermente i colori nazione verso
// il tono della carta, come richiesto ("prima la terra sembrava avere un
// colore più spento, forse la preferivo"). Sperimentale/leggero (0.14 di
// opacità): se non piace basta segnalarlo, si toglie con una riga sola.
const LAND_MUTE_COLOR = '#a2986f';
const LAND_MUTE_OPACITY = 0.14;

const LYR = {
  routes: 'wp-antique-routes',
  routeNodes: 'wp-antique-route-nodes',
};

// Marroncino/inchiostro invece di ciano — "devono seguire il tema".
const COLOR = {
  route: '#6b5638',
  routeNode: '#8a6d3f',
  routeShip: '#4a3520',
};

// Grandezza dei disegni allo zoom minimo. Da lì in poi crescono con la mappa,
// come se fossero stampati sulla carta (vedi oceanImages.js).
const MARKER_SIZE = 0.21;

// Punti "remoti" di mare aperto per gli easter egg — uno per oceano
// principale, lontani dalle grandi masse continentali. Solo statiche,
// SOLO tema chiaro (mai sul tema scuro, che resta astratto/GIS — vedi
// oceanBackground.js).
const MARKERS = [
  { id: 'ship', lng: -40, lat: 35 }, // Atlantico
  { id: 'seaMonster', lng: 78, lat: -18 }, // Indiano
  { id: 'shipwreck', lng: -160, lat: 10 }, // Pacifico
];

// Texture "onda" (wave-1/wave-2, vedi oceanImages.js) — decorazione di
// sfondo, non un easter egg da notare: punti sparsi per oceano (richiesto
// esplicitamente "poco e sparse", almeno 5/6), dimensione/opacità più basse
// dei marker sopra così restano un dettaglio della "carta" e non
// competono visivamente con nave/mostro/relitto. rot alterna leggermente
// l'orientamento perché ripetere la stessa immagine sempre dritta la
// farebbe notare come pattern invece che come texture.
//
// NOTA (round 2 — ridistribuzione su richiesta esplicita): troppe vicine fra
// loro nell'Oceano Indiano (2 appena a sud del mostro marino, lng 78/-18),
// nessuna nel Mediterraneo né nel Mare del Nord. Quella più a sud delle due
// vicino al mostro (Oceano Australe, era lng60/-50) è stata spostata più a
// ovest, sotto il Sud Africa; quella nel Pacifico che cadeva sopra al
// relitto (lng-160/10) è stata spostata più a nord. Mediterraneo e Mare del
// Nord/Norvegese (fra Islanda ~lng-18/65 e Norvegia) sono due punti nuovi —
// il Mediterraneo con `scale` ridotto, essendo
// un mare piccolo dove la stessa dimensione delle altre risulterebbe
// sproporzionata.
const WAVE_TEXTURE = [
  { id: 'wave1', lng: -35, lat: 45, rot: 12 }, // Atlantico nord
  { id: 'wave2', lng: -20, lat: -25, rot: -8 }, // Atlantico sud
  { id: 'wave1', lng: 65, lat: -32, rot: 5 }, // Oceano Indiano (l'unica rimasta vicino al mostro)
  { id: 'wave2', lng: -170, lat: 38, rot: -15 }, // Pacifico nord (spostata più a nord, prima sopra al relitto)
  { id: 'wave1', lng: -140, lat: -20, rot: 20 }, // Pacifico sud
  { id: 'wave2', lng: 12, lat: -42, rot: 9 }, // sotto il Sud Africa (era la seconda vicino al mostro, spostata più a sx)
  { id: 'wave1', lng: 16, lat: 36, rot: -6, scale: 0.5 }, // Mediterraneo, più piccola
  { id: 'wave2', lng: -5, lat: 66, rot: 18 }, // Mare del Nord/Norvegese, fra Islanda e Norvegia
];
const WAVE_SIZE = 0.13;

// Stesso colore e opacità del vecchio layer 'circle' delle navi.
const SHIP_STYLE = { color: COLOR.routeShip, opacity: 0.9 };
const SHIP_OWNER = 'antique';

function _stopAnimations() {
  freezeShips(SHIP_OWNER);
}
function _startAnimations() {
  // Vedi la nota gemella in oceanBackground.js:startAnimations — la guardia
  // sul tema sta qui perché l'avvio arriva anche da resumeShipAnimation
  // (timeMachine.js alla chiusura), che risveglia entrambi i temi senza
  // sapere quale sia attivo.
  if (globalState.theme !== 'light') return; // rotte "seppia": solo tema chiaro
  if (!animationsOn()) return; // WarEra+: animazioni spente nelle Impostazioni (shared/motion.js)
  runShips(SHIP_OWNER);
}

// WarEra+ — vedi commento gemello in oceanBackground.js (pauseShipAnimation/
// resumeShipAnimation): stessa idea, versione tema chiaro. Le navi sono di
// un tema alla volta (il "proprietario" in shipOverlay.js), quindi
// timeMachine.js può chiamare entrambe le coppie senza controllare quale
// tema è attivo — quella del tema inattivo è un no-op.
// NB: questa invariante era FALSA fino al fix in initAntiqueTheme
// (entrambi i runner giravano insieme, misurato); regge perché l'avvio
// passa solo da applyAntiqueTheme()/applyOceanTheme().
export function pauseShipAnimation() { _stopAnimations(); }
export function resumeShipAnimation() { _startAnimations(); }

let _initialized = false;
let _drawings = [];

/**
 * Aggiunge le rotte "color seppia" (subito sotto `beforeLayerId`, in
 * pratica LYR_FILL, stesso principio di oceanBackground.js) + i marker
 * easter-egg (nave/mostro/relitto). Chiamare una volta da setupMapLayers;
 * la visibilità effettiva è gestita da applyAntiqueTheme() (chiamata da
 * applyTheme() in map.js), quindi qui i layer partono nascosti.
 */
export function initAntiqueTheme(map, beforeLayerId) {
  if (!map || _initialized) return;
  _initialized = true;

  // Decorazioni: se qualcosa va storto la mappa deve andare avanti lo stesso.
  try {
    const addSrc = (name, data) => {
      const id = SRC_PREFIX + name;
      if (!map.getSource(id)) map.addSource(id, { type: 'geojson', data });
      return id;
    };
    const midWidth = ['interpolate', ['linear'], ['zoom'], 1, 1.2, 4, 1.8, 8, 2.6];

    // --- Rotte marittime (stessa geometria del tema scuro, colori seppia) ---
    const routes = buildRoutesData();
    const routesSrc = addSrc('routes', routes.lines);
    const routeNodesSrc = addSrc('route-nodes', routes.nodes);
    map.addLayer({
      id: LYR.routes, type: 'line', source: routesSrc,
      layout: { visibility: 'none', 'line-cap': 'round' },
      paint: { 'line-color': COLOR.route, 'line-width': midWidth, 'line-opacity': 0.55, 'line-dasharray': [1, 3] },
    }, beforeLayerId);
    map.addLayer({
      id: LYR.routeNodes, type: 'circle', source: routeNodesSrc,
      layout: { visibility: 'none' },
      paint: { 'circle-radius': 1.8, 'circle-color': COLOR.routeNode, 'circle-opacity': 0.7 },
    }, beforeLayerId);
    // Navi: canvas condiviso (shipOverlay.js), qui si crea soltanto. Se e
    // quando avviarle lo decide applyAntiqueTheme().
    initShipOverlay(map);

    // --- Tinta piatta per smorzare i colori nazione (vedi nota sopra
    // LAND_MUTE_COLOR) — NESSUN beforeId: si aggiunge sopra a LYR_FILL/le
    // rotte appena create, i layer aggiunti più avanti in setupMapLayers
    // (bordi ecc.) restano comunque sopra di lei. Stessa geometria di
    // LYR_FILL (SRC_REGIONS): copre esattamente le stesse forme, niente
    // di più — non tocca fill-color, solo un velo semi-trasparente sopra.
    if (!map.getLayer(LYR_LAND_MUTE)) {
      map.addLayer({
        id: LYR_LAND_MUTE, type: 'fill', source: SRC_REGIONS,
        layout: { visibility: 'none' },
        paint: { 'fill-color': LAND_MUTE_COLOR, 'fill-opacity': LAND_MUTE_OPACITY },
      });
    }

    // I disegni, sotto alle rotte commerciali (e quindi sotto alle terre). Si
    // scaricano solo quelli di questo tema.
    _drawings = [
      ...addOceanDrawings(map, 'wp-antique-markers', MARKERS, { size: MARKER_SIZE, opacity: 0.88, beforeId: LYR.routes }),
      ...addOceanDrawings(map, 'wp-antique-wave', WAVE_TEXTURE, { size: WAVE_SIZE, opacity: 0.5, beforeId: LYR.routes }),
    ];
  } catch (err) {
    console.error('[antiqueTheme] inizializzazione fallita:', err);
  }
}

/**
 * Attiva/disattiva l'estetica antica (rotte + marker easter-egg). Da
 * richiamare da applyTheme() in map.js — attiva solo quando
 * state.theme === 'light'.
 */
export function applyAntiqueTheme(state) {
  const map = state?.map;
  if (!map || !_initialized) return;
  const light = state?.theme === 'light';

  Object.values(LYR).forEach(id => {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', light ? 'visible' : 'none');
  });
  if (light) { showShips(SHIP_OWNER, SHIP_STYLE); _startAnimations(); } else hideShips(SHIP_OWNER);

  _drawings.forEach(id => map.setLayoutProperty(id, 'visibility', light ? 'visible' : 'none'));
  if (map.getLayer(LYR_LAND_MUTE)) {
    map.setLayoutProperty(LYR_LAND_MUTE, 'visibility', light ? 'visible' : 'none');
  }
}
