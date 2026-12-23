/* ══════════════════════════════════════════════════════════════
   WarEra+ — La scala dei colori, UNA per tutte le viste mappa
   ------------------------------------------------------------------
   Prima ogni vista aveva la sua rampa, il suo modo di dividere i valori
   e il suo gradiente ricopiato in legenda. Due guai: con la scala
   proporzionale al massimo una nazione sola (l'Algeria in Popolazione)
   prendeva il colore pieno e tutte le altre restavano uguali; e rosso e
   verde volevano dire una cosa diversa a ogni vista.

   Le regole, adesso:
   · OTTO FASCE. Le prime quattro hanno dentro circa lo stesso numero di
     nazioni (o regioni), così si distinguono anche le piccole. Il quinto
     più alto si divide invece in quattro fasce per RAPPORTO fra i valori:
     con le sole fasce uguali l'ultima teneva insieme 136 e 2.700
     giocatori, tutti dello stesso colore (segnalato il 2026-12-23).
     I confini sono arrotondati a due cifre PRIMA di colorare, così la
     legenda scrive esattamente i numeri con cui è dipinta la mappa.
   · un argomento = una tinta sola, da tenue a piena; solo in cima la tinta
     scivola un po' (il rosso verso l'arancio), per staccare le fasce alte;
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
    weeklyDamage: ['#662f30', '#8a3637', '#af3d35', '#d24828', '#f0631b', '#fe8b3a', '#ffba7c', '#fee8ca'],
    warIntensity: ['#65331b', '#873d0e', '#a24e00', '#b86500', '#cf8107', '#e49f11', '#f1c551', '#f9eda7'],
    contested:    ['#5c3153', '#7b396e', '#9c4088', '#be49a0', '#df5db7', '#f67dc9', '#ffaed9', '#fee2ee'],
    population:   ['#2a416d', '#2c5494', '#1b69bc', '#0182d4', '#01a0e6', '#0cbef7', '#5eddfe', '#bbf8ff'],
    production:   ['#004f38', '#076546', '#087d4f', '#01964f', '#29b243', '#75c654', '#afdc75', '#e5f4af'],
    politics:     ['#453564', '#5f438e', '#7952b8', '#9464de', '#ad7df9', '#c4a4fe'],
    playstyle: {
      neg: ['#577b69', '#5ba07b', '#56c888', '#5bef93', '#baffc7'], zero: '#565c69',
      pos: ['#733a35', '#9e4238', '#cb4838', '#f05941', '#fa8f78'],
    },
    migration: {
      neg: ['#76513c', '#9f6533', '#cc7e00', '#eaa52a', '#f9d68c'], zero: '#6b7280',
      pos: ['#445c7c', '#3c7aab', '#0c9eda', '#00c6fa', '#98eafe'],
    },
    funding: {
      neg: ['#5d5479', '#7c67a7', '#a479dd', '#cc9afd', '#e9ceff'], zero: '#6b7280',
      pos: ['#6d5732', '#8f6f23', '#b28d04', '#d2b223', '#eadd8e'],
    },
  },
  light: {
    weeklyDamage: ['#fedcd0', '#fdbca9', '#f49885', '#e47162', '#c74b46', '#a32c33', '#751423', '#460915'],
    warIntensity: ['#f7e1c4', '#f0c594', '#e6a560', '#d68122', '#b66100', '#8f4704', '#672c01', '#411400'],
    contested:    ['#fdd9e9', '#f6b9d8', '#e896c6', '#d371b2', '#b44e9a', '#90327e', '#651d5d', '#3a0f38'],
    population:   ['#c6ecfb', '#97d8f8', '#63c0f3', '#29a2e8', '#067fcc', '#055fa8', '#003d82', '#09214f'],
    production:   ['#d8ecce', '#b3dba9', '#87c784', '#50b062', '#00934a', '#017041', '#014d31', '#012c1d'],
    politics:     ['#e2d8fc', '#c8b5f4', '#ad8ee7', '#8f66d1', '#6d41a9', '#492676'],
    playstyle: {
      neg: ['#b8e4c7', '#87d1a3', '#47bb7c', '#1c9b5e', '#047745'], zero: '#f4efe2',
      pos: ['#eca198', '#de7065', '#c53732', '#941617', '#5f0608'],
    },
    migration: {
      neg: ['#e8c2a3', '#d79867', '#c26820', '#944304', '#5f2200'], zero: '#f4efe2',
      pos: ['#abcff0', '#73ade4', '#3587d3', '#005eac', '#02376f'],
    },
    funding: {
      neg: ['#d0c2ed', '#b09ade', '#8d6ecc', '#6746a7', '#3d286a'], zero: '#f4efe2',
      pos: ['#dbc99e', '#c4a35a', '#a67b05', '#795702', '#4b3301'],
    },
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

/** I confini: `low` gruppi grandi uguali, poi quello che resta in cima
 *  (una quota 1/(low+1)) diviso in `high` fasce per rapporto costante. Una
 *  fascia in cui non cadrebbe nessuno si salta. */
function scaleBreaks(values, low, high) {
  const s = [...values].sort((a, b) => a - b);
  const out = quantileBreaks(s, low + 1);
  const from = out[out.length - 1], max = s[s.length - 1];
  if (!(from > 0) || !(max > from)) return out;
  const step = (max / from) ** (1 / high);
  for (let i = 1; i < high; i++) {
    const b = tidy(from * step ** i), prev = out[out.length - 1];
    if (b > prev && b <= max && s.some(v => v >= prev && v < b)) out.push(b);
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
  const br = breaks || scaleBreaks(entries.map(e => e[1]), 4, 4);
  const colors = spread(rampOf(key), br.length + 1);
  const bands = colors.map(color => ({ color, ids: [], min: null, max: null }));
  const indexOf = (v) => bandIndex(v, br);
  fill(bands, entries, indexOf);
  return finish(bands, indexOf, { breaks: br, total: entries.length, diverging: false });
}

/** Scala a due versi: cinque fasce per parte e lo zero in mezzo. I confini
 *  sono gli STESSI sui due lati, quindi due colori ugualmente pieni sono
 *  due saldi ugualmente grandi. `zeroUpTo`: sotto questa distanza si conta
 *  come pari. */
export function divergingScale(key, entries, breaks = null, zeroUpTo = 0) {
  const ramp = rampOf(key);
  const br = breaks || scaleBreaks(entries.map(e => Math.abs(e[1])).filter(v => v > 0), 2, 3);
  const arm = br.length + 1;
  const colors = [...spread(ramp.neg, arm).reverse(), ramp.zero, ...spread(ramp.pos, arm)];
  const bands = colors.map(color => ({ color, ids: [], min: null, max: null }));
  const indexOf = (v) => (Math.abs(v) <= zeroUpTo ? arm
    : v > 0 ? arm + 1 + bandIndex(v, br) : arm - 1 - bandIndex(-v, br));
  fill(bands, entries, indexOf);
  return finish(bands, indexOf, { breaks: br, total: entries.length, diverging: true, zeroBand: arm });
}
