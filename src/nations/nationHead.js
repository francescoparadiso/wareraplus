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
   (getNations), e il disegno è quello
   comune di src/shared/insHead.js. Le aziende arrivano dopo, vedi refreshCompanyStats.
   ══════════════════════════════════════════════════════════════ */

import { natT } from './i18n.js';
import { METRICS, metric, metricValue } from './metrics.js';
import { getNations } from './api.js';
import { companyCountsKnown, companyActiveKnown } from './companyCount.js';
import { escapeHtml, flagImg, fmtCompact } from '../mu/ui.js';
import { ladderHtml, profileHtml, profileRowHtml, lowerCount, placeOf } from '../shared/insHead.js';

const HEAD_KEY = 'weekly';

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
    <div class="ins-topline">
      <button type="button" class="ins-link" id="wp-nat-back"><span aria-hidden="true">←</span> ${escapeHtml(natT('back'))}</button>
      <!-- WarEra+: il ponte inverso di quello in Political ("Statistiche
           nazione"): da qui alle sue elezioni, partiti e storia. -->
      <button type="button" class="ins-link" id="wp-nat-political">${escapeHtml(natT('politicalView'))}</button>
    </div>
    <div class="ins-top">
      ${headLadder(nation)}
      ${headProfile(nation)}
    </div>`;
}

/* ── 1. La classifica ──────────────────────────────────────────── */

function headLadder(nation) {
  const m = metric(HEAD_KEY);
  const items = getNations().slice()
    .sort((a, b) => metricValue(b, HEAD_KEY) - metricValue(a, HEAD_KEY))
    .map(n => ({ id: n._id, name: n.name, v: m.get(n), pos: n.rankings?.[RANK_KEY[HEAD_KEY]]?.rank }));
  return ladderHtml({
    caption: natT('weeklyFull'), items, id: nation._id, attr: 'data-nation',
    fmt: m.fmt, fmtGap: fmtCompact,
    imgHtml: (x, cls) => flagImg(x.id, cls),
    me: {
      posHtml: rankHtml(nation, HEAD_KEY),
      valAttr: `data-metric="${m.key}"`,
      subHtml: '<span id="wp-nat-today"></span>',
    },
  });
}

/* ── 2. Il profilo ─────────────────────────────────────────────── */

function headProfile(nation) {
  const byKey = new Map(METRICS.map(m => [m.key, m]));
  const listed = new Set([HEAD_KEY, ...PROFILE.flatMap(g => g.keys)]);
  const others = METRICS.filter(m => !listed.has(m.key)).map(m => m.key);
  const nations = getNations();
  return profileHtml({
    groups: PROFILE.map(g => ({
      title: natT(g.title),
      rows: (g.rest ? [...g.keys, ...others] : g.keys).map(k => byKey.get(k)).filter(Boolean).map(m => row(nation, m, nations)),
    })),
    note: natT('profNote').replace('{n}', nations.length.toLocaleString(lang())),
  });
}

function row(nation, m, nations) {
  // Le aziende arrivano dopo: prima della risposta varrebbero tutte zero.
  const missing = (m.key === 'companies' && !companyCountsKnown()) || (m.key === 'compActive' && !companyActiveKnown());
  const below = missing ? null : lowerCount(m.get(nation), nations.map(m.get));
  return {
    key: m.key,
    label: natT(LONG_LABEL[m.key] || m.label),
    val: m.fmt(m.get(nation)),
    valAttr: `data-metric="${m.key}"`,
    place: below == null ? null : placeOf(below, nations.length),
    posHtml: rankHtml(nation, m.key),
    tip: below == null ? '' : natT('profTip').replace('{n}', below).replace('{t}', nations.length - 1),
  };
}

/** Aziende: arrivano dal server dopo il disegno (main.js). Si riscrivono le
 *  sole due righe, perché ridisegnare la scheda rifarebbe le sue richieste. */
export function refreshCompanyRows(host, nation) {
  const nations = getNations();
  for (const m of METRICS.filter(x => x.key === 'companies' || x.key === 'compActive')) {
    const el = host.querySelector(`[data-row="${m.key}"]`);
    if (el) el.outerHTML = profileRowHtml(row(nation, m, nations));
  }
}
