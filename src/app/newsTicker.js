/* ══════════════════════════════════════════════════════════════
   WarEra+ — News ticker diplomatico
   ------------------------------------------------------------------
   Componente NUOVO per la parte mappa/Diplomacy — ispirato al ticker
   già presente in Political (ticker.js, elezioni globali) ma con
   contenuti diversi e diversificati, "stile telegiornale":
     - battaglie in corso (nazioni più popolose)
     - elezioni in corso/imminenti (TUTTE le nazioni — le elezioni non
       sono limitate alle più popolose, su richiesta esplicita)
     - nuove guerre scoppiate di recente (nazioni più popolose)
     - cambi di sworn enemy di recente (nazioni più popolose)
     - variazione popolazione attiva di recente (idem)
     - variazione tesoro/ricchezza di recente (idem)

   Ogni categoria viene limitata a un tetto massimo (CAT_CAP) prima di
   mescolare tutto insieme: così una categoria molto numerosa (es. le
   guerre, se il mondo ne ha tante in corso) non monopolizza il ticker
   a scapito delle altre — il problema segnalato nella versione
   precedente, dove le guerre finivano per dominare quasi tutti gli
   slot disponibili.

   WarEra+ round 2: le ultime 4 categorie (guerre/sworn/popolazione/
   tesoro) NON si calcolano più confrontando con uno snapshot in
   localStorage (si perdeva cambiando dispositivo o svuotando i dati
   del browser, e non permetteva finestre di tempo precise). Ora
   arrivano già pronte come eventi dal server di cache
   (fetchTickerEventsViaCache, vedi cacheClient.js e
   server/warera-cache-server.js:pollTickerEvents) — che fa lo STESSO
   identico calcolo (stessi campi: warsWith, swornEnemy,
   countryActivePopulation, countryWealth/money) ma UNA volta sola,
   condiviso da tutti gli utenti, invece che uno storico diverso per
   ogni browser. "Recente" ora significa RECENT_WINDOW_MS (finestra
   fissa, uguale per tutti), non più "dall'ultima visita di QUESTO
   browser". Le battaglie e le elezioni restano fetch live come prima
   (non hanno bisogno di uno storico: mostrano lo stato ATTUALE).

   I testi delle notizie usano i template tradotti in shared/i18n.js
   (chiavi ticker_*) con sostituzione di variabili — solo i NOMI di
   nazioni/alleanze restano invariati (sono nomi propri, non si
   traducono).
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { trpcBatch, fmtNumber } from '../diplomacy/utils.js';
import { fetchActiveBattles } from '../diplomacy/battleHeatmap.js';
import { fetchTickerEventsViaCache, fetchTickerSummaryViaCache, fetchOpenElectionsViaCache } from '../diplomacy/cacheClient.js';
import { t } from '../shared/i18n.js';

const TOP_N = 15;
const CAT_CAP = 5; // max messaggi per categoria prima del mix finale
const REFRESH_MS = 5 * 60 * 1000;
// Finestra di "notizie recenti" per guerre/sworn/popolazione/tesoro — non
// più legata a una visita precedente (niente più localStorage), una
// finestra fissa uguale per tutti gli utenti. 48h invece di 24h per
// coprire comodamente anche chi non apre il tool tutti i giorni.
const RECENT_WINDOW_MS = 48 * 60 * 60 * 1000;

/* ── UTILS ── */
function toUTCTimestamp(dateStr) {
  if (!dateStr) return null;
  let iso = dateStr;
  if (!iso.endsWith('Z') && !iso.includes('+')) iso += 'Z';
  return new Date(iso).getTime();
}

function unwrapList(res) {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  if (Array.isArray(res.items)) return res.items;
  if (Array.isArray(res.docs)) return res.docs;
  if (Array.isArray(res.results)) return res.results;
  return [];
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Limita una categoria a `max` messaggi, scegliendoli casualmente invece
// dei primi N (altrimenti sarebbero sempre gli stessi paesi/battaglie a
// comparire, ordinati per come li restituisce l'API).
function capCategory(msgs, max = CAT_CAP) {
  return shuffle(msgs).slice(0, max);
}

function getTopPopulousNations(n = TOP_N) {
  return [...state.nazioniGlobal]
    .filter(nation => nation?.rankings?.countryActivePopulation?.value != null)
    .sort((a, b) => (b.rankings.countryActivePopulation.value || 0) - (a.rankings.countryActivePopulation.value || 0))
    .slice(0, n);
}

/* ── BATTAGLIE IN CORSO ──
   Separata in fetch (dati grezzi, nessuna traduzione) + format (testo
   tradotto): così un cambio lingua può ri-generare i messaggi dalla
   cache senza rifare le chiamate di rete — vedi _rebuildMessages sotto.

   Si scaricano TUTTE le battaglie attive e il filtro "solo nazioni più
   popolose" è spostato nel format: il ticker continua a mostrarne un
   campione ristretto, la vista News (getNewsGroups) le vuole tutte —
   richiesta esplicita dell'utente, "notizie per più paesi non solo i top
   15". Nessun costo di rete in più: la fetch era già completa, prima si
   buttava via il resto subito. */
async function fetchAllActiveBattles() {
  try {
    return (await fetchActiveBattles()) || [];
  } catch (_) {
    return [];
  }
}

// topIds null/omesso = nessun filtro per nazione (tutte).
// refreshedAt: le battaglie non hanno un timestamp proprio nella risposta
// API (sono "in corso", non un istante puntuale) — si mostra invece
// l'orario in cui QUESTO aggiornamento del ticker le ha rilevate attive,
// stesso principio delle statistiche aggregate sotto (vedi _emit).
function formatBattleMessages(battles, topIds = null, refreshedAt = null) {
  const messages = [];
  battles.forEach(b => {
    if (topIds && !topIds.has(b.attacker?.country) && !topIds.has(b.defender?.country)) return;
    const atk = state.nationMap.get(b.attacker?.country);
    const def = state.nationMap.get(b.defender?.country);
    if (!atk || !def) return;
    messages.push(_tag(_withTime(t('ticker_battle', { a: atk.name, b: def.name }), refreshedAt),
      { kind: 'battle', region: b.defender?.region || b.attacker?.region || null, a: atk._id, b: def._id }));
  });
  return messages;
}

/* ── ELEZIONI IN CORSO / IMMINENTI — TUTTE le nazioni, non solo le
   più popolose (richiesta esplicita: le elezioni vanno mostrate
   sempre, indipendentemente dalla popolazione della nazione).
   Anche qui separata in fetch + format, stesso motivo di cui sopra. ── */
async function fetchElectionsRaw(allNations) {
  // WarEra+: prima dal server di cache, che le elezioni le tiene già
  // aggiornate ogni 3 minuti — una richiesta leggera con le sole elezioni
  // aperte, invece di ~180 getElections a WarEra ad ogni giro di ogni
  // browser. Il batch tRPC sotto resta come fallback.
  try {
    const open = await fetchOpenElectionsViaCache();
    return allNations.map(nation => ({ nation, items: open[nation._id] || [] }));
  } catch (_) {
    // server giù o vecchio: sotto
  }
  try {
    const calls = allNations.map(n => ['election.getElections', { countryId: n._id }]);
    // trpcBatch chunka automaticamente oltre i 50 per POST (vedi utils.js),
    // quindi anche con 100+ nazioni restano poche richieste totali.
    const results = await trpcBatch(calls, { useWorker: true });
    return allNations.map((nation, idx) => ({ nation, items: unwrapList(results[idx]) }));
  } catch (_) {
    return [];
  }
}

function formatElectionMessages(electionsRaw) {
  const now = Date.now();
  const messages = [];
  electionsRaw.forEach(({ nation, items }) => {
    items.forEach(e => {
      const start = toUTCTimestamp(e.votesStartAt);
      const end = toUTCTimestamp(e.votesEndAt);
      if (!start || !end) return;
      const type = e.type === 'president' ? t('ticker_type_presidential') : ((e.type === 'congress' || e.type === 'congressList') ? t('ticker_type_congress') : e.type);
      if (now >= start && now <= end) {
        // Voto già in corso: l'orario utile è quando CHIUDE, non quando è
        // iniziato (che potrebbe essere giorni fa).
        messages.push(_tag(_withTime(t('ticker_election_live', { nation: nation.name, type }), end), { kind: 'country', country: nation._id }));
      } else if (now < start) {
        messages.push(_tag(_withTime(t('ticker_election_candidacy', { nation: nation.name, type }), start), { kind: 'country', country: nation._id }));
      }
    });
  });
  return messages;
}

/* ── EVENTI SERVER-SIDE (guerre, sworn enemy, popolazione, tesoro) —
   letti dal server di cache invece che diffati localmente, limitati alle
   nazioni più popolose per la visualizzazione (il server li tiene TUTTI,
   il filtro "top N" resta solo qui). ── */
const PUNCTUAL_CATEGORIES = new Set(['war', 'sworn_new', 'sworn_removed', 'game_event']);
const EMPTY_AGG = { population: {}, wealth: {} };
const SUMMARY_RETRY_MS = 30 * 60 * 1000;
let _summaryUnavailableUntil = 0;

// WarEra+ perf (mobile) — questa funzione scaricava lo storico GREZZO degli
// eventi e lo aggregava nel browser: migliaia di micro-variazioni per
// mostrarne una decina di righe. Con la ritenzione del server portata a 14
// giorni quello scarico è diventato insostenibile — misurato: 843 KB per una
// finestra di 24h, 1,4 MB con l'ancora "ultima visita" indietro di due
// giorni, non compresso, ripetuto ad OGNI refresh (5 minuti) e destinato a
// crescere ogni giorno.
//
// Ora la somma per nazione la fa il server (/ticker/summary): la risposta
// sta in pochi KB e non cresce con lo storico. Il vecchio percorso resta come
// FALLBACK per il caso in cui il server non abbia ancora l'endpoint (il
// deploy sul VPS è manuale e indipendente da questo repo): stesso risultato,
// solo pagato caro.
async function fetchRecentStats() {
  // La finestra scaricata deve coprire la PIÙ AMPIA fra quelle che poi
  // vengono aggregate: quella fissa (RECENT_WINDOW_MS, guerre/sworn) e
  // quella dell'ultima visita, che può essere molto più indietro.
  const since = Math.min(Date.now() - RECENT_WINDOW_MS, _visitAnchor || Infinity);
  const w24 = Date.now() - DAY_MS;
  const wVisit = visitWindowTs();
  const windows = wVisit ? [w24, wVisit] : [w24];

  try {
    if (Date.now() < _summaryUnavailableUntil) throw new Error('/ticker/summary assente, ritento più tardi');
    const s = await fetchTickerSummaryViaCache(since, windows);
    _summaryUnavailableUntil = 0;
    return {
      punctual: s.punctual,
      agg24: s.aggregates[w24] || EMPTY_AGG,
      aggVisit: wVisit ? (s.aggregates[wVisit] || EMPTY_AGG) : null,
    };
  } catch (errSummary) {
    // Server ancora senza l'endpoint (il deploy sul VPS è manuale): inutile
    // riprovarci ogni 5 minuti e riempire la console di 404. Si riprova fra
    // mezz'ora, così una tab lasciata aperta ricomincia da sola a usare la
    // versione leggera appena il server viene aggiornato.
    _summaryUnavailableUntil = Date.now() + SUMMARY_RETRY_MS;
    try {
      const events = await fetchTickerEventsViaCache(since);
      return {
        punctual: events.filter(e => PUNCTUAL_CATEGORIES.has(e.category)),
        agg24: _aggregate(events, w24),
        aggVisit: wVisit ? _aggregate(events, wVisit) : null,
      };
    } catch (err) {
      console.warn('WarEra+ newsTicker: eventi server non disponibili:', err.message);
      return { punctual: [], agg24: EMPTY_AGG, aggVisit: null };
    }
  }
}

// WarEra+ (richiesta esplicita dell'utente: prima solo per guerra/nemico
// giurato, poi estesa a TUTTE le notizie del ticker). Per gli eventi
// PUNTUALI (guerra, nemico giurato, elezioni) l'orario è quello vero
// dell'istante/scadenza. Per le categorie senza un istante singolo
// (battaglie in corso, variazioni aggregate su finestra) si usa invece
// l'orario in cui QUESTO aggiornamento del ticker le ha rilevate/misurate —
// vedi refreshedAt in refreshNews().
//
// Fuso orario: `toLocaleTimeString` senza `timeZone` esplicito usa già
// quello del dispositivo di chi guarda, che è la cosa chiesta ed è anche
// più utile di UTC (nessuna conversione mentale). Se l'evento non è di
// oggi si antepone la data breve, altrimenti "alle 16:53" su una notizia
// di tre giorni fa direbbe l'ora giusta ma lascerebbe intendere oggi.
// La lingua segue quella scelta nell'app: `document.documentElement.lang`
// è già tenuto aggiornato dallo switch lingua della shell.
function _fmtEventTime(ts) {
  if (!ts || !Number.isFinite(ts)) return '';
  const d = new Date(ts);
  const locale = document.documentElement.lang || undefined;
  const time = d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
  const now = new Date();
  const sameDay = d.getFullYear() === now.getFullYear()
    && d.getMonth() === now.getMonth()
    && d.getDate() === now.getDate();
  if (sameDay) return time;

  // Fuori da oggi: GIORNO E ORA esatti, mai "ieri" o "3 ore fa" — richiesta
  // esplicita, ed è anche l'unica forma che regge la lettura a distanza di
  // ore (il ticker resta a schermo, una distanza relativa invecchia).
  // Mese NUMERICO e non abbreviato: "22 ago 14:31" con l'interfaccia in
  // inglese si legge come "22 ago(fa)", ed è da lì che è partita la
  // segnalazione (in italiano "ago" è agosto, in inglese è "fa"). "22/08
  // 14:31" non è ambiguo in nessuna delle nove lingue.
  const date = d.toLocaleDateString(locale, { day: '2-digit', month: '2-digit' });
  return `${date} ${time}`;
}

// Appende l'orario al messaggio già tradotto, invece di passarlo come
// segnaposto {time} dentro ogni stringa: le chiavi di traduzione delle
// guerre/sworn restano quelle di prima in tutte e 9 le lingue, e la
// parentesi è identica ovunque (un orario non ha bisogno di essere
// tradotto). Meno superficie da tenere in sync.
/* WarEra+ — DOVE punta ogni notizia (richiesta dell'utente: cliccando una
   notizia del ticker o della vista News la mappa vola sul posto e rifà il
   ping, vedi livePings.js: pingNewsTarget). I messaggi restano stringhe —
   le leggono già due viste — e accanto si annota, per testo, il bersaglio:
   una regione, una nazione o una coppia di nazioni. Tetto all'elenco: i
   testi cambiano a ogni giro e a ogni cambio lingua. */
const _targets = new Map();
const MAX_TARGETS = 3000;
function _tag(msg, target) {
  if (target) {
    _targets.set(msg, target);
    if (_targets.size > MAX_TARGETS) _targets.delete(_targets.keys().next().value);
  }
  return msg;
}
export function newsTargetFor(text) {
  return _targets.get(String(text || '').trim()) || null;
}

function _withTime(msg, ts) {
  const time = _fmtEventTime(ts);
  return time ? `${msg} (${time})` : msg;
}

// topIds null = tutte le nazioni (vedi nota su fetchAllActiveBattles).
// Ordine cronologico inverso: con molti più paesi in gioco la notizia più
// fresca deve stare in cima, altrimenti l'elenco è un mucchio senza capo.
function formatWarMessages(events, topIds) {
  const nameOf = id => state.nationMap.get(id)?.name || id;
  return events
    .filter(e => e.category === 'war' && (!topIds || topIds.has(e.countryId)))
    .slice() // gli eventi arrivano condivisi: mai ordinare l'array del chiamante in place
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .map(e => _tag(_withTime(t('ticker_new_war', { a: nameOf(e.countryId), b: nameOf(e.enemyId) }), e.timestamp),
      { kind: 'link', tone: 'war', a: e.countryId, b: e.enemyId }));
}

function formatSwornMessages(events, topIds) {
  const nameOf = id => state.nationMap.get(id)?.name || id;
  return events
    .filter(e => (e.category === 'sworn_new' || e.category === 'sworn_removed') && (!topIds || topIds.has(e.countryId)))
    .slice()
    .sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0))
    .map(e => _tag(_withTime(e.category === 'sworn_new'
      ? t('ticker_sworn_new', { a: nameOf(e.countryId), b: nameOf(e.enemyId) })
      : t('ticker_sworn_removed', { a: nameOf(e.countryId), b: nameOf(e.enemyId) }), e.timestamp),
      { kind: 'link', tone: 'sworn', a: e.countryId, b: e.enemyId }));
}

// ── EVENTI UFFICIALI WarEra (event.getEventsPaginated, via pollGameEvents
//    lato server) — IN AGGIUNTA al diffing sopra (guerre/sworn), non lo
//    sostituisce (richiesta esplicita dell'utente). Copre tipi che il
//    diffing non può vedere: pace, alleanza formata/sciolta, regione
//    liberata, nuovo presidente, rivoluzione, bancarotta.
//
// SCHEMA REALE (vedi anche server/warera-cache-server.js nota 6, esempio
// fornito dall'utente da un giro live): ogni evento grezzo (`e.raw`) è
// `{ _id, countries: [id, id], data: { type, ...campi specifici }, ... }`.
// Confermati dal vivo: peaceMade, allianceFormed, allianceBroken (coppia
// in `countries`), regionLiberated (`data.fromCountry`/`data.toCountry`
// espliciti, più significativi della posizione in `countries`).
// newPresident/revolutionStarted/revolutionEnded/bankruptcy/
// defensivePactFormed/defensivePactBroken NON sono comparsi nel campione:
// si assume la stessa forma (`countries[0]` per i tipi a una sola nazione)
// — se si rivelasse sbagliata, GAME_EVENT_HANDLERS scarta l'evento invece
// di mostrare una nazione sbagliata o "undefined" (mai un crash). ──
const GAME_EVENT_HANDLERS = {
  // kind 'single': una nazione sola, presa da countries[0].
  newPresident: { kind: 'single', key: 'ticker_game_new_president' },
  revolutionStarted: { kind: 'single', key: 'ticker_game_revolution_started' },
  revolutionEnded: { kind: 'single', key: 'ticker_game_revolution_ended' },
  bankruptcy: { kind: 'single', key: 'ticker_game_bankruptcy' },
  // kind 'pair': due nazioni, prese da countries[0]/[1] (ordine non
  // significativo per questi tipi — pace/alleanza sono simmetriche).
  peace_agreement: { kind: 'pair', key: 'ticker_game_peace' },
  peaceMade: { kind: 'pair', key: 'ticker_game_peace' },
  allianceFormed: { kind: 'pair', key: 'ticker_game_alliance_formed' },
  allianceBroken: { kind: 'pair', key: 'ticker_game_alliance_broken' },
  defensivePactFormed: { kind: 'pair', key: 'ticker_game_defpact_formed' },
  defensivePactBroken: { kind: 'pair', key: 'ticker_game_defpact_broken' },
  // kind 'fromTo': campi ESPLICITI data.fromCountry/data.toCountry
  // (verificato dal vivo) — l'ordine è significativo (chi liberava da chi).
  regionLiberated: { kind: 'fromTo', key: 'ticker_game_region_liberated' },
};

function formatGameEventMessages(events, topIds) {
  const messages = [];
  events.forEach(e => {
    if (e.category !== 'game_event') return;
    const handler = GAME_EVENT_HANDLERS[e.eventType];
    if (!handler) return;
    const item = e.raw || {};
    const data = item.data || {};
    const countries = Array.isArray(item.countries) ? item.countries : [];

    if (handler.kind === 'single') {
      const countryId = countries[0] || data.countryId || data.country || null;
      const nation = countryId ? state.nationMap.get(countryId) : null;
      if (!nation) return; // campo non riconosciuto o nazione ignota: salta invece di mostrare "undefined"
      if (topIds && !topIds.has(countryId)) return;
      messages.push(_tag(_withTime(t(handler.key, { nation: nation.name }), e.timestamp), { kind: 'country', country: countryId }));
    } else if (handler.kind === 'pair') {
      const [aId, bId] = countries;
      if (!aId || !bId || aId === bId) return;
      const a = state.nationMap.get(aId), b = state.nationMap.get(bId);
      if (!a || !b) return;
      if (topIds && !topIds.has(aId) && !topIds.has(bId)) return;
      const tone = /peace/i.test(e.eventType) ? 'peace' : /Pact|alliance/i.test(e.eventType) ? 'pact' : 'war';
      messages.push(_tag(_withTime(t(handler.key, { a: a.name, b: b.name }), e.timestamp), { kind: 'link', tone, a: aId, b: bId }));
    } else if (handler.kind === 'fromTo') {
      const fromId = data.fromCountry, toId = data.toCountry;
      if (!fromId || !toId) return;
      const a = state.nationMap.get(fromId), b = state.nationMap.get(toId);
      if (!a || !b) return;
      if (topIds && !topIds.has(fromId) && !topIds.has(toId)) return;
      messages.push(_tag(_withTime(t(handler.key, { a: a.name, b: b.name }), e.timestamp),
        data.region ? { kind: 'region', region: data.region, country: toId } : { kind: 'link', tone: 'war', a: fromId, b: toId }));
    }
  });
  return messages;
}

// WarEra+ — variazione popolazione attiva / tesoro, in DUE finestre distinte
// (richiesta esplicita dell'utente: tenere sia "rispetto a ieri" sia
// "dall'ultima visita").
//
// Prima qui si emetteva UN messaggio per OGNI evento del server. Guardando i
// dati veri quegli eventi sono micro-variazioni di un singolo poll
// (verificato sul server di cache: `delta: 1` cittadino, `pct: 0` sul
// tesoro), quindi producevano notizie senza contenuto tipo "Italy: +1
// cittadini attivi". Ora gli eventi vengono AGGREGATI per nazione su una
// finestra, e la stessa aggregazione viene fatta due volte con due finestre
// diverse — 24 ore fisse, e "da quando l'utente ha guardato l'ultima volta".
//
// Perché "ultima visita" torna a passare da localStorage dopo che era stato
// tolto (vedi nota in testa al file): quello che era sbagliato tenere nel
// browser era lo STORICO degli eventi (si perdeva cambiando dispositivo).
// Il MOMENTO dell'ultima visita è invece per definizione un dato locale di
// quel browser — non esiste un valore "condiviso" sensato. Qui in
// localStorage finisce solo un timestamp; gli eventi restano tutti sul
// server.
const DAY_MS = 24 * 60 * 60 * 1000;
// Sotto questa soglia la variazione di tesoro è rumore di arrotondamento:
// non merita uno slot nel ticker.
const MIN_TREASURY_PCT = 0.1;
// Ricaricare la pagina non è "una nuova visita": sotto questo scarto la
// sessione è considerata la stessa e l'ancora non si sposta, altrimenti dopo
// ogni F5 "dall'ultima visita" coprirebbe due minuti e non direbbe nulla.
const VISIT_SESSION_GAP_MS = 30 * 60 * 1000;
// Tetto all'ancora: oltre, "dall'ultima visita" diventerebbe un cumulo poco
// leggibile — e comunque il server non conserva lo storico all'infinito
// (vedi TICKER_RETENTION_MS in server/warera-cache-server.js).
const VISIT_MAX_AGE_MS = 14 * DAY_MS;
const VISIT_ANCHOR_KEY = 'we_ticker_visit_anchor';
const VISIT_SEEN_KEY = 'we_ticker_last_seen';

// Ancora della visita corrente, decisa UNA volta al boot e poi stabile per
// tutta la sessione (le chiamate successive di refreshNews non la spostano,
// altrimenti la finestra si accorcerebbe ad ogni giro). `null` = prima
// visita in assoluto da questo browser: nessun messaggio "dall'ultima
// visita", non ci sarebbe niente di sensato da confrontare.
let _visitAnchor = null;

function initVisitAnchor() {
  let seen = 0, anchor = 0;
  try {
    seen = Number(localStorage.getItem(VISIT_SEEN_KEY)) || 0;
    anchor = Number(localStorage.getItem(VISIT_ANCHOR_KEY)) || 0;
  } catch (err) { return; } // storage negato (modalità privata): si resta senza la finestra "ultima visita"

  const now = Date.now();
  if (!seen) {
    _visitAnchor = null; // prima visita: solo la finestra 24h
  } else if (now - seen >= VISIT_SESSION_GAP_MS) {
    _visitAnchor = seen; // sessione nuova: si confronta con quando avevo smesso di guardare
  } else {
    _visitAnchor = anchor || seen; // ricarica dentro la stessa sessione: ancora invariata
  }
  if (_visitAnchor) _visitAnchor = Math.max(_visitAnchor, now - VISIT_MAX_AGE_MS);

  try {
    if (_visitAnchor) localStorage.setItem(VISIT_ANCHOR_KEY, String(_visitAnchor));
    localStorage.setItem(VISIT_SEEN_KEY, String(now));
  } catch (err) { /* quota/privata: l'ancora resta valida per questa sessione */ }
}

// Inizio della finestra "dall'ultima visita", o null se quella categoria di
// notizie non ha senso in questa sessione: prima visita in assoluto, oppure
// ancora troppo recente perché un confronto dica qualcosa. Unico punto di
// verità — la usano sia il fetch (per sapere quali finestre chiedere al
// server) sia il formatting.
function visitWindowTs() {
  if (!_visitAnchor || Date.now() - _visitAnchor < 60 * 60 * 1000) return null;
  return _visitAnchor;
}

// Aggiorna solo "quando ho guardato l'ultima volta" (non l'ancora): serve a
// far sì che alla PROSSIMA sessione il confronto parta da quando l'utente ha
// davvero smesso di guardare, non da quando aveva aperto la pagina.
function touchLastSeen() {
  try { localStorage.setItem(VISIT_SEEN_KEY, String(Date.now())); } catch (err) { /* ignora */ }
}

// Aggrega gli eventi di UNA finestra per nazione. Due grandezze, due modi:
//  - popolazione: variazioni assolute di teste, additive → somma.
//  - tesoro: variazioni PERCENTUALI successive, che NON si sommano (+10%
//    poi +10% fa +21%, non +20%) → si compongono moltiplicando i fattori.
// Quando gli eventi portano i valori assoluti (`value`/`prevValue`, campi
// aggiunti al server) si usa direttamente `ultimo.value - primo.prevValue`:
// esatto e immune all'errore che si accumula componendo tanti passi
// arrotondati. Il ramo delta/pct resta per le voci vecchie, ancora in
// circolazione finché lo storico non si è rinnovato.
//
// NB: questa funzione è ora il solo percorso di FALLBACK (server senza
// /ticker/summary). Il calcolo qui e quello in
// server/warera-cache-server.js:_aggregateTickerWindow devono restare
// identici — stessa forma di ritorno { population: {id: delta}, wealth:
// {id: pct} }, senza filtri di visualizzazione (top N e soglia tesoro si
// applicano dopo, in _emit).
function _aggregate(events, sinceTs) {
  const pop = new Map();     // countryId -> { delta, firstPrev, last }
  const wealth = new Map();  // countryId -> { factor, firstPrev, last }

  for (const e of events) {
    if (!(e.timestamp >= sinceTs)) continue;

    if (e.category === 'population') {
      const cur = pop.get(e.countryId) || { delta: 0, firstPrev: null, last: null };
      if (typeof e.delta === 'number') cur.delta += e.delta;
      if (typeof e.prevValue === 'number' && cur.firstPrev === null) cur.firstPrev = e.prevValue;
      if (typeof e.value === 'number') cur.last = e.value;
      pop.set(e.countryId, cur);
    } else if (e.category === 'wealth') {
      const cur = wealth.get(e.countryId) || { factor: 1, firstPrev: null, last: null };
      if (typeof e.pct === 'number') cur.factor *= (1 + e.pct / 100);
      if (typeof e.prevValue === 'number' && cur.firstPrev === null) cur.firstPrev = e.prevValue;
      if (typeof e.value === 'number') cur.last = e.value;
      wealth.set(e.countryId, cur);
    }
  }

  const population = {};
  for (const [id, v] of pop) {
    const exact = (v.firstPrev !== null && v.last !== null) ? v.last - v.firstPrev : null;
    const d = exact !== null ? exact : v.delta;
    if (d) population[id] = d;
  }

  const wealthPct = {};
  for (const [id, v] of wealth) {
    const exact = (v.firstPrev !== null && v.last !== null && v.firstPrev !== 0)
      ? (v.last - v.firstPrev) / Math.abs(v.firstPrev) * 100
      : null;
    const pct = exact !== null ? exact : (v.factor - 1) * 100;
    if (pct) wealthPct[id] = pct;
  }

  return { population, wealth: wealthPct };
}

// Da un aggregato (server o fallback locale) ai messaggi tradotti. Qui —
// non nell'aggregazione — si applicano i filtri di VISUALIZZAZIONE: le
// nazioni da mostrare (topIds null = tutte, vedi nota su
// fetchAllActiveBattles) e la soglia di rumore sul tesoro.
//
// Ordinamento per grandezza decrescente: senza il filtro top-15 qui
// finiscono anche centinaia di paesi, e l'ordine delle chiavi di un
// oggetto non vuol dire niente per chi legge — le variazioni più grosse
// devono venire prima. Popolazione e tesoro restano due liste separate
// (grandezze non confrontabili: teste contro percentuali).
// Niente orario qui (deciso esplicitamente dall'utente dopo prova): la
// variazione è calcolata su una FINESTRA (24h o "dall'ultima visita"), non
// su un istante, e mostrare l'ora di questo refresh accanto non aggiungeva
// informazione utile — il testo stesso ("rispetto a ieri" / "dall'ultima
// visita") già dice qual è il periodo di riferimento.
function _emit(agg, topIds, nameOf, popKey, wealthKey) {
  if (!agg) return [];
  const messages = [];

  Object.entries(agg.population || {})
    .filter(([countryId, delta]) => delta && (!topIds || topIds.has(countryId)))
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .forEach(([countryId, delta]) => {
      messages.push(_tag(t(popKey, {
        nation: nameOf(countryId),
        sign: delta > 0 ? '+' : '−',
        delta: fmtNumber(Math.abs(Math.round(delta))),
      }), { kind: 'country', country: countryId, tone: delta > 0 ? 'up' : 'down' }));
    });

  Object.entries(agg.wealth || {})
    .filter(([countryId, pct]) => Math.abs(pct) >= MIN_TREASURY_PCT && (!topIds || topIds.has(countryId)))
    .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))
    .forEach(([countryId, pct]) => {
      messages.push(_tag(t(wealthKey, {
        nation: nameOf(countryId),
        sign: pct > 0 ? '+' : '−',
        pct: Math.abs(pct).toFixed(1),
      }), { kind: 'country', country: countryId, tone: pct > 0 ? 'up' : 'down' }));
    });

  return messages;
}

// Finestra fissa 24h — "rispetto a ieri".
function formatStatsMessages(stats, topIds) {
  const nameOf = id => state.nationMap.get(id)?.name || id;
  return _emit(stats.agg24, topIds, nameOf, 'ticker_population_24h', 'ticker_treasury_24h');
}

// Finestra "dall'ultima visita" — categoria separata da quella 24h, così
// capCategory le limita indipendentemente e una non mangia gli slot
// dell'altra nel mix finale. Vuota quando l'ancora manca (prima visita) o è
// troppo recente perché il confronto dica qualcosa (vedi visitWindowTs).
function formatSinceVisitMessages(stats, topIds) {
  const nameOf = id => state.nationMap.get(id)?.name || id;
  return _emit(stats.aggVisit, topIds, nameOf, 'ticker_population_change', 'ticker_treasury_change');
}

/* ── RENDER (RAF, scroll continuo) — stesso principio del ticker di
   Political (ticker.js), riscritto qui per il nostro DOM/track. ── */
let _tickerMessages = [];
let _tickerPos = 0;
// WarEra+ fix: prima l'incremento era fisso PER CHIAMATA RAF
// (_tickerPos += 0.5 ad ogni frame), non per tempo reale trascorso.
// Quando il thread principale è occupato (es. eventi mousemove sulla
// mappa MapLibre, hover sui tooltip nazione/battaglia), il browser
// chiama requestAnimationFrame meno spesso — il ticker avanzava quindi
// di meno nello stesso tempo reale, apparendo "rallentato" muovendo il
// mouse. Ora la velocità è espressa in pixel/secondo e il movimento è
// calcolato dal tempo REALMENTE trascorso tra una chiamata e l'altra
// (delta-time), indipendentemente da quanti frame vengono saltati.
const _tickerSpeedPxPerSec = 30;
let _tickerLastFrameTime = 0;
let _tickerRunning = false;
let _tickerUnitWidth = 0;

function _tickerLoop(now) {
  if (!_tickerRunning) return;
  const track = document.getElementById('wp-news-ticker-track');
  if (!track) { requestAnimationFrame(_tickerLoop); return; }

  if (!_tickerLastFrameTime) _tickerLastFrameTime = now;
  const deltaSeconds = Math.min((now - _tickerLastFrameTime) / 1000, 0.25); // clamp per evitare salti enormi dopo una pausa lunga (es. tab in background)
  _tickerLastFrameTime = now;

  // WarEra+ perf: niente scritture di stile (reflow) mentre la tab non è
  // visibile — deltaSeconds resta comunque aggiornato sopra così alla
  // ripresa non c'è un salto, semplicemente non si anima "a vuoto".
  if (!document.hidden && !track.matches(':hover')) {
    _tickerPos += _tickerSpeedPxPerSec * deltaSeconds;
    if (_tickerUnitWidth > 0 && _tickerPos >= _tickerUnitWidth) _tickerPos -= _tickerUnitWidth;
    track.style.transform = `translateX(${-_tickerPos}px)`;
  }
  requestAnimationFrame(_tickerLoop);
}

function _rebuildTrack() {
  const track = document.getElementById('wp-news-ticker-track');
  if (!track) return;
  const msgs = _tickerMessages.length ? _tickerMessages : [t('ticker_no_news')];
  // Tripla ripetizione per avere sempre contenuto avanti durante il loop.
  // WarEra+: l'indice del messaggio sullo span, per il clic → mappa.
  const html = [...msgs, ...msgs, ...msgs]
    .map((msg, i) => `<span class="wp-ticker-message${_targets.has(msg) ? ' wp-ticker-link' : ''}" data-i="${i % msgs.length}">🔹 ${msg}</span><span class="wp-ticker-sep">✦</span>`)
    .join('');
  track.innerHTML = html;
  requestAnimationFrame(() => { _tickerUnitWidth = track.scrollWidth / 3; });
}

// WarEra+: dati grezzi dell'ultimo aggiornamento riuscito, tenuti in
// cache per poter ri-generare i messaggi TRADOTTI (_rebuildMessages)
// senza rifare le chiamate di rete quando cambia solo la lingua.
let _lastRawData = null;

async function refreshNews() {
  try {
    if (!state.nazioniGlobal?.length) return;
    const topNations = getTopPopulousNations();
    if (!topNations.length) return;
    const topIds = new Set(topNations.map(n => n._id));

    const [battles, electionsRaw, stats] = await Promise.all([
      fetchAllActiveBattles(), // tutte; il ticker filtra in formattazione, la vista News no
      fetchElectionsRaw(state.nazioniGlobal), // TUTTE le nazioni
      fetchRecentStats(), // guerre/sworn/popolazione/tesoro, dal server di cache
    ]);

    // "Ho guardato fin qui": sposta solo il segnalino dell'ultima occhiata,
    // NON l'ancora di questa sessione (vedi initVisitAnchor) — serve perché
    // alla prossima apertura il confronto parta da quando l'utente ha
    // davvero smesso di guardare.
    touchLastSeen();

    _lastRawData = { topIds, battles, electionsRaw, stats, refreshedAt: Date.now() };
    _rebuildMessages();
    // WarEra+: gli stessi dati diventano ping sulla mappa (livePings.js):
    // battaglie nuove, guerre, nemici giurati, paci e patti. Nessuna fetch
    // in più; se il modulo manca il ticker è identico.
    import('./livePings.js').then(m => m.feedNews(_lastRawData)).catch(() => {});
    // WarEra+: gli aggregati a 24 ore (popolazione, tesoro) per le animazioni
    // delle viste Popolazione e Finanziamenti (diplomacy/mapPulses.js).
    window.dispatchEvent(new CustomEvent('wareraplus:ticker-data', { detail: { agg24: stats?.agg24 || null } }));
  } catch (err) {
    console.warn('WarEra+ newsTicker: errore aggiornamento', err);
  }
}

// Ricostruisce i messaggi (tradotti) dai dati grezzi già scaricati,
// SENZA alcuna chiamata di rete — usata sia dal refresh periodico (dopo
// il fetch) sia da un cambio lingua (dati invariati, cambia solo il
// testo). Rifare tutto refreshNews() ad ogni cambio lingua avrebbe
// richiesto nuove chiamate per TUTTE le nazioni (elezioni), rischiando
// di ricreare il problema dei 429 già risolto altrove.
function _rebuildMessages() {
  if (!_lastRawData) return;
  const { topIds, battles, electionsRaw, stats, refreshedAt } = _lastRawData;

  const battleMsgsRaw = formatBattleMessages(battles, topIds, refreshedAt);
  const electionMsgsRaw = formatElectionMessages(electionsRaw);
  const warMsgsRaw = formatWarMessages(stats.punctual, topIds);
  const swornMsgsRaw = formatSwornMessages(stats.punctual, topIds);
  const gameEventMsgsRaw = formatGameEventMessages(stats.punctual, topIds);
  const statsMsgsRaw = formatStatsMessages(stats, topIds);
  const sinceVisitMsgsRaw = formatSinceVisitMessages(stats, topIds);

  // Cap per categoria PRIMA di unire e mescolare: garantisce
  // diversificazione anche quando una categoria (tipicamente le
  // guerre) avrebbe molti più elementi delle altre.
  const mixed = [
    ...capCategory(battleMsgsRaw),
    ...capCategory(electionMsgsRaw),
    ...capCategory(warMsgsRaw),
    ...capCategory(swornMsgsRaw),
    ...capCategory(gameEventMsgsRaw),
    ...capCategory(statsMsgsRaw),
    ...capCategory(sinceVisitMsgsRaw),
  ];
  const all = shuffle(mixed).slice(0, 30);
  _tickerMessages = all.length ? all : [t('ticker_no_news')];
  _rebuildTrack();
}

/* ══════════════════════════════════════════════════════════════
   Vista "News" (Approfondimenti) — richiesta esplicita dell'utente:
   "un notiziario con tutte le info del ticker".
   ------------------------------------------------------------------
   Il ticker mostra a rotazione un SOTTOINSIEME delle notizie (max 5 per
   categoria, mescolate, tagliate a 30 — vedi _rebuildMessages): serve a
   dare un assaggio, non l'elenco completo. La vista News mostra invece
   TUTTO, raggruppato per categoria e senza mescolare.

   Perché sta qui e non in newsView.js: le funzioni format* e i dati
   grezzi già scaricati (_lastRawData) vivono in questo modulo. Esporre
   i gruppi già formattati evita sia di duplicare la logica dei testi
   sia — soprattutto — di rifare le stesse chiamate di rete (le elezioni
   sono una chiamata per OGNI nazione: rifarle all'apertura della vista
   riaprirebbe il problema dei 429 che il batching ha risolto).
   ══════════════════════════════════════════════════════════════ */

// Chiavi stabili (non testi): la vista le traduce con il proprio
// dizionario, così aggiungere una lingua non tocca questo file.
//
// `topIds` NON viene passato a nessuna delle format*: la vista News copre
// TUTTI i paesi (richiesta esplicita dell'utente, "non solo i top 15"),
// mentre il ticker sulla mappa resta un campione ristretto — è una barra
// che scorre, non un archivio. Nessuna chiamata di rete in più: i dati
// del server contengono già tutte le nazioni, il top-15 era solo un
// filtro di visualizzazione.
export function getNewsGroups() {
  if (!_lastRawData) return null;
  const { battles, electionsRaw, stats, refreshedAt } = _lastRawData;
  return [
    { key: 'battles', icon: '⚔️', messages: formatBattleMessages(battles, null, refreshedAt) },
    { key: 'elections', icon: '🗳️', messages: formatElectionMessages(electionsRaw) },
    { key: 'wars', icon: '💥', messages: formatWarMessages(stats.punctual, null) },
    { key: 'sworn', icon: '🎯', messages: formatSwornMessages(stats.punctual, null) },
    { key: 'gameEvents', icon: '📰', messages: formatGameEventMessages(stats.punctual, null) },
    { key: 'stats24', icon: '📊', messages: formatStatsMessages(stats, null) },
    { key: 'sinceVisit', icon: '👁️', messages: formatSinceVisitMessages(stats, null) },
  ];
}

// La vista News può essere aperta prima che il primo refresh del ticker
// sia arrivato (o dopo un fallimento): in quel caso rifà il giro una
// volta sola invece di mostrare una pagina vuota. Se i dati ci sono già,
// non tocca la rete.
export async function ensureNewsData({ force = false } = {}) {
  if (!force && _lastRawData) return getNewsGroups();
  await refreshNews();
  return getNewsGroups();
}

export function startNewsTicker() {
  const track = document.getElementById('wp-news-ticker-track');
  if (!track) return;
  // WarEra+: clic su una notizia → la mappa vola sul posto e rifà il ping.
  track.addEventListener('click', (e) => {
    const span = e.target.closest('.wp-ticker-message');
    const msg = span ? _tickerMessages[Number(span.dataset.i)] : null;
    const target = msg ? _targets.get(msg) : null;
    if (!target) return;
    import('./livePings.js').then(m => m.pingNewsTarget(target, msg)).catch(() => {});
  });
  _tickerPos = 0;
  _tickerRunning = true;
  initVisitAnchor(); // PRIMA di refreshNews: decide da quando scaricare gli eventi
  requestAnimationFrame(_tickerLoop);
  refreshNews();
  // WarEra+ perf: a scheda nascosta il giro si salta (nessuno legge il
  // ticker, e ogni giro sono richieste a server di cache e WarEra); al
  // ritorno in primo piano si recupera subito se il dato e' ormai vecchio.
  let lastRefresh = Date.now();
  const tick = () => { if (document.hidden) return; lastRefresh = Date.now(); refreshNews(); };
  setInterval(tick, REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && Date.now() - lastRefresh >= REFRESH_MS) tick();
  });

  // Senza questo, cambiando lingua i messaggi già mostrati restavano
  // nella lingua precedente fino al prossimo ciclo di aggiornamento (5
  // minuti). _rebuildMessages riformatta dai dati già scaricati, senza
  // rifare le chiamate di rete (che rifare per ogni cambio lingua
  // avrebbe rischiato di ricreare il problema dei 429 già risolto).
  window.addEventListener('wareraplus:langchange', () => { _rebuildMessages(); });
}
