/* ══════════════════════════════════════════════════════════════
   WarEra+ — Political: la Vista Senato (l'aula a schermo intero)
   ------------------------------------------------------------------
   Rifatta il 2026-12-23: vedi senateChamber.js per il perché e per la
   geometria. Qui stanno la testata, l'elenco dei partiti, la tabella, il
   governo e i selettori; lo stile è in src/styles/senate.css (prima era in
   parte iniettato da qui, in parte in political.css).

   Regole:
     · l'aula è sempre INTERA. Ricerca e partito scelto accendono i seggi e
       spengono gli altri, non li tolgono: togliendoli l'arco si ridisegnava
       a ogni lettera e un partito da solo riempiva l'emiciclo. Nella tabella
       invece filtrano le righe;
     · nessun riquadro sopra i seggi: il governo sta nel centro dell'arco,
       i dati della nazione in una riga sotto la testata;
     · sotto i 1000 px aula in alto, elenco sotto, e si scorre.

   Restano come prima (Fase 2): il DOM si cerca in initSenateView(), dopo il
   mount del template, e loadElection / getGovernmentWithDetails /
   loadPartiesForCountry arrivano da main.js con setSenateDeps().
   ══════════════════════════════════════════════════════════════ */

import '../styles/senate.css';
import { t } from './i18n.js';
import { pT } from './plusI18n.js';
import {
  escapeHtml, APP_BASE,
  currentCountryId, setCurrentCountryId,
  currentCountryData, setCurrentCountryData,
  currentCongressElectionId,
  countryNamesMap, partyNamesMap,
  lastElectedParties, setLastElectedParties,
} from './config.js';
import { localFetch } from './api.js';
import { getAllCountries } from '../shared/countries.js';
import { getFlagUrl } from '../panel/nationFlag.js';
import { trackEvent } from '../shared/analytics.js';
import { openPlayerCard } from './parliament.js';
import { layoutChamber, seatPoints, partyArcs, arcPaths, placeLabels } from './senateChamber.js';
// WarEra+: il tasto Indietro chiude la finestra invece di uscire dal tool.
import { pushBack, dropBack } from '../app/backNav.js';

// ── state ──
let _parties = [];
let _viewMode = 'semicircle'; // 'semicircle' | 'table'
let _searchTerm = '';
let _partyFilter = 'all';
let _sortKey = 'votes';
let _sortDir = -1;
let _govData = null;        // { presidentData, membersData, ... } per currentCountryId
let _govOpen = false;       // elenco completo del governo aperto
let _govDataCountryId = null;
let _totalPartiesCount = null; // n. totale partiti registrati nel paese (non solo quelli in senato)
let _totalPartiesCountryId = null;
let _alliesCount = null;
let _resizeListenerBound = false;
let _drawn = '';            // l'assemblea già entrata in scena: si anima una volta sola

// ── DOM refs — assegnate in initSenateView(), non a module-eval time. ──
let overlay, seatsContainer, emptyMsg, subtitle;

// ── Dipendenze forward (Stage 7/8), vedi setSenateDeps(). ──
let _loadElection = null;
let _getGovernmentWithDetails = null;
let _loadPartiesForCountry = null;
export function setSenateDeps({ loadElection, getGovernmentWithDetails, loadPartiesForCountry } = {}) {
  _loadElection = loadElection || null;
  _getGovernmentWithDetails = getGovernmentWithDetails || null;
  _loadPartiesForCountry = loadPartiesForCountry || null;
}

// ── utils ──
const $ = (id) => document.getElementById(id);
const loc = () => document.documentElement.lang || undefined;
const _fmt = (n) => (n || 0).toLocaleString(loc());
const _fmtCompact = (n) => Number(n).toLocaleString(loc(), { notation: 'compact', maximumFractionDigits: 1 });
// Le etichette del dizionario originale iniziano con un'emoji: qui no.
const _plain = (s) => String(s || '').replace(/^[^\p{L}\p{N}{]+/u, '');
const _initial = (name) => escapeHtml((name || '?')[0].toUpperCase());
const _face = (u, cls = '') => (u?.avatarUrl
  ? `<span class="sn-face ${cls}" style="background-image:url('${escapeHtml(u.avatarUrl)}')"></span>`
  : `<span class="sn-face ${cls}">${_initial(u?.username)}</span>`);

function _flattenSeats(parties) {
  const sorted = [...parties].sort((a, b) => b.seats - a.seats);
  const seats = [];
  sorted.forEach(party => {
    const users = party.users || [];
    const totalVotesAll = sorted.reduce((s, p) => s + (p.votes || 0), 0);
    const partyVotesPct = totalVotesAll > 0 && party.votes > 0 ? ((party.votes / totalVotesAll) * 100).toFixed(1) : null;
    const rankedUsers = [...users].sort((a, b) => (b.votes || 0) - (a.votes || 0));
    const rankMap = new Map(rankedUsers.map((u, i) => [u.userId, i + 1]));
    const topVotesInParty = rankedUsers[0]?.votes || 0;
    for (let i = 0; i < party.seats; i++) {
      const user = users[i] || {};
      seats.push({
        party: party.name,
        partyId: party.id || null,
        key: party.id || party.name,
        color: party.color || '#c5964a',
        seatIdx: i,
        total: party.seats,
        username: user.username || null,
        userId: user.userId || user._id || null,
        avatarUrl: user.avatarUrl || null,
        level: user.level ?? user.lvl ?? null,
        userVotes: user.votes ?? null,
        partyVotesPct,
        partyVotes: party.votes || null,
        partyMembers: party.members || null,
        partyRank: user.userId ? rankMap.get(user.userId) : null,
        topVotesInParty,
      });
    }
  });
  return seats;
}

const _matches = (s) => (_partyFilter === 'all' || s.partyId === _partyFilter)
  && (!_searchTerm || (s.username || '').toLowerCase().includes(_searchTerm.toLowerCase()));

function _sortSeats(seats) {
  const val = { votes: s => s.userVotes || 0, level: s => s.level || 0, name: s => s.username || '', party: s => s.party || '' }[_sortKey] || (s => s.seatIdx);
  return [...seats].sort((a, b) => {
    const x = val(a), y = val(b);
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * _sortDir;
  });
}

/** I partiti dell'assemblea, dal più grande. Un congresso a LISTE
 *  (cacheClient.js: normalizeCongressList) non ha voti per persona: valgono
 *  quelli della lista, che stanno sul seggio (partyVotes). */
function _groups(seats) {
  const map = new Map();
  seats.forEach(s => {
    if (!map.has(s.key)) map.set(s.key, { key: s.key, id: s.partyId, name: s.party, color: s.color, seats: [], votes: s.partyVotes });
    map.get(s.key).seats.push(s);
  });
  const list = [...map.values()].sort((a, b) => b.seats.length - a.seats.length);
  list.forEach(g => { if (g.votes == null) g.votes = g.seats.reduce((n, s) => n + (s.userVotes || 0), 0); });
  return list;
}

// ── L'AULA ──
function _renderChamber(seats) {
  const box = seatsContainer;
  const groups = _groups(seats);
  const ordered = groups.flatMap(g => g.seats);
  const small = window.innerWidth <= 1000;

  box.innerHTML = `<svg class="sn-arcs" aria-hidden="true"></svg><div class="sn-seats"></div>
    <div class="sn-labels">${groups.map(g => `<button type="button" class="sn-lab" data-lab="${escapeHtml(String(g.key))}" data-party="${escapeHtml(String(g.id || ''))}">
      <b><i style="background:${g.color}"></i><span>${escapeHtml(g.name)}</span></b>
      <small>${escapeHtml(_plain(t('senate_seats_label')))} ${g.seats.length}${g.votes ? `, ${t('votes_suffix')} ${_fmt(g.votes)}` : ''}</small></button>`).join('')}</div>
    <div class="sn-bench">${_benchHtml()}</div><div class="sn-tip" role="tooltip" hidden></div>`;

  const bench = box.querySelector('.sn-bench');
  const W = box.clientWidth;
  if (!W) return;   // sezione nascosta: si ridisegna alla riapertura
  // Sul telefono l'aula è alta quanto serve e il governo le sta sotto.
  const H = small ? Math.max(200, W * .62) : box.clientHeight;
  const L = layoutChamber(ordered.length, {
    W, H, side: small ? 0 : 118,
    govW: small ? 0 : bench.offsetWidth, govH: small ? 0 : bench.offsetHeight,
  }) || layoutChamber(ordered.length, { W, H });
  if (!L) { _renderTable(seats); return; }
  const lift = small ? 0 : Math.max(0, (H - L.height) / 2);   // centrata in altezza
  L.cy += lift;

  const pts = seatPoints(L).map((p, i) => ({ ...p, seat: ordered[i] })).filter(p => p.seat);
  const arcs = partyArcs(pts);

  const svg = box.querySelector('.sn-arcs');
  svg.setAttribute('width', W); svg.setAttribute('height', small ? L.height : H);
  svg.innerHTML = arcs.map(g => {
    const p = arcPaths(L, g);
    return `<g data-party="${escapeHtml(String(g.seat.partyId || ''))}" style="--pc:${g.seat.color}"><path class="sn-band" d="${p.band}"/><path class="sn-rim" d="${p.rim}"/></g>`;
  }).join('');

  const first = _drawn !== `${currentCountryId}|${ordered.length}|${ordered[0]?.userId}`;
  _drawn = `${currentCountryId}|${ordered.length}|${ordered[0]?.userId}`;
  const layer = box.querySelector('.sn-seats');
  layer.className = `sn-seats${L.names ? ' sn-names' : ''}${first ? ' sn-in' : ''}`;
  layer.style.setProperty('--d', `${L.d}px`);
  layer.innerHTML = pts.map((p, i) => `<button type="button" class="sn-seat" data-i="${i}" data-party="${escapeHtml(String(p.seat.partyId || ''))}"
    style="left:${p.x.toFixed(1)}px;top:${p.y.toFixed(1)}px;--pc:${p.seat.color};--t:${Math.round((p.a / Math.PI + 1) * 520)}ms"
    aria-label="${escapeHtml(`${p.seat.username || '—'}, ${p.seat.party}`)}">${_face(p.seat)}${L.names ? `<span class="sn-name">${escapeHtml(p.seat.username || '—')}</span>` : ''}</button>`).join('');

  if (small) {
    box.style.height = 'auto';
    layer.style.height = `${L.height}px`;
    box.querySelector('.sn-labels').remove();
  } else {
    box.style.height = '';
    bench.style.left = `${L.cx}px`; bench.style.bottom = `${H - L.cy - L.d / 2}px`;
    placeLabels(box, L, arcs);
  }
  _wireSeats(box, pts);
  _applyFocus();
}

function _wireSeats(box, pts) {
  const tip = box.querySelector('.sn-tip');
  const show = (e) => {
    const el = e.target.closest('.sn-seat');
    if (!el) return;
    const s = pts[+el.dataset.i].seat;
    const rows = [
      s.userVotes != null && [t('col_votes'), _fmt(s.userVotes)],
      s.level != null && [t('col_level'), s.level],
      s.partyVotesPct != null && [t('party_vote_share_label'), `${s.partyVotesPct}%`],
    ].filter(Boolean);
    tip.innerHTML = `<b>${escapeHtml(s.username || '—')}</b><span class="sn-tip-p"><i style="background:${s.color}"></i>${escapeHtml(s.party)}</span>
      ${rows.map(([k, v]) => `<span class="sn-tip-r"><span>${escapeHtml(_plain(k))}</span><span>${v}</span></span>`).join('')}`;
    tip.hidden = false;
    const x = Math.min(box.clientWidth - tip.offsetWidth - 6, Math.max(6, el.offsetLeft - tip.offsetWidth / 2));
    const up = el.offsetTop - el.offsetHeight / 2 - tip.offsetHeight - 10;
    tip.style.left = `${x}px`; tip.style.top = `${up > 0 ? up : el.offsetTop + el.offsetHeight / 2 + 10}px`;
  };
  const hide = () => { tip.hidden = true; };
  const seats = box.querySelector('.sn-seats');
  seats.addEventListener('pointerover', (e) => { if (e.pointerType !== 'touch') show(e); });
  seats.addEventListener('pointerleave', hide);
  seats.addEventListener('focusin', (e) => { if (e.target.matches(':focus-visible')) show(e); });
  seats.addEventListener('focusout', hide);
  seats.addEventListener('click', (e) => {
    const s = pts[+e.target.closest('.sn-seat')?.dataset.i]?.seat;
    if (s?.userId) { hide(); openPlayerCard(s); }
  });
  box.querySelector('.sn-labels')?.addEventListener('click', (e) => {
    const id = e.target.closest('.sn-lab')?.dataset.party;
    if (id) _pickParty(id);
  });
}

/** Accende i seggi del partito scelto o cercati, spegne gli altri. */
function _applyFocus() {
  const on = _partyFilter !== 'all' || !!_searchTerm;
  overlay.classList.toggle('sn-focus', on);
  overlay.querySelectorAll('[data-party]').forEach(el => {
    const who = el.dataset.name;
    const ok = (_partyFilter === 'all' || el.dataset.party === _partyFilter)
      && (!_searchTerm || !el.matches('.sn-seat, .sn-member') || (who ?? el.getAttribute('aria-label') ?? '').split(', ')[0].toLowerCase().includes(_searchTerm.toLowerCase()));
    el.classList.toggle('sn-on', on && ok);
  });
  overlay.querySelectorAll('.sn-phead').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.party === _partyFilter)));
}

function _pickParty(id) {
  _partyFilter = _partyFilter === id ? 'all' : id;
  const sel = $('senatePartyFilter');
  if (sel) sel.value = _partyFilter;
  if (_viewMode === 'table') _applyFiltersAndRender(); else _applyFocus();
}

// ── IL GOVERNO, al banco della presidenza ──
function _govRoles() {
  const gov = _govData;
  // WarEra+ 2026-11-08: ministri a elenco (fino a 20), preparati da
  // getGovernmentWithDetails in `membersData`; i campi fissi sono il ripiego.
  return Array.isArray(gov?.membersData)
    ? gov.membersData.filter(m => m.role !== 'president' && m.data).map(m => [m.data, m.label])
    : [
      [gov?.vicePresidentData, t('senate_role_vp')], [gov?.minOfDefenseData, t('senate_role_defense')],
      [gov?.minOfEconomyData, t('senate_role_economy')], [gov?.minOfForeignAffairsData, t('senate_role_foreign')],
    ].filter(([u]) => u);
}

const BENCH_FACES = 7;
function _benchHtml() {
  if (!_govData?.presidentData) return '';
  const roles = _govRoles(), p = _govData.presidentData;
  const rest = roles.length > BENCH_FACES ? roles.slice(0, BENCH_FACES - 1) : roles;
  return `<div class="sn-pres">${_face(p, 'sn-face-l')}<span><b>${escapeHtml(p.username || '—')}</b><small>${escapeHtml(t('senate_role_president'))}</small></span></div>
    ${roles.length ? `<button type="button" class="sn-gov" data-gov aria-expanded="${_govOpen}">
      <span class="sn-faces">${rest.map(([u, label]) => `<span title="${escapeHtml(`${label}: ${u.username || '—'}`)}">${_face(u)}</span>`).join('')}${roles.length > rest.length ? `<span class="sn-more">+${roles.length - rest.length}</span>` : ''}</span>
      <span class="sn-govall">${escapeHtml(_plain(t('senate_government_label')))}: ${escapeHtml(t('senate_gov_all', { n: roles.length + 1 }).toLowerCase())}</span></button>` : ''}`;
}

function _renderGovPanel() {
  const el = $('senateGov');
  if (!el) return;
  el.hidden = !_govOpen || !_govData?.presidentData;
  if (el.hidden) return;
  el.innerHTML = `<div class="sn-gov-h"><b>${escapeHtml(_plain(t('senate_government_label')))}</b><button type="button" class="sn-x" data-gov aria-label="${escapeHtml(t('senate_close_aria'))}">✕</button></div>
    <div class="sn-gov-list">${[[_govData.presidentData, t('senate_role_president')], ..._govRoles()].map(([u, label]) =>
    `<a href="${APP_BASE}/user/${escapeHtml(u._id || u.userId || '')}" target="_blank" rel="noopener">${_face(u)}<span><b>${escapeHtml(u.username || '—')}</b><small>${escapeHtml(label)}</small></span></a>`).join('')}</div>`;
}

// ── I dati della nazione, in una riga ──
function _renderFacts(seats) {
  const el = $('senateFacts');
  if (!el) return;
  const c = currentCountryData?._id === currentCountryId ? currentCountryData : null;
  const flag = $('senateFlag');
  const src = c?.code ? getFlagUrl(String(c.code).toLowerCase()) || '' : '';
  flag.hidden = !src;
  if (src && flag.getAttribute('src') !== src) flag.src = src;

  const dev = c?.development ?? c?.rankings?.countryDevelopment?.value;
  const inSenate = new Set(seats.map(s => s.key)).size;
  const total = _totalPartiesCountryId === currentCountryId ? _totalPartiesCount : null;
  const facts = [
    [_fmt(_parties.reduce((s, p) => s + (p.votes || 0), 0)), 'senate_total_votes_label'],
    [total != null ? `${inSenate} / ${total}` : inSenate, 'senate_parties_label'],
    c?.rulingParty && partyNamesMap.get(c.rulingParty) && [escapeHtml(partyNamesMap.get(c.rulingParty)), 'senate_ruling_party_label'],
    c?.rankings?.countryActivePopulation?.value != null && [_fmt(c.rankings.countryActivePopulation.value), 'population_label'],
    dev != null && [_fmt(Math.round(dev)), 'senate_development_label'],
    c?.rankings?.countryWealth?.value != null && [_fmtCompact(c.rankings.countryWealth.value), 'senate_wealth_label'],
    c?.unrest?.barMax && [`${Math.min(100, c.unrest.bar / c.unrest.barMax * 100).toFixed(0)}%`, 'senate_unrest_label'],
    c?.warsWith && [c.warsWith.length, 'senate_wars_label'],
    _alliesCount != null && [_alliesCount, 'senate_allies_label'],
  ].filter(Boolean);
  el.innerHTML = facts.map(([v, k]) => `<div><dt>${escapeHtml(_plain(t(k)))}</dt><dd>${v}</dd></div>`).join('');
}

// ── Elenco: ogni partito, ogni eletto ──
function _renderAside(seats) {
  const el = $('senateAside');
  if (!el) return;
  const list = _groups(seats);
  const perHead = seats.some(s => s.userVotes != null);
  el.innerHTML = list.map(g => {
    const members = [...g.seats].sort((a, b) => (b.userVotes || 0) - (a.userVotes || 0));
    const pid = escapeHtml(String(g.id || ''));
    return `<section class="sn-party" data-party="${pid}" style="--pc:${g.color}">
      <button type="button" class="sn-phead" data-party="${pid}" aria-pressed="false">
        <i></i><b>${escapeHtml(g.name)}</b><span>${g.seats.length}</span>
        <small>${escapeHtml(_plain(t('col_votes')))} ${_fmt(g.votes)}</small><small>${(g.seats.length / seats.length * 100).toLocaleString(loc(), { maximumFractionDigits: 1 })}%</small>
      </button>
      ${members.map(m => `<button type="button" class="sn-member" data-party="${pid}" data-name="${escapeHtml(m.username || '')}" data-uid="${escapeHtml(m.userId || '')}">
        ${_face(m)}<span>${escapeHtml(m.username || '—')}</span>${perHead ? `<b>${_fmt(m.userVotes || 0)}</b>` : ''}</button>`).join('')}
    </section>`;
  }).join('');
  el.onclick = (e) => {
    const head = e.target.closest('.sn-phead'), m = e.target.closest('.sn-member');
    if (head?.dataset.party) _pickParty(head.dataset.party);
    else if (m) { const s = seats.find(x => x.userId && x.userId === m.dataset.uid); if (s) openPlayerCard(s); }
  };
}

/** La barra dei seggi, con la tacca della maggioranza: dice a colpo d'occhio
 *  quali partiti in fila bastano a governare. */
function _renderBar(seats) {
  const el = $('senateBar');
  if (!el) return;
  const maj = Math.floor(seats.length / 2) + 1;
  el.hidden = !seats.length;
  el.innerHTML = `<div class="sn-track">${_groups(seats).map(g => `<i style="flex-grow:${g.seats.length};background:${g.color}" title="${escapeHtml(`${g.name}: ${g.seats.length}`)}"></i>`).join('')}
      <span class="sn-maj" style="inset-inline-start:${maj / Math.max(1, seats.length) * 100}%"></span></div>
    <div class="sn-barl"><span>${escapeHtml(pT('seats_n', { n: seats.length }))}</span><span>${escapeHtml(_plain(t('stat_majority')))} <b>${maj}</b></span></div>`;
}

// ── TABELLA ──
function _renderTable(all) {
  const seats = _sortSeats(all.filter(_matches));
  // In un congresso a liste voti e livello per persona non esistono: una
  // colonna di trattini non dice niente.
  const votes = all.some(s => s.userVotes != null), level = all.some(s => s.level != null);
  const cols = [['name', 'col_senator'], ['party', 'col_party'], votes && ['votes', 'col_votes'], level && ['level', 'col_level']].filter(Boolean);
  seatsContainer.style.height = '';
  seatsContainer.innerHTML = `<table class="sn-table"><thead><tr><th>#</th>${cols.map(([k, l]) =>
    `<th aria-sort="${_sortKey === k ? (_sortDir > 0 ? 'ascending' : 'descending') : 'none'}"${k === 'votes' || k === 'level' ? ' class="n"' : ''}><button type="button" data-sort="${k}">${escapeHtml(_plain(t(l)))}${_sortKey === k ? (_sortDir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`).join('')}</tr></thead>
    <tbody>${seats.map((s, i) => `<tr data-uid="${escapeHtml(s.userId || '')}"><td>${i + 1}</td>
      <td><button type="button" class="sn-who">${_face(s)}${escapeHtml(s.username || '—')}</button></td>
      <td><i style="background:${s.color}"></i>${escapeHtml(s.party)}</td>
      ${votes ? `<td class="n">${s.userVotes != null ? _fmt(s.userVotes) : '—'}</td>` : ''}${level ? `<td class="n">${s.level ?? '—'}</td>` : ''}</tr>`).join('')}</tbody></table>`;
  seatsContainer.querySelector('thead').onclick = (e) => {
    const key = e.target.closest('[data-sort]')?.dataset.sort;
    if (!key) return;
    if (_sortKey === key) _sortDir *= -1; else { _sortKey = key; _sortDir = key === 'name' || key === 'party' ? 1 : -1; }
    _renderTable(all);
  };
  seatsContainer.querySelector('tbody').onclick = (e) => {
    const s = e.target.closest('.sn-who') && all.find(x => x.userId && x.userId === e.target.closest('tr').dataset.uid);
    if (s) openPlayerCard(s);
  };
  _applyFocus();
}

function _applyFiltersAndRender() {
  const all = _flattenSeats(_parties);
  emptyMsg.style.display = all.length ? 'none' : 'block';
  overlay.classList.toggle('sn-tableview', _viewMode === 'table');
  _renderFacts(all);
  _renderAside(all);
  _renderBar(all);
  if (!all.length) { seatsContainer.innerHTML = ''; subtitle.textContent = ''; return; }
  subtitle.textContent = t('senate_subtitle_count', { seats: all.length, factions: new Set(all.map(s => s.key)).size });
  if (_viewMode === 'table') _renderTable(all); else _renderChamber(all);
}

/** Governo, alleati e conteggio dei partiti arrivano dopo i seggi. Il blocco
 *  del governo decide quanto è largo il centro dell'arco: si ridisegna. */
function _afterDetails(forCountry) {
  if (forCountry !== currentCountryId || !overlay.classList.contains('active')) return;
  _renderGovPanel();
  if (_viewMode === 'table') _renderFacts(_flattenSeats(_parties)); else _applyFiltersAndRender();
}

// ── PUBLIC API ──
export function render(parties) {
  _parties = parties || [];
  _applyFiltersAndRender();

  const filterSelect = document.getElementById('senatePartyFilter');
  if (filterSelect) {
    const currentVal = filterSelect.value;
    const uniqueParties = [];
    const seen = new Set();
    _flattenSeats(_parties).forEach(s => {
      if (s.partyId && !seen.has(s.partyId)) {
        seen.add(s.partyId);
        uniqueParties.push({ id: s.partyId, name: s.party });
      }
    });
    filterSelect.innerHTML = `<option value="all">${t('all_parties')}</option>`;
    uniqueParties.sort((a, b) => a.name.localeCompare(b.name));
    uniqueParties.forEach(p => {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      filterSelect.appendChild(opt);
    });
    // Il partito scelto non esiste nell'assemblea nuova: si riparte da tutti
    // (prima il menu tornava su «tutti» ma il filtro restava attivo).
    const keep = currentVal && seen.has(currentVal);
    filterSelect.value = keep ? currentVal : 'all';
    if (!keep && _partyFilter !== 'all') { _partyFilter = 'all'; _viewMode === 'table' ? _applyFiltersAndRender() : _applyFocus(); }
  }
}

// ── SELETTORI NAZIONE + ELEZIONE (dentro la vista senato) ──
// Riusano lo stato globale dell'app (currentCountryId, loadElection, ecc.)
// così cambiare nazione/elezione da qui resta coerente col resto della UI
// (countrySelect principale, congress-view dietro le quinte) anche quando
// si richiude l'overlay.
async function _populateSenateSelectors() {
  const countrySel = document.getElementById('senateCountrySelect');
  const electionSel = document.getElementById('senateElectionSelect');
  if (!countrySel || !electionSel) return;

  if (!countrySel._loaded) {
    try {
      // Fase 2 follow-up: elenco condiviso con Diplomacy (src/shared/countries.js).
      const raw = await getAllCountries();
      const items = raw.slice().sort((a, b) => (a.name || '').localeCompare(b.name || ''));
      countrySel.innerHTML = '';
      items.forEach(c => {
        countryNamesMap.set(c._id, c.name);
        const opt = document.createElement('option');
        opt.value = c._id;
        opt.textContent = c.name || c._id;
        countrySel.appendChild(opt);
      });
      countrySel._loaded = true;
    } catch (err) {
      console.warn('Senate: unable to load countries', err);
    }
  }
  if (countrySel._loaded) countrySel.value = currentCountryId;

  await _populateSenateElections(currentCountryId, electionSel);
}

// Ordina per data di inizio voto reale (più affidabile di createdAt, che
// in alcuni casi non riflette l'ordine cronologico effettivo delle
// elezioni); a parità, l'_id Mongo incorpora un timestamp di creazione ed
// è quindi un buon spareggio.
function _electionSortKey(e) {
  const ts = new Date(e.votesStartAt || e.votesEndAt || e.createdAt || 0).getTime();
  return isNaN(ts) ? 0 : ts;
}
function _sortElectionsDesc(list) {
  return [...list].sort((a, b) => {
    const diff = _electionSortKey(b) - _electionSortKey(a);
    if (diff !== 0) return diff;
    return String(b._id || '').localeCompare(String(a._id || ''));
  });
}

async function _populateSenateElections(countryId, electionSel) {
  electionSel.innerHTML = `<option value="">${t('senate_loading_elections') || '…'}</option>`;
  try {
    const data = await localFetch('/elections', { countryId });
    const congress = _sortElectionsDesc((data?.items || []).filter(e => e.type === 'congress'));
    electionSel.innerHTML = '';
    congress.forEach(e => {
      const opt = document.createElement('option');
      opt.value = e._id;
      opt.textContent = new Date(e.createdAt).toLocaleDateString(loc());
      electionSel.appendChild(opt);
    });
    const keepCurrent = countryId === currentCountryId && currentCongressElectionId &&
      congress.some(e => e._id === currentCongressElectionId);
    electionSel.value = keepCurrent ? currentCongressElectionId : (congress[0]?._id || '');
    return congress;
  } catch (err) {
    console.warn('Senate: unable to load elections', err);
    electionSel.innerHTML = '';
    return [];
  }
}

// Carica l'elezione scelta riusando la pipeline standard dell'app
// (main.js → loadElection → loadCongressElection), che aggiorna
// lastElectedParties (config.js): qui basta poi ridisegnare l'arco con quello.
async function _loadSenateElection(electionId) {
  if (!electionId) return;
  if (subtitle) subtitle.textContent = t('senate_subtitle_loading');
  try {
    if (_loadElection) await _loadElection(electionId);
    render(lastElectedParties || []);
  } catch (err) {
    console.warn('Senate: unable to load election', err);
  }
}

async function _onSenateCountryChange(newCountryId) {
  if (!newCountryId || newCountryId === currentCountryId) return;
  setCurrentCountryId(newCountryId);
  try { localStorage.setItem('preferredCountryId', newCountryId); } catch (_) { }
  // Invalida le cache legate alla nazione precedente: governo e conteggio
  // partiti vanno ricaricati per la nuova nazione selezionata.
  _govData = null; _govDataCountryId = null;
  _totalPartiesCount = null; _totalPartiesCountryId = null;
  _alliesCount = null; _govOpen = false; _renderGovPanel();

  // Tiene allineato il selettore nazione principale della pagina (dietro
  // l'overlay), così quando si chiude la vista senato l'app resta coerente.
  const mainSel = document.getElementById('countrySelect');
  if (mainSel?.tomselect) mainSel.tomselect.setValue(newCountryId, true);
  else if (mainSel) mainSel.value = newCountryId;

  try {
    // Fase 2 follow-up: elenco condiviso con Diplomacy invece di una
    // fetch dedicata (era { useCache: false } per forzare freschezza).
    const countries = await getAllCountries();
    setCurrentCountryData(countries.find(c => c._id === newCountryId) || null);
  } catch (_) { setCurrentCountryData(null); }

  const electionSel = document.getElementById('senateElectionSelect');
  await _populateSenateElections(newCountryId, electionSel);
  if (electionSel.value) await _loadSenateElection(electionSel.value);
  else {
    setLastElectedParties([]);
    render([]);
  }

  // Governo e conteggio partiti della nuova nazione: non bloccano il resto
  // (già renderizzato sopra con i dati elettorali), la box si aggiorna
  // appena pronti.
  Promise.all([_ensureGovernment(), _ensureTotalPartiesCount(), _ensureAllies()]).then(() => _afterDetails(newCountryId));
}

// Carica (se serve) i dati della nazione correntemente selezionata: si
// appoggia alla stessa variabile globale currentCountryData usata dal
// resto dell'app (config.js/main.js). Se al momento dell'apertura del
// pannello è già valorizzata per la nazione giusta (caso normale, perché
// main.js la carica al boot prima che l'utente possa aprire il senato),
// non rifà nessuna fetch.
async function _ensureCurrentCountryData() {
  if (currentCountryData?._id === currentCountryId) return;
  try {
    // Fase 2 follow-up: elenco condiviso con Diplomacy invece di una
    // fetch dedicata (era { useCache: false } per forzare freschezza).
    const items = await getAllCountries();
    items.forEach(c => countryNamesMap.set(c._id, c.name));
    setCurrentCountryData(items.find(c => c._id === currentCountryId) || null);
  } catch (err) {
    console.warn('Senate: unable to load current country data', err);
  }
}

// Governo in carica (presidente + ministri) — riusa getGovernmentWithDetails
// già definita in congress.js, iniettata via setSenateDeps (Stage 8).
async function _ensureGovernment() {
  if (_govDataCountryId === currentCountryId && _govData !== null) return;
  _govDataCountryId = currentCountryId;
  try {
    _govData = _getGovernmentWithDetails
      ? await _getGovernmentWithDetails(currentCountryId)
      : null;
  } catch (err) {
    console.warn('Senate: unable to load government', err);
    _govData = null;
  }
}

// Numero totale di partiti registrati nel paese (non solo quelli con seggi
// in senato) — riusa loadPartiesForCountry già definita in congress.js,
// iniettata via setSenateDeps (Stage 8), che come effetto collaterale
// popola anche partyNamesMap per TUTTI i partiti del paese (utile anche
// per risolvere il nome del ruling party).
async function _ensureTotalPartiesCount() {
  if (_totalPartiesCountryId === currentCountryId && _totalPartiesCount !== null) return;
  _totalPartiesCountryId = currentCountryId;
  try {
    const parties = _loadPartiesForCountry
      ? await _loadPartiesForCountry(currentCountryId)
      : [];
    _totalPartiesCount = parties.length;
  } catch (err) {
    console.warn('Senate: unable to load total parties count', err);
    _totalPartiesCount = null;
  }
}

/** Alleati = chi sta nella stessa alleanza. Il campo `allies` del gioco è
 *  fermo al 10 giugno 2026 e non va usato (vedi CLAUDE.md). */
async function _ensureAllies() {
  try {
    const all = await getAllCountries();
    const mine = all.find(c => c._id === currentCountryId)?.allianceId;
    _alliesCount = mine ? all.filter(c => c.allianceId === mine).length - 1 : 0;
  } catch { _alliesCount = null; }
}

export function open() {
  if (!overlay) return;
  overlay.classList.add('active');
  document.body.style.overflow = 'hidden';
  pushBack('political/senate', close, () => overlay.classList.contains('active'), { senate: 1 });
  trackEvent('senate-view-open', { countryId: currentCountryId });
  if (!_resizeListenerBound) {
    _resizeListenerBound = true;
    let timer = null;
    window.addEventListener('resize', () => {
      if (!overlay.classList.contains('active')) return;
      clearTimeout(timer);
      timer = setTimeout(() => { if (_viewMode !== 'table') _applyFiltersAndRender(); }, 150);
    });
  }
  _bindControls();
  _drawn = '';
  render(lastElectedParties || []);
  _populateSenateSelectors();
  const at = currentCountryId;
  Promise.all([_ensureCurrentCountryData(), _ensureGovernment(), _ensureTotalPartiesCount(), _ensureAllies()]).then(() => _afterDetails(at));
}

export function close() {
  if (!overlay) return;
  overlay.classList.remove('active');
  _govOpen = false; _renderGovPanel();
  document.body.style.overflow = '';
  dropBack('political/senate');
  trackEvent('senate-view-close');
}

function _bindControls() {
  const search = document.getElementById('senateSearch');
  const filter = document.getElementById('senatePartyFilter');
  const toggle = document.getElementById('senateViewToggle');
  const countrySel = document.getElementById('senateCountrySelect');
  const electionSel = document.getElementById('senateElectionSelect');

  if (countrySel && !countrySel._listener) {
    countrySel._listener = true;
    countrySel.addEventListener('change', () => _onSenateCountryChange(countrySel.value));
  }
  if (electionSel && !electionSel._listener) {
    electionSel._listener = true;
    electionSel.addEventListener('change', () => _loadSenateElection(electionSel.value));
  }
  if (search && !search._listener) {
    search._listener = true;
    search.addEventListener('input', () => {
      _searchTerm = search.value.trim();
      if (_viewMode === 'table') _applyFiltersAndRender(); else _applyFocus();
    });
  }
  if (filter && !filter._listener) {
    filter._listener = true;
    filter.addEventListener('change', () => {
      _partyFilter = filter.value;
      if (_viewMode === 'table') _applyFiltersAndRender(); else _applyFocus();
    });
  }
  if (toggle && !toggle._listener) {
    toggle._listener = true;
    toggle.addEventListener('click', () => {
      _viewMode = _viewMode === 'semicircle' ? 'table' : 'semicircle';
      toggle.textContent = _plain(t(_viewMode === 'semicircle' ? 'senate_table_toggle' : 'senate_arc_toggle'));
      _applyFiltersAndRender();
    });
  }
}

/**
 * Lookup DOM (era cattura a top-level dell'IIFE) + wiring dei bottoni
 * open/close (era su document.addEventListener('DOMContentLoaded', ...),
 * mai più utile fuori da un documento iframe a sé stante) — chiamata da
 * main.js (Stage 8) subito dopo il mount del template in #wp-political-root.
 * Idempotente: può essere richiamata più volte senza doppio-wiring grazie
 * ai flag `_listener` già presenti su ciascun elemento (vedi _bindControls).
 */
export function initSenateView() {
  overlay = document.getElementById('senateOverlay');
  seatsContainer = document.getElementById('senateSeats');
  emptyMsg = document.getElementById('senateEmpty');
  subtitle = document.getElementById('senateSubtitle');

  document.getElementById('senateViewBtn')?.addEventListener('click', open);
  document.getElementById('senateCloseBtn')?.addEventListener('click', close);
  overlay?.addEventListener('click', e => {
    if (!e.target.closest('[data-gov]')) return;
    _govOpen = !_govOpen;
    _renderGovPanel();
  });
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || !overlay?.classList.contains('active') || document.querySelector('.pc-modal-overlay')) return;
    // Un Esc chiude una cosa sola: vedi _pcEscHandler in parliament.js.
    e.stopImmediatePropagation();
    if (_govOpen) { _govOpen = false; _renderGovPanel(); } else close();
  }, true);
}

// Namespace di comodo, per i chiamanti (congress.js, Stage 7) che preferiscono
// `SenateView.open()` invece di un import nominale — stesso identificatore
// dell'originale, solo che ora è un oggetto di funzioni già importate invece
// che il valore di ritorno di un IIFE.
export const SenateView = { open, close, render, initSenateView, setSenateDeps };
