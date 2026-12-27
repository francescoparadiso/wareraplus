/* ══════════════════════════════════════════════════════════════
   WarEra+ — Time machine: il pannello a destra
   ------------------------------------------------------------------
   Prima c'erano tre riquadri sparsi (orologio in alto a sinistra,
   classifica a destra, scheda della nazione in basso a sinistra), con uno
   stile loro. Ora la time machine ha lo stesso pannello delle altre viste
   della mappa, nello stesso posto e con la stessa grammatica di riga (il
   colore della mappa a sinistra, dietro il riempimento = quanto pesa):

   · all'apertura la classifica del territorio di quell'istante, con quante
     regioni ognuno ha preso o perso nei 7 giorni prima, e le battaglie del
     giorno;
   · con una nazione selezionata, lei: regioni, presidente, tesoro,
     alleanza, guerre, patti e battaglie DI QUEL GIORNO, che cambiano
     mentre il tempo scorre.

   È un elemento a parte (#wp-tm-panel) e non #wp-country-panel: quello
   racconta oggi, e mescolare i due vorrebbe dire una scheda mezza storica
   e mezza no.

   Durante la riproduzione le righe NON si riscrivono: ogni nazione tiene la
   sua, e cambiano solo i numeri diversi da prima. Il vecchio innerHTML con
   cento bandiere a ogni conquista era una fetta del lag.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { COLORS } from '../diplomacy/config.js';
import { BORDER_COLORS } from '../diplomacy/borderStyle.js';
import { escapeHtml } from '../diplomacy/utils.js';
import { t } from '../shared/i18n.js';
import { fuoriPortata } from './timeMachineDay.js';
import { tmT } from './timeMachineI18n.js';
import { mountBlocs, renderBlocs, resetBlocs } from './timeMachineBlocs.js';
import { attachPanelHandle } from '../panel/panelResize.js';

const TOP = 20;
const BATTLES_TOP = 8;
// Nettrix ha reso possibile lo storico: il ringraziamento resta, in fondo.
const NETTRIX_URL = 'https://app.warera.io/user/69baf405edc9a346931b27c5';

let _el, _list, _body, _on;
let _showAll = false;
let _focusHtml = '', _battlesHtml = '';
const _rows = new Map();     // countryId → { el, n, d, rank, w }

const nameOf = id => state.nationMap.get(id)?.name || String(id);
const flag = (code, cls = 'wp-tm-flag') => (code
  ? `<img class="${cls}" src="https://media.warera.io/images/flags/${escapeHtml(String(code).toLowerCase())}.svg?v=16" alt="" onerror="this.style.visibility='hidden'">`
  : `<span class="${cls}"></span>`);

export function fmtCompact(v) {
  const n = Number(v) || 0;
  for (const [k, s] of [[1e9, 'B'], [1e6, 'M'], [1e3, 'k']]) if (n >= k) return `${(n / k).toFixed(1)}${s}`;
  return String(Math.round(n));
}

/** `handlers`: { onFocus(id), onBack(), onClose(), onRegion(regionId) } */
export function ensurePanel(handlers) {
  _on = handlers;
  if (_el) return _el;
  _el = document.createElement('aside');
  _el.id = 'wp-tm-panel';
  _el.className = 'wp-panel';
  _el.setAttribute('aria-label', 'Time machine');
  _el.innerHTML = `
    <div class="wp-panel-resize-handle" aria-hidden="true"></div>
    <button type="button" class="wp-panel-close" data-tm-close>✕</button>
    <div class="wp-tm-main">
      <div class="wp-tm-title">Time machine</div>
      <div class="wp-tm-seg" role="group"><button type="button" data-view="nations"></button><button type="button" data-view="blocs"></button></div>
    </div>
    <div class="wp-tm-blocs" hidden></div>
    <div class="wp-tm-main" data-part="nations">
      <dl class="wp-tm-figs"><div><dd data-f="nations"></dd><dt></dt></div><div><dd data-f="moved"></dd><dt></dt></div><div><dd data-f="battles"></dd><dt></dt></div></dl>
      <div class="wp-tm-listhead"></div>
      <div class="wp-tm-list" data-nosort></div>
      <button type="button" class="wp-tm-all" data-tm-all></button>
      <div class="wp-tm-battles"></div>
    </div>
    <div class="wp-tm-nation" hidden></div>
    <a class="wp-tm-credit" href="${NETTRIX_URL}" target="_blank" rel="noopener"><span></span> <strong>Nettrix</strong> ↗</a>`;
  document.body.appendChild(_el);
  attachPanelHandle(_el.querySelector('.wp-panel-resize-handle'));
  mountBlocs(_el.querySelector('.wp-tm-blocs'), { onBloc: _on.onBloc, onNation: _on.onFocus, onGoTo: _on.onGoTo, onRefresh: _on.onRefresh });
  _list = _el.querySelector('.wp-tm-list');
  _body = _el.querySelector('.wp-tm-nation');
  _el.addEventListener('click', (e) => {
    const hit = s => e.target.closest(s);
    if (hit('[data-tm-close]')) _on.onClose();
    else if (hit('[data-tm-back]')) _on.onBack();
    else if (hit('[data-view]')) _on.onView(hit('[data-view]').dataset.view);
    else if (hit('[data-tm-all]')) { _showAll = true; _on.onRefresh(); }
    else if (hit('[data-cid]')) _on.onFocus(hit('[data-cid]').dataset.cid);
    else if (hit('[data-rid]')) _on.onRegion(hit('[data-rid]').dataset.rid);
  });
  refreshPanelTexts();
  return _el;
}

export function refreshPanelTexts() {
  if (!_el) return;
  const dt = _el.querySelectorAll('.wp-tm-figs dt');
  [tmT('nations'), tmT('moved'), tmT('battles')].forEach((s, i) => { dt[i].textContent = s; });
  _el.querySelector('.wp-tm-listhead').textContent = tmT('regions7');
  _el.querySelector('[data-view="nations"]').textContent = tmT('vNations');
  _el.querySelector('[data-view="blocs"]').textContent = tmT('blocs');
  resetBlocs();
  _el.querySelector('.wp-tm-credit span').textContent = t('tm_credit_prefix');
  _el.querySelector('[data-tm-close]').setAttribute('aria-label', t('tm_close'));
  _focusHtml = _battlesHtml = '';
}

export function showPanel(on) {
  if (!_el) return;
  _el.classList.toggle('open', on);
  _el.inert = !on;
}
export const panelIsOpen = () => Boolean(_el?.classList.contains('open'));

// ==================== CLASSIFICA ====================

function _row(id) {
  let r = _rows.get(id);
  if (r) return r;
  const el = document.createElement('button');
  el.type = 'button';
  el.className = 'wp-tm-row';
  el.dataset.cid = id;
  el.style.setProperty('--c', state.nationBaseColorMap.get(id) || '#8b949e');
  el.innerHTML = `<span class="wp-tm-rank"></span>${flag(state.nationMap.get(id)?.code)}<span class="wp-tm-name">${escapeHtml(nameOf(id))}</span><span class="wp-tm-delta"></span><b></b>`;
  const [rank, , , delta, count] = el.children;
  r = { el, rank, delta, count, v: {} };
  _rows.set(id, r);
  return r;
}

/** Scrive solo ciò che è cambiato. */
function _set(r, key, value, write) {
  if (r.v[key] === value) return;
  r.v[key] = value;
  write(value);
}

export function renderRanking({ owners, change, day, dayKey }) {
  const counts = new Map();
  for (const rid in owners) if (owners[rid]) counts.set(owners[rid], (counts.get(owners[rid]) || 0) + 1);
  // A parità di regioni si va per nome: senza, a ogni conquista le righe
  // pari si scambierebbero di posto a caso.
  const ranked = [...counts].sort((a, b) => b[1] - a[1] || nameOf(a[0]).localeCompare(nameOf(b[0])));
  const max = ranked[0]?.[1] || 1;
  const shown = _showAll ? ranked : ranked.slice(0, TOP);

  shown.forEach(([id, n], i) => {
    const r = _row(id), d = change.delta.get(id) || 0;
    _set(r, 'rank', i + 1, v => { r.rank.textContent = v; });
    _set(r, 'n', n, v => { r.count.textContent = v; });
    _set(r, 'w', Math.round(n / max * 100), v => { r.el.style.setProperty('--w', `${v}%`); });
    _set(r, 'd', d, v => { r.delta.textContent = v > 0 ? `+${v}` : v < 0 ? `−${-v}` : ''; r.delta.className = `wp-tm-delta ${v > 0 ? 'is-up' : v < 0 ? 'is-down' : ''}`; });
    if (_list.children[i] !== r.el) _list.insertBefore(r.el, _list.children[i] || null);
  });
  while (_list.children.length > shown.length) _list.lastChild.remove();

  const all = _el.querySelector('[data-tm-all]');
  all.hidden = _showAll || ranked.length <= TOP;
  all.textContent = tmT('all', { n: ranked.length });

  const known = day?.battles && !fuoriPortata(day, dayKey, 'battles');
  const f = k => _el.querySelector(`[data-f="${k}"]`);
  f('nations').textContent = ranked.length;
  f('moved').textContent = change.changed;
  f('battles').textContent = known ? day.battles.length : '—';
  _renderBattles(day, dayKey);
}

const _weight = b => b.hits ?? ((b.attackerDamage || 0) + (b.defenderDamage || 0));

/* Le due metà dell'archivio portano colonne diverse (colpi nei giorni
   importati, danno nei nostri scatti): si mostra quella che c'è. Giorno mai
   arrivato = nessuna sezione: vuota direbbe "quel giorno non si combatteva". */
function _renderBattles(day, dayKey) {
  let html = '';
  if (day?.battles) {
    const out = fuoriPortata(day, dayKey, 'battles');
    const rows = [...day.battles].sort((a, b) => _weight(b) - _weight(a));
    html = `<h3>${escapeHtml(t('tm_day_battles'))}</h3>`;
    if (out || !rows.length) html += `<p class="wp-tm-dim">${escapeHtml(t(out ? 'tm_day_out_of_range' : 'tm_day_no_battles'))}</p>`;
    else {
      html += rows.slice(0, BATTLES_TOP).map(b => {
        const w = _weight(b), unit = b.hits != null ? 'tm_day_hits' : 'tm_day_damage';
        const tag = b.regionId ? 'button type="button"' : 'div';
        return `<${tag} class="wp-tm-batt"${b.regionId ? ` data-rid="${escapeHtml(b.regionId)}"` : ''}>
          ${flag(b.attackerCode)}<span class="wp-tm-name">${escapeHtml(b.attackerName || '—')}</span><i>→</i>${flag(b.defenderCode)}<span class="wp-tm-name">${escapeHtml(b.defenderName || '—')}</span>
          <span class="wp-tm-num">${w > 0 ? `${fmtCompact(w)} <small>${escapeHtml(t(unit))}</small>` : ''}</span></${tag.split(' ')[0]}>`;
      }).join('');
      if (rows.length > BATTLES_TOP) html += `<p class="wp-tm-dim">+${rows.length - BATTLES_TOP}</p>`;
    }
  }
  if (html === _battlesHtml) return;
  _battlesHtml = html;
  _el.querySelector('.wp-tm-battles').innerHTML = html;
}

// ==================== LA NAZIONE SELEZIONATA ====================

const _chip = id => `<button type="button" class="wp-tm-chip" data-cid="${escapeHtml(id)}">${flag(state.nationMap.get(id)?.code)}${escapeHtml(nameOf(id))}</button>`;

function _group(label, ids, color, empty = '', count = ids?.length) {
  if (!ids?.length && !empty) return '';
  return `<h3><i style="background:${color}"></i>${escapeHtml(label)}${count ? ` <span>${count}</span>` : ''}</h3>
    ${ids?.length ? `<div class="wp-tm-chips">${ids.map(_chip).join('')}</div>` : `<p class="wp-tm-dim">${escapeHtml(empty)}</p>`}`;
}

/** Classifica delle nazioni o vista «Alleanze» (2026-12-26). */
export function renderOverview(view, f) {
  renderNation(null, view);
  if (view === 'blocs') renderBlocs(f);
  else renderRanking(f);
}

/** `null` = torna all'elenco (`view`: nazioni o alleanze). */
export function renderNation(f, view = 'nations') {
  _body.hidden = !f;
  const [head, nations] = _el.querySelectorAll('.wp-tm-main');
  head.hidden = Boolean(f);
  nations.hidden = Boolean(f) || view === 'blocs';
  _el.querySelector('.wp-tm-blocs').hidden = Boolean(f) || view !== 'blocs';
  head.querySelectorAll('[data-view]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.view === view)));
  if (!f) { _focusHtml = ''; return; }
  const { id, owners, change, since, president, day, dayKey, dip, alliance: al, back } = f;
  let regions = 0;
  for (const rid in owners) if (owners[rid] === id) regions++;
  const d = change.delta.get(id) || 0;
  const code = state.nationMap.get(id)?.code;
  const fig = (v, label) => `<div><dd>${v}</dd><dt>${escapeHtml(label)}</dt></div>`;

  let html = `<button type="button" class="wp-tm-back" data-tm-back>← ${escapeHtml(back || tmT('back'))}</button>
    <div class="wp-tm-title">${flag(code, 'wp-tm-flag is-big')}${escapeHtml(nameOf(id))}</div>
    <dl class="wp-tm-figs">${fig(`${regions}${d ? ` <small class="${d > 0 ? 'is-up' : 'is-down'}">${d > 0 ? '+' : '−'}${Math.abs(d)}</small>` : ''}`, t('tm_focus_regions'))}
      ${dip?.wealth != null ? fig(fmtCompact(dip.wealth), t('tm_focus_treasury')) : ''}</dl>`;
  if (president) html += `<p>${escapeHtml(t('tm_focus_president'))}: <strong>${escapeHtml(president)}</strong></p>`;
  if (since) html += `<p class="wp-tm-dim">${escapeHtml(since)}</p>`;

  // L'alleanza nella forma del sistema in vigore quel giorno (coppie fino al
  // 10 giugno 2026, blocchi dopo). Senza dati la sezione non c'è.
  if (al?.tipo === 'blocco') {
    html += al.id
      ? `${_group(t('tm_focus_alliance'), al.membri, BORDER_COLORS.ALLIANCE, ' ', al.membri.length + 1)}`.replace('</h3>', `</h3><p><strong>${escapeHtml(al.nome || '—')}</strong>${al.allora ? ` <span class="wp-tm-dim">${escapeHtml(t('tm_focus_then', { name: al.allora }))}</span>` : ''}</p>`)
      : _group(t('tm_focus_alliance'), [], BORDER_COLORS.ALLIANCE, t('tm_focus_no_alliance'));
  } else if (al?.tipo === 'bilaterale') {
    html += _group(t('tm_focus_allies'), al.alleati, COLORS.ALLY_DIRECT, t('tm_focus_no_allies'));
  }

  if (day && fuoriPortata(day, dayKey)) html += `<p class="wp-tm-dim">${escapeHtml(t('tm_day_out_of_range'))}</p>`;
  else if (dip) {
    html += _group(t('tm_day_wars'), dip.wars, COLORS.WAR_DIRECT, t('tm_day_no_wars'))
      + _group(t('tm_day_sworn'), dip.sworn ? [dip.sworn] : [], COLORS.SWORN_ENEMY)
      + _group(t('tm_day_pacts'), dip.pacts, COLORS.DEFENSIVE_PACT);
  }
  if (code && day?.battles && !fuoriPortata(day, dayKey, 'battles')) {
    const c = code.toLowerCase();
    const mine = day.battles.filter(b => [b.attackerCode, b.defenderCode].some(x => String(x || '').toLowerCase() === c));
    html += `<h3>${escapeHtml(t('tm_day_battles'))}${mine.length ? ` <span>${mine.length}</span>` : ''}</h3>`;
    html += mine.length ? mine.slice(0, BATTLES_TOP).map(b => {
      const attacks = String(b.attackerCode || '').toLowerCase() === c;
      const tag = b.regionId ? 'button type="button"' : 'div';
      return `<${tag} class="wp-tm-batt"${b.regionId ? ` data-rid="${escapeHtml(b.regionId)}"` : ''}><i>${attacks ? '⚔' : '🛡'}</i>${flag(attacks ? b.defenderCode : b.attackerCode)}<span class="wp-tm-name">${escapeHtml((attacks ? b.defenderName : b.attackerName) || '—')}</span></${tag.split(' ')[0]}>`;
    }).join('') + (mine.length > BATTLES_TOP ? `<p class="wp-tm-dim">+${mine.length - BATTLES_TOP}</p>` : '')
      : `<p class="wp-tm-dim">${escapeHtml(t('tm_day_no_battles'))}</p>`;
  }
  if (html === _focusHtml) return;
  _focusHtml = html;
  _body.innerHTML = html;
}
