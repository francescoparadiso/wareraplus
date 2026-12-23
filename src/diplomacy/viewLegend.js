/* ══════════════════════════════════════════════════════════════
   WarEra+ — La legenda, una sola per tutte le viste tematiche
   ------------------------------------------------------------------
   Prima ogni vista si scriveva la sua: un gradiente senza numeri in
   mezzo, "Low = blue, High = red" e una nota da 8 px in inglese. Qui la
   forma è una: cosa si misura, le fasce coi loro confini, e il resto
   dietro "Come si legge".

   Le fasce si toccano: passandoci sopra si accendono le loro nazioni e
   una riga dice da quanto a quanto vanno e quante sono; un clic le tiene
   accese (è anche il modo di usarle da telefono). Nessuna richiesta: gli
   id li ha già la scala (viewScale.js), che è la stessa della mappa.

   ui.js: updateDynamicLegend() chiama renderViewLegend(box) e, se la vista
   non è fra queste, prosegue coi suoi elenchi (alleanze, sfere, relazioni).
   ══════════════════════════════════════════════════════════════ */

import { state } from './state.js';
import { escapeHtml } from './utils.js';
import { t, getLang } from '../shared/i18n.js';
import { lT } from './legendI18n.js';
import { noDataColor } from './viewScale.js';
import { populationScale } from './population.js';
import { weeklyDamageScale } from './weeklyDamage.js';
import { contestedScale, getContestedStats } from './contestedHeatmap.js';
import { warIntensityScale, getWarIntensityStats } from './warIntensityHeatmap.js';
import { balanceScale, buildPlaystyleScale, getPlaystyleStats } from './playstyleHeatmap.js';
import { getTrendStats } from './playstyleTrendHeatmap.js';
import { productionScale, getProductionStats, RESOURCE_TYPES } from './productionHeatmap.js';
import { getPoliticsStats, POLITICS_COLORS, turnoutScale } from './politicsHeatmap.js';
import { migrationScale, getMigrationStats, focusFlows, IN_COLOR, OUT_COLOR } from './migrationFlows.js';
import { fund, fundingScale, getFundingStats, fundingFocus, IN_COLOR as FUND_IN, OUT_COLOR as FUND_OUT } from './fundingFlows.js';
import { damagePulseInfo } from './damagePulse.js';

const LYR_FILL = 'regions-fill';

/** Cifre corte senza lo ",0" inutile: 1.2M, 850K, 3.4, 12. */
export function shortNum(n) {
  const a = Math.abs(n);
  const cut = (v, u) => `${v.toFixed(v >= 100 ? 0 : 1).replace(/\.0$/, '')}${u}`;
  const s = a >= 1e9 ? cut(a / 1e9, 'B') : a >= 1e6 ? cut(a / 1e6, 'M') : a >= 1e3 ? cut(a / 1e3, 'K') : cut(a, '');
  return (n < 0 ? '−' : '') + s;
}
const signed = (n) => (n > 0 ? '+' : '') + shortNum(n);
const pct = (v) => `${Math.round(v * 100)}%`;

// ══════════════════ COSA DICE OGNI VISTA ══════════════════

/** @returns descrizione della legenda, o null se la vista non è tematica:
 *  { title, unit, scale, fmt, ends:[sinistra, destra], words, region,
 *    none, rows:[{color,name,value}], notes:[], message } */
function describe(mode) {
  const nameOf = (id) => state.nationMap.get(id)?.name || '—';

  if (mode === 'population') {
    return { title: t('vo_population_title'), unit: lT('uPop'), scale: populationScale(), notes: [lT('sameN'), lT('nPop')] };
  }

  if (mode === 'weeklyDamage') {
    const pulse = damagePulseInfo();
    const h = (x) => new Date(x).toLocaleTimeString(getLang(), { hour: '2-digit', minute: '2-digit' });
    const beat = pulse.data?.hour ? lT('nDmg', { a: h(pulse.data.hour), b: h(pulse.data.to) })
      : pulse.error ? lT('nDmgOff') : '';
    return { title: t('vo_damage_title'), unit: lT('uDmg'), scale: weeklyDamageScale(), notes: [lT('sameN'), beat] };
  }

  if (mode === 'production') {
    const s = getProductionStats();
    const share = (v) => (s.total > 0 ? pct(v / s.total) : '—');
    const p = s.parts;
    return {
      title: t(s.revenue ? 'vo_revenue_title' : 'vo_production_title'),
      unit: s.revenue ? lT('uRev') : '',
      scale: productionScale(),
      fmt: s.revenue ? shortNum : (v) => `+${shortNum(v)}%`,
      none: lT('noRevenue'),
      notes: [lT('sameN'),
        s.revenue ? lT('nRev', { w: shortNum(s.total), d: share(p.development), s: share(p.strategic), t: share(p.employeeTax + p.managerTax), g: share(p.govType) }) : '',
        s.revenue ? lT('nRes', { list: RESOURCE_TYPES.map(r => `${r.icon} ${s.byResource[r.key] || 0}`).join('  ') }) : ''],
    };
  }

  if (mode === 'contested') {
    const counts = state.contestedCounts || {};
    const s = getContestedStats(counts);
    return {
      title: t('vo_contested_title'), unit: lT('uCont'), region: true, scale: contestedScale(counts),
      message: s.regions ? '' : t('vo_loading'),
      notes: [lT('sameR'), lT('nCont', { m: shortNum(s.median || 0), t: shortNum(s.total) })],
    };
  }

  if (mode === 'warIntensity') {
    const data = state.warIntensityData || {};
    const s = getWarIntensityStats(data);
    return {
      title: t('vo_warint_title'), unit: lT('uWar'), region: true, scale: warIntensityScale(data),
      message: state.warIntensityError || (s.regions ? '' : t('vo_loading')),
      notes: [lT('sameR'), lT('nWar', { m: shortNum(s.median || 0) })],
    };
  }

  if (mode === 'playstyle') {
    if (state.playstyleTrendMode) {
      const days = state.playstyleTrendDays || 7;
      const vs = days === 1 ? t('vo_trend_vs_yesterday') : t('vo_trend_vs_days', { n: days });
      const s = getTrendStats(state.playstyleTrend);
      return {
        title: t('vo_playstyle_title'), unit: lT('uTrend', { vs }),
        scale: balanceScale((state.playstyleTrend?.rows || []).map(r => [r.countryId, r.z])),
        ends: [t('vo_trend_stat_to_eco'), t('vo_trend_stat_to_war')], words: true, zero: t('vo_trend_stat_steady'),
        none: lT('fewData'),
        message: s.covered ? '' : (state.playstyleTrendError || t('vo_loading')),
        notes: [lT('nTrend', { d: s.spanDays, n: s.covered })],
      };
    }
    const byCountry = state.nationPlaystyle || {};
    const s = getPlaystyleStats(byCountry);
    return {
      title: t('vo_playstyle_title'), unit: lT('uPlay'),
      scale: balanceScale(buildPlaystyleScale(byCountry).all.map(r => [r.countryId, r.z])),
      ends: [t('vo_stat_eco_leaning'), t('vo_stat_war_leaning')], words: true, zero: t('vo_stat_balanced'),
      none: lT('fewData'),
      message: s.colored ? '' : t('vo_no_data'),
      notes: [lT('nPlay', { p: Math.round(((s.world + 1) / 2) * 100) })],
    };
  }

  if (mode === 'politics') {
    if (!state.openElections) {
      return { title: t('vo_politics_title'), message: state.openElectionsError ? t('vo_politics_unavailable') : t('vo_loading') };
    }
    const s = getPoliticsStats();
    return {
      title: t('vo_politics_title'), unit: lT('uTurn'), scale: turnoutScale(), fmt: pct, none: lT('noVote'),
      rows: [{ color: POLITICS_COLORS.candidacy, name: t('vo_stat_candidacy'), value: s.candidacy }],
      notes: [
        s.avgTurnout != null ? lT('nPol', { v: s.voting, b: s.votes.toLocaleString(), a: pct(s.avgTurnout), h: pct(s.maxTurnout) }) : '',
        lT('nPol2', { p: s.presidential, c: s.congress }),
      ],
    };
  }

  if (mode === 'migration') {
    const m = state.migration;
    const title = t('mode_migration').replace(/^[^\p{L}]+/u, '');
    if (!m?.data || m.data.days !== m.days) {
      return { title, message: m?.loading || !m?.error ? t('vo_loading') : lT(m.error === 'missing' ? 'missing' : 'retry') };
    }
    const s = getMigrationStats();
    const span = m.day ? new Date(`${m.day}T12:00:00`).toLocaleDateString(getLang(), { day: 'numeric', month: 'long' })
      : m.days === 1 ? lT('span24') : lT('spanD', { n: m.days });
    const d = {
      title, unit: lT(m.metric === 'rate' ? 'uMigR' : 'uMig', { span }),
      ends: [lT('loses'), lT('gains')], zero: lT('zero'), fmt: signed,
      notes: [lT('nMig', { n: s.moves.toLocaleString(), l: m.data.minLevel || 10 })],
    };
    if (m.focus) {
      const f = focusFlows(m.focus), c = nameOf(m.focus);
      d.rows = [
        { color: OUT_COLOR, name: lT('aLeave', { c }), value: lT('aMoves', { v: f.country?.out || 0, n: f.out.length }), line: true },
        { color: IN_COLOR, name: lT('aArrive', { c }), value: lT('aMoves', { v: f.country?.in || 0, n: f.in.length }), line: true }];
      d.notes = [lT('nClear')];
      d.open = true;
    } else d.scale = migrationScale();
    return d;
  }

  if (mode === 'funding') {
    const f = fund(), s = getFundingStats();
    const title = t('mode_funding').replace(/^[^\p{L}]+/u, '');
    if (!s) return { title, message: f.loading || !f.error ? t('vo_loading') : lT('retry') };
    const d = {
      title, unit: lT('uFund', { span: f.days ? lT('spanD', { n: f.days }) : lT('spanAll') }),
      ends: [lT('sends'), lT('gets')], zero: lT('zero'), fmt: signed,
      notes: [lT('nFund', { n: s.count.toLocaleString(), v: shortNum(s.total) }), lT('nCoins')],
    };
    if (f.focus) {
      const x = fundingFocus(f.focus), c = nameOf(f.focus);
      d.rows = [
        { color: FUND_IN, name: lT('aFundIn', { c }), value: lT('aMoney', { v: shortNum(x.country?.in || 0), n: x.in.length }), line: true },
        { color: FUND_OUT, name: lT('aFundOut', { c }), value: lT('aMoney', { v: shortNum(x.country?.out || 0), n: x.out.length }), line: true }];
      d.notes = [lT('nPay'), lT('nClear')];
      d.open = true;
    } else d.scale = fundingScale();
    return d;
  }
  return null;
}

// ══════════════════ DISEGNO ══════════════════

let _cur = null;        // { mode, def } della legenda disegnata adesso
let _html = '';
let _pinned = null;     // indice della fascia tenuta accesa col clic
let _howOpen = false;   // "Come si legge" resta come l'ha lasciato chi guarda

const count = (def, n) => lT(def.region ? 'nR' : 'nN', { n });

function bandText(def, i) {
  const b = def.scale.bands[i];
  const n = count(def, b.ids.length);
  if (def.scale.diverging && i === def.scale.zeroBand) return `${def.zero}: ${n}`;
  if (def.words) return `${i < def.scale.zeroBand ? def.ends[0] : def.ends[1]}: ${n}`;
  if (b.min == null) return n;
  const f = def.fmt || shortNum;
  return b.min === b.max ? `${f(b.min)}: ${n}` : `${f(b.min)} – ${f(b.max)}: ${n}`;
}

function ticksHtml(def) {
  const { scale } = def;
  if (def.words) return '';
  const f = def.fmt || shortNum;
  const n = scale.bands.length;
  const at = scale.diverging
    ? [...[...scale.breaks].reverse().map((b, i) => [i + 1, -b]), ...scale.breaks.map((b, i) => [scale.zeroBand + 2 + i, b])]
    : scale.breaks.map((b, i) => [i + 1, b]);
  // Con cinque fasce per parte i numeri si toccherebbero: uno sì e uno no,
  // contando dall'esterno, così il confine più alto c'è sempre.
  const shown = n <= 8 ? at : at.filter(([i]) => (Math.min(i, n - i) % 2) === 1);
  return `<div class="lg-ticks">${shown.map(([i, v]) => `<span style="left:${((i / n) * 100).toFixed(2)}%">${escapeHtml(f(v))}</span>`).join('')}</div>`;
}

function html(def) {
  const head = `<div class="lg-title">${escapeHtml(def.title)}</div>${def.unit ? `<div class="lg-unit">${escapeHtml(def.unit)}</div>` : ''}`;
  if (def.message) return `<div class="lg">${head}<p class="lg-note">${escapeHtml(def.message)}</p></div>`;

  let scale = '';
  if (def.scale) {
    const covered = def.scale.total + (def.rows || []).reduce((s, r) => s + (Number(r.value) || 0), 0);
    const without = def.region ? 0 : Math.max(0, state.nationMap.size - covered);
    scale = `
      <div class="lg-scale">
        ${def.ends ? `<div class="lg-ends"><span>${escapeHtml(def.ends[0])}</span><span>${escapeHtml(def.ends[1])}</span></div>` : ''}
        <div class="lg-bands" role="group" aria-label="${escapeHtml(def.title)}">
          ${def.scale.bands.map((b, i) => `<button type="button" class="lg-band" data-band="${i}" style="--c:${b.color}" aria-pressed="false" aria-label="${escapeHtml(bandText(def, i))}"></button>`).join('')}
        </div>
        ${ticksHtml(def)}
      </div>
      <div class="lg-read">${escapeHtml(lT(def.region ? 'pickR' : 'pickN'))}</div>`;
    if (without) def.rows = [...(def.rows || []), { color: noDataColor(), name: def.none || lT('noData'), value: without }];
  }
  const rows = (def.rows || []).map(r => `
      <div class="lg-row"><i class="${r.line ? 'is-line' : ''}" style="background:${r.color}"></i><span>${escapeHtml(r.name)}</span><b>${escapeHtml(String(r.value))}</b></div>`).join('');
  const notes = (def.notes || []).filter(Boolean).map(n => `<p class="lg-note">${escapeHtml(n)}</p>`).join('');
  return `<div class="lg">${head}${scale}${rows ? `<div class="lg-rows">${rows}</div>` : ''}${!notes ? ''
    : def.open ? notes : `<details class="lg-how"${_howOpen ? ' open' : ''}><summary>${escapeHtml(lT('how'))}</summary>${notes}</details>`}</div>`;
}

/** Disegna la legenda della vista attuale. @returns {boolean} false se la
 *  vista non è tematica (e allora ci pensa ui.js). */
export function renderViewLegend(box) {
  const mode = state.coloringMode;
  if (_cur?.mode !== mode) { _pinned = null; if (_cur) paint(null); }
  const def = describe(mode);
  if (!def) { _cur = null; _html = ''; return false; }
  _cur = { mode, def };
  const next = html(def);
  // Ridisegnare a parità di contenuto farebbe perdere la fascia sotto il
  // mouse e il fuoco da tastiera: renderMap passa di qui a ogni giro di dati.
  if (next !== _html || !box.querySelector('.lg')) {
    _html = next;
    box.innerHTML = next;
    if (_pinned != null && !def.scale?.bands[_pinned]) _pinned = null;
    showBand(_pinned);
  }
  wire(box);
  return true;
}

/** Da renderMap, dopo che ha rimesso l'opacità piena: la fascia tenuta
 *  accesa resta tale anche dopo un aggiornamento dei dati. */
export function reapplyLegendHighlight() {
  if (_pinned != null && _cur?.def?.scale) paint(_pinned);
}

// ══════════════════ ACCENDERE UNA FASCIA ══════════════════

function paint(i) {
  const map = state.map;
  if (!map?.getLayer?.(LYR_FILL)) return;
  const band = i == null ? null : _cur?.def?.scale?.bands[i];
  if (!band) { map.setPaintProperty(LYR_FILL, 'fill-opacity', 0.9); return; }
  const prop = _cur.def.region ? 'regionId' : state.mapSource === 'original' ? 'initialCountryId' : 'countryId';
  map.setPaintProperty(LYR_FILL, 'fill-opacity', ['case', ['in', ['get', prop], ['literal', band.ids]], 1, 0.16]);
}

function showBand(i) {
  const box = document.getElementById('dynamic-legend');
  const def = _cur?.def;
  if (!box || !def?.scale) return;
  box.querySelectorAll('.lg-band').forEach((b, k) => {
    b.classList.toggle('is-on', k === i);
    b.setAttribute('aria-pressed', String(k === _pinned));
  });
  box.querySelector('.lg-bands')?.classList.toggle('has-on', i != null);
  const read = box.querySelector('.lg-read');
  if (read) {
    read.textContent = i == null ? lT(def.region ? 'pickR' : 'pickN') : bandText(def, i);
    read.classList.toggle('is-on', i != null);
  }
}

let _wired = false;
function wire(box) {
  if (_wired) return;
  _wired = true;
  const bandOf = (e) => { const b = e.target.closest?.('.lg-band'); return b ? Number(b.dataset.band) : null; };
  // La riga di testo cambia subito, la mappa un attimo dopo: ricolorare le
  // regioni rifà la geometria, e attraversando la scala col mouse si farebbe
  // sei volte per niente.
  let wait = 0;
  const hover = (i, now = false) => {
    showBand(i ?? _pinned);
    clearTimeout(wait);
    wait = setTimeout(() => paint(i ?? _pinned), now ? 0 : 90);
  };
  // Solo mouse: col dito pointerover arriva insieme al clic e lo annullerebbe.
  box.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse' && bandOf(e) != null) hover(bandOf(e)); });
  box.addEventListener('pointerout', (e) => {
    if (e.pointerType === 'mouse' && bandOf(e) != null && !e.relatedTarget?.closest?.('.lg-band')) hover(null);
  });
  box.addEventListener('focusin', (e) => { if (bandOf(e) != null && e.target.matches(':focus-visible')) hover(bandOf(e)); });
  box.addEventListener('focusout', (e) => { if (bandOf(e) != null) hover(null); });
  box.addEventListener('click', (e) => {
    const i = bandOf(e);
    if (i == null) return;
    _pinned = _pinned === i ? null : i;
    hover(_pinned, true);
  });
  // 'toggle' non risale: in cattura.
  box.addEventListener('toggle', (e) => { if (e.target.matches?.('.lg-how')) _howOpen = e.target.open; }, true);
}
