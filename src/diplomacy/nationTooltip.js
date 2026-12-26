import { state } from './state.js';
import { blocTipHtml, nationTipHtml } from './nationTipContent.js';
import * as topojson from 'topojson-client';

// URL del tool esterno "PoliticalView". Se il formato del parametro cambia,
// aggiorna solo questa riga.
const POLITICAL_VIEW_BASE_URL = 'https://francescoparadiso.github.io/PoliticalView/';

let hoverSuppressed = false;

// ==================== EVIDENZIAZIONE CONFINE AL HOVER ====================
// WarEra+: nella vista diplomatica di default, passare il mouse su una
// nazione "aumenta la traccia bianca sui confini" — un layer linea in più
// sopra ai confini normali (LYR_BORDER, bianchi ma sottili),
// ricalcolato al volo sul solo paese sotto al cursore. Nessuna modifica ai
// layer esistenti: si somma sopra, si toglie svuotando i dati.
//
// PRIMA filtrava SRC_REGIONS (un poligono PER REGIONE, non per nazione) sul
// countryId sotto cursore: un layer 'line' disegna il contorno di OGNI
// poligono che passa il filtro, comprese le linee interne condivise fra
// regioni della STESSA nazione — quindi evidenziava anche i confini
// regionali interni insieme a quello nazionale esterno (bug segnalato).
// Fix: stessa tecnica già usata in map.js per bordersMesh/originalBordersMesh
// (vedi setupMapLayers) — topojson.mesh con un filtro che tiene solo gli
// archi dove ESATTAMENTE un lato appartiene alla nazione sotto cursore
// (confine con un'altra nazione, o costa — mai un arco interno dove
// entrambi i lati sono della stessa nazione).
const LYR_HOVER_BORDER = 'wp-hover-border';
const SRC_HOVER_BORDER = 'wp-hover-border-src';
const EMPTY_FC = { type: 'FeatureCollection', features: [] };

function _initHoverBorderLayer(map) {
  if (!map.getSource(SRC_HOVER_BORDER)) {
    map.addSource(SRC_HOVER_BORDER, { type: 'geojson', data: EMPTY_FC });
  }
  if (!map.getLayer(LYR_HOVER_BORDER)) {
    map.addLayer({
      id: LYR_HOVER_BORDER, type: 'line', source: SRC_HOVER_BORDER,
      paint: { 'line-color': '#ffffff', 'line-width': 3.2, 'line-opacity': 0.95, 'line-blur': 0.3 },
    });
  }
}

// Cache sull'ultimo paese/campo processato: mousemove spara in continuazione
// mentre il cursore resta sulla stessa nazione, non serve ricalcolare la
// mesh (più pesante di un semplice setFilter) ad ogni pixel di movimento.
let _lastNid = null;
let _lastField = null;

/** WarEra+ 2026-12-24 — una riga dei pannelli a destra accende sulla mappa ciò
 *  di cui parla: una nazione, una regione sola o un'intera alleanza. Senza
 *  argomenti si spegne. Il mouse sulla mappa poi riprende da sé. */
export function highlightOnMap({ nations = null, region = null } = {}) {
  const src = state.map?.getSource(SRC_HOVER_BORDER);
  const topoData = state.mapDataGlobal?.map;
  if (!src || !topoData) return;
  _lastNid = null; _lastField = null;
  if (!region && !nations?.length) { src.setData(EMPTY_FC); return; }
  const field = state.mapSource === 'original' ? 'initialCountryId' : 'countryId';
  const set = new Set(nations || []);
  const inside = g => (region ? (g.id ?? g.properties.id ?? g.properties.regionId) === region : set.has(g.properties[field]));
  const mesh = topojson.mesh(topoData, topoData.objects.regions, (a, b) => (a === b ? inside(a) : inside(a) !== inside(b)));
  src.setData({ type: 'Feature', properties: {}, geometry: mesh });
  _lastNid = '';   // il prossimo passaggio sulla mappa ridisegna o spegne
}

function _setHoverBorder(map, nid) {
  const src = map.getSource(SRC_HOVER_BORDER);
  if (!src) return;
  // WarEra+: prima l'evidenziazione era limitata alla sola vista
  // diplomatica ("le altre modalità hanno già le loro logiche di colore").
  // Vale in TUTTE le viste, su richiesta: il contorno bianco al passaggio
  // del mouse serve a capire dove finisce una nazione, e nelle viste a
  // scala di colore (popolazione, danni, alleanze) serve anzi di più,
  // perché lì nazioni vicine possono avere la stessa identica tinta.
  if (!nid) {
    if (_lastNid !== null) { _lastNid = null; src.setData(EMPTY_FC); }
    return;
  }
  const field = state.mapSource === 'original' ? 'initialCountryId' : 'countryId';
  if (nid === _lastNid && field === _lastField) return;
  _lastNid = nid;
  _lastField = field;

  const topoData = state.mapDataGlobal?.map;
  if (!topoData) return;
  const mesh = topojson.mesh(topoData, topoData.objects.regions, (a, b) => {
    // ATTENZIONE: topojson-client NON chiama mai questo filtro con `b`
    // undefined. Per un arco di COSTA (non condiviso con nessun'altra
    // regione — usato una sola volta) chiama filter(a, a): stesso oggetto
    // due volte, non (a, undefined) come ci si aspetterebbe (vedi
    // node_modules/topojson-client/src/mesh.js: extractArcs usa
    // `geoms[0].g, geoms[geoms.length-1].g`, che con un solo "uso"
    // dell'arco sono lo STESSO elemento). Con `a === b` sempre vero,
    // `aIn !== bIn` dava sempre false e la costa spariva SEMPRE
    // dall'evidenziazione hover, qualunque fosse la nazione sotto cursore
    // (bug segnalato: "l'hover non illumina la coastline"). Va quindi
    // trattata a parte: un arco non condiviso fa parte del confine esterno
    // della nazione sotto cursore se quella singola regione è sua.
    const aIn = a.properties[field] === nid;
    if (a === b) return aIn;
    const bIn = b.properties[field] === nid;
    return aIn !== bIn; // esattamente un lato è la nazione sotto cursore
  });
  src.setData({ type: 'Feature', properties: {}, geometry: mesh });
}

// ==================== HELPERS ====================
function getTooltipEl() {
  let el = document.getElementById('nation-tooltip');
  if (!el) {
    el = document.createElement('div');
    el.id = 'nation-tooltip';
    el.className = 'nation-tooltip';
    document.body.appendChild(el);
  }
  return el;
}

/** Posizionamento "pinnato": in basso al centro, largo quanto sta nella
 *  viewport, scrollabile e cliccabile. Estratto da show() perché lo usa
 *  anche il tooltip alleanza qui sotto — è la stessa scatola. */
function _pinTooltip(tooltip) {
  // Chiude il tooltip battaglia, che occupa la stessa area in basso al
  // centro con z-index piu' alto e ruberebbe i click (es. il link
  // "View Political Situation" apriva invece una battaglia).
  import('./battleMarkers.js').then(m => m.hideBattleTooltip());
  tooltip.style.zIndex = '9500';
  tooltip.classList.add('pinned');
  tooltip.style.left = '50%';
  tooltip.style.top = 'auto';
  tooltip.style.setProperty(
    'bottom',
    `calc(${window.innerWidth <= 768 ? 'var(--wp-mbottom-h, 58px) + 8px' : '55px'} + env(safe-area-inset-bottom, 0px))`,
    'important'
  );
  tooltip.style.transform = 'translateX(-50%)';
  // La classe CSS '.nation-tooltip' puo' avere una larghezza fissa pensata
  // per desktop: su schermi stretti spingeva il box oltre il bordo della
  // viewport (o lo tagliava), rompendo completamente il layout su mobile.
  // Qui la larghezza viene sempre vincolata alla viewport reale, e in
  // altezza si aggiunge scroll invece di traboccare fuori schermo quando
  // il contenuto (specie con la sezione battle-heatmap) e' troppo alto
  // per un telefono in orizzontale.
  tooltip.style.setProperty('width', 'min(400px, calc(100vw - 24px))', 'important');
  tooltip.style.setProperty('max-width', 'calc(100vw - 24px)', 'important');
  tooltip.style.setProperty('box-sizing', 'border-box', 'important');
  tooltip.style.setProperty('max-height', 'calc(100vh - 90px)', 'important');
  tooltip.style.setProperty('overflow-y', 'auto', 'important');
  tooltip.style.setProperty('-webkit-overflow-scrolling', 'touch', 'important');
  // Pinnato: deve essere cliccabile (link "View Political Situation",
  // bottone di chiusura implicito via click-fuori gestito altrove).
  tooltip.style.pointerEvents = 'auto';
}

/* ══════════════════════════════════════════════════════════════
   TOOLTIP ALLEANZA (WarEra+)
   ------------------------------------------------------------------
   In modalità 'blocs' il click su una nazione seleziona il BLOCCO, non la
   nazione: il tooltip nazione che compariva lì raccontava quindi una cosa
   diversa da quella selezionata, e su mobile si sovrapponeva pure al
   pannello alleanza a schermo intero (segnalato dall'utente: "rende tutto
   molto confusionario").

   Qui c'è il suo sostituto: stessa scatola, stessi riquadri, ma i numeri
   sono quelli del blocco intero e l'unica azione è "Full Details", che apre
   il pannello alleanza (non Political View: in questa vista la nazione
   singola non c'entra).

   Su desktop non serve: lì il pannello alleanza è una sidebar che si apre
   da sola senza coprire la mappa, e ripetere gli stessi numeri in un
   tooltip sarebbe rumore. Vedi initNationTooltip.
   ══════════════════════════════════════════════════════════════ */
export function showBlocTooltip(allianceId) {
  const html = blocTipHtml(allianceId, { pinned: true });
  if (!html) return;
  const tooltip = getTooltipEl();
  tooltip.innerHTML = html;

  currentId = null;   // non è una nazione: il toggle "riclicco = chiudi" vale per il blocco, gestito da map.js
  isPinned = true;
  _pinTooltip(tooltip);
  requestAnimationFrame(() => tooltip.classList.add('visible'));
}

/** WarEra+ 2026-12-26 — lo stesso riquadro della mappa, sotto un nome scritto in una
 *  pagina (News → Giornale). Solo da guardare: `anchor` è l'elemento puntato. */
export function showTipFor(anchor, { country, region = null, alliance } = {}) {
  const nation = country && state.nationMap.get(country);
  const html = alliance ? blocTipHtml(alliance) : nation ? nationTipHtml(nation, region) : '';
  if (!html) return hide();
  const tip = getTooltipEl();
  tip.classList.remove('pinned');
  tip.innerHTML = html;
  tip.style.cssText = 'z-index:9500 !important;pointer-events:none;bottom:auto;transform:none';
  currentId = null; isPinned = false;
  // Un nome che va a capo ha due riquadri: vale il primo, non la scatola che li abbraccia.
  const r = anchor.getClientRects()[0] || anchor.getBoundingClientRect();
  const w = tip.offsetWidth, h = tip.offsetHeight;
  const sotto = r.bottom + 8 + h <= window.innerHeight - 8;
  tip.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - w - 8))}px`;
  tip.style.top = `${Math.max(8, sotto ? r.bottom + 8 : r.top - 8 - h)}px`;
  requestAnimationFrame(() => tip.classList.add('visible'));
}

// ==================== STATE & LOGIC ====================
let currentId = null;
let isPinned = false;
let hoverTimer = null;

let currentRegion = null;

/** Accanto al cursore, dal lato dove ci sta. */
function _place(tooltip, x, y) {
  const w = tooltip.offsetWidth, h = tooltip.offsetHeight;
  // Il pannello della vista aperto a destra fa da bordo: si legge anche lui.
  const panel = document.querySelector('#wp-country-panel.open');
  const edge = panel ? panel.getBoundingClientRect().left : window.innerWidth;
  let left = x + 20, top = y + 15;
  if (left + w > edge - 12) left = x - w - 20;
  if (top + h > window.innerHeight - 16) top = y - h - 15;
  // Alto quanto lo schermo o quasi: meglio addosso al bordo che tagliato.
  tooltip.style.left = `${Math.max(8, left)}px`;
  tooltip.style.top = `${Math.max(8, Math.min(top, window.innerHeight - h - 8))}px`;
}

function show(nationId, x, y, pinned = false, regionId = null) {
  if (!nationId) return;
  // WarEra+: su mobile il tooltip torna a essere l'unica cosa che si apre
  // al click (vedi countryPanel.js — il pannello a schermo intero non si
  // apre più in automatico lì, solo dal bottone "Full Details" qui dentro,
  // vedi buildContent). Un primo tentativo sopprimeva del tutto il tooltip
  // su mobile per evitare la duplicazione con il pannello, ma così facendo
  // la mappa/diplomazia restava nascosta dietro al pannello a tutto
  // schermo finché non lo si chiudeva — feedback dell'utente: preferibile
  // il tooltip leggero (mappa visibile sotto) con un'azione esplicita per
  // i dettagli estesi, invece del pannello sempre aperto in automatico.
  const isMobile = window.innerWidth <= 768 || 'ontouchstart' in window;
  const nation = state.nationMap.get(nationId);
  if (!nation) return;

  const tooltip = getTooltipEl();

  if (pinned && currentId && nationId !== currentId) {
    tooltip.classList.remove('visible');
    void tooltip.offsetWidth;
  }

  // Vista Alleanze: colore e clic sono del blocco, quindi anche il riquadro.
  const bloc = state.coloringMode === 'blocs' ? [...(state.nationAlliancesMap.get(nationId) || [])][0] : null;
  tooltip.innerHTML = bloc ? blocTipHtml(bloc) : nationTipHtml(nation, regionId, {
    pinned: pinned || isMobile,
    politicalUrl: `${POLITICAL_VIEW_BASE_URL}?country=${encodeURIComponent(nation._id)}`,
  });
  currentId = nationId;
  currentRegion = regionId;
  isPinned = pinned;

  if (pinned || isMobile) {
    _pinTooltip(tooltip);
  } else {
    tooltip.style.zIndex = '';
    tooltip.classList.remove('pinned');
    // BUG: hover (non pinnato) segue il mouse e puo' finire proprio sopra un
    // marker battaglia mentre ci si avvicina per cliccarlo. Senza questo, il
    // click colpiva il tooltip nazione invece del marker sottostante: il
    // marker non riceveva mai il click (restava "non pinnato") e il click,
    // arrivato al document su un target che non e' ne' il pannello ne'
    // .battle-marker, faceva scattare l'handler "click fuori" di
    // battleMarkers.js chiudendo un eventuale tooltip battaglia gia' aperto —
    // da qui l'effetto "si incastra con la nation tooltip". In hover il
    // tooltip nazione non ha bisogno di essere cliccabile (nessun link/azione
    // qui dentro), quindi lo si rende trasparente ai click.
    tooltip.style.pointerEvents = 'none';
    _place(tooltip, x, y);
    tooltip.style.bottom = 'auto';
    tooltip.style.transform = 'none';
  }

  requestAnimationFrame(() => tooltip.classList.add('visible'));
}

export function hide() {
  const tooltip = document.getElementById('nation-tooltip');
  if (tooltip) {
    tooltip.classList.remove('visible');
    // Stesso motivo del fix in show(): senza azzerarlo qui, un tooltip
    // uscito da uno stato pinnato (pointer-events:auto) restava cliccabile
    // anche da nascosto/in transizione, potendo di nuovo intercettare un
    // click destinato a un marker battaglia sottostante.
    tooltip.style.pointerEvents = 'none';
  }
  currentId = null;
  currentRegion = null;
  isPinned = false;
}

function _getCoords(e) {
  if (e.originalEvent?.clientX != null) {
    return { x: e.originalEvent.clientX, y: e.originalEvent.clientY };
  }
  if (e.point?.x != null) {
    return { x: e.point.x, y: e.point.y };
  }
  return { x: window.innerWidth / 2, y: window.innerHeight / 2 };
}

// ==================== INIT ====================
export function initNationTooltip(map) {
  const layerId = 'regions-fill';

  function _extractId(e) {
    if (!e.features?.[0]) return null;
    const props = e.features[0].properties;
    return state.mapSource === 'original' ? props.initialCountryId : props.countryId;
  }

  // Evidenziazione bordo al hover — indipendente dallo stato pinned/
  // suppressed del tooltip (deve "funzionare sempre" mentre il mouse è
  // sopra una nazione, non solo quando il tooltip stesso è attivo).
  _initHoverBorderLayer(map);
  map.on('mouseenter', layerId, (e) => _setHoverBorder(map, _extractId(e)));
  map.on('mousemove', layerId, (e) => _setHoverBorder(map, _extractId(e)));
  map.on('mouseleave', layerId, () => _setHoverBorder(map, null));

  /* WarEra+ 2026-12-24 — un gestore solo per entrare e muoversi. Il riquadro
     aspetta un attimo prima di comparire (attraversare la mappa non lo fa
     lampeggiare a ogni confine) e poi segue nazione E regione sotto il mouse.
     Con una battaglia aperta tace: coprirebbe la regione contesa, e i numeri
     li ha già il pannello. In anteprima di Alliance Builder i blocchi sono
     inventati e non c'è niente di vero da dire. */
  const SHOW_AFTER_MS = 110;
  let at = null, quietOn = null;   // quietOn: nazione appena cliccata, il pannello la racconta già
  const mute = () => isPinned || hoverSuppressed || map.isMoving() || state.coloringMode === 'battleHeatmap'
    || (state.coloringMode === 'blocs' && state.builderPreview);
  const hover = (e) => {
    clearTimeout(leaveTimer);
    if (mute()) return;
    const nid = _extractId(e), rid = e.features[0]?.properties.regionId || null;
    if (!nid || nid === quietOn) { if (currentId) hide(); return; }
    quietOn = null;
    at = { nid, rid, x: e.originalEvent.clientX, y: e.originalEvent.clientY };
    if (currentId) {
      if (nid !== currentId || rid !== currentRegion) show(nid, at.x, at.y, false, rid);
      else _place(getTooltipEl(), at.x, at.y);
      return;
    }
    hoverTimer ||= setTimeout(() => {
      hoverTimer = null;
      if (at && !mute()) show(at.nid, at.x, at.y, false, at.rid);
    }, SHOW_AFTER_MS);
  };
  let leaveTimer = null;
  const drop = () => { at = null; clearTimeout(hoverTimer); hoverTimer = null; };
  map.on('mouseenter', layerId, hover);
  map.on('mousemove', layerId, hover);
  map.on('mouseleave', layerId, () => {
    drop();
    quietOn = null;
    leaveTimer = setTimeout(() => { if (!isPinned) hide(); }, 60);
  });
  // Trascinando o zoomando il riquadro resterebbe fermo sopra un'altra nazione.
  map.on('movestart', () => { drop(); if (!isPinned) hide(); });

  map.on('click', layerId, (e) => {
    // WarEra+: stesso guard di map.js:_onRegionClick e countryPanel.js —
    // mentre la time machine è aperta, il click mostra il proprietario
    // storico (src/app/timeMachine.js), non il tooltip "pinnato" con dati
    // live (popolazione/ricchezza/guerre di OGGI, fuorvianti su un'epoca
    // passata). Terzo listener indipendente sullo stesso layer/evento,
    // stesso motivo per cui va ripetuto invece di centralizzato.
    if (state.timeMachineActive) return;
    // In modalità alleanze il tooltip nazione non compare affatto: al suo
    // posto, su mobile, quello del blocco selezionato — che è quello che il
    // click ha davvero selezionato. Su desktop nemmeno quello: lì il
    // pannello alleanza si apre da solo come sidebar e direbbe le stesse
    // cose (vedi map.js:_onRegionClick).
    if (state.coloringMode === 'blocs') { if (!isPinned) hide(); return; }
    // WarEra+: in vista Migrazioni il click accende le frecce; un tooltip
    // fissato ci finirebbe sopra (su telefono le coprirebbe quasi tutte).
    if (state.coloringMode === 'migration' || state.coloringMode === 'funding') return;
    const nid = _extractId(e);
    if (!nid) return;

    // WarEra+ (feedback utente: "su portatile se clicco una nazione apre
    // tutta questa roba"): su desktop lo stesso click apre già il pannello
    // laterale (countryPanel.js, stesse guardie e stessa soglia mobile),
    // che dice le stesse cose del tooltip e anche di più. Fissare ANCHE il
    // tooltip era un doppione piantato in mezzo alla mappa: si chiude e
    // basta. Su mobile resta com'era — lì il tooltip è l'unica cosa che si
    // apre, col bottone "Full Details".
    const isMobile = window.innerWidth <= 768 || 'ontouchstart' in window;
    if (!isMobile) {
      hide();
      drop();
      quietOn = nid;
      return;
    }

    if (currentId === nid && isPinned) {
      hide();
      hoverSuppressed = true;
      const reenable = () => {
        hoverSuppressed = false;
        document.removeEventListener('mousemove', reenable, { capture: true });
      };
      document.addEventListener('mousemove', reenable, { once: true, capture: true });
      return;
    }
    const coords = _getCoords(e);
    show(nid, coords.x, coords.y, true, e.features[0].properties.regionId || null);
  });

  document.addEventListener('click', (e) => {
    // WarEra+ hook: se il bottone "View Political Situation" viene
    // cliccato, prova ad aprire l'overlay in-app invece della scheda
    // esterna. Se il modulo non esiste (es. Diplomacy eseguita standalone
    // fuori da WarEra+), l'import fallisce silenziosamente e il link
    // segue il suo comportamento originale (href + target="_blank").
    const politicalBtn = e.target.closest('.nt-political-btn');
    if (politicalBtn) {
      // BUG FIX (segnalato dall'utente: "riporta in una nuova scheda al
      // vecchio tool"): preventDefault stava DENTRO il .then() dell'import
      // dinamico, cioè in un turno successivo — quando ci arrivava, il
      // browser aveva già seguito l'href verso PoliticalView esterno. Va
      // chiamato SUBITO, in modo sincrono, e l'href resta solo come
      // fallback se l'overlay non è disponibile (import fallito).
      e.preventDefault();
      import('../app/politicalOverlay.js')
        .then(m => m.openPoliticalView(politicalBtn.dataset.countryId, politicalBtn.dataset.countryName))
        .catch(() => { window.open(politicalBtn.href, '_blank', 'noopener'); });
      return;
    }
    // WarEra+: bottone "Full Details" (solo mobile, vedi buildContent) —
    // apre lo stesso pannello laterale che su desktop si apre in
    // automatico al click (countryPanel.js). Import dinamico per lo stesso
    // motivo del blocco sopra: nessuna dipendenza diretta da un modulo
    // "superiore" nella gerarchia shell da un file di Diplomacy invariato.
    // Gemello del precedente per il tooltip alleanza: apre il pannello del
    // blocco invece di quello della nazione.
    const blocBtn = e.target.closest('.nt-bloc-details-btn');
    if (blocBtn) {
      import('../panel/countryPanel.js')
        .then(m => m.selectBlocInPanel(blocBtn.dataset.blocId))
        .catch(() => {});
      hide();
      return;
    }
    const expandBtn = e.target.closest('.nt-expand-btn');
    if (expandBtn) {
      import('../panel/countryPanel.js')
        .then(m => m.selectNationInPanel(expandBtn.dataset.countryId))
        .catch(() => {});
      hide();
      hoverSuppressed = true;
      const enableHover = () => {
        hoverSuppressed = false;
        document.removeEventListener('mousemove', enableHover);
      };
      document.addEventListener('mousemove', enableHover, { once: true });
      return;
    }
    if (isPinned && !e.target.closest('#nation-tooltip')) {
      hide();
      hoverSuppressed = true;
      const enableHover = () => {
        hoverSuppressed = false;
        document.removeEventListener('mousemove', enableHover);
      };
      document.addEventListener('mousemove', enableHover, { once: true });
    }
  }, true);
}