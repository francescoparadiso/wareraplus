/* ══════════════════════════════════════════════════════════════
   WarEra+ — Giocatori
   ------------------------------------------------------------------
   Voce di "Approfondimenti". Richiesta dell'utente: cliccando un
   cittadino (Statistiche nazioni → scheda nazione → Cittadini) si
   apriva il suo profilo sul sito del gioco, e basta; voleva un
   riepilogo QUI — ricchezza, danni, danni totali, le battaglie in cui
   ha combattuto — e una sezione dedicata ai giocatori.

   Due schermate:
   1. PARTENZA — ricerca per nome, "Sono io" e i visti di recente, e le
      classifiche mondiali dei giocatori (danni settimanali, totali,
      ricchezza, taglia) filtrabili per nazione.
   2. SCHEDA DI UN GIOCATORE — in cima chi è (nazione, unità, livello,
      build, pillola) e i numeri con la posizione mondiale E nella sua
      nazione; sotto cinque schede: Battaglie (col bottino di ognuna),
      Ricchezza nel tempo, Aziende e lavoro, Politica, Abilità ed
      equipaggiamento.
   3. CONFRONTO 1 VS 1 — dalla scheda, "Confronta con…", o direttamente
      dalla partenza (riquadro "1 vs 1": due posti da riempire con la
      ricerca o le scorciatoie, richiesta dell'utente — prima bisognava
      aprire uno dei due e cercare l'altro): due giocatori affiancati,
      riga per riga, col migliore dei due evidenziato.

   "Sono io" è la STESSA chiave della scheda Ricchezza di Economia
   (`we_my_player`): dirlo in un posto vale anche nell'altro. I visti di
   recente (`we_players_recent`) tengono id, nome e avatar per disegnare
   le scorciatoie senza una richiesta. Niente di tutto ciò lascia il
   browser.

   Da dove viene ogni dato, e perché le battaglie sono "le ultime N
   giornate" e non "tutte": vedi src/players/api.js.
   ══════════════════════════════════════════════════════════════ */

import '../styles/economy.css';     // il grafico della ricchezza (candleChart) vive lì
import '../styles/players.css';
import { state } from '../diplomacy/state.js';
import { escapeHtml, countryName, flagImg, avatarImg, fmtCompact, fmtFull, fmtRelative, fmtDate } from '../mu/ui.js';
import { classifyPlaystyle, WAR_SKILLS, ECO_SKILLS } from '../mu/playstyle.js';
import { candleChartSvg, attachCandleExplorer } from '../economy/candleChart.js';
import { ecoT } from '../economy/i18n.js';
import { plusT } from '../economy/i18nPlus.js';
import { syncBack } from '../app/backNav.js';
import { trackEvent } from '../shared/analytics.js';
import { animationsOn } from '../shared/motion.js';
import { plyT } from './i18n.js';
import { setMe, clearMe } from '../shared/me.js';
// Il versus (righe, conteggio dell'intro, stile) è condiviso con gli altri
// confronti 1 vs 1: vedi src/shared/versus.js.
import { vsRow, countUpScore as countUpIn } from '../shared/versus.js';
import {
  LEADERBOARDS, fetchPlayer, searchPlayers, fetchEquipment, fetchWealthHistory,
  fetchLeaderboard, fetchNames, fetchPlayerBattles, fetchUserLeague, fetchCompanies, fetchPointValues, fetchWorkStats,
  fetchPolitics, fetchNationRanks, fetchWealthParts, fetchUserWealth,
} from './api.js';
import { prtT } from './i18nParts.js';
import { resourceBarHtml } from '../shared/pillStatus.js';
// WarEra+ (2026-11-04): mancava. Il radar delle abilita' del confronto lo usa
// (sotto, nel poligono "wp-tip-hit") e senza questo import il versus moriva con
// un ReferenceError a meta' disegno, lasciando "Caricamento del giocatore…"
// per sempre. Rotto dal 2026-10-22 ("Grafici esplorabili ovunque").
import { tipAttr } from '../shared/chartTip.js';
import { ladderHtml, profileHtml, compareRow, insT, wireTabKeys } from '../shared/insHead.js';
import { partsChartSvg, PART_COLORS, PART_KEYS } from './partsChart.js';
// WarEra+ 2026-11-11: vista "Potere d'acquisto" della ricchezza (vedi la
// testata di purchasingPower.js). Lo storico prezzi arriva da market/api.js.
import * as PP from './purchasingPower.js';
import { loadPriceHistory, priceSeries } from '../market/api.js';

const APP_BASE = 'https://app.warera.io';
const MINE_KEY = 'we_my_player';
const RECENT_KEY = 'we_players_recent';
const RECENT_MAX = 8;
const BOARD_TOP = 50;
const BATTLE_DAYS = [3, 10, 17, 24, 31];
const BASE_SKILLS = ['health', 'hunger', 'energy', 'stamina'];
const GEAR_SLOTS = ['weapon', 'helmet', 'chest', 'pants', 'boots', 'gloves'];
const ID_RE = /^[a-f0-9]{24}$/;

let _root = null;
let _langHandler = null;

// Partenza
let _q = '';
let _searching = false;
let _cands = null;
let _board = LEADERBOARDS[0];
let _boardCountry = '';
let _boardRows = null;       // righe della classifica _board, o null in volo
let _boardError = false;
let _boardLoading = false;
let _boardNames = new Map();

// Scheda
let _pid = null;
let _lite = null;
let _loading = false;
let _ptab = 'battles';
let _battles = null;         // risposta di fetchPlayerBattles
let _battleDays = BATTLE_DAYS[0];
let _battlesLoading = false;
let _wealth;                 // undefined = non chiesta, null = non disponibile
let _parts;                  // idem: { srv, live } — la ricchezza per categoria
let _wMode = 'total';        // 'total' | 'parts' | 'real'
let _wMetric = 'ex';         // vista 'real': 'ex' | 'cash' | 'gear' (PP.METRICS)
let _ppWeights = PP.loadWeights();   // pesi del paniere dei prezzi
let _ppPrices;               // storico prezzi: undefined = non chiesto, 'loading', true, null = assente
let _wSel = new Set(PART_KEYS);   // parti accese nel grafico
let _equip;                  // idem
let _muName = null;
let _wealthObs = null;
let _natRanks = null;        // posizione nella sua nazione (fetchNationRanks)
let _league = null;          // v0.28.3: girone della lega settimanale (fetchUserLeague)
let _leagueOpen = false;
let _companies;              // undefined = non chiesta, 'loading', null, []
let _pointValues = null;     // { itemCode: monete per punto }, per il margine
let _work;                   // idem, statistiche di lavoro a 31 giorni
let _politics;               // idem
let _lootOpen = new Set();   // battaglie con la riga del bottino aperta

// Confronto
let _picking = false;        // "Confronta con…" aperto sulla scheda
let _pickQ = '';
let _pickCands = null;
let _pickSearching = false;
let _cmpId = null;
let _cmp = null;             // { lite, natRanks, equip } del secondo giocatore
let _cmpEquipA;              // equipaggiamento del primo, per il confronto
let _cmpIntro = false;       // il prossimo versus completo parte con l'intro
let _introUntil = 0;         // fino a quando l'intro è in scena (ms epoch)
let _introTimer = null;
const INTRO_MS = 2900;

// 1 vs 1 dalla partenza: i due posti, ognuno con la sua ricerca
let _duel = { a: null, b: null };          // { id, u, a } di chi occupa il posto
let _duelQ = { a: '', b: '' };
let _duelCands = { a: null, b: null };
let _duelSearching = { a: false, b: false };
let _duelInit = false;       // "Sono io" va nel primo posto una volta sola

/* ── Piccoli aiuti ─────────────────────────────────────────────── */

function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* storage negato */ } }
function safeDel(k) { try { localStorage.removeItem(k); } catch { /* idem */ } }

function recents() {
  try {
    const arr = JSON.parse(safeGet(RECENT_KEY) || '[]');
    return Array.isArray(arr) ? arr.filter(r => r && ID_RE.test(r.id)) : [];
  } catch { return []; }
}
function rememberRecent(id, lite) {
  if (!lite) return;
  const list = recents().filter(r => r.id !== id);
  list.unshift({ id, u: lite.username || '', a: lite.avatarUrl || '' });
  safeSet(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
}

function lingua() {
  return (safeGet('we_lang') || navigator.language || 'it').slice(0, 2);
}
function fmtWhen(ms) {
  if (!ms) return '—';
  return new Date(ms).toLocaleString(lingua(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}
function fmtTime(iso) {
  const t = Date.parse(iso || '');
  return Number.isFinite(t) ? new Date(t).toLocaleTimeString(lingua(), { hour: '2-digit', minute: '2-digit' }) : '—';
}
function fmtMoney(n) {
  if (n == null || !Number.isFinite(n)) return '—';
  if (n >= 1e4) return fmtCompact(n);
  return n >= 10 ? n.toFixed(0) : n.toFixed(2);
}
const dayNum = (g) => Math.round(Date.parse(`${g}T12:00:00Z`) / 86400000);

/* ── Caricamento ──────────────────────────────────────────────── */

async function doSearch() {
  if (_q.trim().length < 2) return;
  _searching = true;
  _cands = null;
  render();
  try { _cands = await searchPlayers(_q); }
  catch (err) { console.warn('WarEra+ giocatori: ricerca fallita:', err.message); _cands = []; }
  _searching = false;
  if (_cands.length === 1) { openPlayer(_cands[0].id); return; }
  render();
}

/* ── Ricerca mentre si scrive ─────────────────────────────────────
   Le tre ricerche (partenza, 1 vs 1, "confronta con" nella scheda) mostrano i
   risultati MENTRE si scrive, dopo una breve pausa, senza aspettare Invio.
   Invio e il bottone restano com'erano: lì un solo risultato apre subito il
   giocatore, mentre scrivendo no — aprirlo da soli a metà parola porterebbe
   via chi sta ancora digitando.

   ⚠️ render() rifà tutto l'HTML, quindi il campo perderebbe il fuoco a ogni
   risultato. Si salva quale campo era attivo e dove stava il cursore, e si
   rimette dopo il disegno. E il testo si copia nello stato a OGNI tasto
   (_q, _duelQ, _pickQ): un ridisegno che arriva da altro — i nomi della
   classifica, per dire — non deve cancellare quello che si sta scrivendo. */
const LIVE_PAUSE_MS = 300;
const _liveTimers = {};
const _liveSeq = {};

/** Chi è il form: 'main' | 'pick' | 'duel:a' | 'duel:b' (null se non lo è). */
function liveKey(form) {
  if (!form) return null;
  if (form.id === 'wp-ply-search') return 'main';
  if (form.id === 'wp-ply-pick') return 'pick';
  if (form.dataset?.duelForm) return `duel:${form.dataset.duelForm}`;
  return null;
}
function liveInput(key) {
  const sel = key === 'main' ? '#wp-ply-search' : key === 'pick' ? '#wp-ply-pick' : `[data-duel-form="${key.slice(5)}"]`;
  return _root?.querySelector(`${sel} input`) || null;
}
function liveSetState(key, q, res) {
  if (key === 'main') { _q = q; _cands = res; _searching = false; }
  else if (key === 'pick') { _pickQ = q; _pickCands = res && res.filter(c => c.id !== _pid); _pickSearching = false; }
  else {
    const slot = key.slice(5);
    const other = _duel[slot === 'a' ? 'b' : 'a']?.id;
    _duelQ[slot] = q; _duelCands[slot] = res && res.filter(c => c.id !== other); _duelSearching[slot] = false;
  }
}

/** Disegna rimettendo fuoco e cursore sul campo che si stava usando. */
function renderKeepingFocus(key) {
  const inp = liveInput(key);
  const had = inp && document.activeElement === inp;
  const pos = had ? [inp.selectionStart, inp.selectionEnd] : null;
  render();
  if (!had) return;
  const nuovo = liveInput(key);
  if (!nuovo) return;
  nuovo.focus();
  try { nuovo.setSelectionRange(pos[0], pos[1]); } catch (_) { /* tipo search su alcuni browser */ }
}

function liveSearch(form) {
  const key = liveKey(form);
  if (!key) return;
  const q = form.querySelector('input')?.value || '';
  // Il testo nello stato subito, i risultati dopo la pausa.
  if (key === 'main') _q = q; else if (key === 'pick') _pickQ = q; else _duelQ[key.slice(5)] = q;

  clearTimeout(_liveTimers[key]);
  const seq = (_liveSeq[key] = (_liveSeq[key] || 0) + 1);
  if (q.trim().length < 2) {
    // Sotto le due lettere non c'è niente da cercare: via i risultati vecchi.
    liveSetState(key, q, null);
    renderKeepingFocus(key);
    return;
  }
  _liveTimers[key] = setTimeout(async () => {
    let res;
    try { res = await searchPlayers(q); }
    catch (err) { console.warn('WarEra+ giocatori: ricerca fallita:', err.message); res = []; }
    // Una risposta lenta, di una parola già superata o di un campo che non
    // dice più quella parola, si butta: vale l'ultima.
    if (seq !== _liveSeq[key]) return;
    const inp = liveInput(key);
    if (!inp || inp.value !== q) return;
    liveSetState(key, q, res);
    renderKeepingFocus(key);
  }, LIVE_PAUSE_MS);
}

async function loadBoard() {
  const type = _board;
  _boardRows = null;
  _boardError = false;
  _boardLoading = true;
  render();
  try {
    const rows = await fetchLeaderboard(type);
    if (_board !== type) return;
    _boardRows = rows;
  } catch (err) {
    console.warn('WarEra+ giocatori: classifica non disponibile:', err.message);
    if (_board === type) _boardError = true;
  }
  if (_board === type) _boardLoading = false;
  render();
  resolveBoardNames();
}

async function resolveBoardNames() {
  const ids = boardTop().map(r => r.u).filter(id => !_boardNames.has(id));
  if (!ids.length) return;
  const got = await fetchNames(ids).catch(() => new Map());
  got.forEach((v, id) => { if (v) _boardNames.set(id, v); });
  if (!_pid) render();
}

function boardFiltered() {
  if (!_boardRows) return [];
  return _boardCountry ? _boardRows.filter(r => r.c === _boardCountry) : _boardRows;
}
function boardTop() {
  return boardFiltered().slice(0, BOARD_TOP);
}

/** Apre la scheda di un giocatore. Esportata: è quella che chiamano gli
 *  altri pezzi del tool (elenco cittadini, overlay con ?player=).
 *  `tabs: false` = non caricare ancora la scheda aperta: il 1 vs 1 della
 *  partenza apre subito il confronto, e le battaglie (~7 richieste)
 *  servono solo se poi si torna alla scheda. */
export async function openPlayer(id, { tabs = true } = {}) {
  if (!ID_RE.test(String(id || ''))) return;
  _pid = id;
  _lite = null;
  _loading = true;
  _battles = null;
  _battleDays = BATTLE_DAYS[0];
  _wealth = undefined;
  _parts = undefined;
  _equip = undefined;
  _muName = null;
  _natRanks = null;
  _league = null;
  _companies = undefined;
  _pointValues = null;
  _work = undefined;
  _politics = undefined;
  _lootOpen = new Set();
  _picking = false;
  _pickCands = null;
  _cmpId = null;
  _cmp = null;
  _cmpEquipA = undefined;
  if (!_root) return;          // la vista non è ancora montata: ci pensa initPlayersView
  render();
  _root.scrollTop = 0;
  let lite = null;
  try { lite = await fetchPlayer(id); } catch (err) { console.warn('WarEra+ giocatori:', err.message); }
  if (_pid !== id) return;
  _lite = lite;
  _loading = false;
  rememberRecent(id, lite);
  render();
  if (lite?.mu) resolveMuName(lite.mu, id);
  // `false` = la nazione non si è potuta leggere: la testata smette di
  // tenere il posto ai vicini.
  if (lite) fetchNationRanks(lite).catch(() => null).then(r => { if (_pid === id) { _natRanks = r || false; render(); } });
  if (lite) loadLeague(id);
  if (tabs || !_cmpId) loadTab(_ptab);
}

/* v0.28.3: lega settimanale del giocatore. Arriva dopo la scheda (una
   richiesta, più i nomi del girone dalla stessa cache di sessione delle
   classifiche) e si aggiunge sotto le statistiche; fuori lega non compare. */
async function loadLeague(id) {
  const lg = await fetchUserLeague(id);
  if (_pid !== id) return;
  _league = lg;
  render();
  if (!lg) return;
  const ids = lg.rows.map(r => r.user).filter(u => u && !_boardNames.has(u));
  if (!ids.length) return;
  const got = await fetchNames(ids).catch(() => new Map());
  got.forEach((v, uid) => { if (v) _boardNames.set(uid, v); });
  if (_pid === id) render();
}

function leagueHtml() {
  const lg = _league;
  if (!lg?.me) return '';
  const me = lg.me;
  const prize = lg.placeRewards?.[me.rank - 1];
  const prizeTxt = prize
    ? [prize.money ? fmtMoney(prize.money) : null, prize.case1 ? plyT('lgCase1', { n: prize.case1 }) : null,
       prize.case2 ? plyT('lgCase2', { n: prize.case2 }) : null, prize.hasBadge ? plyT('lgBadge') : null].filter(Boolean).join(' · ')
    : plyT('lgNoPrize');
  const ends = lg.weekEndsAt ? new Date(lg.weekEndsAt).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
  return `
    <details class="wp-ply-league"${_leagueOpen ? ' open' : ''}>
      <summary>
        <span class="wp-ply-league-t">🏆 ${escapeHtml(plyT('lgTitle'))}</span>
        <b>${escapeHtml(plyT('lgPlace', { r: me.rank, n: lg.rows.length }))}</b>
        <span>${escapeHtml(fmtCompact(me.points))} ${escapeHtml(plyT('lgPoints'))}</span>
        <span>${escapeHtml(prizeTxt)}</span>
        ${ends ? `<span class="wp-ply-dim">${escapeHtml(plyT('lgEnds', { t: ends }))}</span>` : ''}
      </summary>
      <div class="wp-ply-tablewrap"><table class="wp-ply-table wp-ply-league-table">
        <thead><tr><th class="wp-ply-num">${escapeHtml(plyT('colRank'))}</th><th>${escapeHtml(plyT('colPlayer'))}</th>
          <th class="wp-ply-num">${escapeHtml(plyT('lgPoints'))}</th><th>${escapeHtml(plyT('lgPrize'))}</th></tr></thead>
        <tbody>${lg.rows.map(r => {
          const n = _boardNames.get(r.user);
          const pr = lg.placeRewards?.[r.rank - 1];
          return `<tr class="wp-ply-rowlink${r.user === _pid ? ' wp-ply-league-me' : ''}${r.isEligible === false ? ' wp-ply-league-out' : ''}" data-open="${escapeHtml(r.user)}" tabindex="0">
            <td class="wp-ply-num wp-ply-dim">${escapeHtml(r.rank)}</td>
            <td><span class="wp-ply-who">${avatarImg(n?.avatarUrl, n?.username, 'wp-ply-av wp-ply-av-xs')}<span>${escapeHtml(n?.username || '…')}</span></span></td>
            <td class="wp-ply-num">${escapeHtml(fmtCompact(r.points))}</td>
            <td>${pr ? escapeHtml(fmtMoney(pr.money)) : '—'}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
      <p class="wp-ply-note">${escapeHtml(plyT('lgNote', { m: (Number(lg.league.multiplier) || 1).toFixed(2), lv: lg.league.levelAvg ?? '—' }))}</p>
    </details>`;
}

async function resolveMuName(muId, pid) {
  try {
    const { fetchMuBriefs } = await import('../mu/api.js');
    const got = await fetchMuBriefs([muId]);
    if (_pid !== pid) return;
    _muName = got.get(muId)?.name || null;
    render();
  } catch (_) { /* resta senza nome */ }
}

/** Ogni scheda carica il suo alla PRIMA apertura: chi guarda solo le
 *  battaglie non scarica lo storico della ricchezza, e viceversa. */
function loadTab(tab) {
  if (!_pid || !_lite) return;
  if (tab === 'battles' && !_battles && !_battlesLoading) loadBattles();
  if (tab === 'wealth' && _wealth === undefined) {
    const pid = _pid;
    _wealth = 'loading';
    fetchWealthHistory(pid).then(h => { if (_pid === pid) { _wealth = h; render(); } });
  }
  if (tab === 'wealth' && _parts === undefined) {
    const pid = _pid;
    _parts = 'loading';
    // Il gioco dà la divisione di adesso (getUserById), il server lo storico
    // e i soldi negli ordini: due fonti indipendenti, nessuna blocca l'altra.
    Promise.all([fetchWealthParts(pid), fetchUserWealth(pid)])
      .then(([srv, live]) => { if (_pid === pid) { _parts = { srv, live }; render(); } });
  }
  if (tab === 'skills' && _equip === undefined) {
    const pid = _pid;
    _equip = 'loading';
    fetchEquipment(pid).then(e => { if (_pid === pid) { _equip = e; render(); } });
  }
  if (tab === 'work' && _companies === undefined) {
    const pid = _pid;
    _companies = 'loading';
    _work = 'loading';
    fetchCompanies(pid).catch(() => null).then(async c => {
      if (_pid !== pid) return;
      _companies = c;
      render();
      if (c?.length) {
        const v = await fetchPointValues(c.map(x => x.itemCode));
        if (_pid === pid) { _pointValues = v; render(); }
      }
    });
    fetchWorkStats(pid).then(w => { if (_pid === pid) { _work = w; render(); } });
  }
  if (tab === 'politics' && _politics === undefined) {
    const pid = _pid;
    _politics = 'loading';
    fetchPolitics(pid, _lite.country).catch(() => null).then(p => { if (_pid === pid) { _politics = p; render(); } });
  }
}

async function loadBattles() {
  const pid = _pid;
  _battlesLoading = true;
  render();
  try {
    const res = await fetchPlayerBattles(pid, { days: _battleDays });
    if (_pid === pid) _battles = res;
  } catch (err) {
    console.warn('WarEra+ giocatori: battaglie non disponibili:', err.message);
    if (_pid === pid) _battles = { rows: [], checked: 0, failed: 1, days: _battleDays };
  }
  if (_pid === pid) { _battlesLoading = false; render(); }
}

/* ── Partenza ─────────────────────────────────────────────────── */

function homeHtml() {
  const mine = safeGet(MINE_KEY);
  const rec = recents();
  const chips = [
    mine && ID_RE.test(mine) ? `<button type="button" class="wp-ply-chip wp-ply-chip-me" data-open="${escapeHtml(mine)}">★ ${escapeHtml(plyT('me'))}</button>` : '',
    ...rec.filter(r => r.id !== mine).map(r => `
      <button type="button" class="wp-ply-chip" data-open="${escapeHtml(r.id)}">
        ${avatarImg(r.a, r.u, 'wp-ply-av wp-ply-av-xs')}<span>${escapeHtml(r.u || r.id)}</span></button>`),
  ].filter(Boolean);

  let cands = '';
  if (_searching) cands = `<div class="wp-ply-loading">${escapeHtml(plyT('searching'))}</div>`;
  else if (_cands && !_cands.length) cands = `<p class="wp-ply-note">${escapeHtml(plyT('noResults'))}</p>`;
  else if (_cands) {
    cands = `
      <p class="wp-ply-dim">${escapeHtml(plyT('pick'))}</p>
      <div class="wp-ply-cands">${_cands.map(({ id, lite }) => `
        <button type="button" class="wp-ply-cand" data-open="${escapeHtml(id)}">
          ${avatarImg(lite.avatarUrl, lite.username, 'wp-ply-av')}
          <span class="wp-ply-cand-name">${escapeHtml(lite.username)}
            <small>${flagImg(lite.country, 'wp-ply-flag')} ${escapeHtml(countryName(lite.country))} · lv ${escapeHtml(lite.leveling?.level ?? '—')}</small></span>
        </button>`).join('')}</div>`;
  }

  const nations = (state.nazioniGlobal || []).slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  const top = boardTop();
  let board;
  if (_boardError) board = `<p class="wp-ply-note">${escapeHtml(plyT('boardError'))}</p>`;
  else if (!_boardRows) board = `<div class="wp-ply-loading">${escapeHtml(plyT('boardLoading'))}</div>`;
  else {
    const isMoney = _board === 'userWealth' || _board === 'userBounty';
    board = `
      <div class="wp-ply-tablewrap"><table class="wp-ply-table wp-ply-board">
        <thead><tr><th class="wp-ply-num">${escapeHtml(plyT('colRank'))}</th><th>${escapeHtml(plyT('colPlayer'))}</th>
          <th>${escapeHtml(plyT('colNation'))}</th><th class="wp-ply-num">${escapeHtml(plyT('colValue'))}</th></tr></thead>
        <tbody>${top.map(r => {
          const n = _boardNames.get(r.u);
          return `<tr class="wp-ply-rowlink" data-open="${escapeHtml(r.u)}" tabindex="0">
            <td class="wp-ply-num wp-ply-dim">${escapeHtml(r.r)}</td>
            <td><span class="wp-ply-who">${avatarImg(n?.avatarUrl, n?.username, 'wp-ply-av wp-ply-av-xs')}<span>${escapeHtml(n?.username || '…')}</span></span></td>
            <td><span class="wp-ply-who">${flagImg(r.c, 'wp-ply-flag')}<span>${escapeHtml(countryName(r.c))}</span></span></td>
            <td class="wp-ply-num">${escapeHtml(isMoney ? fmtMoney(r.v) : fmtCompact(r.v))}</td></tr>`;
        }).join('')}</tbody>
      </table></div>
      <p class="wp-ply-note">${escapeHtml(plyT('boardNote', { n: top.length, t: fmtFull(boardFiltered().length) }))}</p>
      ${_boardRows.partial ? `<p class="wp-ply-note">${escapeHtml(plyT('boardPartial'))}</p>` : ''}`;
  }

  return `
    <header class="wp-ply-head">
      <h2>${escapeHtml(plyT('title'))}</h2>
      <p class="wp-ply-sub">${escapeHtml(plyT('sub'))}</p>
    </header>
    <form class="wp-ply-search" id="wp-ply-search">
      <input type="search" placeholder="${escapeHtml(plyT('searchPh'))}" value="${escapeHtml(_q)}" autocomplete="off">
      <button type="submit"${_searching ? ' disabled' : ''}>${escapeHtml(plyT('go'))}</button>
    </form>
    ${cands}
    ${chips.length ? `<div class="wp-ply-recent"><span class="wp-ply-dim">${escapeHtml(plyT('recent'))}</span>${chips.join('')}</div>` : ''}

    ${duelHtml()}

    <h3 class="wp-ply-h3">${escapeHtml(plyT('boardsTitle'))}</h3>
    <div class="wp-ply-boardbar">
      <div class="wp-ply-pills">${LEADERBOARDS.map(t => `
        <button type="button" class="wp-ply-pill${_board === t ? ' active' : ''}" data-board="${t}">${escapeHtml(plyT(`board_${t}`))}</button>`).join('')}</div>
      <select class="wp-ply-select" id="wp-ply-board-country">
        <option value="">${escapeHtml(plyT('allCountries'))}</option>
        ${nations.map(n => `<option value="${escapeHtml(n._id)}"${_boardCountry === n._id ? ' selected' : ''}>${escapeHtml(n.name)}</option>`).join('')}
      </select>
    </div>
    ${board}`;
}

/* ── 1 vs 1 dalla partenza ────────────────────────────────────── */
/* Due posti, A (rosa) e B (azzurro) come nel versus: ognuno si riempie
   con la sua ricerca, o toccando una scorciatoia (Io, visti di recente),
   che va nel primo posto libero. "Sono io" occupa A la prima volta che
   si vede la partenza: il caso più comune è "io contro qualcuno". */

function duelInit() {
  if (_duelInit) return;
  _duelInit = true;
  const mine = safeGet(MINE_KEY);
  if (!mine || !ID_RE.test(mine) || _duel.a || _duel.b) return;
  const r = recents().find(x => x.id === mine);
  _duel.a = { id: mine, u: r?.u || '', a: r?.a || '' };
  if (!r?.u) duelResolve('a', mine);
}

/** Nome e avatar di chi è entrato in un posto con il solo id. */
function duelResolve(slot, id) {
  fetchNames([id]).then(got => {
    const n = got.get(id);
    if (!n || _duel[slot]?.id !== id) return;
    _duel[slot] = { id, u: n.username || '', a: n.avatarUrl || '' };
    if (!_pid) render();
  }).catch(() => {});
}

function duelSet(slot, p) {
  const other = slot === 'a' ? 'b' : 'a';
  if (_duel[other]?.id === p.id) return;      // lo stesso contro sé stesso no
  _duel[slot] = p;
  _duelCands[slot] = null;
  _duelQ[slot] = '';
  if (!p.u) duelResolve(slot, p.id);
  render();
}

async function doDuelSearch(slot) {
  if (_duelQ[slot].trim().length < 2) return;
  _duelSearching[slot] = true;
  _duelCands[slot] = null;
  render();
  const other = _duel[slot === 'a' ? 'b' : 'a']?.id;
  try { _duelCands[slot] = (await searchPlayers(_duelQ[slot])).filter(c => c.id !== other); }
  catch (_) { _duelCands[slot] = []; }
  _duelSearching[slot] = false;
  if (_duelCands[slot].length === 1) {
    const { id, lite } = _duelCands[slot][0];
    duelSet(slot, { id, u: lite.username || '', a: lite.avatarUrl || '' });
    return;
  }
  render();
}

function duelSlotHtml(slot) {
  const p = _duel[slot];
  if (p) {
    return `
      <div class="wp-ply-duel-slot wp-ply-duel-${slot} wp-ply-duel-full">
        ${avatarImg(p.a, p.u, 'wp-ply-av wp-ply-duel-av')}
        <b class="wp-ply-duel-name">${escapeHtml(p.u || '…')}</b>
        <button type="button" class="wp-ply-chip" data-duel-clear="${slot}">${escapeHtml(plyT('duelClear'))}</button>
      </div>`;
  }
  let cands = '';
  if (_duelSearching[slot]) cands = `<div class="wp-ply-loading">${escapeHtml(plyT('searching'))}</div>`;
  else if (_duelCands[slot] && !_duelCands[slot].length) cands = `<p class="wp-ply-note">${escapeHtml(plyT('noResults'))}</p>`;
  else if (_duelCands[slot]) {
    cands = `<div class="wp-ply-duel-cands">${_duelCands[slot].map(({ id, lite }) => `
      <button type="button" class="wp-ply-cand" data-duel-pick="${slot}" data-id="${escapeHtml(id)}" data-u="${escapeHtml(lite.username || '')}" data-a="${escapeHtml(lite.avatarUrl || '')}">
        ${avatarImg(lite.avatarUrl, lite.username, 'wp-ply-av')}
        <span class="wp-ply-cand-name">${escapeHtml(lite.username)}
          <small>${flagImg(lite.country, 'wp-ply-flag')} ${escapeHtml(countryName(lite.country))} · lv ${escapeHtml(lite.leveling?.level ?? '—')}</small></span>
      </button>`).join('')}</div>`;
  }
  return `
    <div class="wp-ply-duel-slot wp-ply-duel-${slot}">
      <form class="wp-ply-search wp-ply-duel-search" data-duel-form="${slot}">
        <input type="search" placeholder="${escapeHtml(plyT(slot === 'a' ? 'duelPhA' : 'duelPhB'))}" value="${escapeHtml(_duelQ[slot])}" autocomplete="off">
        <button type="submit"${_duelSearching[slot] ? ' disabled' : ''}>${escapeHtml(plyT('go'))}</button>
      </form>
      ${cands}
    </div>`;
}

function duelHtml() {
  duelInit();
  const taken = new Set([_duel.a?.id, _duel.b?.id].filter(Boolean));
  const mine = safeGet(MINE_KEY);
  // Le scorciatoie servono solo finché c'è un posto libero.
  const chips = taken.size < 2 ? [
    mine && ID_RE.test(mine) && !taken.has(mine) ? `<button type="button" class="wp-ply-chip wp-ply-chip-me" data-duel-add="${escapeHtml(mine)}">★ ${escapeHtml(plyT('me'))}</button>` : '',
    ...recents().filter(r => r.id !== mine && !taken.has(r.id)).map(r => `
      <button type="button" class="wp-ply-chip" data-duel-add="${escapeHtml(r.id)}" data-u="${escapeHtml(r.u || '')}" data-a="${escapeHtml(r.a || '')}">
        ${avatarImg(r.a, r.u, 'wp-ply-av wp-ply-av-xs')}<span>${escapeHtml(r.u || r.id)}</span></button>`),
  ].filter(Boolean) : [];
  const ready = !!(_duel.a && _duel.b);
  return `
    <section class="wp-ply-duel">
      <h3 class="wp-ply-h3 wp-ply-h3-first">${escapeHtml(plyT('duelTitle'))}</h3>
      <p class="wp-ply-sub">${escapeHtml(plyT('duelSub'))}</p>
      <div class="wp-ply-duel-grid">
        ${duelSlotHtml('a')}
        <span class="wp-ply-duel-vs">VS</span>
        ${duelSlotHtml('b')}
      </div>
      ${chips.length ? `<div class="wp-ply-recent">${chips.join('')}</div>` : ''}
      <button type="button" class="wp-ply-duel-go" id="wp-ply-duel-go"${ready ? '' : ' disabled'}>${escapeHtml(plyT('duelGo'))}</button>
    </section>`;
}

/** Apre il confronto dei due posti: la scheda di A (senza caricarne le
 *  schede) e subito il versus contro B, come un link ?player=A&vs=B. */
function startDuel() {
  if (!_duel.a || !_duel.b) return;
  openPlayer(_duel.a.id, { tabs: false });
  openCompare(_duel.b.id, { via: 'duel' });
}

/* ── Scheda di un giocatore ───────────────────────────────────── */

/* La testata (src/shared/insHead.js): il giocatore nella classifica della SUA
   nazione, perché fra ventimila al mondo i vicini non dicono niente. La
   posizione mondiale resta accanto a ogni misura. I connazionali sono quelli
   che la scheda chiedeva già per «1° in Italy»: nessuna richiesta in più. */
const worldPos = (r) => (r?.rank
  ? `<span class="ins-pos"${r.tier ? ` title="${escapeHtml(r.tier)}"` : ''}><i class="ins-tierdot wp-ply-tier-${escapeHtml(r.tier || '')}"></i>${escapeHtml(plyT('worldRank', { n: fmtFull(r.rank) }))}</span>` : '');

function headTopHtml(p, ps) {
  const rk = p.rankings || {};
  const others = _natRanks?.rows || [];
  const country = countryName(p.country);
  const val = (type) => Number(rk[type]?.value) || 0;
  const items = [
    { id: _pid, name: p.username || _pid, avatar: p.avatarUrl, v: val('weeklyUserDamages') },
    ...others.map(r => ({ id: r.id, name: r.u || r.id, avatar: r.a, v: Number(r.wk) || 0 })),
  ].sort((a, b) => b.v - a.v);
  const lv = p.leveling || {};
  // WarEra+ 2026-11-08: `leveling.prestige` sono ora i punti prestigio NON
  // spesi; quante volte ha fatto il prestigio è solo `prestigeLevel`.
  const prestige = Number(lv.prestigeLevel) || 0;

  const ladder = ladderHtml({
    caption: `${plyT('stWeekly')} · ${country}`, items, id: _pid, attr: 'data-open',
    fmt: fmtCompact, fmtGap: fmtCompact, waiting: _natRanks === null && !!p.country,
    imgHtml: (x, cls) => avatarImg(x.avatar, x.name, `wp-ply-av ${cls}`),
    me: {
      // Senza connazionali «#1» sarebbe falso: si tace.
      posHtml: others.length ? '' : '<span class="ins-pos"></span>',
      valAttr: `title="${escapeHtml(fmtFull(val('weeklyUserDamages')))}"`,
      subHtml: worldPos(rk.weeklyUserDamages),
      factsHtml: `
        <span>${flagImg(p.country, 'wp-ply-flag')} <b>${escapeHtml(country)}</b></span>
        ${prestige ? `<span class="wp-ply-prestige" title="${escapeHtml(plyT('prestige'))}">★${prestige}</span>` : ''}
        <span class="wp-ply-ps wp-ply-ps-${ps.mode}">${escapeHtml(plyT(`style_${ps.mode}`))}</span>
        ${p.mu
          ? `<button type="button" class="wp-ply-link" data-mu="${escapeHtml(p.mu)}">${escapeHtml(_muName || plyT('unit'))}</button>`
          : `<span>${escapeHtml(plyT('noUnit'))}</span>`}
        ${p.dates?.lastConnectionAt ? `<span>${escapeHtml(plyT('lastSeen'))} ${escapeHtml(fmtRelative(p.dates.lastConnectionAt))}</span>` : ''}
        ${p.createdAt ? `<span>${escapeHtml(plyT('joined'))} ${escapeHtml(fmtDate(p.createdAt))}</span>` : ''}
        ${pillHtml(p)}
        ${p.skills?.health || p.skills?.hunger ? `<span class="wp-res-pair" title="${escapeHtml(plyT('barsNow'))}">${resourceBarHtml(p.skills?.health, 'hp', plyT('sk_health'))}${resourceBarHtml(p.skills?.hunger, 'food', plyT('sk_hunger'))}</span>` : ''}`,
    },
  });

  // Un valore che manca (null) non è uno zero: quella riga resta senza asse.
  const among = (mine, key) => (others.length && mine != null
    ? [mine, ...others.map(r => r[key]).filter(x => x != null).map(Number)] : null);
  const ranked = (type, label, key, fmt = fmtCompact) => {
    const v = rk[type]?.value == null ? null : Number(rk[type].value);
    const nat = _natRanks?.ranks?.[type];
    return compareRow({ key, label: plyT(label), val: v == null ? '—' : fmt(v), v, all: among(v, key), posHtml: worldPos(rk[type]),
      tipExtra: nat ? plyT('natRank', { n: fmtFull(nat), c: country }) : '' });
  };
  const plain = (key, label, v) => compareRow({ key, label: plyT(label), val: v == null ? '—' : fmtFull(v), v, all: among(v, key) });
  const profile = profileHtml({
    groups: [{ rows: [
      ranked('userDamages', 'stTotal', 'dmg'),
      ranked('userWealth', 'stWealth', 'w', fmtMoney),
      ranked('userBounty', 'stBounty', 'b', fmtMoney),
      plain('lv', 'level', lv.level),
      plain('mr', 'mrank', p.militaryRank),
      compareRow({ key: 'xp', label: plyT('stXp'), val: rk.userLevel?.value == null ? '—' : fmtCompact(rk.userLevel.value), v: null, posHtml: worldPos(rk.userLevel) }),
    ] }],
    note: _natRanks ? `${plyT(_natRanks.partial ? 'natRankPartial' : 'natRankNote', { n: fmtFull(_natRanks.n) })} ${insT('note', { n: _natRanks.n })}` : '',
  });
  return `<div class="ins-top ins-top-world">${ladder}${profile}</div>`;
}

function pillHtml(lite) {
  const b = lite.buffs || {};
  const now = Date.now();
  if (b.buffEndAt && Date.parse(b.buffEndAt) > now) {
    return `<span class="wp-ply-badge wp-ply-badge-pill">💊 ${escapeHtml(plyT('pillOn', { t: fmtTime(b.buffEndAt) }))}</span>`;
  }
  if (b.debuffEndAt && Date.parse(b.debuffEndAt) > now) {
    return `<span class="wp-ply-badge wp-ply-badge-down">💊 ${escapeHtml(plyT('pillOff', { t: fmtTime(b.debuffEndAt) }))}</span>`;
  }
  return '';
}

function playerHtml() {
  const back = `<button type="button" class="wp-ply-back" id="wp-ply-back">← ${escapeHtml(plyT('back'))}</button>`;
  if (_loading) return `${back}<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`;
  const p = _lite;
  if (!p) return `${back}<p class="wp-ply-note">${escapeHtml(plyT('notFound'))}</p>`;

  const ps = classifyPlaystyle(p);
  const mine = safeGet(MINE_KEY) === _pid;
  const rk = p.rankings || {};

  const tabs = [
    { id: 'battles', label: plyT('tabBattles') },
    { id: 'wealth', label: plyT('tabWealth') },
    { id: 'work', label: plyT('tabWork') },
    { id: 'politics', label: plyT('tabPolitics') },
    { id: 'skills', label: plyT('tabSkills') },
  ];
  let body = '';
  if (_ptab === 'wealth') body = wealthHtml();
  else if (_ptab === 'skills') body = skillsHtml(p, ps);
  else if (_ptab === 'work') body = workHtml();
  else if (_ptab === 'politics') body = politicsHtml();
  else body = battlesHtml();

  return `
    <div class="ins-topline">
      ${back}
      <span class="ins-actions">
        ${mine
          ? `<span class="wp-ply-dim">${escapeHtml(plyT('isMine'))}</span> <button type="button" class="wp-ply-chip" data-forget="1">${escapeHtml(plyT('forget'))}</button>`
          : `<button type="button" class="wp-ply-chip" data-mine="1">${escapeHtml(plyT('mine'))}</button>`}
        <button type="button" class="wp-ply-chip" data-compare="1">${escapeHtml(plyT('cmpWith'))}</button>
        <a class="wp-ply-chip" href="${APP_BASE}/user/${encodeURIComponent(_pid)}" target="_blank" rel="noopener noreferrer">${escapeHtml(plyT('openInGame'))} ↗</a>
      </span>
    </div>
    ${_picking ? pickerHtml() : ''}

    ${headTopHtml(p, ps)}
    <div class="wp-ply-minor">
      ${[['stCases', rk.userCasesOpened], ['stMissions', rk.userMissionsClaimed], ['stReferrals', rk.userReferrals], ['stSubs', rk.userSubscribers]]
        .filter(([, r]) => r?.value != null)
        .map(([k, r]) => `<span>${escapeHtml(plyT(k))} <b>${escapeHtml(fmtFull(r.value))}</b>${r.rank ? ` <em>#${escapeHtml(fmtFull(r.rank))}</em>` : ''}</span>`).join('')}
    </div>
    ${leagueHtml()}

    <nav class="wp-ply-tabs" role="tablist">${tabs.map(t => `
      <button type="button" role="tab" class="wp-ply-pill${_ptab === t.id ? ' active' : ''}" aria-selected="${_ptab === t.id}" tabindex="${_ptab === t.id ? 0 : -1}" data-ptab="${t.id}">${escapeHtml(t.label)}</button>`).join('')}
    </nav>
    ${body}`;
}

function battlesHtml() {
  if (_battlesLoading && !_battles) return `<div class="wp-ply-loading">${escapeHtml(plyT('btSearching'))}</div>`;
  const b = _battles;
  if (!b) return '';
  const rows = b.rows;
  const tot = rows.reduce((t, r) => ({
    hits: t.hits + r.s.hits, dmg: t.dmg + r.s.dmg, bounty: t.bounty + r.s.bounty,
    contract: t.contract + r.s.contract, cases: t.cases + r.s.cases, loot: t.loot + (r.s.loot?.length || 0),
  }), { hits: 0, dmg: 0, bounty: 0, contract: 0, cases: 0, loot: 0 });
  const nation = (id) => `<span class="wp-ply-who">${flagImg(id, 'wp-ply-flag')}<span>${escapeHtml(countryName(id))}</span></span>`;
  const region = (id) => state.regionData?.[id]?.name || '';

  const next = BATTLE_DAYS.find(d => d > b.days);
  const more = next
    ? `<button type="button" class="wp-ply-more" id="wp-ply-bt-more"${_battlesLoading ? ' disabled' : ''}>${escapeHtml(_battlesLoading ? plyT('btSearching') : plyT('btMore'))}</button>`
    : `<p class="wp-ply-note">${escapeHtml(plyT('btMaxed', { d: b.days }))}</p>`;

  const table = rows.length ? `
    <div class="wp-ply-tablewrap"><table class="wp-ply-table">
      <thead><tr>
        <th>${escapeHtml(plyT('colWhen'))}</th><th>${escapeHtml(plyT('colBattle'))}</th>
        <th class="wp-ply-num">${escapeHtml(plyT('colHits'))}</th><th class="wp-ply-num">${escapeHtml(plyT('colDamage'))}</th>
        <th class="wp-ply-num">${escapeHtml(plyT('colBountyShort'))}</th><th class="wp-ply-num">${escapeHtml(plyT('colContract'))}</th>
        <th class="wp-ply-num">${escapeHtml(plyT('colCases'))}</th>
        <th class="wp-ply-num">${escapeHtml(plyT('colLoot'))}</th>
      </tr></thead>
      <tbody>${rows.map(({ battle: bt, s }) => `
        <tr class="wp-ply-rowlink" data-battle="${escapeHtml(bt.id)}" tabindex="0">
          <td class="wp-ply-when">${bt.live ? `<span class="wp-ply-livedot"></span>${escapeHtml(plyT('liveNow'))}` : escapeHtml(fmtWhen(bt.endedAt))}</td>
          <td><div class="wp-ply-vs">${nation(bt.defender?.countryId)}<span class="wp-ply-dim">vs</span>${nation(bt.attacker?.countryId)}</div>
            ${region(bt.regionId) ? `<small class="wp-ply-dim">${escapeHtml(region(bt.regionId))}</small>` : ''}</td>
          <td class="wp-ply-num">${escapeHtml(fmtFull(s.hits))}</td>
          <td class="wp-ply-num">${escapeHtml(fmtCompact(s.dmg))}</td>
          <td class="wp-ply-num wp-ply-gold">${s.bounty ? escapeHtml(fmtMoney(s.bounty)) : '—'}</td>
          <td class="wp-ply-num wp-ply-violet">${s.contract ? escapeHtml(fmtMoney(s.contract)) : '—'}</td>
          <td class="wp-ply-num">${s.cases || '—'}</td>
          <td class="wp-ply-num">${s.loot?.length
            ? `<button type="button" class="wp-ply-lootbtn${_lootOpen.has(bt.id) ? ' active' : ''}" data-loot="${escapeHtml(bt.id)}" aria-expanded="${_lootOpen.has(bt.id)}">🎁 ${s.loot.length}</button>`
            : '—'}</td>
        </tr>${_lootOpen.has(bt.id) && s.loot?.length ? `
        <tr class="wp-ply-lootrow"><td colspan="8"><div class="wp-ply-loot">${s.loot.map(l => `
          <span class="wp-ply-lootitem"><b>${escapeHtml(l.code)}</b>${l.skills
            ? `<small>${escapeHtml(Object.entries(l.skills).map(([k, v]) => `${plyT(`sk_${k}`)} ${v}`).join(' · '))}</small>` : ''}${l.rank
            ? `<small class="wp-ply-dim">${escapeHtml(plyT('lootRank', { n: l.rank }))}${l.pool === 'round' || l.pool === 'battle' ? ' · ' + escapeHtml(plyT(`lootPool_${l.pool}`)) : ''}</small>` : ''}</span>`).join('')}
        </div></td></tr>` : ''}`).join('')}</tbody>
      <tfoot><tr>
        <td colspan="2">${escapeHtml(plyT('total', { n: rows.length }))}</td>
        <td class="wp-ply-num">${escapeHtml(fmtFull(tot.hits))}</td>
        <td class="wp-ply-num">${escapeHtml(fmtCompact(tot.dmg))}</td>
        <td class="wp-ply-num wp-ply-gold">${escapeHtml(fmtMoney(tot.bounty))}</td>
        <td class="wp-ply-num wp-ply-violet">${escapeHtml(fmtMoney(tot.contract))}</td>
        <td class="wp-ply-num">${tot.cases}</td>
        <td class="wp-ply-num">${tot.loot || '—'}</td>
      </tr></tfoot>
    </table></div>` : '';

  return `
    <p class="wp-ply-summary">${escapeHtml(rows.length ? plyT('btSummary', { n: rows.length, d: b.days }) : plyT('btNone', { d: b.days }))}</p>
    ${table}
    ${more}
    ${b.failed ? `<p class="wp-ply-note">⚠️ ${escapeHtml(plyT('btFailed', { n: b.failed }))}</p>` : ''}
    ${b.archiveDegraded ? `<p class="wp-ply-note">${escapeHtml(plyT('btDegraded'))}</p>` : ''}
    <p class="wp-ply-note">${escapeHtml(plyT('btNoSide'))}</p>`;
}

/* ── Scheda Ricchezza ─────────────────────────────────────────────
   Dal 2026-10-30 è QUI e non più una scheda di Economia: guarda un
   giocatore, non il mercato. Prima esistevano due versioni — questa,
   scarna, e quella di Economia (src/economy/playerWealth.js, tolta) con
   posizione, variazioni in percentuale, finestre di tempo e giorni
   migliori e peggiori. Resta la seconda, in questa scheda: la ricerca, il
   "Sono io" e la testata del giocatore ce li ha già la pagina.
   Le etichette nuove vengono da economy/i18nPlus.js (plusT), dove sono già
   tradotte in 9 lingue. */

const W_RANGES = [{ g: 30, key: 'r30' }, { g: 90, key: 'r90' }, { g: 0, key: 'rAll' }];
let _wGiorni = 90;

/** Variazione fra l'ultimo scatto e quello di `giorni` fa (o il primo
 *  dopo, se quel giorno è un buco); 0 = dall'inizio dell'archivio. */
function change(days, giorni) {
  if (!days || days.length < 2) return null;
  const last = days[days.length - 1];
  const target = giorni ? dayNum(last[0]) - giorni : -Infinity;
  const first = days.find(r => dayNum(r[0]) >= target);
  if (!first || first === last) return null;
  const abs = last[1] - first[1];
  return { abs, pct: first[1] ? (abs / Math.abs(first[1])) * 100 : null, da: first[0] };
}
function deltaHtml(abs, pct) {
  if (abs == null || !Number.isFinite(abs)) return '<span class="wp-ply-dim">—</span>';
  const cls = abs > 0 ? 'wp-ply-up' : abs < 0 ? 'wp-ply-down' : 'wp-ply-dim';
  const segno = abs > 0 ? '+' : abs < 0 ? '−' : '';
  const p = pct != null && Number.isFinite(pct)
    ? ` <small>(${segno}${escapeHtml(new Intl.NumberFormat(lingua(), { maximumFractionDigits: 1 }).format(Math.abs(pct)))}%)</small>` : '';
  return `<span class="${cls}">${segno}${escapeHtml(fmtMoney(Math.abs(abs)))}${p}</span>`;
}

/** Le differenze fra due scatti CONSECUTIVI di calendario. Quelle a
 *  cavallo di un buco coprono più giorni e non sono "un giorno": fuori. */
function dayChanges(days) {
  const out = [];
  for (let i = 1; i < days.length; i++) {
    if (dayNum(days[i][0]) - dayNum(days[i - 1][0]) !== 1) continue;
    out.push({ g: days[i][0], d: days[i][1] - days[i - 1][1] });
  }
  return out;
}

/** La serie del grafico: solo la finestra scelta, dall'ultimo scatto. */
function wealthWindow(days) {
  if (!days?.length) return [];
  const from = _wGiorni ? dayNum(days[days.length - 1][0]) - _wGiorni : -Infinity;
  return days.filter(r => dayNum(r[0]) >= from).map(([g, v]) => [g, v, v, v, v, null]);
}

/* ── La ricchezza per categoria ───────────────────────────────────
   `user.getUserById` → `stats.wealth`: aziende, equipaggiamento, armi,
   oggetti, soldi. Sono le voci del gioco e sommano al totale. I soldi negli
   ordini d'acquisto NON ne fanno parte (escono dal portafoglio quando
   l'ordine si piazza): si mostrano a parte. Vedi server/playerParts.js. */
function partsNow() {
  const w = _parts && _parts !== 'loading' ? _parts.live : null;
  if (!w) return null;
  return {
    w: Number(w.total),
    companies: Number(w.companies), equipments: Number(w.equipments), weapons: Number(w.weapons),
    items: Number(w.items), money: Number(w.money),
  };
}

/** Le righe giorno per giorno salvate dal server. */
function partsSeries() {
  // Solo le righe nel formato nuovo (7 colonne): un server non ancora
  // aggiornato manda quello di prima, e leggerlo con questo schema darebbe
  // numeri sbagliati sotto etichette giuste.
  const rows = (_parts?.srv?.rows || []).filter(r => r.length >= 7);
  if (!rows.length) return [];
  const out = rows.map(([g, c, e, w, i, m]) => ({ g, companies: c, equipments: e, weapons: w, items: i, money: m }));
  const from = _wGiorni ? dayNum(out[out.length - 1].g) - _wGiorni : -Infinity;
  return out.filter(r => dayNum(r.g) >= from);
}

function partsBlockHtml() {
  const modi = ['total', 'parts', 'real'].map(m =>
    `<button type="button" class="wp-ply-chip${_wMode === m ? ' wp-ply-chip-me' : ''}" data-wmode="${m}">${escapeHtml(prtT({ total: 'modeTotal', parts: 'modeParts', real: 'modeReal' }[m]))}</button>`).join('');
  const now = partsNow();
  let corpo;
  if (_parts === 'loading' || _parts === undefined) {
    corpo = `<p class="wp-ply-note">${escapeHtml(plyT('loading'))}</p>`;
  } else if (!now) {
    corpo = `<p class="wp-ply-note">${escapeHtml(prtT('noteNoSplit'))}</p>`;
  } else {
    const attiva = (k) => _wMode === 'parts' && _wSel.has(k);
    const pct = (v) => (now.w > 0 && Number.isFinite(v) ? `${((v / now.w) * 100).toFixed(1)}%` : '—');
    const ordini = _parts.srv?.ordersNow;
    corpo = `
      <div class="wp-ply-pbar" role="group" aria-label="${escapeHtml(prtT('modeParts'))}">
        ${PART_KEYS.filter(k => now[k] > 0).map(k => `<button type="button" class="wp-ply-pseg${_wMode === 'parts' && !_wSel.has(k) ? ' off' : ''}" data-part="${k}"
            style="flex:${now[k]};background:${PART_COLORS[k]}" title="${escapeHtml(`${prtT(k)}: ${fmtFull(Math.round(now[k]))} · ${prtT('hint_' + k)}`)}"></button>`).join('')}
      </div>
      <div class="wp-ply-plegend">
        ${PART_KEYS.map(k => `<button type="button" class="wp-ply-chip wp-ply-pchip${attiva(k) ? ' wp-ply-chip-me' : ''}" data-part="${k}" title="${escapeHtml(prtT('hint_' + k))}">
            <i style="background:${PART_COLORS[k]}"></i>${escapeHtml(prtT(k))}
            <b>${escapeHtml(fmtMoney(Math.round(now[k])))}</b> <small class="wp-ply-dim">${escapeHtml(pct(now[k]))}</small></button>`).join('')}
      </div>
      ${ordini != null && ordini > 0 ? `<p class="wp-ply-note wp-ply-pextra"><b>${escapeHtml(fmtMoney(Math.round(ordini)))}</b> ${escapeHtml(prtT('ordersExtra'))}</p>` : ''}`;
  }

  let storia = '';
  if (_wMode === 'parts' && _parts && _parts !== 'loading') {
    const srv = _parts.srv;
    if (!srv) storia = prtT('noteNoServer');
    else if (!srv.rows.length) storia = prtT('noteNone');
    else if (srv.rows.length === 1) storia = prtT('noteFew', { n: 1 });
    else storia = prtT('noteSince', { d: fmtDate(srv.rows[0][0]) });
  }

  return `
    <div class="wp-ply-parts">
      <div class="wp-ply-pmodes"><span class="wp-ply-dim">${escapeHtml(prtT('modeLabel'))}</span> ${modi}
        ${_wMode === 'parts' ? `<span class="wp-ply-dim wp-ply-phint">${escapeHtml(prtT('select'))}</span>` : ''}</div>
      ${corpo}
      ${_wMode === 'real' ? ppBlockHtml() : ''}
      <p class="wp-ply-note">${escapeHtml(prtT('noteParts'))}${storia ? ' ' + escapeHtml(storia) : ''}</p>
    </div>`;
}

/* ── Potere d'acquisto ────────────────────────────────────────────
   Il valore reale (valore ÷ indice dei prezzi, in monete di oggi) sulle
   stesse righe giornaliere della vista "Parti". Vedi purchasingPower.js. */
function ppBuild() {
  return PP.buildRealSeries(partsSeries(), (code) => priceSeries(code), _ppWeights);
}

function ppBlockHtml() {
  if (_parts === 'loading' || _parts === undefined || !_parts?.srv) return '';
  const rows = partsSeries();
  if (rows.length < 2) return `<p class="wp-ply-note">${escapeHtml(prtT('ppFew'))}</p>`;
  const built = ppBuild();
  const sum = PP.summarize(built.series);
  const tot = PP.GROUPS.reduce((s, g) => s + (_ppWeights[g] || 0), 0) || 1;
  const chips = PP.METRICS.map(m => `<button type="button" class="wp-ply-chip${_wMetric === m ? ' wp-ply-chip-me' : ''}" data-ppm="${m}">${
    escapeHtml(prtT({ ex: 'ppEx', cash: 'ppCash', gear: 'ppGear' }[m]))}</button>`).join('');
  const pesi = PP.GROUPS.map(g => `<label class="wp-ply-ppw">${escapeHtml(prtT({ pill: 'ppPill', food: 'ppFood', ammo: 'ppAmmo' }[g]))}
      <input type="number" min="0" max="100" step="5" value="${Math.round(((_ppWeights[g] || 0) / tot) * 100)}" data-ppw="${g}"> %</label>`).join('');

  let tabella = '';
  if (sum) {
    const riga = (m) => {
      const x = sum.metrics[m];
      return `<tr><th>${escapeHtml(prtT({ ex: 'ppEx', cash: 'ppCash', gear: 'ppGear' }[m]))}</th>
        <td>${deltaHtml(x.nomAbs, x.nomPct)}</td><td>${deltaHtml(x.realAbs, x.realPct)}</td></tr>`;
    };
    const dal = fmtDate(sum.from);
    tabella = `<table class="wp-ply-pptab">
        <thead><tr><th>${escapeHtml(prtT('ppSince', { d: dal }))}</th><th>${escapeHtml(prtT('ppColNom'))}</th><th>${escapeHtml(prtT('ppColReal'))}</th></tr></thead>
        <tbody>${PP.METRICS.map(riga).join('')}
          ${sum.prices != null ? `<tr class="wp-ply-dim"><th>${escapeHtml(prtT('ppPrices', { d: dal }))}</th><td colspan="2">${escapeHtml((sum.prices > 0 ? '+' : sum.prices < 0 ? '−' : '') + new Intl.NumberFormat(lingua(), { maximumFractionDigits: 1 }).format(Math.abs(sum.prices * 100)))}%</td></tr>` : ''}
        </tbody></table>`;
  }
  const senzaPrezzi = _ppPrices === null || (_ppPrices === true && !built.priced);
  return `
    <div class="wp-ply-pp">
      <div class="wp-ply-pmodes">${chips}
        <span class="wp-ply-ppkey"><i class="wp-ply-ppnom"></i>${escapeHtml(prtT('ppNominal'))} <i class="wp-ply-ppreal"></i>${escapeHtml(prtT('ppReal'))}</span></div>
      <div class="wp-ply-pmodes"><span class="wp-ply-dim">${escapeHtml(prtT('ppWeights'))}</span> ${pesi}</div>
      ${tabella}
      ${_ppPrices === 'loading' ? `<p class="wp-ply-note">${escapeHtml(plyT('loading'))}</p>` : ''}
      ${senzaPrezzi ? `<p class="wp-ply-note">${escapeHtml(prtT('ppNoPrices'))}</p>` : ''}
      <p class="wp-ply-note">${escapeHtml(prtT('ppNote'))}</p>
    </div>`;
}

function wealthHtml() {
  if (_wealth === undefined || _wealth === 'loading') return `<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`;
  const ora = _lite?.rankings?.userWealth;
  const nowCard = `<span>${escapeHtml(plyT('wlNow'))} <b>${ora?.value != null ? escapeHtml(fmtFull(Math.round(ora.value))) : '—'}</b></span>`;
  if (!_wealth) return `<div class="wp-ply-minor wp-ply-minor-big">${nowCard}</div><p class="wp-ply-note">${escapeHtml(plyT('wlNoServer'))}</p>`;
  const days = _wealth.days || [];
  if (!days.length) return `<div class="wp-ply-minor wp-ply-minor-big">${nowCard}</div><p class="wp-ply-note">${escapeHtml(plyT('wlNotIn'))}</p>`;

  const rank = _wealth.rank, prima = _wealth.rankBefore;
  const v1 = change(days, 1), v7 = change(days, 7), v30 = change(days, 30), vAll = change(days, 0);
  const gg = dayChanges(days);
  const migliori = [...gg].sort((x, y) => y.d - x.d).filter(x => x.d > 0).slice(0, 5);
  const peggiori = [...gg].sort((x, y) => x.d - y.d).filter(x => x.d < 0).slice(0, 5);
  const lista = (arr) => arr.length
    ? arr.map(x => `<li><span>${escapeHtml(fmtDate(x.g))}</span>${deltaHtml(x.d)}</li>`).join('')
    : `<li class="wp-ply-dim">${escapeHtml(plusT('none'))}</li>`;
  const posizione = ora?.rank
    ? `#${escapeHtml(fmtFull(ora.rank))}`
    : rank ? escapeHtml(plusT('wlRankOf', { p: fmtFull(rank.posizione), n: fmtFull(rank.su) })) : '—';
  const prec = prima
    ? `<small class="wp-ply-dim">${escapeHtml(plusT('wlRankMove', { p: fmtFull(prima.posizione), d: fmtDate(prima.slot) }))}</small>` : '';

  return `
    <div class="wp-ply-minor wp-ply-minor-big">
      ${nowCard}
      <span>${escapeHtml(plusT('wlRank'))} <b>${posizione}</b> ${prec}</span>
      <span>${escapeHtml(plyT('wl1'))} ${deltaHtml(v1?.abs, v1?.pct)}</span>
      <span>${escapeHtml(plyT('wl7'))} ${deltaHtml(v7?.abs, v7?.pct)}</span>
      <span>${escapeHtml(plyT('wl30'))} ${deltaHtml(v30?.abs, v30?.pct)}</span>
      ${vAll ? `<span>${escapeHtml(plusT('wlDAll', { d: fmtDate(vAll.da) }))} ${deltaHtml(vAll.abs, vAll.pct)}</span>` : ''}
    </div>
    ${partsBlockHtml()}
    <div class="wp-ecn-chartbar">
      ${W_RANGES.map(x => `<button type="button" class="wp-ply-chip${_wGiorni === x.g ? ' wp-ply-chip-me' : ''}" data-wrange="${x.g}">${escapeHtml(plusT(x.key))}</button>`).join('')}
    </div>
    <div class="wp-ecn-chartwrap wp-ply-chart" id="wp-ply-wchart"></div>
    <div class="wp-ecn-wdays">
      <div><h4 class="wp-ecn-psec">${escapeHtml(plusT('wlBest'))}</h4><ul>${lista(migliori)}</ul></div>
      <div><h4 class="wp-ecn-psec">${escapeHtml(plusT('wlWorst'))}</h4><ul>${lista(peggiori)}</ul></div>
    </div>
    <p class="wp-ply-note">${escapeHtml(plyT('wlNote'))}${_wealth.archiveFrom ? ' ' + escapeHtml(plyT('wlSince', { d: fmtDate(_wealth.archiveFrom) })) : ''}</p>`;
}

/* Il grafico si disegna alla misura vera del contenitore, e si ridisegna
   se cambia. */
function drawWealthChart() {
  _wealthObs?.disconnect();
  const wrap = _root?.querySelector('#wp-ply-wchart');
  if (!wrap) return;

  // Vista "Parti": una linea per parte accesa, dai giorni che il server ha
  // salvato. Con meno di due giorni (o nessuna parte accesa) non c'è una
  // linea da disegnare, e lo si dice invece di lasciare il riquadro vuoto.
  if (_wMode === 'parts') {
    const serie = partsSeries();
    if (!_wSel.size || serie.length < 2) {
      const msg = !_wSel.size ? prtT('nothing') : serie.length ? prtT('noteFew', { n: serie.length }) : prtT('noteNone');
      wrap.innerHTML = `<p class="wp-ply-note">${escapeHtml(msg)}</p>`;
      return;
    }
    const drawParts = () => {
      const w = Math.max(320, Math.round(wrap.clientWidth || 0));
      wrap.innerHTML = partsChartSvg(serie, _wSel, {
        w, h: 280, fmt: fmtMoney, lingua: lingua(), label: (k) => prtT(k),
      });
      return w;
    };
    let lastP = drawParts();
    _wealthObs = new ResizeObserver(() => {
      const w = Math.round(wrap.clientWidth || 0);
      if (!w || !wrap.isConnected || Math.abs(w - lastP) < 8) return;
      lastP = drawParts();
    });
    _wealthObs.observe(wrap);
    return;
  }

  // Vista "Potere d'acquisto": nominale e reale della categoria scelta.
  if (_wMode === 'real') {
    const built = ppBuild();
    if (built.series.filter(s => s.nom[_wMetric] != null).length < 2) {
      wrap.innerHTML = `<p class="wp-ply-note">${escapeHtml(prtT('ppFew'))}</p>`;
      return;
    }
    const drawReal = () => {
      const w = Math.max(320, Math.round(wrap.clientWidth || 0));
      wrap.innerHTML = PP.realChartSvg(built.series, _wMetric, {
        w, h: 280, fmt: fmtMoney, lingua: lingua(),
        labels: { nominal: prtT('ppNominal'), real: prtT('ppReal'), index: prtT('ppIndex') },
      });
      return w;
    };
    let lastR = drawReal();
    _wealthObs = new ResizeObserver(() => {
      const w = Math.round(wrap.clientWidth || 0);
      if (!w || !wrap.isConnected || Math.abs(w - lastR) < 8) return;
      lastR = drawReal();
    });
    _wealthObs.observe(wrap);
    return;
  }

  const serie = wealthWindow(_wealth?.days);
  if (serie.length < 2) return;
  const draw = () => {
    const w = Math.max(320, Math.round(wrap.clientWidth || 0));
    const h = 280;
    wrap.innerHTML = candleChartSvg(serie, { w, h, fmt: fmtMoney, lingua: lingua(), mode: 'line' });
    attachCandleExplorer(wrap, serie, {
      w, h, fmt: fmtMoney, lingua: lingua(), t: ecoT,
      righe: (r) => [[escapeHtml(plyT('stWealth')), escapeHtml(fmtFull(Math.round(r[4])))]],
    });
    return w;
  };
  let lastW = draw();
  _wealthObs = new ResizeObserver(() => {
    const w = Math.round(wrap.clientWidth || 0);
    if (!w || !wrap.isConnected || Math.abs(w - lastW) < 8) return;
    lastW = draw();
  });
  _wealthObs.observe(wrap);
}

function skillsHtml(p, ps) {
  const sk = p.skills || {};
  const group = (title, keys) => {
    const items = keys.filter(k => sk[k]);
    if (!items.length) return '';
    return `
      <div class="wp-ply-skgroup">
        <h4>${escapeHtml(title)}</h4>
        ${items.map(k => {
          const lvl = sk[k].level || 0;
          // WarEra+ 2026-11-08: i livelli regalati dal prestigio non stanno
          // più dentro `level` ma in `prestige`: si mostrano accanto.
          const pr = Number(sk[k].prestige) || 0;
          return `<div class="wp-ply-skill">
            <span>${escapeHtml(plyT(`sk_${k}`))}</span>
            <span class="wp-ply-skbar"><i style="width:${Math.min(100, lvl * 10)}%"></i></span>
            <b>${escapeHtml(lvl)}${pr ? ` <small class="wp-ply-prestige" title="${escapeHtml(plyT('prestige'))}">+${escapeHtml(pr)}★</small>` : ''}</b>
            <small class="wp-ply-dim">${escapeHtml(fmtFull(Math.round(sk[k].total ?? sk[k].value ?? 0)))}</small>
          </div>`;
        }).join('')}
      </div>`;
  };

  let gear;
  if (_equip === undefined || _equip === 'loading') gear = `<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`;
  else if (!_equip) gear = `<p class="wp-ply-note">${escapeHtml(plyT('gearNone'))}</p>`;
  else {
    gear = `<div class="wp-ply-gear">${GEAR_SLOTS.map(slot => {
      const it = _equip[slot];
      const skills = it?.skills ? Object.entries(it.skills).map(([k, v]) => `${plyT(`sk_${k}`)} ${v}`).join(' · ') : '';
      return `<div class="wp-ply-gearslot">
        <span class="wp-ply-dim">${escapeHtml(plyT(`slot_${slot}`))}</span>
        <b>${it?.code ? escapeHtml(it.code) : '—'}</b>
        ${skills ? `<small>${escapeHtml(skills)}</small>` : ''}
        ${it?.maxState ? `<small class="wp-ply-dim">${escapeHtml(plyT('condition'))} ${escapeHtml(Math.round(it.state))}/${escapeHtml(it.maxState)}</small>` : ''}
      </div>`;
    }).join('')}
    ${_equip.ammo ? `<div class="wp-ply-gearslot"><span class="wp-ply-dim">${escapeHtml(plyT('slot_ammo'))}</span><b>${escapeHtml(_equip.ammo)}</b></div>` : ''}
    </div>`;
  }

  return `
    <p class="wp-ply-summary"><span class="wp-ply-ps wp-ply-ps-${ps.mode}">${escapeHtml(plyT(`style_${ps.mode}`))}</span>
      ${ps.war + ps.eco ? `<span class="wp-ply-dim">${escapeHtml(plyT('skWar'))} ${ps.war} · ${escapeHtml(plyT('skEco'))} ${ps.eco} ${escapeHtml(plyT('points'))}</span>` : ''}</p>
    <div class="wp-ply-skills">
      ${group(plyT('skWar'), WAR_SKILLS)}
      ${group(plyT('skEco'), ECO_SKILLS)}
      ${group(plyT('skBase'), BASE_SKILLS)}
    </div>
    <h3 class="wp-ply-h3">${escapeHtml(plyT('gear'))}</h3>
    ${gear}`;
}

/* ── Disegno e comandi ────────────────────────────────────────── */

function render() {
  if (!_root) return;
  // Durante l'intro del versus i ridisegni (posizioni ed equipaggiamento
  // che arrivano, il nome dell'unità…) aspettano la fine: un innerHTML
  // nuovo farebbe ripartire ogni animazione da capo.
  if (_pid && _cmpId && Date.now() < _introUntil) {
    if (!_introTimer) _introTimer = setTimeout(() => { _introTimer = null; render(); }, _introUntil - Date.now());
    return;
  }
  let intro = false;
  if (_cmpIntro && _pid && _cmpId && _lite && _cmp?.lite) {
    _cmpIntro = false;
    intro = animationsOn();
    if (intro) _introUntil = Date.now() + INTRO_MS;
  }
  _root.innerHTML = `<div class="wp-ply">${_pid && _cmpId ? compareHtml(intro) : _pid ? playerHtml() : homeHtml()}</div>`;
  if (intro) countUpIn(_root);
  // Indietro del telefono/browser: dal confronto torna alla scheda, dalla
  // scheda alla partenza; l'URL porta ?player= (e ?vs=) finché sono aperti.
  syncBack('players/detail', !!_pid, () => { _pid = null; _cmpId = null; render(); }, () => !!_pid, { player: _pid || undefined });
  syncBack('players/detail/compare', !!(_pid && _cmpId), leaveCompare, () => !!(_pid && _cmpId), { vs: _cmpId || undefined });
  if (_pid && _ptab === 'wealth') drawWealthChart();
  // La classifica parte la prima volta che si vede la partenza — anche
  // tornandoci da una scheda aperta con un link diretto.
  if (!_pid && !_boardRows && !_boardError && !_boardLoading) loadBoard();
}

function wire() {
  // Anteprima dei risultati mentre si scrive (vedi liveSearch).
  _root.addEventListener('input', (e) => {
    const form = e.target?.closest?.('form.wp-ply-search');
    if (form && e.target.matches('input')) liveSearch(form);
  });
  _root.addEventListener('submit', (e) => {
    if (e.target.id === 'wp-ply-pick') {
      e.preventDefault();
      _pickQ = e.target.querySelector('input')?.value || '';
      doPickSearch();
      return;
    }
    const duelForm = e.target.dataset?.duelForm;
    if (duelForm) {
      e.preventDefault();
      _duelQ[duelForm] = e.target.querySelector('input')?.value || '';
      doDuelSearch(duelForm);
      return;
    }
    if (e.target.id !== 'wp-ply-search') return;
    e.preventDefault();
    _q = e.target.querySelector('input')?.value || '';
    doSearch();
  });
  _root.addEventListener('change', (e) => {
    // Pesi del paniere dei prezzi (vista "Potere d'acquisto"): tre percentuali
    // che si rinormalizzano da sole. Tutti a zero tornano al default.
    if (e.target.dataset?.ppw) {
      const w = {};
      _root.querySelectorAll('[data-ppw]').forEach(i => { w[i.dataset.ppw] = Math.max(0, Number(i.value) || 0); });
      _ppWeights = PP.GROUPS.some(g => w[g] > 0) ? w : { ...PP.DEFAULT_WEIGHTS };
      PP.saveWeights(_ppWeights);
      render();
      return;
    }
    if (e.target.id !== 'wp-ply-board-country') return;
    _boardCountry = e.target.value;
    render();
    resolveBoardNames();
  });
  wireTabKeys(_root);
  _root.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.matches?.('.wp-ply-rowlink')) e.target.click();
  });
  _root.addEventListener('click', (e) => {
    const t = e.target;
    // Il girone di lega resta aperto fra un ridisegno e l'altro.
    if (t.closest('.wp-ply-league > summary')) { _leagueOpen = !_leagueOpen; return; }
    const vs = t.closest('[data-vs]');
    if (vs) { openCompare(vs.dataset.vs); return; }
    const dPick = t.closest('[data-duel-pick]');
    if (dPick) { duelSet(dPick.dataset.duelPick, { id: dPick.dataset.id, u: dPick.dataset.u || '', a: dPick.dataset.a || '' }); return; }
    const dAdd = t.closest('[data-duel-add]');
    if (dAdd) {
      const slot = !_duel.a ? 'a' : !_duel.b ? 'b' : null;
      if (slot) duelSet(slot, { id: dAdd.dataset.duelAdd, u: dAdd.dataset.u || '', a: dAdd.dataset.a || '' });
      return;
    }
    const dClear = t.closest('[data-duel-clear]');
    if (dClear) { _duel[dClear.dataset.duelClear] = null; render(); return; }
    if (t.closest('#wp-ply-duel-go')) { startDuel(); return; }
    const open = t.closest('[data-open]');
    if (open) { openPlayer(open.dataset.open); return; }
    if (t.closest('[data-compare]')) { _picking = !_picking; render(); return; }
    if (t.closest('#wp-ply-cmp-back')) { leaveCompare(); return; }
    if (t.closest('#wp-ply-cmp-swap')) { const a = _pid, b = _cmpId; openPlayer(b).then(() => openCompare(a, { via: 'swap' })); return; }
    const loot = t.closest('[data-loot]');
    if (loot) {
      const id = loot.dataset.loot;
      if (_lootOpen.has(id)) _lootOpen.delete(id); else _lootOpen.add(id);
      render();
      return;
    }
    const board = t.closest('[data-board]');
    if (board) { if (_board !== board.dataset.board) { _board = board.dataset.board; loadBoard(); } return; }
    if (t.closest('#wp-ply-back')) { _pid = null; render(); return; }
    const wr = t.closest('[data-wrange]');
    if (wr) { _wGiorni = Number(wr.dataset.wrange); render(); return; }
    const wm = t.closest('[data-wmode]');
    if (wm) {
      _wMode = ['parts', 'real'].includes(wm.dataset.wmode) ? wm.dataset.wmode : 'total';
      // Lo storico dei prezzi serve solo qui: si chiede alla prima apertura
      // (e se manca, la vista lo dichiara invece di fingere un indice piatto).
      if (_wMode === 'real' && _ppPrices === undefined) {
        _ppPrices = 'loading';
        loadPriceHistory(400).then(h => { _ppPrices = h ? true : null; render(); });
      }
      render();
      return;
    }
    const ppm = t.closest('[data-ppm]');
    if (ppm && PP.METRICS.includes(ppm.dataset.ppm)) { _wMetric = ppm.dataset.ppm; render(); return; }
    // Un clic su una parte la accende o la spegne; da "Totale" porta alla
    // vista "Parti", dove ha senso sceglierle.
    const pt = t.closest('[data-part]');
    if (pt && PART_KEYS.includes(pt.dataset.part)) {
      if (_wMode !== 'parts') _wMode = 'parts';
      else if (_wSel.has(pt.dataset.part)) _wSel.delete(pt.dataset.part);
      else _wSel.add(pt.dataset.part);
      render();
      return;
    }
    const ptab = t.closest('[data-ptab]');
    if (ptab) { _ptab = ptab.dataset.ptab; render(); loadTab(_ptab); return; }
    if (t.closest('[data-mine]')) { setMe(_pid, _lite); render(); return; }
    if (t.closest('[data-forget]')) { clearMe(); render(); return; }
    if (t.closest('#wp-ply-bt-more')) {
      _battleDays = BATTLE_DAYS.find(d => d > (_battles?.days || 0)) || _battleDays;
      loadBattles();
      return;
    }
    // Battaglia e unità vivono in altri overlay: questo si chiude prima,
    // altrimenti l'altro si aprirebbe SOTTO (stesso z-index, DOM prima).
    const battle = t.closest('[data-battle]');
    if (battle) { jump(m => m.openBattlesView(battle.dataset.battle), () => import('../app/battlesOverlay.js')); return; }
    const mu = t.closest('[data-mu]');
    if (mu) { jump(m => m.openMuView(mu.dataset.mu), () => import('../app/muOverlay.js')); }
  });
}

async function jump(go, load) {
  const [mod, own] = await Promise.all([load(), import('../app/playersOverlay.js')]);
  own.closePlayersView();
  go(mod);
}

/** Monta la vista (o la ridisegna, se era già montata). */
export async function initPlayersView(container) {
  const first = _root !== container;
  if (first) {
    _root = container;
    wire();
  }
  if (!_langHandler) {
    _langHandler = () => { if (_root) render(); };
    window.addEventListener('wareraplus:langchange', _langHandler);
  }
  // openPlayer chiamata PRIMA del montaggio (link diretto, primo clic su
  // un cittadino): aveva solo preso nota dell'id, il caricamento parte qui.
  if (first && _pid && _loading) {
    const id = _pid;
    _pid = null;
    await openPlayer(id);
    return;
  }
  render();
}

/* ── Confronto ─────────────────────────────────────────────────── */

/** Dal confronto alla scheda del primo: se il confronto era partito dal
 *  1 vs 1 la scheda non è ancora stata caricata, e parte qui. */
function leaveCompare() {
  _cmpId = null;
  _introUntil = 0;
  render();
  loadTab(_ptab);
}

async function doPickSearch() {
  if (_pickQ.trim().length < 2) return;
  _pickSearching = true;
  _pickCands = null;
  render();
  try { _pickCands = (await searchPlayers(_pickQ)).filter(c => c.id !== _pid); }
  catch (_) { _pickCands = []; }
  _pickSearching = false;
  if (_pickCands.length === 1) { openCompare(_pickCands[0].id); return; }
  render();
}

function pickerHtml() {
  const rec = recents().filter(r => r.id !== _pid);
  const mine = safeGet(MINE_KEY);
  let cands = '';
  if (_pickSearching) cands = `<div class="wp-ply-loading">${escapeHtml(plyT('searching'))}</div>`;
  else if (_pickCands && !_pickCands.length) cands = `<p class="wp-ply-note">${escapeHtml(plyT('noResults'))}</p>`;
  else if (_pickCands) {
    cands = `<div class="wp-ply-cands">${_pickCands.map(({ id, lite }) => `
      <button type="button" class="wp-ply-cand" data-vs="${escapeHtml(id)}">
        ${avatarImg(lite.avatarUrl, lite.username, 'wp-ply-av')}
        <span class="wp-ply-cand-name">${escapeHtml(lite.username)}
          <small>${flagImg(lite.country, 'wp-ply-flag')} ${escapeHtml(countryName(lite.country))} · lv ${escapeHtml(lite.leveling?.level ?? '—')}</small></span>
      </button>`).join('')}</div>`;
  }
  const chips = [
    mine && ID_RE.test(mine) && mine !== _pid ? `<button type="button" class="wp-ply-chip wp-ply-chip-me" data-vs="${escapeHtml(mine)}">★ ${escapeHtml(plyT('me'))}</button>` : '',
    ...rec.filter(r => r.id !== mine).map(r => `<button type="button" class="wp-ply-chip" data-vs="${escapeHtml(r.id)}">${avatarImg(r.a, r.u, 'wp-ply-av wp-ply-av-xs')}<span>${escapeHtml(r.u || r.id)}</span></button>`),
  ].filter(Boolean);
  return `
    <div class="wp-ply-picker">
      <form class="wp-ply-search" id="wp-ply-pick">
        <input type="search" placeholder="${escapeHtml(plyT('cmpSearchPh'))}" value="${escapeHtml(_pickQ)}" autocomplete="off">
        <button type="submit"${_pickSearching ? ' disabled' : ''}>${escapeHtml(plyT('go'))}</button>
      </form>
      ${cands}
      ${chips.length ? `<div class="wp-ply-recent">${chips.join('')}</div>` : ''}
    </div>`;
}

/** Apre il confronto fra il giocatore della scheda e `id`. Esportata:
 *  la usa l'overlay per i link ?player=A&vs=B. `via` serve solo a Umami:
 *  da dove si è arrivati al versus (ricerca nella scheda, 1 vs 1 dalla
 *  partenza, scambio dei lati, link). */
export async function openCompare(id, { via = 'search' } = {}) {
  if (!ID_RE.test(String(id || '')) || !_pid || id === _pid) return;
  trackEvent('players-compare', { via });
  _picking = false;
  _cmpId = id;
  _cmp = null;
  _cmpIntro = true;
  _introUntil = 0;
  if (!_root) return;
  render();
  _root.scrollTop = 0;
  const pid = _pid;
  const lite = await fetchPlayer(id).catch(() => null);
  if (_cmpId !== id || _pid !== pid) return;
  _cmp = { lite, natRanks: null, equip: undefined };
  if (lite) rememberRecent(id, lite);
  render();
  // Posizioni nella nazione ed equipaggiamento dei due, in parallelo:
  // per il primo la posizione c'è già (se la sua scheda l'aveva chiesta).
  const [nr, eqB, eqA] = await Promise.all([
    lite ? fetchNationRanks(lite).catch(() => null) : null,
    fetchEquipment(id),
    _equip && _equip !== 'loading' ? _equip : fetchEquipment(pid),
  ]);
  if (_cmpId !== id || _pid !== pid) return;
  _cmp = { lite, natRanks: nr, equip: eqB };
  _cmpEquipA = eqA;
  render();
}

/* Il confronto come un "versus" da gioco di combattimento. Richiesta
   dell'utente: la prima versione era una tabella, giusta ma piatta.
   - in cima i due giocatori uno di fronte all'altro, ognuno col SUO
     colore (A rosa = l'accento della sezione, B azzurro) e il punteggio
     delle voci vinte al centro;
   - ogni voce è un tiro alla fune: i due valori ai lati e in mezzo una
     barra divisa in proporzione, che si legge senza leggere i numeri;
   - le abilità come radar, i due profili sovrapposti: la forma della
     build si vede prima dei livelli;
   - l'equipaggiamento slot per slot, vince il pezzo con più statistiche.
   I colori A/B sono gli stessi ovunque nella schermata. */

const CMP_GEAR_SUM = (it) => it?.skills ? Object.values(it.skills).reduce((t, v) => t + (Number(v) || 0), 0) : 0;

/** Una voce del duello: quella condivisa, coi numeri interi in formato
 *  locale di serie come prima. */
const duelRow = (label, va, vb, opts = {}) => vsRow(label, va, vb, { fmt: (v) => fmtFull(v), ...opts });

/* WarEra+ (2026-11-04): le abilità da mostrare nel confronto. Imprenditoria
   e Leadership non esistono più (v0.27 / v0.27.3: valgono 0 per tutti) e
   restavano come due raggi morti sul radar, uno col nome grezzo
   "sk_leadership". Si tengono solo se almeno uno dei due le ha a livello > 0
   (profili che arrivano da dati vecchi), altrimenti spariscono dal radar e
   dall'elenco. */
const DEAD_SKILLS = ['entrepreneurship', 'leadership'];
function cmpSkillKeys(a, b) {
  const lv = (p, k) => Number(p.skills?.[k]?.level) || 0;
  return [...WAR_SKILLS, ...ECO_SKILLS]
    .filter(k => !DEAD_SKILLS.includes(k) || lv(a, k) > 0 || lv(b, k) > 0);
}

/* Radar delle abilità (guerra in alto, economia in basso), SVG a
   mano. Scala sul livello massimo dei due (almeno 10): un giocatore
   piccolo contro uno piccolo resta leggibile. */
function radarSvg(a, b) {
  const keys = cmpSkillKeys(a, b);
  const lv = (p, k) => Number(p.skills?.[k]?.level) || 0;
  const max = Math.max(10, ...keys.map(k => Math.max(lv(a, k), lv(b, k))));
  const S = 340, C = S / 2, R = 118;
  const pt = (i, v) => {
    const ang = -Math.PI / 2 + (i / keys.length) * Math.PI * 2;
    return [C + Math.cos(ang) * R * v, C + Math.sin(ang) * R * v];
  };
  const ring = (f) => keys.map((_, i) => pt(i, f).map(n => n.toFixed(1)).join(',')).join(' ');
  const poly = (p) => keys.map((k, i) => pt(i, lv(p, k) / max).map(n => n.toFixed(1)).join(',')).join(' ');
  const grid = [0.25, 0.5, 0.75, 1].map(f => `<polygon class="wp-vs-rgrid" points="${ring(f)}"/>`).join('');
  const spokes = keys.map((_, i) => { const [x, y] = pt(i, 1); return `<line class="wp-vs-rgrid" x1="${C}" y1="${C}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}"/>`; }).join('');
  const labels = keys.map((k, i) => {
    const [x, y] = pt(i, 1.17);
    const anchor = Math.abs(x - C) < 8 ? 'middle' : x > C ? 'start' : 'end';
    const war = WAR_SKILLS.includes(k);
    return `<text class="wp-vs-rlabel${war ? '' : ' wp-vs-rlabel-eco'}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle">${escapeHtml(plyT(`sk_${k}`))}<title>${escapeHtml(`${plyT(`sk_${k}`)}: ${lv(a, k)} – ${lv(b, k)}`)}</title></text>`;
  }).join('');
  const dots = (p, cls) => keys.map((k, i) => { const [x, y] = pt(i, lv(p, k) / max); return `<circle class="${cls}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3"/>`; }).join('');
  // WarEra+ (2026-10-22): esplorabile — uno spicchio invisibile per abilità,
  // dal centro al bordo: passandoci sopra, i due livelli a confronto.
  const sectors = keys.map((k, i) => {
    const pts = [[C, C], pt(i - 0.5, 1.12), pt(i, 1.12), pt(i + 0.5, 1.12)].map(p => p.map(n => n.toFixed(1)).join(',')).join(' ');
    return `<polygon class="wp-tip-hit" points="${pts}"${tipAttr(plyT(`sk_${k}`), `${a.username}\t${lv(a, k)}`, `${b.username}\t${lv(b, k)}`)}/>`;
  }).join('');
  return `<svg class="wp-vs-radar" viewBox="-70 -24 ${S + 140} ${S + 48}" role="img" aria-label="${escapeHtml(plyT('cmpSkills'))}">
    ${grid}${spokes}
    <polygon class="wp-vs-rpoly-b" points="${poly(b)}"/>
    <polygon class="wp-vs-rpoly-a" points="${poly(a)}"/>
    ${dots(b, 'wp-vs-rdot-b')}${dots(a, 'wp-vs-rdot-a')}${sectors}
    ${labels}
  </svg>`;
}

function compareHtml(intro = false) {
  const a = _lite;
  const b = _cmp?.lite;
  const back = `<button type="button" class="wp-ply-back" id="wp-ply-cmp-back">← ${escapeHtml(plyT('cmpBack', { a: a?.username || '' }))}</button>`;
  if (!a && !_loading) return back;
  if (!a || !_cmp) return `${back}<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`;
  if (!b) return `${back}<p class="wp-ply-note">${escapeHtml(plyT('notFound'))}</p>`;

  const psA = classifyPlaystyle(a), psB = classifyPlaystyle(b);
  const ra = a.rankings || {}, rb = b.rankings || {};
  const rankSub = (p, rk, nr, type) => [
    rk?.[type]?.rank ? plyT('worldRank', { n: fmtFull(rk[type].rank) }) : '',
    nr?.ranks?.[type] ? plyT('natRank', { n: fmtFull(nr.ranks[type]), c: countryName(p.country) }) : '',
  ].filter(Boolean).join(' · ');
  const ranked = (label, type, fmt) => duelRow(label, ra[type]?.value, rb[type]?.value, {
    fmt, subA: rankSub(a, ra, _natRanks, type), subB: rankSub(b, rb, _cmp.natRanks, type),
  });
  const pts = (v) => `${v} ${plyT('points')}`;

  const groups = [
    { title: plyT('cmpGroupWar'), icon: '⚔', rows: [
      ranked(plyT('stWeekly'), 'weeklyUserDamages', fmtCompact),
      ranked(plyT('stTotal'), 'userDamages', fmtCompact),
      ranked(plyT('stBounty'), 'userBounty', fmtMoney),
      duelRow(plyT('mrank'), a.militaryRank, b.militaryRank),
      duelRow(plyT('skWar'), psA.war, psB.war, { fmt: pts }),
    ] },
    { title: plyT('cmpGroupEco'), icon: '💰', rows: [
      ranked(plyT('stWealth'), 'userWealth', fmtMoney),
      duelRow(plyT('skEco'), psA.eco, psB.eco, { fmt: pts }),
      duelRow(plyT('stCases'), ra.userCasesOpened?.value, rb.userCasesOpened?.value),
    ] },
    { title: plyT('cmpGroupProg'), icon: '★', rows: [
      duelRow(plyT('stXp'), ra.userLevel?.value, rb.userLevel?.value, { fmt: fmtCompact }),
      duelRow(plyT('level'), a.leveling?.level, b.leveling?.level),
      duelRow(plyT('stMissions'), ra.userMissionsClaimed?.value, rb.userMissionsClaimed?.value),
    ] },
  ];
  const all = groups.flatMap(g => g.rows);
  const winsA = all.filter(r => r.win === 1).length;
  const winsB = all.filter(r => r.win === 2).length;
  const verdict = winsA === winsB
    ? plyT('cmpTie', { n: winsA })
    : plyT('cmpLead', { name: (winsA > winsB ? a : b).username, n: Math.max(winsA, winsB), t: all.length });

  const fighter = (p, ps, side) => `
    <div class="wp-vs-fighter wp-vs-fighter-${side}${(side === 'a' ? winsA > winsB : winsB > winsA) ? ' wp-vs-leader' : ''}">
      ${avatarImg(p.avatarUrl, p.username, 'wp-ply-av wp-vs-av')}
      <button type="button" class="wp-vs-name" data-open="${escapeHtml(p._id)}">${escapeHtml(p.username)}</button>
      <span class="wp-ply-who">${flagImg(p.country, 'wp-ply-flag')}<span>${escapeHtml(countryName(p.country))}</span></span>
      <div class="wp-vs-tags">
        <span class="wp-vs-lv">${escapeHtml(plyT('level'))} ${escapeHtml(p.leveling?.level ?? '—')}</span>
        <span class="wp-ply-ps wp-ply-ps-${ps.mode}">${escapeHtml(plyT(`style_${ps.mode}`))}</span>
      </div>
      ${p.createdAt ? `<small class="wp-vs-sub">${escapeHtml(plyT('cmpSince', { d: fmtDate(p.createdAt) }))}</small>` : ''}
    </div>`;

  const gearLoading = _cmp.equip === undefined || _cmpEquipA === undefined;
  const gearSide = (it, side, win) => {
    const skills = it?.skills ? Object.entries(it.skills).map(([k, v]) => `${plyT(`sk_${k}`)} ${v}`).join(' · ') : '';
    return `<div class="wp-vs-gear wp-vs-gear-${side}${win ? ' wp-vs-gear-win' : ''}">
      <b>${it?.code ? escapeHtml(it.code) : '—'}</b>${skills ? `<small>${escapeHtml(skills)}</small>` : ''}</div>`;
  };
  const gear = gearLoading
    ? `<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`
    : GEAR_SLOTS.map(slot => {
      const ia = _cmpEquipA?.[slot], ib = _cmp.equip?.[slot];
      const sa = CMP_GEAR_SUM(ia), sb = CMP_GEAR_SUM(ib);
      return `<div class="wp-vs-gearrow">
        ${gearSide(ia, 'a', sa > sb)}
        <span class="wp-vs-slot">${escapeHtml(plyT(`slot_${slot}`))}</span>
        ${gearSide(ib, 'b', sb > sa)}
      </div>`;
    }).join('');

  const skillDuels = cmpSkillKeys(a, b)
    .map(k => duelRow(plyT(`sk_${k}`), a.skills?.[k]?.level ?? 0, b.skills?.[k]?.level ?? 0).html).join('');

  return `
    ${back}
    <section class="wp-vs${intro ? ' wp-vs-intro' : ''}">
      <div class="wp-vs-hero">
        ${fighter(a, psA, 'a')}
        <div class="wp-vs-center">
          ${intro ? '<i class="wp-vs-shock"></i>' : ''}
          <span class="wp-vs-badge">VS</span>
          <div class="wp-vs-score">${intro
            ? `<b class="wp-vs-sa" data-to="${winsA}">0</b><span>–</span><b class="wp-vs-sb" data-to="${winsB}">0</b>`
            : `<b class="wp-vs-sa">${winsA}</b><span>–</span><b class="wp-vs-sb">${winsB}</b>`}</div>
          <p class="wp-vs-verdict">${escapeHtml(verdict)}</p>
          <button type="button" class="wp-vs-chip" id="wp-ply-cmp-swap">⇄ ${escapeHtml(plyT('cmpSwap'))}</button>
        </div>
        ${fighter(b, psB, 'b')}
      </div>

      ${groups.map((g, gi) => `
        <div class="wp-vs-group" style="--g:${gi}">
          <h3 class="wp-vs-gtitle"><span>${g.icon}</span>${escapeHtml(g.title)}
            <em><b class="wp-vs-sa">${g.rows.filter(r => r.win === 1).length}</b> – <b class="wp-vs-sb">${g.rows.filter(r => r.win === 2).length}</b></em></h3>
          ${g.rows.map(r => r.html).join('')}
        </div>`).join('')}

      <div class="wp-vs-group" style="--g:3">
        <h3 class="wp-vs-gtitle"><span>◆</span>${escapeHtml(plyT('cmpSkills'))}</h3>
        <div class="wp-vs-skills">
          <div class="wp-vs-radarwrap">
            ${radarSvg(a, b)}
            <div class="wp-vs-legend"><span><i class="wp-vs-key-a"></i>${escapeHtml(a.username)}</span><span><i class="wp-vs-key-b"></i>${escapeHtml(b.username)}</span></div>
          </div>
          <div class="wp-vs-skilllist">${skillDuels}</div>
        </div>
      </div>

      <div class="wp-vs-group" style="--g:4">
        <h3 class="wp-vs-gtitle"><span>🛡</span>${escapeHtml(plyT('gear'))}</h3>
        ${gear}
      </div>
    </section>
    <p class="wp-ply-note">${escapeHtml(plyT('cmpNote'))}</p>`;
}

/* ── Aziende e lavoro ─────────────────────────────────────────── */

const UPGRADES = ['automatedEngine', 'storage', 'breakRoom', 'headquarters', 'dormitories'];

/* Le ultime 31 giornate come barre impilate (dipendenti / lui / motore),
   in SVG scritto a mano come i grafici di nations/charts.js. Un giorno
   senza riga è un BUCO, non uno zero. */
function workChartSvg(rows) {
  const W = 760, H = 170, PL = 6, PR = 6, PT = 10, PB = 22;
  const days = rows.slice(-31);
  const max = Math.max(1, ...days.map(r => r.total || 0));
  const bw = (W - PL - PR) / days.length;
  const y = (v) => PT + (H - PT - PB) * (1 - v / max);
  const parts = [['employeeProd', 'wp-ply-w-emp'], ['selfWork', 'wp-ply-w-self'], ['automatedEngine', 'wp-ply-w-auto']];
  const bars = days.map((r, i) => {
    let acc = 0;
    const x = PL + i * bw + 1;
    const rects = parts.map(([k, cls]) => {
      const v = r[k] || 0;
      const y1 = y(acc + v), y0 = y(acc);
      acc += v;
      return v > 0 ? `<rect class="${cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${Math.max(1, bw - 2).toFixed(1)}" height="${Math.max(0.5, y0 - y1).toFixed(1)}"/>` : '';
    }).join('');
    const tip = `${r.dailyDate} · ${fmtFull(Math.round(r.total || 0))} ${plyT('wkPts')} · ${plyT('wkWages')} ${fmtMoney(r.wage || 0)}`;
    return `<g><title>${escapeHtml(tip)}</title>${rects}</g>`;
  }).join('');
  const lbl = (i) => days[i] ? `<text x="${(PL + i * bw + bw / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${escapeHtml(days[i].dailyDate.slice(5))}</text>` : '';
  return `<svg class="wp-ply-wchart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img">${bars}<g class="wp-ply-axis">${lbl(0)}${lbl(Math.floor(days.length / 2))}${lbl(days.length - 1)}</g></svg>`;
}

function workHtml() {
  const loading = `<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`;
  let comp;
  if (_companies === undefined || _companies === 'loading') comp = loading;
  else if (!_companies) comp = `<p class="wp-ply-note">${escapeHtml(plyT('wkError'))}</p>`;
  else if (!_companies.length) comp = `<p class="wp-ply-note">${escapeHtml(plyT('wkNone'))}</p>`;
  else {
    const totV = _companies.reduce((t, c) => t + c.value, 0);
    const region = (id) => state.regionData?.[id];
    // Rosa e stima oraria (fetchCompanies): null dove il proxy non l'ha data.
    const known = _companies.filter(c => c.workers != null);
    const active = known.filter(c => !c.disabled);
    const totW = known.reduce((t, c) => t + c.workers, 0);
    const totCap = known.reduce((t, c) => t + (c.cap || 0), 0);
    const totP = active.reduce((t, c) => t + c.pointsHour, 0);
    const totWage = active.reduce((t, c) => t + c.wageHour + c.managerHour, 0);
    // Margine a pieno regime, monete al giorno: serve il valore del punto.
    const marginDay = (c) => (_pointValues && c.workers != null && _pointValues[c.itemCode] != null
      ? (c.pointsHour * _pointValues[c.itemCode] - c.wageHour - c.managerHour) * 24 : null);
    const margins = active.map(marginDay).filter(v => v != null);
    const totM = margins.length ? margins.reduce((t, v) => t + v, 0) : null;
    const signedMoney = (v) => (v < 0 ? '−' : '+') + fmtMoney(Math.abs(v));
    const marginCell = (v) => (v == null ? '—'
      : `<span class="${v >= 0 ? 'wp-ply-pos' : 'wp-ply-neg'}">${escapeHtml(signedMoney(v))}</span>`);
    const hourly = known.length ? `
      <div class="wp-ply-minor wp-ply-minor-big">
        <span>${escapeHtml(plyT('wkStaff'))} <b>${totW}</b>${totCap ? `<small class="wp-ply-dim">/${totCap}</small>` : ''}</span>
        <span>${escapeHtml(plyT('wkPtsHour'))} <b>${escapeHtml(totP.toFixed(1))}</b></span>
        <span>${escapeHtml(plyT('wkWageHour'))} <b class="wp-ply-gold">${escapeHtml(fmtMoney(totWage))}</b></span>
        ${totM != null ? `<span>${escapeHtml(plyT('wkMarginDay'))} <b>${marginCell(totM)}</b></span>` : ''}
      </div>` : '';
    comp = `
      <p class="wp-ply-summary">${escapeHtml(plyT('wkCompanies', { n: _companies.length }))}
        <span class="wp-ply-dim">· ${escapeHtml(plyT('wkValue'))} ${escapeHtml(fmtMoney(totV))}</span></p>
      ${hourly}
      <div class="wp-ply-tablewrap"><table class="wp-ply-table">
        <thead><tr><th>${escapeHtml(plyT('wkProduct'))}</th><th>${escapeHtml(plyT('wkRegion'))}</th>
          <th class="wp-ply-num">${escapeHtml(plyT('wkWorkers'))}</th>
          <th class="wp-ply-num">${escapeHtml(plyT('wkPtsHour'))}</th><th class="wp-ply-num">${escapeHtml(plyT('wkWageHour'))}</th>
          <th class="wp-ply-num">${escapeHtml(plyT('wkMarginDay'))}</th>
          <th class="wp-ply-num">${escapeHtml(plyT('wkStock'))}</th>
          <th class="wp-ply-num">${escapeHtml(plyT('wkValue'))}</th><th>${escapeHtml(plyT('wkUpgrades'))}</th></tr></thead>
        <tbody>${_companies.map(c => {
          const r = region(c.region);
          const ups = UPGRADES.filter(k => c.upgrades[k]).map(k => `${plyT(`up_${k}`)} ${c.upgrades[k]}`).join(' · ');
          const has = c.workers != null;
          return `<tr${c.disabled ? ' class="wp-ply-off"' : ''}>
            <td><b>${escapeHtml(c.itemCode || '—')}</b>${c.disabled ? ` <small class="wp-ply-dim">(${escapeHtml(plyT('wkDisabled'))})</small>` : ''}</td>
            <td><span class="wp-ply-who">${r?.country ? flagImg(r.country, 'wp-ply-flag') : ''}<span>${escapeHtml(r?.name || '—')}</span></span></td>
            <td class="wp-ply-num">${has ? `${c.workers}${c.cap ? `<small class="wp-ply-dim">/${c.cap}</small>` : ''}` : '—'}</td>
            <td class="wp-ply-num">${has ? escapeHtml(c.pointsHour.toFixed(2)) : '—'}</td>
            <td class="wp-ply-num">${has ? escapeHtml(fmtMoney(c.wageHour + c.managerHour)) : '—'}</td>
            <td class="wp-ply-num">${marginCell(c.disabled ? null : marginDay(c))}</td>
            <td class="wp-ply-num">${escapeHtml(fmtMoney(c.stock))}</td>
            <td class="wp-ply-num">${escapeHtml(fmtMoney(c.value))}</td>
            <td><small class="wp-ply-dim">${escapeHtml(ups || '—')}</small></td>
          </tr>`;
        }).join('')}</tbody>
      </table></div>
      ${known.length ? `<p class="wp-ply-note">${escapeHtml(plyT('wkHourlyNote'))}</p>` : ''}`;
  }

  let work;
  if (_work === undefined || _work === 'loading') work = loading;
  else if (!_work || !_work.length) work = `<p class="wp-ply-note">${escapeHtml(plyT('wkNoStats'))}</p>`;
  else {
    const sum = (k) => _work.reduce((t, r) => t + (r[k] || 0), 0);
    work = `
      <div class="wp-ply-minor wp-ply-minor-big">
        <span>${escapeHtml(plyT('wkTotal31'))} <b>${escapeHtml(fmtFull(Math.round(sum('total'))))}</b> ${escapeHtml(plyT('wkPts'))}</span>
        <span><i class="wp-ply-key wp-ply-w-emp"></i>${escapeHtml(plyT('wkEmp'))} <b>${escapeHtml(fmtCompact(Math.round(sum('employeeProd'))))}</b></span>
        <span><i class="wp-ply-key wp-ply-w-self"></i>${escapeHtml(plyT('wkSelf'))} <b>${escapeHtml(fmtCompact(Math.round(sum('selfWork'))))}</b></span>
        <span><i class="wp-ply-key wp-ply-w-auto"></i>${escapeHtml(plyT('wkAuto'))} <b>${escapeHtml(fmtCompact(Math.round(sum('automatedEngine'))))}</b></span>
        <span>${escapeHtml(plyT('wkWages'))} <b class="wp-ply-gold">${escapeHtml(fmtMoney(sum('wage')))}</b></span>
      </div>
      <div class="wp-ply-wchartwrap">${workChartSvg(_work)}</div>`;
  }

  return `
    ${comp}
    <h3 class="wp-ply-h3">${escapeHtml(plyT('wkChart'))}</h3>
    ${work}
    <p class="wp-ply-note">${escapeHtml(plyT('wkNote'))}</p>`;
}

/* ── Politica ─────────────────────────────────────────────────── */

function politicsHtml() {
  if (_politics === undefined || _politics === 'loading') return `<div class="wp-ply-loading">${escapeHtml(plyT('loading'))}</div>`;
  if (!_politics) return `<p class="wp-ply-note">${escapeHtml(plyT('polError'))}</p>`;
  const { party, roles, presidentOf, history } = _politics;
  const fmtD = (ms) => ms ? fmtDate(new Date(ms).toISOString()) : plyT('polToday');
  const span = (from, to) => `${fmtD(from)} → ${to ? fmtD(to) : plyT('polToday')}`;
  const allRoles = [...roles];
  if (presidentOf && !allRoles.includes('president')) allRoles.unshift('president');

  const partyCard = party ? `
    <div class="wp-ply-polcard">
      ${avatarImg(party.avatarUrl, party.name, 'wp-ply-av wp-ply-av-md')}
      <div><b>${escapeHtml(party.name)}</b>
        <small class="wp-ply-dim">${escapeHtml(plyT(`polRole_${party.role}`))}${party.members != null ? ' · ' + escapeHtml(plyT('polMembers', { n: party.members })) : ''}</small></div>
    </div>` : `<p class="wp-ply-note">${escapeHtml(plyT('polNoParty'))}</p>`;

  const list = (rows, fn) => rows.length
    ? `<ul class="wp-ply-pollist">${rows.map(fn).join('')}</ul>`
    : `<p class="wp-ply-note">${escapeHtml(plyT('polEmpty'))}</p>`;

  let hist;
  if (!history) hist = `<p class="wp-ply-note">${escapeHtml(plyT('polNoHistory'))}</p>`;
  else {
    hist = `
      <h3 class="wp-ply-h3">${escapeHtml(plyT('polPresidencies'))}</h3>
      ${list(history.presidencies, p => `<li><span>${escapeHtml(span(p.from, p.to))}</span>
        <small class="wp-ply-dim">${p.share != null ? escapeHtml(plyT('polVotes', { p: Math.round(p.share * 100) })) : ''}${p.party ? ' · ' + escapeHtml(p.party) : ''}</small></li>`)}
      <h3 class="wp-ply-h3">${escapeHtml(plyT('polTerms'))} ${history.govFrom ? `<small class="wp-ply-dim">${escapeHtml(plyT('polSince', { d: fmtD(history.govFrom) }))}</small>` : ''}</h3>
      ${list(history.terms, t => `<li><span>${escapeHtml(plyT(`role_${t.role}`))}</span><small class="wp-ply-dim">${escapeHtml(span(t.from, t.to))}</small></li>`)}
      <h3 class="wp-ply-h3">${escapeHtml(plyT('polSwitches'))} ${history.switchFrom ? `<small class="wp-ply-dim">${escapeHtml(plyT('polSince', { d: fmtD(history.switchFrom) }))}</small>` : ''}</h3>
      ${list(history.switches, w => `<li><span>${escapeHtml(fmtD(w.at))}</span>
        <small>${escapeHtml(w.from || plyT('polNoPartyShort'))} → ${escapeHtml(w.to || plyT('polNoPartyShort'))}</small></li>`)}
      <p class="wp-ply-note">${escapeHtml(plyT('polNatNote', { c: countryName(_lite?.country) }))}</p>`;
  }

  return `
    <h3 class="wp-ply-h3 wp-ply-h3-first">${escapeHtml(plyT('polParty'))}</h3>
    ${partyCard}
    <h3 class="wp-ply-h3">${escapeHtml(plyT('polNow'))}</h3>
    ${allRoles.length
      ? `<div class="wp-ply-recent">${allRoles.map(r => `<span class="wp-ply-badge wp-ply-badge-role">${escapeHtml(plyT(`role_${r}`))}</span>`).join('')}</div>`
      : `<p class="wp-ply-note">${escapeHtml(plyT('polNone'))}</p>`}
    ${hist}`;
}

export function stopPlayersView() {
  _wealthObs?.disconnect();
}
