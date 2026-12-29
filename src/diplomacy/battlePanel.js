/* ══════════════════════════════════════════════════════════════
   WarEra+ — Il pannello di una battaglia aperta sulla mappa
   ------------------------------------------------------------------
   Sostituisce (2026-12-24) la scheda in basso al centro, che copriva la
   regione contesa e la legenda, dava allo stesso lato tre colori e
   ripeteva il danno in quattro punti senza dire com'era andata. Qui: a
   destra, o foglio dal basso sotto i 768 px, e la mappa che si centra da
   sola su chi combatte.

   In alto quello che serve sempre: chi, i punti del round, quando si
   arriva a 300, una frase che dice cosa sta succedendo. Sotto, tre viste
   (richiesta dell'utente):
     · Fronte — il muro di adesso e, sotto, la sua SCIA: lo stesso muro
       nel tempo. Trascinandola la battaglia torna a quell'ora, sulla
       mappa e nel pannello. Fa il lavoro di replay, momentum e barre;
     · Spese — taglia in palio, taglie e contratti, pagato e incassato
       nazione per nazione, soldi mandati ai belligeranti. La usano in
       molti: c'è tutto quello che c'era nella scheda, niente di meno;
     · Chi combatte — tutte le nazioni, con due decimali.

   Da dove vengono i dati, senza una richiesta in più di prima:
     · muro, punti e classifiche dal vivo: battleFront.js (onUpdate);
     · il passato: battleReplay.js (/battle-timeline), che ridisegna anche
       la mappa. Senza server la scia manca e lo si dice, il resto c'è;
     · spese: battleSpending.js e battles/moneyTransfers.js, solo quando si
       apre la loro vista.
   ══════════════════════════════════════════════════════════════ */

import maplibregl from 'maplibre-gl';
import { state } from './state.js';
import { escapeHtml } from './utils.js';
import { setBattleRegionShare } from './map.js';
import { completeNations } from './battleHeatmap.js';
import { battleFlowPoints, focusBattleFlow } from './battleFlows.js';
import { attachBattleReplay, replay } from './battleReplay.js';
import { bT, clock, dmg, flagHtml, kindText, money, nameOf, pct, rate, stakeText } from './battleTexts.js';
import { stimaBattaglia, oraCorta, fraQuanto } from '../shared/battleTiming.js';
import { animationsOn } from '../shared/motion.js';
import { trackEvent } from '../shared/analytics.js';

const TICK_MS = 120000;
const HOLD_MS = 20 * 60000;       // un sorpasso conta se tiene venti minuti
const TABS = ['front', 'money', 'who'];
const X_ICON = '<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

let P = null;            // la battaglia aperta (vedi openBattlePanel)
let _tab = 'front';      // resta fra una battaglia e l'altra: chi guarda le spese le confronta
let el = null;
let viewBtn = null;

const $ = (sel) => el.querySelector(sel);
const phone = () => window.innerWidth <= 768;
const setHtml = (node, html) => { if (node && node._html !== html) { node._html = html; node.innerHTML = html; } };
const side = (id) => ({ defender: P.d.battle.defender?.country, attacker: P.d.battle.attacker?.country }[id]);

export const battlePanelId = () => P?.id ?? null;

/* ── Aprire e chiudere ── */

export function openBattlePanel(d, { onClose, camera } = {}) {
  const before = P?.camera || camera;      // da una battaglia all'altra si torna alla vista di partenza
  if (P) detach();
  build();
  P = {
    id: d.battle._id, d, onClose, live: null, nations: null, loaded: false, over: null,
    view: 'all', moved: false, spend: null, spendAt: 0, flips: null, chart: null,
    camera: before || { center: state.map.getCenter(), zoom: state.map.getZoom() },
  };
  import('./nationTooltip.js').then(m => m.hide());
  park();
  document.body.classList.add('wp-battle-open');
  el.classList.toggle('is-open', !phone());
  el.setAttribute('aria-label', d.regionName || kindText(d.battle, 1));
  el.hidden = viewBtn.hidden = false;
  el.scrollTop = 0;
  texts();
  attachBattleReplay(onReplay);
  const id = P.id;
  import('./battleFront.js').then(m => {
    if (P?.id !== id) return;
    P.front = m;
    m.mountBattleFront($('.wp-bp-wall'), id, { onUpdate: onLive, labels: { loading: bT('loading'), lost: bT('lost') } });
  });
  render();
}

export function closeBattlePanel() {
  if (!P) return;
  const { camera, moved } = P;
  detach();
  P = null;
  el.hidden = viewBtn.hidden = true;
  document.body.classList.remove('wp-battle-open', 'wp-battle-parked');
  state.map?.setPadding?.({ top: 0, right: 0, bottom: 0, left: 0 });
  // Si torna dov'era la mappa, a meno che nel frattempo l'abbia mossa lui.
  if (!moved && camera) state.map?.easeTo({ ...camera, duration: animationsOn() ? 600 : 0 });
}

/* Il pannello della vista o della nazione sta nello stesso posto: si mette da
   parte senza chiuderlo, così uscendo dalla battaglia è ancora lì. Se però
   qualcuno ci apre un'altra nazione (preferiti, menu) vince lei, vedi render. */
function park() {
  document.body.classList.toggle('wp-battle-parked', document.body.classList.contains('wp-panel-open'));
  import('../panel/countryPanel.js').then(m => {
    if (P) { P.nationNow = m.getCurrentNationId; P.nation = m.getCurrentNationId(); }
  }).catch(() => {});
}

function detach() {
  attachBattleReplay(null);
  focusBattleFlow(null);
  clearTimeout(P.spendTimer);
  P.front?.unmountBattleFront();
}

/** Dal giro dei segnaposto (30 s): round vinti, tick, durata. */
export function updateBattlePanel(d) {
  if (!P || d.battle._id !== P.id) return;
  P.d = d;
  render();
}

/* ── Dal vivo ── */

function onLive(u) {
  if (!P) return;
  P.live = u;
  if (u.nations?.length) P.nations = u.nations;
  if (u.live?.isActive === false) {
    const h = u.live.roundHistory || [];
    const w = (s) => h.filter(r => r.wonBy === s).length;
    P.over = w('attacker') > w('defender') ? 'attacker' : 'defender';
  }
  const s = now();
  if (u.round && replay.feed([Date.now(), s.round, 0, u.totalAtk, u.totalDef, s.a, s.d])) P.flips = null;
  if (replay.time() == null) render();
}

function onReplay() {
  if (!P) return;
  P.flips = null;
  render();
}

/** Il round in corso, dalla lettura più fresca che c'è. */
function now() {
  const b = P.d.battle, r = P.live?.round, hist = P.live?.live?.roundHistory;
  const wins = (s) => (hist ? hist.filter(x => x.wonBy === s).length : b[s]?.wonRoundsCount || 0);
  const liveRound = P.d.liveData && (P.d.liveData.attackerDmg || P.d.liveData.defenderDmg) ? P.d.liveData : null;
  return {
    round: hist ? hist.length + 1 : b.currentRound?.number || wins('attacker') + wins('defender') + 1,
    d: r?.defenderPoints ?? b.currentRound?.defender?.points ?? 0,
    a: r?.attackerPoints ?? b.currentRound?.attacker?.points ?? 0,
    dd: P.live?.totalDef ?? liveRound?.defenderDmg ?? b.currentRound?.defender?.damages ?? 0,
    da: P.live?.totalAtk ?? liveRound?.attackerDmg ?? b.currentRound?.attacker?.damages ?? 0,
    wd: wins('defender'), wa: wins('attacker'), at: Date.now(),
  };
}

/** Lo stesso, a un istante passato: dal campione al minuto. */
function past(T) {
  const { S, tl, result } = replay.data();
  let i = 0;
  while (i + 1 < S.length && S[i + 1][0] <= T) i++;
  const s = S[i], won = [0, 0];
  for (let r = 1; r < s[1]; r++) { const w = result(r)?.winner; if (w) won[w === 'attacker' ? 1 : 0]++; }
  return { round: s[1], d: s[6] || 0, a: s[5] || 0, dd: s[4] || 0, da: s[3] || 0, wd: won[0], wa: won[1], at: T, tl };
}

/** Stima di fine round e battaglia coi punti di adesso (battleTiming.js
 *  vuole la forma di battle.getBattles: gliela si aggiorna). */
function estimate(s) {
  const b = P.d.battle, cr = b.currentRound || {};
  const next = Date.parse(P.live?.round?.nextTickAt || cr.live?.nextTickAt || '');
  if (!Number.isFinite(next)) return null;
  const same = (cr.number || 1) === s.round && cr.createdAt;
  const start = same ? Date.parse(cr.createdAt) : next - TICK_MS;
  const ticks = Math.max(0, Math.round((next - start) / TICK_MS) - 1);
  return stimaBattaglia({
    ...b,
    attacker: { ...b.attacker, wonRoundsCount: s.wa }, defender: { ...b.defender, wonRoundsCount: s.wd },
    currentRound: { ...cr, number: s.round, createdAt: new Date(start).toISOString(),
      attacker: { points: s.a }, defender: { points: s.d },
      live: { ticksCount: ticks, nextTickAt: new Date(Math.max(next, Date.now())).toISOString() } },
  });
}

/** Passaggi di mano del fronte, round per round. Uno conta solo se tiene
 *  venti minuti: attorno al 50% il vantaggio balla a ogni colpo. */
function flips() {
  if (P.flips) return P.flips;
  const out = [];
  let cand = null, last = null;
  for (const s of replay.data()?.S || []) {
    if (cand?.round !== s[1]) { cand = { round: s[1], side: null }; last = null; }
    if (!(s[3] + s[4])) continue;
    const sd = s[4] >= s[3] ? 'defender' : 'attacker';
    if (sd !== cand.side) cand = { round: s[1], side: sd, s };
    if (sd !== last && s[0] - cand.s[0] >= HOLD_MS) {
      out.push({ t: cand.s[0], side: sd, round: s[1], d: cand.s[6] || 0, a: cand.s[5] || 0, first: last === null });
      last = sd;
    }
  }
  return (P.flips = out);
}

/* ── Disegno ── */

/* ── Grandezza (richiesta dell'utente) ──
   Si trascina il bordo sinistro, o la linguetta in cima al foglio sul
   telefono. Doppio clic: torna alla misura di partenza. La scelta resta.
   Larghezza e altezza sono variabili sulla radice (battlePanel.css), perché
   le seguono anche il bottone della mappa e i pulsanti in basso. */
const SIZE_KEY = 'wp_battle_panel_w', TALL_KEY = 'wp_battle_panel_h';
const MIN_W = 320, MAX_W = 820;

function setSize(name, key, value) {
  const root = document.documentElement.style;
  if (value) root.setProperty(name, value); else root.removeProperty(name);
  try { if (value) localStorage.setItem(key, value); else localStorage.removeItem(key); } catch { /* senza memoria */ }
}
const setWide = (px) => setSize('--wp-bp-w', SIZE_KEY, px && `${Math.round(Math.max(MIN_W, Math.min(px, MAX_W, window.innerWidth - 320)))}px`);
const setTall = (px) => setSize('--wp-bp-h', TALL_KEY, px && `${Math.round(px / window.innerHeight * 100)}vh`);

function wireGrip(grip) {
  try {
    for (const [n, k, ok] of [['--wp-bp-w', SIZE_KEY, /^\d+px$/], ['--wp-bp-h', TALL_KEY, /^\d+vh$/]]) {
      const v = localStorage.getItem(k);
      if (v && ok.test(v)) document.documentElement.style.setProperty(n, v);
    }
  } catch { /* senza memoria */ }
  let from = null, frame = 0;
  const redraw = () => { frame = 0; if (P) { P.chart = null; render(); } };
  const done = () => { redraw(); if (P && !P.moved) frameBattle(); };
  // Sotto le tre linguette il foglio è "chiuso": lì si ferma da solo.
  const peek = () => { const t = $('.wp-bp-tabs'); return t.offsetTop + t.offsetHeight + 14; };
  const open = (on) => { if (el.classList.contains('is-open') !== on) { el.classList.toggle('is-open', on); showTab(); } };
  grip.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    const r = el.getBoundingClientRect();
    from = { x: e.clientX, y: e.clientY, w: r.width, h: r.height, moved: false, peek: phone() ? peek() : 0, tall: document.documentElement.style.getPropertyValue('--wp-bp-h') };
    grip.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  grip.addEventListener('pointermove', (e) => {
    if (!from) return;
    if (!from.moved && Math.hypot(e.clientX - from.x, e.clientY - from.y) < 4) return;
    from.moved = true;
    if (phone()) {
      const h = from.h + from.y - e.clientY;
      open(h > from.peek + 40);
      setTall(Math.max(from.peek + 60, Math.min(h, window.innerHeight * 0.85)));
    } else {
      document.body.classList.add('wp-resizing');
      setWide(from.w + from.x - e.clientX);
    }
    frame ||= requestAnimationFrame(redraw);
  });
  const end = (e) => {
    if (!from) return;
    const tap = !from.moved && phone() && e.type === 'pointerup';
    // Tirato giù per chiuderlo: riaprendolo torna alto com'era.
    if (from.moved && phone() && !el.classList.contains('is-open')) setSize('--wp-bp-h', TALL_KEY, from.tall);
    from = null;
    document.body.classList.remove('wp-resizing');
    if (tap) open(!el.classList.contains('is-open'));
    done();
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
  grip.addEventListener('dblclick', () => { if (!phone()) { setWide(null); done(); } });
  grip.addEventListener('keydown', (e) => {
    const step = { ArrowLeft: 24, ArrowRight: -24, ArrowUp: 24, ArrowDown: -24 }[e.key];
    if (!step) return;
    e.preventDefault();
    if (phone()) { open(step > 0 || el.offsetHeight + step > peek() + 40); setTall(Math.min(el.offsetHeight + step, window.innerHeight * 0.85)); }
    else setWide(el.offsetWidth + step);
    done();
  });
}

function build() {
  if (el) return;
  el = document.createElement('aside');
  el.id = 'wp-battle-panel';
  el.hidden = true;
  el.innerHTML = `
    <div class="wp-bp-grip" role="separator" tabindex="0"></div>
    <header><div><h2></h2><p class="wp-bp-sub"></p></div><button type="button" class="wp-bp-x">${X_ICON}</button></header>
    <section class="wp-bp-score"></section>
    <p class="wp-bp-say" aria-live="polite"></p>
    <div class="wp-bp-tabs" role="tablist">${TABS.map(t => `<button type="button" role="tab" id="wp-bp-tab-${t}" data-tab="${t}" aria-controls="wp-bp-${t}"></button>`).join('')}</div>
    <div class="wp-bp-body">
      <section role="tabpanel" id="wp-bp-front" aria-labelledby="wp-bp-tab-front">
        <div class="wp-bp-time"><b></b><button type="button" data-do="now"></button><button type="button" data-do="speed"></button><button type="button" data-do="play"></button></div>
        <div class="wp-bp-pace"></div>
        <div class="wp-bp-front"><div class="wp-bp-wall"></div><div class="wp-bp-nums" aria-hidden="true"></div><div class="wp-bp-banner" hidden></div>
          <div class="wp-bp-trail" role="slider" tabindex="0" aria-valuemin="0" aria-valuemax="100"></div></div>
        <p class="wp-bp-note"></p>
      </section>
      <section role="tabpanel" id="wp-bp-money" aria-labelledby="wp-bp-tab-money"></section>
      <section role="tabpanel" id="wp-bp-who" aria-labelledby="wp-bp-tab-who"></section>
    </div>`;
  document.body.appendChild(el);
  viewBtn = document.createElement('button');
  viewBtn.type = 'button';
  viewBtn.id = 'wp-battle-view';
  viewBtn.hidden = true;
  document.body.appendChild(viewBtn);

  wireGrip($('.wp-bp-grip'));
  $('.wp-bp-x').onclick = () => P?.onClose?.();
  viewBtn.onclick = () => { P.view = P.view === 'all' ? 'region' : 'all'; P.moved = false; frameBattle(); texts(); };
  $('.wp-bp-tabs').addEventListener('click', (e) => { const t = e.target.closest('[data-tab]')?.dataset.tab; if (t) pickTab(t); });
  $('.wp-bp-tabs').addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    pickTab(TABS[(TABS.indexOf(_tab) + step + TABS.length) % TABS.length]);
    $(`[data-tab="${_tab}"]`).focus();
  });
  $('.wp-bp-time').addEventListener('click', (e) => {
    const a = e.target.closest('[data-do]')?.dataset.do;
    if (a === 'play') { replay.toggle(); trackEvent('battle-panel-replay'); }
    else if (a === 'speed') replay.nextSpeed();
    else if (a === 'now') replay.seek(null);
  });
  wireTrail($('.wp-bp-trail'));
  $('#wp-bp-money').addEventListener('click', (e) => {
    if (e.target.closest('[data-do="retry"]')) { P.spend = null; loadSpend(); return; }
    const sd = e.target.closest('[data-more]')?.dataset.more;
    if (sd) { P.more = { ...P.more, [sd]: !P.more?.[sd] }; spendView(); $(`[data-more="${sd}"]`)?.focus({ preventScroll: true }); }
  });
  const who = $('#wp-bp-who');
  for (const ev of ['pointerover', 'focusin']) who.addEventListener(ev, (e) => focusBattleFlow(e.target.closest('[data-nation]')?.dataset.nation || null));
  for (const ev of ['pointerleave', 'focusout']) who.addEventListener(ev, () => focusBattleFlow(null));

  state.map.on('movestart', (e) => { if (P && e.originalEvent) P.moved = true; });
  // Dopo che anche la mappa si è rimisurata.
  let sized = 0;
  window.addEventListener('resize', () => {
    clearTimeout(sized);
    sized = setTimeout(() => { if (P) { P.chart = null; if (!phone()) el.classList.add('is-open'); showTab(); render(); if (!P.moved) frameBattle(); } }, 250);
  });
  window.addEventListener('wareraplus:langchange', () => { if (P) { P.chart = null; texts(); render(); } });
}

/** Le scritte che non cambiano coi numeri. */
function texts() {
  $('.wp-bp-x').ariaLabel = $('.wp-bp-x').title = bT('close');
  $('.wp-bp-grip').ariaLabel = $('.wp-bp-grip').title = bT('resize');
  $('.wp-bp-grip').ariaOrientation = phone() ? 'horizontal' : 'vertical';
  $('.wp-bp-tabs').ariaLabel = bT('views');
  const name = { front: 'tabFront', money: 'tabMoney', who: 'tabWho' };
  for (const t of TABS) $(`[data-tab="${t}"]`).textContent = bT(name[t]);
  $('[data-do="now"]').textContent = bT('toNow');
  $('[data-do="speed"]').title = $('[data-do="speed"]').ariaLabel = bT('speed');
  $('.wp-bp-trail').ariaLabel = bT('trail');
  viewBtn.textContent = bT(P.view === 'all' ? 'toRegion' : 'toAll');
  showTab();
}

/** Sul telefono le viste aprono il foglio; ritoccando quella aperta si richiude. */
function pickTab(t) {
  if (phone()) {
    const open = el.classList.contains('is-open');
    el.classList.toggle('is-open', !(open && t === _tab));
  }
  _tab = t;
  trackEvent('battle-panel-tab', { tab: t });
  showTab();
  render();
}

function showTab() {
  const open = el.classList.contains('is-open');
  el.dataset.view = _tab;
  for (const t of TABS) {
    const on = open && t === _tab, b = $(`[data-tab="${t}"]`);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = t === _tab ? 0 : -1;
    $(`#wp-bp-${t}`).hidden = !on;
  }
  if (open && _tab === 'money') loadSpend();
}

function render() {
  if (!P) return;
  const nation = P.nationNow?.();
  if (nation && nation !== P.nation) { P.onClose?.(); return; }
  const T = replay.time();
  const s = T == null || !replay.data() ? now() : past(T);
  score(s, T);
  setBattleShare(s);
  if (!el.classList.contains('is-open')) return;
  if (_tab === 'front') front(s, T);
  else if (_tab === 'who') who(T);
  else offer();
}

const shareOf = (s) => (s.dd + s.da > 0 ? s.dd / (s.dd + s.da) : 0.5);

function setBattleShare(s) {
  const q = Math.round(shareOf(s) * 100) / 100;
  if (P.share === q || state.battleHeatmapData?.battleId !== P.id) return;
  P.share = q;
  setBattleRegionShare(q);
}

function score(s, T) {
  const b = P.d.battle, D = side('defender'), A = side('attacker');
  const est = T == null && !P.over ? estimate(s) : null;
  const pips = (n) => `<span role="img" aria-label="${escapeHtml(bT('won', { n }))}">${[0, 1].map(i => `<i${i < n ? ' class="on"' : ''}></i>`).join('')}</span>`;
  const who = (id, cls, role, n) => `<div class="wp-bp-side ${cls}">${flagHtml(id)}<strong>${escapeHtml(nameOf(id))}</strong></div><div class="wp-bp-role ${cls}"><span>${escapeHtml(bT(role))}</span>${pips(n)}</div>`;
  $('h2').textContent = P.d.regionName || nameOf(D);
  $('.wp-bp-sub').textContent = kindText(b, s.round) + (T == null ? '' : `, ${clock(T)}`);
  const at = (ms) => (ms ? bT('at300', { t: `<b>${clock(ms)}</b>` }) : '');
  setHtml($('.wp-bp-score'), `<div>${who(D, 'd', 'defends', s.wd)}<div class="wp-bp-pts d">${s.d}</div></div>
    <div>${who(A, 'a', 'attacks', s.wa)}<div class="wp-bp-pts a">${s.a}</div></div>
    <div class="wp-bp-race"><u><i style="width:${Math.min(100, s.d / 3).toFixed(1)}%"></i></u><u><i style="width:${Math.min(100, s.a / 3).toFixed(1)}%"></i></u></div>
    <div class="wp-bp-goal" title="${escapeHtml(bT('at300Hint'))}"><span>${at(est?.finePerLato?.defender)}</span><span>300</span><span>${at(est?.finePerLato?.attacker)}</span></div>`);
  const line = P.over ? bT('over', { n: nameOf(side(P.over)) })
    : [frontText(s), stakeText(b, s.wd, s.wa), est ? bT('ends', { a: oraCorta(est.prima), b: oraCorta(est.ultima) }) : ''].filter(Boolean).join(' ');
  if ($('.wp-bp-say').textContent !== line) $('.wp-bp-say').textContent = line;
}

/** Chi ha il fronte e da quando. */
function frontText(s) {
  if (!(s.dd + s.da)) return bT('noHits');
  const lead = s.dd >= s.da ? 'defender' : 'attacker', n = nameOf(side(lead));
  const f = flips().filter(x => x.round === s.round && x.t <= s.at).at(-1);
  if (f?.side === lead) {
    return f.first ? bT('since', { n, t: clock(f.t) })
      : bT('retook', { n, t: clock(f.t), x: `${f.d}\u2060–\u2060${f.a}`, y: `${s.d}\u2060–\u2060${s.a}` });
  }
  return bT('hasFront', { n });
}

/** Il ritmo di adesso (dal vivo): quanto spara ogni lato, chi allarga il muro
 *  e chi sta recuperando, fra quanto passerebbe avanti. */
function paceHtml(T) {
  if (T != null || P.over || !P.live) return '';
  const m = P.live.momentum, say = (...lines) => `<p>${escapeHtml(lines.filter(Boolean).join(' '))}</p>`;
  if (!m) return say(bT('paceWait'));
  const d = m.rateDef * 60, a = m.rateAtk * 60;
  const rates = `<div><b class="d${d > a ? ' up' : ''}">${dmg(d)}/min</b><b class="a${a > d ? ' up' : ''}">${dmg(a)}/min</b></div>`;
  if (d + a < 1) return rates + say(bT('paceIdle'));
  if (Math.abs(d - a) <= (d + a) * 0.02) return rates + say(bT('paceEven'));
  if (!(m.gain > 0)) return rates + say(bT('paceAhead', { n: nameOf(side(m.leader)) }));
  const at = P.live.momentumAt + m.lead / m.gain * 1000;   // oltre un'ora non è più una previsione
  const eta = at < Date.now() + 3600000 ? bT('pace', { t: fraQuanto(Math.max(at, Date.now() + 60000)) }) : '';
  return rates + say(bT('paceBack', { n: nameOf(side(m.trailer)) }), eta);
}

/* ── Vista 1: il fronte ── */

const wallX = (q) => Math.max(12, Math.min(88, 50 + (q - 0.5) * 130));   // come battleFront.js

function front(s, T) {
  const data = replay.data(), hold = replay.hold();
  const q = hold ? (hold.winner === 'defender' ? 1 : 0) : T == null ? shareOf(s) : replay.wall(T)?.defShare ?? shareOf(s);
  P.front?.setBattleFrontShare?.(T == null ? null : q);
  setHtml($('.wp-bp-nums'), `<span class="d"><b>${pct(shareOf(s))}</b>${dmg(s.dd)}</span><span class="a"><b>${pct(1 - shareOf(s))}</b>${dmg(s.da)}</span>`);
  const banner = $('.wp-bp-banner');
  banner.hidden = !hold;
  if (hold) {
    banner.className = `wp-bp-banner ${hold.winner === 'attacker' ? 'a' : 'd'}`;
    banner.textContent = bT('roundTo', { r: hold.n, n: nameOf(side(hold.winner)), x: `${hold.dp}–${hold.ap}` });
  }
  $('.wp-bp-time b').textContent = T == null ? bT('now', { t: clock(Date.now()) }) : clock(T);
  $('[data-do="now"]').hidden = $('[data-do="speed"]').hidden = T == null;
  $('[data-do="speed"]').textContent = replay.speed();
  $('[data-do="play"]').hidden = !data;
  $('[data-do="play"]').textContent = bT(replay.playing() ? 'pause' : 'replay');
  const box = $('.wp-bp-trail');
  box.hidden = !data;
  const none = replay.missing(P.id) || (P.loaded && state.battleHeatmapData?.battleId !== P.id);
  $('.wp-bp-note').textContent = data
    ? bT('trailNote') + (data.tl.baseAt ? ` ${bT('trailBase', { t: clock(data.range.t0) })}` : '')
    : bT(none ? 'trailNone' : 'trailWait');
  setHtml($('.wp-bp-pace'), paceHtml(T));
  if (!data) { P.chart = null; return; }
  // Dal vivo la scia cresce di un campione al minuto: si ridisegna allora,
  // non a ogni giro del muro (un secondo e mezzo).
  const key = `${data.S.length}|${data.range.t0}`;
  if (T == null && P.chart?.key !== key) trail(box, data, key);
  else if (!P.chart) trail(box, data, key);
  const c = P.chart;
  if (!c) return;
  const cur = box.querySelector('.wp-bp-cur');
  cur.style.display = T == null ? 'none' : '';
  if (T != null) cur.setAttribute('transform', `translate(0,${c.y(T).toFixed(1)})`);
  box.ariaValueNow = String(Math.round(((T ?? c.t1) - c.t0) / (c.t1 - c.t0) * 100));
  box.ariaValueText = T == null ? bT('now', { t: clock(Date.now()) }) : clock(T);
}

/** La scia: il muro nel tempo, il più recente in alto sotto quello vero. */
const GUTTER = 46;
function trail(box, { S, range, result }, key) {
  const W = box.clientWidth;
  if (!W) return;
  const { t0, t1 } = range, span = t1 - t0;
  const H = Math.round(Math.max(130, Math.min(216, span / 3600000 * 18)));
  const w = W - GUTTER, x = (q) => GUTTER + w * wallX(q) / 100, y = (t) => (1 - (t - t0) / span) * H;
  const rounds = [];
  for (const s of S) { if (rounds.at(-1)?.n !== s[1]) rounds.push({ n: s[1], list: [] }); rounds.at(-1).list.push(s); }
  let out = '', labels = '', hours = '';
  rounds.forEach((r, i) => {
    const step = Math.max(1, Math.floor(r.list.length / 220));
    const p = r.list.filter((_, j) => j % step === 0 || j === r.list.length - 1).map(s => [x(s[3] + s[4] ? s[4] / (s[3] + s[4]) : 0.5), y(s[0])]);
    const top = rounds[i + 1] ? y(rounds[i + 1].list[0][0]) : 0;
    p.push([p.at(-1)[0], top]);
    if (!i) p.unshift([p[0][0], H]);
    const l = p.map(c => `${c[0].toFixed(1)},${c[1].toFixed(1)}`).join('L'), y0 = p[0][1].toFixed(1);
    out += `<path class="fd" d="M${GUTTER},${y0}L${l}L${GUTTER},${top.toFixed(1)}Z"/><path class="fa" d="M${W},${y0}L${l}L${W},${top.toFixed(1)}Z"/><path class="ln" d="M${l}"/>`;
    if (!i) return;
    const res = result(rounds[i - 1].n), yy = p[0][1];
    out += `<path class="cut" d="M${GUTTER},${yy.toFixed(1)}H${W}"/>`;
    if (!res || H - yy < 20) return;
    const atk = res.winner === 'attacker';
    labels += `<text x="${atk ? W - 8 : GUTTER + 8}" y="${(yy + 18).toFixed(1)}" text-anchor="${atk ? 'end' : 'start'}">${escapeHtml(bT('roundTo', { r: rounds[i - 1].n, n: nameOf(side(res.winner)), x: `${res.dp}–${res.ap}` }))}</text>`;
  });
  const f = flips().filter(v => !v.first).at(-1);
  if (f) {
    const yy = y(f.t), clear = rounds.slice(1).every(r => { const v = y(r.list[0][0]); return yy < v - 12 || yy > v + 30; });
    if (yy > 14 && yy < H - 10 && clear) {
      const atk = f.side === 'attacker';
      labels += `<circle cx="${x(0.5)}" cy="${yy.toFixed(1)}" r="4.5"/><text x="${atk ? GUTTER + 8 : W - 8}" y="${(yy + 4).toFixed(1)}" text-anchor="${atk ? 'start' : 'end'}">${escapeHtml(bT('flip', { t: clock(f.t) }))}</text>`;
    }
  }
  const HOUR = 3600000, every = (span > 40 * HOUR ? 12 : span > 14 * HOUR ? 4 : span > 7 * HOUR ? 2 : span > 2.5 * HOUR ? 1 : 0.5) * HOUR;
  const shift = new Date(t0).getTimezoneOffset() * 60000;   // ore tonde locali, non UTC
  for (let t = Math.ceil((t0 - shift) / every) * every + shift; y(t) > 10; t += every) hours += `<text class="ax" x="${GUTTER - 8}" y="${(Math.min(H - 2, y(t) + 4)).toFixed(1)}" text-anchor="end">${clock(t)}</text>`;
  box.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true">${out}<line class="mid" x1="${x(0.5)}" x2="${x(0.5)}" y1="0" y2="${H}"/>${hours}<g class="lab">${labels}</g>
    <g class="wp-bp-cur"><line x1="${GUTTER - 6}" x2="${W}"/><circle cx="${GUTTER - 6}" r="6"/></g></svg>`;
  P.chart = { key, t0, t1, H, y };
}

function wireTrail(box) {
  let raf = 0;
  const go = (e) => {
    const c = P?.chart;
    if (!c) return;
    const t = c.t0 + (1 - (e.clientY - box.getBoundingClientRect().top) / c.H) * (c.t1 - c.t0);
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => replay.seek(Math.max(c.t0, t)));
  };
  box.addEventListener('pointerdown', (e) => { if (e.button) return; box.setPointerCapture(e.pointerId); go(e); });
  box.addEventListener('pointermove', (e) => { if (box.hasPointerCapture(e.pointerId)) go(e); });
  box.addEventListener('keydown', (e) => {
    const c = P?.chart, m = 60000;
    if (!c) return;
    const at = replay.time() ?? c.t1;
    const to = { ArrowUp: at + 5 * m, ArrowRight: at + 5 * m, ArrowDown: at - 5 * m, ArrowLeft: at - 5 * m,
      PageUp: at + 60 * m, PageDown: at - 60 * m, Home: c.t0, End: c.t1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    e.stopPropagation();
    replay.seek(Math.max(c.t0, to));
  });
}

/* ── Vista 2: le spese ── */

/** Quanto offre ADESSO ogni lato: tariffa e quanto resta nel salvadanaio.
 *  Arriva col muro dal vivo, quindi si vede prima di tutto il resto. */
function offer() {
  const host = $('#wp-bp-money .wp-bp-offer');
  if (!host) return;
  const l = P.live?.live, b = P.d.battle;
  const cell = (s, cls) => {
    const per = l?.[`${s}MoneyPer1kDamages`] ?? b[s]?.moneyPer1kDamages, pool = l?.[`${s}MoneyPool`] ?? b[s]?.moneyPool;
    if (!per) return `<div class="${cls}"><b class="none">${escapeHtml(bT('noOffer'))}</b></div>`;
    return `<div class="${cls}"><b>${rate(per)}</b><span>${escapeHtml(bT('per1k'))}</span><span>${escapeHtml(pool > 0 ? bT('left', { v: money(pool) }) : bT('poolEmpty'))}</span></div>`;
  };
  setHtml(host, cell('defender', 'd') + cell('attacker', 'a'));
}

async function loadSpend() {
  const id = P.id, host = $('#wp-bp-money');
  clearTimeout(P.spendTimer);
  if (!P.spend) { host._html = null; setHtml(host, `<p class="wp-bp-wait">${escapeHtml(bT('moneyWait'))}</p>`); }
  // I bonifici sono una lista per sessione e non devono far aspettare le cifre.
  const [spend, sent] = await Promise.all([
    import('./battleSpending.js').then(m => m.fetchBattleSpending(id)).catch(err => { console.warn('WarEra+ battaglia: spese non disponibili', err); return null; }),
    import('../battles/moneyTransfers.js').then(m => m.fetchMoneyTransfers()).catch(() => null),
  ]);
  if (P?.id !== id) return;
  if (spend) P.spend = { spend, sent };
  spendView();
  // Le taglie crescono mentre si guarda: si rilegge ogni minuto, solo a vista aperta.
  P.spendTimer = setTimeout(() => { if (P?.id === id && _tab === 'money' && el.classList.contains('is-open') && !document.hidden) loadSpend(); }, 65000);
}

function spendView() {
  const host = $('#wp-bp-money');
  if (!P.spend) {
    setHtml(host, `<p class="wp-bp-wait">${escapeHtml(bT('moneyFail'))}</p><button type="button" class="wp-bp-btn" data-do="retry">${escapeHtml(bT('retry'))}</button>`);
    return;
  }
  const { spend: s, sent } = P.spend, t = (k, v) => escapeHtml(bT(k, v));
  const bd = s.bounty.defender?.total, ba = s.bounty.attacker?.total;
  const { won, pending } = s.merc;
  const count = (m) => `${money(m.total)}<small>×${m.count}</small>`;
  const row = (label, d, a, cls = '') => `<tr class="${cls}"><th scope="row">${label}</th><td>${d}</td><td>${a}</td></tr>`;
  const table = `<table class="wp-bp-sum"><thead><tr><td></td><th scope="col" class="d">${t('defence')}</th><th scope="col" class="a">${t('attack')}</th></tr></thead><tbody>
    ${row(t('bounty'), money(bd), money(ba))}${row(t('contracts'), count(won.defender), count(won.attacker))}
    ${row(t('total'), money((bd || 0) + won.defender.total), money((ba || 0) + won.attacker.total), 'tot')}
    ${pending.defender.total || pending.attacker.total ? row(t('open'), count(pending.defender), count(pending.attacker), 'dim') : ''}</tbody></table>`;
  const warn = [s.truncated && 'truncated', (s.bounty.defender?.nationFix || s.bounty.attacker?.nationFix) && 'nationFix'].filter(Boolean);
  host._html = null;
  const open = host.querySelector('details')?.open, y = el.scrollTop;
  setHtml(host, `<h3>${t('offer')}</h3><div class="wp-bp-offer"></div>
    <h3>${t('spent')}</h3>${table}
    ${funders(sent)}
    <h3>${t('byNation')}</h3>${nations('defender', won, s.bounty, sent)}${nations('attacker', won, s.bounty, sent)}
    ${warn.map(k => `<p class="wp-bp-note">${t(k)}</p>`).join('')}
    <details${open ? ' open' : ''}><summary>${t('about')}</summary><p>${t('about1')}</p><p>${t('about2')}</p><p>${t('about3')}</p></details>`);
  host.querySelector('.wp-bp-offer')._html = null;
  el.scrollTop = y;
  offer();
}

/* Le due colonne NON si sommano. Pagato = quanto la nazione ci ha messo di
   suo su quel lato: i contratti che ha firmato, i bonifici al belligerante
   e, per il belligerante, taglia e contratti MENO i bonifici ricevuti (il
   netto uscito dalle sue casse; sotto zero = ha ricevuto più di quanto ha
   speso). Incassato = classifica "money" della battaglia: quanto hanno preso
   i suoi cittadini, taglia e paga dei contratti insieme. Vedi la testata di
   battleSpending.js.
   ⚠️ Se il registro dei bonifici comincia dopo la battaglia non si aggiunge
   e non si toglie niente: un netto a metà sarebbe un numero sbagliato. */
function nations(sd, won, bounty, sent) {
  const contracts = new Map(won[sd].byCountry.map(x => [x.countryId, x.value]));
  const earned = new Map((bounty[sd]?.byCountry || []).map(x => [x.countryId, x.value]));
  const paid = new Map(contracts), owner = side(sd), pool = bounty[sd]?.total || 0;
  if (owner && pool) paid.set(owner, (paid.get(owner) || 0) + pool);
  const gave = fullRecord(sent) ? received(sent, sd) : new Map();
  let got = 0;
  for (const [id, v] of gave) { paid.set(id, (paid.get(id) || 0) + v); got += v; }
  if (got) paid.set(owner, (paid.get(owner) || 0) - got);
  // Il belligerante sempre in cima: col netto può finire a zero o sotto.
  const ids = [...new Set([...paid.keys(), ...earned.keys()])]
    .sort((a, b) => (b === owner) - (a === owner)
      || (paid.get(b) || 0) - (paid.get(a) || 0) || (earned.get(b) || 0) - (earned.get(a) || 0));
  // Le prime bastano quasi sempre: in fondo ci sono decine di nazioni che
  // hanno incassato centesimi, e coprirebbero l'altro lato.
  const FIRST = 8, all = P.more?.[sd];
  const note = (id) => {
    const c = contracts.get(id) || 0;
    if (id === owner) {
      return [pool || got ? bT('paidSplit', { b: money(pool), c: money(c) }) : '',
        got ? bT('lessGot', { v: money(got) }) : ''].filter(Boolean).join(', ');
    }
    return c && gave.has(id) ? bT('sentSplit', { s: money(gave.get(id)), c: money(c) }) : '';
  };
  const signed = (v) => (v <= -0.005 ? `−${money(-v)}` : money(Math.max(0, v)));
  const row = (id) => {
    const sub = note(id);
    return `<tr><th scope="row"><div>${flagHtml(id)}<span>${escapeHtml(nameOf(id))}${sub ? `<small>${escapeHtml(sub)}</small>` : ''}</span></div></th>
      <td>${paid.has(id) ? signed(paid.get(id)) : '–'}</td><td>${earned.has(id) ? money(earned.get(id)) : '–'}</td></tr>`;
  };
  return `<table class="wp-bp-nat ${sd === 'defender' ? 'd' : 'a'}" data-nosort><thead><tr><th scope="col">${escapeHtml(bT(sd === 'defender' ? 'defence' : 'attack'))}</th><th scope="col">${escapeHtml(bT('paid'))}</th><th scope="col">${escapeHtml(bT('earned'))}</th></tr></thead>
    <tbody>${(all ? ids : ids.slice(0, FIRST)).map(row).join('') || '<tr><td colspan="3">–</td></tr>'}</tbody></table>
    ${ids.length > FIRST ? `<button type="button" class="wp-bp-btn wide" data-more="${sd}">${escapeHtml(all ? bT('less') : bT('more', { n: ids.length - FIRST }))}</button>` : ''}`;
}

/* Bonifici fra tesori arrivati ai belligeranti a battaglia aperta. Il gioco
   non lega un bonifico a una battaglia: "arrivati durante", mai "spesi qui".
   Se la battaglia comincia prima del nostro registro un elenco vuoto vuol
   dire "non lo sappiamo", non "nessuno". */
function fullRecord(sent) {
  const from = Date.parse(P.d.battle.createdAt || '');
  return Boolean(sent && from && !(sent.coverageFrom && from < sent.coverageFrom));
}

/** Bonifici arrivati al belligerante di quel lato a battaglia aperta, per mittente. */
function received(sent, sd) {
  const b = P.d.battle, from = Date.parse(b.createdAt || ''), end = Date.parse(b.endedAt || '') || Infinity;
  const to = side(sd), by = new Map();
  if (!sent || !from || !to) return by;
  for (const x of sent.transfers) {
    if (x.to === to && x.from !== to && x.at >= from && x.at <= end) by.set(x.from, (by.get(x.from) || 0) + x.money);
  }
  return by;
}

function funders(sent) {
  if (!sent || !Date.parse(P.d.battle.createdAt || '')) return '';
  const short = !fullRecord(sent);
  const list = (sd) => {
    const rows = [...received(sent, sd)].sort((a, z) => z[1] - a[1]);
    return `${rows.map(([id, v]) => `<li>${flagHtml(id)}<span>${escapeHtml(nameOf(id))}</span><b>${money(v)}</b></li>`).join('')}
      ${!rows.length || short ? `<li class="none">${escapeHtml(bT(short ? 'unknown' : 'nobody'))}</li>` : ''}`;
  };
  const col = (sd, cls) => `<div><h4 class="${cls}">${escapeHtml(bT('sentTo', { n: nameOf(side(sd)) }))}</h4><ul>${list(sd)}</ul></div>`;
  return `<h3>${escapeHtml(bT('sent'))}</h3><div class="wp-bp-sent">${col('defender', 'd')}${col('attacker', 'a')}</div>`;
}

/* ── Vista 3: chi combatte ── */

function who(T) {
  const list = (T == null && completeNations(P.id, P.nations)) || (state.battleHeatmapData?.battleId === P.id && state.battleHeatmapData.nations) || P.nations || [];
  const col = (sd, cls, key) => {
    const rows = list.map(n => ({ id: n.countryId, v: n[key] || 0 })).filter(n => n.v > 0).sort((a, b) => b.v - a.v);
    const tot = rows.reduce((t, n) => t + n.v, 0), max = rows[0]?.v || 1;
    return `<div class="${cls}"><h4><strong>${escapeHtml(bT(sd))}</strong> ${escapeHtml(bT('whoSide', { v: dmg(tot) }))}</h4><ul>${rows.map(n =>
      `<li><button type="button" data-nation="${escapeHtml(n.id)}" style="--w:${Math.max(0.5, n.v / max * 100).toFixed(1)}%">${flagHtml(n.id)}<span>${escapeHtml(nameOf(n.id))}</span><b>${pct(n.v / tot)}</b><small>${dmg(n.v)}</small></button></li>`).join('')
      || `<li class="none">${escapeHtml(bT('whoNone'))}</li>`}</ul></div>`;
  };
  // Una nazione può combattere su tutti e due i lati: compare in entrambi.
  setHtml($('#wp-bp-who'), `<p class="wp-bp-note">${escapeHtml(bT('whoNote'))}</p><div class="wp-bp-cols">${col('defence', 'd', 'damageToAttackers')}${col('attack', 'a', 'damageToDefenders')}</div>`);
  // Ridisegnando l'elenco sotto il mouse la freccia accesa si perderebbe.
  const over = el.querySelector('#wp-bp-who [data-nation]:hover');
  if (over) focusBattleFlow(over.dataset.nation);
}

/* ── La mappa ── */

/** Inquadra chi combatte (da dove partono le frecce) o solo la regione,
 *  lasciando libero il posto del pannello. Chiamata quando le classifiche
 *  sono arrivate: prima le frecce non ci sono. */
export function frameBattle() {
  if (!P || !state.map) return;
  P.loaded = true;
  const at = P.d.centroid, box = state.map.getContainer().getBoundingClientRect();
  const c = Array.isArray(at) ? at : [at.lng, at.lat];
  const bounds = new maplibregl.LngLatBounds(c, c);
  if (P.view === 'all') {
    // Dalla parte più corta del mondo rispetto alla regione.
    for (const [x, y] of battleFlowPoints()) bounds.extend([x - 360 * Math.round((x - c[0]) / 360), y]);
  }
  const r = el.getBoundingClientRect(), edge = phone() ? 44 : 80;
  const padding = { top: (phone() ? 96 : 84) + 30, left: edge, right: edge, bottom: edge };
  if (phone()) padding.bottom = Math.min(box.height * 0.6, box.bottom - r.top) + 30;
  else padding.right = r.width + edge;
  const cam = state.map.cameraForBounds(bounds, { padding, maxZoom: P.view === 'all' ? 4.6 : 6 });
  if (!cam) { render(); return; }
  // Combattenti da due continenti: sotto questo zoom non si legge più niente.
  if (cam.zoom < 1.6) cam.zoom = 1.6;
  state.map.easeTo({ ...cam, duration: animationsOn() ? 700 : 0 });
  render();
}
