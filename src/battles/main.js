/* ══════════════════════════════════════════════════════════════
   WarEra+ — Battaglie (archivio + spese di guerra)
   ------------------------------------------------------------------
   Una voce sola in Approfondimenti, due schede, perché i due dati
   vengono dalla stessa fonte e si guardano insieme: dalla classifica
   delle spese si clicca una nazione e si finisce sulle sue battaglie.

   ── COSA RISPONDE ──────────────────────────────────────────────────
   · Archivio: com'è finita quella battaglia, quanto danno ha fatto ogni
     lato, quanto è costata di taglia e di contratti mercenari.
   · Spese di guerra: quanto spende al giorno ogni nazione, sommando le
     due voci.

   ── ⚠️ IL NUMERO CHE SEMBRA GIUSTO E NON LO È ──────────────────────
   `rankings.countryBounty` (già in state.nazioniGlobal, gratis) NON è
   la spesa di una nazione: correla 0,87 col danno e 0,11 con la
   ricchezza — è quanto i suoi CITTADINI hanno incassato. Qui si mostra
   la spesa vera, ricostruita battaglia per battaglia dal server
   (server/battleArchive.js). Se un giorno qualcuno propone di
   "semplificare" usando countryBounty, la risposta è no, ed è scritta
   anche in testa a quel file.

   ── STRUTTURA ──────────────────────────────────────────────────────
   Questo file: montaggio, schede, stato condiviso, ritraduzione a
   overlay aperto. Il disegno delle due schede sta in battleList.js e
   warExpenses.js, che non si conoscono fra loro.
   ══════════════════════════════════════════════════════════════ */

import '../styles/battles.css';
import { btlT } from './i18n.js';
import { getBattleArchive, getWarExpenses, getLiveBattles, getWarEconomy } from './api.js';
import { renderBattleList, wireBattleList, getArchiveLinkState, setArchiveLinkState, takeArchiveFocus } from './battleList.js';
import { renderBattleDetail, wireBattleDetail, loadBattleDetail, resetBattleDetail, refreshBattleDetail } from './battleDetail.js';
import { renderWarExpenses, wireWarExpenses, getExpensesLinkState, setExpensesLinkState } from './warExpenses.js';
import { renderWars, wireWars, getWarsLinkState, openWar, setWarsLinkState, takeWarsFocus } from './wars.js';
import { loadBlocHistory } from './alliances.js';
import { renderLoot, wireLoot, loadLoot, getLootLinkState, setLootLinkState } from './loot.js';
import { lootT } from './lootI18n.js';
import { trackEvent } from '../shared/analytics.js';
import { wireTabKeys } from '../shared/insHead.js';
import { syncBack, updateBackParams } from '../app/backNav.js';

let _container = null;
let _tab = 'archive';       // 'archive' | 'wars' | 'loot' | 'expenses'
let _archive = null;
let _expenses = null;
// Nazione scelta nella scheda spese: la si passa all'archivio quando si
// salta da una scheda all'altra, così il "vedi le sue battaglie" arriva
// con il filtro già impostato.
let _pendingCountryFilter = null;
let _langHandler = null;
// Battaglia aperta nel dettaglio (scomposizione per nazione). Null = elenco.
let _openBattle = null;
let _pendingBattleId = null; // WarEra+: da aprire appena c'è l'archivio (link ?battle=)

const TABS = [
  { id: 'archive', key: 'tabArchive' },
  { id: 'wars', key: 'tabWars' },
  { id: 'loot', label: () => lootT('tab') }, // WarEra+ 2026-12-24, vedi loot.js
  { id: 'expenses', key: 'tabExpenses' },
];

// Archivio e Guerre leggono lo STESSO oggetto (battaglie + in corso): la
// scheda Guerre è l'archivio raggruppato, e il dettaglio di una battaglia si
// apre da entrambe. Tutto ciò che prima diceva "_tab === 'archive'" per
// questo scopo passa da qui.
const onArchiveData = () => _tab === 'archive' || _tab === 'wars';

function shellHtml() {
  return `
    <div class="wp-btl">
      <header class="wp-btl-head">
        <h1 class="wp-btl-title">${btlT('title')}</h1>
        <p class="wp-btl-headsub">${btlT('subtitle')}</p>
      </header>
      <nav class="wp-btl-tabs" role="tablist">
        ${TABS.map(t => `
          <button type="button" role="tab" class="wp-btl-tab${_tab === t.id ? ' active' : ''}"
                  data-tab="${t.id}" aria-selected="${_tab === t.id}" tabindex="${_tab === t.id ? 0 : -1}">${t.label ? t.label() : btlT(t.key)}</button>`).join('')}
      </nav>
      <div class="wp-btl-body" id="wp-btl-body">
        <div class="wp-btl-loading">${btlT('loading')}</div>
      </div>
    </div>`;
}

/* ══════════════════════════════════════════════════════════════
   I LINK (WarEra+, 2026-11-26)
   ------------------------------------------------------------------
   «Devono sempre esserci i link»: l'indirizzo segue quello che si guarda
   (scheda, guerra aperta, vista per alleanza, nazione o alleanza aperta
   nelle spese, finestra, colonne) e chi lo apre ritrova la stessa vista
   (applyLinkState, chiamata da app/battlesOverlay.js prima dell'init).
   La battaglia aperta sta nel livello figlio 'battles/detail' (?battle=).
   I link ⚔ alla guerra e "🔗 Copia link" sono <a href> veri (links.js):
   il clic normale si intercetta qui, una volta sul contenitore.
   ══════════════════════════════════════════════════════════════ */
const LINK_KEYS = { tab: undefined, war: undefined, by: undefined, ally: undefined, nation: undefined, days: undefined, cols: undefined };

function linkState() {
  const base = { ...LINK_KEYS, tab: _tab === 'archive' ? undefined : _tab };
  if (_openBattle) return base;
  if (_tab === 'wars') return { ...base, ...getWarsLinkState() };
  if (_tab === 'archive') return { ...base, ...getArchiveLinkState() };
  if (_tab === 'loot') return { ...base, ...getLootLinkState() };
  return { ...base, ...getExpensesLinkState() };
}

/** Da un link condivisibile: va chiamata PRIMA di initBattlesView. */
export function applyLinkState({ tab, war, by, ally, nation, days, cols } = {}) {
  if (TABS.some(t => t.id === tab)) _tab = tab;
  if (war) { _tab = 'wars'; openWar(war); }
  if (_tab === 'wars') setWarsLinkState({ by, ally });
  else if (_tab === 'archive') setArchiveLinkState({ by, ally });
  else if (_tab === 'loot') setLootLinkState({ by });
  else setExpensesLinkState({ by, nation, ally, days, cols });
}

/** Il ⚔ accanto a una battaglia: la sua guerra, aperta e in vista. */
function jumpToWar(id) {
  _openBattle = null;
  resetBattleDetail();
  openWar(id);
  if (_tab === 'wars') paintBody(); else switchTab('wars');
  trackEvent('battles-jump-to-war');
}

function copyLink(a) {
  const url = new URL(a.getAttribute('href'), location.href).href;
  const done = () => {
    const old = a.textContent;
    a.textContent = `✓ ${btlT('linkCopied')}`;
    a.classList.add('copied');
    setTimeout(() => { a.textContent = old; a.classList.remove('copied'); }, 1600);
  };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(url).then(done, () => window.prompt(btlT('copyLink'), url));
  else window.prompt(btlT('copyLink'), url);
  trackEvent('battles-copy-link');
}

const _delegated = new WeakSet();
function wireLinks(container) {
  wireTabKeys(container);
  if (_delegated.has(container)) return;
  _delegated.add(container);
  container.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-war-link], a[data-copy-link]');
    // Tasto centrale, Ctrl/⌘-clic: il browser apre il link dove vuole l'utente.
    if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    if (a.dataset.warLink) jumpToWar(a.dataset.warLink); else copyLink(a);
  });
}

/** Una riga chiesta da un link (o dal ⚔): portata in vista, una volta. */
function scrollToFocus() {
  if (_openBattle || !_archive) return;
  const sel = _tab === 'wars' ? takeWarsFocus() : _tab === 'archive' ? takeArchiveFocus() : null;
  if (!sel) return;
  requestAnimationFrame(() => {
    document.getElementById('wp-btl-body')?.querySelector(sel)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  });
}

function paintBody() {
  paintBodyInner();
  updateBackParams('battles', linkState());
  scrollToFocus();
}

/** Disegna la scheda attiva. Le due schede ricevono i dati già pronti:
 *  non fanno fetch per conto loro, così cambiare scheda non ricompra
 *  nulla (api.js tiene comunque una cache di sessione). */
function paintBodyInner() {
  const body = document.getElementById('wp-btl-body');
  if (!body) return;

  // WarEra+: battaglia chiesta da un link (?section=battles&battle=), aperta
  // appena l'archivio è in memoria. Se non c'è (più vecchia di 90 giorni)
  // resta l'elenco.
  if (onArchiveData() && _pendingBattleId && _archive) {
    const id = _pendingBattleId;
    _pendingBattleId = null;
    const found = (_archive.live || []).find(x => x.id === id) || _archive.battles.find(x => x.id === id);
    if (found) { _openBattle = found; loadBattleDetail(found, () => paintBody()); }
  }

  // WarEra+: con la scheda di una battaglia aperta, Indietro torna
  // all'archivio invece di chiudere la sezione (vedi app/backNav.js).
  syncBack('battles/detail', onArchiveData() && !!_openBattle,
    () => { _openBattle = null; resetBattleDetail(); paintBody(); },
    () => onArchiveData() && !!_openBattle, { battle: _openBattle?.id });

  if (onArchiveData()) {
    if (!_archive) { body.innerHTML = `<div class="wp-btl-loading">${btlT('loading')}</div>`; return; }

    // Dettaglio di una battaglia: sostituisce l'elenco, non ci si affianca
    // (sono due tabelle larghe, una sopra l'altra sarebbero illeggibili).
    if (_openBattle) {
      body.innerHTML = renderBattleDetail(_openBattle);
      wireBattleDetail(body, _openBattle, {
        onBack: () => { _openBattle = null; resetBattleDetail(); paintBody(); },
        repaint: () => paintBody(),
      });
      return;
    }

    // Scheda Guerre: le battaglie raggruppate per guerra. Il dettaglio di una
    // battaglia (sopra) è lo stesso, e Indietro torna qui.
    if (_tab === 'wars') {
      body.innerHTML = renderWars(_archive);
      wireWars(body, () => paintBody(),
        (battle) => {
          _openBattle = battle;
          loadBattleDetail(battle, () => paintBody());
          trackEvent('battles-open-detail');
        },
        (id) => (_archive.live || []).find(x => x.id === id) || _archive.battles.find(x => x.id === id));
      return;
    }

    body.innerHTML = renderBattleList(_archive, _pendingCountryFilter);
    wireBattleList(body, _archive, () => paintBody(), (battle) => {
      _openBattle = battle;
      // Si disegna subito il riepilogo (dati già in mano dall'elenco) e si
      // completa quando le classifiche atterrano: mai una schermata vuota.
      loadBattleDetail(battle, () => paintBody());
      trackEvent('battles-open-detail');
    });
    _pendingCountryFilter = null; // consumato: non deve riapplicarsi da solo
  } else if (_tab === 'loot') {
    body.innerHTML = renderLoot(btlT('loading'));
    wireLoot(body, { repaint: () => paintBody(), reload: () => ensureData() });
  } else {
    if (!_expenses) { body.innerHTML = `<div class="wp-btl-loading">${btlT('loading')}</div>`; return; }
    body.innerHTML = renderWarExpenses(_expenses);
    wireWarExpenses(body, _expenses, {
      onRepaint: () => paintBody(),
      // Salto fra schede: la scheda spese non sa nulla dell'archivio, si
      // limita a dire "questa nazione" e il coordinamento sta qui.
      onSeeBattles: (countryId) => {
        _pendingCountryFilter = countryId;
        _openBattle = null;
        resetBattleDetail();
        switchTab('archive');
        trackEvent('battles-jump-to-archive');
      },
    });
  }
}

function switchTab(id) {
  if (_tab === id) return;
  _tab = id;
  _container.querySelectorAll('.wp-btl-tab').forEach(b => {
    const on = b.dataset.tab === id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  paintBody();
  ensureData();
  // Il giro serve solo dove ci sono battaglie in corso (non alle spese).
  if (needsRefresh()) startLiveRefresh(); else stopBattlesAutoRefresh();
  trackEvent('battles-tab', { tab: id });
}

/** Carica solo quello che serve alla scheda aperta. La scheda spese e
 *  l'archivio hanno due sorgenti diverse: chi apre solo l'archivio non
 *  deve pagare anche la serie giornaliera. */
let _econLoading = false;
let _blocRepainted = false;

async function ensureData() {
  // Il registro delle alleanze nel tempo (viste per alleanza, ~80 KB, una
  // volta per sessione): finché non arriva si usa l'appartenenza di oggi,
  // dichiarata, e all'arrivo si ridisegna una volta.
  if (onArchiveData()) {
    loadBlocHistory().then(ok => {
      if (ok && !_blocRepainted) { _blocRepainted = true; if (onArchiveData() && !_openBattle && _archive) paintBody(); }
    });
  }
  if (_tab === 'loot') {
    await loadLoot();
    paintLootWhenIdle();
    return;
  }
  if (_tab === 'expenses') {
    if (!_expenses) {
      _expenses = await getWarExpenses();
      if (_tab === 'expenses') paintBody();
    }
    // I conti (tesori, cittadini) arrivano dopo, senza fermare la scheda.
    if (_expenses && _expenses.econ === undefined && !_econLoading) {
      _econLoading = true;
      const exp = _expenses;
      getWarEconomy().then(econ => {
        exp.econ = econ;
        _econLoading = false;
        if (_tab === 'expenses' && _expenses === exp) paintBody();
      });
    }
    return;
  }
  if (onArchiveData() && !_archive) {
    _archive = await getBattleArchive();
    // Le battaglie in corso si attaccano all'oggetto archivio invece di
    // essere un secondo stato parallelo: l'elenco le disegna come un
    // blocco in cima, e il resto della vista non deve sapere che sono
    // arrivate da un'altra chiamata.
    await refreshLive();
    if (onArchiveData()) paintBody();
  } else if (onArchiveData()) {
    // Archivio già in memoria (riapertura della vista): le concluse non si
    // muovono, le vive sì. getLiveBattles ha il suo TTL, quindi riaprire
    // dieci volte in un minuto resta una richiesta sola.
    await refreshLive();
    if (onArchiveData()) paintBody();
  }
}

/* ══════════════════════════════════════════════════════════════
   AGGIORNAMENTO DELLE BATTAGLIE IN CORSO
   ------------------------------------------------------------------
   Quattro minuti, non due come i marker della mappa: qui il dato si
   legge, non si sorveglia, e una tabella che si riscrive sotto il
   cursore mentre la stai leggendo è solo fastidiosa. Il giro parte solo
   quando la scheda archivio è davvero visibile e si ferma alla chiusura
   dell'overlay (stopBattlesAutoRefresh, chiamato da app/battlesOverlay.js
   come fa economyOverlay con l'economia) — un timer che continua a girare
   dietro una mappa è esattamente il consumo che questo progetto ha già
   dovuto togliere una volta.

   Si salta anche a scheda nascosta (document.hidden): a monitor spento
   nessuno la sta leggendo.

   ── CON UNA BATTAGLIA IN CORSO APERTA ─────────────────────────────
   Prima il giro, a scheda aperta, non faceva niente: classifiche e
   testata restavano quelle del clic (segnalato dall'utente il
   2026-10-15). Ora la scheda di una battaglia viva si rilegge a ogni
   tick del gioco (2 minuti, vedi battleFront.js: le classifiche cambiano
   solo lì, più spesso sarebbe la stessa risposta). L'elenco resta a 4.
   ══════════════════════════════════════════════════════════════ */
const LIVE_REFRESH_MS = 4 * 60 * 1000;
const OPEN_LIVE_REFRESH_MS = 2 * 60 * 1000;
let _liveTimer = null;

async function refreshLive({ force = false } = {}) {
  if (!_archive) return;
  const live = await getLiveBattles({ force });
  _archive.live = live;
  _archive.liveAt = Date.now();
}

// Archivio e Guerre mostrano le battaglie in corso, il Bottino le loro soglie.
const needsRefresh = () => onArchiveData() || _tab === 'loot';

/** Il Bottino si ridisegna a dati arrivati, ma non mentre si sta scrivendo il
 *  proprio danno: il campo perderebbe il fuoco a metà numero. */
function paintLootWhenIdle() {
  if (_tab !== 'loot') return;
  const field = document.getElementById('wp-btl-ldmg');
  if (field && document.activeElement === field) {
    field.addEventListener('blur', () => { if (_tab === 'loot') paintBody(); }, { once: true });
    return;
  }
  paintBody();
}

function startLiveRefresh() {
  if (_liveTimer) return;
  _liveTimer = setInterval(async () => {
    if (_tab === 'loot') {
      if (document.hidden) return;
      await loadLoot({ force: true });
      paintLootWhenIdle();
      return;
    }
    if (!onArchiveData() || document.hidden) return;
    if (_openBattle) {
      const b = _openBattle;
      if (!b.live) return;   // una battaglia finita non cambia più
      await refreshBattleDetail(b, () => paintBody());
      return;
    }
    // Il timer batte ogni 2 minuti per la scheda aperta; l'elenco resta a 4.
    if (_archive?.liveAt && Date.now() - _archive.liveAt < LIVE_REFRESH_MS - 5000) return;
    await refreshLive({ force: true });
    if (onArchiveData() && !_openBattle) paintBody();
  }, OPEN_LIVE_REFRESH_MS);
}

/** Ferma il giro. Esportata perché la chiami la chiusura dell'overlay:
 *  la vista non sa da sola quando smette di essere guardata. */
/** WarEra+ — apre la scheda di una battaglia dell'archivio (link
 *  condivisibile). Va chiamata PRIMA di initBattlesView. */
export function openBattleDetail(battleId) {
  _pendingBattleId = battleId;
  _openBattle = null;
  _tab = 'archive';
}

export function stopBattlesAutoRefresh() {
  if (_liveTimer) { clearInterval(_liveTimer); _liveTimer = null; }
}

function wireShell() {
  _container.querySelectorAll('.wp-btl-tab').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });
}

/** Cambio lingua a overlay già aperto: stessa convenzione delle altre
 *  viste (evento su window, vedi src/app/langSync.js). Si ridisegna
 *  tutto dai dati già in memoria — nessuna fetch. */
function onLangChange() {
  if (!_container) return;
  _container.innerHTML = shellHtml();
  wireShell();
  paintBody();
}

export async function initBattlesView(container) {
  _container = container;
  container.innerHTML = shellHtml();
  wireShell();
  wireLinks(container);

  if (!_langHandler) {
    _langHandler = onLangChange;
    window.addEventListener('wareraplus:langchange', _langHandler);
  }

  await ensureData();
  if (needsRefresh()) startLiveRefresh();
  trackEvent('battles-view-open');
}
