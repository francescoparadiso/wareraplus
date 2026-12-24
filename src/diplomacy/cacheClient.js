// cacheClient.js
// ══════════════════════════════════════════════════════════════
// WarEra+ — client per il server di cache su VPS esterno
// (warera-oracle.duckdns.org/warera-cache/, vedi WARERA_CACHE_BASE in
// config.js). Il server fa lui il poll periodico delle API WarEra e
// risparmia ai browser degli utenti di doverlo fare ognuno per conto suo
// — l'obiettivo è ridurre i 429, non introdurre un punto di fallimento
// nuovo: OGNI funzione qui sotto, se il server di cache non risponde, non
// risponde in tempo, o i dati sono troppo vecchi, ricade sulla stessa
// identica chiamata diretta usata prima di questo modulo. Il resto
// dell'app non deve accorgersi della differenza — stessa forma di ritorno
// della chiamata diretta che sostituisce, in ogni funzione.
//
// Forma delle risposte del server di cache (verificata dal vivo contro gli
// endpoint pubblici, non assunta):
//   /countries, /map, /regions → { fetchedAt, data: <risposta grezza WarEra,
//     stesso involucro {result:{data:...}} che avrebbe la chiamata diretta> }
//   /battles   → { fetchedAt, data: [ ...battle grezze, isActive:true... ] }
//   /alliances → { fetchedAt, data: [ { allianceId, data: <alleanza grezza> } ] }
//   /diplomacy → { fetchedAt, data: [ { countryId, data: <diplomazia grezza> } ] }
// ══════════════════════════════════════════════════════════════

import { WARERA_CACHE_BASE, WORKER_API_BASE } from './config.js';
import { workerGet } from '../shared/trpcProxy.js'; // WarEra+: VPS prima del Worker
import { trpcBatch } from './utils.js'; // WarEra+: solo per il fallback di fetchPartiesDetailViaCache

// Oltre questa età il dato in cache è considerato inaffidabile (server
// bloccato/pm2 giù ma ancora raggiungibile via nginx con l'ultimo file
// scritto su disco) — meglio la chiamata diretta che dati vecchi silenziosi.
// Generoso rispetto ai poll (3-10 min dichiarati) per non scartare dati
// buoni per un solo ciclo di poll saltato.
const MAX_STALENESS_MS = 20 * 60 * 1000; // 20 minuti

// Timeout breve: se il VPS è giù/lento, meglio fallire rapido e ricadere
// sulla chiamata diretta piuttosto che far aspettare l'utente il timeout
// di rete di default del browser.
// WarEra+ (2026-12-03): da 3s a 6s. Il VPS ha momenti in cui Node resta
// occupato qualche secondo (/health 3-6s con load basso) e /battles pesa
// ~300 KB: a 3s bastava un singolo scatto lento per perdere la risposta.
const FETCH_TIMEOUT_MS = 6000;

// Circuit breaker: se una chiamata al server di cache fallisce per timeout/
// rete (server giù o irraggiungibile), le chiamate successive entro questa
// finestra saltano direttamente la fetch e vanno al fallback — altrimenti
// ogni endpoint (countries+map, alleanze, diplomazia, regions, battles,
// ticker...) paga il suo FETCH_TIMEOUT_MS pieno in sequenza, fino a
//30s+ persi solo in attese quando il VPS è giù. Non scatta per errori
// applicativi (404, dato scaduto, forma inattesa): solo per "il server non
// ha risposto affatto", il segnale che indica VPS giù piuttosto che un
// singolo endpoint con un problema transitorio.
const CIRCUIT_BREAKER_MS = 2 * 60 * 1000; // 2 minuti
let _circuitOpenUntil = 0;

function _isNetworkFailure(err) {
  return err?.name === 'AbortError' || err instanceof TypeError;
}

function _circuitOpen() {
  return Date.now() < _circuitOpenUntil;
}

// WarEra+ (2026-12-03): un singolo timeout non basta più ad aprire il breaker
// (prima spegneva per 2 minuti ogni endpoint, /visits compreso, per un solo
// scatto lento del server). Servono CIRCUIT_TRIP_FAILURES fallimenti di rete
// entro CIRCUIT_TRIP_WINDOW_MS; una risposta riuscita azzera il conteggio.
const CIRCUIT_TRIP_FAILURES = 2;
const CIRCUIT_TRIP_WINDOW_MS = 30 * 1000;
let _recentFailures = [];

function _tripCircuit() {
  const now = Date.now();
  _recentFailures = _recentFailures.filter(t => now - t < CIRCUIT_TRIP_WINDOW_MS);
  _recentFailures.push(now);
  if (_recentFailures.length >= CIRCUIT_TRIP_FAILURES) {
    _circuitOpenUntil = now + CIRCUIT_BREAKER_MS;
    _recentFailures = [];
  }
}

function _noteSuccess() {
  _recentFailures = [];
}

// WarEra+: la soglia vale per i poll da 3-15 minuti. Gli endpoint che il
// server aggiorna più di rado la passano più larga (`maxStalenessMs`),
// altrimenti il dato buono viene scartato per gran parte del suo ciclo:
// /regions (poll orario) andava sulla chiamata diretta a WarEra dal
// minuto 35 al 15 dell'ora dopo, /credit-profiles (ogni 6 ore) quasi sempre.
async function _fetchCacheJson(path, maxStalenessMs = MAX_STALENESS_MS) {
  if (_circuitOpen()) throw new Error('cache: circuit breaker aperto (server irraggiungibile di recente)');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${WARERA_CACHE_BASE}${path}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`cache HTTP ${res.status}`);
    const json = await res.json();
    _noteSuccess();
    if (typeof json.fetchedAt === 'number' && (Date.now() - json.fetchedAt) > maxStalenessMs) {
      throw new Error(`cache dato scaduto (${Math.round((Date.now() - json.fetchedAt) / 1000)}s)`);
    }
    return json;
  } catch (err) {
    if (_isNetworkFailure(err)) _tripCircuit();
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

// Come _fetchCacheJson, ma per gli endpoint che NON hanno equivalente
// diretto su WarEra (ticker storico, storico regioni: sono calcolati SUL
// server di cache, non esiste una "chiamata diretta" a cui ricadere) —
// niente controllo di freschezza `fetchedAt` (questi endpoint non lo
// espongono, la risposta è già filtrata/elaborata), il chiamante decide lui
// cosa fare se il server non risponde (per il ticker: niente eventi extra;
// per la time machine: mostrare che non è disponibile, non una mappa vuota).
async function _fetchCacheJsonRaw(path) {
  if (_circuitOpen()) throw new Error('cache: circuit breaker aperto (server irraggiungibile di recente)');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${WARERA_CACHE_BASE}${path}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`cache HTTP ${res.status}`);
    const json = await res.json();
    _noteSuccess();
    return json;
  } catch (err) {
    if (_isNetworkFailure(err)) _tripCircuit();
    throw err;
  } finally {
    clearTimeout(timeout);
  }
}

/** country.getAllCountries — ritorna l'array nazioni, stessa forma di
 *  `(await fetch(...)).json().result.data` che sostituisce. */
export async function fetchCountriesViaCache() {
  const json = await _fetchCacheJson('/countries');
  const arr = json.data?.result?.data;
  if (!Array.isArray(arr)) throw new Error('cache /countries: forma inattesa');
  return arr;
}

/** map.getMapData — ritorna l'oggetto { map, countryLabels, ... }, stessa
 *  forma di `(await fetch(...)).json().result.data`. */
export async function fetchMapDataViaCache() {
  const json = await _fetchCacheJson('/map');
  const data = json.data?.result?.data;
  if (!data?.map) throw new Error('cache /map: forma inattesa');
  return data;
}

/** region.getRegionsObject — ritorna l'oggetto {regionId: region}, stessa
 *  forma di quanto ritorna la fetch diretta in regions.js. */
export async function fetchRegionsViaCache() {
  // Poll orario (:15) sul server: un'ora + margine per un giro saltato.
  const json = await _fetchCacheJson('/regions', 75 * 60 * 1000);
  const data = json.data?.result?.data ?? json.data;
  if (!data || typeof data !== 'object') throw new Error('cache /regions: forma inattesa');
  return data;
}

/** battle.getBattles({isActive:true}) — il server di cache pagina già lui
 *  lato suo, quindi qui basta UNA fetch invece della paginazione a cursore
 *  che fa fetchActiveBattles() in battleHeatmap.js. Ritorna l'array di
 *  battaglie grezze, stessa forma degli `items` che quella funzione
 *  accumula. */
export async function fetchActiveBattlesViaCache() {
  const json = await _fetchCacheJson('/battles');
  if (!Array.isArray(json.data)) throw new Error('cache /battles: forma inattesa');
  // WarEra+: zero battaglie attive in tutto il mondo non succede; un elenco
  // vuoto e' quasi sempre il server che ha preso un 429 (visto il
  // 2026-09-25: mappa senza marker per tutti per ore). Si tratta come
  // "cache non disponibile" e si passa al ripiego diretto, che costa una
  // richiesta sola e passa dal proxy.
  if (!json.data.length) throw new Error('cache /battles: elenco vuoto');
  return json.data;
}

/** alliance.getById in batch — filtra sul sottoinsieme di allianceId
 *  richiesti (il server tiene la cache di TUTTE le alleanze), ritorna
 *  l'array di alleanze grezze nello stesso ordine/forma di
 *  `trpcBatch(calls).filter(Boolean)` in main.js. */
export async function fetchAlliancesViaCache(allianceIds) {
  const json = await _fetchCacheJson('/alliances');
  if (!Array.isArray(json.data)) throw new Error('cache /alliances: forma inattesa');
  const wanted = new Set(allianceIds);
  const byId = new Map(json.data.map(item => [item.allianceId, item.data]));
  // Se anche solo un id richiesto manca dalla cache, meglio ricadere sulla
  // chiamata diretta per QUEL sottoinsieme piuttosto che restituire un
  // elenco incompleto silenzioso (es. alleanza appena creata, poll non
  // ancora passato).
  const missing = allianceIds.filter(id => wanted.has(id) && !byId.has(id));
  if (missing.length) throw new Error(`cache /alliances: ${missing.length} alleanze mancanti`);
  return allianceIds.map(id => byId.get(id)).filter(Boolean);
}

/** Una voce di state.diplomacyData dalla risposta grezza di
 *  countryDiplomacy.getByCountry. `swornEnemy` e `defensivePacts` (solo
 *  id) sono la forma storica che il resto del codice legge; `swornBonus`
 *  e `pactBonus` (partner -> %) sono WarEra+ (2026-10-14) per i bonus di
 *  battaglia (src/shared/battleBonus.js): il gioco li espone per coppia,
 *  e prima venivano buttati. Usata anche dal ripiego diretto in main.js. */
export function diplomacyEntry(data) {
  const pacts = data?.defensivePacts || [];
  return {
    swornEnemy: data?.swornEnemy?.enemy || null,
    defensivePacts: pacts.map(p => p.partner),
    swornBonus: Number(data?.swornEnemy?.bonusPercent) || 0,
    pactBonus: Object.fromEntries(pacts.map(p => [p.partner, Number(p.bonusPercent) || 0])),
  };
}

/** countryDiplomacy.getByCountry in batch — stesso principio di
 *  fetchAlliancesViaCache: filtra sul sottoinsieme richiesto, fallisce (e
 *  fa ricadere il chiamante sulla via diretta) se manca qualcosa. Ritorna
 *  una Map countryId -> { swornEnemy, defensivePacts }, già nella forma
 *  che main.js scrive in state.diplomacyData. */
export async function fetchDiplomacyViaCache(countryIds) {
  const json = await _fetchCacheJson('/diplomacy');
  if (!Array.isArray(json.data)) throw new Error('cache /diplomacy: forma inattesa');
  const byId = new Map(json.data.map(item => [item.countryId, item.data]));
  const missing = countryIds.filter(id => !byId.has(id));
  if (missing.length) throw new Error(`cache /diplomacy: ${missing.length} nazioni mancanti`);

  const result = new Map();
  for (const id of countryIds) {
    const data = byId.get(id);
    if (!data) continue;
    result.set(id, diplomacyEntry(data));
  }
  return result;
}

// WarEra+: partiti — vedi server/warera-cache-server.js:pollParties.
// Prima Political (src/political/api.js, path '/parties'/'/party') e il
// grafico Parlamento (src/panel/parliamentChart.js) chiamavano il Worker
// direttamente da OGNI browser. Fallback dentro queste funzioni (non al
// chiamante, a differenza di fetchAlliancesViaCache/fetchDiplomacyViaCache
// sopra) perché qui i punti di chiamata sono tre diversi file: centralizzare
// qui evita di triplicare lo stesso try/catch in ognuno.

/** party.getManyPaginated per una nazione — lista "leggera" (non il
 *  dettaglio pieno di ogni partito), stessa forma che ci si aspetta da
 *  ENDPOINT_MAP['/parties'] in political/api.js (json.items). */
export async function fetchPartiesForCountryViaCache(countryId) {
  try {
    const json = await _fetchCacheJson(`/parties?countryId=${encodeURIComponent(countryId)}`);
    if (!Array.isArray(json.data)) throw new Error('cache /parties: forma inattesa');
    return json.data;
  } catch (err) {
    const res = await workerGet(`/trpc/party.getManyPaginated?input=${encodeURIComponent(JSON.stringify({ countryId, page: 1, limit: 100 }))}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = (await res.json())?.result?.data;
    return _normList(Array.isArray(raw) ? raw : (raw?.items || raw?.docs || raw?.results || raw?.data || []));
  }
}

/** party.getById in batch — stesso principio di fetchAlliancesViaCache
 *  (il server tiene il dettaglio di TUTTI i partiti conosciuti, qui si
 *  filtra sul sottoinsieme richiesto), ma ritorna una Map partyId->data
 *  invece di un array: entrambi i chiamanti (political/api.js per un
 *  singolo id, parliamentChart.js per un gruppo) vogliono un lookup per
 *  id, non un elenco posizionale. */
export async function fetchPartiesDetailViaCache(partyIds) {
  try {
    const json = await _fetchCacheJson('/parties-detail');
    if (!Array.isArray(json.data)) throw new Error('cache /parties-detail: forma inattesa');
    const byId = new Map(json.data.map(item => [item.partyId, item.data]));
    const missing = partyIds.filter(id => !byId.has(id));
    if (missing.length) throw new Error(`cache /parties-detail: ${missing.length} partiti mancanti`);
    const result = new Map();
    for (const id of partyIds) result.set(id, byId.get(id));
    return result;
  } catch (err) {
    // Fallback: stessa chiamata batch diretta che c'era prima in ogni file.
    const calls = partyIds.map(id => ['party.getById', { partyId: id }]);
    const results = await trpcBatch(calls, { useWorker: true });
    const result = new Map();
    partyIds.forEach((id, i) => { if (results[i]) result.set(id, results[i]); });
    return result;
  }
}

// WarEra+: elezioni — vedi server/warera-cache-server.js:pollElections.
// Stesso principio di parties sopra: la lista per nazione è "leggera"
// (discovery), il dettaglio pieno (candidati/voti/votesStartAt/votesEndAt)
// arriva separatamente. Un'elezione chiusa è immutabile e il server la
// tiene per sempre — un'elezione ancora in candidatura/voto viene
// rinfrescata dal server ogni ~3 minuti, che è la stessa cadenza a cui
// erano già impostati TTL/poll di questo tool: sufficiente perché i
// numeri restino vicini al valore reale in game senza inseguire il
// secondo. Fallback diretto al Worker se il server di cache non risponde,
// stesso schema di fetchPartiesForCountryViaCache/fetchPartiesDetailViaCache.

/** WarEra+: dal 6-7 dicembre 2026 il congresso si elegge per LISTA di partito:
 *  `type: 'congressList'`, `lists[]` (partito, nomi, seggi) e `votes` = mappa
 *  PARTITO→voti, non più candidato→voti. Tutta Political (parlamento, Senato,
 *  storico, simulatore, pannello nazione, ticker) legge `type === 'congress'`
 *  con `candidates[]` e `votes` per candidato: invece di toccare ogni vista,
 *  qui si traduce la forma nuova in quella vecchia, UNA volta, all'ingresso dei
 *  dati. Un congresso per candidato (tutti i precedenti) passa invariato.
 *
 *  Traduzione: i candidati sono gli eletti più il primo nome di ogni lista
 *  rimasta senza seggi; i voti della lista stanno sul PRIMO nome, così ogni
 *  somma per partito delle viste torna al voto di lista.
 *  ⚠️ Il voto per candidato non esiste più: il primo nome porta i voti di tutta
 *  la lista, non i suoi (`listMode` lo segnala dove si mostrano voti per persona). */
export function normalizeCongressList(e) {
  if (!e || e.type !== 'congressList' || !Array.isArray(e.lists)) return e;
  const partyVotes = e.votes || {};
  const electedSet = new Set((e.electedCandidates || []).map(String));
  const candidates = [];
  const votes = {};
  for (const l of e.lists) {
    const names = (l.members || []).map(String);
    let seated = 0;
    const first = candidates.length;
    for (const u of names) {
      if (electedSet.size ? !electedSet.has(u) : seated >= (l.seats || 0)) continue;
      candidates.push({ user: u, voteCount: 0, isElected: true, party: l.party });
      seated++;
    }
    if (!seated && names[0]) candidates.push({ user: names[0], voteCount: 0, isElected: false, party: l.party });
    if (candidates.length > first) {
      votes[candidates[first].user] = partyVotes[l.party] || 0;
      candidates[first].voteCount = partyVotes[l.party] || 0;   // anche chi legge solo `voteCount` (ticker, mappa) trova i voti di lista
    }
  }
  // candidateCount = i NOMI in lista (quelli che il gioco chiama candidati), non i pochi
  // `candidates` tradotti qui sopra.
  const candidateCount = e.lists.reduce((s, l) => s + (l.members || []).length, 0);
  return { ...e, type: 'congress', listMode: true, listVotes: partyVotes, candidateCount, candidates, votes };
}
const _normList = (arr) => (Array.isArray(arr) ? arr.map(normalizeCongressList) : arr);

/** Come `_normList` ma per l'esito grezzo di una `election.getElections` presa da
 *  trpcBatch (array, oppure {items|docs|results|data}): i ripieghi che NON passano
 *  dal server di cache devono tradurre la forma a liste allo stesso modo. */
export function normalizeElectionsAny(r) {
  if (Array.isArray(r)) return _normList(r);
  if (r && typeof r === 'object') {
    for (const k of ['items', 'docs', 'results', 'data']) {
      if (Array.isArray(r[k])) return { ...r, [k]: _normList(r[k]) };
    }
  }
  return r;
}

/** election.getElections per una nazione — array grezzo, stessa forma
 *  attesa da ENDPOINT_MAP['/elections'] in political/api.js (json.items).
 *
 *  WarEra+: `limit` sul fallback diretto. Senza, l'API ne restituisce 10
 *  e basta (5 presidenziali + 5 congressuali) ed era il motivo per cui
 *  Political mostrava solo le ultime dieci elezioni: 100 è il massimo che
 *  accetta (200 → "Number must be less than or equal to 100") e copre
 *  tutta la storia del gioco. Il ramo del server di cache non ha bisogno
 *  del parametro: è il server a tenere lo storico completo, unendo ad ogni
 *  giro quello che già ha (vedi mergeElectionLists nel cache-server). */
export const ELECTIONS_API_MAX_LIMIT = 100;

export async function fetchElectionsForCountryViaCache(countryId) {
  try {
    const json = await _fetchCacheJson(`/elections?countryId=${encodeURIComponent(countryId)}`);
    if (!Array.isArray(json.data)) throw new Error('cache /elections: forma inattesa');
    return _normList(json.data);
  } catch (err) {
    const input = JSON.stringify({ countryId, limit: ELECTIONS_API_MAX_LIMIT });
    const res = await workerGet(`/trpc/election.getElections?input=${encodeURIComponent(input)}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw = (await res.json())?.result?.data;
    // WarEra+: _normList anche qui. Senza, a cache-server lento l'ultimo
    // congresso restava col tipo grezzo «congressList» e spariva da storico,
    // selettore e confronti (e a cache locale vuota la ricarica lo riparava).
    return _normList(Array.isArray(raw) ? raw : (raw?.items || raw?.docs || raw?.results || raw?.data || []));
  }
}

/** Come sopra ma per PIÙ nazioni in una richiesta sola: la usa il pannello
 *  alleanza, che disegna il parlamento di ogni membro. Con una richiesta per
 *  nazione un blocco da venti faceva venti round-trip — è il motivo per cui
 *  i congressi comparivano più lentamente di quando la stessa fase passava
 *  da un solo batch tRPC.
 *
 *  Ritorna { countryId: [elezioni] }. Un server vecchio, che `countryIds`
 *  non lo conosce, risponde con un array vuoto (ramo `countryId` mancante):
 *  in quel caso si ricade sulle richieste singole, come prima. */
export async function fetchElectionsForCountriesViaCache(countryIds) {
  if (!countryIds?.length) return {};
  const qs = `countryIds=${encodeURIComponent(countryIds.join(','))}`;
  const json = await _fetchCacheJson(`/elections?${qs}`);
  const data = json?.data;
  if (!data || Array.isArray(data)) throw new Error('cache /elections: countryIds non supportato');
  return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, _normList(v)]));
}

/** WarEra+: solo le elezioni NON ancora chiuse, di tutte le nazioni, in una
 *  richiesta leggera — per i due ticker, che non guardano lo storico.
 *  Ritorna { countryId: [elezioni aperte] }; le nazioni senza elezioni
 *  aperte sono assenti. Un server vecchio che `open` non lo conosce
 *  risponde con un array (nessun countryId): si lancia, e il chiamante
 *  ricade sul batch tRPC come prima. */
export async function fetchOpenElectionsViaCache() {
  const json = await _fetchCacheJson('/elections?open=1');
  if (!json?.open || !json.data || Array.isArray(json.data)) {
    throw new Error('cache /elections: open non supportato');
  }
  return Object.fromEntries(Object.entries(json.data).map(([k, v]) => [k, _normList(v)]));
}

/** election.getElection — dettaglio pieno di una elezione (candidati,
 *  votes{}, votesCount, votesStartAt/votesEndAt). Chiusa → dato permanente
 *  dalla cache, mai una chiamata a WarEra. Candidatura/voto → l'ultimo dato
 *  che il server ha, aggiornato da lui ogni ~3 minuti. Niente controllo di
 *  staleness via _fetchCacheJson qui: un'elezione chiusa può restare ferma
 *  per mesi nel file e sarebbe scartata come "scaduta" ad ogni richiesta
 *  pur essendo valida per definizione (è immutabile) — uso quindi
 *  _fetchCacheJsonRaw, col fallback diretto solo se il server non risponde
 *  affatto (rete giù, non "dato vecchio"). */
/** WarEra+: uno snapshot di elezione può essere INCOERENTE, non solo
 *  vecchio. Il poll del server gira a :02 di ogni terzo minuto e le
 *  elezioni chiudono a :01: se cade nei secondi in cui WarEra ha già
 *  spostato l'orologio ma non ha ancora scritto gli eletti, congela un
 *  dettaglio con `votesEndAt` passato, `status: "voting"` e zero
 *  `isElected`. Political lo apre e disegna un parlamento vuoto ("No
 *  elected candidates available for this election") pur avendo l'API il
 *  risultato vero — misurato su Egitto e Spagna, congresso del 7/9/2026.
 *
 *  Il server ha già il suo criterio (isElectionResolved in
 *  server/warera-cache-server.js) e si ripara da solo, ma solo dopo un
 *  rideploy: qui si tiene lo stesso criterio come rete di sicurezza lato
 *  client, così un file avvelenato costa una fetch diretta invece di un
 *  risultato sbagliato. `status` assente (payload vecchio) resta valido,
 *  stessa convenzione del server. */
function _electionDetailIsCoherent(data) {
  const endTs = Date.parse(data?.votesEndAt || 0);
  if (!Number.isFinite(endTs) || endTs >= Date.now()) return true; // ancora aperta: parziale per definizione
  return data?.status == null || data.status === 'finished';
}

export async function fetchElectionDetailViaCache(electionId) {
  try {
    const json = await _fetchCacheJsonRaw(`/election/${encodeURIComponent(electionId)}`);
    if (json.data && _electionDetailIsCoherent(json.data)) return normalizeCongressList(json.data);
    if (json.data) throw new Error(`cache /election: snapshot incoerente (chiusa ma status "${json.data.status}")`);
    throw new Error('cache /election: non ancora disponibile'); // mai vista dal server, poll non ancora passato
  } catch (err) {
    const res = await workerGet(`/trpc/election.getElection?input=${encodeURIComponent(JSON.stringify({ electionId }))}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return normalizeCongressList((await res.json())?.result?.data ?? null);
  }
}

/** Dettagli di PIÙ elezioni in una richiesta (gemello di
 *  fetchElectionsForCountriesViaCache, stesso motivo: un blocco da venti
 *  nazioni chiedeva venti dettagli separati).
 *
 *  Ritorna { electionId: dettaglio } con dentro SOLO quelle che il server
 *  ha già visto. Le mancanti le recupera il chiamante una per una col
 *  percorso singolo, che ha il suo fallback diretto — così un server senza
 *  questo endpoint (404 → oggetto vuoto) si comporta esattamente come
 *  prima, solo senza il risparmio. */
export async function fetchElectionDetailsViaCache(electionIds) {
  if (!electionIds?.length) return {};
  try {
    const qs = `ids=${encodeURIComponent(electionIds.join(','))}`;
    const json = await _fetchCacheJsonRaw(`/elections-detail?${qs}`);
    return (json?.data && typeof json.data === 'object') ? Object.fromEntries(Object.entries(json.data).map(([k, v]) => [k, normalizeCongressList(v)])) : {};
  } catch (err) {
    return {};
  }
}

/** Nome e avatar di più giocatori in una richiesta (server/warera-cache-server.js:
 *  /users-lite). Sostituisce `user.getUserLite` chiamato per ogni utente e
 *  accorpato in batch da 50: i ~300 eletti di un blocco erano sei richieste
 *  al Worker, ognuna che interroga WarEra dal vivo, e ogni utente arriva
 *  intero (~3,8 KB: skill, ranking, statistiche) per due campi che servono.
 *  Misurato su 36 eletti: 191 KB in 343 ms via Worker contro 5,4 KB in
 *  79 ms da qui.
 *
 *  Ritorna Map(userId → { username, avatarUrl }) con dentro solo quelli che
 *  il server ha saputo risolvere. Lancia se l'endpoint non c'è (deploy non
 *  fatto): il chiamante ricade sulle chiamate dirette di prima.
 *
 *  Nessun timeout corto qui: la prima volta che un parlamento nuovo passa di
 *  qui il server deve andare a chiedere gli utenti a WarEra, e con un tetto
 *  di 300 può metterci qualche secondo. Dalle volte successive è immediato. */
export async function fetchUsersLiteViaCache(userIds) {
  if (!userIds?.length) return new Map();
  const qs = `ids=${encodeURIComponent(userIds.join(','))}`;
  const res = await fetch(`${WARERA_CACHE_BASE}/users-lite?${qs}`);
  if (!res.ok) throw new Error(`cache /users-lite: HTTP ${res.status}`);
  const json = await res.json();
  if (!json?.data || typeof json.data !== 'object') throw new Error('cache /users-lite: forma inattesa');
  return new Map(Object.entries(json.data));
}

/** WarEra+: danno e incasso per CITTADINANZA di una battaglia, rifatti dal
 *  server sulla classifica per giocatore (server/battleNations.js): quella
 *  per nazione del gioco a volte perde intere cittadinanze. Ritorna
 *  { sides: { attacker|defender: { totals:{d,m}, countries:[{c,d,m}],
 *  unresolved:{d,m,n} } }, truncated } o null se il server non c'è (404 prima
 *  del deploy), non risponde o non ha tutte le classifiche: chi chiama resta
 *  sulla classifica del gioco. Richieste uguali nella stessa sessione si
 *  accorpano (la scheda battaglia e il pannello della mappa la chiedono
 *  entrambi). */
const _battleNations = new Map(); // battleId → { at, p }
export function fetchBattleNationsViaCache(battleId, { live = false } = {}) {
  if (!battleId) return Promise.resolve(null);
  const hit = _battleNations.get(battleId);
  if (hit && Date.now() - hit.at < (live ? 60_000 : 30 * 60_000)) return hit.p;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  const p = fetch(`${WARERA_CACHE_BASE}/battle-nations?battleId=${encodeURIComponent(battleId)}${live ? '&live=1' : ''}`,
    { signal: controller.signal })
    .then(res => (res.ok ? res.json() : null))
    .then(json => (json?.sides?.attacker && json?.sides?.defender ? json : null))
    .catch(() => null)
    .finally(() => clearTimeout(timeout));
  _battleNations.set(battleId, { at: Date.now(), p });
  // Un fallimento non si tiene in memoria: alla prossima apertura si riprova.
  p.then(v => { if (!v) _battleNations.delete(battleId); });
  return p;
}

/** WarEra+: la classifica INTERA di un tipo di giocatore (server/fullRanking.js).
 *  Dalla v0.28.3 `ranking.getRanking` si ferma ai primi 100 e la classifica
 *  intera sono 300-400 pagine di `getRankingPage`: le sfoglia il server.
 *  Ritorna { at, count, complete, rows: [{ u, c, m, v, r }] }; lancia se il
 *  server non c'è o non l'ha ancora pronta (503): chi chiama ripiega sui
 *  primi 100 e lo dice. Timeout largo: sono ~300 KB compressi. */
export async function fetchFullRankingViaCache(type) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(`${WARERA_CACHE_BASE}/ranking-full?type=${encodeURIComponent(type)}`, { signal: controller.signal });
    if (!res.ok) throw new Error(`cache /ranking-full: HTTP ${res.status}`);
    const json = await res.json();
    if (!Array.isArray(json?.rows)) throw new Error('cache /ranking-full: forma inattesa');
    return json;
  } finally {
    clearTimeout(timeout);
  }
}

/** Censimento cittadini per nazione (server/warera-cache-server.js:
 *  pollCitizens, che pagina user.getUsersByCountry per tutte le nazioni).
 *  È il numero di cittadini di ADESSO — cosa diversa dalla popolazione
 *  ATTIVA di `rankings.countryActivePopulation`, che è quella che il gioco
 *  mette in classifica: misurato, gli iscritti sono ~1,07 volte gli attivi.
 *
 *  Ritorna { countryId: { n, new24h, new7d } }, o null se il server non ha
 *  l'endpoint: chi chiama nasconde il dato invece di fallire. */
let _citizens = null;
let _citizensPromise = null;
export function fetchCitizensViaCache() {
  if (_citizens) return Promise.resolve(_citizens);
  if (_citizensPromise) return _citizensPromise;
  _citizensPromise = _fetchCacheJsonRaw('/citizens')
    .then(json => {
      if (!json?.data || typeof json.data !== 'object') throw new Error('forma inattesa');
      _citizens = json.data;
      return _citizens;
    })
    .catch(err => {
      console.warn('WarEra+ cache: /citizens non disponibile:', err.message);
      _citizensPromise = null; // riprovabile alla prossima apertura
      return null;
    });
  return _citizensPromise;
}

// ══════════════════════════════════════════════════════════════
// Endpoint SENZA equivalente diretto — calcolati sul server di cache
// (storico ticker guerre/sworn enemy/popolazione/tesoro, storico ownership
// regioni per la time machine). Nessun fallback possibile: se il server
// non risponde, questi due "extra" semplicemente non sono disponibili
// (non è mai stato possibile prima di questo server, quindi non è una
// regressione — a differenza degli endpoint sopra, che avevano già un
// percorso diretto da prima).
// ══════════════════════════════════════════════════════════════

/** Eventi ticker (guerre/sworn enemy/popolazione/tesoro/elezioni) accaduti
 *  da `sinceTs` in poi. Ogni evento ha { id, category, timestamp,
 *  countryId, ...dettagli specifici della categoria } — vedi
 *  server/warera-cache-server.js:pollTickerEvents per lo schema esatto
 *  per categoria. I nomi nazione NON sono inclusi: si risolvono lato
 *  client via state.nationMap (il server tiene solo gli id). */
export async function fetchTickerEventsViaCache(sinceTs) {
  const json = await _fetchCacheJsonRaw(`/ticker?since=${encodeURIComponent(sinceTs)}`);
  if (!Array.isArray(json)) throw new Error('cache /ticker: forma inattesa');
  return json;
}

/** Versione AGGREGATA del ticker: gli eventi puntuali (guerre/sworn) tali e
 *  quali da `sinceTs`, e per ogni finestra in `windowTs` la somma già fatta
 *  per nazione di popolazione e tesoro.
 *
 *  Serve a non scaricare più lo storico grezzo: il client aggregava migliaia
 *  di eventi per mostrarne una decina, e con la ritenzione server a 14 giorni
 *  quello scarico era arrivato a 1,4 MB ogni 5 minuti (su rete mobile, la
 *  voce più cara del tool). Qui l'aggregazione la fa il server e la risposta
 *  sta in pochi KB.
 *
 *  Ritorna { now, oldestEvent, punctual: [...], aggregates: { <ts>:
 *  { population: {countryId: delta}, wealth: {countryId: pct} } } }.
 *  Lancia se il server non ha ancora l'endpoint (deploy non fatto): il
 *  chiamante ricade su fetchTickerEventsViaCache. */
export async function fetchTickerSummaryViaCache(sinceTs, windowTs) {
  const windows = windowTs.filter(w => Number.isFinite(w) && w > 0);
  const qs = `since=${encodeURIComponent(sinceTs)}&windows=${encodeURIComponent(windows.join(','))}`;
  const json = await _fetchCacheJsonRaw(`/ticker/summary?${qs}`);
  if (!json || !Array.isArray(json.punctual) || !json.aggregates) {
    throw new Error('cache /ticker/summary: forma inattesa');
  }
  return json;
}

/** Scatto del danno settimanale per nazione preso al cambio giorno di gioco
 *  (02:00 italiane) dal server di cache — vedi snapshotDailyDamage in
 *  server/warera-cache-server.js. Con questo il "danno di oggi", che WarEra
 *  non espone, si ricava per differenza dal settimanale corrente.
 *
 *  Ritorna { takenAt, tz, byCountry } oppure null se il server non ce l'ha
 *  (deploy non fatto, server giù): è un di più, chi chiama nasconde la riga
 *  e non fallisce. */
export async function fetchDailyDamageBaselineViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/daily-damage');
    if (!json || typeof json.byCountry !== 'object' || !json.takenAt) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /daily-damage non disponibile:', err.message);
    return null;
  }
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — Archivio battaglie e spese di guerra
   ------------------------------------------------------------------
   Calcolati SOLO sul server di cache (server/battleArchive.js): il costo
   di una battaglia sono due chiamate di classifica a battaglia e ~40
   battaglie al giorno, quindi novanta giorni non si ricostruiscono da un
   browser. Come per la time machine, "non c'è chiamata diretta
   equivalente" — ma a differenza sua qui il fallback esiste, ed è una
   FINESTRA RIDOTTA calcolata dal vivo (vedi src/battles/api.js): poche
   pagine di battaglie recenti, con le taglie caricate solo per la riga
   che l'utente apre. Meglio una settimana di dati veri che una schermata
   vuota.

   Le due funzioni qui ritornano `null` quando il server non risponde:
   è il chiamante a decidere se ripiegare, non questo modulo.
   ══════════════════════════════════════════════════════════════ */

/** Righe compatte dell'archivio (chiavi corte, vedi _toRow nel modulo
 *  server). Ritorna { fetchedAt, retentionDays, data: [...] } o null. */
export async function fetchBattleArchiveViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/battle-archive');
    if (!json || !Array.isArray(json.data)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /battle-archive non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — soglie del bottino delle battaglie in corso
 *  (server/battleLoot.js): { fetchedAt, scope, failed, battles }. null se il
 *  server non risponde o non ha la rotta: src/battles/loot.js allora legge
 *  le classifiche dal browser. */
export async function fetchBattleLootViaCache(scope) {
  try {
    const json = await _fetchCacheJson(`/battle-loot?scope=${scope}`, 5 * 60 * 1000);
    if (!Array.isArray(json?.battles) || !Array.isArray(json.failed)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /battle-loot non disponibile:', err.message);
    return null;
  }
}

/** Finanziamenti fra nazioni: { fetchedAt, retentionDays, coverageFrom, data }.
 *  Le righe hanno le chiavi corte del server (i/f/t/m/a) — le riespande
 *  src/battles/moneyTransfers.js, che qui NON entra per non far dipendere
 *  cacheClient da una vista.
 *
 *  `coverageFrom` è il dato che conta quanto le righe: dice da quando in qua
 *  l'archivio stava guardando. Prima di quella data una lista vuota non è
 *  una risposta, e chi disegna deve saperlo distinguere.
 *
 *  null se il server non risponde: chi chiama ricade sulla finestra corta
 *  che l'API espone da sé (~3 giorni), che è il comportamento che c'era
 *  prima di questo endpoint. */
export async function fetchMoneyTransfersViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/money-transfers');
    if (!json || !Array.isArray(json.data)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /money-transfers non disponibile:', err.message);
    return null;
  }
}

/** Contatore visite: { total, today, seed, countedHere }.
 *  `visitorId` è l'identificativo casuale che il browser si è generato da
 *  solo (vedi src/app/visitorCounter.js) e serve al server per non contare
 *  due volte lo stesso browser nello stesso giorno. Passando `count:false`
 *  si legge il numero senza incrementarlo.
 *  Ritorna null se il server non risponde: il contatore semplicemente non
 *  compare, come ogni altra cosa che dipende dal VPS. */
export async function fetchVisitsViaCache(visitorId, { count = true, source = '' } = {}) {
  try {
    // `source=wallpaper`: lo sfondo di Wallpaper Engine, che il server
    // conta a parte (sfondi accesi) e mai fra visite e online del sito.
    const q = `?id=${encodeURIComponent(visitorId || '')}${count ? '' : '&count=0'}${source ? `&source=${source}` : ''}`;
    const json = await _fetchCacheJsonRaw(`/visits${q}`);
    if (!json || !Number.isFinite(json.total)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /visits non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — Censimento aziende (server/companyCensus.js): per risorsa
 *  aziende di proprietari attivi, quante con dipendenti, dipendenti,
 *  salari e tasse sui salari al giorno. `item` aggiunge il dettaglio per
 *  nazione, `countryId` restringe a una nazione.
 *
 *  Nessun ripiego diretto, e non per pigrizia: dal browser servirebbero
 *  ~50.000 chiamate e la chiave API. Se il server non ce l'ha (null, o
 *  `available: false` prima del primo giro) la vista lo dice e basta.
 *  In memoria per 10 minuti per combinazione: il dato cambia una volta
 *  al giorno. */
const _censusMemo = new Map();
const CENSUS_TTL_MS = 10 * 60 * 1000;
export async function fetchCompanyCensusViaCache({ item = null, countryId = null, days = 30 } = {}) {
  const q = new URLSearchParams({ days: String(days) });
  if (item) q.set('item', item);
  if (countryId) q.set('countryId', countryId);
  const key = q.toString();
  const memo = _censusMemo.get(key);
  if (memo && Date.now() - memo.at < CENSUS_TTL_MS) return memo.json;
  try {
    const json = await _fetchCacheJsonRaw(`/company-census?${key}`);
    if (!json || typeof json.available !== 'boolean') return null;
    _censusMemo.set(key, { at: Date.now(), json });
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /company-census non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — Riferimenti mondiali dei dipendenti per risorsa
 *  (server/companyCensus.js, dal 2026-10-28): percentili di costo per
 *  punto, punti all'ora e Produzione, dalla rosa del giro notturno.
 *  Nessun ripiego diretto, per lo stesso motivo del censimento: servirebbe
 *  la rosa di decine di migliaia di aziende. `null` o `available: false`
 *  = il confronto semplicemente non compare. */
export async function fetchEmployeeBenchmarksViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/employee-benchmarks');
    if (!json || typeof json.available !== 'boolean') return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /employee-benchmarks non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — Storico ricchezza di UN giocatore: { userId, username,
 *  days: [[giorno, ricchezza]], rank, rankBefore, archiveFrom }. Viene
 *  dall'archivio della classifica mondiale (uno scatto al giorno dal 19
 *  giugno 2026), che solo il VPS possiede: il gioco dice la ricchezza di
 *  ADESSO e nient'altro. null se il server non risponde o non ha ancora
 *  la rotta — la vista mostra comunque la ricchezza di adesso. */
export async function fetchPlayerWealthViaCache(userId) {
  try {
    const json = await _fetchCacheJsonRaw(`/player-wealth?userId=${encodeURIComponent(userId)}`);
    if (!json || !Array.isArray(json.days)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /player-wealth non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — soldi bloccati negli ordini d'acquisto (`/order-money`, vedi
 *  server/orderMoney.js): serie oraria del totale, ultimo campione per
 *  risorsa/nazione/unità e tesori giorno per giorno. null se il server non
 *  risponde o non ha ancora la rotta: la scheda Soldi di Economia non ha
 *  nessun ripiego, il gioco non conserva questi numeri da nessuna parte. */
export async function fetchOrderMoneyViaCache(days = 30) {
  try {
    const json = await _fetchCacheJsonRaw(`/order-money?days=${encodeURIComponent(days)}`);
    if (!json || !Array.isArray(json.series)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /order-money non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — il mercato dell'equipaggiamento (`/gear-market`, vedi
 *  server/gearMarket.js): curve prezzo(tiro) per ogni pezzo dalle vendite vere
 *  degli ultimi giorni, frequenze di uscita di craft e casse, rese di
 *  smontaggio. null se il server non risponde o non ha ancora la rotta: la
 *  scheda Crafting non ha ripieghi, il gioco non pubblica i tiri delle
 *  vendite da nessun'altra parte. */
export async function fetchGearMarketViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/gear-market');
    if (!json || json.available !== true || typeof json.curves !== 'object') return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /gear-market non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — lo storico dei prezzi di un pezzo (`/gear-price-history`, vedi
 *  "LO STORICO DEI PREZZI" in server/gearMarket.js): mediana e vendite per
 *  giorno (o per 6 ore) in tre fasce di tiro. null se il server non risponde
 *  o non ha ancora la rotta (404 prima del rideploy). */
export async function fetchGearPriceHistoryViaCache(code, step = 'day') {
  try {
    const json = await _fetchCacheJsonRaw(`/gear-price-history?code=${encodeURIComponent(code)}&step=${step === '6h' ? '6h' : 'day'}`);
    if (!json || json.available !== true || !Array.isArray(json.rows)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /gear-price-history non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — i portafogli dei giocatori sommati (`/player-money`, vedi
 *  server/playerParts.js): il mondo giorno per giorno e, per l'ultimo giorno,
 *  per nazione e per unità. null se il server non risponde o non ha ancora la
 *  rotta. */
export async function fetchPlayerMoneyViaCache(days = 90) {
  try {
    const json = await _fetchCacheJsonRaw(`/player-money?days=${encodeURIComponent(days)}`);
    if (!json || !Array.isArray(json.world)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /player-money non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — le parti della ricchezza di UN giocatore (`/player-parts`, vedi
 *  server/playerParts.js): righe [giorno, aziende|null, ordini|null] e i
 *  valori di adesso. null se il server non risponde o non ha ancora la rotta:
 *  la scheda Ricchezza mostra comunque la divisione di oggi, calcolata dal
 *  browser, e dichiara che lo storico manca. */
export async function fetchPlayerPartsViaCache(userId, days = 3650) {
  try {
    const json = await _fetchCacheJsonRaw(`/player-parts?userId=${encodeURIComponent(userId)}&days=${encodeURIComponent(days)}`);
    if (!json || !Array.isArray(json.rows)) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /player-parts non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ (2026-11-26) — tesori e ricchezza dei cittadini giorno per
 *  giorno, per la "Situazione economica" delle Spese di guerra. Le stesse
 *  rotte dello storico della ricchezza in Statistiche alleanze
 *  (diplomacy/blocWealthHistory.js): /treasury-history (dayHistory, dal 19
 *  set 2026) e /citizens-wealth-history (playerParts, dal 4 nov 2026), tetto
 *  di 200 id ciascuna — più delle nazioni del gioco. null se il server non
 *  risponde o non ha la rotta: la vista lo dichiara e resta sulle spese. */
async function _fetchCountryDays(path, countryIds, days) {
  const ids = [...new Set((countryIds || []).filter(Boolean))].sort().slice(0, 200);
  if (!ids.length) return null;
  try {
    const json = await _fetchCacheJsonRaw(`${path}?countryIds=${ids.join(',')}&days=${encodeURIComponent(days)}`);
    if (!json || !Array.isArray(json.days) || typeof json.series !== 'object') return null;
    return json;
  } catch (err) {
    console.warn(`WarEra+ cache: ${path} non disponibile:`, err.message);
    return null;
  }
}
export const fetchTreasuryHistoryViaCache = (ids, days = 100) => _fetchCountryDays('/treasury-history', ids, days);
export const fetchCitizensWealthHistoryViaCache = (ids, days = 100) => _fetchCountryDays('/citizens-wealth-history', ids, days);

/** Serie giornaliera per nazione: { fetchedAt, retentionDays, tz, byDay }
 *  con byDay[YYYY-MM-DD][countryId] = {bounty, contracts, contractCount,
 *  battles}. Ritorna null se il server non ce l'ha. */
export async function fetchWarExpensesViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/war-expenses');
    if (!json || typeof json.byDay !== 'object') return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /war-expenses non disponibile:', err.message);
    return null;
  }
}

/** WarEra+ — chi PAGA e chi INCASSA i contratti mercenari (server/
 *  battleArchive.js: readWarFlows). Gemella di fetchWarExpensesViaCache:
 *  se il rotta non c'è (deploy non fatto) o l'archivio è vuoto torna null e
 *  la scheda Spese di guerra resta com'era, senza colonna "incassato". */
export async function fetchWarFlowsViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/war-flows');
    if (!json || typeof json.byDay !== 'object' || !Object.keys(json.byDay).length) return null;
    return json;
  } catch (err) {
    console.warn('WarEra+ cache: /war-flows non disponibile:', err.message);
    return null;
  }
}

// ══════════════════════════════════════════════════════════════
// FALLBACK time machine — sorgente esterna spywarera.com (via worker)
// ------------------------------------------------------------------
// Lo storico ownership è calcolato SOLO dal server di cache: se quello è giù,
// la time machine era inutilizzabile (nessun percorso diretto). spywarera.com
// espone lo STESSO dato (initialOwnership + events), ma senza header CORS —
// il browser non può leggerla direttamente. Passa quindi dal worker Cloudflare
// (route /timemachine/events, passthrough + CORS + cache edge 5 min). Da quei
// dati ricostruiamo qui range/at/events con lo stesso replay che fa il server
// (genesi + eventi ordinati per ts), così i tre metodi sotto degradano da soli
// come tutti gli altri di questo file. Scaricato UNA sola volta per sessione
// (~1,3MB) e tenuto in memoria; se anche il worker è giù, il metodo rilancia e
// il chiamante (timeMachine.js) mostra il toast "server storico offline".
const EXTERNAL_HISTORY_URL = `${WORKER_API_BASE}/timemachine/events`;
const EXTERNAL_HISTORY_TIMEOUT_MS = 30000; // ~1,3MB e cresce, margine largo
// Genesi: stessa costante del server (1 maggio 2025) — vedi GENESIS_TS in
// server/warera-cache-server.js.
const FALLBACK_GENESIS_TS = Date.UTC(2025, 4, 1);

let _externalHistoryPromise = null;
function _loadExternalHistory() {
  if (_externalHistoryPromise) return _externalHistoryPromise;
  _externalHistoryPromise = (async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), EXTERNAL_HISTORY_TIMEOUT_MS);
    try {
      const res = await fetch(EXTERNAL_HISTORY_URL, { signal: controller.signal });
      if (!res.ok) throw new Error(`fallback storico HTTP ${res.status}`);
      const data = await res.json();
      if (!data || typeof data.initialOwnership !== 'object' || !Array.isArray(data.events)) {
        throw new Error('fallback storico: formato inatteso (initialOwnership/events)');
      }
      // spywarera non garantisce l'ordine: normalizziamo ts e ordiniamo qui.
      const events = data.events
        .map(e => ({ ts: Date.parse(e.ts), regionId: e.regionId, toCountry: e.toCountry }))
        .filter(e => Number.isFinite(e.ts) && e.regionId)
        .sort((a, b) => a.ts - b.ts);
      console.warn(`[region-history] fallback spywarera attivo: ${events.length} eventi caricati (server di cache non disponibile)`);
      return { initialOwnership: data.initialOwnership, events };
    } finally {
      clearTimeout(timeout);
    }
  })();
  // Se il caricamento fallisce, azzera la promise così un tentativo successivo
  // (es. l'utente riapre la time machine) riprova invece di riusare l'errore.
  _externalHistoryPromise.catch(() => { _externalHistoryPromise = null; });
  return _externalHistoryPromise;
}

async function _fallbackRange() {
  await _loadExternalHistory(); // garantisce che i dati siano disponibili
  // max = adesso: _fallbackAt(now) rigioca tutti gli eventi e dà lo stato
  // corrente, coerente con range.max ~ "oggi" del server.
  return { min: FALLBACK_GENESIS_TS, max: Date.now() };
}
async function _fallbackAt(ts) {
  const { initialOwnership, events } = await _loadExternalHistory();
  const regions = { ...initialOwnership };
  for (const e of events) {
    if (e.ts > ts) break; // eventi ordinati per ts
    regions[e.regionId] = e.toCountry;
  }
  return { requestedTs: ts, baseTs: FALLBACK_GENESIS_TS, regions };
}
async function _fallbackEvents(sinceTs, untilTs) {
  const { events } = await _loadExternalHistory();
  return events
    .filter(e => e.ts >= sinceTs && e.ts <= untilTs)
    .map(e => ({ ts: e.ts, regionId: e.regionId, toCountry: e.toCountry }));
}

/** Range temporale coperto dallo storico ownership regioni — { min, max }
 *  in epoch ms. `min` è la genesi (1 maggio 2025), `max` è il momento più
 *  recente conosciuto (~adesso). Fallback su spywarera se la cache è giù. */
export async function fetchRegionHistoryRangeViaCache() {
  try {
    const json = await _fetchCacheJsonRaw('/region-history/range');
    if (json.min == null || json.max == null) throw new Error('cache /region-history/range: nessuno storico ancora disponibile');
    return json;
  } catch (err) {
    console.warn('[region-history] range dal server di cache non disponibile, fallback spywarera:', err.message);
    return _fallbackRange();
  }
}

/** Ricostruzione server-side dell'ownership delle regioni a un istante
 *  `ts` (epoch ms). Ritorna { requestedTs, baseTs, regions: {regionId:
 *  countryId} } — tutto il lavoro di keyframe+replay lo fa il server,
 *  qui non c'è altro che una fetch. */
export async function fetchRegionHistoryAtViaCache(ts) {
  try {
    const json = await _fetchCacheJsonRaw(`/region-history/at?ts=${encodeURIComponent(ts)}`);
    if (!json.regions) throw new Error('cache /region-history/at: forma inattesa');
    return json;
  } catch (err) {
    return _fallbackAt(ts);
  }
}

/** Tutti gli eventi di trasferimento regione fra `sinceTs` e `untilTs`
 *  (epoch ms, entrambi inclusi) — { ts, regionId, toCountry }[], NON
 *  ordinato per garanzia del server (va ordinato lato chiamante). Usata da
 *  timeMachine.js per "salta al prossimo/precedente evento" e per "di
 *  chi è questa regione dal —" nel popup di click: una sola fetch per
 *  sessione (l'intero storico, ~1-2MB), non una per interazione. */
export async function fetchRegionHistoryEventsViaCache(sinceTs, untilTs) {
  try {
    const json = await _fetchCacheJsonRaw(`/region-history/events?since=${encodeURIComponent(sinceTs)}&until=${encodeURIComponent(untilTs)}`);
    if (!Array.isArray(json)) throw new Error('cache /region-history/events: forma inattesa');
    return json;
  } catch (err) {
    return _fallbackEvents(sinceTs, untilTs);
  }
}

// ══════════════════════════════════════════════════════════════
// HEATMAP STORICHE PER REGIONE (viste "Regioni contese" e "Intensità
// bellica") — vedi src/diplomacy/contestedHeatmap.js e warIntensityHeatmap.js
// ══════════════════════════════════════════════════════════════

/** {regionId: quante volte ha cambiato padrone}. Il server lo pre-calcola
 *  (/region-history/contested, poche centinaia di righe); se non risponde —
 *  o se non è ancora stato aggiornato con quell'endpoint — lo si conta qui
 *  dallo stesso storico che usa la time machine: ~112 KB gzip di eventi,
 *  UNA volta per sessione, con lo stesso fallback esterno di
 *  fetchRegionHistoryEventsViaCache. Vale la fetch in più: la vista
 *  funziona lo stesso invece di restare grigia in attesa di un deploy. */
let _contestedPromise = null;
export function fetchContestedRegionsViaCache() {
  if (_contestedPromise) return _contestedPromise;
  _contestedPromise = (async () => {
    try {
      const json = await _fetchCacheJsonRaw('/region-history/contested');
      if (!json?.data || typeof json.data !== 'object') throw new Error('forma inattesa');
      return json.data;
    } catch (err) {
      console.warn('[contested] endpoint del server non disponibile, conteggio lato client:', err.message);
      const events = await fetchRegionHistoryEventsViaCache(0, Date.now());
      const counts = {};
      for (const e of events) {
        if (!e?.regionId) continue;
        counts[e.regionId] = (counts[e.regionId] || 0) + 1;
      }
      return counts;
    }
  })();
  _contestedPromise.catch(() => { _contestedPromise = null; }); // riprovabile
  return _contestedPromise;
}

/** {regionId: danno totale storico}. Nessun fallback possibile: il calcolo
 *  vive sulle battaglie risolte del bootstrap, che stanno SOLO sul server di
 *  cache. Rilancia se l'endpoint non c'è — il chiamante mostra la nota
 *  "serve il server aggiornato" invece di una mappa muta. */
let _warIntensityPromise = null;
export function fetchWarIntensityViaCache() {
  if (_warIntensityPromise) return _warIntensityPromise;
  _warIntensityPromise = (async () => {
    const json = await _fetchCacheJsonRaw('/region-history/war-intensity');
    if (!json?.data || typeof json.data !== 'object') throw new Error('cache /region-history/war-intensity: forma inattesa');
    return json.data;
  })();
  _warIntensityPromise.catch(() => { _warIntensityPromise = null; });
  return _warIntensityPromise;
}

// WarEra+: "crediti" statici del tool (userId fisso) — vedi
// server/warera-cache-server.js:pollCreditProfiles (poll ogni 6 ore, un
// solo batch per tutti). Prima ognuno chiamava il Worker separatamente da
// OGNI browser per lo stesso identico dato, per tutti uguale. Mappa
// duplicata qui SOLO per il fallback diretto (se il server di cache non
// risponde) — la fonte di verità resta CREDIT_PROFILES sul server.
const CREDIT_PROFILE_USER_IDS = {
  author: '69d2ed249f38d300d59a2af1', // frappa10 — pill principale (authorPill.js)
};

async function _fallbackCreditProfile(userId) {
  const res = await workerGet(`/trpc/user.getUserLite?input=${encodeURIComponent(JSON.stringify({ userId }))}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json())?.result?.data ?? null;
}

/** user.getUserLite per un "credito" statico del tool — `key` è una delle
 *  chiavi in CREDIT_PROFILE_USER_IDS ('author', ...). Ritorna
 *  l'oggetto utente grezzo (già "srotolato", niente involucro
 *  {result:{data:...}}), stessa forma che i chiamanti si aspettavano dalla
 *  chiamata diretta che sostituisce. */
export async function fetchCreditProfileViaCache(key) {
  const userId = CREDIT_PROFILE_USER_IDS[key];
  if (!userId) throw new Error(`credit profile sconosciuto: '${key}'`);
  try {
    // Poll ogni 6 ore sul server (avatar e nomi dei crediti: cambiano di rado).
    const json = await _fetchCacheJson('/credit-profiles', 6.5 * 60 * 60 * 1000);
    const data = json.data?.[key];
    if (!data) throw new Error(`cache /credit-profiles: '${key}' assente`);
    return data;
  } catch (err) {
    return _fallbackCreditProfile(userId);
  }
}