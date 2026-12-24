/* ══════════════════════════════════════════════════════════════
   WarEra+ — Riepilogo della vista nel pannello laterale
   ------------------------------------------------------------------
   Perché esiste: entrando in vista "Sfera d'influenza" il pannello si
   apre da solo sul riepilogo di tutte le sfere (countryPanel.js:
   renderSphereOverviewPanel) — la domanda iniziale non è "com'è fatta
   questa", ma "cosa sto guardando". Le altre viste della mappa non
   avevano niente del genere: alleanze, popolazione, danni settimanali,
   regioni contese, storico bellico e guerra vs eco aprivano una mappa
   colorata e basta, con la sola barra del gradiente in legenda. Si
   capiva la scala, non il contenuto: nessun nome, nessuna classifica,
   e per tre di loro nemmeno cosa venisse misurato.

   Qui si costruisce quel riepilogo, uno per vista: una classifica
   leggibile in dieci secondi, e — per le viste non ovvie (contese,
   storico bellico, guerra vs eco) — due righe che dicono cosa sta
   effettivamente contando il colore.

   Divisione dei compiti: questo file produce SOLO markup e dati.
   L'apertura/chiusura, la linguetta mobile e i click stanno in
   countryPanel.js, che possiede il pannello (renderViewOverviewPanel).

   Zero fetch: tutto arriva da `state`, già popolato dalla vista
   (nationMap, allianceMap, contestedCounts, warIntensityData,
   nationPlaystyle, regionData). Se il dato della vista sta ancora
   arrivando, buildViewOverviewHtml ritorna lo stato "in caricamento" e
   countryPanel.js ridisegna quando la fetch atterra
   (refreshViewOverviewPanel, chiamata da diplomacy/main.js).

   I colori delle barrette non sono inventati per il pannello: vengono
   dalle stesse funzioni che tingono la mappa (population.js,
   weeklyDamage.js, contestedHeatmap.js, warIntensityHeatmap.js,
   playstyleHeatmap.js), così una riga dell'elenco ha esattamente la
   tinta del territorio a cui si riferisce.
   ══════════════════════════════════════════════════════════════ */

import { noteOf } from '../mu/playstyle.js';
import { lT } from '../diplomacy/legendI18n.js';
import { getMeMeta } from '../shared/me.js';
import { state } from '../diplomacy/state.js';
import { escapeHtml, fmtNumber } from '../diplomacy/utils.js';
import { t } from '../shared/i18n.js';
import { flagImgHtml } from './nationFlag.js';
import { populationScale } from '../diplomacy/population.js';
import { weeklyDamageScale } from '../diplomacy/weeklyDamage.js';
import { contestedRankedList, getContestedStats } from '../diplomacy/contestedHeatmap.js';
import { warIntensityRankedList, getWarIntensityStats } from '../diplomacy/warIntensityHeatmap.js';
import { buildPlaystyleScale, getBalanceColor, getPlaystyleStats } from '../diplomacy/playstyleHeatmap.js';
import { getTrendColor, getTrendStats } from '../diplomacy/playstyleTrendHeatmap.js';
import { activeDeposits, depositsByCountry, getProductionStats, isRevenueEra, productionRankedList, productionScale, RESOURCE_TYPES, topRevenueRegions } from '../diplomacy/productionHeatmap.js';
import { openElectionRows, getPoliticsStats, POLITICS_COLORS, turnoutColor } from '../diplomacy/politicsHeatmap.js';
import { recentResults } from '../diplomacy/electionsLive.js';
import { mig, migrationRanking, getMigrationStats, focusFlows, migrationValue, migrationScale, migrationCanHover, migrationDays,
  MIGRATION_DAYS, MIN_RATE_CITIZENS, OUT_COLOR, IN_COLOR } from '../diplomacy/migrationFlows.js';
import { mT } from '../diplomacy/migrationI18n.js';
import { fund, fundingAgg, fundingWindowShort, getFundingStats, fundingRanking, fundingFocus, fundingScale, fundingCanHover,
  FUNDING_DAYS, IN_COLOR as FUND_IN, OUT_COLOR as FUND_OUT } from '../diplomacy/fundingFlows.js';
import { fT } from '../diplomacy/fundingI18n.js';
import { bonusState, bonusRanking, bvT, partsText, nationParts } from '../diplomacy/bonusView.js';
import { bonusColor } from '../diplomacy/battleHeatmap.js';
import { myPlayerId } from '../shared/battleBonus.js';

/** Le viste che hanno un riepilogo. Chi chiama usa questo elenco per
 *  decidere se aprire il pannello: tenerlo qui evita che countryPanel.js
 *  e map.js abbiano due liste da tenere allineate a mano. */
export const OVERVIEW_MODES = ['blocs', 'population', 'weeklyDamage', 'production', 'contested', 'warIntensity', 'playstyle', 'politics', 'migration', 'funding', 'battleBonus'];

export function hasViewOverview(mode) {
  return OVERVIEW_MODES.includes(mode);
}

/** Quante righe per classifica. Il pannello scorre, ma un elenco infinito
 *  smette di essere un riepilogo: per l'elenco completo ci sono
 *  Statistiche nazioni e Statistiche alleanze. */
const TOP_NATIONS = 20;
const TOP_REGIONS = 20;
const TOP_PLAYSTYLE = 10;
const TOP_DEPOSITS = 12;

function fmt(n) {
  if (n == null || isNaN(n)) return '—';
  return fmtNumber(n);
}

// ══════════════════ PEZZI DI MARKUP COMUNI ══════════════════

/* ── LA FORMA DEL PANNELLO (2026-12-24, richiesta dell'utente) ──────────
   Prima un terzo del pannello era premessa: un numero in pastiglia che non
   diceva di cosa, un riquadro di spiegazione, quattro schede di numeri (due
   ripetevano la prima riga dell'elenco). Le righe erano scatole da 58 px con
   scritte da 10, e «+161 altre nazioni» non si poteva aprire. Ora: titolo,
   una riga di tre numeri, e l'elenco. La spiegazione sta sotto «Come si
   legge». Ogni riga ha a sinistra il colore che la nazione ha sulla mappa e
   dietro, come riempimento, quanto pesa; passandoci sopra la nazione si
   accende sulla mappa (countryPanel.js). Stile in viewPanel.css, tutto sotto
   `.wp-vo`: il pannello della singola nazione non cambia. */
function headerHtml(title, badge) {
  // Un numero nudo accanto al titolo non dice di cosa: resta solo il testo
  // (il periodo, la battaglia scelta).
  const text = typeof badge === 'string' ? badge : '';
  return `<div class="wp-panel-header wp-vo-head"><div class="wp-panel-name">${escapeHtml(title)}</div>${text ? `<span>${escapeHtml(text)}</span>` : ''}</div>`;
}

/** Cosa dice la colonna dei valori, scritto una volta sola in cima. */
const listHead = (text) => `<div class="wp-vo-listhead">${escapeHtml(text)}</div>`;

/** Quota: una cifra decimale, e mai uno «0,0%» per chi qualcosa ha fatto. */
const sharePct = (v, tot) => { const p = v / (tot || 1) * 100; return v > 0 && p < 0.1 ? '<0.1%' : `${p.toFixed(1)}%`; };
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const meCountry = () => getMeMeta()?.countryId || null;

/** Una classifica intera: le prime `top` righe, la TUA nazione se è più giù,
 *  e il resto dietro un bottone (countryPanel.js: [data-vo-all]).
 *  `row(e, i, extraClass)` disegna la riga, `idOf` dice di chi è. */
function rankedHtml(list, top, row, idOf = (e) => e.id) {
  const me = meCountry(), mine = me ? list.findIndex(e => idOf(e) === me) : -1;
  const cls = (i) => (i === mine ? 'is-me' : '');
  const rest = list.slice(top);
  return list.slice(0, top).map((e, i) => row(e, i, cls(i))).join('')
    + (mine >= top ? `<div class="wp-vo-mine">${row(list[mine], mine, 'is-me')}</div>` : '')
    + (rest.length ? `<button type="button" class="wp-vo-all" data-vo-all>${escapeHtml(t('vo_more', { n: rest.length }))}</button>
      <div class="wp-vo-rest">${rest.map((e, i) => row(e, top + i, cls(top + i))).join('')}</div>` : '');
}

/** Riga di spiegazione delle viste non ovvie. Classe diversa da
 *  .wp-panel-hint (che è un suggerimento d'uso di una riga): questa è il
 *  "cosa stai guardando", e deve reggere due o tre righe di testo. */
function aboutHtml(text) {
  return `<details class="wp-vo-about"><summary>${escapeHtml(lT('how'))}</summary><p>${escapeHtml(text)}</p></details>`;
}

function statsHtml(cells) {
  return `<dl class="wp-vo-figs" style="--n:${cells.length}">${cells.map(c => `
      <div><dd>${escapeHtml(String(c.value))}</dd><dt>${escapeHtml(c.label)}</dt></div>`).join('')}</dl>`;
}

/**
 * Riga di classifica: a sinistra il colore che ha sulla mappa, dietro il
 * riempimento proporzionale (dice in un colpo d'occhio se il primo stacca
 * tutti), poi posizione, bandiera, nome e valore. `sub` è la seconda riga,
 * `note` il dettaglio accanto al valore, `parts` = [[quanto, colore, nome]]
 * una barretta divisa per dire di cosa è fatto il valore.
 */
function rowHtml({ rank, icon, name, sub, value, note, share, color, parts, dataset = '', cls = '' }) {
  // <button> e non <div> quando la riga apre qualcosa: deve rispondere anche
  // alla tastiera e al tocco.
  const tot = parts ? parts.reduce((s, p) => s + Math.max(0, p[0]), 0) || 1 : 0;
  const tag = dataset ? 'button' : 'div';
  const attrs = dataset ? ` type="button"${dataset}` : '';
  return `
    <${tag} class="wp-vo-row${cls ? ` ${cls}` : ''}"${attrs} style="--c:${color};--w:${parts ? 0 : Math.round(Math.max(0, Math.min(1, share || 0)) * 100)}%">
      <span class="wp-vo-rank">${rank}</span>
      ${icon || '<span></span>'}
      <span class="wp-vo-name">${escapeHtml(name)}</span>
      <span class="wp-vo-value">${escapeHtml(String(value))}${note ? `<small>${escapeHtml(note)}</small>` : ''}</span>
      ${sub ? `<span class="wp-vo-sub">${escapeHtml(sub)}</span>` : ''}
      ${parts ? `<span class="wp-vo-parts" style="width:${Math.max(4, Math.round((share || 0) * 100))}%" title="${escapeHtml(parts.filter(p => p[0] > 0).map(p => `${p[2]}: ${p[3] ?? fmt(p[0])}`).join(', '))}">${parts.filter(p => p[0] > 0).map(p => `<i style="width:${(p[0] / tot) * 100}%;background:${p[1]}"></i>`).join('')}</span>` : ''}
    </${tag}>`;
}

function emptyHtml(text) {
  return `<div class="wp-panel-empty">${escapeHtml(text)}</div>`;
}

/** Nome leggibile di una regione + chi la possiede oggi. */
function regionLabel(regionId) {
  const region = state.regionData?.[regionId];
  const name = region?.name || region?.mainCity || state.regionCache?.get(regionId)?.name || '';
  const owner = region?.country ? state.nationMap.get(region.country) : null;
  return { name: name || regionId, owner };
}

// ══════════════════ ALLEANZE ══════════════════

function alliancesHtml() {
  // WarEra+: con l'anteprima di Alliance Builder attiva (builderPreview.js)
  // il riepilogo deve elencare i blocchi COSTRUITI — quello che la mappa
  // sta dipingendo — non le alleanze di gioco. I numeri sono gia' calcolati
  // dal builder, quindi qui non si somma nulla di nuovo; le righe non
  // aprono il dettaglio blocco perche' in anteprima il focus e' spento.
  if (state.builderPreview) return builderPreviewAlliancesHtml();
  const rows = state.externalBlocsInfo.map(b => {
    const alliance = state.allianceMap.get(b.id);
    const members = alliance?.memberCountries || [];
    let pop = 0, dmg = 0;
    for (const m of members) {
      const nation = state.nationMap.get(m.country);
      if (!nation) continue;
      pop += nation?.rankings?.countryActivePopulation?.value || 0;
      dmg += nation?.rankings?.weeklyCountryDamages?.value || 0;
    }
    return { id: b.id, name: b.name, avatar: alliance?.avatarUrl, color: b.color, members: members.length, pop, dmg };
  }).filter(r => r.members > 0);

  if (!rows.length) return headerHtml(t('vo_alliances_title')) + emptyHtml(t('vo_no_data'));

  // Ordinate per danno settimanale, come il riepilogo delle sfere: è il
  // criterio che mette in cima chi conta davvero nella guerra in corso —
  // un blocco numeroso ma inattivo non è il primo titolo della vista.
  rows.sort((a, b) => b.dmg - a.dmg || b.members - a.members);
  const maxDmg = Math.max(...rows.map(r => r.dmg), 1);
  const totalMembers = rows.reduce((s, r) => s + r.members, 0);
  const totalDmg = rows.reduce((s, r) => s + r.dmg, 0);
  const totalPop = rows.reduce((s, r) => s + r.pop, 0);

  const mine = state.nationAlliancesMap.get(meCountry());
  return headerHtml(t('vo_alliances_title'))
    + statsHtml([
      { label: t('vo_stat_alliances'), value: rows.length },
      { label: t('vo_stat_nations_in_alliances'), value: fmt(totalMembers) },
      { label: t('vo_stat_active'), value: fmt(totalPop) },
    ])
    + listHead(t('vo_stat_week_damage'))
    + rows.map((r, i) => rowHtml({
      rank: i + 1,
      icon: r.avatar ? `<img class="wp-vo-logo" src="${escapeHtml(r.avatar)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">` : '',
      name: r.name,
      cls: mine?.has(r.id) ? 'is-me' : '',
      value: fmt(r.dmg),
      note: sharePct(r.dmg, totalDmg),
      sub: `${r.members} ${t('vo_nations')}, ${fmt(r.pop)} ${lowerFirst(t('vo_stat_active'))}`,
      share: r.dmg / maxDmg,
      color: r.color,
      dataset: ` data-bloc-id="${r.id}"`,
    })).join('');
}

/* Le stesse righe del riepilogo alleanze, ma dai blocchi del builder. */
function builderPreviewAlliancesHtml() {
  const rows = state.builderPreview.blocs.slice().sort((a, b) => b.dmg - a.dmg || b.memberCount - a.memberCount);
  if (!rows.length) return headerHtml(t('vo_alliances_title')) + emptyHtml(t('vo_no_data'));
  const maxDmg = Math.max(...rows.map(r => r.dmg), 1);
  const totalMembers = rows.reduce((s, r) => s + r.memberCount, 0);
  const totalDmg = rows.reduce((s, r) => s + r.dmg, 0);
  const totalPop = rows.reduce((s, r) => s + r.pop, 0);
  return headerHtml(t('vo_alliances_title'))
    + '<div class="wp-panel-hint">Alliance Builder preview — these blocs do not exist in game.</div>'
    + statsHtml([
      { label: t('vo_stat_nations_in_alliances'), value: fmt(totalMembers) },
      { label: t('vo_stat_active'), value: fmt(totalPop) },
      { label: t('vo_stat_alliances'), value: rows.length },
    ])
    + listHead(t('vo_stat_week_damage'))
    + rows.map((r, i) => rowHtml({
      rank: i + 1,
      name: r.name,
      value: fmt(r.dmg),
      note: sharePct(r.dmg, totalDmg),
      sub: `${r.memberCount} ${t('vo_nations')}, ${fmt(r.pop)} ${lowerFirst(t('vo_stat_active'))}`,
      share: r.dmg / maxDmg,
      color: r.color,
    })).join('');
}

// ══════════════════ CLASSIFICHE PER NAZIONE ══════════════════

/** Popolazione attiva e danno settimanale hanno la stessa forma: un numero
 *  per nazione, già in memoria. Cambia il campo, il colore e le etichette. */
function nationRankingHtml({ title, field, colorFn, statLabel, headLabel }) {
  const entries = [];
  let min = Infinity, max = -Infinity;
  for (const [id, nation] of state.nationMap) {
    const v = nation?.rankings?.[field]?.value;
    if (typeof v === 'number' && v > 0) {
      entries.push({ id, nation, v });
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  if (!entries.length) return headerHtml(title) + emptyHtml(t('vo_no_data'));

  entries.sort((a, b) => b.v - a.v);
  const total = entries.reduce((s, e) => s + e.v, 0);

  return headerHtml(title)
    + statsHtml([
      { label: statLabel, value: fmt(total) },
      { label: t('vo_stat_nations_ranked'), value: entries.length },
    ])
    + listHead(headLabel)
    + rankedHtml(entries, TOP_NATIONS, (e, i, cls) => rowHtml({
      rank: i + 1, cls,
      icon: flagImgHtml(e.id, e.nation, 'wp-vo-flag'),
      name: e.nation.name || '—',
      value: fmt(e.v),
      note: sharePct(e.v, total),
      share: e.v / entries[0].v,
      color: colorFn(e.v),
      dataset: ` data-nation-id="${e.id}"`,
    }));
}

// ══════════════════ CLASSIFICHE PER REGIONE ══════════════════

function regionRankingHtml({ title, about, ranked, stats, valueLabel, unavailable }) {
  if (unavailable) return headerHtml(title) + aboutHtml(about) + emptyHtml(unavailable);
  if (!ranked.length) return headerHtml(title) + aboutHtml(about) + emptyHtml(t('vo_loading'));

  const top = ranked[0].value || 1;
  return headerHtml(title)
    + statsHtml(stats.cells)
    + aboutHtml(about)
    + listHead(valueLabel)
    + ranked.map((r, i) => {
      const { name, owner } = regionLabel(r.regionId);
      return rowHtml({
        rank: i + 1,
        icon: owner ? flagImgHtml(owner._id, owner, 'wp-vo-flag') : '<span class="wp-vo-dot" style="background:#30363d"></span>',
        name,
        value: fmt(r.value),
        sub: owner?.name || '',
        share: r.value / top,
        color: r.color,
        dataset: owner ? ` data-nation-id="${owner._id}" data-region-id="${escapeHtml(r.regionId)}"` : '',
      });
    }).join('');
}

// ══════════════════ GUERRA vs ECO ══════════════════

/** Qui la classifica ha due estremi, non uno: la vista è bipolare (rosso
 *  guerra ↔ verde economia) e mostrare solo la coda guerrafondaia
 *  racconterebbe metà storia. Da qui i due elenchi affiancati. */
function playstyleHtml() {
  const title = t('vo_playstyle_title');
  const about = `${t('vo_playstyle_about')} ${noteOf(Object.values(state.nationPlaystyle || {})[0])}`;
  const trendOn = !!state.playstyleTrendMode;
  const head = headerHtml(title) + playstyleToggleHtml(trendOn);

  // Seconda lettura della stessa vista: la variazione a 7 giorni. Il toggle
  // resta in cima, così si torna indietro da dove si è partiti.
  if (trendOn) return head + playstyleTrendBodyHtml();

  const byCountry = state.nationPlaystyle;
  if (!byCountry) return head + emptyHtml(t('vo_loading'));

  // Stessa scala della mappa (shrinkage + distanza dalla media mondiale,
  // vedi playstyleHeatmap.js): l'elenco deve ordinare e colorare come il
  // territorio, non con la percentuale grezza che la mappa non usa più.
  const scale = buildPlaystyleScale(byCountry);
  const rows = [];
  for (const r of scale.all) {
    const nation = state.nationMap.get(r.countryId);
    if (!nation) continue;
    const entry = byCountry[r.countryId];
    rows.push({ countryId: r.countryId, nation, balance: r.z, entry, known: r.known });
  }
  if (!rows.length) return head + emptyHtml(t('vo_no_data'));

  rows.sort((a, b) => b.balance - a.balance);
  const stats = getPlaystyleStats(byCountry);

  const row = (side) => (r, i) => {
    const warPct = Math.round(((r.entry.war || 0) / r.known) * 100);
    const ecoPct = Math.round(((r.entry.eco || 0) / r.known) * 100);
    return rowHtml({
      rank: i + 1,
      icon: flagImgHtml(r.countryId, r.nation, 'wp-vo-flag'),
      name: r.nation.name || '—',
      value: `${side === 'war' ? warPct : ecoPct}%`,
      note: t('vo_sampled', { n: r.known }),
      // Tutta la barra è la nazione: guerra, ibridi, economia.
      share: 1,
      parts: [[r.entry.war || 0, 'var(--vo-war)', t('ps_war')], [r.entry.mixed || 0, 'var(--vo-mixed)', t('ps_mixed')], [r.entry.eco || 0, 'var(--vo-eco)', t('ps_eco')]],
      color: getBalanceColor(r.balance),
      dataset: ` data-nation-id="${r.countryId}"`,
    });
  };

  const war = rows.slice(0, TOP_PLAYSTYLE);
  const eco = rows.slice().reverse().slice(0, TOP_PLAYSTYLE).filter(r => !war.includes(r));

  return head
    + statsHtml([
      { label: t('vo_stat_war_leaning'), value: stats.warLeaning },
      { label: t('vo_stat_balanced'), value: stats.balanced },
      { label: t('vo_stat_eco_leaning'), value: stats.ecoLeaning },
    ])
    + aboutHtml(about)
    + `<div class="wp-panel-section-title">${escapeHtml(t('vo_most_war'))}</div>`
    + listHead(t('ps_war')) + war.map(row('war')).join('')
    + (eco.length ? `<div class="wp-panel-section-title">${escapeHtml(t('vo_most_eco'))}</div>` + listHead(t('ps_eco')) + eco.map(row('eco')).join('') : '');
}

/* ── Variazione 7 giorni ──
   Non è una vista a parte: è la seconda lettura della STESSA vista Guerra
   vs Eco, scambiata dal toggle qui sotto. La mappa cambia insieme al
   riepilogo (state.playstyleTrendMode, letto da map.js e dalla legenda).

   Solo in questa lettura compare la spiegazione del conto: com'è fatta la
   heatmap non è ovvio (percentile, campione, attenuazione), mentre "sette
   giorni fa contro oggi" si capisce da sé. */
function playstyleToggleHtml(trendOn) {
  const btn = (mode, label, on) =>
    `<button type="button" class="wp-vo-toggle-btn${on ? ' on' : ''}" data-vo-playstyle-mode="${mode}">${escapeHtml(label)}</button>`;
  return `<div class="wp-vo-toggle">`
    + btn('now', t('vo_trend_toggle_now'), !trendOn)
    + btn('trend', t('vo_trend_toggle_shift'), trendOn)
    + `</div>`;
}

function howHtml(lines) {
  return `<details class="wp-vo-about"><summary>${escapeHtml(lT('how'))}</summary><ol class="wp-vo-how">`
    + lines.map(l => `<li>${escapeHtml(l)}</li>`).join('')
    + `</ol></details>`;
}

/** Slider dei giorni: l'estremo destro del confronto è sempre adesso,
 *  questo sposta quello sinistro. Da 1 (ieri) a 7 (settimana scorsa). */
function trendDaysSliderHtml(days) {
  return `
    <div class="wp-vo-days">
      <input type="range" min="1" max="7" step="1" value="${days}" id="wp-vo-days" class="wp-vo-days-range">
      <div class="wp-vo-days-ends">
        <span>${escapeHtml(t('vo_trend_end_yesterday'))}</span>
        <span id="wp-vo-days-label" class="wp-vo-days-label">${escapeHtml(trendDaysLabel(days))}</span>
        <span>${escapeHtml(t('vo_trend_end_week'))}</span>
      </div>
    </div>`;
}

export function trendDaysLabel(days) {
  return days === 1 ? t('vo_trend_vs_yesterday') : t('vo_trend_vs_days', { n: days });
}

function playstyleTrendBodyHtml() {
  const trend = state.playstyleTrend;
  const days = state.playstyleTrendDays || 7;
  const head = trendDaysSliderHtml(days)
    + howHtml([t('vo_trend_how_1'), t('vo_trend_how_2'), t('vo_trend_how_3'), t('vo_trend_how_4')]);
  if (!trend) return head + emptyHtml(t('vo_loading'));

  const stats = getTrendStats(trend);
  if (!stats.covered) return head + emptyHtml(state.playstyleTrendError || t('vo_no_data'));

  const rows = trend.rows
    .map(r => ({ r, nation: state.nationMap.get(r.countryId) }))
    .filter(x => x.nation)
    .sort((a, b) => b.r.delta - a.r.delta);

  const row = ({ r, nation }, i) => {
    // I punti sono la differenza fra i due equilibri per 100: leggibile
    // ("+18 punti") e indipendente dalla dimensione del campione.
    const pts = Math.round(r.delta * 100);
    const pctNow = Math.round(((r.balNow + 1) / 2) * 100);
    return rowHtml({
      rank: i + 1,
      icon: flagImgHtml(r.countryId, nation, 'wp-vo-flag'),
      name: nation.name || '—',
      value: `${pts > 0 ? '+' : ''}${pts}`,
      note: t('vo_trend_points'),
      sub: t('vo_trend_sub', { war: pctNow, n: r.knownNow }),
      share: Math.abs(r.z),
      color: getTrendColor(r.z),
      dataset: ` data-nation-id="${r.countryId}"`,
    });
  };

  const toWar = rows.slice(0, TOP_PLAYSTYLE);
  const toEco = rows.slice().reverse().slice(0, TOP_PLAYSTYLE).filter(x => !toWar.includes(x));

  return head
    + statsHtml([
      { label: t('vo_trend_stat_to_war'), value: stats.toWar },
      { label: t('vo_trend_stat_steady'), value: stats.still },
      { label: t('vo_trend_stat_to_eco'), value: stats.toEco },
      { label: t('vo_trend_stat_days'), value: stats.spanDays },
    ])
    + `<div class="wp-panel-section-title">${escapeHtml(t('vo_trend_most_war'))}</div>`
    + toWar.map(row).join('')
    + (toEco.length ? `<div class="wp-panel-section-title">${escapeHtml(t('vo_trend_most_eco'))}</div>` + toEco.map(row).join('') : '');
}

// ══════════════════ BONUS PRODUZIONE ══════════════════

/** La classifica del bonus, con SOTTO ogni nazione quali risorse lo
 *  producono: "+25%" da solo non dice se sono cinque risorse diverse o una
 *  sola in cinque regioni, e sono due situazioni diverse (la seconda si
 *  perde tutta insieme se cade quella regione). Il conto per risorsa in
 *  fondo dice invece quanto è rara ciascuna nel mondo. */
/* WarEra+ v0.27 — la vista "Produzione" racconta la rendita giornaliera
   (vedi productionHeatmap.js, "DALLA v0.27"). Stessa classifica per
   nazione, con sotto di cosa è fatta, e in fondo le regioni che rendono
   di più: la vista del gioco è per regione. */
function revenueHtml() {
  const title = t('vo_revenue_title');
  const about = t('vo_revenue_about');
  const rows = productionRankedList(0);
  if (!rows.length) return headerHtml(title) + aboutHtml(about) + emptyHtml(t('vo_no_data'));
  const s = getProductionStats();
  const top = rows[0].bonus || 1;
  // Cifre corte: la rendita va dalle decine alle migliaia al giorno.
  const k = (v) => (v >= 1e3 ? `${(v / 1e3).toFixed(1)}K` : v.toFixed(v >= 10 ? 0 : 1));
  const tasse = s.parts.employeeTax + s.parts.managerTax;
  const quota = (v) => (s.total > 0 ? `${Math.round(v / s.total * 100)}%` : '—');
  const regioni = topRevenueRegions(TOP_REGIONS);
  const { colorOf } = productionScale();
  // Di cosa è fatta: le quattro voci della nota tradotta, nello stesso ordine
  // (sviluppo, risorse, tasse, governo), come barretta divisa e legenda.
  const names = t('vo_revenue_note').split('. ')[0].split('·').map(x => x.replace(/^[^\p{L}]+/u, '').trim());
  const PART = ['var(--vo-p1)', 'var(--vo-p2)', 'var(--vo-p3)', 'var(--vo-p4)'];
  const partsOf = (r) => [r.development, r.strategic, r.employeeTax + r.managerTax, r.govType]
    .map((v, i) => [v || 0, PART[i], names[i] || '', k(v || 0)]);

  return headerHtml(title)
    + statsHtml([
      { label: t('vo_stat_world_revenue'), value: k(s.total) },
      { label: t('vo_stat_revenue_dev'), value: quota(s.parts.development + s.parts.strategic) },
      { label: t('vo_stat_revenue_tax'), value: quota(tasse) },
    ])
    + aboutHtml(about)
    + `<div class="wp-vo-key">${names.slice(0, 4).map((n, i) => `<span><i style="background:${PART[i]}"></i>${escapeHtml(n)}</span>`).join('')}</div>`
    + rankedHtml(rows, TOP_NATIONS, (r, i, cls) => rowHtml({
      rank: i + 1, cls,
      icon: flagImgHtml(r.id, r.nation, 'wp-vo-flag'),
      name: r.nation.name || '—',
      value: k(r.bonus),
      parts: partsOf(r.revenue),
      share: r.bonus / top,
      color: colorOf(r.bonus),
      dataset: ` data-nation-id="${r.id}"`,
    }))
    + (regioni.length
      ? `<div class="wp-panel-section-title">${escapeHtml(t('vo_revenue_regions'))}</div>`
        + regioni.map((r, i) => {
          const owner = r.region.country ? state.nationMap.get(r.region.country) : null;
          return rowHtml({
            rank: i + 1,
            icon: owner ? flagImgHtml(owner._id, owner, 'wp-vo-flag') : '',
            name: r.region.name || r.id,
            value: k(r.total),
            sub: owner?.name || '',
            share: r.total / (regioni[0].total || 1),
            color: colorOf(r.total * (s.best / (regioni[0].total || 1))),
            dataset: owner ? ` data-nation-id="${owner._id}" data-region-id="${escapeHtml(r.id)}"` : '',
          });
        }).join('')
      : '');
}

function productionHtml() {
  if (isRevenueEra()) return revenueHtml();
  const title = t('vo_production_title');
  const about = t('vo_production_about');
  const rows = productionRankedList(TOP_NATIONS);
  if (!rows.length) return headerHtml(title) + aboutHtml(about) + emptyHtml(t('vo_no_data'));

  const s = getProductionStats();
  const top = rows[0].bonus || 1;
  const deposits = activeDeposits();
  const depByCountry = depositsByCountry();
  const { colorOf } = productionScale();
  const worldSpread = RESOURCE_TYPES
    .map(r => `${r.icon} ${s.byResource[r.key] || 0}`)
    .join('  ');

  return headerHtml(title)
    + aboutHtml(about)
    + statsHtml([
      { label: t('vo_stat_nations_with_bonus'), value: fmt(s.withBonus) },
      { label: t('vo_stat_nations_without_bonus'), value: fmt(s.without) },
      { label: t('vo_stat_best_bonus'), value: `+${s.best}%` },
      { label: t('vo_stat_ethic_nations'), value: s.ethicsLoaded ? fmt(s.withEthic) : '…' },
    ])
    + rows.map((r, i) => rowHtml({
      rank: i + 1,
      icon: flagImgHtml(r.id, r.nation, 'wp-vo-flag'),
      name: r.nation.name || '—',
      value: `+${r.bonus}%`,
      // Una risorsa per icona, col numero solo quando le regioni sono più
      // di una: "⚫💎 ☢️2" si legge, "⚫1 💎1 ☢️2" no.
      // Icone delle risorse fisse + i giacimenti a tempo attivi in casa
      // (⛏), che sono l'altro bonus alla produzione ma dura pochi giorni.
      // Sotto il totale, da cosa è fatto: risorse (icone) + etica
      // industrialista (⚙ +30 sull'item specializzato) + giacimenti a
      // tempo attivi in casa (⛏). Il numero grande è la somma.
      sub: [
        r.types.map(x => `${x.icon}${x.regions > 1 ? x.regions : ''}`).join(' '),
        r.ethic ? `⚙+${r.ethic}${r.specializedItem ? ` ${r.specializedItem}` : ''}` : '',
        depByCountry.get(r.id) ? `⛏${depByCountry.get(r.id)}` : '',
      ].filter(Boolean).join('  '),
      share: r.bonus / top,
      color: colorOf(r.bonus),
      dataset: ` data-nation-id="${r.id}"`,
    })).join('')
    + `<div class="wp-vo-more">${escapeHtml(t('vo_production_world', { n: s.regions }))} ${worldSpread}`
      + (s.ethicsLoaded ? '' : ` · ${escapeHtml(t('vo_production_ethics_loading'))}`)
      + '</div>'
    + depositsHtml(deposits);
}

// ══════════════════ ELEZIONI (WarEra+) ══════════════════

/* Il calendario del mondo: prima dove si vota (in ordine di chiusura),
   poi dove si raccolgono le candidature (in ordine di apertura del voto).
   Una riga apre la situazione politica di quella nazione, non il pannello
   nazione: è la domanda naturale davanti a un'elezione. */
function _politicsLeft(ms) {
  if (ms <= 0) return '0m';
  const h = Math.floor(ms / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  if (h >= 48) return `${Math.round(h / 24)}d`;
  return h ? `${h}h ${m}m` : `${m}m`;
}

function politicsHtml() {
  const title = t('vo_politics_title');
  if (!state.openElections) {
    return headerHtml(title) + aboutHtml(t('vo_politics_about'))
      + emptyHtml(state.openElectionsError ? t('vo_politics_unavailable') : t('vo_loading'));
  }
  const rows = openElectionRows();
  const s = getPoliticsStats();
  const now = Date.now();
  const head = headerHtml(title)
    + statsHtml([
      { label: t('vo_stat_voting'), value: fmt(s.voting) },
      { label: t('vo_stat_candidacy'), value: fmt(s.candidacy) },
      { label: t('vo_stat_avg_turnout'), value: s.avgTurnout != null ? `${Math.round(s.avgTurnout * 100)}%` : '—' },
    ]) + aboutHtml(t('vo_politics_about'));
  if (!rows.length) return head + emptyHtml(t('vo_politics_empty')) + recentResultsHtml(now);
  // Prima chi vota, dal più partecipato: la barra è l'affluenza (su scala
  // 0–100%), con la stessa tinta della nazione sulla mappa. Le
  // candidature restano in fondo, nell'ordine di apertura del voto.
  rows.sort((a, b) => (a.phase === b.phase ? 0 : a.phase === 'voting' ? -1 : 1)
    || (a.phase === 'voting' ? (b.turnout ?? -1) - (a.turnout ?? -1) : 0));
  return head + rows.map((r, i) => rowHtml({
    rank: i + 1,
    icon: r.nation ? flagImgHtml(r.countryId, r.nation, 'wp-vo-flag') : '',
    name: r.nation?.name || '—',
    value: r.phase === 'voting'
      ? (r.turnout != null ? `${Math.round(r.turnout * 100)}%` : t('vo_votes_n', { n: fmt(r.votes) }))
      : t('vo_cand_n', { n: fmt(r.candidates) }),
    note: r.phase === 'voting' && r.turnout != null ? t('vo_votes_n', { n: fmt(r.votes) }) : '',
    sub: `${r.type === 'president' ? t('vo_pres') : t('vo_cong')}, ${r.phase === 'voting'
      ? t('vo_closes', { t: _politicsLeft((r.end || 0) - now) })
      : t('vo_opens', { t: _politicsLeft((r.start || 0) - now) })}`,
    share: r.phase === 'voting' ? (r.turnout ?? 0) : 0,
    color: r.phase === 'voting' ? turnoutColor(r.turnout) : POLITICS_COLORS[r.phase],
    dataset: ` data-vo-political="${escapeHtml(r.countryId)}"`,
  })).join('') + recentResultsHtml(now);
}

/* WarEra+ — "Appena chiuse": le elezioni finite nelle ultime 48 ore, dalla
   più recente. Un clic rifà sulla mappa l'onda del vincitore (che da sola
   parte solo se l'elezione si chiude a vista aperta). */
function recentResultsHtml(now) {
  const rows = recentResults().slice(0, 12);
  if (!rows.length) return '';
  return `<div class="wp-panel-section-title">${escapeHtml(t('vo_recent_results'))}</div>`
    + `<p class="wp-vo-hint">${escapeHtml(t('vo_recent_hint'))}</p>`
    + rows.map((r, i) => rowHtml({
      rank: i + 1,
      icon: state.nationMap.get(r.countryId) ? flagImgHtml(r.countryId, state.nationMap.get(r.countryId), 'wp-vo-flag') : '',
      name: state.nationMap.get(r.countryId)?.name || '—',
      value: r.e.type === 'president' ? t('vo_pres') : t('vo_cong'),
      sub: t('vo_closed_ago', { t: _politicsLeft(now - (r.end || now)) }),
      share: 0,
      color: '#e3b341',
      dataset: ` data-vo-result="${escapeHtml(r.e._id)}"`,
    })).join('');
}

/* ══════════════════ MIGRAZIONI ══════════════════
   Il markup della vista Migrazioni (dato, colori e frecce stanno in
   diplomacy/migrationFlows.js, i comandi li collega wireMigrationOverview).
   Due livelli: il MONDO (chi guadagna, chi perde, i flussi più grossi) e
   la NAZIONE cliccata (dove vanno i suoi, da dove arrivano gli altri).
   Le righe mettono a fuoco una nazione, non aprono il suo pannello: per
   quello c'è il bottone in fondo, che porta all'elenco per nome. */

const DAY_MS = 24 * 60 * 60 * 1000;

function migSigned(v, metric) {
  if (v == null) return '—';
  const abs = Math.abs(v);
  const txt = metric === 'rate' ? abs.toFixed(abs >= 10 ? 0 : 1) : fmt(abs);
  return v > 0 ? `+${txt}` : v < 0 ? `−${txt}` : '0';
}

function migSegHtml(label, attr, options, current) {
  return `
    <div class="wp-mig-seg" role="group" aria-label="${escapeHtml(label)}">
      <span class="wp-mig-seg-label">${escapeHtml(label)}</span>
      ${options.map(([v, text]) => `<button type="button" class="wp-view-btn" data-${attr}="${v}" aria-pressed="${String(v) === String(current)}">${escapeHtml(text)}</button>`).join('')}
    </div>`;
}

/** Le fasce di onestà: archivio più giovane della finestra, e chi resta
 *  fuori dal conto. Un elenco filtrato che non lo dice sembra completo. */
function migNotesHtml(d) {
  let html = '';
  const windowStart = (d.fetchedAt || Date.now()) - d.days * DAY_MS;
  if (d.coverageFrom && d.coverageFrom > windowStart) {
    html += `<div class="wp-mig-note">${escapeHtml(mT('The archive has been watching since {date}: moves before then do not show up, so this window is not full yet.', {
      date: new Date(d.coverageFrom).toLocaleDateString(),
    }))}</div>`;
  }
  const tot = d.totals || {};
  if (tot.lowLevel || tot.inactive) {
    html += `<div class="wp-mig-note">${escapeHtml(mT('Left out: {low} below level {lv}, {inactive} who only went inactive.', {
      low: fmt(tot.lowLevel || 0), lv: d.minLevel || 10, inactive: fmt(tot.inactive || 0),
    }))}</div>`;
  }
  return html;
}

/* Il cursore giorno per giorno (migrationFlows.js: IL TEMPO). Trenta
   barre, una per giorno: senza nazione a fuoco gli spostamenti del mondo,
   con una nazione il SUO saldo (azzurro sopra, arancio sotto) — è così che
   si vede il giorno in cui parte un esodo. Una barra cliccata è quel
   giorno sulla mappa; ▶ li scorre uno al secondo. Prima che l'archivio
   guardasse: niente barra, un trattino in basso. */
function migDayLabel(day) {
  return new Date(`${day}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

function migTimelineHtml(s) {
  if (s.dailyError && !s.daily) return '';
  const days = migrationDays();
  if (!days.length) return `<div class="wp-mig-tl wp-mig-tl-empty">${escapeHtml(mT('Loading…'))}</div>`;
  const focus = s.focus;
  const val = d => {
    if (!d.entry) return 0;
    if (!focus) return d.entry.moves;
    return d.entry.countries?.[focus]?.net || 0;
  };
  const W = 300, H = 64, gap = 2;
  const bw = (W - gap * (days.length - 1)) / days.length;
  const max = Math.max(1, ...days.map(d => Math.abs(val(d))));
  const base = focus ? H / 2 : H - 1;
  const half = focus ? H / 2 - 2 : H - 3;
  const bars = days.map((d, i) => {
    const x = (i * (bw + gap)).toFixed(1);
    if (!d.watched) return `<rect x="${x}" y="${H - 2}" width="${bw.toFixed(1)}" height="1" class="wp-mig-tl-off"/>`;
    const v = val(d);
    const h = Math.max(1, Math.abs(v) / max * half);
    const y = focus ? (v >= 0 ? base - h : base) : base - h;
    const color = focus ? (v > 0 ? IN_COLOR : v < 0 ? OUT_COLOR : '#6e7681') : '#8b949e';
    const sel = s.day === d.day ? ' wp-mig-tl-sel' : '';
    const title = `${migDayLabel(d.day)} · ${focus ? migSigned(v, 'net') : fmt(v)}`;
    // Una colonna trasparente alta tutto il grafico: il dito prende il
    // giorno anche dove la barra è bassa.
    return `<g class="wp-mig-tl-day${sel}" data-mig-day="${d.day}"><title>${escapeHtml(title)}</title>
      <rect x="${x}" y="0" width="${bw.toFixed(1)}" height="${H}" fill="transparent"/>
      <rect x="${x}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1" fill="${color}"/></g>`;
  }).join('');
  const axis = focus ? `<line x1="0" y1="${base}" x2="${W}" y2="${base}" class="wp-mig-tl-axis"/>` : '';
  const selLabel = s.day ? migDayLabel(s.day) : mT('Click a day to see only its moves.');
  return `
    <div class="wp-mig-tl">
      <div class="wp-mig-tl-head">
        <span class="wp-mig-seg-label">${escapeHtml(focus ? mT('Balance day by day') : mT('Day by day'))}</span>
        <button type="button" class="wp-view-btn" data-mig-action="day-play" aria-pressed="${s.dayPlaying}">${s.dayPlaying ? '⏸' : '▶'}</button>
        ${s.day ? `<button type="button" class="wp-view-btn" data-mig-action="day-clear">✕ ${escapeHtml(mT('Whole window'))}</button>` : ''}
      </div>
      <svg class="wp-mig-tl-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="${escapeHtml(mT('Day by day'))}">${axis}${bars}</svg>
      <div class="wp-mig-tl-foot"><span>${escapeHtml(migDayLabel(days[0].day))}</span><b>${escapeHtml(selLabel)}</b><span>${escapeHtml(migDayLabel(days[days.length - 1].day))}</span></div>
    </div>`;
}

function migrationHtml() {
  const s = mig();
  const d = s.data;
  const controls = migSegHtml(mT('Window'), 'mig-days',
    // Con un giorno scelto nessuna finestra è "accesa": valgono le barre.
    MIGRATION_DAYS.map(n => [n, n === 1 ? mT('24 hours') : mT('{n} days', { n })]), s.day ? null : s.days);
  const about = aboutHtml(mT('Who changed citizenship. The game does not publish it: it is worked out by comparing every nation\'s citizen list hour by hour. Only players of level {lv}+ (or with prestige) count, and a player who simply went inactive is not a departure.', { lv: d?.minLevel || 10 }));

  if (!d || d.days !== s.days) {
    const msg = s.loading || !s.error ? mT('Loading…')
      : s.error === 'missing' ? mT('Migration data is not available yet (cache server not updated).')
        : mT('Cache server unreachable right now — reopen this view to retry.');
    return headerHtml(mT('Migration')) + controls + emptyHtml(msg) + about;
  }
  if (s.focus) return migrationFocusHtml(s, d, controls);

  const st = getMigrationStats();
  const { gaining, losing, flows } = migrationRanking(10);
  const metric = s.metric;
  const metricSeg = migSegHtml(mT('Colour by'), 'mig-metric',
    [['net', mT('Net')], ['rate', mT('Per 100 citizens')]], metric);
  const hint = `<div class="wp-mig-hint">${escapeHtml(migrationCanHover()
    ? mT('Click a nation to see where its players are going.')
    : mT('Tap a nation to see where its players are going.'))}</div>`;

  const { colorOf } = migrationScale();
  const maxAbs = Math.max(1e-9, ...[...gaining, ...losing].map(r => Math.abs(r.value)));
  const nationRow = (r, i) => {
    const nation = state.nationMap.get(r.id);
    const sub = mT('in {i} · out {o}', { i: fmt(r.in), o: fmt(r.out) }).replace(' ·', ',')
      + (metric === 'rate' ? ` · ${migSigned(r.net, 'net')}` : '');
    return rowHtml({
      rank: i + 1,
      icon: nation ? flagImgHtml(r.id, nation, 'wp-vo-flag') : '',
      name: nation?.name || '—',
      value: migSigned(r.value, metric),
      sub,
      share: Math.abs(r.value) / maxAbs,
      color: colorOf(r.value),
      dataset: ` data-mig-country="${escapeHtml(r.id)}"`,
    });
  };
  const maxFlow = Math.max(1, ...flows.map(f => f.n));
  const flowRows = flows.map((f, i) => {
    const a = state.nationMap.get(f.f), b = state.nationMap.get(f.t);
    return rowHtml({
      rank: i + 1,
      icon: a ? flagImgHtml(f.f, a, 'wp-vo-flag') : '',
      name: `${a?.name || '—'} → ${b?.name || '—'}`,
      value: fmt(f.n),
      share: f.n / maxFlow,
      color: OUT_COLOR,
      dataset: ` data-mig-country="${escapeHtml(f.f)}"`,
    });
  }).join('');

  const section = (title, body) => body
    ? `<div class="wp-panel-section-title wp-mig-title">${escapeHtml(title)}</div>${body}` : '';

  const badge = s.day ? migDayLabel(s.day) : null;   // la finestra è già nei bottoni
  return headerHtml(mT('Migration'), badge)
    + controls + metricSeg
    + migTimelineHtml(s)
    + statsHtml([
      { label: mT('Moves'), value: fmt(st.moves) },
      { label: mT('Nations gaining'), value: fmt(st.gaining) },
      { label: mT('Nations losing'), value: fmt(st.losing) },
    ])
    + hint
    + (s.day ? '' : migNotesHtml(d))
    + (st.moves
      ? section(mT('Gaining players'), gaining.map(nationRow).join(''))
        + section(mT('Losing players'), losing.map(nationRow).join(''))
        + section(mT('Biggest flows'), flowRows)
      : emptyHtml(mT(s.day ? 'No moves recorded on this day.' : 'No moves recorded in this window.')))
    + about;
}

function migrationFocusHtml(s, d, controls) {
  const id = s.focus;
  const nation = state.nationMap.get(id);
  const { out, in: inn, country } = focusFlows(id);
  const c = country || { in: 0, out: 0, net: 0, citizens: 0 };
  const rate = migrationValue(c, 'rate');
  const dirSeg = migSegHtml(mT('Arrows'), 'mig-dir',
    [['out', mT('Departures')], ['in', mT('Arrivals')], ['both', mT('Both')]], s.dir);

  const partnerRows = (list, total, color, shareKey) => {
    const max = Math.max(1, ...list.map(r => r.n));
    return list.slice(0, TOP_NATIONS).map((r, i) => {
      const n = state.nationMap.get(r.id);
      return rowHtml({
        rank: i + 1,
        icon: n ? flagImgHtml(r.id, n, 'wp-vo-flag') : '',
        name: n?.name || '—',
        value: fmt(r.n),
        sub: mT(shareKey, { p: Math.round(r.n / Math.max(1, total) * 100) }),
        share: r.n / max,
        color,
        dataset: ` data-mig-country="${escapeHtml(r.id)}"`,
      });
    }).join('');
  };

  const flag = nation ? flagImgHtml(id, nation, 'wp-vo-flag') : '';
  const body = (out.length || inn.length)
    ? (out.length ? `<div class="wp-panel-section-title wp-mig-title"><span class="wp-mig-swatch" style="background:${OUT_COLOR}"></span>${escapeHtml(mT('Where they go'))}</div>`
        + partnerRows(out, c.out, OUT_COLOR, '{p}% of departures') : '')
      + (inn.length ? `<div class="wp-panel-section-title wp-mig-title"><span class="wp-mig-swatch" style="background:${IN_COLOR}"></span>${escapeHtml(mT('Where they come from'))}</div>`
        + partnerRows(inn, c.in, IN_COLOR, '{p}% of arrivals') : '')
    : emptyHtml(mT(s.day ? 'Nobody left or arrived on this day.' : 'Nobody left or arrived in this window.'));

  const dayBadge = s.day ? `<span class="wp-panel-bloc" style="background:#58a6ff22;color:#58a6ff">${escapeHtml(migDayLabel(s.day))}</span>` : '';
  return `<button class="wp-sphere-back" type="button" data-mig-action="unfocus">${escapeHtml(mT('← All nations'))}</button>`
    + `<div class="wp-panel-header"><div><div class="wp-panel-name wp-mig-name">${flag}${escapeHtml(nation?.name || '—')}</div>${dayBadge}</div></div>`
    + controls + dirSeg
    + migTimelineHtml(s)
    + statsHtml([
      { label: mT('Arrived'), value: fmt(c.in) },
      { label: mT('Left'), value: fmt(c.out) },
      { label: mT('Balance'), value: migSigned(c.net, 'net') },
      { label: mT('Per 100 citizens'), value: c.citizens >= MIN_RATE_CITIZENS ? migSigned(rate, 'rate') : '—' },
    ])
    + (s.day ? '' : migNotesHtml(d))
    + body
    + `<button type="button" class="wp-view-btn wp-mig-open" data-mig-action="open-nation">${escapeHtml(mT('Players by name in the nation panel'))} ›</button>`;
}

/* ══════════════════ FINANZIAMENTI ══════════════════
   Markup della vista Finanziamenti (dati, colori e monete in
   diplomacy/fundingFlows.js, comandi in wireFundingOverview). Stessa
   forma delle Migrazioni: il mondo, oppure la nazione cliccata. */

function fundSegHtml(label, attr, options, current) {
  return migSegHtml(label, attr, options, current);
}

function fundNotesHtml() {
  const a = fundingAgg();
  if (!a) return '';
  if (!a.fromServer) return `<div class="wp-mig-note">${escapeHtml(fT('Cache server unreachable: only the last few days the game remembers.'))}</div>`;
  if (fundingWindowShort()) {
    return `<div class="wp-mig-note">${escapeHtml(fT('The archive starts on {date}: earlier transfers do not show up.', {
      date: new Date(a.coverageFrom).toLocaleDateString(),
    }))}</div>`;
  }
  return '';
}

const fundCount = n => (n === 1 ? fT('1 transfer') : fT('{n} transfers', { n: fmt(n) }));
const fundSigned = v => (v > 0 ? `+${fmt(v)}` : v < 0 ? `−${fmt(-v)}` : '0');

function fundingHtml() {
  const s = fund();
  const a = fundingAgg();
  const controls = fundSegHtml(fT('Window'), 'fund-days',
    FUNDING_DAYS.map(n => [n, n ? fT('{n} days', { n }) : fT('All')]), s.days);
  const about = aboutHtml(fT('Money sent from treasury to treasury. Gold: nations receiving more than they send; violet: nations sending more than they receive. Click a nation to see who funds it and whom it funds.'));
  if (!a) {
    const msg = s.loading || !s.error ? fT('Loading…') : fT('Transfers are not available right now — reopen this view to retry.');
    return headerHtml(fT('Funding')) + controls + emptyHtml(msg) + about;
  }
  if (s.focus) return fundingFocusHtml(s, controls);

  const st = getFundingStats();
  const { receivers, givers, flows } = fundingRanking(10);
  const { colorOf } = fundingScale();
  const maxAbs = Math.max(1, ...[...receivers, ...givers].map(r => Math.abs(r.net)));
  const nationRow = (r, i) => {
    const nation = state.nationMap.get(r.id);
    return rowHtml({
      rank: i + 1,
      icon: nation ? flagImgHtml(r.id, nation, 'wp-vo-flag') : '',
      name: nation?.name || '—',
      value: fundSigned(r.net),
      sub: fT('received {i} · sent {o}', { i: fmt(r.in), o: fmt(r.out) }).replace(' ·', ','),
      share: Math.abs(r.net) / maxAbs,
      color: colorOf(r.net),
      dataset: ` data-fund-country="${escapeHtml(r.id)}"`,
    });
  };
  const maxFlow = Math.max(1, ...flows.map(f => f.m));
  const flowRows = flows.map((f, i) => {
    const x = state.nationMap.get(f.f), y = state.nationMap.get(f.t);
    return rowHtml({
      rank: i + 1,
      icon: x ? flagImgHtml(f.f, x, 'wp-vo-flag') : '',
      name: `${x?.name || '—'} → ${y?.name || '—'}`,
      value: fmt(f.m),
      sub: fundCount(f.n),
      share: f.m / maxFlow,
      color: FUND_IN,
      dataset: ` data-fund-country="${escapeHtml(f.t)}"`,
    });
  }).join('');
  const section = (title, body) => body ? `<div class="wp-panel-section-title wp-mig-title">${escapeHtml(title)}</div>${body}` : '';
  const hint = `<div class="wp-mig-hint">${escapeHtml(fundingCanHover() ? fT('Click a nation to see who funds it.') : fT('Tap a nation to see who funds it.'))}</div>`;

  return headerHtml(fT('Funding'))
    + controls
    + statsHtml([
      { label: fT('Money moved'), value: fmt(st.total) },
      { label: fT('Receiving'), value: fmt(st.receivers) },
      { label: fT('Giving'), value: fmt(st.givers) },
    ])
    + hint
    + fundNotesHtml()
    + (st.count
      ? section(fT('Receive the most'), receivers.map(nationRow).join(''))
        + section(fT('Give the most'), givers.map(nationRow).join(''))
        + section(fT('Biggest flows'), flowRows)
      : emptyHtml(fT('No transfers in this window.')))
    + about;
}

/* ── WarEra+ vista Bonus battaglia (src/diplomacy/bonusView.js) ──────
   Prima della scelta: istruzioni. Con una battaglia: i fatti della
   battaglia (bunker, base, regione isolata, rivolta), il TUO bonus se
   "Sono io" è impostato, e le nazioni a cui conviene difendere (blu) e
   attaccare (rosso), ognuna col dettaglio delle sue voci. */
function battleBonusHtml() {
  const s = bonusState();
  const about = aboutHtml(bvT('about'));
  const fmtP = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));
  const signed = (v) => `≈${v > 0 ? '+' : ''}${fmtP(v)}%`;
  const setMe = myPlayerId() ? '' : `<div class="wp-mig-note">${escapeHtml(bvT('setMe'))}
      <button type="button" class="wp-bv-players" data-bv-players>${escapeHtml(bvT('openPlayers'))}</button></div>`;
  if (!s.battle) return headerHtml(bvT('title')) + emptyHtml(bvT('pick')) + setMe + about;

  const def = state.nationMap.get(s.battle.defender?.country);
  const atk = state.nationMap.get(s.battle.attacker?.country);
  const badge = `${def?.name || '—'} vs ${atk?.name || '—'}`;
  if (s.loading || !s.rows) return headerHtml(bvT('title'), badge) + emptyHtml(bvT('loading')) + about;

  const facts = [];
  const dc = s.ctxs.defender, ac = s.ctxs.attacker;
  facts.push(dc.building ? bvT('bunker', { n: dc.buildingLevel, p: dc.building }) : bvT('bunkerOff'));
  facts.push(!ac.buildingKnown ? bvT('baseUnknown') : ac.building ? bvT('base', { n: ac.buildingLevel, p: ac.building }) : bvT('baseOff'));
  if (dc.notLinked) facts.push(bvT('notLinked', { p: dc.notLinked }));
  if (ac.revoltBar) facts.push(bvT('revolt', { p: fmtP(ac.revoltBar * 100) }));
  const factsHtml = `<div class="wp-mig-hint">${facts.map(escapeHtml).join(' · ')}</div>`
    + (s.ordersKnown ? '' : `<div class="wp-mig-note">${escapeHtml(bvT('ordersUnknown'))}</div>`);

  let mineHtml = setMe;
  if (s.mine) {
    const best = s.mine.best;
    mineHtml = `<div class="wp-panel-section-title wp-mig-title">${escapeHtml(bvT('you'))}</div>`
      + statsHtml([
        { label: `🛡️ ${bvT('defending')}`, value: signed(s.mine.defender.total) },
        { label: `⚔️ ${bvT('attacking')}`, value: signed(s.mine.attacker.total) },
      ])
      + `<div class="wp-mig-hint">${escapeHtml(`${best === 'attacker' ? '⚔️' : '🛡️'} ${partsText(s.mine[best].parts, best)}`)}</div>`;
  }

  const max = Math.max(1, s.max);
  const list = (side) => bonusRanking(side, 15).map((r, i) => {
    const nation = state.nationMap.get(r.id);
    return rowHtml({
      rank: i + 1,
      icon: nation ? flagImgHtml(r.id, nation, 'wp-vo-flag') : '',
      name: nation?.name || '—',
      value: signed(r.v),
      sub: partsText(nationParts(r.parts), side),
      share: r.v / max,
      color: bonusColor(side, r.v / max),
    });
  }).join('');
  const section = (title, body) => body ? `<div class="wp-panel-section-title wp-mig-title">${escapeHtml(title)}</div><div class="wp-bv-list">${body}</div>` : '';
  const defList = list('defender');
  const atkList = list('attacker');

  return headerHtml(bvT('title'), badge)
    + factsHtml
    + mineHtml
    + (defList || atkList
      ? section(`🛡️ ${bvT('bestDefend')} · ${def?.name || ''}`, defList) + section(`⚔️ ${bvT('bestAttack')} · ${atk?.name || ''}`, atkList)
      : emptyHtml(bvT('none')))
    + `<div class="wp-mig-note">${escapeHtml(bvT('note'))}</div>`
    + about;
}

function fundingFocusHtml(s, controls) {
  const id = s.focus;
  const nation = state.nationMap.get(id);
  const f = fundingFocus(id);
  const c = f.country || { in: 0, out: 0, net: 0, nIn: 0, nOut: 0 };
  const dirSeg = fundSegHtml(fT('Arrows'), 'fund-dir',
    [['in', fT('Incoming')], ['out', fT('Outgoing')], ['both', fT('Both')]], s.dir);
  const partnerRows = (list, total, color, key) => {
    const max = Math.max(1, ...list.map(r => r.m));
    return list.slice(0, TOP_NATIONS).map((r, i) => {
      const n = state.nationMap.get(r.id);
      return rowHtml({
        rank: i + 1,
        icon: n ? flagImgHtml(r.id, n, 'wp-vo-flag') : '',
        name: n?.name || '—',
        value: fmt(r.m),
        sub: `${fT(key, { p: Math.round(r.m / Math.max(1, total) * 100) })} · ${fundCount(r.n)}`,
        share: r.m / max,
        color,
        dataset: ` data-fund-country="${escapeHtml(r.id)}"`,
      });
    }).join('');
  };
  const flag = nation ? flagImgHtml(id, nation, 'wp-vo-flag') : '';
  const body = (f.in.length || f.out.length)
    ? (f.in.length ? `<div class="wp-panel-section-title wp-mig-title"><span class="wp-mig-swatch" style="background:${FUND_IN}"></span>${escapeHtml(fT('Who funds it'))}</div>`
        + partnerRows(f.in, c.in, FUND_IN, '{p}% of what it received') : '')
      + (f.out.length ? `<div class="wp-panel-section-title wp-mig-title"><span class="wp-mig-swatch" style="background:${FUND_OUT}"></span>${escapeHtml(fT('Whom it funds'))}</div>`
        + partnerRows(f.out, c.out, FUND_OUT, '{p}% of what it sent') : '')
    : emptyHtml(fT('No transfers to or from this nation in this window.'));
  return `<button class="wp-sphere-back" type="button" data-fund-action="unfocus">${escapeHtml(fT('← All nations'))}</button>`
    + `<div class="wp-panel-header"><div><div class="wp-panel-name wp-mig-name">${flag}${escapeHtml(nation?.name || '—')}</div></div></div>`
    + controls + dirSeg
    + statsHtml([
      { label: fT('Received'), value: fmt(c.in) },
      { label: fT('Sent'), value: fmt(c.out) },
      { label: fT('Balance'), value: fundSigned(c.net) },
      { label: fT('Transfers'), value: fmt(c.nIn + c.nOut) },
    ])
    + fundNotesHtml()
    + body
    + `<button type="button" class="wp-view-btn wp-mig-open" data-fund-action="open-nation">${escapeHtml(fT('Open the nation panel'))} ›</button>`;
}

/* I GIACIMENTI: l'altro bonus alla produzione, e l'unico che scade.
   `region.deposit` vale +30% su UN item in UNA regione per pochi giorni
   (vedi productionHeatmap.js), quindi la cosa che conta non è la
   classifica ma quanto manca: l'elenco è ordinato per scadenza. */
function depositsHtml(deposits) {
  if (!deposits.length) return '';
  const now = Date.now();
  const rows = deposits.slice(0, TOP_DEPOSITS).map(d => {
    const nation = d.countryId ? state.nationMap.get(d.countryId) : null;
    const hours = Math.max(0, Math.round((d.endsAt - now) / 3600000));
    const left = hours >= 24
      ? t('vo_deposit_days', { n: Math.floor(hours / 24) })
      : t('vo_deposit_hours', { n: hours });
    return rowHtml({
      rank: '⛏',
      icon: nation ? flagImgHtml(d.countryId, nation, 'wp-vo-flag') : '<span class="wp-vo-dot" style="background:#30363d"></span>',
      name: `${d.name} · ${d.type}`,
      value: `+${d.bonusPercent}%`,
      sub: `${nation?.name || '—'} · ${left}`,
      // Barra = quanto ne resta sulla durata intera: si vede a colpo
      // d'occhio quali stanno per spegnersi.
      share: d.startsAt && d.endsAt > d.startsAt
        ? Math.max(0, Math.min(1, (d.endsAt - now) / (d.endsAt - d.startsAt)))
        : 0.5,
      color: '#e3b341',
      dataset: nation ? ` data-nation-id="${d.countryId}"` : '',
    });
  }).join('');

  return `<div class="wp-panel-section-title">${escapeHtml(t('vo_deposits_title'))} (${deposits.length})</div>`
    + `<div class="wp-vo-about">${escapeHtml(t('vo_deposits_about'))}</div>`
    + rows
    + (deposits.length > TOP_DEPOSITS
      ? `<div class="wp-vo-more">${escapeHtml(t('vo_more', { n: deposits.length - TOP_DEPOSITS }))}</div>`
      : '');
}

// ══════════════════ INGRESSO ══════════════════

/** @returns {string} markup del riepilogo, o stringa vuota se la vista non ne ha uno. */
export function buildViewOverviewHtml(mode) {
  const html = _overviewBody(mode);
  return html && `<div class="wp-vo" data-mode="${mode}">${html}</div>`;
}

function _overviewBody(mode) {
  if (mode === 'blocs') return alliancesHtml();

  if (mode === 'population') {
    return nationRankingHtml({
      title: t('vo_population_title'),
      field: 'countryActivePopulation',
      colorFn: populationScale().colorOf,
      statLabel: t('vo_stat_world_active'), headLabel: t('vo_stat_active'),
    });
  }

  if (mode === 'weeklyDamage') {
    return nationRankingHtml({
      title: t('vo_damage_title'),
      field: 'weeklyCountryDamages',
      colorFn: weeklyDamageScale().colorOf,
      statLabel: t('vo_stat_world_week_damage'), headLabel: t('vo_stat_week_damage'),
    });
  }

  if (mode === 'production') return productionHtml();

  if (mode === 'politics') return politicsHtml();

  if (mode === 'migration') return migrationHtml();

  if (mode === 'funding') return fundingHtml();

  if (mode === 'battleBonus') return battleBonusHtml();

  if (mode === 'contested') {
    const counts = state.contestedCounts;
    const s = counts ? getContestedStats(counts) : { regions: 0 };
    return regionRankingHtml({
      title: t('vo_contested_title'),
      about: t('vo_contested_about'),
      ranked: counts ? contestedRankedList(counts, TOP_REGIONS) : [],
      valueLabel: t('vo_stat_total_handovers'),
      stats: {
        regions: s.regions,
        cells: [
          { label: t('vo_stat_regions_moved'), value: fmt(s.regions) },
          { label: t('vo_stat_total_handovers'), value: fmt(s.total) },
          { label: t('vo_stat_median'), value: `${fmt(s.median)}×` },
        ],
      },
    });
  }

  if (mode === 'warIntensity') {
    const data = state.warIntensityData;
    const s = data ? getWarIntensityStats(data) : { regions: 0 };
    return regionRankingHtml({
      title: t('vo_warint_title'),
      about: t('vo_warint_about'),
      ranked: data ? warIntensityRankedList(data, TOP_REGIONS) : [],
      valueLabel: t('vo_stat_total_damage'),
      unavailable: state.warIntensityError || null,
      stats: {
        regions: s.regions,
        cells: [
          { label: t('vo_stat_regions_fought'), value: fmt(s.regions) },
          { label: t('vo_stat_total_damage'), value: fmt(s.total) },
          { label: t('vo_stat_median'), value: fmt(s.median) },
        ],
      },
    });
  }

  if (mode === 'playstyle') return playstyleHtml();

  return '';
}
