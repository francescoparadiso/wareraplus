/* ══════════════════════════════════════════════════════════════
   WarEra+ — Time machine
   ------------------------------------------------------------------
   Riporta la mappa a un istante passato: di chi erano le regioni, chi era
   in guerra o alleato con chi, che battaglie erano aperte, chi era
   presidente. Dal 2026-12-24 è una vista della mappa come le altre, non
   più una seconda mappa con riquadri suoi (richiesta dell'utente: «è
   lenta, bloccata, arriva in ritardo… sembra una cosa a parte»):

   · stessa mappa, stesso punto, stessi nomi e bordi  → timeMachineMap.js
   · storico tutto in memoria, si va avanti e indietro senza rete
                                                      → timeMachineHistory.js
   · il pannello a destra delle altre viste           → timeMachinePanel.js
   · guerre, patti e battaglie giorno per giorno      → timeMachineDay.js
   · la mappa per alleanze e il loro andamento        → timeMachineBlocs.js
   Questo file tiene insieme i pezzi: barra in basso, riproduzione,
   tastiera, nazione selezionata, link ?tm=.

   ── COSA SI RIFÀ A OGNI FOTOGRAMMA ─────────────────────────────────
   _show(ts) è l'unica strada per cambiare istante (riproduzione,
   trascinamento, tasti, date). Subito, a ogni fotogramma: le regioni
   passate di mano, la posizione della barra, l'ora. Il resto (nomi,
   classifica, battaglie) al massimo ogni SIDE_MS mentre ci si muove, e di
   sicuro quando ci si ferma.

   ── ENTRARE E USCIRE ───────────────────────────────────────────────
   Entrando si passa alla vista Diplomazia (le altre viste raccontano
   oggi), e uscendo si torna a quella di prima. Se era selezionata una
   nazione si continua a guardare lei, in tutti e due i sensi. Scegliere
   un'altra vista dal menù esce dalla time machine (map.js:
   state.timeMachineExit).

   Resta fuori ciò che nel tempo non è mai stato salvato: popolazione,
   sviluppo o ricchezza di una regione sarebbero i valori di OGGI.
   ══════════════════════════════════════════════════════════════ */

import maplibregl from 'maplibre-gl';
import { state } from '../diplomacy/state.js';
import { COLORS } from '../diplomacy/config.js';
import { escapeHtml, showToast } from '../diplomacy/utils.js';
import { renderMap } from '../diplomacy/map.js';
import { BORDER_COLORS } from '../diplomacy/borderStyle.js';
import { hide as hideNationTooltip } from '../diplomacy/nationTooltip.js';
import { pauseBattleMarkersPolling, resumeBattleMarkersPolling } from '../diplomacy/main.js';
import { pauseShipAnimation as pauseShipsDark, resumeShipAnimation as resumeShipsDark } from '../diplomacy/oceanBackground.js';
import { pauseShipAnimation as pauseShipsAntique, resumeShipAnimation as resumeShipsAntique } from '../diplomacy/antiqueTheme.js';
import { closePanel, getCurrentNationId, selectNationInPanel } from '../panel/countryPanel.js';
import { fetchPresidents } from '../political/plusApi.js';
import { trackEvent } from '../shared/analytics.js';
import { t, getLang } from '../shared/i18n.js';
import { pushBack, dropBack } from './backNav.js';
import {
  DAY_MS, loadHistory, moveTo, currentOwners, historyRange, eventsPerDay, neighbourEvent, ownedSince, netChange,
} from './timeMachineHistory.js';
import {
  activateTimeMachineMap, deactivateTimeMachineMap, paintOwners, repaintAll, setRelations, setTimeMachineFocus,
  setGroupColors, setGroupNames, updateLabels, captureFrame, settleFronts, TM_LYR_FILL,
} from './timeMachineMap.js';
import { ensurePanel, refreshPanelTexts, renderNation, renderOverview, showPanel, panelIsOpen } from './timeMachinePanel.js';
import { blocNameAt } from './timeMachineAlliances.js';
import { blocOf, eraAt, groupColorsAt, groupsAt, resetBlocs } from './timeMachineBlocs.js';
import { dayKey, fetchDay, cachedDay, fuoriPortata } from './timeMachineDay.js';
import { loadAllianceHistory, allianceHistoryReady, alliancesAt, blocIdAt } from './timeMachineAlliances.js';
import { animateAlliances, clearFlashes, MAX_SPAN_MS } from './timeMachineFlashes.js';
import { animationsOn } from '../shared/motion.js';
import { setTimeMachineLinks, clearTimeMachineLinks } from './timeMachineLinks.js';
import { setTimeMachineBattles, clearTimeMachineBattles } from './timeMachineBattles.js';
import { tmT } from './timeMachineI18n.js';

// Giorni di gioco al secondo. ¼x è la partenza: il tempo perché il lampo di
// una conquista finisca prima della successiva (richiesta dell'utente).
const SPEEDS = [0.1, 0.25, 0.5, 1, 2];
const speedLabel = s => (s === 0.25 ? '¼x' : s === 0.5 ? '½x' : `${s}x`);
const SIDE_MS = 200;           // ogni quanto si rifanno nomi e pannello in movimento
const LABELS_MS = 600;         // e i nomi, in riproduzione
const DAY_WAIT_MS = 150;       // quiete prima di chiedere un giorno, trascinando
const PREFETCH_DAYS = 3;       // giorni chiesti in anticipo durante la riproduzione
const WEEK_MS = 7 * DAY_MS;
const isMobile = () => window.innerWidth <= 768;

let _btn, _bar, _ui = {};
let _active = false;
let _session = 0;              // cambia a ogni apertura/chiusura: chi aspettava una fetch se ne accorge
let _ts = 0;
let _day = null;               // il giorno di gioco mostrato
let _prevMode = null;
let _focusId = null, _focusRegion = null;
let _view = 'nations', _bloc = null;   // vista «Alleanze» e alleanza aperta (timeMachineBlocs.js)
let _presidents;               // undefined = mai chiesti, null = non disponibili

// ==================== APRIRE E CHIUDERE ====================

export function initTimeMachine() {
  _btn = document.getElementById('wp-time-machine-btn');
  if (!_btn) return;
  _btn.addEventListener('click', () => (_active ? _close() : _open()));
  // Chi si avvicina al bottone sta per aprirla: lo storico parte ora.
  document.querySelectorAll('#wp-time-machine-btn, .wp-mb-timemachine').forEach(el =>
    el.addEventListener('pointerenter', () => loadHistory().catch(() => {}), { once: true }));
  window.addEventListener('wareraplus:langchange', () => {
    if (!_bar) return;
    _refreshTexts();
    refreshPanelTexts();
    if (_active && historyRange()) { _drawTrack(); _side(); }
  });
}

/** Link ?tm=<epoch ms>: apre già su quell'istante. */
export function openTimeMachineAt(ts) {
  if (!_active && Number.isFinite(ts)) _open(ts);
}

async function _open(initialTs) {
  if (_active || !state.baseGeoJSON || !state.map) return;
  const session = ++_session;
  _active = true;
  _btn.classList.add('wp-time-machine-btn-active');
  _buildBar();
  _bar.classList.add('open', 'is-loading');
  _bar.inert = false;
  document.body.classList.add('wp-tm-open');
  pushBack('tm', () => _close(), () => _active);
  // Da subito: chi cambia vista mentre lo storico arriva ha già rinunciato.
  state.timeMachineExit = () => _close({ restore: false });

  // Barra subito, mappa appena c'è lo storico (un paio di decimi).
  try { await loadHistory(); }
  catch (err) {
    console.warn('WarEra+ time machine: storico non disponibile:', err.message);
    if (session !== _session) return;
    showToast(t('tm_server_offline'), 'warning');
    trackEvent('data-unavailable', { source: 'time-machine' });
    _close();
    return;
  }
  if (session !== _session) return;

  const selected = state.selectedCountryId || getCurrentNationId();
  _prevMode = state.coloringMode;
  // Chi guardava la mappa per alleanze la ritrova; il link la può chiedere.
  _view = _prevMode === 'blocs' || new URL(window.location.href).searchParams.get('tmv') === 'blocs' ? 'blocs' : 'nations';
  _bloc = null;
  state.timeMachineExit = null;    // il passaggio a Diplomazia qui sotto è nostro
  if (_prevMode === 'battleHeatmap') {
    (await import('../diplomacy/battleHeatmap.js')).exitBattleHeatmap();
    _prevMode = 'diplomacy';
    if (session !== _session) return;
  } else if (_prevMode !== 'diplomacy') document.getElementById('mode-diplomacy')?.click();
  closePanel();
  hideNationTooltip();
  state.selectedCountryId = null;
  pauseShipsDark();
  pauseShipsAntique();
  pauseBattleMarkersPolling();

  state.timeMachineActive = true;
  state.timeMachineRender = _restyle;
  state.timeMachineExit = () => _close({ restore: false });
  state.timeMachineSelect = id => _setFocus(id);

  const { min, max } = historyRange();
  Object.assign(_ui.slider, { min, max });
  _ui.date.min = _dateValue(min);
  _ui.date.max = _dateValue(max);
  _bar.classList.remove('is-loading');
  _ts = Number.isFinite(initialTs) ? Math.min(Math.max(initialTs, min), max) : max;
  moveTo(_ts);
  _day = null;
  activateTimeMachineMap(currentOwners());
  ensurePanel({
    onFocus: id => _setFocus(id), onBack: () => _clearFocus(), onRefresh: () => _side(),
    // La ✕ chiude il pannello; dalla time machine si esce con «Torna a oggi».
    onClose: () => _togglePanel(false),
    onRegion: _flyToRegion,
    onView: _setView, onBloc: _setBloc, onGoTo: ts => _goTo(ts),
  });
  _togglePanel(!isMobile());
  _drawTrack();
  _show(_ts);

  const map = state.map;
  map.on('click', _onMapClick);
  map.on('mousemove', TM_LYR_FILL, _onHover);
  map.on('mouseleave', TM_LYR_FILL, _hideTip);
  document.addEventListener('keydown', _onKeydown);
  // La traccia cambia larghezza con la finestra, col pannello aperto o chiuso e mentre lo si allarga.
  _trackSize ||= new ResizeObserver(() => _drawTrack());
  _trackSize.observe(_ui.past);
  window.addEventListener('wareraplus:panel-resized', _onPanelResized);

  loadAllianceHistory().then(ok => { if (ok && session === _session) { _applyRelations(); _side(); } });
  if (selected && state.nationMap.has(selected)) _setFocus(selected);
  trackEvent('time-machine-open', { deepLink: Number.isFinite(initialTs) });
}

/** `restore`: falso quando si esce perché è stata scelta un'altra vista. */
function _close({ restore = true } = {}) {
  if (!_active) return;
  _session++;
  _stop();
  const wasDrawn = state.timeMachineActive;
  const focus = _focusId;
  _active = false;
  _btn.classList.remove('wp-time-machine-btn-active');
  _bar.classList.remove('open', 'is-loading');
  _bar.inert = true;
  document.body.classList.remove('wp-tm-open');
  dropBack('tm');
  _clearUrl();
  trackEvent('time-machine-close');
  state.timeMachineExit = null;
  if (!wasDrawn) return;          // chiusa mentre lo storico caricava

  clearTimeout(_sideTimer); _sideTimer = null;
  clearTimeout(_dayTimer);
  cancelAnimationFrame(_dragRaf); _dragRaf = 0;
  _hideTip();
  _focusId = _focusRegion = _bloc = null;
  clearFlashes();
  clearTimeMachineLinks();
  clearTimeMachineBattles();
  showPanel(false);
  const map = state.map;
  map.off('click', _onMapClick);
  map.off('mousemove', TM_LYR_FILL, _onHover);
  map.off('mouseleave', TM_LYR_FILL, _hideTip);
  document.removeEventListener('keydown', _onKeydown);
  _trackSize.disconnect();
  window.removeEventListener('wareraplus:panel-resized', _onPanelResized);

  state.timeMachineActive = false;
  state.timeMachineRender = state.timeMachineExit = state.timeMachineSelect = null;
  deactivateTimeMachineMap();
  resumeShipsDark();
  resumeShipsAntique();
  resumeBattleMarkersPolling();
  if (!restore) return;           // chi ha cambiato vista ridisegna da sé
  if (_prevMode && _prevMode !== 'diplomacy') { renderMap(); document.getElementById(`mode-${_prevMode}`)?.click(); return; }
  if (focus) state.selectedCountryId = focus;
  renderMap();
  if (focus && !isMobile()) selectNationInPanel(focus);
}

/** renderMap() mentre si è nel passato (tema, dati nuovi): si ridipinge
 *  l'istante mostrato, la mappa di oggi si rifà uscendo. */
function _restyle() {
  resetBlocs();          // i colori delle alleanze possono essere arrivati ora
  _paintGroups(cachedDay(_day));
  repaintAll();
  state.map.triggerRepaint();
  requestAnimationFrame(_drawTrack);   // le barre sono disegnate coi colori del tema
}

// ==================== UN ISTANTE ====================

let _sideTimer = null, _sideAt = 0, _labelsAt = 0;

/** Quanto ci mette un fronte ad attraversare una regione: piano quando il
 *  tempo va piano, più svelto quando corre, o resterebbe indietro. */
const _frontMs = () => (_playing ? Math.min(3000, Math.max(700, 1100 / Math.sqrt(Number(_ui.speed.value)))) : 1500);

/** `moving`: si sta ancora andando (riproduzione, trascinamento);
 *  `animate`: chi passa di mano si riempie poco a poco, dal confine. */
function _show(ts, { moving = false, animate = false } = {}) {
  const { min, max } = historyRange();
  const prev = _ts;
  _ts = Math.min(Math.max(ts, min), max);
  const touched = moveTo(_ts);
  const front = animate && _ts > prev && _ts - prev <= MAX_SPAN_MS && animationsOn();
  if (!front) settleFronts();
  if (touched.size) paintOwners(currentOwners(), touched, front ? _frontMs() : 0);
  if (animate && _ts > prev) animateAlliances(prev, _ts);
  else if (_ts < prev) clearFlashes();
  _updateBar(moving);

  const day = dayKey(_ts);
  if (day !== _day) { _day = day; _applyRelations(); _wantDay(moving && !_playing); }

  if (!moving) { _side(); return; }
  if (_sideTimer) return;
  _sideTimer = setTimeout(_side, Math.max(0, SIDE_MS - (performance.now() - _sideAt)));
}

/** Nomi, pannello, battaglie e legami dell'istante mostrato. */
function _side() {
  clearTimeout(_sideTimer);
  _sideTimer = null;
  if (!state.timeMachineActive) return;
  _sideAt = performance.now();
  const owners = currentOwners(), day = cachedDay(_day);
  // In riproduzione i nomi cambiano più di rado del resto: la dissolvenza di
  // uno deve finire prima che arrivi il successivo.
  const names = !_playing || _sideAt - _labelsAt > LABELS_MS;
  if (names) { _labelsAt = _sideAt; updateLabels(); }
  _paintGroups(day, names);
  _paintFocus(owners, day);
  setTimeMachineBattles(day?.battles || null, owners, _focusId);
  if (!panelIsOpen()) return;
  const change = netChange(_ts, WEEK_MS);
  if (_focusId) _renderFocus(owners, day, change);
  else renderOverview(_view, { ts: _ts, owners, change, day, dayKey: _day, bloc: _bloc });
}

// ==================== IL GIORNO ====================
// Guerre, patti e battaglie: una richiesta per giorno (~9 KB), tenuta per la
// sessione. In riproduzione si chiedono i giorni che stanno per arrivare,
// così quando il tempo ci passa sopra ci sono già.

let _dayTimer = null;
let _archiveFrom = null;       // primo giorno in archivio: prima non si chiede niente

function _askDay(day) {
  if (cachedDay(day) !== undefined || (_archiveFrom && day < _archiveFrom)) return;
  const session = _session;
  fetchDay(day).then(d => {
    if (d?.coverageFrom) _archiveFrom = Object.values(d.coverageFrom).filter(Boolean).sort()[0] || null;
    if (session === _session && day === _day) { _applyRelations(); _side(); }
  });
}

function _wantDay(wait) {
  clearTimeout(_dayTimer);
  if (wait) { _dayTimer = setTimeout(() => _askDay(_day), DAY_WAIT_MS); return; }
  _askDay(_day);
  if (_playing) for (let k = 1; k <= PREFETCH_DAYS; k++) if (_ts + k * DAY_MS <= historyRange().max) _askDay(dayKey(_ts + k * DAY_MS));
}

/** Il colore del confine fra due nazioni quel giorno, nello stesso ordine
 *  della mappa di oggi: nemico giurato, guerra, alleanza, patto. */
function _applyRelations() {
  if (!state.timeMachineActive) return;
  const day = cachedDay(_day), ts = _ts;
  const dip = day && !fuoriPortata(day, _day) ? day.diplomacy : null;
  // Il giorno sta arrivando: si tengono i confini di prima, un lampo grigio
  // sembrerebbe la pace nel mondo.
  if (day === undefined && !(_archiveFrom && _day < _archiveFrom)) return;
  const pairs = new Map();
  const allied = (a, b) => {
    if (!allianceHistoryReady()) return false;
    const bloc = blocIdAt(a, ts);
    if (bloc !== undefined) return Boolean(bloc) && bloc === blocIdAt(b, ts);
    if (!pairs.has(a)) pairs.set(a, new Set(alliancesAt(a, ts)?.alleati || []));
    return pairs.get(a).has(b);
  };
  setRelations((a, b) => {
    if (!a || !b) return null;
    const da = dip?.get(a), db = dip?.get(b);
    if (da?.sworn === b || db?.sworn === a) return BORDER_COLORS.SWORN_ENEMY;
    if (da?.wars.includes(b) || db?.wars.includes(a)) return BORDER_COLORS.WAR;
    if (allied(a, b)) return BORDER_COLORS.ALLIANCE;
    if (da?.pacts.includes(b) || db?.pacts.includes(a)) return BORDER_COLORS.DEFENSIVE_PACT;
    return null;
  });
}

// ==================== PER ALLEANZE ====================
// La mappa prende i colori delle alleanze di quell'istante; con un'alleanza
// aperta restano accese solo le sue nazioni e quelle con cui era in guerra.

function _paintGroups(day, names) {
  const on = _view === 'blocs' && allianceHistoryReady();
  // Con una nazione scelta la mappa parla di lei: i nomi tornano delle nazioni.
  if (names) setGroupNames(on && !_focusId ? groupsAt(_ts, _bloc) : null);
  if (!on) { setGroupColors(null); return; }
  setGroupColors(groupColorsAt(_ts, _bloc, day && !fuoriPortata(day, _day) ? day.diplomacy : null));
}

function _setView(view) {
  if (view === _view) return;
  _view = view;
  if (_bloc) _setBloc(null);
  else _side();
  _syncUrl(false);
  trackEvent('time-machine-view', { view });
}

function _setBloc(id) {
  _bloc = id;
  if (id) pushBack('tm/bloc', () => _setBloc(null), () => Boolean(_bloc));
  else dropBack('tm/bloc');
  if (!state.timeMachineActive) return;
  _side();
  document.getElementById('wp-tm-panel')?.scrollTo({ top: 0 });
}

// ==================== LA NAZIONE SELEZIONATA ====================

function _setFocus(id, regionId = null) {
  if (!state.nationMap.has(id)) return;
  _focusId = id;
  _focusRegion = regionId;
  trackEvent('time-machine-focus');
  // Indietro toglie prima la nazione, poi chiude la time machine.
  pushBack('tm/focus', _clearFocus, () => Boolean(_focusId));
  if (_presidents === undefined) {
    _presidents = null;
    fetchPresidents().then(d => { _presidents = d; if (d && _focusId) _side(); });
  }
  _side();
  document.getElementById('wp-tm-panel')?.scrollTo({ top: 0 });
}

function _clearFocus() {
  _focusId = _focusRegion = null;
  dropBack('tm/focus');
  if (state.timeMachineActive) _side();
}

const _allies = al => (al?.tipo === 'blocco' ? al.membri : al?.alleati) || [];

function _dipOf(day) {
  return day && !fuoriPortata(day, _day) ? day.diplomacy?.get(_focusId) || null : null;
}

function _paintFocus(owners, day) {
  if (!_focusId) { setTimeMachineFocus(null); clearTimeMachineLinks(); return; }
  if (day === undefined && state.timeMachineFocus?.self === _focusId && !(_archiveFrom && _day < _archiveFrom)) return;   // sta arrivando: restano i colori di ieri
  const al = alliancesAt(_focusId, _ts), dip = _dipOf(day);
  const focus = { self: _focusId, wars: dip?.wars, pacts: dip?.pacts, sworn: dip?.sworn };
  setTimeMachineFocus({ ...focus, allies: _allies(al), alliesColor: al?.tipo === 'blocco' ? BORDER_COLORS.ALLIANCE : COLORS.ALLY_DIRECT });
  // Gli archi solo da fermi: in riproduzione a parlare è il fronte.
  if (dip && !_playing) setTimeMachineLinks(focus, owners);
  else clearTimeMachineLinks();
}

/** Il presidente eletto più di recente prima di `ts`. */
function _presidentAt(id, ts) {
  let cur = null;
  for (const r of _presidents?.data?.[id] || []) { if (r[0] <= ts) cur = r; else break; }
  return cur && (_presidents.names?.[cur[1]] || `#${String(cur[1]).slice(-6)}`);
}

function _sinceText(regionId) {
  const since = ownedSince(regionId, _ts);
  const name = state.regionData?.[regionId]?.name;
  return since == null ? '' : `${name ? `${name} · ` : ''}${t('tm_since', { date: _fmtDay(since) })}`;
}

function _renderFocus(owners, day, change) {
  renderNation({
    id: _focusId, owners, change, day, dayKey: _day, dip: _dipOf(day),
    alliance: alliancesAt(_focusId, _ts), president: _presidentAt(_focusId, _ts),
    back: _view === 'blocs' ? (_bloc ? blocNameAt(_bloc, _ts) : tmT('blocs')) : '',
    since: _focusRegion && owners[_focusRegion] === _focusId ? _sinceText(_focusRegion) : '',
  });
}

// ==================== MAPPA: CLIC E PASSAGGIO DEL MOUSE ====================

function _regionAt(point) {
  return state.map.queryRenderedFeatures(point, { layers: [TM_LYR_FILL] })[0]?.properties?.regionId || null;
}

function _onMapClick(e) {
  const rid = _regionAt(e.point), owner = rid && currentOwners()[rid];
  // Per alleanze il primo clic apre l'alleanza; dentro all'alleanza, la nazione.
  const bloc = _view === 'blocs' && !_focusId && owner ? blocOf(owner, _ts) : null;
  if (bloc && bloc.id !== _bloc) {
    _setBloc(bloc.id);
    if (isMobile()) _togglePanel(true);
  } else if (owner && state.nationMap.has(owner)) {
    _setFocus(owner, rid);
    if (isMobile()) _togglePanel(true);
  } else if (_focusId) _clearFocus();
  else if (_bloc) _setBloc(null);
}

let _tip = null;
function _onHover(e) {
  if (state.map.isMoving() || isMobile()) { _hideTip(); return; }
  const rid = e.features?.[0]?.properties?.regionId, owner = rid && currentOwners()[rid];
  const nation = owner && state.nationMap.get(owner);
  if (!nation) { _hideTip(); return; }
  _tip ||= new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 14, className: 'wp-tm-tip', maxWidth: '280px' });
  const bloc = eraAt(_ts) === 'bloc' ? blocOf(owner, _ts) : null;
  const key = `${rid}|${owner}|${bloc?.id || ''}`;
  if (_tip.key !== key || !_tip.isOpen()) {
    _tip.key = key;
    _tip.setHTML(`<img src="https://media.warera.io/images/flags/${escapeHtml((nation.code || '').toLowerCase())}.svg?v=16" alt=""><b>${escapeHtml(nation.name)}</b>${bloc ? `<span><i style="background:${bloc.color}"></i>${escapeHtml(bloc.name)}</span>` : ''}<span>${escapeHtml(_sinceText(rid))}</span>`);
  }
  _tip.setLngLat(e.lngLat);
  if (!_tip.isOpen()) _tip.addTo(state.map);
  state.map.getCanvas().style.cursor = 'pointer';
}
function _hideTip() {
  if (_tip?.isOpen()) _tip.remove();
  if (state.map) state.map.getCanvas().style.cursor = '';
}

function _flyToRegion(rid) {
  const at = state.regionData?.[rid]?.position;
  if (!Array.isArray(at)) return;
  if (isMobile()) _togglePanel(false);
  state.map.flyTo({ center: at, zoom: Math.max(state.map.getZoom(), 4) });
}

function _togglePanel(on = !panelIsOpen()) {
  showPanel(on);
  document.body.classList.toggle('wp-tm-panel-open', on);
  _ui.list.setAttribute('aria-pressed', String(on));
  if (on) _side();
}

// ==================== RIPRODUZIONE ====================
// Un fotogramma dello schermo = un passo, lungo quanto il tempo vero
// trascorso: la velocità dichiarata vale anche se un fotogramma tarda.

let _playing = false, _playRaf = 0, _playLast = 0;

function _play() {
  if (_playing || !historyRange()) return;
  // Alla fine si riparte da capo. Un salto secco: niente lampi.
  if (_ts >= historyRange().max) _show(historyRange().min);
  _playing = true;
  _setPlayIcon();
  _playLast = performance.now();
  _wantDay(false);
  _playRaf = requestAnimationFrame(_frame);
}

function _frame(now) {
  if (!_playing) return;
  // Una sezione aperta sopra la mappa: nessuno sta guardando.
  if (document.body.classList.contains('wp-subview-open')) { _stop(); return; }
  // Tetto a un quarto di secondo: tornando da un'altra scheda del browser si
  // riprende da dov'era, non si salta avanti di mezz'ora.
  const dt = Math.min(Math.max(now - _playLast, 0), 250);
  _playLast = now;
  const next = _ts + dt / 1000 * Number(_ui.speed.value) * DAY_MS;
  const end = next >= historyRange().max;
  _show(next, { moving: !end, animate: true });
  if (end) _stop();
  else _playRaf = requestAnimationFrame(_frame);
}

function _stop() {
  cancelAnimationFrame(_playRaf);
  if (!_playing) return;
  _playing = false;
  _setPlayIcon();
  if (!state.timeMachineActive) return;
  _updateBar(false);
  _side();
}

/** Uno spostamento deciso a mano: ferma la riproduzione. */
function _goTo(ts, opts) {
  if (!state.timeMachineActive) return;
  _stop();
  _show(ts, opts);
}

function _jumpToEvent(dir) {
  const ts = historyRange() && neighbourEvent(_ts, dir);
  if (ts == null) return;
  _goTo(ts, { animate: dir > 0 });
  trackEvent('time-machine-jump-event', { direction: dir > 0 ? 'next' : 'prev' });
}

function _onKeydown(e) {
  const at = document.activeElement;
  if (e.ctrlKey || e.metaKey || e.altKey || document.body.classList.contains('wp-subview-open')) return;
  if (at?.matches('input:not([type=range]), select, textarea, [contenteditable=true]')) return;
  if (e.key === 'ArrowLeft') _goTo(_ts - DAY_MS);
  else if (e.key === 'ArrowRight') _goTo(_ts + DAY_MS, { animate: true });
  else if (e.key === ' ' && !at?.matches('button, a')) { if (_playing) _stop(); else _play(); }
  else if (e.key === 'Escape' && _focusId) _clearFocus();
  else if (e.key === 'Escape' && _bloc) _setBloc(null);
  else return;
  e.preventDefault();
}

// ==================== LA BARRA ====================

const ICON = {
  play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
  pause: '<path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/>',
  prev: '<path d="M18 5v14L8 12z" fill="currentColor"/><path d="M6 5v14"/>',
  next: '<path d="M6 5v14l10-7z" fill="currentColor"/><path d="M18 5v14"/>',
  list: '<path d="M4 19V11M10 19V5M16 19v-6M21 19H3"/>',
  share: '<path d="M12 15V4M8 7.5 12 3.5l4 4M5 13v6h14v-6"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

function _buildBar() {
  if (_bar) return;
  _bar = document.createElement('div');
  _bar.id = 'wp-tm-bar';
  _bar.innerHTML = `
    <div class="wp-tm-bar-top">
      <button type="button" data-k="play" class="is-main">${svg('play')}</button>
      <button type="button" data-k="prev">${svg('prev')}</button>
      <button type="button" data-k="next">${svg('next')}</button>
      <select data-k="speed">${SPEEDS.map(s => `<option value="${s}"${s === 0.25 ? ' selected' : ''}>${speedLabel(s)}</option>`).join('')}</select>
      <div class="wp-tm-now">
        <svg class="wp-tm-clock" viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="45"/><line x1="50" y1="50" x2="50" y2="27" data-k="hour"/><line x1="50" y1="50" x2="50" y2="15" data-k="min"/></svg>
        <input type="date" data-k="date">
        <span data-k="time"></span><span data-k="count"></span>
      </div>
      <button type="button" data-k="list">${svg('list')}</button>
      <button type="button" data-k="share">${svg('share')}</button>
      <button type="button" data-k="close" class="is-exit">${svg('close')}<span></span></button>
    </div>
    <div class="wp-tm-track">
      <canvas data-k="past"></canvas><canvas data-k="done"></canvas>
      <div class="wp-tm-months"></div>
      <input type="range" data-k="slider" step="any" min="0" max="1" value="1">
    </div>`;
  document.body.appendChild(_bar);
  _bar.querySelectorAll('[data-k]').forEach(el => { _ui[el.dataset.k] = el; });
  _refreshTexts();

  _ui.play.addEventListener('click', () => (_playing ? _stop() : _play()));
  _ui.prev.addEventListener('click', () => _jumpToEvent(-1));
  _ui.next.addEventListener('click', () => _jumpToEvent(1));
  _ui.list.addEventListener('click', () => _togglePanel());
  _ui.share.addEventListener('click', _share);
  _ui.close.addEventListener('click', () => _close());
  _ui.date.addEventListener('change', () => {
    const [y, m, d] = _ui.date.value.split('-').map(Number);
    if (!y || !historyRange()) return;
    // Si cambia giorno, non ora.
    const now = new Date(_ts);
    _goTo(new Date(y, m - 1, d, now.getHours(), now.getMinutes()).getTime());
    trackEvent('time-machine-pick-date');
  });
  // Trascinando, un aggiornamento per fotogramma dello schermo: la mappa
  // segue il dito, non arriva dopo.
  _ui.slider.addEventListener('input', () => {
    _stop();
    _dragRaf ||= requestAnimationFrame(() => { _dragRaf = 0; _goTo(Number(_ui.slider.value), { moving: true }); });
  });
  _ui.slider.addEventListener('change', () => {
    cancelAnimationFrame(_dragRaf); _dragRaf = 0;
    _goTo(Number(_ui.slider.value));
  });
}
let _dragRaf = 0;

function _refreshTexts() {
  const label = (el, s) => { el.title = s; el.setAttribute('aria-label', s); };
  _setPlayIcon();
  label(_ui.prev, t('tm_prev_event'));
  label(_ui.next, t('tm_next_event'));
  label(_ui.speed, t('tm_speed_title'));
  label(_ui.date, t('tm_pick_date'));
  label(_ui.list, tmT('panel'));
  label(_ui.share, t('tm_share'));
  label(_ui.close, tmT('today'));
  _ui.close.querySelector('span').textContent = tmT('today');
  _ui.slider.setAttribute('aria-label', tmT('position'));
  _ui.slider.title = tmT('activity');
  _bar.dataset.loading = tmT('loading');
}

function _setPlayIcon() {
  _ui.play.innerHTML = svg(_playing ? 'pause' : 'play');
  _ui.play.title = t(_playing ? 'tm_pause' : 'tm_play');
  _ui.play.setAttribute('aria-label', _ui.play.title);
}

const pad = n => String(n).padStart(2, '0');
const _dateValue = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const _fmtDay = ts => new Date(ts).toLocaleDateString(getLang(), { day: 'numeric', month: 'short', year: 'numeric' });
const _put = (el, key, v) => { if (el[key] !== v) el[key] = v; };

const BAR_MS = 32;
let _barAt = 0;
function _updateBar(moving) {
  const now = performance.now();
  if (_playing && moving && now - _barAt < BAR_MS) return;   // 30 volte al secondo bastano
  _barAt = now;
  const { min, max } = historyRange(), d = new Date(_ts);
  if (Number(_ui.slider.value) !== _ts) _ui.slider.value = String(_ts);
  _bar.style.setProperty('--p', ((_ts - min) / (max - min)).toFixed(4));
  const date = _dateValue(_ts);
  if (_ui.date.value !== date) {
    _ui.date.value = date;
    _ui.slider.setAttribute('aria-valuetext', _fmtDay(_ts));
  }
  _put(_ui.time, 'textContent', `${pad(d.getHours())}:${pad(d.getMinutes())}`);
  _put(_ui.count, 'textContent', t('tm_day', { n: Math.floor((_ts - min) / DAY_MS) + 1, total: Math.floor((max - min) / DAY_MS) + 1 }));
  _turnClock(d, moving);
  _syncUrl(moving);
}

/* Le lancette girano sempre nel verso del tempo (richiesta dell'utente):
   l'angolo si accumula invece di ripartire da zero, altrimenti da 59 a 00 la
   transizione tornerebbe indietro di un giro. In movimento la lancetta dei
   minuti non supera un giro al secondo: più veloce sarebbe una macchia. */
let _hourAng = 0, _minAng = 0, _clockTs = 0, _clockAt = 0;
function _turnClock(d, moving) {
  const dir = _ts < _clockTs ? -1 : 1, now = performance.now();
  const to = (cur, deg) => { const f = (((deg - cur) % 360) + 360) % 360; return cur + (dir > 0 ? f : f && f - 360); };
  const mins = d.getMinutes() + d.getSeconds() / 60;
  const nextMin = to(_minAng, mins * 6);
  const cap = Math.min(now - _clockAt, 250) * 0.36;
  _minAng = moving && Math.abs(nextMin - _minAng) > cap ? _minAng + dir * cap : nextMin;
  _hourAng = to(_hourAng, (d.getHours() % 12) * 30 + mins * 0.5);
  _clockTs = _ts;
  _clockAt = now;
  for (const [el, a] of [[_ui.min, _minAng], [_ui.hour, _hourAng]]) {
    el.style.transitionDuration = moving ? '0s' : '.45s';
    el.style.transform = `rotate(${a.toFixed(1)}deg)`;
  }
}

/** Le barre sotto il cursore: quante regioni sono passate di mano ogni
 *  giorno. Dicono dove vale la pena andare a guardare. Due copie: quella
 *  accesa si scopre col cursore (CSS, --p), senza ridisegnare niente. */
let _trackSize = null;
/** Il grafico delle alleanze si misura sul pannello. */
const _onPanelResized = () => { if (_active && historyRange() && panelIsOpen()) _side(); };

function _drawTrack() {
  const days = eventsPerDay(), range = historyRange();
  if (!_active || !days || !range) return;
  const w = _ui.past.clientWidth, h = _ui.past.clientHeight, r = window.devicePixelRatio || 1;
  if (!w) return;
  const step = Math.max(2, w / days.length), n = Math.floor(w / step);
  const sums = Array.from({ length: n }, (_, i) => {
    const a = Math.floor(i / n * days.length), b = Math.max(a + 1, Math.floor((i + 1) / n * days.length));
    let s = 0;
    for (let k = a; k < b; k++) s += days[k];
    return s / (b - a);
  });
  // Il tetto è il 98° percentile: un giorno fuori scala schiaccerebbe gli altri.
  const top = [...sums].sort((a, b) => a - b)[Math.floor(n * 0.98)] || 1;
  const css = getComputedStyle(_bar);
  for (const [cv, color] of [[_ui.past, css.getPropertyValue('--tm-bar-off')], [_ui.done, css.getPropertyValue('--tm-gold')]]) {
    cv.width = Math.round(w * r);
    cv.height = Math.round(h * r);
    const ctx = cv.getContext('2d');
    ctx.scale(r, r);
    ctx.fillStyle = color.trim();
    sums.forEach((v, i) => { const bh = Math.max(1, Math.min(1, v / top) * h); ctx.fillRect(i * step, h - bh, Math.max(1, step - 1), bh); });
  }
  // I mesi, quanti ce ne stanno; a gennaio l'anno.
  const span = range.max - range.min, every = [1, 2, 3, 6].find(k => w / (span / (30.4 * DAY_MS)) * k > 46) || 12;
  const out = [], d = new Date(range.min);
  d.setHours(0, 0, 0, 0);
  d.setDate(1);
  for (d.setMonth(d.getMonth() + 1); d.getTime() < range.max; d.setMonth(d.getMonth() + 1)) {
    const m = d.getMonth();
    if (m % every) continue;
    const x = (d.getTime() - range.min) / span * 100;
    if (x > 97) continue;
    out.push(`<span style="left:${x.toFixed(2)}%"${m ? '' : ' class="is-year"'}>${escapeHtml(m ? d.toLocaleDateString(getLang(), { month: 'short' }) : String(d.getFullYear()))}</span>`);
  }
  _bar.querySelector('.wp-tm-months').innerHTML = out.join('');
}

// ==================== LINK E IMMAGINE ====================

// In movimento al massimo una volta al secondo: Safari lancia un errore dopo
// 100 replaceState in 30 secondi.
let _urlAt = 0;
function _syncUrl(moving) {
  if (moving && Date.now() - _urlAt < 1000) return;
  _urlAt = Date.now();
  const url = new URL(window.location.href);
  url.searchParams.set('tm', String(Math.round(_ts)));
  if (_view === 'blocs') url.searchParams.set('tmv', 'blocs'); else url.searchParams.delete('tmv');
  // history.state e non null: la voce può essere la sentinella di backNav.js.
  try { history.replaceState(history.state, '', url); } catch { /* file:// */ }
}
function _clearUrl() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has('tm')) return;
  url.searchParams.delete('tm');
  url.searchParams.delete('tmv');
  try { history.replaceState(history.state, '', url); } catch { /* file:// */ }
}

async function _share() {
  const canvas = await captureFrame();
  const blob = canvas && await new Promise(r => canvas.toBlob(r, 'image/png'));
  if (!blob) { showToast(t('tm_screenshot_failed'), 'warning'); return; }
  const name = `warera-time-machine-${_dateValue(_ts)}.png`;
  const file = new File([blob], name, { type: 'image/png' });
  const sheet = Boolean(navigator.canShare?.({ files: [file] }));
  trackEvent('time-machine-share', { method: sheet ? 'share-sheet' : 'download' });
  if (sheet) {
    try { await navigator.share({ files: [file], title: 'WarEra+ Time Machine', text: _fmtDay(_ts) }); return; }
    catch (err) { if (err?.name === 'AbortError') return; /* altrimenti si scarica */ }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
