/* ══════════════════════════════════════════════════════════════
   WarEra+ — Confronto economico fra gruppi di nazioni
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-23), dal suo PDF «P.A.S.T.A. e SMD:
   risorse economiche»: «vorrei poter vedere dati e raffronti come questi
   nel tool». Un modulo solo, montato in quattro posti:
     · Statistiche alleanze: Fazione 1 vs 2 (due gruppi) e la pagina di
       un'alleanza (un gruppo, col suo posto fra le alleanze);
     · Statistiche nazioni: 1 vs 2 (due gruppi) e la scheda Economia (una
       nazione, col suo posto fra le nazioni).

   ── DA DOVE VENGONO I NUMERI ─────────────────────────────────────
     · entrate: `income` di ogni nazione, già in memoria con la mappa.
       È ORARIO, qui per 24. `govType` è l'effetto del governo ed è già
       dentro `total` (vedi govIncome.js);
     · ricchezza e riserve: /risorse di plusApi, cioè /citizen-wealth
       (server/citizenWealth.js), una risposta per tutto il mondo. ⚠️ La mediana di un gruppo si fa sugli
       elenchi, mai sulle mediane delle nazioni;
     · unità: la directory già usata dal resto del tool, `rankings.muWealth`
       per nazione di registrazione, senza le mercenarie private.

   ── COSA NON FARE ────────────────────────────────────────────────
   Non sommare entrate, riserve e ricchezza delle unità in un «fondo di
   guerra»: sono grandezze diverse (un flusso, soldi dei cittadini, un
   valore di classifica) e lo Stato dispone solo del primo.

   ── SOLO PER I GOVERNI P.A.S.T.A. ────────────────────────────────
   Richiesta dell'utente (2026-12-24): «rendi questi dati visibili solo ai
   player dei governi di pasta». Tutta la sezione sta dietro
   isPastaGovernment() (govAccess.js): per gli altri non compare e non parte
   nessuna richiesta. Mediane e riserve sono chiuse anche sul server
   (server/plusApi/risorse.js); entrate e unità sono dati pubblici del gioco.

   Senza la rotta (server non rideployato) restano entrate e unità, e
   le altre parti dicono che il dato non c'è ancora.
   ══════════════════════════════════════════════════════════════ */

import '../styles/economyReport.css';
import { state } from '../diplomacy/state.js';
import { fetchMuDirectory, muType } from '../mu/api.js';
import { countryName, escapeHtml, flagImg, fmtCompact, fmtDate } from '../mu/ui.js';
import { tipAttr } from './chartTip.js';
import { isPastaGovernment } from './govAccess.js';
import { ricchezzaCittadini } from '../private/api.js';
import { t as tShared } from './i18n.js';
import { erT } from './economyReportI18n.js';

const TTL_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 10_000;
const TOP = 10;
const MIN_FOR_RANK = 20;   // una mediana su meno persone non si mette in classifica

const SOURCES = [
  ['development', 'sDev'], ['strategicResourcesBonus', 'sSr'], ['employeeIncomeTax', 'sTax'],
  ['managerIncomeTax', 'sMgr'], ['govType', 'sGov'],
];

/* ── Dati ──────────────────────────────────────────────────────── */

let _wealth = null;   // { at, p }

function fetchCitizenWealth() {
  if (_wealth && Date.now() - _wealth.at < TTL_MS) return _wealth.p;
  const p = (async () => {
    let timer;
    try {
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('timeout')), TIMEOUT_MS); });
      const json = await Promise.race([ricchezzaCittadini(), late]);
      return json?.data && json.levels ? json : null;
    } catch (err) {
      console.warn('WarEra+: /risorse non disponibile:', err.message);
      return null;
    } finally { clearTimeout(timer); }
  })();
  _wealth = { at: Date.now(), p };
  p.then(v => { if (!v && _wealth?.p === p) _wealth = null; });
  return p;
}

/** Percentile con interpolazione lineare, indice (N−1)·p, su un elenco ordinato. */
function percentile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  const lo = Math.floor(i);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (i - lo);
}
const quart = (arr) => ({ n: arr.length, q1: percentile(arr, .25), med: percentile(arr, .5), q3: percentile(arr, .75) });
const merged = (rows, k) => rows.flatMap(r => r[k]).sort((a, b) => a - b);

/** Le unità per nazione: { [countryId]: { state: [n, valore], para: […], list } }. */
function unitsByCountry(directory) {
  const out = {};
  for (const m of directory || []) {
    const type = muType(m);
    if (!m.country || type === 'privateMercenary') continue;
    const x = out[m.country] || (out[m.country] = { state: [0, 0], para: [0, 0], list: [] });
    const w = Number(m.rankings?.muWealth?.value) || 0;
    const slot = type === 'stateArmy' ? x.state : x.para;
    slot[0]++; slot[1] += w;
    x.list.push({ name: m.name || '—', w, type, country: m.country });
  }
  return out;
}

/** Tutto quello che si sa di un gruppo. Le parti senza dato restano null. */
function measure(ids, src) {
  const nations = ids.map(id => state.nationMap.get(id)).filter(Boolean);
  const income = { total: 0 };
  let known = 0;
  for (const [k] of SOURCES) income[k] = 0;
  for (const n of nations) {
    if (!n.income) continue;
    known++;
    income.total += (Number(n.income.total) || 0) * 24;
    for (const [k] of SOURCES) income[k] += (Number(n.income[k]) || 0) * 24;
  }
  const out = { states: nations.length, income: known ? income : null, c: null, s: null, res: null, mu: null };
  if (src.wealth) {
    const rows = ids.map(id => src.wealth.data[id]).filter(Boolean);
    out.citizens = rows.reduce((a, r) => a + r.n, 0);
    out.c = quart(merged(rows, 'c'));
    out.s = quart(merged(rows, 's'));
    const withRes = rows.filter(r => r.m != null);
    if (withRes.length) {
      const money = withRes.reduce((a, r) => a + r.m, 0), items = withRes.reduce((a, r) => a + r.i, 0);
      out.res = { money, items, total: money + items, known: withRes.reduce((a, r) => a + r.r, 0) };
    }
  }
  if (src.units) {
    const add = (k) => ids.reduce((a, id) => { const x = src.units[id]?.[k]; return x ? [a[0] + x[0], a[1] + x[1]] : a; }, [0, 0]);
    const st = add('state'), pa = add('para');
    out.mu = { state: st, para: pa, n: st[0] + pa[0], total: st[1] + pa[1] };
  }
  return out;
}

/* ── Pezzi di disegno ──────────────────────────────────────────── */

const locale = () => document.documentElement.lang || undefined;
const num = (v) => (v == null || !Number.isFinite(v) ? '—'
  : v.toLocaleString(locale(), { maximumFractionDigits: Math.abs(v) < 100 && v % 1 ? 1 : 0, useGrouping: 'always' }));
const pct = (a, tot) => (tot > 0 ? `${((a / tot) * 100).toLocaleString(locale(), { maximumFractionDigits: 1 })}%` : '—');
const dot = (g) => `<i class="wp-er-dot" style="background:${g.color}"></i>`;
const who = (g) => `<span class="wp-er-who">${dot(g)}<span>${escapeHtml(g.label)}</span></span>`;
const w = (v, max) => `${(max > 0 ? Math.max(0, (v / max) * 100) : 0).toFixed(2)}%`;
const T = (k, v) => escapeHtml(erT(k, v));
const loading = '<p class="wp-er-note">…</p>';
const block = (key, body, { sub = '', wide = false } = {}) => `
  <section class="wp-er-block${wide ? ' wp-er-wide' : ''}">
    <h4 data-sec="er-${key}">${T(key)}</h4>
    ${sub ? `<p class="wp-er-note">${escapeHtml(sub)}</p>` : ''}${body}
  </section>`;

/** Barre divise in due parti nel colore del gruppo: pieno e tenue. */
function twoPart(groups, parts, legend) {
  const max = Math.max(...parts.map(([a, b]) => a + b));
  return `<div class="wp-er-key"><span><i class="wp-er-full"></i>${escapeHtml(legend[0])}</span><span><i class="wp-er-soft"></i>${escapeHtml(legend[1])}</span></div>
    ${groups.map((g, i) => {
      const [a, b] = parts[i];
      return `<div class="wp-er-bar-row">
        ${groups.length > 1 ? who(g) : ''}<strong>${num(a + b)}</strong>
        <div class="wp-er-bar" style="--c:${g.color}"${tipAttr(g.label, `${legend[0]}\t${num(a)} (${pct(a, a + b)})`, `${legend[1]}\t${num(b)} (${pct(b, a + b)})`)}>
          <i class="wp-er-full" style="width:${w(a, max)}"></i><i class="wp-er-soft" style="width:${w(b, max)}"></i>
        </div></div>`;
    }).join('')}`;
}

/** Una classifica corta: nome, barra, valore. */
function shortList(title, rows) {
  if (!rows.length) return '';
  const max = rows[0].v;
  return `<h5>${escapeHtml(title)}</h5><ol class="wp-er-list">${rows.map(r => `
    <li${tipAttr(r.name, ...r.tip)}><span class="wp-er-list-name">${flagImg(r.country)}<span>${escapeHtml(r.name)}</span></span>
      <span class="wp-er-bar" style="--c:${r.color}"><i class="wp-er-full" style="width:${w(r.v, max)}"></i></span>
      <b>${escapeHtml(r.v < 1e4 ? num(Math.round(r.v)) : fmtCompact(r.v))}</b></li>`).join('')}</ol>`;
}

/* ── Sezioni ───────────────────────────────────────────────────── */

const MEASURES = [
  ['mIncome', m => m.income?.total],
  ['mReserves', m => m.res?.total],
  ['mMedC', m => m.c?.med, m => m.c?.n],
  ['mMedS', m => m.s?.med, m => m.s?.n],
  ['mMu', m => m.mu?.total],
  ['mStates', m => m.states],
  ['mCitizens', m => m.citizens],
  ['mC', m => m.c?.n],
  ['mS', m => m.s?.n],
  ['mUnits', m => m.mu?.n],
];

function summaryHtml(groups, ms, peers, levels) {
  const two = groups.length > 1;
  // Una misura che non ha nessuno (server senza la rotta) non è una riga di trattini.
  const rows = MEASURES.filter(([k, get]) => ms.some(m => get(m) != null) && (k !== 'mStates' || ms.some(m => m.states > 1))).map(([key, get, size]) => {
    const label = T(key, { l: levels?.citizen ?? 20 });
    const vals = ms.map(get);
    let last = '';
    if (two) {
      const [a, b] = vals;
      if (a != null && b != null && a !== b && Math.min(a, b) > 0) {
        const g = groups[a > b ? 0 : 1];
        const d = Math.max(a, b) / Math.min(a, b) - 1;
        last = `<span title="${escapeHtml(g.label)}">${dot(g)}+${(d * 100).toLocaleString(locale(), { maximumFractionDigits: d < .1 ? 1 : 0 })}%</span>`;
      } else last = '—';
    } else if (peers?.length) {
      const all = peers.filter(p => !size || size(p) >= MIN_FOR_RANK).map(get).filter(v => v > 0);
      const ok = vals[0] > 0 && (!size || size(ms[0]) >= MIN_FOR_RANK);
      last = ok ? T('rankOf', { r: 1 + all.filter(v => v > vals[0]).length, n: all.length }) : '—';
    }
    return `<tr><th scope="row">${label}</th>${vals.map(v => `<td>${num(v)}</td>`).join('')}<td class="wp-er-last">${last}</td></tr>`;
  }).join('');
  return block('summary', `<table class="wp-er-table wp-er-sum" data-nosort>
    <thead><tr><th>${T('measure')}</th>${groups.map(g => `<th>${two ? who(g) : T('now')}</th>`).join('')}<th>${T(two ? 'ahead' : 'rank')}</th></tr></thead>
    <tbody>${rows}</tbody></table>`);
}

function incomeHtml(groups, ms) {
  if (!ms.some(m => m.income)) return '';
  const inc = ms.map(m => m.income || Object.fromEntries([['total', 0], ...SOURCES.map(([k]) => [k, 0])]));
  // La barra mostra ciò che entra: un effetto del governo negativo sta solo in tabella.
  const max = Math.max(...inc.map(x => SOURCES.reduce((a, [k]) => a + Math.max(0, x[k]), 0)));
  const bars = groups.map((g, i) => `<div class="wp-er-bar-row">
      ${groups.length > 1 ? who(g) : ''}<strong>${num(inc[i].total)}</strong>
      <div class="wp-er-bar">${SOURCES.map(([k, lab], j) => (inc[i][k] > 0
        ? `<i class="wp-er-s${j}" style="width:${w(inc[i][k], max)}"${tipAttr(groups.length > 1 ? g.label : erT(lab), `${erT(lab)}\t${num(inc[i][k])}`, `%\t${pct(inc[i][k], inc[i].total)}`)}></i>` : '')).join('')}</div></div>`).join('');
  const line = (label, vals, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><th scope="row">${label}</th>${vals.map(v => `<td>${v}</td>`).join('')}</tr>`;
  const share = (x, k) => `${num(x[k])}<small>${pct(x[k], x.total)}</small>`;
  return block('incTitle', `${bars}
    <table class="wp-er-table" data-nosort>
      <thead><tr><th>${T('source')}</th>${groups.map(g => `<th>${groups.length > 1 ? who(g) : T('mIncome')}</th>`).join('')}</tr></thead>
      <tbody>${SOURCES.map(([k, lab], j) => line(`<i class="wp-er-dot wp-er-s${j}"></i>${T(lab)}`, inc.map(x => share(x, k)))).join('')}
        ${line(T('total'), inc.map(x => num(x.total)), 'wp-er-total')}</tbody>
      <tbody><tr class="wp-er-sep"><th colspan="${groups.length + 1}">${T('proj')}</th></tr>
        ${line(T('p1'), inc.map(x => num(x.total / 24)))}${line(T('p7'), inc.map(x => num(x.total * 7)))}${line(T('p30'), inc.map(x => num(x.total * 30)))}</tbody>
    </table>`);
}

function distHtml(groups, ms, wealth) {
  const lv = wealth.levels;
  const max = Math.max(1, ...ms.flatMap(m => [m.c.q3 || 0, m.s.q3 || 0])) * 1.04;
  const part = (k, title) => `<h5>${title}</h5>${groups.map((g, i) => {
    const q = ms[i][k];
    if (!q.n) return `<div class="wp-er-bar-row">${groups.length > 1 ? who(g) : ''}<strong>—</strong></div>`;
    const at = v => `${((v / max) * 100).toFixed(2)}%`;
    return `<div class="wp-er-bar-row">${groups.length > 1 ? who(g) : ''}<span class="wp-er-n">${T('people', { n: num(q.n) })}</span>
      <div class="wp-er-box" style="--c:${g.color}"${tipAttr(g.label, `${erT('q1')}\t${num(q.q1)}`, `${erT('med')}\t${num(q.med)}`, `${erT('q3')}\t${num(q.q3)}`)}>
        <i class="wp-er-range" style="inset-inline-start:${at(q.q1)};width:${at(q.q3 - q.q1)}"></i><i class="wp-er-med" style="inset-inline-start:${at(q.med)}"></i></div>
      <div class="wp-er-q" style="--a:${at(q.q1)};width:${at(q.q3 - q.q1)}"><span>${num(q.q1)}</span><strong>${num(q.med)}</strong><span>${num(q.q3)}</span></div></div>`;
  }).join('')}`;
  return block('distTitle', part('c', T('mC', { l: lv.citizen })) + part('s', T('soldiersFrom', { l: lv.soldier, d: fmtCompact(lv.soldierDamage) })), { sub: erT('distSub') });
}

function reservesHtml(groups, ms, wealth) {
  if (!ms.some(m => m.res)) return block('resTitle', `<p class="wp-er-note">${T('noServer')}</p>`);
  const top = groups.flatMap(g => g.ids.map(id => ({ id, g, r: wealth.data[id] })))
    .filter(x => x.r?.m != null).map(x => ({ name: countryName(x.id), country: x.id, color: x.g.color, v: x.r.m + x.r.i, tip: [`${erT('money')}\t${num(x.r.m)}`, `${erT('items')}\t${num(x.r.i)}`] }))
    .sort((a, b) => b.v - a.v).slice(0, TOP);
  return block('resTitle', twoPart(groups, ms.map(m => [m.res?.money || 0, m.res?.items || 0]), [erT('money'), erT('items')])
    + (groups.some(g => g.ids.length > 1) ? shortList(erT('topStates'), top) : ''), { sub: erT('resSub') });
}

function unitsHtml(groups, ms, units) {
  const top = groups.flatMap(g => g.ids.flatMap(id => (units[id]?.list || []).map(u => ({ ...u, color: g.color }))))
    .filter(u => u.w > 0).sort((a, b) => b.w - a.w).slice(0, TOP)
    .map(u => ({ name: u.name, country: u.country, color: u.color, v: u.w, tip: [countryName(u.country), erT(u.type === 'stateArmy' ? 'muState' : 'muPara'), num(u.w)] }));
  const rows = ['state', 'para'].map(k => `<tr><th scope="row">${T(k === 'state' ? 'muState' : 'muPara')}</th>${ms.map(m => `<td>${num(m.mu[k][1])}<small>${T('nUnits', { n: num(m.mu[k][0]) })}</small></td>`).join('')}</tr>`).join('');
  return block('muTitle', `<div class="wp-er-cols"><div>${twoPart(groups, ms.map(m => [m.mu.state[1], m.mu.para[1]]), [erT('muState'), erT('muPara')])}
    <table class="wp-er-table" data-nosort><thead><tr><th></th>${groups.map(g => `<th>${groups.length > 1 ? who(g) : T('now')}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>
    <div>${shortList(erT('topUnits'), top)}</div></div>`, { sub: erT('muSub'), wide: true });
}

/* La tabella per Stato: tre viste, perché venti colonne non si leggono. */
const VIEWS = ['vInc', 'vCit', 'vRes'];
let _view = 'vInc';

function stateTable(groups, src) {
  const rows = groups.flatMap(g => g.ids.map(id => ({ id, g, n: state.nationMap.get(id), m: measure([id], src) }))).filter(r => r.n);
  const cols = {
    vInc: [
      [erT('gov'), r => (r.n.govType ? tShared(`gov_${r.n.govType}`) : '—')],
      ...SOURCES.map(([k, lab]) => [erT(lab), r => r.m.income?.[k]]),
      [erT('total'), r => r.m.income?.total],
    ],
    vCit: [
      [erT('mCitizens'), r => r.m.citizens],
      ...['c', 's'].flatMap(k => [
        [k === 'c' ? erT('mC', { l: src.wealth?.levels.citizen ?? 20 }) : erT('mS'), r => r.m[k]?.n],
        ...['q1', 'med', 'q3'].map(q => [erT(k === 'c' ? 'ofC' : 'ofS', { x: erT(q) }), r => r.m[k]?.[q]]),
      ]),
    ],
    vRes: [
      [erT('money'), r => r.m.res?.money], [erT('items'), r => r.m.res?.items], [erT('mReserves'), r => r.m.res?.total],
      ...['state', 'para'].flatMap(k => {
        const lab = erT(k === 'state' ? 'muState' : 'muPara');
        return [[lab, r => r.m.mu?.[k][0]], [erT('wealthOf', { x: lab }), r => r.m.mu?.[k][1]]];
      }),
      [erT('mMu'), r => r.m.mu?.total],
    ],
  }[_view];
  // L'ordine di partenza: la colonna che dà il nome alla vista.
  const main = { vInc: cols.at(-1), vCit: cols[3], vRes: cols[2] }[_view][1];
  rows.sort((a, b) => (main(b) ?? -1) - (main(a) ?? -1));
  const cell = (v) => (typeof v === 'string' ? `<td class="wp-er-txt">${escapeHtml(v)}</td>` : `<td>${num(v)}</td>`);
  return `<div class="wp-er-scroll" tabindex="0"><table class="wp-er-table wp-er-states">
    <thead><tr><th>${T('state')}</th>${cols.map(([lab]) => `<th>${escapeHtml(lab)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr><td><span class="wp-er-who">${groups.length > 1 ? dot(r.g) : ''}${flagImg(r.id)}<span>${escapeHtml(r.n.name || '—')}</span></span></td>${cols.map(([, get]) => cell(get(r))).join('')}</tr>`).join('')}</tbody>
  </table></div>`;
}

const statesHtml = (groups, src) => block('byState', `
  <div class="wp-er-views" role="group">${VIEWS.map(v => `<button type="button" data-er-view="${v}" aria-pressed="${v === _view}">${T(v)}</button>`).join('')}</div>
  <div class="wp-er-states-host">${stateTable(groups, src)}</div>`, { wide: true });

function howHtml(ms, wealth) {
  const sum = (get) => ms.reduce((a, m) => a + (get(m) || 0), 0);
  const res = wealth?.reservesDay
    ? `<p>${T('howRes', { d: fmtDate(`${wealth.reservesDay}T12:00:00Z`), r: num(sum(m => m.res?.known)), n: num(sum(m => m.citizens)) })}</p>` : '';
  return `<details class="wp-er-how wp-er-wide"><summary>${T('how')}</summary><p>${T('howInc')}</p>${wealth ? `<p>${T('howWealth')}</p>` : ''}${res}<p>${T('howMu')}</p></details>`;
}

/* ── Ingresso ──────────────────────────────────────────────────── */

/**
 * @param {HTMLElement} host
 * @param {Array<{label, color, ids: string[]}>} groups  uno o due
 * @param {{ title?: boolean, titleClass?: string, peers?: string[][] }} opts
 *   peers: gli id di ogni gruppo con cui mettere in classifica un gruppo solo.
 */
export async function renderEconomyReport(host, groups, { title = true, titleClass = 'wp-er-title', peers = [] } = {}) {
  const list = groups.filter(g => g.ids.length);
  if (!host || !list.length) { if (host) host.innerHTML = ''; return; }
  const run = {};
  host._erRun = run;
  if (!(await isPastaGovernment())) { if (host._erRun === run) host.innerHTML = ''; return; }
  if (host._erRun !== run) return;
  const head = title ? `<h3 class="${titleClass}">${T('title')}</h3>` : '';

  const paint = (src, ready) => {
    const ms = list.map(g => measure(g.ids, src));
    const ranked = ready && list.length === 1 ? peers.map(ids => measure(ids, src)) : [];
    const missing = (key, msg) => block(key, ready ? `<p class="wp-er-note">${T(msg)}</p>` : loading);
    host.innerHTML = `<div class="wp-er">${head}<p class="wp-er-note">${T('sub')}</p>
      <div class="wp-er-grid">
        ${summaryHtml(list, ms, ranked, src.wealth?.levels)}
        ${incomeHtml(list, ms)}
        ${src.wealth ? distHtml(list, ms, src.wealth) : missing('distTitle', 'noServer')}
        ${src.wealth ? reservesHtml(list, ms, src.wealth) : (ready ? '' : missing('resTitle', 'noServer'))}
        ${src.units ? unitsHtml(list, ms, src.units) : missing('muTitle', 'noMu')}
        ${ready && list.some(g => g.ids.length > 1) ? statesHtml(list, src) : ''}
        ${ready ? howHtml(ms, src.wealth) : ''}
      </div></div>`;
    host.querySelector('.wp-er-views')?.addEventListener('click', (e) => {
      const b = e.target.closest('[data-er-view]');
      if (!b || b.dataset.erView === _view) return;
      _view = b.dataset.erView;
      host.querySelectorAll('[data-er-view]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
      host.querySelector('.wp-er-states-host').innerHTML = stateTable(list, src);
    });
  };

  // Le entrate sono già in memoria: si vedono subito, il resto arriva.
  paint({ wealth: null, units: null }, false);
  const [wealth, directory] = await Promise.all([fetchCitizenWealth(), fetchMuDirectory().catch(() => null)]);
  if (host._erRun !== run) return;
  paint({ wealth, units: directory ? unitsByCountry(directory) : null }, true);
}
