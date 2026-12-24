import { state } from './state.js';
import { API_BASE_URL, COLORS } from './config.js';
import { workerGet } from '../shared/trpcProxy.js'; // WarEra+: VPS prima del Worker
import { showRateLimitTooltip, trpcBatch } from './utils.js';
import { renderMap, captureHeatmapFadeFrom, startHeatmapFadeIn, clearHeatmapFade } from './map.js';
import { updateDynamicLegend } from './ui.js';
import { fetchActiveBattlesViaCache, fetchBattleNationsViaCache } from './cacheClient.js';
import { fillMissingNations } from '../shared/battleNations.js';
import { trackEvent } from '../shared/analytics.js';
// WarEra+: tasto Indietro (vedi src/app/backNav.js)
import { pushBack, dropBack } from '../app/backNav.js';
import { sideTint } from './sideColors.js';

const BATTLE_NEUTRAL = '#2a2d33';

// CUTOFF (richiesto dall'utente): sotto l'1% del danno del PROPRIO lato una
// nazione non entra nella heatmap — decine di paesi con un contributo
// trascurabile la rendevano rumorosa e illeggibile. "Share" ha la stessa
// definizione già mostrata in legenda (ui.js: nation damage / side total).
const MIN_SIDE_SHARE = 0.01;

// Unico punto di verità su CHI è evidenziato. Il risultato finisce in
// state.battleHeatmapData.highlightedIds e viene letto da due posti che
// devono per forza essere d'accordo:
//   · buildBattleHeatmapColorExpression — chi riceve un colore;
//   · labels.js:drawLabels — di chi si disegna il nome sulla mappa
//     (richiesta dell'utente: nascondere i nomi dei paesi che non hanno
//     combattuto, sia per togliere rumore sia perché così i nomi di chi
//     ha combattuto non perdono più le collisioni contro i vicini muti).
// WarEra+: esportata per il replay (battleReplay.js), che ricalcola chi è
// evidenziato sulla classifica di un istante passato con la STESSA regola.
export function computeHighlightedIds(nations) {
  let totalAttacker = 0, totalDefender = 0;
  nations.forEach(n => {
    if (n.side === 'attacker') totalAttacker += n.totalDamage;
    else totalDefender += n.totalDamage;
  });
  const ids = new Set();
  nations.forEach(n => {
    const sideTotal = n.side === 'attacker' ? totalAttacker : totalDefender;
    if (sideTotal > 0 && n.totalDamage / sideTotal >= MIN_SIDE_SHARE) ids.add(n.countryId);
  });
  return ids;
}

let liveInterval = null;
let currentBattleId = null;
let savedColoringMode = 'diplomacy';

// ============ API ============

let lastSuccessfulBattlesCache = [];
let isRateLimited = false;

// WarEra+: marker della mappa, ticker e archivio battaglie chiamano
// fetchActiveBattles() ognuno per conto suo, e all'avvio i primi due partono
// nello stesso istante: due richieste identiche per lo stesso elenco. Chi
// arriva mentre una richiesta e' in volo, o entro pochi secondi dalla sua
// risposta, riceve quella — i polling veri (30s mappa, 4 min archivio)
// stanno ben oltre la finestra e ricevono sempre un elenco nuovo.
const SHARED_FETCH_MS = 15 * 1000;
let _sharedFetch = null;
let _sharedFetchAt = 0;

export function fetchActiveBattles() {
  if (_sharedFetch && Date.now() - _sharedFetchAt < SHARED_FETCH_MS) return _sharedFetch;
  _sharedFetchAt = Date.now();
  _sharedFetch = _fetchActiveBattlesUncached();
  return _sharedFetch;
}

async function _fetchActiveBattlesUncached() {
  // WarEra+: il server di cache tiene già lui l'elenco completo (poll
  // periodico via Worker), quindi qui basta una fetch sola invece della
  // paginazione a cursore sotto — che resta come fallback se il server di
  // cache non risponde/è troppo vecchio (mai un punto di fallimento unico).
  try {
    const battles = await fetchActiveBattlesViaCache();
    isRateLimited = false;
    if (battles.length > 0) lastSuccessfulBattlesCache = battles;
    console.log(`Fetched ${battles.length} battles (cache)`);
    return battles;
  } catch (err) {
    console.warn('[cache] battaglie non disponibili, fallback diretto:', err.message);
  }
  try {
    const all = [];
    let cursor = undefined;
    let guard = 0;
    let hasError = false;
    
    do {
      const input = { isActive: true, limit: 100, ...(cursor ? { cursor } : {}) };
      // WarEra+: instradato tramite il Worker (rate limit 500/min invece
      // di 100) — battaglie, insieme alle elezioni, erano la fonte
      // principale dei 429 segnalati.
      const res = await workerGet(`/trpc/battle.getBattles?input=${encodeURIComponent(JSON.stringify(input))}`);
      
      if (res.status === 429) {
        isRateLimited = true;
        showRateLimitTooltip('battle-list-fetch');
        if (all.length > 0) {
          return all;
        }
        if (lastSuccessfulBattlesCache.length > 0) {
          return lastSuccessfulBattlesCache;
        }
        return [];
      }
      
      isRateLimited = false;
      
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      const items = data?.result?.data?.items || data?.items || [];
      all.push(...items);
      cursor = data?.result?.data?.nextCursor || data?.nextCursor || null;
      guard++;
    } while (cursor && guard < 20);
    
    if (all.length > 0) {
      lastSuccessfulBattlesCache = all;
    }
    
    console.log(`Fetched ${all.length} battles from ${guard} pages`);
    return all;
  } catch (err) {
    console.error('fetchActiveBattles error:', err);
    if (lastSuccessfulBattlesCache.length > 0) {
      return lastSuccessfulBattlesCache;
    }
    return [];
  }
}

export function resetBattlesCache() {
  lastSuccessfulBattlesCache = [];
  isRateLimited = false;
}

// Mantenuta per compatibilità (chiamata singola, non batchata) — usata solo
// come fallback. Il percorso principale usa fetchBattleFullData().
export async function fetchBattleDetails(battleId) {
  try {
    const input = { battleId };
    const res = await workerGet(`/trpc/battle.getById?input=${encodeURIComponent(JSON.stringify(input))}`);
    
    if (res.status === 429) {
      showRateLimitTooltip('battle-details-fetch');
      return null;
    }
    
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data?.result?.data || data;
  } catch (err) {
    console.error('fetchBattleDetails error:', err);
    return null;
  }
}

// Trasforma i due array di ranking (attacker/defender side) nella struttura
// per-nazione usata dalla heatmap.
function buildNationRanking(attackerRanking, defenderRanking) {
  if (attackerRanking.length === 0 && defenderRanking.length === 0) {
    return [];
  }

  const nationMap = new Map();

  attackerRanking.forEach(item => {
    const countryId = item.country;
    if (!countryId) return;
    if (!nationMap.has(countryId)) {
      nationMap.set(countryId, { damageToAttackers: 0, damageToDefenders: 0 });
    }
    nationMap.get(countryId).damageToDefenders += item.value || 0;
  });

  defenderRanking.forEach(item => {
    const countryId = item.country;
    if (!countryId) return;
    if (!nationMap.has(countryId)) {
      nationMap.set(countryId, { damageToAttackers: 0, damageToDefenders: 0 });
    }
    nationMap.get(countryId).damageToAttackers += item.value || 0;
  });

  const processed = [];
  let maxDamage = 0;

  for (const [countryId, damages] of nationMap) {
    const { damageToAttackers, damageToDefenders } = damages;
    const totalDamage = damageToAttackers + damageToDefenders;
    const side = damageToAttackers > damageToDefenders ? 'defender' : 'attacker';
    if (totalDamage > maxDamage) maxDamage = totalDamage;
    processed.push({
      countryId,
      totalDamage,
      damageToAttackers,
      damageToDefenders,
      side,
    });
  }

  processed.sort((a, b) => b.totalDamage - a.totalDamage);
  return processed;
}

/* `null` e "lista vuota" sono due cose diverse e vanno tenute distinte.
   trpcBatch mette `null` al posto della singola procedura fallita (429
   esaurito, item.error, 404) e lascia buone le altre: se si trattasse quel
   null come "questo lato non ha fatto danno", basterebbe che UNO dei due
   ranking non arrivasse per costruire un elenco monco — con i contributori
   che sparivano e ricomparivano da soli al giro dopo (segnalato
   dall'utente sulla sezione "All contributors"). Qui `null` resta null e
   chi chiama decide. */
function extractRankingItems(res) {
  if (res == null) return null;                       // chiamata fallita
  const items = res?.items || (Array.isArray(res) ? res : []);
  return Array.isArray(items) ? items : [];
}

/** Elenco per nazione solo se ENTRAMBI i lati sono arrivati; altrimenti
 *  array vuoto, che i chiamanti già sanno leggere come "giro fallito,
 *  tieni l'ultimo dato buono" (vedi lastGoodNations in battleFront.js). */
function buildNationRankingSafe(attackerRanking, defenderRanking, where) {
  if (!attackerRanking || !defenderRanking) {
    console.warn(`[${where}] ranking incompleto (attacker: ${attackerRanking ? 'ok' : 'ko'}, defender: ${defenderRanking ? 'ok' : 'ko'}): giro scartato`);
    return [];
  }
  return buildNationRanking(attackerRanking, defenderRanking);
}

/* WarEra+ 2026-12-24 — le cittadinanze che la classifica del gioco perde.
   Su Central Gabon la difesa aveva fatto 124,6M nel solo round in corso, ma
   la somma delle nazioni di TUTTA la battaglia diceva 99,2M: era il motivo
   per cui i totali della vecchia scheda e della legenda non tornavano. Il
   server rifà il conto dai giocatori (/battle-nations) e qui si aggiunge solo
   quello che manca, come già fanno le spese e l'archivio. Mappa, etichette e
   pannello passano tutti di qui. Senza server resta la classifica del gioco.
   Si richiede ogni tre minuti: sul server costa una ventina di pagine. */
const COMPLETE_MS = 180000;
let _full = { id: null, at: 0, sides: null };

export function completeNations(battleId, nations) {
  if (!battleId || !nations?.length) return nations;
  if (_full.id !== battleId) _full = { id: battleId, at: 0, sides: null };
  if (Date.now() - _full.at > COMPLETE_MS) {
    const slot = _full;
    slot.at = Date.now();
    fetchBattleNationsViaCache(battleId, { live: true }).then(r => { if (r) slot.sides = r.sides; });
  }
  if (!_full.sides) return nations;
  const fill = (key, side) => {
    const s = _full.sides[side];
    const rows = nations.filter(n => n[key] > 0).map(n => ({ id: n.countryId, damage: n[key], money: 0 }));
    return fillMissingNations(rows, { totals: { d: s.totals.d, m: 0 }, countries: s.countries });
  };
  const atk = fill('damageToDefenders', 'attacker'), def = fill('damageToAttackers', 'defender');
  if (!atk.fix && !def.fix) return nations;
  const row = r => ({ country: r.id, value: r.damage });
  return buildNationRanking(atk.rows.map(row), def.rows.map(row));
}

// battle.getLiveBattleData: dati "ufficiali" del round corrente (danni,
// punti tick, isActive). Più precisi/aggiornati della somma dei ranking
// per-nazione, usati da battleFront per i totali mostrati nell'HUD.
function extractLiveData(res) {
  if (!res) return null;
  const battle = res.battle || null;
  const round = res.round || null;
  if (!battle && !round) return null;
  return { battle, round };
}

// ==================== BATTLE WALL 3D (dati + live round in batch) ====================
// Usate solo da battleFront.js. Ogni fetch include SEMPRE
// battle.getLiveBattleData nello stesso POST batch (mai una chiamata
// separata), così i danni mostrati nel muro 3D usano i valori ufficiali del
// round invece della sola somma dei ranking per-nazione.

// Chiamata iniziale (apertura overlay): dettagli battaglia (per il titolo) +
// ranking attacker/defender + dati live del round, in UN SOLO POST.
export async function fetchBattleWallData(battleId) {
  try {
    const calls = [
      ['battle.getById', { battleId }],
      ['battleRanking.getRanking', { battleId, type: 'country', side: 'attacker', dataType: 'damage', limit: 100 }],
      ['battleRanking.getRanking', { battleId, type: 'country', side: 'defender', dataType: 'damage', limit: 100 }],
      ['battle.getLiveBattleData', { battleId }],
    ];
    const [details, attackerRes, defenderRes, liveRes] = await trpcBatch(calls, { useWorker: true });
    const attackerRanking = extractRankingItems(attackerRes);
    const defenderRanking = extractRankingItems(defenderRes);
    const nations = completeNations(battleId, buildNationRankingSafe(attackerRanking, defenderRanking, 'fetchBattleWallData'));
    const live = extractLiveData(liveRes);
    return { details, nations, live };
  } catch (err) {
    console.error('fetchBattleWallData error:', err);
    // Fallback: dati completi normali + tentativo separato per i dati live
    const { details, nations } = await fetchBattleFullData(battleId);
    let live = null;
    try {
      const [liveRes] = await trpcBatch([['battle.getLiveBattleData', { battleId }]]);
      live = extractLiveData(liveRes);
    } catch (_) { /* live data opzionale, non blocca l'apertura */ }
    return { details, nations, live };
  }
}

// Chiamata di poll (mentre l'overlay è aperto): dati live del round, più le
// due classifiche SOLO quando servono davvero.
//
// WarEra+ (riduzione richieste): `battleRanking.getRanking` cambia soltanto
// allo scatto del tick del round — ogni ~2 minuti, quando vengono assegnati i
// punti. Misurato campionando a 250/500 ms su battaglie attive: il ranking si
// muove 1 volta ogni ~120 s, mentre `attackerDamages`/`defenderDamages` del
// live cambiano in continuo (~1 volta al secondo, a eventi). Chiedere le due
// classifiche ad ogni poll significava ~80 richieste per ogni cambiamento
// reale, ed erano anche la parte pesante del payload (limit: 100, per due
// lati). Chi chiama decide quando servono guardando `round.nextTickAt`, che
// arriva gratis dentro il live — vedi battleFront.js: _scheduleNextRanking.
export async function fetchBattleWallPoll(battleId, { includeRanking = true } = {}) {
  const rankingCalls = [
    ['battleRanking.getRanking', { battleId, type: 'country', side: 'attacker', dataType: 'damage', limit: 100 }],
    ['battleRanking.getRanking', { battleId, type: 'country', side: 'defender', dataType: 'damage', limit: 100 }],
  ];
  try {
    // Il live resta SEMPRE nello stesso POST batch delle classifiche quando
    // ci sono entrambi: fuori dal tick il batch ha una sola procedura, quindi
    // il ranking non costa nemmeno una richiesta HTTP in più.
    const calls = includeRanking
      ? [...rankingCalls, ['battle.getLiveBattleData', { battleId }]]
      : [['battle.getLiveBattleData', { battleId }]];
    const res = await trpcBatch(calls, { useWorker: true });
    const live = extractLiveData(res[res.length - 1]);
    if (!includeRanking) return { nations: null, live };
    const attackerRanking = extractRankingItems(res[0]);
    const defenderRanking = extractRankingItems(res[1]);
    const nations = completeNations(battleId, buildNationRankingSafe(attackerRanking, defenderRanking, 'fetchBattleWallPoll'));
    return { nations, live };
  } catch (err) {
    console.error('fetchBattleWallPoll error:', err);
    if (!includeRanking) return { nations: null, live: null };
    const nations = await fetchBattleRanking(battleId);
    return { nations, live: null };
  }
}

// Ranking attacker + defender in un'unica richiesta batch (era Promise.all
// di 2 fetch separate -> ora 1 solo POST). Vedi warera-api-batching.md.
export async function fetchBattleRanking(battleId) {
  try {
    const calls = [
      ['battleRanking.getRanking', { battleId, type: 'country', side: 'attacker', dataType: 'damage', limit: 100 }],
      ['battleRanking.getRanking', { battleId, type: 'country', side: 'defender', dataType: 'damage', limit: 100 }],
    ];
    const [attackerRes, defenderRes] = await trpcBatch(calls, { useWorker: true });
    const attackerRanking = extractRankingItems(attackerRes);
    const defenderRanking = extractRankingItems(defenderRes);

    console.log('Attacker rankings:', attackerRanking);
    console.log('Defender rankings:', defenderRanking);

    return completeNations(battleId, buildNationRankingSafe(attackerRanking, defenderRanking, 'fetchBattleRanking'));
  } catch (err) {
    console.error('fetchBattleRanking error:', err);
    return [];
  }
}

// Dati completi per l'apertura della heatmap: dettagli battaglia + ranking
// attacker + ranking defender, in UN SOLO POST batch (era 1+2 = 3 richieste
// separate). Vedi warera-api-batching.md, pattern "endpoint misti".
export async function fetchBattleFullData(battleId) {
  try {
    const calls = [
      ['battle.getById', { battleId }],
      ['battleRanking.getRanking', { battleId, type: 'country', side: 'attacker', dataType: 'damage', limit: 100 }],
      ['battleRanking.getRanking', { battleId, type: 'country', side: 'defender', dataType: 'damage', limit: 100 }],
    ];
    const [details, attackerRes, defenderRes] = await trpcBatch(calls, { useWorker: true });
    const attackerRanking = extractRankingItems(attackerRes);
    const defenderRanking = extractRankingItems(defenderRes);
    const nations = completeNations(battleId, buildNationRankingSafe(attackerRanking, defenderRanking, 'fetchBattleFullData'));
    return { details, nations };
  } catch (err) {
    console.error('fetchBattleFullData error:', err);
    // Fallback a chiamate singole (vedi warera-api-batching.md, pattern 5)
    const [details, nations] = await Promise.all([
      fetchBattleDetails(battleId),
      fetchBattleRanking(battleId),
    ]);
    return { details, nations };
  }
}

// ============ Impostazione / Uscita ============

export async function setBattleHeatmap(battleId) {
  console.log('setBattleHeatmap called for battle:', battleId);
  console.log('currentBattleId:', currentBattleId);
  console.log('coloringMode:', state.coloringMode);
  
  // Se è già selezionata la stessa battaglia, esci
  if (currentBattleId === battleId && state.coloringMode === 'battleHeatmap') {
    console.log('Same battle, exiting');
    exitBattleHeatmap();
    return;
  }

  try {
    // SALVA IL MODO ORIGINALE SOLO SE NON SIAMO GIÀ IN HEATMAP
    if (state.coloringMode !== 'battleHeatmap') {
      savedColoringMode = state.coloringMode;
      console.log('Saved coloring mode:', savedColoringMode);
    }
    
    console.log('Fetching battle data (batched) for battle:', battleId);
    const { details, nations: rankingData } = await fetchBattleFullData(battleId);
    console.log('Ranking data received:', rankingData);
    
    if (!rankingData || !rankingData.length) {
      console.warn('No ranking data for battle', battleId);
      return;
    }

    const nations = rankingData;
    let maxDamage = 0;
    nations.forEach(n => { if (n.totalDamage > maxDamage) maxDamage = n.totalDamage; });

    const attackerId = details?.attacker?.country;
    const defenderId = details?.defender?.country;
    const getNation = (id) => {
      if (!id) return 'Unknown';
      const nation = state.nationMap.get(id);
      return nation ? nation.name : id.slice(0, 6);
    };
    const battleName = `${getNation(attackerId)} vs ${getNation(defenderId)}`;

    // WarEra+ FIX: `details.region` (top-level) non esiste in battle.getById
    // — verificato contro l'API reale, l'oggetto battaglia non ha MAI un
    // campo `region` in cima, solo `defender.region`/`attacker.region` (un
    // id, non un nome). Il vecchio `details?.region || 'Unknown'` mostrava
    // quindi sempre 'Unknown'. Il nome leggibile si trova in
    // state.regionCache (popolato da battleMarkers.js per ogni battaglia
    // attiva — nessuna chiamata di rete aggiuntiva qui, best-effort).
    const regionId = details?.defender?.region || details?.attacker?.region;
    // WarEra+: aperta dall'archivio una battaglia CHIUSA non è in
    // regionCache (solo le attive): il nome c'è comunque in state.regionData.
    const regionName = (regionId && (state.regionCache?.get(regionId)?.name || state.regionData?.[regionId]?.name)) || 'Unknown';

    // AGGIORNA I DATI
    state.battleBonusMap = null; // WarEra+: la mappa dei bonus è della battaglia di prima
    state.battleHeatmapData = {
      battleId,
      battleName,
      region: regionName,
      // WarEra+: dove arrivano le frecce del danno (battleFlows.js).
      regionId: regionId || null,
      nations,
      maxDamage,
      rankingRaw: rankingData,
      highlightedIds: computeHighlightedIds(nations),
    };
    
    // BUG FIX (segnalato dall'utente: "effetto flashbang" all'apertura).
    // Ricorda i colori ATTUALI della mappa PRIMA che renderMap() li
    // sostituisca con la heatmap: resteranno sotto mentre la heatmap
    // sfuma in sopra (vedi map.js, blocco "Dissolvenza in ingresso della
    // heatmap battaglia" — spiega anche perché fill-color-transition di
    // MapLibre qui non funziona e perché la dissolvenza è invertita).
    // WarEra+: arrivati dalla vista Bonus battaglia la mappa la dipingono i
    // bonus (bonusView.js). Niente dissolvenza: a fine corsa rimetterebbe il
    // grigio di partenza SOPRA i colori dei bonus arrivati nel frattempo.
    state.bonusHeatmap = savedColoringMode === 'battleBonus';
    const fading = !state.bonusHeatmap && captureHeatmapFadeFrom();

    state.coloringMode = 'battleHeatmap';
    currentBattleId = battleId;
    // WarEra+: Indietro lascia la battaglia come Esc — hideBattleTooltip
    // chiude il tooltip ed esce dalla heatmap (vedi diplomacy/main.js).
    pushBack('battle', () => import('./battleMarkers.js').then(m => m.hideBattleTooltip()),
      () => state.coloringMode === 'battleHeatmap', { battle: battleId });

    // Ferma il vecchio live update e avvia quello nuovo
    stopLiveUpdates();
    startLiveUpdates(battleId);

    // Forza il rendering
    renderMap();
    if (fading) startHeatmapFadeIn();
    updateDynamicLegend();
    // WarEra+: arrivati dalla vista Bonus battaglia, si calcolano i bonus
    // (bonusView.js) e la mappa passa a quelli.
    if (savedColoringMode === 'battleBonus') {
      import('./bonusView.js').then(m => m.onBattleSelected(details || { _id: battleId }));
    }
    console.log('Heatmap updated for battle:', battleName);
    
  } catch (err) {
    console.error('setBattleHeatmap error:', err);
  }
}

export function exitBattleHeatmap() {
  console.log('exitBattleHeatmap called');
  
  if (state.coloringMode === 'battleHeatmap') {
    const previousMode = savedColoringMode || 'diplomacy';
    dropBack('battle'); // WarEra+
    console.log('Returning to mode:', previousMode);
    trackEvent('battle-heatmap-exit');

    state.coloringMode = previousMode;
    state.battleHeatmapData = null;
    state.battleBonusMap = null;
    state.bonusHeatmap = false;
    if (previousMode === 'battleBonus') import('./bonusView.js').then(m => m.onBattleCleared());
    currentBattleId = null;

    stopLiveUpdates();

    // Un'uscita durante la dissolvenza non deve lasciare il velo appeso
    // sopra alla mappa tornata in modalità normale (vedi map.js).
    clearHeatmapFade();

    // WarEra+ fix: prima qui si faceva clearMarkers() + una NUOVA fetch di
    // rete (fetchActiveBattles, non dalla cache) con 100ms di ritardo —
    // anche se hideBattleTooltip() (battleMarkers.js) aveva già reso
    // visibili i marker esistenti un istante prima con showAllMarkers().
    // Il risultato era: marker mostrati, poi immediatamente distrutti e
    // ricostruiti da una fetch di rete — da qui il ritardo di circa un
    // secondo segnalato ("non li abbiamo in cache?", giustamente). I dati
    // dei marker non cambiano per il solo fatto di uscire dalla heatmap
    // (è un cambio di modalità colore della mappa, non dei dati
    // battaglia): basta renderli di nuovo visibili, istantaneo e senza
    // rete. Il refresh periodico esistente (ogni 30s) li terrà comunque
    // aggiornati come sempre.
    import('./battleMarkers.js').then(m => m.showAllMarkers());
    
    renderMap();
    updateDynamicLegend();
  } else {
    state.battleHeatmapData = null;
    state.battleBonusMap = null;
    state.bonusHeatmap = false;
    currentBattleId = null;
    renderMap();
    updateDynamicLegend();
  }
}

function startLiveUpdates(battleId) {
  stopLiveUpdates();
  liveInterval = setInterval(async () => {
    if (state.coloringMode !== 'battleHeatmap' || state.battleHeatmapData?.battleId !== battleId) {
      stopLiveUpdates();
      return;
    }
    if (document.hidden) return; // WarEra+ perf: nessuno sta guardando
    // WarEra+: col replay attivo la classifica mostrata è quella di un
    // istante passato (battleReplay.js); riscriverla con quella di adesso
    // farebbe saltare la mappa avanti a ogni giro.
    if (state.battleReplay?.active) return;
    try {
      const rankingData = await fetchBattleRanking(battleId);
      if (rankingData && rankingData.length) {
        const nations = rankingData;
        let maxDamage = 0;
        nations.forEach(n => { if (n.totalDamage > maxDamage) maxDamage = n.totalDamage; });
        state.battleHeatmapData.nations = nations;
        state.battleHeatmapData.maxDamage = maxDamage;
        state.battleHeatmapData.rankingRaw = rankingData;
        // Ricalcolato ad ogni giro: durante la battaglia una nazione può
        // superare la soglia (o scenderci sotto), e nomi e colori devono
        // aggiornarsi insieme.
        state.battleHeatmapData.highlightedIds = computeHighlightedIds(nations);
        renderMap();
      }
    } catch (err) {
      console.warn('Live update error:', err);
    }
  }, 10000);
}

function stopLiveUpdates() {
  if (liveInterval) {
    clearInterval(liveInterval);
    liveInterval = null;
  }
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — la heatmap per BONUS invece che per danno
   ------------------------------------------------------------------
   Quando si entra in una battaglia dalla vista "Bonus battaglia"
   (bonusView.js), la mappa non mostra chi ha fatto danno ma il bonus
   più alto che ogni nazione avrebbe lì: BLU se le conviene difendere,
   ROSSO se le conviene attaccare (richiesta esplicita: al contrario
   della heatmap del danno), più pieno fino al massimo della battaglia.
   Tutto il resto della heatmap (zoom, tooltip, Indietro) è invariato.
   `data`: { battleId, values: Map(countryId -> {side, v}), max } | null
   ══════════════════════════════════════════════════════════════ */
export function setBattleBonusMap(data) {
  state.battleBonusMap = data || null;
  clearHeatmapFade();
  renderMap();
}

/** Dentro la heatmap, arrivati dalla vista Bonus battaglia? */
export function isBonusHeatmap() {
  return state.coloringMode === 'battleHeatmap' && savedColoringMode === 'battleBonus';
}

export function bonusColor(side, t) {
  const k = Math.min(1, Math.max(0.15, t));
  return side === 'attacker'
    ? `rgb(255,${Math.round(176 - 176 * k)},${Math.round(176 - 176 * k)})`
    : `rgb(${Math.round(176 - 176 * k)},${Math.round(212 - 144 * k)},255)`;
}

function buildBonusColorExpression(bm, prop, isOriginal) {
  const expr = isOriginal ? ['match', ['to-string', ['get', prop]]] : ['match', ['get', prop]];
  const max = Math.max(1, bm.max || 0);
  let n = 0;
  for (const [id, { side, v }] of bm.values) {
    if (!(v > 0)) continue;
    expr.push(isOriginal ? id.toString() : id, bonusColor(side, v / max));
    n++;
  }
  if (!n) return BATTLE_NEUTRAL;
  expr.push(BATTLE_NEUTRAL);
  return expr;
}

// ============ ESPRESSIONE COLORE ============

export function buildBattleHeatmapColorExpression(isOriginal = false) {
  const prop = isOriginal ? 'initialCountryId' : 'countryId';
  if (!state.battleHeatmapData) return BATTLE_NEUTRAL;
  const bm = state.battleBonusMap;
  if (bm && bm.battleId === state.battleHeatmapData.battleId) return buildBonusColorExpression(bm, prop, isOriginal);
  // Vista Bonus battaglia, calcolo ancora in corso: grigio, mai il danno
  // per un istante (sarebbe un'altra lettura della stessa mappa).
  if (savedColoringMode === 'battleBonus') return BATTLE_NEUTRAL;
  const { nations } = state.battleHeatmapData;
  const colorMap = new Map();

  // Chi va evidenziato: calcolato una volta sola quando arrivano i dati
  // (vedi computeHighlightedIds) e riusato qui, così colori sulla mappa e
  // nomi nazione (labels.js) non possono mai divergere. Il fallback
  // ricalcola per i rari casi in cui l'insieme non fosse ancora pronto.
  const highlighted = state.battleHeatmapData.highlightedIds || computeHighlightedIds(nations);

  let maxAttackerDmg = 0;
  let maxDefenderDmg = 0;
  nations.forEach(item => {
    if (item.side === 'attacker') {
      if (item.totalDamage > maxAttackerDmg) maxAttackerDmg = item.totalDamage;
    } else {
      if (item.totalDamage > maxDefenderDmg) maxDefenderDmg = item.totalDamage;
    }
  });

  if (maxAttackerDmg === 0) maxAttackerDmg = 1;
  if (maxDefenderDmg === 0) maxDefenderDmg = 1;

  nations.forEach(item => {
    if (!highlighted.has(item.countryId)) return; // sotto soglia: resta BATTLE_NEUTRAL

    let pct;
    if (item.side === 'attacker') {
      pct = item.totalDamage / maxAttackerDmg;
    } else {
      pct = item.totalDamage / maxDefenderDmg;
    }
    pct = Math.min(1, Math.max(0, pct));
    
    // WarEra+: azzurro chi difende, arancio chi attacca, come tutto il resto
    // della battaglia (sideColors.js). Radice, non lineare: con una nazione
    // che fa il 60% del lato le altre resterebbero tutte grigie.
    const color = sideTint(item.side, 0.22 + 0.78 * Math.sqrt(pct), BATTLE_NEUTRAL);

    // (Il vecchio caso speciale "totalDamage === 0 → colore più chiaro" è
    // stato rimosso: con il cutoff sopra una nazione a 0 danni ha sempre
    // share 0%, quindi esce già dal `return` prima di arrivare qui.)

    colorMap.set(item.countryId, color);
  });

  if (!colorMap.size) return BATTLE_NEUTRAL;

  const expr = isOriginal
    ? ['match', ['to-string', ['get', prop]]]
    : ['match', ['get', prop]];

  for (const [id, color] of colorMap) {
    expr.push(isOriginal ? id.toString() : id, color);
  }
  expr.push(BATTLE_NEUTRAL);
  return expr;
}