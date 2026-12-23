/* ══════════════════════════════════════════════════════════════
   WarEra+ — Heatmap "Intensità bellica storica"
   ------------------------------------------------------------------
   Danno totale accumulato in TUTTE le battaglie risolte, per singola
   regione (stessa granularità di contestedHeatmap.js, stessa proprietà
   `regionId`). Risponde a una domanda diversa da "regioni contese": una
   regione può essere passata di mano una volta sola dopo una battaglia
   enorme, o venti volte con scaramucce da niente.

   Il dato NON è calcolabile dal browser: sta nelle 15.240 battaglie
   risolte che il server di cache ha scaricato una tantum col bootstrap
   (bootstrap-raw-battles.json). Il client si limita a leggere
   /region-history/war-intensity; se il server non è ancora aggiornato
   l'endpoint non esiste e la vista lo dice in chiaro invece di mostrare
   una mappa vuota senza spiegazione (stesso trattamento della riga
   "danno di oggi" in Alliance Overview).

   Limite dichiarato: il poll del bootstrap è disattivato di proposito
   nello scheduler del server, quindi questo totale è fermo alla sua
   istantanea iniziale — è una foto del passato, non un contatore vivo.
   ══════════════════════════════════════════════════════════════ */

import { sequentialScale } from './viewScale.js';

/** Sei fasce con circa lo stesso numero di regioni (viewScale.js): fra la
 *  prima e la mediana ci sono ordini di grandezza, e una scala proporzionale
 *  schiaccerebbe quasi tutto il mondo in una tinta sola. */
export function warIntensityScale(intensity) {
  return sequentialScale('warIntensity', Object.entries(intensity || {}).filter(([, v]) => v > 0));
}

export function getWarIntensityStats(intensity) {
  const values = Object.values(intensity || {}).filter(v => v > 0);
  if (!values.length) return { regions: 0, max: 0, total: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  return {
    regions: values.length,
    max: sorted[sorted.length - 1],
    median: sorted[Math.floor(sorted.length / 2)],
    total: values.reduce((s, v) => s + v, 0),
  };
}

/**
 * Espressione fill-color per regione. Chi non compare in `intensity` resta
 * nel colore di "nessun dato".
 * @param {Record<string, number>} intensity {regionId: valore}
 */
export function buildWarIntensityColorExpression(intensity) {
  return warIntensityScale(intensity).expression('regionId');
}

/** Le prime regioni, ognuna col colore che ha sulla mappa.
 *  @returns {{regionId:string, value:number, color:string}[]} */
export function warIntensityRankedList(intensity, limit = 8) {
  const { colorOf } = warIntensityScale(intensity);
  return Object.entries(intensity || {})
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([regionId, value]) => ({ regionId, value, color: colorOf(value) }));
}
