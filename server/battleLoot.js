/* ══════════════════════════════════════════════════════════════════════
   WarEra+ — Bottino: quanto danno serve OGGI per un epico
   ----------------------------------------------------------------------
   Alimenta la scheda «Bottino» della sezione Battaglie (src/battles/loot.js):
   per ogni battaglia in corso, il danno più basso che in questo momento si
   porta a casa un pezzo epico, leggendario o mitico.

   ── COME IL GIOCO ASSEGNA I PREMI (misurato il 2026-12-24) ────────────
   Ogni round ha la sua classifica del danno (`roundId`) e la battaglia la sua
   (`battleId`), coi due lati mescolati (`side: 'merged'`). La classifica per
   giocatore porta già, riga per riga, il premio che spetterebbe adesso
   (`lootItem`). Su 7 battaglie lette per intero, nelle due classifiche:
     · i premi vanno IN ORDINE di danno, senza eccezioni: prima i mitici, poi
       i leggendari, poi gli epici, e così via. L'ultimo epico sta esattamente
       alla posizione «mitici + leggendari + epici»;
     · quanti sono dipende dal danno totale: uno ogni 200.000 nel round e uno
       ogni 500.000 nella battaglia (gameConfig.loot), quindi il loro numero
       CRESCE e la soglia si muove nei due versi fino alla fine.

   ── QUINDI SI LEGGE POCO ──────────────────────────────────────────────
   La classifica si sfoglia solo fino al primo premio sotto l'epico: di
   solito una o due pagine da 100 a battaglia (44 richieste per 22 battaglie,
   contro 116 a leggerle intere). Non c'è nessun poll: si calcola
   quando qualcuno apre la scheda e si tiene TTL_MS. Le classifiche cambiano
   al tick del gioco (2 minuti), più spesso sarebbe la stessa risposta.

   ⚠️ Lo stesso calcolo sta in src/battles/loot.js, per quando questo server
   non risponde (o non è stato rideployato): se cambi uno, cambia l'altro.

   ⚠️ Una battaglia di cui manca una pagina o con un premio dal codice
   sconosciuto finisce in `failed`: la vista dice «non letta», mai «nessun
   epico».
   ══════════════════════════════════════════════════════════════════════ */

const PAGE = 100;
// 5.000 posizioni. Di solito gli epici finiscono entro le prime 200, ma nella
// battaglia più grossa del 24 dicembre superavano la 1.500ª — ed era quella con
// la soglia più bassa: un tetto stretto nasconde proprio la riga migliore.
const MAX_PAGES = 50;
const TTL_MS = 90 * 1000;
const SCOPES = new Set(['round', 'battle']);
const WEAPON_TIER = { knife: 1, gun: 2, rifle: 3, sniper: 4, tank: 5, jet: 6 };
const EPIC = 4;

let deps = null;                 // { trpcBatch, readActiveBattles }
const _cache = new Map();        // scope -> { at, data }
const _inflight = new Map();     // scope -> Promise
const _stats = { served: 0, built: 0, failed: 0, lastBuildMs: null, lastQueries: null, lastError: null };

/** deps: { trpcBatch, readActiveBattles } — la seconda ritorna le battaglie
 *  grezze che il server ha già in cache per /battles. */
function initBattleLoot(d) { deps = d; }

/** 1 comune … 6 mitico; null se il codice non è un pezzo che conosciamo. */
function lootTier(code) {
  if (WEAPON_TIER[code]) return WEAPON_TIER[code];
  const m = /^[a-z]+([1-6])$/i.exec(code || '');
  return m ? Number(m[1]) : null;
}

/** Aggiunge una pagina di classifica a `job`; ritorna true se serve la prossima. */
function addPage(job, page) {
  if (!page || !Array.isArray(page.items)) { job.failed = true; return false; }
  if (page.itemCount != null) job.players = page.itemCount;
  for (const row of page.items) {
    const value = Number(row.value);
    if (job.top == null && value > 0) job.top = value;
    if (!row.lootItem) return false;                    // finiti i premi
    const tier = lootTier(row.lootItem.code);
    if (tier == null || !(value > 0)) { job.failed = true; return false; }
    if (tier < EPIC) return false;                      // finiti gli epici
    const cut = job.cuts[tier] || (job.cuts[tier] = { v: value, n: 0 });
    cut.v = Math.min(cut.v, value);
    cut.n += 1;
  }
  job.cursor = page.nextCursor || null;
  if (!job.cursor || !page.items.length) return false;
  if (job.pages >= MAX_PAGES) { job.failed = true; return false; }
  return true;
}

async function _build(scope) {
  const t0 = Date.now();
  const battles = (deps.readActiveBattles() || [])
    .filter((b) => b?._id && b.currentRound?._id && b.currentRound.isActive !== false);
  // Zero battaglie in tutto il mondo non succede: è la cache che manca.
  if (!battles.length) throw new Error('nessuna battaglia in cache');
  const jobs = battles.map((b) => ({
    id: b._id, rid: b.currentRound._id, cuts: {}, top: null, players: 0, pages: 0, cursor: null, failed: false,
  }));
  let queries = 0;
  let todo = jobs;
  while (todo.length) {
    const res = await deps.trpcBatch(todo.map((j) => ['battleRanking.getRanking', {
      ...(scope === 'round' ? { roundId: j.rid } : { battleId: j.id }),
      type: 'user', dataType: 'damage', side: 'merged', limit: PAGE,
      ...(j.cursor ? { cursor: j.cursor } : {}),
    }]), { useWorker: true });
    queries += todo.length;
    todo = todo.filter((j, i) => { j.pages += 1; return addPage(j, res[i]); });
  }
  if (jobs.every((j) => j.failed)) throw new Error('classifiche non disponibili');
  _stats.built += 1;
  _stats.lastBuildMs = Date.now() - t0;
  _stats.lastQueries = queries;
  return {
    fetchedAt: Date.now(),
    scope,
    failed: jobs.filter((j) => j.failed).map((j) => j.id),
    battles: jobs.filter((j) => !j.failed).map(({ id, rid, cuts, top, players }) => ({ id, rid, cuts, top, players })),
  };
}

/** Soglie del bottino di tutte le battaglie in corso. Lancia se le
 *  classifiche non rispondono: il client allora se le legge da solo. */
async function readBattleLoot(scope) {
  if (!deps) throw new Error('battleLoot non inizializzato');
  if (!SCOPES.has(scope)) throw new Error('scope non valido');
  _stats.served += 1;
  const hit = _cache.get(scope);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  if (_inflight.has(scope)) return _inflight.get(scope);
  const p = _build(scope)
    .then((data) => { _cache.set(scope, { at: Date.now(), data }); return data; })
    .catch((err) => { _stats.failed += 1; _stats.lastError = err.message; throw err; })
    .finally(() => _inflight.delete(scope));
  _inflight.set(scope, p);
  return p;
}

const statoBattleLoot = () => ({ ..._stats });

module.exports = { initBattleLoot, readBattleLoot, statoBattleLoot, lootTier, addPage };
