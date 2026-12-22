/* ══════════════════════════════════════════════════════════════
   WarEra+ — Statistiche nazioni: la parte alta della scheda
   ------------------------------------------------------------------
   PROPOSTA (branch prova-plugin, 2026-12-22). Prima: cinque numeri grandi e
   tre elenchi. Si leggeva QUANTO, mai se fosse tanto o poco: «Ricchezza
   6254» non dice di essere una delle più basse fra le nazioni forti.

   Due pezzi, un'idea sola: ogni numero accanto al suo metro, e il metro
   sono le altre nazioni.

     1. LA CLASSIFICA È LA TESTATA. Il nome della nazione è la riga
        ingrandita della classifica del danno settimanale: sopra chi la
        precede, sotto chi la insegue, con la distanza. Le vicine si
        cliccano.
     2. IL PROFILO. Tutte le altre misure su UN asse: a che punto sta la
        nazione, ordinandole tutte per quella misura. La linea al centro è
        metà classifica; la barra parte da lì, quindi punti forti e deboli
        si vedono senza leggere un numero.

   ⚠️ L'asse dice PIÙ ALTO / PIÙ BASSO, non meglio / peggio: per il
   malcontento e le tasse stare a destra non è un merito. Per questo la
   barra ha una tinta sola (quella della sezione) e mai verde/rosso.

   ZERO RICHIESTE: i valori delle altre nazioni sono già in memoria
   (getNations). Le aziende arrivano dopo, vedi refreshCompanyStats.
   ══════════════════════════════════════════════════════════════ */

import { natT } from './i18n.js';
import { METRICS, metric, metricValue } from './metrics.js';
import { getNations } from './api.js';
import { companyCountsKnown, companyActiveKnown } from './companyCount.js';
import { escapeHtml, flagImg, fmtCompact } from '../mu/ui.js';
import { tipAttr } from '../shared/chartTip.js';

const HEAD_KEY = 'weekly';
const NEAR = 3;   // vicine sopra e sotto (due su telefono, vedi nations.css)

/* Una metrica nuova di metrics.js non elencata qui finisce in «nation»
   (`rest`), così non sparisce in silenzio. */
const PROFILE = [
  { title: 'war',    keys: ['total', 'perCit', 'dmgCore', 'bounty'] },
  { title: 'nation', keys: ['pop', 'dev', 'coreDev', 'regions', 'wars', 'allies', 'unrest'], rest: true },
  { title: 'eco',    keys: ['wealth', 'prod', 'taxes', 'companies', 'compActive'] },
];

/* La posizione in classifica esiste solo per le metriche che il gioco
   classifica davvero: le altre restano senza numero invece di inventarne uno. */
const RANK_KEY = {
  pop: 'countryActivePopulation', weekly: 'weeklyCountryDamages', total: 'countryDamages',
  wealth: 'countryWealth', dev: 'countryDevelopment', regions: 'countryRegionDiff',
  perCit: 'weeklyCountryDamagesPerCitizen', bounty: 'countryBounty',
  prod: 'countryProductionBonus',
};

// Qui lo spazio c'è: «Danni tot.» per esteso.
const LONG_LABEL = { total: 'totalFull' };

const lang = () => document.documentElement.lang || undefined;

function rankHtml(nation, key) {
  const rk = RANK_KEY[key];
  const rank = rk ? nation.rankings?.[rk]?.rank : null;
  return rank ? `<span class="wp-nat-pos" data-rk="${rk}" data-rank="${rank}">#${rank}</span>` : '';
}

export function headHtml(nation) {
  return `
    <div class="wp-nat-topline">
      <button type="button" class="wp-nat-link" id="wp-nat-back"><span aria-hidden="true">←</span> ${escapeHtml(natT('back'))}</button>
      <!-- WarEra+: il ponte inverso di quello in Political ("Statistiche
           nazione"): da qui alle sue elezioni, partiti e storia. -->
      <button type="button" class="wp-nat-link" id="wp-nat-political">${escapeHtml(natT('politicalView'))}</button>
    </div>
    <div class="wp-nat-top">
      ${ladderHtml(nation)}
      ${profileHtml(nation)}
    </div>`;
}

/* ── 1. La classifica ──────────────────────────────────────────── */

function ladderHtml(nation) {
  const all = getNations().slice().sort((a, b) => metricValue(b, HEAD_KEY) - metricValue(a, HEAD_KEY));
  const at = all.findIndex(n => n._id === nation._id);
  const mine = metricValue(nation, HEAD_KEY);
  const m = metric(HEAD_KEY);

  // In cima o in fondo alla classifica la finestra si sposta invece di
  // accorciarsi: la testata è alta uguale per tutte.
  const size = NEAR * 2 + 1;
  const from = Math.max(0, Math.min(at - NEAR, all.length - size));
  const rows = all.slice(from, from + size).map((n, i) => {
    const pos = n.rankings?.[RANK_KEY[HEAD_KEY]]?.rank || from + i + 1;
    if (n._id === nation._id) return meHtml(nation, m, pos);
    const gap = metricValue(n, HEAD_KEY) - mine;
    const far = Math.abs(from + i - at) >= NEAR ? ' wp-nat-far' : '';
    return `<li class="wp-nat-near${far}"><button type="button" data-nation="${escapeHtml(n._id)}">
        <span class="wp-nat-near-pos">#${pos}</span>
        ${flagImg(n._id, 'wp-nat-near-flag')}
        <span class="wp-nat-near-name">${escapeHtml(n.name || '—')}</span>
        <span class="wp-nat-near-gap">${gap >= 0 ? '+' : '−'}${escapeHtml(fmtCompact(Math.abs(gap)))}</span>
        <span class="wp-nat-near-val">${escapeHtml(m.fmt(m.get(n)))}</span>
      </button></li>`;
  }).join('');

  return `<section class="wp-nat-ladder">
      <p class="wp-nat-cap">${escapeHtml(natT('weeklyFull'))}</p>
      <ol>${rows}</ol>
    </section>`;
}

function meHtml(nation, m, pos) {
  const name = nation.name || '—';
  // Nome e numero condividono la riga: un nome lungo si scrive più piccolo
  // invece di spingere fuori il numero.
  const len = name.length > 16 ? ' xl' : name.length > 9 ? ' lg' : '';
  return `<li class="wp-nat-me${len}" aria-current="true">
      <span class="wp-nat-me-pos">${rankHtml(nation, HEAD_KEY) || `<span class="wp-nat-pos">#${pos}</span>`}</span>
      ${flagImg(nation._id, 'wp-nat-me-flag')}
      <h2 class="wp-nat-me-name">${escapeHtml(name)}</h2>
      <span class="wp-nat-me-val wp-nat-statcard-value" data-metric="${m.key}">${escapeHtml(m.fmt(m.get(nation)))}</span>
      <span class="wp-nat-me-today" id="wp-nat-today"></span>
    </li>`;
}

/* ── 2. Il profilo ─────────────────────────────────────────────── */

function profileHtml(nation) {
  const byKey = new Map(METRICS.map(m => [m.key, m]));
  const listed = new Set([HEAD_KEY, ...PROFILE.flatMap(g => g.keys)]);
  const others = METRICS.filter(m => !listed.has(m.key)).map(m => m.key);
  const nations = getNations();

  return `<section class="wp-nat-prof">
      <div class="wp-nat-prof-axis" aria-hidden="true"><span><i>min</i><i>max</i></span></div>
      ${PROFILE.map(g => `
        <div class="wp-nat-prof-group" role="group" aria-label="${escapeHtml(natT(g.title))}">
          <div class="wp-nat-prof-title">${escapeHtml(natT(g.title))}</div>
          <dl>${(g.rest ? [...g.keys, ...others] : g.keys).map(k => byKey.get(k)).filter(Boolean)
            .map(m => rowHtml(nation, m, nations)).join('')}</dl>
        </div>`).join('')}
      <p class="wp-nat-prof-note">${escapeHtml(natT('profNote').replace('{n}', nations.length.toLocaleString(lang())))}</p>
    </section>`;
}

function rowHtml(nation, m, nations) {
  const label = natT(LONG_LABEL[m.key] || m.label);
  const place = placeText(nation, m, nations);
  const tip = place ? tipAttr(label, `${nation.name || ''}\t${m.fmt(m.get(nation))}`, place) : '';
  return `<div class="wp-nat-prof-row"${tip} data-row="${m.key}">
      <dt>${escapeHtml(label)}</dt>
      <dd class="wp-nat-prof-val wp-nat-statcard-value" data-metric="${m.key}">${escapeHtml(m.fmt(m.get(nation)))}</dd>
      <dd class="wp-nat-prof-line" aria-hidden="true">${markHtml(nation, m, nations)}</dd>
      <dd class="wp-nat-prof-pos">${rankHtml(nation, m.key)}<span class="wp-nat-sr">${escapeHtml(place)}</span></dd>
    </div>`;
}

/** Quante nazioni hanno un valore più basso; null finché il dato non c'è
 *  (le aziende prima della risposta del server varrebbero tutte zero). */
function lowerThan(nation, m, nations) {
  if (m.key === 'companies' && !companyCountsKnown()) return null;
  if (m.key === 'compActive' && !companyActiveKnown()) return null;
  const v = m.get(nation);
  return nations.reduce((s, n) => s + (m.get(n) < v ? 1 : 0), 0);
}

function markHtml(nation, m, nations) {
  const below = lowerThan(nation, m, nations);
  if (below == null) return '';
  const p = (below / Math.max(1, nations.length - 1)) * 100;
  return `<i class="wp-nat-prof-bar" style="left:${Math.min(50, p).toFixed(1)}%;width:${Math.abs(p - 50).toFixed(1)}%"></i>
    <i class="wp-nat-prof-dot" style="left:${p.toFixed(1)}%"></i>`;
}

function placeText(nation, m, nations) {
  const below = lowerThan(nation, m, nations);
  return below == null ? '' : natT('profTip').replace('{n}', below).replace('{t}', nations.length - 1);
}

/** Aziende: arrivano dal server dopo il disegno (main.js). Si riscrivono le
 *  sole due righe, perché ridisegnare la scheda rifarebbe le sue richieste. */
export function refreshCompanyRows(host, nation) {
  const nations = getNations();
  for (const m of METRICS.filter(x => x.key === 'companies' || x.key === 'compActive')) {
    const row = host.querySelector(`[data-row="${m.key}"]`);
    if (row) row.outerHTML = rowHtml(nation, m, nations);
  }
}
