/* ═══════════════════════════════════════════════════════════════════════
   LE CHIAMATE A WARERA (trpcBatch, privilegedFetch) E I FILE DI CACHE
   -----------------------------------------------------------------------
   Stavano in warera-cache-server.js. Sono qui dal 2026-12-23 perché le usa
   anche il processo del censimento aziende (companyCensusProcess.js), che
   gira separato dal server: stessa logica di retry, stessa chiave, un
   codice solo.
   ═══════════════════════════════════════════════════════════════════════ */

const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.join(__dirname, 'cache');

function readCache(name, fallback) {
  const file = path.join(CACHE_DIR, `${name}.json`);
  if (!fs.existsSync(file)) return fallback;
  try { return JSON.parse(fs.readFileSync(file, 'utf-8')); }
  catch (err) { console.error(`Errore leggendo cache ${name}:`, err.message); return fallback; }
}

function writeCache(name, data, { compact = true } = {}) {
  const json = compact ? JSON.stringify(data) : JSON.stringify(data, null, 2);
  // WarEra+ (2026-12-23): scrittura ATOMICA. Scrivere sul posto voleva dire che
  // un arresto a meta' (o il SIGABRT di dicembre) lasciava l'archivio troncato,
  // cioe' perso: readCache lo legge come illeggibile e il giro dopo riparte da
  // zero. Con tmp + rename c'e' sempre o la versione di prima o quella nuova.
  const file = path.join(CACHE_DIR, `${name}.json`);
  fs.writeFileSync(`${file}.tmp`, json);
  fs.renameSync(`${file}.tmp`, file);
}

// Stesse costanti usate dal tool (src/diplomacy/config.js)
const API_BASE_URL = 'https://api6.warera.io';
// Worker Cloudflare già usato dal tool per battaglie/elezioni (rate limit
// più alto, 500/min invece di 100). Se in futuro cambia URL nel progetto,
// va aggiornato anche qui.
const WORKER_API_BASE = 'https://politicalview-proxy.fra-paradiso2.workers.dev';
// WarEra+: le chiamate "da Worker" DEL SERVER non passano piu' dal Worker.
// Il server ha gia' la key (WARERA_API_TOKEN, la stessa della route /trpc
// piu' sotto), quindi puo' fare da se' quello che il Worker fa per lui:
// api2 + X-API-Key. Motivo misurato il 2026-09-25: il Worker era al tetto
// giornaliero (429 su tutto), pollActiveBattles riceveva 429 alla prima
// pagina e scriveva in cache una lista VUOTA — zero battaglie sulla mappa,
// nel ticker e nell'archivio per tutti gli utenti, fino a mezzanotte UTC.
// Il server consumava cosi' lo stesso budget che il proxy /trpc esiste per
// risparmiare. Senza token si torna al Worker, come prima.
const SERVER_API_TOKEN = process.env.WARERA_API_TOKEN || '';
const PRIVILEGED_API_BASE = SERVER_API_TOKEN ? 'https://api2.warera.io' : WORKER_API_BASE;
// WarEra+: il 2026-10-27 api2 rispondeva 503 "no available server" mentre
// il Worker (e api3..api6) andavano: ogni chiamata con la chiave falliva e
// il censimento cittadini e' uscito vuoto. Su 5xx o errore di rete si
// ripiega sul Worker, e per PRIVILEGED_COOLDOWN_MS si va dritti li' senza
// ripagare il tentativo su api2 a ogni chiamata — lo stesso schema del
// client (src/shared/trpcProxy.js). Un 4xx NON ripiega: e' una risposta
// vera (input sbagliato, 429 da rispettare), non un host giu'.
const PRIVILEGED_COOLDOWN_MS = 2 * 60 * 1000;
let privilegedDownUntil = 0;
// WarEra+ 2026-11-23: le procedure che la chiave del Worker NON può chiamare
// (401 verificato: dipendenti, eventi dei dipendenti, transazioni) non
// ripiegano mai. Il ripiego le faceva solo fallire in un altro modo: nelle
// notti del 21-23 novembre un 500 isolato di api2 su un blocco di rose
// mandava al Worker i ~70 blocchi successivi, tutti 401, e il censimento
// aziende chiudeva con un terzo delle rose (scartate). Né le fa partire il
// cooldown acceso da altri: per loro api2 è l'unica strada.
const SOLO_CHIAVE_VPS = new RegExp('/trpc/(?:[^?]*,)?(?:employee|employeeEvent|transaction)\\.');
async function privilegedFetch(url) {
  if (!SERVER_API_TOKEN) return fetch(url);
  const viaWorker = () => fetch(WORKER_API_BASE + url.slice(PRIVILEGED_API_BASE.length));
  if (!url.startsWith(PRIVILEGED_API_BASE) || SOLO_CHIAVE_VPS.test(url)) return fetch(url, { headers: { 'X-API-Key': SERVER_API_TOKEN } });
  if (Date.now() < privilegedDownUntil) return viaWorker();
  try {
    const res = await fetch(url, { headers: { 'X-API-Key': SERVER_API_TOKEN } });
    if (res.status < 500) return res;
    console.warn(`[api2] ${res.status}: ripiego sul Worker per ${PRIVILEGED_COOLDOWN_MS / 60000} minuti`);
  } catch (err) {
    console.warn(`[api2] irraggiungibile (${err.message}): ripiego sul Worker per ${PRIVILEGED_COOLDOWN_MS / 60000} minuti`);
  }
  privilegedDownUntil = Date.now() + PRIVILEGED_COOLDOWN_MS;
  return viaWorker();
}
// ---------------------------------------------------------------------------
// trpcBatch: stessa identica logica del tool (src/diplomacy/utils.js),
// portata lato server: combina più chiamate in un solo POST/GET batch,
// chunka automaticamente oltre 50, ritenta sui 429 con backoff esponenziale.
// ---------------------------------------------------------------------------
// WarEra+: portato da 50 a 100 — dimezza il numero di richieste HTTP al
// Worker per chunk (quindi meno probabilità di sbattere sui 500/min), il
// payload resta comunque piccolo (countryId/partyId/electionId, poche decine
// di byte a call). Se il Worker dovesse rifiutare batch così grandi (URL
// troppo lunga, improbabile ma da tenere d'occhio nei log 429), tornare a 50.
const MAX_BATCH = 100;
const MAX_RETRY_ATTEMPTS = 3;
const RETRY_BASE_MS = 1200;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// `maxBatch`: per le procedure con input lunghi. 100 `user.getUserById` in
// un GET superano gli ~8 KB di URL e WarEra risponde 414; a 50 passano
// (misurato il 2026-11-08: 4,1 KB di URL, 300 KB di risposta).
async function trpcBatch(calls, { useWorker = false, maxBatch = MAX_BATCH, _attempt = 1 } = {}) {
  if (!calls || !calls.length) return [];
  // WarEra+ (2026-12-21): oltre al numero di chiamate si guarda la LUNGHEZZA
  // dell'URL. Le chiamate con input lunghi (battleRanking.getRanking: ~190
  // caratteri ciascuna una volta codificata, battleOrder.getByBattle…) a 100
  // per batch superano gli ~8 KB e WarEra risponde 431 a TUTTO il batch: nel
  // log del VPS erano 8.318 `Batch HTTP 431` in 31 ore, cioè classifiche e
  // ordini delle battaglie mai arrivati, senza nessun errore visibile.
  const URL_BUDGET = 6500;
  let tooLong = calls.length > maxBatch;
  if (!tooLong) {
    let len = 0;
    for (const [proc, params] of calls) len += proc.length + 1 + encodeURIComponent(JSON.stringify(params || {})).length + 8;
    tooLong = len > URL_BUDGET && calls.length > 1;
  }
  if (tooLong) {
    const chunks = [];
    let cur = [], len = 0;
    for (const call of calls) {
      const l = call[0].length + 1 + encodeURIComponent(JSON.stringify(call[1] || {})).length + 8;
      if (cur.length && (cur.length >= maxBatch || len + l > URL_BUDGET)) { chunks.push(cur); cur = []; len = 0; }
      cur.push(call); len += l;
    }
    if (cur.length) chunks.push(cur);
    const results = [];
    for (const chunk of chunks) results.push(...(await trpcBatch(chunk, { useWorker, maxBatch })));
    return results;
  }
  try {
    const base = useWorker ? PRIVILEGED_API_BASE : API_BASE_URL;
    const procedureNames = calls.map(([proc]) => proc).join(',');
    const batchInput = {};
    calls.forEach(([, params], idx) => { batchInput[idx] = params || {}; });
    const url = `${base}/trpc/${procedureNames}?batch=1&input=${encodeURIComponent(JSON.stringify(batchInput))}`;
    const res = useWorker ? await privilegedFetch(url) : await fetch(url);

    if (res.status === 429) {
      if (_attempt <= MAX_RETRY_ATTEMPTS) {
        const retryAfterHeader = parseFloat(res.headers.get('Retry-After'));
        const waitMs = !isNaN(retryAfterHeader) ? retryAfterHeader * 1000 : RETRY_BASE_MS * Math.pow(2, _attempt - 1);
        await sleep(waitMs);
        return trpcBatch(calls, { useWorker, maxBatch, _attempt: _attempt + 1 });
      }
      console.warn('trpcBatch: 429 dopo i tentativi massimi');
      return calls.map(() => null);
    }
    if (!res.ok) throw new Error(`Batch HTTP ${res.status}`);

    const results = await res.json();
    return results.map(item => {
      if (!item || item.error) return null;
      return item.result?.data?.json ?? item.result?.data ?? null;
    });
  } catch (err) {
    console.error('trpcBatch error:', err.message);
    return calls.map(() => null);
  }
}

module.exports = { API_BASE_URL, WORKER_API_BASE, PRIVILEGED_API_BASE, SERVER_API_TOKEN, CACHE_DIR, sleep, readCache, writeCache, privilegedFetch, trpcBatch };
