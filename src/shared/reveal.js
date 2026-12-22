/* ══════════════════════════════════════════════════════════════
   WarEra+ — Numeri che contano e grafici che si disegnano
   ------------------------------------------------------------------
   Richiesta dell'utente: i numeri dei pannelli (tesoro, danni,
   popolazione…) salgono fino al valore invece di comparire di colpo, e
   quando un aggiornamento li cambia si vede DI QUANTO; i grafici in SVG
   scritto a mano si tracciano da sinistra a destra all'apertura.

   Un osservatore solo (MutationObserver su <body>) invece di toccare
   ogni vista: chi disegna continua a scrivere il suo innerHTML come
   prima, e qui si riconoscono i pezzi da animare dai loro selettori.
   Le liste NUM_SELECTOR / CHART_SELECTOR sono l'unico posto da toccare
   per aggiungerne altri.

   ── Numeri ───────────────────────────────────────────────────
   Ogni valore ha una chiave: la vista (contenitore) + il titolo di ciò
   che si sta guardando (nazione, unità…) + la sua etichetta. La memoria
   è di sessione:
     · chiave mai vista → sale da zero;
     · stesso valore di prima (ridisegno, cambio lingua) → fermo;
     · valore diverso → parte dal vecchio, e accanto un badge "+12,3K"
       che svanisce.
   Si anima solo un testo con UN numero (niente "12 / 24", date, ore,
   classifiche "#12"), e si riscrive con lo stesso formato che aveva:
   separatori, decimali e suffisso (K, M, %) restano quelli della vista.

   ── Grafici ──────────────────────────────────────────────────
   Un grafico nuovo si apre con un sipario da sinistra (clip-path), una
   ciambella ruota entrando. Ma se nello stesso giro di mutazioni è
   sparito un grafico della stessa classe che era GIÀ a schermo, è un
   AGGIORNAMENTO sul posto (prezzi ogni 5 minuti, battaglia in corso ogni
   minuto, cambio di periodo): niente sipario, o lampeggerebbe a ogni giro.

   ── Il resto degli Approfondimenti (2026-12-22) ─────────────
   Dentro `.wp-ins` entrano anche righe, barre, il profilo della testata e
   il filo della linguetta scelta (MOVES qui sotto). Regola unica:
     · si anima ciò che COMPARE — vista aperta, linguetta o soggetto
       cambiati (viewKey), un blocco arrivato dal server;
     · non si anima un ridisegno della stessa vista (un ordinamento, un
       filtro, un dato aggiornato);
     · un ridisegno A METÀ animazione la fa riprendere da dov'era, con un
       ritardo negativo. Quasi ogni scheda si ridisegna due o tre volte nel
       primo secondo, mentre arrivano i dati: senza, si vedrebbe uno scatto.

   Tutto spento con l'interruttore "Animazioni" (shared/motion.js): i
   numeri compaiono subito, il badge del cambiamento resta (è
   un'informazione, non un effetto), il CSS toglie il sipario
   (body.wp-no-motion).
   ══════════════════════════════════════════════════════════════ */

import { animationsOn } from './motion.js';

const NUM_SELECTOR = [
  '.wp-stat-value',            // pannello nazione / alleanza
  '.wp-nat-statcard-value',    // scheda nazione
  '.wp-mu-statcard-value',     // scheda unità militare
  '.wp-pv-totale-val',         // area riservata: totali della nazione
  '.wp-pv-nz-cella > strong',  // area riservata: danno, colpo di tutti
  '#wp-political-root .stat-value', // Political: seggi, voti, affluenza
].join(', ');
// Gli altri numeri degli Approfondimenti: contano entrando, ma senza il badge
// "+12K". Lì il valore cambia anche perché si è scelto un altro periodo, e una
// differenza fra periodi non è una variazione.
const QUIET_NUM_SELECTOR = [
  '.ins-me-val', '.ins-prof-val', '.wp-nat-mix-num > strong',
  '.wp-ply-stat > strong', '.wp-btl-card > strong', '.wp-btl-face-dmg', '.wp-ecn-kpi > strong',
  '.wp-ac-stat-num', '.bs-sv', '.wp-trn-statv',
].map(x => `.wp-ins ${x}`).join(', ');
const ALL_NUM = `${NUM_SELECTOR}, ${QUIET_NUM_SELECTOR}`;

const CHART_SELECTOR = [
  '.wp-btl-chart', '.bs-cv-svg', '.wp-ecn-chart', '.wp-mkt-chart',
  '.wp-nat-curve-svg', '.wp-nat-lab-chart', '.wp-nat-lv-svg',
  '.wp-ecn-mchart', '.wp-ply-wchart', '.wp-vs-chart', '.wp-btl-tl-main', '.wp-nat-spark', '.wp-mw-scintilla', '.wp-crf-spark',
  '.wp-mig-tl-svg', '.wp-pol-ch', '.wp-pol-strip', '.wp-pv-nz-grafico',
].join(', ');
const DONUT_SELECTOR = '.wp-nat-donut, .bs-donut';

// Dove si guarda qualcosa: la chiave di un numero ne include il titolo,
// così la Germania e l'Italia non si scambiano i valori di partenza.
const CONTEXTS = [
  ['#wp-country-panel', '.wp-panel-name'],
  ['#wp-nations-overlay', '.ins-me-name, h2, h1'],
  ['#wp-mu-overlay', '.ins-me-name, .wp-mu-detail-name, h2, h1'],
  ['#bloc-stats-page', '.ins-me-name, h1'],
  ['#wp-players-overlay', '.ins-me-name, h1'],
  ['#wp-battles-overlay', 'h2.ins-sr, h1'],
  ['#wp-economy-overlay', 'h1'], ['#wp-tournament-overlay', 'h1'], ['#wp-accordi-overlay', 'h1'],
  ['#wp-private-root', 'h2, h1'],
  ['#wp-political-root', '#wp-political-title, h1'],
];

/* Cosa entra, e come. `cls` è la classe CSS (shell.css), `ms` la durata,
   `step` il ritardo fra un fratello e il successivo, `max` quanti fratelli si
   muovono: oltre lo schermo nessuno li vede, e cinquecento righe animate
   costerebbero e basta. */
const each = (list) => list.map(x => `.wp-ins ${x}`).join(', ');
const MOVES = [
  { cls: 'wp-in-rise', ms: 340, step: 22, max: 16, sel: each([
    '.ins-near', '.ins-me', '.ins-prof-row', 'tbody > tr',
    '.wp-nat-row', '.wp-nat-crow', '.wp-nat-ccard', '.wp-nat-lab-row', '.wp-nat-bar-row', '.wp-nat-mut-row', '.wp-nat-ecot-row', '.wp-nat-cmpt-row',
    '.wp-mu-row', '.wp-mu-rank-row', '.wp-mu-mt-row', '.wp-ecn-row', '.wp-ecn-mrow', '.wp-crf-card',
    '.wp-trn-card', '.wp-trn-rrow', '.wp-trn-opp', '.wp-ac-card', '.wp-ac-riga', '.wp-tools-card', '.wp-guide-card',
    '.wp-ply-skill', '.wp-ply-gearslot', '.wp-ply-polcard', '.bs-card', '.bs-wi', '.bs-hbar-row', '.wp-btl-brow',
    '.wp-cl-list', '.wp-gv-card', '.wp-pr-row', '.wp-pol-pres-row', '.sim-party-card', '.wp-pol-person',
  ]) },
  { cls: 'wp-in-grow', ms: 620, step: 22, max: 40, sel: each([
    '.wp-btl-fill', '.wp-btl-brow-bar > i', '.wp-btl-flowbar > i', '.bs-hbar-fill', '.bs-nshare > i',
    '.wp-nat-bar-fill', '.wp-nat-lab-bar > span', '.wp-nat-ecot-bar > i', '.wp-nat-topd-track > i',
    '.wp-trn-oppbar > span', '.wp-trn-predbar > i', '.wp-trn-predbar > b', '.wp-ply-skbar > i', '.wp-res-bar > i',
    '.ins-prof-bar', '.seats-bar-fill', '.wp-cl-bar > i', '.wp-pr-track > i', '.sim-pc-bar',
  ]) },
  { cls: 'wp-in-up', ms: 520, step: 14, max: 60, sel: each(['.wp-nat-sa-bar', '.wp-mw-barra-riemp']) },
  { cls: 'wp-in-pop', ms: 380, step: 22, max: 40, wait: 260, sel: each(['.ins-prof-dot']) },
  // Le barre divise in parti si scoprono intere: far crescere ogni pezzo per
  // conto suo mostrerebbe per mezzo secondo proporzioni sbagliate.
  { cls: 'wp-draw-in', ms: 750, step: 18, max: 40, sel: each([
    '.wp-ps-bar', '.wp-mu-comp-bar', '.bs-tbl-build', '.wp-nat-mut-split', '.wp-nat-mix-bar', '.wp-btl-face-bar', '.wp-gv-comp-bar', '.wp-pr-share',
  ]) },
];
const MOVE_SELECTOR = MOVES.map(m => m.sel).join(', ');

const DURATION = 750;
// Grafici già visti in un giro precedente dell'osservatore. Solo la loro
// sparizione dice "aggiornamento sul posto": un grafico disegnato e subito
// ridisegnato alla misura giusta nello STESSO giro (candele dei Prezzi) è
// ancora un'apertura, e va animato.
const knownCharts = new WeakSet();
const signature = new WeakMap(); // elemento già visto → la sua firma
const startedAt = new Map();     // firma → quando è partita l'ultima volta
const lastView = new WeakMap();  // sezione → cosa si stava guardando
const counting = new Map();      // chiave di un numero → { from, start }, mentre sale
const memory = new Map();   // chiave → ultimo valore numerico
const written = new WeakMap(); // elemento → testo che abbiamo scritto noi

// ── Lettura e scrittura di un numero col formato della vista ──────────

const TOKEN = /[-+−]?\d[\d.,   ]*\d|[-+−]?\d/g;

/** Scompone "€ 1.234,5K" in prefisso, numero, suffisso e formato.
 *  null se non c'è esattamente un numero o se non è un valore da contare. */
function parse(text) {
  const s = text.trim();
  if (!s || s.startsWith('#') || /[:/]/.test(s)) return null;
  const tokens = s.match(TOKEN);
  if (!tokens || tokens.length !== 1) return null;
  const tok = tokens[0];
  const at = s.indexOf(tok);
  const body = tok.replace(/^[-+−]/, '');
  const neg = /^[-−]/.test(tok);
  const seps = body.match(/[.,   ]/g) || [];
  let dec = null; let group = null;
  const lastSep = seps.at(-1);
  if (seps.length) {
    const kinds = [...new Set(seps)];
    if (kinds.length > 1) { dec = lastSep; group = kinds.find(k => k !== dec); }
    else if (seps.length > 1) group = lastSep;
    else {
      // Un separatore solo: seguito da esattamente tre cifre è delle
      // migliaia (1.234), altrimenti è il decimale (12.5).
      const after = body.slice(body.lastIndexOf(lastSep) + 1);
      if (/[   ]/.test(lastSep) || after.length === 3) group = lastSep;
      else dec = lastSep;
    }
  }
  const decimals = dec ? body.length - body.lastIndexOf(dec) - 1 : 0;
  let n = body;
  if (group) n = n.split(group).join('');
  if (dec) n = n.replace(dec, '.');
  const value = Number(n) * (neg ? -1 : 1);
  if (!Number.isFinite(value)) return null;
  return {
    value, decimals, dec: dec || '.', group,
    sign: /^\+/.test(tok),
    prefix: s.slice(0, at), suffix: s.slice(at + tok.length),
  };
}

function format(v, f, { forceSign = false } = {}) {
  const neg = v < 0;
  const fixed = Math.abs(v).toFixed(f.decimals);
  let [int, frac] = fixed.split('.');
  if (f.group) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, f.group);
  const num = frac ? `${int}${f.dec}${frac}` : int;
  const sign = neg ? '−' : (forceSign || f.sign) && v > 0 ? '+' : '';
  return `${sign}${num}`;
}

function contextOf(el) {
  for (const [root, title] of CONTEXTS) {
    const r = el.closest(root);
    if (r) return `${root}|${r.querySelector(title)?.textContent.trim() || ''}`;
  }
  return '';
}

function labelOf(el) {
  const prev = el.previousElementSibling;
  if (prev) return prev.textContent.trim();
  return el.parentElement?.firstElementChild?.textContent.trim() || '';
}

function keyOf(el) {
  return `${contextOf(el)}|${labelOf(el)}`;
}

/** Il solo nodo di testo del valore: con figli elemento non si tocca nulla. */
function textNodeOf(el) {
  if (el.childNodes.length !== 1 || el.firstChild.nodeType !== Node.TEXT_NODE) return null;
  return el.firstChild;
}

function write(el, node, text) {
  node.nodeValue = text;
  written.set(el, text);
}

function showDelta(el, diff, f) {
  el.parentElement?.querySelector(':scope > .wp-num-delta')?.remove();
  const b = document.createElement('span');
  b.className = `wp-num-delta ${diff > 0 ? 'up' : 'down'}`;
  b.textContent = `${format(diff, f, { forceSign: true })}${f.suffix.trim().match(/^[KMBkmb%]+/)?.[0] || ''}`;
  // Il badge è assoluto (non sposta niente): serve un genitore posizionato.
  const parent = el.parentElement;
  if (parent && getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
  el.insertAdjacentElement('afterend', b);
  setTimeout(() => b.remove(), 4200);
}

function animateNumber(el) {
  const node = textNodeOf(el);
  if (!node) return;
  const text = node.nodeValue;
  if (written.get(el) === text) return; // l'abbiamo scritto noi
  const f = parse(text);
  if (!f) return;
  const key = keyOf(el);
  const prev = memory.get(key);
  memory.set(key, f.value);
  // Stesso valore, ma il ridisegno è arrivato mentre stava ancora salendo:
  // riprende da dov'era invece di saltare in fondo.
  const run = prev === f.value ? counting.get(key) : null;
  if (prev === f.value && !(run && performance.now() - run.start < DURATION)) return;

  if (prev !== undefined && !run && el.matches(NUM_SELECTOR)) showDelta(el, f.value - prev, f);
  if (!animationsOn()) return;

  const from = run ? run.from : prev ?? 0;
  const to = f.value;
  const start = run ? run.start : performance.now();
  counting.set(key, { from, start });
  el.classList.add('wp-num-counting');
  const step = (now) => {
    // L'elemento è stato riscritto da altri (o è uscito dal documento):
    // si lascia stare, il testo nuovo è il loro.
    if (!el.isConnected || node.parentNode !== el || (written.has(el) && node.nodeValue !== written.get(el))) {
      el.classList.remove('wp-num-counting');
      return;
    }
    const k = Math.min(1, (now - start) / DURATION);
    const e = 1 - Math.pow(1 - k, 3);
    if (k < 1) {
      write(el, node, `${f.prefix}${format(from + (to - from) * e, f)}${f.suffix}`);
      requestAnimationFrame(step);
    } else {
      write(el, node, text); // il testo originale, esatto al carattere
      el.classList.remove('wp-num-counting');
    }
  };
  step(performance.now());
  // Rete di sicurezza: in una scheda nascosta requestAnimationFrame non
  // scatta, e il numero resterebbe a metà (o a zero). Allo scadere si
  // scrive comunque il valore vero, se nessun altro l'ha già riscritto.
  setTimeout(() => {
    if (el.isConnected && node.parentNode === el && node.nodeValue === written.get(el) && node.nodeValue !== text) {
      write(el, node, text);
      el.classList.remove('wp-num-counting');
    }
    counting.delete(key);
  }, DURATION + 250);
}

// ── Grafici ───────────────────────────────────────────────────────────

function classesOf(svg) {
  return String(svg.getAttribute('class') || '').split(/\s+/).filter(Boolean);
}

/** Mette la classe e la toglie a fine animazione. `delay` in ms, anche
 *  negativo (l'animazione è già a quel punto). L'evento risale dai figli:
 *  conta solo quello dell'elemento. */
function play(el, cls, delay = 0) {
  el.classList.remove(cls);
  el.style.setProperty('--wp-in-d', `${Math.round(delay)}ms`);
  el.classList.add(cls);
  const end = (e) => {
    if (e.target !== el) return;
    el.removeEventListener('animationend', end);
    el.classList.remove(cls);
    el.style.removeProperty('--wp-in-d');
  };
  el.addEventListener('animationend', end);
}

function revealChart(svg, replaced, fresh) {
  if (!animationsOn()) return;
  const spin = svg.matches(DONUT_SELECTOR);
  const now = performance.now();
  const cls = classesOf(svg);
  const key = `svg|${cls.join('.')}`;
  let delay = 0;
  if (!fresh && cls.some(c => replaced.has(c))) {          // aggiornamento sul posto…
    const run = now - (startedAt.get(key) ?? -Infinity);
    if (run > (spin ? 650 : 750)) return;
    delay = -run;                                          // …ma si stava ancora disegnando
  } else startedAt.set(key, now);
  play(svg, spin ? 'wp-draw-spin' : 'wp-draw-in', delay);
}

// ── Righe, barre, linguette ───────────────────────────────────────────

/** Che cosa si sta guardando in una sezione: il soggetto e le linguette
 *  scelte. Finché non cambia, ciò che si riscrive è un ridisegno. */
function viewKey(root) {
  const title = root.querySelector('.ins-me-name, h2.ins-sr')?.textContent.trim() || '';
  const tabs = [...root.querySelectorAll('[role="tab"].active, .wp-nat-tab.active')].map(t => t.dataset.tab || t.dataset.ntab || t.id || t.textContent.trim());
  return { title, tabs: tabs.join('|') };
}

function signOf(el, i) {
  let own = el.classList[0];
  if (!own || own.startsWith('wp-in-')) own = `${el.parentElement?.classList[0] || el.closest('table')?.classList[0] || ''}>${el.tagName}`;
  return `${MOVES[i].cls}|${el.closest('.wp-ins')?.id}|${own}`;
}

function revealMoves(els, gone, freshOf) {
  const on = animationsOn();
  const now = performance.now();
  const nth = new Map();   // contenitore → quanti figli già partiti in questo giro
  const starts = new Map();
  for (const el of els) {
    if (signature.has(el) || !el.isConnected) continue;    // solo spostato: un ordinamento
    const i = MOVES.findIndex(m => el.matches(m.sel));
    if (i < 0) continue;
    const m = MOVES[i];
    const sign = signOf(el, i);
    signature.set(el, sign);
    if (!on) continue;
    let from = 0;
    if (gone.has(sign) && !freshOf(el)) {
      from = now - (startedAt.get(sign) ?? -Infinity);
      if (from > m.ms + (m.wait || 0) + m.step * m.max) continue;
    } else starts.set(sign, now);
    // Le barre di una riga stanno in genitori diversi: si conta per firma.
    const group = m.cls === 'wp-in-rise' ? el.parentElement : sign;
    const k = nth.get(group) || 0;
    nth.set(group, k + 1);
    if (k >= m.max) continue;
    const delay = (m.wait || 0) + k * m.step - from;
    if (delay + m.ms > 0) play(el, m.cls, delay);
  }
  starts.forEach((t, k) => startedAt.set(k, t));
}

/** Per chi fa comparire qualcosa senza riscriverlo (una sezione riaperta). */
export function playRise(els) {
  if (!animationsOn()) return;
  [...els].slice(0, 16).forEach((el, k) => play(el, 'wp-in-rise', k * 22));
}

function onClick(e) {
  const root = e.target.closest?.('.wp-ins');
  if (!root) return;
  const tab = e.target.closest('[role="tab"]');
  if (tab && !tab.classList.contains('active')) {
    // Il clic di solito ridisegna la barra: la linguetta scelta si cerca dopo.
    const list = tab.closest('[role="tablist"]')?.classList[0];
    requestAnimationFrame(() => {
      const now = list && root.querySelector(`.${CSS.escape(list)} [role="tab"].active`);
      if (now && animationsOn()) play(now, 'wp-in-tab');
    });
    return;
  }
  const sum = e.target.closest('summary');
  if (sum && !sum.parentElement.open) requestAnimationFrame(() => playRise([...sum.parentElement.children].filter(c => c !== sum && c.isConnected)));
}

// ── L'osservatore ─────────────────────────────────────────────────────

function collect(node, selector, out) {
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  if (node.matches(selector)) out.add(node);
  node.querySelectorAll?.(selector).forEach(n => out.add(n));
}

function onMutations(records) {
  const nums = new Set();
  const charts = new Set();
  const replaced = new Set();
  const moves = new Set();
  const gones = new Set();
  const roots = new Map();   // sezione toccata → la vista è cambiata?
  for (const r of records) {
    if (r.type === 'characterData') {
      const el = r.target.parentElement;
      if (el?.matches(ALL_NUM)) nums.add(el);
      continue;
    }
    if (r.target.nodeType === Node.ELEMENT_NODE && r.target.matches(ALL_NUM)) nums.add(r.target);
    const inIns = r.target.closest?.('.wp-ins');
    if (inIns && !roots.has(inIns)) {
      const was = lastView.get(inIns), is = viewKey(inIns);
      roots.set(inIns, { title: was?.title !== is.title, any: was?.title !== is.title || was?.tabs !== is.tabs });
      lastView.set(inIns, is);
    }
    r.removedNodes.forEach(n => {
      if (n.nodeType !== Node.ELEMENT_NODE) return;
      const gone = new Set();
      collect(n, `${CHART_SELECTOR}, ${DONUT_SELECTOR}`, gone);
      gone.forEach(svg => { if (knownCharts.has(svg)) classesOf(svg).forEach(c => replaced.add(c)); });
      if (inIns) {
        // Fuori dal documento i selettori con .wp-ins non valgono più: si
        // riconoscono dalla firma presa quando sono comparsi.
        if (signature.has(n)) gones.add(signature.get(n));
        for (const c of n.getElementsByTagName('*')) if (signature.has(c)) gones.add(signature.get(c));
      }
    });
    r.addedNodes.forEach(n => {
      collect(n, ALL_NUM, nums);
      if (inIns) collect(n, MOVE_SELECTOR, moves);
      collect(n, `${CHART_SELECTOR}, ${DONUT_SELECTOR}`, charts);
    });
  }
  // La testata è del soggetto, non della linguetta: cambiando scheda alcune
  // viste la riscrivono, ma non è una novità.
  const freshOf = (el) => !!roots.get(el.closest('.wp-ins'))?.[el.closest('.ins-top') ? 'title' : 'any'];
  nums.forEach(el => { if (el.isConnected) animateNumber(el); });
  revealMoves(moves, gones, freshOf);
  charts.forEach(svg => {
    if (!svg.isConnected) return;
    knownCharts.add(svg);
    revealChart(svg, replaced, freshOf(svg));
  });
}

export function initReveal() {
  if (!document.body || initReveal._on) return;
  initReveal._on = true;
  document.addEventListener('click', onClick, true);
  new MutationObserver(onMutations).observe(document.body, {
    childList: true, subtree: true, characterData: true,
  });
}
