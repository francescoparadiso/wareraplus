/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — La ricchezza dei cittadini, nazione per nazione, pronta per
   essere sommata in un gruppo qualunque (`/citizen-wealth`)
   -----------------------------------------------------------------------
   Richiesta dell'utente (2026-12-23): poter vedere nel tool un confronto
   economico fra due alleanze come quello del suo PDF «P.A.S.T.A. e SMD:
   risorse economiche» — mediana e quartili della ricchezza dei cittadini e
   dei soldati, riserve private (monete + oggetti), Stato per Stato.

   ── PERCHÉ ELENCHI E NON MEDIANE ──────────────────────────────────────
   La mediana di un'alleanza NON si ricava dalle mediane delle sue nazioni.
   Qui esce per ogni nazione l'elenco ORDINATO delle ricchezze (numeri
   interi, senza nomi né id) e il percentile del gruppo lo fa il client,
   che il gruppo lo conosce: alleanze, fazioni, nazioni scelte a mano. Una
   risposta sola per tutto il mondo, uguale per tutti.

   ── DUE FONTI, DUE ORE DIVERSE ────────────────────────────────────────
   · ricchezza totale, livello e danno: le statistiche del censimento
     (mu-user-countries), rilette a ritmo fisso ogni ora circa;
   · monete e oggetti: l'archivio di playerParts.js, UN giro al giorno
     all'alba. `reservesDay` lo dice e la vista lo scrive.
   La nazione è quella del censimento di adesso, per entrambe.

   ── SOLDATI ───────────────────────────────────────────────────────────
   Livello ≥ 35 e almeno 50 milioni di danni in tutto; cittadini ≥ 20. Le
   soglie sono quelle del documento e viaggiano nella risposta: il client
   le scrive, non le sa.

   ── COSTO ─────────────────────────────────────────────────────────────
   L'archivio (un milione di righe) si scorre una volta al giorno, a fette
   perché il server intanto risponda; il risultato sta in
   `cache/citizen-reserves.json` (pochi KB, solo l'ultimo giorno: la storia
   resta nell'archivio). Il resto è un giro su ~20.000 voci già in memoria,
   tenuto dieci minuti.
   ═══════════════════════════════════════════════════════════════════════ */

const LEVELS = { citizen: 20, soldier: 35, soldierDamage: 50_000_000 };
const FILE = 'citizen-reserves';
const MEMO_MS = 10 * 60 * 1000;
const FETTA = 4000;            // righe lette prima di lasciar passare gli altri

let deps = null;
let _memo = null;              // { at, body }
let _inCorso = null;

/** tools: { readCache, writeCache, readCacheShared, citizensFile, usersFile,
 *           lastPartsDay(), iteratePartsDay(giorno) } */
function initCitizenWealth(tools) { deps = tools; }

/* Monete e oggetti dell'ultimo giorno in archivio, sommati per nazione:
   { day, data: { [countryId]: [monete, oggetti, giocatori] } }. */
async function refreshReserves() {
  if (!deps || _inCorso) return _inCorso;
  const day = deps.lastPartsDay();
  if (!day || deps.readCache(FILE, null)?.day === day) return null;
  _inCorso = (async () => {
    const t0 = Date.now();
    const census = deps.readCacheShared(deps.citizensFile, { data: {} }).data || {};
    const nazioneDi = new Map();
    for (const [cid, row] of Object.entries(census)) for (const id of row.ids || []) nazioneDi.set(id, cid);
    if (!nazioneDi.size) return;   // censimento non ancora fatto: si riprova al prossimo giro
    const data = {};
    let n = 0;
    for (const r of deps.iteratePartsDay(day)) {
      const cid = nazioneDi.get(r.uid);
      if (cid) {
        const x = data[cid] || (data[cid] = [0, 0, 0]);
        x[0] += r.m || 0; x[1] += r.i || 0; x[2]++;
      }
      if (++n % FETTA === 0) await new Promise(setImmediate);
    }
    if (!n) return;
    deps.writeCache(FILE, { day, data });
    _memo = null;
    console.log(`[citizen-wealth] riserve del ${day}: ${n} giocatori in ${Date.now() - t0} ms`);
  })().catch(err => console.error('[citizen-wealth] riserve:', err.message)).finally(() => { _inCorso = null; });
  return _inCorso;
}

/** La risposta di `/citizen-wealth`. Per nazione:
 *  n cittadini censiti, k con statistiche, c/s ricchezze ordinate di
 *  cittadini e soldati, m/i monete e oggetti, r giocatori con riserve note. */
function readCitizenWealth() {
  if (_memo && Date.now() - _memo.at < MEMO_MS) return _memo.body;
  const census = deps.readCacheShared(deps.citizensFile, { fetchedAt: null, data: {} });
  const users = deps.readCacheShared(deps.usersFile, { data: {} }).data || {};
  const riserve = deps.readCacheShared(FILE, { day: null, data: {} });
  const data = {};
  for (const [cid, row] of Object.entries(census.data || {})) {
    const c = [], s = [];
    let k = 0;
    for (const id of row.ids || []) {
      const st = users[id]?.[4];             // vedi citizenStats: lv 2, danno 5, ricchezza 6
      if (!st || !Number.isFinite(st[6])) continue;
      k++;
      if (!(st[2] >= LEVELS.citizen)) continue;
      const w = Math.round(st[6]);
      c.push(w);
      if (st[2] >= LEVELS.soldier && st[5] >= LEVELS.soldierDamage) s.push(w);
    }
    const crescente = (a, b) => a - b;
    const [m = null, i = null, r = 0] = riserve.data?.[cid] || [];
    data[cid] = { n: row.ids?.length || row.n || 0, k, c: c.sort(crescente), s: s.sort(crescente), m, i, r };
  }
  const body = { fetchedAt: census.fetchedAt, reservesDay: riserve.day, levels: LEVELS, data };
  if (Object.keys(data).length) _memo = { at: Date.now(), body };
  return body;
}

module.exports = { initCitizenWealth, refreshReserves, readCitizenWealth };
