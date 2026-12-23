/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — Chi è arrivato e chi se n'è andato (trasferimenti di cittadini)
   -----------------------------------------------------------------------
   Richiesta dell'utente: «una lista di tutti i giocatori che si sono
   trasferiti o che hanno lasciato il paese negli ultimi 7 giorni».

   WarEra non pubblica niente del genere. Non esiste una procedura "chi ha
   cambiato nazione": `user.getUserLite` dice dove uno sta ADESSO, e basta.
   Un trasferimento quindi non è un dato che si scarica — è una DIFFERENZA
   fra due fotografie, e qualcuno deve aver scattato la prima.

   ── ZERO CHIAMATE NUOVE ────────────────────────────────────────────────
   Le fotografie ci sono già: `pollCitizens` (warera-cache-server.js) gira
   ogni ora alle :36 e ricostruisce l'elenco COMPLETO dei cittadini di ogni
   nazione (`user.getUsersByCountry`, non un campione — l'elenco vero).
   Quel giro finora buttava via tutto tranne il conteggio. Qui la sua
   mappa utente → nazione viene confrontata con quella dell'ora prima, e
   quello che cambia è, per definizione, un trasferimento.

   Costo: zero richieste a WarEra, un file di snapshot (~17.000 voci) e un
   file di eventi che cresce di qualche decina di righe al giorno.

   ── ⚠️ ACCUMULA, NON RECUPERA ──────────────────────────────────────────
   Come i bonifici fra tesori e come il danno orario: prima del primo
   scatto non c'è niente da confrontare, e a ritroso non esiste da nessuna
   parte. I sette giorni pieni arrivano una settimana dopo il deploy, e
   un'ora saltata è persa. `coverageFrom` dice da quando in qua questo
   archivio stava guardando: serve al client per non spacciare un buco di
   copertura per «non si è mosso nessuno».

   ── ⚠️ LA GUARDIA CONTRO LE PARTENZE FINTE ─────────────────────────────
   `pollCitizens` sfoglia a cursore e una pagina che fallisce viene
   saltata in silenzio (la nazione resta con quello che ha). Se si
   diffasse una fotografia così, duecento cittadini "spariti" per una
   pagina persa diventerebbero duecento partenze inventate — il tipo di
   bug che nessuno nota perché il risultato è credibile.

   Quindi: se il censimento nuovo è sensibilmente più piccolo del
   precedente (nel totale o in una singola nazione), il giro viene
   SCARTATO INTERO. Non si diffa e non si sovrascrive la fotografia
   buona: al giro dopo si riparte da quella. Meglio un'ora di buco
   dichiarata che una lista di partenze finte.

   ⚠️ Ma una pagina persa è un incidente di UN giro, e un calo vero resta.
   Il 20 set 2026 la Siria è passata davvero da 416 a ~245 cittadini: la
   guardia, confrontando sempre con la stessa fotografia vecchia, ha
   scartato ogni giro per quattro giorni e ha fermato l'archivio di TUTTE
   le nazioni. Per questo la guardia ricorda il calo sospetto (`suspect`
   nella fotografia) e, se CONFIRM_ROUNDS giri di fila rivedono lo stesso
   numero (entro CONFIRM_TOLERANCE), lo prende per vero e diffa. I
   movimenti di quel giro portano l'ora in cui è stato confermato, non
   quella in cui sono avvenuti: tardi di qualche ora, ma veri.

   ── COSA VIENE REGISTRATO, E COSA NO ───────────────────────────────────
   - TRASFERIMENTO: c'era in A, adesso è in B. Ha origine e destinazione.
   - USCITA: c'era in A, adesso non è in NESSUN elenco. Account cancellato
     o comunque fuori dal censimento. Destinazione ignota (`t: null`).
   - Un id che compare per la prima volta NON viene registrato: è un
     account nuovo, non un trasferimento. I nuovi iscritti li conta già
     `pollCitizens` (`new24h`/`new7d`), che è la sede giusta.
   ═══════════════════════════════════════════════════════════════════════ */

const { q, tx, getMeta, setMeta, scriviMosse } = require('./archivio');

let deps = null;

const SNAP_FILE = 'citizen-snapshot';   // { at, map: { userId: countryId } }
// Gli spostamenti { u, f, t, a } stanno in cache/archivio.sqlite (tabella
// `mosse`): fino al 2026-12-23 erano un JSON da 11 MB riscritto ogni ora.

// Cento giorni. Trenta bastavano alla vista (ne chiede sette), ma dal
// 2026-11-11 l'archivio serve anche al CONTROLLO DEGLI ACCORDI, che deve
// sapere di che nazionalità era un giocatore il giorno di una battaglia, e
// l'archivio delle battaglie arriva a novanta giorni (`/citizen-moves-log`).
// Costo misurato l'11 nov: ~790 righe e ~70 KB al giorno (quasi tutte uscite
// dal censimento), quindi ~7 MB a cento giorni. ⚠️ Non si recuperano i
// giorni già potati con la vecchia soglia: la copertura vera sta in
// `coverageFrom` della rotta, e il controllo la dichiara.
const RETENTION_DAYS = 100;

// Sotto queste soglie il censimento nuovo è considerato monco e il giro si
// butta. 0.90 sul totale mondiale (una pagina persa di una nazione grande
// non arriva a spostare il 10% del mondo, ma due o tre sì) e 0.70 sulla
// singola nazione (sotto, la sua lista è chiaramente troncata: nessuna
// nazione perde un terzo dei cittadini in un'ora).
const MIN_TOTAL_RATIO = 0.90;
const MIN_COUNTRY_RATIO = 0.70;
// Sotto questo numero di cittadini la percentuale non dice niente (una
// nazione da 4 persone che ne perde 2 è a 0,5 senza che sia successo
// niente di strano): le piccole non fanno scattare la guardia.
const SMALL_COUNTRY = 25;
// Un calo che si ripresenta uguale per tre giri di fila (tre ore) non è
// una pagina persa: è la nazione che si è svuotata davvero. "Uguale" =
// entro il 10% del numero visto al primo scarto.
const CONFIRM_ROUNDS = 3;
const CONFIRM_TOLERANCE = 0.10;

function initCitizenMoves(tools) {
  deps = tools;
}

function readCache(name, fb) { return deps.readCache(name, fb); }
function writeCache(name, data, opts) { return deps.writeCache(name, data, opts); }

function _readSnap() { return readCache(SNAP_FILE, { at: null, map: null }); }
function _inizio() { return { startedAt: getMeta('citizen-moves:startedAt'), fetchedAt: getMeta('citizen-moves:fetchedAt') }; }
function _segna(now, startedAt) { setMeta('citizen-moves:fetchedAt', now); setMeta('citizen-moves:startedAt', startedAt); }

/**
 * Confronta il censimento appena fatto con quello dell'ora prima e
 * registra gli spostamenti. Chiamata da pollCitizens con la stessa
 * `idsByCountry` che sta per scrivere in cache — nessuna rilettura,
 * nessuna chiamata.
 *
 * @param {Map<string,string[]>} idsByCountry countryId → [userId]
 * @param {number} now
 */
function recordCensus(idsByCountry, now) {
  if (!deps || !idsByCountry) return;

  // Fotografia di adesso: utente → nazione. Il conteggio per nazione
  // serve solo alla guardia qui sotto.
  const map = {};
  const sizes = {};
  let total = 0;
  for (const [countryId, ids] of idsByCountry) {
    sizes[countryId] = ids.length;
    total += ids.length;
    for (const id of ids) map[id] = countryId;
  }
  if (!total) {
    console.warn('[citizen-moves] censimento vuoto: giro scartato');
    return;
  }

  const prev = _readSnap();

  // Primo giro assoluto: non c'è niente da confrontare. Si salva la
  // fotografia e si fissa da quando in qua questo archivio guarda.
  if (!prev.map) {
    writeCache(SNAP_FILE, { at: now, map, sizes }, { compact: true });
    tx(() => _segna(now, _inizio().startedAt || now));
    console.log(`[citizen-moves] prima fotografia: ${total} cittadini, da qui si comincia a contare`);
    return;
  }

  // ── Guardia: fotografia monca? ────────────────────────────────────
  const prevSizes = prev.sizes || {};
  const prevTotal = Object.values(prevSizes).reduce((s, n) => s + n, 0)
    || Object.keys(prev.map).length;
  // Cosa non torna in questo giro: chiave → numero visto adesso. `*` è il
  // totale mondiale, le altre chiavi sono nazioni.
  const drops = {};
  if (prevTotal && total < prevTotal * MIN_TOTAL_RATIO) drops['*'] = total;
  for (const [countryId, n] of Object.entries(sizes)) {
    const before = prevSizes[countryId] || 0;
    if (before >= SMALL_COUNTRY && n < before * MIN_COUNTRY_RATIO) drops[countryId] = n;
  }
  if (Object.keys(drops).length) {
    // Stesso calo del giro prima? Allora la serie continua, altrimenti
    // riparte da uno. Si confronta col numero del PRIMO scarto, così una
    // nazione che continua a scendere non viene confermata a metà strada.
    const s = prev.suspect;
    const same = s && Object.keys(drops).every(k =>
      s.sizes[k] != null && Math.abs(drops[k] - s.sizes[k]) <= s.sizes[k] * CONFIRM_TOLERANCE);
    const streak = same ? s.streak + 1 : 1;
    const desc = Object.entries(drops).map(([k, n]) =>
      k === '*' ? `totale ${prevTotal}→${n}` : `${k} ${prevSizes[k]}→${n}`).join(', ');
    if (streak < CONFIRM_ROUNDS) {
      writeCache(SNAP_FILE, {
        ...prev,
        suspect: { streak, sizes: same ? s.sizes : drops },
      }, { compact: true });
      console.warn(`[citizen-moves] calo sospetto (${desc}), giro ${streak}/${CONFIRM_ROUNDS}: scartato, fotografia precedente conservata`);
      return;
    }
    console.log(`[citizen-moves] calo confermato per ${streak} giri di fila (${desc}): è vero, si diffa`);
  }

  // ── Il diff vero ──────────────────────────────────────────────────
  // u = utente, f = da (nazione precedente), t = a (null se sparito),
  // a = quando. Chiavi corte: il file viaggia intero verso il browser,
  // come le righe dell'archivio bonifici.
  const fresh = [];
  for (const [userId, before] of Object.entries(prev.map)) {
    const after = map[userId];
    if (after === before) continue;
    if (after) fresh.push({ u: userId, f: before, t: after, a: now });
    else fresh.push({ u: userId, f: before, t: null, a: now });
  }
  // Gli id nuovi (in `map` ma non in `prev.map`) sono account appena
  // creati: non sono trasferimenti e non entrano qui. Vedi il blocco in
  // testa.

  const floor = now - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  // Fotografia e righe insieme: se la transazione fallisce, la fotografia
  // resta quella di prima e il giro dopo ritrova gli stessi spostamenti.
  tx(() => {
    scriviMosse(fresh);
    q('DELETE FROM mosse WHERE a < ?').run(floor);
    _segna(now, _inizio().startedAt || prev.at || now);
    writeCache(SNAP_FILE, { at: now, map, sizes }, { compact: true });
  });

  if (fresh.length) {
    const gone = fresh.filter(r => !r.t).length;
    console.log(`[citizen-moves] +${fresh.length} movimenti (${fresh.length - gone} trasferimenti, ${gone} usciti dal censimento), ${q('SELECT COUNT(*) AS n FROM mosse').get().n} in archivio`);
  }
}

/**
 * Movimenti di UNA nazione, divisi in arrivi e partenze.
 * `coverageFrom` è il confine dell'onestà: prima di quel momento questo
 * archivio non stava ancora guardando, quindi una lista vuota non è una
 * risposta — ed è il client a doverlo dire.
 */
function readCitizenMoves(countryId, days) {
  const store = _inizio();
  const since = Date.now() - (days || 7) * 24 * 60 * 60 * 1000;
  // Dal più recente.
  const arrivals = q('SELECT u, f, a FROM mosse WHERE t = ? AND a >= ? ORDER BY a DESC, seq DESC').all(countryId, since)
    .map(r => ({ u: r.u, from: r.f, at: r.a }));
  const departures = q('SELECT u, t, a FROM mosse WHERE f = ? AND a >= ? ORDER BY a DESC, seq DESC').all(countryId, since)
    .map(r => ({ u: r.u, to: r.t, at: r.a }));
  return {
    fetchedAt: store.fetchedAt,
    coverageFrom: store.startedAt,
    retentionDays: RETENTION_DAYS,
    arrivals,
    departures,
  };
}

/**
 * Tutte le righe da `since` in poi, grezze, per chi deve ricostruire dove
 * stava un giocatore in un dato momento (il controllo degli accordi, in
 * warera-plus-api). Forma compatta [u, f, t, a]: ~70 KB al giorno.
 *
 * `coverageFrom` è il primo istante di cui questo archivio sa DAVVERO: il
 * più tardo fra quando ha cominciato a guardare e la soglia di potatura.
 * Prima di quel momento una lista vuota non vuol dire «non si è mosso».
 */
function readMovesLog(since) {
  const store = _inizio();
  const rows = [];
  for (const r of q('SELECT u, f, t, a FROM mosse WHERE a >= ? ORDER BY a DESC, seq DESC').iterate(since)) rows.push([r.u, r.f, r.t, r.a]);
  const floor = (store.fetchedAt || Date.now()) - RETENTION_DAYS * 24 * 60 * 60 * 1000;
  // ⚠️ `startedAt` da solo mente: fino a ieri la potatura era a 30 giorni, e
  // l'archivio ha già buttato via i primi (parte dal 20 set, le righe dal 12
  // ott). Se la riga più vecchia è ben dopo l'inizio, quella è la copertura.
  const oldest = q('SELECT MIN(a) AS a FROM mosse').get().a ?? Infinity;
  const potato = store.startedAt && oldest !== Infinity && oldest - store.startedAt > 2 * 24 * 60 * 60 * 1000;
  const inizio = potato ? oldest : store.startedAt;
  return {
    fetchedAt: store.fetchedAt,
    coverageFrom: inizio ? Math.max(inizio, floor) : null,
    retentionDays: RETENTION_DAYS,
    rows,
  };
}

/* ═══════════════════════════════════════════════════════════════════════
   I FLUSSI DI TUTTO IL MONDO (/migration-flows, vista mappa "Migrazioni")
   -----------------------------------------------------------------------
   Richiesta dell'utente: una vista che mostri quali nazioni stanno
   guadagnando giocatori e quali li stanno perdendo, e — cliccandone una —
   verso dove li sta "esportando".

   È lo stesso archivio di /citizen-moves, letto per COPPIE (da → a)
   invece che per una nazione sola. Una differenza importante: là ogni
   riga si rilegge dal vivo con getUserLite (poche decine di id), qui
   sarebbero migliaia — tutto il mondo per una settimana. Quindi niente
   chiamate: si usa la mappa utente → [nazione, …, statistiche] che il
   giro della directory MU tiene già per ogni cittadino
   (mu-user-countries, passata da chi chiama come `userInfo`).

   ⚠️ Le "uscite dal censimento" (t: null) NON sono partenze: il censimento
   elenca solo gli ATTIVI, e quasi tutte sono giocatori che si sono
   spenti restando dove stavano. Si risolvono così, per utente e in ordine
   di tempo:
     · se lo stesso utente ha una riga DOPO, la sua nazione di allora è
       la `f` di quella riga (è lì che è ricomparso);
     · altrimenti vale la nazione di adesso da `userInfo` (il censimento
       la aggiorna per gli attivi, getUserLite per gli altri);
     · stessa nazione di partenza, o nazione ignota = inattivo, contato a
       parte e fuori dai flussi.
   Senza la prima regola chi sparisce da A, ricompare in B e poi va in C
   verrebbe contato due volte in arrivo a C.

   Stesso filtro di /citizen-moves: livello 10+ o prestigio, dal quinto
   elemento di userInfo (citizenStats: [2] livello, [10] prestigio).
   Livello ignoto = fuori. I numeri quindi possono differire di poco da
   quelli del pannello nazione, che legge il livello dal vivo.

   Si contano gli SPOSTAMENTI, non le persone: chi fa A→B, B→A, A→B in
   una settimana pesa 2 su A→B e 1 su B→A. Contare persone per coppia
   sembrava più pulito ma rompe il saldo (quel giocatore risulterebbe
   tornato a casa, e A ci perderebbe zero invece di uno). `people` nei
   totali dice quanti giocatori diversi ci sono dietro.
   ═══════════════════════════════════════════════════════════════════════ */
const FLOW_MIN_LEVEL = 10;

// Il giorno di uno spostamento: giorno ITALIANO, la stessa griglia degli
// altri archivi del server (dayHistory, priceHistory) e del client.
const _dayFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit',
});

/**
 * @param {number} days
 * @param {{ userInfo?: Object<string, Array>, citizens?: Object<string, {n:number,n10?:number}> }} ctx
 */
/* `daily` (richiesta dell'utente, 2026-10-11: «vedere quando è partito un
   esodo»): gli stessi spostamenti divisi per giorno, ognuno con i suoi
   saldi e le sue coppie. Stessa risoluzione delle uscite e stesso filtro
   di livello della somma: la somma dei giorni È il totale. */
function readMigrationFlows(days, { userInfo = {}, citizens = {}, daily = false } = {}) {
  const store = _inizio();
  const now = Date.now();
  const since = now - (days || 7) * 24 * 60 * 60 * 1000;

  // Righe di ogni utente in ordine di tempo, dall'inizio della finestra in
  // poi: per risolvere un'uscita serve sapere dove è ricomparso DOPO, mai
  // prima.
  const byUser = new Map();
  for (const r of q('SELECT u, f, t, a FROM mosse WHERE a >= ? ORDER BY a, seq').iterate(since)) {
    if (!byUser.has(r.u)) byUser.set(r.u, []);
    byUser.get(r.u).push(r);
  }

  const pairs = new Map();   // "f>t" → spostamenti
  const byDay = new Map();   // "YYYY-MM-DD" → Map("f>t" → spostamenti)
  const people = new Set();
  const inactive = new Set();
  const lowLevel = new Set();
  for (const [userId, rows] of byUser) {
    const info = userInfo[userId];
    const st = info?.[4];
    const big = st && st[2] != null && (st[2] >= FLOW_MIN_LEVEL || (st[10] || 0) > 0);
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      let to = r.t;
      if (!to) to = rows[i + 1]?.f || info?.[0] || null;
      if (!to || to === r.f) { inactive.add(userId); continue; }
      if (!big) { lowLevel.add(userId); continue; }
      const key = `${r.f}>${to}`;
      pairs.set(key, (pairs.get(key) || 0) + 1);
      people.add(userId);
      if (daily) {
        const day = _dayFmt.format(new Date(r.a));
        if (!byDay.has(day)) byDay.set(day, new Map());
        const m = byDay.get(day);
        m.set(key, (m.get(key) || 0) + 1);
      }
    }
  }

  const countries = {};
  const touch = (id) => countries[id] || (countries[id] = { in: 0, out: 0, net: 0 });
  const flows = [];
  for (const [key, n] of pairs) {
    const [f, t] = key.split('>');
    flows.push({ f, t, n });
    touch(f).out += n;
    touch(t).in += n;
  }
  flows.sort((a, b) => b.n - a.n);
  let movers = 0;
  for (const [id, c] of Object.entries(countries)) {
    c.net = c.in - c.out;
    // Il denominatore del saldo relativo: i cittadini di livello 10+,
    // perché i flussi contano solo quelli. Dove non si sa, gli attivi.
    const cz = citizens[id];
    c.citizens = cz ? (cz.n10 || cz.n || 0) : 0;
    movers += c.in;
  }

  const out = {
    fetchedAt: store.fetchedAt,
    coverageFrom: store.startedAt,
    retentionDays: RETENTION_DAYS,
    days: days || 7,
    minLevel: FLOW_MIN_LEVEL,
    totals: { moves: movers, people: people.size, inactive: inactive.size, lowLevel: lowLevel.size },
    countries,
    flows,
  };
  if (daily) {
    // Un giorno = { day, moves, countries: {id: {in, out, net}}, flows }.
    // Solo i giorni con almeno uno spostamento: un giorno assente è "zero"
    // se è dopo coverageFrom, "non si guardava" se è prima (lo dice il client).
    out.daily = [...byDay.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([day, m]) => {
      const cs = {};
      const fl = [];
      let moves = 0;
      for (const [key, n] of m) {
        const [f, t] = key.split('>');
        fl.push({ f, t, n });
        (cs[f] || (cs[f] = { in: 0, out: 0, net: 0 })).out += n;
        (cs[t] || (cs[t] = { in: 0, out: 0, net: 0 })).in += n;
        moves += n;
      }
      for (const c of Object.values(cs)) c.net = c.in - c.out;
      fl.sort((a, b) => b.n - a.n);
      return { day, moves, countries: cs, flows: fl };
    });
  }
  return out;
}

function statoCitizenMoves() {
  const store = _inizio();
  const snap = _readSnap();
  const { n, a: oldest } = q('SELECT COUNT(*) AS n, MIN(a) AS a FROM mosse').get();
  return {
    movimenti: n,
    cittadiniInFotografia: snap.map ? Object.keys(snap.map).length : 0,
    ultimaFotografia: snap.at ? new Date(snap.at).toISOString() : null,
    copreDa: store.startedAt ? new Date(store.startedAt).toISOString() : null,
    piuVecchio: oldest ? new Date(oldest).toISOString() : null,
    retentionDays: RETENTION_DAYS,
  };
}

module.exports = {
  initCitizenMoves,
  recordCensus,
  readCitizenMoves,
  readMovesLog,
  readMigrationFlows,
  statoCitizenMoves,
};
