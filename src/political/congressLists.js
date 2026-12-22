/* ══════════════════════════════════════════════════════════════
   WarEra+ — Political: il congresso a LISTE (dal 7 dicembre 2026)
   ------------------------------------------------------------------
   Dal congresso di dicembre 2026 si vota un PARTITO, non una persona
   (`type: 'congressList'`): ogni partito registra una lista di nomi,
   i seggi si dividono con D'Hondt e vanno ai primi nomi di ogni lista.
   cacheClient.js (`normalizeCongressList`) traduce l'elezione nella
   forma vecchia, così parlamento, tabella, grafici, Senato e storico
   continuano a funzionare; questo modulo disegna invece quello che la
   forma vecchia non sa dire e che il gioco mostra: le LISTE — partito,
   quanti nomi, voti e percentuale, seggi — e sotto, per ogni lista, i
   suoi eletti.

   Tre fasi, una sola funzione:
   - `candidacy`: le liste registrate e i loro nomi, nell'ordine in cui
     il gioco li assegnerà;
   - `voting`: in più voti e percentuale a ogni giro di aggiornamento e i
     seggi PROIETTATI con D'Hondt sul numero di seggi dell'elezione
     (etichettati come proiezione, mai come esito);
   - `result`: seggi veri (`lists[].seats`) e solo gli eletti.

   ⚠️ Il voto per persona non esiste più: niente voti accanto a un
   nome. ⚠️ Una lista non vince più seggi dei nomi che ha: il resto
   scorre alle altre (Iraq) — la proiezione lo rispetta con `caps`.
   ══════════════════════════════════════════════════════════════ */

import { escapeHtml, getPartyColor, APP_BASE } from './config.js';
import { localFetch } from './api.js';
import { pT } from './plusI18n.js';
import { dhondt } from './simUncertainty.js';

const NAMES_SHOWN = 10;   // nomi per lista prima del voto chiuso: oltre, "+N"

const pct = (v, tot) => (tot > 0 ? ((v / tot) * 100).toFixed(2) : null);

/** Un elenco di utenti → {id: utente}, ognuno col proprio ripiego vuoto. */
async function loadUsers(ids) {
  const uniq = [...new Set(ids.map(String))];
  const res = await Promise.all(uniq.map(id => localFetch('/user', { id }).catch(() => null)));
  return Object.fromEntries(uniq.map((id, i) => [id, res[i]]));
}

function chip(id, user, elected) {
  const name = escapeHtml(user?.username || `…${String(id).slice(-5)}`);
  const av = user?.avatarUrl ? `<img src="${escapeHtml(user.avatarUrl)}" alt="" onerror="this.style.display='none'">` : '';
  return `<a class="wp-cl-chip${elected ? ' wp-cl-elected' : ''}" href="${APP_BASE}/user/${escapeHtml(String(id))}" target="_blank" rel="noopener">${elected ? '<b>✓</b>' : ''}${av}<span>${name}</span></a>`;
}

/**
 * Disegna le liste di un congresso `listMode` dentro `target`.
 * @param {object} election elezione già normalizzata (cacheClient.normalizeCongressList)
 * @param {{ phase: 'candidacy'|'voting'|'result', target: HTMLElement }} opts
 */
export async function renderCongressLists(election, { phase, target }) {
  if (!target) return;
  const lists = (election.lists || []).filter(l => l && l.party);
  if (!lists.length) { target.innerHTML = `<p class="wp-cl-empty">${escapeHtml(pT('cl_no_lists'))}</p>`; return; }

  const partyVotes = election.listVotes || {};
  const totalVotes = Object.values(partyVotes).reduce((s, v) => s + (Number(v) || 0), 0) || election.votesCount || 0;
  const electedSet = new Set((election.electedCandidates || []).map(String));

  // Seggi: veri a elezione chiusa, proiettati (D'Hondt, con il tetto dei nomi) durante il voto.
  const seatsOf = lists.map(l => Number(l.seats) || 0);
  let projected = false;
  if (phase === 'voting' && totalVotes > 0 && election.electedCount) {
    const v = lists.map(l => Number(partyVotes[l.party]) || 0);
    const caps = lists.map(l => (l.members || []).length);
    const p = dhondt(v, election.electedCount, caps);
    p.forEach((s, i) => { seatsOf[i] = s; });
    projected = true;
  }

  const rows = lists.map((l, i) => ({ l, seats: seatsOf[i], votes: Number(partyVotes[l.party]) || 0, n: (l.members || []).length }));
  if (phase === 'candidacy') rows.sort((a, b) => Date.parse(a.l.registeredAt || 0) - Date.parse(b.l.registeredAt || 0));
  else rows.sort((a, b) => b.votes - a.votes || b.seats - a.seats || b.n - a.n);
  const maxVotes = Math.max(1, ...rows.map(r => r.votes));

  // Chi mostrare: a risultato chiuso gli eletti, prima i primi nomi della lista.
  const shown = rows.map(r => {
    const names = (r.l.members || []).map(String);
    const list = phase === 'result' ? names.filter(u => electedSet.has(u)) : names.slice(0, NAMES_SHOWN);
    return { ...r, names, shown: list };
  });
  const [partyList, users] = await Promise.all([
    Promise.all(rows.map(r => localFetch('/party', { id: r.l.party }).catch(() => null))),
    loadUsers(shown.flatMap(r => r.shown)),
  ]);

  const note = pT('cl_note');
  const head = phase === 'result' ? '' : (phase === 'voting' && projected ? `<p class="wp-cl-note">${escapeHtml(pT('cl_projection', { n: election.electedCount }))}</p>` : '');
  target.innerHTML = `<p class="wp-cl-note">${escapeHtml(note)}</p>${head}` + shown.map((r, i) => {
    const party = partyList[i];
    const color = getPartyColor(String(r.l.party));
    const name = escapeHtml(party?.name || `Party ${String(r.l.party).slice(-6)}`);
    const logo = party?.avatarUrl ? `<img class="wp-cl-logo" src="${escapeHtml(party.avatarUrl)}" alt="" onerror="this.style.display='none'">` : '<span class="wp-cl-logo"></span>';
    const p = pct(r.votes, totalVotes);
    const seatLabel = phase === 'candidacy' ? '' : `<span class="wp-cl-seats" title="${escapeHtml(pT(projected ? 'cl_seats_proj' : 'cl_seats'))}">${projected ? '≈ ' : ''}${escapeHtml(pT('seats_n', { n: r.seats }))}</span>`;
    const votesLabel = phase === 'candidacy' ? '' : `<span class="wp-cl-votes">${escapeHtml(pT('votes_n', { n: r.votes.toLocaleString() }))}${p ? ` <i>(${p}%)</i>` : ''}</span>`;
    const hidden = phase === 'result' ? r.names.length - r.shown.length : Math.max(0, r.names.length - r.shown.length);
    const rest = hidden > 0
      ? `<span class="wp-cl-rest">${escapeHtml(pT(phase === 'result' ? 'cl_not_elected' : 'cl_more', { n: hidden }))}</span>`
      : '';
    return `<div class="wp-cl-list" style="--pc:${color}">
      <div class="wp-cl-head">
        ${logo}
        <div class="wp-cl-name"><b>${name}</b><span>${escapeHtml(pT('cl_names_n', { n: r.n }))}</span></div>
        ${seatLabel}${votesLabel}
      </div>
      ${phase === 'candidacy' ? '' : `<div class="wp-cl-bar"><i style="width:${(r.votes / maxVotes * 100).toFixed(1)}%"></i></div>`}
      <div class="wp-cl-members">${r.shown.map(u => chip(u, users[u], phase === 'result' || electedSet.has(u))).join('')}${rest}</div>
    </div>`;
  }).join('');
}
