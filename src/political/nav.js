/* ══════════════════════════════════════════════════════════════
   WarEra+ — Political: testata, linguette e barra dell'elezione
   ------------------------------------------------------------------
   Rifacimento del 2026-12-22. Prima in cima c'erano 13 comandi in fila
   (viste, nazione, elezione, «Carica», stato, lingua, Ko-fi): 490 px su
   telefono prima del primo dato, e tre bottoni sempre colorati che non
   dicevano dove si era.

   Ora tre righe, ognuna con un compito:
     · la testata dice DI CHI si parla (nazione, presidente, partito);
     · le linguette dicono DOVE si è;
     · la barra sotto sceglie QUALE elezione, e c'è solo dove serve.

   ⚠️ Le viste restano quelle di prima, con i loro id: questo modulo non
   le disegna, segue quale è aperta. Lo avvisano showView/showPartyView
   (ui.js) e hideOtherViews (plusViews.js), quindi la linguetta è giusta
   anche quando la vista si apre da fuori (link, pannello nazione, Mondo).

   Il SIMULATORE non è una vista: è un pannello del congresso, mostrato da
   solo (`data-tab="sim"` sul root, le regole in politicalIns.css). Per
   questo chi lo apre passa comunque da un congresso caricato.

   Il selettore vero resta #electionSelect, nascosto: lo leggono il senato,
   i grafici e loadElection. Quello che si vede elenca solo le elezioni del
   tipo della linguetta e scrive lì.
   ══════════════════════════════════════════════════════════════ */

import {
  escapeHtml, currentCountryId, currentCountryData, electionHistory,
  partyNamesMap, getPartyColor,
} from './config.js';
import { pT } from './plusI18n.js';
import { getFlagUrl } from '../panel/nationFlag.js';
import { wireTabKeys } from '../shared/insHead.js';

const VIEW_TAB = { congress: 'parl', president: 'gov', party: 'party', history: 'history', votes: 'votes', world: 'world' };
const TAB_TYPE = { parl: 'congress', sim: 'congress', gov: 'president' };

let _go = {};               // cosa fa ogni linguetta, da main.js
let _wantSim = false;       // chi è sul Simulatore ci resta mentre il congresso si carica
let _shown = null;          // l'elezione a schermo
const _president = new Map(); // nazione → { id, name, avatar }

const $ = (id) => document.getElementById(id);
const root = () => $('wp-political-root');
const loc = () => document.documentElement.lang || undefined;
const ms = (d) => (d ? new Date(d).getTime() : NaN);

export function currentTab() { return root()?.dataset.tab || ''; }

/** Il tipo di elezione da aprire per primo: chi cambia nazione stando sul
 *  Governo resta sul Governo. '' = l'ultima, di qualunque tipo. */
export function preferredType() { return TAB_TYPE[currentTab()] || ''; }

/** L'elezione da cui partire per una linguetta. Il simulatore ha bisogno di
 *  un congresso in cui si sia almeno iniziato a votare. */
export function latestOf(type, { started = false } = {}) {
  return electionHistory
    .filter(e => (!type || e.type === type) && (!started || !(ms(e.votesStartAt) > Date.now())))
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0] || null;
}

/* ── Linguette ── */

export function navOnView(view) {
  let tab = VIEW_TAB[view];
  if (!tab || !root()) return;
  if (view === 'congress' && _wantSim) tab = 'sim';
  if (tab !== 'sim' && view !== 'congress') _wantSim = false;
  setTab(tab);
}

function setTab(tab) {
  root().dataset.tab = tab;
  root().querySelectorAll('.wp-pol-tab').forEach(b => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
    b.tabIndex = on ? 0 : -1;
  });
  const active = root().querySelector('.wp-pol-tab.active');
  const bar = active?.parentElement;
  // Su telefono la fila scorre di lato: la voce scelta non resta fuori.
  if (bar && bar.scrollWidth > bar.clientWidth) {
    bar.scrollTo({ left: active.offsetLeft - (bar.clientWidth - active.offsetWidth) / 2, behavior: 'smooth' });
  }
  renderElectionBar();
}

export function initNav(actions) {
  _go = actions;
  const bar = root()?.querySelector('.wp-pol-tabs');
  if (!bar) return;
  bar.addEventListener('click', (e) => {
    const b = e.target.closest('.wp-pol-tab');
    if (!b) return;
    _wantSim = b.dataset.tab === 'sim';
    _go[b.dataset.tab]?.();
  });
  wireTabKeys(root());

  $('wpPolHead').addEventListener('click', (e) => {
    const b = e.target.closest('[data-go]');
    if (b) { _wantSim = false; _go[b.dataset.go]?.(b.dataset.party); }
  });

  $('wpPolElSelect').addEventListener('change', (e) => _go.election(e.target.value));
  $('wpPolElBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const sel = $('wpPolElSelect');
    const i = sel.selectedIndex + Number(b.dataset.step);
    if (i < 0 || i >= sel.options.length) return;
    sel.selectedIndex = i;
    _go.election(sel.value);
  });
}

/* ── Barra dell'elezione ── */

export function setShownElection(election) {
  _shown = election;
  renderElectionBar();
}

function day(d) { return new Date(d).toLocaleDateString(loc(), { day: 'numeric', month: 'long' }); }

export function renderElectionBar() {
  const bar = $('wpPolElBar');
  if (!bar) return;
  const tab = currentTab();
  const type = TAB_TYPE[tab];
  const list = type ? electionHistory.filter(e => e.type === type)
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)) : [];
  bar.hidden = !list.length;
  if (!list.length) return;

  const sel = $('wpPolElSelect');
  const id = _shown?.type === type ? _shown._id : list[0]._id;
  // Due elezioni nello stesso mese (rifatte, anticipate): lì serve il giorno.
  const month = (e) => new Date(e.votesEndAt || e.createdAt).toLocaleDateString(loc(), { month: 'long', year: 'numeric' });
  const seen = {};
  list.forEach(e => { const m = month(e); seen[m] = (seen[m] || 0) + 1; });
  sel.innerHTML = list.map(e => {
    const m = month(e);
    const label = seen[m] > 1 ? new Date(e.votesEndAt || e.createdAt).toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' }) : m;
    return `<option value="${escapeHtml(e._id)}">${escapeHtml(label)}</option>`;
  }).join('');
  sel.value = id;
  sel.setAttribute('aria-label', pT('pick_election'));

  const at = list.findIndex(e => e._id === id);
  const [older, newer] = [bar.querySelector('[data-step="1"]'), bar.querySelector('[data-step="-1"]')];
  older.disabled = at >= list.length - 1;
  newer.disabled = at <= 0;
  older.title = pT('older'); older.setAttribute('aria-label', pT('older'));
  newer.title = pT('newer'); newer.setAttribute('aria-label', pT('newer'));

  const e = (_shown?._id === id && _shown) || list[at];
  const now = Date.now(), s = ms(e?.votesStartAt), f = ms(e?.votesEndAt);
  const st = $('wpPolElState');
  const phase = !(s && f) ? '' : now < s ? 'cand' : now <= f ? 'live' : 'done';
  st.dataset.phase = phase;
  st.textContent = phase ? pT(`st_${phase}`, { d: day(phase === 'cand' ? s : f) }) : '';
}

/* ── Testata ── */

export function setHeadPresident(countryId, p) {
  if (!p?.name) return;
  // Il presidente in carica (dal governo) vince su quello dell'elezione:
  // fra due voti può esserci stato un impeachment.
  if (_president.get(countryId)?.now && !p.now) return;
  _president.set(countryId, p);
  if (countryId === currentCountryId) renderHead();
}

/** Chi ha vinto l'ultima presidenziale chiusa: solo l'id, dallo storico che
 *  c'è già. Il nome lo porta chi sta già chiedendo dei giocatori. */
export function electedPresidentId() {
  const e = electionHistory
    .filter(x => x.type === 'president' && ms(x.votesEndAt) < Date.now())
    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))[0];
  const c = (e?.candidates || []).find(x => x.isElected);
  const id = c?.user || c?.userId || e?.electedCandidates?.[0];
  return id ? String(id) : null;
}

const partyBtn = (label, pid) => {
  const name = pid && partyNamesMap.get(pid);
  return name ? `<button type="button" class="wp-pol-fact" data-go="party" data-party="${escapeHtml(pid)}">
      <span>${escapeHtml(label)}</span><b><i style="background:${getPartyColor(pid)}"></i>${escapeHtml(name)}</b></button>` : '';
};

export function renderHead() {
  const c = currentCountryData;
  const h1 = $('wpPolNation');
  if (!h1 || !c) return;
  h1.textContent = c.name || '';
  const flag = $('wpPolFlag');
  const src = c.code ? getFlagUrl(String(c.code).toLowerCase()) || '' : '';
  flag.hidden = !src;
  if (src && flag.getAttribute('src') !== src) flag.src = src;

  const p = _president.get(currentCountryId);
  $('wpPolFacts').innerHTML = [
    p ? `<button type="button" class="wp-pol-fact" data-go="gov">
        <span>${escapeHtml(p.now ? pT('role_president') : pT('president_elected'))}</span>
        <b>${p.avatar ? `<img src="${escapeHtml(p.avatar)}" alt="" loading="lazy">` : ''}${escapeHtml(p.name)}</b></button>` : '',
    partyBtn(pT('ruling'), c.rulingParty && String(c.rulingParty)),
  ].join('');
}

/** Lingua cambiata: i testi che non passano da data-wp-pt. */
export function refreshNavTexts() {
  root()?.querySelector('.wp-pol-tabs')?.setAttribute('aria-label', pT('tabs_label'));
  const pick = root()?.querySelector('.wp-pol-pick');
  if (pick) pick.dataset.label = pT('change_nation');
  renderHead();
  renderElectionBar();
}
