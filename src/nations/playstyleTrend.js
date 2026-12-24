/* ══════════════════════════════════════════════════════════════
   WarEra+ — giocatori guerra / economia nel tempo (nazione e alleanza)
   ------------------------------------------------------------------
   La ciambella della scheda dice quanti cittadini stanno sulla guerra e
   quanti sull'economia ADESSO; il pannello nazione della mappa dice di
   quanto sono cambiati da ieri. Qui c'è la curva intera: come si sono mossi
   i due numeri (e, spegnibili, ibridi e senza punti) nelle ultime 24 ore,
   fino a 90 giorni. Risponde a «questa nazione si sta mobilitando?», che il
   solo istante non può dire.

   Qui c'è solo la LETTURA dello storico; il disegno, uno per la scheda
   nazione e per quella dell'alleanza, è in playstyleOverview.js.

   ZERO LAVORO NUOVO LATO SERVER: il dato è lo storico che il cache-server
   già salva ad ogni giro (`/mu-playstyle-history`, vedi
   appendPlaystyleHistory in server/warera-cache-server.js) e che il
   pannello della mappa già legge per il "da ieri". Una richiesta, qualche
   KB per nazione (per un'alleanza, una richiesta ogni 60 nazioni).

   ── COME SI LEGGE LO STORICO ─────────────────────────────────────
   Il server scrive una riga SOLO quando i numeri di una nazione cambiano
   (delta encoding): fra due righe il valore non si è mosso. Quindi la serie
   è a SCALINI — il valore in vigore a un istante è quello dell'ultima riga
   precedente — e si disegna a scalini, non con segmenti obliqui che
   inventerebbero valori intermedi. Per lo stesso motivo il valore all'inizio
   di una finestra è quello dell'ultima riga PRIMA dell'inizio: per questo si
   scarica sempre l'intera ritenzione (90 giorni) e si ritaglia qui, invece
   di chiedere al server solo la finestra scelta — che taglierebbe proprio la
   riga che serve.

   ── LA SOMMA DI UN'ALLEANZA ──────────────────────────────────────
   Le serie delle nazioni hanno righe in istanti diversi: la somma a un
   istante è, per ogni nazione, il valore dell'ultima sua riga fino a lì.
   ⚠️ Una nazione che non ha ancora righe all'inizio (il server potava anche
   la riga PRIMA del taglio, prima del 2026-10-29: una nazione che cambia di
   rado partiva "da dopo") viene riempita all'indietro col suo primo valore
   noto — sbagliato al più di una variazione, mentre uno zero sbaglierebbe
   di centinaia e farebbe comparire le nazioni una alla volta come salti che
   nel gioco non sono mai avvenuti. Quando succede lo dice una nota sotto il
   grafico (`trendGroupFill`).

   ⚠️ Cosa il grafico NON deve far credere:
     · prima della prima riga di quella nazione non si sa niente. La linea
       parte lì e una fascia lo dichiara; un tratto a zero a sinistra si
       leggerebbe come «non c'era nessuno».
     · i conteggi sono dei cittadini di cui il server ha già letto le
       abilità (`known`). Quando il server allarga la copertura il numero
       sale anche se nessuno ha cambiato stile: la nota sotto il grafico lo
       dice, e il tooltip riporta `known` accanto ai gruppi.
     · l'asse y NON parte da zero: una nazione con 800 economisti che ne
       guadagna 5 sarebbe una retta piatta. Le etichette dell'asse dicono
       sempre da dove parte.

   SVG scritto a mano come il resto della vista (damageCurves.js,
   levelPlaystyle.js): niente Chart.js, che nel bundle esiste solo per
   Political. Riusa le classi già tarate del grafico livelli e delle curve
   del danno (carta, selettore, legenda, tooltip) invece di clonarle — per
   questo importa nations.css anche quando lo monta la pagina alleanza.
   ══════════════════════════════════════════════════════════════ */

import '../styles/nations.css';
import { natT } from './i18n.js';

const HOUR_MS = 3600 * 1000;
// 90 giorni = PLAYSTYLE_HISTORY_RETENTION_MS del server (30 fino al
// 2026-10-29): oltre non c'è altro. Un server non ancora rideployato ne tiene
// ancora 30, e la fascia di copertura lo dichiara.
export const RANGES = [24, 72, 7 * 24, 14 * 24, 30 * 24, 90 * 24];
const MAX_HOURS = RANGES[RANGES.length - 1];
const RANGE_KEY = 'we_nat_pstrend_hours';

export const rangeLabel = (h) => (h > 72 ? `${h / 24}${natT('curveDayShort')}` : `${h}${natT('curveHourShort')}`);

/* ── La finestra scelta (nazioni e alleanze) ───────────────────── */
let _hours = (() => {
  try {
    const v = Number(localStorage.getItem(RANGE_KEY));
    return RANGES.includes(v) ? v : 7 * 24;
  } catch { return 7 * 24; }
})();
/** La finestra scelta: una preferenza sola per scheda nazione e alleanza. */
export const trendHours = () => _hours;
export function setTrendHours(h) { _hours = h; persist(RANGE_KEY, String(h)); }

function persist(key, value) {
  try { localStorage.setItem(key, value); } catch { /* storage negato */ }
}

export const since = () => Date.now() - MAX_HOURS * HOUR_MS - HOUR_MS;

/** Righe [ts, war, eco, mixed, undecided, known, leveling] → oggetti, in ordine. */
export function toRows(raw) {
  return (raw || [])
    .filter(r => Array.isArray(r) && Number.isFinite(r[0]))
    .map(r => ({ t: r[0], war: r[1] || 0, eco: r[2] || 0, mixed: r[3] || 0, undecided: r[4] || 0, known: r[5] || 0,
      ...(r[6] == null ? null : { leveling: r[6], all: r[5] + r[4] + r[6] }) }))
    .sort((a, b) => a.t - b.t);
}

/** Somma le serie di più nazioni ({ countryId: righe grezze }). Vedi la
 *  testata: per ogni nazione vale l'ultima riga fino all'istante, e prima
 *  della sua prima riga il suo primo valore noto. `filled` = almeno una
 *  nazione è stata riempita per più di un'ora. */
export function mergeSeries(byCountry) {
  const lists = Object.values(byCountry || {}).map(toRows).filter(l => l.length);
  if (!lists.length) return { rows: [], filled: false };
  const times = [...new Set(lists.flatMap(l => l.map(r => r.t)))].sort((a, b) => a - b);
  const t0 = times[0];
  const filled = lists.some(l => l[0].t - t0 > HOUR_MS);
  const idx = lists.map(() => 0);
  const keys = ['war', 'eco', 'mixed', 'undecided', 'known', ...(lists.some(l => l[0].leveling != null) ? ['leveling', 'all'] : [])];
  const cur = lists.map(l => l[0]);                // all'indietro: il primo valore noto
  const rows = times.map(t => {
    const sum = { t, ...Object.fromEntries(keys.map(k => [k, 0])) };
    lists.forEach((l, i) => {
      while (idx[i] < l.length && l[idx[i]].t <= t) cur[i] = l[idx[i]++];
      for (const k of keys) sum[k] += cur[i][k] || 0;
    });
    return sum;
  });
  return { rows, filled };
}

/* ── Serie della finestra ──────────────────────────────────────── */

/** I punti a scalini della finestra scelta: il valore in vigore all'inizio
 *  (l'ultima riga prima), le righe dentro la finestra, e un punto finale a
 *  «adesso» col valore ancora in vigore. `at` è l'ora della riga vera (il
 *  punto iniziale ha `t` = inizio finestra); `partial` = prima della prima
 *  riga non si sa niente. */
export function windowPoints(inst) {
  const rows = inst.rows;
  const now = Date.now();
  const t0 = now - _hours * HOUR_MS;
  let before = null;
  for (const r of rows) { if (r.t <= t0) before = r; else break; }
  const pts = [];
  if (before) pts.push({ ...before, t: t0, at: before.t, partial: false });
  for (const r of rows) if (r.t > t0 && r.t <= now) pts.push({ ...r, at: r.t, partial: false });
  if (!pts.length) pts.push({ ...rows[rows.length - 1], at: rows[rows.length - 1].t, partial: false });
  if (!before) pts[0].partial = true;
  pts.push({ ...pts[pts.length - 1], t: now, end: true });
  return pts;
}

const lang = () => document.documentElement.lang || undefined;
export const fmtDate = (ms) => new Date(ms).toLocaleDateString(lang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
