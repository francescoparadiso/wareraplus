// warera-cache-server.js
//
// Server di cache per WarEra+.
// - Fa il poll delle API di WarEra a intervalli SCAGLIONATI (mai tutti insieme -> niente 429)
// - Copre TUTTI gli endpoint attualmente usati dal tool (country, map, region,
//   alliance, countryDiplomacy, battle, election)
// - Salva i dati su disco (file JSON, nessun database da installare)
// - Espone endpoint HTTP che il tool WarEra+ chiama al posto delle API dirette
//
// Uso: node warera-cache-server.js  (poi mettilo sotto pm2, vedi istruzioni)
//
// ══════════════════════════════════════════════════════════════
// WarEra+ round 2 — aggiunte rispetto alla versione precedente:
//
// 1) FIX pollBattles(): leggeva `b.regionId` (campo che non esiste su una
//    battaglia — verificato dal vivo contro l'API reale) invece di
//    `b.defender.region`/`b.attacker.region`. Risultato: `/battle-regions`
//    restituiva sempre `{fetchedAt:null,data:[]}`, il blocco veniva
//    silenziosamente saltato ogni singolo poll. Stesso identico bug che
//    c'era (e fu corretto) in src/diplomacy/battleHeatmap.js lato client —
//    vedi il commento lì.
//
// 2) TICKER SERVER-SIDE (pollTickerEvents): replica ESATTAMENTE la stessa
//    logica di diff che src/app/newsTicker.js fa oggi lato client via
//    localStorage (stessi campi: n.warsWith, diplomacy.swornEnemy,
//    n.rankings.countryActivePopulation.value, n.rankings.countryWealth.value
//    ?? n.money) — ma su un solo snapshot condiviso server-side invece che
//    uno per browser: niente più storia persa cambiando dispositivo, e
//    tutti gli utenti vedono lo stesso storico. A differenza del client
//    (che si limita alle top 15 nazioni più popolose per contenere il
//    volume di messaggi), qui si traccia OGNI nazione — il filtro "top N"
//    resta una scelta di visualizzazione, non di raccolta dati: meglio
//    avere lo storico completo e lasciare che sia il client a decidere
//    quanto mostrarne. Eventi accodati nello STESSO ticker-history.json già
//    usato per le elezioni (nuovo campo `category`, retrocompatibile: le
//    voci vecchie senza `category` restano implicitamente elezioni).
//
// 3) STORICO OWNERSHIP REGIONI (pollRegionsObject esteso): stesso schema
//    keyframe+eventi della time machine lato client (mai implementata sul
//    serio, era solo una bozza mai integrata), spostato qui — condiviso da
//    tutti, permanente (gli eventi non vengono MAI cancellati: una volta
//    accaduti non cambiano più, e a differenza di IndexedDB nel browser qui
//    lo spazio disco non è un problema — anni di storia sono comunque pochi
//    MB). Genesi (ts:0) seminata UNA VOLTA dal campo `initialCountry` che
//    ogni regione porta già con sé in region.getRegionsObject — quindi la
//    time machine copre "dall'inizio del mondo", non solo da quando questo
//    server ha iniziato a girare. Il periodo fra la vera nascita del mondo
//    e il primo poll utile di questo server resta però un salto netto
//    (nessun evento intermedio catturato) — non c'è modo di recuperarlo
//    senza un replay separato di tutte le battaglie storiche, volutamente
//    NON incluso qui (troppo pesante/fragile per girare nel loop di poll
//    periodico, va fatto — se mai — come script a sé, una tantum).
//    Endpoint nuovi: /region-history/range, /region-history/at?ts=,
//    /region-history/events?since=&until=.
//
// 4) BOOTSTRAP STORICO A RITMO LENTO (pollBootstrapPage): il punto (3) qui
//    sopra diceva "non incluso, troppo pesante/fragile" — questo lo fa, ma
//    UNA SOLA PAGINA (100 battaglie) AL MINUTO invece che tutte insieme, così
//    non si riaffaccia mai il rischio 429 dimostrato empiricamente durante
//    la review (bastavano poche fetch dirette per farlo scattare). Cursore
//    persistito su disco (bootstrap-state.json): sopravvive a un riavvio
//    pm2, riprende da dove si era fermato invece di ripartire da zero.
//    Le battaglie risolte grezze si accumulano in bootstrap-raw-battles.json
//    man mano — SOLO quando l'ultima pagina è stata scaricata (nextCursor
//    nullo) si fa il replay cronologico vero e proprio (_finalizeBootstrap),
//    che SOSTITUISCE interamente region-history-keyframes/events.json con
//    la ricostruzione precisa (ogni trasferimento datato al momento reale
//    della battaglia, non più un unico salto cumulativo). Se il finalize
//    fallisse per qualche motivo (es. cache regions non ancora pronta), il
//    prossimo tick lo ritenta invece di restare bloccato per sempre.
//    Limite noto, invariato dal punto (3): cattura solo i trasferimenti
//    derivati da BATTAGLIE — un cambio di proprietà per compravendita
//    regione (se esiste come meccanica) non lascerebbe traccia qui.
//    Endpoint di stato: /bootstrap-status.
//
// 5) STORICO OWNERSHIP REGIONI — SORGENTE ESTERNA (pollExternalHistory):
//    spywarera.com espone pubblicamente (https://spywarera.com/timemachine/
//    map/events) lo stesso identico dato che i punti (3)/(4) qui sopra
//    provano a ricostruire da soli — keyframe di genesi (initialOwnership) +
//    eventi di trasferimento regione — ma già completo dal 1 maggio 2025 a
//    oggi (verificato dal vivo: 11.114 eventi, ~1,3MB, aggiornato in tempo
//    reale) e più affidabile del nostro (copre solo da quando questo server
//    gira, più il backfill lento del punto 4). Ad ogni giro SOSTITUISCE
//    region-history-keyframes/events.json con la versione esterna (fonte
//    di verità) + i SOLI eventi propri catturati DOPO l'ultimo evento
//    esterno noto ("ponte" per il ritardo fra un loro poll e il prossimo).
//    Se il fetch fallisce (sito giù, formato cambiato, timeout) non si
//    tocca nulla: resta l'ultimo stato buono, e il polling orario proprio
//    (updateRegionHistory) continua ad accodare eventi come se questa
//    fonte non esistesse — nessun punto di rottura per il client, che non
//    parla mai direttamente con spywarera.com (solo questo server la
//    contatta, a intervalli). Endpoint di stato: /region-history/external-status.
//
// 6) EVENTI UFFICIALI WarEra (pollGameEvents, event.getEventsPaginated) —
//    richiesta esplicita dell'utente: aggiungere al ticker i tipi di
//    evento che pollTickerEvents (punto 2) NON può vedere perché non sono
//    un cambio di stato osservabile diffando country.getAllCountries/
//    countryDiplomacy — nuovo presidente, pace, patto difensivo, regione
//    liberata, rivoluzione, bancarotta. IN AGGIUNTA al diffing esistente,
//    non lo sostituisce: guerre/sworn/popolazione/tesoro restano come sono.
//    Stesso file di storico (ticker-history.json), nuova `category:
//    'game_event'` con `eventType` a dire quale dei tipi sopra è.
//    ATTENZIONE (a differenza del resto di questo file): i nomi dei campi
//    di event.getEventsPaginated NON sono stati verificati dal vivo contro
//    l'API reale (questo ambiente di sviluppo non raggiunge le API
//    WarEra) — si provano più candidati per ciascun campo (vedi
//    _pickCountryId/_pickPairCountries) così un nome diverso da quello
//    previsto degrada silenziosamente a "evento saltato", mai a un
//    crash o a un messaggio con la nazione sbagliata. L'evento grezzo
//    resta comunque salvato in `raw` (stesso pattern di pollElections):
//    dopo il primo giro in produzione si può controllare cache/
//    ticker-history.json e correggere i candidati se serve.
// ══════════════════════════════════════════════════════════════

const express = require('express');
const cors = require('cors');
const cron = require('node-cron');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
// WarEra+ radar dei proxy: il segnale che il browser non può calcolarsi da
// solo (la lingua di chi governa, una user.getUserById per ogni membro di
// governo). Modulo a sé, non tocca nessun poll esistente.
const { initProxyIndex, pollProxyIndex, readProxyIndex } = require('./proxyIndex');
// WarEra+ archivio battaglie + spese di guerra: la domanda "quanto e' costata
// quella battaglia" e "quanto spende al giorno questa nazione". Modulo a se'
// per la stessa ragione di proxyIndex: e' un lavoro suo, con un bootstrap
// suo, e non tocca nessun poll esistente. Vedi server/battleArchive.js.
const {
  initBattleArchive,
  pollBattleArchive, pollBattleArchiveBootstrap, pollBattleWarBackfill,
  pollMercArchive, pollMercArchiveBootstrap, pollMercMuBootstrap,
  readBattleArchive, readWarExpenses, readWarFlows, readArchiveStatus,
  BOOT_TZ: BOOT_ARCHIVE_TZ,
} = require('./battleArchive');
// WarEra+ danni delle unita' giorno per giorno, sommati battaglia per
// battaglia dalla classifica per unita': lo storico che il 1 vs 1 delle
// unita' disegna. Vive accanto all'archivio battaglie e ne legge il file,
// senza toccarlo. Vedi server/muBattleDamage.js.
const {
  initMuBattleDamage, pollMuBattleDamage, pollMuBattleDamageBackfill,
  readMuDamageHistory, muBattleDamageStatus, MU_DAMAGE_TZ,
} = require('./muBattleDamage');
// WarEra+ finanziamenti fra nazioni: chi versa nel tesoro di chi. Modulo a
// se' come i due sopra. ⚠️ niente bootstrap, e non e' una dimenticanza:
// l'API tiene solo ~3 giorni di bonifici, quindi i 90 giorni si ACCUMULANO
// dal primo avvio. Vedi il blocco in testa a server/moneyTransfers.js.
const {
  initMoneyTransfers, pollMoneyTransfers,
  readMoneyTransfers, readMoneyTransfersStatus,
} = require('./moneyTransfers');
// WarEra+ donazioni (transactionType 'donation'): quanto donano i cittadini
// di una nazione e quanto ricevono le sue unita' militari. ⚠️ la forma della
// riga non e' stata verificata prima di scriverlo: vedi la testata di
// server/donations.js e /health -> donations.fields.
const {
  initDonations, pollDonations, readDonations, readDonationsByCountry, readTopDonors, readDonationsStatus,
} = require('./donations');
// WarEra+ storia delle alleanze (bilaterali fino al 10 giugno 2026, poi a
// blocco) dal registro eventi del gioco, per la time machine. Vedi il
// blocco in testa a server/allianceHistory.js.
const {
  initAllianceHistory, pollAllianceHistory, readAllianceHistory, statoAllianceHistory,
} = require('./allianceHistory');
// WarEra+ chi e' arrivato e chi se n'e' andato: il censimento cittadini
// (pollCitizens, gia' orario) confrontato con quello dell'ora prima. Zero
// chiamate nuove — WarEra non pubblica i trasferimenti, e un trasferimento
// e' per forza una differenza fra due fotografie. ⚠️ accumula e non
// recupera, come i bonifici. Vedi il blocco in testa a server/citizenMoves.js.
const {
  initCitizenMoves, recordCensus, readCitizenMoves, readMovesLog, readMigrationFlows, statoCitizenMoves,
} = require('./citizenMoves');
// WarEra+ storico politico: elezioni riassunte e presidenti nel tempo
// (completi dal lancio, sono gia' in `elections-by-country`), piu' tre
// archivi che ACCUMULANO — iscritti ai partiti, cambi di casacca, governi.
// Zero chiamate nuove: legge le cache di pollElections e pollParties e
// riceve i governi che il radar dei proxy scarica gia'. Vedi il blocco in
// testa a server/politicalHistory.js.
const {
  initPoliticalHistory, refreshElections, recordParties, recordGovernments,
  readPoliticalHistory, readPoliticalOverview, readPresidents, allPresidentIds,
  statoPoliticalHistory,
} = require('./politicalHistory');
// WarEra+ danno ora per ora + giocatori "pillati": a che ora picchia una
// nazione, e quanti dei suoi erano sotto pillola in quell'ora. Il danno
// orario ACCUMULA (e' la differenza fra due letture del cumulato
// settimanale, non esiste a ritroso); i pillati invece si ricostruiscono
// all'indietro da `buffs.buffEndAt`/`debuffEndAt`, quindi ci sono gia' al
// primo giro. Nessuna fetch propria: campiona la cache `countries` e legge
// un campo delle risposte getUserLite che prima si buttava via. Vedi il
// blocco in testa a server/damageTimeline.js.
const {
  damageBetween,
  initDamageTimeline, sampleDamage, refreshPillConfig, recordPills,
  readTimeline, readPulse, timelineStatus,
} = require('./damageTimeline');
// WarEra+ storico dei prezzi: un campione all'ora di `itemTrading.getPrices`
// (pubblica, tutte le risorse in una richiesta) ridotto a una candela al
// giorno. Rendite di produzione sa dire cosa conviene ADESSO perche' il
// gioco non pubblica nient'altro; da qui in poi sa anche da dove viene
// quel prezzo. Vedi il blocco in testa a server/priceHistory.js.
const {
  initPriceHistory, pollPrices, readPriceHistory, statoPriceHistory,
} = require('./priceHistory');
// WarEra+ la giornata storica: diplomazia (patti, guerre, nemico giurato,
// tesoro) e battaglie aperte, giorno per giorno. Nasce per togliere alla
// time machine il suo limite dichiarato - mostrava solo l'ownership perche'
// nient'altro era mai stato salvato nel tempo. Adesso questi quattro campi
// lo sono. Zero fetch: legge le cache che il server riempie gia'.
const {
  initDayHistory, snapshotDay, readDay, statoDayHistory, treasuryByDay, treasuryOfCountry, treasuryHistory,
} = require('./dayHistory');
const { API_BASE_URL, WORKER_API_BASE, PRIVILEGED_API_BASE, CACHE_DIR, sleep, readCache, writeCache, privilegedFetch, trpcBatch } = require('./trpc');
const { apriArchivio, q, tx, getMeta, setMeta, scriviEvento, leggiTicker, scriviDanno } = require('./archivio');
// WarEra+ (2026-11-20): la popolazione attiva nel tempo, mondo e nazioni.
const { initPopulationHistory, snapshotPopulation, readPopulationHistory, statoPopulationHistory } = require('./populationHistory');
// WarEra+ soldi bloccati negli ordini d'acquisto, per risorsa, unita' e
// nazione del compratore, piu' il totale dei tesori. Il gioco non dice quanti
// soldi ha un giocatore: l'unica parte visibile del suo portafoglio e' quella
// gia' messa in un ordine. Vedi il blocco in testa a server/orderMoney.js.
const {
  initOrderMoney, pollOrderMoney, orderMoneyByUser, readOrderMoney, statoOrderMoney,
} = require('./orderMoney');
// WarEra+ la ricchezza dei giocatori divisa per categoria (aziende,
// equipaggiamento, armi, oggetti, soldi: `user.getUserById` stats.wealth,
// pubblico) e i portafogli sommati per nazione e unita'. Un giro notturno
// su tutta la classifica, archivio sqlite su disco. Vedi il blocco in testa
// a server/playerParts.js.
const {
  initPlayerParts, sweepSeDovuto, sweepAlPrimoAvvio, readPlayerParts, readPlayerMoney, readCitizensWealth, statoPlayerParts, lastPartsDay, iteratePartsDay,
} = require('./playerParts');
// WarEra+ ricchezza dei cittadini per nazione (elenchi ordinati per i
// percentili di un gruppo) e riserve private. Vedi server/citizenWealth.js.
const { initCitizenWealth, refreshReserves, readCitizenWealth } = require('./citizenWealth');
// WarEra+ mercato dell'equipaggiamento: vendite vere (con i tiri del pezzo),
// craft e casse aperte, da `transaction.getPaginatedTransactions` (chiave del
// VPS). Alimenta la scheda Crafting di Economia: ROI di un craft casuale e
// valore atteso delle casse. sqlite su disco. Vedi il blocco in testa a
// server/gearMarket.js.
const {
  initGearMarket, pollGearMarket, bootstrapGearMarket, backfillOpenCases, readGearMarket, readGearPriceHistory, statoGearMarket,
} = require('./gearMarket');
// WarEra+ lavoro e tasse: ogni pagamento di salario del gioco, aggregato per
// nazione. Archivio CHIUSO (29 lug - 17 set 2026) e senza poll: sono ~550.000
// pagamenti al giorno, sfogliarli vorrebbe dire undicimila pagine al giorno.
// Due serie che non si sommano mai: per nazione del lavoratore e per nazione
// dove opera l'azienda, che e' quella che incassa la tassa.
const {
  initLabourHistory, readLabour, statoLabour,
} = require('./labourHistory');
// WarEra+ andamento delle battaglie: un campione al minuto (danno e punti
// del round) e il danno per nazione a ogni tick, per vedere QUANDO una
// nazione entra e se la battaglia si gira lì. Il gioco non lo tiene: si
// accumula dal deploy. Vedi il blocco in testa a server/battleTimeline.js.
const {
  initBattleTimeline, pollBattleTimeline, readBattleTimeline, statoBattleTimeline,
} = require('./battleTimeline');
// WarEra+ ordini nazionali nelle battaglie: quali nazioni hanno dato un ordine
// su quale lato, da quando e fino a quando (anche se tolto). Il gioco li butta
// a battaglia finita: si accumulano dal deploy. Vedi server/battleOrders.js.
const {
  initBattleOrders, observeBattleOrders, readBattleOrders, statoBattleOrders,
} = require('./battleOrders');
// WarEra+ danno e incasso per nazione di una battaglia rifatti dalla classifica
// per GIOCATORE: quella per nazione del gioco a volte perde intere
// cittadinanze (Libano–Siria, 19 nov: un terzo del lato). Vedi
// server/battleNations.js.
const { initBattleNations, readBattleNations, statoBattleNations } = require('./battleNations');
// WarEra+ bottino: per ogni battaglia in corso, il danno piu' basso che oggi
// prende un epico (o meglio). Si calcola a richiesta, 90 s in memoria. Vedi
// server/battleLoot.js.
const { initBattleLoot, readBattleLoot, statoBattleLoot } = require('./battleLoot');
// WarEra+ articoli del gioco (indice con filtri e ricerca) e giornale: i fatti
// della giornata presi dagli archivi qui sopra. Vedi articles.js e digest.js.
const { initArticles, pollArticles, refreshStats, backfillArticles, readArticles, readFacets, statoArticles } = require('./articles');
const { initDigest, readDigest, congelaEdizioni } = require('./digest');
// WarEra+ censimento aziende: per risorsa quante aziende, quanti dipendenti
// e quante tasse sui salari incassa lo Stato dove operano. Un giro al
// giorno di notte, partendo dai cittadini attivi del censimento. Vedi il
// blocco in testa a server/companyCensus.js.
const {
  initCompanyCensus, avviaCensimento, companyCensusDovuto, readCompanyCensus, readCompanyAbroad, readEmployeeBenchmarks, readEmployeeHappiness, readCompanyCount, statoCompanyCensus, censimentoInCorso,
} = require('./companyCensus');
// WarEra+ tornei: tabellone e forza delle squadre (danno settimanale dei
// loro iscritti) gia' calcolata, per non far scaricare a ogni browser la
// classifica settimanale intera. Vedi il blocco in testa a server/tournament.js.
const {
  initTournament, pollTournament, snapshotWeekly, readTournament, readTournamentTeam, statoTournament,
} = require('./tournament');
// WarEra+: classifiche intere a pagine. Dalla v0.28.3 ranking.getRanking
// risponde con i primi 100: vedi il blocco in testa a server/fullRanking.js.
const {
  FULL_RANKING_TYPES, initFullRanking, getFullRanking, cachedFullRanking, startFullRankingLoop, fullRankingHealth,
} = require('./fullRanking');

const app = express();
const PORT = 3001;

if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR);

// WarEra+: "crediti" statici del tool (userId fisso, sempre lo stesso) —
// prima ognuno faceva la sua chiamata separata al Worker da OGNI browser
// (src/app/authorPill.js, e fino alla v0.27 la card di ArgusIA nell'Ottimizzatore). Generalizzato
// qui in un'unica mappa: aggiungere un futuro terzo credito significa solo
// aggiungere una riga sotto, nessun'altra modifica al server.
const CREDIT_PROFILES = {
  author: '69d2ed249f38d300d59a2af1', // frappa10 — pill principale (Ko-fi)
};

app.use(cors({
  origin: '*', // TODO: restringere all'URL vero del tool una volta online
  // WarEra+: senza `maxAge` il browser rifa il preflight OPTIONS ogni pochi
  // secondi, e con la route proxy /trpc (che riceve anche POST, quindi
  // preflightati) sarebbe una richiesta in piu' per ogni chiamata. Il Worker
  // Cloudflare che questa route sostituisce dichiara 86400: stesso valore,
  // cosi' ogni browser lo paga una volta al giorno e non di piu'.
  maxAge: 86400,
  allowedHeaders: ['Content-Type'],
}));

// ---------------------------------------------------------------------------
// COMPRESSIONE gzip delle risposte JSON
// ---------------------------------------------------------------------------
// Le risposte qui sono JSON grandi e molto ripetitivi (migliaia di eventi con
// le stesse chiavi e gli stessi id nazione di 24 caratteri): verificato dal
// vivo, uscivano NON compresse — né da qui né da nginx — e /ticker da solo
// pesava 1,4 MB. Su rete mobile è la voce di gran lunga più cara di tutto il
// tool. Fatto con `zlib` invece del middleware `compression` apposta per non
// aggiungere una dipendenza npm da installare a mano sul VPS al deploy.
// Sotto 1 KB non si comprime: l'header e la CPU costerebbero più del
// risparmio.
const GZIP_MIN_BYTES = 1024;

app.use((req, res, next) => {
  const sendRaw = res.send.bind(res);
  res.json = (obj) => {
    const body = Buffer.from(JSON.stringify(obj), 'utf-8');
    res.set('Content-Type', 'application/json; charset=utf-8');
    res.set('Vary', 'Accept-Encoding');
    const wantsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (!wantsGzip || body.length < GZIP_MIN_BYTES) return sendRaw(body);
    zlib.gzip(body, (err, gz) => {
      if (err) return sendRaw(body); // meglio non compresso che niente
      res.set('Content-Encoding', 'gzip');
      sendRaw(gz);
    });
    return res;
  };
  next();
});

// ---------------------------------------------------------------------------
// UTILITY: cache su disco
// ---------------------------------------------------------------------------
// WarEra+ perf (2026-10-14): le ROTTE che leggono un file di cache lo
// rileggevano e riparsavano da zero a ogni richiesta, sul processo unico
// che serve tutti. Misurato sul VPS: ticker-history (13 MB) 434 ms di
// parse — e /ticker/summary lo chiede ogni browser ogni 5 minuti —,
// elections-by-country (6 MB) 219 ms, mu-user-countries (5 MB) 183 ms.
// In quei momenti anche /map di chi apre il tool aspettava in coda.
// Qui il file si parsa UNA volta per versione (mtime+size, come
// sendCacheFile) e l'oggetto si riusa: ~75 MB di heap fissi in tutto,
// contro picchi della stessa misura a ogni richiesta.
// ⚠️ L'oggetto restituito è CONDIVISO fra le richieste: solo per chi lo
// legge e basta. Chi lo modifica (i poll, /visits) usa readCache.
// ⚠️ Mai per file enormi letti di rado (bootstrap-raw-battles, 255 MB):
// resterebbero in memoria per sempre.
// WarEra+ (2026-12-23): un file che nessuno chiede da MEMO_VITA_MS esce dalla
// memoria e si riparsa alla prossima richiesta. Prima ci restava per sempre.
const MEMO_VITA_MS = 20 * 60 * 1000;
const _readMemo = new Map(); // name -> { key, data, usato, inAnticipo }

function readCacheShared(name, fallback) {
  let st;
  try { st = fs.statSync(path.join(CACHE_DIR, `${name}.json`)); } catch { return fallback; }
  const key = `${st.mtimeMs}:${st.size}`;
  const hit = _readMemo.get(name);
  if (hit && hit.key === key) { hit.usato = Date.now(); return hit.data; }
  const data = readCache(name, undefined);   // file a metà scrittura: niente memo, si riprova
  if (data === undefined) return fallback;
  _readMemo.set(name, { key, data, usato: Date.now() });
  return data;
}

/** Mette in memoria un dato PIU' FRESCO del file, senza riscriverlo: da qui in
 *  poi readCacheShared risponde con questo. Chi lo chiama e' responsabile di
 *  scriverlo prima o poi (oggi solo pollElections). Vuole che il file esista. */
function shareCache(name, data) {
  let st;
  try { st = fs.statSync(path.join(CACHE_DIR, `${name}.json`)); } catch { return false; }
  _readMemo.set(name, { key: `${st.mtimeMs}:${st.size}`, data, usato: Date.now(), inAnticipo: true });
  return true;
}

setInterval(() => {
  const soglia = Date.now() - MEMO_VITA_MS;
  for (const [name, m] of _readMemo) if (!m.inAnticipo && m.usato < soglia) _readMemo.delete(name);
  for (const [name, m] of _fileResponseMemo) if (m.usato < soglia) _fileResponseMemo.delete(name);
}, 5 * 60 * 1000).unref();

// `compact: true` (oggi il default, vedi writeCache) scrive senza
// indentazione. Era nato per i file che crescono
// molto (ticker-history: con la ritenzione a 14 giorni sono decine di
// migliaia di eventi, riletti e riscritti ad ogni poll) — l'indentazione lì
// è il ~35% del file, cioè lettura, parse e scrittura più lenti ad ogni giro
// in cambio di una leggibilità che su quel file non usa nessuno.
// WarEra+ perf: le route che restituiscono un file di cache TALE E QUALE
// (/countries, /map, /battles, ...) facevano ad ogni richiesta lettura
// sincrona + JSON.parse + JSON.stringify + gzip: /map sono 3,3 MB, cioe'
// quasi un secondo di event loop bloccato per ogni utente che apre la
// mappa, su un processo unico che intanto deve anche pollare. Qui il file
// si legge e si comprime UNA volta per versione (mtime+size) e poi si
// servono i byte gia' pronti. Il contenuto e' identico: il file E' il JSON
// che res.json avrebbe riprodotto.
// WarEra+ (2026-12-23): si tiene solo la versione COMPRESSA (la chiedono tutti
// i browser); a chi non accetta gzip si scompatta al momento. Il parse di
// controllo sul file intero non serve piu': writeCache scrive con rename,
// un file a meta' non esiste. Resta il controllo del primo e dell'ultimo byte.
const _fileResponseMemo = new Map(); // name -> { key, corpo, gzip, usato }

function sendCacheFile(req, res, name, fallback) {
  const file = path.join(CACHE_DIR, `${name}.json`);
  let st;
  try { st = fs.statSync(file); } catch { return res.json(fallback); }
  const key = `${st.mtimeMs}:${st.size}`;
  let memo = _fileResponseMemo.get(name);
  if (!memo || memo.key !== key) {
    let raw;
    try {
      raw = fs.readFileSync(file);
      const intero = (raw[0] === 0x7b && raw.at(-1) === 0x7d) || (raw[0] === 0x5b && raw.at(-1) === 0x5d);
      if (!intero) JSON.parse(raw);   // non e' {…} ne' […]: decide il parser
    } catch (err) { console.error(`Errore leggendo cache ${name}:`, err.message); return res.json(fallback); }
    const gzip = raw.length >= GZIP_MIN_BYTES;
    memo = { key, gzip, corpo: gzip ? zlib.gzipSync(raw) : raw };
    _fileResponseMemo.set(name, memo);
  }
  memo.usato = Date.now();
  res.set('Content-Type', 'application/json; charset=utf-8');
  res.set('Vary', 'Accept-Encoding');
  const wantsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (wantsGzip && memo.gzip) {
    res.set('Content-Encoding', 'gzip');
    return res.send(memo.corpo);
  }
  return res.send(memo.gzip ? zlib.gunzipSync(memo.corpo) : memo.corpo);
}

// WarEra+ perf (2026-10-14): compatto è diventato il DEFAULT. I file serviti
// tali e quali da sendCacheFile uscivano indentati, e /map pesava 16,4 MB
// invece di 3,2 (906 KB gzip invece di 667): ogni utente li scaricava,
// decomprimeva e analizzava al boot. Sui cinque endpoint dell'avvio
// (map, countries, regions, battles, diplomacy) -22% di gzip. Chi vuole
// rileggere un file a occhio passi `compact: false`.
// Gli archivi in sqlite (server/archivio.js): si aprono, e la prima volta si
// migrano dai JSON, prima dei moduli che ci leggono dentro.
apriArchivio(CACHE_DIR);

// Il radar riceve gli attrezzi del server invece di duplicarli: trpcBatch
// porta con sé retry, chunking e rate control già tarati. Va dopo la
// definizione di readCache/writeCache e prima di qualunque poll.
// `apiToken`/`trpcUpstream` sono per il solo segnale finanziamento: le
// transazioni vogliono la chiave, e non basta quella del Worker (401).
// Vengono passate per riferimento tardivo perché WARERA_API_TOKEN e
// TRPC_UPSTREAM sono dichiarati più in basso, insieme alla route /trpc.
initProxyIndex({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, writeCache,
  // WarEra+ storico politico: i governi che il radar scarica ogni 6 ore
  // finiscono anche nell'archivio dei governi, senza una chiamata in piu'.
  onGovernments: (countries, results) => recordGovernments(countries, results),
  get apiToken() { return WARERA_API_TOKEN; },
  get trpcUpstream() { return TRPC_UPSTREAM; },
});

// Stesso trattamento per l'archivio battaglie: riceve trpcBatch (con retry,
// chunking e rate control gia' tarati) invece di rifarsi il suo.
initBattleArchive({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, writeCache,
  // WarEra+: /war-flows incrocia l'archivio dei contratti con mu-directory
  // (1 MB): parsato una volta per versione invece che a ogni richiesta.
  readCacheShared,
});

// Danni per unita': classifiche pubbliche (api6, niente chiave), e la rotta
// legge con readCacheShared come le altre.
initMuBattleDamage({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, readCacheShared, writeCache,
});

// Prezzi: gli bastano trpcBatch (la procedura e' pubblica, niente chiave)
// e i due attrezzi della cache.
initPriceHistory({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, writeCache,
});

// La giornata storica: solo cache, nessuna chiamata.
initDayHistory({ readCache });

// La popolazione nel tempo: solo cache (countries + ticker-history), nessuna chiamata.
initPopulationHistory({ readCache, writeCache });

// Soldi negli ordini: richieste pubbliche (libro ordini), la mappa
// utente -> nazione che il giro dei cittadini tiene gia', e i tesori giorno
// per giorno da dayHistory.
initOrderMoney({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, readCacheShared, writeCache, treasuryByDay,
});

// Ricchezza per categoria: getUserById e' pubblica (trpcBatch, niente
// chiave), l'archivio e' un sqlite nella cartella della cache, e i soldi negli
// ordini per compratore vengono dalla memoria di orderMoney.
// Classifiche intere: con la chiave (useWorker), una pagina alla volta.
initFullRanking({ trpcBatch: (...args) => trpcBatch(...args) });
startFullRankingLoop();

initPlayerParts({
  trpcBatch: (...args) => trpcBatch(...args),
  fullRanking: (type, opts) => getFullRanking(type, opts),
  readCache, writeCache, cacheDir: CACHE_DIR,
  ordersByUser: () => orderMoneyByUser(),
});

// Ricchezza dei cittadini: legge il censimento e l'archivio qui sopra.
initCitizenWealth({
  readCache, writeCache, readCacheShared,
  get citizensFile() { return CITIZENS_FILE; },
  get usersFile() { return MU_USER_COUNTRIES_FILE; },
  lastPartsDay, iteratePartsDay,
});

// Articoli: elenco pubblico su api6, nomi degli autori con la chiave.
initArticles({ cacheDir: CACHE_DIR, trpcBatch: (...args) => trpcBatch(...args) });

// Mercato dell'equipaggiamento: gameConfig pubblica via trpcBatch, le
// transazioni con la chiave del VPS (come i bonifici), archivio sqlite.
initGearMarket({
  trpcBatch: (...args) => trpcBatch(...args),
  cacheDir: CACHE_DIR,
  get apiToken() { return WARERA_API_TOKEN; },
  get trpcUpstream() { return TRPC_UPSTREAM; },
});

// Tornei: richieste pubbliche. In cache le fotografie della classifica
// settimanale (weekly-snaps/), il danno delle partite finite e il registro
// delle previsioni (vedi server/tournament.js).
initTournament({ trpcBatch: (...args) => trpcBatch(...args), fullRanking: (type, opts) => getFullRanking(type, opts), readCacheShared, readCache, writeCache, cacheDir: CACHE_DIR });

// I trasferimenti: solo cache. La fotografia gliela passa pollCitizens.
initCitizenMoves({ readCache, writeCache });

// Storico politico: solo cache. I partiti glieli passa pollParties, i
// governi il radar dei proxy.
initPoliticalHistory({ readCache, readCacheShared, writeCache });

// Lavoro e tasse: legge soltanto, non scrive niente.
initLabourHistory({ readCache });

// Registro eventi: pubblico su api6, nessuna chiave. Getter per riferimento
// tardivo come sotto (API_BASE_URL e' dichiarata piu' in basso).
initAllianceHistory({ readCache, writeCache, get apiBase() { return API_BASE_URL; } });

initMoneyTransfers({
  readCache, writeCache,
  // Come proxyIndex: le transazioni vogliono la chiave del VPS, e non
  // basta quella del Worker (401 verificato). Getter per riferimento
  // tardivo, le costanti sono dichiarate piu' in basso.
  get apiToken() { return WARERA_API_TOKEN; },
  get trpcUpstream() { return TRPC_UPSTREAM; },
});

// Donazioni: transazioni con la chiave del VPS (come i bonifici), archivio
// sqlite su disco; per classificare legge le cache mu-directory, countries e
// mu-user-countries.
initDonations({
  cacheDir: CACHE_DIR, readCache, readCacheShared,
  get apiToken() { return WARERA_API_TOKEN; },
  get trpcUpstream() { return TRPC_UPSTREAM; },
});

// La timeline riceve trpcBatch per la sola gameConfig (una chiamata ogni 6
// ore, per le durate della pillola): il danno lo campiona dalla cache
// `countries` e le pillole gliele passa il loop dei cittadini.
initDamageTimeline({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, writeCache,
});

// Andamento battaglie: riceve anche fetchActiveBattles (paginazione con la
// chiave del server, stessa di pollBattles) invece di rifarsela.
// Gli ordini nazionali (battleOrders.js) si leggono dallo STESSO elenco, un
// giro al minuto, senza una richiesta in più: per questo lo osservano qui.
initBattleOrders({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, writeCache,
});
initBattleNations({
  trpcBatch: (...args) => trpcBatch(...args),
  readCacheShared,
  // Getter: MU_USER_COUNTRIES_FILE è dichiarata più in basso (TDZ).
  get userCountriesFile() { return MU_USER_COUNTRIES_FILE; },
});
initBattleLoot({
  trpcBatch: (...args) => trpcBatch(...args),
  readActiveBattles: () => readCacheShared('battles', { data: [] }).data,
});
initBattleTimeline({
  trpcBatch: (...args) => trpcBatch(...args),
  fetchActiveBattles: async () => {
    const battles = await fetchActiveBattles();
    observeBattleOrders(battles);
    return battles;
  },
  readCache, writeCache,
});

// Censimento aziende: trpcBatch (le statistiche di lavoro vogliono la
// chiave, quindi passano da useWorker = api2 col token del server) e il
// nome del file del censimento cittadini, da cui prende i proprietari.
// Getter per riferimento tardivo: CITIZENS_FILE e' dichiarata piu' in basso.
initCompanyCensus({
  trpcBatch: (...args) => trpcBatch(...args),
  readCache, writeCache,
  get citizensFile() { return CITIZENS_FILE; },
});

// ---------------------------------------------------------------------------
// FETCH dirette (non batch): stessi endpoint del tool
// ---------------------------------------------------------------------------
async function fetchCountries() {
  const res = await fetch(`${API_BASE_URL}/trpc/country.getAllCountries`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchMap() {
  const res = await fetch(`${API_BASE_URL}/trpc/map.getMapData`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function fetchRegionsObject() {
  const res = await fetch(`${API_BASE_URL}/trpc/region.getRegionsObject`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

// Paginata, tramite Worker (stessa logica di battleHeatmap.js:fetchActiveBattles)
async function fetchActiveBattles() {
  const all = [];
  let cursor;
  let guard = 0;
  do {
    const input = { isActive: true, limit: 100, ...(cursor ? { cursor } : {}) };
    const url = `${PRIVILEGED_API_BASE}/trpc/battle.getBattles?input=${encodeURIComponent(JSON.stringify(input))}`;
    const res = await privilegedFetch(url);
    // WarEra+: un 429 alla PRIMA pagina non e' "nessuna battaglia": prima
    // si usciva col vettore vuoto e pollBattles lo scriveva in cache, e la
    // mappa di tutti restava senza battaglie. Senza niente in mano si lancia,
    // cosi' resta valida l'ultima lista buona (regola in testa ai poll).
    if (res.status === 429) {
      if (!all.length) throw new Error('battle.getBattles: 429 alla prima pagina');
      console.warn('battle.getBattles: 429, mi fermo con quello che ho'); break;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const items = data?.result?.data?.items || data?.items || [];
    all.push(...items);
    cursor = data?.result?.data?.nextCursor || data?.nextCursor || null;
    guard++;
  } while (cursor && guard < 20);
  return all;
}

// ---------------------------------------------------------------------------
// POLL: ognuna aggiorna la propria fetta di cache. Se una fallisce, resta
// valida l'ultima versione salvata su disco (nessun endpoint torna vuoto
// per un errore temporaneo).
// ---------------------------------------------------------------------------
async function pollCountries() {
  try {
    const data = await fetchCountries();
    writeCache('countries', { fetchedAt: Date.now(), data });
    console.log('[poll] countries aggiornato');
  } catch (err) { console.error('[poll] countries fallito:', err.message); }
}

async function pollMap() {
  try {
    const data = await fetchMap();
    writeCache('map', { fetchedAt: Date.now(), data });
    console.log('[poll] map aggiornato');
  } catch (err) { console.error('[poll] map fallito:', err.message); }
}

// Cambia raramente (confini/regioni), poll poco frequente. WarEra+: ora fa
// ANCHE il lavoro per la time machine (vedi updateRegionHistory sotto) — le
// due cose condividono lo stesso identico dato appena scaricato, non ha
// senso rifare la fetch due volte per due scopi diversi.
async function pollRegionsObject() {
  try {
    const data = await fetchRegionsObject();
    writeCache('regions', { fetchedAt: Date.now(), data });
    console.log('[poll] regions aggiornato');
    updateRegionHistory(data);
  } catch (err) { console.error('[poll] regions fallito:', err.message); }
}

// Dipende dalle nazioni già in cache (per gli allianceId da interrogare)
async function pollAlliances() {
  try {
    const countriesCache = readCache('countries', null);
    const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
    const allianceIds = [...new Set(countries.map(n => n.allianceId).filter(Boolean))];
    if (!allianceIds.length) { console.log('[poll] alliances: nessuna nazione in cache ancora, salto'); return; }

    const calls = allianceIds.map(id => ['alliance.getById', { allianceId: id }]);
    const results = await trpcBatch(calls);
    // WarEra+: un chunk 429-ato torna `null` per ogni call — si tiene il
    // dato del giro prima invece di far sparire l'alleanza (stesso fix di
    // pollParties/pollElections).
    const prevAll = new Map((readCache('alliances', { data: [] }).data || []).map(a => [a.allianceId, a.data]));
    const alliances = allianceIds.map((id, i) => ({ allianceId: id, data: results[i] || prevAll.get(id) })).filter(a => a.data);
    writeCache('alliances', { fetchedAt: Date.now(), data: alliances });
    console.log(`[poll] alliances aggiornato (${alliances.length})`);
  } catch (err) { console.error('[poll] alliances fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// PARTITI POLITICI (pollParties) — stesso principio di pollAlliances:
// prima Political View (src/political/api.js) e il grafico Parlamento nel
// pannello nazione (src/panel/parliamentChart.js) chiamavano
// party.getManyPaginated/party.getById via Worker da OGNI browser, a ogni
// apertura. Qui un solo giro condiviso: 1) lista partiti per nazione
// (discovery, come election.getElections), 2) dettaglio pieno per ogni
// partito scoperto (nome/leader/iscritti), in un solo batch per TUTTI i
// partiti conosciuti — non uno per nazione.
// ═══════════════════════════════════════════════════════════════════════
async function pollParties() {
  try {
    const countriesCache = readCache('countries', null);
    const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
    if (!countries.length) { console.log('[poll] parties: nessuna nazione in cache ancora, salto'); return; }

    // 1) lista per nazione — stesso dato che oggi Political scarica live
    //    per ogni nazione visitata (party.getManyPaginated).
    const listCalls = countries.map(n => ['party.getManyPaginated', { countryId: n._id, page: 1, limit: 100 }]);
    const listResults = await trpcBatch(listCalls, { useWorker: true });

    // WarEra+: stesso fix di pollElections — un chunk 429-ato ritorna `null`
    // per ogni call al suo interno; senza questo fallback quelle nazioni
    // perdevano i partiti già noti ad ogni giro sfortunato (byCountry
    // riscritto per intero). Su fallimento si tiene il dato del giro precedente.
    const prevByCountry = readCache('parties-by-country', { data: {} }).data || {};
    const byCountry = {};
    const allPartyIds = new Set();
    countries.forEach((n, i) => {
      const raw = listResults[i];
      const items = Array.isArray(raw) ? raw : (raw?.items || raw?.docs || raw?.results || raw?.data || (raw == null ? (prevByCountry[n._id] || []) : []));
      byCountry[n._id] = items;
      items.forEach(p => { const id = p._id || p.id; if (id) allPartyIds.add(id); });
    });
    writeCache('parties-by-country', { fetchedAt: Date.now(), data: byCountry });

    // 2) dettaglio pieno, un solo batch per tutti i partiti scoperti sopra
    //    (party.getById) — trpcBatch chunka automaticamente oltre MAX_BATCH.
    // WarEra+: idem, un chunk 429-ato non deve far sparire dal risultato
    // finale i partiti di cui avevamo già il dettaglio da un giro precedente.
    const prevDetail = readCache('parties-detail', { data: [] }).data || [];
    const prevDetailById = new Map(prevDetail.map(p => [p.partyId, p.data]));
    const ids = [...allPartyIds];
    const detailCalls = ids.map(id => ['party.getById', { partyId: id }]);
    const detailResults = ids.length ? await trpcBatch(detailCalls, { useWorker: true }) : [];
    const parties = ids
      .map((id, i) => ({ partyId: id, data: detailResults[i] || prevDetailById.get(id) }))
      .filter(p => p.data);
    writeCache('parties-detail', { fetchedAt: Date.now(), data: parties });

    // WarEra+ storico politico: iscritti nel tempo e cambi di casacca, dallo
    // stesso array appena scritto. Non deve poter far fallire il poll.
    try { recordParties(parties); }
    catch (err) { console.error('[political-history] registrazione partiti fallita:', err.message); }

    console.log(`[poll] parties aggiornato (${countries.length} nazioni, ${parties.length}/${ids.length} partiti)`);
  } catch (err) { console.error('[poll] parties fallito:', err.message); }
}

// Diplomazia (sworn enemy + patti difensivi) per ogni nazione. WarEra+: ora
// alimenta ANCHE il ticker server-side (vedi pollTickerEvents sotto),
// chiamata subito dopo aver scritto la cache — stesso identico dato, un
// solo giro di fetch per entrambi gli scopi.
async function pollDiplomacy() {
  try {
    const countriesCache = readCache('countries', null);
    const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
    if (!countries.length) { console.log('[poll] diplomacy: nessuna nazione in cache ancora, salto'); return; }

    const calls = countries.map(n => ['countryDiplomacy.getByCountry', { countryId: n._id }]);
    const results = await trpcBatch(calls);
    // WarEra+: come pollAlliances — senza questo un 429 su un chunk
    // toglieva quelle nazioni dalla cache, e pollTickerEvents qui sotto
    // leggeva la differenza col giro prima come patti sciolti e guerre
    // finite (e al giro dopo come patti e guerre nuove): notizie inventate.
    const prevDip = new Map((readCache('diplomacy', { data: [] }).data || []).map(d => [d.countryId, d.data]));
    const diplomacy = countries.map((n, i) => ({ countryId: n._id, data: results[i] || prevDip.get(n._id) })).filter(d => d.data);
    writeCache('diplomacy', { fetchedAt: Date.now(), data: diplomacy });
    console.log(`[poll] diplomacy aggiornato (${diplomacy.length})`);

    pollTickerEvents(countries, diplomacy);
    // Dopo il ticker: al primo scatto la ricostruzione legge anche gli eventi di questo giro.
    snapshotPopulation(countries);
  } catch (err) { console.error('[poll] diplomacy fallito:', err.message); }
}

// Battaglie attive + dettagli regione di ciascuna (stesso giro, dati coerenti fra loro)
async function pollBattles() {
  try {
    const battles = await fetchActiveBattles();
    writeCache('battles', { fetchedAt: Date.now(), data: battles });

    // WarEra+ FIX: una battaglia non ha MAI un campo `regionId` in cima —
    // verificato dal vivo contro l'API reale (stesso bug, stessa causa, già
    // corretto lato client in src/diplomacy/battleHeatmap.js: l'id regione
    // sta solo dentro defender.region/attacker.region). Prima di questa
    // correzione regionIds era sempre vuoto, quindi /battle-regions non
    // veniva MAI scritto e restava per sempre {fetchedAt:null,data:[]}.
    const regionIds = [...new Set(
      battles.map(b => b.defender?.region || b.attacker?.region).filter(Boolean)
    )];
    if (regionIds.length) {
      const calls = regionIds.map(id => ['region.getById', { regionId: id }]);
      const results = await trpcBatch(calls);
      const regionDetails = regionIds.map((id, i) => ({ regionId: id, data: results[i] })).filter(r => r.data);
      writeCache('battle-regions', { fetchedAt: Date.now(), data: regionDetails });
    }
    console.log(`[poll] battles aggiornato (${battles.length} attive)`);
  } catch (err) { console.error('[poll] battles fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// UNITÀ MILITARI (pollMuDirectory) — solo la DIRECTORY, non i dettagli.
//
// Verificato dal vivo prima di scrivere questo blocco (mu.getManyPaginated,
// mu.getById, ranking.getRanking sugli endpoint reali):
//
//   · paginazione a CURSORE come battle.getBattles ({items, nextCursor}),
//     non a pagina come party.getManyPaginated. Oggi 1379 MU = 14 pagine
//     da 100.
//   · ogni item della lista è GIÀ l'oggetto completo: `mu.getById` non
//     aggiunge un solo campo rispetto a quello che la lista restituisce.
//     Comprese le `rankings` (muWeeklyDamages/muDamages/muTerrain/
//     muWealth/muBounty/muReputation, ognuna {value, rank, tier}) — le
//     classifiche del client si calcolano da qui, senza mai chiamare
//     ranking.getRanking.
//   · `members` è un array di userId (niente nome/avatar): il client li
//     risolve con user.getUserLite quando apre UNA unità, non qui.
//
// PROIEZIONE: l'elenco grezzo pesa 2,0 MB (555 KB gzip) e i 16k userId dei
// membri sono i tre quarti del peso — inutili in una lista che mostra solo
// "quanti membri". Si scrive quindi una versione ridotta (557 KB, ~140 KB
// gzip con la compressione già attiva su questo server): i campi che
// servono a cercare, ordinare e disegnare le card, più le rankings.
//
// Il DETTAGLIO di una singola MU resta client-side on-demand (mu.getById
// diretto, vedi src/mu/api.js): i membri entrano/escono di continuo, e
// tenerne una copia server per ~1400 unità di cui l'utente ne apre due
// sarebbe spreco di poll e di dato vecchio.
// ═══════════════════════════════════════════════════════════════════════
const MU_RANKING_TYPES = ['muWeeklyDamages', 'muDamages', 'muTerrain', 'muWealth', 'muBounty', 'muReputation'];

async function fetchAllMus() {
  const all = [];
  let cursor;
  let guard = 0;
  do {
    const input = { limit: 100, ...(cursor ? { cursor } : {}) };
    const url = `${PRIVILEGED_API_BASE}/trpc/mu.getManyPaginated?input=${encodeURIComponent(JSON.stringify(input))}`;
    const res = await privilegedFetch(url);
    if (res.status === 429) { console.warn('mu.getManyPaginated: 429, mi fermo con quello che ho'); break; }
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const items = data?.result?.data?.items || data?.items || [];
    all.push(...items);
    cursor = data?.result?.data?.nextCursor || data?.nextCursor || null;
    guard++;
  } while (cursor && guard < 100); // 14 pagine oggi: guard largo, le MU crescono
  return all;
}

function leanMu(m) {
  const out = {
    _id: m._id,
    name: m.name,
    country: m.country,
    region: m.region,
    memberCount: Array.isArray(m.members) ? m.members.length : 0,
    level: m.leveling?.level ?? 1,
    monthlyDamages: m.leveling?.monthlyDamages ?? 0,
    reputation: m.mercenaryReputation ?? 0,
    createdAt: m.createdAt,
  };
  if (m.avatarUrl) out.avatarUrl = m.avatarUrl;
  // WarEra+ v0.28.3: tipo dell'unita'. Assente = Paramilitare (il default,
  // 1.664 unita' su 1.743 il 2026-11-17); 'stateArmy' porta la nazione che
  // la sponsorizza e le paga il petrolio del quartier generale;
  // 'privateMercenary' e' la mercenaria privata.
  if (m.type) out.type = m.type;
  if (m.sponsorCountry) out.sponsorCountry = m.sponsorCountry;
  if (m.activeUpgradeLevels?.headquarters) out.hq = m.activeUpgradeLevels.headquarters;
  const rankings = {};
  for (const type of MU_RANKING_TYPES) {
    const r = m.rankings?.[type];
    if (r) rankings[type] = { value: r.value, rank: r.rank, tier: r.tier };
  }
  if (Object.keys(rankings).length) out.rankings = rankings;
  return out;
}

// ── Nazionalità "de facto" ────────────────────────────────────────────
// Una MU è registrata sotto una nazione (campo `country`) ma i suoi membri
// possono essere in maggioranza di un'altra: in quel caso, di fatto, è di
// quell'altra. Per saperlo serve la nazione di OGNI membro, e l'unica fonte
// è `user.getUserLite` — un utente per chiamata, ~4,3 KB di risposta a
// testa, 16k membri in totale: risolverli tutti ad ogni giro sarebbe ~65 MB
// ogni 30 minuti, fuori discussione.
//
// La nazione di un utente però cambia raramente: si tiene quindi una mappa
// PERSISTENTE userId → [countryId, quando l'abbiamo chiesto, stile di gioco,
// ultimo reset skill noto] (mu-user-countries.json).
//
// Lo STILE DI GIOCO ('w' guerra / 'e' economia / 'm' misto / 'u' nessun
// punto speso) esce dalla STESSA risposta user.getUserLite già scaricata per
// la nazione: vedi classifyPlaystyle. Non costa quindi una sola chiamata in
// più — è il motivo per cui sta qui dentro e non in un poll suo.
//
// QUANDO ricontrollare un utente: tutti entro REFRESH_WINDOW_MS, a fette,
// i più in ritardo prima (`windowShare` più sotto) — scaricare l'intero
// pool in un giro solo farebbe un picco invece di un flusso.
//
// Qui c'era una scorciatoia, tolta il 2026-08-27: il gioco impone 7 giorni
// di cooldown fra due reset delle skill (gameConfig.getGameConfig().user.
// resetSkillDaysCooldown = 7), quindi chi ha resettato da poco NON PUÒ aver
// cambiato stile e si saltava del tutto. Vero per lo stile, falso per il
// resto: la stessa voce porta anche le statistiche del cittadino, che
// cambiano ogni ora. Vedi il ⚠️ dentro pollMuDirectory.
//
// Ancora incompleta, la composizione esce parziale, non sbagliata: si
// riporta anche `known` (quanti membri sono stati risolti) così il client
// sa quanto pesa il dato.
//
// La mappa viene potata ad ogni giro ai soli utenti che sono membri di
// qualche MU adesso: senza potatura crescerebbe per sempre.
const MU_USER_COUNTRIES_FILE = 'mu-user-countries';
// Ogni utente viene ricontrollato entro questa finestra. Due ore, non un
// giorno: quello che interessa non è solo l'AGGREGATO per nazione, cioè
// accorgersi che venti persone hanno spostato le skill sulla guerra mentre
// sta succedendo, non il giorno dopo. Con 24h, chi apriva il tool alle 16
// poteva vedere ancora la fotografia delle 15 del giorno prima.
//
// ⚠️ 2026-09-29: un'ora, e a RITMO FISSO. Prima la finestra era di due ore
// e ogni giro prendeva un quarto dei soli utenti GIÀ scaduti: chi scadeva
// aspettava in coda altri giri, e nei fatti un cittadino veniva riletto
// ogni 3-3,5 ore (misurato sull'Italia: mediana 66 min, p90 186, max 216).
// Con le pillole si vedeva: spywarera contava 109 italiani in buff, noi 69
// — le pillole prese nelle ultime ore non erano ancora state lette.
// Adesso ogni giro rilegge i più vecchi, metà della popolazione alla volta,
// scaduti o no: nessuno aspetta in coda e l'età massima di una lettura è
// una finestra. Costo: ~9.600 getUserLite ogni 30 minuti, cioè ~96 chunk
// in una trentina di secondi (~200 richieste/min di picco, stessa misura
// del commento su MU_USER_LOOKUP_BUDGET), a :12/:42 dove non gira altro.
const REFRESH_WINDOW_MS = 60 * 60 * 1000;
const REFRESH_CYCLES_PER_WINDOW = 2;                 // pollMuDirectory gira ogni 30 min: 2 giri in un'ora
// Tetto di sicurezza per giro — NON il vero limitatore: quello è `dailyShare`
// più sotto, che spalma il refresh dei "liberi" sui 48 giri del giorno a
// prescindere da questo numero. Questo tetto entra in gioco solo quando
// `unknown` (nuovi membri o voci da migrare) è grande — cold start dopo un
// deploy, o l'aggiunta di un campo come questo stesso `lastSkillsResetAt`.
//
// Misurato dal vivo contro il Worker (stesso client di trpcBatch, chunk da
// 100 come sempre): ~286ms a chunk. Risolvere l'INTERA popolazione di oggi
// (16.122 membri, 162 chunk) richiederebbe ~46s e ~210 richieste/min,
// comodamente sotto il limite di 500/min del Worker — e pollMuDirectory
// gira a :12/:42, minuti in cui nessun altro poll (battles, elections,
// parties: vedi i cron.schedule più sotto) tocca il Worker. Il tetto è
// quindi fissato ben sopra la popolazione reale: non deve mai essere lui
// a rallentare una migrazione o un primo riempimento.
const MU_USER_LOOKUP_BUDGET = 20000;

// ── Stile di gioco: guerra / economia ─────────────────────────────────
// Ogni skill dell'utente è un oggetto { level, value, weapon, equipment,
// total, ... }. Conta SOLO `level`: è l'unica parte che il giocatore ha
// scelto. `value`/`total` includono la base che hanno tutti (esempio reale:
// criticalDamages vale 100 anche con level 0), le armi, l'equipaggiamento e
// la percentuale da grado militare — usarli farebbe risultare guerriero
// chiunque abbia raccolto un fucile.
//
// I livelli non costano uguale: portare una skill a livello n costa
// n(n+1)/2 punti cumulati. Verificato su 900 utenti campionati dalle
// classifiche (ricchezza, danni, livello, territorio, casse): la somma dei
// costi su tutte le skill coincide con leveling.spentSkillPoints per 900 su
// 900. Contare i livelli invece dei punti sovrastimerebbe le skill basse
// (livello 8 costa 36 punti, livello 2 ne costa 3).
//
// Le skill neutre (energy/health/hunger) restano fuori: le prende chiunque
// (15% dei punti in mediana) e includerle schiaccerebbe solo l'indice verso
// il centro.
//
// Soglie 0,3 / 0,7: la distribuzione dell'indice è nettamente bimodale —
// sui 900 campionati, 682 stanno sopra 0,8 o sotto 0,2, e la fascia centrale
// è il 5%. Controllo che l'indice descriva il gioco reale e non se stesso:
// chi sta sopra 0,7 ha danni mediani 47,3M contro 20,1M, chi sta sotto 0,3
// ha ricchezza mediana 40.070 contro 25.560 (danni e ricchezza non entrano
// nel calcolo, sono due misure indipendenti).
const WAR_SKILLS = ['attack', 'criticalChance', 'criticalDamages', 'armor', 'precision', 'dodge', 'lootChance'];
// v0.27: Leadership prende il posto di Imprenditoria (vedi src/mu/playstyle.js).
const ECO_SKILLS = ['companies', 'entrepreneurship', 'leadership', 'production', 'management'];
const skillCost = n => (n * (n + 1)) / 2;

/** 'w' | 'e' | 'm' | 'u' — una lettera sola perché finisce in 16k voci di
 *  un file che viene riletto e riscritto ad ogni poll. */
function classifyPlaystyle(user) {
  // WarEra+ 2026-11-08: senza `skills` lo stile NON si sa — non è "nessun
  // punto speso". Dal 7 novembre `user.getUserLite` non le porta più, e
  // per un giorno ogni giocatore riletto è diventato 'u'. null = tieni
  // quello di prima (vedi pollMuDirectory).
  if (!user?.skills) return null;
  // `level` dal 7 novembre NON contiene più il livello regalato dal
  // prestigio (sta in `skills.<x>.prestige`): sono i soli punti spesi,
  // che è proprio quello che questo indice vuole misurare.
  const pts = key => skillCost(user?.skills?.[key]?.level || 0);
  const war = WAR_SKILLS.reduce((s, k) => s + pts(k), 0);
  const eco = ECO_SKILLS.reduce((s, k) => s + pts(k), 0);
  if (war + eco === 0) return 'u'; // nessun punto speso: indeciso, non neutrale
  const index = war / (war + eco);
  if (index >= 0.7) return 'w';
  if (index <= 0.3) return 'e';
  return 'm';
}

/* WarEra+ 2026-12-24 — GUERRA / ECO / LEVELING. Sotto il livello 20 quasi
   nessuno ha una build da guerra (sotto il 5 l'87% non ha speso punti, fra il
   5 e il 19 due terzi o più sono eco), e un giocatore su tre è lì sotto: la
   quota di guerra di un'alleanza diceva soprattutto quanti nuovi giocatori
   aveva (P.A.S.T.A. 28%, dal 20 in su 54%). I conteggi dal 20 in su viaggiano
   ACCANTO a quelli di prima, che il client già pubblicato continua a leggere:
     g20: [war, eco, mixed, undecided]   solo dal livello 20 in su
   Chi è in leveling è `known` meno la somma di g20. Il client li converte in
   src/mu/playstyle.js (fromServer): la soglia sta anche lì, chi la cambia la
   cambia in tutti e due i posti. Il prestigio AZZERA il livello: chi l'ha
   fatto conta sempre fra i 20+. */
const BUILD_LEVEL = 20;
const PS_IDX = { w: 0, e: 1, m: 2, u: 3 };
/** @param st la riga di citizenStats (livello in [2], prestigio in [10]) */
const isGrown = st => (st?.[2] || 0) >= BUILD_LEVEL || (st?.[10] || 0) > 0;
function addG20(row, entry) {
  if (isGrown(entry?.[4])) row.g20[PS_IDX[entry[2]] ?? 3]++;
}

/** Conteggio degli stili fra i membri di una MU. `known` è su quanti membri
 *  è calcolato: finché la mappa utenti si riempie, il totale non torna con
 *  memberCount, e il client deve poterlo dire. */
function muPlaystyle(members, userCountries) {
  const out = { war: 0, eco: 0, mixed: 0, undecided: 0, known: 0, g20: [0, 0, 0, 0] };
  for (const id of members || []) {
    const mode = userCountries[id]?.[2];
    if (!mode) continue;
    out.known++;
    addG20(out, userCountries[id]);
    if (mode === 'w') out.war++;
    else if (mode === 'e') out.eco++;
    else if (mode === 'm') out.mixed++;
    else out.undecided++;
  }
  return out;
}

/** Stessa scomposizione ma per NAZIONE, sui cittadini che militano in una
 *  unità militare. È l'unico insieme di utenti di cui conosciamo le skill:
 *  WarEra non espone un elenco dei cittadini di un paese, quindi questo NON
 *  è un censimento della popolazione — è un campione (i tesserati), e come
 *  tale va etichettato nell'interfaccia. */

// ── Storico degli aggregati per nazione ───────────────────────────────
// Serve a rispondere a "quanti cittadini sono passati alla guerra da ieri?",
// che è la domanda vera dietro il concetto di nazione in "war mode": una
// nazione può avere battaglie ovunque e restare economica (l'Italia, con
// battaglie in corso, ha comunque la maggioranza dei cittadini sull'economia),
// quindi lo stato di guerra non si legge dalle guerre ma da dove la gente
// mette i punti abilità.
//
// Costa ZERO chiamate: playstyleByCountry() gira già ad ogni poll sulla
// mappa che abbiamo in RAM. L'unica aggiunta è non buttare via il valore
// precedente.
//
// Si scrive una riga solo quando i numeri di quella nazione CAMBIANO
// davvero (delta encoding): la maggior parte delle nazioni resta ferma per
// giri interi, e salvare 48 fotografie identiche al giorno per 151 nazioni
// gonfierebbe il file senza aggiungere informazione.
const MU_PLAYSTYLE_HISTORY_FILE = 'mu-playstyle-history';
// 90 giorni dal 2026-10-29 (erano 30), per il grafico "Giocatori nel tempo"
// della scheda nazione. ⚠️ Non recupera il passato: i giorni già potati non
// tornano, la serie si allunga di un giorno al giorno fino a novanta.
const PLAYSTYLE_HISTORY_RETENTION_MS = 90 * 24 * 60 * 60 * 1000; // 90 giorni
// Tetto ai `countryIds` di /mu-playstyle-history: il blocco piu' grande in
// gioco ha poche decine di nazioni, il limite e' solo per non far costruire a
// una richiesta arbitraria una risposta arbitrariamente grande.
const MU_PLAYSTYLE_HISTORY_MAX_IDS = 60;

/** Aggiunge allo storico le nazioni i cui conteggi sono cambiati rispetto
 *  all'ultimo campione salvato. Formato compatto per nazione:
 *  [ts, war, eco, mixed, undecided, known, war20, eco20, mixed20, undecided20].
 *  Le ultime quattro dal 2026-12-24 (vedi g20 qui sopra); le righe di prima ne
 *  hanno sei e il client nuovo le salta, perché misurano un'altra cosa. */
// WarEra+ 2026-11-08: dal 7 novembre ~15:20 UTC (aggiornamento del gioco)
// `getUserLite` non porta più le skills e ogni giocatore riletto finiva
// "indeciso": i campioni da allora fino a un giro completo dopo il deploy
// che passa a getUserById (REFRESH_WINDOW_MS, più margine) raccontano un
// crollo che nel gioco non c'è stato. Si tolgono. Il guardiano sulla data
// di avvio fa sì che un riavvio qualunque, più avanti, non tocchi niente.
const SERVER_STARTED_AT = Date.now();
const PLAYSTYLE_GAP_FROM = Date.UTC(2026, 10, 7, 15, 0);
const PLAYSTYLE_GAP_TO = SERVER_STARTED_AT < Date.UTC(2026, 10, 12)
  ? SERVER_STARTED_AT + REFRESH_WINDOW_MS + 15 * 60 * 1000 : 0;

/** Le righe rilette dai backup (server/import/stileDaiBackup.js), infilate nello
 *  storico una volta sola: poi il file si rinomina. Lo fa il server e non lo
 *  script perché lo storico lo riscrive ogni mezz'ora, e in due si
 *  sovrascriverebbero. */
function mergePlaystyleBackfill(history) {
  const file = path.join(CACHE_DIR, 'playstyle-g20-backfill.json');
  if (!fs.existsSync(file)) return;
  try {
    const { data } = JSON.parse(fs.readFileSync(file, 'utf8'));
    let n = 0;
    for (const [countryId, rows] of Object.entries(data || {})) {
      const series = history[countryId] || (history[countryId] = []);
      // Una riga vecchia (senza livello) allo stesso istante si SOSTITUISCE: il
      // backup porta l'ora del giro, la stessa della riga che quel giro scrisse.
      // Saltarla toglieva giorni proprio alle nazioni che cambiano a ogni giro,
      // e nella somma di un'alleanza compariva un crollo mai avvenuto.
      const at = new Map(series.map((r, i) => [r[0], i]));
      for (const row of rows) {
        if (!Array.isArray(row) || row.length !== 10) continue;
        const i = at.get(row[0]);
        if (i == null) series.push(row);
        else if (series[i].length < 10) series[i] = row;
        else continue;
        n++;
      }
      series.sort((a, b) => a[0] - b[0]);
    }
    fs.renameSync(file, file + '.fatto');
    console.log(`[playstyle] storico dal livello 20: ${n} righe rilette dai backup`);
  } catch (err) {
    console.warn('[playstyle] recupero dai backup non riuscito:', err.message);
  }
}

function appendPlaystyleHistory(byCountry, now) {
  const history = readCache(MU_PLAYSTYLE_HISTORY_FILE, { data: {} }).data || {};
  const cutoff = now - PLAYSTYLE_HISTORY_RETENTION_MS;
  let changed = 0;
  mergePlaystyleBackfill(history);
  if (now < PLAYSTYLE_GAP_TO) return 0;   // stile ancora in ricostruzione: non si scrive
  if (PLAYSTYLE_GAP_TO) {
    for (const [countryId, series] of Object.entries(history)) {
      const kept = series.filter(row => row[0] < PLAYSTYLE_GAP_FROM || row[0] >= PLAYSTYLE_GAP_TO);
      if (kept.length && kept.length !== series.length) history[countryId] = kept;
    }
  }

  for (const [countryId, c] of Object.entries(byCountry)) {
    const series = history[countryId] || (history[countryId] = []);
    const last = series[series.length - 1];
    const sameAsLast = last
      && last[1] === c.war && last[2] === c.eco
      && last[3] === c.mixed && last[4] === c.undecided && last[5] === c.known
      && c.g20.every((v, i) => last[6 + i] === v);
    if (sameAsLast) continue;
    series.push([now, c.war, c.eco, c.mixed, c.undecided, c.known, ...c.g20]);
    changed++;
  }

  // Potatura per ritenzione, tenendo però SEMPRE l'ultimo campione di ogni
  // nazione: se una nazione non cambia da più di 90 giorni, buttare via
  // tutta la sua serie la farebbe sparire dallo storico invece di dire
  // "ferma da un mese".
  // Si tiene anche l'ULTIMA riga prima del taglio (2026-10-29): è il valore
  // in vigore all'inizio della finestra. Senza, una nazione che cambia di
  // rado partiva "da dopo": il grafico della scheda nazione dichiarava una
  // copertura più corta del vero, e la somma di un'alleanza vedeva comparire
  // le nazioni una alla volta come salti che nel gioco non sono mai avvenuti.
  for (const [countryId, series] of Object.entries(history)) {
    const first = series.findIndex(row => row[0] >= cutoff);
    history[countryId] = first === -1 ? series.slice(-1) : series.slice(Math.max(0, first - 1));
  }

  writeCache(MU_PLAYSTYLE_HISTORY_FILE, { fetchedAt: now, data: history }, { compact: true });
  return changed;
}

function playstyleByCountry(userCountries, censusMap, counts) {
  const byCountry = {};
  const row = (country) => byCountry[country]
    || (byCountry[country] = { war: 0, eco: 0, mixed: 0, undecided: 0, known: 0, total: counts?.[country] ?? null, g20: [0, 0, 0, 0] });

  // Con il censimento la nazione di un utente è quella di ADESSO (vedi
  // pollCitizens): si conta lì, non dove lo aveva visto l'ultima
  // risoluzione delle skill — che può essere di ore prima, e chi ha
  // cambiato paese restava contato nel vecchio (misurato: una nazione al
  // 104% dei suoi cittadini reali). `total` dice su quanti cittadini è
  // calcolata la fotografia, così il client mostra la copertura vera
  // invece di una formula sul campione.
  if (censusMap?.size) {
    for (const [userId, country] of censusMap) {
      const r = row(country);
      const mode = userCountries[userId]?.[2];
      if (!mode) continue;             // cittadino censito ma skill non ancora note
      r.known++;
      addG20(r, userCountries[userId]);
      if (mode === 'w') r.war++;
      else if (mode === 'e') r.eco++;
      else if (mode === 'm') r.mixed++;
      else r.undecided++;
    }
    return byCountry;
  }

  // Censimento non ancora disponibile (primo avvio): comportamento
  // precedente, sui soli utenti di cui conosciamo nazione e stile.
  for (const entry of Object.values(userCountries)) {
    const [country, , mode] = entry;
    if (!country || !mode) continue;
    const r = row(country);
    r.known++;
    addG20(r, entry);
    if (mode === 'w') r.war++;
    else if (mode === 'e') r.eco++;
    else if (mode === 'm') r.mixed++;
    else r.undecided++;
  }
  return byCountry;
}


/** Composizione per nazione dei membri: totale, quanti risolti, e le prime
 *  CINQUE nazioni per numero di membri. Misurato sulle 60 MU di vertice: una
 *  MU ha 1 nazionalità in mediana, 3 al 90° percentile, 6 al massimo — e le
 *  prime tre coprono già il 99% dei membri. Cinque quindi non taglia nulla in
 *  pratica, e costa byte solo sulle poche unità davvero eterogenee (per le
 *  altre l'array contiene solo quello che c'è). Il client mostra comunque un
 *  "+N" per il resto, calcolato da `known`. */
function muComposition(members, userCountries) {
  const counts = new Map();
  let known = 0;
  for (const id of members || []) {
    const entry = userCountries[id];
    if (!entry) continue;
    known++;
    counts.set(entry[0], (counts.get(entry[0]) || 0) + 1);
  }
  const top = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([country, n]) => ({ country, n }));
  return { total: (members || []).length, known, top };
}

async function pollMuDirectory() {
  try {
    const mus = await fetchAllMus();
    // Stesso principio di pollParties/pollElections: se un giro torna
    // molto più corto del precedente è quasi sempre un 429 a metà
    // paginazione, non lo scioglimento improvviso di metà delle unità —
    // meglio tenere la directory precedente che pubblicarne una monca.
    const prev = readCache('mu-directory', { data: [] }).data || [];
    if (prev.length && mus.length < prev.length * 0.5) {
      console.warn(`[poll] mu-directory: solo ${mus.length} MU contro ${prev.length} del giro precedente, tengo le vecchie`);
      return;
    }

    const now = Date.now();
    const userCountries = readCache(MU_USER_COUNTRIES_FILE, { data: {} }).data || {};

    // Censimento (pollCitizens): nazione di ADESSO per ogni cittadino. Dove
    // c'è, vince sulla nazione memorizzata insieme alle skill, che è vecchia
    // quanto l'ultima risoluzione di quell'utente. Le voci nuove nascono qui
    // con la nazione già giusta e restano in attesa solo delle skill.
    const censusMap = citizenCountryMap();
    for (const [userId, country] of censusMap) {
      const entry = userCountries[userId];
      if (entry) entry[0] = country;
      else userCountries[userId] = [country, 0, null, null]; // ts 0 = skill mai risolte, priorità massima
    }

    // Chi va (ri)chiesto, in ordine di priorità:
    //   1) chi non conosciamo affatto (nuovo membro) — sempre, subito;
    //   2) chi è in mappa da prima che salvassimo lastSkillsResetAt (voci a
    //      meno di 4 elementi, da una versione precedente di questo file)
    //      — trattato come "dovuto subito", è la migrazione automatica
    //      della mappa dopo il deploy, senza cancellarla;
    //   3) chiunque altro sia scaduto (REFRESH_WINDOW_MS) — ma solo una
    //      FETTA per giro (windowShare), i più in ritardo prima, per
    //      spalmare il refresh sui giri della finestra invece di
    //      scaricarlo tutto in un colpo.
    //
    // ⚠️ Il cooldown di 7 giorni sul reset delle skill NON salta più
    // nessuno. Saltava, e aveva senso finché la voce conteneva solo lo
    // stile di gioco: chi ha resettato da meno di 7 giorni non PUÒ averlo
    // cambiato. Ma da quando la stessa voce porta anche `citizenStats`
    // (danni settimanali, ricchezza, livello, ultimo accesso: roba che
    // cambia ogni ora) saltarlo congelava quelle statistiche fino a 7
    // giorni. Sintomo reale, verificato il 2026-08-27 su Italy: due
    // cittadini fermi al 22/08 comparivano in cima all'elenco e al grafico
    // dei danni settimanali con i numeri della settimana PRECEDENTE, cioè
    // da prima del reset settimanale (Pizza: 10.567.115 in cache contro
    // 23.869 dal vivo). `lastSkillsResetAt` resta salvato — non costa
    // niente e dice ancora una cosa vera — ma non decide più chi si salta.
    const unknown = [];
    const eligibleDue = []; // [id, ultimo controllo] — scaduta la finestra di refresh
    const known = [];       // [id, ultimo controllo] — tutti quelli già risolti almeno una volta
    const currentMembers = new Set();
    for (const m of mus) {
      for (const id of m.members || []) currentMembers.add(id);
    }
    // La coda copre i membri di unità E tutti i cittadini censiti: lo stile
    // di gioco per nazione ora si calcola sul censimento, quindi servono le
    // skill di chiunque, non solo di chi è tesserato. È lo stesso ordine di
    // grandezza (~15k cittadini contro ~16k membri), non lavoro in più.
    const candidates = new Set([...currentMembers, ...censusMap.keys()]);
    for (const id of candidates) {
      const entry = userCountries[id];
      // Voci senza il quinto elemento (le statistiche): stessa migrazione
      // automatica delle voci corte di prima, vanno risolte subito.
      if (!entry || entry.length < 5 || !entry[2]) { unknown.push(id); continue; }
      known.push([id, entry[1]]);
      if (now - entry[1] >= REFRESH_WINDOW_MS) eligibleDue.push([id, entry[1]]);
    }
    // Ritmo fisso (vedi il ⚠️ su REFRESH_WINDOW_MS): la quota è una frazione
    // di TUTTA la popolazione, non dei soli scaduti, e si prendono i più
    // vecchi. In regime ognuno torna in testa dopo esattamente una finestra.
    // Gli scaduti entrano comunque tutti (dopo un riavvio o un giro saltato
    // la coda si riassorbe in un giro invece di trascinarsi).
    known.sort((a, b) => a[1] - b[1]); // i più vecchi prima
    const windowShare = Math.max(50, Math.ceil(known.length / REFRESH_CYCLES_PER_WINDOW), eligibleDue.length);
    const dueBatch = known.slice(0, windowShare).map(([id]) => id);

    const toResolve = [...new Set([...unknown, ...dueBatch])].slice(0, MU_USER_LOOKUP_BUDGET);
    if (toResolve.length) {
      // WarEra+ 2026-11-08: getUserById, non più getUserLite. Dal 7
      // novembre getUserLite non porta più `skills`, e senza skills non
      // c'è né stile di gioco né colpo dei nemici (citizenStats [8],
      // [13..16]). getUserById ha tutto quello che aveva getUserLite
      // (buffs per le pillole compresi) più le skills; pesa ~6 KB contro
      // ~2,7, e va a blocchi da 50 (vedi `maxBatch` in trpcBatch).
      const users = await trpcBatch(toResolve.map(id => ['user.getUserById', { userId: id }]), { useWorker: true, maxBatch: 50 });
      toResolve.forEach((id, i) => {
        const u = users[i];
        if (u?.country && !u.skills) {
          // Risposta senza skills (non dovrebbe più capitare): si tengono
          // stile e colpo di prima invece di cancellarli.
          const prev = userCountries[id];
          const stats = citizenStats(u);
          if (prev?.[4]) { stats[8] = prev[4][8] ?? null; for (let k = 13; k <= 16; k++) stats[k] = prev[4][k] ?? null; }
          userCountries[id] = [u.country, now, prev?.[2] || 'u', u.dates?.lastSkillsResetAt || null, stats];
          return;
        }
        // Quinto elemento (aggiunto dopo): la fotografia statistica del
        // cittadino, per l'elenco cittadini di Statistiche nazioni
        // (/country-citizens). getUserLite la porta GIA' con se' — prima
        // veniva scartata e restavano solo nazione e stile di gioco.
        // In coda all'array apposta: [0..3] restano quello che erano,
        // nessun consumatore esistente da aggiornare.
        if (u?.country) userCountries[id] = [u.country, now, classifyPlaystyle(u), u.dates?.lastSkillsResetAt || null, citizenStats(u)];
      });
      // WarEra+ pillole: `u.buffs` viaggia dentro queste stesse risposte e
      // finiva nel cestino. Da qui esce la curva dei giocatori "pillati"
      // ora per ora, senza una sola chiamata in piu' — vedi il blocco in
      // testa a server/damageTimeline.js. Non deve poter far fallire il
      // giro della directory: e' un di piu'.
      try { recordPills(users); }
      catch (err) { console.error('[damage-timeline] registrazione pillole fallita:', err.message); }
    }

    // Potatura: via chi non è né cittadino censito né membro di un'unità
    // (account cancellati, o membri usciti quando il censimento non c'è
    // ancora — nel qual caso vale il criterio di prima).
    for (const id of Object.keys(userCountries)) {
      if (!currentMembers.has(id) && !censusMap.has(id)) delete userCountries[id];
    }
    writeCache(MU_USER_COUNTRIES_FILE, { fetchedAt: now, data: userCountries }, { compact: true });
    refreshPlaystyleIndex(userCountries);

    const data = mus.map(m => {
      const lean = leanMu(m);
      lean.composition = muComposition(m.members, userCountries);
      lean.playstyle = muPlaystyle(m.members, userCountries);
      return lean;
    });
    writeCache('mu-directory', { fetchedAt: now, data }, { compact: true });

    // Aggregato per nazione: 165 nazioni per quattro numeri, qualche KB —
    // sta in un file suo perché il pannello nazione non deve scaricarsi
    // l'intera directory (~1 MB) per mostrare tre conteggi.
    const byCountry = playstyleByCountry(userCountries, censusMap, citizenCounts());
    writeCache('mu-playstyle-by-country', { fetchedAt: now, data: byCountry });
    const historyChanged = appendPlaystyleHistory(byCountry, now);

    // La mappa copre ora cittadini censiti + membri di unità (l'unione),
    // quindi il totale non si confronta più coi soli membri MU.
    const tracked = Object.keys(userCountries).length;
    const styled = Object.values(userCountries).filter(e => e[2]).length;
    console.log(`[poll] mu-directory aggiornato (${mus.length} MU, ${tracked} utenti seguiti — ${currentMembers.size} membri MU + ${censusMap.size} cittadini censiti, ${styled} con stile di gioco noto, ${eligibleDue.length} in attesa di refresh (presi ${dueBatch.length}/${windowShare} di quota per giro), ${toResolve.length} risolti in questo giro, ${historyChanged} nazioni con storico aggiornato)`);
  } catch (err) { console.error('[poll] mu-directory fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// ELEZIONI (pollElections) — stessa idea di pollParties: la lista per
// nazione (discovery) va sempre riscritta, il DETTAGLIO di ogni elezione
// invece si scarica una volta sola se è chiusa (immutabile per sempre),
// e si ricontrolla ad ogni giro finché non lo è (candidatura o voto
// ancora in corso). File-per-elezione (cache/elections/<id>.json) invece
// di un unico blob: una volta scritta con resolved:true, un'elezione
// chiusa non viene MAI PIÙ riletta/riscritta — a differenza di
// ticker-history.json (che invece va riscritto per intero ad ogni giro,
// da cui il `compact:true` lì), qui non c'è nessun motivo di toccare un
// file già scritto e definitivo.
//
// `votesStartAt`/`votesEndAt`/`votesCount`/`votes{userId:count}` sono i
// nomi di campo confermati sul dettaglio (election.getElection) — li usa
// già il client (src/political/congress.js, src/political/presidential.js).
// Compaiono SOLO nel dettaglio, non nella lista (election.getElections dà
// solo _id/type/createdAt) — da cui la necessità di aprire il dettaglio
// per sapere se un'elezione è risolta o no.
// ═══════════════════════════════════════════════════════════════════════
const ELECTIONS_DIR = path.join(CACHE_DIR, 'elections');
if (!fs.existsSync(ELECTIONS_DIR)) fs.mkdirSync(ELECTIONS_DIR);

function readElectionDetail(electionId) {
  const file = path.join(ELECTIONS_DIR, `${electionId}.json`);
  if (!fs.existsSync(file)) return null;
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); }
  catch (err) { console.error(`Errore leggendo election ${electionId}:`, err.message); return null; }
}

function writeElectionDetail(electionId, payload) {
  if (payload?.resolved) _resolvedElectionIds.add(electionId);
  fs.writeFileSync(path.join(ELECTIONS_DIR, `${electionId}.json`), JSON.stringify(payload));
}

// WarEra+: memo in RAM di quali elezioni sono già chiuse. Il controllo
// "serve (ri)scaricare il dettaglio?" è una lettura da disco per elezione
// per giro di poll: con lo storico corto (10 per nazione) erano 1.800
// letture ogni 3 minuti, con quello completo diventerebbero migliaia, per
// un dato che una volta chiuso non cambia più per definizione. Chiuso una
// volta = mai più riletto dal disco.
const _resolvedElectionIds = new Set();

// WarEra+: il `resolved` già scritto su disco viene rivalidato contro il dato
// che accompagna (isElectionResolved più sotto) invece che creduto sulla
// parola. Serve a guarire da soli i file scritti col criterio vecchio: un
// dettaglio marcato risolto ma fermo a status "voting" rientra fra quelli da
// riscaricare al prossimo giro, e lì si risolve per davvero. Senza questo, i
// file già avvelenati (l'Egitto dell'1/9) resterebbero sbagliati per sempre
// anche col criterio nuovo, perché nessuno li rilegge. Non aggiunge letture
// da disco: rivaluta l'oggetto appena letto.
function isElectionDetailResolved(electionId) {
  if (_resolvedElectionIds.has(electionId)) return true;
  const existing = readElectionDetail(electionId);
  if (existing?.resolved && isElectionResolved(existing.data)) {
    _resolvedElectionIds.add(electionId);
    return true;
  }
  return false;
}

// WarEra+: `election.getElections` senza `limit` ne dà 10 e basta — 5
// presidenziali e 5 congressuali — e lo storico del tool si fermava lì
// (elenco elezioni, grafico andamento seggi, affluenza presidenziale).
// Il massimo accettato dall'API è 100 (verificato dal vivo: con 200
// risponde "Number must be less than or equal to 100"), più che
// sufficiente per tutta la storia del gioco (l'Italia, fra le più
// vecchie, ne ha 33 in totale e ne produce 2 al mese).
//
// Chiederne 100 ad OGNI giro però triplica il traffico del poll
// (misurato: 1,6 MB -> 4,5 MB ogni 3 minuti, per un dato che si muove due
// volte al mese). Quindi: giro normale a 10, passata completa ogni 6 ore,
// e `byCountry` che diventa UNIONE con quanto già in cache invece di
// sostituzione secca — le elezioni chiuse sono immutabili, una volta viste
// restano.
const ELECTIONS_LIST_LIMIT = 10;        // giro normale: solo le ultime
const ELECTIONS_FULL_LIMIT = 100;       // passata completa: tetto dell'API
const ELECTIONS_FULL_SWEEP_MS = 6 * 60 * 60 * 1000;
const ELECTIONS_KEEP_PER_COUNTRY = 300; // rete di sicurezza, ~12 anni di gioco
let _lastElectionsFullSweep = 0;

function mergeElectionLists(prev, fresh) {
  const byId = new Map();
  for (const item of prev || []) {
    const id = item?._id || item?.id;
    if (id) byId.set(id, item);
  }
  for (const item of fresh || []) {
    const id = item?._id || item?.id;
    if (id) byId.set(id, item); // il giro fresco vince: un'elezione in corso cambia
  }
  return [...byId.values()]
    .sort((a, b) => Date.parse(b.createdAt || 0) - Date.parse(a.createdAt || 0))
    .slice(0, ELECTIONS_KEEP_PER_COUNTRY);
}

// WarEra+: `votesEndAt` passato NON basta a dichiarare chiusa un'elezione.
// Il poll gira a :02 di ogni terzo minuto e può cadere pochi secondi dopo la
// chiusura, quando WarEra ha già spostato l'orologio ma non ha ancora scritto
// i conteggi per candidato: l'elezione arriva con status "voting" e `votes`
// tutto a zero. Marcandola risolta in quel giro, gli zeri restavano congelati
// per sempre — un'elezione risolta non viene mai più riletta né riscritta.
//
// Caso reale: presidenziali Egitto dell'1/9/2026 (6a9615c83794d58a4668b05e),
// chiusura alle 00:01:43.857Z, poll alle 00:02:01.490Z — diciotto secondi.
// Il file su disco è rimasto con status "voting" e i quindici candidati a
// zero voti, mentre la lista (riscritta ad ogni giro) aveva i 347 voti veri:
// Political apriva l'elezione, leggeva il dettaglio e disegnava tutti i
// candidati a 0 e 0,0%. Una sola nazione su 180 colpita — chi perde questa
// corsa è arbitrario, dipende dall'ordine in cui WarEra finalizza i paesi.
//
// La fonte di verità è lo `status` che manda WarEra, non il nostro orologio.
// `status` assente (payload vecchio o forma cambiata) ricade sul criterio di
// prima: meglio il comportamento vecchio che non risolvere mai più nulla.
function isElectionResolved(electionData) {
  const endTs = Date.parse(electionData?.votesEndAt || 0);
  if (!Number.isFinite(endTs) || endTs >= Date.now()) return false;
  const status = electionData?.status;
  return status == null ? true : status === 'finished';
}

const ELECTIONS_SCRITTURA_MS = 15 * 60 * 1000;
let _electionsScritteAlle = 0;
let _electionsDaScrivere = false;

async function pollElections() {
  try {
    const countriesCache = readCache('countries', null);
    const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
    if (!countries.length) { console.log('[poll] elections: nessuna nazione in cache ancora, salto'); return; }

    // WarEra+: passata completa ogni 6 ore (e alla prima esecuzione dopo un
    // riavvio), giro corto in tutti gli altri casi — vedi il blocco di
    // costanti sopra per il perché.
    const fullSweep = (Date.now() - _lastElectionsFullSweep) > ELECTIONS_FULL_SWEEP_MS;
    const listLimit = fullSweep ? ELECTIONS_FULL_LIMIT : ELECTIONS_LIST_LIMIT;
    const calls = countries.map(n => ['election.getElections', { countryId: n._id, limit: listLimit }]);
    const results = await trpcBatch(calls, { useWorker: true });
    if (fullSweep && results.some(r => r != null)) _lastElectionsFullSweep = Date.now();

    // WarEra+ (2026-12-23): qui si accodavano anche le elezioni al ticker, e non
    // c'e' mai entrata: il loro `timestamp` e' una stringa ISO, che il filtro di
    // trimTickerHistory scartava. Ogni 3 minuti si leggevano e riscrivevano 13 MB
    // per aggiungerne sempre "37 nuove" e buttarle. Il client le prende da
    // /elections?open=1.

    // ── lista per nazione: UNIONE fra quanto già in cache e quanto tornato
    //    da questo giro (WarEra+, vedi mergeElectionLists) invece della
    //    sostituzione secca di prima. Il giro corto porta solo le ultime 10:
    //    senza unione riscriverebbe via lo storico appena raccolto dalla
    //    passata completa. ──
    // WarEra+: fix bug segnalato — trpcBatch chunka a MAX_BATCH e, se un
    // chunk prende 429 e supera i retry, ritorna `null` per OGNI call di
    // quel chunk (silenzioso, solo un warn). Prima si scriveva `[]` per quelle
    // nazioni, cancellando anche i dati buoni del giro precedente (byCountry
    // viene scritto per intero ogni volta). Ora su fallimento si tiene il
    // dato precedente invece di azzerarlo — un chunk rate-limitato lascia le
    // nazioni coinvolte "ferme all'ultimo giro buono" invece che vuote.
    const prevByCountry = readCacheShared('elections-by-country', { data: {} }).data || {};
    const byCountry = {};
    let cambiate = 0;      // elezioni diverse dal giro prima (voti, candidati…)
    let struttura = false; // elezione nuova, o cambiata di stato: si scrive subito

    // ── quali electionId serve dettagliare in questo giro: non le ho mai
    //    scaricate, O l'ultima volta non erano ancora risolte ──
    const needsDetail = []; // [{electionId, countryId}]
    let dettagliDaLista = 0; // scritti senza fetch, direttamente dalla voce di lista

    countries.forEach((n, i) => {
      // WarEra+: fix bug reale trovato in produzione — election.getElections
      // via batch NON torna un array nudo, torna { items: [...] } (come
      // party.getManyPaginated, vedi pollParties sopra). `Array.isArray(raw)`
      // da solo era SEMPRE false → ogni nazione, ogni giro, finiva nel ramo
      // di fallback, a prescindere da 429/errori (i log erano puliti perché
      // non falliva nulla, scartava silenziosamente un oggetto valido).
      // Stesso pattern di unwrap di pollParties; `raw == null` resta l'unico
      // caso che tiene il dato del giro precedente (fallimento batch vero).
      const raw = results[i];
      const fresh = Array.isArray(raw) ? raw : (raw?.items || raw?.docs || raw?.results || raw?.data || null);
      const prev = prevByCountry[n._id] || [];
      const items = fresh == null ? prev : mergeElectionLists(prev, fresh);
      byCountry[n._id] = items;

      if (fresh) {
        const prima = new Map(prev.map(e => [e?._id || e?.id, e]));
        for (const item of fresh) {
          const v = prima.get(item?._id || item?.id);
          if (v && JSON.stringify(v) === JSON.stringify(item)) continue;
          cambiate++;
          if (!v || v.status !== item.status) struttura = true;
        }
      }

      items.forEach(item => {
        const id = item.id || item._id || `${n._id}-${item.startedAt || item.createdAt}`;

        if (isElectionDetailResolved(id)) return; // chiusa e già su disco: non si tocca più

        // WarEra+: la voce della lista È già il dettaglio completo —
        // verificato dal vivo, `election.getElections` e `election.getElection`
        // restituiscono lo stesso oggetto byte per byte (candidates, votes,
        // votesCount, votesStartAt/EndAt). Quando i candidati ci sono si
        // scrive il dettaglio da qui e si risparmia una fetch per elezione;
        // se un domani la lista tornasse leggera, `candidates` manca e si
        // ricade sul dettaglio esplicito come prima.
        if (Array.isArray(item.candidates)) {
          writeElectionDetail(id, { fetchedAt: Date.now(), resolved: isElectionResolved(item), data: item });
          dettagliDaLista++;
        } else {
          needsDetail.push({ electionId: id, countryId: n._id });
        }
      });
    });

    // WarEra+ (2026-12-23): la lista (7 MB) si riscriveva ogni 3 minuti anche
    // identica. Ora la versione fresca sta in memoria (chi legge vede sempre
    // questa) e il file si riscrive quando c'e' un'elezione nuova o cambiata di
    // stato, oppure al massimo ogni ELECTIONS_SCRITTURA_MS se e' cambiato altro
    // (voti in corso). Un arresto in mezzo non perde niente: all'avvio parte la
    // passata completa, che rilegge tutto da WarEra.
    const lista = { fetchedAt: Date.now(), data: byCountry };
    if (cambiate) _electionsDaScrivere = true;
    const scrivi = struttura || (_electionsDaScrivere && Date.now() - _electionsScritteAlle > ELECTIONS_SCRITTURA_MS);
    if (scrivi || !shareCache('elections-by-country', lista)) {
      writeCache('elections-by-country', lista);
      shareCache('elections-by-country', lista);
      _electionsScritteAlle = Date.now();
      _electionsDaScrivere = false;
    }
    console.log(`[poll] elections aggiornato (limit ${listLimit}${fullSweep ? ', passata completa' : ''}, ${cambiate} cambiate${scrivi ? ', file scritto' : ''}, ${dettagliDaLista} dettagli dalla lista, ${needsDetail.length} da scaricare)`);

    // ── dettaglio: batch separato, solo per candidatura/voto ancora aperti
    //    o mai scaricati — le elezioni già chiuse non arrivano mai qui ──
    if (needsDetail.length) {
      const detailCalls = needsDetail.map(({ electionId }) => ['election.getElection', { electionId }]);
      const detailResults = await trpcBatch(detailCalls, { useWorker: true });
      let scaricate = 0, risolteOra = 0;
      needsDetail.forEach(({ electionId }, i) => {
        const data = detailResults[i];
        if (!data) return; // fallita, il prossimo giro ritenta (resta come prima o assente)
        const resolved = isElectionResolved(data);
        writeElectionDetail(electionId, { fetchedAt: Date.now(), resolved, data });
        scaricate++;
        if (resolved) risolteOra++;
      });
      console.log(`[poll] election detail: ${scaricate}/${needsDetail.length} scaricate (${risolteOra} appena risolte, non più toccate d'ora in poi)`);
    }
  } catch (err) { console.error('[poll] elections fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// CREDITI STATICI DEL TOOL (pollCreditProfiles) — un solo poll ogni 6 ore
// per TUTTI i profili in CREDIT_PROFILES, in un'unica chiamata batch
// (stesso principio di pollAlliances/pollDiplomacy: una fetch per N id,
// non N fetch separate). Ognuno cambia di rado (nome/avatar), ma prima
// veniva richiesto al Worker da OGNI browser che apriva la relativa
// sezione del tool (pill principale, credito Ottimizzatore).
// ═══════════════════════════════════════════════════════════════════════
async function pollCreditProfiles() {
  try {
    const keys = Object.keys(CREDIT_PROFILES);
    const calls = keys.map(k => ['user.getUserLite', { userId: CREDIT_PROFILES[k] }]);
    const results = await trpcBatch(calls, { useWorker: true });
    const data = {};
    keys.forEach((k, i) => { if (results[i]) data[k] = results[i]; });
    writeCache('credit-profiles', { fetchedAt: Date.now(), data });
    console.log(`[poll] credit profiles aggiornato (${Object.keys(data).length}/${keys.length})`);
  } catch (err) { console.error('[poll] credit profiles fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// EVENTI UFFICIALI WarEra (event.getEventsPaginated) — vedi nota (6) in
// testa al file. Tipi scelti: news-worthy senza essere troppo frequenti
// (esclusi warDeclared duplicato del diffing, allianceMember* troppo
// granulari, regionTransfer/countryMoneyTransfer/depositDiscovered/
// resistanceIncreased/battleEnded/battleOpened ecc. — tutti tipi che
// l'API offre ma che qui si è scelto di non mostrare per non sommergere
// il ticker).
//
// SCHEMA REALE (esempio fornito dall'utente da un giro live, 2026-05-12):
//   { _id, countries: [id, id], priority, data: { type, ...campi
//     specifici del tipo }, createdAt, updatedAt }
// Confermati dal vivo: peaceMade, allianceFormed, allianceBroken,
// regionLiberated (data.fromCountry/data.toCountry), battleEnded,
// depositDiscovered, countryMoneyTransfer (questi ultimi tre esclusi
// deliberatamente, vedi sopra). newPresident/revolutionStarted/
// revolutionEnded/bankruptcy/defensivePactFormed/defensivePactBroken NON
// sono comparsi nel campione: restano un'ipotesi (stessa forma { countries,
// data: { type } } delle altre) da verificare al primo giro reale su questi
// tipi — se il nome campo fosse diverso, l'evento viene scartato lato
// client senza crash (vedi newsTicker.js:formatGameEventMessages).
// ═══════════════════════════════════════════════════════════════════════
const GAME_EVENT_TYPES = [
  'newPresident',
  'peace_agreement',
  'peaceMade',
  'allianceFormed',
  'allianceBroken',
  'defensivePactFormed',
  'defensivePactBroken',
  'regionLiberated',
  'revolutionStarted',
  'revolutionEnded',
  'bankruptcy',
];

// Chiamata GLOBALE (nessun countryId): un solo poll copre tutte le
// nazioni, non uno per country come le elezioni — a differenza di
// election.getElections, event.getEventsPaginated accetta countryId come
// filtro OPZIONALE (vedi doc endpoint), quindi omesso restituisce il feed
// mondiale. Se in produzione risultasse invece filtrato implicitamente
// (es. sull'account anonimo del token), va rivisto per un giro per
// country come pollElections — l'evento grezzo salvato in `raw` aiuta a
// capirlo dal primo giro.
async function fetchGameEvents() {
  const input = { limit: 100, eventTypes: GAME_EVENT_TYPES };
  const url = `${API_BASE_URL}/trpc/event.getEventsPaginated?input=${encodeURIComponent(JSON.stringify(input))}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const payload = data?.result?.data ?? data;
  return Array.isArray(payload) ? payload : (payload?.items || []);
}

// Stesso schema append-only + dedupe-per-id di pollElections, accodato
// allo stesso ticker-history.json (vedi nota (6)). id/timestamp/type presi
// dai campi REALI confermati (_id, createdAt, data.type) — non più
// candidati multipli come al primo giro (quello restava necessario solo
// per i tipi non ancora visti dal vivo, gestito lato client).
async function pollGameEvents() {
  try {
    const items = await fetchGameEvents();

    const nuovi = [];
    items.forEach(item => {
      const id = item._id || item.id;
      if (!id) return;
      const type = item.data?.type || item.type;
      if (!GAME_EVENT_TYPES.includes(type)) return; // paracadute se l'API ignorasse il filtro eventTypes
      nuovi.push({
        id,
        category: 'game_event',
        eventType: type,
        timestamp: Date.parse(item.createdAt) || Date.now(),
        raw: item, // dato grezzo: countries[]/data.* letti lato client (newsTicker.js)
      });
    });

    const aggiunti = accodaTicker(nuovi);   // quelli gia' visti si saltano per id
    if (!aggiunti) { console.log('[poll] game events: nessun evento nuovo'); return; }
    console.log(`[poll] game events aggiornato (+${aggiunti})`);
  } catch (err) { console.error('[poll] game events fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// TICKER SERVER-SIDE — guerre/sworn enemy/popolazione/tesoro
// (vedi nota (2) in testa al file: stessa logica di newsTicker.js, un solo
// snapshot condiviso invece che uno per browser in localStorage)
// ═══════════════════════════════════════════════════════════════════════
const TICKER_STATS_SNAPSHOT_FILE = 'ticker-stats-snapshot';

// ── Ritenzione dello storico ticker ──────────────────────────────────────
// Prima lo storico veniva tagliato con un `.slice(-5000)` secco. Il problema
// non è il numero in sé ma il fatto che sia un tetto a CONTEGGIO: la finestra
// TEMPORALE coperta si accorcia da sola man mano che il mondo produce più
// eventi. Misurato dal vivo sul server in produzione: 5000 eventi coprivano
// appena 26 ore, cioè il client non poteva nemmeno garantire un confronto
// "rispetto a ieri" affidabile, e "dall'ultima visita" era impossibile per
// chi non apriva il tool da un giorno.
// Ora si taglia per ETÀ (la finestra è quella che serve al client, a
// prescindere dal volume) con un tetto a conteggio che resta solo come rete
// di sicurezza contro una crescita anomala.
const TICKER_RETENTION_MS = 14 * 24 * 60 * 60 * 1000; // 14 giorni
const TICKER_MAX_EVENTS = 120000;                      // ~2 settimane ai volumi attuali

/** Accoda gli eventi (quelli con un id gia' presente si saltano) e butta quelli
 *  oltre la ritenzione. Torna quanti ne sono entrati. Il ticker sta in
 *  cache/archivio.sqlite dal 2026-12-23: prima era un JSON da 13 MB riletto e
 *  riscritto intero a ogni giro. */
function accodaTicker(eventi) {
  const cutoff = Date.now() - TICKER_RETENTION_MS;
  return tx(() => {
    let n = 0;
    for (const e of eventi) if (Number(e.timestamp) >= cutoff) n += Number(scriviEvento(e));
    q('DELETE FROM ticker WHERE ts < ?').run(cutoff);
    q('DELETE FROM ticker WHERE seq IN (SELECT seq FROM ticker ORDER BY ts DESC, seq DESC LIMIT -1 OFFSET ?)').run(TICKER_MAX_EVENTS);
    return n;
  });
}

function buildStatsSnapshot(countries, diplomacy) {
  const diplByCountry = new Map(diplomacy.map(d => [d.countryId, d.data]));
  const snap = {};
  countries.forEach(n => {
    snap[n._id] = {
      wars: [...(n.warsWith || [])].sort(),
      sworn: diplByCountry.get(n._id)?.swornEnemy?.enemy || null,
      population: n?.rankings?.countryActivePopulation?.value ?? null,
      wealth: n?.rankings?.countryWealth?.value ?? n?.money ?? null,
    };
  });
  return snap;
}

function pollTickerEvents(countries, diplomacy) {
  try {
    const prevSnap = readCache(TICKER_STATS_SNAPSHOT_FILE, null);
    const currSnap = buildStatsSnapshot(countries, diplomacy);
    writeCache(TICKER_STATS_SNAPSHOT_FILE, currSnap);

    // Primo giro dall'avvio del server: niente da confrontare, si salva
    // solo la base di partenza (stesso comportamento del client al primo
    // avvio in assoluto).
    if (!prevSnap) { console.log('[poll] ticker stats: primo snapshot, nessun evento'); return; }

    const now = Date.now();
    const events = [];
    const nameOf = () => null; // il nome nazione lo risolve il client (ha già tutte le country in cache)

    countries.forEach(n => {
      const id = n._id;
      const prev = prevSnap[id];
      const curr = currSnap[id];
      if (!prev || !curr) return; // nazione nuova, niente da diffare ancora

      // --- guerre nuove ---
      const prevWars = new Set(prev.wars);
      curr.wars.forEach(enemyId => {
        if (!prevWars.has(enemyId)) {
          events.push({ id: `war-${id}-${enemyId}-${now}`, category: 'war', timestamp: now, countryId: id, enemyId });
        }
      });

      // --- cambio sworn enemy ---
      if (prev.sworn !== curr.sworn) {
        if (curr.sworn) {
          events.push({ id: `sworn_new-${id}-${now}`, category: 'sworn_new', timestamp: now, countryId: id, enemyId: curr.sworn });
        } else if (prev.sworn) {
          events.push({ id: `sworn_removed-${id}-${now}`, category: 'sworn_removed', timestamp: now, countryId: id, enemyId: prev.sworn });
        }
      }

      // --- variazione popolazione ---
      // `value`/`prevValue` sono NUOVI (campi aggiuntivi, retrocompatibili:
      // le voci vecchie ne sono prive e il client sa cavarsela lo stesso).
      // Servono perché il client aggrega su finestre arbitrarie ("ultime 24h",
      // "dall'ultima visita"): con i soli `delta`/`pct` per-evento deve
      // sommarli/comporli, accumulando l'errore di arrotondamento di ogni
      // passo; avendo i valori assoluti fa `ultimo.value - primo.prevValue` e
      // ottiene il dato ESATTO in un colpo solo, qualunque sia la finestra.
      if (typeof prev.population === 'number' && typeof curr.population === 'number' && prev.population !== curr.population) {
        events.push({
          id: `population-${id}-${now}`, category: 'population', timestamp: now, countryId: id,
          delta: curr.population - prev.population,
          value: curr.population, prevValue: prev.population,
        });
      }

      // --- variazione tesoro (in %, come il client — evita div/0) ---
      if (typeof prev.wealth === 'number' && typeof curr.wealth === 'number' && prev.wealth !== curr.wealth && prev.wealth !== 0) {
        const pct = (curr.wealth - prev.wealth) / Math.abs(prev.wealth) * 100;
        // `pct` era arrotondato a 1 decimale: le micro-variazioni di un
        // singolo poll finivano a 0.0 e riempivano lo storico di eventi
        // senza informazione (misurato: 4585 eventi wealth su 5000 totali,
        // gran parte con pct 0). Tre decimali per non perdere il segnale, e
        // niente evento quando anche a quella precisione la variazione è
        // nulla — è solo rumore di arrotondamento che consuma ritenzione.
        const pctRounded = Math.round(pct * 1000) / 1000;
        if (pctRounded !== 0) {
          events.push({
            id: `wealth-${id}-${now}`, category: 'wealth', timestamp: now, countryId: id,
            pct: pctRounded,
            value: curr.wealth, prevValue: prev.wealth,
          });
        }
      }
    });
    nameOf(); // no-op, tenuto solo a documentare che i nomi si risolvono lato client

    if (!events.length) { console.log('[poll] ticker stats: nessuna variazione'); return; }

    accodaTicker(events);
    console.log(`[poll] ticker stats: +${events.length} eventi (guerre/sworn/pop/tesoro)`);
  } catch (err) { console.error('[poll] ticker stats fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// CENSIMENTO CITTADINI (/citizens)
// -----------------------------------------------------------------------
// `user.getUsersByCountry` elenca TUTTI i cittadini di una nazione (solo
// _id e createdAt, 100 per pagina, a cursore): non un campione, l'elenco
// vero. Verificato dal vivo: 430 cittadini per l'Italia contro i 401 di
// `rankings.countryActivePopulation`, e su 14 nazioni il rapporto sta
// stabile a 1,07 — la classifica conta gli ATTIVI, questo conta gli
// iscritti.
//
// ⚠️ 2026-09-29: elenca solo i cittadini ATTIVI. Chi resta 3 giorni senza
// collegarsi (gameConfig.user.isInactiveAfterDays) esce dall'elenco pur
// restando cittadino, e ci rientra quando torna. Verificato sull'Italia:
// 396 in elenco, 100 su 100 del campione con isActive, e 87 "spariti"
// ancora italiani e inattivi. Quindi `n` sono i cittadini ATTIVI, e una
// sparizione non e' una partenza (vedi /citizen-moves).
//
// Serve a tre cose:
//   1) il numero di cittadini di adesso, che prima non esisteva come dato
//      (c'era solo la popolazione attiva della classifica);
//   2) la mappa utente → nazione, che finora si ricavava spendendo una
//      `user.getUserLite` per ogni membro di unità militare: da qui arriva
//      gratis, quindi tutto il budget di lookup resta per le skill e la
//      composizione delle MU non ha più bisogno di ~4 ore di riscaldamento
//      dopo un deploy. È anche più CORRETTA: chi cambia nazione restava
//      contato dove stava (misurato: Paesi Bassi al 104% dei suoi
//      cittadini reali);
//   3) lo stile di gioco per nazione calcolato sul censimento, con la
//      copertura vera esposta al client (`known` su `total`) invece della
//      formula "sui cittadini tesserati in una unità militare".
//
// Costo: le prime pagine di tutte le nazioni stanno in due richieste batch
// (100 procedure l'una), poi un giro per ogni pagina in più delle nazioni
// grandi — una dozzina di richieste in tutto, non 180.
// ═══════════════════════════════════════════════════════════════════════
const CITIZENS_FILE = 'citizens-by-country';
const CITIZENS_PAGE = 100;          // massimo accettato da user.getUsersByCountry
// Guardia: 15.000 cittadini per nazione. Era 40 giri (4.000) e l'Algeria la
// toccava da settimane: il 2026-11-20 l'elenco del gioco ne aveva 9.934, e i
// ~6.000 oltre la soglia non esistevano per il tool (elenco cittadini,
// stile di gioco, livelli). I giri in più li fa solo chi ha ancora pagine:
// una chiamata a giro, non 181.
const CITIZENS_MAX_ROUNDS = 150;

async function pollCitizens() {
  try {
    const countriesCache = readCache('countries', null);
    const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
    if (!countries.length) { console.log('[poll] citizens: nessuna nazione in cache ancora, salto'); return; }

    const now = Date.now();
    const idsByCountry = new Map(countries.map(c => [c._id, []]));
    const newestByCountry = new Map();   // countryId -> [createdAt...] (solo recenti, per i "nuovi")
    // Ogni giro chiede la pagina successiva di TUTTE le nazioni che ne hanno
    // ancora una: le nazioni piccole finiscono al primo, le grandi tirano
    // avanti da sole senza far aspettare le altre.
    let pending = countries.map(c => ({ id: c._id, cursor: null }));
    let round = 0;
    while (pending.length && round < CITIZENS_MAX_ROUNDS) {
      round++;
      const calls = pending.map(p => ['user.getUsersByCountry', {
        countryId: p.id, limit: CITIZENS_PAGE, ...(p.cursor ? { cursor: p.cursor } : {}),
      }]);
      const results = await trpcBatch(calls, { useWorker: true });
      const next = [];
      results.forEach((res, i) => {
        const p = pending[i];
        if (!res?.items) return;          // pagina fallita: la nazione resta con quel che ha
        const list = idsByCountry.get(p.id);
        if (!newestByCountry.has(p.id)) newestByCountry.set(p.id, []);
        const recent = newestByCountry.get(p.id);
        for (const u of res.items) {
          list.push(u._id);
          if (u.createdAt) recent.push(u.createdAt);
        }
        if (res.nextCursor) next.push({ id: p.id, cursor: res.nextCursor });
      });
      pending = next;
    }

    // WarEra+: un giro andato a vuoto NON sovrascrive la fotografia buona.
    // Il 2026-10-27 api2 era giu' e ogni pagina falliva: il giro delle 08:36
    // ha scritto 0 cittadini in 181 nazioni, e Statistiche nazioni e' rimasta
    // vuota per tutti fino al giro successivo riuscito. Stessa trappola delle
    // battaglie vuote del 2026-09-25. Si tiene la fotografia precedente se il
    // giro ha trovato meno della meta' dei cittadini di quella (un calo vero
    // di quella portata in un'ora non esiste), e si salta anche il diff dei
    // movimenti, che leggerebbe le pagine mancate come emigrazioni.
    const previous = readCache(CITIZENS_FILE, { data: {} }).data || {};
    const prevTotal = Object.values(previous).reduce((s, r) => s + (r?.n || 0), 0);
    const foundTotal = [...idsByCountry.values()].reduce((s, ids) => s + ids.length, 0);
    if (prevTotal > 0 && foundTotal < prevTotal / 2) {
      console.warn(`[poll] citizens: giro incompleto (${foundTotal} cittadini contro ${prevTotal} del precedente), tengo la fotografia precedente`);
      return;
    }

    const DAY = 24 * 60 * 60 * 1000;
    const data = {};
    let total = 0;
    // WarEra+: quanti sono di livello 10 o piu' (richiesta dell'utente: il
    // pannello nazione conta solo quelli). Il censimento porta solo id e
    // data di iscrizione; il livello sta nelle statistiche che il giro
    // della directory MU tiene gia' per ogni cittadino (citizenStats [2],
    // prestigio [10]). Zero chiamate: un file letto una volta all'ora.
    // Chi ha fatto il prestigio conta sempre: il prestigio AZZERA il
    // livello, e un "livello 3" col prestigio e' un veterano.
    // `known` = cittadini di cui il livello si sa: chi non e' ancora stato
    // risolto (tipicamente iscritto da poche ore) non conta nei 10+.
    const userCountries = readCache(MU_USER_COUNTRIES_FILE, { data: {} }).data || {};
    for (const [countryId, ids] of idsByCountry) {
      const dates = newestByCountry.get(countryId) || [];
      let new24h = 0, new7d = 0;
      for (const d of dates) {
        const age = now - Date.parse(d);
        if (age <= DAY) new24h++;
        if (age <= 7 * DAY) new7d++;
      }
      let n10 = 0, known = 0;
      for (const id of ids) {
        const st = userCountries[id]?.[4];
        if (!st || st[2] == null) continue;
        known++;
        if (st[2] >= 10 || (st[10] || 0) > 0) n10++;
      }
      data[countryId] = { n: ids.length, ids, new24h, new7d, n10, known };
      total += ids.length;
    }
    writeCache(CITIZENS_FILE, { fetchedAt: now, data }, { compact: true });

    // WarEra+: la stessa fotografia, confrontata con quella dell'ora prima,
    // dice chi ha cambiato nazione. Nessuna chiamata in piu': il lavoro e'
    // gia' tutto fatto qui sopra, finora si buttava via. Non deve poter far
    // fallire il censimento, che e' il suo mestiere principale.
    try { recordCensus(idsByCountry, now); }
    catch (err) { console.error('[citizen-moves] diff fallito:', err.message); }

    console.log(`[poll] citizens aggiornato: ${total} cittadini in ${idsByCountry.size} nazioni, ${round} giri`);
  } catch (err) { console.error('[poll] citizens fallito:', err.message); }
}

/* ═══════════════════════════════════════════════════════════════════════
   ELENCO CITTADINI CON STATISTICHE (/country-citizens)
   -----------------------------------------------------------------------
   La vista "Statistiche nazioni" del client vuole i cittadini di una
   nazione con i loro numeri. Dal browser sarebbe impossibile: il gioco
   espone solo gli id (user.getUsersByCountry) e poi una chiamata per
   utente — 3.500 richieste per le nazioni grandi.

   Qui invece non costa nulla di nuovo: pollMuDirectory risolve GIA'
   user.getUserLite per tutti i cittadini censiti (gli serve per lo stile
   di gioco), quindi basta tenere da parte anche i numeri che quella
   risposta contiene. L'endpoint li rilegge e li unisce al censimento.

   Compatto di proposito (array di valori, non oggetti con chiavi
   ripetute 3.500 volte): a chiavi estese la sola Serbia sarebbe ~700 KB.
   ═══════════════════════════════════════════════════════════════════════ */

const PS_CODE = { w: 'war', e: 'eco', m: 'mixed', u: 'undecided' };

function citizenStats(u) {
  return [
    u.username || null,
    u.avatarUrl || null,
    u.leveling?.level ?? null,
    u.militaryRank ?? null,
    u.rankings?.weeklyUserDamages?.value ?? 0,
    u.rankings?.userDamages?.value ?? u.stats?.damagesCount ?? 0,
    u.rankings?.userWealth?.value ?? 0,
    u.rankings?.userBounty?.value ?? 0,
    u.skills?.attack?.total ?? null,
    Date.parse(u.dates?.lastConnectionAt) || null,
    // [10] Prestigio. `leveling.prestigeLevel`, NON `leveling.prestige`:
    // il secondo resta 0 anche su chi il prestigio l'ha fatto (verificato
    // dal vivo il 2026-08-28 su 70 giocatori di cinque nazioni — quattro
    // con prestigeLevel 1, prestige 0 per tutti). Il prestigio AZZERA il
    // livello, quindi è l'unica cosa che spiega un livello 29 con 175
    // punti abilità spesi: senza, quel giocatore sembra solo piccolo.
    //
    // In CODA, e senza forzare la migrazione delle voci già in cache: chi
    // è stato risolto prima di questo campo ha un array da 10 e legge
    // `undefined`, che il client tratta come "niente stellina". Si riempie
    // da sé entro REFRESH_WINDOW_MS (un'ora), che è il giro completo del
    // pool — molto meglio che rimandare tutti nella coda degli `unknown`
    // per un dato che non cambia quasi mai.
    u.leveling?.prestigeLevel ?? null,
    // [11..16] WarEra+ area riservata, scheda NEMICI (server/plusApi/nemici.js):
    // pillola e danno per colpo di OGNI cittadino. Stavano già in questa
    // risposta e si buttavano; tenerli costa zero chiamate, mentre leggerli
    // dal plusApi vorrebbe dire 38 getUserLite per la sola Germania ogni
    // dieci minuti, sullo stesso IP di questo server.
    //   [11] fine del buff della pillola (ms) · [12] fine del malus (ms):
    //        timestamp FISSI, quindi lo stato di adesso si calcola esatto
    //        anche da una lettura di due ore fa (vedi damageTimeline.js);
    //   [13] attacco SENZA la pillola: `attack.total` la contiene già
    //        (verificato: (valore+arma+overflow) × grado × munizioni ×
    //        pillola = 986 esatto), e si divide via per poterla rimettere
    //        com'è ADESSO invece di com'era alla lettura;
    //   [14] precisione · [15] probabilità critico · [16] danno critico.
    // Stesso patto del [10]: in coda, nessuna migrazione, si riempie da sé
    // entro REFRESH_WINDOW_MS.
    ...colpoEPillola(u),
  ];
}

function colpoEPillola(u) {
  const b = u.buffs || {};
  const fine = (codici, quando) => ((codici || []).includes('cocain') ? (Date.parse(quando || '') || null) : null);
  const a = u.skills?.attack || {};
  const mult = a.buffsPercent ? 1 + a.buffsPercent / 100 : a.debuffsPercent ? 1 - a.debuffsPercent / 100 : 1;
  return [
    fine(b.buffCodes, b.buffEndAt),
    fine(b.debuffCodes, b.debuffEndAt),
    a.total != null && mult > 0 ? Math.round(a.total / mult) : null,
    u.skills?.precision?.total ?? null,
    u.skills?.criticalChance?.total ?? null,
    u.skills?.criticalDamages?.total ?? null,
  ];
}

/** Mappa userId → countryId dal censimento (autorevole: è la nazione di
 *  adesso). Vuota finché il primo giro non è passato. */
function citizenCountryMap() {
  const cache = readCache(CITIZENS_FILE, { data: {} });
  const map = new Map();
  for (const [countryId, row] of Object.entries(cache.data || {})) {
    for (const id of row.ids || []) map.set(id, countryId);
  }
  return map;
}

/** Quanti cittadini ha ogni nazione, dal censimento. */
function citizenCounts() {
  const cache = readCache(CITIZENS_FILE, { data: {} });
  const out = {};
  for (const [countryId, row] of Object.entries(cache.data || {})) out[countryId] = row.n || 0;
  return out;
}

// ═══════════════════════════════════════════════════════════════════════
// NOME + AVATAR DEI GIOCATORI (/users-lite)
// -----------------------------------------------------------------------
// I grafici parlamento mostrano faccia e nome di ogni eletto e di ogni
// membro del governo. Il client li prendeva da `user.getUserLite`, una
// chiamata per utente accorpata in batch da 50: per un blocco di venti
// nazioni sono ~300 utenti in sei richieste al Worker, ognuna che
// interroga WarEra dal vivo. E `user.getUserLite` risponde con TUTTO
// l'utente (skill, ranking, statistiche: ~3,8 KB a testa) mentre qui
// servono due campi.
//
// Qui il server tiene una mappa userId → [username, avatarUrl, ts] e la
// serve in una richiesta sola, letta da disco. Gli utenti che non ha
// ancora li chiede lui a WarEra (stesso trpcBatch degli altri poll, quindi
// con retry e rate control) una volta sola: nome e avatar cambiano di
// rado, da cui il TTL lungo. Misurato su 36 eletti: 191 KB in 343 ms dal
// Worker contro 5,4 KB in 79 ms da qui (il primo giro, quello in cui il
// server li scarica, costa ~200 ms).
// ═══════════════════════════════════════════════════════════════════════
const USERS_LITE_FILE = 'users-lite';
const USERS_LITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Tetto per richiesta: oltre non si va a chiedere a WarEra nello stesso
// giro (si risponde con quello che c'è, il resto arriva alla prossima
// apertura). Un blocco molto numeroso resta comunque sotto.
const USERS_LITE_MAX_FETCH = 300;

let _usersLite = null;   // { userId: [username, avatarUrl, ts] }
function _loadUsersLite() {
  if (!_usersLite) _usersLite = readCache(USERS_LITE_FILE, {});
  return _usersLite;
}

async function resolveUsersLite(ids) {
  const store = _loadUsersLite();
  const now = Date.now();
  const missing = ids.filter(id => {
    const row = store[id];
    return !row || (now - (row[2] || 0)) > USERS_LITE_TTL_MS;
  }).slice(0, USERS_LITE_MAX_FETCH);

  if (missing.length) {
    try {
      const results = await trpcBatch(missing.map(id => ['user.getUserLite', { userId: id }]), { useWorker: true });
      missing.forEach((id, i) => {
        const u = results[i];
        if (u) store[id] = [u.username || null, u.avatarUrl || null, now];
      });
      writeCache(USERS_LITE_FILE, store, { compact: true });
      console.log(`[users-lite] risolti ${missing.length} utenti (${Object.keys(store).length} in mappa)`);
    } catch (err) {
      console.error('[users-lite] risoluzione fallita:', err.message);
    }
  }

  const out = {};
  for (const id of ids) {
    const row = store[id];
    if (row) out[id] = { username: row[0], avatarUrl: row[1] };
  }
  return out;
}

// ═══════════════════════════════════════════════════════════════════════
// DANNO DI OGGI — scatto del danno settimanale al cambio giorno di gioco
// -----------------------------------------------------------------------
// WarEra espone per ogni nazione solo il danno SETTIMANALE cumulato
// (rankings.weeklyCountryDamages) e quello di sempre: il danno "di oggi"
// non esiste come dato. Però il giorno di gioco cambia alle 02:00 italiane
// (indicazione dell'utente), quindi basta fotografare lì il cumulato
// settimanale: da quel momento in poi
//
//     danno di oggi = settimanale ora − settimanale alle 02:00
//
// Lo scatto lo fa il server e non il browser perché deve esistere anche se
// alle 02:00 non c'è nessuno col tool aperto — ed è uno solo per tutti,
// non uno per dispositivo.
//
// Il cumulato settimanale si azzera al reset della settimana di gioco: in
// quel giro la differenza verrebbe negativa. Il client la tratta come "il
// contatore è ripartito" e mostra il valore corrente (vedi
// todayDamageLine in src/diplomacy/blocStats.js) — qui si conserva solo il
// numero grezzo, senza interpretarlo.
// ═══════════════════════════════════════════════════════════════════════
const DAILY_DAMAGE_FILE = 'daily-damage-baseline';
const DAILY_DAMAGE_TZ = 'Europe/Rome';

/** Fotografa il danno settimanale di ogni nazione E di ogni unità militare
 *  dalle cache già aggiornate (nessuna chiamata a WarEra: pollCountries gira
 *  ogni 10 minuti e pollMuDirectory ogni 30, quindi alle 02:00 i dati sono
 *  al massimo di mezz'ora prima).
 *
 *  Le MU stanno nello stesso scatto e non in uno separato perché il
 *  significato è identico e il momento deve essere lo stesso: due file
 *  distinti scattati in istanti diversi renderebbero non confrontabili
 *  "danno di oggi di una nazione" e "danno di oggi delle sue unità". */
function snapshotDailyDamage() {
  try {
    // Stesso srotolamento degli altri poll: la cache countries conserva la
    // risposta tRPC grezza, l'array sta sotto data.result.data.
    const countriesCache = readCache('countries', null);
    const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
    if (!countries.length) { console.warn('[daily-damage] cache countries vuota, scatto saltato'); return; }
    const byCountry = {};
    for (const n of countries) {
      const v = n?.rankings?.weeklyCountryDamages?.value;
      if (typeof v === 'number') byCountry[n._id] = v;
    }

    const mus = readCache('mu-directory', { data: [] })?.data || [];
    const byMu = {};
    for (const m of mus) {
      const v = m?.rankings?.muWeeklyDamages?.value;
      if (typeof v === 'number') byMu[m._id] = v;
    }

    const takenAt = Date.now();
    writeCache(DAILY_DAMAGE_FILE, { takenAt, tz: DAILY_DAMAGE_TZ, byCountry, byMu }, { compact: true });
    console.log(`[daily-damage] scatto salvato: ${Object.keys(byCountry).length} nazioni, ${Object.keys(byMu).length} unità`);
    archiveDailyDamage(countries, mus, takenAt);
  } catch (err) { console.error('[daily-damage] scatto fallito:', err.message); }
}

// ═══════════════════════════════════════════════════════════════════════
// STORICO DANNI — lo scatto delle 02:00, conservato giorno per giorno
// -----------------------------------------------------------------------
// daily-damage-baseline si riscrive ogni notte: serve al "danno di oggi" e
// basta. Ma il danno di una MU in un giorno passato non esiste da nessuna
// parte nel gioco (solo il settimanale corrente e il totale di sempre), e
// fino a qui l'unico storico erano i backup settimanali, che ruotano dopo
// quattro copie. Quindi lo stesso scatto si accoda anche qui, una riga per
// giorno di gioco, e non si pota.
//
// Si salva anche il TOTALE di sempre (muDamages / countryDamages), non solo
// il settimanale: il totale non si azzera al reset della settimana, quindi
// danno fra due giorni qualsiasi = totale(dopo) − totale(prima), senza
// dover sapere quando è caduto il reset.
//
// Forma: { v, tz, days: { 'YYYY-MM-DD': { t, src, mu: { id: [settimanale,
// totale, membri] }, country: { id: [settimanale, totale] } } } }
// `src` è 'daily' per lo scatto delle 02:00, 'backup' per i giorni
// ricostruiti a posteriori dai backup (stessi campi, ora diversa: `t` dice
// quale). Il primo scatto di un giorno vince: un riavvio non lo riscrive.
// Peso: ~40 KB al giorno, ~15 MB l'anno.
// ═══════════════════════════════════════════════════════════════════════
// Dal 2026-12-23 in cache/archivio.sqlite (danno_giorni, danno_mu, danno_naz):
// la serie di una unita' si legge da sola, senza aprire tutto l'archivio.
const _romeDay = new Intl.DateTimeFormat('sv-SE', { timeZone: DAILY_DAMAGE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' });

function archiveDailyDamage(countries, mus, takenAt) {
  try {
    const day = _romeDay.format(new Date(takenAt));
    if (q('SELECT 1 AS si FROM danno_giorni WHERE day = ?').get(day)) return;
    const num = (x) => (typeof x === 'number' ? x : null);
    const mu = {};
    for (const m of mus) {
      const w = num(m?.rankings?.muWeeklyDamages?.value), tot = num(m?.rankings?.muDamages?.value);
      if (w == null && tot == null) continue;
      mu[m._id] = [w, tot, num(m?.memberCount)];
    }
    const country = {};
    for (const n of countries) {
      const w = num(n?.rankings?.weeklyCountryDamages?.value), tot = num(n?.rankings?.countryDamages?.value);
      if (w == null && tot == null) continue;
      country[n._id] = [w, tot];
    }
    tx(() => {
      scriviDanno(day, { t: takenAt, src: 'daily', mu, country });
      if (!getMeta('damage-history:tz')) setMeta('damage-history:tz', DAILY_DAMAGE_TZ);
    });
    console.log(`[damage-history] ${day} archiviato: ${Object.keys(mu).length} unità, ${Object.keys(country).length} nazioni (${q('SELECT COUNT(*) AS n FROM danno_giorni').get().n} giorni in archivio)`);
  } catch (err) { console.error('[damage-history] archiviazione fallita:', err.message); }
}

/** Serie di UNA unità o nazione dallo storico: [{ day, t, src, weekly, total, members? }]. */
function readDamageHistory({ mu, country }) {
  if (mu) {
    return q('SELECT day, t, src, w AS weekly, tot AS total, m AS members FROM danno_mu JOIN danno_giorni USING (day) WHERE id = ? ORDER BY day')
      .all(mu).map(r => ({ ...r }));
  }
  return q('SELECT day, t, src, w AS weekly, tot AS total FROM danno_naz JOIN danno_giorni USING (day) WHERE id = ? ORDER BY day')
    .all(country).map(r => ({ ...r }));
}

// ═══════════════════════════════════════════════════════════════════════
// STORICO OWNERSHIP REGIONI — backend della time machine
// (vedi nota (3) in testa al file)
// ═══════════════════════════════════════════════════════════════════════
const REGION_KEYFRAMES_FILE = 'region-history-keyframes';
const REGION_EVENTS_FILE = 'region-history-events';
const KEYFRAME_INTERVAL_MS = 7 * 24 * 60 * 60 * 1000; // un nuovo keyframe ogni 7 giorni
// Data di inizio del mondo di gioco, indicata dall'utente — usata come
// timestamp del keyframe genesi invece della sentinella ts:0 (round 1: era
// il 1 gennaio 1970, "1 gen 1970" mostrato allo slider non aveva senso).
const GENESIS_TS = Date.UTC(2025, 4, 1); // mese 0-based: 4 = maggio

// regionsObj: il valore grezzo di region.getRegionsObject, {regionId: region}
// dove region.country è l'owner attuale e region.initialCountry quello di
// nascita — entrambi verificati dal vivo contro l'API reale.
function updateRegionHistory(regionsObj) {
  const now = Date.now();
  const raw = regionsObj?.result?.data ?? regionsObj;
  if (!raw || typeof raw !== 'object') return;

  const currentMap = {};
  for (const [regionId, region] of Object.entries(raw)) currentMap[regionId] = region.country ?? null;

  let keyframes = readCache(REGION_KEYFRAMES_FILE, []);
  let events = readCache(REGION_EVENTS_FILE, []);

  // Genesi: seminata UNA SOLA VOLTA, dal campo initialCountry di ogni
  // regione — copre "dall'inizio del mondo", non solo da quando questo
  // server ha iniziato a girare (vedi nota (3) in testa al file per il
  // limite: il periodo fra la vera nascita e il primo poll utile resta un
  // salto netto, nessun evento intermedio).
  if (!keyframes.length) {
    const genesis = {};
    for (const [regionId, region] of Object.entries(raw)) genesis[regionId] = region.initialCountry ?? null;
    keyframes.push({ ts: GENESIS_TS, regions: genesis });
    writeCache(REGION_KEYFRAMES_FILE, keyframes);
    console.log('[region-history] keyframe genesi seminato da initialCountry (ts: 1 maggio 2025)');
  } else if (keyframes[0].ts === 0) {
    // Migrazione one-shot: la versione precedente seminava la genesi a
    // ts:0 (sentinella, non una vera data) — corretta qui alla data reale,
    // così lo storico/slider già raccolto resta valido senza dover
    // cancellare nulla (gli eventi accodati dopo hanno già timestamp
    // reali, solo il PRIMO keyframe andava corretto).
    keyframes[0].ts = GENESIS_TS;
    writeCache(REGION_KEYFRAMES_FILE, keyframes);
    console.log('[region-history] migrazione: genesi ts:0 -> 1 maggio 2025');
  }

  // Diff rispetto all'ultimo stato noto (ultimo keyframe + eventi
  // applicabili fino ad ora, cioè lo stato "adesso" prima di questo poll).
  const lastKnown = _reconstructRegionsAt(keyframes, events, now);
  const changes = [];
  for (const [regionId, countryId] of Object.entries(currentMap)) {
    const prevCountryId = lastKnown.regions[regionId];
    if (prevCountryId !== undefined && prevCountryId !== countryId) {
      changes.push({ ts: now, regionId, fromCountry: prevCountryId, toCountry: countryId });
    }
  }
  if (changes.length) {
    events = [...events, ...changes]; // MAI troncato: vedi nota (3), il passato non pesa quasi nulla su disco
    writeCache(REGION_EVENTS_FILE, events);
    recomputeContestCounts();
    console.log(`[region-history] +${changes.length} trasferimenti regione registrati`);
  }

  // Nuovo keyframe periodico (checkpoint per non dover rigiocare TUTTI gli
  // eventi dalla genesi a ogni ricostruzione, via via che la storia cresce).
  const latestKeyframeTs = Math.max(...keyframes.map(k => k.ts));
  if (now - latestKeyframeTs >= KEYFRAME_INTERVAL_MS) {
    keyframes.push({ ts: now, regions: currentMap });
    writeCache(REGION_KEYFRAMES_FILE, keyframes);
    console.log(`[region-history] nuovo keyframe periodico (${keyframes.length} totali)`);
  }
}

// Stessa identica logica di reconstructAt() nella bozza client mai
// integrata (timeMachine.js) — qui gira UNA VOLTA sul server invece che in
// ogni browser: trova il keyframe più recente <= targetTs, applica sopra
// gli eventi fra quel keyframe e targetTs.
function _reconstructRegionsAt(keyframes, events, targetTs) {
  if (!keyframes.length) return { ts: null, regions: {} };
  const usable = keyframes.filter(k => k.ts <= targetTs);
  const base = usable.length
    ? usable.reduce((a, b) => (b.ts > a.ts ? b : a))
    : keyframes.reduce((a, b) => (b.ts < a.ts ? b : a)); // targetTs prima di tutto: usa il più vecchio disponibile

  const regions = { ...base.regions };
  events
    .filter(e => e.ts > base.ts && e.ts <= targetTs)
    .sort((a, b) => a.ts - b.ts)
    .forEach(e => { regions[e.regionId] = e.toCountry; });

  return { ts: base.ts, regions };
}

// ═══════════════════════════════════════════════════════════════════════
// BOOTSTRAP STORICO A RITMO LENTO — vedi nota (4) in testa al file.
// Una pagina di battaglie risolte (isActive:false) ogni minuto, finché non
// finiscono; poi un replay cronologico UNA TANTUM che sostituisce
// region-history-keyframes/events.json con la ricostruzione precisa.
// ═══════════════════════════════════════════════════════════════════════
const BOOTSTRAP_STATE_FILE = 'bootstrap-state';
const BOOTSTRAP_RAW_FILE = 'bootstrap-raw-battles';
// Puro paracadute anti-loop-infinito (es. bug lato API che non restituisce
// mai nextCursor:null) — a 1 pagina/minuto sono comunque ~14 giorni prima
// di fermarsi, non un limite che ci si aspetta di toccare davvero.
const BOOTSTRAP_MAX_PAGES = 20000;

// ═══════════════════════════════════════════════════════════════════════
// AGGREGATI PER SINGOLA REGIONE (heatmap "Regioni contese" e "Intensità
// bellica storica" del client, src/diplomacy/contestedHeatmap.js e
// warIntensityHeatmap.js). Entrambi derivano da dati che sono GIÀ qui:
// nessuna nuova chiamata alle API WarEra, solo due letture di file.
// ═══════════════════════════════════════════════════════════════════════

/** {regionId: quante volte ha cambiato padrone}. Ricalcolato ad ogni
 *  riscrittura di REGION_EVENTS_FILE — il file è scritto in tre punti
 *  (updateRegionHistory, pollExternalHistory, _finalizeBootstrap) e la
 *  chiamata sta accanto a ciascuno, invece di duplicare il conteggio.
 *  Il client sa comunque contarseli da solo dagli eventi grezzi se questo
 *  endpoint non c'è (server non ancora aggiornato): qui si risparmiano
 *  ~112 KB gzip di download per ogni utente, non si abilita la vista. */
function recomputeContestCounts() {
  const events = readCache(REGION_EVENTS_FILE, []);
  const counts = {};
  for (const e of events) {
    if (!e || !e.regionId) continue;
    counts[e.regionId] = (counts[e.regionId] || 0) + 1;
  }
  writeCache('region-contest-counts', { fetchedAt: Date.now(), data: counts });
}

/** {regionId: danno totale di tutte le battaglie risolte lì}. Campi
 *  verificati dal vivo su battle.getBattles(isActive:false):
 *  `attacker.damages` / `defender.damages` (totali di battaglia) e
 *  `defender.region` come teatro dello scontro — gli stessi che
 *  _resolveBattleOutcome già usa per region/country.
 *
 *  Calcolato UNA VOLTA su un dataset fermo (il poll del bootstrap è
 *  disattivato di proposito nello scheduler): un cron periodico
 *  rimacinerebbe 15.000 battaglie per ottenere ogni volta lo stesso
 *  numero. Gira dopo il finalize del bootstrap e, per i server già
 *  finalizzati prima di questa aggiunta, una volta all'avvio se il file
 *  non esiste ancora. */
function computeHistoricalWarIntensity() {
  const battles = readCache(BOOTSTRAP_RAW_FILE, []);
  if (!battles.length) {
    console.log('[compute] war intensity: nessuna battaglia nel bootstrap, salto');
    return;
  }
  const intensity = {};
  for (const b of battles) {
    const regionId = b.defender?.region ?? b.attacker?.region ?? null;
    if (!regionId) continue;
    const dmg = (b.attacker?.damages || 0) + (b.defender?.damages || 0);
    if (!dmg) continue;
    intensity[regionId] = (intensity[regionId] || 0) + dmg;
  }
  writeCache('region-war-intensity', { fetchedAt: Date.now(), data: intensity });
  console.log(`[compute] war intensity: ${Object.keys(intensity).length} regioni su ${battles.length} battaglie risolte`);
}

async function _fetchResolvedBattlesPage(cursor) {
  const input = { isActive: false, limit: 100, ...(cursor ? { cursor } : {}) };
  const url = `${PRIVILEGED_API_BASE}/trpc/battle.getBattles?input=${encodeURIComponent(JSON.stringify(input))}`;
  const res = await privilegedFetch(url);
  if (res.status === 429) throw new Error('429 su battle.getBattles(isActive:false) — riprovo al prossimo minuto');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const items = data?.result?.data?.items || data?.items || [];
  const nextCursor = data?.result?.data?.nextCursor || data?.nextCursor || null;
  return { items, nextCursor };
}

// Stessa logica della bozza mai integrata lato client (timeMachine.js,
// mai deployata) — provata qui, non indovinata: campi verificati dal vivo
// contro l'API reale (defender.region/attacker.region, attacker/defender
// .country, .wonRoundsCount, .roundsToWin — vedi src/diplomacy/battleMarkers.js
// e battleHeatmap.js, che li usano già per le battaglie ATTIVE).
function _resolveBattleOutcome(battle) {
  const regionId = battle.defender?.region ?? battle.attacker?.region ?? null;
  if (!regionId) return null;

  const attackerCountry = battle.attacker?.country ?? null;
  const defenderCountry = battle.defender?.country ?? null;

  let winnerCountry =
    battle.winnerCountry ??
    battle.winner ??
    (battle.result?.winner === 'attacker' ? attackerCountry
      : battle.result?.winner === 'defender' ? defenderCountry : null);

  if (!winnerCountry && typeof battle.roundsToWin === 'number') {
    const aWon = battle.attacker?.wonRoundsCount ?? 0;
    const dWon = battle.defender?.wonRoundsCount ?? 0;
    if (aWon >= battle.roundsToWin) winnerCountry = attackerCountry;
    else if (dWon >= battle.roundsToWin) winnerCountry = defenderCountry;
  }
  if (!winnerCountry) return null; // non determinabile coi campi noti — salta, non indovina

  const ts = Date.parse(battle.updatedAt || battle.createdAt || 0) || Date.now();
  const toCountry = winnerCountry === attackerCountry ? attackerCountry : defenderCountry;
  return { regionId, ts, toCountry, battleId: battle._id };
}

/** Replay cronologico completo: genesi (initialCountry) + ogni battaglia
 *  risolta in ordine di tempo reale. SOSTITUISCE region-history-keyframes/
 *  events.json — non li somma a quanto il poll orario diff-based aveva già
 *  accumulato nel frattempo (quegli eventi erano un'approssimazione più
 *  grezza, superata da questa ricostruzione più precisa). Ritorna true se
 *  è andato a buon fine (per marcare bootstrap-state come "finalized").
 */
function _finalizeBootstrap(rawBattles) {
  try {
    const regionsCache = readCache('regions', null);
    const raw = regionsCache?.data?.result?.data ?? regionsCache?.data;
    if (!raw) {
      console.warn('[bootstrap] finalize: cache regioni non ancora pronta, riprovo al prossimo minuto');
      return false;
    }

    const outcomes = [];
    let undetermined = 0;
    for (const b of rawBattles) {
      const o = _resolveBattleOutcome(b);
      if (o) outcomes.push(o); else undetermined++;
    }
    outcomes.sort((a, b) => a.ts - b.ts);

    const genesisRegions = {};
    for (const [regionId, region] of Object.entries(raw)) genesisRegions[regionId] = region.initialCountry ?? null;

    const regions = { ...genesisRegions };
    const events = [];
    for (const o of outcomes) {
      const from = regions[o.regionId] ?? null;
      if (from === o.toCountry) continue; // nessun cambio reale (es. il difensore ha vinto e teneva già)
      regions[o.regionId] = o.toCountry;
      events.push({ ts: o.ts, regionId: o.regionId, fromCountry: from, toCountry: o.toCountry });
    }

    writeCache(REGION_KEYFRAMES_FILE, [
      { ts: GENESIS_TS, regions: genesisRegions },
      { ts: Date.now(), regions }, // stato finale ricostruito, ancoraggio comodo per le query più recenti
    ]);
    writeCache(REGION_EVENTS_FILE, events);
    recomputeContestCounts();
    computeHistoricalWarIntensity();

    console.log(
      `[bootstrap] FINALIZE completato: ${rawBattles.length} battaglie risolte, ` +
      `${outcomes.length} determinabili, ${events.length} trasferimenti reali applicati ` +
      `(${undetermined} non determinabili — nessun campo vincitore riconosciuto)`
    );
    return true;
  } catch (err) {
    console.error('[bootstrap] finalize fallito:', err.message);
    return false;
  }
}

async function pollBootstrapPage() {
  const st = readCache(BOOTSTRAP_STATE_FILE, { cursor: null, done: false, finalized: false, pagesFetched: 0 });
  if (st.finalized) return; // tutto fatto, non c'è più nulla da fare

  if (st.done) {
    // Fetch completo ma un finalize precedente non è andato a buon fine —
    // ritenta invece di restare bloccato per sempre.
    const raw = readCache(BOOTSTRAP_RAW_FILE, []);
    if (_finalizeBootstrap(raw)) { st.finalized = true; writeCache(BOOTSTRAP_STATE_FILE, st); }
    return;
  }

  if (st.pagesFetched >= BOOTSTRAP_MAX_PAGES) {
    console.error(`[bootstrap] limite di sicurezza (${BOOTSTRAP_MAX_PAGES} pagine) raggiunto, mi fermo qui`);
    st.done = true;
    writeCache(BOOTSTRAP_STATE_FILE, st);
    return;
  }

  try {
    const { items, nextCursor } = await _fetchResolvedBattlesPage(st.cursor);
    const raw = readCache(BOOTSTRAP_RAW_FILE, []);
    raw.push(...items);
    writeCache(BOOTSTRAP_RAW_FILE, raw);

    st.pagesFetched++;
    st.cursor = nextCursor;

    if (!nextCursor) {
      st.done = true;
      writeCache(BOOTSTRAP_STATE_FILE, st);
      console.log(`[bootstrap] fetch completato: ${st.pagesFetched} pagine, ${raw.length} battaglie risolte totali`);
      if (_finalizeBootstrap(raw)) { st.finalized = true; writeCache(BOOTSTRAP_STATE_FILE, st); }
    } else {
      writeCache(BOOTSTRAP_STATE_FILE, st);
      console.log(`[bootstrap] pagina ${st.pagesFetched} (${items.length} battaglie, ${raw.length} totali)`);
    }
  } catch (err) {
    // Nessun avanzamento del cursore: il prossimo tick ritenta la STESSA pagina.
    console.error('[bootstrap] pagina fallita, riprovo al prossimo minuto:', err.message);
  }
}

// ═══════════════════════════════════════════════════════════════════════
// STORICO OWNERSHIP REGIONI — SORGENTE ESTERNA (spywarera.com)
// (vedi nota (5) in testa al file)
// ═══════════════════════════════════════════════════════════════════════
const EXTERNAL_HISTORY_URL = 'https://spywarera.com/timemachine/map/events';
const EXTERNAL_HISTORY_TIMEOUT_MS = 20000; // risposta ~1,3MB e cresce, margine largo
const EXTERNAL_HISTORY_STATUS_FILE = 'region-history-external-status';

async function _fetchExternalHistory() {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), EXTERNAL_HISTORY_TIMEOUT_MS);
  try {
    const res = await fetch(EXTERNAL_HISTORY_URL, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!data || typeof data.initialOwnership !== 'object' || !Array.isArray(data.events)) {
      throw new Error('formato inatteso (initialOwnership/events mancanti)');
    }
    return data;
  } finally {
    clearTimeout(timer);
  }
}

/** Sincronizza region-history-keyframes/events.json con spywarera.com,
 *  trattandolo come fonte di verità (più affidabile del nostro polling) e
 *  usando i nostri eventi già catturati solo per il "ponte" oltre l'ultimo
 *  evento che spywarera conosce. Fallisce in modo silenzioso (log + return):
 *  nessun impatto sul client, che legge sempre e solo i file locali.
 */
async function pollExternalHistory() {
  let external;
  try {
    external = await _fetchExternalHistory();
  } catch (err) {
    console.error('[region-history-external] fetch spywarera fallito, mantengo lo stato attuale:', err.message);
    return;
  }

  const externalEvents = external.events
    .map(e => ({ ts: Date.parse(e.ts), regionId: e.regionId, toCountry: e.toCountry }))
    .filter(e => Number.isFinite(e.ts))
    .sort((a, b) => a.ts - b.ts);

  const externalLastTs = externalEvents.length
    ? externalEvents[externalEvents.length - 1].ts
    : GENESIS_TS;

  // Ponte: nostri eventi già osservati DOPO l'ultimo evento noto a
  // spywarera — copre il ritardo fra il loro poll e "adesso".
  const ownEvents = readCache(REGION_EVENTS_FILE, []);
  const bridgeEvents = ownEvents.filter(e => e.ts > externalLastTs);
  const mergedEvents = [...externalEvents, ...bridgeEvents];

  writeCache(REGION_KEYFRAMES_FILE, [{ ts: GENESIS_TS, regions: external.initialOwnership }]);
  writeCache(REGION_EVENTS_FILE, mergedEvents);
  recomputeContestCounts();
  writeCache(EXTERNAL_HISTORY_STATUS_FILE, {
    fetchedAt: Date.now(),
    generatedAt: external.generatedAt,
    externalEventsCount: externalEvents.length,
    externalLastTs,
    bridgeEventsCount: bridgeEvents.length,
  });

  console.log(
    `[region-history-external] sync con spywarera.com: ${externalEvents.length} eventi esterni ` +
    `(fino a ${new Date(externalLastTs).toISOString()}) + ${bridgeEvents.length} eventi propri più recenti`
  );
}

// ---------------------------------------------------------------------------
// SCHEDULER: ogni endpoint ha un proprio intervallo e un proprio offset
// (minuto di partenza), così le chiamate a WarEra non si accumulano mai
// nello stesso istante. Sintassi cron: minuto ora giornoMese mese giornoSett.
// ---------------------------------------------------------------------------
cron.schedule('0,10,20,30,40,50 * * * *', pollCountries);              // ogni 10 min, :00
cron.schedule('5,20,35,50 * * * *', pollMap);                          // ogni 15 min, :05
cron.schedule('15 * * * *', pollRegionsObject);                        // ogni ora, :15 (alimenta anche la region-history)
cron.schedule('3,13,23,33,43,53 * * * *', pollAlliances);              // ogni 10 min, :03
cron.schedule('11,21,31,41,51 * * * *', pollParties);                  // ogni 10 min, :11
cron.schedule('8,23,38,53 * * * *', pollDiplomacy);                    // ogni 15 min, :08 (alimenta anche il ticker stats)
cron.schedule('1,4,7,10,13,16,19,22,25,28,31,34,37,40,43,46,49,52,55,58 * * * *', pollBattles); // ogni 3 min, :01
cron.schedule('2,5,8,11,14,17,20,23,26,29,32,35,38,41,44,47,50,53,56,59 * * * *', pollElections); // ogni 3 min, :02
cron.schedule('9,24,39,54 * * * *', pollGameEvents);                  // ogni 15 min, :09 (nota 6)
cron.schedule('12,42 * * * *', pollMuDirectory);            // ogni 30 min, :12 (directory unità militari)
cron.schedule('36 * * * *', pollCitizens);                  // ogni ora, :36 (censimento cittadini)
// Bootstrap storico — DISATTIVATO (round 4): troppo lento (1 pagina/min,
// poteva metterci ore/giorni) e comunque reso ridondante da
// pollExternalHistory qui sotto, che sovrascrive region-history-keyframes/
// events.json entro l'ora con una fonte già completa e più affidabile.
// Funzione e endpoint /bootstrap-status lasciati intatti (nessun dato
// perso, si può riattivare togliendo il commento) — vedi nota (4)/(5) in
// testa al file.
// cron.schedule('* * * * *', pollBootstrapPage);
// Sync con la sorgente esterna — offset :25, dopo pollRegionsObject (:15)
// così il "ponte" filtra eventi propri già scritti in quel giro, ma non è
// un requisito stretto (i due giri non si sovrappongono mai per orario).
cron.schedule('25 * * * *', pollExternalHistory);
cron.schedule('18 */6 * * *', pollCreditProfiles);          // ogni 6 ore, :18
// ── Archivio battaglie / spese di guerra (server/battleArchive.js) ──
// Giro INCREMENTALE: leggero (1-2 richieste), gira tutto il giorno.
// Offset :06 e :16 per non cadere addosso a nessun altro poll.
cron.schedule('6,26,46 * * * *', pollBattleArchive);        // ogni 20 min, :06
cron.schedule('16,36,56 * * * *', pollMercArchive);         // ogni 20 min, :16
// BOOTSTRAP: pesante, quindi SOLO di notte italiana (02:00-06:59) quando il
// gioco e' vuoto — richiesta esplicita dell'utente. Il cron gia' restringe
// le ore, e _inQuietHours() dentro il modulo ripete il controllo per il caso
// di un riavvio pm2 in pieno giorno (il primo giro non passa dal cron).
cron.schedule('* 2-6 * * *', pollBattleArchiveBootstrap, { timezone: BOOT_ARCHIVE_TZ });
cron.schedule('* 2-6 * * *', pollMercArchiveBootstrap, { timezone: BOOT_ARCHIVE_TZ });
// Guerra delle righe d'archivio scritte prima di `wr` (scheda "Guerre"): una
// nottata, solo pagine di battle.getBattles, poi non fa piu' niente.
cron.schedule('*/2 2-6 * * *', pollBattleWarBackfill, { timezone: BOOT_ARCHIVE_TZ });
// Chi INCASSA i contratti (unita' vincitrice), dal 2026-11-13: stesso schema,
// archivio e cursore suoi. Vedi la sezione "FLUSSO" di battleArchive.js.
cron.schedule('* 2-6 * * *', pollMercMuBootstrap, { timezone: BOOT_ARCHIVE_TZ });
// Danni per unita' (server/muBattleDamage.js): il giro incrementale tre
// minuti dopo quello dell'archivio, da cui prende le battaglie nuove; il
// recupero di notte come i bootstrap qui sopra, al secondo :30 per non
// partire nello stesso istante.
cron.schedule('9,29,49 * * * *', pollMuBattleDamage);       // ogni 20 min, :09
cron.schedule('30 * 2-6 * * *', pollMuBattleDamageBackfill, { timezone: MU_DAMAGE_TZ });
// Finanziamenti fra nazioni: ~36 al giorno in tutto il mondo, e il giro si
// ferma al primo id gia' visto — cioe' quasi sempre UNA richiesta. Offset
// :11 per non cadere addosso ai due giri dell'archivio (:06 e :16).
cron.schedule('11,31,51 * * * *', pollMoneyTransfers);
// Donazioni: come i bonifici (l'API ne ricorda una finestra corta), ma sono
// molte di piu': un giro ogni 10 minuti, a :07 per non cadere sugli altri.
cron.schedule('7,17,27,37,47,57 * * * *', pollDonations);
cron.schedule('4,34 * * * *', refreshPoliticalHistory);     // ogni 30 min: riassunti elezioni + nomi dei presidenti
cron.schedule('48 * * * *', pollAllianceHistory);           // ogni ora, :48       // ogni 20 min, :11
cron.schedule('45 */6 * * *', pollProxyIndex);               // ogni 6 ore, :45 (radar dei proxy)
// Cambio giorno di gioco: 02:00 italiane, non UTC — da cui il fuso
// esplicito (il server può stare ovunque). Minuto :01 per essere sicuri di
// leggere il giro di pollCountries delle :00.
cron.schedule('1 2 * * *', snapshotDailyDamage, { timezone: DAILY_DAMAGE_TZ });

// WarEra+ danno: un campione ogni ORA, alle :12. Il gioco ricalcola le
// classifiche una volta all'ora verso le hh:01, e il poll delle :10 e' il
// primo che contiene quell'aggiornamento: campionare prima (alle :02, come
// si faceva) leggeva il valore VECCHIO e metteva il danno di ogni ora
// sull'etichetta dell'ora dopo. Mezz'ora non serve: fra un aggiornamento
// e l'altro il cumulato e' fermo, e il secchio in mezzo usciva a zero.
// Vedi "E POI DI NUOVO UN'ORA" in testa a damageTimeline.js.
cron.schedule('12 * * * *', () => { try { sampleDamage(); } catch (err) { console.error('[damage-timeline] campione fallito:', err.message); } });
// Durate della pillola dal gioco (una chiamata, ogni 6 ore): se WarEra
// ribilancia +60%/8h, la ricostruzione all'indietro deve seguirlo.
cron.schedule('40 */6 * * *', () => { refreshPillConfig().catch(() => {}); });

// WarEra+ prezzi: un campione all'ora, alle :27 — un minuto libero fra
// quelli gia' occupati, e nessun vincolo di orario perche' il mercato non
// ha un tick di gioco a cui allinearsi. UNA richiesta pubblica che porta
// tutte le risorse: ventiquattro al giorno in totale.
cron.schedule('27 * * * *', pollPrices);

// WarEra+ soldi negli ordini d'acquisto: un campione all'ora alle :42, fuori
// dai minuti dei prezzi (:27) e dei bonifici (:11,:31,:51). Un batch pubblico
// di getTopOrders, una procedura per risorsa.
cron.schedule('42 * * * *', pollOrderMoney);

// WarEra+ articoli: gli ultimi ogni 5 minuti, i numeri delle ultime 48 ore ogni
// 30 (5 pagine), le edizioni finite del giornale una volta l'ora (vedi articles.js).
cron.schedule('4,9,14,19,24,29,34,39,44,49,54,59 * * * *', pollArticles);
cron.schedule('16,46 * * * *', refreshStats);
cron.schedule('21 * * * *', () => { congelaEdizioni().catch(err => console.error('[digest] edizioni:', err.message)); });

// WarEra+ mercato dell'equipaggiamento: ogni 10 minuti, ai minuti :08 (fuori
// dai bonifici :11/:31/:51, dai prezzi :27 e dagli ordini :42). ~45 richieste a
// giro: vendite e craft si leggono tutti, le casse e gli smontaggi si
// campionano (vedi server/gearMarket.js).
cron.schedule('8,18,28,38,48,58 * * * *', () => { pollGearMarket().catch(err => console.error('[gear-market] giro:', err.message)); });

// WarEra+ ricchezza per categoria: il giro su tutta la classifica (~17.000
// getUserById, ~12 minuti) parte fra le 05:00 e le 06:59 italiane, dopo il
// censimento aziende che tiene occupata la chiave fino a li'. Ogni dieci
// minuti controlla se il giorno e' gia' fatto: quasi sempre non fa niente.
// WarEra+ (2026-12-21): non insieme al censimento aziende. Dal 20 novembre il
// censimento chiede la rosa a TUTTE le aziende e dura più di due ore
// (03:20 → ~05:40 italiane): alle 05:00 i due giri si sovrapponevano e la
// memoria toccava il limite di heap (SIGABRT quasi ogni notte da inizio
// dicembre). Il cron passa ogni 10 minuti fino alle 06:59: il giro parte
// appena il censimento ha finito e in due ore ne ha il tempo (~9 minuti).
cron.schedule('*/10 5-6 * * *', () => { if (censimentoInCorso()) return; sweepSeDovuto(); }, { timezone: 'Europe/Rome' });
// Le riserve per nazione, dopo il giro qui sopra (esce subito se il giorno c'e' gia').
cron.schedule('5,35 * * * *', () => { refreshReserves(); });

// Memoria, ogni 5 minuti nel log: per sapere quale giro la gonfia (vedi sopra).
cron.schedule('*/5 * * * *', () => {
  const m = process.memoryUsage();
  console.log(`[mem] heap ${Math.round(m.heapUsed / 1048576)} MB, rss ${Math.round(m.rss / 1048576)} MB${censimentoInCorso() ? ' (censimento aziende in corso)' : ''}`);
});

// WarEra+ tornei: ogni 3 minuti, al secondo :20 (lontano dai cron al
// minuto pieno). Tabellone e squadre dell'ultimo torneo di ogni tipo; la
// classifica settimanale solo ogni 10 minuti (vedi server/tournament.js).
cron.schedule('20 */3 * * * *', pollTournament);
// Fotografia della classifica settimanale ogni 6 ore, alle :55 UTC: quella
// delle 23:55 della domenica e' la lettura finale prima del reset del
// lunedi', e regge la settimana mobile di tutta la settimana dopo.
cron.schedule('0 55 5,11,17,23 * * *', snapshotWeekly, { timezone: 'UTC' });

// WarEra+ andamento battaglie: ogni minuto, al secondo :40. Il tick dura
// 2 minuti esatti, quindi un tick su due cade fra due giri e nessuno si
// perde. Il :40 tiene il giro lontano dallo scatto dei cron al minuto :00
// (gli altri poll partono tutti lì). Costo: 1 pagina di getBattles + un
// batch di classifiche solo per le battaglie col tick avanzato.
cron.schedule('40 * * * * *', pollBattleTimeline);

// La giornata storica: uno scatto al giorno alle 02:05 italiane. Dopo il
// cambio giorno di gioco (02:00) e dopo il poll delle nazioni delle :00,
// cosi' legge la cache appena riscritta invece di quella di ieri.
cron.schedule('5 2 * * *', () => {
  try { snapshotDay(); } catch (err) { console.error('[day-history] scatto fallito:', err.message); }
}, { timezone: DAILY_DAMAGE_TZ });

// WarEra+ censimento aziende: un giro al giorno alle 03:20 italiane, a
// gioco vuoto (~1.500 richieste lente, un'ora scarsa). Dopo il cambio
// giorno di gioco, quindi i salari di ieri sono una giornata intera.
cron.schedule('20 3 * * *', () => {
  avviaCensimento();
}, { timezone: DAILY_DAMAGE_TZ });

// Giro FUORI ORARIO, a mano (2026-10-29, richiesta esplicita: la rosa dei
// dipendenti appena aperta, senza aspettare la notte). Un file-segnale e
// non una rotta HTTP o una variabile d'ambiente: la rotta andrebbe
// protetta, e una env var pm2 se la porterebbe dietro a ogni riavvio
// (ogni restart rifarebbe un'ora e mezza di giro). Il file si consuma:
// vale una volta sola. Sul VPS:
//   touch ~/warera-cache-server/force-company-census
// ⚠️ È un'ora e mezza abbondante di richieste sulla chiave condivisa: di
// giorno solo se serve davvero (vedi la testata di companyCensus.js).
const CENSUS_FORCE_FLAG = path.join(__dirname, 'force-company-census');
cron.schedule('* * * * *', () => {
  if (!fs.existsSync(CENSUS_FORCE_FLAG)) return;
  try { fs.unlinkSync(CENSUS_FORCE_FLAG); } catch { return; }   // se non si cancella, non si rischia un giro a ogni minuto
  avviaCensimento({ motivo: 'forzato a mano', forza: true });
});

// Primo giro completo all'avvio (in ordine: countries prima, perché tutto
// il resto dipende dalla cache delle nazioni), così non si parte a vuoto.
(async () => {
  await pollCountries();
  await pollCitizens();   // dipende da countries; deve girare PRIMA di pollMuDirectory
  await pollMap();
  await pollRegionsObject();
  await pollAlliances();
  await pollParties();
  await pollDiplomacy();
  await pollBattles();
  await pollElections();
  await pollGameEvents();
  // Le durate della pillola PRIMA di pollMuDirectory: e' quel giro a
  // registrare le pillole, e senza durate ricostruirebbe l'ora della presa
  // con i valori di default invece che con quelli veri del gioco.
  await refreshPillConfig().catch(() => {});
  await pollMuDirectory();
  // await pollBootstrapPage(); // disattivato, vedi nota sopra al cron.schedule commentato
  await pollExternalHistory(); // sync subito con spywarera invece di aspettare fino a 1h
  await pollCreditProfiles();
  // Archivio battaglie: solo il giro incrementale all'avvio. Il bootstrap NON
  // si chiama qui — parte da solo alla prima notte utile (vedi cron sopra).
  await pollBattleArchive();
  await pollMercArchive();
  // Danni per unita': dopo l'archivio, da cui legge. Il primo giro della sua
  // vita costruisce anche la coda del recupero (che pero' gira solo di notte).
  pollMuBattleDamage().catch(err => console.error('[mu-battle-damage] avvio:', err.message));
  // Finanziamenti: giro subito e non al primo cron. Non è impazienza —
  // la finestra che l'API espone è di ~3 giorni e scorre, quindi ogni
  // minuto in cui questo modulo non guarda è un pezzo di storico che si
  // perde per sempre (vedi il blocco in testa a moneyTransfers.js).
  await pollMoneyTransfers();
  // Donazioni: stesso motivo, la finestra dell'API scorre. Senza await: il
  // primo giro sfoglia fino a 60 pagine e non deve ritardare l'avvio.
  pollDonations().catch(err => console.error('[donations] avvio:', err.message));
  // Prezzi: un campione subito. Costa una richiesta pubblica, e su un
  // riavvio a meta' pomeriggio evita che la candela di oggi si apra solo
  // alle :27 successive.
  await pollPrices();
  // Soldi negli ordini: un campione subito, per lo stesso motivo.
  await pollOrderMoney();
  // Ricchezza per categoria: solo se l'archivio e' vuoto, e senza await (12
  // minuti). Con l'archivio gia' avviato aspetta la finestra notturna.
  setTimeout(refreshReserves, 60 * 1000);   // riserve per nazione, se manca il giorno (citizenWealth.js)
  sweepAlPrimoAvvio().catch(err => console.error('[player-parts] avvio:', err.message));
  // Articoli: gli ultimi subito, poi l'archivio all'indietro con calma (una
  // pagina ogni 4 secondi, riprende dal cursore salvato). Senza await.
  pollArticles().then(backfillArticles).catch(err => console.error('[articles] avvio:', err.message));
  // Mercato dell'equipaggiamento: senza await, il primo avvio sfoglia ~450
  // pagine con calma (qualche minuto); con l'archivio gia' pieno non fa niente.
  bootstrapGearMarket()
    .then(() => backfillOpenCases())
    .catch(err => console.error('[gear-market] avvio:', err.message));
  // Tornei: senza await, la prima classifica settimanale pesa 2 MB e non
  // deve ritardare il resto dell'avvio.
  pollTournament().catch(err => console.error('[tournament] avvio:', err.message));
  // Alleanze: senza await. Il primo giro della vita del file sfoglia ~115
  // pagine (un paio di minuti) e non deve ritardare il resto dell'avvio;
  // dopo, e' una richiesta per famiglia.
  pollAllianceHistory().catch(err => console.error('[alliance-history] avvio:', err.message));
  // Primissimo avvio: senza scatto il "danno di oggi" resterebbe muto fino
  // alle 02:00 successive. Se ne fa uno subito — vale meno (parte da adesso,
  // non dal cambio giorno), e infatti il client mostra l'ora dello scatto
  // invece di dire "oggi" quando non è delle 02:00.
  if (!readCache(DAILY_DAMAGE_FILE, null)) snapshotDailyDamage();

  // Primo campione della timeline subito, non al prossimo :55: e' la BASE
  // della prima differenza, e finche' non esiste nessun'ora si chiude. Un
  // riavvio a meta' ora fa quindi perdere al massimo l'ora in corso, non
  // l'ora successiva. (Il campione porta con se' il proprio timestamp, la
  // griglia oraria resta allineata comunque.)
  try { sampleDamage(); } catch (err) { console.error('[damage-timeline] campione iniziale fallito:', err.message); }

  // Aggregati per regione: il conteggio delle contese si riallinea da solo
  // al prossimo evento, ma su un server già avviato da tempo il prossimo
  // evento può essere fra ore — meglio averli subito. L'intensità bellica
  // gira su un dataset fermo: una volta sola, se non è già stata calcolata.
  // Radar dei proxy: al primo avvio in assoluto costa ~50 richieste (deve
  // risolvere la lingua di tutti i membri di governo). Ai riavvii successivi
  // l'indice c'è già e ci pensa il cron, così un pm2 restart non paga quel
  // conto ogni volta.
  if (!readCache('proxy-index', null)) pollProxyIndex();

  // Censimento aziende: solo se non c'e' mai stata una fotografia, e senza
  // await (un'ora di giro lento). Ai riavvii successivi ci pensa il cron
  // delle 03:20, cosi' un pm2 restart a meta' pomeriggio non lo rifa'.
  if (companyCensusDovuto()) {
    avviaCensimento({ motivo: 'primo avvio' });
  }

  if (!readCache('region-contest-counts', null)) recomputeContestCounts();
  if (!readCache('region-war-intensity', null)) computeHistoricalWarIntensity();
})();

// ---------------------------------------------------------------------------
// ENDPOINT esposti al tool WarEra+ (nginx li smista da /warera-cache/*)
// ---------------------------------------------------------------------------
app.get('/countries', (req, res) => sendCacheFile(req, res, 'countries', { fetchedAt: null, data: [] }));
app.get('/map', (req, res) => sendCacheFile(req, res, 'map', { fetchedAt: null, data: [] }));
app.get('/regions', (req, res) => sendCacheFile(req, res, 'regions', { fetchedAt: null, data: [] }));
app.get('/alliances', (req, res) => sendCacheFile(req, res, 'alliances', { fetchedAt: null, data: [] }));

app.get('/parties', (req, res) => {
  const { countryId } = req.query;
  const cache = readCacheShared('parties-by-country', { fetchedAt: null, data: {} });
  const list = countryId ? (cache.data[countryId] || []) : [];
  res.json({ fetchedAt: cache.fetchedAt, data: list });
});

app.get('/parties-detail', (req, res) => sendCacheFile(req, res, 'parties-detail', { fetchedAt: null, data: [] }));

// `countryId` = una nazione (risposta: array, forma storica).
// `countryIds` = più nazioni in UNA richiesta (risposta: {countryId: array}).
// La seconda serve al pannello alleanza, che disegna il parlamento di ogni
// membro: una richiesta per nazione significava venti round-trip per un
// blocco da venti, ed è la ragione per cui i congressi comparivano più
// lentamente di quando la stessa fase passava da un solo batch tRPC.
// Il file di cache è già tutto in memoria qui: servirne venti fette o una
// costa lo stesso.
// WarEra+: `?open=1` — solo le elezioni NON ancora chiuse (candidatura o
// voto in corso), per tutte le nazioni. È quello che serve ai due ticker
// (mappa e Political), che prima chiedevano a WarEra le elezioni di tutte
// e ~180 le nazioni ad ogni giro, tutte insieme, passando dal proxy /trpc:
// erano la maggior parte dei timeout nel log. La lista completa con lo
// storico pesa ~5,5 MB (650 KB gzip) e ai ticker ne serve una manciata;
// quelle chiuse non cambiano più, quindi qui non servono affatto.
function _electionTs(s) {
  if (!s) return NaN;
  const iso = /Z$|[+-]\d\d:?\d\d$/.test(s) ? s : s + 'Z';
  return Date.parse(iso);
}

app.get('/elections', (req, res) => {
  const { countryId, countryIds, open, closed } = req.query;
  const cache = readCacheShared('elections-by-country', { fetchedAt: null, data: {} });
  // WarEra+: `?closed=H` — le elezioni il cui voto si è chiuso nelle ultime
  // H ore (massimo una settimana), per tutte le nazioni. Le usa il riepilogo
  // della vista Elezioni ("Appena chiuse"), che a un clic rifà sulla mappa
  // l'onda del vincitore (src/diplomacy/electionsLive.js). Poche righe.
  if (closed) {
    const now = Date.now();
    const hours = Math.min(168, Math.max(1, Number(closed) || 48));
    const since = now - hours * 3600e3;
    const out = {};
    for (const [id, list] of Object.entries(cache.data || {})) {
      const chiuse = (list || []).filter(e => { const t = _electionTs(e.votesEndAt); return t >= since && t <= now; });
      if (chiuse.length) out[id] = chiuse;
    }
    return res.json({ fetchedAt: cache.fetchedAt, closed: true, hours, data: out });
  }
  if (open) {
    const now = Date.now();
    const out = {};
    for (const [id, list] of Object.entries(cache.data || {})) {
      const aperte = (list || []).filter(e => _electionTs(e.votesEndAt) >= now);
      if (aperte.length) out[id] = aperte;
    }
    return res.json({ fetchedAt: cache.fetchedAt, open: true, data: out });
  }
  if (countryIds) {
    const out = {};
    for (const id of String(countryIds).split(',').map(s => s.trim()).filter(Boolean)) {
      out[id] = cache.data[id] || [];
    }
    return res.json({ fetchedAt: cache.fetchedAt, data: out });
  }
  const list = countryId ? (cache.data[countryId] || []) : [];
  res.json({ fetchedAt: cache.fetchedAt, data: list });
});

app.get('/election/:id', (req, res) => {
  const detail = readElectionDetail(req.params.id);
  if (!detail) return res.json({ fetchedAt: null, resolved: false, data: null });
  res.json(detail);
});

// Stessa ragione di `countryIds` qui sopra, per i DETTAGLI elezione: il
// pannello alleanza ne chiede uno per nazione. Risposta {electionId: data},
// con le elezioni mai viste dal server semplicemente assenti.
app.get('/elections-detail', (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(s => s.trim()).filter(Boolean);
  const out = {};
  for (const id of ids) {
    const detail = readElectionDetail(id);
    if (detail?.data) out[id] = detail.data;
  }
  res.json({ data: out });
});

// Nome e avatar dei giocatori indicati — vedi resolveUsersLite.
// WarEra+ 2026-11-08: lo stile di gioco ('war' | 'eco' | 'mixed' |
// 'undecided') viaggia con nome e avatar. Political lo disegnava dalle
// skills di `getUserLite`, che dal 7 novembre non le porta più; rileggere
// getUserById per ogni iscritto di un partito sarebbe ~6 KB a testa per un
// pallino. Qui c'è già, calcolato dal giro di pollMuDirectory: una mappa
// userId → lettera, ~17.000 voci, rifatta a ogni giro (non il file intero
// in RAM, che porta anche le statistiche).
let _psIndex = null;
function refreshPlaystyleIndex(userCountries) {
  const m = new Map();
  for (const [id, e] of Object.entries(userCountries || {})) if (e?.[2]) m.set(id, e[2]);
  _psIndex = m;
}
function playstyleIndex() {
  if (!_psIndex) refreshPlaystyleIndex(readCache(MU_USER_COUNTRIES_FILE, { data: {} }).data);
  return _psIndex;
}

// WarEra+: la classifica INTERA di un tipo (righe compatte { u, c, m, v, r }),
// al posto della ranking.getRanking che dalla v0.28.3 si ferma a 100. Il
// browser ne farebbe 300-400 pagine da solo; qui sono gia' in memoria
// (server/fullRanking.js). 503 finche' il primo giro non e' finito: il client
// ripiega sui primi 100 e lo dichiara.
app.get('/ranking-full', (req, res) => {
  const type = String(req.query.type || '');
  if (!FULL_RANKING_TYPES.includes(type)) return res.status(400).json({ error: 'tipo non previsto' });
  const e = cachedFullRanking(type);
  if (!e) {
    getFullRanking(type).catch(() => {});
    return res.status(503).json({ error: 'classifica in preparazione' });
  }
  // Il corpo e' gia' compresso, uno per versione (vedi fullRanking.js).
  res.set('Content-Type', 'application/json; charset=utf-8');
  res.set('Vary', 'Accept-Encoding');
  res.set('Cache-Control', 'public, max-age=300');
  if (!/\bgzip\b/.test(req.headers['accept-encoding'] || '')) return res.send(zlib.gunzipSync(e.gz));
  res.set('Content-Encoding', 'gzip');
  return res.send(e.gz);
});

app.get('/users-lite', async (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length) return res.json({ data: {} });
  try {
    const data = await resolveUsersLite(ids);
    const ps = playstyleIndex();
    // Solo su chi ha già nome e avatar: una voce senza nome farebbe credere
    // ai client (fetchNames di Giocatori) che il nome sia stato risolto.
    for (const id of ids) {
      const code = ps.get(id);
      if (code && data[id]) data[id].ps = PS_CODE[code] || null;
    }
    res.json({ data });
  } catch (err) {
    console.error('[users-lite] richiesta fallita:', err.message);
    res.json({ data: {} });
  }
});

// Gli articoli del gioco: filtri per lingua, categoria, nazione, autore, testo
// (server/articles.js). 404 = sqlite non c'e': il client ricade sull'API del gioco.
app.get('/articles', (req, res) => {
  try {
    const out = readArticles(req.query);
    if (!out) return res.status(404).json({ error: 'articoli non disponibili' });
    res.set('Cache-Control', 'public, max-age=60');
    res.json(out);
  } catch (err) {
    console.error('[articles] richiesta fallita:', err.message);
    res.status(500).json({ error: 'articoli non disponibili' });
  }
});
app.get('/articles/facets', (req, res) => {
  const out = readFacets(req.query.days);
  if (!out) return res.status(404).json({ error: 'articoli non disponibili' });
  res.set('Cache-Control', 'public, max-age=300');
  res.json(out);
});

// Il giornale: i fatti di un giorno, o delle ultime 24 ore (server/digest.js).
// Le letture sono le stesse delle rotte che servono le altre sezioni.
initDigest({
  regionEvents: () => readCacheShared(REGION_EVENTS_FILE, []),
  battleArchive: () => readBattleArchive(),
  prices: (giorni) => readPriceHistory(giorni),
  transfers: () => readMoneyTransfers(),
  alliances: () => readAllianceHistory(),
  elections: () => readCacheShared('elections-by-country', { data: {} }),
  damageBetween: (da, a) => damageBetween(da, a),
  donations: (giorni) => readDonationsByCountry(giorni),
  migrations: (giorni) => readMigrationFlows(giorni, { userInfo: readCacheShared(MU_USER_COUNTRIES_FILE, { data: {} }).data || {} }),
  users: (ids) => resolveUsersLite(ids),
});
app.get('/digest', async (req, res) => {
  try {
    const out = await readDigest(req.query.day ? String(req.query.day) : null);
    if (!out) return res.status(400).json({ error: 'day' });
    res.set('Cache-Control', 'public, max-age=120');
    res.json(out);
  } catch (err) {
    console.error('[digest] richiesta fallita:', err.message);
    res.status(500).json({ error: 'giornale non disponibile' });
  }
});

// Quanti cittadini ha ogni nazione ADESSO (censimento, vedi pollCitizens),
// piu' quanti si sono registrati nelle ultime 24 ore e negli ultimi 7 giorni.
// Gli elenchi di userId restano sul server: al client servono i conteggi.
app.get('/citizens', (req, res) => {
  const cache = readCacheShared(CITIZENS_FILE, { fetchedAt: null, data: {} });
  const out = {};
  for (const [countryId, row] of Object.entries(cache.data || {})) {
    if (req.query.countryId && req.query.countryId !== countryId) continue;
    // n10/known assenti sulle fotografie scattate prima di quel campo:
    // null, e il client lo tratta come "non ancora" invece che come zero.
    out[countryId] = { n: row.n || 0, new24h: row.new24h || 0, new7d: row.new7d || 0, n10: row.n10 ?? null, known: row.known ?? null };
  }
  res.json({ fetchedAt: cache.fetchedAt, data: out });
});

// Cittadini di UNA nazione con le loro statistiche (vedi citizenStats).
// `limit` taglia l'elenco ai piu' forti per danno settimanale: il client
// non ha bisogno di 3.500 righe tutte insieme, e la risposta resta sotto
// il centinaio di KB.
app.get('/country-citizens', (req, res) => {
  const countryId = String(req.query.countryId || '');
  if (!countryId) return res.status(400).json({ error: 'countryId mancante' });
  // Tetto 20.000 (era 5.000): una nazione intera, anche l'Algeria (~10.000).
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 500, 1), 20000);
  // I campi di combattimento ([11..16] di citizenStats) solo a chi li
  // chiede: la vista Statistiche nazioni non li usa, e sono ~60 byte a riga
  // in più su elenchi che arrivano a 10.000 righe.
  const combat = req.query.fields === 'combat';

  const census = readCacheShared(CITIZENS_FILE, { fetchedAt: null, data: {} });
  const row = census.data?.[countryId];
  if (!row) return res.json({ fetchedAt: census.fetchedAt, total: 0, known: 0, data: [] });

  const userCountries = readCacheShared(MU_USER_COUNTRIES_FILE, { data: {} }).data || {};
  const out = [];
  for (const id of row.ids || []) {
    const entry = userCountries[id];
    const st = entry?.[4];
    if (!st) continue;              // skill/stat non ancora risolte per questo utente
    out.push({
      id,
      u: st[0], a: st[1], lv: st[2], mr: st[3],
      wk: st[4], dmg: st[5], w: st[6], b: st[7], atk: st[8], seen: st[9],
      // Assente sulle voci risolte prima che questo campo esistesse: si
      // riempie da solo al prossimo giro di refresh di quell'utente.
      pr: st[10] ?? null,
      // Quando è stata scattata QUESTA riga (entry[1] = ultima risoluzione
      // di questo utente). Il `fetchedAt` in testa alla risposta è del
      // censimento, non delle statistiche: righe diverse hanno età diverse
      // perché il refresh gira a fette, e il client lo dichiara invece di
      // far sembrare tutto appena sceso dal gioco.
      ts: entry[1] || null,
      // classifyPlaystyle qui dentro ritorna il codice compatto ('w'/'e'/
      // 'm'/'u', vedi muPlaystyle), non l'oggetto della gemella client:
      // si espande al nome che il client usa.
      ps: PS_CODE[entry[2]] || null,
      // Assenti (undefined → null) finché il giro non ha riletto quell'utente.
      ...(combat ? { bE: st[11] ?? null, dE: st[12] ?? null, aC: st[13] ?? null, pc: st[14] ?? null, cc: st[15] ?? null, cd: st[16] ?? null } : {}),
    });
  }
  out.sort((a, b) => (b.wk || 0) - (a.wk || 0));
  res.json({
    fetchedAt: census.fetchedAt,
    total: row.n || (row.ids?.length ?? 0),
    known: out.length,
    data: out.slice(0, limit),
  });
});

app.get('/diplomacy', (req, res) => sendCacheFile(req, res, 'diplomacy', { fetchedAt: null, data: [] }));
app.get('/battles', (req, res) => sendCacheFile(req, res, 'battles', { fetchedAt: null, data: [] }));
app.get('/battle-regions', (req, res) => sendCacheFile(req, res, 'battle-regions', { fetchedAt: null, data: [] }));

app.get('/mu-directory', (req, res) => sendCacheFile(req, res, 'mu-directory', { fetchedAt: null, data: [] }));
app.get('/mu-playstyle-by-country', (req, res) => sendCacheFile(req, res, 'mu-playstyle-by-country', { fetchedAt: null, data: {} }));
// Scatto del danno settimanale al cambio giorno di gioco — vedi
// snapshotDailyDamage. { takenAt, tz, byCountry: {countryId: danno} }
app.get('/daily-damage', (req, res) => sendCacheFile(req, res, DAILY_DAMAGE_FILE, { takenAt: null, tz: DAILY_DAMAGE_TZ, byCountry: {}, byMu: {} }));
// Storico giornaliero del danno di UNA unità (?mu=id) o nazione (?country=id)
// — vedi archiveDailyDamage. Una serie per richiesta: il file intero cresce
// di ~40 KB al giorno e non va mandato al browser.
app.get('/damage-history', (req, res) => {
  const mu = typeof req.query.mu === 'string' ? req.query.mu : null;
  const country = typeof req.query.country === 'string' ? req.query.country : null;
  if (!mu === !country) return res.status(400).json({ error: 'serve ?mu=<id> oppure ?country=<id>' });
  res.json({ tz: DAILY_DAMAGE_TZ, id: mu || country, kind: mu ? 'mu' : 'country', days: readDamageHistory({ mu, country }) });
});

// Storico di UNA nazione: [[ts, war, eco, mixed, undecided, known, ...g20], ...].
// Una nazione per richiesta e non tutto insieme: il file intero è di qualche
// MB, la serie di un paese sono decine di KB. `since` (epoch ms) taglia la
// coda vecchia lato server, così il client non scarica un mese per
// disegnare un confronto di 24 ore.
//
// `countryIds` (elenco separato da virgole) serve al pannello ALLEANZA, che
// somma i movimenti di tutte le nazioni membre: una richiesta sola invece di
// una per nazione, perche' ogni richiesta rilegge e riparsa da zero l'intero
// file di storico (qualche MB) — ventuno richieste in parallelo per un blocco
// grande sarebbero ventuno parse. La risposta in quel caso e' un oggetto
// { countryId: serie }, non un array: forma diversa apposta, cosi' un client
// che chiede `countryId` (singolo) non riceve mai qualcosa di inatteso.
app.get('/mu-playstyle-history', (req, res) => {
  const { countryId, countryIds } = req.query;
  const cache = readCacheShared(MU_PLAYSTYLE_HISTORY_FILE, { fetchedAt: null, data: {} });
  const since = req.query.since ? Number(req.query.since) : 0;
  const seriesOf = id => (cache.data[id] || []).filter(row => row[0] >= since);

  if (countryIds) {
    const ids = String(countryIds).split(',').map(s => s.trim()).filter(Boolean).slice(0, MU_PLAYSTYLE_HISTORY_MAX_IDS);
    const data = {};
    for (const id of ids) data[id] = seriesOf(id);
    return res.json({ fetchedAt: cache.fetchedAt, data });
  }

  if (!countryId) return res.json({ fetchedAt: cache.fetchedAt, data: [] });
  res.json({ fetchedAt: cache.fetchedAt, countryId, data: seriesOf(countryId) });
});

app.get('/ticker', (req, res) => {
  const since = req.query.since ? Number(req.query.since) : 0;
  res.json(Number.isFinite(since) ? leggiTicker(since) : []);
});

// ── /ticker/summary — versione AGGREGATA di /ticker ────────────────────────
// Perché esiste: il client non usa i singoli eventi di popolazione/tesoro,
// li aggrega per nazione su una finestra e mostra un solo messaggio per
// nazione. Scaricare l'intero storico grezzo per farlo significa spedire
// megabyte (misurato: 1,4 MB già con 43 ore di storico, e la ritenzione è a
// 14 giorni) ogni 5 minuti a ogni browser — su mobile è insostenibile.
// Qui l'aggregazione la fa il server, una volta, e manda qualche KB.
//
// L'aggregazione è la STESSA di src/app/newsTicker.js:_aggregate — se ne
// tocchi una vanno allineate entrambe:
//   - popolazione: additiva -> ultimo.value - primo.prevValue (esatto), o
//     somma dei delta per le voci vecchie senza value/prevValue;
//   - tesoro: variazioni PERCENTUALI successive, che non si sommano -> si
//     compongono moltiplicando i fattori (fallback), o valore assoluto.
// Le soglie di visualizzazione (MIN_TREASURY_PCT) e il filtro sulle top N
// nazioni restano al client: qui si aggrega e basta.
//
// Query: ?since=<ts>            finestra degli eventi PUNTUALI (guerre/sworn)
//        &windows=<ts1>,<ts2>   una o più finestre da aggregare
//
// WarEra+ (2026-12-23): ogni evento ha ormai `value` e `prevValue` (le voci
// vecchie senza sono uscite dalla ritenzione), quindi basta il caso esatto:
// primo prevValue e ultimo value della finestra, due letture su indice per
// nazione. Prima si scorrevano 66.000 oggetti tenuti in memoria.
function _aggregateTickerWindow(sinceTs) {
  const serie = (cat, su) => {
    const out = {};
    for (const { cid } of q('SELECT DISTINCT cid FROM ticker WHERE cat = ? AND json IS NULL').all(cat)) {
      const primo = q('SELECT p FROM ticker WHERE cat = ? AND cid = ? AND ts >= ? AND json IS NULL ORDER BY ts LIMIT 1').get(cat, cid, sinceTs);
      if (!primo) continue;
      const ultimo = q('SELECT v FROM ticker WHERE cat = ? AND cid = ? AND ts >= ? AND json IS NULL ORDER BY ts DESC LIMIT 1').get(cat, cid, sinceTs);
      const x = su(primo.p, ultimo.v);
      if (x) out[cid] = x;
    }
    return out;
  };
  return {
    population: serie('population', (da, a) => a - da),
    // Arrotondato a 3 decimali: oltre è rumore, e ogni cifra in più è peso
    // in rete moltiplicato per il numero di nazioni e di finestre.
    wealth: serie('wealth', (da, a) => (da ? Math.round((a - da) / Math.abs(da) * 100 * 1000) / 1000 : 0)),
  };
}

app.get('/ticker/summary', (req, res) => {
  const windows = String(req.query.windows || '')
    .split(',')
    .map(w => Number(w))
    .filter(w => Number.isFinite(w) && w > 0);
  const since = req.query.since ? Number(req.query.since) : Math.min(...windows, Date.now());

  const oldest = Math.min(since, ...(windows.length ? windows : [since]));
  if (!Number.isFinite(oldest)) return res.status(400).json({ error: 'since non valido' });

  // Eventi puntuali: hanno un istante e un testo proprio, vanno mandati
  // com'è (sono poche decine, non è quello il peso).
  const punctual = q(`SELECT json FROM ticker WHERE json IS NOT NULL AND ts >= ?
    AND cat IN ('war', 'sworn_new', 'sworn_removed', 'game_event') ORDER BY ts, seq`).all(since).map(r => JSON.parse(r.json));

  const aggregates = {};
  for (const w of windows) aggregates[w] = _aggregateTickerWindow(w);

  res.json({ now: Date.now(), oldestEvent: q('SELECT MIN(ts) AS t FROM ticker WHERE ts >= ?').get(oldest).t ?? null, punctual, aggregates });
});

// WarEra+ nuovi — time machine
app.get('/region-history/range', (req, res) => {
  const keyframes = readCacheShared(REGION_KEYFRAMES_FILE, []);
  const events = readCacheShared(REGION_EVENTS_FILE, []);
  if (!keyframes.length) return res.json({ min: null, max: null });
  const allTs = [...keyframes.map(k => k.ts), ...events.map(e => e.ts), Date.now()];
  res.json({ min: Math.min(...allTs), max: Math.max(...allTs) });
});

app.get('/region-history/at', (req, res) => {
  const ts = req.query.ts ? Number(req.query.ts) : Date.now();
  const keyframes = readCacheShared(REGION_KEYFRAMES_FILE, []);
  const events = readCacheShared(REGION_EVENTS_FILE, []);
  const result = _reconstructRegionsAt(keyframes, events, ts);
  res.json({ requestedTs: ts, baseTs: result.ts, regions: result.regions });
});

app.get('/region-history/contested', (req, res) => sendCacheFile(req, res, 'region-contest-counts', { fetchedAt: null, data: {} }));

app.get('/region-history/war-intensity', (req, res) => sendCacheFile(req, res, 'region-war-intensity', { fetchedAt: null, data: {} }));

app.get('/region-history/events', (req, res) => {
  const since = req.query.since ? Number(req.query.since) : 0;
  const until = req.query.until ? Number(req.query.until) : Date.now();
  const events = readCacheShared(REGION_EVENTS_FILE, []);
  res.json(events.filter(e => e.ts >= since && e.ts <= until));
});

app.get('/bootstrap-status', (req, res) => {
  const st = readCache(BOOTSTRAP_STATE_FILE, { cursor: null, done: false, finalized: false, pagesFetched: 0 });
  const battlesFetched = readCache(BOOTSTRAP_RAW_FILE, []).length;
  res.json({ ...st, battlesFetched });
});

app.get('/region-history/external-status', (req, res) => {
  res.json(readCache(EXTERNAL_HISTORY_STATUS_FILE, {
    fetchedAt: null, generatedAt: null, externalEventsCount: 0, externalLastTs: null, bridgeEventsCount: 0,
  }));
});

app.get('/credit-profiles', (req, res) => sendCacheFile(req, res, 'credit-profiles', { fetchedAt: null, data: {} }));

// ── Danni per unita' giorno per giorno (server/muBattleDamage.js) ──
// ?ids=a,b (fino a 10). Il giorno e' quello UTC in cui la battaglia FINISCE:
// giusto per settimane e cumulati, rumoroso giorno per giorno (vedi la testa
// del modulo). `coverageFrom` e' il primo giorno di cui sono state contate
// tutte le battaglie: prima, il client non disegna niente.
app.get('/mu-damage-history', (req, res) => {
  const ids = String(req.query.ids || '').split(',').map(s => s.trim()).filter(s => /^[0-9a-f]{24}$/i.test(s));
  if (!ids.length) return res.status(400).json({ error: 'serve ?ids=<id>,<id>' });
  res.json(readMuDamageHistory(ids));
});

// ── Archivio battaglie e spese di guerra (server/battleArchive.js) ──
// /battle-archive porta le righe compatte (chiavi corte: il file viaggia
// intero verso il browser, vedi il commento su _toRow nel modulo).
// /war-expenses e' derivato dai due archivi al momento della richiesta:
// costa niente e resta sempre coerente con l'ultimo giro di poll.
app.get('/battle-archive', (req, res) => res.json(readBattleArchive()));
app.get('/war-expenses', (req, res) => res.json(readWarExpenses()));
// Chi paga e chi incassa i contratti mercenari: pagante -> nazione dell'unita'
// vincitrice, giorno per giorno. Senza deploy risponde 404 e la scheda Spese
// di guerra resta com'era, senza colonna "incassato".
app.get('/war-flows', (req, res) => res.json(readWarFlows()));
app.get('/battle-archive/status', (req, res) => res.json(readArchiveStatus()));

// Finanziamenti fra nazioni (server/moneyTransfers.js). `coverageFrom` nella
// risposta dice da quando questo archivio guarda: prima di quella data una
// lista vuota NON vuol dire "nessun finanziamento", e il client lo dichiara.
app.get('/money-transfers', (req, res) => res.json(readMoneyTransfers()));

// Donazioni dei cittadini di una nazione e ricevute dalle sue unita'
// (server/donations.js). `classified` dice quante righe la lettura ha capito:
// se resta a zero con righe in archivio la forma del dato e' diversa da quella
// attesa, e il client lo dichiara invece di mostrare "nessuna donazione".
app.get('/donations', (req, res) => {
  const country = String(req.query.country || '');
  if (!/^[0-9a-f]{24}$/i.test(country)) return res.status(400).json({ error: 'country' });
  const out = readDonations(country, req.query.days);
  if (!out) return res.status(404).json({ error: 'donations non disponibile' });
  res.json(out);
});

// Le donazioni ricevute da ogni nazione (tesoro + unita'), per il confronto
// fra nazioni nella scheda Economia: donazioni per cittadino e per sviluppo.
app.get('/donations-by-country', (req, res) => {
  const out = readDonationsByCountry(req.query.days);
  if (!out) return res.status(404).json({ error: 'donations non disponibile' });
  res.json(out);
});

// WarEra+ (2026-12-27) — chi dona a una nazione, coi nomi: la dashboard del
// ministro dell'economia (area riservata). `resolveMovers` e' piu' sotto ma e'
// una funzione dichiarata: esiste gia' quando arriva la prima richiesta.
app.get('/top-donors', async (req, res) => {
  const country = String(req.query.country || '');
  if (!/^[0-9a-f]{24}$/i.test(country)) return res.status(400).json({ error: 'country' });
  // names=0: solo id e somme, anche di tutti i donatori (l'apporto dei gruppi di
  // cittadini nella plancia). Coi nomi ci si ferma a 100: vanno chiesti al gioco.
  const nomi = req.query.names !== '0';
  const out = readTopDonors(country, req.query.days, nomi ? Math.min(100, Number(req.query.limit) || 25) : req.query.limit);
  if (!out) return res.status(404).json({ error: 'donations non disponibile' });
  if (!nomi) return res.json(out);
  let people = {};
  try { people = await resolveMovers(out.top.map(r => r[0])); } catch (err) { console.warn('[top-donors] nomi non letti:', err.message); }
  const users = {};
  for (const [id] of out.top) if (people[id]) users[id] = [people[id].username, people[id].avatarUrl, people[id].country];
  res.json({ ...out, users });
});

// Il tesoro di una nazione giorno per giorno (countryWealth, scatto delle
// 02:05 italiane), da dayHistory.
app.get('/country-treasury', (req, res) => {
  const country = String(req.query.country || '');
  if (!/^[0-9a-f]{24}$/i.test(country)) return res.status(400).json({ error: 'country' });
  const days = Math.max(1, Math.min(400, Math.floor(Number(req.query.days)) || 90));
  res.json({ country, days: treasuryOfCountry(country, days) });
});

// Storia delle alleanze per la time machine (server/allianceHistory.js).
app.get('/alliance-history', (req, res) => res.json(readAllianceHistory()));

// WarEra+ chi e' arrivato e chi se n'e' andato da una nazione (server/
// citizenMoves.js). `coverageFrom` nella risposta dice da quando in qua
// l'archivio guardava: senza, una lista vuota si leggerebbe come "non si e'
// mosso nessuno" anche il giorno del deploy.
/* WarEra+ — chi compare fra i movimenti, letto DAL VIVO (2026-09-29).
   Due scoperte dello stesso giorno, entrambe dall'elenco "usciti"
   dell'Italia (110 righe, 103 "fuori dal censimento"):

   1) `user.getUsersByCountry` elenca solo i cittadini ATTIVI. Il gioco
      spegne `isActive` dopo 3 giorni senza collegarsi
      (gameConfig.user.isInactiveAfterDays), e da quel momento l'utente
      sparisce dal censimento pur restando cittadino. Verificato: delle
      103 uscite, 87 erano ancora italiane e inattive, le altre 16 italiane
      e già tornate attive. NESSUNA aveva lasciato la nazione. Una
      sparizione quindi non è una partenza: qui si chiede al gioco dove sta
      l'utente adesso — stessa nazione = inattivo (contato a parte, non in
      elenco), altra nazione = trasferimento vero.
   2) richiesta dell'utente: in elenco solo i giocatori di livello 10+ (o
      col prestigio, che azzera il livello). Sotto ci sono soprattutto
      account appena aperti e abbandonati — "user_R4JH1N", livello 1.
      Livello sconosciuto (account cancellato, lettura fallita) = fuori.

   Cache in memoria di un'ora: la nazione di uno cambia, e un'ora è il
   passo del censimento. Poche decine di id per nazione aperta. */
const MOVERS_TTL_MS = 60 * 60 * 1000;
const MOVERS_MAX_FETCH = 300;
const MOVES_MIN_LEVEL = 10;
const _movers = new Map();   // userId → { at, username, avatarUrl, level, prestige, country, active }

async function resolveMovers(ids) {
  const now = Date.now();
  const missing = ids.filter(id => !_movers.has(id) || now - _movers.get(id).at > MOVERS_TTL_MS)
    .slice(0, MOVERS_MAX_FETCH);
  if (missing.length) {
    try {
      const results = await trpcBatch(missing.map(id => ['user.getUserLite', { userId: id }]), { useWorker: true });
      missing.forEach((id, i) => {
        const u = results[i];
        _movers.set(id, u ? {
          at: now, username: u.username || null, avatarUrl: u.avatarUrl || null,
          level: u.leveling?.level ?? null, prestige: u.leveling?.prestigeLevel || 0,
          country: u.country || null, active: u.isActive !== false,
        } : { at: now, username: null, avatarUrl: null, level: null, prestige: 0, country: null, active: false });
      });
    } catch (err) {
      console.error('[citizen-moves] lettura giocatori fallita:', err.message);
    }
    if (_movers.size > 20000) {
      for (const [id, v] of _movers) if (now - v.at > MOVERS_TTL_MS) _movers.delete(id);
    }
  }
  const out = {};
  for (const id of ids) if (_movers.has(id)) out[id] = _movers.get(id);
  return out;
}

const bigEnough = (p) => p && ((p.level ?? -1) >= MOVES_MIN_LEVEL || p.prestige > 0);

app.get('/citizen-moves', async (req, res) => {
  const countryId = String(req.query.countryId || '');
  if (!countryId) return res.status(400).json({ error: 'countryId mancante' });
  const days = Math.min(30, Math.max(1, Number(req.query.days) || 7));
  try {
    const out = readCitizenMoves(countryId, days);
    // Si leggono solo quelli che compaiono davvero nella risposta: sono
    // poche decine di id, non i diciassettemila del censimento.
    const ids = [...new Set([
      ...out.arrivals.map(r => r.u),
      ...out.departures.map(r => r.u),
    ])];
    const people = ids.length ? await resolveMovers(ids) : {};
    const withName = r => ({ ...r, username: people[r.u]?.username || null, avatarUrl: people[r.u]?.avatarUrl || null, level: people[r.u]?.level ?? null });

    // Conteggi per PERSONA: chi si spegne, torna e si rispegne ha due righe.
    const inactiveIds = new Set(), lowIds = new Set();
    const departures = [];
    for (const r of out.departures) {
      const p = people[r.u];
      let row = r;
      if (!r.to && p?.country) {
        // Sparito dal censimento ma ancora cittadino qui: si è solo spento.
        if (p.country === countryId) { inactiveIds.add(r.u); continue; }
        row = { ...r, to: p.country };
      }
      if (!bigEnough(p)) { lowIds.add(r.u); continue; }
      departures.push(withName(row));
    }
    const arrivals = [];
    for (const r of out.arrivals) {
      if (!bigEnough(people[r.u])) { lowIds.add(r.u); continue; }
      arrivals.push(withName(r));
    }
    res.json({
      ...out,
      days,
      minLevel: MOVES_MIN_LEVEL,
      hidden: { inactive: inactiveIds.size, lowLevel: lowIds.size },
      arrivals,
      departures,
    });
  } catch (err) {
    console.error('[citizen-moves] richiesta fallita:', err.message);
    res.status(500).json({ error: 'citizen-moves non disponibile' });
  }
});

// WarEra+ le righe grezze dell'archivio dei movimenti da `since` (ms) in poi,
// per ricostruire la nazionalità di un giocatore a una data (controllo degli
// accordi in warera-plus-api). Forma [u, f, t, a]; vedi readMovesLog.
app.get('/citizen-moves-log', (req, res) => {
  const since = Number(req.query.since);
  if (!Number.isFinite(since) || since < 0) return res.status(400).json({ error: 'since mancante' });
  try {
    res.json(readMovesLog(since));
  } catch (err) {
    console.error('[citizen-moves-log] richiesta fallita:', err.message);
    res.status(500).json({ error: 'citizen-moves-log non disponibile' });
  }
});

// WarEra+ flussi migratori di tutto il mondo (vista mappa "Migrazioni",
// src/diplomacy/migrationFlows.js): lo stesso archivio di /citizen-moves
// letto per coppie da → a. Zero chiamate a WarEra — livello e nazione di
// adesso vengono da mu-user-countries, vedi readMigrationFlows. Il
// risultato cambia solo quando il censimento orario aggiunge righe, quindi
// si tiene in memoria dieci minuti per finestra: rileggere i diciassettemila
// utenti a ogni visita sarebbe lavoro buttato.
const MIGRATION_TTL_MS = 10 * 60 * 1000;
const _migrationCache = new Map();   // days → { at, body }
app.get('/migration-flows', (req, res) => {
  const days = Math.min(30, Math.max(1, Number(req.query.days) || 7));
  // `daily=1`: anche la divisione giorno per giorno (cursore nel tempo
  // della vista Migrazioni). Chiave di cache separata: pesa di più.
  const daily = req.query.daily === '1';
  const ckey = `${days}${daily ? 'd' : ''}`;
  try {
    const hit = _migrationCache.get(ckey);
    if (hit && Date.now() - hit.at < MIGRATION_TTL_MS) return res.json(hit.body);
    const userInfo = readCacheShared(MU_USER_COUNTRIES_FILE, { data: {} }).data || {};
    const census = readCacheShared(CITIZENS_FILE, { data: {} }).data || {};
    const citizens = {};
    for (const [id, c] of Object.entries(census)) citizens[id] = { n: c.n || 0, n10: c.n10 || 0 };
    const body = readMigrationFlows(days, { userInfo, citizens, daily });
    _migrationCache.set(ckey, { at: Date.now(), body });
    res.json(body);
  } catch (err) {
    console.error('[migration-flows] richiesta fallita:', err.message);
    res.status(500).json({ error: 'migration-flows non disponibile' });
  }
});

// Danno ora per ora + giocatori pillati (server/damageTimeline.js).
// Senza `countryId` risponde col mondo (somma di tutte le nazioni), che e'
// il metro di paragone della singola: "il picco delle 21 e' suo o e' di
// tutti". `coverageFrom` dice da quando questo archivio guarda: prima di
// quella data una serie vuota NON vuol dire "nessun danno", e il client la
// taglia li' invece di riempirla di zeri.
app.get('/damage-timeline', (req, res) => {
  // Tetti allineati a RETENTION_MS di damageTimeline.js (32 giorni).
  const hours = Math.min(Math.max(Number(req.query.hours) || 48, 1), 24 * 32);
  const days = Math.min(Math.max(Number(req.query.days) || 14, 1), 32);
  // `countryIds=a,b,c`: un gruppo sommato (Statistiche alleanze). Tetto a
  // 200 id, piu' di tutte le nazioni del gioco: oltre e' una richiesta rotta.
  const countryIds = req.query.countryIds
    ? String(req.query.countryIds).split(',').map(x => x.trim()).filter(Boolean).slice(0, 200)
    : null;
  res.json(readTimeline({ countryId: req.query.countryId || null, countryIds, hours, days }));
});

// WarEra+ il danno dell'ultima ora di TUTTE le nazioni, coi pillati di
// quell'ora (server/damageTimeline.js: readPulse) — il battito della vista
// Danni. Tre array paralleli: ids, d, p. Cinque minuti in memoria: l'ora
// cambia una volta all'ora.
let _pulseCache = null;
app.get('/damage-pulse', (req, res) => {
  if (!_pulseCache || Date.now() - _pulseCache.at > 5 * 60 * 1000) _pulseCache = { at: Date.now(), body: readPulse() };
  res.json(_pulseCache.body);
});

// Andamento di UNA battaglia (server/battleTimeline.js). 404 se questo
// archivio non l'ha mai vista — aperta e chiusa prima del deploy — e il
// client in quel caso non mostra la sezione: non c'è una curva da
// ricostruire, il gioco non la conserva.
// Ordini nazionali di un gruppo di battaglie (server/battleOrders.js), per il
// controllo dei patti. `ids` = fino a 200 id separati da virgola; quelle mai
// viste dal registro mancano da `battles` (non registrate, non "senza ordini").
app.get('/battle-orders', (req, res) => {
  const ids = String(req.query.ids || '').split(',').filter((v) => /^[a-f0-9]{24}$/i.test(v)).slice(0, 200);
  if (!ids.length) return res.status(400).json({ error: 'ids mancanti' });
  res.json(readBattleOrders(ids));
});

// Danno e incasso per cittadinanza di una battaglia (server/battleNations.js).
// `live=1` tiene la risposta 60 s invece di 6 ore. 502 se una classifica
// non risponde: il client resta sulla classifica per nazione del gioco.
app.get('/battle-nations', async (req, res) => {
  const battleId = String(req.query.battleId || '');
  if (!/^[a-f0-9]{24}$/i.test(battleId)) return res.status(400).json({ error: 'battleId mancante' });
  try {
    res.json(await readBattleNations(battleId, { live: req.query.live === '1' }));
  } catch (err) {
    console.error('[battle-nations] richiesta fallita:', err.message);
    res.status(502).json({ error: 'classifiche non disponibili' });
  }
});

// Soglie del bottino delle battaglie in corso (server/battleLoot.js).
// `scope` = round (default) | battle. 502 se le classifiche non rispondono:
// il client in quel caso se le legge da solo.
app.get('/battle-loot', async (req, res) => {
  const scope = req.query.scope === 'battle' ? 'battle' : 'round';
  try {
    res.json(await readBattleLoot(scope));
  } catch (err) {
    console.error('[battle-loot] richiesta fallita:', err.message);
    res.status(502).json({ error: 'classifiche non disponibili' });
  }
});

app.get('/battle-timeline', (req, res) => {
  const data = readBattleTimeline(String(req.query.battleId || ''));
  if (!data) return res.status(404).json({ error: 'battaglia non registrata', coverage: statoBattleTimeline() });
  res.json(data);
});

// Storico dei prezzi (server/priceHistory.js): una candela al giorno per
// risorsa. `days` e' la finestra chiesta, `coverageFrom` quella che c'e'
// davvero — la vista disegna la seconda e dichiara la differenza invece di
// far sembrare "prezzo fermo" un archivio che non era ancora nato.
// Tornei (server/tournament.js): tabellone + forza di ogni squadra gia'
// sommata. `type` mu|country, `id` un torneo preciso (default l'ultimo del
// tipo), `me` l'id di un personaggio per sapere la sua squadra.
// Iscritti di una squadra col danno degli ultimi 7 giorni e quello fatto
// nel torneo. 404 se il torneo non e' in memoria: il client ricade sui
// dati che ha.
app.get('/tournament/team', (req, res) => {
  const id = /^[a-f0-9]{24}$/.test(String(req.query.id || '')) ? String(req.query.id) : null;
  const team = /^[a-f0-9]{24}$/.test(String(req.query.team || '')) ? String(req.query.team) : null;
  const data = id && team ? readTournamentTeam({ id, team }) : null;
  if (!data) return res.status(404).json({ error: 'squadra non in memoria' });
  res.json(data);
});

app.get('/tournament', async (req, res) => {
  const type = req.query.type === 'country' ? 'country' : 'mu';
  const id = /^[a-f0-9]{24}$/.test(String(req.query.id || '')) ? String(req.query.id) : null;
  const me = /^[a-f0-9]{24}$/.test(String(req.query.me || '')) ? String(req.query.me) : null;
  try {
    res.json(await readTournament({ type, id, me }));
  } catch (err) {
    console.error('[tournament] richiesta fallita:', err.message);
    res.status(502).json({ error: err.message });
  }
});

// Soldi bloccati negli ordini d'acquisto (server/orderMoney.js). `days` la
// finestra della serie, `country` o `mu` (id) la serie di quell'unico
// compratore. Il totale e' un MINIMO: getTopOrders si ferma a 100 ordini per
// libro, e `latest.byItem[code][2]` dice quali libri sono al tetto.
// La ricchezza di UN giocatore divisa per categoria (server/playerParts.js):
// righe [giorno, aziende, equipaggiamento, armi, oggetti, soldi, ordini|null]
// piu' i soldi negli ordini di adesso. 404 mai: un giocatore sconosciuto ha
// semplicemente `rows: []`.
app.get('/player-parts', (req, res) => {
  const userId = /^[a-f0-9]{24}$/.test(String(req.query.userId || '')) ? String(req.query.userId) : null;
  if (!userId) return res.status(400).json({ error: 'userId mancante o non valido' });
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 3650);
  res.json(readPlayerParts(userId, days));
});

// I portafogli sommati (server/playerParts.js): il mondo giorno per giorno e
// l'ultimo giorno per nazione e unita'. Alimenta la scheda Soldi.
app.get('/player-money', (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 3650);
  res.json(readPlayerMoney(days));
});

// La ricchezza dei cittadini di un gruppo di nazioni, giorno per giorno
// (playerParts.js: readCitizensWealth), accanto a /treasury-history nello
// storico della ricchezza. Stesso tetto di 200 id.
app.get('/citizens-wealth-history', (req, res) => {
  const ids = String(req.query.countryIds || '').split(',').map(x => x.trim()).filter(x => /^[a-f0-9]{24}$/i.test(x)).slice(0, 200);
  if (!ids.length) return res.status(400).json({ error: 'countryIds mancanti' });
  const days = Math.min(Math.max(Number(req.query.days) || 400, 1), 3650);
  res.json(readCitizensWealth(ids, days));
});

// WarEra+ (2026-12-24) — rotte per i soli processi nostri. Il server ascolta
// solo su 127.0.0.1, quindi una richiesta da fuori passa per forza da nginx,
// che SCRIVE lui X-Real-IP (quello mandato dal client si perde). Senza
// intestazioni di proxy e' un processo di questa macchina (plusApi live);
// altrimenti vale solo l'IP del VPS 2, dove gira plusApi dev.
const IP_INTERNI = new Set((process.env.WP_IP_INTERNI || '129.152.5.28').split(',').map(s => s.trim()).filter(Boolean));
function soloInterno(req, res, next) {
  const ip = req.headers['x-real-ip'];
  const daProxy = ip || req.headers['x-forwarded-for'] || req.headers['x-forwarded-proto'];
  if (!daProxy || IP_INTERNI.has(ip)) return next();
  res.status(403).json({ error: 'riservato' });
}

// Ricchezza dei cittadini di OGNI nazione: elenchi ordinati (cittadini 20+ e
// soldati), monete e oggetti. Il gruppo lo compone il client.
// ⚠️ NON pubblica: la vedono i soli governi P.A.S.T.A., attraverso
// /risorse di plusApi (server/plusApi/risorse.js).
app.get('/citizen-wealth', soloInterno, (req, res) => {
  res.json(readCitizenWealth());
});

app.get('/order-money', (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 3650);
  const id = (v) => (/^[a-f0-9]{24}$/.test(String(v || '')) ? String(v) : null);
  res.json(readOrderMoney({ days, country: id(req.query.country), mu: id(req.query.mu) }));
});

// Mercato dell'equipaggiamento (server/gearMarket.js): le curve prezzo(tiro)
// per ogni pezzo, dalle vendite vere degli ultimi giorni, piu' le frequenze di
// uscita dei craft e delle casse. Il ROI lo calcola il client coi prezzi di
// adesso: qui non ci sono prezzi, solo quello che il gioco non pubblica.
app.get('/gear-market', async (req, res) => {
  try {
    res.json(await readGearMarket());
  } catch (err) {
    console.error('[gear-market] richiesta fallita:', err.message);
    res.status(502).json({ available: false, error: err.message });
  }
});

// Lo storico dei prezzi di un pezzo (server/gearMarket.js, tabella `daily`):
// mediana e numero di vendite per giorno, in tre fasce di tiro. `step=6h` per
// le ultime due settimane, calcolato sulle vendite grezze.
app.get('/gear-price-history', async (req, res) => {
  const code = String(req.query.code || '');
  if (!/^[A-Za-z0-9]{1,40}$/.test(code)) return res.status(400).json({ error: 'code' });
  const step = req.query.step === '6h' ? '6h' : 'day';
  try {
    res.json(await readGearPriceHistory(code, step));
  } catch (err) {
    console.error('[gear-market] storico fallito:', err.message);
    res.status(502).json({ available: false, error: err.message });
  }
});

app.get('/price-history', (req, res) => {
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 365);
  res.json(readPriceHistory(days));
});

// Censimento aziende (server/companyCensus.js): per risorsa aziende,
// dipendenti, salari e tasse sui salari. `item` aggiunge il dettaglio per
// nazione di quella risorsa, `countryId` restringe tutto a una nazione.
// `available: false` finche' il primo giro non e' finito.
app.get('/company-census', (req, res) => {
  const item = /^[A-Za-z0-9]{1,40}$/.test(String(req.query.item || '')) ? String(req.query.item) : null;
  const countryId = /^[a-f0-9]{24}$/.test(String(req.query.countryId || '')) ? String(req.query.countryId) : null;
  const days = Math.min(Math.max(Number(req.query.days) || 30, 1), 365);
  res.json(readCompanyCensus({ item, countryId, days }));
});

// I riferimenti mondiali dei dipendenti per risorsa (percentili di costo
// per punto, punti all'ora, Produzione; tratti), dalla rosa che il giro
// notturno chiede alle aziende attive. Li legge l'Ottimizzatore per dire
// "costa più dell'80% dei dipendenti del ferro". Pochi KB.
app.get('/employee-benchmarks', (req, res) => {
  res.json(readEmployeeBenchmarks());
});

// La felicità dei dipendenti per nazione dove sta l'azienda (stesso giro
// notturno, stessa rosa): fotografia, curva giornaliera e classifica.
// `available: false` finche' un giro con la rosa valida non l'ha scritta.
app.get('/employee-happiness', (req, res) => {
  const countryId = /^[a-f0-9]{24}$/.test(String(req.query.countryId || '')) ? String(req.query.countryId) : null;
  res.json(readEmployeeHappiness(countryId));
});

// Quante aziende stanno in ogni nazione (regioni della nazione), notte per
// notte, dallo stesso giro: le notti prima del 2026-11-26 vengono dai backup
// (vedi "QUANTE AZIENDE" in server/companyCensus.js). Senza `countryId` solo
// l'ultima notte per tutte le nazioni (l'elenco di Statistiche nazioni);
// con `countryId` anche la serie di quella nazione.
app.get('/company-count', (req, res) => {
  const countryId = /^[a-f0-9]{24}$/.test(String(req.query.countryId || '')) ? String(req.query.countryId) : null;
  const days = Math.min(Math.max(Number(req.query.days) || 90, 1), 365);
  res.json(readCompanyCount({ countryId, days }));
});

// Le aziende dei cittadini di una nazione in regioni di altre nazioni,
// dallo stesso giro notturno. La legge l'area riservata (plusApi
// /nazione/aziende-estero), che ci aggiunge nomi e nazione ospite di adesso.
app.get('/company-abroad', (req, res) => {
  const countryId = String(req.query.countryId || '');
  if (!/^[a-f0-9]{24}$/.test(countryId)) return res.status(400).json({ error: 'countryId' });
  res.json(readCompanyAbroad(countryId));
});

// Lo storico ricchezza di un giocatore. L'archivio sta nel database di
// warera-plus-api (la classifica mondiale fotografata ogni notte, dal 19
// giugno), che qui si chiede sulla loopback. Sempre all'istanza LIVE, anche
// dal deploy dev: e' un dato pubblico in sola lettura, e il database dev la
// classifica mondiale non ce l'ha. Vedi il blocco "storico di un giocatore"
// in server/plusApi/wealth.js.
// Memoria di 10 minuti per giocatore: lo scatto e' uno al giorno, e chi
// apre la vista la ridisegna piu' volte (lingua, periodo).
const PLUS_API_LOCAL = (process.env.PLUS_API_LOCAL || 'http://127.0.0.1:3002').replace(/\/+$/, '');
const PLAYER_WEALTH_TTL_MS = 10 * 60 * 1000;
const PLAYER_WEALTH_MAX = 500;
const _playerWealth = new Map();   // userId -> { at, body }
app.get('/player-wealth', async (req, res) => {
  const userId = String(req.query.userId || '');
  if (!/^[a-f0-9]{24}$/.test(userId)) return res.status(400).json({ error: 'userId non valido' });
  const memo = _playerWealth.get(userId);
  if (memo && Date.now() - memo.at < PLAYER_WEALTH_TTL_MS) return res.json(memo.body);
  try {
    const r = await fetch(`${PLUS_API_LOCAL}/pubblico/ricchezza/giocatore/${userId}`, { signal: AbortSignal.timeout(8000) });
    // 404 = warera-plus-api non ancora rideployato con la rotta: la vista
    // lo tratta come "archivio non disponibile", non come un errore.
    if (!r.ok) return res.status(r.status === 404 ? 404 : 502).json({ error: 'archivio ricchezza non disponibile' });
    const body = await r.json();
    if (_playerWealth.size >= PLAYER_WEALTH_MAX) _playerWealth.delete(_playerWealth.keys().next().value);
    _playerWealth.set(userId, { at: Date.now(), body });
    res.json(body);
  } catch (err) {
    console.warn('[player-wealth] area riservata non raggiungibile:', err.message);
    res.status(502).json({ error: 'archivio ricchezza non disponibile' });
  }
});

// La giornata storica (server/dayHistory.js): diplomazia e battaglie aperte
// di UN giorno. Uno alla volta e non un blocco unico perche' il client ne
// chiede uno per posizione dello slider che l'utente ferma, non uno per
// fotogramma. `coverageFrom` dice da quando in qua c'e' qualcosa: prima di
// li' una risposta vuota vuol dire "non stavo guardando", non "nessuna
// guerra".
app.get('/day-history', (req, res) => res.json(readDay(req.query.day)));

// La popolazione attiva nel tempo (server/populationHistory.js): il mondo ora
// per ora, e con ?countryId= anche quella nazione giorno per giorno.
app.get('/population-history', (req, res) => {
  const cid = String(req.query.countryId || '');
  if (cid && !/^[0-9a-f]{24}$/.test(cid)) return res.status(400).json({ error: 'countryId non valido' });
  res.json(readPopulationHistory(cid || null));
});

// Il tesoro giorno per giorno di un gruppo di nazioni (dayHistory.js:
// treasuryHistory), per lo storico della ricchezza in Statistiche alleanze.
// Tetto a 200 id come /damage-timeline: piu' di tutte le nazioni del gioco.
app.get('/treasury-history', (req, res) => {
  const ids = String(req.query.countryIds || '').split(',').map(x => x.trim()).filter(x => /^[a-f0-9]{24}$/i.test(x)).slice(0, 200);
  if (!ids.length) return res.status(400).json({ error: 'countryIds mancanti' });
  const days = Math.min(Math.max(Number(req.query.days) || 400, 1), 400);
  res.json(treasuryHistory(ids, days));
});

// Lavoro e tasse (server/labourHistory.js): una nazione per volta, piu' il
// totale mondiale come metro di paragone. `from`/`to` viaggiano sempre:
// l'archivio e' chiuso al 17 settembre 2026 e la vista deve dirlo invece di
// far sembrare "oggi" un dato di settembre.
app.get('/labour-history', (req, res) => res.json(readLabour(req.query.countryId || null)));

// Radar dei proxy: punteggio completo per nazione, con le evidenze che lo
// compongono. Il client lo innesta su quello che ha calcolato da solo
// (src/proxy/radar.js: applyServerIndex) e se questo non risponde resta il
// suo — degrada, non si rompe.
app.get('/proxy-index', (req, res) => res.json(readProxyIndex()));

// ═══════════════════════════════════════════════════════════════════════
// WarEra+ storico politico (server/politicalHistory.js)
// -----------------------------------------------------------------------
// /political-history?countryId=  tutto quello che serve alla scheda
//     "Storia" di Political: elezioni riassunte, presidenti, iscritti ai
//     partiti nel tempo, cambi di casacca, governi. I nomi dei giocatori si
//     risolvono qui (resolveUsersLite, cache su disco), solo per gli id che
//     compaiono davvero nella risposta.
// /political-overview  le metriche di confronto di tutte le nazioni.
// /presidents          presidenti di sempre di tutte le nazioni, con i nomi
//     GIA' in casa (nessuna fetch per richiesta: li prepara il cron).
// ═══════════════════════════════════════════════════════════════════════
async function refreshPoliticalHistory() {
  try {
    refreshElections(true);
    // Nomi dei presidenti in anticipo: resolveUsersLite ne scarica al massimo
    // USERS_LITE_MAX_FETCH per giro, quindi alla prima accensione il mondo
    // intero si riempie in qualche mezz'ora, poi resta solo il ricambio.
    const ids = allPresidentIds();
    if (ids.length) await resolveUsersLite(ids);
  } catch (err) { console.error('[political-history] refresh fallito:', err.message); }
}
setTimeout(refreshPoliticalHistory, 20_000);

function _namesFromStore(ids) {
  const store = _loadUsersLite();
  const out = {};
  for (const id of ids) if (store[id]?.[0]) out[id] = store[id][0];
  return out;
}

app.get('/political-history', async (req, res) => {
  const countryId = String(req.query.countryId || '');
  if (!countryId) return res.status(400).json({ error: 'countryId mancante' });
  const switchDays = Math.min(180, Math.max(1, Number(req.query.days) || 30));
  try {
    const out = readPoliticalHistory(countryId, { switchDays });
    const ids = new Set();
    out.presidents.forEach(p => ids.add(p.u));
    out.switches.rows.forEach(r => ids.add(r.u));
    out.governments.rows.forEach(g => {
      g.r.forEach(u => { if (u) ids.add(u); });
      (g.m || []).forEach(([u]) => { if (u) ids.add(u); });   // ministri a elenco (2026-11-08)
    });
    // Con un tetto: i cambi di casacca di una nazione grande in 180 giorni
    // possono essere migliaia, e i nomi mancanti si mostrano come id.
    const list = [...ids].slice(0, 400);
    const names = list.length ? await resolveUsersLite(list) : {};
    const usernames = {};
    for (const [id, v] of Object.entries(names)) if (v?.username) usernames[id] = v.username;
    res.json({ ...out, usernames });
  } catch (err) {
    console.error('[political-history] richiesta fallita:', err.message);
    res.status(500).json({ error: 'political-history non disponibile' });
  }
});

app.get('/political-overview', (req, res) => {
  // I nomi dei presidenti in carica dalla cache su disco, senza fetch: il
  // cron li prepara (sono un sottoinsieme di allPresidentIds).
  const { userIds, ...out } = readPoliticalOverview();
  res.json({ ...out, usernames: _namesFromStore(userIds) });
});

app.get('/presidents', (req, res) => {
  const out = readPresidents();
  const ids = new Set();
  for (const rows of Object.values(out.data)) for (const r of rows) ids.add(r[1]);
  res.json({ ...out, names: _namesFromStore(ids) });
});

// ═══════════════════════════════════════════════════════════════════════
// PROXY tRPC — sostituisce il Worker Cloudflare per le chiamate del CLIENT
// ═══════════════════════════════════════════════════════════════════════
// Perche' esiste: il Worker Cloudflare (politicalview-proxy) e' un
// passthrough verso api2.warera.io che aggiunge `X-API-Key` server-side,
// e il piano gratuito ha un tetto di 100.000 richieste al giorno. Il tool
// lo ha superato per la prima volta il 2026-08-24. Il tetto conta le
// richieste, quindi cresce col numero di utenti: e' un limite strutturale,
// non un picco da smussare.
//
// Questa route fa ESATTAMENTE quello che fa il Worker — stesso upstream
// (api2, non api6: e' quello che il Worker usa), stesso header, stesso
// passthrough di status e body — ma su un server che non ha quel tetto.
// Il client la preferisce e ricade sul Worker se non risponde
// (src/diplomacy/config.js: TRPC_PROXY_BASE), quindi il Worker resta
// deployato come rete di sicurezza: se questo VPS cade, si torna al
// comportamento precedente invece di rompersi. Stessa regola di tutto il
// resto di questo file (vedi cacheClient.js).
//
// NB il token NON e' nel codice: si legge da `WARERA_API_TOKEN`
// nell'ambiente di pm2 (equivalente del secret Cloudflare). Senza, la
// route funziona lo stesso ma senza key: rate limit di WarEra a 100/min
// invece di 500 e 401 sui tre endpoint token-gated dell'Ottimizzatore
// industriale. `/health` dice se e' caricato — mai il valore.
//
// Da montare PRIMA di /health e dopo gli altri endpoint: il path e'
// /trpc/* per specchiare quello del Worker, cosi' lato client basta
// cambiare la base URL e nient'altro.
const TRPC_UPSTREAM = 'https://api2.warera.io/trpc';
const PROXY_TIMEOUT_MS = 25000;
const WARERA_API_TOKEN = process.env.WARERA_API_TOKEN || '';

// ── Allowlist delle procedure ──────────────────────────────────────────
// Il passthrough inoltrava QUALUNQUE procedura con la nostra key, e finche'
// le procedure "dell'account" (user.getMe, tool.getMine…) rispondevano 403
// ai token non importava. Il 2026-10-28 WarEra ha aperto ai token
// `employee.*` e `employeeEvent.*`, comprese le `getMy*`: da quel giorno
// chiunque, chiamando /trpc/employee.getMyEmployees su questo server,
// leggeva dipendenti, eventi e costi del TITOLARE della key. Le procedure
// per azienda/dipendente (getCompanyRoster, getById…) invece vanno bene:
// rispondono uguale per qualunque azienda, sono dati del mondo, non nostri.
//
// Quindi si inoltra solo quello che il tool chiama davvero (client, plusApi
// sulla loopback, branch v0.27: estratto dal codice il 2026-10-28) piu' le
// procedure per azienda della v0.27 che l'Ottimizzatore usera'. Tutto il
// resto riceve un 403 nella forma di errore tRPC. Un batch con anche una
// sola procedura fuori lista si rifiuta intero: i client hanno gia' il
// fallback a chiamate singole quando un batch fallisce.
//
// ⚠️ Una procedura NUOVA chiamata dal tool via proxy va aggiunta qui, poi
// redeploy: fino ad allora risponde 403 e NON ricade sul Worker (un 4xx
// non ripiega, vedi src/shared/trpcProxy.js). `pm2 logs` la nomina alla
// prima richiesta respinta, `/health` → trpcProxy.blocked.
const TRPC_ALLOWED = new Set([
  'alliance.getById',
  'article.getArticleLiteById',
  'battle.getBattles', 'battle.getById', 'battle.getLiveBattleData',
  'battleLootSummary.getByBattleAndUser',
  'battleOrder.getByBattle',
  'battleRanking.getRanking',
  'company.getById', 'company.getCompanies', 'company.getProductionBonus',
  'company.getRecommendedRegionIdsByItemCode',
  'country.getAllCountries', 'country.getCountryById',
  'countryDiplomacy.getByCountry',
  'election.getElection', 'election.getElections',
  // Solo quelle per azienda o per dipendente: le getMy* restano fuori.
  'employee.getById', 'employee.getCompanyRoster', 'employee.getCompanyEmployees',
  'employee.getCompanyEstimate', 'employee.getManagerPointValue',
  'event.getEventsPaginated',
  'gameConfig.getGameConfig', 'gameConfig.getDates',
  'gameStat.getPpMoneyValue',
  'government.getByCountryId',
  'inventory.fetchCurrentEquipment',
  'itemTrading.getPrices',
  'manager.getByCompanyId', 'managerOffer.getByCompanyId', 'managerOffer.getWageStats',
  'map.getMapData',
  'mercenaryContractAuction.getPaginatedAuctions',
  'mu.getById', 'mu.getManyPaginated',
  'party.getById', 'party.getManyPaginated',
  'ranking.getRanking',
  'region.getById', 'region.getRegionsObject',
  'search.searchAnything', 'search.searchUsers',
  'tournament.getById', 'tournament.getManyPaginated',
  'tournamentTeam.getByTournamentId',
  'tradingOrder.getTopOrders',
  'transaction.getPaginatedTransactions',
  'upgrade.getUpgradeByTypeAndEntity',
  'user.getUserById', 'user.getUserLite', 'user.getUsersByCountry',
  'war.getActiveWarBetweenCountries', 'war.getById',
  'work.getStatsByCompany', 'work.getStatsByUserId',
  // v0.28.3 (2026-11-17): procedure nuove, tutte di LETTURA e pubbliche
  // (rispondono uguali senza chiave). Le chiama il tool da src/mu, src/nations,
  // src/players, src/battles; qui per quando passano dal proxy.
  'battleRanking.getPrivateMercenaryDamage',
  'league.getUserLeague',
  'muLeague.getDivisionCounts', 'muLeague.getMuLeague',
  'muSponsorship.getActiveByCountryPaginated', 'muSponsorship.getByCountry',
  'muSponsorship.getForMu', 'muSponsorship.getSponsorable',
  'ranking.getRankingAround', 'ranking.getRankingPage',
  'rankingSnapshot.getEntityRecentRanks', 'rankingSnapshot.getHistory', 'rankingSnapshot.getPreviousRanks',
  'stateArmyExpense.getLedger',
]);

const _proxyBlocked = { count: 0, names: new Set() };

/** Le procedure del path ('/a.b,c.d') fuori allowlist; [] se tutte ammesse.
 *  `null` se il path non si legge (va rifiutato anche quello). */
function _proxyDisallowed(path) {
  let names;
  try {
    names = decodeURIComponent(path.replace(/^\/+|\/+$/g, '')).split(',');
  } catch {
    return null;
  }
  if (!names.length || names.some(n => !n)) return null;
  return names.filter(n => !TRPC_ALLOWED.has(n));
}

// Freno per IP: qui non c'e' Cloudflare davanti a fermare gli abusi, e
// questa route e' un proxy pubblico verso un'API con la NOSTRA key (stessa
// esposizione che ha oggi il Worker, non una nuova — ma li' c'era uno
// scudo). Il tetto e' volutamente alto: un utente vero, col muro battaglia
// aperto e i marker sulla mappa, sta sotto le ~60 richieste/minuto, e piu'
// utenti possono condividere lo stesso IP (NAT domestico, scuola, mobile).
// Serve solo a fermare uno script impazzito, non a fare da rate limit fine:
// quello vero lo fa WarEra col suo 500/min sul token.
const PROXY_RATE_WINDOW_MS = 60 * 1000;
const PROXY_RATE_MAX = 1200;
const _proxyHits = new Map(); // ip -> { count, windowStart }

function _proxyRateExceeded(ip) {
  const now = Date.now();
  const rec = _proxyHits.get(ip);
  if (!rec || now - rec.windowStart >= PROXY_RATE_WINDOW_MS) {
    _proxyHits.set(ip, { count: 1, windowStart: now });
    return false;
  }
  rec.count++;
  return rec.count > PROXY_RATE_MAX;
}

// La mappa cresce con gli IP visti: ripulita ogni 5 minuti dalle finestre
// scadute, altrimenti e' un leak lento su un processo che sta su per mesi.
setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of _proxyHits) {
    if (now - rec.windowStart >= PROXY_RATE_WINDOW_MS) _proxyHits.delete(ip);
  }
}, 5 * 60 * 1000).unref?.();

// ── Micro-cache del proxy ──────────────────────────────────────────────
// Il passthrough qui sopra mandava a WarEra OGNI richiesta di OGNI utente,
// e tutte con la stessa key: il tetto di 500/min e' uno solo per l'intero
// tool. Ma i client chiedono quasi sempre la stessa cosa nello stesso
// momento — i marker battaglia, per dirne una, ripassano ogni 30 s con lo
// stesso batch di getLiveBattleData su ogni mappa aperta — quindi la
// stessa risposta si puo' dare a tutti per qualche secondo.
//
// E' sicuro perche' la risposta dipende SOLO da metodo + URL + body: questa
// route non inoltra header del client (niente cookie, niente Authorization
// dell'utente), solo la NOSTRA key, uguale per tutti. Due richieste
// identiche ricevono da WarEra la stessa cosa, chiunque le mandi.
//
// Due pezzi, e servono tutti e due:
//   - la cache: 10 s per le sole risposte 200. Un 429 o un 5xx non si
//     tiene: il client ha il suo backoff e deve vederli freschi;
//   - l'accorpamento delle richieste IN VOLO: senza, mille client che
//     chiedono nello stesso secondo mancano tutti la cache (la prima
//     risposta non e' ancora arrivata) e partono mille chiamate. Cosi' ne
//     parte una e le altre aspettano quella.
// 10 s e non di piu' (scelta esplicita): e' il giro della heatmap
// battaglia, quindi un client che ripassa trova sempre un dato nuovo, e
// fra tutti i client insieme a WarEra arriva al massimo una chiamata ogni
// 10 s per richiesta uguale.
const PROXY_CACHE_TTL_MS = 10 * 1000;
// Tetti di memoria: il VPS ha meno di un GB e questa e' una comodita', non
// un archivio. Una risposta piu' grossa di 4 MB si serve e non si tiene.
const PROXY_CACHE_MAX_BYTES = 64 * 1024 * 1024;
const PROXY_CACHE_MAX_ENTRY = 4 * 1024 * 1024;

const _proxyCache = new Map();    // chiave -> { at, status, contentType, buf }
const _proxyInflight = new Map(); // chiave -> Promise<risposta upstream>
let _proxyCacheBytes = 0;
const _proxyCacheStats = { hits: 0, shared: 0, misses: 0 };

function _proxyCacheGet(key) {
  const hit = _proxyCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > PROXY_CACHE_TTL_MS) {
    _proxyCache.delete(key);
    _proxyCacheBytes -= hit.buf.length;
    return null;
  }
  return hit;
}

function _proxyCachePut(key, entry) {
  if (entry.status !== 200 || entry.buf.length > PROXY_CACHE_MAX_ENTRY) return;
  const old = _proxyCache.get(key);
  if (old) { _proxyCache.delete(key); _proxyCacheBytes -= old.buf.length; }
  _proxyCache.set(key, entry);
  _proxyCacheBytes += entry.buf.length;
  // La Map tiene l'ordine d'inserimento: i primi sono i piu' vecchi.
  for (const [k, v] of _proxyCache) {
    if (_proxyCacheBytes <= PROXY_CACHE_MAX_BYTES) break;
    _proxyCache.delete(k);
    _proxyCacheBytes -= v.buf.length;
  }
}

// Le voci scadute che nessuno richiede piu' non si ripulirebbero da sole.
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of _proxyCache) {
    if (now - v.at > PROXY_CACHE_TTL_MS) { _proxyCache.delete(k); _proxyCacheBytes -= v.buf.length; }
  }
}, 60 * 1000).unref?.();

/** La chiamata vera a WarEra, ridotta a quello che serve per rispondere:
 *  e' la stessa per tutti quelli che la stanno aspettando. */
async function _proxyUpstream(target, method, contentType, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
  try {
    const headers = {
      // `identity`: stesso accorgimento del Worker — con la compressione
      // attiva i body di errore di WarEra tornavano corrotti.
      'Accept-Encoding': 'identity',
    };
    if (WARERA_API_TOKEN) headers['X-API-Key'] = WARERA_API_TOKEN;

    const init = { method, headers, signal: controller.signal };
    if (method === 'POST') {
      headers['Content-Type'] = contentType || 'application/json';
      init.body = body;
    }

    const upstream = await fetch(target, init);
    return {
      at: Date.now(),
      status: upstream.status,
      contentType: upstream.headers.get('content-type') || 'application/json',
      retryAfter: upstream.headers.get('retry-after'),
      buf: Buffer.from(await upstream.arrayBuffer()),
    };
  } finally {
    clearTimeout(timer);
  }
}

async function _trpcProxy(req, res) {
  const ip = req.headers['x-real-ip'] || req.ip || 'sconosciuto';
  if (_proxyRateExceeded(ip)) {
    res.status(429).set('Retry-After', '60').send('Too many requests');
    return;
  }

  // nginx toglie /warera-cache, il mount app.use('/trpc') toglie /trpc:
  // qui req.path e' gia' '/battle.getBattles', da appendere all'upstream.
  const suffix = req.path;

  const disallowed = _proxyDisallowed(suffix);
  if (!disallowed || disallowed.length) {
    _proxyBlocked.count++;
    for (const n of disallowed || [suffix.slice(0, 120)]) {
      // Un warning per nome, non per richiesta; e un tetto, perche' i nomi
      // li sceglie chi chiama.
      if (_proxyBlocked.names.has(n) || _proxyBlocked.names.size >= 100) continue;
      _proxyBlocked.names.add(n);
      console.warn('[proxy] procedura fuori allowlist:', n);
    }
    res.status(403).json({ error: {
      message: 'Procedure not allowed by the WarEra+ proxy',
      code: -32003,
      data: { code: 'FORBIDDEN', httpStatus: 403, path: (disallowed || []).join(',') },
    } });
    return;
  }

  const search = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : '';
  const target = TRPC_UPSTREAM + suffix + search;

  try {
    const body = req.method === 'POST' ? await _readRawBody(req) : null;
    // Il body fa parte della chiave: i batch POST di Political portano le
    // procedure nell'URL ma gli input nel body.
    const key = `${req.method} ${suffix}${search}${body ? '\n' + body.toString('utf8') : ''}`;

    let out = _proxyCacheGet(key);
    let how = 'HIT';
    if (out) {
      _proxyCacheStats.hits++;
    } else if (_proxyInflight.has(key)) {
      out = await _proxyInflight.get(key);
      how = 'SHARED';
      _proxyCacheStats.shared++;
    } else {
      const p = _proxyUpstream(target, req.method, req.headers['content-type'], body);
      _proxyInflight.set(key, p);
      try {
        out = await p;
      } finally {
        _proxyInflight.delete(key);
      }
      _proxyCachePut(key, out);
      how = 'MISS';
      _proxyCacheStats.misses++;
    }

    res.status(out.status);
    res.set('Content-Type', out.contentType);
    res.set('X-Proxy-Cache', how);
    // Il 429 di WarEra deve arrivare al client COME 429, con il suo
    // Retry-After: e' su quello che trpcBatch calcola il backoff.
    if (out.retryAfter) res.set('Retry-After', out.retryAfter);

    // Stesso criterio del middleware gzip in testa al file (che intercetta
    // solo res.json, non res.send: qui il body e' gia' un Buffer grezzo).
    const buf = out.buf;
    const wantsGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (!wantsGzip || buf.length < GZIP_MIN_BYTES) return res.send(buf);
    zlib.gzip(buf, (err, gz) => {
      if (err) return res.send(buf);
      res.set('Content-Encoding', 'gzip');
      res.set('Vary', 'Accept-Encoding');
      res.send(gz);
    });
  } catch (err) {
    // 502, non 500: il client deve distinguere "il proxy non ce l'ha fatta"
    // (-> ricadi sul Worker) da un errore applicativo.
    console.error('[proxy] fallito:', req.path.slice(0, 120), '-', err.message);
    if (!res.headersSent) res.status(502).send('Proxy error: ' + err.message);
  }
}

/** Body grezzo della richiesta: qui non c'e' express.json() (voluto — il
 *  proxy deve inoltrare i byte esatti che ha ricevuto, non un JSON
 *  ri-serializzato). */
function _readRawBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

// `app.use` e non `app.get('/trpc/*')`: qui gira Express 5, dove i wildcard
// devono essere nominati (`/trpc/*splat`) e la vecchia forma fa fallire
// l'avvio. Montato su prefisso funziona in entrambe le versioni, e dentro
// l'handler `req.path` e' gia' la parte DOPO /trpc.
app.use('/trpc', _trpcProxy);

/* ══════════════════════════════════════════════════════════════
   CONTATORE VISITE (/visits)
   ------------------------------------------------------------------
   Richiesta esplicita: mostrare nel tool quante persone lo hanno usato.
   Vercel Analytics quel numero ce l'ha (1325 visitatori al momento in
   cui questo contatore parte, vedi VISITS_SEED) ma non lo espone a una
   pagina pubblica senza un token a pagamento, quindi si conta qui.

   ── COME CONTA ─────────────────────────────────────────────────────
   Il client manda un identificativo casuale che si e' generato da solo
   e tiene in localStorage (src/app/visitorCounter.js). Il server lo
   ricorda per il GIORNO corrente: lo stesso browser che ricarica dieci
   volte conta una volta sola, e domani conta di nuovo. Quindi il totale
   e' "visite giornaliere uniche sommate", non "persone diverse in
   assoluto" — che nessun contatore senza login puo' sapere davvero. E'
   la stessa grandezza che misura Vercel, ed e' per questo che il seme
   si puo' sommare senza mescolare due unita' di misura.

   ── PRIVACY ────────────────────────────────────────────────────────
   Non si registra l'IP, non si legge nessun header di identificazione,
   e l'identificativo del client e' un numero casuale senza legame con
   la persona. Su disco restano solo gli id degli ultimi VISITS_KEEP_DAYS
   giorni: quelli piu' vecchi servivano solo a non contare due volte lo
   stesso giorno, e quel giorno e' passato.
   ══════════════════════════════════════════════════════════════ */
// Punto di partenza, da Vercel Analytics. Era 1325 (misura al 2026-08-31),
// ma il contatore da solo non ha contato niente fino al 2026-09-29: il
// client che lo chiama esisteva solo sul branch dev, e conta solo sul live
// (IS_LIVE), mentre il live era fermo a una versione del 29 agosto senza
// contatore. Un mese di visite perso. Rimesso a 3345 il 2026-09-29, il
// numero indicato dall'utente: da li' si conta da qui (`own`, che include
// le poche visite gia' contate quel giorno dopo il rilascio).
const VISITS_SEED = 3345;
const VISITS_KEEP_DAYS = 3;
const VISITS_MAX_IDS_PER_DAY = 50000; // tetto anti-abuso: oltre, si conta e basta

function _visitsToday() {
  return new Date().toISOString().slice(0, 10);
}

/* ── Chi c'e' adesso (`online` nella risposta di /visits) ──────────
   Il client ripassa da qui ogni minuto con `count=0` (vedi l'heartbeat
   in src/app/visitorCounter.js): tenere l'ultimo passaggio di ogni id e
   contare quelli visti negli ultimi ONLINE_WINDOW_MS da' "quante persone
   stanno usando il tool in questo momento".

   Sta in MEMORIA e non su disco, di proposito: e' un dato che vale
   cinque minuti, e scriverlo a ogni battito significherebbe un
   fs.writeFileSync ogni pochi secondi per un numero che dopo un riavvio
   si ricostruisce da se' nel giro di un minuto.

   La finestra e' piu' larga del battito (5 contro 1) perche' una scheda
   che tarda un giro — rete lenta, portatile che si sveglia — non deve
   sparire e riapparire facendo ballare il numero. ── */
const ONLINE_WINDOW_MS = 5 * 60 * 1000;
const ONLINE_HEARTBEAT_MS = 60 * 1000; // dichiarato al client nella risposta
const _onlineSeen = new Map(); // id -> ultimo passaggio (ms)

function _touchOnline(id) {
  if (!id) return;
  const now = Date.now();
  _onlineSeen.set(id, now);
  // Potatura opportunistica: si fa qui invece che con un timer, cosi' la
  // mappa non cresce mai piu' di quanto ci sia davvero traffico.
  if (_onlineSeen.size > 64) {
    for (const [k, t] of _onlineSeen) if (now - t > ONLINE_WINDOW_MS) _onlineSeen.delete(k);
  }
}

function _countOnline() {
  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  let n = 0;
  for (const t of _onlineSeen.values()) if (t >= cutoff) n++;
  return n;
}

/* ── Lo sfondo di Wallpaper Engine (`wallpaper` nella risposta) ──────
   WarEra+ è anche uno sfondo sullo Steam Workshop (cartella wallpaper/ e
   src/app/wallpaperMode.js). Due numeri, nessuno dei due mescolato alle
   visite del sito:
   - ISCRITTI: li conta Steam, e GetPublishedFileDetails è pubblica (POST,
     niente chiave). Una lettura all'ora, salvata su disco così un riavvio
     non lascia la pill vuota finché Steam non risponde;
   - ACCESI ADESSO: lo sfondo ripassa ogni minuto con `source=wallpaper`.
     Va in una mappa sua e MAI nel totale delle visite (si ricarica a ogni
     avvio di Windows). Negli "online" invece sì, per scelta dell'utente:
     chi ha lo sfondo acceso sta usando il tool. `online` è quindi sito +
     sfondi, e `wallpaper.online` dice quanti di quelli sono sfondi. ── */
const WORKSHOP_ID = '3818208882';
const WORKSHOP_URL = `https://steamcommunity.com/sharedfiles/filedetails/?id=${WORKSHOP_ID}`;
const WORKSHOP_POLL_MS = 60 * 60 * 1000;
let _workshopItem = readCache('workshop-item', null); // { subscriptions, lifetime, favorited, at }

async function pollWorkshopItem() {
  try {
    const body = new URLSearchParams({ itemcount: '1', 'publishedfileids[0]': WORKSHOP_ID });
    const r = await fetch('https://api.steampowered.com/ISteamRemoteStorage/GetPublishedFileDetails/v1/', { method: 'POST', body });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const d = (await r.json())?.response?.publishedfiledetails?.[0];
    if (!d || d.result !== 1) throw new Error(`result ${d?.result}`);
    _workshopItem = {
      subscriptions: Number(d.subscriptions) || 0,
      lifetime: Number(d.lifetime_subscriptions) || 0,
      favorited: Number(d.favorited) || 0,
      at: Date.now(),
    };
    writeCache('workshop-item', _workshopItem, { compact: true });
  } catch (err) {
    // Steam giù: resta l'ultima lettura buona, mai uno zero inventato.
    console.error('[workshop] lettura fallita:', err.message);
  }
}
pollWorkshopItem();
setInterval(pollWorkshopItem, WORKSHOP_POLL_MS).unref?.();

const _wallpaperSeen = new Map(); // id -> ultimo passaggio (ms), stessa finestra degli online

function _touchWallpaper(id) {
  if (!id) return;
  const now = Date.now();
  _wallpaperSeen.set(id, now);
  if (_wallpaperSeen.size > 64) {
    for (const [k, t] of _wallpaperSeen) if (now - t > ONLINE_WINDOW_MS) _wallpaperSeen.delete(k);
  }
}

function _countWallpapers() {
  const cutoff = Date.now() - ONLINE_WINDOW_MS;
  let n = 0;
  for (const t of _wallpaperSeen.values()) if (t >= cutoff) n++;
  return n;
}

app.get('/visits', (req, res) => {
  const store = readCache('visits', { own: 0, days: {} });
  store.days = store.days || {};
  const today = _visitsToday();
  const day = store.days[today] = store.days[today] || { count: 0, ids: [] };

  const id = String(req.query.id || '').slice(0, 64);
  // Lo sfondo: solo il suo battito, niente visite né online del sito.
  const fromWallpaper = req.query.source === 'wallpaper';
  if (fromWallpaper) _touchWallpaper(id);
  // Presenza: si aggiorna a OGNI passaggio, anche in sola lettura — e'
  // esattamente cosa fa l'heartbeat, che non deve gonfiare il totale.
  else _touchOnline(id);
  // `count=0` (o id assente) = sola lettura: la vista puo' rinfrescare il
  // numero senza gonfiarlo.
  if (!fromWallpaper && id && req.query.count !== '0' && !day.ids.includes(id)) {
    day.count += 1;
    store.own = (store.own || 0) + 1;
    if (day.ids.length < VISITS_MAX_IDS_PER_DAY) day.ids.push(id);

    // Potatura dei giorni vecchi: gli id servono solo a deduplicare
    // dentro la giornata. `count` invece resta, e' gia' dentro `own`.
    const cutoff = new Date(Date.now() - VISITS_KEEP_DAYS * 86400000).toISOString().slice(0, 10);
    for (const d of Object.keys(store.days)) {
      if (d < cutoff) delete store.days[d];
      else if (d !== today) store.days[d].ids = [];
    }
    writeCache('visits', store, { compact: true });
  }

  res.json({
    total: VISITS_SEED + (store.own || 0),
    today: day.count,
    // Quante persone stanno usando il tool adesso (finestra di 5 minuti):
    // sito + sfondi di Wallpaper Engine accesi (vedi sopra).
    online: _countOnline() + _countWallpapers(),
    // Ogni quanto il client dovrebbe ripassare. Sta nella risposta e non
    // in una costante nel client cosi' si puo' cambiare il ritmo con un
    // pm2 restart invece che con un deploy su Vercel.
    heartbeatMs: ONLINE_HEARTBEAT_MS,
    // Dichiarato in chiaro: chi legge la risposta deve poter capire che
    // il totale non nasce tutto da qui.
    seed: VISITS_SEED,
    countedHere: store.own || 0,
    // Lo sfondo di Wallpaper Engine: iscritti da Steam (null finché Steam
    // non ha mai risposto) e sfondi accesi adesso.
    wallpaper: {
      url: WORKSHOP_URL,
      subscriptions: _workshopItem ? _workshopItem.subscriptions : null,
      lifetime: _workshopItem ? _workshopItem.lifetime : null,
      online: _countWallpapers(),
    },
  });
});

// WarEra+ (2026-12-15): /health e' una fotografia di ~20 riepiloghi, e molti rileggono e
// riparsano da disco decine di MB di JSON (archivio battaglie, mosse cittadini, storico
// giornaliero): misurato 6-8 s in locale sul VPS, tutti con l'event loop fermo e un
// picco di memoria su una macchina gia' in swap. Il risultato si tiene 60 s.
function _buildHealth() { return {
  status: 'ok',
  now: Date.now(),
  // Solo se c'e', mai il valore: serve a verificare dopo un deploy che
  // pm2 abbia davvero l'env var, senza doverla stampare.
  // `cache`: quante richieste la micro-cache ha risparmiato a WarEra
  // (hits + shared) contro quante ne sono partite davvero (misses).
  trpcProxy: {
    ready: true,
    apiKey: WARERA_API_TOKEN ? 'caricata' : 'MANCANTE',
    cache: { ..._proxyCacheStats, entries: _proxyCache.size, bytes: _proxyCacheBytes },
    // Richieste respinte dall'allowlist e i nomi visti (max 100): un nome
    // del tool qui dentro vuol dire che manca in TRPC_ALLOWED.
    blocked: { count: _proxyBlocked.count, names: [..._proxyBlocked.names] },
  },
  // Quanto e' avanti l'archivio battaglie: dopo un deploy dice a colpo
  // d'occhio se il bootstrap notturno ha gia' girato o se le due viste
  // stanno ancora lavorando in modalita' ridotta.
  battleArchive: readArchiveStatus(),
  // Danni per unita': `pending` scende di notte fino a zero, `coverageFrom`
  // dice fin dove arriva lo storico del 1 vs 1 delle unita'.
  muBattleDamage: muBattleDamageStatus(),
  // Quanto indietro arrivano i finanziamenti. Subito dopo un deploy copre
  // i ~3 giorni che l'API ricorda, e da li' cresce da solo.
  moneyTransfers: readMoneyTransfersStatus(),
  donations: readDonationsStatus(),
  allianceHistory: statoAllianceHistory(),
  citizenMoves: statoCitizenMoves(),
  // Quante ore di danno orario sono in archivio (accumulano da qui in
  // avanti, non si recuperano) e quante pillole sono nella finestra di
  // dedup. `pillola` riporta le durate: se dice "valori noti" gameConfig
  // non e' stato letto e la ricostruzione all'indietro usa i default.
  damageTimeline: timelineStatus(),
  // Quante risorse e quante candele di prezzo ci sono, e da che giorno.
  // Se `primoGiorno` e' recente l'import storico non e' mai stato fatto
  // (vedi server/import/prezzi.js): la vista funziona lo stesso, ma la
  // linea comincia dal deploy.
  priceHistory: statoPriceHistory(),
  orderMoney: statoOrderMoney(),
  playerParts: statoPlayerParts(),
  gearMarket: statoGearMarket(),
  // Quanti giorni di diplomazia e di battaglie storiche ci sono. Se
  // `primo` e' recente l'import non e' mai stato fatto (import/diplomazia.js,
  // import/battaglie.js) e la time machine mostra la fascia "fuori portata"
  // per i giorni precedenti.
  dayHistory: statoDayHistory(),
  populationHistory: statoPopulationHistory(),
  // Lavoro e tasse: archivio chiuso, `archivioChiuso: true` lo dichiara.
  // Se `nazioni` e' 0 l'import non e' mai stato fatto (import/lavoro.js).
  labour: statoLabour(),
  // Censimento aziende: quando ha girato l'ultima volta e su quanto.
  // `copertura.statsOk` < `statsAsked` vuol dire statistiche perse (di
  // solito la chiave): i salari di quel giro sono sottostimati.
  companyCensus: statoCompanyCensus(),
  // Tornei: quanti in memoria, a quando risale la classifica settimanale.
  tournament: statoTournament(),
  // Storico politico: elezioni riassunte (complete) e i tre archivi che
  // accumulano, ognuno col suo `copreDa`.
  politicalHistory: statoPoliticalHistory(),
  // Andamento battaglie: da quando registra, quante vive in memoria e
  // quante chiuse su disco. Accumula dal deploy, non si recupera.
  battleTimeline: statoBattleTimeline(),
  battleOrders: statoBattleOrders(),
  battleNations: statoBattleNations(),
  battleLoot: statoBattleLoot(),
  articles: statoArticles(),
  // Classifiche intere (getRankingPage): righe, `complete`, ora dell'ultima.
  fullRanking: fullRankingHealth(),
}; }
let _healthCache = null, _healthAt = 0;
app.get('/health', (req, res) => {
  if (!_healthCache || Date.now() - _healthAt > 60 * 1000) { _healthCache = _buildHealth(); _healthAt = Date.now(); }
  res.json({ ..._healthCache, now: Date.now() });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Cache server WarEra+ in ascolto su http://127.0.0.1:${PORT}`);
});