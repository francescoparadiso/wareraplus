/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — Censimento delle aziende: chi produce cosa, con quanti
   dipendenti, e quanto incassa lo Stato in tasse sui salari
   -----------------------------------------------------------------------
   Tre domande che il tool non sapeva fare, e il gioco nemmeno: per ogni
   risorsa quante aziende ci lavorano, quanti dipendenti ci sono sopra e
   quanto rende allo Stato che le ospita.

   ── PERCHÉ NON SI SFOGLIA L'ELENCO DI TUTTE LE AZIENDE ────────────────
   `company.getCompanies` senza `userId` elenca TUTTE le aziende del gioco
   (pubblica, 100 per pagina), ma sono più di 160.000 — comprese quelle di
   chi ha smesso di giocare un anno fa. E l'ordinamento non aiuta: è per
   `movedUpAt`, che NON è l'ultima produzione (misurato il 2026-10-08:
   ~1.000 aziende "mosse" al giorno, contro ~16.000 cittadini attivi che
   ne hanno in media 3,3 a testa). Sfogliarle tutte per tenerne un terzo
   sarebbe il modo più caro di sbagliare il denominatore.

   Si parte invece dai CITTADINI ATTIVI, che il censimento orario
   (`pollCitizens`, file `citizens-by-country`) tiene già: per ognuno
   `company.getCompanies {userId}`, poi `company.getById` di quelle
   aziende. "Attiva" qui vuol dire quindi "di un proprietario che ha
   giocato negli ultimi tre giorni" — la stessa soglia del censimento
   (vedi [[warera-census-active-only]] nella memoria del progetto), e la
   stessa che la vista dichiara.

   ── IL GETTITO NON SI STIMA: SI MISURA ────────────────────────────────
   `work.getStatsByCompany {companyId}` (TOKEN-GATED, dalla chiave del
   VPS) dà per ogni azienda, giorno per giorno e per 31 giorni a ritroso,
   i salari PAGATI (`wage`) e i punti prodotti da dipendenti, dal
   proprietario e dal motore automatico. I salari sono lordi (verificato:
   le transazioni `wage` di un dipendente valgono esattamente paga ×
   punti), e la tassa sul reddito la incassa la nazione dove OPERA
   l'azienda — stessa regola dell'archivio "Lavoro e tasse"
   (server/labourHistory.js), che la misurava pagamento per pagamento.
   Quindi:

       gettito(giorno, risorsa, nazione) = Σ salari × taxes.income / 100

   dove la nazione è quella che possiede ADESSO la regione dell'azienda,
   e l'aliquota quella di ADESSO. Per i giorni di ieri è il dato giusto;
   per quelli ricostruiti a ritroso al primo giro (vedi sotto) è
   un'approssimazione, e la risposta lo dice.

   Le statistiche si chiedono SOLO per le aziende che hanno dipendenti:
   senza dipendenti non c'è salario, quindi non c'è tassa sul reddito.
   Sono ~il 9% (campione di 914 aziende: 81 con dipendenti), cioè
   qualche migliaio di chiamate in meno al giorno.

   ⚠️ DALLA v0.27 (2026-10-26) quel filtro non esiste più: i dipendenti
   sono NPC, `company.getById` ha perso `workerCount` e `employee.*` con
   la chiave risponde 403. Le statistiche si chiedono per TUTTE le
   aziende (~114.000 al giro del 2026-10-26: ~4.600 blocchi da 25 invece
   di ~500, circa un'ora in più, sempre di notte), elaborate blocco per
   blocco senza tenerle in memoria. Il tetto della chiave (500 al minuto)
   conta le richieste HTTP, non le procedure dentro un batch: quel giro
   ne faceva ~77 al minuto, e il ritmo resta quello.
   "Con dipendenti" diventa "i cui dipendenti hanno prodotto ieri"
   (`employeeProd > 0`), il numero dei dipendenti diventa null e la
   copertura lo dice (`workersKnown: false`). Lo scambio fra le due forme
   lo decide il dato, non la data.

   ⚠️ COSA NON È CONTATO, E VA DETTO NELLA VISTA: la tassa sul lavoro in
   proprio (`taxes.selfWork`) e quella di mercato (`taxes.market`). Della
   prima non si sa ancora su cosa si applichi, la seconda dipende da chi
   vende e dove, non da chi produce. Il numero è "tasse sui salari", non
   "tutto quello che lo Stato guadagna da quella risorsa".

   ── IL PRIMO GIRO E LA SOPRAVVIVENZA ──────────────────────────────────
   Le statistiche portano 31 giorni, quindi il primo giro riempie subito
   un mese di salari. Ma solo delle aziende che hanno dipendenti OGGI: una
   che li aveva due settimane fa e li ha persi non viene interrogata, e i
   suoi salari di allora mancano. Per questo un giorno si "congela" appena
   misurato e non si riscrive più (tranne ieri, che il giro dopo può solo
   completare), e ognuno porta il giorno in cui è stato misurato: la vista
   distingue "misurato il giorno dopo" da "ricostruito a ritroso".

   ⚠️ E LA RICOSTRUZIONE SI FERMA A 7 GIORNI (misurato al primo giro, il
   2026-10-08). Sui giorni che si sovrappongono all'archivio chiuso "Lavoro
   e tasse" il censimento ricostruito vedeva il 29% dei salari veri (8
   settembre: 422.000 contro 1.437.000), e non per un errore: i pagamenti
   di salario sono scesi da ~530.000 al giorno a ~200.000, quindi gran
   parte delle aziende che pagavano a settembre oggi non ha dipendenti e
   non viene interrogata. Un mese di ricostruzione disegnava un +70% di
   gettito in trenta giorni che in buona parte non c'era. I giorni recenti
   invece tornano (7 ottobre: 711.000 contro ~800.000 stimati dal flusso
   delle transazioni). Quindi: si ricostruisce al massimo BACKFILL_GIORNI
   indietro (vale sia per il primo giro sia per una notte saltata), e il
   resto della curva si accumula un giorno alla volta.

   Aziende e dipendenti, invece, sono una fotografia: dicono com'è
   adesso, e la loro storia si ACCUMULA un giorno alla volta dal deploy,
   come i bonifici e la ricchezza.

   ── QUANTO COSTA ─────────────────────────────────────────────────────
   Misurato sul campione: ~16.000 proprietari → ~52.000 aziende → ~4.700
   con dipendenti. A blocchi da 50 (25 per le statistiche, che pesano ~3
   KB ad azienda): ~320 + ~1.050 + ~190 richieste, UNA volta al giorno,
   alle 03:20 italiane quando il gioco è vuoto (la stessa regola del
   bootstrap dell'archivio battaglie: niente giri pesanti mentre c'è
   gente). Passano tutte da api2 con la chiave del server, con una pausa
   fra un blocco e l'altro: un'ora scarsa di lavoro lento invece di un
   minuto che fa scattare i 429 a chi gioca.

   ⚠️ Un giro monco non sostituisce quello buono. Se meno del 90% dei
   proprietari risponde, o le aziende trovate sono meno del 70% di quelle
   del giro prima, si scarta tutto e resta la fotografia di ieri: una
   pagina persa diventerebbe "metà delle aziende di ferro ha chiuso".
   Stessa guardia di citizenMoves.js.

   ── LA ROSA DEI DIPENDENTI (2026-10-28) ───────────────────────────────
   Il 2026-10-28 WarEra ha aperto ai token `employee.getCompanyRoster`, per
   qualunque azienda: i dipendenti tornano a vedersi. Il giro la chiede
   alle sole aziende i cui dipendenti hanno PRODOTTO negli ultimi 7 giorni
   (le statistiche del passo 4 lo dicono già, gratis): le altre non hanno
   dipendenti, o ne hanno di fermi da una settimana, e chiederla a ~114.000
   aziende costerebbe un'altra ora di notte per contare quasi solo zeri.
   Il prezzo è dichiarato: `coverage.rosterScope = 'active7d'`, e la vista
   dice "dipendenti delle aziende che hanno prodotto negli ultimi 7 giorni".
   Una rosa pesa ~2 KB a dipendente: si elabora blocco per blocco e se ne
   tengono solo i conti.

   Con la rosa tornano:
   - il numero dei dipendenti per risorsa e per nazione (la terza colonna
     delle righe, null dalla v0.27): `workersKnown` torna true;
   - i RIFERIMENTI MONDIALI per risorsa (`staff`, rotta
     /employee-benchmarks): percentili di costo per punto (salario orario ÷
     punti orari stimati dal gioco), di punti all'ora e della statistica
     Produzione, più la frequenza dei tratti. L'Ottimizzatore li usa per
     dire "costa più dell'80% dei dipendenti del ferro". Il costo per punto
     si confronta solo dentro la stessa risorsa: fra risorse diverse cambia
     quanto vale il punto, non quanto è bravo il dipendente.
   Se meno del 90% delle rose risponde, il giro torna alla forma di prima
   (conteggio null, nessun riferimento nuovo): un riferimento fatto su
   mezzo mondo direbbe a metà dei giocatori che stanno pagando troppo.

   ── LA FELICITÀ (2026-11-20) ───────────────────────────────────────────
   Richiesta dell'utente: «una media della felicità dei dipendenti in
   Italia». La rosa la porta già (`happinessBreakdown`: valore, cause col
   loro delta, probabilità di dimissioni), quindi zero richieste in più: si
   conta nello stesso passaggio, per la nazione che possiede ADESSO la
   regione dell'azienda (dove si pagano le tasse sul reddito, che tolgono
   felicità). Stesso perimetro della rosa: solo le aziende che hanno
   prodotto negli ultimi 7 giorni. Si salva la fotografia dell'ultimo giro
   (media, percentili, istogramma a decine, cause, effetto medio sulla
   produzione) e una riga al giorno [media, dipendenti]: la curva parte dal
   deploy e non si ricostruisce, la felicità di ieri non la dice nessuno.
   Misurato a mano il 2026-11-20 su un campione italiano (1.801 dipendenti):
   media 62, mediana 60,5.

   ── STATISTICHE PREMIUM (2026-11-20) ──────────────────────────────────
   `work.getStatsByCompany` risponde 403 «Premium required» anche con la
   chiave (l'ultima rosa buona è del 3 novembre: da allora 0 statistiche
   a giro e quindi 0 rose, perché la rosa si chiedeva solo a chi aveva
   prodotto). Se i primi tre blocchi non danno niente le statistiche si
   lasciano stare e la rosa si chiede a TUTTE le aziende (`scope: 'all'`):
   costa quanto costavano le statistiche, e la rosa vuota di un'azienda
   ferma non sposta niente. Si perdono i salari giorno per giorno (la
   scheda Produzione resta all'ultimo giorno misurato) e "con dipendenti"
   diventa "ne ha in rosa adesso". Se un giorno le statistiche tornano,
   il giro torna da solo alla forma di prima.

   ── LE ROSE PERSE (2026-11-23) ─────────────────────────────────────────
   Dopo il giro forzato del 20 (125.016 rose su 133.524) le tre notti
   seguenti hanno chiuso con ~45.000 rose, sotto MIN_ROSE: scartate, e la
   felicità ferma al 20. Causa: un 500 isolato di api2 su un blocco faceva
   ripiegare il server sul Worker per 2 minuti, e la chiave del Worker non
   può chiedere le rose (401): ~70 blocchi persi per ogni 500. Due rimedi:
   le procedure solo-chiave non ripiegano più (SOLO_CHIAVE_VPS nel server),
   e un blocco fallito PER INTERO (tutte null) si rimette in coda e si
   richiede alla fine, dopo 3 minuti, a blocchi da 5 e poi da 1
   (PASSI_ROSA). Le null singole sono l'azienda, non la rete: non si
   ripetono.

   ── LE AZIENDE ALL'ESTERO (2026-10-26) ────────────────────────────────
   Richiesta dell'area riservata: quali cittadini di una nazione hanno
   aziende in regioni di un'ALTRA nazione (tasse sui salari e produzione
   vanno a chi ospita). Il giro le ha già in mano tutte — proprietario,
   azienda, regione — quindi le si mette da parte nello stesso passaggio,
   in un file a sé (`company-abroad`): zero richieste in più. "Estero" =
   la regione non è della nazione di cui il proprietario è cittadino
   secondo il censimento dei cittadini. È una fotografia della notte:
   un'azienda spostata oggi si vede domani. plusApi ricalcola la nazione
   ospite sulle regioni di adesso, quindi una nostra regione persa in
   giornata cambia bandiera subito; una conquistata in giornata, invece,
   aspetta il giro dopo.

   ── QUANTE AZIENDE STANNO IN UNA NAZIONE, NEL TEMPO (2026-11-26) ──────
   Richiesta dell'utente: per ogni nazione il numero di aziende che stanno
   nelle sue regioni, con la curva a 7/30/60/90 giorni. Il giro lo conta già
   (`latest.countries`, per risorsa), ma ne teneva solo l'ultima notte: lo
   storico per nazione non c'era, solo quello del mondo (`counts`). Da qui
   `countryDays` (giorno → {cid: aziende}), una riga a notte, ~3 KB.
   Stesso perimetro di tutto il censimento: aziende di proprietari ATTIVI
   negli ultimi 3 giorni, nella nazione che possedeva la regione QUELLA
   notte. Quindi il numero si muove anche quando cambia quanta gente gioca,
   e la vista lo dice.
   ⚠️ I giorni prima del 26 novembre NON sono ricostruiti col dato di oggi:
   vengono dai backup (settimanali sul VPS dall'11 ottobre, giornalieri nel
   bucket dal 27 ottobre), ognuno dei quali contiene il `company-census.json`
   di quella notte, cioè la fotografia vera. Li estrae una volta
   `import/aziendeDaiBackup.js` in `company-count-backfill.json`, che qui si
   legge e basta. Dove un backup non c'è (prima del 27 ottobre, fra una
   domenica e l'altra) c'è un buco, e il grafico lo lascia vedere.
   Accanto al totale, per nazione (richiesta dell'utente, stesso giorno):
   ATTIVE = con dipendenti in rosa, INATTIVE = senza, e DISABILITATE
   (`disabledAt` del gioco, una lente a parte che taglia le altre due).
   «Con dipendenti» si tiene solo dalle notti in cui la rosa si chiedeva a
   TUTTE le aziende (`rosterScope: 'all'`, dal 20 novembre): prima voleva
   dire "ha prodotto ieri" o "ha prodotto in settimana", e dal 4 al 19
   novembre era zero per tutti (statistiche premium). Le disabilitate le
   conta il giro da stanotte; i backup non le avevano.
   ═══════════════════════════════════════════════════════════════════════ */

let deps = null;

const FILE = 'company-census';
const FILE_ESTERO = 'company-abroad';
const TZ = 'Europe/Rome';

const CHUNK_OWNERS = 50;
const CHUNK_IDS = 50;
const CHUNK_STATS = 25;     // ~3 KB ad azienda: 25 per batch tengono la risposta sotto i 100 KB
const CHUNK_ROSTER = 20;    // ~2 KB a dipendente, 1-3 dipendenti: ~100 KB a batch
const GIORNI_ROSA = 7;      // si chiede la rosa a chi ha prodotto in questi giorni
const MIN_ROSE = 0.9;       // quota di rose che deve rispondere per fidarsi del conteggio
// Rose dei blocchi falliti INTERI (errore HTTP, non la singola azienda): si
// richiedono alla fine, dopo una pausa e a blocchi più piccoli (vedi
// «LE ROSE PERSE» in testata).
const PASSI_ROSA = [CHUNK_ROSTER, 5, 1];
const PAUSA_RIPRESA_MS = 3 * 60 * 1000;
const PERCENTILI = [10, 25, 50, 75, 90];
const PAUSA_MS = 700;       // fra un blocco e l'altro: un giro lento, non un picco
const PER_PAGE = 100;       // aziende per proprietario: il tetto è ben sotto (skills.companies ≤ 12)

const MIN_RISPOSTE = 0.9;   // quota di proprietari che deve rispondere
const MIN_RISPETTO_PRIMA = 0.7;

// Fino a quanti giorni la route manda indietro, e quanti ne tiene la media.
const MAX_GIORNI = 365;
const GIORNI_MEDIA = 7;
// Quanto indietro si può RICOSTRUIRE un giorno mai misurato (vedi "la
// ricostruzione si ferma a 7 giorni" in testa).
const BACKFILL_GIORNI = 7;

let _inCorso = false;
let _mem = null;            // copia in memoria del file: lo si rilegge a ogni richiesta

function initCompanyCensus(tools) {
  deps = tools;
}

// ── Giorni ─────────────────────────────────────────────────────────────
// Due calendari, e non è distrazione: la fotografia si etichetta col
// giorno ITALIANO (come lo scatto della ricchezza e /daily-damage), i
// salari col `dailyDate` del gioco, che è UTC. I due non si mescolano mai.
const giornoDi = (ms = Date.now()) => new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date(ms));
const giornoUtc = (ms = Date.now()) => new Date(ms).toISOString().slice(0, 10);
function giornoMeno(giorno, n) {
  const d = new Date(`${giorno}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function _vuoto() {
  return {
    startedAt: null,       // primo giro riuscito: da qui in qua le fotografie sono nostre
    updatedAt: null,
    day: null,             // giorno italiano dell'ultima fotografia
    coverage: null,
    latest: null,          // { items: {code: [c, cw, w]}, countries: {cid: {code: [c, cw, w]}} }
    counts: {},            // giorno → {code: [c, cw, w]}, il mondo, una riga al giorno
    wages: {},             // giornoUtc → {code: {cid: [salari, tasse]}}
    measured: {},          // giornoUtc → giorno italiano in cui è stato misurato
    rates: {},             // cid → aliquota sul reddito all'ultimo giro (percentuale)
    staff: null,           // riferimenti mondiali dalla rosa (vedi testata), dell'ultimo giro buono
    happiness: null,       // felicità per nazione dell'ultimo giro buono (vedi "LA FELICITÀ")
    happinessDays: {},     // giorno → {cid: [media, dipendenti]}, si accumula
    countryDays: {},       // giorno → {cid: aziende}, si accumula (vedi "QUANTE AZIENDE")
  };
}

/** Aziende per nazione di una fotografia `latest.countries` (code → [c, cw, w]):
 *  cid → [aziende, con dipendenti, disabilitate]. «Con dipendenti» vale solo
 *  se la rosa è stata chiesta a TUTTE le aziende (`rosterScope: 'all'`): con
 *  le altre forme del giro (vedi testata) il secondo numero diceva un'altra
 *  cosa, o zero, e resta null. Le disabilitate le conta il giro da sé
 *  (`disabili`, cid → n) e prima del 2026-11-26 non c'erano: null. */
function _aziendePerNazione(countries, { conDip = false, disabili = null } = {}) {
  const out = {};
  for (const [cid, perCode] of Object.entries(countries || {})) {
    let n = 0, w = 0;
    for (const v of Object.values(perCode)) { n += Number(v?.[0]) || 0; w += Number(v?.[1]) || 0; }
    out[cid] = [n, conDip ? w : null, disabili ? disabili[cid] || 0 : null];
  }
  return out;
}

/** Una riga di `countryDays` o del file di recupero → [n, conDip, dis].
 *  Accetta anche il numero nudo (aziende e basta). */
const _riga = (v) => (Array.isArray(v) ? [Number(v[0]) || 0, v[1] ?? null, v[2] ?? null] : [Number(v) || 0, null, null]);

// ── La felicità dei dipendenti ─────────────────────────────────────────
const WORLD = '_world';
const MIN_CLASSIFICA = 30;   // dipendenti sotto i quali una nazione non entra nella classifica

/** Somma un dipendente all'accumulatore della sua nazione. Si tengono i
 *  valori (per i percentili: ~decine di migliaia di numeri al giro, poi via)
 *  e, per ogni causa, quanti la hanno e la somma dei suoi delta. */
function _felicitaAcc(acc, cid, e) {
  const h = Number(e?.happinessBreakdown?.value);
  if (!cid || !Number.isFinite(h)) return;
  const a = acc[cid] || (acc[cid] = { v: [], quit: 0, prod: 0, prodN: 0, contrib: {} });
  a.v.push(h);
  if (Number(e.happinessBreakdown.quitChance) > 0) a.quit++;
  const p = (e.productionBonus?.contributions || []).find((c) => c?.source === 'happiness');
  a.prod += Number(p?.percent) || 0;
  a.prodN++;
  for (const c of e.happinessBreakdown.contributions || []) {
    // I tratti col loro codice; uno non ancora rivelato resta "?": il gioco
    // ne dà il delta ma non il nome.
    const k = c?.reason === 'trait' ? `t:${c.revealed === false ? '?' : c.code || '?'}` : c?.reason;
    if (!k) continue;
    const s = a.contrib[k] || (a.contrib[k] = [0, 0]);
    s[0]++; s[1] += Number(c.delta) || 0;
  }
}

/** L'accumulatore di una nazione → quello che si salva. */
function _felicitaSintesi(a, aliquota) {
  const n = a.v.length;
  if (!n) return null;
  const media = a.v.reduce((s, v) => s + v, 0) / n;
  const hist = new Array(10).fill(0);
  for (const v of a.v) hist[Math.min(9, Math.max(0, Math.floor(v / 10)))]++;
  const contrib = {};
  for (const [k, [m, somma]] of Object.entries(a.contrib)) {
    contrib[k] = [Math.round((m / n) * 1000) / 1000, Math.round((somma / m) * 10) / 10];
  }
  return {
    n,
    mean: Math.round(media * 10) / 10,
    p: _percentili(a.v),
    hist,
    quit: a.quit,
    // Effetto medio della felicità sulla produzione, in punti percentuali
    // (la voce `happiness` di productionBonus): quello che costa davvero.
    prod: a.prodN ? Math.round((a.prod / a.prodN) * 100) / 100 : null,
    tax: aliquota ?? null,
    contrib,
  };
}

/** Percentili PERCENTILI di un array di numeri (lo ordina sul posto).
 *  Interpolazione lineare fra i due vicini: con pochi dipendenti in una
 *  risorsa il p90 non salta all'ultimo valore. */
function _percentili(valori) {
  if (!valori.length) return null;
  valori.sort((a, b) => a - b);
  return PERCENTILI.map((p) => {
    const x = (p / 100) * (valori.length - 1);
    const lo = Math.floor(x), hi = Math.ceil(x);
    const v = valori[lo] + (valori[hi] - valori[lo]) * (x - lo);
    return Math.round(v * 10000) / 10000;
  });
}

function _read() {
  if (_mem) return _mem;
  _mem = { ..._vuoto(), ...deps.readCache(FILE, _vuoto()) };
  // Pulizia dei giorni ricostruiti troppo indietro, scritti prima che la
  // regola esistesse (il primo giro del 2026-10-08 ne aveva scritti 30).
  // In memoria subito; su disco al prossimo giro.
  for (const g of Object.keys(_mem.wages)) {
    const m = _mem.measured[g];
    if (m && g < giornoMeno(m, BACKFILL_GIORNI)) { delete _mem.wages[g]; delete _mem.measured[g]; }
  }
  // WarEra+ (2026-11-26): l'ultima fotografia è già il primo giorno dello
  // storico per nazione, anche se è stata scattata prima che esistesse.
  if (_mem.latest && _mem.day && !_mem.countryDays[_mem.day]) {
    _mem.countryDays[_mem.day] = _aziendePerNazione(_mem.latest.countries,
      { conDip: _mem.coverage?.rosterScope === 'all' });
  }
  return _mem;
}

function _write(store) {
  _mem = store;
  deps.writeCache(FILE, store, { compact: true });
}

// ── I dati che servono e ci sono già ───────────────────────────────────
/** id → nazione di cui è cittadino, dal censimento dei cittadini. */
function _cittadinanze() {
  const c = deps.readCache(deps.citizensFile, null);
  const out = new Map();
  for (const [cid, v] of Object.entries(c?.data || {})) for (const id of v.ids || []) out.set(id, cid);
  return out;
}

function _regioni() {
  const r = deps.readCache('regions', null);
  return r?.data?.result?.data || r?.data || {};
}

function _aliquote() {
  const c = deps.readCache('countries', null);
  const list = c?.data?.result?.data || c?.data || [];
  const out = {};
  for (const n of list) {
    const v = Number(n?.taxes?.income);
    if (n?._id && Number.isFinite(v)) out[n._id] = v;
  }
  return out;
}

/** Un giro di batch a blocchi, con la pausa fra l'uno e l'altro. Ritorna
 *  i risultati nello stesso ordine degli input (null dove è fallita). */
async function _aBlocchi(proc, inputs, dimensione, riduci) {
  const out = [];
  // WarEra+ (2026-12-21): `riduci` snellisce ogni risultato appena arriva. Il
  // giro teneva in memoria gli oggetti INTERI di ~138.000 aziende (company.getById)
  // per usarne sei campi: con la rosa a tutte le aziende e il giro che dura
  // più di due ore il cache-server toccava il limite di heap (~489 MB) e
  // veniva abortito (SIGABRT "heap out of memory" quasi ogni notte da inizio
  // dicembre), tanto più che alle 05:00 partiva anche player-parts.
  await _perBlocchi(proc, inputs, dimensione, (res) => {
    for (const r of res) out.push(riduci ? riduci(r) : r);
  });
  return out;
}

/** I soli campi di un'azienda che il giro usa (vedi `_aBlocchi`). */
function _aziendaSnella(c) {
  if (!c?._id || !c.itemCode) return null;
  return {
    _id: c._id, itemCode: c.itemCode, region: c.region,
    workerCount: c.workerCount, disabledAt: c.disabledAt, estimatedValue: c.estimatedValue,
  };
}

/** Come _aBlocchi, ma consegna ogni blocco a `suBlocco(risultati, inizio)`
 *  e non tiene niente: con la v0.27 le statistiche si chiedono per TUTTE
 *  le aziende (~52.000 × 31 giorni), che tutte insieme in memoria
 *  starebbero strette nei 954 MB del VPS. */
async function _perBlocchi(proc, inputs, dimensione, suBlocco) {
  for (let i = 0; i < inputs.length; i += dimensione) {
    const blocco = inputs.slice(i, i + dimensione);
    const res = await deps.trpcBatch(blocco.map((x) => [proc, x]), { useWorker: true });
    // WarEra+ (2026-11-20): `suBlocco` che risponde false ferma il giro
    // (le statistiche diventate premium: inutile chiederne altre 120.000).
    if (suBlocco(res, i) === false) break;
    if (i + dimensione < inputs.length) await sleep(PAUSA_MS);
  }
}

// ── Il giro ────────────────────────────────────────────────────────────
async function runCompanyCensus({ motivo = 'programmato', forza = false } = {}) {
  if (!deps || _inCorso) return;
  const store = _read();
  const oggi = giornoDi();
  if (!forza && store.day === oggi) return;   // già fatto oggi

  const cittadinanza = _cittadinanze();
  const proprietari = [...cittadinanza.keys()];
  if (!proprietari.length) { console.log('[company-census] nessun cittadino in censimento, salto'); return; }

  _inCorso = true;
  const t0 = Date.now();
  console.log(`[company-census] giro (${motivo}): ${proprietari.length} proprietari`);
  try {
    // 1. Le aziende di ogni cittadino attivo.
    const elenchi = await _aBlocchi('company.getCompanies',
      proprietari.map((userId) => ({ userId, perPage: PER_PAGE })), CHUNK_OWNERS);
    let risposte = 0;
    const idAziende = [];
    const proprietarioDi = new Map();   // azienda → proprietario (per le aziende all'estero)
    elenchi.forEach((r, i) => {
      if (!r?.items) return;
      risposte++;
      for (const id of r.items) {
        idAziende.push(id);
        proprietarioDi.set(id, proprietari[i]);
      }
    });
    if (risposte < proprietari.length * MIN_RISPOSTE) {
      console.warn(`[company-census] solo ${risposte}/${proprietari.length} proprietari hanno risposto: giro scartato`);
      return;
    }

    // 2. Il dettaglio: risorsa, regione, dipendenti.
    const dettagli = await _aBlocchi('company.getById',
      idAziende.map((companyId) => ({ companyId })), CHUNK_IDS, _aziendaSnella);
    const aziende = dettagli.filter(Boolean);
    const prima = store.coverage?.companies || 0;
    if (prima && aziende.length < prima * MIN_RISPETTO_PRIMA) {
      console.warn(`[company-census] ${aziende.length} aziende contro ${prima} del giro prima: giro scartato`);
      return;
    }

    const regioni = _regioni();
    const aliquote = _aliquote();
    const nazioneDi = (regionId) => regioni[regionId]?.country || null;

    // WarEra+ v0.27 — `company.getById` non porta più `workerCount`: i
    // dipendenti sono NPC che con la chiave non si vedono (employee.* →
    // 403). Quanti sono non lo dice più nessuno; si sa invece, dalle
    // statistiche, se IERI i dipendenti di un'azienda hanno prodotto. Quindi
    // senza `workerCount` le statistiche si chiedono per tutte le aziende
    // (con la v0.27 le hanno quasi tutti: il filtro risparmierebbe poco),
    // "con dipendenti" vuol dire "con produzione dei dipendenti ieri" e il
    // numero dei dipendenti resta null. Riconosciuto dal dato, non dalla
    // data: lo stesso codice gira prima e dopo il rilascio.
    const conteggioNoto = aziende.some((c) => c.workerCount !== undefined);

    // 3. Chi interrogare: con il conteggio, le sole aziende con dipendenti
    //    (senza dipendenti non c'è salario, quindi non c'è tassa).
    const daInterrogare = [];
    for (const c of aziende) {
      const w = Number(c.workerCount) || 0;
      if (!conteggioNoto || w > 0) daInterrogare.push({ id: c._id, code: c.itemCode, cid: nazioneDi(c.region) });
    }

    // 4. I salari pagati, giorno per giorno, blocco per blocco.
    const ieriUtc = giornoMeno(giornoUtc(), 1);
    const oggiUtc = giornoUtc();
    const perGiorno = {};        // giornoUtc → code → cid → salari
    const prodottoIeri = new Set();   // id delle aziende i cui dipendenti hanno prodotto ieri
    const prodottoSettimana = new Set();   // ...negli ultimi GIORNI_ROSA giorni: a loro la rosa
    const dalRosa = giornoMeno(giornoUtc(), GIORNI_ROSA);
    let statsOk = 0;
    let statsBloccate = false;
    await _perBlocchi('work.getStatsByCompany',
      daInterrogare.map((x) => ({ companyId: x.id })), CHUNK_STATS, (res, inizio) => {
        // WarEra+ (2026-11-20): dal ~4 novembre la procedura risponde 403
        // «Premium required» anche con la chiave. Se i primi blocchi non
        // danno niente ci si ferma: vedi "STATISTICHE PREMIUM" in testata.
        if (!statsOk && inizio >= CHUNK_STATS * 3 && !res.some(Array.isArray)) { statsBloccate = true; return false; }
        res.forEach((righe, j) => {
          if (!Array.isArray(righe)) return;
          statsOk++;
          const { id, code, cid } = daInterrogare[inizio + j];
          for (const r of righe) {
            const g = r?.dailyDate;
            if (g === ieriUtc && Number(r?.employeeProd) > 0) prodottoIeri.add(id);
            if (g && g >= dalRosa && Number(r?.employeeProd) > 0) prodottoSettimana.add(id);
            const wage = Number(r?.wage) || 0;
            // Oggi è una giornata a metà: entra domani, intera.
            if (!cid || !g || g >= oggiUtc || wage <= 0) continue;
            const pg = perGiorno[g] || (perGiorno[g] = {});
            const pc = pg[code] || (pg[code] = {});
            pc[cid] = (pc[cid] || 0) + wage;
          }
        });
      });

    // 4b. La rosa, alle sole aziende che hanno prodotto in settimana (vedi
    //     testata). Se ne tengono i conti: quanti per azienda, e per risorsa
    //     i valori di cui fare i percentili. Niente rose in memoria.
    // Senza statistiche non si sa chi ha prodotto: la rosa a tutte.
    const daRosa = conteggioNoto ? [] : statsBloccate ? daInterrogare : daInterrogare.filter((x) => prodottoSettimana.has(x.id));
    const ambitoRosa = statsBloccate ? 'all' : 'active7d';
    const dipendentiDi = new Map();   // azienda → dipendenti
    const rifPerCode = {};            // code → { cost: [], pts: [], stat: [] }
    const tratti = {};
    const felicita = {};              // cid → accumulatore (vedi _felicitaAcc), più WORLD
    let conAttrezzo = 0, dipendentiVisti = 0;
    let roseOk = 0;
    let restano = daRosa;
    for (let passo = 0; passo < PASSI_ROSA.length && restano.length; passo++) {
      if (passo) {
        console.log(`[company-census] ${restano.length} rose di blocchi falliti: le richiedo a blocchi da ${PASSI_ROSA[passo]}`);
        await sleep(PAUSA_RIPRESA_MS);
      }
      const lista = restano;
      const falliti = [];
      await _perBlocchi('employee.getCompanyRoster',
      lista.map((x) => ({ companyId: x.id })), PASSI_ROSA[passo], (res, inizio) => {
        // Tutte null = il blocco è fallito per intero (HTTP, rete): si riprova.
        // Una null fra le altre è quell'azienda, e riprovarla non serve.
        if (res.length && res.every((r) => r == null)) {
          falliti.push(...lista.slice(inizio, inizio + res.length));
          return;
        }
        res.forEach((r, j) => {
          if (!Array.isArray(r?.employees)) return;
          roseOk++;
          const { id, code, cid } = lista[inizio + j];
          dipendentiDi.set(id, r.employees.length);
          const rif = rifPerCode[code] || (rifPerCode[code] = { cost: [], pts: [], stat: [] });
          for (const e of r.employees) {
            _felicitaAcc(felicita, cid, e);
            _felicitaAcc(felicita, WORLD, e);
            dipendentiVisti++;
            const pts = Number(e?.estimate?.production) || 0;
            const wage = Number(e?.estimate?.wage ?? e?.wage) || 0;
            if (pts > 0) { rif.pts.push(pts); rif.cost.push(wage / pts); }
            const stat = Number(e?.breakdown?.production?.total);
            if (Number.isFinite(stat)) rif.stat.push(stat);
            if (e?.toolItem) conAttrezzo++;
            for (const t of e?.traits || []) if (t?.code && t.revealed !== false) tratti[t.code] = (tratti[t.code] || 0) + 1;
          }
        });
      });
      restano = falliti;
    }
    if (restano.length) console.warn(`[company-census] ${restano.length} rose perse anche dopo ${PASSI_ROSA.length} passi`);
    // Il conteggio vale solo se ha risposto quasi tutto: vedi testata.
    const rosaValida = daRosa.length > 0 && roseOk >= daRosa.length * MIN_ROSE;
    const contaDip = conteggioNoto || rosaValida;
    const dipendentiAzienda = (c) => (conteggioNoto ? Number(c.workerCount) || 0 : dipendentiDi.get(c._id) || 0);

    // 5. La fotografia: per risorsa e per nazione dove opera l'azienda.
    //    [aziende, conDipendenti, dipendenti] — il terzo null senza conteggio.
    const items = {};
    const countries = {};
    let conDipendenti = 0, dipendenti = contaDip ? 0 : null;
    const conta = (riga, conDip, w) => {
      riga[0]++;
      if (conDip) riga[1]++;
      riga[2] = contaDip ? riga[2] + w : null;
    };
    for (const c of aziende) {
      const code = c.itemCode;
      const w = contaDip ? dipendentiAzienda(c) : 0;
      // Con la rosa, "con dipendenti" = ne ha in rosa adesso; senza, la
      // forma v0.27 di prima (dipendenti che hanno prodotto ieri).
      const conDip = contaDip ? w > 0 : prodottoIeri.has(c._id);
      const cid = nazioneDi(c.region);
      conta(items[code] || (items[code] = [0, 0, 0]), conDip, w);
      if (cid) {
        const pc = countries[cid] || (countries[cid] = {});
        conta(pc[code] || (pc[code] = [0, 0, 0]), conDip, w);
      }
      if (conDip) {
        conDipendenti++;
        if (contaDip) dipendenti += w;
      }
    }

    // Un giorno già misurato non si riscrive: il giro di oggi, per un
    // giorno di due settimane fa, ne sa MENO di quello di allora (vedi
    // "sopravvivenza" in testa). L'eccezione è ieri, che nessun giro
    // precedente ha potuto vedere intero.
    // E un giorno MAI misurato si ricostruisce solo se è abbastanza
    // recente: più indietro mancano troppe aziende per chiamarlo un dato.
    const limiteRicostruzione = giornoMeno(oggiUtc, BACKFILL_GIORNI);
    let giorniScritti = 0;
    for (const [g, perCode] of Object.entries(perGiorno)) {
      if (store.wages[g] && g !== ieriUtc) continue;
      if (!store.wages[g] && g < limiteRicostruzione) continue;
      const giorno = {};
      for (const [code, perCid] of Object.entries(perCode)) {
        const out = giorno[code] = {};
        for (const [cid, wage] of Object.entries(perCid)) {
          const rate = aliquote[cid] ?? 0;
          out[cid] = [Math.round(wage * 100) / 100, Math.round(wage * rate) / 100];
        }
      }
      store.wages[g] = giorno;
      store.measured[g] = oggi;
      giorniScritti++;
    }

    // 6. Le aziende all'estero, per nazione del proprietario (vedi testata).
    //    [userId, companyId, itemCode, regionId, nazioneOspite, valore,
    //     disabilitata 0/1, con dipendenti 0/1]
    const estero = {};
    for (const c of aziende) {
      const uid = proprietarioDi.get(c._id);
      const suo = uid && cittadinanza.get(uid);
      const ospite = nazioneDi(c.region);
      if (!suo || !c.region || ospite === suo) continue;
      const nDip = contaDip ? dipendentiAzienda(c) : null;
      const conDip = contaDip ? nDip > 0 : prodottoIeri.has(c._id);
      // Dal 2026-10-28 la riga porta anche quanti dipendenti (null senza
      // rosa): plusApi ci somma punti e salari dell'ora per nazione ospite.
      (estero[suo] || (estero[suo] = [])).push([uid, c._id, c.itemCode, c.region, ospite || null,
        Math.round(Number(c.estimatedValue) || 0), c.disabledAt ? 1 : 0, conDip ? 1 : 0, nDip]);
    }
    const proprietariPer = {};
    for (const cid of cittadinanza.values()) proprietariPer[cid] = (proprietariPer[cid] || 0) + 1;
    deps.writeCache(FILE_ESTERO, { day: oggi, updatedAt: Date.now(), owners: proprietariPer, byCountry: estero }, { compact: true });

    store.latest = { items, countries };
    store.counts[oggi] = items;
    // Disabilitate (`disabledAt` del gioco) per nazione della regione: già in
    // mano dal passo 2, zero richieste in più.
    const disabili = {};
    for (const c of aziende) {
      const cid = nazioneDi(c.region);
      if (cid && c.disabledAt) disabili[cid] = (disabili[cid] || 0) + 1;
    }
    store.countryDays = { ...(store.countryDays || {}), [oggi]: _aziendePerNazione(countries,
      { conDip: !conteggioNoto && rosaValida && ambitoRosa === 'all', disabili }) };
    store.rates = aliquote;
    if (rosaValida) {
      const perCode = {};
      for (const [code, v] of Object.entries(rifPerCode)) {
        perCode[code] = { n: v.stat.length, cost: _percentili(v.cost), pts: _percentili(v.pts), stat: _percentili(v.stat) };
      }
      store.staff = {
        day: oggi, updatedAt: Date.now(), scope: ambitoRosa,
        companies: roseOk, employees: dipendentiVisti, withTool: conAttrezzo,
        percentiles: PERCENTILI, items: perCode, traits: tratti,
      };
      // La felicità per nazione (vedi "LA FELICITÀ" in testata): fotografia
      // di stanotte più una riga al giorno [media, dipendenti] per la curva.
      const naz = {};
      const giorno = {};
      for (const [cid, acc] of Object.entries(felicita)) {
        const s = _felicitaSintesi(acc, cid === WORLD ? null : aliquote[cid]);
        if (!s) continue;
        naz[cid] = s;
        giorno[cid] = [s.mean, s.n];
      }
      store.happiness = { day: oggi, updatedAt: Date.now(), scope: ambitoRosa, percentiles: PERCENTILI, countries: naz };
      store.happinessDays = { ...(store.happinessDays || {}), [oggi]: giorno };
    }
    store.coverage = {
      owners: proprietari.length,
      ownersOk: risposte,
      companies: aziende.length,
      withWorkers: conDipendenti,
      workers: dipendenti,
      // false dalla v0.27 al 2026-10-27: "con dipendenti" = dipendenti che
      // hanno prodotto ieri, e il numero non si conosceva. Torna true con
      // la rosa (`rosterScope`), che però guarda solo chi ha prodotto in
      // settimana: vedi testata.
      workersKnown: contaDip,
      rosterScope: !conteggioNoto && rosaValida ? ambitoRosa : null,
      statsBlocked: statsBloccate,
      rosterAsked: daRosa.length,
      rosterOk: roseOk,
      statsAsked: daInterrogare.length,
      statsOk,
      seconds: Math.round((Date.now() - t0) / 1000),
    };
    store.day = oggi;
    store.updatedAt = Date.now();
    if (!store.startedAt) store.startedAt = store.updatedAt;
    _write(store);
    console.log(`[company-census] ${aziende.length} aziende (${conDipendenti} con dipendenti, ${dipendenti ?? '?'} dipendenti), `
      + `${statsOk}/${daInterrogare.length} statistiche, ${roseOk}/${daRosa.length} rose${rosaValida ? '' : ' (scartate)'}, `
      + `${giorniScritti} giorni di salari scritti, ${store.coverage.seconds}s`);
  } catch (err) {
    console.error('[company-census] giro fallito:', err.message);
  } finally {
    _inCorso = false;
  }
}

/** Al riavvio: se non c'è mai stata una fotografia si parte subito,
 *  invece di far aspettare la notte a una sezione appena deployata. Dopo,
 *  ci pensa il cron delle 03:20. */
function companyCensusDovuto() {
  return !_read().latest;
}

// ── La lettura ─────────────────────────────────────────────────────────
/** Media giornaliera degli ultimi GIORNI_MEDIA giorni che ci sono davvero
 *  (non 7 fissi: un giorno mancante non deve dimezzare la media). */
function _medie(store, scegli) {
  const giorni = Object.keys(store.wages).sort().slice(-GIORNI_MEDIA);
  const somme = {};    // chiave → [salari, tasse]
  for (const g of giorni) {
    for (const [code, perCid] of Object.entries(store.wages[g])) {
      for (const [cid, v] of Object.entries(perCid)) {
        const k = scegli(code, cid);
        if (k == null) continue;
        const s = somme[k] || (somme[k] = [0, 0]);
        s[0] += v[0]; s[1] += v[1];
      }
    }
  }
  const n = giorni.length || 1;
  for (const s of Object.values(somme)) { s[0] = Math.round(s[0] / n * 100) / 100; s[1] = Math.round(s[1] / n * 100) / 100; }
  return { somme, giorni };
}

function _serie(store, dal, filtro) {
  const out = {};   // code → [[giorno, salari, tasse]]
  for (const g of Object.keys(store.wages).sort()) {
    if (g < dal) continue;
    for (const [code, perCid] of Object.entries(store.wages[g])) {
      let w = 0, t = 0;
      for (const [cid, v] of Object.entries(perCid)) {
        if (filtro && cid !== filtro) continue;
        w += v[0]; t += v[1];
      }
      if (!w) continue;
      (out[code] || (out[code] = [])).push([g, Math.round(w * 100) / 100, Math.round(t * 100) / 100]);
    }
  }
  return out;
}

/**
 * Quello che va al browser. Righe compatte, come /price-history.
 *
 *   items    code → [aziende, conDipendenti, dipendenti, salari/g, tasse/g]
 *   series   code → [[giornoUtc, salari, tasse]]          (mondo, o la nazione)
 *   counts   code → [[giorno, aziende, conDip, dipendenti]] (la storia delle fotografie)
 *
 * Con `item` aggiunge `countries`: [cid, aziende, conDip, dip, salari/g,
 * tasse/g, aliquota] per quella risorsa. Con `countryId` le righe di
 * `items` e `series` sono quelle della sola nazione.
 */
function readCompanyCensus({ item = null, countryId = null, days = 30 } = {}) {
  const store = _read();
  if (!store.latest) return { available: false };

  const dal = giornoMeno(giornoUtc(), Math.max(1, Math.min(Number(days) || 30, MAX_GIORNI)));
  const medie = _medie(store, countryId
    ? (code, cid) => (cid === countryId ? code : null)
    : (code) => code);

  const base = countryId ? (store.latest.countries[countryId] || {}) : store.latest.items;
  const items = {};
  const codici = new Set([...Object.keys(base), ...Object.keys(medie.somme)]);
  for (const code of codici) {
    const f = base[code] || [0, 0, 0];
    const m = medie.somme[code] || [0, 0];
    items[code] = [f[0], f[1], f[2], m[0], m[1]];
  }

  const counts = {};
  if (!countryId) {
    for (const g of Object.keys(store.counts).sort()) {
      if (g < dal) continue;
      for (const [code, v] of Object.entries(store.counts[g])) {
        (counts[code] || (counts[code] = [])).push([g, v[0], v[1], v[2]]);
      }
    }
  }

  const out = {
    available: true,
    updatedAt: store.updatedAt,
    day: store.day,
    startedAt: store.startedAt,
    coverage: store.coverage,
    // Da che giorno ci sono salari, e da che giorno sono misurati il
    // giorno dopo invece che ricostruiti a ritroso dal primo giro.
    wagesFrom: Object.keys(store.wages).sort()[0] || null,
    measuredFrom: Object.entries(store.measured)
      // Il giro delle 03:20 italiane del giorno dopo è il primo che vede
      // un giorno (UTC) intero: misurato entro allora = misurato davvero.
      .filter(([g, m]) => m <= giornoMeno(g, -1))
      .map(([g]) => g).sort()[0] || null,
    averageDays: medie.giorni.length,
    countryId,
    items,
    series: _serie(store, dal, countryId),
    counts,
  };

  if (item) {
    const medieNaz = _medie(store, (code, cid) => (code === item ? cid : null));
    const righe = new Map();
    for (const [cid, perCode] of Object.entries(store.latest.countries)) {
      const f = perCode[item];
      if (f) righe.set(cid, [cid, f[0], f[1], f[2], 0, 0, store.rates[cid] ?? null]);
    }
    for (const [cid, m] of Object.entries(medieNaz.somme)) {
      const r = righe.get(cid) || [cid, 0, 0, 0, 0, 0, store.rates[cid] ?? null];
      r[4] = m[0]; r[5] = m[1];
      righe.set(cid, r);
    }
    out.item = item;
    out.countries = [...righe.values()].sort((a, b) => b[5] - a[5] || b[3] - a[3] || b[1] - a[1]);
  }
  return out;
}

/** Le aziende dei cittadini di `countryId` in regioni di altre nazioni.
 *  Righe compatte, vedi il passo 6 del giro. */
function readCompanyAbroad(countryId) {
  const f = deps.readCache(FILE_ESTERO, null);
  if (!f?.byCountry) return { available: false };
  return {
    available: true,
    day: f.day,
    updatedAt: f.updatedAt,
    countryId,
    owners: f.owners?.[countryId] ?? 0,   // cittadini attivi guardati
    rows: f.byCountry[countryId] || [],
  };
}

/** I riferimenti mondiali dalla rosa (vedi testata): per risorsa i
 *  percentili PERCENTILI di costo per punto, punti all'ora e statistica
 *  Produzione dei dipendenti, più tratti e attrezzi. Pochi KB. */
function readEmployeeBenchmarks() {
  const s = _read().staff;
  if (!s) return { available: false };
  return { available: true, ...s };
}

/**
 * La felicità dei dipendenti delle aziende in `countryId` (null = solo il
 * mondo): la fotografia dell'ultimo giro, la curva [giorno, media,
 * dipendenti] e la classifica [cid, media, dipendenti] delle nazioni con
 * almeno MIN_CLASSIFICA dipendenti contati, dalla più felice.
 */
function readEmployeeHappiness(countryId = null) {
  const store = _read();
  const h = store.happiness;
  if (!h) return { available: false };
  const curva = (cid) => Object.keys(store.happinessDays || {}).sort()
    .map((g) => [g, ...(store.happinessDays[g][cid] || [])])
    .filter((r) => r.length === 3);
  const classifica = Object.entries(h.countries)
    .filter(([cid, s]) => cid !== WORLD && s.n >= MIN_CLASSIFICA)
    .map(([cid, s]) => [cid, s.mean, s.n])
    .sort((a, b) => b[1] - a[1]);
  return {
    available: true,
    day: h.day,
    updatedAt: h.updatedAt,
    scope: h.scope,
    percentiles: h.percentiles,
    minRanking: MIN_CLASSIFICA,
    world: h.countries[WORLD] || null,
    worldDays: curva(WORLD),
    countryId,
    country: countryId ? h.countries[countryId] || null : null,
    countryDays: countryId ? curva(countryId) : [],
    ranking: classifica,
  };
}

// ── Quante aziende stanno in una nazione (vedi "QUANTE AZIENDE") ───────
const FILE_RECUPERO = 'company-count-backfill';
// Il file si scrive una volta, a mano: letto, resta in memoria. Se manca si
// riguarda ogni 10 minuti, così un import lanciato a server acceso entra
// senza riavvio.
let _recupero = null, _recuperoLettoAlle = 0;

function _giorniRecuperati() {
  if (!_recupero && Date.now() - _recuperoLettoAlle > 10 * 60 * 1000) {
    _recuperoLettoAlle = Date.now();
    const f = deps.readCache(FILE_RECUPERO, null);
    _recupero = f?.days && typeof f.days === 'object' ? f : null;
  }
  return _recupero;
}

/** Tutte le notti note, dalla più vecchia: [giorno, {cid: aziende}, origine].
 *  Una notte registrata dal giro vince sempre su quella dei backup. */
function _nottiAziende(store) {
  const notti = new Map();
  for (const [g, v] of Object.entries(_giorniRecuperati()?.days || {})) notti.set(g, [g, v, 'backup']);
  for (const [g, v] of Object.entries(store.countryDays || {})) notti.set(g, [g, v, 'census']);
  return [...notti.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}

/**
 * Il numero di aziende per nazione dove STANNO (regione della nazione),
 * dal censimento notturno.
 *
 *   countries   [[cid, aziende]] dell'ultima notte, dalla più grande
 *   world       aziende contate nel mondo l'ultima notte (anche fuori nazione)
 *   series      [[giorno, aziende]] della nazione, ultimi `days` giorni
 *               (solo con `countryId`; un giorno senza fotografia non c'è)
 *   coverageFrom      prima notte nota per QUALUNQUE nazione
 *   recordedFrom      prima notte registrata dal giro (prima: dai backup)
 */
function readCompanyCount({ countryId = null, days = 90 } = {}) {
  const store = _read();
  if (!store.latest) return { available: false };
  const notti = _nottiAziende(store);
  const ultima = store.countryDays[store.day] || _aziendePerNazione(store.latest.countries);
  const righe = Object.entries(ultima).map(([cid, v]) => [cid, ..._riga(v)]);
  const somma = (i) => (righe.some((r) => r[i] == null) ? null : righe.reduce((s, r) => s + r[i], 0));
  // Da che notte c'è ciascuno dei due conti in più (vedi _aziendePerNazione).
  const primaCon = (i) => notti.find(([, v]) => Object.values(v).some((x) => _riga(x)[i] != null))?.[0] || null;
  const out = {
    available: true,
    day: store.day,
    updatedAt: store.updatedAt,
    coverageFrom: notti[0]?.[0] || null,
    recordedFrom: Object.keys(store.countryDays || {}).sort()[0] || null,
    workersFrom: primaCon(1),
    disabledFrom: primaCon(2),
    ownerDays: 3,
    // [aziende, con dipendenti, disabilitate] del mondo, l'ultima notte
    world: [somma(1) ?? 0, somma(2), somma(3)],
    // [cid, aziende, con dipendenti | null, disabilitate | null], dalla più grande
    countries: righe.sort((a, b) => b[1] - a[1]),
    countryId,
  };
  if (countryId) {
    const dal = giornoMeno(giornoDi(), Math.max(1, Math.min(Number(days) || 90, MAX_GIORNI)));
    // Una nazione che quella notte non aveva aziende contate vale 0 solo se
    // la notte c'è: la riga della notte elenca tutte le nazioni con almeno
    // un'azienda, quindi la sua assenza lì è davvero zero. Per i due conti in
    // più, zero solo se quella notte li aveva per qualcuno.
    out.series = notti.filter(([g]) => g >= dal).map(([g, v, o]) => {
      const r = v[countryId] != null ? _riga(v[countryId]) : [0, null, null];
      const tutti = Object.values(v).map(_riga);
      for (const i of [1, 2]) if (r[i] == null && tutti.some((x) => x[i] != null)) r[i] = 0;
      return [g, r[0], r[1], r[2], o === 'backup' ? 1 : 0];
    });
  }
  return out;
}

/* ── IL PROCESSO SEPARATO (2026-12-23) ──────────────────────────────────
   Il giro dura più di due ore e tiene in memoria ~138.000 aziende: dentro il
   cache-server l'heap saliva da 240 a 350 MB, non tornava più giù (V8 non
   restituisce le pagine frammentate) e a dicembre ha fatto cadere il server
   quasi ogni notte. Ora gira in un processo figlio (companyCensusProcess.js):
   scrive i suoi file, esce, e il sistema riprende tutta la memoria. Il server
   rilegge il file quando il figlio ha finito. Se il server si riavvia, il
   figlio si ferma con lui: come prima, il giro si rifà la notte dopo. */
const LIMITE_GIRO_MS = 6 * 3600 * 1000;
let _figlio = null;

function avviaCensimento({ motivo = 'programmato', forza = false } = {}) {
  if (_figlio) return;
  if (!forza && _read().day === giornoDi()) return;   // già fatto oggi
  const { fork } = require('node:child_process');
  const figlio = fork(require('path').join(__dirname, 'companyCensusProcess.js'), [], {
    execArgv: ['--max-old-space-size=400'],
    env: { ...process.env, CENSIMENTO: JSON.stringify({ motivo, forza }) },
  });
  _figlio = figlio;
  const limite = setTimeout(() => { console.error('[company-census] oltre 6 ore: fermato'); figlio.kill('SIGKILL'); }, LIMITE_GIRO_MS);
  limite.unref();
  const fine = (come) => {
    if (_figlio !== figlio) return;
    clearTimeout(limite);
    _figlio = null;
    _mem = null;      // il file è cambiato: si rilegge alla prossima richiesta
    if (come) console.error(`[company-census] processo finito male: ${come}`);
  };
  figlio.on('error', (err) => fine(err.message));
  figlio.on('exit', (code, signal) => fine(code === 0 ? null : signal || `codice ${code}`));
}

/** Il censimento è in corso? (lo guarda il giro della ricchezza, vedi cron) */
function censimentoInCorso() { return !!_figlio; }

/** Per /health. */
function statoCompanyCensus() {
  const store = _read();
  const giorni = Object.keys(store.wages).sort();
  return {
    inCorso: censimentoInCorso(),
    ultimoGiro: store.updatedAt ? new Date(store.updatedAt).toISOString() : null,
    giorno: store.day,
    copertura: store.coverage,
    salariDal: giorni[0] || null,
    salariAl: giorni[giorni.length - 1] || null,
    fotografie: Object.keys(store.counts).length,
    rosa: store.staff ? { giorno: store.staff.day, dipendenti: store.staff.employees, aziende: store.staff.companies } : null,
    felicita: store.happiness
      ? { giorno: store.happiness.day, nazioni: Object.keys(store.happiness.countries).length - 1, giorniInArchivio: Object.keys(store.happinessDays || {}).length }
      : null,
    aziendePerNazione: {
      notti: Object.keys(store.countryDays || {}).length,
      dalBackup: Object.keys(_giorniRecuperati()?.days || {}).length,
    },
  };
}

module.exports = {
  initCompanyCensus,
  runCompanyCensus,
  avviaCensimento,
  companyCensusDovuto,
  readCompanyCensus,
  readCompanyAbroad,
  readEmployeeBenchmarks,
  readEmployeeHappiness,
  readCompanyCount,
  statoCompanyCensus,
  censimentoInCorso,
};
