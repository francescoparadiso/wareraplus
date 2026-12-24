/* ══════════════════════════════════════════════════════════════
   WarEra+ — I colori dei due lati di una battaglia sulla mappa
   ------------------------------------------------------------------
   PERCHÉ ESISTE: aprendo una battaglia lo stesso lato aveva tre colori.
   Il Camerun, che difendeva, era ROSSO nel nome (il colore della
   nazione), AZZURRO nella barra del fronte e di nuovo rosso sulla mappa;
   chi attaccava era blu, arancio e blu. Da qui (2026-12-24) la coppia è
   una sola: AZZURRO chi difende, ARANCIO chi attacca — quella che il muro
   del fronte usava già, e lo stesso verso della sezione Battaglie e della
   vista Bonus battaglia. La leggono heatmap, frecce, replay, segnaposto,
   legenda, etichette e tooltip nazione; il CSS ha la sua copia nelle
   variabili --wp-def / --wp-atk (src/styles/battlePanel.css), più scure
   sul tema chiaro dove servono da testo.

   Azzurro e arancio, non blu e rosso: si distinguono anche per chi non
   vede il rosso, e il rosso sulla mappa resta libero per la guerra.
   ══════════════════════════════════════════════════════════════ */

export const DEFENDER_COLOR = '#6fb7f2';
export const ATTACKER_COLOR = '#ff9468';

const rgb = (hex) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

/** Da testo su fondo chiaro servono le versioni scure (4,5:1). */
export const sideInk = (side, light = false) => (light ? (side === 'attacker' ? '#b2430f' : '#1463a5') : sideColor(side));

export const sideColor = (side) => (side === 'attacker' ? ATTACKER_COLOR : DEFENDER_COLOR);

/** Il colore del lato sfumato verso `base` (0 = base, 1 = pieno): la scala
 *  della heatmap parte dal grigio della terra che non combatte, così "poco
 *  danno" si legge come poco colore e non come rosa pallido. */
export function sideTint(side, k, base = '#2a2d33') {
  const a = rgb(base), b = rgb(sideColor(side));
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * Math.min(1, Math.max(0, k)))).join(',')})`;
}
