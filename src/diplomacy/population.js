import { state } from './state.js';
import { sequentialScale } from './viewScale.js';

// WarEra+: la scala è quella comune a sei fasce (viewScale.js), usata da
// mappa, legenda e classifica del pannello.
export function populationScale() {
  const entries = [];
  for (const [id, nation] of state.nationMap) {
    const pop = nation?.rankings?.countryActivePopulation?.value;
    if (typeof pop === 'number' && pop > 0) entries.push([id, pop]);
  }
  return sequentialScale('population', entries);
}

/**
 * Costruisce l'espressione per il colore delle regioni in base alla popolazione.
 * @param {boolean} isOriginal - se true, usa 'initialCountryId' invece di 'countryId'
 */
export function buildPopulationColorExpression(isOriginal = false) {
  return populationScale().expression(isOriginal ? 'initialCountryId' : 'countryId');
}

export function buildPopulationTextExpression(isOriginal = false) {
  const prop = isOriginal ? 'initialCountryId' : 'countryId';
  const entries = [];

  for (const [id, nation] of state.nationMap) {
    const pop = nation?.rankings?.countryActivePopulation?.value;
    if (typeof pop === 'number' && pop > 0) {
      entries.push([id, pop]);
    }
  }

  // Ritorna una stringa vuota (valida) se non ci sono dati
  if (!entries.length) return '';

  const expr = ['match', ['get', prop]];
  for (const [id, pop] of entries) {
    const text = pop >= 1_000_000 ? (pop / 1_000_000).toFixed(1) + 'M' : pop.toLocaleString();
    expr.push(id, text);
  }
  expr.push(''); // default
  return expr;
}