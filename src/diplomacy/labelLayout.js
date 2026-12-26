/* ══════════════════════════════════════════════════════════════
   WarEra+ — quali nomi si vedono sulla mappa, e dove
   (src/diplomacy/labelLayout.js, dal 2026-12-23)
   ══════════════════════════════════════════════════════════════
   Prima la scelta si rifaceva a ogni fotogramma dentro drawLabels, con un
   riquadro che contava solo il testo: la bandiera ne restava fuori, quindi
   in Europa e in Medio Oriente i nomi si montavano addosso. E chi restava
   visibile lo decideva la grandezza della capitale, anche in una vista
   dove conta altro.

   Qui la scelta è una sola per tutto il mondo e per ogni quarto di zoom:

   1. PRIMA CHI CONTA in quella vista (labelView): il saldo più forte in
      Migrazioni e Finanziamenti, chi vota in Elezioni, la nazione scelta e
      chi ha rapporti con lei in Diplomazia. Chi non c'entra passa dopo, in
      sordina. Avvicinandosi c'è posto anche per gli altri.
   2. UNA NAZIONE, UN NOME: i territori staccati (l'Egitto ne ha tre) hanno
      il loro solo se avanza spazio, senza numero: il totale della nazione
      ripetuto tre volte sembrava la somma di tre cose.
   3. Il riquadro è quello VERO (bandiera + nome + numero), e il nome si
      scosta di poco se così libera un altro nome o un punto battaglia.

   Lavora in pixel di mondo (Mercatore × zoom) e non di schermo: trascinando
   la mappa non cambia niente, quindi i nomi non lampeggiano ai bordi e il
   fotogramma costa solo il disegno. Dentro lo stesso quarto di zoom i punti
   possono solo allontanarsi, quindi ciò che non si tocca non si toccherà.
   Il disegno e la dissolvenza stanno in labels.js.
   ══════════════════════════════════════════════════════════════ */

import { state } from './state.js';
import { productionInfo } from './productionHeatmap.js';
import { mig, migrationView, migrationValue, focusFlows } from './migrationFlows.js';
import { fund, fundingAgg, fundingFocus } from './fundingFlows.js';
import { openElectionRows, turnoutByCountry } from './politicsHeatmap.js';
import { getRelationKey, getAllianceAllies, getEnemyAllies } from './diplomacy.js';
import { shortNum } from './viewLegend.js';

const signed = (n) => (n > 0 ? '+' : '') + shortNum(n);
const pop = (n) => n?.rankings?.countryActivePopulation?.value || 0;

// ══════════════════ CHI CONTA IN QUESTA VISTA ══════════════════

/** Fino a che punto una nazione resta in primo piano. */
const TOP = 0, MAIN = 1, REST = 2;

/**
 * La vista di adesso, detta in tre domande su una nazione:
 *   tier(id)  → TOP | MAIN | REST (REST = in sordina)
 *   value(id) → più alto, più importante; null = conta la grandezza
 *   text(id)  → il numero sotto il nome, o null
 */
function labelView() {
  const mode = state.coloringMode;
  const nation = (id) => state.nationMap.get(id);
  const plain = { tier: () => MAIN, value: () => null, text: () => null };

  // WarEra+: nel passato contano la nazione selezionata e chi quel giorno
  // aveva rapporti con lei; senza selezione, la grandezza.
  if (state.timeMachineActive) {
    const f = state.timeMachineFocus;
    return f ? { ...plain, tier: (id) => (id === f.self ? TOP : f.near.has(id) ? MAIN : REST) } : plain;
  }

  if (mode === 'population') {
    return { ...plain, value: (id) => pop(nation(id)), text: (id) => (pop(nation(id)) > 0 ? pop(nation(id)).toLocaleString() : null) };
  }
  if (mode === 'weeklyDamage') {
    const dmg = (id) => nation(id)?.rankings?.weeklyCountryDamages?.value;
    return { ...plain, value: (id) => dmg(id) ?? -1, text: (id) => (typeof dmg(id) === 'number' && dmg(id) >= 0 ? shortNum(dmg(id)) : null) };
  }
  if (mode === 'production') {
    // Il TOTALE (risorse + etica del partito al governo), lo stesso numero di
    // mappa, legenda e pannello. Dalla v0.27 è la rendita al giorno.
    const info = (id) => { const n = nation(id); return n ? productionInfo(n) : null; };
    return {
      ...plain,
      value: (id) => info(id)?.bonus ?? -1,
      text: (id) => {
        const i = info(id);
        if (!(i?.bonus > 0)) return null;
        return i.revenue ? shortNum(i.bonus) : `+${i.bonus % 1 ? i.bonus.toFixed(1) : i.bonus}%`;
      },
    };
  }
  if (mode === 'migration' || mode === 'funding') {
    const isMig = mode === 'migration';
    const countries = (isMig ? migrationView() : fundingAgg())?.countries;
    if (!countries) return plain;
    const focus = (isMig ? mig() : fund()).focus;
    if (focus) {
      // Coi partner accesi i numeri stanno già sulle frecce e nel pannello.
      const f = isMig ? focusFlows(focus) : fundingFocus(focus);
      const near = new Set([...f.in, ...f.out].map(r => r.id));
      return { ...plain, tier: (id) => (id === focus ? TOP : near.has(id) ? MAIN : REST) };
    }
    const val = (id) => (isMig ? migrationValue(countries[id]) : countries[id]?.net) ?? null;
    return {
      tier: (id) => (val(id) ? MAIN : REST),
      value: (id) => Math.abs(val(id) || 0),
      text: (id) => (val(id) ? signed(val(id)) : null),
    };
  }
  if (mode === 'politics') {
    const open = new Set(openElectionRows().map(r => r.countryId));
    if (!open.size) return plain;
    const turnouts = turnoutByCountry();
    return {
      tier: (id) => (turnouts.has(id) ? TOP : open.has(id) ? MAIN : REST),
      value: (id) => turnouts.get(id) ?? null,
      text: (id) => (turnouts.get(id) != null ? `${Math.round(turnouts.get(id) * 100)}%` : null),
    };
  }
  if (mode === 'battleHeatmap') {
    // Qui i nomi sono già solo quelli di chi ha combattuto (`only`): davanti
    // chi ha fatto più danno, o ha il bonus più alto.
    const bonus = state.bonusHeatmap ? state.battleBonusMap?.values : null;
    const dmg = new Map((state.battleHeatmapData?.nations || []).map(n => [n.countryId, n.totalDamage]));
    return { ...plain, value: (id) => (bonus ? bonus.get(id)?.v : dmg.get(id)) ?? null };
  }
  if (mode === 'playstyle') return { ...plain, value: (id) => pop(nation(id)) };
  if (mode === 'diplomacy' && state.selectedCountryId) {
    const sel = state.selectedCountryId;
    const wars = nation(sel)?.warsWith || [];
    const allies = getAllianceAllies(sel), enemies = getEnemyAllies(sel);
    return { ...plain, tier: (id) => {
      const k = getRelationKey(id, wars, allies, enemies);
      return k === 'selected' ? TOP : k === 'neutral' ? REST : MAIN;
    } };
  }
  return plain;
}

/** Il ruolo di una nazione nella vista di adesso: 0 davanti, 1 normale, 2 in sordina. */
export const labelRank = () => labelView().tier;

// ══════════════════ MISURE ══════════════════

/** Il nome su una riga o su due: «UNITED STATES» in due righe occupa metà
 *  larghezza e lascia posto ai vicini. Il gioco lo manda già spezzato con
 *  un a capo; le etichette della mappa originale no. */
export function nameLines(name) {
  const words = String(name || '').toUpperCase().split(/\s+/).filter(Boolean);
  const whole = words.join(' ');
  if (words.length < 2 || whole.length <= 9) return [whole];
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    const w = Math.max(a.length, b.length);
    if (!best || w < best.w) best = { w, lines: [a, b] };
  }
  return best.lines;
}

/** Le misure di un'etichetta a uno zoom: font, bandiera, blocco intero. */
export function labelMetrics(props, zoom, text, { mobile, nameFont, measure }) {
  const k = mobile ? 0.68 : 1;
  const scale = zoom < 2.5 ? 1.4 : zoom < 3 ? 1.3 : zoom < 4 ? 1.2 : zoom < 5 ? 1.0 : 0.9;
  const size = Math.round((props.textSize || 10) * scale * k);
  const font = nameFont(size);
  const lines = nameLines(props.countryName);
  const lineH = size + 1;
  const f = zoom < 3 ? 1.5 : zoom < 4 ? 1.3 : zoom < 5 ? 1.1 : 1.0;
  const flagW = Math.round(16 * f * k), flagH = Math.round(11 * f * k);
  const numSize = text ? Math.max(9, Math.round(size * 0.95)) : 0;
  const numFont = text ? `bold ${numSize}px "JetBrains Mono", monospace` : '';
  const w = Math.max(flagW, ...lines.map(l => measure(l, font)), text ? measure(text, numFont) : 0);
  // Il punto della nazione cade al centro di bandiera + nome; il numero pende
  // sotto, come prima.
  const top = -(flagH + 2 + lines.length * lineH) / 2;
  const h = flagH + 2 + lines.length * lineH + (text ? numSize + 1 : 0);
  return { size, font, lines, lineH, flagW, flagH, text, numSize, numFont, w, h, top };
}

// ══════════════════ SCELTA ══════════════════

const RAD = Math.PI / 180;
function worldPoint([lng, lat], size, sin, cos) {
  const x = (lng + 180) / 360 * size;
  const s = Math.sin(Math.max(-85, Math.min(85, lat)) * RAD);
  const y = (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * size;
  return { x: x * cos - y * sin, y: x * sin + y * cos };
}

const hit = (a, b) => !(b.x0 > a.x1 || b.x1 < a.x0 || b.y0 > a.y1 || b.y1 < a.y0);

/** Il quarto di zoom a cui vale una scelta. */
export const zoomStep = (zoom) => Math.floor(zoom * 4 + 1e-6) / 4;

/**
 * @param labels  state.labelsData o originalLabelsData
 * @param opts    { zoom (già a quarti), bearing, only: Set|null, mobile, nameFont, measure }
 * @returns [{ key, label, m, dx, dy, dim }] dal più importante
 */
export function layoutLabels(labels, opts) {
  const { zoom, bearing = 0, only = null, mobile } = opts;
  const view = labelView();
  const size = 512 * 2 ** zoom;
  const sin = Math.sin(-bearing * RAD), cos = Math.cos(-bearing * RAD);

  // Il territorio principale di ogni nazione: quello di casa (l'etichetta che
  // cade nei suoi confini originali), altrimenti l'etichetta più grande.
  const main = new Map();
  const home = new Map((state.originalLabelsData || []).map(l => [l.properties.countryId, l.coordinates]));
  const isHome = (l) => home.get(l.properties.countryId) === l.coordinates;
  labels.forEach((l) => {
    const p = l.properties, cur = main.get(p.countryId);
    if (!cur || (!isHome(cur) && (isHome(l) || (p.flagSize || 0) > (cur.properties.flagSize || 0)))) main.set(p.countryId, l);
  });

  const items = [];
  labels.forEach((label, i) => {
    const p = label.properties;
    if (!label.coordinates || !p.countryId || (only && !only.has(p.countryId))) return;
    items.push({
      key: label.key || `${p.countryId}:${i}`, label, id: p.countryId,
      extra: main.get(p.countryId) !== label,
      tier: view.tier(p.countryId), value: view.value(p.countryId),
      flag: p.flagSize || 0, pop: pop(state.nationMap.get(p.countryId)),
    });
  });
  // I territori staccati per ultimi; poi il ruolo nella vista, il valore, la
  // grandezza della capitale e, a parità, la popolazione.
  items.sort((a, b) => (a.extra - b.extra) || (a.tier - b.tier)
    || ((b.value ?? -1) - (a.value ?? -1)) || (b.flag - a.flag) || (b.pop - a.pop));

  // Da lontano i nomi hanno bisogno di più aria: sono tanti e il mondo è piccolo.
  const gap = (zoom < 2.5 ? 7 : zoom < 3.5 ? 5 : zoom < 5 ? 3 : 2) * (mobile ? 0.6 : 1);
  // Con una battaglia aperta punti e schede sono spenti: niente da scansare.
  const spots = state.timeMachineActive || (state.coloringMode === 'battleHeatmap' && !state.bonusHeatmap) ? [] : state.battleSpots || [];
  const dots = spots.map((d) => {
    const c = worldPoint(d.at, size, sin, cos);
    return { card: d.card, x0: c.x + d.x0, x1: c.x + d.x1, y0: c.y + d.y0, y1: c.y + d.y1 };
  });

  const placed = [], out = [];
  for (const it of items) {
    const m = labelMetrics(it.label.properties, zoom, it.extra ? null : view.text(it.id), opts);
    const c = worldPoint(it.label.coordinates, size, sin, cos);
    // Un secondo nome della stessa nazione solo se il primo c'è ed è lontano.
    if (it.extra && zoom < 4 && !out.some(o => o.id === it.id)) continue;
    if (it.extra && out.some(o => o.id === it.id && Math.hypot(o.x - c.x, o.y - c.y) < 220)) continue;
    const sx = m.w * 0.35, sy = m.h * 0.4;
    // Scansare un punto battaglia: subito sopra, sotto o di lato, se è vicino.
    const dodge = [];
    const here = { x0: c.x - m.w / 2, x1: c.x + m.w / 2, y0: c.y + m.top, y1: c.y + m.top + m.h };
    for (const d of dots) {
      if (!hit(here, d)) continue;
      dodge.push([0, d.y1 - here.y0 + 1], [0, d.y0 - here.y1 - 1], [d.x1 - here.x0 + 1, 0], [d.x0 - here.x1 - 1, 0]);
    }
    const near = dodge.filter(([dx, dy]) => Math.abs(dx) <= m.w * 0.75 && Math.abs(dy) <= m.h * 0.8)
      .sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
    let pick = null;
    for (const [dx, dy] of [[0, 0], ...near, [0, -sy], [0, sy], [-sx, 0], [sx, 0], [-sx, -sy], [sx, -sy], [-sx, sy], [sx, sy]]) {
      const b = { x0: c.x + dx - m.w / 2 - gap, x1: c.x + dx + m.w / 2 + gap, y0: c.y + dy + m.top - gap, y1: c.y + dy + m.top + m.h + gap };
      if (placed.some(o => hit(b, o))) continue;
      const bare = { x0: b.x0 + gap, x1: b.x1 - gap, y0: b.y0 + gap, y1: b.y1 - gap };
      const over = dots.filter(d => hit(bare, d));
      if (!over.length) { pick = { b: bare, dx, dy }; break; }
      if (!over.some(d => d.card)) pick = pick || { b: bare, dx, dy, busy: true };
    }
    // Sotto un punto battaglia ci sta solo il nome di chi conta; sotto una
    // scheda nessuno: se ne leggerebbe metà.
    if (!pick || (pick.busy && (it.extra || it.tier === REST))) continue;
    placed.push(pick.b);
    out.push({ key: it.key, id: it.id, label: it.label, m, dx: Math.round(pick.dx), dy: Math.round(pick.dy), dim: it.tier === REST, x: c.x, y: c.y });
  }
  return out;
}
