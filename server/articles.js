/* ═══════════════════════════════════════════════════════════════════════
   GLI ARTICOLI DEL GIOCO (/articles, /articles/facets)
   -----------------------------------------------------------------------
   Alimenta le schede «Articoli» e «Giornale» di News (src/news/).

   Il gioco pubblica gli articoli (`article.getArticlesPaginated`, pubblica,
   100 a pagina, col testo intero dentro) ma sa filtrarli solo per lingua e
   categoria. Nazionalità dell'autore, ricerca nel testo, «i più letti del
   mese» non esistono: per averli serve un indice, ed è questo.

   ── COSA SI TIENE ──────────────────────────────────────────────────────
   Titolo, categoria, lingua, autore, numeri, la prima immagine e i primi
   TESTO_MAX caratteri di testo SENZA tag. Mai l'HTML: l'articolo intero lo
   legge il browser dal gioco quando qualcuno lo apre, così la lettura conta
   per l'autore e qui non si duplica 1 MB al giorno.

   ── LA NAZIONALITÀ ─────────────────────────────────────────────────────
   È quella dell'autore quando l'articolo entra in archivio, e poi non si
   tocca più: chi cambia nazione non si porta dietro gli articoli vecchi.
   ⚠️ Per gli articoli recuperati a ritroso è quella del giorno del recupero
   (il gioco non dice dov'era un giocatore un anno fa).

   ── I GIRI ─────────────────────────────────────────────────────────────
     · pollArticles   ogni 5 minuti: gli ultimi 30;
     · refreshStats   ogni 30 minuti: le ultime 48 ore, per i numeri che
                      crescono e per togliere gli articoli cancellati;
     · backfill       una pagina ogni 4 secondi, dal più recente all'inizio
                      del gioco, riprendendo dal cursore salvato.

   Il file è `cache/articles.sqlite`, fuori dal backup: il gioco lo rifà.
   Le EDIZIONI del giornale invece non si rifanno (vedi digest.js) e stanno
   in archivio.sqlite.
   ═══════════════════════════════════════════════════════════════════════ */

const path = require('path');

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (_) { /* senza sqlite la rotta risponde 404 */ }

const API = 'https://api6.warera.io';
const TESTO_MAX = 1500;
const ESTRATTO_MAX = 260;
const ORA = 3600_000;
const GIORNO = 24 * ORA;
const AUTORE_TTL = 7 * GIORNO;

const LINGUA_RE = /^[a-z]{2}(-[A-Za-z]{2,8}){0,2}$|^meow$/;
const CAT_RE = /^[a-zA-Z]{2,24}$/;
const ID_RE = /^[0-9a-f]{24}$/i;

let db = null;
let ctx = null;
const _stato = { ultimoGiro: null, errore: null, backfill: 'fermo' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function initArticles(c) {
  ctx = c;
  if (!DatabaseSync) return;
  db = new DatabaseSync(c.file || path.join(c.cacheDir, 'articles.sqlite'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS art (
      n INTEGER PRIMARY KEY,
      id TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL, lang TEXT, cat TEXT, author TEXT, country TEXT,
      pub INTEGER NOT NULL, upd INTEGER,
      likes INTEGER, dislikes INTEGER, views INTEGER, comments INTEGER, tips REAL,
      img TEXT, testo TEXT, len INTEGER, gone INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS art_pub ON art (pub);
    CREATE INDEX IF NOT EXISTS art_lang ON art (lang, pub);
    CREATE INDEX IF NOT EXISTS art_cat ON art (cat, pub);
    CREATE INDEX IF NOT EXISTS art_country ON art (country, pub);
    CREATE INDEX IF NOT EXISTS art_author ON art (author, pub);
    CREATE INDEX IF NOT EXISTS art_likes ON art (likes);
    CREATE INDEX IF NOT EXISTS art_views ON art (views);
    CREATE INDEX IF NOT EXISTS art_comments ON art (comments);
    CREATE VIRTUAL TABLE IF NOT EXISTS art_fts USING fts5(title, testo, content = '', contentless_delete = 1, tokenize = "unicode61 remove_diacritics 2");
    CREATE TABLE IF NOT EXISTS autore (id TEXT PRIMARY KEY, name TEXT, avatar TEXT, country TEXT, at INTEGER) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT) WITHOUT ROWID;`);
}

const getMeta = (k) => { const r = db.prepare('SELECT v FROM meta WHERE k = ?').get(k); return r ? JSON.parse(r.v) : null; };
const setMeta = (k, v) => db.prepare('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)').run(k, JSON.stringify(v));

// ---------------------------------------------------------------------------
// Dal documento all'indice
// ---------------------------------------------------------------------------
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ', apos: "'" };
function testoPiano(html) {
  return String(html || '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    // Un accento non deve spezzare la parola: i tag in linea spariscono, quelli di blocco diventano uno spazio.
    .replace(/<\/?(strong|em|u|s|span|mark|a|code)\b[^>]*>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => { try { return String.fromCodePoint(Number(n)); } catch { return ' '; } })
    .replace(/&([a-z]+);/gi, (m, n) => ENT[n.toLowerCase()] ?? ' ')
    .replace(/\s+/g, ' ').trim();
}

function primaImmagine(html) {
  const m = /<img\b[^>]*?\ssrc="(https:\/\/[^"]+)"/i.exec(html || '');
  return m && m[1].length < 600 ? m[1].replace(/&amp;/g, '&') : null;
}

const intero = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);

function salva(articoli) {
  let nuovi = 0;
  const c = db.prepare('SELECT n, upd FROM art WHERE id = ?');
  const ins = db.prepare(`INSERT INTO art (id, title, lang, cat, author, country, pub, upd, likes, dislikes, views, comments, tips, img, testo, len)
    VALUES (?, ?, ?, ?, ?, (SELECT country FROM autore WHERE id = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const insF = db.prepare('INSERT INTO art_fts (rowid, title, testo) VALUES (?, ?, ?)');
  const delF = db.prepare('DELETE FROM art_fts WHERE rowid = ?');
  const num = db.prepare('UPDATE art SET likes = ?, dislikes = ?, views = ?, comments = ?, tips = ?, gone = 0 WHERE n = ?');
  const testoUp = db.prepare('UPDATE art SET title = ?, lang = ?, cat = ?, upd = ?, img = ?, testo = ?, len = ? WHERE n = ?');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const a of articoli) {
      const pub = Date.parse(a.publishedAt || a.createdAt || '');
      if (!ID_RE.test(a._id || '') || !Number.isFinite(pub) || a.isDeleted || a.isPublished === false) continue;
      const s = a.stats || {};
      const numeri = [intero(s.likes), intero(s.dislikes), intero(s.views), intero(s.comments), Number(s.tips) || 0];
      const upd = Date.parse(a.updatedAt || '') || pub;
      const riga = c.get(a._id);
      if (riga && riga.upd === upd) { num.run(...numeri, riga.n); continue; }
      const piano = testoPiano(a.content);
      const testo = piano.slice(0, TESTO_MAX);
      const titolo = String(a.title || '').slice(0, 300);
      if (riga) {
        // `updatedAt` cambia anche solo per un like: il testo si riscrive comunque, costa poco.
        num.run(...numeri, riga.n);
        testoUp.run(titolo, a.language || null, a.category || null, upd, primaImmagine(a.content), testo, piano.length, riga.n);
        delF.run(riga.n);
        insF.run(riga.n, titolo, testo);
      } else {
        const r = ins.run(a._id, titolo, a.language || null, a.category || null, a.author || null, a.author || null, pub, upd,
          ...numeri, primaImmagine(a.content), testo, piano.length);
        insF.run(r.lastInsertRowid, titolo, testo);
        nuovi++;
      }
    }
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return nuovi;
}

async function pagina(limit, cursor) {
  const input = { type: 'last', limit, ...(cursor ? { cursor } : {}) };
  const res = await fetch(`${API}/trpc/article.getArticlesPaginated?input=${encodeURIComponent(JSON.stringify(input))}`,
    { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const d = (await res.json())?.result?.data;
  if (!Array.isArray(d?.items)) throw new Error('risposta senza items');
  return d;
}

/** Nome, avatar e nazione di chi manca (o è vecchio di una settimana). */
async function risolviAutori(max = 300) {
  const chi = db.prepare(`SELECT DISTINCT a.author AS id FROM (SELECT author FROM art WHERE author IS NOT NULL ORDER BY pub DESC LIMIT 4000) a
    LEFT JOIN autore u ON u.id = a.author WHERE u.id IS NULL OR u.at < ? LIMIT ?`).all(Date.now() - AUTORE_TTL, max).map((r) => r.id);
  const mancanti = chi.length < max
    ? db.prepare('SELECT DISTINCT author AS id FROM art WHERE author IS NOT NULL AND author NOT IN (SELECT id FROM autore) LIMIT ?').all(max - chi.length).map((r) => r.id)
    : [];
  const ids = [...new Set([...chi, ...mancanti])];
  if (!ids.length) return 0;
  const righe = await ctx.trpcBatch(ids.map((id) => ['user.getUserLite', { userId: id }]), { useWorker: true, maxBatch: 50 });
  const metti = db.prepare('INSERT OR REPLACE INTO autore (id, name, avatar, country, at) VALUES (?, ?, ?, ?, ?)');
  const naz = db.prepare('UPDATE art SET country = ? WHERE author = ? AND country IS NULL');
  let ok = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    ids.forEach((id, i) => {
      const u = righe[i];
      if (!u?.username) return;     // si riprova al giro dopo
      metti.run(id, u.username, u.avatarUrl || null, u.country || null, Date.now());
      if (u.country) naz.run(u.country, id);
      ok++;
    });
    db.exec('COMMIT');
  } catch (err) { db.exec('ROLLBACK'); throw err; }
  return ok;
}

let _inCorso = false;
async function conBlocco(fn) {
  if (!db || _inCorso) return;
  _inCorso = true;
  try { await fn(); _stato.ultimoGiro = Date.now(); _stato.errore = null; }
  catch (err) { _stato.errore = err.message; console.error('[articles]', err.message); }
  finally { _inCorso = false; }
}

const pollArticles = () => conBlocco(async () => {
  const nuovi = salva((await pagina(30)).items);
  if (nuovi) { await risolviAutori(); _cache.clear(); }
});

/** I numeri delle ultime 48 ore, e gli articoli spariti dall'elenco. */
const refreshStats = () => conBlocco(async () => {
  const limite = Date.now() - 48 * ORA;
  const visti = new Set();
  let cursor; let piuVecchio = Date.now(); let finito = false;
  for (let i = 0; i < 12; i++) {
    const d = await pagina(100, cursor);
    salva(d.items);
    for (const a of d.items) { visti.add(a._id); piuVecchio = Math.min(piuVecchio, Date.parse(a.publishedAt) || piuVecchio); }
    cursor = d.nextCursor;
    if (!cursor || piuVecchio < limite) { finito = true; break; }
    await sleep(1500);
  }
  // Solo dentro la finestra letta per intero: fuori, «non l'ho visto» non vuol dire «cancellato».
  if (finito) {
    const via = db.prepare('UPDATE art SET gone = 1 WHERE id = ?');
    for (const r of db.prepare('SELECT id FROM art WHERE pub > ? AND pub < ? AND gone = 0').all(piuVecchio, Date.now() - 10 * 60_000)) {
      if (!visti.has(r.id)) via.run(r.id);
    }
  }
  await risolviAutori();
  _cache.clear();
});

/** Tutto l'archivio del gioco, all'indietro. Riprende da dove era. */
async function backfillArticles() {
  if (!db || _stato.backfill === 'in corso' || getMeta('backfillFatto')) { if (db && getMeta('backfillFatto')) _stato.backfill = 'finito'; return; }
  _stato.backfill = 'in corso';
  let errori = 0;
  let cursor = getMeta('backfillCursor');
  for (;;) {
    try {
      const d = await pagina(100, cursor);
      salva(d.items);
      cursor = d.nextCursor;
      if (!cursor || !d.items.length) { setMeta('backfillFatto', Date.now()); break; }
      setMeta('backfillCursor', cursor);
      errori = 0;
      await risolviAutori(100);
      await sleep(4000);
    } catch (err) {
      if (++errori > 8) { _stato.backfill = `interrotto: ${err.message}`; return; }   // riparte al prossimo avvio
      await sleep(15_000 * errori);
    }
  }
  _stato.backfill = 'finito';
  _cache.clear();
}

// ---------------------------------------------------------------------------
// Letture
// ---------------------------------------------------------------------------
const _cache = new Map();
function memo(chiave, ms, fn) {
  const hit = _cache.get(chiave);
  if (hit && Date.now() - hit.at < ms) return hit.v;
  const v = fn();
  if (_cache.size > 300) _cache.clear();
  _cache.set(chiave, { at: Date.now(), v });
  return v;
}

const lista = (v, re, max = 30) => String(v || '').split(',').map((s) => s.trim()).filter((s) => re.test(s)).slice(0, max);
const ORDINI = { last: 'a.pub DESC', likes: 'a.likes DESC, a.pub DESC', views: 'a.views DESC, a.pub DESC', comments: 'a.comments DESC, a.pub DESC' };

/** La ricerca di un utente come espressione FTS: ogni parola fra virgolette, l'ultima come prefisso. */
function espressione(testo) {
  const parole = String(testo || '').normalize('NFC').split(/[^\p{L}\p{N}\p{M}]+/u).filter(Boolean).slice(0, 8);
  if (!parole.length) return null;
  return parole.map((p, i) => `"${p}"${i === parole.length - 1 ? '*' : ''}`).join(' ');
}

const COLONNE = `a.id, a.title, a.lang, a.cat, a.author, a.country, a.pub, a.likes, a.dislikes, a.views, a.comments, a.tips, a.img,
  substr(a.testo, 1, ${ESTRATTO_MAX}) AS excerpt, a.len`;

function conAutori(righe) {
  const users = {};
  const u = db.prepare('SELECT name, avatar FROM autore WHERE id = ?');
  for (const r of righe) if (r.author && !users[r.author]) { const x = u.get(r.author); if (x) users[r.author] = [x.name, x.avatar]; }
  return users;
}

function readArticles(query = {}) {
  if (!db) return null;
  const dove = ['a.gone = 0'];
  const arg = [];
  const fra = (col, valori) => { if (valori.length) { dove.push(`${col} IN (${valori.map(() => '?').join(',')})`); arg.push(...valori); } };
  fra('a.lang', lista(query.lang, LINGUA_RE));
  fra('a.cat', lista(query.cat, CAT_RE));
  fra('a.country', lista(query.country, ID_RE, 200));
  fra('a.author', lista(query.author, ID_RE));
  fra('a.id', lista(query.ids, ID_RE, 100));
  const giorni = Math.min(4000, Math.max(0, Number(query.days) || 0));
  if (giorni) { dove.push('a.pub >= ?'); arg.push(Date.now() - giorni * GIORNO); }
  let da = 'art a';
  const testo = String(query.q || '').slice(0, 120).trim();
  const expr = espressione(testo);
  if (testo && !expr) return { items: [], users: {}, total: 0, offset: 0 };
  if (expr) {
    // Anche il nome dell'autore: chi scrive «frappa10» cerca i suoi articoli.
    da = 'art a';
    dove.push(`(a.n IN (SELECT rowid FROM art_fts WHERE art_fts MATCH ?) OR a.author IN (SELECT id FROM autore WHERE name LIKE ? ESCAPE '\\'))`);
    arg.push(expr, `${testo.replace(/[\\%_]/g, '\\$&')}%`);
  }
  const limit = Math.min(60, Math.max(1, Number(query.limit) || 24));
  const offset = Math.min(20_000, Math.max(0, Number(query.offset) || 0));
  const ordine = ORDINI[query.sort] || ORDINI.last;
  const w = dove.join(' AND ');
  return memo(`l|${w}|${arg.map((x) => (typeof x === 'number' ? Math.floor(x / 60_000) : x)).join('|')}|${ordine}|${limit}|${offset}`, 60_000, () => {
    const items = db.prepare(`SELECT ${COLONNE} FROM ${da} WHERE ${w} ORDER BY ${ordine} LIMIT ? OFFSET ?`).all(...arg, limit, offset);
    const total = db.prepare(`SELECT count(*) AS n FROM ${da} WHERE ${w}`).get(...arg).n;
    return { items, users: conAutori(items), total, offset };
  });
}

/** Quanti articoli per lingua, categoria e nazione: le etichette dei filtri. */
function readFacets(days) {
  if (!db) return null;
  const giorni = Math.min(4000, Math.max(0, Number(days) || 0));
  return memo(`f|${giorni}`, 10 * 60_000, () => {
    const da = giorni ? Date.now() - giorni * GIORNO : 0;
    const conta = (col) => Object.fromEntries(db.prepare(`SELECT ${col} AS k, count(*) AS n FROM art WHERE gone = 0 AND pub >= ? AND ${col} IS NOT NULL GROUP BY ${col} ORDER BY n DESC`).all(da).map((r) => [r.k, r.n]));
    return { days: giorni, lang: conta('lang'), cat: conta('cat'), country: conta('country'), ...copertura() };
  });
}

const copertura = () => {
  const r = db.prepare('SELECT count(*) AS n, min(pub) AS da FROM art WHERE gone = 0').get();
  return { total: r.n, coverageFrom: r.da, complete: Boolean(getMeta('backfillFatto')) };
};

/** Gli articoli di una finestra, per il giornale (digest.js). */
function articoliFra(da, a, n = 60) {
  if (!db) return null;
  const righe = db.prepare(`SELECT ${COLONNE} FROM art a WHERE a.gone = 0 AND a.pub >= ? AND a.pub < ?
    ORDER BY (a.likes * 6 + a.comments * 4 + a.views * 0.15 + a.tips * 0.5 - a.dislikes * 4) DESC LIMIT ?`).all(da, a, n);
  const tot = db.prepare('SELECT count(*) AS n, count(DISTINCT author) AS au FROM art WHERE gone = 0 AND pub >= ? AND pub < ?').get(da, a);
  const perLingua = Object.fromEntries(db.prepare('SELECT lang AS k, count(*) AS n FROM art WHERE gone = 0 AND pub >= ? AND pub < ? GROUP BY lang ORDER BY n DESC').all(da, a).map((r) => [r.k, r.n]));
  const ufficiali = db.prepare(`SELECT ${COLONNE} FROM art a WHERE a.gone = 0 AND a.cat = 'official' AND a.pub >= ? AND a.pub < ? ORDER BY a.pub DESC LIMIT 3`).all(a - 7 * GIORNO, a);
  return { items: righe, users: conAutori([...righe, ...ufficiali]), total: tot.n, authors: tot.au, langs: perLingua, official: ufficiali };
}

const statoArticles = () => (db ? { ...copertura(), ..._stato } : { errore: 'sqlite non disponibile' });

module.exports = { initArticles, pollArticles, refreshStats, backfillArticles, readArticles, readFacets, articoliFra, statoArticles, testoPiano, _salva: salva };
