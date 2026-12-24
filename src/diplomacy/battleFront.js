// battleFront.js
//
// ═══════════════════════════════════════════════════════════════════════
// WarEra+ — motore "Battle Front": prima viveva in un overlay a schermo
// intero aperto da un bottone nel tooltip battaglia (vedi git history se
// serve recuperarlo); su richiesta esplicita dell'utente ("vorrei tutto
// direttamente nel tooltip, senza aprire un'altra pagina") è stato
// trasformato in un widget MONTABILE dentro un contenitore qualsiasi.
// Dal 2026-12-24 lo monta il pannello della battaglia (battlePanel.js), che
// si iscrive ai suoi dati: vedi mountBattleFront()/unmountBattleFront().
//
// Resta DOM/CSS puro — ZERO canvas, ZERO WebGL. Il campo è una striscia
// compatta con due territori la cui larghezza segue la quota di danno di
// ciascun lato, una linea del fronte che si sposta di conseguenza, una
// linea d'origine fissa al 50%, e due manciate di "unità" (punti = fanteria,
// punti più grandi = carri) che marciano insieme al fronte. Il movimento
// del fronte/territori è affidato a `transition` CSS su `left`/`width`:
// nessun render loop per animarlo.
//
// Gli effetti "spari/esplosioni" scattano SOLO quando un poll porta un vero
// incremento di danno (vedi FX in refreshBattleData) — mai un'animazione
// ambientale. Ogni "colpo" è una coppia tracciante+impatto animata con la
// Web Animations API su un pool fisso di elementi riciclati.
//
// Dati reali: stessa pipeline di sempre — fetchBattleWallData()/
// fetchBattleWallPoll() in battleHeatmap.js (ranking + battle.getLiveBattleData
// sempre nello stesso POST batch) e battleFront/momentum.js.
// ═══════════════════════════════════════════════════════════════════════

import { fetchBattleWallData, fetchBattleWallPoll } from './battleHeatmap.js';
import { clamp } from './battleFront/helpers.js';
import { pushDamageSample, updateMomentum, getLastMomentum, getMomentumAt, resetMomentum } from './battleFront/momentum.js';

const POLL_MS = 1500;
const POLL_MAX_MS = 20000;
const POLL_FAIL_LIMIT = 4;

/* ── WarEra+ — le classifiche si scaricano al tick, non ad ogni poll ──────
   `battleRanking.getRanking` (le righe per nazione del muro) cambia SOLO
   quando scatta il tick del round e vengono assegnati i punti: ogni ~2
   minuti esatti. I danni del round invece si aggiornano in continuo, a
   eventi. Misurato campionando a 250/500/1000 ms su battaglie attive:

     · nextTickAt avanza di 119,84 s — il tick e' a 2 minuti fissi;
     · il ranking cambia nello stesso istante in cui avanza nextTickAt,
       ma il dato nuovo compare ~3,4 s DOPO l'orario dichiarato, e si
       assesta su due letture consecutive (prima un lato, poi l'altro);
     · fra un tick e l'altro e' byte-per-byte identico.

   Chiedendolo ad ogni poll erano ~80 richieste per ogni cambiamento reale.
   Ora il poll ordinario scarica il solo live — che contiene `nextTickAt`,
   quindi l'orario del prossimo tick arriva gratis — e le classifiche si
   accodano allo stesso batch solo sul primo poll dopo il tick. Nessuna
   richiesta HTTP in piu': cambia solo quante procedure porta il batch.
   ───────────────────────────────────────────────────────────────────── */
const RANKING_TICK_LAG_MS = 5000;      // margine sui 3,4 s misurati
const RANKING_FALLBACK_MS = 20000;     // se nextTickAt manca o e' incoerente
const IS_MOBILE = typeof window !== 'undefined' && Math.min(window.innerWidth, window.innerHeight) <= 760;
const FX_POOL_SIZE = IS_MOBILE ? 3 : 5;
const FX_MAX_VOLLEY = IS_MOBILE ? 2 : 3;
// Unità per lato: MIN sempre visibile (anche il lato che sta perdendo ha
// un presidio), MAX raggiunto solo dal lato che sta facendo tutto il danno.
const MIN_UNITS = 4, MAX_UNITS = IS_MOBILE ? 7 : 10;
const TANK_SHARE = 0.25; // quota di MAX_UNITS che diventa "carro" (punto grande)

// ==================== STATO DI MODULO ====================
// Un solo widget montato alla volta (un solo tooltip battaglia può essere
// pinnato per volta nell'app) — niente registro/Map di istanze multiple.
let hostEl, fieldEl, fxLayer, unitsLayer;
let hud = {};
let tracerPool = { i: -1, el: [] }, blastPool = { i: -1, el: [] };
let unitSlots = { def: [], atk: [] }; // { el, isTank, offset%, y% } generati una volta al mount
let sessionAbort = null;
function getSignal() {
  if (!sessionAbort) sessionAbort = new AbortController();
  return sessionAbort.signal;
}

let currentBattleId = null;
let pollTimer = null, pageHidden = false;
let pollFailCount = 0;
let lastGoodNations = null;
// WarEra+ (vedi RANKING_TICK_LAG_MS in testa al file): istante prima del
// quale il ranking e' certamente fermo, e id del round su cui e' calcolato.
let rankingDueAt = 0;
let rankingRoundId = null;
let prevTotalDef = null, prevTotalAtk = null, lastPollTime = 0;
let lastFrontPct = 50;
let texts = { loading: 'Loading battle front…', lost: 'Connection lost — retrying…' };
let reduceMotion = false;

// ==================== WIDGET DOM ====================
function buildWidget(host) {
  reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  host.innerHTML = `
    <style>${WIDGET_CSS}</style>
    <div class="bfm-root">
      <div class="bfm-field" id="bfm-field">
        <div class="bfm-terr-atk" id="bfm-terr-atk"></div>
        <div class="bfm-origin"></div>
        <div class="bfm-frontline" id="bfm-frontline"></div>
        <div class="bfm-units" id="bfm-units"></div>
        <div class="bfm-fx" id="bfm-fx"></div>
        <div class="bfm-status" id="bfm-status"></div>
      </div>
    </div>
  `;

  hud = {
    field: host.querySelector('#bfm-field'),
    terrAtk: host.querySelector('#bfm-terr-atk'),
    frontline: host.querySelector('#bfm-frontline'),
    status: host.querySelector('#bfm-status'),
  };

  fieldEl = hud.field;
  fxLayer = host.querySelector('#bfm-fx');
  unitsLayer = host.querySelector('#bfm-units');

  tracerPool = { i: -1, el: [] };
  blastPool = { i: -1, el: [] };
  for (let p = 0; p < FX_POOL_SIZE; p++) {
    const t = document.createElement('div'); t.className = 'bfm-tracer'; fxLayer.appendChild(t); tracerPool.el.push(t);
    const b = document.createElement('div'); b.className = 'bfm-blast'; fxLayer.appendChild(b); blastPool.el.push(b);
  }

  // Slot unità: generati UNA VOLTA per lato (offset dal fronte + y stabili
  // per tutta la vita del widget) — solo quanti sono "attivi" ad ogni render
  // vengono resi visibili, così le unità non "saltano" di posizione ad ogni
  // poll, semplicemente marciano col fronte (stesso `left` del fronte) e
  // compaiono/spariscono in coda alla formazione quando il conteggio cambia.
  unitSlots = { def: [], atk: [] };
  for (const side of ['def', 'atk']) {
    for (let i = 0; i < MAX_UNITS; i++) {
      const isTank = i >= MAX_UNITS - Math.max(1, Math.round(MAX_UNITS * TANK_SHARE));
      const el = document.createElement('div');
      el.className = 'bfm-unit' + (isTank ? ' tank' : '') + ' ' + side;
      el.style.top = (8 + Math.random() * 84) + '%';
      unitsLayer.appendChild(el);
      unitSlots[side].push({ el, isTank, offset: 3 + Math.random() * 26 });
    }
  }

  document.addEventListener('visibilitychange', onVisibilityChange, { signal: getSignal() });
}

function showStatus(mode) {
  if (!hud.status) return;
  if (mode === 'hidden') { hud.status.style.display = 'none'; return; }
  hud.status.style.display = 'flex';
  hud.status.classList.toggle('is-error', mode === 'error');
  hud.status.textContent = mode === 'error' ? texts.lost : texts.loading;
}

// ==================== FX: traccianti + impatti ====================
function nextPooled(pool) { pool.i = (pool.i + 1) % pool.el.length; return pool.el[pool.i]; }

// reduceMotion sopprime solo lo scivolamento del tracciante (il "movimento
// sostenuto" in senso stretto) — il lampo dell'impatto resta sempre visibile,
// anche in quella modalità: vedi nota in testa al file.
function fireOne(side) {
  const w = fieldEl.clientWidth, h = fieldEl.clientHeight;
  const top = 10 + Math.random() * 80;
  const intoEnemy = 8 + Math.random() * 16;
  let startPct, endPct;
  if (side === 'def') {
    startPct = clamp(lastFrontPct - (3 + Math.random() * 6), 2, 96);
    endPct = clamp(lastFrontPct + intoEnemy, 2, 96);
  } else {
    startPct = clamp(lastFrontPct + (3 + Math.random() * 6), 2, 96);
    endPct = clamp(lastFrontPct - intoEnemy, 2, 96);
  }

  {
    const tracer = nextPooled(tracerPool);
    const dxPx = (endPct - startPct) / 100 * w;
    tracer.className = 'bfm-tracer ' + side;
    tracer.style.top = (top / 100 * h) + 'px';
    tracer.style.left = (startPct / 100 * w) + 'px';
    if (tracer._anim) tracer._anim.cancel();
    // BUG FIX (segnalato dall'utente: "non si vedono traccianti su desktop").
    // Causa: con prefers-reduced-motion:reduce attivo (comune su desktop) il
    // ramo che disegnava i traccianti era saltato del tutto — restava solo il
    // lampo d'impatto. Ora il tracciante si vede SEMPRE: a moto ridotto come
    // breve lampo statico (niente scivolamento sostenuto, rispetta comunque
    // la preferenza), altrimenti con lo scivolamento pieno di prima.
    tracer._anim = reduceMotion
      ? tracer.animate([
          { opacity: 0, transform: 'scaleX(0.6)' },
          { opacity: 1, transform: 'scaleX(1)', offset: 0.3 },
          { opacity: 0, transform: 'scaleX(1)' },
        ], { duration: 360, easing: 'ease-out' })
      : tracer.animate([
          { opacity: 0, transform: 'translateX(0px) scaleX(0.4)' },
          { opacity: 1, transform: 'translateX(0px) scaleX(1)', offset: 0.16 },
          { opacity: 1, transform: `translateX(${dxPx * 0.82}px) scaleX(1)`, offset: 0.8 },
          { opacity: 0, transform: `translateX(${dxPx}px) scaleX(1)` },
        ], { duration: 420 + Math.random() * 120, easing: 'cubic-bezier(.2,.6,.4,1)' });
  }

  const blast = nextPooled(blastPool);
  blast.className = 'bfm-blast ' + side;
  blast.style.top = (top / 100 * h) + 'px';
  blast.style.left = (endPct / 100 * w) + 'px';
  if (blast._anim) blast._anim.cancel();
  const peakScale = reduceMotion ? 1.1 : 1;
  const endScale = reduceMotion ? 1.25 : 2;
  blast._anim = blast.animate([
    { opacity: 0, transform: 'scale(0.3)', offset: 0 },
    { opacity: 1, transform: `scale(${peakScale})`, offset: 0.24 },
    { opacity: 0, transform: `scale(${endScale})`, offset: 1 },
  ], { duration: 480, delay: reduceMotion ? 0 : 320, easing: 'ease-out', fill: 'backwards' });

  flashFrontline(side);
}

function flashFrontline(side) {
  const el = hud.frontline;
  if (!el) return;
  const color = side === 'def' ? 'var(--bfm-def-strong)' : 'var(--bfm-atk-strong)';
  if (el._flash) el._flash.cancel();
  el._flash = el.animate([
    { boxShadow: '0 0 10px 1px rgba(226,172,77,0.45)' },
    { boxShadow: `0 0 18px 4px ${color}`, offset: 0.3 },
    { boxShadow: '0 0 10px 1px rgba(226,172,77,0.45)' },
  ], { duration: 480, easing: 'ease-out' });
}

function spawnVolley(side, amount) {
  if (!fieldEl || !amount || amount <= 0) return;
  const n = clamp(Math.round(Math.log10(1 + amount / 1500)) + 1, 1, FX_MAX_VOLLEY);
  for (let i = 0; i < n; i++) {
    const delay = i * (90 + Math.random() * 150);
    setTimeout(() => { if (currentBattleId) fireOne(side); }, delay);
  }
}

// ==================== UNITÀ (fanteria + carri) ====================
// Conteggio per lato guidato dalla quota di danno sul totale battaglia: il
// lato che sta facendo più danno mostra una formazione più fitta. Non è una
// simulazione — è un indicatore visivo proporzionale, coerente con "chi sta
// vincendo" già mostrato dalla barra split e dal fronte.
function renderUnits(defShare) {
  const defCount = Math.round(MIN_UNITS + (MAX_UNITS - MIN_UNITS) * defShare);
  const atkCount = Math.round(MIN_UNITS + (MAX_UNITS - MIN_UNITS) * (1 - defShare));
  for (const [side, count] of [['def', defCount], ['atk', atkCount]]) {
    unitSlots[side].forEach((slot, i) => {
      const active = i < count;
      slot.el.style.opacity = active ? '1' : '0';
      if (!active) return;
      const pct = side === 'def'
        ? clamp(lastFrontPct - slot.offset, 1, 98)
        : clamp(lastFrontPct + slot.offset, 1, 98);
      slot.el.style.left = pct + '%';
    });
  }
}

// ==================== RENDER PRINCIPALE ====================
function render(totalDef, totalAtk) {
  const totalAll = totalDef + totalAtk;
  _lastShare = totalAll > 0 ? totalDef / totalAll : 0.5;
  if (!_held) placeFront(_lastShare);
}

function placeFront(defShare) {
  const frontPct = clamp(50 + (defShare - 0.5) * 130, 12, 88);
  lastFrontPct = frontPct;
  hud.terrAtk.style.left = frontPct + '%';
  hud.frontline.style.left = frontPct + '%';

  renderUnits(defShare);
}

/* ── WarEra+ 2026-12-24 — il muro è un pezzo del pannello, non più la scheda ──
   Percentuali, danni, punti, chi guida ed elenco delle nazioni li scrive
   battlePanel.js, che qui si iscrive (`onUpdate`) e riceve a ogni giro gli
   stessi numeri che muovono il muro: una fetch sola, una verità sola.
   Mentre si guarda un istante passato (replay) il muro lo comanda il
   pannello con setBattleFrontShare(quota): il poll va avanti, i numeri di
   adesso restano pronti, ma il muro non salta e non spara. */
let _onUpdate = null;
let _held = false;      // il pannello mostra un istante passato
let _lastShare = 0.5;   // quota dei difensori adesso, per tornarci

export function setBattleFrontShare(share) {
  if (!hud.terrAtk) return;
  _held = share != null;
  placeFront(_held ? share : _lastShare);
}

// ==================== FETCH + STATO BATTAGLIA ====================
/* Decide quando rifare le classifiche e riprogramma il prossimo giro.
   Chiamata SOLO dopo averle effettivamente scaricate: fra un tick e l'altro
   la scadenza non va ricalcolata, altrimenti l'avanzamento di `nextTickAt`
   osservato a meta' strada sposterebbe in avanti una fetch gia' dovuta. */
function _scheduleNextRanking(live) {
  const round = live?.round || null;
  const roundId = round?.roundId || null;

  // Round nuovo: le classifiche ripartono da zero, vanno riprese subito.
  if (roundId && rankingRoundId && roundId !== rankingRoundId) {
    rankingRoundId = roundId;
    rankingDueAt = 0;
    return;
  }
  if (roundId) rankingRoundId = roundId;

  const next = round?.nextTickAt ? new Date(round.nextTickAt).getTime() : NaN;
  rankingDueAt = Number.isFinite(next) ? next + RANKING_TICK_LAG_MS : 0;
  // `nextTickAt` gia' passato (tick appena scattato, payload non ancora
  // aggiornato) o assente: non fissare una scadenza nel passato, che
  // farebbe rifare le classifiche ad ogni poll. Riprova fra poco: al giro
  // dopo l'orario nuovo c'e', e la scadenza si assesta da sola.
  if (rankingDueAt <= Date.now()) rankingDueAt = Date.now() + RANKING_FALLBACK_MS;
}

async function refreshBattleData(battleId, isInitial) {
  let nations, live;
  // WarEra+: fuori dalla finestra del tick si scarica il solo live. Saltarle
  // presuppone pero' di avere gia' delle classifiche da riusare: se la fetch
  // iniziale e' andata storta non ce ne sono, e il poll deve richiederle a
  // prescindere dal tick (altrimenti il muro resta senza righe fino al tick
  // successivo, fino a due minuti dopo).
  const haveBaseline = !!(lastGoodNations && lastGoodNations.length);
  const withRanking = isInitial || !haveBaseline || Date.now() >= rankingDueAt;
  if (isInitial) {
    const res = await fetchBattleWallData(battleId);
    nations = res.nations; live = res.live;
  } else {
    const res = await fetchBattleWallPoll(battleId, { includeRanking: withRanking });
    // Senza classifiche nuove restano buone quelle di prima: per definizione
    // non sono cambiate, non e' un dato vecchio ripiegato per errore.
    nations = withRanking ? res.nations : lastGoodNations;
    live = res.live;
  }
  if (currentBattleId !== battleId) return;


  // Solo se il live e' arrivato: e' lui a portare `nextTickAt`. Senza, la
  // scadenza resta scaduta e il giro dopo ritenta subito, invece di
  // rimandare di RANKING_FALLBACK_MS per un problema di rete.
  if (withRanking && live) _scheduleNextRanking(live);

  // Un poll senza classifiche e' riuscito se e' arrivato il live: giudicarlo
  // su `nations` (che qui e' una copia di quelle vecchie) direbbe sempre "ok"
  // anche con la rete giu', e il muro non passerebbe mai in stato errore.
  const pollFailed = withRanking ? !(nations && nations.length) : !live;
  if (pollFailed) {
    pollFailCount++;
    if (lastGoodNations && lastGoodNations.length) {
      nations = lastGoodNations;
      if (pollFailCount >= POLL_FAIL_LIMIT) showStatus('error');
    } else {
      if (pollFailCount >= POLL_FAIL_LIMIT) showStatus('error');
      return;
    }
  } else {
    pollFailCount = 0;
    lastGoodNations = nations;
    showStatus('hidden');
  }

  const sumOf = (side) => nations.reduce((a, n) => a + (n.side === side ? n.totalDamage : 0), 0);
  const round = live?.round || null;
  const totalDef = round?.defenderDamages != null ? round.defenderDamages : sumOf('defender');
  const totalAtk = round?.attackerDamages != null ? round.attackerDamages : sumOf('attacker');

  render(totalDef, totalAtk);

  const now = performance.now();
  if (pollFailCount === 0 && prevTotalDef != null && lastPollTime > 0 && now > lastPollTime && !_held) {
    spawnVolley('def', totalDef - prevTotalDef);
    spawnVolley('atk', totalAtk - prevTotalAtk);
  }
  if (pollFailCount === 0) { prevTotalDef = totalDef; prevTotalAtk = totalAtk; lastPollTime = now; }

  if (pollFailCount === 0) {
    pushDamageSample(totalDef, totalAtk);
    updateMomentum(totalDef, totalAtk);
  }
  _onUpdate?.({ nations, round, live: live?.battle || null, totalDef, totalAtk, momentum: getLastMomentum(), momentumAt: getMomentumAt() });
}

function schedulePoll(battleId) {
  if (pollTimer) clearTimeout(pollTimer);
  const delay = Math.min(POLL_MAX_MS, POLL_MS * Math.pow(2, Math.min(pollFailCount, 3)));
  pollTimer = setTimeout(async () => {
    if (currentBattleId !== battleId) return;
    await refreshBattleData(battleId, false);
    if (currentBattleId === battleId) schedulePoll(battleId);
  }, delay);
}

function onVisibilityChange() {
  if (document.hidden) {
    pageHidden = true;
    if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
    return;
  }
  if (!pageHidden) return;
  pageHidden = false;
  if (currentBattleId) {
    if (!pollTimer) schedulePoll(currentBattleId);
  }
}

// ==================== API PUBBLICA ====================
// mountBattleFront è idempotente: se un'istanza precedente è ancora attiva
// (es. l'utente ha cliccato un'altra battaglia mentre un tooltip era già
// pinnato) la smonta da sola prima di ricostruire, così battleMarkers.js
// non deve preoccuparsi dell'ordine di chiamata.
export async function mountBattleFront(host, battleId, { onUpdate = null, labels = null } = {}) {
  if (hostEl) unmountBattleFront();
  _onUpdate = onUpdate;
  _held = false;
  if (labels) texts = labels;

  hostEl = host;
  buildWidget(host);
  resetMomentum();
  prevTotalDef = null; prevTotalAtk = null; lastPollTime = 0;
  pollFailCount = 0; lastGoodNations = null;
  rankingDueAt = 0; rankingRoundId = null;   // WarEra+: battaglia nuova, tick da riscoprire
  currentBattleId = battleId;

  showStatus('loading');
  await refreshBattleData(battleId, true);
  if (currentBattleId !== battleId) return; // smontato durante l'await

  schedulePoll(battleId);
}

export function unmountBattleFront() {
  if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
  _onUpdate = null;
  _held = false;
  pageHidden = false;
  if (sessionAbort) { sessionAbort.abort(); sessionAbort = null; }
  if (hostEl) hostEl.innerHTML = '';
  hostEl = null; fieldEl = null; fxLayer = null; unitsLayer = null;
  hud = {};
  tracerPool = { i: -1, el: [] }; blastPool = { i: -1, el: [] };
  unitSlots = { def: [], atk: [] };
  currentBattleId = null;
}

// ==================== CSS ====================
// Palette identica a prima (steel blue / ember), ma tutte le misure sono
// pensate per vivere dentro il tooltip battaglia (max ~420px di larghezza),
// non più a schermo intero.
const WIDGET_CSS = `
.bfm-root {
  /* I colori sono quelli dei due lati, uguali in tutta la battaglia:
     src/styles/battlePanel.css (e sideColors.js per la mappa). */
  --bfm-def-strong: var(--wp-def); --bfm-def-fill: var(--wp-def-fill);
  --bfm-atk-strong: var(--wp-atk); --bfm-atk-fill: var(--wp-atk-fill);
  --bfm-front: var(--wp-front);
}
.bfm-root * { box-sizing: border-box; }
/* WarEra+ (segnalato: "su desktop mancano i traccianti che ci sono su
   mobile"). Verificato dal vivo che su desktop il meccanismo funziona
   (pool creato, polling attivo, tracciante renderizzato se forzato): gli
   spari scattano solo quando il danno cresce fra due poll. Il problema è
   di LEGGIBILITÀ — il campo era alto 74px anche su desktop, con segmenti
   da 30x2px in mix-blend-mode:screen e i puntini delle unità sopra: su
   mobile lo stesso widget occupa proporzionalmente molto più schermo e
   quindi si notano. Su desktop il campo ora è più alto e traccianti/
   impatti sono più grandi e luminosi; su mobile restano com'erano, dove
   già si vedevano. */
.bfm-field { position: relative; height: ${IS_MOBILE ? 66 : 84}px; border-radius: 8px; overflow: hidden; background: var(--bfm-def-fill); }
.bfm-terr-atk { position: absolute; top: 0; right: 0; bottom: 0; left: 50%; background: var(--bfm-atk-fill); }
@media (prefers-reduced-motion: no-preference) { .bfm-terr-atk { transition: left 900ms cubic-bezier(.22,.61,.36,1); } }
.bfm-origin { position: absolute; top: 0; bottom: 0; left: 50%; width: 0; border-left: 1px dashed rgba(255,255,255,0.25); }
.bfm-frontline { position: absolute; top: 0; bottom: 0; left: 50%; width: 2px; margin-left: -1px; background: var(--bfm-front); box-shadow: 0 0 10px 1px rgba(226,172,77,0.45); }
@media (prefers-reduced-motion: no-preference) { .bfm-frontline { transition: left 900ms cubic-bezier(.22,.61,.36,1); } }
.bfm-units { position: absolute; inset: 0; }
.bfm-unit { position: absolute; top: 50%; width: 4px; height: 4px; margin: -2px 0 0 -2px; border-radius: 50%; transform: translateX(-50%); opacity: 0; }
@media (prefers-reduced-motion: no-preference) { .bfm-unit { transition: left 900ms cubic-bezier(.22,.61,.36,1), opacity 400ms; } }
.bfm-unit.def { background: var(--bfm-def-strong); }
.bfm-unit.atk { background: var(--bfm-atk-strong); }
.bfm-unit.tank { width: 8px; height: 5px; margin: -2.5px 0 0 -4px; border-radius: 1.5px; }
.bfm-fx { position: absolute; inset: 0; overflow: hidden; pointer-events: none; mix-blend-mode: screen; }
.bfm-tracer { position: absolute; height: ${IS_MOBILE ? 2 : 3}px; width: ${IS_MOBILE ? 30 : 44}px; border-radius: 2px; opacity: 0; top: 0; left: 0; transform-origin: left center; }
.bfm-tracer.def { background: linear-gradient(90deg, transparent, #eaf6ff 45%, var(--bfm-def-strong)); box-shadow: 0 0 ${IS_MOBILE ? '6px 1px' : '10px 2px'} var(--bfm-def-strong); }
.bfm-tracer.atk { background: linear-gradient(90deg, transparent, #fff2e8 45%, var(--bfm-atk-strong)); box-shadow: 0 0 ${IS_MOBILE ? '6px 1px' : '10px 2px'} var(--bfm-atk-strong); }
.bfm-blast { position: absolute; width: ${IS_MOBILE ? 16 : 22}px; height: ${IS_MOBILE ? 16 : 22}px; margin: ${IS_MOBILE ? '-8px 0 0 -8px' : '-11px 0 0 -11px'}; border-radius: 50%; opacity: 0; top: 0; left: 0; }
.bfm-blast.def { background: radial-gradient(circle, #fff 0%, var(--bfm-def-strong) 42%, transparent 72%); box-shadow: 0 0 12px 3px var(--bfm-def-strong); }
.bfm-blast.atk { background: radial-gradient(circle, #fff 0%, var(--bfm-atk-strong) 42%, transparent 72%); box-shadow: 0 0 12px 3px var(--bfm-atk-strong); }
.bfm-status {
  position: absolute; inset: 0; z-index: 2; display: flex; align-items: center; justify-content: center;
  background: rgba(5,7,10,0.72); color: #c9d4e4; font-size: 11px; letter-spacing: 0.03em;
}
.bfm-status.is-error { color: #ef9269; }

`;
