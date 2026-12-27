/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — Archivio delle donazioni (transactionType: 'donation')
   -----------------------------------------------------------------------
   Alimenta la scheda «Economia» di Statistiche nazioni. Rotta:
   /donations?country=ID&days=N.

   ── LA FORMA DELLA RIGA E IL SUO VERSO ──────────────────────────────────
   Una riga `donation` ha sempre la stessa forma (verificato sul vivo,
   2026-11-13, su 22.800 righe):
       { money, buyerId, sellerCountryId | sellerMuId | sellerPartyId }
   ⚠️ Il verso è quello del GIOCO, non quello che i nomi farebbero pensare
   per analogia coi bonifici fra tesori: i giocatori donano a nazioni, unità
   e partiti, e le nazioni non pagano i giocatori (lo fanno solo comprando
   sul mercato o coi contratti). Quindi `buyerId` è il DONATORE (un
   giocatore) e `seller*Id` è CHI RICEVE: nome «venditore» perché è il lato
   che incassa, come in ogni altra transazione di soldi.
   (Per un po' questo modulo ha letto il verso al contrario, dedotto per
   analogia con `countryMoneyTransfer` invece che dal gioco: non rifarlo.)
   Su 6.000 righe: 59% a una nazione, 40% a un'unità, 1% a un partito.

   Per una nazione X si leggono due cose:
     · quanto ha ricevuto il tesoro di X (sellerCountryId = X);
     · quanto hanno ricevuto le unità REGISTRATE in X (sellerMuId nella
       directory con `country` = X), unità per unità.
   I donatori sono contati qualunque sia la loro nazione: la riga non la
   porta, e la mappa utente → nazione copre solo chi sta in un'unità.
   Il partito resta in archivio (`sellerPartyId`) ma non si espone: i
   partiti non hanno la nazione nella riga.

   ── ARCHIVIO ────────────────────────────────────────────────────────────
   Si salvano i campi-id grezzi con il loro nome (`ids`), non una
   classificazione: se il gioco aggiunge una forma nuova non si perde niente
   e si corregge solo la lettura. ~8.000 righe al giorno in tutto il mondo.
   L'API ne ricorda una finestra limitata e non uno storico: l'archivio si
   accumula dal primo avvio (il primo giro scende fin dove arriva il
   cursore), `coverageFrom` dice da quando è affidabile. sqlite su disco
   (cache/donations.sqlite): il VPS ha 954 MB di RAM in tutto. NON si pota.
   ═══════════════════════════════════════════════════════════════════════ */

const path = require('path');

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) { /* il modulo si spegne, il server no */ }

let deps = null;
let db = null;

const PAGE = 100;
// Primo giro (archivio vuoto): si sfoglia fin dove l'API arriva. Dopo, un
// giro si ferma alla prima pagina interamente già vista.
const MAX_PAGES_FIRST = 400;   // ~40.000 righe: fin dove l'API arriva
const MAX_PAGES = 25;
const SAMPLE_MAX = 5;
// Chi riceve: la nazione, altrimenti l'unità. Nell'indice e nelle ricerche deve
// essere scritta identica, o SQLite rilegge tutto.
const DEST = "COALESCE(json_extract(ids, '$.sellerCountryId'), json_extract(ids, '$.sellerMuId'))";
// Le donazioni a un destinatario. ⚠️ Senza GROUP BY né altre colonne: così SQLite
// legge solo l'indice `don_verso`; con un raggruppamento torna alle righe intere.
const VERSO = `SELECT ts, money, json_extract(ids, '$.buyerId') AS da, json_extract(ids, '$.sellerCountryId') AS paese
  FROM don WHERE ${DEST} = ? AND ts >= ? AND money > 0`;
const ID_RE = /^[0-9a-f]{24}$/i;
const CACHE_TTL_MS = 5 * 60 * 1000;

function initDonations(tools) {
  deps = tools;
  if (!DatabaseSync) { console.warn('[donations] node:sqlite non disponibile: modulo spento'); return; }
  try {
    db = new DatabaseSync(path.join(tools.cacheDir, 'donations.sqlite'));
    db.exec('PRAGMA journal_mode = WAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS don (
        id TEXT PRIMARY KEY, ts INTEGER NOT NULL, money REAL NOT NULL,
        item TEXT, qty REAL, ids TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS don_ts ON don (ts);
      DROP INDEX IF EXISTS don_dest;
      CREATE INDEX IF NOT EXISTS don_verso ON don (${DEST}, ts, money, json_extract(ids, '$.buyerId'), json_extract(ids, '$.sellerCountryId'));
      CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);
    `);
  } catch (err) {
    console.error('[donations] apertura archivio fallita:', err.message);
    db = null;
  }
}

function _meta(k) {
  const r = db.prepare('SELECT v FROM meta WHERE k = ?').get(k);
  return r ? r.v : null;
}
function _setMeta(k, v) {
  db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').run(k, String(v));
}

/** ⚠️ L'input va NUDO (vedi moneyTransfers.js). */
async function _fetchPage(cursor) {
  const input = { transactionType: 'donation', limit: PAGE };
  if (cursor) input.cursor = cursor;
  const url = `${deps.trpcUpstream}/transaction.getPaginatedTransactions`
    + `?input=${encodeURIComponent(JSON.stringify(input))}`;
  for (let tentativo = 0; tentativo < 4; tentativo++) {
    const res = await fetch(url, { headers: deps.apiToken ? { 'X-API-Key': deps.apiToken } : {} });
    if (res.status === 429) { await new Promise(r => setTimeout(r, 4000 * (tentativo + 1))); continue; }
    if (!res.ok) throw new Error(`getPaginatedTransactions(donation): HTTP ${res.status}`);
    const data = (await res.json())?.result?.data;
    if (!data || !Array.isArray(data.items)) throw new Error('getPaginatedTransactions(donation): risposta inattesa');
    return { items: data.items, nextCursor: data.nextCursor || null };
  }
  throw new Error('getPaginatedTransactions(donation): 429 persistente');
}

/** Tutti i campi che sembrano un id, col loro nome (`_id` escluso). */
function _idFields(t) {
  const out = {};
  for (const [k, v] of Object.entries(t || {})) {
    if (k === '_id') continue;
    if (typeof v === 'string' && ID_RE.test(v)) out[k] = v;
  }
  return out;
}

/** Giro incrementale: dal più recente all'indietro, fino a una pagina tutta
 *  già vista. Un giro fallito riparte dagli stessi id: nessun cursore salvato. */
let _inCorso = false;
async function pollDonations() {
  if (!deps || !db || _inCorso) return;
  _inCorso = true;
  try { await _pollDonations(); } finally { _inCorso = false; }
}

async function _pollDonations() {
  if (!deps.apiToken) {
    console.warn('[donations] WARERA_API_TOKEN assente: archivio fermo (401 sulle transazioni)');
    return;
  }
  // Il primo giro non si ferma alla prima pagina già vista: scende finché il
  // cursore finisce (o al tetto), e solo allora segna `bootstrap`. Le righe
  // già in archivio si saltano con INSERT OR IGNORE.
  const primo = !_meta('bootstrap');
  const maxPages = primo ? MAX_PAGES_FIRST : MAX_PAGES;
  const ins = db.prepare('INSERT OR IGNORE INTO don (id, ts, money, item, qty, ids) VALUES (?, ?, ?, ?, ?, ?)');
  let cursor = null;
  let nuove = 0;

  try {
    for (let pagina = 0; pagina < maxPages; pagina++) {
      const { items, nextCursor } = await _fetchPage(cursor);
      let nuovePagina = 0;
      db.exec('BEGIN');
      try {
        for (const t of items) {
          const ts = Date.parse(t.createdAt);
          if (!t?._id || !Number.isFinite(ts)) continue;
          const money = Number(t.money);
          const item = t.item?.code || (typeof t.item === 'string' ? t.item : null) || t.itemCode || null;
          const qty = Number(t.quantity);
          const r = ins.run(
            t._id, ts, Number.isFinite(money) ? money : 0,
            item, Number.isFinite(qty) ? qty : null,
            JSON.stringify(_idFields(t)),
          );
          if (r.changes) { nuovePagina++; nuove++; }
        }
        db.exec('COMMIT');
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }

      // Qualche riga grezza, per vedere la forma vera dopo il primo giro.
      if (items.length && !_meta('samples')) {
        _setMeta('samples', JSON.stringify(items.slice(0, SAMPLE_MAX)));
      }
      if (!items.length || !nextCursor) break;
      if (!primo && !nuovePagina) break;
      cursor = nextCursor;
    }
    // Arrivati in fondo al cursore o al tetto senza errori: il recupero è
    // fatto. Un errore lascia il flag spento e il giro dopo riprova.
    if (primo) _setMeta('bootstrap', Date.now());
  } catch (err) {
    console.error('[donations] giro fallito:', err.message);
  }

  // Durante il primo giro l'inizio si riabbassa a ogni passata: è la riga più
  // vecchia che siamo riusciti a leggere, e il bootstrap può ripartire.
  if (!_meta('startedAt') || primo) {
    const min = db.prepare('SELECT MIN(ts) AS m FROM don').get().m;
    _setMeta('startedAt', min || Date.now());
  }
  _setMeta('lastPoll', Date.now());
  _cache.clear();
  if (nuove) console.log(`[donations] +${nuove}`);
}

// ── Lettura ─────────────────────────────────────────────────────────────

const _cache = new Map();   // "country|days" → { at, json }

function _contesto() {
  const dir = deps.readCache('mu-directory', { data: [] }).data || [];
  const muCountry = new Map();   // muId → countryId
  const muName = new Map();
  for (const m of dir) { muCountry.set(m._id, m.country); muName.set(m._id, m.name); }
  return { muCountry, muName };
}

/** Quante righe del periodo si capiscono: giver = con un donatore (buyerId),
 *  receiver = con un destinatario (nazione, unità o partito). Se uno dei due è
 *  0 la forma del dato è cambiata. È una spia, uguale per ogni nazione, e va
 *  letto tutto il periodo: si rifà una volta l'ora. */
const _spie = new Map();   // days → { at, conti }
function _conti(days, dal) {
  const hit = _spie.get(days);
  if (hit && Date.now() - hit.at < 3600_000) return hit.conti;
  const r = db.prepare(`SELECT COUNT(*) AS n, SUM(instr(ids, '"buyerId"') > 0) AS da,
    SUM(instr(ids, '"sellerCountryId"') > 0 OR instr(ids, '"sellerMuId"') > 0 OR instr(ids, '"sellerPartyId"') > 0) AS a FROM don WHERE ts >= ?`).get(dal);
  const conti = { rows: r.n, giver: r.da || 0, receiver: r.a || 0 };
  _spie.set(days, { at: Date.now(), conti });
  return conti;
}

const _giorno = (ts) => new Date(ts).toISOString().slice(0, 10);

/**
 * Quanto hanno donato i giocatori al tesoro di una nazione e alle sue unità
 * militari, negli ultimi `days` giorni (UTC).
 */
function readDonations(countryId, days = 30) {
  if (!db) return null;
  days = Math.max(1, Math.min(400, Math.floor(Number(days)) || 30));
  const key = `${countryId}|${days}`;
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.json;

  const ctx = _contesto();
  const dal = Date.now() - days * 86400_000;

  const tesoro = new Map();      // giorno → { money, n }
  const donatoriTesoro = new Set();
  const perMu = new Map();       // muId → { money, n, donors:Set, daily:Map }
  // Per destinatario, con l'indice `don_verso`: vedi readTopDonors.
  const verso = db.prepare(VERSO);
  for (const r of verso.all(countryId, dal)) {
    const g = _giorno(r.ts);
    const d = tesoro.get(g) || { money: 0, n: 0 };
    d.money += r.money; d.n++;
    tesoro.set(g, d);
    if (r.da) donatoriTesoro.add(r.da);
  }
  for (const [mu, paese] of ctx.muCountry) {
    if (paese !== countryId) continue;
    const m = { money: 0, n: 0, donors: new Set(), daily: new Map() };
    for (const r of verso.all(mu, dal)) {
      const g = _giorno(r.ts);
      m.money += r.money; m.n++;
      if (r.da) m.donors.add(r.da);
      m.daily.set(g, (m.daily.get(g) || 0) + r.money);
    }
    if (m.n) perMu.set(mu, m);
  }

  const unitaPerGiorno = new Map();
  for (const m of perMu.values()) for (const [g, v] of m.daily) unitaPerGiorno.set(g, (unitaPerGiorno.get(g) || 0) + v);
  const giorni = [...new Set([...tesoro.keys(), ...unitaPerGiorno.keys()])].sort();

  const json = {
    available: true,
    days,
    coverageFrom: Number(_meta('startedAt')) || null,
    lastPoll: Number(_meta('lastPoll')) || null,
    classified: _conti(days, dal),
    // [giorno, alTesoro, alleUnita, nAlTesoro]
    daily: giorni.map(g => [g, Math.round(tesoro.get(g)?.money || 0), Math.round(unitaPerGiorno.get(g) || 0), tesoro.get(g)?.n || 0]),
    treasury: {
      money: Math.round([...tesoro.values()].reduce((a, d) => a + d.money, 0)),
      n: [...tesoro.values()].reduce((a, d) => a + d.n, 0),
      donors: donatoriTesoro.size,
    },
    byMu: [...perMu.entries()].map(([id, m]) => ({
      id, name: ctx.muName.get(id) || id,
      money: Math.round(m.money), n: m.n, donors: m.donors.size,
      daily: [...m.daily.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([g, v]) => [g, Math.round(v)]),
    })).sort((a, b) => b.money - a.money),
  };
  _cache.set(key, { at: Date.now(), json });
  return json;
}

/**
 * WarEra+ (2026-12-27) — CHI dona a una nazione: i primi `limit` giocatori per
 * soldi versati al suo tesoro e alle sue unità, per la dashboard del ministro
 * dell'economia (area riservata). [[userId, alTesoro, alleUnita, n, ultima]].
 * Stesso archivio e stesso verso di readDonations: il donatore è `buyerId`.
 * ⚠️ Per destinatario, con l'indice `don_verso` (che porta già soldi e
 * donatore: le righe non si leggono): scorrere tutte le righe del
 * periodo (~345.000) teneva fermo il server intero per 8-15 secondi.
 */
function readTopDonors(countryId, days = 30, limit = 25) {
  if (!db) return null;
  days = Math.max(1, Math.min(400, Math.floor(Number(days)) || 30));
  limit = Math.max(1, Math.min(2000, Math.floor(Number(limit)) || 25));
  const key = `top|${countryId}|${days}|${limit}`;
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.json;
  const ctx = _contesto();
  const per = new Map();
  const dal = Date.now() - days * 86400_000;
  const verso = db.prepare(VERSO);
  const aggiungi = (dest, i) => {
    for (const r of verso.all(dest, dal)) {
      if (!r.da) continue;
      const e = per.get(r.da) || [r.da, 0, 0, 0, 0];
      e[i] += r.money; e[3]++; e[4] = Math.max(e[4], r.ts);
      per.set(r.da, e);
    }
  };
  aggiungi(countryId, 1);
  for (const [mu, paese] of ctx.muCountry) if (paese === countryId) aggiungi(mu, 2);
  const json = {
    available: true, days, coverageFrom: Number(_meta('startedAt')) || null, donors: per.size,
    top: [...per.values()].sort((a, b) => (b[1] + b[2]) - (a[1] + a[2])).slice(0, limit)
      .map(([u, t, m, n, at]) => [u, Math.round(t), Math.round(m), n, at]),
  };
  _cache.set(key, { at: Date.now(), json });
  return json;
}

/**
 * Le donazioni ricevute da OGNI nazione (tesoro e unità registrate lì) negli
 * ultimi `days` giorni: serve al confronto fra nazioni (donazioni per
 * cittadino, per punto di sviluppo). Una passata sull'archivio, memoria per
 * cinque minuti. `countries`: [[countryId, alTesoro, alleUnita, nAlTesoro,
 * nAlleUnita, donatoriDistinti]] — i donatori sono contati una volta per
 * nazione anche se hanno donato sia al tesoro sia a un'unità.
 */
function readDonationsByCountry(days = 30) {
  if (!db) return null;
  days = Math.max(1, Math.min(400, Math.floor(Number(days)) || 30));
  const key = `*|${days}`;
  const hit = _cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.json;

  const ctx = _contesto();
  const dal = Date.now() - days * 86400_000;
  // Un destinatario alla volta, saltando nell'indice al successivo: una passata
  // sola sull'archivio (o un GROUP BY) teneva fermo il server 5-30 secondi.
  const prossimo = db.prepare(`SELECT ${DEST} AS d FROM don WHERE ${DEST} > ? ORDER BY ${DEST} LIMIT 1`);
  const verso = db.prepare(VERSO);
  const per = new Map();   // countryId → { tre, uni, nTre, nUni, donors:Set }
  let letti = 0;
  for (let d = prossimo.get('')?.d; d; d = prossimo.get(d)?.d) {
    for (const r of verso.all(d, dal)) {
      const cid = r.paese || ctx.muCountry.get(d);
      if (!cid) continue;
      letti++;
      const e = per.get(cid) || { tre: 0, uni: 0, nTre: 0, nUni: 0, donors: new Set() };
      if (r.paese) { e.tre += r.money; e.nTre++; } else { e.uni += r.money; e.nUni++; }
      if (r.da) e.donors.add(r.da);
      per.set(cid, e);
    }
  }
  const json = {
    available: true,
    days,
    coverageFrom: Number(_meta('startedAt')) || null,
    classified: { rows: db.prepare('SELECT COUNT(*) AS n FROM don WHERE ts >= ?').get(dal).n, read: letti },
    countries: [...per.entries()].map(([c, e]) => [c, Math.round(e.tre), Math.round(e.uni), e.nTre, e.nUni, e.donors.size]),
  };
  _cache.set(key, { at: Date.now(), json });
  return json;
}

// WarEra+ (2026-12-15): /health girava questo COUNT a ogni richiesta (~1 s) e bloccava
// l'event loop; il riepilogo si ricalcola al massimo ogni 10 minuti.
let _statusV = null, _statusAt = 0;
function readDonationsStatus() {
  if (!db) return { attivo: false };
  if (!_statusV || Date.now() - _statusAt > 10 * 60 * 1000) {
    _statusV = db.prepare('SELECT COUNT(*) AS n, MIN(ts) AS min, MAX(ts) AS max FROM don').get();
    _statusAt = Date.now();
  }
  const v = _statusV;
  let campioni = [];
  try { campioni = JSON.parse(_meta('samples') || '[]'); } catch { /* ignorato */ }
  // I NOMI dei campi, non i valori: dicono se la classificazione ha capito.
  const campi = new Set();
  for (const s of campioni) for (const k of Object.keys(s || {})) campi.add(k);
  return {
    attivo: true,
    righe: v.n,
    piuVecchia: v.min ? new Date(v.min).toISOString() : null,
    piuRecente: v.max ? new Date(v.max).toISOString() : null,
    bootstrap: !!_meta('bootstrap'),
    ultimoGiro: _meta('lastPoll') ? new Date(Number(_meta('lastPoll'))).toISOString() : null,
    fields: [...campi],
  };
}

module.exports = { initDonations, pollDonations, readDonations, readDonationsByCountry, readTopDonors, readDonationsStatus };
