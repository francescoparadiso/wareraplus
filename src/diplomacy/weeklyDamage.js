import { state } from './state.js';
import { sequentialScale } from './viewScale.js';

// WarEra+: scala comune a sei fasce, vedi viewScale.js.
export function weeklyDamageScale() {
  const entries = [];
  for (const [id, nation] of state.nationMap) {
    const dmg = nation?.rankings?.weeklyCountryDamages?.value;
    if (typeof dmg === 'number' && dmg >= 0) entries.push([id, dmg]);
  }
  return sequentialScale('weeklyDamage', entries);
}

/**
 * Costruisce l'espressione per il colore delle regioni in base ai danni settimanali.
 * @param {boolean} isOriginal - se true, usa 'initialCountryId' invece di 'countryId'
 */
export function buildWeeklyDamageColorExpression(isOriginal = false) {
  return weeklyDamageScale().expression(isOriginal ? 'initialCountryId' : 'countryId');
}

/**
 * Costruisce l'espressione per il testo delle etichette (non più usata, ma mantenuta per coerenza).
 * @param {boolean} isOriginal - se true, usa 'initialCountryId' invece di 'countryId'
 */
export function buildWeeklyDamageTextExpression(isOriginal = false) {
  const prop = isOriginal ? 'initialCountryId' : 'countryId';
  const entries = [];
  for (const [id, nation] of state.nationMap) {
    const dmg = nation?.rankings?.weeklyCountryDamages?.value;
    if (typeof dmg === 'number' && dmg >= 0) {
      const text = dmg >= 1e6 ? (dmg / 1e6).toFixed(1) + 'M' :
                   dmg >= 1e3 ? (dmg / 1e3).toFixed(1) + 'K' :
                   String(dmg);
      entries.push([id, text]);
    }
  }

  if (!entries.length) return '';

  const expr = ['match', ['get', prop]];
  for (const [id, text] of entries) expr.push(id, text);
  expr.push('');
  return expr;
}