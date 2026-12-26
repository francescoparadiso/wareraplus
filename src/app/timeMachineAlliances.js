/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — Le alleanze di un istante, per la time machine
   -----------------------------------------------------------------------
   Il server (server/allianceHistory.js) manda il registro eventi delle
   alleanze; qui lo si rigioca all'istante dello slider. Due sistemi, uno
   dopo l'altro:

   - fino al 10 giugno 2026: alleanze BILATERALI, coppie di nazioni. Si
     rigiocano in avanti dal lancio del gioco (1° maggio 2025), quando non
     c'era nessuna alleanza;
   - dal 10 giugno 2026: alleanze a BLOCCO, col loro nome di allora. Si
     rigiocano all'indietro dall'appartenenza di oggi, perché chi fonda
     un'alleanza non riceve l'evento di ingresso (vedi il server), e sotto la
     data di nascita di un'alleanza non se ne è membri.

   ⚠️ Dopo il 10 giugno il campo `allies` delle nazioni è un fossile e qui
   non si mostra: le bilaterali valgono solo fino a `pair.until`.

   Una fetch per sessione, e solo quando si seleziona una nazione: chi apre
   la time machine senza cliccare niente non la paga. Senza server le
   sezioni non compaiono: non esiste un ripiego diretto (sarebbero ~115
   pagine di eventi da ogni browser).
   ═══════════════════════════════════════════════════════════════════════ */

import { WARERA_CACHE_BASE } from '../diplomacy/config.js';

let _dati = null;       // decodificato, oppure null se il server non l'ha
let _promessa = null;

/** Scarica (una volta) e indicizza. Risolve a true se i dati ci sono. */
export function loadAllianceHistory() {
  if (_promessa) return _promessa;
  _promessa = fetch(`${WARERA_CACHE_BASE}/alliance-history`, { signal: AbortSignal.timeout(15000) })
    .then(res => { if (!res.ok) throw new Error(`HTTP ${res.status}`); return res.json(); })
    .then(raw => { _dati = _decodifica(raw); return Boolean(_dati); })
    .catch(err => {
      console.warn('[time-machine] storia alleanze non disponibile:', err.message);
      _dati = null;
      return false;
    });
  return _promessa;
}

export function allianceHistoryReady() {
  return Boolean(_dati);
}

/** WarEra+ — gli ingressi/uscite dai BLOCCHI caduti in (from, to], per i
 *  lampi della time machine (timeMachineFlashes.js). Solo i blocchi: le
 *  bilaterali di prima del 10 giugno sono ~250 eventi al giorno, sulla
 *  mappa sarebbero una pioggia. Nome = quello che l'alleanza portava allora.
 *  [] se il registro non è (ancora) caricato. */
export function allianceEventsBetween(from, to) {
  if (!_dati) return [];
  const out = [];
  for (const e of _dati.bloc) {          // dal più recente al più vecchio
    if (e.sciolta) continue;             // uscita dedotta, non un evento del gioco
    if (e.t > to) continue;
    if (e.t <= from) break;
    const { nome, allora } = _nomiA(e.a, e.t);
    out.push({ t: e.t, kind: e.k === 'j' ? 'join' : e.k === 'x' ? 'kick' : 'leave', country: e.n, alliance: e.a, name: allora || nome || '' });
  }
  return out.reverse();
}

function _decodifica(raw) {
  const c = raw?.c;
  if (!Array.isArray(c) || !raw.bloc || !raw.pair) return null;
  const id = (i) => c[i];
  const ms = (s) => s * 1000;

  // Blocchi, dal più recente al più vecchio (si rigiocano all'indietro).
  const bloc = (raw.bloc.e || []).map(([t, k, n, a]) => ({ t: ms(t), k, n: id(n), a })).reverse();
  const now = new Map(Object.entries(raw.bloc.now || {}).map(([i, a]) => [id(Number(i)), a]));
  _scioglimenti(bloc, now);
  const created = new Map(Object.entries(raw.bloc.created || {}).map(([a, t]) => [a, ms(t)]));
  const names = new Map(Object.entries(raw.bloc.names || {}).map(([a, l]) => [a, l.map(([t, n]) => [ms(t), n])]));
  const current = new Map(Object.entries(raw.bloc.current || {}));

  // Bilaterali per nazione: ognuna ha la lista dei suoi eventi, in ordine.
  const pairsBy = new Map();
  for (const [t, k, x, y] of raw.pair.e || []) {
    const a = id(x), b = id(y);
    for (const [io, altro] of [[a, b], [b, a]]) {
      if (!pairsBy.has(io)) pairsBy.set(io, []);
      pairsBy.get(io).push([ms(t), k, altro]);
    }
  }

  return {
    bloc, now, created, names, current, pairsBy,
    blocFrom: raw.bloc.from ? ms(raw.bloc.from) : null,
    pairFrom: raw.pair.from ? ms(raw.pair.from) : null,
    pairUntil: raw.pair.until ? ms(raw.pair.until) : null,
  };
}

/* Quando un'alleanza si SCIOGLIE il gioco non scrive l'uscita di chi c'era
   dentro (non esiste un tipo di evento per questo). Rigiocando all'indietro
   quelle nazioni non risultavano mai state membri: misurato il 2026-12-26, 32
   ingressi su 330, fra cui metà della Maritime Iberian-Latina Federation per
   tre mesi. Qui si aggiunge l'uscita che manca, subito dopo l'ultimo evento
   dell'alleanza: è l'ultimo momento in cui si sa che esisteva, e la data vera
   può essere più tardi. Chi l'ha FONDATA ed è rimasto fino allo scioglimento
   non ha nessun evento, e resta fuori: il registro non lo nomina. */
function _scioglimenti(bloc, now) {
  const ultimo = new Map(), dopo = new Map(), m = new Map(now), nuove = [];
  for (const e of bloc) if (!ultimo.has(e.a)) ultimo.set(e.a, e.t);
  for (const e of bloc) {                       // dal più recente
    if (e.k === 'j') {
      if (m.get(e.n) === e.a) m.delete(e.n);
      else nuove.push({ t: Math.min(Math.max(ultimo.get(e.a), e.t) + 1, (dopo.get(e.n) ?? Infinity) - 1), k: 'l', n: e.n, a: e.a, sciolta: true });
    } else m.set(e.n, e.a);
    dopo.set(e.n, e.t);
  }
  if (nuove.length) { bloc.push(...nuove); bloc.sort((a, b) => b.t - a.t); }
}

// L'appartenenza a blocchi di un istante si ricalcola solo se cambia
// l'istante: durante il playback lo slider avanza a scatti, e fra un
// fotogramma e l'altro spesso non succede niente.
let _cacheTs = null;
let _cacheMap = null;

/** Map nazione → alleanza a blocco all'istante `ts`. */
function _blocchiA(ts) {
  if (_cacheTs === ts) return _cacheMap;
  const m = new Map(_dati.now);
  for (const e of _dati.bloc) {
    if (e.t <= ts) break;             // da qui in giù gli eventi sono già successi
    if (e.k === 'j') { if (m.get(e.n) === e.a) m.delete(e.n); }
    else m.set(e.n, e.a);             // 'l' / 'x': prima di uscire c'era
  }
  for (const [n, a] of m) if ((_dati.created.get(a) ?? 0) > ts) m.delete(n);
  _cacheTs = ts;
  _cacheMap = m;
  return m;
}

/** { nome, allora }: il nome di oggi (o l'ultimo noto, se l'alleanza non
 *  esiste più) e quello che portava in quel momento, se era un altro. I
 *  cambi di nome non sono nel registro: "allora" è il nome dell'ultimo
 *  evento prima dell'istante, non una data di cambio inventata. */
function _nomiA(allianceId, ts) {
  const lista = _dati.names.get(allianceId) || [];
  let allora = lista[0]?.[1] || null;
  for (const [t, n] of lista) { if (t <= ts) allora = n; else break; }
  const nome = _dati.current.get(allianceId) || lista[lista.length - 1]?.[1] || allora;
  // Dopo l'ULTIMO evento dell'alleanza il nome vero non si sa: può essere
  // quello dell'evento o quello di oggi, perché il cambio di nome non ha
  // data. Lì non si dice niente (si mostra il nome di oggi, e basta): oggi
  // la scheda diceva «allora si chiamava The Olive Union», che è falso.
  const dopoUltimo = lista.length && ts > lista[lista.length - 1][0];
  return { nome, allora: !dopoUltimo && allora && allora !== nome ? allora : null };
}

/**
 * Le alleanze di una nazione all'istante `ts`, nella forma del sistema in
 * vigore allora:
 *   { tipo: 'blocco', id, nome, allora, membri: [countryId…] }   (lei esclusa;
 *     `allora` = il nome di quel momento, se diverso da quello di oggi)
 *   { tipo: 'blocco', id: null }                          nessun blocco
 *   { tipo: 'bilaterale', alleati: [countryId…] }
 *   null  → dati assenti, o istante prima del lancio del gioco
 */
export function alliancesAt(countryId, ts) {
  if (!_dati) return null;
  if (_dati.blocFrom && ts >= _dati.blocFrom) {
    const m = _blocchiA(ts);
    const a = m.get(countryId) || null;
    if (!a) return { tipo: 'blocco', id: null };
    const membri = [];
    for (const [n, x] of m) if (x === a && n !== countryId) membri.push(n);
    return { tipo: 'blocco', id: a, ..._nomiA(a, ts), membri };
  }
  if (_dati.pairFrom && ts >= _dati.pairFrom) {
    const alleati = new Set();
    for (const [t, k, altro] of _dati.pairsBy.get(countryId) || []) {
      if (t > ts) break;
      if (k === 'f') alleati.add(altro); else alleati.delete(altro);
    }
    return { tipo: 'bilaterale', alleati: [...alleati] };
  }
  return null;
}

/* WarEra+ (2026-11-26) — l'alleanza a blocco di MOLTE battaglie in fila,
   per le viste "per alleanza" di Guerre e Archivio (src/battles/alliances.js).
   alliancesAt() rifà la mappa a ogni istante diverso e conta i membri a ogni
   chiamata: su ~4.000 battaglie sarebbero 4.000 ricostruzioni. Qui la mappa
   si tiene per secchi di 6 ore (≤ 360 mappe su 90 giorni): un cambio di
   alleanza dentro le stesse 6 ore della battaglia può finire dalla parte
   sbagliata, che è il prezzo accettato. Ha la SUA cache: quella di
   _blocchiA (un istante solo) è della time machine durante il playback.
     · undefined → registro assente o istante prima dei blocchi: chi chiama
       ricade sull'appartenenza di oggi;
     · null      → nessun blocco in quel momento;
     · id        → l'alleanza. */
const BLOC_BUCKET_MS = 6 * 3600 * 1000;
const _bucketMaps = new Map();

export function blocIdAt(countryId, ts) {
  if (!_dati || !_dati.blocFrom || !ts || ts < _dati.blocFrom) return undefined;
  const k = Math.floor(ts / BLOC_BUCKET_MS);
  let m = _bucketMaps.get(k);
  if (!m) { m = _blocchiA(k * BLOC_BUCKET_MS + BLOC_BUCKET_MS / 2); _bucketMaps.set(k, m); }
  return m.get(countryId) || null;
}

/** Nome dell'alleanza (quello di oggi, o l'ultimo noto se non esiste più). */
export function blocName(allianceId) {
  if (!_dati || !allianceId) return null;
  return _dati.current.get(allianceId) || _dati.names.get(allianceId)?.at(-1)?.[1] || null;
}

/* ── D'insieme, per la vista «Alleanze» della time machine ── */

/** Da quando ci sono i blocchi, e da quando a quando le coppie. */
export const allianceEras = () => (_dati ? { blocFrom: _dati.blocFrom, pairFrom: _dati.pairFrom, pairUntil: _dati.pairUntil } : null);

/** Map nazione → alleanza a `ts`: da leggere, mai da modificare. */
export const blocMapAt = ts => (_dati?.blocFrom && ts >= _dati.blocFrom ? _blocchiA(ts) : null);

/** Come si chiamava un'alleanza a `ts` (o oggi, se il registro non lo dice). */
export function blocNameAt(allianceId, ts) {
  if (!_dati) return '';
  const { nome, allora } = _nomiA(allianceId, ts);
  return allora || nome || '—';
}

/** Gli ingressi e le uscite di un'alleanza fino a `ts`, dal più recente. */
export const blocLog = (allianceId, ts) => (_dati ? _dati.bloc.filter(e => e.a === allianceId && e.t <= ts) : []);

/** Quanti alleati ha ogni nazione, nell'epoca delle coppie. */
export function pairCountsAt(ts) {
  const out = new Map();
  if (!_dati) return out;
  for (const [id, ev] of _dati.pairsBy) {
    const amici = new Set();
    for (const [t, k, altro] of ev) { if (t > ts) break; if (k === 'f') amici.add(altro); else amici.delete(altro); }
    if (amici.size) out.set(id, amici.size);
  }
  return out;
}
