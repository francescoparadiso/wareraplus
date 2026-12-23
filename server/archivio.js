/* ═══════════════════════════════════════════════════════════════════════
   GLI ARCHIVI IN SQLITE (cache/archivio.sqlite)
   -----------------------------------------------------------------------
   Perché esiste (2026-12-23). Gli archivi che crescono stavano ognuno in un
   file JSON: per aggiungere una riga si rileggeva, si parsava, si
   riserializzava e si riscriveva l'INTERO file, in modo sincrono, sul
   processo unico che serve tutti. Lo storico diplomatico (17 MB) restava
   inoltre tutto in memoria: ~35 MB di heap fissi, su un VPS da 954 MB che
   passava il tempo a paginare su disco. Qui una riga nuova è una riga
   scritta, e si legge solo quello che viene chiesto.

   ⚠️ DENTRO CI SONO DATI CHE NON SI RIFANNO (diplomazia dal 13 aprile,
   danno giorno per giorno…): il file è nel backup (`salva_sqlite` in
   backup.sh) e NON va escluso. `synchronous = FULL` per lo stesso motivo:
   le scritture sono poche, una riga confermata deve restare anche se la
   macchina si spegne.

   ── LA MIGRAZIONE ────────────────────────────────────────────────────
   Ogni archivio entra una volta sola dal suo JSON: si importa dentro una
   transazione, si RIESPORTA e si confronta con l'originale (`canonico`),
   e solo se è identico si conferma. Se non torna, si annulla tutto e il
   JSON resta dov'è. Il JSON migrato non si cancella: si sposta in
   `cache-migrati/`, accanto a `cache/` (fuori, così non raddoppia il
   backup). Parte da sola all'avvio, oppure a mano a server fermo:

     node archivio.js migra   [cartella cache]
     node archivio.js esporta <destinazione> [cartella cache]

   `esporta` riscrive i JSON com'erano: è la strada per tornare al codice
   di prima senza perdere le righe scritte nel frattempo.
   ═══════════════════════════════════════════════════════════════════════ */

const path = require('path');
const fs = require('fs');
const { isDeepStrictEqual } = require('node:util');

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) { /* gli archivi si spengono, il server no */ }

const FILE_DB = 'archivio.sqlite';
let _db = null;
let _dir = null;
const _stmt = new Map();     // sql → istruzione preparata

/** Un'istruzione preparata, riusata. Lancia se l'archivio non è aperto: chi
 *  chiama è una rotta (500) o un giro col suo try/catch. */
function q(sql) {
  if (!_db) throw new Error('archivio sqlite non aperto');
  let s = _stmt.get(sql);
  if (!s) { s = _db.prepare(sql); _stmt.set(sql, s); }
  return s;
}

/** Tutto o niente. Non annidabile: le funzioni sotto non si chiamano fra loro in transazione. */
function tx(fn) {
  if (!_db) throw new Error('archivio sqlite non aperto');
  _db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); _db.exec('COMMIT'); return r; }
  catch (err) { _db.exec('ROLLBACK'); throw err; }
}

const getMeta = (k, fb = null) => { const r = q('SELECT v FROM meta WHERE k = ?').get(k); return r ? JSON.parse(r.v) : fb; };
const setMeta = (k, v) => { q('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').run(k, JSON.stringify(v ?? null)); };

/* ── Gli archivi ────────────────────────────────────────────────────────
   Per ognuno: `file` (il JSON di origine), `schema`, `importa(json)` e
   `esporta()` → lo stesso JSON. `canonico(json)`: quello che del JSON conta
   davvero, se l'originale porta cose che l'archivio non tiene. */
const ARCHIVI = [];

// ── Storico giornaliero: diplomazia e battaglie aperte (dayHistory.js) ──
for (const kind of ['day-history-diplomacy', 'day-history-battles']) {
  ARCHIVI.push({
    file: kind,
    schema: `
      CREATE TABLE IF NOT EXISTS day_history (kind TEXT NOT NULL, day TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY (kind, day));
      CREATE TABLE IF NOT EXISTS day_treasury (cid TEXT NOT NULL, day TEXT NOT NULL, v REAL, PRIMARY KEY (cid, day)) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS day_treasury_day ON day_treasury (day, cid, v);`,
    importa(j) {
      setMeta(`${kind}:fetchedAt`, j.fetchedAt ?? null);
      setMeta(`${kind}:startedAt`, j.startedAt ?? null);
      for (const [day, righe] of Object.entries(j.days || {})) scriviGiorno(kind, day, righe);
    },
    esporta() {
      const days = {};
      for (const r of q('SELECT day, json FROM day_history WHERE kind = ? ORDER BY day').all(kind)) days[r.day] = JSON.parse(r.json);
      return { fetchedAt: getMeta(`${kind}:fetchedAt`), startedAt: getMeta(`${kind}:startedAt`), days };
    },
    canonico: (j) => ({ fetchedAt: j.fetchedAt ?? null, startedAt: j.startedAt ?? null, days: j.days || {} }),
  });
}

/** Una giornata. Per la diplomazia tiene anche il tesoro (colonna 4) in una
 *  tabella sua: le serie del tesoro si leggono senza aprire i giorni. */
function scriviGiorno(kind, day, righe) {
  q('INSERT OR REPLACE INTO day_history (kind, day, json) VALUES (?, ?, ?)').run(kind, day, JSON.stringify(righe));
  if (kind !== 'day-history-diplomacy') return;
  q('DELETE FROM day_treasury WHERE day = ?').run(day);
  const ins = q('INSERT OR REPLACE INTO day_treasury (cid, day, v) VALUES (?, ?, ?)');
  for (const r of righe || []) if (r?.[0]) ins.run(r[0], day, Number.isFinite(r[4]) ? r[4] : null);
}

// ── Il ticker (14 giorni di eventi) ────────────────────────────────────
// Gli eventi di popolazione e tesoro sono il 98% delle righe e non hanno
// testo: si tengono in colonne, id compreso (`categoria-nazione-istante`), e
// si ricompongono in lettura. Gli altri tengono il loro JSON intero.
ARCHIVI.push({
  file: 'ticker-history',
  schema: `
    CREATE TABLE IF NOT EXISTS ticker (seq INTEGER PRIMARY KEY, ts INTEGER NOT NULL, cat TEXT NOT NULL, cid TEXT, d REAL, v REAL, p REAL, id TEXT, json TEXT);
    CREATE INDEX IF NOT EXISTS ticker_ts ON ticker (ts);
    CREATE INDEX IF NOT EXISTS ticker_serie ON ticker (cat, cid, ts) WHERE json IS NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS ticker_id ON ticker (id) WHERE id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS ticker_eventi ON ticker (ts) WHERE json IS NOT NULL;`,
  importa: (j) => { for (const e of j) scriviEvento(e); },
  esporta: () => leggiTicker(0),
  canonico: (j) => j,
});

const CAMPO_DELTA = { population: 'delta', wealth: 'pct' };

/** Un evento del ticker. Torna 0 se il suo id c'era gia'. */
function scriviEvento(e) {
  const campo = CAMPO_DELTA[e.category];
  if (campo && e.id === `${e.category}-${e.countryId}-${e.timestamp}` && Number.isFinite(e[campo])
    && Number.isFinite(e.value) && Number.isFinite(e.prevValue) && Object.keys(e).length === 7) {
    return q('INSERT INTO ticker (ts, cat, cid, d, v, p) VALUES (?, ?, ?, ?, ?, ?)')
      .run(e.timestamp, e.category, e.countryId, e[campo], e.value, e.prevValue).changes;
  }
  return q('INSERT OR IGNORE INTO ticker (ts, cat, cid, id, json) VALUES (?, ?, ?, ?, ?)')
    .run(e.timestamp, e.category || '', e.countryId ?? null, e.id, JSON.stringify(e)).changes;
}

function _evento(r) {
  if (r.json) return JSON.parse(r.json);
  return { id: `${r.cat}-${r.cid}-${r.ts}`, category: r.cat, timestamp: r.ts, countryId: r.cid, [CAMPO_DELTA[r.cat]]: r.d, value: r.v, prevValue: r.p };
}

/** Tutti gli eventi da `da` in poi, dal piu' vecchio. */
function leggiTicker(da = 0) {
  const out = [];
  for (const r of q('SELECT ts, cat, cid, d, v, p, json FROM ticker WHERE ts >= ? ORDER BY ts, seq').iterate(da)) out.push(_evento(r));
  return out;
}

// ── Danno di unita' e nazioni, uno scatto al giorno (/damage-history) ──
ARCHIVI.push({
  file: 'damage-history',
  schema: `
    CREATE TABLE IF NOT EXISTS danno_giorni (day TEXT PRIMARY KEY, t INTEGER, src TEXT) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS danno_mu (id TEXT NOT NULL, day TEXT NOT NULL, w REAL, tot REAL, m INTEGER, PRIMARY KEY (id, day)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS danno_naz (id TEXT NOT NULL, day TEXT NOT NULL, w REAL, tot REAL, PRIMARY KEY (id, day)) WITHOUT ROWID;`,
  importa(j) {
    setMeta('damage-history:tz', j.tz ?? null);
    for (const [day, d] of Object.entries(j.days || {})) scriviDanno(day, d);
  },
  esporta() {
    const days = {};
    for (const r of q('SELECT day, t, src FROM danno_giorni ORDER BY day').all()) days[r.day] = { t: r.t, src: r.src, country: {} };
    // I giorni ricostruiti dai backup non hanno le unita': niente `mu`, non un `mu` vuoto.
    for (const r of q('SELECT id, day, w, tot, m FROM danno_mu').iterate()) (days[r.day].mu ||= {})[r.id] = [r.w, r.tot, r.m];
    for (const r of q('SELECT id, day, w, tot FROM danno_naz').iterate()) days[r.day].country[r.id] = [r.w, r.tot];
    return { v: 1, tz: getMeta('damage-history:tz'), days };
  },
  canonico: (j) => j,
});

/** `{ t, src, mu: {id: [settimanale, totale, membri]}, country: {id: [settimanale, totale]} }` */
function scriviDanno(day, { t, src, mu, country }) {
  q('INSERT INTO danno_giorni (day, t, src) VALUES (?, ?, ?)').run(day, t ?? null, src ?? null);
  for (const [id, r] of Object.entries(mu || {})) q('INSERT INTO danno_mu (id, day, w, tot, m) VALUES (?, ?, ?, ?, ?)').run(id, day, r[0] ?? null, r[1] ?? null, r[2] ?? null);
  for (const [id, r] of Object.entries(country || {})) q('INSERT INTO danno_naz (id, day, w, tot) VALUES (?, ?, ?, ?)').run(id, day, r[0] ?? null, r[1] ?? null);
}

// ── Danno per unita' dalle battaglie (muBattleDamage.js) ───────────────
ARCHIVI.push({
  file: 'mu-battle-damage',
  schema: `
    CREATE TABLE IF NOT EXISTS mbd_danno (mu TEXT NOT NULL, day TEXT NOT NULL, v INTEGER NOT NULL, PRIMARY KEY (mu, day)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS mbd_fatte (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS mbd_coda (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, fine INTEGER NOT NULL, tentativi INTEGER);`,
  importa(j) {
    for (const [day, perMu] of Object.entries(j.days || {})) for (const [mu, v] of Object.entries(perMu)) q('INSERT INTO mbd_danno (mu, day, v) VALUES (?, ?, ?)').run(mu, day, v);
    for (const id of j.done || []) q('INSERT INTO mbd_fatte (id) VALUES (?)').run(id);
    for (const [id, e, n] of j.queue || []) q('INSERT INTO mbd_coda (id, fine, tentativi) VALUES (?, ?, ?)').run(id, e, n ?? null);
    const { days, done, queue, ...resto } = j;
    setMeta('mu-battle-damage', resto);
  },
  esporta() {
    const days = {};
    for (const r of q('SELECT mu, day, v FROM mbd_danno').iterate()) (days[r.day] ||= {})[r.mu] = r.v;
    return {
      ...getMeta('mu-battle-damage', {}), days,
      done: q('SELECT id FROM mbd_fatte ORDER BY seq').all().map((r) => r.id),
      queue: q('SELECT id, fine, tentativi FROM mbd_coda ORDER BY seq').all().map((r) => (r.tentativi == null ? [r.id, r.fine] : [r.id, r.fine, r.tentativi])),
    };
  },
  // I giorni con battaglie ma senza danno di nessuna unita' erano `{}`: non sono righe.
  canonico: (j) => ({
    ...j, done: j.done || [], queue: j.queue || [],
    days: Object.fromEntries(Object.entries(j.days || {}).filter(([, perMu]) => Object.keys(perMu).length)),
  }),
});

// ── Spostamenti di cittadini (citizenMoves.js) ─────────────────────────
// `seq` cresce col tempo: la lista "dal piu' recente" e' ORDER BY seq DESC.
ARCHIVI.push({
  file: 'citizen-moves',
  schema: `
    CREATE TABLE IF NOT EXISTS mosse (seq INTEGER PRIMARY KEY, a INTEGER NOT NULL, u TEXT NOT NULL, f TEXT, t TEXT);
    CREATE INDEX IF NOT EXISTS mosse_a ON mosse (a);
    CREATE INDEX IF NOT EXISTS mosse_f ON mosse (f, a);
    CREATE INDEX IF NOT EXISTS mosse_t ON mosse (t, a);`,
  importa(j) {
    setMeta('citizen-moves:startedAt', j.startedAt ?? null);
    setMeta('citizen-moves:fetchedAt', j.fetchedAt ?? null);
    scriviMosse(j.data || []);
  },
  esporta: () => ({
    startedAt: getMeta('citizen-moves:startedAt'), fetchedAt: getMeta('citizen-moves:fetchedAt'),
    data: q('SELECT u, f, t, a FROM mosse ORDER BY a DESC, seq DESC').all().map((r) => ({ ...r })),
  }),
  canonico: (j) => ({ startedAt: j.startedAt ?? null, fetchedAt: j.fetchedAt ?? null, data: j.data || [] }),
});

/** Righe { u, f, t, a } dalla piu' recente, come nel vecchio file. */
function scriviMosse(righe) {
  const ins = q('INSERT INTO mosse (a, u, f, t) VALUES (?, ?, ?, ?)');
  for (let i = righe.length - 1; i >= 0; i--) { const r = righe[i]; ins.run(r.a, r.u, r.f ?? null, r.t ?? null); }
}

/* ── Apertura e migrazione ──────────────────────────────────────────────*/
const cartellaMigrati = (dir) => path.join(path.dirname(path.resolve(dir)), 'cache-migrati');

function migra(a) {
  if (getMeta(`migrato:${a.file}`)) return;
  const sorgente = path.join(_dir, `${a.file}.json`);
  if (!fs.existsSync(sorgente)) { setMeta(`migrato:${a.file}`, { at: Date.now(), da: null }); return; }
  const t0 = Date.now();
  const j = JSON.parse(fs.readFileSync(sorgente, 'utf-8'));
  tx(() => {
    a.importa(j);
    if (!isDeepStrictEqual(a.canonico(a.esporta()), a.canonico(j))) throw new Error(`${a.file}: la riesportazione non coincide con l'originale`);
    setMeta(`migrato:${a.file}`, { at: Date.now(), da: `${a.file}.json`, byte: fs.statSync(sorgente).size });
  });
  const dest = cartellaMigrati(_dir);
  fs.mkdirSync(dest, { recursive: true });
  fs.renameSync(sorgente, path.join(dest, `${a.file}.json`));
  console.log(`[archivio] ${a.file}.json migrato e verificato in ${Date.now() - t0} ms (originale in ${dest})`);
}

/** Apre il database e migra quello che manca. Se una migrazione non torna il
 *  database si RICHIUDE: chi legge o scrive riceve un errore (rotte 500, giri
 *  nel log) e il JSON resta dov'è. Il resto del server va avanti. Non si parte
 *  mai con un archivio vuoto al posto di uno pieno. */
function apriArchivio(cacheDir) {
  if (_db) return true;
  if (!DatabaseSync) { console.error('[archivio] node:sqlite non disponibile'); return false; }
  _dir = cacheDir;
  try {
    _db = new DatabaseSync(path.join(cacheDir, FILE_DB));
    _db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA journal_size_limit = 4194304;');
    _db.exec('CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID');
    for (const a of ARCHIVI) _db.exec(a.schema);
  } catch (err) {
    console.error('[archivio] database non aperto:', err.message);
    _db = null;
    return false;
  }
  let tutto = true;
  for (const a of ARCHIVI) {
    try { migra(a); } catch (err) { tutto = false; console.error(`[archivio] migrazione di ${a.file} FALLITA, il JSON resta dov'è:`, err.message); }
  }
  if (!tutto) chiudiArchivio();
  return tutto;
}

function chiudiArchivio() { if (_db) { _stmt.clear(); _db.close(); _db = null; } }

module.exports = { apriArchivio, chiudiArchivio, q, tx, getMeta, setMeta, scriviGiorno, scriviEvento, leggiTicker, scriviDanno, scriviMosse, ARCHIVI };

if (require.main === module) {
  const [comando, a1, a2] = process.argv.slice(2);
  const cache = (comando === 'esporta' ? a2 : a1) || path.join(__dirname, 'cache');
  if (comando === 'migra') {
    const ok = apriArchivio(cache);
    chiudiArchivio();
    process.exit(ok ? 0 : 1);
  } else if (comando === 'esporta' && a1) {
    if (!apriArchivio(cache)) process.exit(1);
    fs.mkdirSync(a1, { recursive: true });
    for (const a of ARCHIVI) {
      fs.writeFileSync(path.join(a1, `${a.file}.json`), JSON.stringify(a.esporta()));
      console.log(`[archivio] esportato ${a.file}.json`);
    }
    chiudiArchivio();
  } else {
    console.log('uso: node archivio.js migra [cache] | esporta <destinazione> [cache]');
    process.exit(2);
  }
}
