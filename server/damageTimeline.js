// damageTimeline.js
//
// ══════════════════════════════════════════════════════════════
// WarEra+ — Danno ora per ora e giocatori "pillati"
// ------------------------------------------------------------------
// Modulo a sé (stesso pattern di battleArchive.js e proxyIndex.js: riceve
// gli attrezzi del server per iniezione invece di duplicarli) che risponde
// a due domande che il gioco non risponde da nessuna parte:
//
//   1. «A che ora del giorno questa nazione picchia davvero?»
//   2. «Quanti dei suoi giocatori erano sotto pillola in quell'ora?»
//
// Le due cose stanno nello STESSO file e nella stessa griglia oraria
// apposta: la domanda vera non è nessuna delle due da sola, è se il picco
// di danno coincide col picco di pillole — cioè se la nazione si coordina
// o se ognuno spara per conto suo. Due file separati avrebbero significato
// due griglie da riallineare al momento di disegnarle.
//
// ── 1. DANNO ORARIO: perché serve accumularlo ─────────────────────
// WarEra pubblica solo il CUMULATO settimanale
// (`rankings.weeklyCountryDamages`, già dentro country.getAllCountries).
// Il danno di un'ora non esiste come dato e non è ricostruibile a
// ritroso: è la differenza fra due letture, e se nessuno ha letto un'ora
// fa quel numero è perso per sempre. Quindi questa serie ACCUMULA dal
// primo avvio e non si recupera indietro — stesso vincolo dei bonifici
// fra tesori (moneyTransfers.js) e della ricchezza unità
// (plusApi/wealth.js), e come là si dichiara con `coverageFrom` invece di
// far sembrare un buco di copertura uno zero.
//
// ⚠️ La tentazione da non seguire è l'archivio battaglie: `ad`/`dd` di
// battleArchive.js sono il danno TOTALE di uno schieramento a battaglia
// CONCLUSA. Spalmarlo sulle ore della battaglia produrrebbe una curva
// perfettamente credibile e inventata — il picco che si vedrebbe sarebbe
// quello delle battaglie aperte, non quello dei colpi. Meglio dire "da
// qui in qua" che disegnare una linea finta.
//
// Il campione si prende una volta all'ora dalla cache `countries` (che
// pollCountries riscrive ogni 10 minuti): questo modulo non fa NESSUNA
// chiamata a WarEra per il danno.
//
// ── 2. PILLATI: perché invece questi si ricostruiscono ────────────
// La "pillola" è l'item `cocain`: +60% attacco per 8 ore, poi -60% per
// altre 15,5 (gameConfig.items.cocain.flatStats, letto dal vivo qui
// sotto — se il gioco ribilancia, ribilancia anche questo).
//
// `user.getUserLite` porta `buffs`, che è il regalo:
//     buff attivo   → { buffCodes: ['cocain'],   buffEndAt }
//     dopo-sbornia  → { debuffCodes: ['cocain'], debuffEndAt }
// Sono due timestamp FUTURI e fissi, quindi l'ora in cui la pillola è
// stata presa si calcola all'indietro ed è esatta:
//     in buff   → presa = buffEndAt − 8h
//     in debuff → presa = debuffEndAt − 8h − 15,5h  (= debuffEndAt − 23,5h)
// Cioè: un giocatore osservato in un qualunque momento dei 23,5 ore
// successive alla pillola ci dice a che ora precisa l'ha presa. Il
// cache-server rirosolve ogni cittadino con getUserLite almeno ogni ora
// (REFRESH_WINDOW_MS nel file principale), quindi non ne sfugge nessuno,
// e — al contrario del danno — la curva delle prime 24 ore c'è già al
// primo giro, senza aspettare che l'archivio si riempia.
//
// Costo in chiamate: ZERO. `buffs` arriva dentro risposte che il server
// scarica già per lo stile di gioco e le statistiche cittadino; prima
// veniva buttato via. È lo stesso ragionamento che ha portato
// `citizenStats` dentro quella stessa risposta.
//
// ── DEDUP ──────────────────────────────────────────────────────────
// Lo stesso giocatore viene osservato più volte durante le sue 23,5 ore,
// e ogni volta racconta la STESSA pillola: `presa` esce identica al
// millisecondo da entrambe le fasi, quindi la chiave `userId|presa`
// riconosce l'evento già contato. Il set di dedup si pota a 26 ore (oltre
// non può più arrivare un'osservazione di quella pillola).
//
// ── FORMA SU DISCO ─────────────────────────────────────────────────
// Un file solo, `damage-timeline.json`, con gli id nazione in un indice
// e le ore come array di NUMERI posizionali: 180 nazioni × 360 ore ×
// due serie, scritte per esteso con la chiave-oggetto, sarebbero
// megabyte di id ripetuti. Così sta sotto il mezzo mega e si riscrive
// una volta all'ora.
// ══════════════════════════════════════════════════════════════

// Attrezzi iniettati dal server principale (vedi initDamageTimeline).
let trpcBatch = null;
let readCache = null;
let writeCache = null;

const TIMELINE_FILE = 'damage-timeline';

const HOUR_MS = 3600 * 1000;
// 32 giorni (prima 16): dal 2026-10-22 il grafico orario di Statistiche
// nazioni ha anche la finestra "30g". Costo: il doppio dei secchi, ~2×
// il file (qualche MB) — niente a che vedere con dayHistory, che è il
// vincolo vero della RAM.
const RETENTION_MS = 32 * 24 * HOUR_MS;
const DEDUP_MS = 26 * HOUR_MS;        // oltre, di una pillola non arriva più notizia

// ── PILLATI A UN ISTANTE (2026-10-15) ──
// Richiesta dell'utente: «quanti sono pillati ORA precisamente, quanti lo
// erano 24/48/72 ore fa, e la differenza». La curva non lo dice: ogni suo
// punto è il MASSIMO dell'ora (chiunque sia stato pillato in un momento
// qualsiasi di quell'ora), quindi conta anche chi ha finito alle 14:05 e
// chi ha cominciato alle 14:55. Per un istante serve l'ora vera di ogni
// presa, che `seen` ha ma solo per 26 ore e con l'id utente (che qui non
// serve). Il REGISTRO DELLE PRESE è la stessa informazione ridotta
// all'osso, [secondi della presa, indice nazione in st.ids] — gli indici
// si aggiungono e non si tolgono mai, quindi restano validi.
// Poi, lo stesso giorno: «allunga il tempo in cui teniamo conto delle
// pillole, almeno a 2 settimane, e una curva più precisa, ogni 15 minuti;
// il danno resta ogni ora». Da qui:
//   · TAKES_KEEP_MS = 14 giorni di finestra + le 8 ore del buff + margine;
//   · ~3.100 prese al giorno nel mondo → ~45.000 coppie, ~800 KB: troppo
//     per il file di stato, che readTimeline rilegge da disco a OGNI
//     richiesta. Sta in un file suo (TAKES_FILE), caricato UNA volta e
//     tenuto in memoria (`_takes`): lo scrive solo recordPills, nello
//     stesso processo che lo legge, quindi la copia in memoria è sempre
//     quella vera;
//   · `from`: da quando il registro è completo. Al primo avvio lo si
//     semina da `seen` (le prese delle ultime 26 ore): "adesso" è esatto
//     subito, un istante X lo è quando X − 8h ≥ from, cioè 2 settimane
//     dopo il deploy per tutta la finestra. Prima readTimeline risponde
//     null per quegli istanti e il client usa la curva oraria, dicendolo.
//     Il passato non si recupera: di una pillola finita da più di 23,5 ore
//     il gioco non dice più niente.
const TAKES_FILE = 'pill-takes';
const TAKES_KEEP_MS = (14 * 24 + 12) * HOUR_MS;
const PILL_STEP_MS = 15 * 60 * 1000;   // passo della curva fine dei pillati
let _takes = null;                      // { from, list: [[sec, idx]] }

/** Il registro delle prese dal disco, una volta per processo. null se
 *  non esiste ancora (lo crea il primo recordPills). */
function _takesLoaded() {
  if (_takes) return _takes;
  const f = readCache(TAKES_FILE, null);
  if (f && Array.isArray(f.list) && f.from) _takes = f;
  return _takes;
}

// ── RISOLUZIONE: mezz'ora, ma l'archivio ricorda quella di prima ──
//
// Si è partiti campionando ogni ora. Passare a mezz'ora non è cambiare una
// costante: i secchi già su disco valgono SESSANTA minuti, e riletti come
// secchi da trenta racconterebbero un danno doppio del vero — con in più un
// buco a ogni :30 dove non c'è mai stato un campione.
//
// Cancellare l'archivio per ripartire puliti sarebbe la scorciatoia, e
// costerebbe l'unico danno orario esistente (a ritroso non si ricostruisce,
// vedi la testata). Quindi l'archivio porta con sé le sue EPOCHE: da quando
// a quando ha campionato con che passo. Ogni punto della serie esce con la
// sua durata, e chi disegna scrive la finestra vera sotto al punto invece
// di far finta che tutti i punti misurino la stessa cosa.
//
// ── E POI DI NUOVO UN'ORA, PERCHÉ IL GIOCO NE HA UNA SOLA ─────────
// (2026-09-11) La mezz'ora era una finta risoluzione. Il gioco ricalcola
// le classifiche — `weeklyCountryDamages` compreso — UNA volta all'ora,
// verso le hh:01 (misurato: il documento Italia `updatedAt` 15:01:29, e
// countryWealth passato da 4.428 a 5.213 in quel momento). Con due
// campioni all'ora uno dei due secchi prendeva tutto il salto e l'altro
// zero: una curva a denti di sega, segnalata guardandola.
//
// E c'era un secondo errore, più sottile: i campioni a :02 leggevano la
// cache scritta da pollCountries alle :00, cioè PRIMA dell'aggiornamento
// delle hh:01. Così il danno di un'ora finiva sull'etichetta dell'ora
// DOPO. Da qui il campione è alle :12 (dopo il poll delle :10, che
// l'aggiornamento lo contiene già) e ogni epoca porta il suo RITARDO
// (`lag`): quanto le etichette di quell'epoca sono in avanti rispetto al
// danno che contengono. Le epoche vecchie, senza il campo, valgono un'ora;
// readTimeline riporta il loro danno all'ora giusta invece di buttarlo.
const SLOT_MS = HOUR_MS;
const LEGACY_SLOT_MS = HOUR_MS;
const LEGACY_LAG_MS = HOUR_MS;
// Quanto può discostarsi dal passo l'intervallo fra due campioni perché la
// differenza valga ancora come "danno di quello slot" (vedi sampleDamage).
// ±5 minuti: il cron è al minuto :02/:32 e pollCountries gira ogni 10.
const SPAN_TOLERANCE_MS = 5 * 60 * 1000;
// Quanto ci mette il server principale a rirosolvere TUTTI i cittadini una
// volta: REFRESH_WINDOW_MS in warera-cache-server.js (un'ora dal
// 2026-09-29, a ritmo fisso; prima due ore e nei fatti 3-3,5), più un giro
// di margine. È il ritardo con cui una pillola presa adesso entra nel conto,
// quindi le ultime ore della curva possono ancora crescere e la vista le
// dichiara "in assestamento" invece di farle leggere come un calo.
const PILL_SWEEP_MS = 1.5 * HOUR_MS;

// Fallback se gameConfig non risponde: i valori misurati il 2026-09-08.
// Non sono "costanti del gioco" ma l'ultimo valore noto, per questo il
// modulo li rilegge (vedi refreshPillConfig).
const DEFAULT_BUFF_H = 8;
const DEFAULT_DEBUFF_H = 15.5;
const PILL_CODE = 'cocain';
const PILL_CONFIG_TTL_MS = 6 * HOUR_MS;

// ⚠️ 2026-09-29 — LA STESSA PILLOLA CONTATA DUE VOLTE. L'ora della presa si
// ricava in due modi: da `buffEndAt` − 8h mentre il buff è attivo, da
// `debuffEndAt` − 23,5h durante il malus. Le due strade danno lo stesso
// istante ma NON allo stesso millisecondo, e la chiave di dedup era
// `utente|istante esatto`: ogni pillola vista in buff e poi in malus —
// cioè quasi tutte, il giro dei cittadini passa ogni 2 ore — entrava due
// volte. Misurato sul VPS: 4.833 voci, 1.517 giocatori con due voci a meno
// di un minuto l'una dall'altra; un altro tool dava 102 pillati di picco
// dove noi ne mostravamo circa il doppio. Da qui in poi due prese dello
// stesso giocatore a meno di SAME_PILL_MS sono la stessa pillola (una
// nuova non si può prendere prima che finisca il malus, 23,5 ore).
const SAME_PILL_MS = HOUR_MS;
// Versione della riparazione dello storico (vedi _repairPillDuplicates).
const PILL_FIX_VERSION = 1;

let _pillCfg = { buffH: DEFAULT_BUFF_H, debuffH: DEFAULT_DEBUFF_H, fetchedAt: 0, live: false };

function initDamageTimeline(tools) {
  trpcBatch = tools.trpcBatch;
  readCache = tools.readCache;
  writeCache = tools.writeCache;
}

// ---------------------------------------------------------------------------
// Helper
// ---------------------------------------------------------------------------

/** Inizio dello slot UTC che contiene `ms`, al passo indicato. UTC e non
 *  Europe/Rome: il giorno di gioco cambia a 00:00 UTC (gameConfig.getDates:
 *  nextDayAt), quindi i giorni della curva a 14 giorni cadono dove il gioco
 *  li fa cadere. Il client lo dichiara in interfaccia, come già fa
 *  l'archivio battaglie.
 *
 *  Nota: mezz'ora divide l'ora, quindi ogni confine d'ora è anche un
 *  confine di slot — le epoche si incastrano senza secchi a cavallo. */
const _floor = (ms, slot) => Math.floor(ms / slot) * slot;

const _num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Le epoche di campionamento, dalla più vecchia. Un archivio nato prima che
 *  esistesse questo campo ha solo secchi da un'ora: glielo si dichiara una
 *  volta sola, alla prima lettura dopo l'aggiornamento (vedi _migrate). */
function _epochs(st) {
  return Array.isArray(st.epochs) && st.epochs.length
    ? st.epochs
    : [{ from: 0, ms: LEGACY_SLOT_MS }];
}

/** Con che passo è stato (o sarà) campionato l'istante `ts`. */
function _slotAt(st, ts) {
  const eps = _epochs(st);
  let ms = eps[0].ms;
  for (const e of eps) { if (ts >= e.from) ms = e.ms; else break; }
  return ms;
}

/** Di quanto le etichette del secchio `ts` sono in avanti rispetto al
 *  danno che contengono (vedi "E POI DI NUOVO UN'ORA" in testa). */
function _lagAt(st, ts) {
  const eps = _epochs(st);
  let lag = eps[0].lag ?? LEGACY_LAG_MS;
  for (const e of eps) { if (ts >= e.from) lag = e.lag ?? LEGACY_LAG_MS; else break; }
  return lag;
}

/**
 * Chiude l'epoca precedente e ne apre una al passo corrente, se serve.
 * Il taglio cade sul prossimo confine d'ora: prima di lì i secchi restano
 * quelli da un'ora già scritti, dopo cominciano quelli nuovi, e nessuna
 * chiave viene mai riusata con due significati diversi.
 */
function _migrate(st, now) {
  const eps = _epochs(st);
  const last = eps[eps.length - 1];
  if (last.ms === SLOT_MS && (last.lag ?? LEGACY_LAG_MS) === 0) { st.epochs = eps; return; }
  // Il taglio sull'ora IN CORSO se nessun secchio l'ha ancora aperta: così
  // il primo campione nuovo chiude già la sua ora invece di perderne una.
  const ora = _floor(now, HOUR_MS);
  const cut = st.hours[String(ora)] ? ora + HOUR_MS : ora;
  st.epochs = [...eps, { from: cut, ms: SLOT_MS, lag: 0 }];
  console.log(`[damage-timeline] passo ${SLOT_MS / 60000} min senza ritardo dalle ${new Date(cut).toISOString()}; i secchi precedenti restano da ${last.ms / 60000} min, un'ora in avanti`);
}

function _emptyState() {
  return { startedAt: null, pillsFrom: null, ids: [], last: null, hours: {}, seen: {}, epochs: [{ from: 0, ms: SLOT_MS, lag: 0 }] };
}

function _readState() {
  const st = readCache(TIMELINE_FILE, null);
  if (!st || !Array.isArray(st.ids) || !st.hours) return _emptyState();
  return st;
}

function _writeState(st) {
  writeCache(TIMELINE_FILE, st, { compact: true });
}

/** Indice posizionale di una nazione, creandolo se è la prima volta che la
 *  si vede (nazioni nuove nascono, vedi la potatura in fondo al file). */
function _idx(st, countryId) {
  let i = st.ids.indexOf(countryId);
  if (i === -1) { st.ids.push(countryId); i = st.ids.length - 1; }
  return i;
}

/** Il secchio di un'ora, creandolo vuoto se non c'è.
 *  `d` = danno per nazione, `p` = pillati per nazione, `r` = in quest'ora
 *  il contatore settimanale è ripartito (vedi sampleDamage). */
function _bucket(st, hourTs) {
  const k = String(hourTs);
  if (!st.hours[k]) st.hours[k] = { d: [], p: [], r: 0 };
  return st.hours[k];
}

function _bump(arr, i, by) {
  while (arr.length <= i) arr.push(0);
  arr[i] += by;
}

function _set(arr, i, v) {
  while (arr.length <= i) arr.push(0);
  arr[i] = v;
}

// ---------------------------------------------------------------------------
// 1. DANNO ORARIO — campione dalla cache countries, nessuna fetch
// ---------------------------------------------------------------------------

/** Le nazioni come le ha lasciate pollCountries (stesso srotolamento che
 *  fa pollAlliances: la cache può contenere la risposta tRPC intera o già
 *  l'array, a seconda di quale poll l'ha scritta). */
function _cachedCountries() {
  const c = readCache('countries', null);
  const data = c?.data?.result?.data || c?.data || [];
  return Array.isArray(data) ? data : [];
}

/**
 * Chiude l'ora appena trascorsa: differenza fra il cumulato settimanale di
 * adesso e quello del campione precedente.
 *
 * ⚠️ Reset settimanale (lunedì 00:00 UTC): il cumulato riparte da zero e
 * la differenza sarebbe negativa. In quell'ora però il valore NUOVO è già
 * di per sé il danno fatto dal reset in poi, quindi si usa quello e si
 * marca l'ora come `r: 1` — il pezzo di ora PRIMA del reset è perso, e la
 * vista lo dichiara invece di far sembrare quell'ora un crollo.
 */
function sampleDamage() {
  const countries = _cachedCountries();
  if (!countries.length) {
    console.warn('[damage-timeline] cache countries vuota, campione saltato');
    return;
  }

  const now = Date.now();
  const st = _readState();
  if (!st.startedAt) st.startedAt = now;
  _migrate(st, now);

  const w = [];                       // cumulato settimanale per indice
  for (const n of countries) {
    const v = _num(n?.rankings?.weeklyCountryDamages?.value);
    if (v == null) continue;
    _set(w, _idx(st, n._id), v);
  }

  const prev = st.last;
  const span = prev ? now - prev.ts : 0;

  // ⚠️ Un campione TROPPO VICINO al precedente non lo sostituisce. Succede
  // a ogni riavvio (il server campiona appena partito): prima prendeva il
  // posto del campione buono, e al giro dopo l'intervallo non tornava più
  // col passo — un'ora di danno persa per ogni deploy (visto l'11/09: il
  // riavvio delle 14:53 ha bucato le ore 13 e 14). Tenendo il precedente,
  // il cron successivo chiude la sua ora come se il riavvio non ci fosse
  // stato.
  const passoPrev = prev ? _slotAt(st, prev.ts) : SLOT_MS;
  if (prev && Array.isArray(prev.w) && span < passoPrev - SPAN_TOLERANCE_MS) {
    console.log(`[damage-timeline] campione a ${Math.round(span / 60000)} min dal precedente: ignorato, resta quello di prima`);
    return;
  }

  // Lo slot da chiudere è quello del campione PRECEDENTE: i campioni cadono
  // a inizio slot (cron a :02 e :32, subito dopo pollCountries), quindi
  // l'intervallo [12:02, 12:32] è lo slot 12:00 e va etichettato così.
  //
  // Il passo è quello in vigore ALLORA, non quello di adesso: così i due
  // campioni a cavallo del cambio di risoluzione chiudono ancora il secchio
  // da un'ora che avevano aperto, invece di scriverne mezzo.
  //
  // ⚠️ Solo se l'intervallo è davvero lungo un passo. Dopo un riavvio pm2 i
  // due campioni distano quello che distano, e spalmare 18 minuti di danno
  // sull'etichetta di uno slot intero (o un buco di cinque ore su uno solo)
  // darebbe un numero sbagliato e credibile. Quegli slot restano ASSENTI
  // dalla serie — chi disegna ci mette un buco, che è la verità: lì il
  // server non stava guardando.
  const slot = prev ? _slotAt(st, prev.ts) : SLOT_MS;
  if (prev && Array.isArray(prev.w)
      && span >= slot - SPAN_TOLERANCE_MS && span <= slot + SPAN_TOLERANCE_MS) {
    const b = _bucket(st, _floor(prev.ts, slot));
    let resets = 0, counted = 0;

    for (let i = 0; i < w.length; i++) {
      const cur = w[i];
      const before = _num(prev.w[i]);
      if (before == null || cur == null) continue;   // nazione nuova: niente base
      counted++;
      if (cur < before) { resets++; _set(b.d, i, cur); }
      else _set(b.d, i, cur - before);
    }
    // Il reset è globale e simultaneo: se è sceso UNO solo è una correzione
    // del gioco, non l'inizio della settimana.
    if (counted && resets > counted / 2) b.r = 1;
  } else if (prev) {
    console.warn(`[damage-timeline] intervallo di ${Math.round(span / 60000)} min contro un passo di ${slot / 60000}: slot saltato (riavvio o server fermo)`);
  }

  st.last = { ts: now, w };
  _prune(st, now);
  _writeState(st);

  const slots = Object.keys(st.hours).length;
  console.log(`[damage-timeline] campione preso: ${w.length} nazioni, ${slots} slot in archivio (passo ${SLOT_MS / 60000} min)`);
}

// ---------------------------------------------------------------------------
// 2. PILLATI — ricostruzione da buffs, zero chiamate proprie
// ---------------------------------------------------------------------------

/** Durate della pillola dal gioco, una volta ogni 6 ore. Se non risponde
 *  restano le ultime note (o i default): meglio una curva con la durata di
 *  ieri che nessuna curva. */
async function refreshPillConfig() {
  if (Date.now() - _pillCfg.fetchedAt < PILL_CONFIG_TTL_MS) return _pillCfg;
  try {
    const [cfg] = await trpcBatch([['gameConfig.getGameConfig', {}]]);
    const st = cfg?.items?.[PILL_CODE]?.flatStats;
    const buffH = _num(st?.buffDurationHours);
    const debuffH = _num(st?.debuffDurationHours);
    if (buffH) {
      _pillCfg = { buffH, debuffH: debuffH || DEFAULT_DEBUFF_H, fetchedAt: Date.now(), live: true };
      console.log(`[damage-timeline] pillola: +${st?.percentAttack ?? '?'}% per ${buffH}h, poi ${_pillCfg.debuffH}h di malus`);
    }
  } catch (err) {
    console.warn('[damage-timeline] gameConfig non letto, uso le durate note:', err.message);
  }
  return _pillCfg;
}

/**
 * Quando questo giocatore ha preso la pillola, dal suo `buffs`.
 * null = nessuna pillola in corso (né buff né dopo-sbornia).
 */
function pillTakenAt(buffs, cfg = _pillCfg) {
  if (!buffs) return null;
  const buffCodes = buffs.buffCodes || [];
  const debuffCodes = buffs.debuffCodes || [];

  if (buffCodes.includes(PILL_CODE)) {
    const end = Date.parse(buffs.buffEndAt || '');
    if (Number.isFinite(end)) return end - cfg.buffH * HOUR_MS;
  }
  if (debuffCodes.includes(PILL_CODE)) {
    const end = Date.parse(buffs.debuffEndAt || '');
    if (Number.isFinite(end)) return end - (cfg.buffH + cfg.debuffH) * HOUR_MS;
  }
  return null;
}

/**
 * Registra le pillole viste in un giro di `user.getUserLite`.
 *
 * Chiamata dal loop che risolve i cittadini nel server principale: quelle
 * risposte sono già state scaricate per altro, qui si legge un campo che
 * prima finiva nel cestino.
 *
 * @param {Array<object|null>} users  risposte getUserLite (buchi ammessi)
 */
/** I secchi-ora in cui un giocatore conta come pillato: quelli in cui il
 *  buff è attivo a METÀ dell'ora. Prima bastava un minuto di buff, e una
 *  pillola da 8 ore finiva in 9 ore (la prima e l'ultima quasi vuote):
 *  un 12% di troppo sulla curva. Così sono otto, come le ore di buff. */
function _pillSlots(st, taken, spanMs) {
  const out = [];
  const end = taken + spanMs;
  let h = _floor(taken, _slotAt(st, taken));
  while (h <= end) {
    const step = _slotAt(st, h);
    const mid = h + step / 2;
    if (mid >= taken && mid < end) out.push(h);
    h += step;
  }
  return out;
}

/** Nazione di un giocatore dalle cache del server principale: servono alla
 *  riparazione, perché `seen` ricorda solo chi e quando, non dove. */
function _countryLookup() {
  const map = new Map();
  try {
    const uc = readCache('mu-user-countries', { data: {} }).data || {};
    for (const [id, e] of Object.entries(uc)) if (Array.isArray(e) && e[0]) map.set(id, e[0]);
    const snap = readCache('citizen-snapshot', { map: null }).map || {};
    for (const [id, c] of Object.entries(snap)) if (c && !map.has(id)) map.set(id, c);
  } catch { /* senza nazione quel giocatore non si può rimettere */ }
  return map;
}

/**
 * Ripara una volta sola i pillati contati due volte (vedi SAME_PILL_MS).
 *  · dove `seen` copre ancora ogni pillola che tocca l'ora (le ore da
 *    DEDUP_MS − 8h in qua), la colonna si RICOSTRUISCE da zero dalle prese
 *    tolte dei doppioni, con la regola nuova di _pillSlots;
 *  · prima di lì `seen` è già potato e non si può ricostruire: ogni pillola
 *    era entrata due volte (in buff e in malus), quindi si DIMEZZA. Tranne il
 *    primo giorno dell'archivio, quando le pillole prese prima del deploy si
 *    vedevano solo in malus, cioè una volta: quelle ore restano come sono.
 */
function _repairPillDuplicates(st, now, cfg) {
  if ((st.pillFix || 0) >= PILL_FIX_VERSION) return;
  const spanMs = cfg.buffH * HOUR_MS;

  // 1. doppioni fuori da `seen`
  const byUser = new Map();
  for (const [k, t] of Object.entries(st.seen || {})) {
    const u = k.split('|')[0];
    if (!byUser.has(u)) byUser.set(u, []);
    byUser.get(u).push([k, t]);
  }
  const kept = {};
  let tolte = 0;
  for (const list of byUser.values()) {
    list.sort((a, b) => a[1] - b[1]);
    let last = -Infinity;
    for (const [k, t] of list) {
      if (t - last < SAME_PILL_MS) { tolte++; continue; }
      kept[k] = t; last = t;
    }
  }
  st.seen = kept;

  // 2. le ore ricostruibili, da zero
  const exactFrom = _floor(now - DEDUP_MS + spanMs, HOUR_MS) + HOUR_MS;
  for (const [k, b] of Object.entries(st.hours)) {
    if (Number(k) >= exactFrom && Array.isArray(b.p)) b.p = [];
  }
  const country = _countryLookup();
  let rimesse = 0, senzaNazione = 0;
  for (const [k, taken] of Object.entries(kept)) {
    const c = country.get(k.split('|')[0]);
    if (!c) { senzaNazione++; continue; }
    const i = _idx(st, c);
    for (const h of _pillSlots(st, taken, spanMs)) {
      if (h < exactFrom) continue;
      _bump(_bucket(st, h).p, i, 1);
    }
    rimesse++;
  }

  // 3. le ore più vecchie, a metà
  const halfFrom = (st.pillsFrom || 0) + DEDUP_MS;
  let dimezzate = 0;
  for (const [k, b] of Object.entries(st.hours)) {
    const h = Number(k);
    if (h >= exactFrom || h < halfFrom || !Array.isArray(b.p)) continue;
    b.p = b.p.map(v => Math.round((v || 0) / 2));
    dimezzate++;
  }

  st.pillFix = PILL_FIX_VERSION;
  console.log(`[damage-timeline] riparati i pillati doppi: ${tolte} doppioni tolti, ${rimesse} pillole ricontate dalle ${new Date(exactFrom).toISOString()} (${senzaNazione} senza nazione), ${dimezzate} ore più vecchie dimezzate`);
}

function recordPills(users) {
  if (!Array.isArray(users) || !users.length) return;

  const now = Date.now();
  const st = _readState();
  if (!st.startedAt) st.startedAt = now;
  _migrate(st, now);
  const fixing = (st.pillFix || 0) < PILL_FIX_VERSION;
  _repairPillDuplicates(st, now, _pillCfg);
  const seeded = _ensureTakes(st, now);
  const first = !st.pillsFrom;
  // Quando questo modulo ha guardato le pillole per la prima volta. Da qui
  // readTimeline ricava due date diverse e le espone entrambe, perché
  // dicono due cose diverse:
  //   · da quanto indietro si VEDE  → first − 23,5h, la ricostruzione
  //     all'indietro arriva fin lì anche per pillole prese prima del deploy;
  //   · da quando il conto è COMPLETO → first + 2h, il tempo che il server
  //     principale impiega a rirosolvere tutti i cittadini una volta
  //     (REFRESH_WINDOW_MS). Prima di allora si è visto solo un pezzo di
  //     popolazione per volta, quindi la curva è vera ma bassa.
  if (first) st.pillsFrom = now;

  const cfg = _pillCfg;
  const spanMs = cfg.buffH * HOUR_MS;
  let added = 0;

  // Le prese già viste, per giocatore: il confronto è a SAME_PILL_MS, non
  // sull'istante esatto (vedi il ⚠️ in testa a SAME_PILL_MS).
  const takenByUser = new Map();
  for (const [k, t] of Object.entries(st.seen)) {
    const u = k.split('|')[0];
    if (!takenByUser.has(u)) takenByUser.set(u, []);
    takenByUser.get(u).push(t);
  }

  for (const u of users) {
    if (!u?.country) continue;
    const taken = pillTakenAt(u.buffs, cfg);
    if (taken == null) continue;
    // Pillola più vecchia della finestra ricostruibile: già contata, o
    // presa prima che questo archivio esistesse.
    if (now - taken > DEDUP_MS) continue;

    const key = `${u._id}|${taken}`;
    if (st.seen[key]) continue;
    const prev = takenByUser.get(u._id) || [];
    if (prev.some(t => Math.abs(t - taken) < SAME_PILL_MS)) continue;
    st.seen[key] = taken;
    prev.push(taken); takenByUser.set(u._id, prev);
    added++;

    // Un giocatore è "pillato" per tutte le ore coperte dalle 8 ore di
    // buff, prima inclusa e ultima inclusa: chi la prende alle 14:50 conta
    // per le 14, e conta ancora per le 22 (fino alle 22:50).
    // Gli slot coperti dal buff, al passo in vigore in ciascuno: una
    // pillola presa poco prima del cambio di risoluzione riempie secchi da
    // un'ora fino al taglio e da mezz'ora dopo, senza mai scriverne uno che
    // sta già lì con un altro significato.
    const i = _idx(st, u.country);
    for (const h of _pillSlots(st, taken, spanMs)) _bump(_bucket(st, h).p, i, 1);
    _takes.list.push([Math.round(taken / 1000), i]);
  }

  // `first` anche senza pillole nuove: la data di prima osservazione è
  // essa stessa un dato (è quella che distingue "zero pillole" da "non
  // stavo ancora guardando"), e va persistita comunque.
  if (added || seeded) {
    const keepFrom = (now - TAKES_KEEP_MS) / 1000;
    _takes.list = _takes.list.filter(([t]) => t >= keepFrom);
    writeCache(TAKES_FILE, _takes, { compact: true });
  }
  if (!added && !first && !fixing && !seeded) return;
  _prune(st, now);
  _writeState(st);
  console.log(`[damage-timeline] ${added} pillole nuove registrate (${Object.keys(st.seen).length} in finestra di dedup)`);
}

// ---------------------------------------------------------------------------
// Potatura
// ---------------------------------------------------------------------------

/** Il registro delle prese (vedi TAKES_KEEP_MS), seminato una volta sola
 *  da `seen`. Solo da recordPills: il seme può aggiungere nazioni a
 *  st.ids, e lì lo stato viene poi scritto. true se l'ha appena creato. */
function _ensureTakes(st, now) {
  if (_takesLoaded()) return false;
  const country = _countryLookup();
  const list = [];
  for (const [k, taken] of Object.entries(st.seen || {})) {
    const c = country.get(k.split('|')[0]);
    if (c) list.push([Math.round(taken / 1000), _idx(st, c)]);
  }
  _takes = { from: now - DEDUP_MS, list };
  console.log(`[damage-timeline] registro delle prese seminato: ${list.length} pillole dalle ultime ${DEDUP_MS / HOUR_MS} ore`);
  return true;
}

const nowHour0 = (now) => _floor(now, HOUR_MS);

function _prune(st, now) {
  const cutoff = _floor(now, HOUR_MS) - RETENTION_MS;
  for (const k of Object.keys(st.hours)) {
    if (Number(k) < cutoff) delete st.hours[k];
  }
  const dedupCutoff = now - DEDUP_MS;
  for (const k of Object.keys(st.seen)) {
    if (st.seen[k] < dedupCutoff) delete st.seen[k];
  }
}

// ---------------------------------------------------------------------------
// Lettura: /damage-timeline
// ---------------------------------------------------------------------------

/**
 * La serie oraria e la curva giornaliera di UNA nazione, o del mondo se
 * `countryId` manca.
 *
 * ⚠️ `coverageFrom` NON è decorativo: è la sola cosa che distingue "in
 * quell'ora non ha sparato nessuno" da "in quell'ora questo archivio non
 * esisteva ancora". Chi disegna deve tagliare lì, non riempire di zeri.
 *
 * L'ora IN CORSO non c'è: si chiude col campione successivo, e mostrarla
 * a metà farebbe sembrare che il danno sia crollato nell'ultima ora.
 */
function readTimeline({ countryId = null, countryIds = null, hours = 48, days = 14 } = {}) {
  const st = _readState();
  const cfg = _pillCfg;
  const now = Date.now();
  // L'ultimo confine di slot passato, al passo in vigore adesso: da lì in
  // avanti lo slot è ancora aperto e non si mostra.
  const nowSlot = _floor(now, _slotAt(st, now));

  // Le due date della copertura pillole, che dicono cose diverse: vedi il
  // commento in recordPills.
  const pillsSeenFrom = st.pillsFrom ? st.pillsFrom - (cfg.buffH + cfg.debuffH) * HOUR_MS : null;
  const pillsCompleteFrom = st.pillsFrom ? st.pillsFrom + PILL_SWEEP_MS : null;

  const meta = {
    coverageFrom: st.startedAt || null,
    tz: 'UTC',
    pill: {
      buffHours: cfg.buffH, debuffHours: cfg.debuffH, live: cfg.live,
      seenFrom: pillsSeenFrom,
      completeFrom: pillsCompleteFrom,
      // L'ultima fetta di ore può ancora crescere: chi ha preso la pillola
      // adesso lo sapremo al suo prossimo giro di risoluzione.
      settledUntil: nowSlot - PILL_SWEEP_MS,
    },
  };

  // WarEra+ — un GRUPPO di nazioni (un'alleanza, o una fazione del 1 vs 2
  // di Statistiche alleanze) sommato qui, in una risposta sola: dal client
  // sarebbero venti richieste per un'alleanza e cento per gli Unaligned.
  // Le ore sono le stesse per tutte (un campione unico per il mondo),
  // quindi la somma non mescola ore diverse e un buco resta un buco.
  // `countryIds` torna nella risposta: e' cosi' che il client distingue
  // questo server da uno vecchio che ignora il parametro e gli
  // manderebbe il MONDO spacciato per l'alleanza.
  let idx = null;
  if (Array.isArray(countryIds) && countryIds.length) {
    const found = countryIds.filter(id => st.ids.includes(id));
    if (!found.length) return { ...meta, countryIds: [], known: false, series: [], daily: [] };
    idx = found.map(id => st.ids.indexOf(id));
    meta.countryIds = found;
  } else if (countryId) {
    const i = st.ids.indexOf(countryId);
    if (i === -1) return { ...meta, known: false, series: [], daily: [] };
    idx = [i];
  }
  const pick = (arr) => (idx ? idx.reduce((s, i) => s + (arr[i] || 0), 0) : arr.reduce((s, x) => s + (x || 0), 0));

  // Pillati a un ISTANTE (vedi TAKES_KEEP_MS): chi ha preso la pillola fra
  // X − 8h e X. null se il registro non arriva così indietro — mai un
  // numero basso spacciato per vero. ⚠️ Per "adesso" mancano le prese degli
  // ultimi ~90 minuti non ancora viste dal giro dei cittadini (`fresh`): il
  // client lo dice, come per la coda della curva.
  const spanMs = cfg.buffH * HOUR_MS;
  const tk = _takesLoaded();
  const takesFrom = tk ? Math.max(tk.from, now - TAKES_KEEP_MS) : null;
  const sel = idx ? new Set(idx) : null;
  // Le prese della selezione, in ms e in ordine: una passata sola per
  // tutti gli istanti chiesti (curva fine + adesso + finestre).
  const times = tk ? tk.list.filter(([, i]) => !sel || sel.has(i)).map(([t]) => t * 1000).sort((a, b) => a - b) : [];
  const upTo = (X) => {               // quante prese con t ≤ X (ricerca binaria)
    let lo = 0, hi = times.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (times[m] <= X) lo = m + 1; else hi = m; }
    return lo;
  };
  const pilledAt = (X) => {
    if (takesFrom == null || X - spanMs < takesFrom) return null;
    return upTo(X) - upTo(X - spanMs);
  };
  meta.pill.instant = {
    now: { at: now, n: pilledAt(now) },
    ago: [24, 48, 72, 7 * 24, 14 * 24].map(h => ({ h, at: now - h * HOUR_MS, n: pilledAt(now - h * HOUR_MS) })),
    fresh: now - PILL_SWEEP_MS,
  };
  // La curva FINE dei pillati: un istante ogni PILL_STEP_MS sulla stessa
  // finestra della serie oraria, fino ad ADESSO (l'ora in corso compresa:
  // per le pillole non c'è niente da aspettare, al contrario del danno).
  // `n` parallelo ai tempi, null dove il registro non arriva.
  if (tk) {
    const t0 = _floor(nowHour0(now) - Math.max(1, hours) * HOUR_MS, PILL_STEP_MS);
    const n = [];
    for (let t = t0; t <= now; t += PILL_STEP_MS) n.push(pilledAt(t));
    meta.pill.fine = { from: t0, step: PILL_STEP_MS, n };
  }

  const keys = Object.keys(st.hours).map(Number).sort((a, b) => a - b);

  // ⚠️ Distinguere "misurato zero" da "non misurato" è il punto delicato di
  // tutta la lettura. Un array `d` VUOTO vuol dire che quell'ora non ha mai
  // avuto un campione (server fermo, riavvio, ora anteriore al primo
  // campione); un array pieno di zeri vuol dire che in quell'ora nessuno ha
  // sparato. Restituire 0 in entrambi i casi farebbe disegnare una nazione
  // in pace là dove il server semplicemente non stava guardando — lo stesso
  // errore che `coverageFrom` esiste per evitare, un livello più in basso.
  const dmgAt = (b) => {
    if (!b.d || !b.d.length) return null;
    return pick(b.d);
  };
  // Per le pillole il criterio è il tempo, non l'array: un'ora senza
  // nessuna pillola resta con `p` vuoto ed è uno zero legittimo, purché
  // cada dentro la finestra che sappiamo di aver guardato.
  const pillAt = (b, h) => {
    if (pillsSeenFrom == null || h < pillsSeenFrom) return null;
    if (!b.p || !b.p.length) return 0;
    return pick(b.p);
  };

  // ── Tutto si rilegge PER ORA ──────────────────────────────────────
  // Qualunque passo abbia l'archivio (ore vecchie, mezz'ore, ore nuove),
  // la serie esce oraria: è la risoluzione a cui il gioco aggiorna il
  // danno (vedi "E POI DI NUOVO UN'ORA" in testa).
  //
  // Il danno di un secchio va all'ora a cui APPARTIENE: l'etichetta meno il
  // ritardo della sua epoca. Un'ora è misurata solo se lo sono TUTTI i suoi
  // secchi — con i secchi da mezz'ora l'aggiornamento del gioco cade in uno
  // solo dei due, e sommare l'altro da solo darebbe uno zero falso.
  //
  // Le pillole invece hanno l'ora esatta (vengono dai timestamp di fine
  // della pillola), niente ritardo: per ora si tiene il MASSIMO dei secchi,
  // cioè quanti erano pillati nel momento peggiore di quell'ora.
  const nowHour = _floor(now, HOUR_MS);
  const dannoOra = new Map();     // ora → { d, visti, attesi, r }
  const pilloleOra = new Map();   // ora → pillati
  for (const k of keys) {
    const b = st.hours[String(k)];
    const dur = _slotAt(st, k);
    const origine = _floor(k, HOUR_MS);
    const t = origine - _lagAt(st, k);
    let row = dannoOra.get(t);
    if (!row) { row = { d: 0, visti: 0, attesi: Math.max(1, Math.round(HOUR_MS / dur)), r: 0 }; dannoOra.set(t, row); }
    const d = dmgAt(b);
    if (d != null) { row.d += d; row.visti += 1; }
    if (b.r) row.r = 1;
    const p = pillAt(b, k);
    if (p != null) pilloleOra.set(origine, Math.max(pilloleOra.get(origine) ?? 0, p));
  }
  const dannoDi = (h) => {
    const r = dannoOra.get(h);
    return r && r.visti >= r.attesi ? r.d : null;
  };

  const series = [];
  const cut = nowHour - Math.max(1, hours) * HOUR_MS;
  // Si scorrono le ore del CALENDARIO, non le chiavi presenti: un'ora
  // mancante deve comparire come buco esplicito, altrimenti chi disegna
  // congiunge due punti lontani e inventa una linea dove non c'è niente.
  //
  // L'inizio è la più VECCHIA fra le due coperture, non `startedAt`: le
  // pillole arrivano da prima che il modulo esistesse (ricostruzione
  // all'indietro), e partire dal primo campione di danno le butterebbe via.
  const earliest = Math.min(
    st.startedAt != null ? st.startedAt - LEGACY_LAG_MS : Infinity,
    pillsSeenFrom ?? Infinity,
  );
  const startAt = Number.isFinite(earliest) ? Math.max(cut, earliest) : cut;
  for (let h = _floor(startAt, HOUR_MS); h < nowHour; h += HOUR_MS) {
    const d = dannoDi(h);
    let p = pilloleOra.get(h);
    if (p == null) p = pillsSeenFrom != null && h >= pillsSeenFrom ? 0 : null;
    if (d != null || p != null) {
      series.push({ t: h, to: h + HOUR_MS, min: 60, d, p, ...(dannoOra.get(h)?.r ? { r: 1 } : {}) });
    }
  }

  // Curva giornaliera: aggregazione della STESSA griglia oraria — una
  // seconda serie salvata a parte divergerebbe dalla prima al primo
  // arrotondamento. Giorni UTC, come li fa il gioco.
  const byDay = new Map();
  const dayCut = nowHour - Math.max(1, days) * 24 * HOUR_MS;
  const riga = (h) => {
    const day = new Date(h).toISOString().slice(0, 10);
    let row = byDay.get(day);
    if (!row) { row = { day, d: 0, dOre: 0, pPeak: 0, pSum: 0, pOre: 0, r: 0 }; byDay.set(day, row); }
    return row;
  };
  for (const [t, row] of dannoOra) {
    if (t < dayCut || t >= nowHour) continue;
    const r = riga(t);
    if (row.visti >= row.attesi) { r.d += row.d; r.dOre += 1; }
    if (row.r) r.r = 1;
  }
  for (const [t, p] of pilloleOra) {
    if (t < dayCut || t >= nowHour) continue;
    const r = riga(t);
    r.pPeak = Math.max(r.pPeak, p); r.pSum += p; r.pOre += 1;
  }
  const daily = [...byDay.values()]
    .sort((a, b) => (a.day < b.day ? -1 : 1))
    .map(r => ({
      // Un giorno a cui mancano ore NON è un giorno con meno danno, ed è
      // così che si leggerebbe se il totale uscisse liscio: `hours` dice su
      // quante ore delle 24 è calcolato, e chi disegna lo tratteggia. Il
      // primo giorno e quello in corso sono sempre parziali.
      day: r.day,
      d: r.dOre ? r.d : null,
      hours: r.dOre,
      pPeak: r.pOre ? r.pPeak : null,
      pAvg: r.pOre ? Math.round(r.pSum / r.pOre) : null,
      ...(r.dOre < 24 ? { partial: 1 } : {}),
      ...(r.r ? { r: 1 } : {}),
    }));

  return { ...meta, known: true, series, daily };
}

/* ── Il battito di tutto il mondo (/damage-pulse) ─────────────────────
   Richiesta dell'utente: nella vista Danni, ogni nazione che pulsa al
   ritmo del danno dell'ultima ora, più accesa dove ci sono più pillati.
   readTimeline sa rispondere per una nazione o un gruppo sommato; qui
   serve il CONTRARIO, tutte le nazioni separate ma una sola ora. Stessa
   lettura (epoche, ritardo, "un'ora è misurata solo se lo sono tutti i
   suoi secchi"), ristretta alle ultime ore per non scorrere l'archivio
   intero a ogni richiesta.
   `hour` è l'ora COMPLETA più recente; null se nelle ultime ore non ce
   n'è nessuna (server appena riavviato): il client allora non pulsa,
   invece di far battere tutti a zero. */
const PULSE_LOOKBACK_MS = 4 * HOUR_MS;

function readPulse() {
  const st = _readState();
  const now = Date.now();
  const nowHour = _floor(now, HOUR_MS);
  const from = nowHour - PULSE_LOOKBACK_MS - 2 * HOUR_MS;   // margine per il ritardo delle epoche vecchie
  const n = st.ids.length;
  const ore = new Map();      // ora → { d: [], visti, attesi }
  const pills = new Map();    // ora → [] massimo dei secchi
  for (const k of Object.keys(st.hours).map(Number).filter(k => k >= from).sort((a, b) => a - b)) {
    const b = st.hours[String(k)];
    const dur = _slotAt(st, k);
    const origine = _floor(k, HOUR_MS);
    const t = origine - _lagAt(st, k);
    let row = ore.get(t);
    if (!row) { row = { d: new Array(n).fill(0), visti: 0, attesi: Math.max(1, Math.round(HOUR_MS / dur)) }; ore.set(t, row); }
    if (b.d && b.d.length) {
      for (let i = 0; i < b.d.length; i++) row.d[i] += b.d[i] || 0;
      row.visti += 1;
    }
    if (b.p && b.p.length) {
      const arr = pills.get(origine) || new Array(n).fill(0);
      for (let i = 0; i < b.p.length; i++) arr[i] = Math.max(arr[i], b.p[i] || 0);
      pills.set(origine, arr);
    }
  }
  let hour = null;
  for (const [t, row] of ore) {
    if (t >= nowHour || row.visti < row.attesi) continue;
    if (hour == null || t > hour) hour = t;
  }
  const out = { hour, to: hour != null ? hour + HOUR_MS : null, coverageFrom: st.startedAt || null, ids: [], d: [], p: [] };
  if (hour == null) return out;
  const row = ore.get(hour);
  const pp = pills.get(hour) || [];
  for (let i = 0; i < n; i++) {
    const d = row.d[i] || 0;
    const p = pp[i] || 0;
    if (!d && !p) continue;
    out.ids.push(st.ids[i]);
    out.d.push(Math.round(d));
    out.p.push(p);
  }
  return out;
}

/** Riga per /health. */
function timelineStatus() {
  const st = _readState();
  const keys = Object.keys(st.hours).map(Number);
  return {
    coverageFrom: st.startedAt ? new Date(st.startedAt).toISOString() : null,
    ore: keys.length,
    nazioni: st.ids.length,
    pilloleInFinestra: Object.keys(st.seen || {}).length,
    pillola: _pillCfg.live
      ? `${_pillCfg.buffH}h buff / ${_pillCfg.debuffH}h malus (da gameConfig)`
      : `${_pillCfg.buffH}h buff / ${_pillCfg.debuffH}h malus (valori noti, gameConfig non letto)`,
  };
}

/** Il danno di ogni nazione fra due istanti, id → danno: per il giornale
 *  (digest.js). Un'ora mai campionata manca e basta, come in readPulse. */
function damageBetween(da, a) {
  const st = _readState();
  const out = new Map();
  for (const [k, b] of Object.entries(st.hours)) {
    const t = Number(k) - _lagAt(st, Number(k));
    if (t < da || t >= a || !b.d) continue;
    for (let i = 0; i < b.d.length; i++) if (b.d[i]) out.set(st.ids[i], (out.get(st.ids[i]) || 0) + b.d[i]);
  }
  return out;
}

module.exports = {
  damageBetween,
  initDamageTimeline,
  sampleDamage,
  refreshPillConfig,
  recordPills,
  readTimeline,
  readPulse,
  timelineStatus,
  pillTakenAt,      // esportata per i test: è la sola aritmetica non ovvia
};
