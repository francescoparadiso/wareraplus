/* ═══════════════════════════════════════════════════════════════════════
   IL GIORNALE (/digest)
   -----------------------------------------------------------------------
   I FATTI di una giornata, tutti insieme: conquiste, guerre e paci, patti,
   alleanze, presidenti, battaglie finite, prezzi, popolazione, tesori,
   bonifici, donazioni, trasferimenti, elezioni in arrivo, e gli articoli
   più seguiti. È la pagina «Giornale» di News (src/news/digest.js).

   ── FATTI, NON FRASI ───────────────────────────────────────────────────
   Qui non si scrive un titolo: si mandano id e numeri. I titoli li compone
   il client nella lingua di chi legge. Così il giornale esiste in dieci
   lingue senza che il server ne sappia una.

   ── ZERO RICHIESTE ─────────────────────────────────────────────────────
   Tutto viene da archivi che il server riempie già per altre sezioni.

   ── OGGI E IERI ────────────────────────────────────────────────────────
   Senza `day` è l'edizione IN CORSO: le ultime 24 ore, rifatta ogni tre
   minuti. Con `day` è quella di un giorno UTC intero. Gli eventi del ticker
   durano 14 giorni, quindi ogni giorno finito si compone e si CONGELA in
   archivio.sqlite (tabella `edizione`, nel backup): dopo non si potrebbe
   più. Un giorno mai congelato si ricostruisce con quello che resta
   (articoli, conquiste, battaglie, prezzi) e porta `partial: true`.
   ═══════════════════════════════════════════════════════════════════════ */

const { q } = require('./archivio');
const { articoliFra, statoArticles } = require('./articles');

const GIORNO = 86400_000;
const RITENZIONE_TICKER = 13 * GIORNO;
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const VERSIONE = 1;

let f = null;             // le letture degli altri moduli, passate dal server
let _live = null;
const _vecchi = new Map();

function initDigest(fonti) {
  f = fonti;
  try { q('CREATE TABLE IF NOT EXISTS edizione (day TEXT PRIMARY KEY, at INTEGER, json TEXT NOT NULL) WITHOUT ROWID').run(); }
  catch (err) { console.error('[digest] archivio:', err.message); }
}

const giornoDi = (ts) => new Date(ts).toISOString().slice(0, 10);

/** Un pezzo che manca non deve far cadere il giornale: resta `null`. */
function prova(nome, fn) {
  try { return fn(); } catch (err) { console.error(`[digest] ${nome}:`, err.message); return null; }
}

const testaECoda = (righe, n, val = (r) => r[1]) => {
  const o = [...righe].sort((a, b) => val(b) - val(a));
  return { up: o.filter((r) => val(r) > 0).slice(0, n), down: o.filter((r) => val(r) < 0).slice(-n).reverse() };
};

// ── I pezzi ────────────────────────────────────────────────────────────
function eventi(da, a) {
  const out = { wars: [], sworn: [], peace: [], pacts: [], pactsBroken: [], presidents: [], revolutions: [], revolutionsEnded: [], bankruptcies: [], liberated: [] };
  const righe = q(`SELECT json FROM ticker WHERE json IS NOT NULL AND ts >= ? AND ts < ? ORDER BY ts DESC`).all(da, a);
  const visti = new Set();
  for (const r of righe) {
    const e = JSON.parse(r.json);
    const d = e.raw?.data || {};
    const c = d.countries || e.raw?.countries || [];
    const t = e.timestamp;
    // Una guerra è simmetrica e il ticker la vede da tutti e due i lati.
    const coppia = (x, y) => { const k = `${e.category}${e.eventType || ''}${[x, y].sort().join()}`; if (visti.has(k)) return false; visti.add(k); return true; };
    if (e.category === 'war') { if (coppia(e.countryId, e.enemyId)) out.wars.push([e.countryId, e.enemyId, t]); continue; }
    if (e.category === 'sworn_new') { out.sworn.push([e.countryId, e.enemyId, t]); continue; }
    switch (e.eventType) {
      case 'peaceMade': case 'peace_agreement': if (c.length > 1 && coppia(c[0], c[1])) out.peace.push([c[0], c[1], t]); break;
      case 'defensivePactFormed': if (c.length > 1 && coppia(c[0], c[1])) out.pacts.push([c[0], c[1], t]); break;
      case 'defensivePactBroken': if (c.length > 1 && coppia(c[0], c[1])) out.pactsBroken.push([c[0], c[1], t]); break;
      case 'newPresident': out.presidents.push([d.country || c[0], d.user || null, t]); break;
      case 'revolutionStarted': out.revolutions.push([d.country || c[0], t]); break;
      case 'revolutionEnded': out.revolutionsEnded.push([d.country || c[0], t]); break;
      case 'bankruptcy': out.bankruptcies.push([d.country || c[0], t]); break;
      case 'regionLiberated': out.liberated.push([d.region, d.fromCountry, d.toCountry, t]); break;
      default:
    }
  }
  return out;
}

function conquiste(da, a) {
  // Quasi nessuna riga dice da chi la regione è passata: è il padrone di prima,
  // cioè l'ultimo passaggio della stessa regione. Vanno rilette tutte, in ordine.
  // Le poche che lo dicono sono del nostro giro, che rivede mezz'ora dopo un
  // passaggio già arrivato dalla storia esterna: stesso padrone, si salta.
  const padrone = new Map();
  const righe = [];
  for (const e of f.regionEvents()) {
    if (e.ts >= a) break;
    const prima = padrone.get(e.regionId) || e.fromCountry || null;
    padrone.set(e.regionId, e.toCountry);
    if (e.ts >= da && prima !== e.toCountry) righe.push({ ...e, fromCountry: prima });
  }
  const saldo = new Map();
  for (const e of righe) {
    if (e.toCountry) saldo.set(e.toCountry, (saldo.get(e.toCountry) || 0) + 1);
    if (e.fromCountry) saldo.set(e.fromCountry, (saldo.get(e.fromCountry) || 0) - 1);
  }
  const { up, down } = testaECoda([...saldo], 6);
  return { n: righe.length, items: righe.slice(-120).reverse().map((e) => [e.regionId, e.fromCountry, e.toCountry, e.ts]), gained: up, lost: down };
}

function battaglie(da, a) {
  const righe = (f.battleArchive().data || []).filter((b) => b.e >= da && b.e < a && b.t !== 'tournament');
  const danno = (b) => (b.ad || 0) + (b.dd || 0);
  return {
    n: righe.length,
    damage: righe.reduce((s, b) => s + danno(b), 0),
    biggest: [...righe].sort((x, y) => danno(y) - danno(x)).slice(0, 6)
      .map((b) => ({ id: b.i, t: b.t, region: b.r, a: b.ac, d: b.dc, ad: b.ad, dd: b.dd, won: b.w, end: b.e })),
  };
}

function prezzi(giorno) {
  const righe = [];
  for (const [codice, serie] of Object.entries(f.prices(120).items || {})) {
    const i = serie.findIndex((r) => r[0] === giorno);
    if (i < 1) continue;
    const prima = serie[i - 1][4]; const ora = serie[i][4];
    if (prima > 0 && ora > 0) righe.push([codice, ora, Math.round((ora / prima - 1) * 10000) / 100]);
  }
  const { up, down } = testaECoda(righe.filter((r) => Math.abs(r[2]) >= 0.3), 5, (r) => r[2]);
  return righe.length ? { n: righe.length, up, down } : null;
}

/** Popolazione e tesoro: somma delle variazioni, primo e ultimo valore della finestra. */
function serie(cat, da, a, n) {
  const righe = q('SELECT cid, sum(v - p) AS d, max(ts) AS t FROM ticker WHERE cat = ? AND json IS NULL AND ts >= ? AND ts < ? GROUP BY cid').all(cat, da, a);
  const { up, down } = testaECoda(righe.map((r) => [r.cid, Math.round(r.d * 100) / 100]), n);
  return { up, down };
}

function bonifici(da, a) {
  const righe = (f.transfers().data || []).filter((r) => r.a >= da && r.a < a);
  const per = (k) => { const m = new Map(); for (const r of righe) m.set(r[k], (m.get(r[k]) || 0) + r.m); return [...m].sort((x, y) => y[1] - x[1]).slice(0, 5); };
  return { n: righe.length, total: righe.reduce((s, r) => s + r.m, 0), sent: per('f'), received: per('t'),
    biggest: [...righe].sort((x, y) => y.m - x.m).slice(0, 5).map((r) => [r.f, r.t, r.m, r.a]) };
}

function alleanze(da, a) {
  const h = f.alliances();
  const nomi = h.bloc?.names || {};
  // Riga: [secondi epoch, tipo j/l/x, indice nazione in `c`, id alleanza] — vedi allianceHistory.js.
  return (h.bloc?.e || []).map(([t, tipo, c, id]) => [tipo, h.c[c] ?? null, id, t * 1000])
    .filter((r) => r[3] >= da && r[3] < a).slice(-30).reverse()
    .map((r) => [...r, h.bloc.current?.[r[2]] || (nomi[r[2]] || []).at(-1)?.[1] || null]);
}

function elezioni(da, a) {
  const aperte = []; const chiuse = [];
  const ts = (v) => Date.parse(v || '') || 0;
  for (const [c, righe] of Object.entries(f.elections().data || {})) {
    for (const e of righe || []) {
      const fine = ts(e.votesEndAt); const inizio = ts(e.votesStartAt);
      const tipo = e.type === 'president' ? 'president' : 'congress';
      if (fine >= da && fine < a) chiuse.push([c, tipo, fine, Number(e.votesCount) || 0]);
      else if (inizio < a + GIORNO && fine >= a) aperte.push([c, tipo, inizio, fine]);
    }
  }
  return { closed: chiuse.sort((x, y) => y[3] - x[3]).slice(0, 30), upcoming: aperte.sort((x, y) => x[2] - y[2]).slice(0, 30) };
}

const classifica = (m, n) => [...m].sort((x, y) => y[1] - x[1]).slice(0, n).map(([k, v]) => [k, Math.round(v)]);

function componi(da, a, live) {
  const eventiCoperti = da >= Date.now() - RITENZIONE_TICKER - GIORNO;
  const out = {
    v: VERSIONE, live, day: live ? giornoDi(a) : giornoDi(da), from: da, to: a, builtAt: Date.now(), partial: !eventiCoperti,
    conquests: prova('conquiste', () => conquiste(da, a)),
    battles: prova('battaglie', () => battaglie(da, a)),
    prices: prova('prezzi', () => prezzi(giornoDi(live ? a : da))),
    transfers: prova('bonifici', () => bonifici(da, a)),
    alliances: prova('alleanze', () => alleanze(da, a)),
    elections: prova('elezioni', () => elezioni(da, a)),
    damage: prova('danno', () => classifica(f.damageBetween(da, a), 8)),
    articles: prova('articoli', () => articoliFra(da, a)),
  };
  if (eventiCoperti) {
    out.events = prova('eventi', () => eventi(da, a));
    out.population = prova('popolazione', () => serie('population', da, a, 5));
    out.treasury = prova('tesoro', () => serie('wealth', da, a, 5));
  }
  if (live) {
    out.donations = prova('donazioni', () => (f.donations(1)?.countries || []).map((r) => [r[0], Math.round(r[1] + r[2])]).sort((x, y) => y[1] - x[1]).slice(0, 5));
    out.migrations = prova('trasferimenti', () => (f.migrations(1)?.flows || []).sort((x, y) => y.n - x.n).slice(0, 6).map((r) => [r.f, r.t, r.n]));
  }
  return out;
}

/** I nomi dei presidenti nuovi: la sola cosa che il client non può sapere. */
async function conNomi(ed) {
  const ids = (ed.events?.presidents || []).map((p) => p[1]).filter(Boolean);
  if (!ids.length) return ed;
  try { const u = await f.users(ids); ed.names = Object.fromEntries(ids.map((id) => [id, u[id]?.username || null])); }
  catch (_) { /* il titolo dirà solo la nazione */ }
  return ed;
}

const salvata = (day) => { const r = q('SELECT json FROM edizione WHERE day = ?').get(day); return r ? JSON.parse(r.json) : null; };

async function readDigest(day) {
  const ora = Date.now();
  if (!day || day === giornoDi(ora)) {
    if (!_live || ora - _live.builtAt > 3 * 60_000) _live = await conNomi(componi(ora - GIORNO, ora, true));
    return { ..._live, editions: elencoEdizioni() };
  }
  if (!DAY_RE.test(day) || !Number.isFinite(Date.parse(day)) || Date.parse(day) > ora) return null;
  const pronta = salvata(day);
  if (pronta) return { ...pronta, editions: elencoEdizioni() };
  const hit = _vecchi.get(day);
  if (hit && ora - hit.builtAt < 30 * 60_000) return { ...hit, editions: elencoEdizioni() };
  const da = Date.parse(day);
  const ed = await conNomi(componi(da, da + GIORNO, false));
  if (_vecchi.size > 20) _vecchi.clear();
  _vecchi.set(day, ed);
  return { ...ed, editions: elencoEdizioni() };
}

/** Il primo giorno sfogliabile e quanti sono congelati. */
function elencoEdizioni() {
  const r = q('SELECT count(*) AS n, min(day) AS da FROM edizione').get();
  const art = statoArticles().coverageFrom;
  return { frozen: r.n, firstFrozen: r.da, first: art ? giornoDi(Math.max(art, Date.parse('2026-04-10'))) : r.da };
}

/** Congela i giorni finiti che il ticker copre ancora. Un'ora di margine: le
 *  battaglie e gli articoli della sera arrivano nei minuti dopo mezzanotte. */
async function congelaEdizioni() {
  const oggi = Date.parse(giornoDi(Date.now()));
  const copre = statoArticles().coverageFrom;
  if (!copre || Date.now() - oggi < 3600_000) return;
  for (let i = 1; i <= 12; i++) {
    const da = oggi - i * GIORNO; const day = giornoDi(da);
    if (copre > da || salvata(day)) continue;     // l'archivio articoli non c'è ancora arrivato
    const ed = await conNomi(componi(da, da + GIORNO, false));
    if (!ed.events || !ed.articles) continue;
    q('INSERT OR REPLACE INTO edizione (day, at, json) VALUES (?, ?, ?)').run(day, Date.now(), JSON.stringify(ed));
    console.log(`[digest] edizione del ${day} congelata`);
  }
}

module.exports = { initDigest, readDigest, congelaEdizioni };
