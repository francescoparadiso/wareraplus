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

/** Apre il database e migra quello che manca. Un archivio che non migra non
 *  ferma gli altri né il server: resta il suo JSON e l'errore nel log. */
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
  return tutto;
}

function chiudiArchivio() { if (_db) { _stmt.clear(); _db.close(); _db = null; } }

module.exports = { apriArchivio, chiudiArchivio, q, tx, getMeta, setMeta, scriviGiorno, ARCHIVI };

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
