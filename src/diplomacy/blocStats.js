import { levelingLabel, noteOf } from '../mu/playstyle.js';
import '../styles/blocStats.css';
import { state } from './state.js';
import { worldCoreDevelopment, bonusFromShare, formatBonus, isPenalty, curveTooltip } from '../shared/allianceBonus.js';
import { trackEvent } from '../shared/analytics.js';
import { pushBack, syncBack } from '../app/backNav.js';
// withAlpha: i colori delle alleanze sono stringhe hsl(...), la vecchia
// trasparenza "colore + due cifre esa" su quelle non e' un colore valido.
import { withAlpha } from './utils.js';
// WarEra+ — la vista era solo in inglese: testi tradotti in 9 lingue da un
// dizionario locale, con il testo inglese come chiave (vedi blocStatsI18n.js).
import { bT } from './blocStatsI18n.js';
import { erT } from '../shared/economyReportI18n.js';
// WarEra+ — il Faction 1 vs 2 nello stile del versus, comune a tutti i
// confronti (vedi cmpStats più sotto).
import { vsRow, vsGroup, vsTally, vsFighter, vsHero, countUpScore, vsAfterIntro } from '../shared/versus.js';
import { animationsOn } from '../shared/motion.js';
import { ensureDailyDamage, sumCountryDamageToday, dailyDamageLabel } from '../shared/dailyDamage.js';
// WarEra+ 2026-11-08 — risorse strategiche: dal 7 novembre danno abilità a
// tutti i cittadini dell'alleanza (src/shared/strategicResources.js).
import { groupStrategic } from '../shared/strategicResources.js';
import { t as tShared } from '../shared/i18n.js';
import { ladderHtml, profileHtml, compareRow, insT, wireTabKeys } from '../shared/insHead.js';

// WarEra+ — tasto Indietro: chiude il popup in cima (prima il menu/dialogo
// del builder, poi la scheda nazione/alleanza) invece di uscire dal tool.
// Nessun dropBack nelle chiusure esistenti: `popupAperto` basta a far
// scartare il livello quando il popup sparisce per altre vie.
function popupAperto() { return !!document.querySelector('.bs-merge-overlay, .bs-popup'); }
function registraPopup() {
  pushBack('blocstats/popup', () => {
    const merge = document.querySelector('.bs-merge-overlay');
    if (merge) {
      const x = merge.querySelector('.bs-merge-close');
      if (x) x.click(); else merge.remove();
    } else {
      document.querySelectorAll('.bs-popup-overlay, .bs-popup').forEach(el => el.remove());
    }
    if (popupAperto()) registraPopup();
  }, popupAperto);
}

/* ── Helpers ── */
function fmt(n, d = 1, full = false) {
  if (n == null || isNaN(n)) return '—';
  if (full) return Math.round(n).toLocaleString();
  if (n >= 1e9) return (n / 1e9).toFixed(d) + 'B';
  if (n >= 1e6) return (n / 1e6).toFixed(d) + 'M';
  if (n >= 1e3) return (n / 1e3).toFixed(d) + 'K';
  return Math.round(n).toLocaleString();
}

/* WarEra+ 2026-11-08 — il logo dell'alleanza (`avatarUrl` di alliance.*, già
   in memoria in state.allianceMap: lo usa il pannello alleanza). Le
   alleanze del Builder, quelle fuse e i Non allineati non ne hanno: lì resta
   il pallino col colore. Se l'immagine non si carica torna il pallino. */
function blocAvatarUrl(name) {
  const info = state.externalBlocsInfo?.find(b => b.name === name);
  return info ? state.allianceMap?.get(info.id)?.avatarUrl || null : null;
}
function blocMarkHtml(bloc, size = 18) {
  const url = bloc && !bloc.isMerged ? blocAvatarUrl(bloc.name) : null;
  const dot = `<div class="bs-dot" style="background:${bloc?.color};${size > 18 ? `width:${size * 0.6}px;height:${size * 0.6}px;` : ''}${url ? 'display:none;' : ''}"></div>`;
  if (!url) return dot;
  return `<img class="bs-bavatar" src="${escapeHtml(url)}" alt="" style="width:${size}px;height:${size}px;box-shadow:0 0 0 2px ${bloc.color}" onerror="this.style.display='none';this.nextElementSibling.style.display='block'">${dot}`;
}

function flagImg(code, h = '14px') {
  if (!code) return '';
  return `<img src="https://media.warera.io/images/flags/${code.toLowerCase()}.svg?v=16" style="height:${h};width:auto;border-radius:2px;vertical-align:middle;flex-shrink:0;" onerror="this.style.display='none'">`;
}

/* ── State ── */
let allStats = [], currentTab = 'factions', faction1Blocs = [], faction2Blocs = [];
// Ordinamento della tabella riassuntiva delle alleanze (tab "Alliance
// Overview"). Vive qui e non nel DOM perche' deve sopravvivere ai buildUI()
// che ridisegnano tutto dopo un drag&drop.
let tableSort = { key: 'totalDmg', dir: -1 };
// Conteggi guerra/economia per nazione (/mu-playstyle-by-country del server
// di cache). Scaricati una volta per sessione, poi la tabella si ridisegna.
// null = non ancora arrivati (colonne con trattino), {} = server non
// disponibile.
let psByCountry = null;
const manualAssign = new Map();       // nationId → target bloc name (original)
/* Nazioni tolte a mano dalla loro alleanza. Serve una lista a parte perché
   togliere la riassegnazione manuale non basta: l'appartenenza di una
   nazione a un'alleanza VERA arriva da state.blocColorMap, quindi al primo
   ricalcolo la nazione rientrerebbe da dove l'hai tolta. Chi sta qui non
   entra in nessun blocco e finisce fra gli Unaligned — da lì si trascina
   dove si vuole, e riassegnarla la toglie da questa lista. */
const removedNations = new Set();
const mergedBlocs = new Map();        // mergeId → { displayName: string, originals: [string] }
/* Alleanze inventate nel builder: nome → colore. Non esistono in gioco, non
   hanno membri finché non ci si trascina dentro una nazione — e proprio per
   questo vanno tenute qui: un blocco senza membri non comparirebbe mai da
   solo in blocMembers, che si popola dalle nazioni. */
const customBlocs = new Map();
let customCounter = 0;
/* ══════════════════════════════════════════════════════════════
   WarEra+ — Alleanze cancellate e vista del builder
   ------------------------------------------------------------------
   `dissolvedBlocs` tiene i nomi delle alleanze cancellate DENTRO il
   builder. Le alleanze vere arrivano da state.blocColorMap, che e' dato
   di gioco condiviso con la mappa e non va toccato: cancellarne una qui
   vuol dire saltarla in computeBlocStats, cosi' i suoi membri ricadono
   negli Unaligned. Il nome resta elencato con un ↩ accanto, altrimenti
   l'unico modo di tornare indietro sarebbe il reset globale, che butta
   via anche tutto il resto del lavoro.

   `builderView` e' la vista scelta: 'cards' (le schede trascinabili) o
   'table' (una riga per alleanza, ordinabile). La tabella non e' una
   vista di sola lettura — le pastiglie nazione sono le stesse e ogni
   riga e' un bersaglio del drop, che e' il punto del builder.
   ══════════════════════════════════════════════════════════════ */
const dissolvedBlocs = new Set();
let builderView = 'cards';
/* ══════════════════════════════════════════════════════════════
   WarEra+ — Un ordinamento solo, per schede e tabella
   ------------------------------------------------------------------
   `builderSort` ordinava solo la tabella; le schede erano inchiodate al
   danno settimanale, cioe' al numero che cambia ad OGNI tick di
   battaglia: l'alleanza su cui stavi lavorando scivolava via da sola,
   senza che tu avessi toccato nulla. Ora le due viste leggono la stessa
   chiave, scelta dal selettore nella barra del builder (e dalle
   intestazioni della tabella, che restano cliccabili e tengono il
   selettore sincronizzato).

   Il default e' la quota di sviluppo core: e' il numero che si muove di
   meno fra quelli disponibili, quindi l'elenco sta fermo mentre si
   trascina. Chi vuole un ordine che non si muove affatto ha il nome — e
   le appuntature (📌) restano sopra qualunque ordinamento.

   `text: true` = confronto alfabetico crescente al primo colpo; tutto il
   resto e' numerico decrescente. `get` puo' tornare null (il bonus non
   esiste per gli Unaligned): quelli finiscono in coda, mai in mezzo ai
   numeri veri.
   ══════════════════════════════════════════════════════════════ */
let builderSort = { key: 'share', dir: -1 };
const BUILDER_SORTS = [
  { key: 'name',    label: 'Name',              get: b => b.name.toLowerCase(), text: true },
  { key: 'count',   label: 'Nations',           get: b => b.countryCount },
  { key: 'share',   label: '% world core',      get: b => (b.bonus ? b.bonus.share : null) },
  { key: 'bonus',   label: 'Damage bonus',      get: b => (b.isUnaligned || !b.bonus ? null : b.bonus.bonus) },
  { key: 'dmg',     label: 'Weekly damage',     get: b => b.totalDmg },
  { key: 'totdmg',  label: 'Total damage',      get: b => b.totalAbsoluteDmg },
  { key: 'pop',     label: 'Population',        get: b => b.totalPop },
  { key: 'money',   label: 'Wealth',            get: b => b.totalMoney },
  { key: 'dpc',     label: 'Wk damage/citizen', get: b => b.dpc },
  { key: 'dpd',     label: 'Dmg / Core Dev',    get: b => b.dpd },
  { key: 'wars',    label: 'Wars',              get: b => b.totalWars },
  { key: 'regdiff', label: 'Regions +/-',       get: b => b.totalRegDiff },
];

function builderSortDef(key = builderSort.key) {
  return BUILDER_SORTS.find(x => x.key === key) || BUILDER_SORTS.find(x => x.key === 'share');
}

function sortValue(bloc, key) {
  return builderSortDef(key).get(bloc);
}

/* L'ordinamento in vigore, applicato a un elenco di alleanze. Non tocca
   `allStats` (che resta nell'ordine di calcolo): torna sempre una copia. */
function sortBlocs(rows) {
  const s = builderSortDef();
  const dir = builderSort.dir;
  return rows.slice().sort((x, y) => {
    if (s.text) return dir * String(s.get(x)).localeCompare(String(s.get(y)), undefined, { sensitivity: 'base' });
    const a = s.get(x) == null ? -Infinity : s.get(x);
    const c = s.get(y) == null ? -Infinity : s.get(y);
    return a === c ? 0 : dir * (a - c);
  });
}
/* ══════════════════════════════════════════════════════════════
   WarEra+ — Alleanze appuntate
   ------------------------------------------------------------------
   Il builder si legge SEMPRE ordinato per un numero (le schede per danno
   settimanale, la tabella per la colonna scelta), e i numeri cambiano ad
   ogni pastiglia trascinata: l'alleanza su cui stai lavorando scivola via
   proprio mentre la stai riempiendo, e il drop successivo va cercato di
   nuovo scorrendo. Chi e' appuntato viene portato in cima e li' RESTA,
   qualunque cosa facciano i suoi numeri.

   Solo l'ordine cambia: nessun calcolo, nessun totale, nessuna
   classifica dipendono da questo insieme — e' un fatto di lettura.
   Fra gli appuntati l'ordinamento in vigore vale ancora, cosi' due
   alleanze appuntate restano confrontabili fra loro.

   La chiave e' `bloc.id` come per tutte le altre azioni del builder
   (drop, fusione, cancellazione), non il nome: sulle fusioni il nome
   e' composto e cambia, l'id no. Sciogliere una fusione fa quindi
   cadere il suo pin, ed e' giusto: quell'alleanza li' non esiste piu'.
   ══════════════════════════════════════════════════════════════ */
const pinnedBlocs = new Set();
const CUSTOM_COLORS = ['#58a6ff', '#f778ba', '#3fb950', '#e3b341', '#a371f7', '#f0883e'];
const blocColors = new Map();         // blocName → color
let mergeCounter = 0;
let dragData = null;
let eventsAttached = false;
// Ricerca tracciata una volta sola PER APERTURA del pannello (non per ogni
// carattere digitato, che sarebbe rumore): azzerato in renderBlocStats,
// cioè al vero punto di ingresso "il pannello si apre da capo".
let searchTracked = false;

/* ══════════════════════════════════════════════════════════════
   WarEra+ — Il lavoro fatto nel builder sopravvive al reload
   ------------------------------------------------------------------
   Fusioni, riassegnazioni di nazioni e alleanze inventate vivevano solo
   in memoria: bastava un F5 (o riaprire il tool il giorno dopo) per
   perdere tutto. Qui le tre mappe vengono serializzate in localStorage e
   rilette all'avvio del modulo — PRIMA che computeBlocStats() giri, che
   è chi le legge per costruire i blocchi.

   È una preferenza dell'utente, non un dato di gioco: sta in
   localStorage senza scadenza e non passa mai dal server. La chiave è
   versionata, così un cambio di formato non fa esplodere i salvataggi
   vecchi — semplicemente li ignora.

   Il salvataggio è agganciato a buildUI(), cioè all'unico punto da cui
   passa OGNI modifica del builder (drag&drop, merge, split, nuova
   alleanza, reset): niente chiamate sparse da ricordarsi di aggiungere
   quando si aggiunge un'interazione nuova.
   ══════════════════════════════════════════════════════════════ */
const BUILDER_KEY = 'we_bloc_builder_v1';

function persistBuilder() {
  try {
    const empty = !manualAssign.size && !mergedBlocs.size && !customBlocs.size
      && !dissolvedBlocs.size && !removedNations.size && !pinnedBlocs.size
      && builderView === 'cards'
      && builderSort.key === 'share' && builderSort.dir === -1;
    if (empty) { localStorage.removeItem(BUILDER_KEY); return; }
    localStorage.setItem(BUILDER_KEY, JSON.stringify({
      manualAssign: [...manualAssign],
      mergedBlocs: [...mergedBlocs],
      customBlocs: [...customBlocs],
      dissolvedBlocs: [...dissolvedBlocs],
      removedNations: [...removedNations],
      pinnedBlocs: [...pinnedBlocs],
      builderView,
      builderSort,
      customCounter,
      mergeCounter,
    }));
  } catch (e) {
    // Quota piena o storage negato (navigazione privata): il builder
    // continua a funzionare, semplicemente non si ricorda nulla.
    console.warn('[blocStats] salvataggio builder non riuscito:', e?.message);
  }
}

function restoreBuilder() {
  let raw;
  try { raw = localStorage.getItem(BUILDER_KEY); } catch { return; }
  if (!raw) return;
  try {
    const d = JSON.parse(raw);
    for (const [k, v] of d.manualAssign || []) manualAssign.set(k, v);
    for (const [k, v] of d.mergedBlocs || []) {
      // Scarta le voci malformate invece di propagarle dentro
      // computeBlocStats, dove romperebbero il rendering.
      if (v && Array.isArray(v.originals)) mergedBlocs.set(k, v);
    }
    for (const [k, v] of d.customBlocs || []) customBlocs.set(k, v);
    for (const n of d.dissolvedBlocs || []) dissolvedBlocs.add(n);
    for (const id of d.removedNations || []) removedNations.add(id);
    for (const id of d.pinnedBlocs || []) pinnedBlocs.add(id);
    if (d.builderView === 'table' || d.builderView === 'cards') builderView = d.builderView;
    // Chiave sconosciuta (salvataggio scritto da una versione con altri
    // criteri): si ignora e resta il default, invece di ordinare per nulla.
    if (d.builderSort && BUILDER_SORTS.some(x => x.key === d.builderSort.key)) {
      builderSort = { key: d.builderSort.key, dir: d.builderSort.dir === 1 ? 1 : -1 };
    }
    customCounter = Number(d.customCounter) || 0;
    mergeCounter = Number(d.mergeCounter) || 0;
  } catch (e) {
    console.warn('[blocStats] salvataggio builder illeggibile, ignorato:', e?.message);
  }
}

// Al caricamento del modulo: computeBlocStats() può essere chiamata subito
// dopo l'import (vedi il click su #bloc-stats-btn in main.js) e deve già
// vedere le fusioni salvate.
restoreBuilder();

/* ── Compute Stats ── */
export function computeBlocStats() {
  blocColors.clear();
  state.externalBlocsInfo.forEach(b => blocColors.set(b.name, b.color));
  blocColors.set('🌐 Unaligned', 'var(--wp-ov-text-dim)');

  const blocMembers = new Map();
  // Le alleanze cancellate nel builder non entrano: senza la loro voce in
  // blocMembers i membri non finiscono in alignedIds e ricadono da soli
  // negli Unaligned, che e' esattamente il senso di "cancellala".
  state.externalBlocsInfo.forEach(b => {
    if (!dissolvedBlocs.has(b.name)) blocMembers.set(b.name, new Set());
  });

  // Le alleanze inventate entrano qui a mano, con un insieme vuoto: senza
  // questo passaggio una nuova alleanza sparirebbe fino al primo membro.
  for (const [name, color] of customBlocs) {
    blocColors.set(name, color);
    if (!blocMembers.has(name)) blocMembers.set(name, new Set());
  }

  for (const [cid, color] of state.blocColorMap) {
    const bloc = state.externalBlocsInfo.find(x => x.color === color);
    if (bloc && !dissolvedBlocs.has(bloc.name) && !removedNations.has(cid) && !manualAssign.has(cid)) {
      blocMembers.get(bloc.name).add(cid);
    }
  }

  for (const [cid, bname] of manualAssign) {
    // Una riassegnazione verso un'alleanza cancellata non deve farla
    // resuscitare: la nazione resta senza blocco, cioe' Unaligned.
    if (dissolvedBlocs.has(bname)) continue;
    if (!blocMembers.has(bname)) blocMembers.set(bname, new Set());
    blocMembers.get(bname).add(cid);
  }

  const alignedIds = new Set();
  for (const [, ids] of blocMembers) ids.forEach(id => alignedIds.add(id));

  const unalignedIds = new Set();
  for (const [cid] of state.nationMap) {
    if (!alignedIds.has(cid)) unalignedIds.add(cid);
  }
  blocMembers.set('unaligned', unalignedIds);

  const stats = [];
  const processedNames = new Set();

  for (const [mergeId, mergeData] of mergedBlocs) {
    const { displayName, originals } = mergeData;
    const combined = new Set();
    originals.forEach(name => {
      if (blocMembers.has(name)) blocMembers.get(name).forEach(id => combined.add(id));
      processedNames.add(name);
    });
    const color = blocColors.get(originals[0]) || '#555';
    stats.push(buildBlocStat(displayName, mergeId, combined, color, true));
  }

  for (const [bname, ids] of blocMembers) {
    if (processedNames.has(bname)) continue;
    // WarEra+: il nome degli Unaligned e' tradotto solo in mostra; l'id resta
    // 'unaligned' e il colore si cerca sulla chiave fissa.
    const isUnaligned = (bname === 'unaligned');
    const displayName = isUnaligned ? '🌐 ' + bT('Unaligned') : bname;
    stats.push(buildBlocStat(displayName, bname, ids, blocColors.get(isUnaligned ? '🌐 Unaligned' : displayName) || '#555', false, isUnaligned));
  }

  // Potatura delle appuntature rimaste orfane. Un'alleanza appuntata può
  // sparire in quattro modi (cancellata, fusa dentro un'altra, una fusione
  // sciolta, un'alleanza inventata rimossa) e inseguire ognuno di quei punti
  // sarebbe una lista da tenere allineata a mano: si guarda invece qui, che
  // è l'unico posto dove l'elenco vero viene ricostruito. Senza, l'id morto
  // resterebbe in localStorage per sempre — e i contatori delle fusioni si
  // azzerano al reset, quindi un giorno potrebbe tornare a combaciare con
  // un'alleanza diversa e appuntarla da sola.
  //
  // ⚠️ SOLO a mondo caricato. `stats` contiene sempre almeno gli Unaligned,
  // quindi non è vuota nemmeno quando l'elenco delle alleanze non è (ancora)
  // arrivato — e in quel caso potare vorrebbe dire cancellare TUTTE le
  // appuntature dell'utente per un CSV che non ha risposto, senza modo di
  // tornare indietro. Visto succedere in prova. Un id morto che sopravvive
  // un giro in più non fa danno: non combacia con niente e nessuno lo legge.
  const aligned = stats.filter(b => !b.isUnaligned);
  if (aligned.length) {
    const live = new Set(aligned.map(b => b.id));
    for (const id of pinnedBlocs) if (!live.has(id)) pinnedBlocs.delete(id);
  }

  return stats.sort((a, b) => b.totalDmg - a.totalDmg);
}

/* Saldo regioni: il segno va sempre scritto, "29" da solo non dice se
   quella nazione ha conquistato o perso. null/undefined = dato assente. */
function signed(v) {
  if (v == null) return '—';
  return v > 0 ? `+${v}` : String(v);
}
function regDiffColor(v) {
  if (!v) return 'var(--wp-ov-text-dim)';
  return v > 0 ? 'var(--ins-eco)' : 'var(--ins-down)';
}

function buildMember(cid) {
  const n = state.nationMap.get(cid);
  if (!n) return null;
  return {
    id: cid, name: n.name, code: n.code || '',
    pop:   n?.rankings?.countryActivePopulation?.value || 0,
    dmg:   n?.rankings?.weeklyCountryDamages?.value || 0,
    totalDmg: n?.rankings?.countryDamages?.value || 0,
    money: n?.rankings?.countryWealth?.value ?? n.money ?? 0,
    dev:   n?.rankings?.countryDevelopment?.value || 0,
    bounty: n?.rankings?.countryBounty?.value || 0,
    dpc:   n?.rankings?.weeklyCountryDamagesPerCitizen?.value || 0,
    // Saldo regioni (attuali - iniziali), gia' nell'oggetto nazione.
    regDiff: n?.rankings?.countryRegionDiff?.value || 0,
    // Sviluppo "core": base del bonus danno d'alleanza, diverso da `dev`
    // (rankings.countryDevelopment) che e' lo sviluppo corrente.
    core: n?.coreDevelopment || 0,
    // WarEra+ — danno settimanale per punto di sviluppo core (0 se manca).
    dpd: n?.coreDevelopment > 0 ? (n?.rankings?.weeklyCountryDamages?.value || 0) / n.coreDevelopment : 0,
    wars:  n?.warsWith?.length || 0,
    // WarEra+ — `allies` e `swornEnemies` della nazione NON sono dati di
    // oggi. `allies` e' un fossile: le coppie delle alleanze bilaterali
    // congelate il 10 giugno 2026, quando il gioco e' passato alle alleanze a
    // blocco (vedi server/allianceHistory.js); `swornEnemies` non esiste
    // proprio, e dava sempre zero. Si leggono dalla diplomazia della mappa
    // (countryDiplomacy, gia' in memoria): patti difensivi e nemico giurato
    // di adesso. Il campo resta `allies` per non toccare chi lo legge, ma
    // conta i PATTI e ovunque si chiama cosi'.
    sworn: state.diplomacyData?.get(cid)?.swornEnemy ? 1 : 0,
    allies: state.diplomacyData?.get(cid)?.defensivePacts?.length || 0,
  };
}

function blocDamageBonus(totalCore) {
  const world = worldCoreDevelopment(state.nazioniGlobal);
  if (!world) return null;
  const share = (totalCore / world) * 100;
  return { core: totalCore, world, share, bonus: bonusFromShare(share) };
}

function buildBlocStat(displayName, internalId, idSet, color, isMerged = false, isUnaligned = false) {
  let totalPop = 0, totalDmg = 0, totalMoney = 0, totalWars = 0, totalSworn = 0, totalAllies = 0, totalAbsoluteDmg = 0;
  let totalBounty = 0, totalDev = 0, totalRegDiff = 0, totalCore = 0;
  const members = [];
  idSet.forEach(cid => {
    const m = buildMember(cid); if (!m) return;
    totalPop += m.pop; totalDmg += m.dmg; totalMoney += m.money;
    totalWars += m.wars; totalSworn += m.sworn; totalAllies += m.allies;
    totalAbsoluteDmg += m.totalDmg; totalBounty += m.bounty; totalDev += m.dev;
    totalRegDiff += m.regDiff;
    totalCore += m.core;
    members.push(m);
  });
  const countryCount = members.length;
  return {
    id: internalId,
    name: displayName,
    color, isMerged, isUnaligned,
    members: members.sort((a, b) => b.dmg - a.dmg),
    countryCount,
    totalPop, totalDmg, totalMoney, totalWars, totalSworn, totalAllies, totalAbsoluteDmg,
    totalBounty, totalDev,
    // Espansione netta del blocco: somma dei saldi regioni dei membri.
    // Positiva = l'alleanza ha guadagnato territorio da inizio partita.
    totalRegDiff,
    totalCore,
    // Bonus danno d'alleanza ricalcolato come in gioco (vedi
    // src/shared/allianceBonus.js). Per i blocchi FUSI in Alliance Builder
    // non e' un dato di gioco ma la simulazione del bonus che avrebbero
    // una volta uniti — che e' esattamente la domanda del builder.
    bonus: blocDamageBonus(totalCore),
    // Bonus di abilità dalle risorse strategiche dei membri (2026-11-08): per
    // i blocchi fusi del Builder è di nuovo la simulazione dell'unione.
    strategic: isUnaligned ? null : groupStrategic(members.map(m => state.nationMap.get(m.id))),
    // Derivate: sviluppo medio e danno settimanale per cittadino dell'alleanza.
    avgDev: countryCount ? totalDev / countryCount : 0,
    dpc: totalPop ? totalDmg / totalPop : 0,
    // Rapporto sui TOTALI (danno / devcore dell'alleanza), non media dei rapporti.
    dpd: totalCore ? totalDmg / totalCore : 0,
  };
}

/* ── Entry ── */
// WarEra+ — cambio lingua a vista aperta: si ridisegna la scheda attiva
// (le altre viste fanno lo stesso con wareraplus:langchange). Un popup
// aperto si chiude: ridisegnarlo a metà confronto non varrebbe la pena.
let _langHooked = false;
function hookLang() {
  if (_langHooked) return;
  _langHooked = true;
  window.addEventListener('wareraplus:langchange', () => {
    if (!document.getElementById('bloc-stats-content')?.isConnected || !allStats.length) return;
    document.querySelectorAll('.bs-popup-overlay, .bs-popup, .bs-merge-overlay').forEach(el => el.remove());
    allStats = computeBlocStats();   // il nome degli Unaligned e' tradotto
    buildUI();
  });
}

export function renderBlocStats(stats) {
  hookLang();
  const c = document.getElementById('bloc-stats-content');
  if (!c) return;
  if (!stats.length) { c.innerHTML = '<p style="text-align:center;color:var(--wp-ov-text-dim);padding:40px;">' + bT('No data.') + '</p>'; return; }
  allStats = stats;
  attachFitListener();
  if (!eventsAttached) { attachEvents(c); eventsAttached = true; }
  searchTracked = false;
  ensurePlaystyleData();
  ensureDailyDamageBand();
  buildUI();
}

/* ── Popup Nazione ── */
function showPopup(nationId) {
  const nation = state.nationMap.get(nationId);
  if (!nation) return;

  let blocDmg = 0, blocAbsDmg = 0, blocName = bT('Unknown'), blocSize = 0;
  for (const b of allStats) {
    if (b.members.some(m => m.id === nationId)) {
      blocDmg = b.totalDmg; blocAbsDmg = b.totalAbsoluteDmg;
      blocName = b.name; blocSize = b.countryCount; break;
    }
  }

  const nationDmg = nation?.rankings?.weeklyCountryDamages?.value || 0;
  const nationRegDiff = nation?.rankings?.countryRegionDiff?.value;
  const nationAbsDmg = nation?.rankings?.countryDamages?.value || 0;
  const pct = blocDmg > 0 ? (nationDmg / blocDmg * 100).toFixed(1) : '0.0';
  const pctAbs = blocAbsDmg > 0 ? (nationAbsDmg / blocAbsDmg * 100).toFixed(1) : '0.0';

  document.querySelectorAll('.bs-popup-overlay, .bs-popup').forEach(el => el.remove());

  const overlay = document.createElement('div');
  overlay.className = 'bs-popup-overlay';
  overlay.onclick = () => { overlay.remove(); document.querySelector('.bs-popup')?.remove(); };

  const popup = document.createElement('div');
  popup.className = 'bs-popup nation-popup';
  popup.innerHTML = `
    <div class="bs-popup-close">✕</div>
    <div class="bs-popup-header">
      ${flagImg(nation.code, '32px')}
      <div style="flex:1">
        <div style="font-weight:700;font-size:20px">${nation.name}</div>
        <div style="font-size:12px;color:var(--wp-ov-text-dim)">${blocName} · ${bT('{n} nations', { n: blocSize })} · ${nation.code?.toUpperCase() || ''}</div>
      </div>
    </div>
    <div class="bs-popup-grid">
      <div class="bs-popup-item">${bT('Population')} <span>${fmt(nation.rankings?.countryActivePopulation?.value)}</span></div>
      <div class="bs-popup-item">${bT('Wealth')} <span>${fmt(nation.rankings?.countryWealth?.value ?? nation.money)}</span></div>
      <div class="bs-popup-item">${bT('Weekly Damage')} <span style="color:var(--wp-ov-text)">${fmt(nationDmg)}</span></div>
      <div class="bs-popup-item">${bT('Total Damage')} <span style="color:var(--wp-ov-text)">${fmt(nationAbsDmg)}</span></div>
      <div class="bs-popup-item">${bT('Active Wars')} <span style="color:var(--wp-ov-text)">${nation.warsWith?.length || 0}</span></div>
      <div class="bs-popup-item">${bT('Defensive Pacts')} <span style="color:var(--wp-ov-text)">${state.diplomacyData?.get(nationId)?.defensivePacts?.length || 0}</span></div>
      <div class="bs-popup-item">${bT('Development')} <span>${nation.rankings?.countryDevelopment?.value?.toFixed(1) ?? '—'}</span></div>
      <div class="bs-popup-item">${bT('Expansion')} <span style="color:${regDiffColor(nationRegDiff)}">${signed(nationRegDiff)}</span></div>
      <div class="bs-popup-percent"> ${bT('{pct}% of {bloc} Weekly Damage · {pctAbs}% Total Damage', { pct, bloc: blocName, pctAbs })}</div>
    </div>
  `;

  popup.querySelector('.bs-popup-close').onclick = () => { overlay.remove(); popup.remove(); };
  document.body.appendChild(overlay);
  document.body.appendChild(popup);
  registraPopup(); // WarEra+: Indietro lo chiude (app/backNav.js)
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — sezioni chiudibili del popup alleanza
   ------------------------------------------------------------------
   Segnalato (2026-10-14): con riquadri, mobilitazione e i due grafici del
   danno, la tabella delle nazioni in fondo restava alta pochi pixel e
   scorreva dentro di sé. Ora ogni blocco ha un'intestazione che lo chiude,
   la tabella non ha più uno scroll suo (scorre tutto il popup, con le
   intestazioni delle colonne attaccate in cima) e quello che chiudi resta
   chiuso anche per le prossime alleanze (localStorage, solo comodità: se
   lo storage manca si riparte tutto aperto). Una sezione senza contenuto
   (mobilitazione non ancora arrivata, grafici riservati ai governi) non
   compare affatto: vedi `.bs-sec:has(...)` nello stile.
   ══════════════════════════════════════════════════════════════ */
const SEC_KEY = 'we_bs_popup_closed';

function closedSections() {
  try { return new Set(JSON.parse(localStorage.getItem(SEC_KEY) || '[]')); }
  catch { return new Set(); }
}

function secHtml(id, title, body, closed, bodyId = '') {
  const isClosed = closed.has(id);
  return `<section class="bs-sec${isClosed ? ' bs-sec-closed' : ''}" data-sec="${id}">
    <button type="button" class="bs-sec-head" aria-expanded="${!isClosed}">
      <span class="bs-sec-title">${title}</span><span class="bs-sec-chev" aria-hidden="true">▾</span>
    </button>
    <div class="bs-sec-body"${bodyId ? ` id="${bodyId}"` : ''}>${body}</div>
  </section>`;
}

/** `onOpen`: { idSezione: funzione } chiamata quando quella sezione si riapre. */
function wireSections(root, onOpen = {}) {
  root.querySelectorAll('.bs-sec-head').forEach(btn => btn.addEventListener('click', () => {
    const sec = btn.closest('.bs-sec');
    const id = sec.dataset.sec;
    const nowClosed = sec.classList.toggle('bs-sec-closed');
    btn.setAttribute('aria-expanded', String(!nowClosed));
    const set = closedSections();
    if (nowClosed) set.add(id); else set.delete(id);
    try { localStorage.setItem(SEC_KEY, JSON.stringify([...set])); } catch { /* storage negato */ }
    if (!nowClosed) onOpen[id]?.();
  }));
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — La scheda di un'alleanza è una PAGINA, non un popup
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-10-29): «dopo un click su alleanza mi aprisse
   una pagina nuova come nelle stats nazionali e non una in sovrimpressione».
   Come la scheda nazione di Statistiche nazioni: sostituisce il contenuto di
   `#bloc-stats-content`, con "← Torna alle alleanze" in cima, e anche
   Indietro del browser fa lo stesso ('blocstats/detail', app/backNav.js).

   `detailBlocId` è lo stato: buildUI() disegna la pagina finché è
   impostato, quindi un cambio lingua o un ridisegno la lasciano dov'è. Le
   schede (Overview, Builder, 1 vs 2, Wars) e il loro stato restano intatti
   sotto: tornando indietro si ritrova la tabella dov'era, anche come
   scroll (`listScroll`). Le sezioni sono le stesse del vecchio popup, più
   "Giocatori nel tempo" (guerra / economia sommati sulle nazioni membre).
   ══════════════════════════════════════════════════════════════ */
let detailBlocId = null;
let listScroll = 0;

function openBlocDetail(blocId) {
  if (!allStats.some(b => b.name === blocId || b.id === blocId)) return;
  const page = document.getElementById('bloc-stats-page');
  listScroll = page?.scrollTop || 0;
  detailBlocId = blocId;
  syncBack('blocstats/detail', true, () => closeBlocDetail(), () => !!detailBlocId);
  buildUI();
  if (page) page.scrollTop = 0;
}

function closeBlocDetail() {
  if (!detailBlocId) return;
  detailBlocId = null;
  syncBack('blocstats/detail', false);
  buildUI();
  const page = document.getElementById('bloc-stats-page');
  if (page) page.scrollTop = listScroll;
}

/* La testata (src/shared/insHead.js): l'alleanza nella classifica del danno
   settimanale, le altre misure su un asse contro tutte le alleanze. I Non
   allineati non sono un'alleanza: non entrano nel confronto delle altre. */
function detailHeadHtml(bloc) {
  const blocs = allStats.filter(b => !b.isUnaligned || b === bloc);
  const per = (b, v) => (b.countryCount ? v / b.countryCount : 0);
  const row = (key, label, get, show = fmt, extra = {}) => compareRow({
    key, label: bT(label), val: show(get(bloc)), v: get(bloc), all: blocs.map(get).filter(v => v != null), ...extra,
  });
  const bonus = (b) => (b.isUnaligned || !b.bonus ? null : b.bonus.bonus);
  const share = (b) => (b.isUnaligned || !b.bonus ? null : b.bonus.share);
  const orDash = (f) => (v) => (v == null ? '—' : f(v));
  const day = dailyBaseline ? sumCountryDamageToday(bloc.members.map(m => ({
    _id: m.id, rankings: { weeklyCountryDamages: { value: m.dmg } } }))) : 0;

  const ladder = ladderHtml({
    caption: bT('Weekly Damage'), id: bloc.id, attr: 'data-bloc-near', fmt, fmtGap: fmt,
    items: blocs.slice().sort((a, b) => b.totalDmg - a.totalDmg).map(b => ({ id: b.id, name: b.name, v: b.totalDmg, bloc: b })),
    imgHtml: (x, cls) => {
      const url = x.bloc.isMerged ? null : blocAvatarUrl(x.name);
      return url
        ? `<img class="${cls} ins-round" src="${escapeHtml(url)}" alt="" onerror="this.style.visibility='hidden'">`
        : `<span class="${cls} ins-swatch" style="--c:${x.bloc.color}"></span>`;
    },
    me: {
      subHtml: day ? `${dailyDamageLabel(tShared)} <strong>${fmt(day)}</strong>` : '',
      factsHtml: `<span>${bT('{n} nations', { n: bloc.countryCount })}</span>${bloc.isMerged ? `<span>${bT('MERGED')}</span>` : ''}`,
    },
  });
  const profile = profileHtml({
    groups: [{ rows: [
      row('total', 'Total Damage', b => b.totalAbsoluteDmg),
      row('avgDmg', 'Avg Dmg/Nation', b => per(b, b.totalDmg)),
      row('dpd', 'Dmg / Core Dev', b => (b.totalCore ? b.dpd : null), orDash(fmt), { tipExtra: bT('Weekly damage per point of core development') }),
      row('bonus', 'Damage Bonus', bonus, orDash(formatBonus), { tipExtra: bonus(bloc) == null ? '' : curveTooltip() }),
      row('share', 'Core Dev Share', share, orDash(v => v.toFixed(2) + '%')),
      row('pop', 'Population', b => b.totalPop),
      row('avgPop', 'Avg Pop/Nation', b => per(b, b.totalPop)),
      row('money', 'Wealth', b => b.totalMoney),
      row('wars', 'Active Wars', b => b.totalWars),
      row('pacts', 'Defensive Pacts', b => b.totalAllies),
    ] }],
    note: insT('note', { n: blocs.length }),
  });
  return `<div class="ins-top">${ladder}${profile}</div>`;
}

/** Disegna la pagina dell'alleanza in `#bloc-stats-content`. Ritorna false
 *  se l'alleanza non esiste più (fusa, cancellata): buildUI torna alla lista. */
function renderBlocDetail() {
  const c = document.getElementById('bloc-stats-content');
  const bloc = allStats.find(b => b.name === detailBlocId || b.id === detailBlocId);
  if (!c || !bloc) return false;

  let sortKey = 'dmg';
  let sortDir = 1; // -1 = decrescente (default: più alto prima)

  // WarEra+ — mobilitazione: quota di giocatori con build da guerra, per
  // nazione (colonna "War %") e per l'alleanza intera (barra in alto). Stesso
  // dato della tabella e del pannello alleanza, gia' scaricato: zero fetch.
  const warPct = (id) => {
    const ps = psByCountry?.[id];
    return ps?.known ? (ps.war / ps.known) * 100 : null;
  };
  const conQuote = () => bloc.members.forEach(m => { m.warPct = warPct(m.id); });
  conQuote();

  // Una riga per nazione, tutte le misure in colonna. Prima se ne vedeva una
  // alla volta con una barra, e i titoli delle altre stavano sopra i vuoti.
  const COLS = [
    { key: 'dmg', label: 'Wk Dmg' }, { key: 'totalDmg', label: 'Total Dmg' }, { key: 'money', label: 'Wealth' },
    { key: 'pop', label: 'Pop' }, { key: 'dpd', label: 'Dmg/Core', tip: 'Weekly damage per point of core development' },
    { key: 'wars', label: 'Wars' }, { key: 'warPct', label: 'War %', tip: 'Share of players with a war build' },
  ];
  function nationsTable(key, dir) {
    const sorted = [...bloc.members].sort((a, b) => {
      // null (build ignota) sempre in fondo, in entrambe le direzioni.
      if (a[key] == null && b[key] != null) return 1;
      if (b[key] == null && a[key] != null) return -1;
      return dir * ((b[key] || 0) - (a[key] || 0));
    });
    const maxDmg = Math.max(...sorted.map(m => m.dmg || 0), 1);
    const cell = (m, k) => (k === 'warPct' ? (m.warPct == null ? '—' : m.warPct.toFixed(0) + '%') : fmt(m[k]));
    const head = COLS.map(c => `<th aria-sort="${key === c.key ? (dir === 1 ? 'descending' : 'ascending') : 'none'}"${c.key === 'dmg' ? ' colspan="2"' : ''}>
      <button type="button" class="bs-nth${key === c.key ? ' active' : ''}" data-key="${c.key}"${c.tip ? ` title="${bT(c.tip)}"` : ''}>${bT(c.label)}${key === c.key ? (dir === 1 ? ' ▾' : ' ▴') : ''}</button></th>`).join('');
    return `<table class="bs-ntbl">
      <thead><tr><th class="left">${bT('Nation')}</th>${head}</tr></thead>
      <tbody>${sorted.map(m => `<tr>
        <td class="left"><span class="bs-nname">${flagImg(m.code, '16px')}<span>${escapeHtml(m.name)}</span></span></td>
        ${COLS.map(c => `<td${key === c.key ? ' class="on"' : ''}>${cell(m, c.key)}</td>${c.key === 'dmg'
          ? `<td class="bs-nshare"><i style="width:${((m.dmg || 0) / maxDmg) * 100}%"></i><span>${bloc.totalDmg > 0 ? (m.dmg / bloc.totalDmg * 100).toFixed(1) : '0.0'}%</span></td>` : ''}`).join('')}
      </tr>`).join('')}</tbody>
    </table>`;
  }

  const closed = closedSections();
  c.innerHTML = `<div class="bsw bs-detail">
    <div class="ins-topline"><button type="button" class="ins-link" id="bs-detail-back"><span aria-hidden="true">←</span> ${bT('Back to alliances')}</button></div>
    ${detailHeadHtml(bloc)}
    ${(() => { try { return secHtml('bonuses', bT('Alliance bonuses'), bonusSectionHtml(bloc), closed); } catch (err) { console.warn('WarEra+ bonus d\u2019alleanza:', err); return ''; } })()}
    ${secHtml('trend', bT('Players over time'), '', closed, 'bloc-detail-trend')}
    ${secHtml('wealth', bT('Wealth over time'), '', closed, 'bloc-detail-wealth')}
    ${secHtml('econ', erT('title'), '', closed, 'bloc-detail-econ')}
    ${secHtml('curves', bT('Hourly damage & pilled players'), '', closed, 'bloc-popup-curves')}
    ${secHtml('nations', bT('Nations'), nationsTable(sortKey, sortDir), closed, 'bloc-popup-rows')}
  </div>`;

  const page = c.querySelector('.bs-detail');
  page.querySelector('#bs-detail-back').onclick = () => closeBlocDetail();

  page.querySelector('.ins-ladder')?.addEventListener('click', (e) => {
    const near = e.target.closest('[data-bloc-near]');
    if (near) openBlocDetail(near.dataset.blocNear);
  });

  // In delega sul contenitore: la tabella si riscrive a ogni ordinamento.
  const rowsHost = page.querySelector('#bloc-popup-rows');
  rowsHost?.addEventListener('click', (e) => {
    const key = e.target.closest('.bs-nth')?.dataset.key;
    if (!key) return;
    if (key === sortKey) sortDir *= -1; else { sortKey = key; sortDir = 1; }
    rowsHost.innerHTML = nationsTable(sortKey, sortDir);
    rowsHost.querySelector(`[data-key="${sortKey}"]`)?.focus();
  });

  // WarEra+ — danno ora per ora e pillati dell'alleanza, sommati sulle sue
  // nazioni (src/diplomacy/blocDamageCurves.js). Modulo a parte, caricato
  // alla prima scheda aperta; senza server la sezione non compare.
  // I grafici prendono la larghezza dal contenitore al momento del disegno:
  // disegnati a sezione chiusa (larghezza 0) uscirebbero a 300px, quindi
  // all'apertura si ridisegnano (i dati sono già in cache nel modulo).
  const curvesHost = page.querySelector('#bloc-popup-curves');
  const drawCurves = () => {
    if (!curvesHost || !bloc.members.length) return;
    import('./blocDamageCurves.js')
      .then(m => m.renderGroupCurves(curvesHost, [{ label: bloc.name, color: bloc.color, ids: bloc.members.map(x => x.id) }]))
      .catch(() => { curvesHost.innerHTML = ''; });
  };
  drawCurves();
  wireSections(page, { curves: drawCurves });

  // WarEra+ — «Giocatori nel tempo», lo STESSO della scheda nazione
  // (nations/playstyleOverview.js): la barra di adesso e una curva per gruppo,
  // con lo storico delle nazioni membre sommato. Assorbe la vecchia sezione
  // Mobilitazione, che era la stessa barra. Dato pubblico
  // (/mu-playstyle-history), quindi niente cancello dei governi.
  const mixHost = page.querySelector('#bloc-detail-trend');
  const mix = { _id: `bloc|${bloc.id}`, ids: bloc.members.map(x => x.id), title: false };
  if (mixHost && mix.ids.length) {
    import('../nations/playstyleOverview.js')
      .then(m => m.loadPlaystyleHistory(mixHost, mix))
      .catch(err => console.warn('WarEra+ blocStats: andamento guerra/eco non disegnato:', err.message));
  }

  // WarEra+ — la ricchezza nel tempo (2026-11-22): i tesori delle nazioni
  // membre sommati giorno per giorno (src/diplomacy/blocWealthHistory.js).
  // Dato pubblico come lo stile di gioco, quindi nessun cancello. Il punto
  // finale è il valore di adesso, lo stesso della riga Wealth del riepilogo.
  const wealthHost = page.querySelector('#bloc-detail-wealth');
  if (wealthHost && bloc.members.length) {
    import('./blocWealthHistory.js')
      .then(m => m.renderGroupWealth(wealthHost, [{ label: bloc.name, color: bloc.color, ids: bloc.members.map(x => x.id), now: bloc.totalMoney }],
        { emptyText: bT('Wealth history is not available right now.') }))
      .catch(err => {
        console.warn('WarEra+ blocStats: storico ricchezza non disegnato:', err.message);
        wealthHost.innerHTML = '';
      });
  }

  // WarEra+ (2026-12-23) — entrate, ricchezza dei cittadini, riserve e unità
  // (src/shared/economyReport.js), col posto di questa fra le alleanze.
  const econHost = page.querySelector('#bloc-detail-econ');
  // Solo per i governi P.A.S.T.A. (2026-12-24): per gli altri il modulo lascia
  // il riquadro vuoto, e una sezione vuota non mostra nemmeno il titolo.
  if (econHost && bloc.members.length) {
    import('../shared/economyReport.js')
      .then(m => m.renderEconomyReport(econHost, [{ label: bloc.name, color: bloc.color, ids: bloc.members.map(x => x.id) }], {
        title: false,
        peers: bloc.isUnaligned ? [] : allStats.filter(b => !b.isUnaligned && b.members.length).map(b => b.members.map(x => x.id)),
      }))
      .catch(err => { console.warn('WarEra+ blocStats: risorse economiche non disegnate:', err.message); econHost.innerHTML = ''; });
  }

  // I conteggi di adesso: subito se i dati ci sono, altrimenti
  // quando arrivano (e allora anche la colonna War % si riempie).
  whenPlaystyle(async () => {
    if (!page.isConnected) return;
    conQuote();
    const ps = blocPlaystyle(bloc);
    if (mixHost && ps) {
      const { setPlaystyleCounts } = await import('../nations/playstyleOverview.js');
      setPlaystyleCounts(mixHost, { ...mix, caption: bT('builds of {n} players', { n: fmt(ps.all ?? ps.known, 0, true) }) }, ps);
    }
    const rows = page.querySelector('#bloc-popup-rows');
    if (rows) rows.innerHTML = nationsTable(sortKey, sortDir);
  });
  return true;
}

/* Ordine dei tab. "Alliance Builder" (le schede trascinabili) è stato
   staccato da "Alliance Overview" su richiesta dell'utente: la panoramica
   ora risponde solo alla domanda "come stanno le alleanze fra loro"
   (grafici + tabella), mentre riorganizzarle a mano è un'altra attività e
   ha la sua pagina. Il drag&drop e il suo suggerimento restano identici,
   solo spostati. */
const TABS = {
  factions: 'Alliance Overview',
  builder: 'Alliance Builder',
  faction1vs2: 'Faction 1 vs 2',
  wars: 'Wars & Enemies',
};

/* ── UI Builder ── */
function buildUI() {
  const c = document.getElementById('bloc-stats-content');
  // WarEra+ — la pagina di un'alleanza prende il posto delle schede finché
  // detailBlocId è impostato (vedi openBlocDetail). Se l'alleanza non c'è più
  // (fusa o cancellata nel builder) si torna alla lista.
  if (detailBlocId) {
    if (renderBlocDetail()) return;
    detailBlocId = null;
    syncBack('blocstats/detail', false);
  }
  let html = `<div class="bsw">
    <div class="bs-header">
      <div></div>
      <button class="bs-reset-btn" id="bs-reset-all">${bT('⟳ Reset all merges & assignments')}</button>
    </div>
    <div class="bs-tabs" role="tablist">
      ${Object.entries(TABS).map(([t, label]) => `
        <button type="button" role="tab" class="bs-tab${currentTab === t ? ' active' : ''}" aria-selected="${currentTab === t}" tabindex="${currentTab === t ? 0 : -1}" data-tab="${t}">${bT(label)}</button>`).join('')}
    </div>`;
  if (currentTab === 'builder') html += renderBuilder();
  else if (currentTab === 'faction1vs2') html += render1vs1();
  else if (currentTab === 'wars') html += renderWars();
  else html += renderFactions();
  html += '</div>';
  c.innerHTML = html;
  if (currentTab === 'faction1vs2') mountFactionCurves();
  // Ogni modifica del builder passa da qui prima di ridisegnare.
  persistBuilder();
  fitAllianceTable();
  attachSearchEvent(c);
  const resetBtn = c.querySelector('#bs-reset-all');
  if (resetBtn) {
    resetBtn.onclick = () => {
      manualAssign.clear();
      mergedBlocs.clear();
      customBlocs.clear();
      dissolvedBlocs.clear();
      removedNations.clear();
      pinnedBlocs.clear();
      customCounter = 0;
      mergeCounter = 0;
      allStats = computeBlocStats();
      buildUI();
    };
  }
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — La tabella riassuntiva finisce dove finisce la finestra
   ------------------------------------------------------------------
   Prima il riquadro era alto quanto le sue righe: la barra di scorrimento
   orizzontale (le colonne sono più larghe dello schermo) cadeva a metà
   pagina, con un vuoto sotto fino al fondo. Qui il riquadro viene alzato
   fino al bordo inferiore della finestra: la barra orizzontale sta
   sull'ultima riga visibile, le righe in eccesso scorrono DENTRO il
   riquadro (l'intestazione è già `position:sticky`, quindi resta) e la
   pagina, che così sta esattamente in una schermata, non scorre più.

   Sotto una certa altezza utile non ne vale la pena (finestre basse,
   mobile): si lascia il comportamento naturale di prima, con la pagina
   che scorre.
   ══════════════════════════════════════════════════════════════ */
const TBL_MIN_H = 320;    // px: sotto questa soglia si torna al flusso normale
const TBL_BOTTOM_GAP = 12; // px di respiro sotto il riquadro

function fitAllianceTable() {
  // Due tabelle, stessa regola: la panoramica e quella del builder non sono
  // mai a schermo insieme, ma cercarle entrambe evita di dover ricordare
  // quale tab e' aperto.
  for (const id of ['bs-alliance-table', 'bs-builder-table']) {
    const wrap = document.getElementById(id);
    if (!wrap) continue;
    wrap.style.maxHeight = '';
    const top = wrap.getBoundingClientRect().top;   // già relativo alla finestra
    const h = window.innerHeight - top - TBL_BOTTOM_GAP;
    wrap.style.maxHeight = h >= TBL_MIN_H ? h + 'px' : '';
  }
}

// Un solo listener per sessione: buildUI() ridisegna la tabella molte
// volte (cambio tab, merge, riordino) ma il ridimensionamento della
// finestra è un evento globale.
let _fitListenerAttached = false;
function attachFitListener() {
  if (_fitListenerAttached) return;
  _fitListenerAttached = true;
  let raf = null;
  window.addEventListener('resize', () => {
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(fitAllianceTable);
  });
}

/* ── Tabs Content ── */
function renderFactions() {
  const globalNations = allStats.reduce((sum, b) => sum + b.countryCount, 0);
  const globalWars = allStats.reduce((sum, b) => sum + b.totalWars, 0);
  const unaligned = allStats.find(b => b.isUnaligned);

  return `
  ${donutBandHtml()}
  <div class="bs-sum bs-sum-mini">
    <div class="bs-sc"><div class="bs-sl">${bT('Nations')}</div><div class="bs-sv" style="color:var(--wp-ov-text)">${fmt(globalNations, 0, true)}</div></div>
    <div class="bs-sc"><div class="bs-sl">${bT('Active Wars')}</div><div class="bs-sv" style="color:var(--wp-ov-text)">${fmt(globalWars, 0, true)}</div></div>
    <div class="bs-sc"><div class="bs-sl">${bT('Unaligned')}</div><div class="bs-sv" style="color:var(--wp-ov-text-dim)">${unaligned?.countryCount || 0}</div></div>
  </div>
  ${allianceTableHtml()}`;
}

/* Le schede trascinabili, ora in un tab loro (vedi TABS). Il suggerimento sul
   drag&drop e la barra degli strumenti valgono per tutte e due le viste; sotto
   cambia solo il corpo, schede o tabella. */
function renderBuilder() {
  const dissolved = [...dissolvedBlocs].map(name => `
    <button class="bs-restorebtn" data-restore="${name}" title="${bT('Bring this alliance back into the builder')}">↩ ${name}</button>`).join('');
  return `
  <div class="bs-dnd-tip">
    <span class="bs-dnd-ico">✋</span>
    <div class="bs-dnd-txt">
      <strong>${escapeHtml(bT('Drag & drop to reorganize alliances'))}</strong>
      <span>${escapeHtml(bT('builderTip')).replace('{u}', '<em>' + escapeHtml(bT('Unaligned')) + '</em>')}</span>
    </div>
  </div>
  <div class="bs-builder-bar">
    <button class="bs-newbtn" id="bs-new-alliance">${bT('＋ New alliance')}</button>
    <button class="bs-mapbtn" id="bs-show-on-map" title="${bT('Paint these alliances on the map and go look at them')}">${state.builderPreview ? bT('🗺️ Update map') : bT('🗺️ Show on map')}</button>
    <div class="bs-view-toggle">
      <button class="bs-viewbtn${builderView === 'cards' ? ' active' : ''}" data-bview="cards">${bT('▦ Cards')}</button>
      <button class="bs-viewbtn${builderView === 'table' ? ' active' : ''}" data-bview="table">${bT('☰ Table')}</button>
    </div>
    <div class="bs-sortbar">
      <span class="bs-builder-hint">${bT('Sort by')}</span>
      <select class="bs-sortsel" id="bs-builder-sort" title="${bT('Same order for cards and table')}">
        ${BUILDER_SORTS.map(s => `<option value="${s.key}"${s.key === builderSort.key ? ' selected' : ''}>${bT(s.label)}</option>`).join('')}
      </select>
      <button class="bs-dirbtn" id="bs-builder-dir" title="${bT('Reverse the order')}">${builderSort.dir === -1 ? '▾' : '▴'}</button>
    </div>
    <span class="bs-builder-hint">${bT('Create an empty alliance, drag nations into it, and read its damage bonus straight from the card.')} ${curveTooltip()}</span>
    ${dissolved ? `<div class="bs-restore-bar"><span class="bs-builder-hint">${bT('Deleted:')}</span>${dissolved}</div>` : ''}
  </div>
  ${builderView === 'table' ? builderTableHtml() : builderCardsHtml()}`;
}

/* Gli appuntati davanti, il resto nell'ordine che aveva. `sort` in JS è
   stabile per specifica, quindi fra pari (due appuntati, o due non) l'ordine
   di partenza — per danno nelle schede, per la colonna scelta in tabella —
   sopravvive intatto: si sposta il gruppo, non si rimescola dentro. */
function pinnedFirst(rows, idOf = b => b.id) {
  if (!pinnedBlocs.size) return rows;
  return rows.slice().sort((a, b) => (pinnedBlocs.has(idOf(b)) ? 1 : 0) - (pinnedBlocs.has(idOf(a)) ? 1 : 0));
}

function builderCardsHtml() {
  const aligned = pinnedFirst(sortBlocs(allStats.filter(b => !b.isUnaligned)));
  const unaligned = allStats.find(b => b.isUnaligned);
  let html = '<div class="bs-grid">';
  for (const b of aligned) html += blocCard(b, false);
  // Gli Unaligned restano in fondo comunque: non sono un'alleanza, sono il
  // magazzino da cui si pesca, e il posto fisso è parte di come si usa.
  if (unaligned) html += blocCard(unaligned, true);
  return html + '</div>';
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — Il builder anche in tabella
   ------------------------------------------------------------------
   Le schede sono comode da trascinare ma larghe: con una ventina di
   alleanze, confrontarne due significa scorrere. Qui le stesse alleanze
   stanno una per riga, ordinabili per colonna, e ogni riga RESTA un
   bersaglio del drop — le pastiglie nazione sono le identiche `.bs-pill`
   delle schede (stessa classe, stessi data-attribute), quindi i listener
   delegati di attachEvents valgono per tutte e due le viste senza un
   secondo percorso di codice da tenere allineato.
   ══════════════════════════════════════════════════════════════ */
const BUILDER_COLS = [
  { key: 'name',    label: 'Alliance', left: true },
  { key: 'count',   label: 'Nations' },
  { key: 'share',   label: '% core' },
  { key: 'bonus',   label: 'Bonus' },
  { key: 'dmg',     label: 'Wk Dmg' },
  { key: 'totdmg',  label: 'Tot Dmg' },
  { key: 'pop',     label: 'Pop' },
  { key: 'money',   label: 'Wealth' },
  { key: 'dpd',     label: 'Dmg/Core' },
  { key: 'wars',    label: 'Wars' },
  { key: 'members', label: 'Nations — drag them between rows', left: true, nosort: true },
  { key: 'actions', label: '', nosort: true },
];

function builderTableHtml() {
  const world = allStats.find(b => b.bonus)?.bonus.world || worldCoreDevelopment(state.nazioniGlobal);
  const { key, dir } = builderSort;
  // Gli appuntati salgono in cima DOPO l'ordinamento, che resta valido fra
  // loro e fra gli altri: vedi pinnedFirst. Le colonne sono le stesse chiavi
  // di BUILDER_SORTS, quindi intestazioni e selettore non possono divergere.
  const ordered = pinnedFirst(sortBlocs(allStats), b => b.id);
  const head = BUILDER_COLS.map(col => `
    <th class="${col.left ? 'left' : ''}${key === col.key ? ' sorted' : ''}"${col.nosort ? '' : ` data-bsort="${col.key}"`}>
      ${bT(col.label)}${key === col.key ? (dir === -1 ? ' ▾' : ' ▴') : ''}
    </th>`).join('');
  const body = ordered.map(b => {
    // Gli Unaligned non sono un'alleanza: niente bonus (null), e in coda
    // quando si ordina per quella colonna.
    const bonusVal = sortValue(b, 'bonus');
    const pills = b.members.map(m => nationPill(m, world, !b.isUnaligned)).join('')
      || '<span class="bs-btbl-empty">' + bT('No members — drop a nation here') + '</span>';
    const rowCls = [b.isUnaligned ? 'unaligned' : '', pinnedBlocs.has(b.id) ? 'pinned' : ''].filter(Boolean).join(' ');
    return `<tr data-drop-bloc="${b.id}"${rowCls ? ` class="${rowCls}"` : ''}>
      <td class="left"><span class="bs-tbl-name"${b.isUnaligned ? '' : ` draggable="true" data-bloc-drag="${b.id}"`} data-bloc-id="${b.name}" title="${bT('Click for alliance stats')}${b.isUnaligned ? '' : bT(', drag onto another alliance to merge')}"><span class="bs-tbl-swatch" style="background:${b.color}"></span>${b.name}</span></td>
      <td>${b.countryCount}</td>
      <td title="${b.bonus ? bT('{c} / {w} of world core development', { c: Math.round(b.bonus.core), w: Math.round(b.bonus.world) }) : ''}">${b.bonus ? b.bonus.share.toFixed(2) + '%' : '—'}</td>
      <td class="${bonusVal == null ? '' : isPenalty(bonusVal) ? 'loss' : 'gain'}" title="${bonusVal == null ? '' : curveTooltip()}">${formatBonus(bonusVal)}</td>
      <td class="wk">${fmt(b.totalDmg)}</td>
      <td>${fmt(b.totalAbsoluteDmg)}</td>
      <td>${fmt(b.totalPop)}</td>
      <td class="money">${fmt(b.totalMoney)}</td>
      <td title="${bT('Weekly damage per point of core development')}">${b.totalCore ? fmt(b.dpd) : '—'}</td>
      <td>${b.totalWars}</td>
      <td class="left bs-btbl-members">${pills}</td>
      <td class="bs-btbl-actions">${builderActionsHtml(b)}</td>
    </tr>`;
  }).join('');
  return `<div class="bs-tbl-wrap" id="bs-builder-table">
    <table class="bs-tbl bs-btbl"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
  </div>`;
}

/** Gli stessi bottoni dell'intestazione di una scheda, in una cella:
 *  aggiungi nazioni, sciogli una fusione, cancella l'alleanza. */
function builderActionsHtml(bloc) {
  if (bloc.isUnaligned) return '';
  const split = bloc.isMerged
    ? `<button class="bs-split-btn" data-split="${bloc.id}" title="${bT('Split this merge')}">✂</button>`
    : '';
  return `${pinBtnHtml(bloc)}<button class="bs-mergebtn" data-merge-src="${bloc.id}" title="${bT('Add nations, or merge with another alliance')}">＋</button>${split}<button class="bs-split-btn danger" data-dissolve="${bloc.id}" title="${bT('Delete this alliance from the builder')}">✕</button>`;
}

/** Il bottone dell'appuntatura, identico nelle due viste — è lo stesso
 *  data-attribute, quindi lo raccoglie lo stesso listener delegato. */
function pinBtnHtml(bloc) {
  const on = pinnedBlocs.has(bloc.id);
  const title = on
    ? bT('Unpin: this alliance goes back to following the sort order')
    : bT('Pin to the top: it stays there while you drag nations around and the numbers change');
  // draggable="false": il bottone vive dentro l'intestazione trascinabile
  // della scheda, e senza questo premerlo e muovere di un pixel inizia il
  // drag della fusione invece di contare come clic.
  return `<button class="bs-pin-btn${on ? ' on' : ''}" draggable="false" data-pin="${bloc.id}" title="${title}" aria-pressed="${on}">📌</button>`;
}

/** Pastiglia nazione del builder, con quanto pesa quella nazione sullo
 *  sviluppo core mondiale. Una sola definizione per schede e tabella: è
 *  anche il pezzo che il drag&drop afferra, quindi due copie che divergono
 *  sarebbero due comportamenti diversi nella stessa pagina.
 *  La ✕ toglie la nazione dall'alleanza senza doverla trascinare fino agli
 *  Unaligned — sugli Unaligned stessi non compare, non c'è niente da cui
 *  toglierla. */
function nationPill(m, world, removable = true) {
  const share = world
    ? `<span class="bs-pill-core" title="${bT('core dev {c} / {w} of the world', { c: Math.round(m.core), w: Math.round(world) })}">${((m.core / world) * 100).toFixed(2)}%</span>`
    : '';
  const x = removable
    ? `<button class="bs-pill-x" data-remove-nation="${m.id}" title="${escapeHtml(bT('Remove {name} from this alliance', { name: m.name }))}">✕</button>`
    : '';
  return `
    <div class="bs-pill" draggable="true" data-nid="${m.id}" title="${bT('Click for stats')}">
      ${flagImg(m.code)} ${m.name}${share}${x}
    </div>`;
}

/* ── Fascia a ciambelle (WarEra+) ──
   I quattro totali che contano — danno settimanale, danno totale,
   popolazione, ricchezza — erano numeri secchi: dicevano quanto, mai di chi.
   Qui ognuno diventa una ciambella divisa per alleanza, che è la domanda
   vera di questa pagina ("chi pesa quanto"), col totale al centro e la
   legenda delle prime sei alleanze accanto.

   Zero fetch: sono gli stessi `allStats` della tabella sotto, quindi la
   fascia riflette anche merge e riassegnazioni fatte nel tab Builder.
   Disegnata come SVG a mano (niente Chart.js) — sono quattro archi, e
   questo file non ha mai avuto dipendenze. */
const DONUT_TOP = 6;      // alleanze con voce propria in legenda
const DONUT_OTHER = '#6e7681';

const DONUT_CARDS = [
  { key: 'totalDmg',         label: 'Weekly Damage',    color: '#58a6ff' },
  { key: 'totalAbsoluteDmg', label: 'Total Damage',     color: '#f0ad4e' },
  { key: 'totalPop',         label: 'Total Population', color: '#e6edf3' },
  { key: 'totalMoney',       label: 'Total Wealth',     color: '#3fb950' },
];

function donutBandHtml() {
  return `<div class="bs-charts">${DONUT_CARDS.map(donutCardHtml).join('')}</div>`;
}

function donutCardHtml({ key, label, color }) {
  const slices = donutSlices(key);
  const total = slices.reduce((s, x) => s + x.value, 0);
  // Sotto il danno settimanale, quando il server di cache ha lo scatto delle
  // 02:00, la quota maturata da inizio giornata (vedi todayDamageLine).
  const extra = key === 'totalDmg' ? todayDamageLine(total) : '';
  return `
    <div class="bs-chart-card">
      <div class="bs-chart-head">
        <div class="bs-sl">${bT(label)}</div>
        <div class="bs-chart-total">${fmt(total)}</div>
      </div>
      ${extra}
      <div class="bs-chart-body">
        ${donutSvg(slices, total)}
        <ul class="bs-chart-legend">
          ${slices.map(s => `
            <li title="${escapeHtml(s.name)} · ${fmt(s.value)}">
              <span class="bs-chart-dot" style="background:${s.color}"></span>
              <span class="bs-chart-name">${escapeHtml(s.name)}</span>
              <span class="bs-chart-pct">${total ? ((s.value / total) * 100).toFixed(1) : '0.0'}%</span>
            </li>`).join('')}
        </ul>
      </div>
    </div>`;
}

/** Prime DONUT_TOP alleanze per il valore chiesto, il resto accorpato in
 *  "Other" — dodici fette da poche unità percentuali sarebbero illeggibili
 *  sia nell'anello sia in legenda. Le fette a zero non entrano. */
function donutSlices(key) {
  const sorted = allStats
    .map(b => ({ name: b.name, value: b[key] || 0, color: b.color }))
    .filter(s => s.value > 0)
    .sort((a, b) => b.value - a.value);
  const head = sorted.slice(0, DONUT_TOP);
  const rest = sorted.slice(DONUT_TOP);
  if (rest.length) {
    head.push({
      name: bT('Other ({n})', { n: rest.length }),
      value: rest.reduce((s, x) => s + x.value, 0),
      color: DONUT_OTHER,
    });
  }
  return head;
}

/** Anello disegnato con un solo cerchio per fetta: raggio fisso, stroke
 *  spesso, `stroke-dasharray` lungo quanto la fetta e `stroke-dashoffset`
 *  che la fa partire dove finisce la precedente. Ruotato di -90° perché il
 *  primo spicchio cominci dalle ore 12. */
function donutSvg(slices, total) {
  const R = 42, C = 2 * Math.PI * R;
  let acc = 0;
  const arcs = slices.map(s => {
    const len = total ? (s.value / total) * C : 0;
    const arc = `<circle class="bs-donut-arc" cx="60" cy="60" r="${R}" fill="none"
      stroke="${s.color}" stroke-width="16"
      stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}"
      stroke-dashoffset="${(-acc).toFixed(2)}"><title>${escapeHtml(s.name)} · ${fmt(s.value)}</title></circle>`;
    acc += len;
    return arc;
  }).join('');
  return `
    <svg class="bs-donut" viewBox="0 0 120 120" role="img" aria-label="${bT('Share by alliance')}">
      <g transform="rotate(-90 60 60)">
        <circle class="bs-donut-bg" cx="60" cy="60" r="${R}" fill="none" stroke-width="16"></circle>
        ${arcs}
      </g>
      <text class="bs-donut-mid" x="60" y="64" text-anchor="middle">${fmt(total)}</text>
    </svg>`;
}

/* ── Danno di oggi (WarEra+) ──
   Il conto e i suoi casi limite stanno in src/shared/dailyDamage.js, che
   serve anche pannello nazione, pannello alleanza e scheda unità militare:
   qui c'è solo il disegno. Il totale si somma nazione per nazione (non per
   differenza fra due totali) proprio perché il modulo condiviso sa già
   escludere chi nello scatto non c'era. */
let dailyBaseline = null;   // scatto già scaricato, o null
let dailyPending = false;   // richiesta in volo: renderBlocStats può girare più volte

function ensureDailyDamageBand() {
  if (dailyBaseline || dailyPending) return;
  dailyPending = true;
  ensureDailyDamage()
    .then(data => {
      dailyPending = false;
      if (!data) return;
      dailyBaseline = data;
      // Fascia e tabella si ridisegnano da sole (sono nel tab attivo solo
      // su Alliance Overview, altrimenti il dato aspetta lì pronto).
      // Ridisegnate separatamente per non perdere lo scroll della pagina.
      const band = document.querySelector('.bs-charts');
      if (band && currentTab === 'factions') band.outerHTML = donutBandHtml();
      const table = document.getElementById('bs-alliance-table');
      if (table) table.outerHTML = allianceTableHtml();
    })
    .catch(() => { dailyPending = false; /* niente riga "oggi", nient'altro cambia */ });
}

function todayDamageLine(weeklyTotal) {
  if (!dailyBaseline) return '';
  // Le nazioni qui sono la forma "member" di questo file ({id, dmg, ...}),
  // non gli oggetti nazione di state: si adattano alla forma che il modulo
  // condiviso si aspetta.
  const nations = allStats.flatMap(b => b.members.map(m => ({
    _id: m.id, rankings: { weeklyCountryDamages: { value: m.dmg } },
  })));
  const today = sumCountryDamageToday(nations);
  if (!today) return '';
  const pct = weeklyTotal ? ((today / weeklyTotal) * 100).toFixed(0) : null;
  return `<div class="bs-chart-today">${dailyDamageLabel(tShared)} <b>${fmt(today)}</b>${pct ? `<span> · ${bT('{pct}% of the week', { pct })}</span>` : ''}</div>`;
}

// I nomi delle alleanze li scrivono i giocatori: testo, mai markup.
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

/* ── Tabella riassuntiva di TUTTE le alleanze (WarEra+) ──
   Le schede qui sotto danno il dettaglio di una alleanza per volta; questa
   tabella serve alla domanda opposta — come stanno le alleanze FRA loro —
   che con dodici schede da scorrere non si legge. Stessi dati delle schede
   (nessuna fetch in più: sono gli stessi `allStats` già calcolati), più le
   colonne guerra/economia, che invece arrivano dal server di cache.

   Le colonne derivate (ricchezza e danno settimanale per cittadino) esistono
   perché i totali premiano sempre l'alleanza più popolosa: sono quelle che
   dicono se un blocco piccolo è comunque intenso.

   La tabella riflette merge e riassegnazioni fatte col drag&drop, perché
   legge `allStats`, che viene ricalcolato ad ogni modifica. */
const TABLE_COLS = [
  { key: 'name',             label: 'Alliance', left: true },
  { key: 'countryCount',     label: 'Nations' },
  { key: 'totalMoney',       label: 'Wealth' },
  { key: 'moneyPerCit',      label: 'Wealth/cit' },
  { key: 'totalAbsoluteDmg', label: 'Total dmg' },
  { key: 'totalDmg',         label: 'Weekly' },
  { key: 'dmgToday',         label: 'Today' },
  { key: 'dpc',              label: 'Weekly/cit' },
  { key: 'totalPop',         label: 'Pop' },
  { key: 'avgDev',           label: 'Dev' },
  { key: 'totalRegDiff',     label: 'Regions' },
  { key: 'dmgBonus',         label: 'Bonus' },
  { key: 'totalWars',        label: 'Wars' },
  { key: 'psWar',            label: 'War' },
  { key: 'psEco',            label: 'Eco' },
  { key: 'psMixed',          label: 'Hyb' },
  { key: 'psKnown',          label: 'Build' },
  { key: 'psLeveling',       label: 'Leveling' },
];

/** Danno di oggi di un blocco: somma delle sue nazioni, con gli stessi casi
 *  limite di tutto il resto (vedi src/shared/dailyDamage.js). null finché lo
 *  scatto non è arrivato — la colonna mostra un trattino, non uno zero. */
function blocDamageToday(bloc) {
  if (!dailyBaseline) return null;
  return sumCountryDamageToday(bloc.members.map(m => ({
    _id: m.id, rankings: { weeklyCountryDamages: { value: m.dmg } },
  })));
}

/** Somma i conteggi guerra/economia delle nazioni di un blocco. Ritorna null
 *  finché i dati non sono arrivati (o se il server non risponde): le colonne
 *  restano vuote invece di mostrare zeri, che si leggerebbero come "nessuno
 *  gioca di guerra qui". */
function blocPlaystyle(bloc) {
  if (!psByCountry) return null;
  const out = { war: 0, eco: 0, mixed: 0, undecided: 0, known: 0 };
  for (const m of bloc.members) {
    const c = psByCountry[m.id];
    if (c?.leveling != null) { out.leveling = (out.leveling || 0) + c.leveling; out.all = (out.all || 0) + c.all; }
    if (!c?.known) continue;
    out.war += c.war || 0; out.eco += c.eco || 0;
    out.mixed += c.mixed || 0; out.undecided += c.undecided || 0;
    out.known += c.known;
  }
  return out.known ? out : null;
}

/** Riga della tabella: i valori già pronti sia per il disegno sia per
 *  l'ordinamento, che deve confrontare numeri e non stringhe formattate. */
function tableRowData(bloc) {
  const ps = blocPlaystyle(bloc);
  return {
    bloc, ps,
    name: bloc.name.toLowerCase(),
    countryCount: bloc.countryCount,
    totalMoney: bloc.totalMoney,
    moneyPerCit: bloc.totalPop ? bloc.totalMoney / bloc.totalPop : 0,
    totalAbsoluteDmg: bloc.totalAbsoluteDmg,
    totalDmg: bloc.totalDmg,
    // -1 (non 0) quando lo scatto non c'è: ordinando per questa colonna le
    // alleanze senza dato restano in fondo invece di mescolarsi a quelle
    // che oggi non hanno davvero fatto danni.
    dmgToday: blocDamageToday(bloc) ?? -1,
    dpc: bloc.dpc,
    totalPop: bloc.totalPop,
    avgDev: bloc.avgDev,
    totalRegDiff: bloc.totalRegDiff,
    // null (non -1) per gli Unaligned: non sono un'alleanza, il bonus non
    // esiste. Dal ribilanciamento del 1 settembre 2026 il bonus puo' essere
    // negativo per davvero, quindi -1 non e' piu' una sentinella valida:
    // l'ordinamento tratta null come -Infinity e lo lascia in fondo.
    dmgBonus: bloc.isUnaligned || !bloc.bonus ? null : bloc.bonus.bonus,
    totalWars: bloc.totalWars,
    psWar: ps ? ps.war : -1,
    psEco: ps ? ps.eco : -1,
    psMixed: ps ? ps.mixed : -1,
    psKnown: ps ? ps.known : -1,
    psLeveling: ps?.leveling ?? -1,
  };
}

function allianceTableHtml() {
  const rows = allStats.map(tableRowData);
  const { key, dir } = tableSort;
  rows.sort((a, b) => {
    if (key === 'name') return dir * a.name.localeCompare(b.name);
    // dir -1 = decrescente (piu' alto prima), 1 = crescente.
    // null = dato assente: in coda quando si ordina dal piu alto, e mai
    // negativo vero (il bonus d'alleanza ora puo' esserlo).
    const av = a[key] == null ? -Infinity : (a[key] || 0);
    const bv = b[key] == null ? -Infinity : (b[key] || 0);
    if (av === bv) return 0;
    return dir * (av - bv);
  });

  const head = TABLE_COLS.map(col => `
    <th class="${col.left ? 'left' : ''}${key === col.key ? ' sorted' : ''}" data-tsort="${col.key}">
      ${bT(col.label)}${key === col.key ? (dir === -1 ? ' ▾' : ' ▴') : ''}
    </th>`).join('');

  const body = rows.map(r => {
    const b = r.bloc, ps = r.ps;
    const seg = g => (ps && ps[g] ? `<span class="bs-tbl-seg ${g}" style="width:${(ps[g] / ps.known) * 100}%"></span>` : '');
    const build = ps
      ? `<div class="bs-tbl-build" title="${fmt(ps.known, 0, true)}">
           <span class="bs-tbl-bar">${seg('war')}${seg('eco')}${seg('mixed')}${ps.leveling == null ? seg('undecided') : ''}</span>
         </div>`
      : '<span class="bs-tbl-known">—</span>';
    const psCell = (v, cls) => `<td class="${cls}">${ps ? fmt(v, 0, true) : '—'}</td>`;
    return `<tr data-tbl-bloc="${b.id}">
      <td class="left"><span class="bs-tbl-name"><span class="bs-tbl-swatch" style="background:${b.color}"></span><span class="bs-tbl-label" title="${escapeHtml(b.name)}">${escapeHtml(b.name)}</span><span class="bs-tbl-open">↗</span></span></td>
      <td>${b.countryCount}</td>
      <td class="money">${fmt(b.totalMoney)}</td>
      <td class="money">${fmt(r.moneyPerCit)}</td>
      <td class="dmg">${fmt(b.totalAbsoluteDmg)}</td>
      <td class="wk">${fmt(b.totalDmg)}</td>
      <td class="today">${r.dmgToday >= 0 ? fmt(r.dmgToday) : '—'}</td>
      <td class="wk">${fmt(b.dpc)}</td>
      <td>${fmt(b.totalPop)}</td>
      <td>${b.avgDev ? b.avgDev.toFixed(1) : '—'}</td>
      <td class="${b.totalRegDiff > 0 ? 'gain' : b.totalRegDiff < 0 ? 'loss' : ''}">${signed(b.totalRegDiff)}</td>
      <td class="${r.dmgBonus == null ? '' : isPenalty(r.dmgBonus) ? 'loss' : 'gain'}" title="${r.dmgBonus == null ? '' : bT('{s}% of world core development. ', { s: b.bonus.share.toFixed(2) }) + curveTooltip()}">${formatBonus(r.dmgBonus)}</td>
      <td>${b.totalWars}</td>
      ${psCell(ps?.war, 'war')}${psCell(ps?.eco, 'eco')}${psCell(ps?.mixed, 'hyb')}
      <td>${build}</td>
      <td title="${noteOf(ps)}">${ps?.leveling == null ? '—' : fmt(ps.leveling, 0, true)}</td>
    </tr>`;
  }).join('');

  const note = psByCountry
    ? `${bT('War / Eco / Hyb: citizens counted by where they spent their skill points.')} ${noteOf(rows.find(r => r.ps)?.ps)}`
    : bT('War / Eco / Hyb: loading from the cache server…');

  return `<div class="bs-tbl-wrap" id="bs-alliance-table">
    <table class="bs-tbl">
      <thead><tr>${head}</tr></thead>
      <tbody>${body}</tbody>
    </table>
    <div class="bs-tbl-note">${note}</div>
  </div>`;
}

/** Una fetch per sessione, poi ridisegno della sola tabella: il resto del
 *  pannello è già a schermo e ridisegnarlo tutto perderebbe lo scroll. */
// WarEra+ — chi ha bisogno dello stile di gioco e lo trova non ancora
// arrivato (il confronto 1 vs 2, il dettaglio di un'alleanza) si mette in
// coda e viene ridisegnato quando arriva, invece di restare vuoto.
const _psWaiters = new Set();
function whenPlaystyle(fn) {
  if (psByCountry) { fn(); return; }
  _psWaiters.add(fn);
  ensurePlaystyleData();
}

function ensurePlaystyleData() {
  if (psByCountry || ensurePlaystyleData._inCorso) return;
  ensurePlaystyleData._inCorso = true;
  import('../mu/api.js')
    .then(m => m.fetchPlaystyleByCountry())
    .then(data => {
      psByCountry = data || {};
      const host = document.getElementById('bs-alliance-table');
      if (host) host.outerHTML = allianceTableHtml();
      vsAfterIntro(() => {   // a intro in corso la taglierebbe
        const cmp = document.getElementById('bs-fcmp-stats');
        if (cmp && currentTab === 'faction1vs2') cmp.outerHTML = cmpStats(aggFaction(faction1Blocs), aggFaction(faction2Blocs));
      });
      _psWaiters.forEach(fn => { try { fn(); } catch { /* una vista chiusa nel frattempo */ } });
      _psWaiters.clear();
    })
    .catch(err => {
      psByCountry = {};
      console.warn('WarEra+ blocStats: stile di gioco non disponibile:', err.message);
    });
}

/** WarEra+ — finestrella NELLA PAGINA al posto di prompt()/confirm().
 *  prompt() non esiste in tutti i Chromium: Electron e diverse webview lo
 *  rifiutano con un'eccezione ("prompt() is and will not be supported") e
 *  "＋ New alliance" non faceva semplicemente niente (Firefox andava).
 *  confirm() esce per lo stesso motivo: dove i dialoghi nativi sono soppressi
 *  risponde false in silenzio, e cancellare un'alleanza diventerebbe
 *  impossibile senza nemmeno un errore in console.
 *  Con `value` (anche '') chiede un testo; `validate(testo)` ritorna il
 *  messaggio d'errore o '' per accettare. Risolve col testo (o true senza
 *  campo), null se si annulla. Riusa il guscio del menu "aggiungi". */
function askInPage({ title, message = '', value, okLabel, danger = false, validate }) {
  return new Promise(resolve => {
    document.querySelectorAll('.bs-merge-overlay').forEach(el => el.remove());
    const hasInput = value != null;
    const overlay = document.createElement('div');
    overlay.className = 'bs-merge-overlay';
    const box = document.createElement('form');
    box.className = 'bs-merge-menu bs-ask';
    box.noValidate = true;
    box.innerHTML = `
      <div class="bs-merge-close">✕</div>
      <h3>${escapeHtml(title)}</h3>
      ${message ? `<p class="bs-ask-msg">${escapeHtml(message)}</p>` : ''}
      ${hasInput ? '<input class="bs-add-search bs-ask-input" type="text" autocomplete="off">' : ''}
      <div class="bs-ask-err" hidden></div>
      <div class="bs-add-actions">
        <button type="button" class="bs-add-plain" data-ask-cancel>${escapeHtml(bT('Cancel'))}</button>
        <button type="submit" class="bs-newbtn${danger ? ' bs-ask-danger' : ''}">${escapeHtml(okLabel)}</button>
      </div>`;
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    registraPopup(); // WarEra+: Indietro lo chiude (app/backNav.js)

    const input = box.querySelector('.bs-ask-input');
    const err = box.querySelector('.bs-ask-err');
    const finish = (result) => {
      document.removeEventListener('keydown', onKey, true);
      overlay.remove();
      resolve(result);
    };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); finish(null); } };
    document.addEventListener('keydown', onKey, true);
    box.querySelector('.bs-merge-close').onclick = () => finish(null);
    box.querySelector('[data-ask-cancel]').onclick = () => finish(null);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) finish(null); });
    input?.addEventListener('input', () => { err.hidden = true; });
    box.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = hasInput ? input.value.trim() : true;
      const problem = validate ? validate(text) : '';
      if (problem) {
        err.textContent = problem;
        err.hidden = false;
        input?.focus();
        return;
      }
      finish(text);
    });

    if (input) {
      input.value = value;
      input.focus();
      input.select();
    } else {
      box.querySelector('[type="submit"]').focus();
    }
  });
}

/** Nome libero, chiesto in una finestrella (askInPage): il builder è già una
 *  pagina piena di drag&drop, un form inline in più ruberebbe spazio alle
 *  card. Il nome deve essere unico, altrimenti la nuova alleanza si
 *  fonderebbe silenziosamente con una esistente (blocMembers è indicizzato
 *  per nome) — e adesso lo si dice dentro la finestra, senza chiuderla. */
async function createCustomBloc() {
  const taken = new Set([
    ...state.externalBlocsInfo.map(b => b.name),
    ...customBlocs.keys(),
    '🌐 Unaligned',
    '🌐 ' + bT('Unaligned'),
  ]);
  let suggested;
  do { suggested = bT('New Alliance {n}', { n: ++customCounter }); } while (taken.has(suggested));
  const name = await askInPage({
    title: bT('Name of the new alliance:'),
    value: suggested,
    okLabel: bT('Create'),
    validate: v => !v ? bT('Pick a name.')
      : taken.has(v) ? bT('"{name}" already exists. Pick another name.', { name: v })
      : '',
  });
  if (!name) return;
  customBlocs.set(name, CUSTOM_COLORS[customBlocs.size % CUSTOM_COLORS.length]);
  allStats = computeBlocStats();
  buildUI();
}

/** Cancella un'alleanza DAL BUILDER: i suoi membri tornano Unaligned.
 *  Un'alleanza vera non si può togliere da state.blocColorMap (è dato di
 *  gioco, lo legge anche la mappa), quindi il nome finisce in dissolvedBlocs
 *  e computeBlocStats la salta; una inventata sparisce e basta. In tutti e
 *  due i casi vanno cancellate le riassegnazioni che puntavano lì, altrimenti
 *  al primo ricalcolo l'alleanza si ricostruirebbe da sola.
 *  Cancellare una fusione cancella le alleanze che la compongono: la fusione
 *  non è un contenitore in più, è quelle alleanze viste insieme. */
async function dissolveBloc(blocId) {
  const bloc = allStats.find(b => b.id === blocId);
  if (!bloc || bloc.isUnaligned) return;
  if (bloc.countryCount) {
    const [title, ...rest] = bT('deleteConfirm', { name: bloc.name, n: bloc.countryCount }).split('\n\n');
    const ok = await askInPage({ title, message: rest.join('\n\n'), okLabel: bT('Delete'), danger: true });
    if (!ok) return;
  }
  const expand = name => mergedBlocs.has(name) ? mergedBlocs.get(name).originals.flatMap(expand) : [name];
  const names = mergedBlocs.has(blocId) ? expand(blocId) : [bloc.name];
  mergedBlocs.delete(blocId);
  for (const name of names) {
    customBlocs.delete(name);
    if (state.externalBlocsInfo.some(b => b.name === name)) dissolvedBlocs.add(name);
    for (const [cid, target] of [...manualAssign]) {
      if (target === name) manualAssign.delete(cid);
    }
  }
  allStats = computeBlocStats();
  buildUI();
}

/** Appunta o libera un'alleanza. Tocca SOLO l'ordine di lettura, quindi non
 *  serve ricalcolare le statistiche: si ridisegna e basta. */
function togglePinnedBloc(blocId) {
  if (!pinnedBlocs.delete(blocId)) pinnedBlocs.add(blocId);
  buildUI();   // salva da sé: buildUI chiama persistBuilder prima di ridisegnare
}

/** Rimette in gioco un'alleanza vera cancellata: i membri che nel frattempo
 *  non sono stati riassegnati tornano dentro da soli, perché la loro
 *  appartenenza non è mai stata cancellata, solo ignorata. */
function restoreBloc(name) {
  if (!dissolvedBlocs.delete(name)) return;
  allStats = computeBlocStats();
  buildUI();
}

function blocCard(bloc, isUnaligned) {
  // WarEra+ — quanto pesa OGNI nazione sulla quota di sviluppo core mondiale.
  // Nel builder e' il dato che manca prima del drag: il totale del blocco si
  // legge solo a nazione gia' spostata, mentre la domanda ("questa quanto mi
  // avvicina alla soglia oltre cui il bonus decade?") viene prima. Il totale
  // mondiale e' gia' in bloc.bonus, il ricalcolo e' solo una rete di sicurezza.
  const world = bloc.bonus?.world || worldCoreDevelopment(state.nazioniGlobal);
  const pills = bloc.members.map(m => nationPill(m, world, !isUnaligned)).join('');
  const splitBtn = bloc.isMerged ? `<button class="bs-split-btn" data-split="${bloc.id}">${bT('✂ Split')}</button>` : '';
  // Ogni alleanza si può cancellare dal builder, non più solo quelle
  // inventate: quelle vere tornano indietro dall'elenco "Deleted" nella barra
  // degli strumenti, senza passare dal reset globale (vedi dissolveBloc).
  const delBtn = isUnaligned
    ? ''
    : `<button class="bs-split-btn danger" data-dissolve="${bloc.id}" title="${bT('Delete this alliance from the builder')}">✕</button>`;
  // Bonus e quota di sviluppo core: sono ciò che decide quanto picchia
  // l'alleanza, e nel builder servono PRIMA del click, mentre si trascina.
  const bonusChips = bloc.bonus ? `
      <div class="bs-chip bonus${isPenalty(bloc.bonus.bonus) ? ' neg' : ''}" title="${bT('Alliance damage bonus (see the alliance screen in game).')} ${curveTooltip()}">${isPenalty(bloc.bonus.bonus) ? '⚠️' : '💥'} ${formatBonus(bloc.bonus.bonus)}</div>
      <div class="bs-chip" title="${bT('Share of world core development: {c} / {w}', { c: Math.round(bloc.bonus.core), w: Math.round(bloc.bonus.world) })}">📈 ${bT('{s}% core', { s: bloc.bonus.share.toFixed(2) })}</div>` : '';
  const mergeBtn = `<button class="bs-mergebtn" data-merge-src="${bloc.id}" title="${bT('Add a nation, or merge with another alliance')}">＋</button>`;
  const pinBtn = isUnaligned ? '' : pinBtnHtml(bloc);
  return `<div class="bs-card${isUnaligned ? ' unaligned' : ''}${pinnedBlocs.has(bloc.id) ? ' pinned' : ''}" data-drop-bloc="${bloc.id}">
    <div class="bs-hdr" draggable="true" data-bloc-drag="${bloc.id}" data-bloc-id="${bloc.name}" style="background:linear-gradient(135deg,${withAlpha(bloc.color, .19)},${withAlpha(bloc.color, .03)});cursor:pointer" title="${bT('Click for bloc stats')}">
      <span>${pinBtn}${bloc.name}${splitBtn}${delBtn}</span>
      <span style="font-size:13px;opacity:.8;display:flex;align-items:center;gap:6px">${bT('{n} nations', { n: bloc.countryCount })}${mergeBtn}</span>
    </div>
    ${!isUnaligned ? `<div class="bs-stats-row">
      <div class="bs-chip">🔥 ${bT('Wk')} ${fmt(bloc.totalDmg)}</div>
      ${bloc.totalCore ? `<div class="bs-chip" title="${bT('Weekly damage per point of core development')}">🎯 ${fmt(bloc.dpd)}</div>` : ''}
      <div class="bs-chip">💥 ${bT('Tot')} ${fmt(bloc.totalAbsoluteDmg)}</div>
      <div class="bs-chip">👥 ${fmt(bloc.totalPop)}</div>
      <div class="bs-chip">💰 ${fmt(bloc.totalMoney)}</div>
      <div class="bs-chip">⚔️ ${bT('{n} wars', { n: bloc.totalWars })}</div>
      <div class="bs-chip" title="${bT('Regions gained or lost since the start')}">🗺️ ${signed(bloc.totalRegDiff)}</div>
      ${bonusChips}
    </div>` : `<div class="bs-unaligned-hint">${bT('Drag nations onto an alliance bloc to assign them')}</div>`}
    <div class="bs-members">${pills || '<span style="color:var(--wp-ov-text-dim);font-size:12px;">' + bT('No members') + '</span>'}</div>
  </div>`;
}

function render1vs1() {
  const f1 = aggFaction(faction1Blocs), f2 = aggFaction(faction2Blocs);
  const hasSel = faction1Blocs.length || faction2Blocs.length;
  return `<div class="bs-f-toolbar">
    <button class="bs-f-reset" id="bs-faction-reset"${hasSel ? '' : ' disabled'}>${bT('⟳ Reset selection')}</button>
  </div>
  <div class="bs-sel">
    ${factionSel(1, f1)}
    <div class="bs-vs">VS</div>
    ${factionSel(2, f2)}
  </div>
  ${cmpStats(f1, f2)}
  <div id="bs-fcmp-econ"></div>
  <div id="bs-fcmp-wealth"></div>
  <div id="bs-fcmp-curves"></div>`;
}

/* WarEra+ — le curve orarie delle due fazioni SOVRAPPOSTE (richiesta
   dell'utente: «voglio poter sovrapporre i grafici di due alleanze»).
   Stessi colori dei due lati del confronto. Si monta dopo ogni buildUI:
   le serie stanno in cache per gruppo di nazioni, quindi ridisegnare dopo
   un clic non rifà la richiesta. */
const FACTION_COLORS = ['#58a6ff', '#3fb950'];
function mountFactionCurves() {
  if (_introPending) {
    _introPending = false;
    const stats = document.getElementById('bs-fcmp-stats');
    if (stats) countUpScore(stats);
  }
  const host = document.getElementById('bs-fcmp-curves');
  if (!host) return;
  const groups = [aggFaction(faction1Blocs), aggFaction(faction2Blocs)]
    .map((f, i) => ({ label: f.name, color: FACTION_COLORS[i], ids: f.members.map(m => m.id), now: f.totalMoney }))
    .filter(g => g.ids.length);
  // WarEra+ (2026-11-22) — la ricchezza delle due fazioni nel tempo, sugli
  // stessi assi (blocWealthHistory.js). Pubblica, quindi sopra le curve del
  // danno che sono solo per i governi; senza server non compare.
  const wealthHost = document.getElementById('bs-fcmp-wealth');
  if (wealthHost) {
    if (!groups.length) wealthHost.innerHTML = '';
    else import('./blocWealthHistory.js').then(m => m.renderGroupWealth(wealthHost, groups, { title: true })).catch(() => { wealthHost.innerHTML = ''; });
  }
  // WarEra+ (2026-12-23) — il confronto economico delle due fazioni. Solo per i
  // governi P.A.S.T.A.: il cancello sta nel modulo, per gli altri resta vuoto.
  const econHost = document.getElementById('bs-fcmp-econ');
  if (econHost && groups.length) {
    import('../shared/economyReport.js').then(m => m.renderEconomyReport(econHost, groups)).catch(() => { econHost.innerHTML = ''; });
  }
  if (!groups.length) { host.innerHTML = ''; return; }
  import('./blocDamageCurves.js')
    .then(m => m.renderGroupCurves(host, groups))
    .catch(() => { host.innerHTML = ''; });
}

function factionSel(n, fst) {
  const cls = n === 1 ? 'f1' : 'f2';
  const selfSel  = n === 1 ? faction1Blocs : faction2Blocs;
  const otherSel = n === 1 ? faction2Blocs : faction1Blocs;
  const selCls   = n === 1 ? 'sel1' : 'sel2';
  return `<div class="bs-fsec">
    <div class="bs-ftitle ${cls}">
      <span>${n === 1 ? '🔵' : '🟢'} ${bT('Faction {n}', { n })}</span>
      <span style="color:var(--wp-ov-text-dim);font-size:12px">${bT('{n} nations', { n: fst.countryCount })}</span>
      <button class="bs-addbtn ${cls}" data-addf="${n}" style="margin-left:auto">${bT('+ Random')}</button>
    </div>
    ${allStats.map(b => {
      const biCls = selfSel.includes(b.id) ? selCls : otherSel.includes(b.id) ? 'taken' : '';
      return `
      <div class="bs-bi ${biCls}" data-bloc="${b.id}" data-faction="${n}">
        ${blocMarkHtml(b, 18)}
        <span style="flex:1">${b.name}</span>
        <span style="color:var(--wp-ov-text-dim);font-size:12px">${b.countryCount}</span>
        <button class="bs-addbtn ${cls}" data-bloc="${b.id}" data-faction="${n}" style="padding:2px 6px;font-size:12px;margin-left:4px">+</button>
      </div>`;
    }).join('')}
  </div>`;
}

function aggFaction(ids) {
  // WarEra+ — oltre ai totali di prima, quello che serve ai confronti nuovi
  // (per cittadino, build, territorio): tutto gia' dentro buildBlocStat,
  // nessun dato nuovo. `members` serve alla build e al danno di oggi.
  const vuota = { name: '', countryCount: 0, totalPop: 0, totalDmg: 0, totalAbsoluteDmg: 0, totalMoney: 0, totalWars: 0, totalAllies: 0,
    totalBounty: 0, totalDev: 0, totalRegDiff: 0, totalSworn: 0, totalCore: 0, members: [] };
  if (!ids.length) return vuota;
  const f = allStats.filter(b => ids.includes(b.id)).reduce((a, b) => ({
    name: a.name ? `${a.name} + ${b.name}` : b.name,
    countryCount: a.countryCount + b.countryCount, totalPop: a.totalPop + b.totalPop,
    totalDmg: a.totalDmg + b.totalDmg, totalAbsoluteDmg: a.totalAbsoluteDmg + b.totalAbsoluteDmg,
    totalMoney: a.totalMoney + b.totalMoney, totalWars: a.totalWars + b.totalWars,
    totalAllies: a.totalAllies + b.totalAllies,
    totalBounty: a.totalBounty + b.totalBounty, totalDev: a.totalDev + b.totalDev,
    totalRegDiff: a.totalRegDiff + b.totalRegDiff, totalSworn: a.totalSworn + b.totalSworn,
    totalCore: a.totalCore + b.totalCore,
    members: a.members.concat(b.members),
  }), vuota);
  // WarEra+ 2026-11-08 — i bonus d'alleanza della fazione. Una fazione di
  // una sola alleanza ha i suoi; una di più alleanze si misura COME SE
  // fosse un'alleanza sola (quota di sviluppo sommata, copie sommate), ed
  // è scritto sotto il confronto.
  f.blocCount = allStats.filter(b => ids.includes(b.id) && !b.isUnaligned).length;
  f.bonus = f.blocCount ? blocDamageBonus(f.totalCore) : null;
  f.strategic = f.blocCount ? groupStrategic(f.members.map(m => state.nationMap.get(m.id))) : null;
  return f;
}

/* WarEra+ 2026-11-08 — la sezione "Bonus d'alleanza" della scheda: bonus
   danno (quota dello sviluppo core mondiale) e le sei risorse strategiche,
   con livello, abilità che danno, copie che mancano al livello dopo e
   QUALI nazioni portano le copie — la domanda subito dopo "che livello
   abbiamo" è "chi ce lo dà". */
function bonusSectionHtml(bloc) {
  if (bloc.isUnaligned) return `<p class="bs-srb-note">${bT('Unaligned nations share no alliance bonus.')}</p>`;
  const dmg = bloc.bonus
    ? `<div class="bs-srb-dmg" title="${escapeHtml(curveTooltip())}">
        <span>${bT('Damage bonus')}</span>
        <b style="color:${isPenalty(bloc.bonus.bonus) ? 'var(--ins-down)' : 'var(--ins-eco)'}">${formatBonus(bloc.bonus.bonus)}</b>
        <em>${bT('{p}% of the world core development', { p: bloc.bonus.share.toFixed(2) })}</em>
        <p class="bs-srb-do">${escapeHtml(tShared('sr_do_damage'))}</p>
      </div>` : '';
  const s = bloc.strategic;
  if (!s) return dmg;
  const dots = (l) => `<span class="wp-sr-dots">${[1, 2, 3].map(i => `<i class="${i <= l ? 'on' : ''}"></i>`).join('')}</span>`;
  const rows = s.rows.map(r => {
    const next = r.toNext == null ? tShared('sr_max') : tShared('sr_next', { n: r.toNext, l: r.level + 1 });
    const who = r.holders.map(h => `<span class="bs-srb-holder" title="${escapeHtml(h.nation.name)}">${flagImg(h.nation.code, '12px')}${h.n > 1 ? `<b>×${h.n}</b>` : ''}</span>`).join('');
    return `<tr class="${r.level ? '' : 'bs-srb-off'}">
      <td>${r.icon} ${escapeHtml(tShared('sr_res_' + r.key))}<div class="bs-srb-sub">×${r.copies} · ${escapeHtml(next)}</div><div class="bs-srb-do">${escapeHtml(tShared('sr_do_' + r.skill))}</div></td>
      <td>${dots(r.level)}</td>
      <td class="bs-srb-val${r.bonus ? ' up' : ''}">${r.bonus ? `+${r.bonus}` : '0'} ${escapeHtml(tShared('sr_sk_' + r.skill))}</td>
      <td class="bs-srb-who">${who || '<span class="bs-srb-none">—</span>'}</td>
    </tr>`;
  }).join('');
  return `${dmg}
    <div class="bs-srb-title">${bT('Strategic resources')} <span>${bT('{n} levels of 18', { n: s.levels })}</span></div>
    <table class="bs-srb-table"><tbody>${rows}</tbody></table>
    <p class="bs-srb-note">${bT('Every citizen of the member nations gets these skill bonuses. 1, 4 and 9 copies give level 1, 2 and 3; suspended members neither give nor receive, and are not known here.')}</p>`;
}

/* ══════════════════════════════════════════════════════════════
   WarEra+ — Il confronto 1 vs 2 dice chi è in vantaggio
   ------------------------------------------------------------------
   Richiesta dell'utente: «rendi più chiaro il 1 vs 2, in modo che si veda
   bene chi è in vantaggio». Ogni riga ha un verso:
   - dir 1 = di più è meglio: vince chi ha di più, nel colore del suo lato;
   - dir 0 = neutra: guerre, nemici giurati e QUOTE di build non sono né
     meglio né peggio, si mostrano senza vincitore e non contano.
   In cima il punteggio somma le righe con un verso.

   Dal 2026-10-18 nello stile del versus dei giocatori, comune a tutti i
   confronti (src/shared/versus.js): stessa richiesta, «un modo solo di
   leggere un confronto». I DUE COLORI restano quelli delle fazioni (blu e
   verde, FACTION_COLORS), passati al versus con --vs-a/--vs-b: sono già
   nei selettori qui sopra e nelle curve dei danni qui sotto, e lo stesso
   lato non deve cambiare colore a metà pagina.
   ══════════════════════════════════════════════════════════════ */
let _lastFactions = null;   // l'ultimo confronto completo disegnato: l'intro parte solo su uno nuovo
let _introPending = false;  // il prossimo mountFactionCurves fa contare il punteggio

/** Il ritratto di una fazione: le iniziali della prima alleanza nel suo
 *  colore, col numero delle alleanze se sono più d'una. */
function factionFighter(f, ids, side, leader) {
  const blocs = allStats.filter(b => ids.includes(b.id));
  if (!blocs.length) {
    return vsFighter({
      side,
      avatar: '<span class="wp-vs-av wp-vs-av-empty">?</span>',
      name: `<span class="wp-vs-name wp-vs-name-empty">${bT('Faction {n}', { n: side === 'a' ? 1 : 2 })}</span>`,
      sub: bT('Select blocs'),
    });
  }
  const first = blocs[0];
  const sigla = String(first.name || '?').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2).toUpperCase() || '?';
  // Il logo dell'alleanza sopra le iniziali: se non si carica restano quelle.
  const logo = !first.isMerged ? blocAvatarUrl(first.name) : null;
  return vsFighter({
    side, leader,
    avatar: `<span class="wp-vs-av" style="background:${first.color};color:#fff;font-size:30px">${escapeHtml(sigla)}${logo ? `<img src="${escapeHtml(logo)}" alt="" onerror="this.remove()">` : ''}${blocs.length > 1 ? `<b class="wp-vs-av-count">${blocs.length}</b>` : ''}</span>`,
    name: `<span class="wp-vs-name">${escapeHtml(f.name)}</span>`,
    lines: [blocs.length > 1 ? `<div class="wp-vs-flags">${blocs.map(b => `<span class="bs-dot" style="background:${b.color}" title="${escapeHtml(b.name)}"></span>`).join('')}</div>` : ''],
    tags: [`<span class="wp-vs-lv">${bT('{n} nations', { n: f.countryCount })}</span>`],
  });
}

/** Build di una fazione: la stessa somma di blocPlaystyle, sui membri di
 *  tutte le alleanze scelte. null se i dati non ci sono ancora. */
function factionPlaystyle(f) {
  if (!psByCountry || !f.members.length) return null;
  return blocPlaystyle({ members: f.members });
}

/* WarEra+ 2026-11-08 — righe del gruppo "Bonus d'alleanza" del 1 vs 2.
   In una funzione a parte con il suo try: un errore qui toglie il gruppo,
   non il confronto intero. */
function factionBonusRows(f1, f2, R, fi) {
  try {
    return [
      (f1.bonus && f2.bonus) ? R(f1.bonus.bonus, f2.bonus.bonus, 'Damage bonus', v => formatBonus(v)) : null,
      R(f1.strategic.levels, f2.strategic.levels, 'Strategic levels', fi),
      ...f1.strategic.rows.map((r, i) => {
        const r2 = f2.strategic.rows[i];
        if (!r.bonus && !r2.bonus) return null;
        return vsRow(`${r.icon} ${tShared('sr_sk_' + r.skill)}`, r.bonus, r2.bonus, { fmt: v => (v ? `+${v}` : '0') });
      }),
    ];
  } catch (err) {
    console.warn('WarEra+ bonus d’alleanza (1 vs 2):', err);
    return [];
  }
}

/* Cosa fa ogni bonus del gruppo qui sopra: una riga per voce mostrata
   (bonus danno sempre, le abilità solo se almeno una fazione le ha). */
function factionBonusHelp(f1, f2) {
  try {
    const items = [`<li><b>${bT('Damage bonus')}</b> — ${escapeHtml(tShared('sr_do_damage'))}</li>`];
    f1.strategic.rows.forEach((r, i) => {
      if (!r.bonus && !f2.strategic.rows[i]?.bonus) return;
      items.push(`<li><b>${r.icon} ${escapeHtml(tShared('sr_sk_' + r.skill))}</b> (${escapeHtml(tShared('sr_res_' + r.key))}) — ${escapeHtml(tShared('sr_do_' + r.skill))}</li>`);
    });
    return `<ul class="bs-srb-help">${items.join('')}</ul>
      <p class="wp-vs-note">${bT('Every citizen of the member nations gets these skill bonuses. 1, 4 and 9 copies give level 1, 2 and 3; suspended members neither give nor receive, and are not known here.')}</p>`;
  } catch (err) {
    return '';
  }
}

function cmpStats(f1, f2) {
  const fi = v => fmt(v, 0, true);
  const pct = v => v.toFixed(1) + '%';
  const segnato = v => (v > 0 ? '+' : '') + fmt(v, 0, true);
  const perCit = (f, k) => (f.totalPop ? f[k] / f.totalPop : 0);
  const media = (f, k) => (f.countryCount ? f[k] / f.countryCount : 0);
  // null = dato assente, niente riga (mai uno zero inventato).
  const R = (v1, v2, lbl, fmtFn = v => fmt(v), dir = 1) => (v1 == null || v2 == null
    ? null : vsRow(bT(lbl), Number(v1), Number(v2), { fmt: fmtFn, neutral: dir === 0 }));
  const colori = `--vs-a:${FACTION_COLORS[0]};--vs-b:${FACTION_COLORS[1]}`;
  const both = f1.countryCount && f2.countryCount;

  if (!both) {
    return `<div class="wp-vs-scope" id="bs-fcmp-stats" style="${colori}">
      <section class="wp-vs">${vsHero({
        a: factionFighter(f1, faction1Blocs, 'a', false), b: factionFighter(f2, faction2Blocs, 'b', false),
        winsA: 0, winsB: 0, verdict: bT('Pick at least one alliance on each side to compare them.'), score: false,
      })}</section>
    </div>`;
  }

  // Build dei giocatori ("mobilitazione"): quanti giocano di guerra e quanti
  // di economia, dai punti abilita' (src/mu/playstyle.js). Le QUOTE sono
  // neutre (una squadra piu' economica non e' "peggio"), i CONTEGGI no:
  // piu' giocatori di guerra sono piu' forza militare.
  const ps1 = factionPlaystyle(f1), ps2 = factionPlaystyle(f2);
  const quota = (ps, k) => (ps?.known ? (ps[k] / ps.known) * 100 : 0);
  const build = (ps1 && ps2) ? [
    R(ps1.war, ps2.war, 'War players', fi),
    R(ps1.eco, ps2.eco, 'Eco players', fi),
    R(quota(ps1, 'war'), quota(ps2, 'war'), 'War players %', pct, 0),
    R(quota(ps1, 'eco'), quota(ps2, 'eco'), 'Eco players %', pct, 0),
    R(ps1.mixed, ps2.mixed, 'Hybrid players', fi, 0),
    ps1.leveling == null || ps2.leveling == null ? null : vsRow(levelingLabel(), ps1.leveling, ps2.leveling, { fmt: fi, neutral: true }),
  ] : [];

  // Danno di oggi: solo se lo scatto giornaliero c'e' (altrimenti niente riga).
  const oggi = f => (dailyBaseline && f.members.length ? blocDamageToday({ members: f.members }) : null);

  const groups = [
    { title: bT('Size & strength'), icon: '⚔', rows: [
      R(f1.countryCount, f2.countryCount, 'Countries', fi),
      R(f1.totalPop, f2.totalPop, 'Population'),
      R(f1.totalDmg, f2.totalDmg, 'Weekly Damage'),
      R(oggi(f1), oggi(f2), 'Damage Today'),
      R(f1.totalAbsoluteDmg, f2.totalAbsoluteDmg, 'Total Damage'),
      R(f1.totalMoney, f2.totalMoney, 'Wealth'),
      R(f1.totalAllies, f2.totalAllies, 'Defensive Pacts', fi),
      R(f1.totalWars, f2.totalWars, 'Active Wars', fi, 0),
    ] },
    { title: bT('Builds · mobilization'), icon: '🎯', rows: build,
      body: build.length ? `<p class="wp-vs-note">${bT('from the skill points of each player')}. ${noteOf(ps1)}</p>`
        : psByCountry ? '' : `<p class="wp-vs-empty">${bT('Loading builds…')}</p>` },
    { title: bT('Per citizen'), icon: '👤', rows: [
      R(perCit(f1, 'totalDmg'), perCit(f2, 'totalDmg'), 'Weekly Dmg / Citizen'),
      (f1.totalCore && f2.totalCore) ? R(f1.totalDmg / f1.totalCore, f2.totalDmg / f2.totalCore, 'Dmg / Core Dev') : null,
      R(perCit(f1, 'totalMoney'), perCit(f2, 'totalMoney'), 'Wealth / Citizen'),
      R(media(f1, 'totalDev'), media(f2, 'totalDev'), 'Avg Development'),
    ] },
    // WarEra+ 2026-11-08 — i bonus d'alleanza: bonus danno e le abilità che
    // le risorse strategiche danno a ogni cittadino. Di più è meglio.
    { title: bT('Alliance bonuses'), icon: '✨', rows: (f1.strategic && f2.strategic) ? factionBonusRows(f1, f2, R, fi) : [],
      body: (f1.strategic && f2.strategic ? factionBonusHelp(f1, f2) : '') + ((f1.blocCount > 1 || f2.blocCount > 1)
        ? `<p class="wp-vs-note">${bT('A faction of several alliances is measured as if it were one alliance.')}</p>` : '') },
    { title: bT('Territory & bounty'), icon: '🗺', rows: [
      R(f1.totalRegDiff, f2.totalRegDiff, 'Regions Gained', segnato),
      R(f1.totalSworn, f2.totalSworn, 'Sworn Enemies', fi, 0),
      R(f1.totalBounty, f2.totalBounty, 'Bounty Earned'),
    ] },
  ].map(g => ({ ...g, rows: g.rows.filter(Boolean) }))
    .filter(g => g.rows.length || g.body);

  const t = vsTally(groups.flatMap(g => g.rows));
  const verdict = t.a === t.b
    ? `${bT('even')} · ${t.a}`
    : `${(t.a > t.b ? f1 : f2).name} — ${bT('ahead in {n} of {t}', { n: Math.max(t.a, t.b), t: t.tot })}`;
  // L'intro solo per un confronto nuovo: questo riquadro si ridisegna anche
  // quando arrivano le build, e le barre ripartirebbero.
  const key = [faction1Blocs.slice().sort().join(','), faction2Blocs.slice().sort().join(',')].sort().join('|');
  let intro = false;
  if (key !== _lastFactions) { _lastFactions = key; intro = animationsOn(); _introPending = intro; }

  return `<div class="wp-vs-scope" id="bs-fcmp-stats" style="${colori}">
    <section class="wp-vs${intro ? ' wp-vs-intro' : ''}">
      ${vsHero({ a: factionFighter(f1, faction1Blocs, 'a', t.a > t.b), b: factionFighter(f2, faction2Blocs, 'b', t.b > t.a), winsA: t.a, winsB: t.b, verdict, intro })}
      ${groups.map((g, gi) => vsGroup({ ...g, g: gi })).join('')}
    </section>
    <p class="wp-vs-note">${bT('Counted on {t} measures where more is better; wars, sworn enemies and build shares are shown but not scored.', { t: t.tot })}</p>
  </div>`;
}

function renderWars() {
  const wars = [];
  for (const b of allStats) for (const m of b.members) {
    if (m.wars > 0) wars.push({ ...m, blocName: b.name, blocColor: b.color });
  }
  const allMembers = allStats.flatMap(b => b.members.map(m => ({ ...m, blocName: b.name, blocColor: b.color })));
  const aligned = allStats.filter(b => !b.isUnaligned);

  // ── Metriche di sintesi globali (in cima alla scheda) ──
  const gWeekly = allStats.reduce((s, b) => s + b.totalDmg, 0);
  const gPop    = allStats.reduce((s, b) => s + b.totalPop, 0);
  const gBounty = allStats.reduce((s, b) => s + b.totalBounty, 0);
  const globalDpc = gPop ? gWeekly / gPop : 0;

  const statRow = (m, val, color = '#e6edf3') => `<div class="bs-wi">${flagImg(m.code, '16px')}
    <span style="font-weight:600">${m.name}</span>
    <span style="color:var(--wp-ov-text-dim);font-size:12px">${m.blocName}</span>
    <span style="margin-left:auto;font-weight:600;color:${color}">${val}</span>
  </div>`;

  const topWeekly = [...allMembers].sort((a,b) => b.dmg - a.dmg).slice(0, 10);
  const topTotal  = [...allMembers].sort((a,b) => b.totalDmg - a.totalDmg).slice(0, 10);
  const topPop    = [...allMembers].sort((a,b) => b.pop - a.pop).slice(0, 10);
  const topWealth = [...allMembers].sort((a,b) => b.money - a.money).slice(0, 10);
  const topDev    = [...allMembers].sort((a,b) => b.dev - a.dev).slice(0, 10);
  const topDpc    = [...allMembers].sort((a,b) => b.dpc - a.dpc).slice(0, 10);
  const topBounty = [...allMembers].sort((a,b) => b.bounty - a.bounty).slice(0, 10);
  const topAllies = [...allMembers].sort((a,b) => b.allies - a.allies).slice(0, 10);

  // ── Bar chart orizzontale per le classifiche alleanze (barra
  //    proporzionale al massimo della lista, colore = colore alleanza). ──
  const blocBar = (metric, fmtFn) => {
    const items = [...aligned].sort((a, b) => (b[metric] || 0) - (a[metric] || 0)).slice(0, 8);
    const max = Math.max(...items.map(b => b[metric] || 0), 1);
    return items.map(b => {
      const v = b[metric] || 0;
      return `<div class="bs-hbar-row">
        <div class="bs-hbar-label"><span class="bs-hbar-dot" style="background:${b.color}"></span><span title="${b.name}">${b.name}</span></div>
        <div class="bs-hbar-track"><div class="bs-hbar-fill" style="width:${(v / max * 100).toFixed(1)}%;background:${b.color}"></div></div>
        <div class="bs-hbar-val">${fmtFn(v)}</div>
      </div>`;
    }).join('') || '<p style="color:var(--wp-ov-text-dim)">' + bT('No data') + '</p>';
  };
  const dev1 = v => v.toFixed(1);

  return `
    <div class="bs-sum bs-sum-4">
      <div class="bs-sc"><div class="bs-sl">${bT('Alliances')}</div><div class="bs-sv" style="color:var(--wp-ov-text)">${aligned.length}</div></div>
      <div class="bs-sc"><div class="bs-sl">${bT('Nations at War')}</div><div class="bs-sv" style="color:var(--wp-ov-text)">${fmt(wars.length, 0, true)}</div></div>
      <div class="bs-sc"><div class="bs-sl">${bT('Avg Dmg / Citizen')}</div><div class="bs-sv" style="color:var(--wp-ov-text)">${fmt(globalDpc)}</div></div>
      <div class="bs-sc"><div class="bs-sl">${bT('Total Bounty')}</div><div class="bs-sv" style="color:var(--wp-ov-text)">${fmt(gBounty)}</div></div>
    </div>
    <div class="bs-wgrid">
      <div class="bs-wsec">
        <h3 style="margin:0 0 14px">${bT('🏆 Alliance Ranking — {m}', { m: bT('Weekly Damage') })}</h3>
        ${blocBar('totalDmg', v => fmt(v))}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 14px">${bT('🏆 Alliance Ranking — {m}', { m: bT('Total Damage') })}</h3>
        ${blocBar('totalAbsoluteDmg', v => fmt(v))}
      </div>
    </div>
    <div class="bs-wgrid">
      <div class="bs-wsec">
        <h3 style="margin:0 0 14px">${bT('🏆 Alliance Ranking — {m}', { m: bT('Population') })}</h3>
        ${blocBar('totalPop', v => fmt(v))}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 14px">${bT('🏆 Alliance Ranking — {m}', { m: bT('Wealth') })}</h3>
        ${blocBar('totalMoney', v => fmt(v))}
      </div>
    </div>
    <div class="bs-wgrid">
      <div class="bs-wsec">
        <h3 style="margin:0 0 14px">${bT('🏆 Alliance Ranking — {m}', { m: bT('Avg Development') })}</h3>
        ${blocBar('avgDev', dev1)}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 14px">${bT('🏆 Alliance Ranking — {m}', { m: bT('Weekly Dmg / Citizen') })}</h3>
        ${blocBar('dpc', v => fmt(v))}
      </div>
    </div>
    <div class="bs-wgrid">
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Weekly Damage') })}</h3>
        ${topWeekly.map(m => statRow(m, fmt(m.dmg), 'var(--wp-ov-text)')).join('')}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Total Damage') })}</h3>
        ${topTotal.map(m => statRow(m, fmt(m.totalDmg), 'var(--wp-ov-text)')).join('')}
      </div>
    </div>
    <div class="bs-wgrid">
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Dmg / Citizen') })}</h3>
        ${topDpc.map(m => statRow(m, fmt(m.dpc), 'var(--wp-ov-text)')).join('')}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Development') })}</h3>
        ${topDev.map(m => statRow(m, m.dev.toFixed(1), '#a371f7')).join('')}
      </div>
    </div>
    <div class="bs-wgrid">
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Population') })}</h3>
        ${topPop.map(m => statRow(m, fmt(m.pop), '#e6edf3')).join('')}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Wealth') })}</h3>
        ${topWealth.map(m => statRow(m, fmt(m.money), 'var(--ins-eco)')).join('')}
      </div>
    </div>
    <div class="bs-wgrid bs-wgrid-last">
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Bounty') })}</h3>
        ${topBounty.map(m => statRow(m, fmt(m.bounty), 'var(--wp-ov-text)')).join('')}
      </div>
      <div class="bs-wsec">
        <h3 style="margin:0 0 10px">${bT('Top 10 {m}', { m: bT('Defensive Pacts') })}</h3>
        ${topAllies.map(m => statRow(m, `🤝 ${m.allies}`, 'var(--ins-eco)')).join('')}
      </div>
    </div>`;
}

/* ── Merge Menu (visivo) ── */
/** Menu del + sulla card di un blocco. Due modi di far crescere lo stesso
 *  blocco, che prima erano uno solo: fondere un'altra alleanza (com'era) o
 *  aggiungere UNA nazione (nuovo) — il drag&drop restava l'unico modo di
 *  spostare una singola nazione, scomodo con 180 pillole sparse su venti
 *  card e fuori portata su touch. */
function showAddMenu(srcBlocId, srcBlocName) {
  document.querySelectorAll('.bs-merge-overlay').forEach(el => el.remove());
  const others = allStats.filter(b => b.id !== srcBlocId);
  const srcBloc = allStats.find(b => b.id === srcBlocId);
  const own = new Set((srcBloc?.members || []).map(m => m.id));
  // Tutte le nazioni che NON stanno gia' qui dentro, con il blocco di
  // provenienza scritto accanto: spostarne una e' una riassegnazione, e va
  // vista come tale prima di cliccare.
  const nations = [];
  for (const b of allStats) {
    for (const m of b.members) {
      if (own.has(m.id)) continue;
      nations.push({ ...m, from: b.name, fromColor: b.color });
    }
  }
  nations.sort((a, b) => a.name.localeCompare(b.name));
  if (!others.length && !nations.length) return;

  const overlay = document.createElement('div');
  overlay.className = 'bs-merge-overlay';
  const menu = document.createElement('div');
  menu.className = 'bs-merge-menu';
  menu.innerHTML = `
    <div class="bs-merge-close">✕</div>
    <h3>${escapeHtml(bT('Add to "{name}"', { name: srcBlocName }))}</h3>
    <div class="bs-add-tabs">
      <button class="bs-add-tab active" data-add-tab="nations">${bT('Nations ({n})', { n: nations.length })}</button>
      <button class="bs-add-tab" data-add-tab="blocs">${bT('Merge alliance ({n})', { n: others.length })}</button>
    </div>
    <div class="bs-add-pane" data-add-pane="nations">
      <input class="bs-add-search" id="bs-add-search" type="text" placeholder="${bT('Filter nations…')}" autocomplete="off">
      <div class="bs-nation-list">
        ${nations.map(n => `
          <div class="bs-nation-option" data-nid="${n.id}" data-name="${n.name.toLowerCase()}">
            <span class="bs-nation-name"><span class="bs-nation-box"></span>${flagImg(n.code, '16px')} ${n.name}</span>
            <span class="bs-nation-from" style="color:${n.fromColor}">${n.from}</span>
          </div>
        `).join('') || '<div class="bs-add-empty">' + bT('Every nation is already here.') + '</div>'}
      </div>
      <div class="bs-add-actions">
        <span class="bs-add-count" id="bs-add-count">${bT('None selected')}</span>
        <button class="bs-add-plain" id="bs-add-all">${bT('Select shown')}</button>
        <button class="bs-add-plain" id="bs-add-none">${bT('Clear')}</button>
        <button class="bs-newbtn" id="bs-add-confirm" disabled>${bT('Add selected')}</button>
      </div>
    </div>
    <div class="bs-add-pane" data-add-pane="blocs" hidden>
      <div class="bs-merge-grid">
        ${others.map(b => `
          <div class="bs-merge-option" data-target-id="${b.id}">
            <div class="bs-merge-color" style="background:${b.color}"></div>
            <span class="bs-merge-name">${b.name}</span>
          </div>
        `).join('') || '<div class="bs-add-empty">' + bT('No other alliance to merge with.') + '</div>'}
      </div>
    </div>
  `;
  overlay.appendChild(menu);
  document.body.appendChild(overlay);
  registraPopup(); // WarEra+: Indietro lo chiude (app/backNav.js)

  const closeMenu = () => overlay.remove();
  menu.querySelector('.bs-merge-close').onclick = closeMenu;
  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeMenu(); });

  menu.querySelectorAll('.bs-add-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      const which = tab.dataset.addTab;
      menu.querySelectorAll('.bs-add-tab').forEach(t => t.classList.toggle('active', t === tab));
      menu.querySelectorAll('.bs-add-pane').forEach(pane => { pane.hidden = pane.dataset.addPane !== which; });
    });
  });

  const search = menu.querySelector('#bs-add-search');
  if (search) {
    search.addEventListener('input', () => {
      const q = search.value.toLowerCase().trim();
      menu.querySelectorAll('.bs-nation-option').forEach(opt => {
        opt.hidden = q ? !opt.dataset.name.includes(q) : false;
      });
    });
    search.focus();
  }

  /* Selezione multipla: un click segna, non sposta. Spostare subito
     obbligava a riaprire il menu per ogni nazione, e a rileggere ogni volta
     un elenco che si accorcia sotto le dita. Il trasferimento avviene una
     volta sola, alla conferma: un solo computeBlocStats e un solo ridisegno
     anche per venti nazioni. */
  const selected = new Set();
  const countEl = menu.querySelector('#bs-add-count');
  const confirmBtn = menu.querySelector('#bs-add-confirm');
  const syncSelection = () => {
    if (!countEl || !confirmBtn) return;
    countEl.textContent = selected.size ? bT('{n} selected', { n: selected.size }) : bT('None selected');
    confirmBtn.disabled = !selected.size;
    confirmBtn.textContent = selected.size > 1 ? bT('Add {n} nations', { n: selected.size }) : bT('Add selected');
  };
  const toggleOption = (opt, force) => {
    const on = force == null ? !selected.has(opt.dataset.nid) : force;
    if (on) selected.add(opt.dataset.nid); else selected.delete(opt.dataset.nid);
    opt.classList.toggle('selected', on);
  };
  const confirmAdd = () => {
    if (!selected.size) return;
    addNationsToBloc([...selected], srcBlocId);
    closeMenu();
  };

  menu.querySelectorAll('.bs-nation-option').forEach(opt => {
    opt.addEventListener('click', () => { toggleOption(opt); syncSelection(); });
  });
  // "Select shown" lavora sul filtro attivo: con la ricerca è il modo di
  // spostare in blocco tutte le nazioni di un'alleanza sola.
  menu.querySelector('#bs-add-all')?.addEventListener('click', () => {
    menu.querySelectorAll('.bs-nation-option').forEach(opt => { if (!opt.hidden) toggleOption(opt, true); });
    syncSelection();
  });
  menu.querySelector('#bs-add-none')?.addEventListener('click', () => {
    menu.querySelectorAll('.bs-nation-option').forEach(opt => toggleOption(opt, false));
    syncSelection();
  });
  confirmBtn?.addEventListener('click', confirmAdd);
  search?.addEventListener('keydown', e => { if (e.key === 'Enter') confirmAdd(); });
  syncSelection();

  menu.querySelectorAll('.bs-merge-option').forEach(opt => {
    opt.addEventListener('click', () => {
      const targetId = opt.dataset.targetId;
      const target = allStats.find(b => b.id === targetId);
      if (!target) { closeMenu(); return; }

      const expandMerge = name => mergedBlocs.has(name) ? mergedBlocs.get(name).originals.flatMap(expandMerge) : [name];
      const combined = [...new Set([...expandMerge(srcBlocId), ...expandMerge(targetId)])];
      if (combined.length > 1) {
        const newId = `merge_${++mergeCounter}`;
        mergedBlocs.set(newId, { displayName: combined.join(' + '), originals: combined });
        if (mergedBlocs.has(srcBlocId)) mergedBlocs.delete(srcBlocId);
        if (mergedBlocs.has(targetId)) mergedBlocs.delete(targetId);
        allStats = computeBlocStats();
        buildUI();
        trackEvent('bloc-stats-merge', { a: srcBlocName, b: target.name });
      }
      closeMenu();
    });
  });
}

/** Stessa logica del drop di una pillola su una card (vedi il listener
 *  'drop'): su un blocco fuso vale il primo degli originali, e finire negli
 *  Unaligned significa togliere la riassegnazione, non aggiungerne una.
 *  Prende una LISTA perché il menu permette la selezione multipla: ricalcolo
 *  e ridisegno una volta sola in fondo, non una per nazione. */
function addNationsToBloc(nationIds, blocId) {
  const bloc = allStats.find(b => b.id === blocId);
  const target = mergedBlocs.has(blocId) ? mergedBlocs.get(blocId).originals[0] : blocId;
  for (const nationId of nationIds) {
    if (bloc?.isUnaligned) {
      removeNation(nationId);
    } else {
      removedNations.delete(nationId);
      manualAssign.set(nationId, target);
    }
  }
  allStats = computeBlocStats();
  buildUI();
}

/** Toglie una nazione dalla sua alleanza: finisce fra gli Unaligned, da dove
 *  si può rimettere dove si vuole. Non basta cancellare la riassegnazione
 *  manuale — quella riporterebbe la nazione nell'alleanza vera di partenza —
 *  quindi l'id entra anche in removedNations. */
function removeNation(nationId) {
  manualAssign.delete(nationId);
  removedNations.add(nationId);
}

function removeNationFromBloc(nationId) {
  removeNation(nationId);
  allStats = computeBlocStats();
  buildUI();
}

/* ── Search event ── */
function attachSearchEvent(c) {
  const si = c.querySelector('#bs-search');
  if (!si) return;
  si.addEventListener('input', e => {
    const q = e.target.value.toLowerCase().trim(), rd = c.querySelector('#bs-results');
    if (!q) { rd.innerHTML = ''; return; }
    if (!searchTracked) { searchTracked = true; trackEvent('bloc-stats-search'); }
    const hits = [];
    for (const b of allStats) for (const m of b.members) if (m.name.toLowerCase().includes(q)) hits.push({ ...m, blocName: b.name, blocColor: b.color });
    rd.innerHTML = hits.length
      ? `<div class="bs-grid">${hits.slice(0, 20).map(m => `
          <div class="bs-card" style="border-top:3px solid ${m.blocColor}">
            <div class="bs-hdr" style="background:linear-gradient(135deg,${withAlpha(m.blocColor, .19)},${withAlpha(m.blocColor, .03)})">
              <span style="display:flex;align-items:center;gap:8px">${flagImg(m.code, '18px')} ${m.name}</span>
              <span style="font-size:12px;color:var(--wp-ov-text-dim)">${m.blocName}</span>
            </div>
            <div class="bs-stats-row">
              <div class="bs-chip">👥 ${fmt(m.pop, 2)}</div>
              <div class="bs-chip">🔥 ${bT('Wk')} ${fmt(m.dmg)}</div>
              <div class="bs-chip">💥 ${bT('Tot')} ${fmt(m.totalDmg)}</div>
              <div class="bs-chip">💰 ${fmt(m.money)}</div>
              <div class="bs-chip">⚔️ ${bT('Wars')}: ${m.wars}</div>
              <div class="bs-chip">🤝 ${bT('Pacts')}: ${m.allies}</div>
            </div>
          </div>`).join('')}</div>`
      : '<p style="color:var(--wp-ov-text-dim);text-align:center;padding:20px">' + bT('No nations found') + '</p>';
  });
}

/* ── Eventi principali (Drag & Drop, click) ── */
function attachEvents(c) {
  wireTabKeys(c);
  c.addEventListener('click', e => {
    const tab = e.target.closest('.bs-tab');
    if (tab) { currentTab = tab.dataset.tab; buildUI(); return; }

    const th = e.target.closest('.bs-tbl th[data-tsort]');
    if (th) {
      const k = th.dataset.tsort;
      // Stessa colonna: inverte. Colonna nuova: dal più alto (dal primo in
      // ordine alfabetico per il nome, che "più alto" non ce l'ha).
      if (tableSort.key === k) tableSort.dir *= -1;
      else tableSort = { key: k, dir: k === 'name' ? 1 : -1 };
      const host = document.getElementById('bs-alliance-table');
      if (host) host.outerHTML = allianceTableHtml();
      return;
    }

    const tblRow = e.target.closest('.bs-tbl tr[data-tbl-bloc]');
    if (tblRow) { openBlocDetail(tblRow.dataset.tblBloc); return; }

    const mergeBtn = e.target.closest('.bs-mergebtn');
    if (mergeBtn) {
      e.stopPropagation();
      const srcId = mergeBtn.dataset.mergeSrc;
      const srcName = allStats.find(b => b.id === srcId)?.name || srcId;
      showAddMenu(srcId, srcName);
      return;
    }

    // PRIMA di hdrClick: nelle schede la 📌 sta dentro l'intestazione, che al
    // clic aprirebbe le statistiche del blocco. Stesso motivo per cui qui
    // sotto l'intestazione si esclude ✂/✕ e il ＋.
    const pin = e.target.closest('[data-pin]');
    if (pin) {
      e.stopPropagation();
      togglePinnedBloc(pin.dataset.pin);
      return;
    }

    const hdrClick = e.target.closest('[data-bloc-id]');
    if (hdrClick && !e.target.closest('.bs-split-btn') && !e.target.closest('.bs-pill')
        && !e.target.closest('.bs-mergebtn') && !e.target.closest('.bs-pin-btn')) {
      openBlocDetail(hdrClick.dataset.blocId);
      return;
    }

    // Prima del click sulla pastiglia, che apre la scheda della nazione.
    const removeNation = e.target.closest('[data-remove-nation]');
    if (removeNation) {
      e.stopPropagation();
      removeNationFromBloc(removeNation.dataset.removeNation);
      return;
    }

    const pill = e.target.closest('.bs-pill');
    if (pill && !pill.classList.contains('dragging')) {
      e.preventDefault();
      showPopup(pill.dataset.nid);
      return;
    }

    const newAlliance = e.target.closest('#bs-new-alliance');
    if (newAlliance) {
      createCustomBloc();
      return;
    }

    /* WarEra+ — "Show on map": il builder risponde con dei numeri, la
       mappa risponde con una forma (contiguita', enclave, chi resta in
       mezzo). Si passa `allStats`, cioe' esattamente i blocchi che si
       stanno guardando qui, a builderPreview.js, che chiude questa pagina
       e dipinge la vista Alleanze. Import dinamico + catch: se il chunk
       non arriva il builder resta usabile com'e' sempre stato. */
    const showMap = e.target.closest('#bs-show-on-map');
    if (showMap) {
      showMap.disabled = true;
      import('./builderPreview.js')
        .then(m => {
          if (!m.enterBuilderPreview(allStats)) {
            showMap.disabled = false;
            const label = showMap.textContent;
            showMap.textContent = '🗺️ Nothing to show yet';
            setTimeout(() => { showMap.textContent = label; }, 2200);
            return;
          }
          trackEvent('bloc-builder-map-preview', { blocs: allStats.filter(b => !b.isUnaligned && b.countryCount).length });
        })
        .catch(err => {
          console.error('[bloc-stats] anteprima mappa non disponibile:', err);
          showMap.disabled = false;
        });
      return;
    }

    const dissolve = e.target.closest('[data-dissolve]');
    if (dissolve) {
      e.stopPropagation();
      dissolveBloc(dissolve.dataset.dissolve);
      return;
    }

    const restore = e.target.closest('[data-restore]');
    if (restore) {
      e.stopPropagation();
      restoreBloc(restore.dataset.restore);
      return;
    }

    // Verso dell'ordinamento: il criterio sta nel <select> qui accanto
    // (gestito da 'change', in fondo a questa funzione).
    if (e.target.closest('#bs-builder-dir')) {
      builderSort = { ...builderSort, dir: builderSort.dir * -1 };
      buildUI();
      return;
    }

    const viewBtn = e.target.closest('[data-bview]');
    if (viewBtn) {
      builderView = viewBtn.dataset.bview;
      buildUI();
      return;
    }

    // Intestazioni della tabella del builder: ordinamento proprio, separato da
    // quello della panoramica (data-tsort), che ha colonne diverse.
    const bth = e.target.closest('.bs-btbl th[data-bsort]');
    if (bth) {
      const k = bth.dataset.bsort;
      if (builderSort.key === k) builderSort.dir *= -1;
      else builderSort = { key: k, dir: k === 'name' ? 1 : -1 };
      buildUI();
      return;
    }

    const split = e.target.closest('.bs-split-btn');
    if (split) {
      mergedBlocs.delete(split.dataset.split);
      allStats = computeBlocStats();
      buildUI();
      return;
    }

    const factionReset = e.target.closest('#bs-faction-reset');
    if (factionReset) {
      faction1Blocs = [];
      faction2Blocs = [];
      buildUI();
      return;
    }

    const bi = e.target.closest('.bs-bi');
    if (bi) {
      const id = bi.dataset.bloc, f = parseInt(bi.dataset.faction);
      if (f === 1) { faction1Blocs = faction1Blocs.includes(id) ? faction1Blocs.filter(x => x !== id) : [...faction1Blocs, id]; faction2Blocs = faction2Blocs.filter(x => x !== id); }
      else { faction2Blocs = faction2Blocs.includes(id) ? faction2Blocs.filter(x => x !== id) : [...faction2Blocs, id]; faction1Blocs = faction1Blocs.filter(x => x !== id); }
      buildUI();
      return;
    }

    const quickAdd = e.target.closest('.bs-addbtn[data-bloc]');
    if (quickAdd) {
      e.stopPropagation();
      const blocId = quickAdd.dataset.bloc;
      const f = parseInt(quickAdd.dataset.faction);
      if (f === 1) { faction1Blocs = faction1Blocs.includes(blocId) ? faction1Blocs.filter(x => x !== blocId) : [...faction1Blocs, blocId]; faction2Blocs = faction2Blocs.filter(x => x !== blocId); }
      else { faction2Blocs = faction2Blocs.includes(blocId) ? faction2Blocs.filter(x => x !== blocId) : [...faction2Blocs, blocId]; faction1Blocs = faction1Blocs.filter(x => x !== blocId); }
      buildUI();
      return;
    }

    const add = e.target.closest('.bs-addbtn[data-addf]');
    if (add) {
      e.stopPropagation();
      const f = parseInt(add.dataset.addf);
      const avail = allStats.filter(b => !faction1Blocs.includes(b.id) && !faction2Blocs.includes(b.id));
      if (avail.length) {
        const rnd = avail[Math.floor(Math.random() * avail.length)];
        if (f === 1) faction1Blocs = [...faction1Blocs, rnd.id]; else faction2Blocs = [...faction2Blocs, rnd.id];
        buildUI();
      }
      return;
    }

    if (e.target.classList.contains('bs-popup-overlay')) {
      e.target.remove();
      document.querySelector('.bs-popup')?.remove();
    }
  });

  /* Il criterio d'ordinamento e' un <select>: il click delegato non basta,
     serve 'change'. Cambiare criterio riparte dal verso naturale (A→Z per il
     nome, dal piu' grande per i numeri), come il primo clic su una colonna. */
  c.addEventListener('change', e => {
    const sel = e.target.closest('#bs-builder-sort');
    if (!sel) return;
    const def = builderSortDef(sel.value);
    builderSort = { key: def.key, dir: def.text ? 1 : -1 };
    buildUI();
  });

  c.addEventListener('dragstart', e => {
    const pill = e.target.closest('.bs-pill');
    // Nella tabella il "manico" dell'alleanza è la cella del nome, nelle
    // schede l'intestazione: si guarda l'attributo invece della classe, così
    // le due viste restano un percorso solo.
    const hdr = e.target.closest('[data-bloc-drag]');
    if (pill) {
      dragData = { type: 'nation', id: pill.dataset.nid };
      e.dataTransfer.setData('text/plain', JSON.stringify(dragData));
      pill.style.opacity = '.4';
      e.stopPropagation();
    } else if (hdr && hdr.dataset.blocDrag) {
      const card = hdr.closest('.bs-card') || hdr.closest('tr');
      if (card) {
        dragData = { type: 'bloc', id: hdr.dataset.blocDrag };
        e.dataTransfer.setData('text/plain', JSON.stringify(dragData));
        card.classList.add('dragging');
      }
    }
  });

  c.addEventListener('dragend', e => {
    document.querySelectorAll('.bs-pill, .bs-card').forEach(el => el.style.opacity = '');
    // [data-drop-bloc] copre sia le schede sia le righe della tabella.
    document.querySelectorAll('.bs-card, [data-drop-bloc]').forEach(el => el.classList.remove('dragging', 'drag-over'));
    dragData = null;
  });

  c.addEventListener('dragover', e => {
    const card = e.target.closest('[data-drop-bloc]');
    if (card) { e.preventDefault(); card.classList.add('drag-over'); }
  });

  c.addEventListener('dragleave', e => {
    const card = e.target.closest('[data-drop-bloc]');
    if (card) card.classList.remove('drag-over');
  });

  c.addEventListener('drop', e => {
    e.preventDefault();
    const card = e.target.closest('[data-drop-bloc]');
    if (!card || !dragData) return;
    card.classList.remove('drag-over');
    const target = card.dataset.dropBloc;

    if (dragData.type === 'nation') {
      let resolvedTarget = target;
      if (target === 'unaligned') {
        // Trascinare una nazione sugli Unaligned ora la toglie davvero
        // dall'alleanza: prima cancellava solo la riassegnazione manuale, e
        // una nazione di un'alleanza vera ci rientrava al primo ricalcolo.
        removeNation(dragData.id);
      } else {
        removedNations.delete(dragData.id);
        if (mergedBlocs.has(target)) resolvedTarget = mergedBlocs.get(target).originals[0];
        manualAssign.set(dragData.id, resolvedTarget);
      }
      allStats = computeBlocStats();
      buildUI();
    } else if (dragData.type === 'bloc' && dragData.id !== target) {
      const expandMerge = (name) => {
        if (mergedBlocs.has(name)) return mergedBlocs.get(name).originals.flatMap(expandMerge);
        return [name];
      };
      const sourceOriginals = expandMerge(dragData.id);
      const targetOriginals = expandMerge(target);
      const combined = [...new Set([...sourceOriginals, ...targetOriginals])];

      if (combined.length > 1) {
        const displayName = combined.join(' + ');
        const newMergeId = `merge_${++mergeCounter}`;
        mergedBlocs.set(newMergeId, { displayName, originals: combined });
        if (mergedBlocs.has(dragData.id)) mergedBlocs.delete(dragData.id);
        if (mergedBlocs.has(target)) mergedBlocs.delete(target);
        allStats = computeBlocStats();
        buildUI();
      }
    }
  });
}