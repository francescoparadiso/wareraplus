/* ══════════════════════════════════════════════════════════════
   WarEra+ — Statistiche nazioni: le metriche, in un posto solo
   ------------------------------------------------------------------
   Panoramica, confronto 1vs2, grafici e scheda nazione parlano tutti
   degli stessi numeri. Definirli una volta qui evita che la stessa
   colonna significhi due cose diverse in due schede (è già successo
   altrove: vedi la nota su `value`/`total` in src/mu/playstyle.js).

   Ogni metrica dichiara: chiave, etichetta i18n, come si estrae da una
   nazione, come si formatta e il suo VERSO nel confronto 1 vs 2
   (`cmp`): 1 = di più è meglio (il default), -1 = di meno è meglio
   (malcontento), 0 = neutra, si mostra ma non ha un vincitore (guerre:
   averne di più non è né meglio né peggio; tasse: una scelta, non un
   punteggio).

   I dati vengono tutti da `state.nazioniGlobal`, cioè dall'unica
   country.getAllCountries che l'app fa al boot: nessuna metrica qui
   dentro costa una richiesta. L'unica eccezione (2026-11-26) è «Aziende»,
   una sola /company-count per tutte le nazioni all'apertura della vista
   (main.js), che senza server resta «—».
   ══════════════════════════════════════════════════════════════ */

import { fmtCompact, fmtFull } from '../mu/ui.js';
import { state } from '../diplomacy/state.js';
import { isRevenueEra, revenueOf } from '../diplomacy/productionHeatmap.js';
import { companyCountOf, companyCountsKnown, companyActiveOf, companyActiveKnown } from './companyCount.js';

const num = v => (Number.isFinite(v) ? v : 0);

/* Stessa scrittura per tutte le misure (2026-12-22): «1348.7» accanto a
   «6253,8» e a «142k» erano tre modi diversi nella stessa riga. Separatore
   decimale della lingua, e niente centesimi sopra il migliaio. */
export const dec = (v, d = 1) => v.toLocaleString(document.documentElement.lang || undefined,
  { minimumFractionDigits: d, maximumFractionDigits: d });
export const amount = v => fmtCompact(Math.abs(v) >= 1000 ? Math.round(v) : v);

/** Popolazione: `currentPopulation` è il dato del gioco; il censimento del
 *  server (/citizens) conta le anagrafiche vere e le due non coincidono
 *  sempre. Qui vince il gioco, il censimento resta un dato a parte nella
 *  scheda — sono due domande diverse ("quanti attivi" vs "quanti iscritti"). */
export const METRICS = [
  { key: 'pop',     label: 'citizens',    get: n => num(n.currentPopulation ?? n.rankings?.countryActivePopulation?.value), fmt: fmtCompact },
  { key: 'weekly',  label: 'weekly',      get: n => num(n.rankings?.weeklyCountryDamages?.value), fmt: fmtCompact, cls: 'wk' },
  { key: 'total',   label: 'total',       get: n => num(n.rankings?.countryDamages?.value), fmt: fmtCompact },
  { key: 'wealth',  label: 'wealth',      get: n => num(n.rankings?.countryWealth?.value ?? n.money), fmt: amount, cls: 'money' },
  { key: 'dev',     label: 'development', get: n => num(n.currentDevelopment ?? n.rankings?.countryDevelopment?.value), fmt: v => dec(v) },
  { key: 'coreDev', label: 'coreDev',     get: n => num(n.coreDevelopment), fmt: v => dec(v) },
  // WarEra+ — danno settimanale per punto di sviluppo core: quanto una
  // nazione picchia rispetto al peso che ha sul bonus d'alleanza. Per i
  // gruppi NON si somma né si media: `ratio` dice di rifare il rapporto sui
  // totali (somma danni / somma devcore), vedi nationCompare.js.
  { key: 'dmgCore', label: 'dmgPerCore',  get: n => (num(n.coreDevelopment) > 0 ? num(n.rankings?.weeklyCountryDamages?.value) / n.coreDevelopment : 0), fmt: fmtCompact, ratio: ['weekly', 'coreDev'] },
  { key: 'regions', label: 'regions',     get: n => num(n.rankings?.countryRegionDiff?.value), fmt: v => signed(v), signed: true },
  // WarEra+ (2026-11-26) — aziende che stanno nelle regioni della nazione,
  // dal censimento notturno del server (/company-count, vedi
  // companyCount.js): l'unica metrica che non viene da state.nazioniGlobal.
  // Finché il dato non è arrivato vale 0 per l'ordinamento ma si mostra «—»,
  // mai uno zero che sembri misurato.
  // `list: false` (richiesta dell'utente, stesso giorno): due colonne in più
  // allungavano troppo la tabella dell'elenco; restano in scheda e confronto.
  { key: 'companies', label: 'companies', list: false, get: n => num(companyCountOf(n._id)), fmt: v => (companyCountsKnown() ? fmtCompact(v) : '—') },
  // Attive = con almeno un dipendente in rosa (vedi companyCount.js); «—»
  // finché il server non le conta.
  { key: 'compActive', label: 'companiesActive', list: false, get: n => num(companyActiveOf(n._id)), fmt: v => (companyActiveKnown() ? fmtCompact(v) : '—') },
  { key: 'wars',    label: 'wars',       get: n => (n.warsWith?.length || 0), fmt: v => String(v), cmp: 0 },
  // WarEra+ — `n.allies` è un FOSSILE: le coppie delle alleanze bilaterali
  // congelate il 10 giugno 2026, quando il gioco è passato ai blocchi (vedi
  // server/allianceHistory.js). Qui si contano i patti difensivi di adesso,
  // dalla diplomazia della mappa già in memoria. La chiave resta 'allies'
  // per non toccare chi la legge; l'etichetta dice "patti difensivi".
  { key: 'allies',  label: 'allies',      get: n => (state.diplomacyData?.get(n._id)?.defensivePacts?.length || 0), fmt: v => String(v) },
  { key: 'taxes',   label: 'taxes',       get: n => num(avgTax(n)), fmt: v => `${dec(v)}%`, cmp: 0 },
  // `unrest` non e' una percentuale ma { bar, barMax }: quanto e' pieno il
  // serbatoio del malcontento. Qui si mostra come quota del massimo.
  { key: 'unrest',  label: 'unrest',      get: n => unrestPct(n), fmt: v => `${dec(v)}%`, cmp: -1 },
  { key: 'perCit',  label: 'perCitizen',  get: n => num(n.rankings?.weeklyCountryDamagesPerCitizen?.value), fmt: fmtCompact },
  { key: 'bounty',  label: 'bounty',      get: n => num(n.rankings?.countryBounty?.value), fmt: amount },
  // Bonus produzione dalle risorse strategiche: il gioco lo espone già in
  // due posti nella stessa risposta — `strategicResources.bonuses.
  // productionPercent` e la classifica `countryProductionBonus`. Si legge
  // il primo e si ricade sul secondo, che è lo stesso numero.
  // WarEra+ v0.27 — il bonus non esiste più: la stessa colonna (stessa
  // chiave, così confronti e dettaglio non cambiano) diventa la rendita
  // giornaliera del tesoro. Decide il dato, vedi productionHeatmap.js.
  { key: 'prod',
    get label() { return isRevenueEra() ? 'revenue' : 'production'; },
    get: n => (n.income ? revenueOf(n)?.total || 0 : num(n.strategicResources?.bonuses?.productionPercent ?? n.rankings?.countryProductionBonus?.value)),
    fmt: v => (isRevenueEra() ? amount(v) : `+${v.toFixed(0)}%`) },
];

function unrestPct(n) {
  const max = n?.unrest?.barMax;
  if (!Number.isFinite(max) || max <= 0) return 0;
  return (num(n.unrest.bar) / max) * 100;
}

/** Le tasse in WarEra sono più d'una (import/export/lavoro…): in
 *  panoramica ne serve una sola, la media di quelle dichiarate. */
function avgTax(n) {
  const t = n.taxes;
  if (!t) return 0;
  const vals = Object.values(t).filter(v => Number.isFinite(v));
  return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : 0;
}

export function signed(v) {
  if (!Number.isFinite(v) || v === 0) return '0';
  return v > 0 ? `+${v}` : String(v);
}

export function metric(key) {
  return METRICS.find(m => m.key === key) || METRICS[1];
}

export function metricValue(nation, key) {
  return metric(key).get(nation);
}

export function metricText(nation, key) {
  const m = metric(key);
  return m.fmt(m.get(nation));
}

export { fmtCompact, fmtFull };
