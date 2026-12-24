/* ══════════════════════════════════════════════════════════════
   WarEra+ — Esplora Unità Militari: scheda di una singola unità
   ------------------------------------------------------------------
   Due fasi, così la scheda appare subito e non dopo due round-trip:

     1) disegno immediato con quello che la directory ha già in memoria
        (nome, avatar, nazione, livello, le sei classifiche) — zero attesa;
     2) mu.getById per i MEMBRI (l'unico campo che la proiezione lean del
        server toglie), poi un solo batch user.getUserLite per dare a
        ognuno nome, avatar, livello e danni settimanali.

   La riga (2) è l'unico traffico che questa vista genera oltre alla
   directory, e solo per l'unità che l'utente apre davvero: cachearla lato
   server per tutte le ~1400 unità sarebbe poll sprecato su dati che
   cambiano di continuo (i membri entrano ed escono).

   Le classifiche NON si chiedono a ranking.getRanking: ogni MU porta con
   sé le proprie `rankings` (verificato dal vivo), quindi sono già qui.
   ══════════════════════════════════════════════════════════════ */

import { ladderHtml, profileHtml, profileRowHtml, compareRow, insT } from '../shared/insHead.js';
import { MU_RANKING_TYPES, fetchMuDetail, fetchMuLeague, fetchUsersLite } from './api.js';
import { muLeagueHtml, muTypeBadge } from './muType.js';
import { muT, muPillLabels } from './i18n.js';
import { isPinned, togglePin } from '../app/pins.js';
import { classifyPlaystyle, countPlaystyles, noteOf, playstyleBarHtml } from './playstyle.js';
import { trackEvent } from '../shared/analytics.js';
import { pillColumnsHtml, resourceBarHtml } from '../shared/pillStatus.js';
import { avatarImg, countryName, dominantCountry, escapeHtml, flagImg, fmtCompact, fmtDate, fmtFull, fmtRelative, tierBadge, tierOf } from './ui.js';
import { ensureDailyDamage, muDamageToday, dailyDamageLabel } from '../shared/dailyDamage.js';
// L'etichetta della finestra ("Oggi" / "Dalle HH:MM") vive nel dizionario
// dello shell, non in quello locale della vista MU: si prende da lì.
import { t as sharedT } from '../shared/i18n.js';

const APP_BASE = 'https://app.warera.io';

// La scheda mostra le SEI classifiche e nient'altro di numerico. Verificato
// sull'intera directory (1379 unità): leveling.level vale 1 per tutte e
// leveling.monthlyDamages vale 0 per tutte — campi che il gioco oggi non
// alimenta, identici ovunque, quindi in scheda sarebbero solo rumore. Anche
// mercenaryReputation coincide (salvo 4 unità, per un arrotondamento) col
// valore della classifica muReputation, che ha già la sua casella. I campi
// restano comunque nella cache lato server e lato client: se il gioco li
// attiverà, rimetterli sarà un cambio di sola UI.

let hostEl = null;
let ctx = null;
let currentMu = null;

export function renderMuDetail(host, muId, context) {
  hostEl = host;
  ctx = context;
  currentMu = ctx.directory.find(m => m._id === muId) || null;
  // Unità nuova: i membri della precedente non c'entrano più. L'ordinamento
  // scelto invece resta, è una preferenza di lettura.
  _members = [];

  if (!currentMu) {
    // Unità creata dopo l'ultimo poll del server (la directory si aggiorna
    // ogni 30 min): non c'è motivo di dire "non esiste", basta chiedere il
    // dettaglio e disegnare da quello.
    host.innerHTML = `<div class="wp-mu-empty">${escapeHtml(muT('loading'))}</div>`;
    fetchMuDetail(muId)
      .then(detail => {
        if (!detail) throw new Error('vuoto');
        currentMu = detail;
        paintHeader();
        paintMembers(detail);
      })
      .catch(() => { host.innerHTML = `<div class="wp-mu-empty">${escapeHtml(muT('detailError'))}</div>`; });
    return;
  }

  paintHeader();
  loadMembers(muId);
  trackEvent('mu-detail-open', { muId });
}

function paintHeader() {
  const m = currentMu;
  const pinned = isPinned('mu', m._id);

  hostEl.innerHTML = `
    <div class="wp-mu-detail">
      <div class="ins-topline">
        <button type="button" class="ins-link" id="wp-mu-back"><span aria-hidden="true">←</span> ${escapeHtml(muT('back'))}</button>
        <span class="ins-actions">
          <button type="button" class="wp-mu-pin${pinned ? ' wp-mu-pin-on' : ''}" id="wp-mu-pin"
                  title="${escapeHtml(muT(pinned ? 'unpin' : 'pin'))}" aria-label="${escapeHtml(muT(pinned ? 'unpin' : 'pin'))}">★</button>
          ${ctx.onCompare ? `<button type="button" class="wp-mu-compare-btn" id="wp-mu-compare">${escapeHtml(muT('cmpCompare'))}</button>` : ''}
        </span>
      </div>
      <div class="ins-top">
        ${headLadder(m)}
        ${headProfile(m)}
      </div>

      <section id="wp-mu-league" class="wp-mu-league-box" hidden></section>

      <section id="wp-mu-pills"></section>

      <section id="wp-mu-playstyle"></section>

      <section id="wp-mu-composition"></section>

      <section class="wp-mu-members">
        <h3 class="wp-mu-section-title">
          ${escapeHtml(muT('memberList'))} <span class="wp-mu-count" id="wp-mu-member-count"></span>
          <div class="wp-mu-member-tools">
            <label class="wp-mu-member-sort">
              <span>${escapeHtml(muT('memberSortBy'))}</span>
              <select id="wp-mu-member-sort">
                ${MEMBER_SORTS.map(o => `<option value="${o.key}">${escapeHtml(muT(o.label))}</option>`).join('')}
              </select>
            </label>
            <div class="wp-mu-viewswitch" id="wp-mu-member-view" role="group">
              <button type="button" data-view="list" class="${_memberView === 'list' ? 'active' : ''}">${escapeHtml(muT('viewList'))}</button>
              <button type="button" data-view="cards" class="${_memberView === 'cards' ? 'active' : ''}">${escapeHtml(muT('viewCards'))}</button>
            </div>
          </div>
        </h3>
        <div id="wp-mu-member-list"><div class="wp-mu-empty">${escapeHtml(muT('membersLoading'))}</div></div>
      </section>
    </div>`;

  const sortSel = hostEl.querySelector('#wp-mu-member-sort');
  if (sortSel) {
    sortSel.value = _memberSort;
    sortSel.addEventListener('change', (e) => {
      _memberSort = e.target.value;
      // Riordino in posto: i membri sono già in memoria, nessuna fetch.
      renderMemberList();
      trackEvent('mu-member-sort', { key: _memberSort });
    });
  }

  const viewSwitch = hostEl.querySelector('#wp-mu-member-view');
  if (viewSwitch) {
    viewSwitch.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-view]');
      if (!btn || btn.dataset.view === _memberView) return;
      _memberView = btn.dataset.view;
      try { localStorage.setItem(MEMBER_VIEW_KEY, _memberView); } catch { /* storage negato: la vista resta per la sessione */ }
      viewSwitch.querySelectorAll('button').forEach(b => b.classList.toggle('active', b.dataset.view === _memberView));
      renderMemberList();
      trackEvent('mu-member-view', { view: _memberView });
    });
  }

  hostEl.querySelector('#wp-mu-back').addEventListener('click', () => ctx.onBack());
  hostEl.querySelector('.ins-ladder')?.addEventListener('click', (e) => {
    const near = e.target.closest('[data-mu-near]');
    if (near) ctx.onOpenMu?.(near.dataset.muNear);
  });
  // WarEra+: dritti al confronto 1 vs 1 con questa unità già scelta.
  hostEl.querySelector('#wp-mu-compare')?.addEventListener('click', () => ctx.onCompare(m._id));
  hostEl.querySelector('#wp-mu-pin').addEventListener('click', (e) => {
    const now = togglePin('mu', m._id, { name: m.name, avatarUrl: m.avatarUrl, country: m.country });
    e.currentTarget.classList.toggle('wp-mu-pin-on', now);
    e.currentTarget.title = muT(now ? 'unpin' : 'pin');
    e.currentTarget.setAttribute('aria-label', e.currentTarget.title);
  });

  paintTodayCard(m);
  paintLeague(m._id);
}

/* ── La testata (src/shared/insHead.js) ──
   L'unità nella classifica del danno settimanale e le altre misure su un
   asse, contro tutte le unità della directory: è già in memoria, zero
   richieste. Il pallino accanto alla posizione è il livello che le dà il
   gioco (bronzo, argento, oro…), che prima colorava l'intera pastiglia. */
const HEAD_TYPE = 'muWeeklyDamages';
const rankValue = (m, type) => Number(m.rankings?.[type]?.value) || 0;

function tierPos(r) {
  if (!r?.rank) return `<span class="ins-pos">${escapeHtml(muT('unranked'))}</span>`;
  const tier = tierOf(r);
  return `<span class="ins-pos" title="${escapeHtml(tier)}"><i class="ins-tierdot wp-mu-tier-${escapeHtml(tier)}"></i>#${r.rank}</span>`;
}

/** La directory, con dentro l'unità anche se è nata dopo l'ultimo giro. */
function allUnits(m) {
  return ctx.directory.some(d => d._id === m._id) ? ctx.directory : [...ctx.directory, m];
}

function headLadder(m) {
  const items = allUnits(m)
    .map(d => ({ id: d._id, name: d.name, avatar: d.avatarUrl, v: rankValue(d, HEAD_TYPE), pos: d.rankings?.[HEAD_TYPE]?.rank }))
    .sort((a, b) => b.v - a.v);
  return ladderHtml({
    caption: muT(HEAD_TYPE), items, id: m._id, attr: 'data-mu-near', fmt: fmtCompact, fmtGap: fmtCompact,
    imgHtml: (x, cls) => avatarImg(x.avatar, x.name, `wp-mu-avatar ${cls}`),
    me: {
      posHtml: tierPos(m.rankings?.[HEAD_TYPE]),
      valAttr: `title="${escapeHtml(fmtFull(rankValue(m, HEAD_TYPE)))}"`,
      subHtml: '<span id="wp-mu-today"></span>',
      factsHtml: `
        <span>${escapeHtml(muT('registeredIn'))} ${flagImg(m.country)} <b>${escapeHtml(countryName(m.country))}</b></span>
        <span id="wp-mu-head-defacto">${deFactoBadge(dominantCountry(m))}</span>
        <span id="wp-mu-head-type" class="wp-mu-head-type">${typeLineHtml(m)}</span>
        <span>${escapeHtml(muT('created'))} <b>${escapeHtml(fmtDate(m.createdAt))}</b></span>`,
    },
  });
}

function headProfile(m) {
  const units = allUnits(m);
  const rank = (type) => compareRow({
    key: type, label: muT(type), val: fmtCompact(rankValue(m, type)), v: rankValue(m, type),
    all: units.map(d => rankValue(d, type)), posHtml: tierPos(m.rankings?.[type]), tipExtra: fmtFull(rankValue(m, type)),
  });
  const size = (d) => d.memberCount ?? d.members?.length ?? 0;
  return profileHtml({
    groups: [{ rows: [
      ...MU_RANKING_TYPES.filter(t => t !== HEAD_TYPE).map(rank),
      compareRow({ key: 'members', label: muT('members'), val: String(size(m) || '—'), valAttr: 'id="wp-mu-head-members"', v: size(m), all: units.map(size) }),
      fighterRow(null),
    ] }],
    note: insT('note', { n: units.length }),
  });
}

/** Danno settimanale per combattente: arriva coi membri (paintFighterCard)
 *  e non ha un confronto, perché delle altre unità i membri non ci sono. */
function fighterRow(f) {
  return compareRow({
    key: 'fighters', label: muT('perFighter'), val: f ? fmtCompact(f.avg) : '—', v: null,
    posHtml: f ? `<span class="ins-pos">${f.n}/${f.of}</span>` : '',
    tipExtra: f ? muT('fightersOf').replace('{n}', f.n).replace('{m}', f.of) : '',
  });
}

/* ── v0.28.3: tipo dell'unità e lega settimanale (src/mu/muType.js) ── */
function typeLineHtml(m) {
  const hq = m.hq ?? m.activeUpgradeLevels?.headquarters;
  return `${muTypeBadge(m, { always: true })}${hq ? `<span class="wp-mu-hq">${escapeHtml(muT('hqLevel', { n: hq }))}</span>` : ''}`;
}

/** Il dettaglio (mu.getById) porta tipo e sponsor anche quando la
 *  directory del server è di prima del rideploy: si riscrive la riga. */
function paintTypeFromDetail(detail) {
  const el = hostEl?.querySelector('#wp-mu-head-type');
  if (el && detail) el.innerHTML = typeLineHtml(detail);
}

async function paintLeague(muId) {
  const data = await fetchMuLeague(muId);
  if (currentMu?._id !== muId) return;
  const el = hostEl?.querySelector('#wp-mu-league');
  if (!el || !data) return;   // lettura fallita: il riquadro resta nascosto
  const byId = new Map(ctx.directory.map(d => [d._id, d]));
  el.innerHTML = muLeagueHtml(data, muId, id => byId.get(id) || null);
  el.hidden = false;
  el.querySelectorAll('tr[data-mu-id]').forEach(tr => {
    if (tr.dataset.muId === muId || !byId.has(tr.dataset.muId) || !ctx.onOpenMu) return;
    tr.classList.add('wp-mu-league-link');
    tr.addEventListener('click', () => ctx.onOpenMu(tr.dataset.muId));
  });
}

/** Marchio "de facto": si mostra SOLO quando la nazione prevalente fra i
 *  membri è diversa da quella di registrazione — è l'unico caso in cui
 *  aggiunge qualcosa. Se coincidono, la bandiera è già lì sopra. */
function deFactoBadge(dom) {
  if (!dom || !dom.foreign) return '';
  return `
    <span class="wp-mu-defacto wp-mu-defacto-head${dom.share < 0.5 ? ' wp-mu-defacto-weak' : ''}" title="${escapeHtml(`${dom.n}/${dom.known}`)}">
      ${flagImg(dom.country)}
      <span>${escapeHtml(countryName(dom.country))}</span>
      <span class="wp-mu-share">${Math.round(dom.share * 100)}%</span>
      <span class="wp-mu-defacto-label">${escapeHtml(muT('deFacto'))}</span>
    </span>`;
}

/** Composizione per nazionalità calcolata dai membri appena scaricati:
 *  qui il dato è VIVO e completo (abbiamo l'oggetto utente di ognuno),
 *  mentre quello dell'elenco viene dalla mappa del server di cache, che si
 *  riempie a scaglioni. Stessa forma di ritorno di muComposition lato
 *  server, così `dominantCountry()` funziona su entrambi. */
function compositionFromUsers(users, total) {
  const counts = new Map();
  for (const u of users) {
    if (!u?.country) continue;
    counts.set(u.country, (counts.get(u.country) || 0) + 1);
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([country, n]) => ({ country, n }));
  return { total, known: users.filter(u => u?.country).length, top };
}

/** Quanti membri giocano di guerra e quanti di economia. Calcolato dal vivo
 *  sulle skill dei membri appena scaricati (vedi src/mu/playstyle.js): qui
 *  il dato è completo, mentre quello dell'elenco viene dalla mappa del
 *  server, che si riempie a scaglioni. */
function paintPlaystyle(counts) {
  const el = hostEl?.querySelector('#wp-mu-playstyle');
  if (!el || !(counts.all ?? counts.known)) return;
  el.innerHTML = `
    <h3 class="wp-mu-section-title">${escapeHtml(muT('playstyle'))} <span class="wp-mu-count">${counts.all ?? counts.known}</span></h3>
    ${playstyleBarHtml(counts, playstyleLabels())}
    ${counts.leveling ? `<div class="wp-panel-ps-note">${noteOf(counts)}</div>` : ''}`;
}

/* ── Pillole dei membri (WarEra+) ──
   Chi può pillare, chi è pillato, chi è in debuff, con vita e cibo: logica
   e disegno in src/shared/pillStatus.js (stessi dati di user.getUserLite
   già scaricati per l'elenco membri, zero fetch in più). */
function paintPills(users) {
  const el = hostEl?.querySelector('#wp-mu-pills');
  if (!el) return;
  el.innerHTML = `
    <h3 class="wp-mu-section-title">${escapeHtml(muT('pillTitle'))}</h3>
    ${pillColumnsHtml(users, muPillLabels())}`;
}

/** Etichette dei quattro gruppi, dal dizionario di questa vista. */
export function playstyleLabels() {
  return {
    war: muT('psWar'), eco: muT('psEco'),
    mixed: muT('psMixed'), undecided: muT('psUndecided'),
  };
}

function paintComposition(comp) {
  const el = hostEl?.querySelector('#wp-mu-composition');
  if (!el || !comp.known) return;

  // Barra proporzionale + elenco: le prime sei nazioni, il resto raccolto
  // in "altre" — oltre quelle la barra diventerebbe una scia di schegge
  // illeggibili.
  const MAX = 6;
  const shown = comp.top.slice(0, MAX);
  const rest = comp.top.slice(MAX).reduce((sum, t) => sum + t.n, 0);
  const segments = [...shown, ...(rest ? [{ country: null, n: rest }] : [])];

  el.innerHTML = `
    <h3 class="wp-mu-section-title">${escapeHtml(muT('composition'))} <span class="wp-mu-count">${comp.known}</span></h3>
    <div class="wp-mu-comp-bar">
      ${segments.map((seg, i) => `<span class="wp-mu-comp-seg wp-mu-comp-seg-${i}" style="width:${(seg.n / comp.known) * 100}%" title="${escapeHtml(`${seg.country ? countryName(seg.country) : '…'} · ${seg.n}`)}"></span>`).join('')}
    </div>
    <div class="wp-mu-comp-legend">
      ${segments.map((seg, i) => `
        <span class="wp-mu-comp-item">
          <span class="wp-mu-comp-dot wp-mu-comp-seg-${i}"></span>
          ${seg.country ? flagImg(seg.country) : ''}
          <span>${escapeHtml(seg.country ? countryName(seg.country) : muT('unknownCountry'))}</span>
          <strong>${seg.n}</strong>
          <span class="wp-mu-share">${Math.round((seg.n / comp.known) * 100)}%</span>
        </span>`).join('')}
    </div>`;
}

/* ── Danno di oggi dell'unità (WarEra+) ──
   WarEra dà solo il cumulato settimanale (muWeeklyDamages): il danno di
   giornata si ricava dallo scatto che il server di cache prende al cambio
   giorno di gioco — stesso meccanismo di nazioni e alleanze, vedi
   src/shared/dailyDamage.js.

   Come nel pannello nazione la riga nasce vuota e si riempie quando lo
   scatto arriva: la scheda dell'unità è già tutta disponibile in memoria
   dalla directory, non deve aspettare la rete per comparire. */
function paintTodayCard(mu) {
  ensureDailyDamage().then(baseline => {
    if (!baseline) return;
    const today = muDamageToday(mu);
    if (today == null) return;   // unità nata dopo lo scatto: nessuna base
    // Cercati DENTRO il contenitore della scheda, non nel documento: la
    // vista può essere montata in più radici (ed è comunque l'unica corretta
    // se nel frattempo se ne è aperta un'altra).
    const box = hostEl?.querySelector('#wp-mu-today');
    if (!box || currentMu?._id !== mu._id) return;
    box.innerHTML = `${escapeHtml(dailyDamageLabel(sharedT))} <strong title="${escapeHtml(fmtFull(today))}">${escapeHtml(fmtCompact(today))}</strong>`;
  });
}

/* ── Danno settimanale per combattente (WarEra+) ──
   L'elenco unità divide il settimanale per TUTTI i membri, perché lì ha
   solo i totali. Qui invece c'è il danno di ognuno (user.getUserLite, già
   scaricato per l'elenco membri), quindi si può fare la media sui soli
   membri che questa settimana hanno colpito: un'unità con metà membri
   eco non sembra più debole di quanto sono i suoi soldati.

   ⚠️ È il danno settimanale DEL GIOCATORE, ovunque l'abbia fatto: chi è
   entrato a metà settimana porta anche quello fatto prima, sotto un'altra
   unità. Per questo la media non si ricava da muWeeklyDamages, e i due
   numeri possono non tornare fra loro. */
function paintFighterCard(users, total) {
  const row = hostEl?.querySelector('[data-row="fighters"]');
  if (!row) return;
  const dmg = users.map(u => u.rankings?.weeklyUserDamages?.value ?? 0).filter(v => v > 0);
  if (!dmg.length) return;
  const avg = Math.round(dmg.reduce((a, v) => a + v, 0) / dmg.length);
  row.outerHTML = profileRowHtml(fighterRow({ avg, n: dmg.length, of: total }));
}

async function loadMembers(muId) {
  try {
    const detail = await fetchMuDetail(muId);
    if (!detail) throw new Error('vuoto');
    // L'utente può aver già cambiato scheda mentre la chiamata era in volo.
    if (currentMu?._id !== muId) return;
    paintTypeFromDetail(detail);
    await paintMembers(detail);
  } catch (err) {
    const list = hostEl?.querySelector('#wp-mu-member-list');
    if (list) list.innerHTML = `<div class="wp-mu-empty">${escapeHtml(muT('detailError'))}</div>`;
  }
}

/* ══════════════════════════════════════════════════════════════
   I MEMBRI, per esteso
   ------------------------------------------------------------------
   La riga per membro mostrava nome, livello e danno settimanale, e basta.
   Ma `user.getUserLite` — la chiamata che la scheda fa GIÀ per ogni
   membro — porta con sé molto altro: nazione, grado militare, tutte le
   classifiche utente, le skill (da cui lo stile di gioco), ricchezza,
   taglia e l'ultimo accesso. Nessuna di queste informazioni costa una
   richiesta in più: erano solo scartate.

   Quindi la scheda del membro ora è una card con la sua griglia di
   statistiche, e l'elenco si può riordinare (chi picchia, chi è ricco,
   chi è ancora attivo) senza rifetchare nulla: `_members` resta in
   memoria e si riordina in posto.
   ══════════════════════════════════════════════════════════════ */

const MEMBER_SORTS = [
  { key: 'weekly',   label: 'colWeekly', get: u => u.rankings?.weeklyUserDamages?.value ?? 0 },
  { key: 'total',    label: 'colTotal',  get: u => u.rankings?.userDamages?.value ?? u.stats?.damagesCount ?? 0 },
  { key: 'level',    label: 'level',     get: u => u.leveling?.level ?? 0 },
  { key: 'wealth',   label: 'colWealth', get: u => u.rankings?.userWealth?.value ?? 0 },
  { key: 'bounty',   label: 'colBounty', get: u => u.rankings?.userBounty?.value ?? 0 },
  { key: 'lastSeen', label: 'lastSeen',  get: u => Date.parse(u.dates?.lastConnectionAt) || 0 },
  // WarEra+ 2026-11-09: vita e fame rimaste (valore di adesso, non il
  // massimo), per capire chi ha ancora colpi da dare.
  { key: 'hp',       label: 'pillHealth', get: u => u.skills?.health?.currentBarValue ?? 0 },
  { key: 'food',     label: 'pillFood',   get: u => u.skills?.hunger?.currentBarValue ?? 0 },
  // Il nome è l'unico criterio crescente e alfabetico: gestito a parte
  // in sortMembers(), gli altri sono tutti "dal più grande al più piccolo".
  { key: 'name',     label: 'sortName',  get: u => u.username || '' },
];

let _members = [];        // utenti dell'unità aperta, già scaricati
let _memberSort = 'weekly';
/* Due viste sugli stessi dati: LISTA (predefinita) per confrontare molti
   membri riga per riga, CARD per leggerne uno alla volta con più respiro.
   Nessuna delle due rifetcha nulla: sono due disegni di `_members`.
   La scelta è una preferenza di lettura, quindi sopravvive alla sessione. */
const MEMBER_VIEW_KEY = 'we_mu_member_view';
let _memberView = (() => {
  try { return localStorage.getItem(MEMBER_VIEW_KEY) === 'cards' ? 'cards' : 'list'; }
  catch { return 'list'; }
})();
let _memberRoles = { owner: null, commanders: new Set(), managers: new Set() };

function sortMembers(users) {
  const s = MEMBER_SORTS.find(o => o.key === _memberSort) || MEMBER_SORTS[0];
  const arr = users.slice();
  if (s.key === 'name') {
    arr.sort((a, b) => String(s.get(a)).localeCompare(String(s.get(b)), undefined, { sensitivity: 'base' }));
  } else {
    arr.sort((a, b) => s.get(b) - s.get(a));
  }
  return arr;
}

async function paintMembers(detail) {
  const listEl = hostEl?.querySelector('#wp-mu-member-list');
  if (!listEl) return;

  const ids = Array.isArray(detail.members) ? detail.members : [];
  const countEl = hostEl.querySelector('#wp-mu-member-count');
  if (countEl) countEl.textContent = String(ids.length);

  if (!ids.length) {
    listEl.innerHTML = `<div class="wp-mu-empty">${escapeHtml(muT('membersEmpty'))}</div>`;
    return;
  }

  const users = (await fetchUsersLite(ids)).filter(Boolean);
  if (currentMu?._id !== detail._id) return; // scheda cambiata nel frattempo

  // Composizione dal dato vivo appena scaricato, non da quella della
  // directory: qui abbiamo la nazione di OGNI membro presente.
  const comp = compositionFromUsers(users, ids.length);
  paintComposition(comp);
  paintPlaystyle(countPlaystyles(users));
  paintPills(users);
  paintFighterCard(users, ids.length);
  const badge = hostEl.querySelector('#wp-mu-head-defacto');
  if (badge) badge.innerHTML = deFactoBadge(dominantCountry({ ...currentMu, composition: comp }));

  _members = users;
  _memberRoles = {
    owner: detail.user,
    commanders: new Set(detail.roles?.commanders || []),
    managers: new Set(detail.roles?.managers || []),
  };
  renderMemberList();
}

/** Ridisegna SOLO l'elenco (nessuna fetch): usata sia al primo disegno sia
 *  a ogni cambio di ordinamento. */
function renderMemberList() {
  const listEl = hostEl?.querySelector('#wp-mu-member-list');
  if (!listEl) return;
  const rows = sortMembers(_members);
  listEl.innerHTML = _memberView === 'cards'
    ? `<div class="wp-mu-member-grid">${rows.map(memberCard).join('')}</div>`
    : memberTableHtml(rows);
  if (_memberView === 'list') attachMemberTableSort(listEl);
}

/* ── Vista LISTA ──────────────────────
   Una riga per membro, colonne ordinabili cliccando l'intestazione (le
   stesse chiavi del selettore: un solo criterio di verità per
   l'ordinamento, vedi MEMBER_SORTS). Tabella a sé e non quella
   dell'elenco unità: le colonne sono altre. */
const MEMBER_COLS = [
  { key: 'name',     label: 'member',    cls: 'wp-mu-mt-name' },
  { key: 'level',    label: 'level',     num: true },
  { key: null,       label: 'mrank',     num: true, get: u => u.militaryRank ?? '—' },
  { key: null,       label: 'playstyle', get: u => psPill(u) },
  { key: 'hp',       label: 'pillHealth', get: u => resourceBarHtml(u.skills?.health, 'hp', muT('pillHealth')) },
  { key: 'food',     label: 'pillFood',   get: u => resourceBarHtml(u.skills?.hunger, 'food', muT('pillFood')) },
  { key: 'weekly',  label: 'colWeekly', num: true, get: u => fmtCompact(u.rankings?.weeklyUserDamages?.value ?? 0), cls: 'wk' },
  { key: 'total',    label: 'colTotal',  num: true, get: u => fmtCompact(u.rankings?.userDamages?.value ?? u.stats?.damagesCount ?? 0) },
  { key: 'wealth',   label: 'colWealth', num: true, get: u => fmtCompact(u.rankings?.userWealth?.value ?? 0), cls: 'money' },
  { key: 'bounty',   label: 'colBounty', num: true, get: u => fmtCompact(u.rankings?.userBounty?.value ?? 0) },
  { key: null,       label: 'atk',       num: true, get: u => fmtCompact(u.skills?.attack?.total ?? 0) },
  { key: null,       label: 'crit',      num: true, get: u => `${fmtCompact(u.skills?.criticalChance?.total ?? 0)}%` },
  { key: 'lastSeen', label: 'lastSeen',  num: true, get: u => fmtRelative(u.dates?.lastConnectionAt), cls: 'when' },
];

function psPill(u) {
  const ps = classifyPlaystyle(u);
  const label = { war: 'psWar', eco: 'psEco', mixed: 'psMixed', undecided: 'psUndecided' }[ps.mode];
  return `<span class="wp-mu-ps-pill wp-mu-ps-${ps.mode}">${escapeHtml(muT(label))}</span>`;
}

function memberTableHtml(rows) {
  const head = MEMBER_COLS.map(c => `
    <button type="button" class="wp-mu-mt-th${c.num ? ' wp-mu-mt-num' : ''}${c.key ? '' : ' wp-mu-mt-static'}${c.key && c.key === _memberSort ? ' active' : ''}"
            ${c.key ? `data-sort="${c.key}"` : 'disabled'}>${escapeHtml(muT(c.label))}</button>`).join('');

  const body = rows.map(u => {
    const roles = memberRoles(u);
    return `
      <a class="wp-mu-mt-row" href="${APP_BASE}/user/${encodeURIComponent(u._id)}" target="_blank" rel="noopener noreferrer">
        <span class="wp-mu-mt-name">
          ${avatarImg(u.avatarUrl, u.username, 'wp-mu-avatar wp-mu-avatar-xs')}
          ${flagImg(u.country)}
          <span class="wp-mu-member-nick">${escapeHtml(u.username)}</span>
          ${roles.length ? `<span class="wp-mu-mt-role">${escapeHtml(roles[0])}</span>` : ''}
        </span>
        <span class="wp-mu-mt-num">${u.leveling?.level ?? '—'}</span>
        ${MEMBER_COLS.slice(2).map(c => `<span class="${c.num ? 'wp-mu-mt-num ' : ''}${c.cls || ''}">${c.get(u)}</span>`).join('')}
      </a>`;
  }).join('');

  return `<div class="wp-mu-mtable-wrap"><div class="wp-mu-mtable">
    <div class="wp-mu-mt-head">${head}</div>
    ${body}
  </div></div>`;
}

function memberRoles(u) {
  const { owner, commanders, managers } = _memberRoles;
  const roles = [];
  if (u._id === owner) roles.push(muT('owner'));
  if (commanders.has(u._id)) roles.push(muT('commander'));
  if (managers.has(u._id)) roles.push(muT('manager'));
  return roles;
}

function attachMemberTableSort(listEl) {
  listEl.querySelectorAll('.wp-mu-mt-th[data-sort]').forEach(btn => {
    btn.addEventListener('click', () => {
      _memberSort = btn.dataset.sort;
      const sel = hostEl?.querySelector('#wp-mu-member-sort');
      if (sel) sel.value = _memberSort;
      renderMemberList();
      trackEvent('mu-member-sort', { key: _memberSort, from: 'header' });
    });
  });
}

function memberCard(u) {
  const roles = memberRoles(u);

  const weekly = u.rankings?.weeklyUserDamages;
  const total = u.rankings?.userDamages?.value ?? u.stats?.damagesCount;
  const wealth = u.rankings?.userWealth?.value;
  const bounty = u.rankings?.userBounty?.value;
  // Le skill in scheda sono i TOTALI (con arma ed equipaggiamento): qui
  // interessa quanto picchia davvero, non come ha speso i punti — quello
  // lo dice già la pastiglia dello stile di gioco.
  const atk = u.skills?.attack?.total;
  const crit = u.skills?.criticalChance?.total;
  const ps = classifyPlaystyle(u);
  const psLabel = { war: 'psWar', eco: 'psEco', mixed: 'psMixed', undecided: 'psUndecided' }[ps.mode];
  const lastSeen = u.dates?.lastConnectionAt;

  const cell = (label, value, cls = '') => `
    <div class="wp-mu-mcell">
      <span class="wp-mu-mcell-k">${escapeHtml(label)}</span>
      <span class="wp-mu-mcell-v ${cls}">${value}</span>
    </div>`;

  return `
    <a class="wp-mu-member" href="${APP_BASE}/user/${encodeURIComponent(u._id)}" target="_blank" rel="noopener noreferrer">
      <div class="wp-mu-member-top">
        ${avatarImg(u.avatarUrl, u.username, 'wp-mu-avatar wp-mu-avatar-sm')}
        <div class="wp-mu-member-main">
          <span class="wp-mu-member-name">
            ${flagImg(u.country)}<span class="wp-mu-member-nick">${escapeHtml(u.username)}</span>
          </span>
          <span class="wp-mu-member-sub">
            ${escapeHtml(muT('level'))} ${u.leveling?.level ?? '—'}${u.leveling?.prestigeLevel ? ` ⭐${u.leveling.prestigeLevel}` : ''}
            · ${escapeHtml(muT('mrank'))} ${u.militaryRank ?? '—'}${roles.length ? ` · ${escapeHtml(roles.join(' · '))}` : ''}
          </span>
        </div>
        ${psLabel ? `<span class="wp-mu-ps-pill wp-mu-ps-${ps.mode}">${escapeHtml(muT(psLabel))}</span>` : ''}
      </div>
      <div class="wp-mu-member-stats">
        ${cell(muT('colWeekly'), `${weekly?.value != null ? escapeHtml(fmtCompact(weekly.value)) : '—'} ${tierBadge(weekly)}`, 'wk')}
        ${cell(muT('colTotal'), total != null ? escapeHtml(fmtCompact(total)) : '—')}
        ${cell(muT('colWealth'), wealth != null ? escapeHtml(fmtCompact(wealth)) : '—', 'money')}
        ${cell(muT('colBounty'), bounty != null ? escapeHtml(fmtCompact(bounty)) : '—')}
        ${cell(muT('atk'), atk != null ? escapeHtml(fmtCompact(atk)) : '—')}
        ${cell(muT('crit'), crit != null ? `${escapeHtml(fmtCompact(crit))}%` : '—')}
        ${cell(muT('pillHealth'), resourceBarHtml(u.skills?.health, 'hp', muT('pillHealth')))}
        ${cell(muT('pillFood'), resourceBarHtml(u.skills?.hunger, 'food', muT('pillFood')))}
        ${cell(muT('lastSeen'), escapeHtml(fmtRelative(lastSeen)), 'when')}
      </div>
    </a>`;
}
