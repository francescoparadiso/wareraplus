/* ══════════════════════════════════════════════════════════════
   WarEra+ — Statistiche nazioni: «Giocatori nel tempo» (nazione e alleanza)
   ------------------------------------------------------------------
   Un disegno solo per la scheda di una nazione e per quella di un'alleanza
   (richiesta dell'utente, 2026-12-22): il soggetto è { _id } per una nazione,
   { _id, ids, title: false, caption } per un gruppo, di cui si sommano le
   serie. Prima erano due sezioni con
   gli stessi quattro gruppi: la ciambella (adesso) e un grafico a linee
   sovrapposte (nel tempo), ognuna con la sua legenda, più i riquadri che
   ripetevano i numeri. Qui è una cosa sola: una barra con la divisione di
   adesso e, sotto, una colonna per gruppo con numero, quota, variazione e la
   SUA curva. Non essendoci linee sovrapposte non serve accendere e spegnere
   niente, e la colonna è la legenda.

   ⚠️ OGNI CURVA HA LA SUA SCALA (richiesta dell'utente, 2026-12-22): l'asse va
   dal minimo al massimo di QUEL gruppo nella finestra. Prima l'ampiezza era
   una per tutte, quella del gruppo che si era mosso di più: su 90 giorni 134
   giocatori di guerra in più sembravano una riga piatta, perché un altro
   gruppo ne aveva spostati migliaia. Quindi le altezze NON si confrontano
   fra una curva e l'altra: lo dicono i numeri sull'asse e la variazione
   scritta sopra. Resta un minimo (MIN_SPAN), o un giocatore in più
   sembrerebbe una mobilitazione.

   DUE FONTI. Numeri e quote di adesso vengono dall'elenco cittadini (lo
   stesso del grafico dei livelli qui sotto); curve e variazioni dallo storico
   (/mu-playstyle-history). Possono differire di uno o due giocatori: i due
   giri del server non sono nello stesso istante. Senza storico restano barra
   e numeri; senza elenco i numeri sono l'ultimo punto dello storico.

   Lettura dello storico (scalini, somma, copertura, finestra) in
   playstyleTrend.js.
   ══════════════════════════════════════════════════════════════ */

import { natT } from './i18n.js';
import { fetchPlaystyleHistory, fetchPlaystyleHistoryAll } from '../mu/api.js';
import { levelingLabel, noteOf, shareGroups } from '../mu/playstyle.js';
import { trackEvent } from '../shared/analytics.js';
import { escapeHtml } from '../mu/ui.js';
import { RANGES, fmtDate, mergeSeries, rangeLabel, setTrendHours, since, toRows, trendHours, windowPoints } from './playstyleTrend.js';

// WarEra+ 2026-12-24: guerra, eco e ibridi dal livello 20 in su fanno le quote;
// chi è sotto è una colonna a parte, senza percentuale (mu/playstyle.js).
const groupsOf = (c) => [...shareGroups(c), ...(c?.leveling == null ? [] : ['leveling'])];
const ink = (g) => `var(--ins-${g === 'undecided' || g === 'leveling' ? 'neutral' : g})`;
const label = (g) => (g === 'leveling' ? levelingLabel() : natT(g));
const H = 92, PAD_T = 8, PAD_B = 18, PAD_L = 34, PAD_R = 6;
const MIN_SPAN = 8;   // sotto le 8 persone di ampiezza un +1 riempirebbe il grafico

const lang = () => document.documentElement.lang || undefined;
const num = v => v.toLocaleString(lang());

function instOf(host, nation) {
  if (host._wpMix?.nation._id !== nation._id || !host._wpMix.host.isConnected) {
    host._wpMix?.ro?.disconnect();
    host._wpMix = { host, nation, counts: null, rows: null, filled: false, ro: null, w: 0 };
  }
  if (nation.caption) host._wpMix.caption = nation.caption;
  return host._wpMix;
}

/** I conteggi di adesso, quando arriva l'elenco cittadini. */
export function setPlaystyleCounts(host, nation, counts) {
  const inst = instOf(host, nation);
  inst.counts = groupsOf(counts).some(g => counts[g] > 0) ? counts : null;
  paint(inst);
}

/** Lo storico, alla prima apertura della scheda. */
export async function loadPlaystyleHistory(host, nation) {
  const inst = instOf(host, nation);
  if (!inst.counts) host.innerHTML = `<div class="wp-nat-curve-loading">${escapeHtml(natT('trendLoading'))}</div>`;
  const { rows, filled } = nation.ids
    ? mergeSeries(await fetchPlaystyleHistoryAll(nation.ids, since()))
    : { rows: toRows(await fetchPlaystyleHistory(nation._id, since())), filled: false };
  if (host._wpMix !== inst) return;   // nazione cambiata nel frattempo
  inst.rows = rows;
  inst.filled = filled;
  paint(inst);
}

function paint(inst) {
  const { host, counts, rows } = inst;
  const pts = rows?.length ? windowPoints(inst) : null;
  const last = pts?.[pts.length - 1];
  const now = counts || last;
  if (!now) { if (rows) host.innerHTML = ''; return; }
  const GROUPS = groupsOf(now), shares = shareGroups(now);
  const total = shares.reduce((s, g) => s + now[g], 0) || 1;
  const pct = g => Math.round((now[g] / total) * 100);

  const range = pts ? `<div class="wp-nat-tools"><div class="wp-nat-curve-range" role="group">
        ${RANGES.map(h => `<button type="button" data-h="${h}" class="${h === trendHours() ? 'active' : ''}" aria-pressed="${h === trendHours()}">${escapeHtml(rangeLabel(h))}</button>`).join('')}
      </div></div>` : '';
  host.innerHTML = `
    ${inst.nation.title === false
      ? `<div class="wp-nat-mix-head"><span>${escapeHtml(inst.caption || '')}</span>${range}</div>`   // il titolo lo mette la sezione
      : `<h3 class="wp-nat-section-title" data-sec="mix">${escapeHtml(natT('trendTitle'))}${range}</h3>`}
    <div class="wp-nat-mix-bar" role="img" aria-label="${escapeHtml(shares.map(g => `${natT(g)} ${pct(g)}%`).join(', '))}">
      ${shares.filter(g => now[g] > 0).map(g => `<span style="flex-grow:${now[g]};background:${ink(g)}"></span>`).join('')}
    </div>
    <div class="wp-nat-mix-cols">
      ${GROUPS.map(g => `
        <div class="wp-nat-mix-col">
          <div class="wp-nat-mix-lab"><span class="wp-nat-dot" style="background:${ink(g)}"></span><b>${escapeHtml(label(g))}</b></div>
          <div class="wp-nat-mix-num"><strong>${num(now[g])}</strong><span>${g === 'leveling' ? `/ ${num(now.all)}` : `${pct(g)}%`}</span></div>
          ${pts && pts[0][g] != null ? `<div class="wp-nat-mix-diff">${escapeHtml(deltaText(pts, g))}</div><div class="wp-nat-mix-slot" data-g="${g}"></div>` : ''}
        </div>`).join('')}
      <div class="wp-nat-lv-tip" hidden></div>
    </div>
    ${noteOf(now) ? `<p class="wp-nat-curve-note">${escapeHtml(noteOf(now))}</p>` : ''}
    ${pts?.[0].partial ? `<p class="wp-nat-curve-note">${escapeHtml(natT('trendCoverage').replace('{date}', fmtDate(pts[0].at)))}</p>` : ''}
    ${pts && inst.filled ? `<p class="wp-nat-curve-note">${escapeHtml(natT('trendGroupFill'))}</p>` : ''}
    ${pts ? `<p class="wp-nat-curve-note">${escapeHtml(natT('trendNote'))}</p>` : ''}`;

  if (!pts) return;
  host.querySelector('.wp-nat-curve-range').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-h]');
    if (!btn) return;
    setTrendHours(Number(btn.dataset.h));
    trackEvent('nations-trend-range', { hours: trendHours() });
    paint(inst);
    host.querySelector(`button[data-h="${trendHours()}"]`)?.focus();   // il ridisegno lo perderebbe
  });

  draw(inst, pts);
  bindHover(inst, pts);
  inst.ro?.disconnect();
  inst.ro = new ResizeObserver(() => {
    const w = host.querySelector('.wp-nat-mix-slot')?.clientWidth || 0;
    if (Math.abs(w - inst.w) >= 2) draw(inst, pts);
  });
  inst.ro.observe(host);
}

function deltaText(pts, g) {
  const a = pts[0], diff = pts[pts.length - 1][g] - a[g];
  const d = `${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${num(Math.abs(diff))}`;
  return (a.partial ? natT('trendDeltaSince').replace('{date}', fmtDate(a.at)) : natT('trendDelta').replace('{h}', rangeLabel(trendHours())))
    .replace('{d}', d);
}

/* ── Le quattro curve ──────────────────────────────────────────── */

function draw(inst, pts) {
  const slots = [...inst.host.querySelectorAll('.wp-nat-mix-slot')];
  const W = inst.w = slots[0]?.clientWidth || 0;
  if (!W) return;   // scheda nascosta: ci pensa il ResizeObserver
  const t1 = pts[pts.length - 1].t, t0 = t1 - trendHours() * 3600e3;
  const ext = Object.fromEntries(slots.map(s => s.dataset.g).map(g => {
    const v = pts.map(p => p[g]);
    return [g, [Math.min(...v), Math.max(...v)]];
  }));
  const plotH = H - PAD_T - PAD_B, plotW = W - PAD_L - PAD_R;
  const x = t => PAD_L + ((t - t0) / (t1 - t0)) * plotW;
  const f = n => n.toFixed(1);
  const day = t => new Date(t).toLocaleString(lang(), trendHours() <= 24
    ? { hour: '2-digit', minute: '2-digit' } : { day: 'numeric', month: 'short' });

  for (const slot of slots) {
    const g = slot.dataset.g;
    const [lo, hi] = ext[g];
    const span = Math.max(MIN_SPAN, Math.ceil((hi - lo) * 1.15));   // un po' d'aria sopra e sotto
    const start = Math.max(0, Math.round((lo + hi - span) / 2)), end = start + span;
    const y = v => PAD_T + plotH - ((v - start) / span) * plotH;
    let d = `M${f(x(pts[0].t))},${f(y(pts[0][g]))}`;
    for (let k = 1; k < pts.length; k++) d += `H${f(x(pts[k].t))}V${f(y(pts[k][g]))}`;
    slot.innerHTML = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" class="wp-nat-curve-svg" data-own-cursor role="img"
        aria-label="${escapeHtml(`${label(g)}: ${deltaText(pts, g)}`)}">
      ${[start, end].map(v => `<line class="wp-nat-lv-gridline" x1="${PAD_L}" x2="${W - PAD_R}" y1="${f(y(v))}" y2="${f(y(v))}"/>
        <text class="wp-nat-curve-axis" x="${PAD_L - 6}" y="${f(y(v) + 4)}" text-anchor="end">${num(v)}</text>`).join('')}
      <text class="wp-nat-curve-axis" x="${PAD_L}" y="${H - 3}">${escapeHtml(day(t0))}</text>
      <text class="wp-nat-curve-axis" x="${W - PAD_R}" y="${H - 3}" text-anchor="end">${escapeHtml(day(t1))}</text>
      <path d="${d}" fill="none" stroke="${ink(g)}" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="${f(x(t1))}" cy="${f(y(pts[pts.length - 1][g]))}" r="3.2" fill="${ink(g)}"/>
      <line class="wp-nat-trend-cursor" y1="${PAD_T}" y2="${PAD_T + plotH}" x1="0" x2="0" hidden/>
    </svg>`;
  }
}

/* Un cursore solo per le quattro curve: puntandone una si legge lo stesso
   istante su tutte, e il riquadro porta tutti e quattro i valori. */
function bindHover(inst, pts) {
  const cols = inst.host.querySelector('.wp-nat-mix-cols');
  const tip = cols.querySelector('.wp-nat-lv-tip');
  const cursors = () => cols.querySelectorAll('.wp-nat-trend-cursor');
  const hide = () => { tip.hidden = true; cursors().forEach(c => c.setAttribute('hidden', '')); };
  const move = (e) => {
    const slot = e.target.closest?.('.wp-nat-mix-slot');
    if (!slot) { hide(); return; }
    const px = e.clientX - slot.getBoundingClientRect().left;
    const k = (px - PAD_L) / (inst.w - PAD_L - PAD_R);
    if (k < 0 || k > 1) { hide(); return; }
    const t1 = pts[pts.length - 1].t, t = t1 - (1 - k) * trendHours() * 3600e3;
    let p = pts[0];
    for (const r of pts) { if (r.t <= t && !r.end) p = r; }
    cursors().forEach(c => { c.setAttribute('x1', px.toFixed(1)); c.setAttribute('x2', px.toFixed(1)); c.removeAttribute('hidden'); });

    const GROUPS = groupsOf(p);
    const head = new Date(t).toLocaleString(lang(), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    tip.innerHTML = `<div class="wp-nat-lv-tip-head">${escapeHtml(head)}</div>
      <ul class="wp-nat-lv-tip-list">
        ${GROUPS.map(g => `<li><span class="wp-nat-dot" style="background:${ink(g)}"></span>
          <span class="wp-nat-lv-tip-name">${escapeHtml(label(g))}</span><strong>${num(p[g])}</strong></li>`).join('')}
        <li><span class="wp-nat-dot" style="visibility:hidden"></span>
          <span class="wp-nat-lv-tip-name">${escapeHtml(natT('trendKnown'))}</span><strong>${num(p.all ?? p.known)}</strong></li>
        <li class="wp-nat-curve-tip-open">${escapeHtml(natT('trendReading').replace('{when}', fmtDate(p.at)))}</li>
      </ul>`;
    tip.hidden = false;
    const box = cols.getBoundingClientRect();
    const left = e.clientX - box.left;
    tip.style.left = `${Math.max(0, Math.min(box.width - tip.offsetWidth, left > box.width / 2 ? left - tip.offsetWidth - 12 : left + 12))}px`;
    tip.style.top = `${e.clientY - box.top - tip.offsetHeight - 10}px`;
  };
  cols.addEventListener('pointermove', move);
  cols.addEventListener('pointerdown', move);
  cols.addEventListener('pointerleave', hide);
}
