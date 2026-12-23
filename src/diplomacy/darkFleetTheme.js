// darkFleetTheme.js
//
// WarEra+ — easter egg illustrati per il tema SCURO: gruppo navale da
// scorta (6 navi, Atlantico), gruppo portaerei (7 navi, Pacifico), nave
// cargo (Oceano Indiano) + texture "onda" sparsa (vedi oceanImages.js per
// i file, incollati dall'utente in chat — round 2 dopo il batch del tema
// chiaro). Analogo ad antiqueTheme.js ma per il tema scuro, con una
// differenza: qui NON si ridisegnano le rotte commerciali, già gestite in
// ciano da oceanBackground.js — solo le illustrazioni statiche sopra.
//
// Stesso principio "solo immagini sulla mappa, nessun popup/hover al
// passaggio del mouse" del tema chiaro (richiesto esplicitamente lì,
// mantenuto qui per coerenza).
//
// Tutto qui dentro è un layer NUOVO, indipendente — non tocca mai
// fill-color, confini, proiezione o UI (stesso vincolo di
// oceanBackground.js/antiqueTheme.js).

import { addOceanDrawings } from './oceanImages.js';

// Grandezza dei disegni allo zoom minimo. Da lì in poi crescono con la mappa,
// come se fossero stampati sulla carta (vedi oceanImages.js).
const MARKER_SIZE = 0.21;

// Punti "remoti" di mare aperto, uno per oceano principale — stessa
// convenzione dei 3 marker del tema chiaro (vedi MARKERS in
// antiqueTheme.js), coordinate diverse per non sovrapporsi esattamente
// (comunque mai visibili insieme: i due temi sono mutuamente esclusivi).
const MARKERS = [
  { id: 'fleetDestroyers', lng: -40, lat: 35 },  // Atlantico
  { id: 'fleetCarrier', lng: -160, lat: 10 },    // Pacifico
  { id: 'cargoShip', lng: 78, lat: -18 },        // Oceano Indiano
];

// Texture "onda" — stesso schema di WAVE_TEXTURE in antiqueTheme.js (punti
// sparsi, dimensione/opacità basse, rotazione alternata per non sembrare un
// pattern ripetuto). Round 3: 3 disegni alternati (wave-dark/-2/-3) invece
// di ripetere sempre lo stesso — stessa idea dell'alternanza wave-1/wave-2
// del tema chiaro, qui con un disegno in più.
//
// `scale` per punto (default 1): il
// punto nel Mediterraneo usa 0.5, IDENTICO al motivo per cui antiqueTheme.js
// fa lo stesso per il suo punto mediterraneo — un mare piccolo dove la
// stessa dimensione delle altre risulta sproporzionata ("troppo lunga").
const WAVE_SIZE = 0.13;
const WAVE_TEXTURE = [
  { id: 'waveDark', lng: -35, lat: 45, rot: 12 },              // Atlantico nord
  { id: 'waveDark2', lng: -20, lat: -25, rot: -8 },            // Atlantico sud
  { id: 'waveDark3', lng: 65, lat: -32, rot: 5 },              // Oceano Indiano
  { id: 'waveDark', lng: -170, lat: 38, rot: -15 },            // Pacifico nord
  { id: 'waveDark2', lng: -140, lat: -20, rot: 20 },           // Pacifico sud
  { id: 'waveDark3', lng: 12, lat: -42, rot: 9 },              // sotto il Sud Africa
  { id: 'waveDark', lng: 16, lat: 36, rot: -6, scale: 0.5 },   // Mediterraneo, più piccola
  { id: 'waveDark2', lng: -5, lat: 66, rot: 18 },              // Mare del Nord/Norvegese
];

let _initialized = false;
let _layers = [];

/**
 * Aggiunge i disegni (chiamare una volta da setupMapLayers, dopo
 * initOceanBackground), sotto `beforeLayerId` — in pratica LYR_FILL: stanno
 * sul mare, le terre li coprono. Partono nascosti, li accende
 * applyDarkFleetTheme() (chiamata da applyTheme() in map.js). Si scaricano
 * solo i disegni di questo tema.
 */
export function initDarkFleetTheme(map, beforeLayerId) {
  if (!map || _initialized) return;
  _initialized = true;
  _layers = [
    ...addOceanDrawings(map, 'wp-darkfleet-markers', MARKERS, { size: MARKER_SIZE, opacity: 0.88, beforeId: beforeLayerId }),
    ...addOceanDrawings(map, 'wp-darkfleet-wave', WAVE_TEXTURE, { size: WAVE_SIZE, opacity: 0.5, beforeId: beforeLayerId }),
  ];
}

/**
 * Attiva/disattiva gli easter egg del tema scuro. Da richiamare da
 * applyTheme() in map.js — attivo quando state.theme !== 'light' (stessa
 * convenzione "scuro di default" di applyOceanTheme in oceanBackground.js).
 */
export function applyDarkFleetTheme(state) {
  const map = state?.map;
  if (!map || !_initialized) return;
  const dark = (state?.theme ?? 'dark') !== 'light';

  _layers.forEach(id => map.setLayoutProperty(id, 'visibility', dark ? 'visible' : 'none'));
}
