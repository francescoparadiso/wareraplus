/* ══════════════════════════════════════════════════════════════
   WarEra+ — Time machine: lo storico delle regioni, tutto in memoria
   ------------------------------------------------------------------
   Prima ogni posizione dello slider era una richiesta al server
   (/region-history/at), fatta 180 ms dopo che ci si era fermati: durante
   il trascinamento la mappa stava ferma e poi arrivava in ritardo
   (segnalato dall'utente). Ma il server non fa altro che applicare gli
   eventi alla fotografia di partenza, e gli eventi sono già tutti qui:
   una fotografia (la genesi) + ~16 mila passaggi di mano, ~160 KB gzip,
   una volta per sessione. Verificato il 2026-12-24: 17 istanti sparsi su
   tutto lo storico, zero regioni diverse da quelle del server.

   ── IL CURSORE ─────────────────────────────────────────────────────
   Per ogni evento si sa anche DA CHI passa la regione, quindi ci si
   sposta in avanti e all'indietro toccando solo gli eventi in mezzo.
   moveTo() torna l'elenco delle regioni cambiate: chi disegna ridipinge
   quelle e basta.
   ══════════════════════════════════════════════════════════════ */

import { fetchRegionHistoryAtViaCache, fetchRegionHistoryEventsViaCache } from '../diplomacy/cacheClient.js';

export const DAY_MS = 24 * 60 * 60 * 1000;
// Riaprendo la time machine dopo un po' lo storico si riscarica: nel
// frattempo le regioni sono passate di mano davvero.
const REFRESH_MS = 10 * 60 * 1000;

let _h = null;          // { min, max, events, byRegion, from, owners, pos, perDay }
let _loadedAt = 0;
let _promise = null;

/** Scarica (o riusa) lo storico. Lancia se non c'è né server né ripiego. */
export function loadHistory() {
  if (_h && Date.now() - _loadedAt < REFRESH_MS) return Promise.resolve(_h);
  if (_promise) return _promise;
  _promise = (async () => {
    // ts=0 è prima di tutto: il server risponde con la fotografia più
    // vecchia e il suo istante (la genesi), cioè anche l'inizio dello slider.
    const [base, raw] = await Promise.all([
      fetchRegionHistoryAtViaCache(0),
      fetchRegionHistoryEventsViaCache(0, Date.now()),
    ]);
    if (!base?.regions || !Object.keys(base.regions).length || base.baseTs == null) throw new Error('storico vuoto');
    _h = _index(base, raw);
    _loadedAt = Date.now();
    return _h;
  })().finally(() => { _promise = null; });
  return _promise;
}

function _index(base, raw) {
  const min = base.baseTs, max = Date.now();
  const events = raw.filter(e => e.ts > min && e.ts <= max).sort((a, b) => a.ts - b.ts);
  const owners = { ...base.regions };
  const from = new Array(events.length);
  const byRegion = new Map();
  const perDay = new Uint16Array(Math.floor((max - min) / DAY_MS) + 1);
  events.forEach((e, i) => {
    from[i] = owners[e.regionId];
    owners[e.regionId] = e.toCountry;
    if (!byRegion.has(e.regionId)) byRegion.set(e.regionId, []);
    byRegion.get(e.regionId).push(e);
    if (from[i] !== e.toCountry) perDay[Math.floor((e.ts - min) / DAY_MS)]++;
  });
  return { min, max, base: base.regions, events, from, byRegion, perDay, owners, pos: events.length };
}

/** Quanti eventi sono successi fino a `ts` compreso. */
function _countAt(ts) {
  const ev = _h.events;
  let lo = 0, hi = ev.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (ev[mid].ts <= ts) lo = mid + 1; else hi = mid; }
  return lo;
}

/** Porta `owners` all'istante `ts`; torna l'insieme delle regioni toccate. */
export function moveTo(ts) {
  const touched = new Set();
  const target = _countAt(ts);
  const { events, from, owners } = _h;
  while (_h.pos < target) { const e = events[_h.pos++]; owners[e.regionId] = e.toCountry; touched.add(e.regionId); }
  while (_h.pos > target) { const i = --_h.pos; owners[events[i].regionId] = from[i]; touched.add(events[i].regionId); }
  return touched;
}

/** { regionId: countryId } dell'istante corrente: da leggere, mai da modificare. */
export const currentOwners = () => _h?.owners || null;
export const historyRange = () => (_h ? { min: _h.min, max: _h.max } : null);
export const eventsPerDay = () => _h?.perDay || null;

/** Quante regioni aveva ogni nazione in ciascun istante di `times` (in ordine):
 *  una passata sola su tutto lo storico, senza muovere il cursore. */
export function regionCounts(times) {
  const counts = new Map();
  const add = (id, n) => { if (id) counts.set(id, (counts.get(id) || 0) + n); };
  for (const rid in _h.base) add(_h.base[rid], 1);
  let i = 0;
  return times.map((ts) => {
    for (; i < _h.events.length && _h.events[i].ts <= ts; i++) { add(_h.from[i], -1); add(_h.events[i].toCountry, 1); }
    return new Map(counts);
  });
}

/** Il passaggio di mano dopo (dir > 0) o prima di `ts`; null agli estremi. */
export function neighbourEvent(ts, dir) {
  const ev = _h.events;
  if (dir > 0) return ev[_countAt(ts)]?.ts ?? null;
  let i = _countAt(ts) - 1;
  while (i >= 0 && ev[i].ts >= ts) i--;
  return i >= 0 ? ev[i].ts : null;
}

/** Da quando chi ha la regione a `ts` ce l'ha; la genesi se da sempre. */
export function ownedSince(regionId, ts) {
  if (!regionId || !_h) return null;
  let since = _h.min;
  for (const e of _h.byRegion.get(regionId) || []) { if (e.ts > ts) break; since = e.ts; }
  return since;
}

/** Regioni guadagnate o perse da ogni nazione fra `ts - span` e `ts`,
 *  contando solo il risultato: presa e ripresa nello stesso periodo = 0.
 *  { delta: Map<countryId, n>, changed: regioni che hanno cambiato padrone } */
export function netChange(ts, span) {
  const first = new Map();
  const end = _countAt(ts);
  for (let i = _countAt(ts - span); i < end; i++) {
    const id = _h.events[i].regionId;
    if (!first.has(id)) first.set(id, _h.from[i]);
  }
  const delta = new Map();
  let changed = 0;
  for (const [id, before] of first) {
    const now = _h.owners[id];
    if (now === before) continue;
    changed++;
    if (before) delta.set(before, (delta.get(before) || 0) - 1);
    if (now) delta.set(now, (delta.get(now) || 0) + 1);
  }
  return { delta, changed };
}
