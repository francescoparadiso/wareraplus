// map.js
import maplibregl from 'maplibre-gl';
import * as topojson from 'topojson-client';
import { buildBorderFeatures, buildInnerBorderColorExpression, buildRelationBorderColorExpression } from './borderStyle.js';
import { state } from './state.js';
import { gameNationColor } from './gameColors.js';
import { COLORS, LAYER_IDS, THEMES } from './config.js';
import {
  buildMultiBlocPatternExpression, getMultiBlocPatternExpression, getMultiBlocPatternExpressionOriginal,
} from './patterns.js';
import { updateDualBadges, clearDualBadges } from './dualBadges.js';
import {
  buildDiplomacyColorExpression, buildBlocColorExpression, buildOriginalBlocColorExpression, buildOriginalColorExpression,
  getEnemyAllies, getAllianceAllies, getDefensivePactAllies, getDualAllyDefensiveIds,
  buildBlocFocusColorExpression, getBlocMemberIds,
} from './diplomacy.js';
import { initLabelCanvas, preloadAllFlags, buildOriginalLabels, loadFlagImage, refreshLabelLayout, invalidateLabelCache } from './labels.js';
import { reapplyLegendHighlight } from './viewLegend.js';
import { updateDynamicLegend, updateStats, updateSelectedDisplay } from './ui.js';
import { buildPopulationColorExpression, buildPopulationTextExpression } from './population.js';
import { buildContestedColorExpression } from './contestedHeatmap.js';
import { buildWarIntensityColorExpression } from './warIntensityHeatmap.js';
import { buildProductionColorExpression } from './productionHeatmap.js';
import { buildPlaystyleColorExpression } from './playstyleHeatmap.js';
import { buildPlaystyleTrendColorExpression } from './playstyleTrendHeatmap.js';
// WarEra+ vista Elezioni: nazioni dove si vota o si raccolgono candidature.
import { buildPoliticsColorExpression } from './politicsHeatmap.js';
// WarEra+ vista Migrazioni: saldo per nazione + frecce della nazione cliccata
import { buildMigrationColorExpression, syncMigrationOverlay, onMigrationCountryClick, clearMigrationFocus } from './migrationFlows.js';
// WarEra+ vista Finanziamenti: saldo dei bonifici + frecce con le monete
import { buildFundingColorExpression, syncFundingOverlay, onFundingCountryClick, clearFundingFocus } from './fundingFlows.js';
// WarEra+ frecce del danno sulla battaglia aperta (heatmap battaglia)
import { syncBattleFlowOverlay } from './battleFlows.js';
import { ATTACKER_COLOR, DEFENDER_COLOR } from './sideColors.js'; // WarEra+
// WarEra+ replay della battaglia aperta (/battle-timeline)
import { syncBattleReplay } from './battleReplay.js';
// WarEra+ fili potenza → proxy in vista Sfera d'influenza
import { syncSphereLinks } from './sphereLinks.js';
// WarEra+ battito del danno dell'ultima ora in vista Danni
import { syncDamagePulse } from './damagePulse.js';
// WarEra+ giacimenti (Produzione), respiro (Popolazione), monete (Finanziamenti)
import { syncMapPulses } from './mapPulses.js';
import { buildWeeklyDamageColorExpression } from './weeklyDamage.js';
import { buildSphereColorExpression } from './sphereOfInfluence.js';
import { isRadarReady, runRadar } from '../proxy/radar.js';
import { buildBattleHeatmapColorExpression } from './battleHeatmap.js';
import { initNationTooltip } from './nationTooltip.js';
import { initShipTooltip } from './shipTooltip.js';
import { hide as hideTooltip } from './nationTooltip.js';
// WarEra+: tasto Indietro (vedi src/app/backNav.js)
import { pushBack, dropBack, hasBack, updateBackParams } from '../app/backNav.js';
import { initOceanBackground, applyOceanTheme } from './oceanBackground.js';
import { initAntiqueTheme, applyAntiqueTheme } from './antiqueTheme.js';
import { initDarkFleetTheme, applyDarkFleetTheme } from './darkFleetTheme.js';
import { trackEvent } from '../shared/analytics.js';
// WarEra+: landmass Antartide, puramente decorativa — non è una regione del
// gioco (nessun countryId, nessuna interazione). Geometria semplificata
// (~650 punti) da johan/world.geo.json (derivata Natural Earth, dominio
// pubblico), bundlata qui invece che scaricata a runtime: coerente con
// "niente più CDN" del resto del progetto e con il precache PWA.
import antarcticaGeoJSON from './data/antarctica.geo.json';

const { SRC_REGIONS, SRC_DIPLOMACY_DUAL_BORDER, SRC_BATTLE_REGION, SRC_BORDER_STYLED, LYR_FILL, LYR_OUTLINE, LYR_BORDER, LYR_MULTI_BLOC, LYR_DIPLOMACY_DUAL, LYR_BORDER_CASING, LYR_REGION_INNER, LYR_BORDER_RELATION, LYR_BATTLE_REGION, LYR_BATTLE_REGION_FILL, LYR_BLOC_FLASH, LYR_HEATMAP_FADE, LYR_ANTARCTICA, LYR_ANTARCTICA_COAST } = LAYER_IDS;

// ==================== INIT MAPPA ====================
export function initMap() {
  const theme = THEMES[state.theme];
  // WarEra+ (richiesto dall'utente): su mobile (schermo stretto, verticale)
  // a minZoom 1.7 il mondo non ci sta in larghezza — resta tagliato ai lati.
  // Abbassiamo il minimo così ci si può allontanare fino a vedere tutto il
  // mondo. Su desktop resta 1.7 (lì a 1.7 il mondo è già intero e più in giù
  // sarebbe solo oceano vuoto). Le scale decorative (antique/darkFleet)
  // interpolano su [1.7, 8] e si limitano a clampare sotto 1.7: nessun danno.
  const isMobile = window.matchMedia('(max-width: 768px)').matches;
  state.map = new maplibregl.Map({
    container: 'map',
    style: {
      version: 8,
      glyphs: 'https://fonts.openmaptiles.org/{fontstack}/{range}.pbf',
      sources: {},
      layers: [{ id: 'background', type: 'background', paint: { 'background-color': theme.OCEAN } }],
    },
    center: [0, 20],
    zoom: isMobile ? 1.1 : 2,
    minZoom: isMobile ? 0.7 : 1.7,
    maxZoom: 8,
    renderWorldCopies: true,
    attributionControl: false,
    // WarEra+ perf (misurato): questo è il singolo intervento più pesante
    // sul consumo a mappa FERMA. Il default di MapLibre è 300ms di
    // dissolvenza per i layer `symbol`; ogni volta che una qualsiasi
    // sorgente cambia, MapLibre ri-esegue il "symbol placement" e per
    // tutta la durata del fade tiene `_placementDirty` attivo, cioè
    // continua a ridisegnare a frame pieno. Con i pallini-nave decorativi
    // che facevano setData ogni 1,5s (vecchio oceanRoutes.js:makeRunner;
    // dal 2026-10-20 stanno su un canvas a parte, shipOverlay.js) la mappa non
    // tornava MAI idle: 30 secondi di immobilità totale producevano ~470
    // repaint WebGL, concentrati in burst da ~110 frame in un secondo.
    // Con fadeDuration:0 gli stessi 30 secondi ne producono 22 (-95%).
    // Costo: i pochi layer symbol presenti (marker flotta + texture onde
    // dei temi, roba decorativa) compaiono di colpo invece che in
    // dissolvenza allo zoom — impercettibile su quegli elementi.
    fadeDuration: 0,
  });

  applyVerticalPanLimit();
  // La banda utile dipende dall'altezza della viewport (vedi sotto): a
  // finestra ridimensionata va ricalcolata, altrimenti su una finestra
  // diventata più alta il limite forzerebbe uno zoom non richiesto. Il giro
  // su 'load' copre il caso in cui al costruttore il container non abbia
  // ancora un'altezza (la funzione esce senza fare nulla).
  state.map.on('resize', applyVerticalPanLimit);
  state.map.once('load', applyVerticalPanLimit);
  // La banda dipende anche dallo zoom (vedi _computeLatRange): stretta dove
  // c'è margine, allargata solo agli zoom più bassi dove la viewport copre
  // quasi tutto il mondo.
  state.map.on('zoom', _refreshVerticalPanLimit);
}

// ==================== LIMITE DI PANORAMICA VERTICALE ====================
// WarEra+ (segnalato dall'utente): a zoom minimo si poteva trascinare la
// mappa ben oltre il bordo inferiore dell'Antartide, lasciando mezzo schermo
// di vuoto nero sotto la "linea" della landmass. Serve un limite di
// spostamento verticale che si fermi lì.
//
// Perché NON `map.setMaxBounds()`: quello imposta ANCHE il vincolo
// orizzontale (`lngRange`), e con `renderWorldCopies: true` ammazzerebbe lo
// scorrimento infinito est/ovest che la mappa ha oggi. MapLibre tiene i due
// vincoli separati internamente (`transform.latRange` / `transform.lngRange`,
// vedi `getConstrained`) ma l'API pubblica li imposta solo in coppia: qui si
// scrive quindi il solo `latRange`, lasciando `lngRange` a null.
//
// L'estremo sud NON è una costante scritta a mano: è il punto più a sud della
// geometria Antartide realmente bundlata (data/antarctica.geo.json, che si
// ferma a ~-70° e non al polo), così se un giorno quel file cambia il limite
// lo segue da solo invece di sfasarsi in silenzio.
const MERC_MAX_LAT = 85.051129; // limite della proiezione Web Mercator
const _mercY = (lat) => (180 - (180 / Math.PI) * Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360))) / 360;
const _mercYToLat = (y) => Math.atan(Math.exp((180 - y * 360) * Math.PI / 180)) * 360 / Math.PI - 90;

let _southEdgeCache = null;
function _antarcticaSouthEdge() {
  if (_southEdgeCache != null) return _southEdgeCache;
  let min = 90;
  const walk = (c) => {
    if (typeof c[0] === 'number') { if (c[1] < min) min = c[1]; return; }
    for (const part of c) walk(part);
  };
  for (const f of antarcticaGeoJSON.features || []) {
    if (f.geometry?.coordinates) walk(f.geometry.coordinates);
  }
  _southEdgeCache = min < 90 ? min : -MERC_MAX_LAT;
  return _southEdgeCache;
}

// ATTENZIONE (verificato leggendo `getConstrained` di MapLibre): se la banda
// consentita è più CORTA in pixel della viewport, MapLibre non la clampa —
// forza uno zoom in avanti per farcela stare. Allo zoom minimo su mobile la
// finestra è alta quasi quanto tutto il mondo (mondo 832px, viewport 812:
// misurato dal vivo), quindi un limite stretto si tradurrebbe in "non puoi
// più allontanarti", perdendo la vista del mondo intero che su mobile era
// stata chiesta apposta. Qui si calcola quindi la banda MINIMA che copre la
// viewport e, se il limite ideale è più stretto, lo si allarga verso sud solo
// quel tanto che basta.
//
// Il calcolo usa uno zoom con un livello di margine sotto quello corrente,
// non lo zoom esatto: il ricalcolo avviene su evento 'zoom', cioè DOPO che il
// transform è già cambiato, e senza margine una zoomata all'indietro
// troverebbe per un frame una banda ancora troppo stretta — cioè MapLibre
// rimbalzerebbe lo zoom in avanti mentre l'utente lo tira indietro. Con un
// livello di margine la banda è già larga abbastanza prima che serva.
function _computeLatRange() {
  const map = state.map;
  const t = map.transform;
  const height = t.height || map.getCanvas()?.clientHeight || 0;
  if (!height) return null;

  const safeZoom = Math.max(map.getMinZoom(), map.getZoom() - 1);
  const needed = Math.min(1, height / (t.tileSize * Math.pow(2, safeZoom)));

  const top = _mercY(MERC_MAX_LAT);               // ~0 (nord)
  let bottom = _mercY(_antarcticaSouthEdge());    // la "linea" sotto l'Antartide
  if (bottom - top < needed) bottom = Math.min(1, top + needed);

  return [_mercYToLat(bottom), _mercYToLat(top)];
}

function applyVerticalPanLimit() {
  const map = state.map;
  if (!map?.transform) return;
  const range = _computeLatRange();
  if (!range) return;
  map.transform.latRange = range;
  // latRange scritto a mano non ri-applica il vincolo da solo: lo si forza
  // con un jumpTo sulla posizione corrente (che passa da getConstrained).
  map.jumpTo({ center: map.getCenter(), zoom: map.getZoom() });
}

// Versione per l'evento 'zoom': aggiorna la banda SENZA jumpTo — siamo nel
// mezzo di un movimento, il frame successivo applica il vincolo da sé e un
// jumpTo qui interromperebbe l'animazione in corso.
function _refreshVerticalPanLimit() {
  const map = state.map;
  if (!map?.transform) return;
  const range = _computeLatRange();
  if (range) map.transform.latRange = range;
}

// ==================== SETUP LAYER ====================
// WarEra+ — quanta geometria oltre il bordo si tiene in ogni tile (su 512).
// Il default, 128, ricopia nei vicini una fascia larga un quarto di tile:
// serve a etichette e cerchi grandi, qui ci sono solo campiture e linee di
// pochi pixel. Meno copie = meno memoria.
const TILE_BUFFER = 32;

// Anche i confini di inizio partita sono già nella sorgente?
let _originalBordersReady = false;

function _ensureOriginalBorders() {
  if (_originalBordersReady || state.mapSource !== 'original') return;
  const src = state.map?.getSource(SRC_BORDER_STYLED);
  if (!src) return;
  _originalBordersReady = true;
  src.setData(buildBorderFeatures(state.mapDataGlobal.map, { original: true }));
}

export async function setupMapLayers() {
  const topoData = state.mapDataGlobal.map;
  state.baseGeoJSON = topojson.feature(topoData, topoData.objects.regions);
  state.labelsData = state.mapDataGlobal.countryLabels?.geometries || topoData.objects.countryLabels?.geometries || [];

  computeCentroids();
  invalidateLabelCache();

  // Alla mappa vanno solo le proprietà che le sue espressioni leggono: le
  // altre (vicini, posizione, codici…) verrebbero ricopiate in ogni tile.
  // Le geometrie sono le stesse di baseGeoJSON, non una copia.
  // promoteId: la time machine colora le regioni con setFeatureState.
  const regions = state.baseGeoJSON.features.map(({ type, geometry, properties: { countryId, initialCountryId, regionId } }) =>
    ({ type, geometry, properties: { countryId, initialCountryId, regionId } }));
  _addOrUpdateSource(SRC_REGIONS, { type: 'geojson', data: { type: 'FeatureCollection', features: regions }, buffer: TILE_BUFFER, promoteId: 'regionId' });

  // WarEra+ — i confini, spezzati in feature con addosso countryId / pairKey
  // così ogni tratto può avere il suo colore (vedi borderStyle.js).
  // Memoria (2026-12-23): UNA sorgente per tutte le viste. Prima c'erano
  // anche tre mesh a parte per i bordi neutri delle heatmap (gli stessi
  // archi, più 55 mila punti di coste di un layer sempre spento) e una
  // quarta per la mappa Originale: ~115 MB fra pagina e worker. I confini
  // di inizio partita entrano solo quando si passa a Originale.
  _addOrUpdateSource(SRC_BORDER_STYLED, { type: 'geojson', data: buildBorderFeatures(topoData, { original: _originalBordersReady }), buffer: TILE_BUFFER });

  if (!state.map.getLayer(LYR_FILL)) {
    state.map.addLayer({ id: LYR_FILL, type: 'fill', source: SRC_REGIONS, paint: { 'fill-color': COLORS.NEUTRAL_UNSELECTED, 'fill-opacity': 0.9 } });
  }

  // WarEra+ — dissolvenza in ingresso della heatmap battaglia (vedi
  // captureHeatmapFadeFrom/startHeatmapFadeOut in fondo a questo file).
  // Creato QUI, subito dopo LYR_FILL e prima di tutti gli altri layer, così
  // resta esattamente sopra al riempimento dei paesi ma SOTTO a confini,
  // contorni, regione della battaglia e ogni altro overlay — che durante la
  // dissolvenza devono restare nitidi, non venire coperti da un velo.
  // Stessa sorgente di LYR_FILL: la geometria combacia al pixel.
  // Due dettagli non ovvi, entrambi anti-lampo (vedi il blocco
  // "Dissolvenza in ingresso della heatmap battaglia" in fondo al file):
  //  · nessun `visibility` — il velo resta SEMPRE nel render, spento con
  //    fill-opacity:0, perché un toggle di visibility costa un frame;
  //  · il colore nasce già come espressione DATA-DRIVEN (anche se qui
  //    resa costante da un match che non matcha nulla). Passare un layer
  //    da colore costante a data-driven obbliga MapLibre a ricostruire da
  //    zero i buffer di quel layer, cosa che richiede qualche frame:
  //    nascendo già data-driven, il primo colore vero si applica subito.
  if (!state.map.getLayer(LYR_HEATMAP_FADE)) {
    state.map.addLayer({
      id: LYR_HEATMAP_FADE, type: 'fill', source: SRC_REGIONS,
      paint: {
        'fill-color': ['match', ['get', 'countryId'], '___none___', '#000000', COLORS.NEUTRAL_UNSELECTED],
        'fill-opacity': 0,
      },
    });
  }

  // WarEra+: layer ambientale del mare (rotte commerciali, tema scuro) e
  // easter egg "mappa antica" (nave/mostro/relitto, tema chiaro) —
  // entrambi puramente decorativi, mai indispensabili per la mappa vera e
  // propria. Avvolti in try/catch apposta: un RangeError di maplibre in
  // uno di questi due (già successo una volta, image mismatch su un
  // canvas passato ad addImage) interrompeva l'intera setupMapLayers() a
  // metà — mappa completamente rotta per un dettaglio ornamentale. Ora un
  // errore qui viene solo loggato, il resto della mappa (paesi, confini,
  // ecc. più sotto in questa funzione) si carica comunque.
  try {
    // SEMPRE inserito con beforeId=LYR_FILL, quindi resta sotto al
    // riempimento dei paesi e non tocca mai territori/confini.
    initOceanBackground(state.map, LYR_FILL);
    applyOceanTheme(state);
  } catch (err) {
    console.error('[map] layer ambientale del mare non caricato:', err);
  }
  try {
    // WarEra+ perf (mobile): si inizializzano solo le decorazioni del tema
    // ATTIVO — vedi _initDecorationsForActiveTheme qui sotto.
    _initDecorationsForActiveTheme();
  } catch (err) {
    console.error('[map] decorazioni di tema non caricate:', err);
  }

  try {
    // WarEra+: Antartide, decorativa — stesso avvolgimento try/catch degli
    // altri layer ambientali sopra (un errore qui non deve rompere il resto
    // della mappa). beforeId=LYR_FILL: resta sotto ai territori del gioco,
    // sopra all'oceano — non riceve mai i listener click/hover della mappa
    // (quelli filtrano per layer specifici, vedi più sotto in questo file).
    if (!state.map.getSource('antarctica-src')) {
      state.map.addSource('antarctica-src', { type: 'geojson', data: antarcticaGeoJSON });
    }
    if (!state.map.getLayer(LYR_ANTARCTICA)) {
      state.map.addLayer({
        id: LYR_ANTARCTICA, type: 'fill', source: 'antarctica-src',
        paint: { 'fill-color': THEMES[state.theme].ANTARCTICA, 'fill-opacity': 0.9 },
      }, LYR_FILL);
    }
    if (!state.map.getLayer(LYR_ANTARCTICA_COAST)) {
      state.map.addLayer({
        id: LYR_ANTARCTICA_COAST, type: 'line', source: 'antarctica-src',
        paint: { 'line-color': THEMES[state.theme].COAST_COLOR, 'line-width': 1.0, 'line-opacity': 0.9 },
      }, LYR_FILL);
    }
  } catch (err) {
    console.error('[map] layer Antartide non caricato:', err);
  }

  if (!state.map.getLayer('original-borders-line')) {
    state.map.addLayer({ id: 'original-borders-line', type: 'line', source: SRC_BORDER_STYLED, filter: ['==', ['get', 'kind'], 'pair-orig'], paint: { 'line-color': '#ffffff', 'line-width': 2, 'line-opacity': 0.9 }, layout: { visibility: 'none' } });
  }

  if (!state.map.getLayer(LYR_MULTI_BLOC)) {
    state.map.addLayer({
      id: LYR_MULTI_BLOC, type: 'fill', source: SRC_REGIONS,
      filter: ['==', ['get', 'countryId'], '___none___'],
      layout: { visibility: 'none' }, paint: { 'fill-opacity': 0.92 },
    });
  }
  if (!state.map.getLayer('multi-bloc-pattern-original')) {
    state.map.addLayer({
      id: 'multi-bloc-pattern-original', type: 'fill', source: SRC_REGIONS,
      filter: ['==', ['get', 'initialCountryId'], '___none___'],
      layout: { visibility: 'none' }, paint: { 'fill-opacity': 0.92 },
    });
  }

  if (!state.map.getSource(SRC_BATTLE_REGION)) {
    // WarEra+: contorno rosso della SOLA regione (non l'intera nazione)
    // dove si svolge la battaglia selezionata. Sorgente dedicata,
    // aggiornata da battleMarkers.js con la geometria esatta della
    // regione trovata tramite query geografica (vedi highlightBattleRegion),
    // non un filtro per proprietà — non è garantito che le feature della
    // mappa espongano un id regione utilizzabile come filtro diretto.
    state.map.addSource(SRC_BATTLE_REGION, {
      type: 'geojson', data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!state.map.getLayer(LYR_BATTLE_REGION_FILL)) {
    // WarEra+: riempimento dell'intera regione (non solo il contorno),
    // stessa sorgente del contorno sotto — aggiornati insieme da
    // highlightBattleRegion. Messo PRIMA del layer contorno nell'ordine
    // di creazione così il contorno resta sopra (più nitido) invece di
    // essere coperto dal riempimento.
    state.map.addLayer({
      id: LYR_BATTLE_REGION_FILL, type: 'fill', source: SRC_BATTLE_REGION,
      filter: ['!=', ['get', 'part'], 'line'],
      paint: {
        'fill-color': ['match', ['get', 'part'], 'def', DEFENDER_COLOR, 'atk', ATTACKER_COLOR, '#ffee00'],
        'fill-opacity': ['match', ['get', 'part'], 'all', 0.45, 0.95],
      },
    });
  }
  if (!state.map.getLayer(LYR_BATTLE_REGION)) {
    // WarEra+ fix: era rosso, ma si perdeva quando la regione stessa
    // risultava colorata di rosso intenso dalla heatmap battaglia (lato
    // difensore molto coinvolto — vedi buildBattleHeatmapColorExpression
    // in battleHeatmap.js, che usa una scala che arriva a rosso pieno).
    // Il giallo contrasta bene sia col rosso sia col blu (lato attaccante)
    // usati dalla heatmap.
    state.map.addLayer({
      id: LYR_BATTLE_REGION, type: 'line', source: SRC_BATTLE_REGION,
      filter: ['==', ['get', 'part'], 'line'],
      paint: { 'line-color': '#ffd668', 'line-width': 3, 'line-opacity': 1 },
    });
  }

  if (!state.map.getLayer(LYR_BLOC_FLASH)) {
    // WarEra+: effetto "blink" quando si clicca un'alleanza nella
    // legenda — riusa SRC_REGIONS con un filtro sui membri del blocco
    // cliccato, alternando la visibilità (vedi flashBlocOnMap sotto).
    state.map.addLayer({
      id: LYR_BLOC_FLASH, type: 'fill', source: SRC_REGIONS,
      filter: ['==', ['get', 'countryId'], '___none___'],
      layout: { visibility: 'none' },
      paint: { 'fill-color': '#ffee00', 'fill-opacity': 0.6 },
    });
  }

  if (!state.map.getSource(SRC_DIPLOMACY_DUAL_BORDER)) {
    // Fix: prima questo layer leggeva da SRC_REGIONS (poligoni delle singole
    // regioni interne), quindi 'line' disegnava il contorno di OGNI regione,
    // comprese le divisioni interne tra regioni dello stesso paese. Ora usa
    // una sorgente dedicata contenente solo la mesh dei confini ESTERNI
    // (calcolata dinamicamente in _updateDualBorderMesh, stesso principio
    // di topojson.mesh).
    state.map.addSource(SRC_DIPLOMACY_DUAL_BORDER, {
      type: 'geojson', data: { type: 'FeatureCollection', features: [] },
    });
  }
  if (!state.map.getLayer(LYR_DIPLOMACY_DUAL)) {
    // WarEra+ (Opzione A): bordo colorato invece di riempimento a strisce.
    // Il vecchio pattern (strisce verde/viola su un tile 16px) diventava
    // illeggibile a molti zoom, si "impastava" in un colore sporco. Un
    // bordo dedicato è leggibile a qualunque zoom: il riempimento resta
    // il verde normale di ALLY_DIRECT, il bordo viola comunica "anche
    // patto difensivo" come canale visivo separato.
    state.map.addLayer({
      id: LYR_DIPLOMACY_DUAL, type: 'line', source: SRC_DIPLOMACY_DUAL_BORDER,
      layout: { visibility: 'none' },
      paint: { 'line-color': COLORS.DEFENSIVE_PACT, 'line-width': 5, 'line-opacity': 1 },
    });
  }

  // WarEra+: width alzata da 1.2 a 2.2 ("confini più marcati", richiesto
  // esplicitamente dopo che nasconderli del tutto — vedi renderMap qui
  // sotto — li aveva resi troppo poco visibili). Un 1.2 qui per tornare
  // alla larghezza originale se troppo marcato.
  if (!state.map.getLayer(LYR_BORDER)) state.map.addLayer({ id: LYR_BORDER, type: 'line', source: SRC_BORDER_STYLED, filter: ['==', ['get', 'kind'], 'pair'], paint: { 'line-color': '#ffffff', 'line-width': 1.2, 'line-opacity': 1 } });
  if (!state.map.getLayer(LYR_OUTLINE)) state.map.addLayer({ id: LYR_OUTLINE, type: 'line', source: SRC_BORDER_STYLED, filter: ['==', ['get', 'kind'], 'inner'], paint: { 'line-color': '#000000', 'line-width': 0.4, 'line-opacity': 1 } });
  if (state.map.getLayer(LYR_OUTLINE) && state.map.getLayer(LYR_BORDER)) state.map.moveLayer(LYR_OUTLINE, LYR_BORDER);

  // WarEra+ — i due layer "stile gioco". Sostituiscono LYR_OUTLINE e
  // LYR_BORDER quando sono accesi (vedi _applyGameBorderStyle in renderMap):
  // stessi tratti, ma colorati per nazione / per relazione.
  // Ordine: interni SOTTO, confini nazionali SOPRA — al contrario di quello
  // che fa la moveLayer qui sopra sulla coppia vecchia, dove il tratto nero
  // sottile stava sopra a tutto.
  if (!state.map.getLayer(LYR_REGION_INNER)) {
    state.map.addLayer({
      id: LYR_REGION_INNER, type: 'line', source: SRC_BORDER_STYLED,
      filter: ['==', ['get', 'kind'], 'inner'],
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.7, 5, 1.4, 8, 2.2],
        'line-opacity': 0.9,
      },
    });
  }
  // Casing nero SOTTO al confine nazionale: nel gioco ogni confine è una
  // riga nera spessa con sopra una riga colorata più sottile — è quello che
  // stacca il confine dal riempimento delle due nazioni, che spesso hanno
  // tinte vicine. Layer separato perché MapLibre non ha un 'line-casing'.
  if (!state.map.getLayer(LYR_BORDER_CASING)) {
    state.map.addLayer({
      id: LYR_BORDER_CASING, type: 'line', source: SRC_BORDER_STYLED,
      filter: ['==', ['get', 'kind'], 'pair'],
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#05070d',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 2.0, 5, 3.6, 8, 5.6],
        'line-opacity': 0.9,
      },
    });
  }
  if (!state.map.getLayer(LYR_BORDER_RELATION)) {
    state.map.addLayer({
      id: LYR_BORDER_RELATION, type: 'line', source: SRC_BORDER_STYLED,
      filter: ['==', ['get', 'kind'], 'pair'],
      layout: { visibility: 'none', 'line-join': 'round', 'line-cap': 'round' },
      paint: {
        'line-color': '#ffffff',
        'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.9, 5, 1.8, 8, 3.0],
        'line-opacity': 1,
      },
    });
  }

  initLabelCanvas();
  preloadAllFlags();
  initNationTooltip(state.map);
  // Tooltip scherzoso sui pallini nave delle rotte (ornamentale, si
  // auto-disattiva su touch e durante pan/zoom — vedi shipTooltip.js).
  initShipTooltip(state.map);
state.map.on('click', (e) => {
  // Se siamo in battleHeatmap
  if (state.coloringMode === 'battleHeatmap') {
    // Controlla se il click è su un marker di battaglia
    const target = e.originalEvent?.target;
    const isMarker = target && target.closest && target.closest('.battle-marker');
    
    // Se NON è un marker, esci dalla heatmap
    if (!isMarker) {
      import('./battleHeatmap.js').then(m => m.exitBattleHeatmap());
    }
  }

  // WarEra+: click sull'oceano (nessuna nazione in quel punto) deseleziona
  // il blocco in focus, se presente — prima questo caso non era gestito
  // affatto: la deselezione avveniva solo cliccando un'altra nazione,
  // non "cliccando fuori" nel senso più comune del termine.
  if (state.coloringMode === 'blocs' && state.selectedBlocId) {
    const features = state.map.queryRenderedFeatures(e.point, { layers: [LYR_FILL] });
    if (!features.length) {
      state.selectedBlocId = null;
      clearBlocFlash();
      renderMap();
      import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(null));
    }
  } else if (state.coloringMode === 'sphereOfInfluence') {
    // Click sul mare: si RISALE al riepilogo invece di chiudere tutto — in
    // questa modalità il pannello è la vista, chiuderlo lascerebbe una mappa
    // colorata senza la legenda che la spiega. Per chiudere c'è la ✕.
    const features = state.map.queryRenderedFeatures(e.point, { layers: [LYR_FILL] });
    if (!features.length) {
      import('../panel/countryPanel.js').then(m => {
        if (m.getCurrentSphereId()) m.renderSphereOverviewPanel();
      });
    }
  } else if (state.coloringMode === 'migration') {
    // WarEra+: click sul mare in vista Migrazioni = via le frecce, il
    // riepilogo torna al mondo (come il mare in vista Sfera).
    const features = state.map.queryRenderedFeatures(e.point, { layers: [LYR_FILL] });
    if (!features.length) clearMigrationFocus();
  } else if (state.coloringMode === 'funding') {
    const features = state.map.queryRenderedFeatures(e.point, { layers: [LYR_FILL] });
    if (!features.length) clearFundingFocus();
  } else if (state.coloringMode === 'diplomacy' && state.selectedCountryId) {
    // Stesso principio del ramo blocs sopra, ma per la selezione nazione
    // "normale": _onRegionClick (bound solo a LYR_FILL) toggla la selezione
    // cliccando la STESSA nazione o ne seleziona un'altra cliccandone
    // un'altra, ma non gestiva affatto il click sul mare (nessuna feature
    // LYR_FILL in quel punto, quindi _onRegionClick non scattava proprio) —
    // "clicco fuori sul mare per uscire dalla selezione non funziona".
    const features = state.map.queryRenderedFeatures(e.point, { layers: [LYR_FILL] });
    if (!features.length) {
      state.selectedCountryId = null;
      hideTooltip();
      renderMap();
    }
  }
});
  state.map.on('click', LYR_FILL, _onRegionClick)
  state.map.on('mouseenter', LYR_FILL, () => { state.map.getCanvas().style.cursor = 'pointer'; });
  state.map.on('mouseleave', LYR_FILL, () => { state.map.getCanvas().style.cursor = ''; });

  await buildMultiBlocPatternExpression();
  renderMap();
}

// ==================== RENDER MAPPA ====================
export function renderMap() {
  if (!state.map || !state.mapDataGlobal) return;
  // WarEra+: nel passato si ridipinge l'istante mostrato, non oggi.
  if (state.timeMachineActive) { state.timeMachineRender?.(); return; }
  if (!state.alliancesList && state.coloringMode === 'blocs') return;
  if (!state.selectedCountryId) {
    hideTooltip();
  }
  updateDynamicLegend();
  updateStats();
  updateSelectedDisplay();

  // WarEra+: round 2 — nasconderlo del tutto (vedi commit precedente) lo
  // aveva reso troppo poco visibile; ripristinato SEMPRE visibile come
  // prima (con width alzata, vedi setupMapLayers) invece di dipendere solo
  // dal hover. La coastline (terra/oceano), a lungo nascosta, non esiste più.
  // WarEra+: stile bordi "come nel gioco". Attivo solo sulla mappa ATTUALE e
  // solo nelle modalità in cui il colore del riempimento è già "identità
  // della nazione" (diplomazia, alleanze, sfere): nelle viste a scala di
  // colore (popolazione, danni, regioni contese, storico bellico, guerra vs
  // eco, heatmap battaglie) un confine colorato per relazione litiga con la
  // scala e la rende illeggibile, quindi lì restano i bordi neutri di prima.
  // WarEra+: valgono in ENTRAMBE le sorgenti mappa. La vista Originale
  // aveva ancora i bordi bianchi uniformi di prima — stessa vista, due
  // stili diversi a seconda dell'interruttore Attuale/Originale, che non
  // ha senso. I confini di inizio partita sono già stati classificati
  // insieme agli altri (borderStyle.js), cambia solo il filtro dei layer.
  _ensureOriginalBorders();
  const gameBorders = ['diplomacy', 'blocs', 'sphereOfInfluence'].includes(state.coloringMode);

  _setLayerVisibility(LYR_BORDER, state.mapSource === 'actual' && !gameBorders);
  _setLayerVisibility('original-borders-line', state.mapSource === 'original' && !gameBorders);

  const multiIds = [...state.multiBlocMap.keys()];
  // WarEra+: in anteprima Alliance Builder le nazioni multi-alleanza non
  // esistono (il builder ne assegna una sola a testa), quindi il layer a
  // pattern resta spento: lasciarlo acceso ridipingerebbe quelle nazioni
  // coi colori delle alleanze VERE sopra l'anteprima.
  if (state.coloringMode === 'blocs' && multiIds.length > 0 && !state.selectedBlocId && !state.builderPreview) {
    if (state.mapSource === 'original') {
      _setLayerVisibility(LYR_MULTI_BLOC, false);
      const lyr = 'multi-bloc-pattern-original';
      state.map.setFilter(lyr, ['in', ['get', 'initialCountryId'], ['literal', multiIds]]);
      state.map.setPaintProperty(lyr, 'fill-pattern', getMultiBlocPatternExpressionOriginal());
      _setLayerVisibility(lyr, true);
    } else {
      _setLayerVisibility('multi-bloc-pattern-original', false);
      state.map.setFilter(LYR_MULTI_BLOC, ['in', ['get', 'countryId'], ['literal', multiIds]]);
      state.map.setPaintProperty(LYR_MULTI_BLOC, 'fill-pattern', getMultiBlocPatternExpression());
      _setLayerVisibility(LYR_MULTI_BLOC, true);
    }
  } else {
    _setLayerVisibility(LYR_MULTI_BLOC, false);
    _setLayerVisibility('multi-bloc-pattern-original', false);
  }

  let dualIds = [];
  if (state.coloringMode === 'diplomacy' && state.selectedCountryId) {
    dualIds = getDualAllyDefensiveIds(state.selectedCountryId);
  }
  if (state.coloringMode === 'diplomacy' && dualIds.length > 0) {
    _updateDualBorderMesh(dualIds);
    _setLayerVisibility(LYR_DIPLOMACY_DUAL, true);
    // WarEra+: il badge (Opzione B) usa state.centroids, che associa sia
    // l'id attuale sia quello originale allo stesso punto senza distinzione
    // di modalità — in 'actual' potrebbe quindi comparire sulla posizione
    // di un territorio ormai occupato da un'altra nazione. Il bordo
    // (Opzione A) invece ricalcola la mesh correttamente per entrambe le
    // modalità (vedi _updateDualBorderMesh) e resta visibile in entrambe.
    if (state.mapSource === 'original') {
      updateDualBadges(dualIds);
    } else {
      clearDualBadges();
    }
  } else {
    _setLayerVisibility(LYR_DIPLOMACY_DUAL, false);
    clearDualBadges();
  }

  let directWars = [], directAllies = [], enemyAllies = [];
  if (state.coloringMode === 'diplomacy' && state.selectedCountryId) {
    const target = state.nationMap.get(state.selectedCountryId);
    if (target) {
      directWars = [...(target.warsWith || [])];
      const dipl = state.diplomacyData.get(state.selectedCountryId);
      if (dipl?.swornEnemy) directWars.push(dipl.swornEnemy);
      directWars = [...new Set(directWars)];

      directAllies = getAllianceAllies(state.selectedCountryId);
      enemyAllies = getEnemyAllies(state.selectedCountryId);
    }
  }

  let fillExpr;
  if (state.coloringMode === 'population') {
    fillExpr = buildPopulationColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'weeklyDamage') {
    fillExpr = buildWeeklyDamageColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'sphereOfInfluence') {
    fillExpr = buildSphereColorExpression(state.mapSource === 'original');
    // WarEra+ (2026-11-26): il radar lo lanciava solo il pannello. Su mobile
    // (pannello dietro la linguetta) o con la vista ripristinata all'avvio
    // il pannello non si apre, e la mappa restava grigia per sempre. Le
    // chiamate ripetute tornano la stessa promessa: un solo calcolo.
    if (!isRadarReady() && state.nazioniGlobal?.length) {
      runRadar().then(() => {
        if (isRadarReady() && state.coloringMode === 'sphereOfInfluence') renderMap();
      });
    }
  } else if (state.coloringMode === 'blocs') {
    if (state.selectedBlocId) {
      fillExpr = buildBlocFocusColorExpression(state.selectedBlocId, state.mapSource === 'original' ? 'initialCountryId' : 'countryId');
    } else {
      fillExpr = state.mapSource === 'actual' ? buildBlocColorExpression() : buildOriginalBlocColorExpression();
    }
  } else if (state.coloringMode === 'contested') {
    // Per REGIONE, non per nazione: il conteggio non dipende da chi la
    // possiede oggi, quindi vale identico in vista Attuale e Originale.
    fillExpr = buildContestedColorExpression(state.contestedCounts || {});
  } else if (state.coloringMode === 'production') {
    // WarEra+: bonus produzione da risorse strategiche. Per nazione, dal
    // dato già in memoria — vedi productionHeatmap.js.
    fillExpr = buildProductionColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'warIntensity') {
    fillExpr = buildWarIntensityColorExpression(state.warIntensityData || {});
  } else if (state.coloringMode === 'playstyle') {
    // WarEra+: la stessa vista ha due letture, scambiate dal toggle nel
    // riepilogo del pannello (viewOverview.js) — la fotografia di adesso
    // oppure quanto si è mosso ogni paese negli ultimi 7 giorni.
    fillExpr = state.playstyleTrendMode
      ? buildPlaystyleTrendColorExpression(state.playstyleTrend, state.mapSource === 'original')
      : buildPlaystyleColorExpression(state.nationPlaystyle || {}, state.mapSource === 'original');
  } else if (state.coloringMode === 'politics') {
    // WarEra+: la fase si ricalcola qui dagli orari, a ogni ridisegno —
    // vedi politicsHeatmap.js.
    fillExpr = buildPoliticsColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'migration') {
    // WarEra+: saldo dei trasferimenti di cittadinanza per nazione — vedi
    // migrationFlows.js. Le frecce le accende syncMigrationOverlay qui sotto.
    fillExpr = buildMigrationColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'funding') {
    // WarEra+: saldo dei bonifici fra tesori — vedi fundingFlows.js.
    fillExpr = buildFundingColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'battleHeatmap') {
    fillExpr = buildBattleHeatmapColorExpression(state.mapSource === 'original');
  } else if (state.coloringMode === 'battleBonus') {
    // WarEra+: vista Bonus battaglia prima di scegliere una battaglia —
    // mondo spento, così risaltano i marcatori (bonusView.js).
    fillExpr = '#2a2d33';
  } else if (state.mapSource === 'actual') {
    const styleMap = {};
    // WarEra+ v0.27: `strokeColor` non c'è più nelle etichette — un undefined
    // dentro l'espressione di MapLibre invaliderebbe il colore della mappa.
    state.labelsData.forEach(l => { if (l.properties?.countryId && l.properties.strokeColor) styleMap[l.properties.countryId] = l.properties.strokeColor; });
    // WarEra+: i colori di gioco (scheme+accento, vedi gameColors.js) hanno la
    // precedenza sulla tinta dell'etichetta e coprono anche i paesi senza etichetta.
    state.nazioniGlobal.forEach(n => { const c = gameNationColor(n); if (c) styleMap[n._id] = c; });
    fillExpr = buildDiplomacyColorExpression(directWars, directAllies, enemyAllies, styleMap);
  } else {
    fillExpr = buildOriginalColorExpression(directWars, directAllies, enemyAllies);
  }

  // WarEra+ — in vista Alleanze le campiture NON vengono spente: i colori
  // delle alleanze restano pieni come quelli della vista Diplomazia (la
  // tavolozza la decide alliances.js, così mappa, legenda e pannello
  // mostrano lo stesso colore). Spegnerle qui le rendeva fangose.
  // WarEra+ (2026-11-26): durante una dissolvenza i colori NUOVI stanno sul
  // velo e LYR_FILL tiene quelli vecchi; l'ultimo passo rimetteva su LYR_FILL
  // i colori fotografati all'inizio. Un renderMap arrivato a metà (il radar
  // delle sfere che risponde in quei 600 ms) veniva così cancellato alla fine
  // e la vista Sfere restava grigia. Ora va sul velo e diventa il traguardo.
  if (_heatmapFadeRAF && state.map.getLayer(LYR_HEATMAP_FADE)) {
    state.map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-color', fillExpr);
    _heatmapFadeToExpr = fillExpr;
  } else if (state.map.getLayer(LYR_FILL)) {
    state.map.setPaintProperty(LYR_FILL, 'fill-color', fillExpr);
    state.map.setPaintProperty(LYR_FILL, 'fill-opacity', 0.9);
  }

  refreshLabelLayout();       // WarEra+: i nomi seguono la vista
  reapplyLegendHighlight();   // WarEra+: la fascia di legenda tenuta accesa

  // WarEra+: i confini "stile gioco" si agganciano al riempimento appena
  // deciso — quindi va chiamata QUI, dopo fillExpr, non prima.
  _applyGameBorderStyle(gameBorders, fillExpr);

  // WarEra+: stesso patto per le frecce della vista Migrazioni.
  syncMigrationOverlay();
  syncFundingOverlay();
  // WarEra+: e per quelle del danno sulla battaglia aperta (battleFlows.js).
  syncBattleFlowOverlay();
  // WarEra+: compare/scompare la barra del replay della battaglia aperta.
  syncBattleReplay();
  // WarEra+: e i fili delle sfere d'influenza (sphereLinks.js).
  syncSphereLinks();
  // WarEra+: e il battito del danno in vista Danni (damagePulse.js).
  syncDamagePulse();
  syncMapPulses();

  // WarEra+ perf: qui c'era una ricostruzione di centinaia di Feature
  // (_buildLabelsWithPopulation) ri-pubblicate su SRC_LABELS nelle modalità
  // popolazione/danni settimanali. Rimossa insieme alla sorgente stessa:
  // SRC_LABELS non aveva NESSUN layer che la leggesse (le etichette sono
  // passate da tempo al canvas 2D di labels.js) — era lavoro sprecato che
  // per giunta risvegliava il render loop ad ogni renderMap.
  if (state.labelCanvas) state.map.triggerRepaint();

  // WarEra+: è questo il renderMap che porta i dati della vista rimandata
  // (vedi _holdFadeUntilData) — ora la dissolvenza può partire, dai colori
  // della vista precedente a quelli appena dipinti.
  if (_fadePendingMode && state.coloringMode === _fadePendingMode && _viewDataReady(_fadePendingMode)) {
    _fadePendingMode = null;
    clearTimeout(_fadePendingTimer);
    startHeatmapFadeIn(600);
  }
}

// ==================== PRIVATE ====================
function _addOrUpdateSource(id, config) {
  if (!state.map.getSource(id)) state.map.addSource(id, config);
  else state.map.getSource(id).setData(config.data);
}

function _setLayerVisibility(id, visible) {
  if (state.map.getLayer(id)) state.map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
}

// WarEra+ — accende i due layer "stile gioco" (confini interni nella tinta
// della nazione, confini nazionali per relazione) e spegne il tratto nero
// uniforme delle regioni, o viceversa. Le due expression si ricostruiscono
// ad ogni render perché dipendono da tema, colori nazione e diplomazia, che
// cambiano; sono due 'match' da qualche centinaio di casi, costo trascurabile.
function _applyGameBorderStyle(on, fillExpr) {
  if (!state.map.getLayer(LYR_REGION_INNER) || !state.map.getLayer(LYR_BORDER_RELATION)) return;
  _setLayerVisibility(LYR_REGION_INNER, on);
  _setLayerVisibility(LYR_BORDER_CASING, on);
  _setLayerVisibility(LYR_BORDER_RELATION, on);
  _setLayerVisibility(LYR_OUTLINE, !on);
  if (!on) { _applyHeatBorderStyle(); return; }

  // Stessa sorgente, due gruppi di feature: confini di oggi o di inizio
  // partita (vedi buildBorderFeatures). Si cambia solo il filtro.
  const original = state.mapSource === 'original';
  const innerKind = original ? 'inner-orig' : 'inner';
  const pairKind = original ? 'pair-orig' : 'pair';
  state.map.setFilter(LYR_REGION_INNER, ['==', ['get', 'kind'], innerKind]);
  state.map.setFilter(LYR_BORDER_CASING, ['==', ['get', 'kind'], pairKind]);
  state.map.setFilter(LYR_BORDER_RELATION, ['==', ['get', 'kind'], pairKind]);

  // Confini interni: sempre la tinta del riempimento sotto, schiarita — così
  // in vista Alleanze seguono il colore dell'alleanza, non più quello della
  // diplomazia.
  state.map.setPaintProperty(LYR_REGION_INNER, 'line-color', buildInnerBorderColorExpression(fillExpr));

  // Confini nazionali: a piena intensità solo in diplomazia, dove il colore
  // della relazione È l'informazione della vista. In Alleanze e Sfere il
  // riempimento dice già altro, quindi la relazione resta leggibile ma
  // spenta, per non litigare con le campiture.
  const muted = state.coloringMode !== 'diplomacy';
  state.map.setPaintProperty(LYR_BORDER_RELATION, 'line-color', buildRelationBorderColorExpression({ muted, original }));
  state.map.setPaintProperty(LYR_BORDER_CASING, 'line-opacity', muted ? 0.6 : 0.9);
}

// WarEra+ — bordi delle viste a scala di colore (popolazione, danni,
// regioni contese, storico bellico, guerra vs eco, heatmap battaglie).
// Erano bianchi: su una heatmap il bianco è il valore più luminoso della
// scena, quindi la griglia dei confini catturava l'occhio prima delle
// campiture, e sui gialli/aranci chiari si confondeva col riempimento.
// Ora sono quasi neri: separano le nazioni senza competere con la scala,
// che resta l'unica cosa colorata della mappa. I confini di regione
// (LYR_OUTLINE) restano dello stesso nero ma più sottili e smorzati, così
// la gerarchia nazione/regione si legge lo stesso.
function _applyHeatBorderStyle() {
  const map = state.map;
  if (!map?.getLayer(LYR_BORDER)) return;
  const dark = state.theme !== 'light';
  const line = dark ? '#080b11' : '#1d1710';
  map.setPaintProperty(LYR_BORDER, 'line-color', line);
  map.setPaintProperty(LYR_BORDER, 'line-width', ['interpolate', ['linear'], ['zoom'], 2, 1.2, 5, 2.0, 8, 3.0]);
  map.setPaintProperty(LYR_BORDER, 'line-opacity', 0.9);
  if (map.getLayer(LYR_OUTLINE)) {
    map.setPaintProperty(LYR_OUTLINE, 'line-color', line);
    map.setPaintProperty(LYR_OUTLINE, 'line-opacity', 0.45);
  }
}

// WarEra+: mesh dinamica dei confini ESTERNI per le nazioni "dual" (alleato +
// patto difensivo). (topojson.mesh unisce solo i segmenti condivisi tra countryId diversi,
// escludendo di per sé le divisioni interne tra regioni della stessa
// nazione), ma filtrata a includere solo i confini che toccano almeno una
// nazione in dualIds — così il bordo appare solo intorno alla sagoma
// esterna di quelle nazioni, non ovunque nel mondo.
// Cache sulla firma degli id: ricalcola solo se la selezione è cambiata,
// non ad ogni renderMap() (che viene chiamato anche per motivi non
// correlati: cambio tema, resize, switch di modalità colore, ecc.).
let _lastDualIdsSignature = null;
function _updateDualBorderMesh(dualIds) {
  if (!state.mapDataGlobal?.map) return;
  const propKey = state.mapSource === 'original' ? 'initialCountryId' : 'countryId';
  const dualSet = new Set(dualIds);
  const signature = `${propKey}|${[...dualSet].sort().join(',')}`;
  if (signature === _lastDualIdsSignature) return;
  _lastDualIdsSignature = signature;

  const topoData = state.mapDataGlobal.map;
  const idOf = (g) => (propKey === 'initialCountryId' ? (g.properties?.initialCountryId ?? g.properties?.countryId) : g.properties?.countryId);
  const mesh = topojson.mesh(
    topoData, topoData.objects.regions,
    (a, b) => a !== b && idOf(a) !== idOf(b) && (dualSet.has(idOf(a)) || dualSet.has(idOf(b)))
  );

  const source = state.map.getSource(LAYER_IDS.SRC_DIPLOMACY_DUAL_BORDER);
  if (source) source.setData({ type: 'Feature', properties: {}, geometry: mesh });
}

function _onRegionClick(e) {
  if (!e.features?.length) return;
  // WarEra+: mentre la time machine è aperta, il click su una regione mostra
  // il proprietario storico (gestito da src/app/timeMachine.js, che aggancia
  // il proprio listener) invece di selezionare la nazione live — additivo,
  // non tocca il comportamento normale (state.timeMachineActive è false di
  // default, vedi state.js).
  if (state.timeMachineActive) return;
  const cId = state.mapSource === 'original'
    ? e.features[0].properties.initialCountryId
    : e.features[0].properties.countryId;

  // WarEra+: in vista Migrazioni il click accende le frecce della nazione
  // (dove vanno i suoi giocatori, da dove arrivano gli altri) e il
  // riepilogo passa a lei — la selezione diplomatica non c'entra.
  if (state.coloringMode === 'migration') {
    onMigrationCountryClick(cId);
    return;
  }
  // WarEra+: stesso patto in vista Finanziamenti (fundingFlows.js).
  if (state.coloringMode === 'funding') {
    onFundingCountryClick(cId);
    return;
  }

  // WarEra+: in modalità 'blocs' il click seleziona il BLOCCO (alleanza)
  // a cui appartiene la nazione cliccata, non la singola nazione — la
  // mappa evidenzia poi la situazione diplomatica aggregata di tutto il
  // blocco (vedi buildBlocFocusColorExpression in diplomacy.js).
  if (state.coloringMode === 'blocs') {
    // WarEra+: in anteprima Alliance Builder il focus su un'alleanza e'
    // spento. Il focus si calcola sulla diplomazia VERA di un'alleanza
    // vera (buildBlocFocusColorExpression): su un blocco inventato non
    // esiste, e su uno vero mostrerebbe membri diversi da quelli dipinti.
    // Il clic quindi non fa nulla, invece di dare una risposta sbagliata.
    if (state.builderPreview) return;
    const allianceIds = state.nationAlliancesMap.get(cId);
    const blocId = allianceIds && allianceIds.size > 0 ? [...allianceIds][0] : null;
    if (blocId) {
      state.selectedBlocId = state.selectedBlocId === blocId ? null : blocId;
    } else {
      state.selectedBlocId = null; // nazione senza alleanza: nessun focus possibile
    }
    // Sicurezza: qualunque click che cambia la selezione blocco interrompe
    // ed elimina un'eventuale pulsazione "flash" ancora in corso su un
    // blocco diverso — evita che resti visibile un overlay giallo non più
    // pertinente (causa del bug "resta giallo" segnalato).
    clearBlocFlash();
    renderMap();
    // WarEra+: mostra/nasconde il pannello blocco nella colonna a destra
    // (import dinamico verso src/panel/, coerente con altri collegamenti
    // cross-modulo già presenti nel progetto, es. nationTooltip.js).
    //
    // Su MOBILE il pannello è a schermo intero e coprirebbe la mappa appena
    // colorata per alleanze: lì si apre invece il tooltip del blocco
    // (nationTooltip.js: showBlocTooltip), che ha gli stessi numeri e un
    // "Full Details" per aprire il pannello quando lo si vuole davvero.
    // Stessa scelta già fatta per il pannello nazione.
    const isMobile = window.innerWidth <= 768;
    if (isMobile) {
      import('./nationTooltip.js').then(m => {
        if (state.selectedBlocId) m.showBlocTooltip(state.selectedBlocId);
        else m.hide();
      });
      import('../panel/countryPanel.js').then(m => { if (!state.selectedBlocId) m.selectBlocInPanel(null); });
    } else {
      import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(state.selectedBlocId));
    }
    if (state.selectedBlocId) {
      const alliance = state.allianceMap.get(state.selectedBlocId);
      if (alliance) trackEvent('bloc-click', { bloc: alliance.name, via: 'map' });
    }
    return;
  }

  // WarEra+: in modalità 'sphere' il click apre la SFERA a cui appartiene la
  // nazione cliccata (la potenza se si clicca lei, la sua potenza di
  // riferimento se si clicca un proxy) nello stesso pannello a destra usato
  // da nazione e blocco. Stesso schema del ramo 'blocs' qui sopra: la
  // selezione nazione della mappa non viene toccata, cambia solo il pannello.
  if (state.coloringMode === 'sphereOfInfluence') {
    import('../panel/countryPanel.js').then(m => {
      const sphereId = m.getSphereOf(cId);
      // Riclicco della stessa sfera, o nazione fuori da ogni sfera: si
      // risale al riepilogo, che è il livello sopra.
      if (!sphereId || m.getCurrentSphereId() === sphereId) {
        m.renderSphereOverviewPanel();
        return;
      }
      m.selectSphereInPanel(sphereId);
      const primary = state.nationMap.get(sphereId);
      if (primary) trackEvent('sphere-click', { sphere: primary.name, via: 'map' });
    });
    return;
  }

  state.selectedCountryId = state.selectedCountryId === cId ? null : cId;
  if (!state.selectedCountryId) {
    hideTooltip();
  }
  renderMap();
  if (state.selectedCountryId) {
    const nation = state.nationMap.get(state.selectedCountryId);
    if (nation) trackEvent('nation-click', { nation: nation.name });
  }
}

// ==================== CENTROIDI (per battle markers) ====================
function computeCentroids() {
  state.centroids.clear();
  if (!state.baseGeoJSON) return;
  const flattenCoords = (geometry) => {
    const result = [];
    function extract(c) {
      if (!c) return;
      if (typeof c[0] === 'number') result.push(c);
      else c.forEach(extract);
    }
    extract(geometry.coordinates);
    return result;
  };

  state.baseGeoJSON.features.forEach(f => {
    const initId = f.properties?.initialCountryId;
    const curId = f.properties?.countryId;
    if (!initId && !curId) return;
    const coords = flattenCoords(f.geometry);
    if (!coords.length) return;
    let sumLng = 0, sumLat = 0;
    coords.forEach(coord => { sumLng += coord[0]; sumLat += coord[1]; });
    const c = [sumLng / coords.length, sumLat / coords.length];
    if (curId && !state.centroids.has(curId)) state.centroids.set(curId, c);
    if (initId && !state.centroids.has(initId)) state.centroids.set(initId, c);
  });
}

// ==================== RICERCA E RESET ====================
export function cercaNazione() {
  const input = document.getElementById('cercaInput');
  const val = input.value.toLowerCase().trim();
  if (!val) return;
  const found = state.nazioniGlobal.find(n => n.name.toLowerCase() === val) || state.nazioniGlobal.find(n => n.name.toLowerCase().includes(val));
  // Punto unico di chiamata (Enter sul campo + bottone "Cerca", entrambi in
  // diplomacy/main.js): tracciato qui, non nei due listener, per non
  // doverlo duplicare. Anche le ricerche senza risultato sono utili (dicono
  // cosa gli utenti cercano e non trovano — es. nazioni scritte diverso).
  trackEvent('search-nation', { query: val, found: !!found });
  if (found) {
    if (state.timeMachineActive) state.timeMachineSelect?.(found._id);
    else state.selectedCountryId = found._id;
    input.value = found.name;
    renderMap();
    const label = state.labelsData.find(l => l.properties?.countryId === found._id);
    if (label) state.map.flyTo({ center: label.coordinates, zoom: Math.max(state.map.getZoom(), 3) });
    if (window.innerWidth <= 768) document.getElementById('dynamic-legend').classList.add('hidden');
  }
}

// WarEra+: evidenzia il contorno della SINGOLA regione dove si svolge una
// battaglia (non l'intera nazione). Approccio scelto deliberatamente:
// invece di filtrare le feature della mappa per un presunto nome di
// proprietà "id regione" (che non è stato possibile verificare contro i
// dati live in questo ambiente), si proietta la posizione nota della
// regione (da region.getById, già usata altrove per i marker battaglia)
// in coordinate schermo e si interroga la mappa per la feature
// EFFETTIVAMENTE renderizzata in quel punto — poi si usa la SUA
// geometria per disegnare il contorno. Robusto indipendentemente dai
// nomi delle proprietà nei dati vettoriali.
// Bbox [minLng, minLat, maxLng, maxLat] di una geometria Polygon/MultiPolygon
// GeoJSON — usata solo per stimare un centroide approssimativo (nessuna
// libreria di geometria in più solo per questo).
function _lngLatBboxOf(geometry) {
  if (!geometry) return null;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (coords, depth) => {
    if (depth === 0) {
      const [x, y] = coords;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
    } else {
      for (const c of coords) visit(c, depth - 1);
    }
  };
  const depth = geometry.type === 'MultiPolygon' ? 3 : geometry.type === 'Polygon' ? 2 : null;
  if (depth == null) return null;
  visit(geometry.coordinates, depth);
  return minX === Infinity ? null : [minX, minY, maxX, maxY];
}

/* WarEra+ 2026-12-24 — la regione contesa divisa fra i due lati.
   Con una battaglia aperta la regione si riempie da sinistra di azzurro (chi
   difende) e da destra d'arancio (chi attacca), secondo la quota di danno del
   round: è lo stesso muro del pannello, sul posto. MapLibre non sa sfumare un
   riempimento a metà, quindi il poligono si taglia con una retta verticale
   (Sutherland-Hodgman, un semipiano solo). share null = tutta gialla, come
   nella vista Bonus battaglia. */
let _battleGeom = null;

function _clipRing(ring, x, keepLeft) {
  const inside = p => (keepLeft ? p[0] <= x : p[0] >= x);
  const out = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(b)) out.push([x, a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])]);
  }
  if (out.length < 3) return null;
  out.push(out[0]);
  return out;
}

function _clipPolygons(geometry, x, keepLeft) {
  const polys = geometry.type === 'MultiPolygon' ? geometry.coordinates : [geometry.coordinates];
  const coordinates = polys.map(p => p.map(r => _clipRing(r, x, keepLeft)).filter(Boolean)).filter(p => p.length);
  return { type: 'MultiPolygon', coordinates };
}

export function setBattleRegionShare(share) {
  const source = state.map?.getSource(SRC_BATTLE_REGION);
  if (!source || !_battleGeom) return;
  const f = (part, geometry) => ({ type: 'Feature', properties: { part }, geometry });
  const features = [f('line', _battleGeom)];
  const b = share == null ? null : _lngLatBboxOf(_battleGeom);
  if (b) {
    const x = b[0] + (b[2] - b[0]) * Math.min(0.96, Math.max(0.04, share));
    features.push(f('def', _clipPolygons(_battleGeom, x, true)), f('atk', _clipPolygons(_battleGeom, x, false)));
  } else features.push(f('all', _battleGeom));
  source.setData({ type: 'FeatureCollection', features });
}

export function highlightBattleRegion(position, regionId = null, share = null) {
  if (!state.map || !position) return;
  // WarEra+: con l'id la geometria è quella intera della mappa, non il pezzo
  // che capita di essere disegnato sotto il punto (vedi sotto).
  const known = regionId && state.baseGeoJSON?.features.find(g => g.properties.regionId === regionId);
  if (known) { _battleGeom = known.geometry; setBattleRegionShare(share); return; }
  let lngLat;
  if (Array.isArray(position)) lngLat = position;
  else if (position.lng != null && position.lat != null) lngLat = [position.lng, position.lat];
  else if (position.lon != null && position.lat != null) lngLat = [position.lon, position.lat];
  else if (position.x != null && position.y != null) lngLat = [position.x, position.y];
  else return;

  try {
    const screenPoint = state.map.project(lngLat);
    const source = state.map.getSource(SRC_BATTLE_REGION);
    if (!source) return;

    // WarEra+ fix ("non sempre la regione si evidenzia di giallo"): un
    // query a un solo pixel esatto falliva spesso (0 feature, verificato dal
    // vivo — la `position` della regione può cadere anche a decine di px dal
    // poligono effettivamente renderizzato, es. un punto pensato per
    // un'etichetta più che per una query pixel-perfect). Si allarga
    // progressivamente il riquadro di ricerca attorno al punto finché non si
    // trova qualcosa, invece di un singolo raggio fisso che a volte bastava
    // e a volte no.
    let features = [];
    for (const PAD of [6, 20, 60, 150]) {
      features = state.map.queryRenderedFeatures(
        [[screenPoint.x - PAD, screenPoint.y - PAD], [screenPoint.x + PAD, screenPoint.y + PAD]],
        { layers: [LYR_FILL] }
      );
      if (features.length) break;
    }
    if (!features.length) {
      source.setData({ type: 'FeatureCollection', features: [] });
      return;
    }
    if (features.length > 1) {
      // Feature il cui centroide (bbox in lng/lat, poi riproiettato in
      // pixel) è più vicino allo screenPoint originale — di solito ce n'è
      // una sola nel riquadro, ma a basso zoom con regioni vicine minuscole
      // sceglie quella giusta invece di una qualunque tra quelle trovate.
      let best = features[0], bestDist = Infinity;
      for (const f of features) {
        const b = _lngLatBboxOf(f.geometry);
        if (!b) continue;
        const centerLngLat = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
        const p = state.map.project(centerLngLat);
        const d = (p.x - screenPoint.x) ** 2 + (p.y - screenPoint.y) ** 2;
        if (d < bestDist) { bestDist = d; best = f; }
      }
      features = [best];
    }
    _battleGeom = features[0].geometry;
    setBattleRegionShare(share);
  } catch (err) {
    console.warn('WarEra+ highlightBattleRegion: errore nel localizzare la regione', err);
  }
}

export function clearBattleRegionHighlight() {
  _battleGeom = null;
  const source = state.map?.getSource(SRC_BATTLE_REGION);
  if (source) source.setData({ type: 'FeatureCollection', features: [] });
}

// WarEra+: pulsazione fluida sul territorio di un blocco, usata dal
// click su una voce della legenda (vedi ui.js). Riscritta rispetto alla
// prima versione (setInterval con visibility a scatti: netta, e con un
// bug di parità nel conteggio dei toggle che poteva lasciare il layer
// bloccato VISIBILE alla fine — causa del giallo che restava acceso
// anche uscendo dalla selezione). Ora anima l'opacità con requestAnimationFrame
// su un'onda sinusoidale smorzata (pulsa e si affievolisce), e alla fine
// nasconde SEMPRE il layer esplicitamente, senza dipendere da un
// conteggio di toggle che potrebbe terminare nello stato sbagliato.
let _blocFlashRAF = null;
export function flashBlocOnMap(allianceId) {
  if (!state.map) return;
  const memberIds = getBlocMemberIds(allianceId);
  if (!memberIds.length) return;
  const propKey = state.mapSource === 'original' ? 'initialCountryId' : 'countryId';
  state.map.setFilter(LYR_BLOC_FLASH, ['in', ['get', propKey], ['literal', memberIds]]);
  state.map.setLayoutProperty(LYR_BLOC_FLASH, 'visibility', 'visible');

  if (_blocFlashRAF) cancelAnimationFrame(_blocFlashRAF);
  const durationMs = 1400;
  const pulses = 2.5; // numero di pulsazioni complete nella durata totale
  const startTime = performance.now();

  function step(now) {
    const elapsed = now - startTime;
    if (elapsed >= durationMs) {
      // Stato finale sempre garantito: nascosto, indipendentemente da
      // quante pulsazioni sono state completate.
      state.map.setLayoutProperty(LYR_BLOC_FLASH, 'visibility', 'none');
      _blocFlashRAF = null;
      return;
    }
    const t = elapsed / durationMs;
    const wave = (Math.sin(t * pulses * Math.PI * 2) + 1) / 2; // 0..1, oscilla
    const fade = 1 - t; // si affievolisce progressivamente verso la fine
    state.map.setPaintProperty(LYR_BLOC_FLASH, 'fill-opacity', 0.12 + wave * 0.5 * fade);
    _blocFlashRAF = requestAnimationFrame(step);
  }
  _blocFlashRAF = requestAnimationFrame(step);
}

/* ══════════════════════════════════════════════════════════════
   Dissolvenza in ingresso della heatmap battaglia
   ------------------------------------------------------------------
   BUG FIX (segnalato dall'utente due volte: prima "effetto flashbang"
   all'apertura, poi "ora è solo ritardato ma è comunque bello veloce").

   Il primo tentativo usava 'fill-color-transition' di MapLibre. NON
   funziona qui, e il motivo è strutturale, non un valore da tarare: la
   heatmap colora i paesi con un'espressione `match` sulle proprietà
   della feature, quindi la proprietà è DATA-DRIVEN — e MapLibre, per le
   proprietà data-driven, salta l'interpolazione e applica il valore
   finale di colpo (properties.ts: `else if (this.value.isDataDriven())
   { this.prior = null; return finalValue; }`). Alzare la durata non
   avrebbe cambiato nulla: la transizione non è mai partita.

   Soluzione: la dissolvenza la facciamo noi, con un layer velo
   (LYR_HEATMAP_FADE) che mostra i colori PRECEDENTI della mappa e si
   dissolve verso la trasparenza, scoprendo gradualmente la heatmap già
   dipinta sotto su LYR_FILL. Nessun colore viene interpolato: si
   incrociano due immagini, che è ciò che l'occhio legge come fade.

   SECONDO GIRO (l'utente segnalava ancora "va prima di botto e poi si
   illumina lentamente"): la prima versione metteva sul velo i colori
   VECCHI e lo dissolveva, scoprendo la heatmap già dipinta sotto. Il
   difetto è che il velo cambiava colore proprio nell'istante del click:
   MapLibre deve ricostruire i buffer di quel layer e ci mette qualche
   frame, mentre LYR_FILL (buffer già pronti) mostrava la heatmap
   IMMEDIATAMENTE — quindi si vedeva prima il lampo e solo dopo compariva
   il velo che iniziava a sfumare. Esattamente il sintomo descritto.

   Ora è invertito, e la differenza è sostanziale: a t=0 NON cambia nulla
   di ciò che si vede. Sotto restano i colori vecchi (LYR_FILL viene
   riportato indietro subito dopo renderMap, nello stesso frame), e la
   heatmap sta sul velo che parte da opacità 0 e cresce. Se i buffer del
   velo ci mettono qualche frame a essere pronti, quei frame il velo è
   invisibile: nessun lampo possibile, al massimo la dissolvenza comincia
   un istante dopo. A fine corsa LYR_FILL torna alla heatmap e il velo si
   spegne — stessi colori su entrambi in quel momento, nessuno scatto.

   Uso in due tempi (vedi battleHeatmap.js:setBattleHeatmap): PRIMA
   captureHeatmapFadeFrom() — che NON tocca la mappa, si limita a
   ricordare l'espressione colore attuale finché è ancora quella vecchia —
   poi renderMap(), infine startHeatmapFadeIn().
   ══════════════════════════════════════════════════════════════ */
let _heatmapFadeRAF = null;
let _heatmapFadeFromExpr = null;
let _heatmapFadeToExpr = null;   // traguardo della dissolvenza, aggiornato da renderMap

/* WarEra+ — dissolvenza RIMANDATA per le viste che caricano i dati dopo.
   Regioni contese, storico bellico e guerra vs eco fanno il fetch DOPO il
   cambio vista: al click la mappa veniva dipinta con la scala vuota, quindi
   la dissolvenza mostrava un passaggio verso il grigio ("si spengono invece
   di accendersi") e i dati veri comparivano poi di scatto.
   Qui la dissolvenza aspetta: finché i dati non ci sono la mappa continua a
   mostrare i colori della vista PRECEDENTE, e il fade parte al primo
   renderMap che ha i dati in mano. */
let _fadePendingMode = null;
let _fadePendingTimer = null;

function _viewDataReady(mode) {
  if (mode === 'contested')    return !!state.contestedCounts;
  if (mode === 'warIntensity') return !!(state.warIntensityData || state.warIntensityError);
  if (mode === 'playstyle')    return !!state.nationPlaystyle;
  if (mode === 'politics')     return !!(state.openElections || state.openElectionsError);
  if (mode === 'migration')    return !!(state.migration?.data || state.migration?.error);
  if (mode === 'funding')      return !!(state.funding?.data || state.funding?.error);
  // WarEra+ (2026-11-26): senza il CSV le sfere arrivano solo dal radar;
  // se non ha finito, la vista aspetta invece di dissolversi verso il grigio.
  // Un radar fallito è comunque "pronto" (mappa vuota), vedi runRadar.
  if (mode === 'sphereOfInfluence') return isRadarReady();
  return true;
}

function _holdFadeUntilData(mode) {
  const map = state.map;
  if (!map?.getLayer(LYR_HEATMAP_FADE) || !_heatmapFadeFromExpr) return;
  // Rimette sotto i colori di prima nello stesso task del renderMap che ha
  // appena dipinto la scala vuota: l'occhio non vede il passaggio.
  map.setPaintProperty(LYR_FILL, 'fill-color', _heatmapFadeFromExpr);
  map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-opacity', 0);
  _fadePendingMode = mode;
  clearTimeout(_fadePendingTimer);
  // Rete di sicurezza: se il fetch fallisce senza lasciare traccia in state
  // (i due catch che si limitano a un console.warn), dopo 8s si mostra
  // comunque la vista com'è invece di restare appesi su quella vecchia.
  _fadePendingTimer = setTimeout(() => {
    if (_fadePendingMode !== mode || state.coloringMode !== mode) return;
    _fadePendingMode = null;
    renderMap();
    startHeatmapFadeIn(600);
  }, 8000);
}

export function captureHeatmapFadeFrom() {
  if (!state.map?.getLayer(LYR_HEATMAP_FADE) || !state.map.getLayer(LYR_FILL)) return false;
  if (_heatmapFadeRAF) { cancelAnimationFrame(_heatmapFadeRAF); _heatmapFadeRAF = null; }
  _heatmapFadeFromExpr = state.map.getPaintProperty(LYR_FILL, 'fill-color');
  return true;
}

export function startHeatmapFadeIn(durationMs = 750) {
  const map = state.map;
  if (!map?.getLayer(LYR_HEATMAP_FADE) || !_heatmapFadeFromExpr) return;
  if (_heatmapFadeRAF) cancelAnimationFrame(_heatmapFadeRAF);

  // renderMap() ha appena messo la heatmap su LYR_FILL: la spostiamo sul
  // velo (ancora invisibile) e rimettiamo sotto i colori di prima. Tutto
  // nello stesso task, quindi nello stesso frame: l'occhio non vede
  // nessun passaggio intermedio.
  const toExpr = map.getPaintProperty(LYR_FILL, 'fill-color');
  _heatmapFadeToExpr = toExpr;
  map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-color', toExpr);
  map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-opacity', 0);
  map.setPaintProperty(LYR_FILL, 'fill-color', _heatmapFadeFromExpr);

  const startTime = performance.now();
  function step(now) {
    // Il fotogramma può portare un'ora PRECEDENTE a startTime (pagina rimasta
    // indietro): un t negativo dava un'opacità fuori scala, rifiutata dalla mappa.
    const t = Math.max(0, Math.min((now - startTime) / durationMs, 1));
    // ease-in-out: parte piano (si nota che "sta iniziando"), accelera in
    // mezzo, si posa dolcemente — una rampa lineare sembra più brusca a
    // parità di durata.
    const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-opacity', 0.9 * eased);
    if (t >= 1) {
      // Fine: la heatmap torna sul layer di base (dove la vogliono i
      // successivi renderMap/aggiornamenti live) e il velo si spegne. In
      // questo istante i due mostrano gli stessi identici colori, quindi
      // lo scambio è invisibile.
      map.setPaintProperty(LYR_FILL, 'fill-color', _heatmapFadeToExpr || toExpr);
      map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-opacity', 0);
      _heatmapFadeRAF = null;
      return;
    }
    _heatmapFadeRAF = requestAnimationFrame(step);
  }
  _heatmapFadeRAF = requestAnimationFrame(step);
}

// Interrompe la dissolvenza e spegne il velo — chiamata all'uscita dalla
// heatmap, così un'uscita rapida non lascia il velo appeso sopra alla
// mappa tornata in modalità normale. Spento con l'opacità, MAI con
// `visibility`: vedi il commento sul layer in setupMapLayers.
// Non serve rimettere a posto il colore di LYR_FILL (durante la
// dissolvenza tiene ancora quelli vecchi): chi chiama fa comunque un
// renderMap() subito dopo, che lo ridipinge secondo la modalità corrente.
export function clearHeatmapFade() {
  if (_heatmapFadeRAF) { cancelAnimationFrame(_heatmapFadeRAF); _heatmapFadeRAF = null; }
  _heatmapFadeFromExpr = null;
  _heatmapFadeToExpr = null;
  if (state.map?.getLayer(LYR_HEATMAP_FADE)) {
    state.map.setPaintProperty(LYR_HEATMAP_FADE, 'fill-opacity', 0);
  }
}

// WarEra+: nasconde immediatamente il layer di flash, usata come
// sicurezza extra ogni volta che la selezione del blocco cambia per
// qualunque via (click su nazione, cambio modalità colore, reset) —
// indipendentemente dall'animazione qui sopra, che potrebbe essere
// ancora in corso.
export function clearBlocFlash() {
  if (_blocFlashRAF) {
    cancelAnimationFrame(_blocFlashRAF);
    _blocFlashRAF = null;
  }
  if (state.map && state.map.getLayer(LYR_BLOC_FLASH)) {
    state.map.setLayoutProperty(LYR_BLOC_FLASH, 'visibility', 'none');
  }
}

export function resetDiplomazia() {
  state.timeMachineExit?.();
  state.selectedCountryId = null;
  state.selectedBlocId = null;
  state.blocFocusColorMap.clear();
  clearBlocFlash();
  import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(null));
  state.customNaps = [];
  document.getElementById('cercaInput').value = '';
  document.getElementById('napInput').value = '';
  document.getElementById('checkExcludeExternalNaps').checked = false;
  // setMapSource e setColoringMode chiamano gia' renderMap(): prima veniva
  // eseguita 3 volte di fila ad ogni reset.
  state.mapSource = 'actual';
  _syncMapSourceUI(false);
  setColoringMode('diplomacy');
  import('./naps.js').then(({ updateNapListUI }) => updateNapListUI());
}

function _syncMapSourceUI(isOriginal) {
  const lA = document.getElementById('label-actual');
  const lO = document.getElementById('label-original');
  if (lA && lO) {
    lA.classList.toggle('active', !isOriginal);
    lO.classList.toggle('active', isOriginal);
  }
  const tb = document.getElementById('toggle-borders');
  if (tb) tb.checked = isOriginal;
}

export function setMapSource(isOriginal) {
  state.timeMachineExit?.(); // WarEra+: scegliere una mappa esce dal passato
  state.mapSource = isOriginal ? 'original' : 'actual';
  _syncMapSourceUI(isOriginal);
  renderMap();
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ perf (mobile) — decorazioni caricate per tema, non tutte
   ------------------------------------------------------------------
   Prima qui si chiamavano SEMPRE initDarkFleetTheme() e
   initAntiqueTheme(): ognuna carica le proprie illustrazioni
   (public/icons/ocean/), quindi ogni utente si portava dietro
   anche i disegni del tema che non stava guardando. Verificato dal
   vivo a tema scuro: 11 immagini in mappa, 17,3 megapixel, ~66 MB di
   soli pixel, di cui 5 immagini mai mostrate.

   Ora si inizializza solo il tema attivo; l'altro viene inizializzato
   la prima volta che ci si passa (chiamata idempotente, ogni init ha
   la sua guardia `_initialized`). Le apply*() restano invocate
   entrambe ad ogni cambio tema: quella del tema non inizializzato è
   già un no-op per costruzione, quella inizializzata nasconde o
   mostra i suoi layer come prima.

   Effetto collaterale accettato: al PRIMO passaggio all'altro tema le
   sue illustrazioni compaiono con qualche istante di ritardo (il
   tempo di scaricarle). Dalla seconda volta in poi sono in cache.
   ══════════════════════════════════════════════════════════════ */
function _initDecorationsForActiveTheme() {
  // applyTheme() può arrivare prima di setupMapLayers (tema chiaro salvato, o
  // cambiato durante il caricamento). Senza le terre il primo addLayer falliva
  // con `_initialized` già acceso: rotte e disegni del tema chiaro non
  // comparivano più per tutta la sessione. Ci ripensa setupMapLayers.
  if (!state.map.getLayer(LYR_FILL)) return;
  if ((state.theme ?? 'dark') === 'light') {
    // Rotte "color seppia" inserite con beforeId=LYR_FILL, come quelle del
    // tema scuro; i disegni vanno ancora sotto.
    initAntiqueTheme(state.map, LYR_FILL);
    applyAntiqueTheme(state);
  } else {
    // Disegni del tema scuro (flotta/portaerei/cargo/onde): sul mare, sotto
    // le terre.
    initDarkFleetTheme(state.map, LYR_FILL);
    applyDarkFleetTheme(state);
  }
}

export function applyTheme() {
  const theme = THEMES[state.theme];
  if (!state.map) return;
  if (state.map.getLayer('background')) {
    state.map.setPaintProperty('background', 'background-color', theme.OCEAN);
  }
  if (state.map.getLayer(LYR_BORDER)) {
    state.map.setPaintProperty(LYR_BORDER, 'line-color', theme.BORDER_COLOR);
  }
  if (state.map.getLayer(LYR_OUTLINE)) {
    state.map.setPaintProperty(LYR_OUTLINE, 'line-color', theme.OUTLINE_COLOR);
  }
  if (state.map.getLayer(LYR_FILL)) {
    state.map.setPaintProperty(LYR_FILL, 'fill-color', theme.NEUTRAL_UNSELECTED);
  }
  if (state.map.getLayer(LYR_ANTARCTICA)) {
    state.map.setPaintProperty(LYR_ANTARCTICA, 'fill-color', theme.ANTARCTICA);
  }
  if (state.map.getLayer(LYR_ANTARCTICA_COAST)) {
    state.map.setPaintProperty(LYR_ANTARCTICA_COAST, 'line-color', theme.COAST_COLOR);
  }
  applyOceanTheme(state); // nasconde il layer mare futuristico sul tema chiaro (pergamena)
  // Prima volta che si arriva su questo tema: le sue decorazioni non
  // esistono ancora (vedi _initDecorationsForActiveTheme). Idempotente.
  _initDecorationsForActiveTheme();
  applyAntiqueTheme(state); // attiva/disattiva pergamena + easter egg quando si passa a/da tema chiaro
  applyDarkFleetTheme(state); // attiva/disattiva gli easter egg del tema scuro (flotta/portaerei/cargo/onda)
  renderMap();
}

// map.js - sostituisci la funzione setColoringMode

export function setColoringMode(mode) {
  state.timeMachineExit?.(); // WarEra+: scegliere una vista esce dal passato
  // WarEra+ — dissolvenza in ingresso su OGNI cambio vista. Il meccanismo è
  // quello nato per la heatmap battaglie (vedi il blocco in fondo al file):
  // il colore di LYR_FILL è data-driven, e MapLibre sulle proprietà
  // data-driven salta la transizione e applica il valore finale di colpo —
  // per questo le viste comparivano di scatto. Si incrociano due immagini
  // invece di interpolare un colore: i colori nuovi vanno sul velo, che
  // sale da 0, mentre sotto restano i vecchi fino a fine corsa.
  // Solo su cambio REALE di vista: un setColoringMode sulla modalità già
  // attiva (succede dai riepiloghi del pannello) non deve far lampeggiare
  // nulla.
  const fading = mode !== state.coloringMode && captureHeatmapFadeFrom();
  // Il toggle "variazione 7 giorni" appartiene alla vista Guerra vs Eco:
  // uscendo si torna alla fotografia, così rientrando non si trova una
  // lettura diversa da quella che la legenda annuncia.
  if (mode !== 'playstyle') state.playstyleTrendMode = false;
  _fadePendingMode = null;
  clearTimeout(_fadePendingTimer);
  const prevMode = state.coloringMode; // WarEra+: per il link (vedi sotto)
  state.coloringMode = mode;
  // WarEra+ — una vista diversa da Diplomazia è un livello del tasto
  // Indietro: si torna a Diplomazia dallo stesso bottone che userebbe
  // l'utente (tracciamento e cursori compresi). Cambiare fra due viste
  // non aggiunge livelli: Indietro esce dalla vista, non le ripercorre.
  // Nel link: ?map=, più i parametri che la vista aggiunge da sé (?days=,
  // ?region=, e il fuoco ?focus= come livello figlio 'mapview/focus'):
  // ripetere la STESSA vista (lo fanno i riepiloghi del pannello) li tiene,
  // cambiare vista li azzera.
  if (mode === 'diplomacy') dropBack('mapview');
  else if (mode === prevMode && hasBack('mapview')) updateBackParams('mapview', { map: mode });
  else {
    dropBack('mapview/focus');
    pushBack('mapview', () => document.getElementById('mode-diplomacy')?.click(),
      () => state.coloringMode !== 'diplomacy', { map: mode });
  }
  // WarEra+: il focus su un blocco ha senso solo restando in modalità
  // 'blocs' — se si cambia modalità (anche rientrando dopo), si riparte
  // dalla vista blocs "flat" invece di lasciare un focus obsoleto.
  if (mode !== 'blocs') {
    // WarEra+: uscendo dalla vista Alleanze cade anche l'anteprima del
    // builder — tenerla viva la farebbe ricomparire a sorpresa rientrando,
    // con dati magari vecchi di mezz'ora. rerender:false perche' il
    // renderMap di fine setColoringMode arriva comunque.
    import('./builderPreview.js').then(m => m.exitBuilderPreview({ rerender: false })).catch(() => {});
    state.selectedBlocId = null;
    state.blocFocusColorMap.clear();
    // WarEra+ fix: era il punto mancante esatto del bug "uscendo dalla
    // vista blocchi i paesi restano gialli" — si azzerava lo stato ma
    // non si nascondeva l'eventuale animazione flash ancora in corso o
    // rimasta visibile su LYR_BLOC_FLASH.
    clearBlocFlash();
    import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(null));
  }

  // WarEra+: entrando in vista Sphere il pannello si apre da solo sul
  // riepilogo di TUTTE le sfere (la domanda iniziale è quali sfere ci
  // sono, non com'è fatta una in particolare); uscendo, il pannello sfera
  // — riepilogo o dettaglio — si chiude, com'è già per il focus blocco.
  import('../panel/countryPanel.js').then(m => {
    if (mode === 'sphereOfInfluence') { m.renderSphereOverviewPanel(); return; }
    if (m.getCurrentSphereId() || m.isSphereOverviewOpen()) m.selectSphereInPanel(null);
    // WarEra+: stesso patto per le altre viste con riepilogo (alleanze,
    // popolazione, danni, contese, storico bellico, guerra vs eco) —
    // entrando si apre l'elenco della vista, uscendo si chiude. Vedi
    // src/panel/viewOverview.js.
    if (m.hasViewOverviewMode(mode)) m.renderViewOverviewPanel(mode);
    else if (m.isViewOverviewOpen()) m.closePanel();
  });

  // battleHeatmap non ha un pulsante nella barra: senza questo, tutti i
  // pulsanti restano spenti e la UI sembra "senza modalita'". Marchiamo la
  // barra cosi' il CSS puo' mostrare uno stato dedicato.
  const modeBar = document.getElementById('mode-slider')?.parentElement;
  if (modeBar) modeBar.classList.toggle('heatmap-active', mode === 'battleHeatmap');

  
  // Aggiorna i pulsanti della prima riga
  document.getElementById('mode-diplomacy').classList.toggle('active', mode === 'diplomacy');
  document.getElementById('mode-blocs').classList.toggle('active', mode === 'blocs');
  document.getElementById('mode-sphereOfInfluence')?.classList.toggle('active', mode === 'sphereOfInfluence');
  
  // Aggiorna i pulsanti della seconda riga
  document.getElementById('mode-weeklyDamage').classList.toggle('active', mode === 'weeklyDamage');
  document.getElementById('mode-population').classList.toggle('active', mode === 'population');
  document.getElementById('mode-production')?.classList.toggle('active', mode === 'production');

  // Terza riga (WarEra+): heatmap storiche
  document.getElementById('mode-contested')?.classList.toggle('active', mode === 'contested');
  document.getElementById('mode-warIntensity')?.classList.toggle('active', mode === 'warIntensity');
  document.getElementById('mode-playstyle')?.classList.toggle('active', mode === 'playstyle');
  document.getElementById('mode-politics')?.classList.toggle('active', mode === 'politics');
  document.getElementById('mode-migration')?.classList.toggle('active', mode === 'migration');
  document.getElementById('mode-funding')?.classList.toggle('active', mode === 'funding');
  document.getElementById('mode-battleBonus')?.classList.toggle('active', mode === 'battleBonus');
  const isThirdRow = mode === 'contested' || mode === 'warIntensity' || mode === 'playstyle';
  
  // Slider prima riga (3 pulsanti: diplomacy, blocs, sphere)
  const sliderTop = document.getElementById('mode-slider');
  if (sliderTop) {
    const isMobile = window.innerWidth <= 768;
    const positions = {
      diplomacy: isMobile ? '2px' : '3px',
      blocs: isMobile ? 'calc(33.33% + 0.5px)' : 'calc(33.33% + 0.6px)',
      sphereOfInfluence: isMobile ? 'calc(66.66% + 0.5px)' : 'calc(66.66% + 0.6px)'
    };
    // Per i modi delle altre righe, nascondi lo slider o mettilo in una posizione neutra
    if (mode === 'weeklyDamage' || mode === 'population' || mode === 'production' || isThirdRow || mode === 'politics' || mode === 'migration' || mode === 'funding' || mode === 'battleBonus') {
      sliderTop.style.opacity = '0.3';
    } else {
      sliderTop.style.opacity = '1';
      sliderTop.style.left = positions[mode] || '3px';
    }
  }
  
  // Slider seconda riga (3 pulsanti: weeklyDamage, population, production —
  // il terzo aggiunto con la vista Bonus produzione, da cui le posizioni a
  // terzi al posto delle metà di prima)
  const sliderBottom = document.getElementById('mode-slider-bottom');
  if (sliderBottom) {
    const isMobile = window.innerWidth <= 768;
    const positions = {
      weeklyDamage: isMobile ? '2px' : '3px',
      population: isMobile ? 'calc(33.33% + 0.5px)' : 'calc(33.33% + 0.6px)',
      production: isMobile ? 'calc(66.66% + 0.5px)' : 'calc(66.66% + 0.6px)',
    };
    const isBottomRow = mode === 'weeklyDamage' || mode === 'population' || mode === 'production';
    if (isBottomRow) {
      sliderBottom.style.opacity = '1';
      sliderBottom.style.left = positions[mode] || '3px';
      state._lastBottomMode = mode;
    } else {
      sliderBottom.style.opacity = '0.3';
      // Rimani nella posizione precedente o nascondi
      if (state._lastBottomMode) {
        sliderBottom.style.left = positions[state._lastBottomMode] || '3px';
      }
    }
  }

  // Slider terza riga (3 pulsanti: contested, warIntensity, playstyle) —
  // stessa meccanica delle due righe sopra: acceso solo quando la modalita'
  // attiva e' una delle sue, altrimenti resta smorzato dov'era.
  const sliderThird = document.getElementById('mode-slider-third');
  if (sliderThird) {
    const isMobile = window.innerWidth <= 768;
    const positions = {
      contested: isMobile ? '2px' : '3px',
      warIntensity: isMobile ? 'calc(33.33% + 0.5px)' : 'calc(33.33% + 0.6px)',
      playstyle: isMobile ? 'calc(66.66% + 0.5px)' : 'calc(66.66% + 0.6px)',
    };
    if (isThirdRow) {
      sliderThird.style.opacity = '1';
      sliderThird.style.left = positions[mode] || '3px';
      state._lastThirdMode = mode;
    } else {
      sliderThird.style.opacity = '0.3';
      if (state._lastThirdMode) sliderThird.style.left = positions[state._lastThirdMode] || '3px';
    }
  }

  // WarEra+: nelle viste tematiche le battaglie sono punti, vedi battleMarkers.js
  import('./battleMarkers.js').then(m => m.syncMarkerStyle());
  renderMap();
  // 600ms invece dei 750 della heatmap: qui si cambia vista spesso, una
  // dissolvenza più corta resta morbida senza far aspettare.
  if (!fading) return;
  if (_viewDataReady(mode)) startHeatmapFadeIn(600);
  else _holdFadeUntilData(mode);
}