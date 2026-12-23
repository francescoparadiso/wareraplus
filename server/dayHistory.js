/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — La giornata storica: diplomazia e battaglie di un giorno
   -----------------------------------------------------------------------
   La time machine nasce con uno scope ridotto scritto in chiaro in testa a
   src/app/timeMachine.js: al click mostra SOLO ownership della regione,
   nome e bandiera, «niente popolazione/ricchezza/sviluppo del momento
   storico — quei dati non sono mai stati salvati nel tempo, mostrarli
   sarebbe fuorviante (sembrerebbero valori storici ma sarebbero quelli di
   OGGI)».

   Quel vincolo era vero e resta vero per tutto ciò che nessuno ha
   registrato. Per QUESTI quattro campi non lo è più:

       patti difensivi · guerre in corso · nemico giurato · tesoro

   perché l'archivio di un altro tool li ha salvati giorno per giorno da
   aprile 2026 (import/diplomazia.js), e da qui in avanti li salva questo
   modulo. Sono valori di QUEL giorno, non di oggi: è esattamente la
   differenza che lo scope originale proteggeva.

   ── ZERO FETCH ────────────────────────────────────────────────────────
   Lo scatto giornaliero non chiama WarEra: legge le cache che il server
   riempie già (`countries` per tesoro e guerre, `diplomacy` per patti e
   nemico giurato, `battles` per le battaglie aperte). Stessa scelta di
   damageTimeline.js — un dato in più che non costa una richiesta in più.

   ── I PATTI SONO PATTI, NON ALLEANZE ──────────────────────────────────
   `allies` nel dump importato è simmetrico ma NON forma cricche (misurato
   sul 17 settembre: 180 nazioni, zero coppie asimmetriche, il 72% dei
   triangoli mancante). Sono quindi patti difensivi a due, non membri di
   una stessa alleanza — cioè `defensivePacts` della procedura
   countryDiplomacy, che è quello che lo scatto scrive da qui in avanti.
   Le due meta' della serie dicono la stessa cosa, ed e' il motivo per cui
   si possono attaccare.

   ── LE BATTAGLIE: DUE META' CHE NON PORTANO LE STESSE COLONNE ─────────
   Le righe importate vengono da `battle_snapshot`, che tiene potenza dei
   due schieramenti, colpi e bilancio — ma NON il danno, NON le taglie e
   NON la regione. Gli scatti nostri leggono la cache `battles`, che ha
   anche il danno. Quindi una riga vecchia ha meno colonne di una nuova, e
   il client mostra quello che c'e': un campo assente resta assente, non
   diventa zero. Per il danno e i costi l'archivio vero resta
   battleArchive.js — questo e' "cosa stava succedendo quel giorno", non
   una seconda contabilita'.
   ═══════════════════════════════════════════════════════════════════════ */

const { q, tx, getMeta, setMeta, scriviGiorno } = require('./archivio');

let deps = null;

const FILE_DIPL = 'day-history-diplomacy';
const FILE_BATT = 'day-history-battles';
const TZ = 'Europe/Rome';

// Finestra predefinita delle serie del tesoro. NON è una potatura: fino al
// 2026-12-23 i giorni oltre i 400 si buttavano, perché l'archivio stava
// tutto in memoria. Da allora sta in sqlite (server/archivio.js), si legge
// un giorno alla volta, e non si butta più niente.
const FINESTRA_GIORNI = 400;

function initDayHistory(tools) {
  deps = tools;
}

// Un patto è un id di nazione. `countryDiplomacy.getByCountry` però li manda
// come oggetti { partner, bonusPercent, damagesDealt } (il client della mappa
// li riduceva già a `p.partner`, questo scatto no): dal 19 settembre i giorni
// scattati da noi avevano oggetti, quelli importati id, e la time machine
// stampava "[object Object]". Si normalizza in scrittura E in lettura, così
// anche i giorni già salvati male si sistemano da soli.
const idPatto = (p) => (typeof p === 'string' ? p : p?.partner || null);

/** I patti salvati come oggetti tornano id (vedi sopra). Cambia `righe` sul posto. */
function _riparaPatti(righe) {
  for (const r of righe || []) {
    if (Array.isArray(r?.[2]) && r[2].some((p) => typeof p !== 'string')) r[2] = r[2].map(idPatto).filter(Boolean).sort();
  }
  return righe;
}

/** Un giorno dell'archivio, o null. */
function _leggi(nome, giorno) {
  const r = q('SELECT json FROM day_history WHERE kind = ? AND day = ?').get(nome, giorno);
  return r ? JSON.parse(r.json) : null;
}

function _scrivi(nome, giorno, righe) {
  tx(() => {
    scriviGiorno(nome, giorno, righe);
    setMeta(`${nome}:fetchedAt`, Date.now());
    if (!getMeta(`${nome}:startedAt`)) setMeta(`${nome}:startedAt`, Date.now());
  });
}

/** Il giorno italiano, come `/daily-damage` e lo scatto della ricchezza. */
function giornoDi(ms = Date.now()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ms));
}

function giornoMeno(giorno, quanti) {
  const d = new Date(`${giorno}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() - quanti);
  return d.toISOString().slice(0, 10);
}

/**
 * Lo scatto del giorno. Gira alle 02:05 italiane, dopo il cambio giorno di
 * gioco e dopo il poll delle nazioni delle 02:00.
 *
 * Riscrive il giorno se c'è già: uno scatto ripetuto (riavvio pm2) deve
 * lasciare l'ultimo stato letto, non due righe per lo stesso giorno.
 */
function snapshotDay() {
  if (!deps) return;
  const oggi = giornoDi();

  const countriesCache = deps.readCache('countries', null);
  const countries = countriesCache?.data?.result?.data || countriesCache?.data || [];
  if (!countries.length) {
    console.warn('[day-history] nessuna nazione in cache: scatto saltato');
    return;
  }
  const diplCache = deps.readCache('diplomacy', null);
  const diplByCountry = new Map((diplCache?.data || []).map(d => [d.countryId, d.data]));

  // ── diplomazia ──────────────────────────────────────────────────────
  const righeDipl = countries.map(n => [
    n._id,
    [...(n.warsWith || [])].sort(),
    (diplByCountry.get(n._id)?.defensivePacts || []).map(idPatto).filter(Boolean).sort(),
    diplByCountry.get(n._id)?.swornEnemy?.enemy || null,
    // Il tesoro è countryWealth, non `money`: quest'ultimo è fermo da
    // mesi (vedi la nota nel README del server).
    n?.rankings?.countryWealth?.value ?? null,
  ]);

  _scrivi(FILE_DIPL, oggi, righeDipl);

  // ── battaglie aperte ────────────────────────────────────────────────
  // Schema della riga, valido anche per l'import (import/battaglie.js):
  //   0 id · 1 tipo · 2 nome att · 3 codice att · 4 nome dif · 5 codice dif
  //   6 potenza att · 7 potenza dif · 8 colpi · 9 bilancio
  //   10 danno att · 11 danno dif
  // 6-9 li porta solo il dump, 10-11 solo gli scatti nostri: le due metà
  // riempiono colonne diverse, e quella che manca resta null.
  // I tornei restano fuori da entrambe le metà: sono fra giocatori, non
  // fra nazioni (l'import li riconosce dai due nomi "Unknown", qui non
  // hanno le due nazioni).
  const nome = new Map(countries.map(n => [n._id, n.name]));
  const codice = new Map(countries.map(n => [n._id, (n.code || '').toLowerCase()]));
  const battles = deps.readCache('battles', null)?.data || [];
  const righeBatt = battles.filter(b => b.attacker?.country && b.defender?.country).map(b => {
    const ac = b.attacker.country;
    const dc = b.defender.country;
    return [
      b._id,
      b.type || 'war',
      nome.get(ac) || null, codice.get(ac) || null,
      nome.get(dc) || null, codice.get(dc) || null,
      // Potenza: il dump la porta, la cache no — resta null e il client
      // non disegna la barra invece di disegnarla a zero.
      null, null,
      null,                                   // colpi: idem
      null,                                   // bilancio: idem
      b.attacker?.damages ?? null,            // danno: ce l'hanno solo gli scatti nostri
      b.defender?.damages ?? null,
    ];
  });

  _scrivi(FILE_BATT, oggi, righeBatt);

  console.log(`[day-history] scatto ${oggi}: ${righeDipl.length} nazioni, ${righeBatt.length} battaglie aperte`);
}

/** Il giorno più vecchio presente, o null. */
function _primoGiorno(nome) {
  return q('SELECT MIN(day) AS d FROM day_history WHERE kind = ?').get(nome).d ?? null;
}

/* WarEra+ (2026-10-11) — la REGIONE di ogni battaglia, per le frecce
   "dall'attaccante alla regione" della time machine. Le righe non la
   portano (vedi in testa: l'import non l'aveva, gli scatti nostri non la
   scrivevano), ma il server la sa per id: l'archivio battaglie concluse
   (battleArchive.js, campo `r`, 90 giorni) e la cache delle battaglie in
   corso. Si aggiunge IN LETTURA come tredicesima colonna, così vale anche
   per i giorni già salvati; un id che non si trova resta null e il client
   non disegna quella freccia. Indice in memoria, ricostruito ogni 10 min. */
let _regionIdx = null;
let _regionIdxAt = 0;
function _regionOf(battleId) {
  if (!_regionIdx || Date.now() - _regionIdxAt > 10 * 60 * 1000) {
    _regionIdx = new Map();
    for (const b of deps.readCache('battle-archive', { data: [] })?.data || []) if (b?.i && b.r) _regionIdx.set(b.i, b.r);
    for (const b of deps.readCache('battles', null)?.data || []) {
      const r = b?.defender?.region || b?.attacker?.region;
      if (b?._id && r) _regionIdx.set(b._id, r);
    }
    _regionIdxAt = Date.now();
  }
  return _regionIdx.get(battleId) || null;
}

/**
 * Quello che va al browser: un giorno solo.
 *
 * Il client ne chiede uno per posizione dello slider che l'utente ferma,
 * non uno per fotogramma di playback — per questo la risposta è per giorno
 * e non un blocco unico da tre mesi.
 */
function readDay(giorno) {
  const chiesto = /^\d{4}-\d{2}-\d{2}$/.test(giorno || '') ? giorno : giornoDi();
  const battaglie = _leggi(FILE_BATT, chiesto);
  return {
    day: chiesto,
    diplomacy: _riparaPatti(_leggi(FILE_DIPL, chiesto)),
    battles: battaglie ? battaglie.map(r => [...r.slice(0, 12), _regionOf(r[0])]) : null,
    // Da quando in qua c'è qualcosa: prima di questo giorno una risposta
    // vuota significa "non stavo guardando", e il client lo dice invece di
    // mostrare una nazione senza né guerre né patti.
    coverageFrom: { diplomacy: _primoGiorno(FILE_DIPL), battles: _primoGiorno(FILE_BATT) },
  };
}

/**
 * La somma dei tesori giorno per giorno, per la scheda Soldi di Economia
 * (server/orderMoney.js): `[[giorno, somma, nazioni]]` dal più vecchio.
 * Una riga senza tesoro (`null`, i giorni importati ne hanno qualcuna) non
 * entra nella somma ma si vede da `nazioni`: la vista scarta i giorni in cui
 * le nazioni contate sono molte meno del solito, invece di disegnarli come
 * un crollo.
 */
function treasuryByDay(giorni = 90) {
  const da = giornoMeno(giornoDi(), Math.max(1, giorni));
  return q('SELECT day, SUM(v) AS s, COUNT(v) AS n FROM day_treasury WHERE day >= ? GROUP BY day HAVING n > 0 ORDER BY day').all(da)
    .map((r) => [r.day, Math.round(r.s), r.n]);
}

/**
 * Il tesoro di UNA nazione giorno per giorno: `[[giorno, valore]]` dal più
 * vecchio. Serve alla scheda Economia di Statistiche nazioni. Stesso dato di
 * treasuryByDay (countryWealth, mai `money`), ma una nazione sola: un giorno
 * in cui la nazione non c'è o non ha il valore semplicemente non compare.
 */
function treasuryOfCountry(countryId, giorni = 90) {
  const da = giornoMeno(giornoDi(), Math.max(1, giorni));
  return q('SELECT day, v FROM day_treasury WHERE cid = ? AND day >= ? AND v IS NOT NULL ORDER BY day').all(countryId || '', da)
    .map((r) => [r.day, Math.round(r.v)]);
}

/* WarEra+ (2026-11-22) — il tesoro giorno per giorno di un GRUPPO di
   nazioni, per lo storico della ricchezza in Statistiche alleanze (pagina
   di un'alleanza e Fazione 1 vs 2, src/diplomacy/blocWealthHistory.js).
   Stessa colonna di treasuryByDay (la 4: countryWealth allo scatto delle
   02:05), ma per nazione invece che sommata sul mondo: la somma la fa il
   client, che sa quali nazioni stanno in quale lato.

   ⚠️ I giorni IMPORTATI (13 apr → 17 set 2026) hanno il tesoro a null su
   tutte le righe: l'altro tool salvava `money`, non countryWealth (vedi
   import/diplomazia.js). Quindi la serie parte dal primo giorno che ha
   almeno un tesoro (`coverageFrom`, oggi il 19 settembre), non dal 13
   aprile: prima non c'è un numero da mostrare, e la vista lo dichiara.

   Una nazione ASSENTE dalle righe di un giorno vale 0 (non esisteva: lo
   scatto copre tutte le nazioni di getAllCountries); una presente col
   tesoro a null vale null, e il client la tratta come un buco.

   Risposta: { countryIds, days: ['YYYY-MM-DD'…], series: { id: [v|null…] },
   coverageFrom }. `countryIds` ripetuto, come /damage-timeline: è come il
   client riconosce una risposta vera. */
function treasuryHistory(ids, giorni = FINESTRA_GIORNI) {
  const voluti = [...new Set((ids || []).filter(Boolean))];
  const da = giornoMeno(giornoDi(), Math.max(1, giorni));
  const coverageFrom = q('SELECT MIN(day) AS d FROM day_treasury WHERE v IS NOT NULL').get().d ?? null;

  // I giorni con almeno una nazione, dal primo che ha un tesoro in poi.
  const days = coverageFrom
    ? q('SELECT DISTINCT day FROM day_treasury WHERE day >= ? ORDER BY day').all(da > coverageFrom ? da : coverageFrom).map((r) => r.day)
    : [];
  const posto = new Map(days.map((g, i) => [g, i]));
  const series = {};
  for (const id of voluti) {
    const s = series[id] = new Array(days.length).fill(0);   // assente quel giorno = 0, vedi sopra
    if (!days.length) continue;
    for (const r of q('SELECT day, v FROM day_treasury WHERE cid = ? AND day >= ?').all(id, days[0])) {
      s[posto.get(r.day)] = r.v == null ? null : Math.round(r.v);
    }
  }
  return { countryIds: voluti, days, series, coverageFrom };
}

/** Per /health. */
function statoDayHistory() {
  const di = (nome) => q('SELECT COUNT(*) AS giorni, MIN(day) AS primo, MAX(day) AS ultimo FROM day_history WHERE kind = ?').get(nome);
  const scatto = getMeta(`${FILE_DIPL}:fetchedAt`);
  return {
    diplomazia: { ...di(FILE_DIPL) },
    battaglie: { ...di(FILE_BATT) },
    ultimoScatto: scatto ? new Date(scatto).toISOString() : null,
    retentionDays: null,   // non si pota
  };
}

module.exports = {
  initDayHistory,
  snapshotDay,
  readDay,
  statoDayHistory,
  treasuryByDay,
  treasuryOfCountry,
  treasuryHistory,
};
