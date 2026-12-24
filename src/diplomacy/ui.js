// ui.js
import { state } from './state.js';
import { COLORS } from './config.js';
import { getAllianceAllies, getDualAllyDefensiveIds, getEnemyAllies, getRelationKey } from './diplomacy.js';
import { fmtNumber } from './utils.js'; // Aggiunto per formattare i numeri nella legenda
import { escapeHtml } from './utils.js';
import { t } from '../shared/i18n.js';
import { trackEvent } from '../shared/analytics.js';
import { renderViewLegend } from './viewLegend.js';
import { lT } from './legendI18n.js';
import { mergedSphereGroups } from '../proxy/radar.js';
import { flagImgHtml } from '../panel/nationFlag.js';
import { sideTint, sideColor } from './sideColors.js';

function _fmtDmg(n) {
  if (!n) return '0';
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K';
  return String(n);
}

// showToast e' implementata in utils.js (unica versione, con icone e
// progress bar) e qui ri-esportata per compatibilita' con gli import esistenti.
export { showToast } from './utils.js';

// WarEra+: apertura automatica della legenda quando si entra in una
// "vista particolare" (qualunque coloringMode diverso dal default
// 'diplomacy', oppure la heatmap di una battaglia selezionata), e
// chiusura automatica tornando alla vista di default. Tiene traccia
// dell'ULTIMA transizione (non del solo stato attuale) per non forzare
// aperto/chiuso ad ogni singolo re-render — altrimenti l'utente non
// potrebbe mai chiudere manualmente la legenda restando nella stessa
// vista, dato che updateDynamicLegend() viene chiamata molto spesso.
let _lastLegendViewKey = null;
function _autoToggleLegend() {
  const legendEl = document.getElementById('dynamic-legend');
  if (!legendEl) return;

  // WarEra+ (feedback utente): su mobile niente apertura automatica —
  // meno clutter su uno schermo già stretto. La legenda resta esattamente
  // com'era (aperta o chiusa) finché l'utente non la tocca lui col bottone
  // manuale (#legendToggleBtn) — su desktop il comportamento resta
  // automatico com'era.
  //
  // BUG FIX (segnalato dall'utente: "ci sono viste che non hanno legenda,
  // come danni settimanali o popolazione", su DESKTOP): la condizione era
  // `window.innerWidth <= 768 || 'ontouchstart' in window`. Il secondo
  // ramo rende "mobile" QUALUNQUE dispositivo con touch, monitor da 27"
  // compreso: su un portatile con schermo touch `'ontouchstart' in window`
  // è true, quindi si usciva qui e la legenda — che parte chiusa — non si
  // apriva mai, in nessuna vista. Le legende di popolazione/danni non
  // mancavano affatto (il contenuto veniva costruito regolarmente): era il
  // contenitore a restare nascosto.
  // Qui conta lo SPAZIO disponibile, non come lo si tocca: un desktop
  // touch resta un desktop. Solo la larghezza, quindi.
  const isMobile = window.innerWidth <= 768;
  if (isMobile) {
    // WarEra+ (segnalato dall'utente): su mobile la legenda non si apre mai
    // da sola, in nessuna vista — si apre SOLO con la ℹ. Prima bastava
    // averla aperta una volta perché restasse aperta cambiando vista, e su
    // uno schermo stretto copriva la mappa. Cambiando vista quindi si
    // chiude: il contenuto è già aggiornato, basta toccare la ℹ per
    // rivederlo.
    const viewKeyMobile = `${state.coloringMode}|${!!state.battleHeatmapData}|${!!state.selectedCountryId}`;
    if (viewKeyMobile !== _lastLegendViewKey) {
      _lastLegendViewKey = viewKeyMobile;
      legendEl.classList.add('hidden');
    }
    return;
  }

  // BUG FIX (segnalato dall'utente: "non si apre la legenda in automatico in
  // diplomacy mode"): la vista diplomacy CON una nazione selezionata ha una
  // legenda vera (relazioni: NAP/alleato/nemico/...), non è "default" quanto
  // la vista senza selezione — va aperta anche lei. `viewKey` includeva solo
  // coloringMode+battleHeatmapData: passare da nessuna selezione a una
  // nazione selezionata (sempre in modalità 'diplomacy') non cambiava la
  // viewKey, quindi non ri-attivava mai il toggle automatico dopo la prima
  // apertura/chiusura manuale dell'utente.
  // WarEra+ (feedback utente, portatile): con una nazione selezionata si
  // apriva tutto insieme — pannello laterale, tooltip e questa legenda a
  // tre righe in cima alla mappa. Su uno schermo basso la legenda delle
  // relazioni resta chiusa e si apre con la ℹ; su un monitor alto (dove
  // l'apertura automatica era stata chiesta) resta com'era.
  const shortScreen = window.innerHeight <= 900;
  // WarEra+: in Alleanze e Sfere il pannello a fianco si apre con lo stesso
  // elenco e gli stessi colori: la legenda resta chiusa, a un tocco di ℹ,
  // invece di coprire l'America con un doppione. Con un'alleanza a fuoco
  // invece dice i colori delle relazioni, che nel pannello non ci sono.
  const listInPanel = state.coloringMode === 'sphereOfInfluence'
    || (state.coloringMode === 'blocs' && !state.selectedBlocId);
  const isDefaultView = listInPanel || (state.coloringMode === 'diplomacy'
    && (!state.selectedCountryId || shortScreen));
  const viewKey = `${state.coloringMode}|${!!state.battleHeatmapData}|${!!state.selectedCountryId}|${!!state.selectedBlocId}`;

  if (viewKey === _lastLegendViewKey) return; // stessa vista di prima, non toccare lo stato utente
  _lastLegendViewKey = viewKey;

  legendEl.classList.toggle('hidden', isDefaultView);
}

/** WarEra+: una voce d'elenco della legenda — tinta, nome, riga sotto
 *  (facoltativa) e numero a destra. `color` può essere un gradiente. */
function legendRow({ color, name, desc = '', count = null, cls = '', attrs = '', caret = false }) {
  return `
    <div class="legend-item${cls}"${attrs}>
      <div class="legend-bar" style="background:${color};"></div>
      <div class="legend-info">
        <div class="legend-name">${escapeHtml(name)}</div>
        ${desc ? `<div class="legend-desc">${escapeHtml(desc)}</div>` : ''}
      </div>
      ${count != null ? `<div class="legend-count">${escapeHtml(String(count))}</div>` : ''}
      ${caret ? '<div class="legend-caret">&#9662;</div>' : ''}
    </div>`;
}
const legendHead = (title, unit = '') => `<div class="lg-title">${escapeHtml(title)}</div>${unit ? `<div class="lg-unit">${escapeHtml(unit)}</div>` : ''}`;

export function updateDynamicLegend() {
  _autoToggleLegend();
  const box = document.getElementById('dynamic-legend');

  // WarEra+: tutte le viste tematiche (popolazione, danni, contese…) hanno
  // UNA legenda sola, in viewLegend.js. Da qui in giù gli elenchi.
  if (renderViewLegend(box)) return;

  if (state.coloringMode === 'sphereOfInfluence') {
    // WarEra+: la legenda descrive quello che la mappa sta davvero
    // disegnando, cioè i rilevamenti del radar sopra soglia (o tutti, col toggle).
    box.innerHTML = legendHead(lT('spheres'), lT('uSphere')) + `<div class="lg-list">${
      mergedSphereGroups({ forMap: true }).map(group => legendRow({
        color: state.nationBaseColorMap.get(group.primaryId) || COLORS.DEFAULT_LAND,
        name: group.primaryName, count: group.proxies.length,
      })).join('')}${legendRow({ color: COLORS.DEFAULT_LAND, name: lT('others') })}</div>`;
    return;
  }

  if (state.coloringMode === 'blocs') {
    // WarEra+: quando un blocco è in focus (selectedBlocId), la legenda
    // mostra la situazione diplomatica aggregata invece della lista piatta
    // di tutti i blocchi — coerente con quanto la mappa sta visualizzando.
    if (state.selectedBlocId) {
      const alliance = state.allianceMap.get(state.selectedBlocId);
      const memberCount = alliance ? alliance.memberCountries.length : 0;
      box.innerHTML = legendHead(alliance?.name || '', lT('nN', { n: memberCount })) + `<div class="lg-list">${[
        { color: COLORS.WAR_DIRECT, name: t('legend_war_direct'), desc: lT('fWar') },
        { color: COLORS.ALLY_DIRECT, name: t('legend_ally_direct'), desc: lT('fAlly') },
        { color: COLORS.DEFENSIVE_PACT, name: t('legend_defensive'), desc: lT('fDef') },
        { color: COLORS.DEFAULT_LAND, name: t('legend_neutral') },
      ].map(legendRow).join('')}</div>`;
      return;
    }
    // WarEra+: in anteprima Alliance Builder la legenda elenca i blocchi
    // COSTRUITI, coi loro membri. Le voci non sono cliccabili: il focus su
    // un blocco e' spento in anteprima (vedi map.js, _onRegionClick).
    if (state.builderPreview) {
      box.innerHTML = legendHead(t('vo_alliances_title')) + `<div class="lg-list">${
        state.builderPreview.blocs.map(b => legendRow({
          color: b.color, name: b.name, count: b.memberCount, desc: b.movedCount ? lT('moved', { n: b.movedCount }) : '',
        })).join('')}${legendRow({ color: COLORS.DEFAULT_LAND, name: lT('unaligned') })}</div>`;
      return;
    }
    let html = '';
    state.externalBlocsInfo.forEach(b => {
      // lookup per id invece di .find per nome dentro il forEach (O(n^2));
      // il match per nome falliva anche con due alleanze omonime.
      const alliance = state.allianceMap.get(b.id);
      const memberCount = alliance ? alliance.memberCountries.length : 0;
      html += legendRow({
        color: b.color, name: b.name, count: memberCount, cls: ' wp-legend-clickable',
        attrs: ` data-bloc-id="${b.id}" title="${escapeHtml(t('legend_click_hint'))}" role="button" tabindex="0"`,
      });
    });
    const multi = [...state.multiBlocMap.values()];
    if (multi.length) {
      html += legendRow({
        color: `linear-gradient(180deg,${multi[0].colors[0]} 50%,${multi[0].colors[1]} 50%)`, name: lT('multi'), count: multi.length,
      });
    }
    html += legendRow({ color: COLORS.DEFAULT_LAND, name: lT('unaligned') });
    box.innerHTML = legendHead(t('vo_alliances_title'), lT('uBloc')) + `<div class="lg-list">${html}</div>`;

    // WarEra+: click su una voce della legenda -> seleziona quel blocco
    // (stesso effetto di cliccare una sua nazione sulla mappa) + effetto
    // "blink" per confermare visivamente quale territorio corrisponde
    // al nome cliccato.
    box.querySelectorAll('.wp-legend-clickable').forEach(el => {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); el.click(); }
      });
      el.addEventListener('click', () => {
        const blocId = el.dataset.blocId;
        if (!blocId) return;
        const wasSelected = state.selectedBlocId === blocId;
        state.selectedBlocId = wasSelected ? null : blocId;
        import('./map.js').then(m => {
          m.renderMap();
          if (wasSelected) {
            m.clearBlocFlash(); // deselezione: nessun flash, e pulisce quello eventualmente in corso
          } else {
            m.flashBlocOnMap(blocId); // selezione: pulsazione di conferma
          }
        });
        import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(state.selectedBlocId));
        // Stesso evento di map.js (via:'map') ma via:'legend' — percorso
        // diverso per selezionare lo stesso blocco, senza questo il click
        // dalla legenda era invisibile e bloc-click sottostimava l'uso reale.
        if (!wasSelected) {
          const alliance = state.allianceMap.get(blocId);
          if (alliance) trackEvent('bloc-click', { bloc: alliance.name, via: 'legend' });
        }
      });
    });
    return;
  }

  // ==================== BATTLE HEATMAP ====================
// ui.js - sostituisci la sezione battleHeatmap nella funzione updateDynamicLegend

  // ==================== WarEra+ BONUS BATTAGLIA ====================
  // Vista Bonus battaglia (bonusView.js): prima della scelta una riga di
  // istruzioni, poi la scala blu (difendere) / rosso (attaccare) fino al
  // bonus massimo della battaglia, con lo stesso bottone d'uscita.
  if (state.coloringMode === 'battleBonus') {
    box.innerHTML = legendHead(lT('bbTitle')) + `<p class="lg-note">${escapeHtml(lT('bbHint'))}</p>`;
    return;
  }
  if (state.coloringMode === 'battleHeatmap' && state.battleHeatmapData && (state.battleBonusMap || state.bonusViewLoading)) {
    const bm = state.battleBonusMap;
    const max = bm ? Math.round(bm.max * 10) / 10 : null;
    const side = (name, from, to) => `
        <div class="lg-side"><span>${escapeHtml(name)}</span><i style="background:linear-gradient(to right, ${from}, ${to})"></i><b>${escapeHtml(lT('upTo', { n: max }))}</b></div>`;
    box.innerHTML = legendHead(lT('bbTitle'), state.battleHeatmapData.battleName) + (bm
      ? side(lT('defend'), 'rgb(150,190,255)', 'rgb(0,68,255)') + side(lT('attack'), 'rgb(255,150,150)', 'rgb(255,0,0)')
        + `<p class="lg-note">${escapeHtml(lT('bbNote'))}</p>`
      : `<p class="lg-note">${escapeHtml(lT('bbLoad'))}</p>`)
      + `<button type="button" id="exit-heatmap-btn" class="lg-exit">${escapeHtml(lT('bbExit'))}</button>`;
    setTimeout(() => {
      const exitBtn = document.getElementById('exit-heatmap-btn');
      if (exitBtn) exitBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        import('./battleMarkers.js').then(m => m.hideBattleTooltip());
      });
    }, 50);
    return;
  }

  // ==================== BATTLE HEATMAP ====================
  if (state.coloringMode === 'battleHeatmap' && state.battleHeatmapData) {
    const data = state.battleHeatmapData;
    
    // Calcola i totali per lato per la legenda
    const attackers = data.nations.filter(n => n.side === 'attacker');
    const defenders = data.nations.filter(n => n.side === 'defender');
    const totalAttackerDmg = attackers.reduce((sum, n) => sum + n.totalDamage, 0);
    const totalDefenderDmg = defenders.reduce((sum, n) => sum + n.totalDamage, 0);
    
    const side = (name, from, to, total) => `
      <div class="lg-side"><span>${escapeHtml(name)}</span><i style="background:linear-gradient(to right, ${from}, ${to})"></i><b>${fmtNumber(total)}</b></div>`;
    box.innerHTML = legendHead(lT('bhTitle'), data.battleName)
      + side(lT('attack'), sideTint('attacker', 0.25), sideColor('attacker'), totalAttackerDmg)
      + side(lT('defend'), sideTint('defender', 0.25), sideColor('defender'), totalDefenderDmg)
      + `<p class="lg-note">${escapeHtml(lT('bhNote'))}</p>
      <button type="button" id="exit-heatmap-btn" class="lg-exit">${escapeHtml(lT('bhExit'))}</button>`;
    
    // Gestione robusta del pulsante exit
    setTimeout(() => {
      const exitBtn = document.getElementById('exit-heatmap-btn');
      if (exitBtn) {
        const newExitBtn = exitBtn.cloneNode(true);
        exitBtn.parentNode.replaceChild(newExitBtn, exitBtn);
        newExitBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          import('./battleHeatmap.js').then(m => m.exitBattleHeatmap());
        });
      }
    }, 50);
    return;
  }

  // Diplomacy mode (con o senza selezione)
  if (!state.selectedCountryId) {
    box.innerHTML = legendHead(lT('dNone'), lT('dClick'))
      + `<div class="lg-list">${legendRow({ color: COLORS.NAP, name: t('legend_nap'), desc: t('legend_nap_desc') })}</div>`
      + (state.mapSource === 'original' ? `<p class="lg-note">${escapeHtml(lT('dOrig'))}</p>` : '');
    return;
  }

  // Con nazione selezionata
  const dualCnt = getDualAllyDefensiveIds(state.selectedCountryId).length;

  let html = '';
  // `rel` e' la stessa etichetta che getRelationKey (diplomacy.js) assegna
  // a ogni nazione. E' quello che rende la voce APRIBILE: senza, la
  // legenda non saprebbe quali nazioni elencare. 'selected' e 'neutral'
  // restano senza — la prima e' la nazione stessa, la seconda sarebbe
  // l'elenco di tutte le altre centosessanta.
  const items = [
    { color: COLORS.SELECTED, name: t('legend_selected'), desc: t('legend_selected_desc') },
    { color: COLORS.NAP, name: t('legend_nap'), desc: t('legend_nap_desc'), rel: 'nap' },
    { color: COLORS.DEFENSIVE_PACT, name: t('legend_defensive'), desc: t('legend_defensive_desc'), rel: 'defensive' },
    { color: COLORS.SWORN_ENEMY, name: t('legend_sworn'), desc: t('legend_sworn_desc'), rel: 'sworn' },
    { color: COLORS.WAR_DIRECT, name: t('legend_war_direct'), desc: t('legend_war_direct_desc'), rel: 'war' },
    { color: COLORS.WAR_INDIRECT, name: t('legend_war_indirect'), desc: t('legend_war_indirect_desc'), rel: 'warIndirect' },
    { color: COLORS.ALLY_DIRECT, name: t('legend_ally_direct'), desc: t('legend_ally_direct_desc'), rel: 'ally' },
    { color: COLORS.DEFAULT_LAND, name: t('legend_neutral'), desc: t('legend_neutral_desc') },
  ];

  // I conteggi non si contano piu' a mano voce per voce: escono dagli
  // stessi bucket che alimentano l'elenco, cosi' il numero sulla destra e
  // le righe che si aprono cliccandolo non possono dire cose diverse.
  const buckets = relationBuckets();

  items.forEach(item => {
    const cnt = item.rel ? (buckets[item.rel]?.length ?? 0) : undefined;
    const openable = (rel) => ({ cls: ' legend-openable', caret: true, attrs: ` data-rel="${rel}" role="button" tabindex="0" title="${escapeHtml(t('legend_list_hint'))}"` });
    html += legendRow({ ...item, count: cnt ?? null, ...(item.rel && cnt ? openable(item.rel) : {}) });

    if (item.color === COLORS.ALLY_DIRECT && dualCnt > 0) {
      html += legendRow({
        color: `linear-gradient(180deg,${COLORS.ALLY_DIRECT} 50%,${COLORS.DEFENSIVE_PACT} 50%)`,
        name: lT('dDual'), desc: lT('dDual2'), count: dualCnt, ...openable('dual'),
      });
    }
  });

  if (state.mapSource === 'original') {
    html += `<p class="lg-note">${escapeHtml(lT('dOrig'))}</p>`;
  }
  box.innerHTML = `<div class="lg-list">${html}</div>`;
  wireLegendRelations(box, buckets);
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — Legenda cliccabile (segnalato dall'utente)
   ------------------------------------------------------------------
   «queste label sono evidenziate se ci passo sopra col mouse, quindi mi
   aspetto che siano cliccabili»: era vero, .legend-item aveva sempre
   avuto un :hover e nessun click. E la domanda che viene guardando
   "ALLEATO DIRETTO · 7" e' esattamente quale sia quel sette.

   Ogni voce ora apre l'elenco delle nazioni di QUEL colore, e ogni riga
   dell'elenco apre il pannello di quella nazione. Zero fetch: le nazioni
   stanno in state.nationMap e la classificazione e' la stessa funzione
   che dipinge la mappa (getRelationKey), quindi l'elenco non puo'
   contraddire il territorio colorato che gli sta sotto.
   ══════════════════════════════════════════════════════════════ */

/** Tutte le nazioni divise per relazione con quella selezionata, con la
 *  scala di priorita' della mappa. `dual` e' l'unico bucket fuori scala:
 *  e' un sottoinsieme di `ally` (quelle che hanno anche il patto
 *  difensivo), esattamente come lo e' gia' la sua riga di legenda. */
function relationBuckets() {
  const out = { nap: [], defensive: [], sworn: [], war: [], warIndirect: [], ally: [], dual: [] };
  const sel = state.selectedCountryId;
  if (!sel || !state.nationMap) return out;

  const target = state.nationMap.get(sel);
  if (!target) return out;
  const dipl = state.diplomacyData.get(sel);
  let directWars = [...(target.warsWith || [])];
  if (dipl?.swornEnemy) directWars.push(dipl.swornEnemy);
  directWars = [...new Set(directWars)];
  const directAllies = getAllianceAllies(sel);
  const enemyAllies = getEnemyAllies(sel);

  state.nationMap.forEach((nation, id) => {
    const key = getRelationKey(id, directWars, directAllies, enemyAllies);
    if (out[key]) out[key].push(id);
  });
  out.dual = getDualAllyDefensiveIds(sel);

  const name = id => state.nationMap.get(id)?.name || '';
  Object.values(out).forEach(list => list.sort((a, b) => name(a).localeCompare(name(b))));
  return out;
}

function legendRowsHtml(ids) {
  return ids.map(id => {
    const n = state.nationMap.get(id);
    if (!n) return '';
    // Stessa bandiera del pannello e del riepilogo viste: flagImgHtml sa
    // gia' che in vista "Originale" il codice giusto e' un altro.
    const flag = flagImgHtml(id, n, 'legend-pop-flag') || '<span class="legend-pop-flag"></span>';
    return `<button type="button" class="legend-pop-row" data-country="${id}">${flag}<span>${escapeHtml(n.name)}</span></button>`;
  }).join('');
}

let _legendPop = null;
function closeLegendPop() {
  _legendPop?.remove();
  _legendPop = null;
  document.querySelectorAll('.legend-item.legend-pop-open').forEach(el => el.classList.remove('legend-pop-open'));
}

function wireLegendRelations(box, buckets) {
  closeLegendPop();
  // La legenda si ridisegna spesso (updateDynamicLegend gira a ogni
  // refresh): l'elenco e' figlio del riquadro, quindi sparisce insieme
  // alle voci invece di restare appeso a una voce che non c'e' piu'.
  box.style.position = 'relative';

  const openFor = (item) => {
    const rel = item.dataset.rel;
    const ids = buckets[rel] || [];
    const wasOpen = item.classList.contains('legend-pop-open');
    closeLegendPop();
    if (wasOpen || !ids.length) return;

    item.classList.add('legend-pop-open');
    const pop = document.createElement('div');
    pop.className = 'legend-pop';
    pop.innerHTML = `<div class="legend-pop-head">${escapeHtml(item.querySelector('.legend-name')?.textContent || '')}
        <span class="legend-pop-n">${ids.length}</span></div>
      <div class="legend-pop-list">${legendRowsHtml(ids)}</div>`;
    box.appendChild(pop);
    // WarEra+: la legenda sta in basso a sinistra, quindi l'elenco si apre
    // di fianco, allineato alla sua voce e mai oltre i bordi della finestra.
    // Su telefono di fianco non c'è posto: sotto la voce, sopra le altre.
    if (window.innerWidth <= 768) {
      pop.style.top = `${item.offsetTop + item.offsetHeight + 4}px`;
      pop.style.left = '12px';
    } else {
      pop.style.left = `${box.clientWidth + 8}px`;
      const r = box.getBoundingClientRect(), h = pop.offsetHeight;
      const want = item.getBoundingClientRect().top;
      pop.style.top = `${Math.max(70, Math.min(want, window.innerHeight - h - 16)) - r.top}px`;
    }
    _legendPop = pop;
    trackEvent('legend-relation-open', { rel, n: ids.length });

    pop.querySelectorAll('.legend-pop-row').forEach(row => {
      row.addEventListener('click', (e) => {
        e.stopPropagation();
        const id = row.dataset.country;
        closeLegendPop();
        const label = state.labelsData?.find(l => l.properties?.countryId === id);
        if (label && state.map) state.map.flyTo({ center: label.coordinates, zoom: Math.max(state.map.getZoom(), 3) });
        import('../panel/countryPanel.js').then(m => m.selectNationInPanel(id)).catch(() => {});
      });
    });
  };

  box.querySelectorAll('.legend-item.legend-openable').forEach(item => {
    item.addEventListener('click', (e) => { e.stopPropagation(); openFor(item); });
    item.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openFor(item); }
    });
  });

  // Un solo listener per sessione, non uno per ridisegno della legenda.
  if (!wireLegendRelations._outside) {
    wireLegendRelations._outside = true;
    document.addEventListener('click', (e) => {
      if (_legendPop && !_legendPop.contains(e.target)) closeLegendPop();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeLegendPop(); });
  }
}

function _countExternalNaps() {
  if (!state.selectedCountryId) return 0;
  let cnt = 0;
  state.externalNapsList.forEach(n => {
    if (n.fromId === state.selectedCountryId || n.toId === state.selectedCountryId) cnt++;
  });
  return cnt;
}

export function updateStats() {
  const allies = state.selectedCountryId ? getAllianceAllies(state.selectedCountryId).length : 0;
  const wars   = state.selectedCountryId ? (state.nationMap.get(state.selectedCountryId)?.warsWith?.length ?? 0) : 0;
  const naps   = state.customNaps.length;

  const setSafe = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  };
  setSafe('stats-allies', allies);
  setSafe('stats-wars',   wars);
  setSafe('stats-naps',   naps);
  setSafe('chip-allies',  allies);
  setSafe('chip-wars',    wars);
  setSafe('chip-naps',    naps);
}

export function updateSelectedDisplay() {
  const display = document.getElementById('selected-display');
  if (!state.selectedCountryId) { display.style.display = 'none'; return; }

  const nation = state.nationMap.get(state.selectedCountryId);
  if (!nation) { display.style.display = 'none'; return; }

  let code = '';
  if (state.mapSource === 'original') {
    code = state.originalLabelsData.find(l => l.properties.countryId === state.selectedCountryId)?.properties?.countryCode || nation.code?.toLowerCase() || '';
  } else {
    code = state.labelsData.find(l => l.properties?.countryId === state.selectedCountryId)?.properties?.countryCode?.toLowerCase() || nation.code?.toLowerCase() || '';
  }

  const allies = getAllianceAllies(state.selectedCountryId).length;
  const wars = nation.warsWith?.length ?? 0;
  const naps = state.customNaps.length + _countExternalNaps();

  const flagHtml = code
    ? `<img src="https://media.warera.io/images/flags/${code}.svg?v=16" alt="${escapeHtml(nation.name)}" onerror="this.style.display='none'" />`
    : `<span class="selected-flag-fallback">🌍</span>`;

  display.innerHTML = `
    <div class="selected-flag-wrap">${flagHtml}</div>
    <div class="selected-info-col">
      <div class="selected-nation-name">${escapeHtml(nation.name)}</div>
      <div class="selected-nation-meta">${allies} allies · ${wars} wars · ${naps} NAPs</div>
    </div>
    <button id="deselect-btn" title="Deselect">✕</button>
  `;
  display.style.display = 'flex';

  document.getElementById('deselect-btn')?.addEventListener('click', () => {
    state.selectedCountryId = null;
    import('./map.js').then(m => m.renderMap());
    trackEvent('nation-deselect');
  });
}

export function updateNapBadge(count) {
  document.getElementById('nap-count').textContent = count;
}

export function updateNapListUI() {
  const container = document.getElementById('napList');
  updateNapBadge(state.customNaps.length);
  if (!state.customNaps.length) {
    container.innerHTML = '<div class="empty-state">No manual NAPs set</div>';
    return;
  }
  container.innerHTML = state.customNaps.map(id => {
    const n = state.nationMap.get(id);
    if (!n) return '';
    const code = (n.code || '').toLowerCase();
    const flagHtml = code
      ? `<img class="nap-flag-thumb" src="https://media.warera.io/images/flags/${code}.svg?v=16" alt="${escapeHtml(n.name)}" onerror="this.style.display='none'">`
      : `<div class="nap-flag-placeholder">?</div>`;
    return `
      <div class="nap-item">
        ${flagHtml}
        <span class="nap-name">${escapeHtml(n.name)}</span>
        <span class="remove-nap" data-id="${id}" title="Remove">✕</span>
      </div>`;
  }).join('');

  container.querySelectorAll('.remove-nap').forEach(btn => {
    btn.addEventListener('click', () => {
      import('./naps.js').then(({ rimuoviNap }) => rimuoviNap(btn.dataset.id));
    });
  });
}

export function updateExternalNapsUI() {
  const container = document.getElementById('externalNapList');
  if (!state.externalNapsList.length) {
    container.innerHTML = `<div class="empty-state">${t('no_external_naps')}</div>`;
    return;
  }
  const grouped = new Map();
  state.externalNapsList.forEach(nap => {
    if (!grouped.has(nap.fromId)) grouped.set(nap.fromId, []);
    grouped.get(nap.fromId).push(nap.toName);
  });

  let html = '';
  for (const [fromId, toNames] of grouped) {
    const from = state.nationMap.get(fromId);
    if (!from) continue;
    const code = (from.code || '').toLowerCase();
    const flagHtml = code
      ? `<img class="nap-flag-thumb" src="https://media.warera.io/images/flags/${code}.svg?v=16" alt="${escapeHtml(from.name)}" onerror="this.style.display='none'">`
      : `<div class="nap-flag-placeholder">?</div>`;
    html += `
      <div class="nap-item external">
        ${flagHtml}
        <span class="nap-name">${escapeHtml(from.name)}</span>
        <span class="nap-to" title="${escapeHtml(toNames.join(', '))}">→ ${escapeHtml(toNames.length > 2 ? toNames.slice(0, 2).join(', ') + ` +${toNames.length - 2}` : toNames.join(', '))}</span>
      </div>`;
  }
  container.innerHTML = html;
}

export function toggleNapSection(sectionId) {
  const body = document.getElementById(sectionId);
  const iconId = sectionId === 'manual-nap-section' ? 'manual-nap-icon' : 'external-nap-icon';
  const icon = document.getElementById(iconId);
  if (!body || !icon) return;
  const isOpen = body.classList.contains('open');
  body.classList.toggle('open', !isOpen);
  icon.classList.toggle('open', !isOpen);
  icon.textContent = isOpen ? '▶' : '▶';
}

export function syncUIToState() {
  const isOriginal = state.mapSource === 'original';
  document.getElementById('toggle-borders').checked = isOriginal;
  const lA = document.getElementById('label-actual');
  const lO = document.getElementById('label-original');
  if (lA && lO) {
    lA.classList.toggle('active', !isOriginal);
    lO.classList.toggle('active', isOriginal);
  }
  document.getElementById('mode-population')?.classList.toggle('active', state.coloringMode === 'population');
  document.getElementById('mode-diplomacy').classList.toggle('active', state.coloringMode === 'diplomacy');
  document.getElementById('mode-blocs').classList.toggle('active', state.coloringMode === 'blocs');
  document.getElementById('mode-weeklyDamage')?.classList.toggle('active', state.coloringMode === 'weeklyDamage');
  document.getElementById('mode-sphereOfInfluence')?.classList.toggle('active', state.coloringMode === 'sphereOfInfluence');
  document.getElementById('mode-contested')?.classList.toggle('active', state.coloringMode === 'contested');
  document.getElementById('mode-warIntensity')?.classList.toggle('active', state.coloringMode === 'warIntensity');
  document.getElementById('mode-playstyle')?.classList.toggle('active', state.coloringMode === 'playstyle');
  document.getElementById('mode-production')?.classList.toggle('active', state.coloringMode === 'production');
  document.getElementById('mode-politics')?.classList.toggle('active', state.coloringMode === 'politics');
}