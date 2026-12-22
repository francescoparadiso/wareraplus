/* ══════════════════════════════════════════════════════════════
   WarEra+ — Economia: una voce, tre schede
   ------------------------------------------------------------------
   Prima erano voci separate in Approfondimenti — "Ottimizzatore
   industriale" e "Rendite di produzione" — e i prezzi non esistevano se
   non come riquadro dentro una riga di tabella. Le domande sono un
   discorso solo, nell'ordine in cui si fanno:

     1. Prezzi          — quanto vale la roba, e come si sta muovendo
     2. Produzione      — chi produce cosa, e dove (censimento)
     3. Ottimizzatore   — la MIA azienda: competenze e dipendenti

   Le Rendite di produzione (cosa conviene produrre, con una paga
   simulata) sono state tolte il 2026-10-30: dalla v0.27 la paga la
   decidono i dipendenti e il gioco mostra già il guadagno.

   ── COME SONO MESSE INSIEME ────────────────────────────────────────
   Per affiancamento, non per fusione: `src/eco/*` non è stato toccato
   dentro. Ogni scheda ha il SUO contenitore, ci si monta la vista con la
   sua `init*(container)`, e cambiare scheda nasconde invece di smontare.

   Il costo di questa scelta è che i dizionari restano più d'uno
   (`economy/i18n.js` per lo scheletro e i Prezzi, `economy/i18nPlus.js`
   per Produzione, i testi interni di `eco/main.js` per l'Ottimizzatore).
   È voluto: la regola del repo è che le etichette di una vista sola
   stanno in un dizionario di quella vista.

   ── L'ATTRIBUZIONE AD ARGUSIA ──────────────────────────────────────
   Fino alla v0.27 l'Ottimizzatore era il lavoro di qualcun altro, con la
   sua card di attribuzione in cima. Con la riscrittura per la v0.27
   (2026-10-23) della sua logica non è rimasto niente e la card è stata
   tolta su richiesta del proprietario del progetto; vedi la testata di
   `src/eco/main.js`.

   ── CARICAMENTO ────────────────────────────────────────────────────
   Una scheda mai aperta non carica niente: `import()` alla prima
   apertura di ognuna, così chi entra per guardare i prezzi non si
   scarica anche l'Ottimizzatore. La sezione parte dai Prezzi.
   ══════════════════════════════════════════════════════════════ */

import '../styles/economy.css';
import { escapeHtml } from '../mu/ui.js';
import { ecoT } from './i18n.js';
import { loadModule } from '../shared/lazyModule.js';
import { trackEvent } from '../shared/analytics.js';
import { wireTabKeys } from '../shared/insHead.js';
import { updateBackParams } from '../app/backNav.js';

// WarEra+ 2026-11-03: "Soldi" — dove stanno i soldi che il gioco lascia
// vedere (tesori delle nazioni, ordini d'acquisto). Vedi src/economy/money.js.
// WarEra+ 2026-10-08: "Produzione" sta subito dopo i Prezzi perché
// continua la stessa domanda (chi produce questa roba, e dove). Dal
// 2026-10-30 la scheda "Ricchezza", che guardava UN giocatore invece del
// mercato, sta in Giocatori, e le "Rendite di produzione" non ci sono più:
// con la v0.27 la paga la decidono i dipendenti e il gioco mostra già il
// guadagno di ogni azienda, quindi una tabella di rendite per punto con una
// paga simulata non diceva niente che il gioco non dica meglio. Stesso
// schema di prima: import() alla prima apertura, schede nascoste e non
// smontate al cambio.
const TABS = [
  { id: 'prices', key: 'tabPrices' },
  { id: 'production', key: 'tabProduction' },
  { id: 'money', key: 'tabMoney' },
  // WarEra+ 2026-11-11: "Crafting" — ROI di un craft casuale e valore delle
  // casse, dalle vendite vere (server/gearMarket.js). Vedi crafting.js.
  { id: 'crafting', key: 'tabCrafting' },
  { id: 'optimizer', key: 'tabOptimizer' },
];

let _container = null;
let _tab = 'prices';
let _langHandler = null;
// Cosa è già stato montato, e cosa sa fare. `stop` è opzionale: solo le
// schede con un timer ne hanno uno.
const _montate = new Map();   // id → { stop?, retranslate? }

function shellHtml() {
  return `
    <div class="wp-ecn-sec">
      <header class="wp-ecn-sechead">
        <h1 class="wp-ecn-sectitle">${escapeHtml(ecoT('title'))}</h1>
        <p class="wp-ecn-secsub">${escapeHtml(ecoT('subtitle'))}</p>
      </header>
      <nav class="wp-ecn-tabs" role="tablist">
        ${TABS.map(t => `
          <button type="button" role="tab" class="wp-ecn-tab${_tab === t.id ? ' active' : ''}"
                  data-tab="${t.id}" aria-selected="${_tab === t.id}" tabindex="${_tab === t.id ? 0 : -1}">${escapeHtml(ecoT(t.key))}</button>`).join('')}
      </nav>
      <div class="wp-ecn-panels">
        ${TABS.map(t => `<div class="wp-ecn-panel" id="wp-ecn-panel-${t.id}" role="tabpanel"
                              style="display:${_tab === t.id ? 'block' : 'none'}"></div>`).join('')}
      </div>
    </div>`;
}

/** Mostra la scheda, montandola se è la prima volta. Le altre si
 *  nascondono e basta: smontarle butterebbe via quello che l'utente ci
 *  ha impostato dentro, che è tutto il punto di averle insieme.
 *
 *  ⚠️ L'`init*` si richiama anche su una scheda GIÀ montata, e non è uno
 *  spreco: tutte e tre sono scritte per essere riaperte (lo facevano
 *  già gli overlay di prima, ad ogni apertura) e ognuna ci riattacca il
 *  suo giro di aggiornamento, che `switchTab` aveva appena fermato. I
 *  dati non si ricomprano — le cache rispettano i loro TTL. */
async function apri(id) {
  _tab = id;

  for (const t of TABS) {
    const el = document.getElementById(`wp-ecn-panel-${t.id}`);
    if (el) el.style.display = t.id === id ? 'block' : 'none';
  }
  // WarEra+: la scheda finisce nel link condivisibile (?section=economy&tab=).
  // DOPO aver nascosto le altre: la risorsa aperta nei Prezzi esce dal link
  // solo quando la sua scheda non si vede più.
  updateBackParams('economy', { tab: id });
  _container?.querySelectorAll('.wp-ecn-tab').forEach(b => {
    const on = b.dataset.tab === id;
    b.classList.toggle('active', on);
    b.setAttribute('aria-selected', String(on));
    b.tabIndex = on ? 0 : -1;
    // WarEra+ su telefono la riga delle schede scorre: quella attiva va
    // portata in vista, o si apre l'Ottimizzatore e il suo titolo resta
    // mezzo fuori dal bordo.
    if (on) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
  aggiornaSfumatura();

  const host = document.getElementById(`wp-ecn-panel-${id}`);
  if (!host) return;
  if (!_montate.has(id)) host.innerHTML = `<div class="wp-ecn-loading">${escapeHtml(ecoT('loading'))}</div>`;

  try {
    if (id === 'production') {
      const m = await loadModule(() => import('./production.js'), 'economy');
      await m.initProductionTab(host);
      _montate.set(id, { stop: m.stopProductionTab, retranslate: m.retranslateProductionTab });
    } else if (id === 'money') {
      const m = await loadModule(() => import('./money.js'), 'economy');
      await m.initMoneyTab(host);
      _montate.set(id, { stop: m.stopMoneyTab, retranslate: m.retranslateMoneyTab });
    } else if (id === 'crafting') {
      const m = await loadModule(() => import('./crafting.js'), 'economy');
      await m.initCraftingTab(host);
      _montate.set(id, { stop: m.stopCraftingTab, retranslate: m.retranslateCraftingTab });
    } else if (id === 'prices') {
      const m = await loadModule(() => import('./prices.js'), 'economy');
      await m.initPricesTab(host);
      _montate.set(id, { stop: m.stopPricesTab, retranslate: m.retranslatePricesTab });
    } else {
      const m = await loadModule(() => import('../eco/main.js'), 'economy');
      m.initEcoView(host);
      _montate.set(id, {});
    }
  } catch (err) {
    console.error('[economia] scheda non caricata:', err);
    host.innerHTML = `<div class="wp-ecn-empty">${escapeHtml(ecoT('empty'))}</div>`;
    return;
  }

  trackEvent(`economy-tab-${id}`);
}

/** La sfumatura sul bordo destro delle schede (economy.css) solo quando a
 *  destra c'è davvero altro da scorrere: sull'ultima scheda sfumerebbe il
 *  titolo che si sta leggendo. */
function aggiornaSfumatura() {
  const nav = _container?.querySelector('.wp-ecn-tabs');
  if (!nav) return;
  nav.classList.toggle('wp-ecn-tabs-more', nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 2);
}

/** Cambio scheda: prima si ferma il giro di quella che si lascia, poi
 *  si apre l'altra. Due giri accesi sono due volte il traffico per una
 *  sola tabella guardata. */
function switchTab(id) {
  if (id === _tab) return;
  _montate.get(_tab)?.stop?.();
  apri(id);
}

/**
 * @param {HTMLElement} container dove montare la sezione
 * @param {{ tab?: string }} opts scheda di partenza (deep-link o voce di
 *   menù che punta direttamente a una delle tre)
 */
export async function initEconomyView(container, { tab } = {}) {
  const primoMontaggio = _container !== container;
  _container = container;

  if (primoMontaggio) {
    _montate.clear();
    _tab = TABS.some(t => t.id === tab) ? tab : 'prices';
    container.innerHTML = shellHtml();
    wireTabKeys(container);

    container.querySelectorAll('.wp-ecn-tab').forEach(b => {
      b.addEventListener('click', () => switchTab(b.dataset.tab));
    });
    const nav = container.querySelector('.wp-ecn-tabs');
    nav?.addEventListener('scroll', aggiornaSfumatura, { passive: true });
    requestAnimationFrame(aggiornaSfumatura);

    // Ritraduzione a sezione aperta, come le altre viste.
    _langHandler = () => {
      const scroll = container.scrollTop;
      const attiva = _tab;
      // Solo lo scheletro: ogni scheda si ritraduce da sé, e ridisegnare
      // i pannelli li smonterebbe.
      container.querySelector('.wp-ecn-sectitle').textContent = ecoT('title');
      container.querySelector('.wp-ecn-secsub').textContent = ecoT('subtitle');
      container.querySelectorAll('.wp-ecn-tab').forEach(b => {
        const t = TABS.find(x => x.id === b.dataset.tab);
        if (t) b.textContent = ecoT(t.key);
      });
      _montate.get(attiva)?.retranslate?.();
      container.scrollTop = scroll;
    };
    window.addEventListener('wareraplus:langchange', _langHandler);
  }

  // Riapertura: se il chiamante chiede una scheda diversa da quella
  // rimasta aperta, `switchTab` ferma il giro di quella vecchia.
  const voluta = TABS.some(t => t.id === tab) ? tab : _tab;
  if (!primoMontaggio && voluta !== _tab) switchTab(voluta);
  else await apri(voluta);
}

/** Chiusura della sezione: si fermano TUTTI i timer, non solo quello
 *  della scheda in vista. Una scheda aperta prima e lasciata indietro
 *  avrebbe il suo giro ancora acceso dietro un overlay invisibile —
 *  l'errore che `src/market/main.js` documenta in testa. */
export function stopEconomyView() {
  for (const m of _montate.values()) m.stop?.();
}
