/* ══════════════════════════════════════════════════════════════
   WarEra+ — Heatmap "Regioni contese" (volatilità storica)
   ------------------------------------------------------------------
   Quante volte OGNI SINGOLA REGIONE ha cambiato padrone da inizio gioco.
   È la prima heatmap del progetto che NON colora per nazione: le altre
   (population.js, weeklyDamage.js) partono da un numero per paese e
   fanno `['match', ['get','countryId'], ...]`, qui invece regioni della
   stessa nazione possono avere storie completamente diverse — un fronte
   passato di mano quindici volte accanto a un entroterra mai toccato.
   La proprietà giusta è `regionId`, presente nelle feature di
   topoData.objects.regions (verificata sul dato reale, insieme a
   countryId/initialCountryId).

   Il dato di partenza è lo stesso storico che alimenta la time machine
   (eventi {ts, regionId, fromCountry, toCountry}): il conteggio non
   dipende dalla mappa attuale, quindi vale identico in vista "Attuale" e
   "Originale" — nessun ramo isOriginal come nelle heatmap per nazione.
   ══════════════════════════════════════════════════════════════ */

import { sequentialScale } from './viewScale.js';

/** Sei fasce con circa lo stesso numero di regioni (viewScale.js): fra la
 *  prima e la mediana ci sono ordini di grandezza, e una scala proporzionale
 *  schiaccerebbe quasi tutto il mondo in una tinta sola. */
export function contestedScale(counts) {
  return sequentialScale('contested', Object.entries(counts || {}).filter(([, v]) => v > 0));
}

/** Statistiche per la legenda: quante regioni con almeno un passaggio,
 *  massimo e totale dei trasferimenti. */
export function getContestedStats(counts) {
  const values = Object.values(counts || {}).filter(c => c > 0);
  if (!values.length) return { regions: 0, max: 0, total: 0 };
  const sorted = [...values].sort((a, b) => a - b);
  return {
    regions: values.length,
    max: sorted[sorted.length - 1],
    median: sorted[Math.floor(sorted.length / 2)],
    total: values.reduce((s, c) => s + c, 0),
  };
}

/**
 * Espressione fill-color per regione. Chi non compare in `counts` resta
 * nel colore di "nessun dato".
 * @param {Record<string, number>} counts {regionId: valore}
 */
export function buildContestedColorExpression(counts) {
  return contestedScale(counts).expression('regionId');
}

/** Le prime regioni, ognuna col colore che ha sulla mappa.
 *  @returns {{regionId:string, value:number, color:string}[]} */
export function contestedRankedList(counts, limit = 8) {
  const { colorOf } = contestedScale(counts);
  return Object.entries(counts || {})
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([regionId, value]) => ({ regionId, value, color: colorOf(value) }));
}
