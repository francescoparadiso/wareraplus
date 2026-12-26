/* ══════════════════════════════════════════════════════════════
   WarEra+ — Time machine: la vista «Alleanze»
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26): vedere nella time machine anche
   l'andamento delle alleanze, e la mappa colorata per alleanza. Le due
   cose stanno insieme: la mappa dice chi stava con chi in quell'istante,
   il pannello quanto pesava ognuna e come ci è arrivata.

   ── I DATI ─────────────────────────────────────────────────────────
   Nessuna richiesta nuova. Le appartenenze vengono dal registro del gioco
   (timeMachineAlliances.js), le regioni dallo storico già in memoria
   (timeMachineHistory.js): quante regioni aveva un'alleanza un certo
   giorno è la somma dei membri DI QUEL GIORNO, non di quelli di oggi.
   Si contano le regioni possedute, core o conquistate.

   ── DUE EPOCHE ─────────────────────────────────────────────────────
   I blocchi esistono dal 10 giugno 2026. Prima c'erano solo patti a due:
   non ci sono gruppi da colorare, e raggruppare le nazioni «per amici
   degli amici» darebbe un blocco solo grande come il mondo. In quei mesi
   la mappa mostra quanti alleati aveva ogni nazione, e il grafico quante
   coppie c'erano. Il pannello lo dice.

   ── I COLORI ───────────────────────────────────────────────────────
   Un'alleanza di oggi ha il colore che ha nel resto del tool
   (state.allianceColorMap). Quelle sciolte un colore non l'hanno più: se
   ne sceglie uno il più lontano possibile da quelli delle alleanze che
   esistevano negli stessi giorni.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { escapeHtml } from '../diplomacy/utils.js';
import { COLORS } from '../diplomacy/config.js';
import { tipAttr } from '../shared/chartTip.js';
import { getLang } from '../shared/i18n.js';
import { DAY_MS, regionCounts, historyRange } from './timeMachineHistory.js';
import { allianceEras, blocMapAt, blocNameAt, blocLog, pairCountsAt } from './timeMachineAlliances.js';
import { fuoriPortata } from './timeMachineDay.js';
import { tmT } from './timeMachineI18n.js';

const LOG_TOP = 12;
const PAIR_TOP = 20;
const TIP_TOP = 8;
let W = 340;             // quanto è largo il pannello: scritte a grandezza vera, non ingrandite
const H = 150, PAD_T = 8, PAD_B = 18, PAD_L = 30;

let _host = null, _on = null;
let _metric = 'regions';           // o 'nations'
let _trend = null, _trendKey = '';
let _pairs = null, _pairsKey = '';
let _colors = new Map();
let _sig = {};                     // cosa è già disegnato, pezzo per pezzo
const _rows = new Map();

const nameOf = id => state.nationMap.get(id)?.name || String(id);
const flag = id => {
  const c = state.nationMap.get(id)?.code;
  return c ? `<img class="wp-tm-flag" src="https://media.warera.io/images/flags/${escapeHtml(String(c).toLowerCase())}.svg?v=16" alt="" onerror="this.style.visibility='hidden'">` : '<span class="wp-tm-flag"></span>';
};
const fmtDay = ts => new Date(ts).toLocaleDateString(getLang(), { day: 'numeric', month: 'short', year: 'numeric' });
const add = (m, k, n) => m.set(k, (m.get(k) || 0) + n);

/** 'bloc' | 'pair' | null (registro assente, o prima del lancio). */
export function eraAt(ts) {
  const e = allianceEras();
  if (!e) return null;
  if (e.blocFrom && ts >= e.blocFrom) return 'bloc';
  return e.pairFrom && ts >= e.pairFrom ? 'pair' : null;
}

// ==================== ANDAMENTO ====================

/** Un punto al giorno dal primo blocco: { times, of: Map id → { regions[], nations[], from, to } }. */
function _loadTrend() {
  const eras = allianceEras(), range = historyRange();
  if (!eras?.blocFrom || !range) return null;
  const key = `${eras.blocFrom}|${range.max}`;
  if (_trendKey === key) return _trend;
  _trendKey = key;
  // Il primo giorno pieno: nelle prime ore dei blocchi si stavano ancora formando.
  const times = [];
  for (let t = eras.blocFrom + DAY_MS / 2; t < range.max; t += DAY_MS) times.push(t);
  times.push(range.max);
  const counts = regionCounts(times), of = new Map();
  times.forEach((t, i) => {
    for (const [nation, a] of blocMapAt(t)) {
      let s = of.get(a);
      if (!s) of.set(a, s = { regions: new Array(times.length).fill(0), nations: new Array(times.length).fill(0), from: i, to: i });
      s.regions[i] += counts[i].get(nation) || 0;
      s.nations[i]++;
      s.to = i;
    }
  });
  _trend = { times, of };
  _pickColors();
  return _trend;
}

/** Quante coppie di alleati c'erano, un punto ogni tre giorni. */
function _loadPairs() {
  const { pairFrom, pairUntil } = allianceEras();
  const key = `${pairFrom}|${pairUntil}`;
  if (_pairsKey === key) return _pairs;
  _pairsKey = key;
  const times = [];
  for (let t = pairFrom + DAY_MS / 2; t < pairUntil; t += 3 * DAY_MS) times.push(t);
  times.push(pairUntil);
  _pairs = { times, values: times.map((t) => { let n = 0; for (const v of pairCountsAt(t).values()) n += v; return n / 2; }) };
  return _pairs;
}

const _rgb = (c) => { const n = parseInt(String(c).slice(1, 7), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
// Distanza a occhio fra due colori (redmean): basta per scegliere.
function _far(a, b) {
  const [r1, g1, b1] = _rgb(a), [r2, g2, b2] = _rgb(b), r = (r1 + r2) / 2;
  return Math.sqrt((2 + r / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - r) / 256) * (b1 - b2) ** 2);
}
function _hsl(h, s, l) {
  const f = (n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const CANDIDATES = [];
for (let h = 0; h < 360; h += 15) CANDIDATES.push(_hsl(h, 0.62, 0.42), _hsl(h, 0.55, 0.62));

function _pickColors() {
  _colors = new Map();
  const list = [..._trend.of].sort((a, b) => Math.max(...b[1].regions) - Math.max(...a[1].regions));
  for (const [id] of list) { const c = state.allianceColorMap?.get(id); if (/^#[0-9a-f]{6}/i.test(c || '')) _colors.set(id, c); }
  for (const [id, s] of list) {
    if (_colors.has(id)) continue;
    const near = list.filter(([x, o]) => _colors.has(x) && o.from <= s.to && o.to >= s.from).map(([x]) => _colors.get(x));
    let best = CANDIDATES[0], top = -1;
    for (const c of CANDIDATES) {
      const d = near.length ? Math.min(...near.map(n => _far(c, n))) : 1;
      if (d > top) { top = d; best = c; }
    }
    _colors.set(id, best);
  }
}

export const blocColor = (id) => { _loadTrend(); return _colors.get(id) || '#8b949e'; };

/** L'alleanza di una nazione a `ts`: { id, name, color }, o null. */
export function blocOf(nation, ts) {
  const id = blocMapAt(ts)?.get(nation);
  return id ? { id, name: blocNameAt(id, ts), color: blocColor(id) } : null;
}

/** Il colore di ogni nazione sulla mappa a `ts`; `focus` = una sola
 *  alleanza, con le nazioni con cui era in guerra quel giorno. */
export function groupColorsAt(ts, focus, dip) {
  const out = new Map(), era = eraAt(ts);
  if (era === 'bloc') {
    const m = blocMapAt(ts);
    for (const [n, a] of m) if (!focus || a === focus) out.set(n, blocColor(a));
    if (focus) for (const n of _enemies(m, focus, dip)) out.set(n, COLORS.WAR_DIRECT);
  } else if (era === 'pair') {
    // Più alleati, più intenso: dal grigio-blu al blu pieno.
    const c = pairCountsAt(ts), max = Math.max(1, ...c.values());
    for (const [n, v] of c) out.set(n, _pairColor(v, max));
  }
  return out;
}

/** Le alleanze da scrivere sulla mappa a `ts`: [{ id, name, color, nations }].
 *  null quando non ce n'erano (patti a due, o prima): restano le nazioni. */
export function groupsAt(ts, focus) {
  if (eraAt(ts) !== 'bloc') return null;
  const of = new Map();
  for (const [n, a] of blocMapAt(ts)) {
    if (focus && a !== focus) continue;
    if (!of.has(a)) of.set(a, { id: a, name: blocNameAt(a, ts), color: blocColor(a), nations: new Set(), solo: Boolean(focus) });
    of.get(a).nations.add(n);
  }
  return [...of.values()];
}

const _pairColor = (v, max) => _hsl(212, 0.25 + 0.55 * v / max, 0.24 + 0.3 * v / max);

function _enemies(m, bloc, dip) {
  const out = new Set();
  if (!dip) return out;
  for (const [n, d] of dip) for (const w of d.wars || []) {
    if (m.get(n) === bloc && m.get(w) !== bloc) out.add(w);
    if (m.get(w) === bloc && m.get(n) !== bloc) out.add(n);
  }
  return out;
}

// ==================== PANNELLO ====================

/** `on`: { onBloc(id|null), onNation(id), onGoTo(ts), onRefresh() } */
export function mountBlocs(host, on) {
  _host = host;
  _on = on;
  host.innerHTML = '<div data-b="head"></div><div data-b="chart"></div><div data-b="list" data-nosort></div><div data-b="rest"></div>';
  host.addEventListener('click', (e) => {
    const hit = s => e.target.closest(s);
    if (hit('[data-metric]')) { _metric = hit('[data-metric]').dataset.metric; _on.onRefresh(); }
    else if (hit('[data-bloc-back]')) _on.onBloc(null);
    else if (hit('[data-bloc]')) _on.onBloc(hit('[data-bloc]').dataset.bloc);
    else if (hit('[data-go]')) _on.onGoTo(Number(hit('[data-go]').dataset.go));
    // Non data-cid: quello lo ascolta già il pannello, e scatterebbe due volte.
    else if (hit('[data-nation]')) _on.onNation(hit('[data-nation]').dataset.nation);
  });
}
/** Lingua o tema cambiati: si ridisegna tutto. */
export function resetBlocs() { _sig = {}; _rows.clear(); if (_host) _part('list').replaceChildren(); }

const _part = k => _host.querySelector(`[data-b="${k}"]`);
function _put(k, html) {
  if (_sig[k] === html) return;
  _sig[k] = html;
  _part(k).innerHTML = html;
}

const _delta = d => (d ? ` <small class="${d > 0 ? 'is-up' : 'is-down'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</small>` : '');
const _fig = (v, label) => `<div><dd>${v}</dd><dt>${escapeHtml(label)}</dt></div>`;

/** Regioni e membri di ogni alleanza a `ts`, e sette giorni prima. */
function _standings(ts, owners, change) {
  const m = blocMapAt(ts), then = blocMapAt(ts - 7 * DAY_MS);
  // `then` ha riscritto la memoria di un istante solo, ma `m` resta la sua Map.
  const count = new Map(), of = new Map();
  for (const rid in owners) if (owners[rid]) add(count, owners[rid], 1);
  const get = (a) => { if (!of.has(a)) of.set(a, { id: a, regions: 0, before: 0, nations: 0 }); return of.get(a); };
  for (const [n, a] of m) { const s = get(a); s.nations++; s.regions += count.get(n) || 0; }
  if (then) for (const [n, a] of then) if (of.has(a)) of.get(a).before += (count.get(n) || 0) - (change.delta.get(n) || 0);
  const list = [...of.values()].sort((x, y) => y.regions - x.regions || y.nations - x.nations);
  for (const s of list) s.delta = then ? s.regions - s.before : 0;
  let grouped = 0, total = 0;
  for (const s of list) grouped += s.regions;
  for (const v of count.values()) total += v;
  return { list, map: m, count, grouped, total };
}

/** `f`: { ts, owners, change, day, dayKey, bloc } */
export function renderBlocs(f) {
  const era = eraAt(f.ts);
  if (!era) { _put('head', `<p class="wp-tm-dim">${escapeHtml(tmT('blocNone'))}</p>`); _put('chart', ''); _list([]); _put('rest', ''); return; }
  if (era === 'pair') { _renderPairs(f); return; }
  const st = _standings(f.ts, f.owners, f.change);
  if (f.bloc) _renderOne(f, st);
  else _renderAll(f, st);
}

const _toggle = () => `<div class="wp-tm-seg is-small" role="group">${['regions', 'nations'].map(k => `<button type="button" data-metric="${k}" aria-pressed="${_metric === k}">${escapeHtml(tmT(k === 'regions' ? 'bRegions' : 'nations'))}</button>`).join('')}</div>`;

function _renderAll(f, st) {
  _put('head', `<dl class="wp-tm-figs">${_fig(st.list.length, tmT('blocs'))}${_fig(st.map.size, tmT('blocMembers'))}${_fig(`${Math.round(st.grouped / Math.max(1, st.total) * 100)}%`, tmT('blocShare'))}</dl>
    <div class="wp-tm-charthead"><h3>${escapeHtml(tmT('trend'))}</h3>${_toggle()}</div>`);
  _chart(f.ts, null, new Set(st.list.map(s => s.id)));
  _list(st.list, f.ts);
  _put('rest', `<p class="wp-tm-dim">${escapeHtml(tmT('blocNote'))}</p>`);
}

function _renderOne(f, st) {
  const { bloc, ts } = f, t = _loadTrend();
  const s = st.list.find(x => x.id === bloc) || { regions: 0, nations: 0, delta: 0 };
  const serie = t.of.get(bloc);
  // Il massimo fino al giorno mostrato: il futuro non si anticipa.
  let peak = -1, at = 0;
  serie?.regions.forEach((v, i) => { if (t.times[i] <= ts && v > peak) { peak = v; at = t.times[i]; } });
  const c = blocColor(bloc);
  _put('head', `<button type="button" class="wp-tm-back" data-bloc-back>← ${escapeHtml(tmT('blocs'))}</button>
    <div class="wp-tm-title"><i class="wp-tm-dot" style="background:${c}"></i>${escapeHtml(blocNameAt(bloc, ts))}</div>
    <dl class="wp-tm-figs">${_fig(s.nations, tmT('nations'))}${_fig(s.regions + _delta(s.delta), tmT('regions7'))}${peak > 0 ? _fig(Math.max(peak, s.regions), tmT('peak', { d: fmtDay(s.regions >= peak ? ts : at) })) : ''}</dl>
    <div class="wp-tm-charthead"><h3>${escapeHtml(tmT('trend'))}</h3>${_toggle()}</div>`);
  _chart(ts, bloc, new Set([bloc]));
  _list([]);

  const members = [...st.map].filter(([, a]) => a === bloc).map(([n]) => n).sort((a, b) => (st.count.get(b) || 0) - (st.count.get(a) || 0) || nameOf(a).localeCompare(nameOf(b)));
  const chip = (n, v) => `<button type="button" class="wp-tm-chip" data-nation="${escapeHtml(n)}">${flag(n)}${escapeHtml(nameOf(n))}${v == null ? '' : ` <small>${v}</small>`}</button>`;
  let html = members.length
    ? `<h3>${escapeHtml(tmT('members'))} <span>${members.length}</span></h3><div class="wp-tm-chips">${members.map(n => chip(n, st.count.get(n) || 0)).join('')}</div>`
    : `<p class="wp-tm-dim">${escapeHtml(tmT('blocAbsent'))}</p>`;
  const dip = f.day && !fuoriPortata(f.day, f.dayKey) ? f.day.diplomacy : null;
  const foes = [..._enemies(st.map, bloc, dip)].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  if (foes.length) html += `<h3><i style="background:${COLORS.WAR_DIRECT}"></i>${escapeHtml(tmT('blocFoes'))} <span>${foes.length}</span></h3><div class="wp-tm-chips">${foes.map(n => chip(n)).join('')}</div>`;
  const log = blocLog(bloc, ts);
  if (log.length) {
    html += `<h3>${escapeHtml(tmT('log'))} <span>${log.length}</span></h3>${log.slice(0, LOG_TOP).map(e => `<button type="button" class="wp-tm-batt" data-go="${e.t}"><i class="${e.k === 'j' ? 'is-up' : 'is-down'}">${e.k === 'j' ? '+' : '−'}</i>${flag(e.n)}<span class="wp-tm-name">${escapeHtml(nameOf(e.n))}</span><span class="wp-tm-num"><small>${escapeHtml(e.sciolta ? tmT('dissolved') : fmtDay(e.t))}</small></span></button>`).join('')}`;
    if (log.length > LOG_TOP) html += `<p class="wp-tm-dim">+${log.length - LOG_TOP}</p>`;
  }
  _put('rest', html);
}

function _renderPairs(f) {
  const c = pairCountsAt(f.ts), ranked = [...c].sort((a, b) => b[1] - a[1] || nameOf(a[0]).localeCompare(nameOf(b[0])));
  let n = 0;
  for (const v of c.values()) n += v;
  _put('head', `<p class="wp-tm-note">${escapeHtml(tmT('pairNote', { d: fmtDay(allianceEras().blocFrom) }))} <button type="button" class="wp-tm-link" data-go="${allianceEras().blocFrom + DAY_MS}">${escapeHtml(tmT('pairGo'))}</button></p>
    <dl class="wp-tm-figs">${_fig(n / 2, tmT('pairs'))}${_fig(c.size, tmT('pairNations'))}</dl>
    <div class="wp-tm-charthead"><h3>${escapeHtml(tmT('pairTrend'))}</h3></div>`);
  const p = _loadPairs();
  _draw(f.ts, 'pairs', p.times, [{ id: 'pairs', color: '#4f8fe0', values: p.values, on: true, area: true }], i => tipAttr(fmtDay(p.times[i]), `${tmT('pairs')}\t${p.values[i]}`));
  _list([]);
  const max = ranked[0]?.[1] || 1;
  _put('rest', `<h3>${escapeHtml(tmT('mostAllies'))}</h3>${ranked.slice(0, PAIR_TOP).map(([id, v], i) => `<button type="button" class="wp-tm-row" data-nation="${escapeHtml(id)}" style="--c:${_pairColor(v, max)};--w:${Math.round(v / max * 100)}%"><span class="wp-tm-rank">${i + 1}</span>${flag(id)}<span class="wp-tm-name">${escapeHtml(nameOf(id))}</span><span></span><b>${v}</b></button>`).join('')}`);
}

// Le righe si tengono e cambiano solo i numeri, come nella classifica.
function _list(list, ts) {
  const box = _part('list'), max = Math.max(1, list[0]?.regions || 0);
  list.forEach((s, i) => {
    let r = _rows.get(s.id);
    if (!r) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'wp-tm-row is-bloc';
      el.dataset.bloc = s.id;
      el.style.setProperty('--c', blocColor(s.id));
      el.innerHTML = '<span class="wp-tm-rank"></span><span class="wp-tm-name"></span><small></small><span class="wp-tm-delta"></span><b></b>';
      _rows.set(s.id, r = { el, kids: [...el.children], v: [] });
    }
    const vals = [i + 1, blocNameAt(s.id, ts), tmT('nNations', { n: s.nations }), s.delta > 0 ? `+${s.delta}` : s.delta < 0 ? `−${-s.delta}` : '', s.regions];
    vals.forEach((v, k) => { if (r.v[k] !== v) { r.v[k] = v; r.kids[k].textContent = v; if (k === 3) r.kids[3].className = `wp-tm-delta ${s.delta > 0 ? 'is-up' : 'is-down'}`; } });
    r.el.style.setProperty('--w', `${Math.round(s.regions / max * 100)}%`);
    if (box.children[i] !== r.el) box.insertBefore(r.el, box.children[i] || null);
  });
  while (box.children.length > list.length) box.lastChild.remove();
}

// ==================== GRAFICO ====================

function _chart(ts, focus, alive) {
  const t = _loadTrend();
  const series = [...t.of].filter(([id]) => !focus || id === focus)
    .map(([id, s]) => ({ id, color: blocColor(id), values: s[_metric], on: alive.has(id), area: Boolean(focus) }))
    .sort((a, b) => a.on - b.on);        // quelle vive in quel momento sopra le altre
  _draw(ts, `${_metric}|${focus || ''}|${[...alive].sort().join()}`, t.times, series, (i) => {
    const day = t.times[i];
    const rows = series.filter(s => s.values[i] > 0).sort((a, b) => b.values[i] - a.values[i]);
    return tipAttr(fmtDay(day), rows.slice(0, TIP_TOP).map(s => `${blocNameAt(s.id, day)}\t${s.values[i]}`), rows.length > TIP_TOP ? `+${rows.length - TIP_TOP}` : '');
  });
}

/** Si ridisegna solo se cambia `key`; il tempo che scorre muove la riga. */
function _draw(ts, key, times, series, tip) {
  const t0 = times[0], t1 = times.at(-1), n = times.length;
  W = Math.max(280, Math.round(_part('chart').clientWidth) || W);
  const x = t => PAD_L + Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) * (W - PAD_L - 4);
  const full = `${getLang()}|${key}|${t1}|${W}`;
  if (_sig.chart !== full) {
    _sig.chart = full;
    const max = Math.max(1, ...series.flatMap(s => s.values));
    const y = v => H - PAD_B - v / max * (H - PAD_B - PAD_T);
    // Un'alleanza che non c'è (ancora, o più) non è una linea a zero: è un'interruzione.
    const path = (vals) => { let d = '', pen = false; vals.forEach((v, i) => { if (!v) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(times[i]).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; }); return d; };
    const area = (vals) => { const i0 = vals.findIndex(Boolean); let i1 = vals.length - 1; while (i1 > i0 && !vals[i1]) i1--; return i0 < 0 ? '' : `M${x(times[i0]).toFixed(1)} ${y(0)}${vals.slice(i0, i1 + 1).map((v, k) => `L${x(times[i0 + k]).toFixed(1)} ${y(v).toFixed(1)}`).join('')}L${x(times[i1]).toFixed(1)} ${y(0)}Z`; };
    const marks = [], d = new Date(t0);
    d.setHours(0, 0, 0, 0); d.setDate(1);
    const every = [1, 2, 3, 6].find(k => (t1 - t0) / (30.4 * DAY_MS) / k <= 7) || 12;
    for (d.setMonth(d.getMonth() + 1); d.getTime() < t1; d.setMonth(d.getMonth() + 1)) {
      if (d.getMonth() % every || x(d.getTime()) > W - 26) continue;
      marks.push(`<line x1="${x(d.getTime()).toFixed(1)}" x2="${x(d.getTime()).toFixed(1)}" y1="${H - PAD_B}" y2="${H - PAD_B + 4}" class="ax"/><text x="${(x(d.getTime()) + 3).toFixed(1)}" y="${H - 5}">${escapeHtml(d.getMonth() ? d.toLocaleDateString(getLang(), { month: 'short' }) : String(d.getFullYear()))}</text>`);
    }
    // Colonne invisibili per il tooltip comune, da metà strada a metà strada.
    const cols = times.map((t, i) => {
      const a = i ? (x(times[i - 1]) + x(t)) / 2 : PAD_L, b = i < n - 1 ? (x(t) + x(times[i + 1])) / 2 : W - 4;
      return `<rect class="wp-tip-hit" x="${a.toFixed(2)}" y="0" width="${Math.max(0.5, b - a).toFixed(2)}" height="${H - PAD_B}" fill="transparent" data-go="${t}"${tip(i)}/>`;
    }).join('');
    _part('chart').innerHTML = `<svg class="wp-tm-chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(tmT('trend'))}">
      ${[0, 0.5, 1].map(k => `<line x1="${PAD_L}" x2="${W - 4}" y1="${y(max * k)}" y2="${y(max * k)}" class="ax"/><text x="${PAD_L - 5}" y="${y(max * k) + 4}" text-anchor="end">${Math.round(max * k)}</text>`).join('')}
      ${marks.join('')}
      ${series.map(s => `${s.area ? `<path d="${area(s.values)}" fill="${s.color}" fill-opacity=".18"/>` : ''}<path d="${path(s.values)}" fill="none" stroke="${s.color}" stroke-width="${s.on ? 2 : 1.2}" stroke-opacity="${s.on ? 1 : 0.35}" stroke-linejoin="round"/>`).join('')}
      <line class="now" y1="0" y2="${H - PAD_B}"/>${cols}</svg>`;
  }
  const now = _part('chart').querySelector('.now'), at = x(ts).toFixed(1);
  if (now.getAttribute('x1') !== at) { now.setAttribute('x1', at); now.setAttribute('x2', at); }
}
