/* ══════════════════════════════════════════════════════════════
   WarEra+ — Political View: party.js come modulo ES (Fase 2, Stage 7)
   ------------------------------------------------------------------
   Conversione diretta. TomSelect da CDN a import npm.

   _lastMinVotesToWin: nell'originale scriveva SIA la bare var SIA
   window._lastMinVotesToWin nella stessa riga (già sincronizzate in
   pratica). Qui una sola variabile (config.js: minVotesToWin/
   setMinVotesToWin, Stage 2) — organizer.js (creato subito dopo in
   questo stage) legge la stessa.
   ══════════════════════════════════════════════════════════════ */

import TomSelect from 'tom-select';
import { t } from './i18n.js';
import { pT } from './plusI18n.js';
import {
  escapeHtml, APP_BASE, getPartyColor,
  currentCountryId, countryNamesMap,
  currentPartyId, setCurrentPartyId,
  setCurrentPartyData,
  setLastCongressElection,
  setMinVotesToWin,
} from './config.js';
import { localFetch } from './api.js';
// WarEra+ v0.27 — le etiche dei partiti non esistono più nel gioco (il dato
// resta nella risposta, fermo): lo dice il dato delle nazioni, vedi
// src/diplomacy/productionHeatmap.js.
import { isRevenueEra } from '../diplomacy/productionHeatmap.js';
import { t as tShared } from '../shared/i18n.js';
import { startHeavyOperation, endHeavyOperation } from './loading.js';
import { showSkeletonPartyView, hideSkeletonPartyView } from './ui.js';
import { loadPartiesForCountry } from './congress.js';
import { initMemberOrganizer } from './organizer.js';
// WarEra+: composizione del partito e pallino guerra/eco sulle card, dai
// membri già scaricati qui sotto — zero chiamate in più (src/political/links.js).
import { renderPartyComposition, psDot, playstyleOf, primePlaystyles } from './links.js';

/* ── PARTY SELECTOR ── */
export async function loadPartiesForSelector() {
  const select = document.getElementById('partySelect');
  if (!select) return;
  if (select.tomselect) select.tomselect.destroy();
  const tomSelect = new TomSelect(select, {
    placeholder: pT('search_party'),
    allowEmptyOption: true,
    create: false,
    sortField: { field: 'text', direction: 'asc' },
  });
  try {
    const parties = await loadPartiesForCountry(currentCountryId);
    parties.forEach(p => tomSelect.addOption({ value: p._id, text: p.name || p._id }));
    // BUG FIX (segnalato dall'utente): aprendo la sezione partito compariva il
    // partito salvato (preferredPartyId) anche quando apparteneva a una NAZIONE
    // DIVERSA da quella ora selezionata. currentPartyId è valido solo se è tra
    // i partiti di QUESTA nazione: altrimenti lo scartiamo e non mostriamo
    // nessun partito (invece di uno vecchio di un altro paese).
    const validSaved = !!(currentPartyId && tomSelect.options[currentPartyId]);
    if (currentPartyId && !validSaved) {
      setCurrentPartyId(null);
      try { localStorage.removeItem('preferredPartyId'); } catch (_) {}
    }
    // WarEra+: senza un partito già scelto si apre il più grande, invece di una
    // pagina con sei pannelli vuoti.
    const bySize = [...parties].sort((a, b) => _size(b) - _size(a));
    const first = validSaved ? currentPartyId : (bySize[0]?._id || null);
    renderPartyChips(bySize, first, (id) => tomSelect.setValue(id));
    tomSelect.setValue(first || '');
    select.tomselect = tomSelect;
    tomSelect.on('change', value => loadPartyDetails(value || null));
    // Carica i dettagli coerenti con la selezione risolta sopra: il partito
    // valido di questa nazione, oppure "nessun partito". (Prima ci pensava
    // showPartyView con currentPartyId grezzo — da cui il partito stantìo.)
    loadPartyDetails(first);
  } catch (err) {
    console.warn('Error loading parties:', err);
  }

  // Wire refresh button
  const refreshBtn = document.getElementById('refreshPartyBtn');
  if (refreshBtn) {
    refreshBtn.onclick = async () => {
      if (!currentPartyId) return;
      refreshBtn.classList.add('spinning');
      // Bust cache for party + user calls — namespace 'pol' (Stage 3),
      // era 'we_/party_...' nell'originale, ora 'we_pol_/party_...'.
      const key = 'we_pol_/party_' + JSON.stringify({ id: currentPartyId });
      try { localStorage.removeItem(key); } catch (_) {}
      await loadPartyDetails(currentPartyId);
      setTimeout(() => refreshBtn.classList.remove('spinning'), 650);
    };
  }
}

const _size = (p) => (Array.isArray(p.members) ? p.members.length : Number(p.membersCount || p.memberCount || 0));

function renderPartyChips(parties, active, pick) {
  const box = document.getElementById('wpPolPartyChips');
  if (!box) return;
  box.innerHTML = parties.map(p => `<button type="button" class="wp-pol-chip" data-party="${escapeHtml(p._id)}" aria-pressed="false">
      <i style="background:${getPartyColor(p._id)}"></i><span>${escapeHtml(p.name || p._id)}</span><em>${_size(p)}</em></button>`).join('');
  box.onclick = (e) => { const b = e.target.closest('.wp-pol-chip'); if (b) pick(b.dataset.party); };
  _markChip(active);
}
function _markChip(id) {
  document.querySelectorAll('#wpPolPartyChips .wp-pol-chip').forEach(b => {
    b.classList.toggle('active', b.dataset.party === id);
    b.setAttribute('aria-pressed', b.dataset.party === id ? 'true' : 'false');
  });
}

/* ── PARTY DETAILS ── */
export async function loadPartyDetails(partyId) {
  startHeavyOperation('Loading party details...');
  _markChip(partyId);
  if (!partyId) {
    // WarEra+: questo ramo usciva senza chiudere il contatore del caricamento.
    endHeavyOperation();
    document.getElementById('partyOverview').innerHTML = `<p>${t('select_party_hint')}</p>`;
    document.getElementById('partyMembersContainer').innerHTML = '';
    document.getElementById('partyElectedContainer').innerHTML = '';
    document.getElementById('partyLeadershipContainer').innerHTML = '';
    document.getElementById('memberCountBadge').textContent = '—';
    const compEl = document.getElementById('wpPartyComposition');
    if (compEl) compEl.innerHTML = '';
    const orgPanel = document.querySelector('#party-view details.panel:has(.member-organizer)');
    if (orgPanel) orgPanel.style.display = 'none';
    return;
  }
  setCurrentPartyId(partyId);
  try {
    localStorage.setItem('preferredPartyId', partyId);
  } catch (err) {
    if (err.name === 'QuotaExceededError') {
      // Libera spazio rimuovendo la cache 'we_*' e riprova
      try { Object.keys(localStorage).filter(k => k.startsWith('we_')).forEach(k => localStorage.removeItem(k)); } catch (_) {}
      try { localStorage.setItem('preferredPartyId', partyId); } catch (_) { console.warn('Unable to save preferredPartyId (storage full)'); }
    } else {
      throw err;
    }
  }

  // ── Clear stale content immediately before any async work ──
  showSkeletonPartyView();

  const memberCountSpan = document.getElementById('memberCountBadge');
  if (memberCountSpan) memberCountSpan.textContent = '⏳';

  try {
    // /elections non dipende dai dati del partito: la lanciamo subito, in parallelo con /party,
    // così è già pronta (o quasi) quando serve più avanti per "LAST CONGRESS ELECTION".
    const electionsDataPromise = localFetch('/elections', { countryId: currentCountryId });

    const partyData = await localFetch('/party', { id: partyId });
    setCurrentPartyData(partyData);

    /* OVERVIEW */
    document.getElementById('partyOverview').innerHTML = `
      ${partyData.avatarUrl ? `<img src="${partyData.avatarUrl}" style="width:64px;height:64px;border-radius:50%;margin-bottom:8px;">` : ''}
      <div class="party-overview-item"><span class="party-overview-label">${t('party_name')}</span><span>${escapeHtml(partyData.name)}</span></div>
      <div class="party-overview-item"><span class="party-overview-label">${t('party_country')}</span><span>${countryNamesMap.get(partyData.country) || partyData.country || currentCountryId}</span></div>
      <div class="party-overview-item"><span class="party-overview-label">${t('party_founded')}</span><span>${partyData.createdAt ? new Date(partyData.createdAt).toLocaleDateString() : '—'}</span></div>
      ${partyData.description ? `<div class="party-overview-item"><span class="party-overview-label">${t('party_description')}</span><span>${escapeHtml(partyData.description)}</span></div>` : ''}
      ${partyData.ethics && !isRevenueEra() ? `
        <div class="party-overview-item"><span class="party-overview-label">${t('party_ethics')}</span><span>
          Militarism: ${partyData.ethics.militarism ?? '—'} |
          Isolationism: ${partyData.ethics.isolationism ?? '—'} |
          Imperialism: ${partyData.ethics.imperialism ?? '—'} |
          Industrialism: ${partyData.ethics.industrialism ?? '—'}
        </span></div>
      ` : ''}
      ${partyData.favoriteGovType ? `
        <div class="party-overview-item"><span class="party-overview-label">${t('party_fav_gov')}</span><span title="${escapeHtml(t('party_fav_gov_note'))}">${escapeHtml(tShared('gov_' + partyData.favoriteGovType))}</span></div>
      ` : ''}
    `;

    /* MEMBERS + LEADERSHIP — le due liste di utenti non dipendono l'una dall'altra: le scarichiamo insieme */
    const memberIds = partyData.members || [];
    if (memberCountSpan) memberCountSpan.textContent = pT('loading_members', { n: memberIds.length });
    const councilMembers = (partyData.councilMembers || []).filter(uid => uid !== partyData.leader && uid !== partyData.treasurer);
    const allLeaderIds = [partyData.leader, partyData.treasurer, ...councilMembers].filter(Boolean);

    const [membersRaw, leaderUsers] = await Promise.all([
      Promise.all(memberIds.map(uid => localFetch('/user', { id: uid }).catch(() => null))),
      Promise.all(allLeaderIds.map(uid => localFetch('/user', { id: uid }).catch(() => null))),
    ]);
    const members = membersRaw.filter(u => u && u._id);
    if (memberCountSpan) memberCountSpan.textContent = `${members.length} / ${memberIds.length}`;

    const now = new Date();
    const threeDays = 3 * 24 * 60 * 60 * 1000;
    const activeMembers = members.filter(m => m.dates && (now - new Date(m.dates.lastConnectionAt)) < threeDays);
    const inactiveMembers = members.filter(m => !activeMembers.includes(m));

    // WarEra+ 2026-11-08: lo stile di gioco dei pallini viene dal
    // cache-server (getUserLite non ha più le skills): vedi links.js.
    await primePlaystyles(members.map(m => m._id));

    document.getElementById('partyMembersContainer').innerHTML = `
      <div style="display:flex;flex-direction:column;gap:4px;">
        <div class="member-section-title"><span style="color:var(--green);">●</span> ${t('active_members')} · ${activeMembers.length}</div>
        <div class="member-card-grid">
          ${activeMembers.map(m => _memberCard(m, true)).join('') || `<p class="empty">${t('no_active_members')}</p>`}
        </div>
        <div class="member-section-title" style="margin-top:16px;"><span style="color:var(--text3);">●</span> ${t('inactive_members')} · ${inactiveMembers.length}</div>
        <div class="member-card-grid">
          ${inactiveMembers.map(m => _memberCard(m, false)).join('') || `<p class="empty">${t('no_inactive_members')}</p>`}
        </div>
      </div>
    `;

    /* WarEra+ COMPOSIZIONE — asincrona solo per i nomi delle unità: non si
       aspetta, il resto della scheda va avanti. */
    renderPartyComposition(document.getElementById('wpPartyComposition'), members).catch(() => {});

    /* LEADERSHIP */
    const leaderMap = {};
    allLeaderIds.forEach((uid, i) => { if (leaderUsers[i]) leaderMap[uid] = leaderUsers[i]; });
    document.getElementById('partyLeadershipContainer').innerHTML = `
      <div style="display:flex;flex-direction:column;gap:16px;">
        ${_leaderSection(t('col_leader'), partyData.leader, leaderMap)}
        ${_leaderSection(pT('treasurer'), partyData.treasurer, leaderMap)}
        <div>
          <h3>${pT('council')}</h3>
          <div class="party-member-list">
            ${councilMembers.map(uid => {
      const u = leaderMap[uid];
      return u ? `<div class="member-row">
                <img src="${u.avatarUrl || ''}" class="member-avatar">
                <div class="member-info"><div class="member-name"><a href="${APP_BASE}/user/${uid}" target="_blank">${escapeHtml(u.username)}</a></div></div>
              </div>` : `<div>User ${uid}</div>`;
    }).join('') || `<p>${pT('none')}</p>`}
          </div>
        </div>
      </div>
    `;

    /* LAST CONGRESS ELECTION */
    const electionsData = await electionsDataPromise;
    const congressElections = (electionsData.items || []).filter(e => e.type === 'congress').sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const lastCongressElection = congressElections[0];
    setLastCongressElection(lastCongressElection);

    if (lastCongressElection) {
      const electionData = await localFetch('/election', { id: lastCongressElection._id });
      const electedList = electionData.candidates.filter(c => c.isElected);
      let minVotesToWin = Infinity;
      electedList.forEach(c => {
        let votes = c.voteCount || 0;
        if (electionData.votes?.[c.user || c.userId]) votes = electionData.votes[c.user || c.userId];
        if (votes < minVotesToWin) minVotesToWin = votes;
      });
      if (minVotesToWin === Infinity) minVotesToWin = 0;
      setMinVotesToWin(minVotesToWin);

      const allPartyCandidates = electionData.candidates.filter(c => String(c.party || c.partyId) === partyId);
      const candidatesWithDetails = await Promise.all(allPartyCandidates.map(async c => {
        const user = await localFetch('/user', { id: c.user || c.userId });
        let voteCount = c.voteCount || 0;
        if (electionData.votes?.[c.user || c.userId]) voteCount = electionData.votes[c.user || c.userId];
        return { ...c, user, votes: voteCount, isElected: c.isElected };
      }));
      const elected = candidatesWithDetails.filter(c => c.isElected);
      const notElected = candidatesWithDetails.filter(c => !c.isElected);

      document.getElementById('partyElectedContainer').innerHTML = `
        <div class="candidate-threshold">${t('minimum_votes_elected', { n: minVotesToWin.toLocaleString() })}</div>
        <h3>${t('elected_count', { n: elected.length })}</h3>
        <div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:20px;">
          ${elected.map(c => _candidatePill(c)).join('') || `<p>${t('no_elected_candidates')}</p>`}
        </div>
        <h3>${t('not_elected_count', { n: notElected.length })}</h3>
        <div style="display:flex;flex-wrap:wrap;gap:12px;">
          ${notElected.map(c => _candidatePill(c)).join('') || `<p>${t('no_non_elected_candidates')}</p>`}
        </div>
      `;
    } else {
      document.getElementById('partyElectedContainer').innerHTML = `<p>${t('no_congress_elections')}</p>`;
    }

    /* MEMBER ORGANIZER */
    if (activeMembers.length > 0 && document.getElementById('endorsementGroupsContainer')) {
      initMemberOrganizer(activeMembers, partyId);
    }
    endHeavyOperation();
    hideSkeletonPartyView();
  } catch (err) {
    console.error(err);
    document.getElementById('partyOverview').innerHTML = `<p>${t('error_loading_party')}</p>`;
    endHeavyOperation();
    hideSkeletonPartyView();
  }
}

/* ── PRIVATE HELPERS ── */
function _memberPill(m) {
  const lastSeen = m.dates?.lastConnectionAt ? new Date(m.dates.lastConnectionAt).toLocaleDateString() : '—';
  return `<div class="member-pill">
    <img src="${m.avatarUrl || ''}" class="member-avatar" onerror="this.src=''" style="width:28px;height:28px;border-radius:50%;object-fit:cover;">
    <div>
      <div class="member-name"><a href="${APP_BASE}/user/${m._id}" target="_blank">${escapeHtml(m.username)}</a></div>
      <div class="member-status">${pT('last_seen', { d: lastSeen })}</div>
    </div>
  </div>`;
}
function _candidatePill(c) {
  return `<div class="member-pill">
    <img src="${c.user?.avatarUrl || ''}" class="member-avatar" style="width:28px;height:28px;border-radius:50%;">
    <div>
      <div class="member-name"><a href="${APP_BASE}/user/${c.user?._id}" target="_blank">${escapeHtml(c.user?.username)}</a></div>
      <div>${pT('votes_c', { n: c.votes.toLocaleString() })}</div>
    </div>
  </div>`;
}
function _leaderSection(title, uid, leaderMap) {
  const u = uid ? leaderMap[uid] : null;
  return `<div>
    <h3>${title}</h3>
    <div class="party-member-list">
      ${u ? `<div class="member-row">
        <img src="${u.avatarUrl || ''}" class="member-avatar">
        <div class="member-info"><div class="member-name"><a href="${APP_BASE}/user/${uid}" target="_blank">${escapeHtml(u.username)}</a></div></div>
      </div>` : `<p>${pT('none')}</p>`}
    </div>
  </div>`;
}

/* ── MEMBER CARD (grid layout) ── */
function _memberCard(m, isActive) {
  const lastSeen = m.dates?.lastConnectionAt ? _relativeTime(new Date(m.dates.lastConnectionAt)) : '—';
  const avatarClass = isActive ? 'member-card-avatar active' : 'member-card-avatar inactive';
  const badgeClass  = isActive ? 'member-card-badge active'  : 'member-card-badge inactive';
  const avatarSrc   = m.avatarUrl || '';
  return `<div class="member-card">
    <div class="${badgeClass}"></div>
    <img src="${avatarSrc}" class="${avatarClass}" onerror="this.src=''" alt="">
    <div class="member-card-name">${psDot(playstyleOf(m))}<a href="${APP_BASE}/user/${m._id}" target="_blank">${escapeHtml(m.username)}</a></div>
    <div class="member-card-seen">${lastSeen}</div>
  </div>`;
}

function _relativeTime(date) {
  // WarEra+: «3h ago» era fisso in inglese; Intl sa dirlo in tutte e nove le lingue.
  const fmt = new Intl.RelativeTimeFormat(document.documentElement.lang || undefined, { style: 'short' });
  const mins = Math.floor((Date.now() - date.getTime()) / 60000);
  if (mins < 60) return fmt.format(-mins, 'minute');
  if (mins < 1440) return fmt.format(-Math.floor(mins / 60), 'hour');
  const days = Math.floor(mins / 1440);
  return days < 30 ? fmt.format(-days, 'day') : fmt.format(-Math.floor(days / 30), 'month');
}
