/* ══════════════════════════════════════════════════════════════
   WarEra+ — La scala dei colori, UNA per tutte le viste mappa
   ------------------------------------------------------------------
   Prima ogni vista aveva la sua rampa, il suo modo di dividere i valori
   e il suo gradiente ricopiato in legenda. Due guai: con la scala
   proporzionale al massimo una nazione sola (l'Algeria in Popolazione)
   prendeva il colore pieno e tutte le altre restavano uguali; e rosso e
   verde volevano dire una cosa diversa a ogni vista.

   Le regole, adesso:
   · SEI FASCE con dentro circa lo stesso numero di nazioni (o regioni).
     I confini sono arrotondati a due cifre PRIMA di colorare, così la
     legenda scrive esattamente i numeri con cui è dipinta la mappa.
   · un argomento = una tinta sola, da tenue a piena;
   · due tinte opposte SOLO dove c'è un saldo con uno zero in mezzo:
     arancio/azzurro le migrazioni, viola/oro i finanziamenti, verde/rosso
     guerra contro economia (qui i due colori hanno già un significato);
   · nel tema scuro "di più" è più chiaro, nel chiaro è più scuro: conta
     il distacco dal mare, non la tinta in assoluto.

   I valori esadecimali vengono da passi regolari di luminosità in OKLCH;
   le coppie opposte sono state controllate anche per deuteranopia e
   protanopia (per questo il verde dell'economia è più luminoso del rosso).
   ══════════════════════════════════════════════════════════════ */

import { COLORS } from './config.js';
import { state } from './state.js';

const RAMPS = {
  dark: {
    weeklyDamage: ['#632d28', '#8c352f', '#b43e37', '#da4b43', '#f7665b', '#fe978b'],
    warIntensity: ['#603212', '#834002', '#a35300', '#c36700', '#e47d02', '#fc9e47'],
    contested:    ['#5d2d49', '#823564', '#a73f80', '#ca4d9b', '#e666b4', '#fa8ecd'],
    population:   ['#204069', '#195695', '#006dc1', '#0187e2', '#20a1ff', '#73bffe'],
    production:   ['#074c31', '#00663f', '#04804f', '#069c5f', '#12b86f', '#59d38c'],
    politics:     ['#453564', '#5f438e', '#7952b8', '#9464de', '#ad7df9', '#c4a4fe'],
    playstyle: { neg: ['#508165', '#4ab67f', '#3ded9c'], zero: '#565c69', pos: ['#804039', '#b24039', '#ea3d38'] },
    migration: { neg: ['#845738', '#bd7138', '#f98f3a'], zero: '#6b7280', pos: ['#3f678c', '#448bcb', '#63b4fe'] },
    funding:   { neg: ['#6a5988', '#9274c3', '#bd97fd'], zero: '#6b7280', pos: ['#77602d', '#a77f19', '#daa400'] },
  },
  light: {
    weeklyDamage: ['#fed2cc', '#f6aba2', '#e77f75', '#ce5249', '#a52a26', '#721212'],
    warIntensity: ['#fad6c0', '#efb18a', '#df8a4b', '#bf6505', '#8b4b05', '#5d3000'],
    contested:    ['#f8d1e6', '#ecaace', '#da7fb4', '#c05296', '#982c72', '#68154c'],
    population:   ['#cae0fd', '#97c5fa', '#5fa6f0', '#1284da', '#05619f', '#014069'],
    production:   ['#c2e9d3', '#8dd3ac', '#4dba82', '#0d985d', '#017041', '#004a27'],
    politics:     ['#e2d8fc', '#c8b5f4', '#ad8ee7', '#8f66d1', '#6d41a9', '#492676'],
    playstyle: { neg: ['#a6e1bb', '#4bbe7f', '#0d8750'], zero: '#f4efe2', pos: ['#e47c72', '#ba2b28', '#76080c'] },
    migration: { neg: ['#e7b18c', '#c16e2d', '#7b3d01'], zero: '#f4efe2', pos: ['#95c3ef', '#3c8bd0', '#00528b'] },
    funding:   { neg: ['#c5b3ea', '#9372c8', '#5e3594'], zero: '#f4efe2', pos: ['#d5ba82', '#a97f05', '#664b00'] },
  },
};
const NO_DATA = { dark: '#2f333c', light: '#c9c4b4' };

const themeKey = () => (state.theme === 'light' ? 'light' : 'dark');
export const rampOf = (key) => RAMPS[themeKey()][key];
/** Chi non ha un valore: più spento di qualunque fascia, e diverso anche
 *  dallo zero delle scale a due versi. */
export const noDataColor = () => NO_DATA[themeKey()];

const tidy = (v) => Number(v.toPrecision(2));

/** Confini fra `n` gruppi grandi uguali, arrotondati e senza doppioni: con
 *  valori interi piccoli (saldi di 1 o 2 persone) escono meno fasce, non
 *  fasce vuote. */
function quantileBreaks(values, n) {
  const s = [...values].sort((a, b) => a - b);
  if (s.length < 2) return [];
  const out = [];
  for (let i = 1; i < n; i++) {
    const b = tidy(s[Math.floor((s.length * i) / n)]);
    if (b > s[0] && b <= s[s.length - 1] && b !== out[out.length - 1]) out.push(b);
  }
  return out;
}

const bandIndex = (v, breaks) => { let i = 0; while (i < breaks.length && v >= breaks[i]) i++; return i; };
/** `n` tinte ben distanziate da una rampa più lunga. */
const spread = (ramp, n) => (n <= 1 ? [ramp[Math.floor(ramp.length / 2)]]
  : Array.from({ length: n }, (_, i) => ramp[Math.round((i * (ramp.length - 1)) / (n - 1))]));

function finish(bands, indexOf, extra) {
  return {
    ...extra,
    bands,
    /** Il colore di un valore: lo stesso su mappa, legenda e pannello. */
    colorOf: (v) => (v == null || !Number.isFinite(v) ? noDataColor() : bands[indexOf(v)].color),
    /** Espressione fill-color di MapLibre. `prop`: regionId, countryId o
     *  initialCountryId. */
    expression(prop) {
      const expr = ['match', ['get', prop]];
      for (const b of bands) if (b.ids.length) expr.push(b.ids, b.color);
      if (expr.length === 2) return COLORS.DEFAULT_LAND;   // dati non ancora arrivati
      expr.push(noDataColor());
      return expr;
    },
  };
}

function fill(bands, entries, indexOf) {
  for (const [id, v] of entries) {
    const b = bands[indexOf(v)];
    b.ids.push(id);
    if (b.min == null || v < b.min) b.min = v;
    if (b.max == null || v > b.max) b.max = v;
  }
}

/** Scala a una tinta. `entries` = [[id, valore], …]; `breaks` fissi per le
 *  misure che hanno già un senso assoluto (l'affluenza). */
export function sequentialScale(key, entries, breaks = null) {
  const br = breaks || quantileBreaks(entries.map(e => e[1]), 6);
  const colors = spread(rampOf(key), br.length + 1);
  const bands = colors.map(color => ({ color, ids: [], min: null, max: null }));
  const indexOf = (v) => bandIndex(v, br);
  fill(bands, entries, indexOf);
  return finish(bands, indexOf, { breaks: br, total: entries.length, diverging: false });
}

/** Scala a due versi: tre fasce per parte e lo zero in mezzo. I confini
 *  sono gli STESSI sui due lati, quindi due colori ugualmente pieni sono
 *  due saldi ugualmente grandi. `zeroUpTo`: sotto questa distanza si conta
 *  come pari. */
export function divergingScale(key, entries, breaks = null, zeroUpTo = 0) {
  const ramp = rampOf(key);
  const br = breaks || quantileBreaks(entries.map(e => Math.abs(e[1])).filter(v => v > 0), 3);
  const arm = br.length + 1;
  const colors = [...spread(ramp.neg, arm).reverse(), ramp.zero, ...spread(ramp.pos, arm)];
  const bands = colors.map(color => ({ color, ids: [], min: null, max: null }));
  const indexOf = (v) => (Math.abs(v) <= zeroUpTo ? arm
    : v > 0 ? arm + 1 + bandIndex(v, br) : arm - 1 - bandIndex(-v, br));
  fill(bands, entries, indexOf);
  return finish(bands, indexOf, { breaks: br, total: entries.length, diverging: true, zeroBand: arm });
}
