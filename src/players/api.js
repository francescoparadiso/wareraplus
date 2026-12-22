/* ══════════════════════════════════════════════════════════════
   WarEra+ — Giocatori: dati
   ------------------------------------------------------------------
   Tutto quello che serve alla sezione Giocatori, e da dove viene. Quasi
   tutto è PUBBLICO su api6 (nessuna chiave, nessun consumo del Worker):

   · PROFILO — `user.getUserLite`: nazione, unità, livello, abilità,
     pillola, e soprattutto `rankings` con valore E posizione mondiale di
     danni settimanali, danni totali, ricchezza, taglia, esperienza…
     Una richiesta, ~5 KB.
   · EQUIPAGGIAMENTO — `inventory.fetchCurrentEquipment {userId}`.
   · CLASSIFICHE — la ladder INTERA (~13-21.000 righe) dal cache-server
     (/ranking-full): dalla v0.28.3 `ranking.getRanking` dà i primi 100,
     ed è il ripiego senza server (vedi fetchLeaderboard). Si scarica solo
     quando la si apre, una per tipo e per sessione, in MEMORIA. Le righe
     non hanno il nome del giocatore: i nomi dei primi 50 li dà
     /users-lite del cache-server, con ripiego su getUserLite a gruppi.
   · RICCHEZZA NEL TEMPO — /player-wealth del cache-server, la stessa
     della scheda Ricchezza di Economia. Senza server non c'è (lo storico
     non esiste da nessun'altra parte).

   ── ⚠️ LE BATTAGLIE DI UN GIOCATORE ────────────────────────────────
   Il gioco NON ha una procedura "battaglie di questo giocatore", e nessuna
   transazione porta l'id della battaglia (il bottino no, la taglia nemmeno:
   verificato il 2026-10-14). C'è però `battleLootSummary.getByBattleAndUser
   {battleId, userId}`: il riepilogo di UN giocatore in UNA battaglia —
   colpi, danno, taglia e paga dei contratti incassate, casse — ~750 byte,
   e 404 se lì non ha combattuto. Quindi si chiede, a gruppi di 25 in un
   batch, per le battaglie candidate: quelle IN CORSO più le concluse degli
   ultimi N giorni dall'archivio (~50 al giorno). Di base 3 giorni ≈ 170
   battaglie ≈ 7 richieste; "cerca più indietro" allarga a richiesta.
   Le concluse non cambiano più: il risultato resta in memoria per la
   sessione e riaprire lo stesso giocatore costa zero. Le in corso si
   richiedono dopo 2 minuti.
   Il riepilogo NON dice per quale schieramento ha combattuto: la vista
   mostra le due nazioni della battaglia e non indovina.
   ══════════════════════════════════════════════════════════════ */

import { API_BASE_URL, WARERA_CACHE_BASE } from '../diplomacy/config.js';
import { trpcBatchManual, trpcCall } from '../shared/trpcClient.js';
import { fetchPlayerWealthViaCache, fetchPlayerPartsViaCache, fetchUsersLiteViaCache, fetchFullRankingViaCache } from '../diplomacy/cacheClient.js';
import { getBattleArchive, getLiveBattles } from '../battles/api.js';
import { fetchCountryCitizens } from '../nations/api.js';
import { governmentMembers } from '../shared/government.js';

export const LEADERBOARDS = ['weeklyUserDamages', 'userDamages', 'userWealth', 'userBounty'];

const MAX_CANDIDATES = 8;
const SUMMARY_CHUNK = 25;
const LIVE_TTL_MS = 2 * 60 * 1000;
const DAY_MS = 24 * 3600 * 1000;

/* ── Profilo ──────────────────────────────────────────────────── */

const _lite = new Map();   // userId -> { at, data }
const LITE_TTL_MS = 2 * 60 * 1000;

export async function fetchPlayer(userId) {
  const hit = _lite.get(userId);
  if (hit && Date.now() - hit.at < LITE_TTL_MS) return hit.data;
  // WarEra+ 2026-11-08: getUserById — dal 7 novembre getUserLite non porta
  // più `skills`, e il profilo ne vive (abilità, radar, duello, pillola).
  // Stessi campi di prima più skills, equipaggiamento e partito.
  const [data] = await trpcBatchManual([['user.getUserById', { userId }]]);
  if (data) _lite.set(userId, { at: Date.now(), data });
  return data || null;
}

/* WarEra+ (2026-11-04): la ricerca parte mentre si scrive (vedi main.js,
   liveSearch), quindi la stessa parola torna spesso — cancellare una lettera
   e riscriverla, o aprire un risultato e tornare indietro. Una cache breve in
   memoria evita di rifare le due richieste ogni volta. 60 secondi: il livello
   e l'avatar cambiano di rado, e un risultato vecchio di un minuto non inganna
   nessuno. Si cacha la PROMESSA, così due richieste identiche in volo ne
   fanno una. */
const SEARCH_TTL_MS = 60_000;
const _searchCache = new Map();   // testo minuscolo → { at, p }

/** Ricerca per nome: due richieste, mai una per candidato. */
export function searchPlayers(text) {
  const q = String(text || '').trim();
  if (q.length < 2) return Promise.resolve([]);
  const key = q.toLowerCase();
  const hit = _searchCache.get(key);
  if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.p;
  const p = (async () => {
    const [ids] = await trpcBatchManual([['search.searchUsers', { searchText: q }]]);
    const list = (Array.isArray(ids) ? ids : []).slice(0, MAX_CANDIDATES);
    if (!list.length) return [];
    const lite = await trpcBatchManual(list.map(id => ['user.getUserLite', { userId: id }]));
    return list.map((id, i) => ({ id, lite: lite[i] })).filter(c => c.lite);
  })();
  _searchCache.set(key, { at: Date.now(), p });
  // Un errore non resta in cache: la prossima lettera riprova davvero.
  p.catch(() => { if (_searchCache.get(key)?.p === p) _searchCache.delete(key); });
  return p;
}

export async function fetchEquipment(userId) {
  try {
    const [eq] = await trpcBatchManual([['inventory.fetchCurrentEquipment', { userId }]]);
    return eq || null;
  } catch (_) {
    return null;
  }
}

export function fetchWealthHistory(userId) {
  return fetchPlayerWealthViaCache(userId).catch(() => null);
}

/** Le parti della ricchezza giorno per giorno, dal server (null se non c'è). */
export function fetchWealthParts(userId) {
  return fetchPlayerPartsViaCache(userId).catch(() => null);
}

/** La ricchezza di adesso divisa per categoria: `user.getUserById` →
 *  `stats.wealth` { companies, equipments, weapons, items, money, total }.
 *  PUBBLICA, senza chiave. La somma delle cinque voci è uguale a `total`
 *  (verificato su 40 giocatori, differenza zero): nessun «resto» da ricavare.
 *  `getUserLite`, che la scheda usa per il resto, NON la porta: per questo è
 *  una chiamata a parte. null se la lettura fallisce. */
export async function fetchUserWealth(userId) {
  try {
    const [u] = await trpcBatchManual([['user.getUserById', { userId }]]);
    const w = u?.stats?.wealth;
    return w && Number.isFinite(Number(w.total)) ? w : null;
  } catch (_) {
    return null;
  }
}

/* ── Lega settimanale (v0.28.3) ───────────────────────────────── */

/** `league.getUserLeague {userId}`, pubblica: il girone del giocatore nella
 *  lega settimanale (10 giocatori di livello simile, `league.multiplier` è
 *  il moltiplicatore del premio), con `me` = { points, rank }, le righe del
 *  girone { user, rank, points, isEligible } e `placeRewards` per posto
 *  (null dove il posto non vince niente). I punti sono il danno della
 *  settimana: coincidono con quelli che lo stesso giocatore porta nella
 *  lega della sua unità (verificato il 2026-11-17). null se fuori lega. */
export async function fetchUserLeague(userId) {
  try {
    const [d] = await trpcBatchManual([['league.getUserLeague', { userId }]]);
    return d?.league && Array.isArray(d.rows) ? d : null;
  } catch (_) {
    return null;
  }
}

/* ── Classifiche mondiali ─────────────────────────────────────── */

const _boards = new Map();  // rankingType -> Promise<rows>

/** Righe compatte { u, c, m, v, r } — userId, nazione, unità, valore,
 *  posizione — dell'intera classifica. Una richiesta per tipo e sessione.
 *
 *  ⚠️ Dalla v0.28.3 `ranking.getRanking` risponde con i primi 100 (prima
 *  con la ladder intera): l'intera la sfoglia il cache-server
 *  (/ranking-full). Senza server si ripiega sui 100 e l'array porta
 *  `partial = true`: chi lo mostra deve dirlo, e chi ci cerca un giocatore
 *  fuori dai primi 100 non lo troverà. */
export function fetchLeaderboard(type) {
  if (_boards.has(type)) return _boards.get(type);
  const p = fetchFullRankingViaCache(type)
    .then(d => {
      const rows = d.rows.map(x => ({ u: x.u, c: x.c, m: x.m, v: Number(x.v) || 0, r: x.r }));
      rows.partial = !d.complete;
      return rows;
    })
    .catch(() => trpcBatchManual([['ranking.getRanking', { rankingType: type }]])
      .then(([res]) => {
        const items = Array.isArray(res) ? res : res?.items;
        if (!Array.isArray(items)) throw new Error('forma inattesa');
        const rows = items.map(x => ({ u: x.user, c: x.country, m: x.mu, v: Number(x.value) || 0, r: x.rank }));
        rows.partial = Number(res?.count) > rows.length;
        return rows;
      }))
    .catch(err => { _boards.delete(type); throw err; });
  _boards.set(type, p);
  return p;
}

const _names = new Map();   // userId -> { username, avatarUrl }

/** Nome e avatar di pochi giocatori: /users-lite del cache-server, e per
 *  chi manca getUserLite a gruppi da 30 (oltre i ~35 il GET va in 414). */
export async function fetchNames(userIds) {
  const want = [...new Set(userIds)].filter(id => id && !_names.has(id));
  if (want.length) {
    try {
      const got = await fetchUsersLiteViaCache(want);
      got.forEach((v, id) => _names.set(id, v));
    } catch (_) { /* si ricade sotto */ }
    const still = want.filter(id => !_names.has(id));
    for (let i = 0; i < still.length; i += 30) {
      const chunk = still.slice(i, i + 30);
      try {
        const res = await trpcBatchManual(chunk.map(id => ['user.getUserLite', { userId: id }]));
        chunk.forEach((id, k) => { if (res[k]) _names.set(id, { username: res[k].username, avatarUrl: res[k].avatarUrl }); });
      } catch (_) { break; }
    }
  }
  return new Map(userIds.map(id => [id, _names.get(id) || null]));
}

/* ── Le battaglie di un giocatore ─────────────────────────────── */

const _summ = new Map();    // `${userId}:${battleId}` -> { at, live, data|null }

/** Un batch di riepiloghi. Fetch propria e non trpcBatchManual: qui il 404
 *  è la risposta NORMALE ("non ha combattuto lì") e arriva per la maggior
 *  parte delle voci — l'helper lo loggherebbe come errore, centinaia di
 *  volte, e con un batch tutto 404 lo tratterebbe da guasto. */
async function _summaryBatch(userId, battleIds, attempt = 0) {
  const path = battleIds.map(() => 'battleLootSummary.getByBattleAndUser').join(',');
  const input = {};
  battleIds.forEach((b, i) => { input[i] = { battleId: b, userId }; });
  const res = await fetch(`${API_BASE_URL}/trpc/${path}?batch=1&input=${encodeURIComponent(JSON.stringify(input))}`);
  if (res.status === 429 && attempt < 2) {
    await new Promise(r => setTimeout(r, 1500 * (attempt + 1)));
    return _summaryBatch(userId, battleIds, attempt + 1);
  }
  const body = await res.json().catch(() => null);
  if (!Array.isArray(body)) throw new Error(`HTTP ${res.status}`);
  return body.map(item => {
    const d = item?.result?.data;
    if (!d) return null;
    return {
      hits: d.hits || 0,
      dmg: d.totalDmg || 0,
      bounty: d.totalMoneyFromBounty || 0,
      contract: d.totalMoneyFromContract || 0,
      cases: (d.case1Count || 0) + (d.case2Count || 0),
      // Gli oggetti caduti, con la posizione in classifica che li ha fatti
      // cadere. Arrivano già in questa risposta: tenerli non costa niente.
      loot: (Array.isArray(d.poolLoot) ? d.poolLoot : []).map(l => ({
        code: l.item?.code || null,
        skills: l.item?.skills || null,
        rank: l.rank ?? null,
        pool: l.pool || null,
      })).filter(l => l.code),
    };
  });
}

/**
 * Battaglie in cui `userId` ha combattuto: quelle in corso più le concluse
 * degli ultimi `days` giorni.
 * @returns {Promise<{ rows: {battle:object, s:object}[], checked:number,
 *   failed:number, days:number, archiveDegraded:boolean }>}
 */
export async function fetchPlayerBattles(userId, { days = 3 } = {}) {
  const [live, archive] = await Promise.all([
    getLiveBattles().catch(() => []),
    getBattleArchive().catch(() => null),
  ]);
  const since = Date.now() - days * DAY_MS;
  const liveList = (Array.isArray(live) ? live : live?.battles || []);
  // Nessun danno = nessuno ha combattuto: inutile chiederlo.
  const hasDamage = b => (b.defender?.damages || 0) + (b.attacker?.damages || 0) > 0;
  const candidates = [
    ...liveList.filter(hasDamage).map(b => ({ ...b, live: true })),
    ...(archive?.battles || []).filter(b => b.endedAt >= since && hasDamage(b)),
  ];
  const seen = new Set();
  const list = candidates.filter(b => !seen.has(b.id) && seen.add(b.id));

  const now = Date.now();
  const todo = list.filter(b => {
    const hit = _summ.get(`${userId}:${b.id}`);
    return !hit || (hit.live && now - hit.at > LIVE_TTL_MS);
  });

  let failed = 0;
  // In serie e non in parallelo: sono richieste senza chiave (100/min per
  // IP sul gioco), e sette insieme sarebbero il modo più rapido di
  // prendersi un 429 a metà.
  for (let i = 0; i < todo.length; i += SUMMARY_CHUNK) {
    const chunk = todo.slice(i, i + SUMMARY_CHUNK);
    try {
      const out = await _summaryBatch(userId, chunk.map(b => b.id));
      chunk.forEach((b, k) => _summ.set(`${userId}:${b.id}`, { at: Date.now(), live: !!b.live, data: out[k] }));
    } catch (err) {
      console.warn('WarEra+ giocatori: riepiloghi battaglia non arrivati:', err.message);
      failed += chunk.length;
    }
  }

  const rows = [];
  for (const b of list) {
    const s = _summ.get(`${userId}:${b.id}`)?.data;
    if (s && (s.dmg > 0 || s.hits > 0)) rows.push({ battle: b, s });
  }
  // In corso prima (`live` è true o assente: !! se no true - undefined = NaN
  // e l'ordinamento salta), poi le concluse dalla più recente.
  rows.sort((a, b) => (!!b.battle.live - !!a.battle.live) || ((b.battle.endedAt || 0) - (a.battle.endedAt || 0)));
  return { rows, checked: list.length, failed, days, archiveDegraded: !!archive?.degraded };
}

/* ── Aziende e lavoro ─────────────────────────────────────────── */

/** Le aziende del giocatore: `company.getCompanies {userId}` dà solo gli
 *  id, `company.getById` il resto (prodotto, regione, magazzino, valore
 *  stimato, potenziamenti). Pubbliche, due giri.
 *
 *  WarEra+ (2026-10-28): `workerCount` non c'è più dalla v0.27, e la
 *  colonna Dipendenti restava a "—" per tutti. Ora la riempie
 *  `employee.getCompanyRoster` (con chiave, quindi dal proxy; vedi
 *  src/eco/account.js), che dà anche la stima ORARIA del gioco per la rosa
 *  di adesso: punti, salari, manager. Della rosa qui si tengono solo i
 *  conti: il dettaglio dipendente per dipendente sta nell'Ottimizzatore.
 *  Se il proxy non risponde le colonne restano vuote, il resto no. */
export async function fetchCompanies(userId) {
  const [list] = await trpcBatchManual([['company.getCompanies', { userId, perPage: 50 }]]);
  const ids = (list?.items || []).map(x => (typeof x === 'string' ? x : x?._id)).filter(Boolean);
  const out = [];
  for (let i = 0; i < ids.length; i += 25) {
    const chunk = ids.slice(i, i + 25);
    const res = await trpcBatchManual(chunk.map(id => ['company.getById', { companyId: id }]));
    res.forEach((c, k) => {
      if (!c) return;
      out.push({
        id: chunk[k], name: c.name || '', itemCode: c.itemCode, region: c.region,
        workers: null, cap: null, pointsHour: null, wageHour: null, managerHour: null,
        stock: c.production || 0, value: c.estimatedValue || 0,
        upgrades: c.activeUpgradeLevels || {}, disabled: !!c.disabledAt,
      });
    });
  }
  for (let i = 0; i < out.length; i += 25) {
    const chunk = out.slice(i, i + 25);
    let res = [];
    try {
      res = await trpcBatchManual(chunk.map(c => ['employee.getCompanyRoster', { companyId: c.id }]), { useWorker: true });
    } catch (err) {
      console.warn('WarEra+ giocatori: rosa dei dipendenti non disponibile:', err.message);
    }
    res.forEach((r, k) => {
      if (!r || !Array.isArray(r.employees)) return;
      const c = chunk[k], hr = r.hourly || {};
      c.workers = r.employees.length;
      c.cap = Number(hr.cap) || null;
      c.pointsHour = Number(hr.production) || 0;
      c.wageHour = Number(hr.wageCost) || 0;
      c.managerHour = Number(hr.managerCost) || 0;
    });
  }
  return out.sort((a, b) => b.value - a.value);
}

/** Quanto vale un punto produzione di ciascun prodotto, in monete:
 *  (prezzo − materie prime) ÷ punti per unità, la stessa formula e gli
 *  stessi dati (gameConfig + prezzi, cache 10 min) dell'Ottimizzatore,
 *  presi da lì con un import dinamico per non legare i due bundle.
 *  `null` se i dati di gioco non arrivano: la colonna margine sparisce. */
export async function fetchPointValues(itemCodes) {
  try {
    const [{ loadGameData }, { makeGameData }] = await Promise.all([
      import('../eco/api.js'), import('../eco/gameData.js'),
    ]);
    const gd = makeGameData(await loadGameData());
    const out = {};
    for (const code of new Set(itemCodes)) {
      const v = gd.gameConfig.items?.[code] ? gd.getNetPerPoint(code, 0) : NaN;
      if (Number.isFinite(v)) out[code] = v;
    }
    return out;
  } catch (err) {
    console.warn('WarEra+ giocatori: valore del punto non disponibile:', err.message);
    return null;
  }
}

/** 31 giorni di lavoro DELLE SUE AZIENDE, giorno per giorno:
 *  `employeeProd` (prodotto dai dipendenti), `selfWork` (da lui),
 *  `automatedEngine` (dal motore), `total` la somma — in punti
 *  produzione — e `wage`, i salari che le sue aziende hanno PAGATO.
 *  ⚠️ Verificato il 2026-10-14: è la somma esatta di work.getStatsByCompany
 *  sulle sue aziende, quindi lo stipendio che incassa lavorando per altri
 *  qui NON c'è. Procedura con chiave: passa dal proxy (useWorker). */
export async function fetchWorkStats(userId) {
  try {
    const rows = await trpcCall('work.getStatsByUserId', { userId }, { useWorker: true });
    return Array.isArray(rows) ? rows : null;
  } catch (err) {
    console.warn('WarEra+ giocatori: statistiche di lavoro non disponibili:', err.message);
    return null;
  }
}

/* ── Politica ─────────────────────────────────────────────────── */

const GOV_ROLES = ['president', 'vicePresident', 'minOfDefense', 'minOfForeignAffairs', 'minOfEconomy'];

/** Le cariche che `userId` aveva in una riga dell'archivio governi.
 *  WarEra+ 2026-11-08: dal 7 novembre i ministri sono un elenco (`m`,
 *  [utente, titolo]); le righe di prima hanno solo i tre campi fissi. */
function rolesInRow(row, userId) {
  const out = new Set();
  if (row?.r?.[0] === userId) out.add('president');
  if (row?.r?.[1] === userId) out.add('vicePresident');
  if (Array.isArray(row?.m)) row.m.forEach(([u, title]) => { if (u === userId) out.add(title); });
  else for (let k = 2; k < GOV_ROLES.length; k++) if (row?.r?.[k] === userId) out.add(GOV_ROLES[k]);
  return out;
}

/**
 * Partito, cariche di adesso e storia politica di un giocatore.
 * · partito: getUserById (getUserLite non lo porta) + party.getById;
 * · cariche: government.getByCountryId della SUA nazione;
 * · storia: /political-history del cache-server per la sua nazione —
 *   presidenze (complete dal lancio), governi e cambi di partito (che
 *   ACCUMULANO dal deploy: `coverageFrom` dice da quando). Senza server
 *   la storia manca e lo si dice; partito e cariche ci sono lo stesso.
 *   ⚠️ È la storia della nazione di ADESSO: chi ha cambiato cittadinanza
 *   ha avuto la sua carriera di prima altrove, e qui non compare.
 */
export async function fetchPolitics(userId, countryId) {
  const [full, gov] = await trpcBatchManual([
    ['user.getUserById', { userId }],
    ['government.getByCountryId', { countryId }],
  ]);
  const partyId = full?.party || null;
  let party = null;
  if (partyId) {
    const [p] = await trpcBatchManual([['party.getById', { partyId }]]);
    if (p) {
      party = {
        id: partyId, name: p.name || '', avatarUrl: p.avatarUrl || null,
        members: Array.isArray(p.members) ? p.members.length : null,
        role: p.leader === userId ? 'leader' : (p.councilMembers || []).includes(userId) ? 'council' : 'member',
      };
    }
  }
  const roles = [];
  if (gov) {
    for (const m of governmentMembers(gov)) if (m.user === userId && !roles.includes(m.role)) roles.push(m.role);
    if ((gov.congressMembers || []).includes(userId)) roles.push('congress');
  }

  let history = null;
  try {
    const res = await fetch(`${WARERA_CACHE_BASE}/political-history?countryId=${encodeURIComponent(countryId)}&days=180`,
      { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      const h = await res.json();
      // Governi: una riga quando qualcosa cambia, quindi una carica dura
      // dalla riga in cui compare fino alla prima in cui non c'è più.
      const govRows = h.governments?.rows || [];
      const terms = [];
      const held = govRows.map(g => rolesInRow(g, userId));
      const allHeld = new Set(held.flatMap(s => [...s]));
      for (const role of allHeld) {
        let open = null;
        govRows.forEach((g, i) => {
          const holds = held[i].has(role);
          if (holds && !open) open = { role, from: g.a, to: null };
          if (!holds && open) { open.to = g.a; terms.push(open); open = null; }
          if (holds && i === govRows.length - 1) terms.push(open);
        });
      }
      history = {
        presidencies: (h.presidents || []).filter(p => p.u === userId)
          .map(p => ({ from: p.from, to: p.to, share: p.share, party: h.partyNames?.[p.p] || null }))
          .sort((a, b) => b.from - a.from),
        terms: terms.sort((a, b) => b.from - a.from),
        govFrom: h.governments?.coverageFrom || null,
        switches: (h.switches?.rows || []).filter(r => r.u === userId)
          .map(r => ({ at: r.a, from: h.partyNames?.[r.f] || null, to: h.partyNames?.[r.t] || null, fromId: r.f, toId: r.t }))
          .sort((a, b) => b.at - a.at),
        switchFrom: h.switches?.coverageFrom || null,
      };
    }
  } catch (_) { /* resta null: la vista dice che lo storico non c'è */ }

  return { party, roles, presidentOf: full?.infos?.presidentOf || null, history };
}

/* ── Posizione nella sua nazione ──────────────────────────────── */

const NAT_KEYS = { weeklyUserDamages: 'wk', userDamages: 'dmg', userWealth: 'w', userBounty: 'b' };

/**
 * Posizione del giocatore fra i cittadini della sua nazione, per le stesse
 * quattro misure delle classifiche mondiali. L'elenco viene da
 * /country-citizens (lo stesso di Statistiche nazioni, stessa cache di
 * sessione): il valore del giocatore è quello DI ADESSO (getUserLite),
 * quelli degli altri sono dell'ultimo giro del server, qualche ora fa al
 * massimo. Ritorna { n, partial, ranks: { rankingType: posizione }, rows }.
 */
export async function fetchNationRanks(lite) {
  if (!lite?.country) return null;
  const data = await fetchCountryCitizens(lite.country).catch(() => null);
  const rows = (data?.rows || []).filter(r => r.id !== lite._id);
  if (!rows.length) return null;
  const ranks = {};
  for (const [type, key] of Object.entries(NAT_KEYS)) {
    const mine = Number(lite.rankings?.[type]?.value);
    if (!Number.isFinite(mine)) continue;
    ranks[type] = 1 + rows.filter(r => (Number(r[key]) || 0) > mine).length;
  }
  // `rows` (gli altri cittadini) serve alla testata: classifica e profilo.
  return { n: rows.length + 1, partial: !!data.partial, ranks, rows };
}
