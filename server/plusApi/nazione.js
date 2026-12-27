/* ══════════════════════════════════════════════════════════════════════
   AREA RISERVATA — la mia nazione
   ----------------------------------------------------------------------
   Fino a qui l'area riservata era un posto per chi aveva un POTERE: il
   comandante che chiede un contratto, il ministro che lo approva. Un
   cittadino senza cariche entrava e trovava il suo profilo e nient'altro.

   Questo router rovescia la domanda: non «cosa puoi fare» ma «cosa puoi
   vedere», e un cittadino di una nazione abilitata può vedere la sua
   nazione — tesoro, governo, battaglie, regioni con le loro difese, cosa
   si accende ai confini, come stanno i nemici. I contratti restano dove
   erano, per chi ha i poteri; questo sta davanti, per tutti.

   ── PERCHÉ SUL SERVER, SE I DATI SONO PUBBLICI ────────────────────────
   Presi uno per uno lo sono tutti. Tre ragioni per non rifarli nel
   browser:

     · la SORVEGLIANZA DEI CONFINI deve girare anche quando nessuno guarda,
       o un avviso arriva quando qualcuno apre la pagina — cioè tardi;
     · il potenziale dei NEMICI vuole `user.getUserLite` su novanta
       giocatori per nazione: dieci ministri che aprono la vista sarebbero
       novecento richieste, qui sono novanta ogni dieci minuti;
     · il resto sono sei letture di cache diverse che il server fa sulla
       loopback e il browser farebbe attraverso internet.

   ── CHI VEDE COSA ─────────────────────────────────────────────────────
   Tutto il router sta dietro al filtro nazione (nazioni.js): solo le
   nazioni abilitate. Dentro, la pagina la vedono in tre:

     · il GOVERNO, per carica (`gestisceNazione`: presidente, vice,
       ministri — il congresso no, è parlamento). Calcolata dal gioco
       come ogni ruolo: chi è eletto entra, chi decade esce;
     · i giocatori che il governo SCEGLIE (tabella nation_access). Devono
       essere cittadini di quella nazione, e servono comunque Discord e il
       personaggio collegato: la riga dice "questo personaggio", il login
       dice "sono io";
     · gli amministratori del tool.

   Il cittadino qualunque no — decisione del 2026-09-10, dopo una prima
   versione aperta a tutti i cittadini: basi nemiche e pillole altrui
   sono cose che un governo sceglie con chi condividere. A lui il 403
   porta i nomi del governo, così la vista dice a chi chiedere invece di
   dire solo di no.

   La nazione è quella del GIOCATORE (`derivati.countryId`), non una
   scelta: un cittadino italiano vede l'Italia. Un amministratore può
   passare `?paese=` per guardarne un'altra — serve a rispondere a «a me
   non si vede», come la lente — e senza personaggio collegato vede la
   prima delle nazioni abilitate invece di una pagina vuota.

   Le SCRITTURE sono tutte del governo, come la lista permessi: il canale
   Discord degli avvisi di confine e chi altro può vedere la pagina.
   ══════════════════════════════════════════════════════════════════════ */

const express = require('express');
const { calcolaEffettivi } = require('./roles');
const { nazioniAmmesse, alleanzaAmmessa, leaderAlleanza } = require('./nazioni');
const {
  getWebhook, setWebhook, deleteWebhook, audit, getAccountById, findAccountByWarUserId,
  accessiNazione, haAccessoNazione, aggiungiAccessoNazione, togliAccessoNazione,
} = require('./db');
const { urlWebhookValido } = require('./notify');
const { trpcGet, trpcBatch } = require('./wareraApi');
const {
  regioniMappa, paesiMappa, paeseLive, governo, nomiUtenti,
  battaglieVive, baseDannoGiornaliero, bonifici, timeline,
  cittadiniTutti, conteggiCittadini, aziendeEstero, eventiTicker, archivioBattaglie, speseGuerra, direttorioMu, elezioniDi, memo,
} = require('./fonti');
const { quadroConfini, attivazioniAlleanza, relazione } = require('./confini');
const { quadroNemici, giocatoriNemico, idNemici } = require('./nemici');
const { estrai, riferimento } = require('./istantanee');

const FINESTRA_BONIFICI_MS = 72 * 3600_000;

const { membriGoverno } = require('./governo');

// Carica di gioco → chiave della vista (src/private/i18nNazione.js).
// WarEra+ 2026-11-08: i ministri sono un elenco (fino a 20, vedi
// governo.js); le cariche nuove hanno chiavi nuove, e il client che non
// le conosce mostra il titolo personalizzato o la chiave stessa.
const CARICHE = {
  president: 'presidente',
  vicePresident: 'vice',
  minOfDefense: 'difesa',
  minOfForeignAffairs: 'esteri',
  minOfEconomy: 'economia',
  minOfInterior: 'interno',
  minOfCommunication: 'comunicazione',
  chiefOfStaff: 'gabinetto',
  advisor: 'consigliere',
};

const rk = (r) => (r ? { valore: r.value ?? null, rank: r.rank ?? null, tier: r.tier ?? null } : null);

/** Il valore di una promessa andata a buon fine, null altrimenti: ogni
 *  pezzo del quadro fallisce per conto suo e si dice "non disponibile"
 *  al posto suo, invece di portarsi dietro tutto il resto. */
const esito = (r) => (r.status === 'fulfilled' ? r.value : null);

// ---------------------------------------------------------------------------
// Il quadro
// ---------------------------------------------------------------------------

function formaPaese(n, paesi) {
  const r = n.rankings || {};
  const ora = Date.now();
  // ⚠️ Gli alleati sono chi sta nella stessa ALLEANZA, non il campo
  // `allies`: quello è fermo al 10 giugno 2026 (vedi relazione() in
  // confini.js). La nazione letta in diretta porta `allianceId`; se una
  // risposta vecchia non lo avesse, lo si prende dall'elenco.
  const alleanza = n.allianceId ?? paesi?.get(n._id)?.allianceId ?? null;
  const alleati = alleanza && paesi
    ? [...paesi.values()].filter((x) => x._id !== n._id && x.allianceId === alleanza).map((x) => x._id)
    : [];
  return {
    id: n._id,
    nome: n.name,
    codice: n.code,
    fonte: n._fonte || 'cache',
    letto: n._letto || null,
    // ⚠️ Il tesoro è `rankings.countryWealth`, NON `money`. `money` è un
    // campo FERMO: 398,2651000000014 identico al decimale per più di un
    // giorno, mentre il tesoro incassa la tassa sul reddito ogni ora.
    // Verificato l'11/09 alle 15:03 UTC: countryWealth 5.213,18 = la voce
    // "Inventario 5.213K" della pagina Account del governo in gioco. Il
    // gioco lo ricalcola una volta all'ora (verso le hh:01), come tutte le
    // classifiche. Il resto del tool leggeva già così (countryPanel,
    // blocStats, metrics): era solo questa scheda a sbagliare.
    tesoro: r.countryWealth?.value ?? null,
    tasse: n.taxes || null,
    popolazione: n.currentPopulation ?? null,
    popolazioneAttiva: rk(r.countryActivePopulation),
    sviluppo: rk(r.countryDevelopment),
    dannoSettimana: rk(r.weeklyCountryDamages),
    dannoPerCittadino: rk(r.weeklyCountryDamagesPerCitizen),
    dannoTotale: rk(r.countryDamages),
    tesoroRank: rk(r.countryWealth),
    // ⚠️ Incassato dai cittadini, NON speso dal governo: vedi
    // country-bounty-is-earned-not-spent e battleArchive.js.
    taglieIncassate: rk(r.countryBounty),
    bonusProduzione: rk(r.countryProductionBonus),
    regioniDiff: rk(r.countryRegionDiff),
    disordini: n.unrest ? { barra: n.unrest.bar ?? 0, max: n.unrest.barMax ?? null } : null,
    risorse: n.strategicResources?.resources ? Object.fromEntries(
      Object.entries(n.strategicResources.resources).map(([k, v]) => [k, (v || []).length])) : {},
    bonusStrategici: n.strategicResources?.bonuses || null,
    specializzazione: n.specializedItem || null,
    // v0.27: entrate del tesoro (ORARIE, il client le porta al giorno) e
    // tipo di governo. Senza `govType` una nazione v0.27 è Provvisoria.
    rendita: n.income || null,
    governo: n.govType || (n.income ? 'provisional' : null),
    governoDal: n.dates?.govTypeChangedAt || null,
    alleanza,
    alleati,
    guerre: n.warsWith || [],
    nemicoGiurato: n.enemy || null,
    patti: n.defensivePacts || [],
    nap: Object.entries(n.nonAggressionUntil || {})
      .map(([id, fino]) => ({ id, fino: Date.parse(fino) || null }))
      .filter((x) => x.fino && x.fino > ora)
      .sort((a, b) => a.fino - b.fino),
    discord: n.discordUrl || null,
  };
}

async function formaGoverno(countryId) {
  const g = await governo(countryId);
  if (!g) return null;
  const membri = membriGoverno(g);
  const nomi = await nomiUtenti([...new Set(membri.map((m) => m.user))]);
  const persona = (id) => (id ? { id, nome: nomi[id]?.username || null, avatar: nomi[id]?.avatarUrl || null } : null);
  const cariche = membri.map((m) => ({ carica: CARICHE[m.carica] || m.carica, titolo: m.customTitle || null, persona: persona(m.user) }));
  // Presidente e vice restano sempre in elenco, anche vuoti: "carica
  // vacante" è un'informazione, un ministro che non c'è no (sono a scelta).
  if (!g.president) cariche.unshift({ carica: 'presidente', titolo: null, persona: null });
  if (!g.vicePresident) cariche.splice(1, 0, { carica: 'vice', titolo: null, persona: null });
  return { cariche, congresso: (g.congressMembers || []).length };
}

/** Le battaglie in corso in cui la nazione è uno dei due schieramenti. */
function formaBattaglie(elenco, countryId, reg) {
  return (elenco || [])
    .filter((b) => b?.isActive !== false
      && (b.attacker?.country === countryId || b.defender?.country === countryId))
    .map((b) => {
      const lato = b.attacker?.country === countryId ? 'attacker' : 'defender';
      const altro = lato === 'attacker' ? 'defender' : 'attacker';
      const cr = b.currentRound || {};
      const regione = b.defender?.region || b.attacker?.region || null;
      return {
        id: b._id,
        tipo: b.type || null,
        regioneId: regione,
        regione: reg?.[regione]?.name || null,
        lato,
        avversario: b[altro]?.country || null,
        round: { noi: b[lato]?.wonRoundsCount ?? 0, loro: b[altro]?.wonRoundsCount ?? 0, perVincere: b.roundsToWin ?? null },
        punti: { noi: cr[lato]?.points ?? null, loro: cr[altro]?.points ?? null },
        // Il danno di TUTTA la battaglia (`attacker.damages`), non del solo
        // round in corso: la prima versione leggeva `currentRound` e una
        // battaglia al terzo round mostrava un terzo del danno, appena
        // girato il round quasi zero. Quello del round resta a parte.
        danno: { noi: b[lato]?.damages ?? 0, loro: b[altro]?.damages ?? 0 },
        dannoRound: { noi: cr[lato]?.damages ?? 0, loro: cr[altro]?.damages ?? 0 },
        inizio: Date.parse(b.createdAt || '') || null,
      };
    })
    .sort((a, b) => (b.danno.noi + b.danno.loro) - (a.danno.noi + a.danno.loro));
}

function formaBonifici(body, countryId) {
  const da = Date.now() - FINESTRA_BONIFICI_MS;
  const righe = (body?.data || []).filter((x) => x.a >= da && (x.f === countryId || x.t === countryId));
  const entrati = righe.filter((x) => x.t === countryId).map((x) => ({ paese: x.f, soldi: x.m, at: x.a }));
  const usciti = righe.filter((x) => x.f === countryId).map((x) => ({ paese: x.t, soldi: x.m, at: x.a }));
  const tot = (l) => l.reduce((t, x) => t + (x.soldi || 0), 0);
  // Due settimane per nazione: con chi scambiamo soldi, non solo le ultime
  // righe. L'archivio copre dal 30/08 (coverageFrom): prima non si sa.
  const da14 = Date.now() - 14 * 24 * 3600_000;
  const perPaese = new Map();
  for (const x of body?.data || []) {
    if (!(x.a >= da14) || (x.f !== countryId && x.t !== countryId)) continue;
    const altro = x.f === countryId ? x.t : x.f;
    const p = perPaese.get(altro) || { paese: altro, entrati: 0, usciti: 0 };
    if (x.t === countryId) p.entrati += x.m || 0; else p.usciti += x.m || 0;
    perPaese.set(altro, p);
  }
  const partner = [...perPaese.values()].sort((a, b) => (b.entrati + b.usciti) - (a.entrati + a.usciti));
  return {
    finestraOre: FINESTRA_BONIFICI_MS / 3600_000,
    coverageFrom: body?.coverageFrom ?? null,
    entrati: entrati.sort((a, b) => b.at - a.at),
    usciti: usciti.sort((a, b) => b.at - a.at),
    totaleEntrati: tot(entrati),
    totaleUsciti: tot(usciti),
    quattordici: {
      entrati: partner.reduce((t, p) => t + p.entrati, 0),
      usciti: partner.reduce((t, p) => t + p.usciti, 0),
      partner: partner.slice(0, 8),
    },
  };
}

/** Il danno di oggi = cumulato settimanale di adesso meno quello delle
 *  02:00. Negativo vuol dire che il contatore settimanale è ripartito nel
 *  frattempo: non si inventa un numero, si dice che non c'è. Stessa regola
 *  di src/shared/dailyDamage.js. */
function formaOggi(base, paese) {
  const ora = paese?.rankings?.weeklyCountryDamages?.value;
  const prima = base?.byCountry?.[paese?._id];
  if (ora == null || prima == null || ora < prima) return null;
  return { danno: ora - prima, dal: base.takenAt ?? null };
}

function formaOrario(tl) {
  if (!tl?.known) return null;
  return {
    coverageFrom: tl.coverageFrom ?? null,
    pill: tl.pill || null,
    serie: (tl.series || []).map((p) => ({ t: p.t, to: p.to, min: p.min, d: p.d, p: p.p })),
    // Il danno GIORNO per giorno degli ultimi 14: la stessa griglia oraria
    // sommata, con `hours` a dire su quante ore è calcolato ogni giorno.
    giorni: (tl.daily || []).map((g) => ({ giorno: g.day, d: g.d, ore: g.hours, parziale: Boolean(g.partial), pPicco: g.pPeak })),
  };
}

// ---------------------------------------------------------------------------
// Le sezioni aggiunte l'11/09: storia, cittadini, guerra, unità, elezioni
// ---------------------------------------------------------------------------
// Tutte da cache che il cache-server tiene già per altre viste: nessuna
// chiamata nuova a WarEra. Ognuna fallisce per conto suo (null), e la
// vista al posto suo scrive "non disponibile".

const GIORNO_MS = 24 * 3600_000;

/** Il tesoro ora per ora e la popolazione attiva, dagli eventi del ticker.
 *  Il tesoro è `countryWealth` (vedi formaPaese), che il ticker registra a
 *  ogni ricalcolo orario del gioco: è la sua storia vera, non una stima. */
function formaStorico(eventi, countryId) {
  const da = Date.now() - 14 * GIORNO_MS;
  const tesoro = []; const popolazione = [];
  for (const e of eventi || []) {
    if (e?.countryId !== countryId || !(e.timestamp >= da)) continue;
    if (e.category === 'wealth' && e.value != null) tesoro.push({ t: e.timestamp, v: e.value });
    else if (e.category === 'population' && e.value != null) popolazione.push({ t: e.timestamp, v: e.value });
  }
  tesoro.sort((a, b) => a.t - b.t);
  popolazione.sort((a, b) => a.t - b.t);
  // La variazione su una finestra: ultimo valore meno l'ultimo valore
  // registrato PRIMA dell'inizio della finestra. Senza un punto così
  // vecchio la variazione non si sa, e resta null invece di uno zero.
  const variazione = (serie, ms) => {
    if (!serie.length) return null;
    const ultimo = serie[serie.length - 1];
    let base = null;
    for (const p of serie) { if (p.t <= ultimo.t - ms) base = p; else break; }
    return base ? ultimo.v - base.v : null;
  };
  return {
    tesoro, popolazione,
    tesoro24h: variazione(tesoro, GIORNO_MS),
    tesoro7g: variazione(tesoro, 7 * GIORNO_MS),
    popolazione7g: variazione(popolazione, 7 * GIORNO_MS),
  };
}

/** Il danno della nazione diviso per livello, dallo stesso censimento.
 *  Le fasce sono più fitte dal 30 in su (di cinque in cinque) perché è lì
 *  che sta il danno: sotto il 30 c'è un terzo dei giocatori e il 3% del
 *  danno (Italia, 8 ott 2026). Media E mediana insieme, perché in una
 *  fascia pochi giocatori fortissimi tirano su la media: la distanza fra
 *  le due è essa stessa l'informazione.
 *  Più la stessa cosa per stile di gioco dal 30 in su, che spiega il
 *  salto fra le fasce meglio del livello in sé, e quanti giocatori fanno
 *  metà del danno settimanale.
 *  ⚠️ Solo chi il censimento elenca, cioè gli ATTIVI negli ultimi 3 giorni
 *  (vedi memoria warera-census-active-only): `copertura` è la somma dei
 *  censiti contro il settimanale ufficiale, la mette il chiamante. */
function formaDannoLivelli(d) {
  const fasce = [[1, 9], [10, 19], [20, 29], [30, 34], [35, 39], [40, 44], [45, 49], [50, Infinity]];
  const mediana = (v) => {
    if (!v.length) return null;
    const s = [...v].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  };
  const conLv = d.filter((c) => Number.isFinite(c.lv));
  const settTot = conLv.reduce((t, c) => t + (c.wk || 0), 0);
  const storTot = conLv.reduce((t, c) => t + (c.dmg || 0), 0);
  const fasceOut = fasce.map(([a, b]) => {
    const g = conLv.filter((c) => c.lv >= a && c.lv <= b);
    const w = g.map((c) => c.wk || 0);
    const sett = w.reduce((t, x) => t + x, 0);
    const stor = g.reduce((t, c) => t + (c.dmg || 0), 0);
    return {
      da: a, a: Number.isFinite(b) ? b : null,
      n: g.length,
      settimana: sett,
      quota: settTot ? sett / settTot : 0,
      media: g.length ? sett / g.length : null,
      mediana: mediana(w),
      colpiscono: g.filter((c) => (c.wk || 0) > 0).length,
      storico: stor,
      quotaStorico: storTot ? stor / storTot : 0,
      guerra: g.filter((c) => c.ps === 'war').length,
    };
  }).filter((f) => f.n > 0);

  const stili = ['war', 'mixed', 'eco', 'undecided'].map((ps) => {
    const w = conLv.filter((c) => c.lv >= 30 && c.ps === ps).map((c) => c.wk || 0);
    const somma = w.reduce((t, x) => t + x, 0);
    return { stile: ps, n: w.length, settimana: somma, quota: settTot ? somma / settTot : 0, media: w.length ? somma / w.length : null, mediana: mediana(w) };
  }).filter((s) => s.n > 0);

  let acc = 0, meta = 0;
  for (const w of conLv.map((c) => c.wk || 0).sort((a, b) => b - a)) {
    acc += w; meta += 1;
    if (acc >= settTot / 2) break;
  }
  return { fasce: fasceOut, stili, giocatori: conLv.length, settimana: settTot, storico: storTot, metaDanno: settTot ? meta : null };
}

/** I cittadini in numeri, dal censimento: chi c'è, chi gioca, come. */
function formaCittadini(cit, conteggi) {
  const ora = Date.now();
  const d = cit?.data || [];
  const visti = (ms) => d.filter((c) => c.seen && ora - c.seen < ms).length;
  const fasce = [[1, 9], [10, 19], [20, 29], [30, 39], [40, Infinity]];
  const livelli = fasce.map(([a, b]) => ({ da: a, a: Number.isFinite(b) ? b : null, n: d.filter((c) => c.lv >= a && c.lv <= b).length }));
  const stile = { war: 0, eco: 0, mixed: 0, undecided: 0 };
  // Dal 2026-12-24 anche la forma Guerra / Eco / Leveling: `stile` resta com'era
  // per il client già pubblicato, `stile20` conta dal livello 20 in su (o col
  // prestigio, che azzera il livello). Soglia: BUILD_LEVEL in src/mu/playstyle.js.
  const stile20 = { war: 0, eco: 0, mixed: 0, undecided: 0, leveling: 0 };
  for (const c of d) {
    if (!c.ps || !(c.ps in stile)) continue;
    stile[c.ps] += 1;
    stile20[(c.lv || 0) >= 20 || (c.pr || 0) > 0 ? c.ps : 'leveling'] += 1;
  }
  const somma = (k) => d.reduce((t, c) => t + (c[k] || 0), 0);
  const persona = (c) => ({ id: c.id, nome: c.u, avatar: c.a || null, livello: c.lv ?? null, settimana: c.wk ?? null, ricchezza: c.w ?? null, stile: c.ps || null });
  return {
    censiti: cit?.total ?? d.length,
    letti: cit?.known ?? d.length,
    nuovi24h: conteggi?.new24h ?? null,
    nuovi7g: conteggi?.new7d ?? null,
    attivi24h: visti(GIORNO_MS),
    attivi72h: visti(3 * GIORNO_MS),
    attivi7g: visti(7 * GIORNO_MS),
    livelli,
    stile, stile20,
    ricchezzaTotale: somma('w'),
    ricchezzaMedia: d.length ? somma('w') / d.length : null,
    dannoLivelli: formaDannoLivelli(d),
    topDanno: d.slice(0, 10).map(persona),            // il censimento arriva già per danno settimanale
    topRicchezza: [...d].sort((a, b) => (b.w || 0) - (a.w || 0)).slice(0, 8).map(persona),
    aggiornatoIl: cit?.fetchedAt ?? null,
  };
}

/** Trenta giorni di guerra dall'archivio battaglie, e le spese giorno per
 *  giorno. ⚠️ ab/db sono la taglia INCASSATA dai due lati, non spesa:
 *  la spesa vera sta in war-expenses (vedi battleArchive.js). */
function formaGuerra(archivio, spese, countryId, reg) {
  const da = Date.now() - 30 * GIORNO_MS;
  const mie = (archivio || []).filter((b) => b.e >= da && (b.ac === countryId || b.dc === countryId));
  const perAvversario = new Map();
  let vinte = 0; let attacchi = 0; let dannoFatto = 0; let dannoSubito = 0;
  const righe = mie.map((b) => {
    const lato = b.ac === countryId ? 'attacker' : 'defender';
    const vinta = b.w === lato;
    const noi = lato === 'attacker' ? b.ad : b.dd;
    const loro = lato === 'attacker' ? b.dd : b.ad;
    const avversario = lato === 'attacker' ? b.dc : b.ac;
    if (vinta) vinte += 1;
    if (lato === 'attacker') attacchi += 1;
    dannoFatto += noi || 0; dannoSubito += loro || 0;
    if (avversario) {
      const a = perAvversario.get(avversario) || { paese: avversario, battaglie: 0, vinte: 0, dannoNoi: 0, dannoLoro: 0 };
      a.battaglie += 1; if (vinta) a.vinte += 1; a.dannoNoi += noi || 0; a.dannoLoro += loro || 0;
      perAvversario.set(avversario, a);
    }
    return { id: b.i, fine: b.e, regione: reg?.[b.r]?.name || null, lato, vinta, avversario, dannoNoi: noi || 0, dannoLoro: loro || 0 };
  });

  const giorni = [];
  for (let k = 13; k >= 0; k -= 1) {
    const g = new Date(Date.now() - k * GIORNO_MS).toISOString().slice(0, 10);
    const s = spese?.byDay?.[g]?.[countryId];
    giorni.push({ giorno: g, taglie: s?.bounty ?? 0, contratti: s?.contracts ?? 0, nContratti: s?.contractCount ?? 0, battaglie: s?.battles ?? 0 });
  }
  const somma = (n) => Object.entries(spese?.byDay || {})
    .filter(([g]) => g >= new Date(Date.now() - (n - 1) * GIORNO_MS).toISOString().slice(0, 10))
    .reduce((t, [, per]) => t + (per?.[countryId]?.bounty || 0) + (per?.[countryId]?.contracts || 0), 0);

  return {
    battaglie: mie.length, vinte, perse: mie.length - vinte, attacchi, difese: mie.length - attacchi,
    dannoFatto, dannoSubito,
    avversari: [...perAvversario.values()].sort((a, b) => b.battaglie - a.battaglie).slice(0, 6),
    ultime: righe.sort((a, b) => b.fine - a.fine).slice(0, 8),
    // Tutte quelle di 7 giorni, senza nomi: servono a dire quale guerra si
    // combatte davvero (src/private/fronti.js), e 8 possono coprire poche ore.
    recenti: righe.filter((r) => r.fine >= Date.now() - 7 * GIORNO_MS)
      .map(({ fine, avversario, dannoNoi, dannoLoro }) => ({ fine, avversario, dannoNoi, dannoLoro })),
    spese: { giorni, ultimi7g: somma(7), ultimi30g: somma(30) },
  };
}

/**
 * Di quanto è cambiato ogni numero delle tessere, e rispetto a QUANDO.
 *
 * Tre fonti, dalla più lunga alla più corta:
 *   · tesoro e giocatori attivi: il ticker del cache-server, 14 giorni;
 *   · danno di oggi: la curva oraria, confrontata con IERI alla stessa ora
 *     (la stessa finestra dalle 02:00 italiane, un giorno prima);
 *   · tutto il resto (sviluppo, danno per cittadino, bonus, disordini,
 *     tasse, posizioni): le fotografie orarie di istantanee.js, che si
 *     accumulano da quando esistono.
 * Ogni variazione porta `da`, l'istante del valore di confronto: la vista
 * scrive "rispetto a 24 h fa" solo quando lo è davvero.
 */
function formaVariazioni(countryId, paese, storico, orario, oggi) {
  const ora = Date.now();
  const adesso = estrai(paese);
  const out = {};

  const rif = riferimento(countryId, ora);
  if (rif) {
    for (const k of Object.keys(adesso)) {
      if (k.endsWith('R')) continue;
      const prima = rif.dati[k];
      if (prima == null || adesso[k] == null) continue;
      const v = { delta: adesso[k] - prima, prima, da: rif.at };
      if (adesso[`${k}R`] != null && rif.dati[`${k}R`] != null) v.rank = { prima: rif.dati[`${k}R`], adesso: adesso[`${k}R`] };
      out[k] = v;
    }
  }

  const daSerie = (serie, k) => {
    if (!serie?.length || adesso[k] == null) return;
    let base = null;
    for (const p of serie) { if (p.t <= ora - GIORNO_MS) base = p; else break; }
    if (base) out[k] = { ...(out[k] || {}), delta: adesso[k] - base.v, prima: base.v, da: base.t };
  };
  daSerie(storico?.tesoro, 'tesoro');
  daSerie(storico?.popolazione, 'attivi');

  // Il cumulato settimanale riparte il lunedì: una "variazione" negativa è
  // il reset, non un crollo, e non si disegna come freccia in giù.
  if (out.dannoSett && out.dannoSett.delta < 0) out.dannoSett.reset = true;

  // Danno di oggi contro ieri alla stessa ora: la stessa finestra un giorno
  // prima, sommata sulle ore misurate. Se ne manca una non si confronta —
  // un'ora non misurata non è un'ora senza danno.
  if (oggi?.dal && orario?.serie?.length) {
    const inizio = oggi.dal - GIORNO_MS;
    const fine = ora - GIORNO_MS;
    let somma = 0; let attese = 0; let viste = 0;
    for (const p of orario.serie) {
      if (p.t < inizio || p.to > fine) continue;
      attese += 1;
      if (p.d != null) { somma += p.d; viste += 1; }
    }
    if (attese && viste === attese) out.dannoOggi = { delta: oggi.danno - somma, prima: somma, da: inizio, ieri: true };
  }
  return out;
}

/** Le unità militari della nazione: registrate qui, oppure nostre DI
 *  FATTO (la maggioranza dei membri è nostra, stesso marchio dell'elenco
 *  unità del tool). */
function formaUnita(dir, countryId) {
  const mie = (dir || []).filter((m) => m.country === countryId || m.composition?.top?.[0]?.country === countryId);
  const righe = mie.map((m) => ({
    id: m._id, nome: m.name, avatar: m.avatarUrl || null,
    membri: m.memberCount ?? 0, livello: m.level ?? null,
    registrata: m.country === countryId,
    dannoSettimana: m.rankings?.muWeeklyDamages?.value ?? 0,
    ricchezza: m.rankings?.muWealth?.value ?? null,
    guerra: m.playstyle?.war ?? 0, eco: m.playstyle?.eco ?? 0,
  })).sort((a, b) => b.dannoSettimana - a.dannoSettimana);
  return {
    n: righe.length,
    registrate: righe.filter((u) => u.registrata).length,
    deFatto: righe.filter((u) => !u.registrata).length,
    membri: righe.reduce((t, u) => t + u.membri, 0),
    dannoSettimana: righe.reduce((t, u) => t + u.dannoSettimana, 0),
    top: righe.slice(0, 10),
  };
}

/** Ultime elezioni e le prossime. Le prossime sono una STIMA dal ciclo
 *  mensile del gioco (presidenziali il 2, congresso il 6, misurato sugli
 *  archivi) e la vista la chiama così. */
async function formaElezioni(lista) {
  const ordinate = [...(lista || [])].sort((a, b) => Date.parse(b.votesStartAt || 0) - Date.parse(a.votesStartAt || 0));
  // L'ULTIMA elezione è l'ultima CONCLUSA: quella in corso sta in
  // `inCorso`. Prima si prendeva la più recente e basta, e il 6 del mese
  // la scheda "congresso" mostrava eletti e voti di un'elezione a metà.
  // Le prossime invece si contano dalla più recente in assoluto: dalla
  // conclusa, "prossimo congresso" sarebbe oggi.
  // WarEra+ (2026-12-11): dal 6 dicembre il congresso è `congressList`: 'congress'
  // vale per entrambe le forme, altrimenti la scheda restava ferma a novembre.
  const stesso = (e, tipo) => (tipo === 'congress' ? e.type === 'congress' || e.type === 'congressList' : e.type === tipo);
  const recente = (tipo) => ordinate.find((e) => stesso(e, tipo)) || null;
  const conclusa = (tipo) => ordinate.find((e) => stesso(e, tipo) && !e.isActive && e.status === 'finished') || null;
  const pres = conclusa('president');
  const cong = conclusa('congress');
  const vincitore = pres?.candidates?.find((c) => c.isElected)?.user || null;
  const nomi = await nomiUtenti([vincitore].filter(Boolean));
  const meseDopo = (iso) => {
    const t = Date.parse(iso || ''); if (!t) return null;
    const d = new Date(t); d.setUTCMonth(d.getUTCMonth() + 1); return d.getTime();
  };
  const forma = (e) => e && ({
    tipo: e.type, inizio: Date.parse(e.votesStartAt || '') || null, fine: Date.parse(e.votesEndAt || '') || null,
    stato: e.status || null, attiva: Boolean(e.isActive), voti: e.votesCount ?? null,
    candidati: (e.candidates || []).length, eletti: e.electedCount ?? null,
  });
  return {
    presidente: pres && {
      ...forma(pres),
      vincitore: vincitore ? { id: vincitore, nome: nomi[vincitore]?.username || null, avatar: nomi[vincitore]?.avatarUrl || null, voti: pres.votes?.[vincitore] ?? null } : null,
    },
    congresso: forma(cong),
    inCorso: ordinate.filter((e) => e.isActive || (e.status && e.status !== 'finished')).map(forma),
    prossime: { presidente: meseDopo(recente('president')?.votesStartAt), congresso: meseDopo(recente('congress')?.votesStartAt) },
  };
}

async function quadroNazione(countryId) {
  const [paeseR, govR, battR, baseR, tlR, bonR, regR, confR, tickR, citR, contR, archR, speseR, dirR, eleR, paesiR] = await Promise.allSettled([
    paeseLive(countryId),
    formaGoverno(countryId),
    battaglieVive(),
    baseDannoGiornaliero(),
    timeline(`${countryId}|48`),
    bonifici(),
    regioniMappa(),
    quadroConfini(countryId),
    eventiTicker(),
    cittadiniTutti(countryId),
    conteggiCittadini(countryId),
    archivioBattaglie(),
    speseGuerra(),
    direttorioMu(),
    elezioniDi(countryId),
    paesiMappa(),
  ]);

  const paese = esito(paeseR);
  if (!paese) throw new Error('nazione_non_leggibile');
  const reg = esito(regR);
  let elezioni = null;
  try { elezioni = esito(eleR) ? await formaElezioni(esito(eleR)) : null; } catch { /* una sezione in meno */ }

  const oggi = formaOggi(esito(baseR), paese);
  const orario = formaOrario(esito(tlR));
  const storico = esito(tickR) ? formaStorico(esito(tickR), countryId) : null;
  let variazioni = {};
  try { variazioni = formaVariazioni(countryId, paese, storico, orario, oggi); } catch (err) {
    console.warn('[nazione] variazioni non calcolate:', err.message);
  }

  const cittadini = esito(citR) ? formaCittadini(esito(citR), esito(contR)) : null;
  // Quanto del settimanale ufficiale coprono i censiti: chi è offline da
  // più di 3 giorni non è nel censimento, e il suo danno manca dalle fasce.
  const ufficiale = paese?.rankings?.weeklyCountryDamages?.value;
  if (cittadini?.dannoLivelli && ufficiale > 0) {
    cittadini.dannoLivelli.ufficiale = ufficiale;
    cittadini.dannoLivelli.copertura = Math.min(1, cittadini.dannoLivelli.settimana / ufficiale);
  }

  return {
    paese: formaPaese(paese, esito(paesiR)),
    governo: esito(govR),
    oggi,
    orario,
    variazioni,
    battaglie: esito(battR) ? formaBattaglie(esito(battR), countryId, reg) : null,
    bonifici: esito(bonR) ? formaBonifici(esito(bonR), countryId) : null,
    confini: esito(confR),
    storico,
    cittadini,
    guerra: esito(archR) ? formaGuerra(esito(archR), esito(speseR), countryId, reg) : null,
    unita: esito(dirR) ? formaUnita(esito(dirR), countryId) : null,
    elezioni,
    generatoIl: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// Chi altro vede la pagina
// ---------------------------------------------------------------------------

/** L'elenco completo dei cittadini, per cercarne uno per nome. Tutti e non
 *  i primi 400 come per i nemici: chi il governo vuole aggiungere è spesso
 *  proprio uno che fa poco danno (un diplomatico, un economista). */
const tuttiICittadini = cittadiniTutti;

// ---------------------------------------------------------------------------
// Aziende all'estero (2026-10-26)
// ---------------------------------------------------------------------------

/**
 * I cittadini con aziende in regioni di altre nazioni: lì vanno le tasse
 * sui salari e lì si produce. La fotografia è del censimento aziende
 * notturno del cache-server (vedi la testata di server/companyCensus.js);
 * qui si aggiungono i nomi e la nazione ospite DI ADESSO, ricalcolata
 * sulle regioni: una regione persa stamattina cambia bandiera subito, e
 * un'azienda tornata in casa nostra esce dall'elenco.
 *
 * Senza rideploy del cache-server la rotta là risponde 404: qui diventa
 * `disponibile: false` e la vista lo dice, nessun errore.
 */
async function quadroAziendeEstero(countryId) {
  let base;
  try { base = await aziendeEstero(countryId); }
  catch { return { disponibile: false, motivo: 'server' }; }
  if (!base?.available) return { disponibile: false, motivo: 'attesa' };

  const [reg, cit] = await Promise.all([
    regioniMappa().catch(() => ({})),
    cittadiniTutti(countryId).catch(() => null),
  ]);
  const perId = new Map((cit?.data || []).map((c) => [c.id, c]));

  const giocatori = new Map();
  const conDipendenti = [];   // le aziende di cui chiedere la stima oraria (sotto)
  for (const [uid, companyId, item, regionId, ospiteAllora, valore, disabilitata, conDip, nDip] of base.rows || []) {
    const ospite = reg[regionId]?.country || ospiteAllora || null;
    if (ospite === countryId) continue;
    let g = giocatori.get(uid);
    if (!g) {
      const c = perId.get(uid);
      g = { id: uid, nome: c?.u || null, avatar: c?.a || null, livello: c?.lv ?? null, aziende: [] };
      giocatori.set(uid, g);
    }
    const azienda = {
      id: companyId, item, regione: regionId, nomeRegione: reg[regionId]?.name || null, ospite,
      valore: valore || 0, disabilitata: Boolean(disabilitata), conDipendenti: Boolean(conDip),
      // Dal 2026-10-28: quanti dipendenti (dalla rosa del censimento, null
      // prima del primo giro con la rosa) e la stima oraria, qui sotto.
      dipendenti: nDip ?? null, ptsOra: null, salariOra: null,
    };
    g.aziende.push(azienda);
    if (conDip && !disabilitata) conDipendenti.push(azienda);
  }

  // Quanto lavoro va all'estero, ADESSO: la stima oraria del gioco
  // (employee.getCompanyEstimate, ~120 byte ad azienda, dal proxy del
  // cache-server con la chiave). Salari pagati là = reddito tassato dalla
  // nazione ospite con la SUA aliquota: è la tassa che non incassiamo noi.
  // Tetto di aziende per non trasformare una nazione con mille aziende
  // fuori in quaranta batch a ogni lettura (la memoria è di 30 minuti, in
  // fonti.js); oltre il tetto i totali sono dichiarati parziali.
  const TETTO_STIME = 500;
  const daStimare = conDipendenti.slice(0, TETTO_STIME);
  let stimate = 0;
  for (let i = 0; i < daStimare.length; i += 25) {
    const pezzo = daStimare.slice(i, i + 25);
    let res = [];
    try { res = await trpcBatch(pezzo.map((a) => ['employee.getCompanyEstimate', { companyId: a.id }])); }
    catch { /* il pezzo resta senza stima: i totali lo dicono */ }
    res.forEach((s, k) => {
      if (!s) return;
      pezzo[k].ptsOra = Number(s.production) || 0;
      pezzo[k].salariOra = (Number(s.wageCost) || 0) + (Number(s.managerCost) || 0);
      stimate++;
    });
  }
  const paesi = await paesiMappa().catch(() => new Map());
  let salariGiorno = 0, tasseGiorno = 0;
  for (const a of daStimare) {
    if (a.salariOra == null) continue;
    salariGiorno += a.salariOra * 24;
    tasseGiorno += a.salariOra * 24 * (Number(paesi.get(a.ospite)?.taxes?.income) || 0) / 100;
  }

  // Chi il censimento dei cittadini non ha ancora per nome: lo si chiede.
  const senzaNome = [...giocatori.values()].filter((g) => !g.nome).map((g) => g.id);
  if (senzaNome.length) {
    const nomi = await nomiUtenti(senzaNome);
    for (const id of senzaNome) {
      const g = giocatori.get(id);
      g.nome = nomi[id]?.username || null;
      g.avatar = g.avatar || nomi[id]?.avatarUrl || null;
    }
  }

  const elenco = [...giocatori.values()];
  for (const g of elenco) {
    g.aziende.sort((a, b) => b.valore - a.valore);
    g.valore = g.aziende.reduce((s, a) => s + a.valore, 0);
  }
  elenco.sort((a, b) => b.aziende.length - a.aziende.length || b.valore - a.valore);
  return {
    disponibile: true,
    giorno: base.day,
    aggiornatoIl: base.updatedAt,
    guardati: base.owners ?? null,
    giocatori: elenco,
    // null se non c'era niente da stimare o non ha risposto niente.
    lavoro: stimate ? {
      salariGiorno: Math.round(salariGiorno * 100) / 100,
      tasseGiorno: Math.round(tasseGiorno * 100) / 100,
      ptsOra: Math.round(daStimare.reduce((s, a) => s + (a.ptsOra || 0), 0) * 100) / 100,
      dipendenti: elenco.reduce((s, g) => s + g.aziende.reduce((t, a) => t + (a.dipendenti || 0), 0), 0) || null,
      stimate, daStimare: conDipendenti.length,
    } : null,
  };
}

/** Dieci minuti di memoria per nazione: dal 2026-10-28 il quadro chiede
 *  anche le stime orarie (fino a 20 batch), e la scheda si riapre spesso. */
const quadroAziendeEsteroMemo = memo(10 * 60_000, quadroAziendeEstero);

async function formaAccessi(countryId) {
  const righe = accessiNazione(countryId);
  const nomi = await nomiUtenti(righe.map((r) => r.war_user_id));
  return righe.map((r) => {
    const chi = r.added_by ? getAccountById(r.added_by) : null;
    return {
      warUserId: r.war_user_id,
      nome: nomi[r.war_user_id]?.username || r.war_username || null,
      avatar: nomi[r.war_user_id]?.avatarUrl || null,
      // L'accesso c'è, ma finché quel giocatore non entra con Discord e
      // collega questo personaggio non lo usa nessuno: la vista lo dice,
      // altrimenti "gliel'ho dato e non vede niente" diventa un guasto.
      entrato: Boolean(findAccountByWarUserId(r.war_user_id)),
      aggiuntoDa: chi ? (chi.war_username || chi.discord_username) : null,
      aggiuntoIl: r.created_at,
    };
  });
}

/** Gli id di chi siede nel governo adesso: nella ricerca si segnano, così
 *  non si aggiunge a mano chi la pagina la vede già per carica. */
async function idGoverno(countryId) {
  try {
    const g = await governo(countryId);
    return new Set(membriGoverno(g).map((m) => m.user));
  } catch { return new Set(); }
}

// ---------------------------------------------------------------------------
// Rotte
// ---------------------------------------------------------------------------

/** Di quale nazione si parla, e se chi guarda la governa. Fuori dal router
 *  perché la usano anche le operazioni (operazioni.js): chi vede la nazione
 *  vede i suoi piani, e un secondo posto in cui deciderlo sarebbe un
 *  secondo posto in cui sbagliare. */
async function contestoNazione(req) {
  const eff = await calcolaEffettivi(req.identita, {});
  let countryId = eff.derivati?.countryId || null;
  const amministra = Boolean(req.account.is_admin) && !req.lente;
  const scelto = String(req.query.paese || '').trim();
  if (amministra && /^[a-f0-9]{24}$/i.test(scelto)) countryId = scelto;
  if (!countryId && amministra) countryId = nazioniAmmesse()[0] || null;
  const cap = eff.capacita || {};
  const governa = Boolean(countryId && (cap.gestisceNazione || []).includes(countryId));
  // La delega si controlla sulla nazione di cui il giocatore è cittadino
  // ADESSO: cambiata cittadinanza, `countryId` è un altro e la riga non
  // combacia più, senza che nessuno debba ricordarsi di toglierla.
  const delegato = Boolean(countryId && haAccessoNazione(countryId, req.identita?.war_user_id));
  const via = governa ? 'governo' : delegato ? 'delega' : amministra ? 'admin' : null;
  return { countryId, governa, amministra, delegato, via, accesso: Boolean(via) };
}

function buildNazioneRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione }) {
  const router = express.Router();
  // Stessa catena del tavolo: sotto la lente si guarda con gli occhi del
  // bersaglio, filtro nazione compreso, e non si scrive.
  router.use(requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione);

  const contesto = contestoNazione;

  const puoGestire = (ctx) => ctx.governa || ctx.amministra;

  /** Il canale di alleanza lo gestisce il capo dell'alleanza in gioco (e
   *  l'amministratore). Se il gioco non risponde: no, mai una porta aperta
   *  per un errore di rete. */
  async function guidaAlleanza(req, ctx) {
    if (ctx.amministra) return true;
    try {
      const capo = await leaderAlleanza();
      return Boolean(capo && req.identita?.war_user_id === capo);
    } catch { return false; }
  }

  /** Il no, con dentro a chi chiedere: nomi pubblici, gli stessi che il
   *  gioco mostra sulla pagina del governo. */
  async function negato(res, countryId) {
    let gov = null;
    try { gov = await formaGoverno(countryId); } catch { /* chi chiamare è un di più */ }
    return res.status(403).json({ error: 'accesso_nazione_negato', governo: gov });
  }

  router.get('/', async (req, res) => {
    try {
      const ctx = await contesto(req);
      if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
      if (!ctx.accesso) return negato(res, ctx.countryId);
      const quadro = await quadroNazione(ctx.countryId);
      const w = getWebhook('confini', ctx.countryId);
      const all = alleanzaAmmessa();
      const wa = (await guidaAlleanza(req, ctx)) ? getWebhook('confini_alleanza', all.id) : undefined;
      res.json({
        ...quadro,
        governa: ctx.governa,
        amministra: ctx.amministra,
        // Perché questa persona vede la pagina: a un delegato la vista lo
        // scrive, perché è un accesso che qualcuno gli ha dato e può togliere.
        via: ctx.via,
        // Per l'amministratore: fra quali nazioni puo' scegliere.
        ammesse: ctx.amministra ? nazioniAmmesse() : null,
        // Mai l'URL del webhook: contiene il token del canale.
        canaleConfini: (ctx.governa || ctx.amministra) ? { configurato: Boolean(w), creatoIl: w?.created_at || null } : null,
        // Solo a chi guida l'alleanza (undefined = non la guida).
        canaleAlleanza: wa !== undefined ? { configurato: Boolean(wa), creatoIl: wa?.created_at || null, alleanza: all.nome } : null,
      });
    } catch (err) {
      console.error('[nazione] quadro fallito:', err.message);
      res.status(502).json({ error: 'gioco_non_raggiungibile' });
    }
  });

  router.get('/nemici', async (req, res) => {
    try {
      const ctx = await contesto(req);
      if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
      if (!ctx.accesso) return negato(res, ctx.countryId);
      res.json(await quadroNemici(ctx.countryId));
    } catch (err) {
      console.error('[nazione] nemici falliti:', err.message);
      res.status(502).json({ error: 'gioco_non_raggiungibile' });
    }
  });

  /** Tutti i giocatori di UN nemico. Solo dei nemici di adesso: la pagina
   *  è la scheda di guerra di questa nazione, non un censimento del mondo. */
  router.get('/nemici/:id/giocatori', async (req, res) => {
    try {
      const ctx = await contesto(req);
      if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
      if (!ctx.accesso) return negato(res, ctx.countryId);
      const noi = (await paesiMappa()).get(ctx.countryId);
      // I nostri giocatori sì (la scheda "la nostra forza" apre la stessa
      // tabella), quelli di nazioni che non ci riguardano no.
      if (req.params.id !== ctx.countryId && !idNemici(noi).includes(req.params.id)) {
        return res.status(403).json({ error: 'non_nemico' });
      }
      res.json(await giocatoriNemico(req.params.id));
    } catch (err) {
      console.error('[nazione] giocatori nemici falliti:', err.message);
      res.status(502).json({ error: 'gioco_non_raggiungibile' });
    }
  });

  /** I nostri cittadini con aziende fuori dalle nostre regioni. Chi vede
   *  la nazione vede anche questo: sono dati pubblici del gioco, messi
   *  insieme. */
  router.get('/aziende-estero', async (req, res) => {
    try {
      const ctx = await contesto(req);
      if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
      if (!ctx.accesso) return negato(res, ctx.countryId);
      res.json(await quadroAziendeEsteroMemo(ctx.countryId));
    } catch (err) {
      console.error('[nazione] aziende all\'estero fallite:', err.message);
      res.status(502).json({ error: 'gioco_non_raggiungibile' });
    }
  });

  /** Cosa si accende ai confini di TUTTA l'alleanza (confini.js:
   *  attivazioniAlleanza). La vede chi vede la nazione. */
  router.get('/attivazioni', async (req, res) => {
    try {
      const ctx = await contesto(req);
      if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
      if (!ctx.accesso) return negato(res, ctx.countryId);
      res.json(await attivazioniAlleanza(ctx.countryId));
    } catch (err) {
      console.error('[nazione] attivazioni fallite:', err.message);
      res.status(502).json({ error: 'gioco_non_raggiungibile' });
    }
  });

  /** Il canale Discord degli avvisi di confine. Separato da quello dei
   *  contratti: un governo può volere le basi nemiche nel canale dello
   *  stato maggiore e le prenotazioni in quello dei comandanti. */
  router.post('/canale-confini', async (req, res) => {
    const ctx = await contesto(req);
    if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
    if (!ctx.governa && !ctx.amministra) return res.status(403).json({ error: 'non_governi_questa_nazione' });

    const url = String(req.body?.url || '').trim();
    if (!url) {
      deleteWebhook('confini', ctx.countryId);
      audit(req.account.id, 'webhook.remove', `confini:${ctx.countryId}`, null);
      return res.json({ configurato: false });
    }
    if (!urlWebhookValido(url)) return res.status(400).json({ error: 'url_non_valido' });
    setWebhook({ scopeType: 'confini', scopeId: ctx.countryId, url, createdBy: req.account.id });
    audit(req.account.id, 'webhook.set', `confini:${ctx.countryId}`, null);
    res.json({ configurato: true });
  });

  /** Il canale Discord di ALLEANZA: un messaggio per giro con quello che
   *  si muove ai confini di tutti i membri, fuori dall'alleanza. */
  router.post('/canale-alleanza', async (req, res) => {
    const ctx = await contesto(req);
    if (!(await guidaAlleanza(req, ctx))) return res.status(403).json({ error: 'non_guidi_l_alleanza' });
    const all = alleanzaAmmessa();
    const url = String(req.body?.url || '').trim();
    if (!url) {
      deleteWebhook('confini_alleanza', all.id);
      audit(req.account.id, 'webhook.remove', `confini_alleanza:${all.id}`, null);
      return res.json({ configurato: false });
    }
    if (!urlWebhookValido(url)) return res.status(400).json({ error: 'url_non_valido' });
    setWebhook({ scopeType: 'confini_alleanza', scopeId: all.id, url, createdBy: req.account.id });
    audit(req.account.id, 'webhook.set', `confini_alleanza:${all.id}`, null);
    res.json({ configurato: true });
  });

  // ── Chi altro vede la pagina ───────────────────────────────────────────
  // Leggere l'elenco e scriverlo sono del governo: un delegato vede la
  // pagina, non decide chi altro la vede.

  router.get('/accessi', async (req, res) => {
    try {
      const ctx = await contesto(req);
      if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
      if (!puoGestire(ctx)) return res.status(403).json({ error: 'non_governi_questa_nazione' });
      res.json({ accessi: await formaAccessi(ctx.countryId) });
    } catch (err) {
      console.error('[nazione] accessi falliti:', err.message);
      res.status(502).json({ error: 'errore_server' });
    }
  });

  /** Cerca fra i cittadini della nazione. Solo loro: la pagina è di una
   *  nazione, e dare le basi nemiche a uno straniero è un'altra decisione,
   *  che per ora il tool non prende. */
  router.get('/cittadini', async (req, res) => {
    const ctx = await contesto(req);
    if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
    if (!puoGestire(ctx)) return res.status(403).json({ error: 'non_governi_questa_nazione' });

    const q = String(req.query.q || '').trim().toLowerCase().slice(0, 40);
    let cit;
    try { cit = await tuttiICittadini(ctx.countryId); }
    catch { return res.status(502).json({ error: 'gioco_non_raggiungibile' }); }

    const deleghe = new Set(accessiNazione(ctx.countryId).map((r) => r.war_user_id));
    const perCarica = await idGoverno(ctx.countryId);
    const nome = (c) => String(c.u || '').toLowerCase();
    const trovati = (cit?.data || [])
      .filter((c) => c.u && (!q || nome(c).includes(q)))
      // Chi comincia col testo scritto prima di chi lo contiene soltanto,
      // poi chi fa più danno: fra tre "Marco" si cerca quasi sempre quello
      // attivo.
      .sort((a, b) => (Number(!nome(a).startsWith(q)) - Number(!nome(b).startsWith(q)))
        || ((b.wk || 0) - (a.wk || 0)))
      .slice(0, 15)
      .map((c) => ({
        id: c.id, nome: c.u, avatar: c.a || null, livello: c.lv ?? null, settimana: c.wk ?? null,
        delegato: deleghe.has(c.id), perCarica: perCarica.has(c.id),
      }));
    // `noti` < `censiti` vuol dire che il cache-server non ha ancora letto
    // tutti: chi manca dalla ricerca c'è, e la vista lo dice.
    res.json({ trovati, censiti: cit?.total ?? null, noti: cit?.known ?? null });
  });

  router.post('/accessi', async (req, res) => {
    const ctx = await contesto(req);
    if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
    if (!puoGestire(ctx)) return res.status(403).json({ error: 'non_governi_questa_nazione' });

    const warUserId = String(req.body?.warUserId || '').trim();
    if (!/^[a-f0-9]{24}$/i.test(warUserId)) return res.status(400).json({ error: 'parametri_non_validi' });

    // La cittadinanza si controlla sul gioco, adesso, non sull'elenco del
    // cache-server che può avere ore: è la regola della riga, e va
    // verificata nel momento in cui la si scrive.
    let lite;
    try { lite = await trpcGet('user.getUserLite', { userId: warUserId }); }
    catch (err) {
      const nonEsiste = err.codiceGioco === 'NOT_FOUND';
      return res.status(nonEsiste ? 404 : 502).json({ error: nonEsiste ? 'utente_inesistente' : 'gioco_non_raggiungibile' });
    }
    if (lite?.country !== ctx.countryId) return res.status(400).json({ error: 'non_cittadino' });

    aggiungiAccessoNazione({ countryId: ctx.countryId, warUserId, warUsername: lite.username, addedBy: req.account.id });
    audit(req.account.id, 'nazione.accesso.add', `country:${ctx.countryId}`, { warUserId, username: lite.username });
    res.json({ accessi: await formaAccessi(ctx.countryId) });
  });

  router.post('/accessi/remove', async (req, res) => {
    const ctx = await contesto(req);
    if (!ctx.countryId) return res.status(404).json({ error: 'nazione_sconosciuta' });
    if (!puoGestire(ctx)) return res.status(403).json({ error: 'non_governi_questa_nazione' });

    const warUserId = String(req.body?.warUserId || '').trim();
    if (!warUserId) return res.status(400).json({ error: 'parametri_non_validi' });
    togliAccessoNazione(ctx.countryId, warUserId);
    audit(req.account.id, 'nazione.accesso.remove', `country:${ctx.countryId}`, { warUserId });
    res.json({ accessi: await formaAccessi(ctx.countryId) });
  });

  return router;
}

module.exports = { buildNazioneRouter, contestoNazione, formaGoverno, quadroNazione, relazione, paesiMappa };
