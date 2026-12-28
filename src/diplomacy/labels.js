import { state } from './state.js';
import { COLORS, THEMES } from './config.js';
import { flattenCoords } from './utils.js';
import { getBlocMemberIds } from './diplomacy.js';
import { lightenForLabel } from './gameColors.js';
import { labelRank, layoutLabels, zoomStep } from './labelLayout.js';
import { drawTerritoryNames, GROUPS_UNTIL, layTerritoryNames } from './territoryNames.js';
import { sideColor } from './sideColors.js';
import { animationsOn } from '../shared/motion.js';

// WarEra+: sul tema chiaro ("mappa antica", palette seppia) i nomi
// nazione passano ai caratteri Fell del Seicento in corsivo (IM Fell English,
// caricato in index.html) invece del monospace tecnico usato ovunque — solo
// qui e in territoryNames.js, solo quando state.theme === 'light', senza
// contorno. Ha un peso solo: un 700 lo impasterebbe.
function _nationLabelFont(fontSizePx) {
  return state.theme === 'light'
    ? `italic ${fontSizePx}px "IM Fell English", Georgia, serif`
    : `bold ${fontSizePx}px "JetBrains Mono", monospace`;
}

// Nessun elemento della pagina usa quel carattere: quando arriva dalla rete le
// larghezze misurate prima sono di un altro.
document.fonts?.addEventListener?.('loadingdone', () => invalidateLabelCache());

// ==================== FLAG CACHE ====================
// WarEra+ perf (mobile): quello che finisce in flagImageCache NON è
// l'<img> SVG scaricato ma il ritaglio di un canvas in cui l'SVG è stato
// rasterizzato UNA volta sola. Motivo: drawLabels gira ad ogni frame
// della mappa (60/s durante pan e zoom) e `ctx.drawImage(<img> SVG, ...)`
// costringe il browser a ri-rasterizzare il vettoriale ad ogni chiamata,
// per ognuna delle ~40 etichette visibili. Misurato in locale a 375x812:
// 4,57 ms per frame con le bandiere SVG contro 3,46 ms senza — un quarto
// del lavoro di disegno, e su un telefono quel fattore va moltiplicato
// per il divario di CPU. Con il canvas pre-rasterizzato il disegno torna
// una copia di pixel e il costo sparisce.
//
// (Fino a ieri il problema non si vedeva perché NESSUNA bandiera si
// caricava: media.warera.io aveva smesso di mandare il CORS e il
// crossOrigin le faceva fallire tutte — vedi il fix qui sotto. Ripristinate
// le bandiere è emerso il costo di disegno che prima non c'era.)
const FLAG_ASPECT = 11 / 16;
// Larghezza massima a cui una bandiera viene disegnata: 16px * fScale max
// (1.5, vedi drawLabels) = 24px CSS, moltiplicati per la densità dello
// schermo. Cap a 3x: oltre non si distingue e la memoria cresce e basta.
const FLAG_RASTER_W = Math.ceil(24 * Math.min(window.devicePixelRatio || 1, 3));
const FLAG_RASTER_H = Math.ceil(FLAG_RASTER_W * FLAG_ASPECT);

// Un canvas SOLO per tutte (memoria, 2026-12-23): era uno a testa, e i 180
// canvas — ognuno col suo contesto e, dietro, l'SVG da cui era stato
// disegnato — costavano ~60 MB per immagini da 24×17 pixel.
const ATLAS_COLS = 16, ATLAS_ROWS = 20;   // 320 posti, le nazioni sono ~180
const CELL_W = FLAG_RASTER_W + 2, CELL_H = FLAG_RASTER_H + 2;   // 1 px d'aria per lato
let _atlas = null, _atlasCtx = null, _atlasUsed = 0;

/** Il posto della bandiera nell'atlante: gli argomenti sorgente di drawImage. */
function _rasterizeFlag(img) {
  // Un SVG senza dimensioni intrinseche arriva qui con naturalWidth 0: il
  // canvas resterebbe vuoto senza errori. In quel caso meglio l'<img>.
  if (!img.naturalWidth || !img.naturalHeight || _atlasUsed >= ATLAS_COLS * ATLAS_ROWS) return null;
  if (!_atlas) {
    _atlas = document.createElement('canvas');
    _atlas.width = CELL_W * ATLAS_COLS;
    _atlas.height = CELL_H * ATLAS_ROWS;
    _atlasCtx = _atlas.getContext('2d');
  }
  const x = (_atlasUsed % ATLAS_COLS) * CELL_W + 1, y = Math.floor(_atlasUsed / ATLAS_COLS) * CELL_H + 1;
  _atlasCtx.drawImage(img, x, y, FLAG_RASTER_W, FLAG_RASTER_H);
  _atlasUsed++;
  return { x, y };
}

function _drawFlag(ctx, flag, x, y, w, h) {
  if (flag instanceof Image) ctx.drawImage(flag, x, y, w, h);
  else ctx.drawImage(_atlas, flag.x, flag.y, FLAG_RASTER_W, FLAG_RASTER_H, x, y, w, h);
}

export function loadFlagImage(code) {
  if (!code || state.flagImageCache.has(code)) return;
  state.flagImageCache.set(code, null);
  const img = new Image();
  // BUG FIX (segnalato dall'utente: bandiere sparite accanto ai nomi
  // nazione sulla mappa). Qui c'era `img.crossOrigin = 'anonymous'`, che
  // pretende dal server un header Access-Control-Allow-Origin: media.
  // warera.io NON lo manda più (verificato: `curl -I` con Origin esplicito
  // restituisce 200 senza alcun header CORS), quindi OGNI bandiera finiva
  // in onerror e veniva messa in cache come null — niente più bandiere.
  // Causa esterna, non una regressione di questo repo.
  // Toglierlo fa caricare le immagini normalmente, al prezzo di "sporcare"
  // (taint) il canvas delle etichette: nessun problema oggi, perché nessuno
  // ne legge i pixel (verificato: gli unici getImageData/toDataURL del
  // progetto sono su canvas diversi, e lo screenshot della time machine usa
  // il PROPRIO canvas etichette, che non disegna bandiere). Se un domani
  // servisse esportare la mappa principale come immagine, va rimesso il
  // crossOrigin e serve che l'origine mandi il CORS — o un proxy che lo
  // aggiunga.
  img.onload = () => {
    try {
      const flag = _rasterizeFlag(img);
      state.flagImageCache.set(code, flag || img);
      // Il disegno è nell'atlante: l'SVG si può lasciare andare.
      if (flag) { img.onload = img.onerror = null; img.removeAttribute('src'); }
    } catch (err) {
      // Se la rasterizzazione fallisce (SVG senza dimensioni intrinseche in
      // qualche browser) si torna all'immagine originale: bandiera più cara
      // da disegnare, ma visibile.
      state.flagImageCache.set(code, img);
    }
    if (state.map) state.map.triggerRepaint();
  };
  img.onerror = () => state.flagImageCache.set(code, null);
  img.src = `https://media.warera.io/images/flags/${code}.svg?v=16`;
}

export function preloadAllFlags() {
  state.labelsData.forEach(l => { const c = l.properties?.countryCode?.toLowerCase(); if (c) loadFlagImage(c); });
}

// ==================== CANVAS SETUP ====================
export function initLabelCanvas() {
  state.labelCanvas = document.createElement('canvas');
  state.labelCanvas.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;z-index:500;';
  state.map.getContainer().appendChild(state.labelCanvas);
  state.labelCtx = state.labelCanvas.getContext('2d');
  resizeLabelCanvas();
  state.map.on('render', drawLabels);
  // BUG FIX (segnalato dall'utente: i nomi nazione sparivano da fermi "dopo un
  // timer"). Le etichette vivono su questo canvas 2D separato, ridisegnato SOLO
  // su 'render'. Quando la mappa va davvero idle (navi in pausa a tab nascosta,
  // timer throttlati) nessun 'render' parte: il canvas non si rinfresca e il
  // compositore può scartarne il buffer → nomi spariti finché non si fa
  // pan/zoom. Un ridisegno al "settle" (idle) e al ritorno in primo piano
  // (visibilitychange) lo rimette a posto senza un timer sempre attivo.
  state.map.on('idle', drawLabels);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) drawLabels(); });
  window.addEventListener('resize', resizeLabelCanvas);
}

export function resizeLabelCanvas() {
  if (!state.labelCanvas) return;
  const container = state.map.getContainer();
  const r = window.devicePixelRatio || 1;
  state.labelCanvas.width = container.clientWidth * r;
  state.labelCanvas.height = container.clientHeight * r;
  state.labelCanvas.style.width = container.clientWidth + 'px';
  state.labelCanvas.style.height = container.clientHeight + 'px';
  state.labelCtx.scale(r, r);
}

// ==================== CACHE PER IL DISEGNO (perf) ====================
// drawLabels gira ad OGNI frame (map.on('render')): durante pan/zoom sono ~60
// esecuzioni al secondo. Quali nomi mostrare e dove lo decide labelLayout.js,
// una volta per quarto di zoom e quando cambia qualcosa che conta (vista,
// nazione scelta, battaglie); qui resta il disegno, con le larghezze del
// testo in cache.
const _textWidthCache = new Map();

// WarEra+: la scelta in vigore e la dissolvenza di ogni etichetta. Un nome che
// entra o esce sfuma in un quinto di secondo invece di apparire di colpo.
let _layout = { sig: null, at: 0, items: [] };
const _faded = new Map();   // key → { a, dx, dy, item }
let _lastDraw = 0, _fadeRaf = 0;
const FADE_MS = 200;
// I dati (popolazione, danni, saldi) si rinfrescano da soli ogni tanto: basta
// ricontrollare la scelta ogni due secondi, solo se la mappa si ridisegna.
const LAYOUT_TTL = 2000;

function _currentLayout(labels, zoom, only, mobile, ctx) {
  const step = zoomStep(zoom);
  const bearing = Math.round(state.map.getBearing() / 5) * 5;
  const sig = [step, bearing, state.coloringMode, state.mapSource, state.theme, mobile, state.selectedCountryId,
    state.migration?.focus, state.funding?.focus, state.bonusHeatmap, labels.length].join('|');
  const now = performance.now();
  const same = _layout.sig === sig && _layout.labels === labels && _layout.dots === state.battleSpots
    && _layout.only === (only ? only.size : -1);
  if (same && _layout.at && now - _layout.at < LAYOUT_TTL) return _layout.items;
  _layout = {
    sig, labels, dots: state.battleSpots, only: only ? only.size : -1, at: now,
    items: layoutLabels(labels, {
      zoom: step, bearing, only, mobile, nameFont: _nationLabelFont, measure: (text, font) => _measure(ctx, text, font),
    }),
  };
  return _layout.items;
}

/** Avvicina ogni etichetta al suo posto e alla sua opacità; vero se si muove ancora. */
function _stepFades(items) {
  const now = performance.now();
  const k = animationsOn() ? Math.min(1, Math.min(now - _lastDraw, 50) / FADE_MS) : 1;
  _lastDraw = now;
  const want = new Map(items.map(it => [it.key, it]));
  let moving = false;
  const near = (from, to, by) => (Math.abs(to - from) <= by ? to : from + Math.sign(to - from) * by);
  want.forEach((it, key) => {
    if (!_faded.has(key)) _faded.set(key, { a: 0, dx: it.dx, dy: it.dy, item: it });
  });
  _faded.forEach((f, key) => {
    const it = want.get(key);
    if (it) f.item = it;
    const a = it ? (it.dim ? 0.5 : 1) : 0;
    const dx = it ? it.dx : f.dx, dy = it ? it.dy : f.dy;
    f.a = near(f.a, a, k);
    f.dx = near(f.dx, dx, 60 * k);
    f.dy = near(f.dy, dy, 60 * k);
    if (!it && f.a <= 0) _faded.delete(key);
    else if (f.a !== a || f.dx !== dx || f.dy !== dy) moving = true;
  });
  return moving;
}

function _measure(ctx, text, font) {
  const key = font + '|' + text;
  let w = _textWidthCache.get(key);
  if (w === undefined) {
    ctx.font = font;
    w = ctx.measureText(text).width;
    _textWidthCache.set(key, w);
  }
  return w;
}

/** Ricontrolla la scelta al prossimo disegno: la chiama renderMap, cioè ogni
 *  volta che cambia qualcosa di ciò che la mappa mostra. */
export function refreshLabelLayout() { _layout.at = 0; }

// Da chiamare quando labelsData/originalLabelsData vengono rigenerati.
export function invalidateLabelCache() {
  _layout = { sig: null, at: 0, items: [] };
  _textWidthCache.clear();
}

// ==================== NOMI DISTESI SUI TERRITORI (WarEra+) ====================
// Le viste che scrivono un numero sotto il nome tengono le etichette di prima,
// e così l'anteprima dell'Alliance Builder, che ha alleanze sue.
const NUMBERED = new Set(['population', 'weeklyDamage', 'production', 'migration', 'funding', 'politics', 'battleHeatmap']);
const _stretched = () => state.stretchNames && !state.builderPreview && Boolean(state.mapDataGlobal?.map)
  && (state.timeMachineActive ? Boolean(state.timeMachineLabels) : !NUMBERED.has(state.coloringMode));

let _regionOwner = new Map(), _ownersAt = 0, _ownersOf = null;
/** Di chi è ogni regione sulla mappa di adesso. Due secondi di memoria: cambia di rado. */
function _owners() {
  if (state.timeMachineActive) return (rid) => state.timeMachineOwners?.[rid] || null;
  if (_ownersOf !== state.mapSource || performance.now() - _ownersAt > LAYOUT_TTL) {
    _ownersOf = state.mapSource; _ownersAt = performance.now();
    const k = state.mapSource === 'original' ? 'initialCountryId' : 'countryId';
    _regionOwner = new Map(state.baseGeoJSON.features.map(f => [f.properties?.regionId, f.properties?.[k]]));
  }
  return (rid) => _regionOwner.get(rid) || null;
}

/** Quasi bianco con un'ombra della tinta: le alleanze sono a tinte piene, e un nome dello stesso colore ci sparisce. */
const _tints = new Map();
let _dye = null;
function _tint(c) {
  if (!_tints.has(c)) {
    // I colori dei blocchi arrivano scritti in ogni modo (hsl, rgba, #abc): li legge la tela.
    _dye ||= document.createElement('canvas').getContext('2d', { willReadFrequently: true });
    _dye.fillStyle = '#ccc'; _dye.fillStyle = c || '#ccc';
    _dye.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = _dye.getImageData(0, 0, 1, 1).data;
    _dye.clearRect(0, 0, 1, 1);
    _tints.set(c, a ? `rgb(${[r, g, b].map(v => Math.round(255 * 0.74 + v * 0.26)).join()})` : '#e6e6e6');
  }
  return _tints.get(c);
}

function _drawStretched(ctx, W, H, r, showNations) {
  const zoom = state.map.getZoom(), tm = state.timeMachineActive;
  const blocView = tm ? Boolean(state.timeMachineBlocs) : state.coloringMode === 'blocs';
  const groups = new Map();            // nazione → { id, name, color }
  if (blocView && state.showBlocLabels && (zoom < GROUPS_UNTIL || !showNations)) {
    if (tm) for (const g of state.timeMachineBlocs) for (const n of g.nations) groups.set(n, g);
    else {
      const info = new Map(state.externalBlocsInfo.map(b => [b.id, b]));
      state.nationAlliancesMap.forEach((set, n) => { const b = info.get([...set][0]); if (b) groups.set(n, b); });
    }
  }
  const byId = new Map([...groups.values()].map(g => [g.id, g])), owner = _owners();
  const own = (rid) => { const c = owner(rid); return groups.get(c)?.id || (showNations ? c : null); };
  const late = layTerritoryNames(ctx, own, (id) => byId.get(id)?.name || state.nationMap.get(id)?.name || null);
  const rank = labelRank();
  const color = (id) => { const c = byId.has(id) ? _getBlocLabelColor(byId.get(id)) : _nationTextColor(id); return blocView ? _tint(c) : c; };
  return drawTerritoryNames(ctx, W, H, r, color, (id) => (byId.has(id) ? 1 : groups.size ? 0.7 : rank(id) === 2 ? 0.45 : 0.95)) || late;
}

/** Il colore del nome di una nazione nella vista di adesso. */
function _nationTextColor(cId, own = null) {
  if (state.coloringMode === 'blocs' && !state.timeMachineLabels) {
    // WarEra+: quando un blocco è in focus, le etichette seguono la
    // stessa logica diplomatica della mappa (rosso nemici, verde
    // de-facto-alleati, viola patti difensivi) invece del colore piatto
    // del proprio blocco — prima restavano sempre colorate per blocco,
    // rendendo confusa la lettura della situazione diplomatica.
    return state.selectedBlocId
      ? (state.blocFocusColorMap.get(cId) || '#888888')
      // WarEra+: in anteprima Alliance Builder il nome nazione prende il
      // colore del blocco COSTRUITO, non di quello di gioco — altrimenti
      // etichetta e territorio direbbero due cose diverse.
      : ((state.builderPreview ? state.builderPreview.colorMap : state.blocColorMap).get(cId) || '#cccccc');
  }
  // WarEra+: time machine per alleanze, il nome segue il colore dell'alleanza.
  if (state.timeMachineGroups && !state.timeMachineFocus) return lightenForLabel(state.timeMachineGroups.get(cId)) || '#8a93a3';
  // WarEra+ v0.27: le etichette del gioco non hanno più `textColor` (solo
  // `scheme`): il nome si colora schiarendo il colore della nazione, come
  // la time machine. Senza, tutti i nomi diventerebbero grigi.
  return (state.selectedCountryId || state.timeMachineFocus) ? '#ffffff'
    : (own || lightenForLabel(state.nationBaseColorMap.get(cId)) || '#cccccc');
}

// ==================== DISEGNO LABEL ====================
export function drawLabels() {
  if (!state.labelCanvas || !state.labelCtx || !state.labelsData.length) return;
  const showNations = document.getElementById('checkLabels').checked;
  const r = window.devicePixelRatio || 1;
  const W = state.labelCanvas.width / r;
  const H = state.labelCanvas.height / r;
  const ctx = state.labelCtx;

  ctx.save();
  ctx.setTransform(r, 0, 0, r, 0, 0);
  ctx.clearRect(0, 0, W, H);

  // WarEra+: nomi distesi sui territori, dove la vista non ha numeri da scrivere.
  if (_stretched()) {
    const moving = _drawStretched(ctx, W, H, r, showNations);
    ctx.restore();
    if (moving && !_fadeRaf) _fadeRaf = requestAnimationFrame(() => { _fadeRaf = 0; drawLabels(); });
    return;
  }

  let blocBBoxes = [];
  
  // DISEGNA I NOMI DEI BLOCCHI SEMPRE IN MODALITÀ BLOCS (a meno che
  // l'utente non li abbia nascosti col toggle dedicato — WarEra+)
  // WarEra+: anche nella time machine per alleanze, coi nomi e i posti di quel giorno.
  const tmBlocs = state.timeMachineBlocs && state.showBlocLabels;
  if (tmBlocs || (state.coloringMode === 'blocs' && !state.timeMachineLabels && state.showBlocLabels)) {
    blocBBoxes = _drawBlocLabels(ctx, W, H);
  }
  
  if (!showNations) { ctx.restore(); return; }

  const zoom = state.map.getZoom();
  // WarEra+ fix (segnalato dall'utente: "nomi enormi, come se fossero
  // vicinissimi allo schermo"): scale/fScale sotto sono calibrati in px
  // assoluti pensati per uno schermo desktop — allo zoom iniziale (2,
  // minZoom 1.7, vedi map.js) scattava già la fascia più grande (1.4x), e
  // quello stesso font assoluto (mai scalato per densità/larghezza finora,
  // a differenza di battleMarkers.js/labels.js:_drawBlocLabels, che hanno
  // già un adattamento mobile) occupa una frazione enormemente maggiore di
  // un viewport stretto. Fattore diretto (non a scatti sulle soglie sopra,
  // che da solo non bastava — riduzione troppo lieve) applicato a fontSize
  // e dimensioni bandiera in labelLayout.js: labelMetrics.
  const isMobile = window.innerWidth <= 768 || 'ontouchstart' in window;
  const sourceLabels = state.timeMachineLabels || (state.mapSource === 'original' ? state.originalLabelsData : state.labelsData);

  function intersects(b1, b2) {
    return !(b2.xMin > b1.xMax || b2.xMax < b1.xMin || b2.yMin > b1.yMax || b2.yMax < b1.yMin);
  }

  // WarEra+ (richiesta esplicita dell'utente, leggibilità della heatmap
  // battaglia): in quella modalità si disegnano SOLO i nomi dei paesi
  // evidenziati, cioè quelli che hanno davvero combattuto sopra la soglia
  // dell'1% del proprio lato (insieme calcolato in battleHeatmap.js:
  // computeHighlightedIds — stesso criterio con cui ricevono un colore,
  // così nomi e colori non possono divergere). Gli altri, che sulla mappa
  // sono grigio neutro, restavano etichettati come sempre: rumore puro, e
  // per giunta rubavano lo spazio della collision-avoidance ai nomi che
  // contano davvero, che sparivano. Se l'insieme non c'è (dati non ancora
  // pronti) si mostrano tutti, come prima.
  const bonusVals = state.bonusHeatmap ? state.battleBonusMap?.values : null;
  const heatmapIds = state.coloringMode === 'battleHeatmap'
    ? (state.bonusHeatmap
      // WarEra+ vista Bonus battaglia: le nazioni che hanno un bonus loro
      // (insieme vuoto finché il calcolo non arriva: niente nomi a caso).
      ? new Set(bonusVals ? [...bonusVals].filter(([, x]) => x.v > 0).map(([id]) => id) : [])
      : state.battleHeatmapData?.highlightedIds)
    : null;

  // Da lontano, in vista Alleanze, parlano i nomi dei blocchi: quelli delle
  // nazioni arrivano avvicinandosi.
  const lontano = state.timeMachineLabels ? tmBlocs && !state.timeMachineBlocs[0]?.solo : state.coloringMode === 'blocs';
  const items = lontano && zoom < 2.8
    ? [] : _currentLayout(sourceLabels, zoom, heatmapIds, isMobile, ctx);
  if (_stepFades(items) && !_fadeRaf) {
    _fadeRaf = requestAnimationFrame(() => { _fadeRaf = 0; drawLabels(); });
  }

  _faded.forEach(({ a, dx, dy, item }) => {
    const { m } = item, props = item.label.properties;
    const pt = state.map.project(item.label.coordinates);
    if (pt.x < -100 || pt.x > W + 100 || pt.y < -60 || pt.y > H + 60) return;
    pt.x += dx; pt.y += dy;

    if (blocBBoxes.length && blocBBoxes.some(b => intersects({
      xMin: pt.x - m.w / 2, xMax: pt.x + m.w / 2, yMin: pt.y + m.top, yMax: pt.y + m.top + m.h,
    }, b))) return;

    ctx.globalAlpha = a;
    const startY = pt.y + m.top;
    const cachedFlag = state.flagImageCache.get((props.countryCode || '').toLowerCase());
    if (cachedFlag) _drawFlag(ctx, cachedFlag, pt.x - m.flagW / 2, startY, m.flagW, m.flagH);

    const cId = props.countryId;
    const textColor = _nationTextColor(cId, props.textColor);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = m.font;
    const textY = startY + m.flagH + 2;
    // WarEra+ perf: shadowBlur tolto — drawLabels girava ~5-6 volte/sec per
    // sempre (trainato dall'animazione delle navi, che dal 2026-10-20 non
    // passa più da MapLibre: shipOverlay.js) e
    // shadowBlur è tra le operazioni più costose di Canvas2D (va
    // ricalcolato via software ad ogni chiamata che lo ha attivo). Lo
    // strokeText nero sottostante da solo basta per la leggibilità — era un
    // alone morbido puramente decorativo sopra un contorno già netto.
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 3;
    ctx.fillStyle = textColor;
    // WarEra+: sul tema chiaro il nome non ha contorno (numeri e % sì).
    if (state.theme !== 'light') m.lines.forEach((line, i) => ctx.strokeText(line, pt.x, textY + i * m.lineH));
    m.lines.forEach((line, i) => ctx.fillText(line, pt.x, textY + i * m.lineH));

    // WarEra+: il numero della vista sotto il nome, stessa etichetta e stesso
    // riquadro. Sempre bianco: nel colore della sua fascia spariva sul
    // territorio, che ha quello stesso colore.
    if (m.text) {
      ctx.font = m.numFont;
      const numY = textY + m.lines.length * m.lineH + 1;
      ctx.strokeText(m.text, pt.x, numY);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(m.text, pt.x, numY);
    }
    // ==================== BATTLE HEATMAP PERCENTUALE (sopra il nome) ====================
    if (state.coloringMode === 'battleHeatmap' && state.bonusHeatmap) {
      // WarEra+ vista Bonus battaglia: il bonus della nazione al posto
      // della sua quota di danno.
      const b = state.battleBonusMap?.values?.get(cId);
      if (b && b.v > 0) {
        const txt = `+${Math.round(b.v)}%`;
        ctx.font = 'bold 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        ctx.strokeText(txt, pt.x, startY - 2);
        ctx.fillStyle = b.side === 'attacker' ? '#ff9b9b' : '#9cc4ff';
        ctx.fillText(txt, pt.x, startY - 2);
      }
    } else if (state.coloringMode === 'battleHeatmap' && state.battleHeatmapData) {
      const data = state.battleHeatmapData;
      const nationData = data.nations.find(n => n.countryId === cId);
      if (nationData) {
        // Calcola il totale dei danni per questo lato
        const sameSide = data.nations.filter(n => n.side === nationData.side);
        const totalInSide = sameSide.reduce((sum, n) => sum + n.totalDamage, 0);
        const pct = totalInSide > 0 ? (nationData.totalDamage / totalInSide * 100) : 0;
        // WarEra+: due decimali come nel pannello, se no mezza mappa dice 1% o 2%.
        const pctFormatted = pct.toFixed(2);

        const pctFontSize = 11;
        ctx.font = `bold ${pctFontSize}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        // WarEra+ perf: shadowBlur tolto, vedi nota sopra sul nome nazione.
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 3;
        const pctY = startY - 2;   // sopra la bandiera, non addosso
        ctx.strokeText(`${pctFormatted}%`, pt.x, pctY);
        ctx.fillStyle = sideColor(nationData.side); // WarEra+: il lato si legge dal numero
        ctx.fillText(`${pctFormatted}%`, pt.x, pctY);
      }
    }
  });

  ctx.restore();
}

// ==================== LABEL DEI BLOCCHI (con collision-avoidance) ====================
// I blocchi con più membri vengono disegnati per primi nella loro posizione
// ideale (calcolata via mediana geometrica in alliances.js). I blocchi più
// piccoli, se la loro label si sovrappone a una già piazzata, vengono
// WarEra+: quando un blocco è in focus, anche il NOME del blocco (non
// solo i nomi delle singole nazioni, già corretti sopra) deve riflettere
// la relazione diplomatica con il blocco selezionato — prima restava
// sempre colorato con il proprio colore piatto, rendendo la mappa
// incoerente (nomi nazione colorati per diplomazia, nomi blocco no).
// Riusa state.blocFocusColorMap (calcolata in diplomacy.js, stessa fonte
// usata per i nomi nazione) guardando il colore prevalente tra i membri
// del blocco, con priorità guerra > alleato de-facto > patto difensivo.
function _getBlocLabelColor(bloc) {
  if (state.timeMachineBlocs) return lightenForLabel(bloc.color) || bloc.color;   // WarEra+
  if (!state.selectedBlocId) return bloc.color;
  if (bloc.id === state.selectedBlocId) return COLORS.SELECTED;
  const memberIds = getBlocMemberIds(bloc.id);
  let hasWar = false, hasAlly = false, hasDef = false;
  for (const id of memberIds) {
    const c = state.blocFocusColorMap.get(id);
    if (c === COLORS.WAR_DIRECT) hasWar = true;
    else if (c === COLORS.ALLY_DIRECT) hasAlly = true;
    else if (c === COLORS.DEFENSIVE_PACT) hasDef = true;
  }
  if (hasWar) return COLORS.WAR_DIRECT;
  if (hasAlly) return COLORS.ALLY_DIRECT;
  if (hasDef) return COLORS.DEFENSIVE_PACT;
  return THEMES[state.theme].NEUTRAL_UNSELECTED;
}

// spostati verticalmente in step crescenti; se non si trova alcuna
// posizione libera, la label viene saltata piuttosto che disegnata
// sovrapposta e illeggibile.
function _drawBlocLabels(ctx, W, H) {
  const bboxes = [];
  // WarEra+: in anteprima Alliance Builder si disegnano i nomi dei blocchi
  // costruiti (stessa forma di externalBlocsInfo: name, color, labelLng,
  // labelLat, memberCount), non quelli delle alleanze vere.
  const blocList = state.timeMachineBlocs || (state.builderPreview ? state.builderPreview.blocs : state.externalBlocsInfo);
  if (!blocList.length) return bboxes;
  const zoom = state.map.getZoom();
  // Prima 28-56px: su schermi piccoli restavano solo 3-4 nomi giganti.
  // Ora la dimensione parte piu' bassa e scala col viewport.
  const vwScale = Math.min(1, Math.max(0.6, W / 1200));
  const fontSize = Math.max(16, Math.min(40, 22 * (1 + (zoom - 2) * 0.18)) * vwScale);
  const blocFont = `bold ${fontSize}px "JetBrains Mono", monospace`;
  ctx.font = blocFont;
  // WarEra+: il nome sta CENTRATO sul suo punto, come il riquadro con cui si
  // evitano le sovrapposizioni: senza, partiva dal punto verso destra e finiva
  // addosso ai nomi delle nazioni accanto.
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const MARGIN = Math.round(fontSize * 0.5);

  function intersects(a, b) {
    return !(b.xMin > a.xMax || b.xMax < a.xMin || b.yMin > a.yMax || b.yMax < a.yMin);
  }

  function makeBox(x, y, w) {
    return { xMin: x - w / 2 - MARGIN, xMax: x + w / 2 + MARGIN, yMin: y - fontSize / 2 - MARGIN, yMax: y + fontSize / 2 + MARGIN };
  }

  // Priorità ai blocchi con più membri: quelli piccoli, in caso di conflitto,
  // sono quelli che vengono spostati o eventualmente saltati.
  const sortedBlocs = [...blocList].sort((a, b) => (b.memberCount || 0) - (a.memberCount || 0));

  // Offset verticali da provare in caso di sovrapposizione, in ordine crescente
  const OFFSETS = [0, fontSize * 1.3, -fontSize * 1.3, fontSize * 2.6, -fontSize * 2.6, fontSize * 3.9, -fontSize * 3.9];

  for (const bloc of sortedBlocs) {
    if (bloc.labelLng === null || bloc.labelLat === null) continue;
    const basePt = state.map.project([bloc.labelLng, bloc.labelLat]);
    if (basePt.x < -100 || basePt.x > W + 100 || basePt.y < -60 || basePt.y > H + 60) continue;

    const textWidth = _measure(ctx, bloc.name, blocFont);

    let placed = false;
    let finalPt = basePt;
    let finalBox = null;

    for (const dy of OFFSETS) {
      const candidatePt = { x: basePt.x, y: basePt.y + dy };
      const candidateBox = makeBox(candidatePt.x, candidatePt.y, textWidth);
      if (bboxes.some(b => intersects(candidateBox, b))) continue;
      finalPt = candidatePt;
      finalBox = candidateBox;
      placed = true;
      break;
    }

    // Se nessuna posizione è libera, salta il disegno di questa label
    // (evita comunque di sovrapporsi illeggibilmente ad un'altra)
    if (!placed) continue;

    bboxes.push(finalBox);

    // WarEra+ perf: shadowBlur tolto, vedi nota in _drawBlocLabels caller
    // sopra (drawLabels, sezione nome nazione) sul perché.
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 4;
    ctx.strokeText(bloc.name, finalPt.x, finalPt.y);
    ctx.fillStyle = _getBlocLabelColor(bloc);
    ctx.fillText(bloc.name, finalPt.x, finalPt.y);
  }
  return bboxes;
}

// ==================== ORIGINAL LABELS ====================
export function buildOriginalLabels() {
  if (!state.baseGeoJSON || !state.labelsData.length) return;

  const regionIndex = [];
  state.baseGeoJSON.features.forEach(f => {
    const initId = f.properties?.initialCountryId;
    if (!initId) return;
    const coords = flattenCoords(f.geometry);
    if (!coords.length) return;
    let minLng = Infinity, maxLng = -Infinity, minLat = Infinity, maxLat = -Infinity;
    coords.forEach(c => { minLng = Math.min(minLng, c[0]); maxLng = Math.max(maxLng, c[0]); minLat = Math.min(minLat, c[1]); maxLat = Math.max(maxLat, c[1]); });
    regionIndex.push({ initId, minLng, maxLng, minLat, maxLat, geometry: f.geometry, numCoords: coords.length });
  });

  function pointInPolygon(point, polygon) {
    const x = point[0],
      y = point[1];
    let inside = false;

    function processRing(ring) {
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = ring[i][0],
          yi = ring[i][1],
          xj = ring[j][0],
          yj = ring[j][1];
        const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
    }
    if (polygon.type === 'Polygon') processRing(polygon.coordinates[0]);
    else if (polygon.type === 'MultiPolygon') polygon.coordinates.forEach(poly => processRing(poly[0]));
    return inside;
  }

  const capitalMap = new Map();
  state.labelsData.forEach(label => {
    const coords = label.coordinates;
    if (!coords) return;
    for (const region of regionIndex) {
      if (coords[0] >= region.minLng && coords[0] <= region.maxLng && coords[1] >= region.minLat && coords[1] <= region.maxLat) {
        if (pointInPolygon(coords, region.geometry)) {
          const flagSize = label.properties.flagSize || 0;
          const existing = capitalMap.get(region.initId);
          if (!existing || flagSize > (existing.flagSize || 0)) capitalMap.set(region.initId, { coordinates: coords, flagSize, label });
          break;
        }
      }
    }
  });

  const centroidMap = new Map();
  regionIndex.forEach(region => {
    if (capitalMap.has(region.initId)) return;
    const best = centroidMap.get(region.initId);
    if (!best || region.numCoords > best.numCoords) {
      const coords = flattenCoords(region.geometry);
      let sumLng = 0,
        sumLat = 0;
      coords.forEach(c => { sumLng += c[0];
        sumLat += c[1]; });
      centroidMap.set(region.initId, { center: [sumLng / coords.length, sumLat / coords.length], numCoords: region.numCoords });
    }
  });

  state.originalLabelsData = [];
  capitalMap.forEach((data, initId) => {
    const nation = state.nationMap.get(initId);
    const lbl = data.label;
    state.originalLabelsData.push({
      coordinates: data.coordinates,
      properties: {
        countryId: initId,
        countryName: nation ? nation.name : lbl.properties.countryName,
        countryCode: (nation ? nation.code : lbl.properties.countryCode || '').toLowerCase(),
        flagSize: lbl.properties.flagSize,
        textSize: lbl.properties.textSize,
        textColor: lbl.properties.textColor,
        strokeColor: state.nationBaseColorMap.get(initId) || COLORS.DEFAULT_LAND,
      },
    });
  });
  centroidMap.forEach((data, initId) => {
    const nation = state.nationMap.get(initId);
    if (!nation) return;
    state.originalLabelsData.push({
      coordinates: data.center,
      properties: {
        countryId: initId,
        countryName: nation.name,
        countryCode: (nation.code || '').toLowerCase(),
        flagSize: 0.2,
        textSize: 10,
        textColor: '#cccccc',
        strokeColor: state.nationBaseColorMap.get(initId) || COLORS.DEFAULT_LAND,
      },
    });
  });
}