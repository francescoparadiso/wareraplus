/* ══════════════════════════════════════════════════════════════
   NEWS — dai dati ai fatti che si possono dire in una frase
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26): «la parte interessante è quella che
   dà già degli statement come quello dell'India, vorrei più notizie di
   quel tipo». Una NOTIZIA è un titolo (`k`, `v`) più le frasi che gli
   danno un senso (`sotto`): quante regioni restano, com'è andata fra i due
   prima di oggi, da quanto un prezzo non era così basso. Il Giornale le
   impagina, gli articoli automatici (blocks.js) ci costruiscono il
   racconto: la frase è la stessa.

   ── COSA SERVE ─────────────────────────────────────────────────────────
   Il giorno viene da /digest. Il contesto da archivi che il tool legge già
   altrove: battaglie (90 giorni), prezzi (90 giorni), padroni delle
   regioni. `contesto(d)` li raccoglie; se uno manca, le notizie che ne
   hanno bisogno non escono e le altre sì. Mai una frase con un numero che
   non c'è.

   ── IERI E OGGI ────────────────────────────────────────────────────────
   Un'edizione passata non può dire come stanno le cose ADESSO: guerre
   aperte, tesoro, giocatori e alleanze di `state` sono di oggi, quindi
   quelle frasi escono solo se `d.live`.

   ── IL PESO ────────────────────────────────────────────────────────────
   Il tipo di fatto, per quanto sono grandi le nazioni coinvolte. Poi
   `ordina` abbassa chi si ripete, o la prima pagina sarebbe sei volte la
   stessa nazione, o sei prezzi.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { getBattleArchive } from '../battles/api.js';
import { loadPriceHistory } from '../market/api.js';
import { leggiPossesso } from './api.js';
import { compatto, decimali, num, quando, segno } from './util.js';

const GIORNO = 86400_000;

export const N = (id) => ({ t: 'country', id }); export const R = (id) => ({ t: 'region', id });
const U = (id, nome) => ({ t: 'user', id, nome }); const A = (id, nome) => ({ t: 'alliance', id, nome });

/** In gioco si chiamano così; gli altri codici sono già parole. */
const MERCI = { cocain: 'Pill', coca: 'Mysterious plant', case1: 'Case', case2: 'Elite case', woodenCase: 'Wooden case' };
export const nomeMerce = (c) => MERCI[c] || c.replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/^./, (x) => x.toUpperCase());

/** Quanto è grande una nazione, da 0,5 a 1,5: posto nella classifica dei giocatori attivi. */
let _posti = null;
export function taglia(id) {
  if (!_posti) {
    const o = [...(state.nazioniGlobal || [])].sort((a, b) => (b.rankings?.countryActivePopulation?.value || 0) - (a.rankings?.countryActivePopulation?.value || 0));
    if (!o.length) return 1;
    _posti = new Map(o.map((n, i) => [n._id, 1.5 - i / o.length]));
  }
  return _posti.get(id) ?? 0.6;
}
/** L'alleanza di OGGI di una nazione: [id, alleanza] o null. */
export const alleanzaDi = (id) => [...(state.allianceMap || [])].find(([, a]) => (a.memberCountries || []).some((m) => m.country === id)) || null;
const oggi = (id, k) => state.nationMap?.get(id)?.rankings?.[k]?.value || 0;
export const guerreDi = (id) => (state.nationMap?.get(id)?.warsWith || []).filter((x) => state.nationMap.has(x));

// ── Gli archivi ────────────────────────────────────────────────────────
const entro = (p, ms = 8000) => Promise.race([Promise.resolve(p).catch(() => null), new Promise((ok) => { setTimeout(ok, ms, null); })]);

/** Battaglie finite, dalla più vecchia. Senza server l'archivio è di pochi giorni: niente
 *  strisce né «negli ultimi 30 giorni», quindi tanto vale non averlo. */
let _batt = null;
export async function battaglie() {
  const a = await entro(getBattleArchive());
  if (!a || a.degraded) return null;
  if (_batt?.da !== a) _batt = { da: a, l: a.battles.filter((b) => b.type !== 'tournament' && b.wonBy && b.attacker.countryId && b.defender.countryId).sort((x, y) => x.endedAt - y.endedAt) };
  return _batt.l;
}
let _prezzi = null;
export const storicoPrezzi = () => { _prezzi ??= loadPriceHistory(90); return _prezzi; };

/** Chi teneva ogni regione all'inizio e alla fine della giornata. `prima`: i padroni
 *  all'inizio, se chi chiama li sa già (una settimana di fila si legge una volta sola). */
export async function contesto(d, prima = null) {
  const c = d.conquests; const intero = c && c.n <= c.items.length;
  const base = !intero ? null : prima ? prima : d.live ? Object.fromEntries(Object.entries(state.regionData || {}).map(([id, r]) => [id, r.country])) : leggiPossesso(d.from);
  const [batt, ph, reg] = await Promise.all([battaglie(), entro(storicoPrezzi()), entro(base)]);
  let inizio = null; let fine = null;
  if (reg && Object.keys(reg).length) {
    inizio = { ...reg }; fine = { ...reg };
    for (const [r, , a] of [...c.items].reverse()) fine[r] = a;      // dal più vecchio: resta l'ultimo
    for (const [r, da] of c.items) inizio[r] = da;                   // dal più recente: resta il primo
  }
  return { batt, prezzi: ph?.items || null, inizio, fine };
}

export const vincitore = (b) => (b.wonBy === 'attacker' ? b.attacker : b.defender).countryId;
export const perdente = (b) => (b.wonBy === 'attacker' ? b.defender : b.attacker).countryId;
export const danni = (b) => b.attacker.damages + b.defender.damages;

/** Vinte e perse di un gruppo di nazioni; quelle fra due di loro non contano. */
export function bilancio(l, ids) {
  const s = ids instanceof Set ? ids : new Set([].concat(ids)); let w = 0; let p = 0; const contro = new Map();
  for (const b of l) {
    const v = vincitore(b); const q = perdente(b);
    if (s.has(v) === s.has(q)) continue;
    const suo = s.has(v); if (suo) w++; else p++;
    const e = contro.get(suo ? q : v) || [0, 0]; e[suo ? 0 : 1]++; contro.set(suo ? q : v, e);
  }
  return { w, p, n: w + p, contro: [...contro].sort((a, b) => (b[1][0] + b[1][1]) - (a[1][0] + a[1][1])) };
}

/** Com'era andata fra due nazioni nei trenta giorni prima di `ts`. */
export function precedenti(batt, a, b, ts, giorni = 30) {
  if (!batt?.length || batt[0].endedAt > ts - giorni * GIORNO) return [];
  const l = batt.filter((x) => x.endedAt < ts && x.endedAt >= ts - giorni * GIORNO && ((x.attacker.countryId === a && x.defender.countryId === b) || (x.attacker.countryId === b && x.defender.countryId === a)));
  if (!l.length) return [['cFirst', { g: num(giorni) }]];
  const x = l.filter((y) => vincitore(y) === a).length;
  return [['cPast', { g: num(giorni), n: num(l.length), x: num(x), y: num(l.length - x), a: N(a), b: N(b) }]];
}
/** Da che parte stanno due nazioni. Le alleanze sono quelle di oggi. */
export function schieramenti(a, b) {
  const x = alleanzaDi(a); const y = alleanzaDi(b);
  if (!x || !y) return [];
  return x[0] === y[0] ? [['cSame', { c: A(x[0], x[1].name) }]] : [['cAlly2', { a: N(a), c: A(x[0], x[1].name), b: N(b), d: A(y[0], y[1].name) }]];
}

// ── Le notizie di una giornata ─────────────────────────────────────────
/** Una notizia: chiave del titolo, pezzi da metterci dentro, ora, peso di partenza, nazioni in ballo.
 *  `giornata`: è un totale, non ha un'ora sua. */
function notizia(sez, k, v, ts, peso, chi, extra = {}) {
  const t = chi.length ? chi.reduce((s, c) => s + taglia(c), 0) / chi.length : 1;
  return { sez, k, v, ts, peso: peso * t, chi, sotto: [], ...extra };
}
const tutto = { giornata: true };
const raggruppa = (l, chiave) => { const m = new Map(); for (const x of l) for (const k of [].concat(chiave(x))) if (k) m.set(k, [...(m.get(k) || []), x]); return m; };

export function notizie(d, x = {}) {
  const out = []; const e = d.events || {};
  const metti = (...a) => out.push(notizia(...a));
  const coppia = (a, b, ts) => [...precedenti(x.batt, a, b, ts), ...(d.live ? schieramenti(a, b) : [])];

  // ── Guerre, paci, patti ──
  for (const [a, b, ts] of e.wars || []) metti('wars', 'hWar', { a: N(a), b: N(b) }, ts, 80, [a, b], { sotto: coppia(a, b, ts) });
  for (const [a, b, ts] of e.peace || []) metti('wars', 'hPeace', { a: N(a), b: N(b) }, ts, 58, [a, b], { sotto: precedenti(x.batt, a, b, ts) });
  for (const [a, b, ts] of e.sworn || []) metti('wars', 'hSworn', { a: N(a), b: N(b) }, ts, 46, [a, b], { sotto: coppia(a, b, ts) });
  for (const [a, b, ts] of e.pacts || []) metti('pacts', 'hPact', { a: N(a), b: N(b) }, ts, 26, [a, b]);
  for (const [a, b, ts] of e.pactsBroken || []) metti('pacts', 'hPactOff', { a: N(a), b: N(b) }, ts, 24, [a, b]);
  for (const [l, k, sez, min, base, passo] of [[e.wars, 'hWars', 'wars', 2, 72, 9], [e.pacts, 'hPactNet', 'pacts', 3, 24, 6], [e.pactsBroken, 'hPactNetOff', 'pacts', 3, 22, 6]]) {
    for (const [c, righe] of raggruppa(l || [], (r) => [r[0], r[1]])) {
      if (righe.length >= min) metti(sez, k, { a: N(c), n: num(righe.length) }, d.to, base + passo * Math.min(5, righe.length), [c], { ...tutto, sotto: [['cWith', { l: righe.map((r) => N(r[0] === c ? r[1] : r[0])).slice(0, 8) }]] });
    }
  }

  // ── Governi ed elezioni ──
  for (const [c, u, ts] of e.presidents || []) { const nome = d.names?.[u]; metti('govs', nome ? 'hPres' : 'hPresX', { a: N(c), u: U(u, nome) }, ts, 56, [c]); }
  for (const [c, ts] of e.revolutions || []) metti('govs', 'hRev', { a: N(c) }, ts, 60, [c]);
  for (const [c, ts] of e.revolutionsEnded || []) metti('govs', 'hRevEnd', { a: N(c) }, ts, 40, [c]);
  for (const [c, ts] of e.bankruptcies || []) metti('govs', 'hBank', { a: N(c) }, ts, 52, [c]);
  for (const [c, tipo, da, a] of d.elections?.upcoming || []) if (da < d.to) metti('govs', tipo === 'president' ? 'hVoteP' : 'hVoteC', { a: N(c) }, da, 34, [c], { sotto: [['cUntil', { t: quando(a) }]] });
  for (const [c, tipo, ts, n] of d.elections?.closed || []) metti('govs', tipo === 'president' ? 'hVotedP' : 'hVotedC', { a: N(c) }, ts, 24 + Math.min(20, n / 4), [c], { sotto: n ? [['cVotes', { n: num(n) }]] : [] });

  // ── Alleanze ──
  for (const [tipo, c, id, ts, nome] of d.alliances || []) if (c && nome) metti('alliances', tipo === 'j' ? 'hAllyJ' : tipo === 'x' ? 'hAllyX' : 'hAllyL', { a: N(c), b: A(id, nome) }, ts, 62, [c]);
  for (const [id, l] of raggruppa((d.alliances || []).filter((r) => r[0] === 'j' && r[1] && r[4]), (r) => r[2])) {
    const chi = [...new Set(l.map((r) => r[1]))];
    if (chi.length > 1) metti('alliances', 'hAllyMany', { n: num(chi.length), b: A(id, l[0][4]) }, d.to, 58 + 12 * chi.length, chi, { ...tutto, sotto: [['cNat', { l: chi.map(N) }]] });
  }

  territorio(d, x, metti);
  guerra(d, x, metti);
  soldi(d, x, metti);

  // ── Popolazione ──
  for (const [l, k] of [[d.population?.up, 'hPopUp'], [d.population?.down, 'hPopDown']]) for (const [c, v] of l || []) {
    const ora = oggi(c, 'countryActivePopulation'); const q = d.live && ora > v ? 100 * v / (ora - v) : 0; const n = Math.abs(v);
    if (n < 6 || (n < 12 && Math.abs(q) < 4)) continue;
    metti('people', k, { a: N(c), n: num(n) }, d.to, 24 + Math.min(34, n * 0.7 + Math.abs(q)), [c], { ...tutto, sotto: d.live ? [['cPop', { t: num(ora), p: segno(q, 1) }]] : [] });
  }
  for (const [a, b, n] of d.migrations || []) if (n >= 4) metti('people', 'hMove', { a: N(a), b: N(b), n: num(n) }, d.to, 26 + 3 * n, [b, a], tutto);

  return ordina(out);
}

/** Regioni prese, perse, capitali, nazioni che spariscono e che tornano. */
function territorio(d, x, metti) {
  const items = d.conquests?.items || []; if (!items.length) return;
  // Una regione può passare di mano tre volte in un giorno: conta chi la tiene
  // alla fine, e solo se non era già sua all'inizio.
  const fine = new Map(); const inizio = new Map(); const volte = new Map(); const ultimo = new Map();
  for (const [r, da, a, ts] of items) { if (!fine.has(r)) { fine.set(r, a); ultimo.set(r, ts); } inizio.set(r, da); volte.set(r, (volte.get(r) || 0) + 1); }
  const cambi = [...fine].filter(([r, a]) => inizio.get(r) !== a).map(([r, a]) => ({ r, da: inizio.get(r), a, ts: ultimo.get(r), di: state.regionData?.[r]?.initialCountry || null, cap: Boolean(state.regionData?.[r]?.isCapital) }));
  const conta = (m) => { const c = new Map(); for (const id in m || {}) c.set(m[id], (c.get(m[id]) || 0) + 1); return c; };
  const prima = conta(x.inizio); const dopo = conta(x.fine); const so = Boolean(x.fine);
  const restano = (c) => (so ? [['cHold', { n: num(dopo.get(c) || 0) }]] : []);
  const elenco = (l) => [l.length > 4 ? 'cAmong' : 'cRegs', { l: l.slice(0, 4).map((c) => R(c.r)) }];
  const sparite = new Set(); const tornate = new Set();

  if (so) for (const c of new Set(cambi.flatMap((y) => [y.da, y.a]))) {
    if (!c) continue;
    const suoi = cambi.filter((y) => y.a === c || y.da === c).sort((a, b) => b.ts - a.ts);
    if (prima.get(c) && !dopo.get(c)) { sparite.add(c); const u = suoi[0]; metti('conq', 'hWiped', { a: N(c) }, u.ts, 92, [c, u.a], { sotto: [['cTook', { r: R(u.r), c: N(u.a) }]] }); }
    else if (!prima.get(c) && dopo.get(c)) { tornate.add(c); const u = suoi.find((y) => y.a === c); metti('conq', 'hReborn', { a: N(c) }, u.ts, 74, [c, ...(u.da ? [u.da] : [])], { sotto: u.da ? [['cReb', { r: R(u.r), c: N(u.da) }]] : [] }); }
    else {
      const nucleo = Object.values(state.regionData || {}).filter((r) => r.initialCountry === c).map((r) => r._id).filter((r) => x.fine[r]);
      const rientrate = suoi.filter((y) => y.a === c && y.di === c);
      if (nucleo.length > 1 && rientrate.length && nucleo.every((r) => x.fine[r] === c)) metti('conq', 'hFree', { a: N(c) }, rientrate[0].ts, 64, [c], { sotto: rientrate[0].da ? [['cLastBack', { r: R(rientrate[0].r), c: N(rientrate[0].da) }]] : [] });
    }
  }
  for (const y of cambi) {
    if (!y.cap || !y.a || !y.di || sparite.has(y.di) || tornate.has(y.a)) continue;
    if (y.a === y.di) metti('conq', 'hCapBack', { a: N(y.a), r: R(y.r) }, y.ts, 66, [y.a, ...(y.da ? [y.da] : [])], { sotto: y.da ? [['cHeld', { c: N(y.da) }]] : [] });
    else metti('conq', 'hCap', { a: N(y.a), r: R(y.r), b: N(y.di) }, y.ts, 78, [y.a, y.di], { sotto: y.da && y.da !== y.di ? [['cHeld', { c: N(y.da) }]] : so ? [['cLeft', { b: N(y.di), n: num(dopo.get(y.di) || 0) }]] : [] });
  }
  for (const [c, l] of raggruppa(cambi, (y) => y.a)) {
    const sue = l.filter((y) => y.di === c); const n = l.length;
    if (n >= 2 && sue.length === n) metti('conq', 'hBack', { a: N(c), n: num(n) }, d.to, 38 + 14 * n, [c], { ...tutto, sotto: [elenco(l), ...restano(c)] });
    else if (n >= 2) metti('conq', 'hGain', { a: N(c), n: num(n) }, d.to, 40 + 14 * n, [c], { ...tutto, sotto: [elenco(l), ...restano(c)] });
  }
  for (const [c, l] of raggruppa(cambi, (y) => y.da)) {
    if (l.length < 2 || sparite.has(c)) continue;
    metti('conq', 'hLoss', { a: N(c), n: num(l.length) }, d.to, 34 + 13 * l.length, [c], { ...tutto, sotto: [['cWent', { l: [...new Set(l.map((y) => y.a))].slice(0, 5).map(N) }], ...restano(c)] });
  }
  for (const [r, n] of volte) if (n > 1 && fine.get(r)) metti('conq', 'hSwing', { r: R(r), n: num(n) }, ultimo.get(r), 28 + 9 * n, [fine.get(r)], { sotto: [['cEnd', { c: N(fine.get(r)) }]] });
}

/** Battaglie grosse, vittorie contro i numeri, strisce, chi combatte su più fronti. */
function guerra(d, x, metti) {
  const batt = x.batt; const fino = batt?.filter((b) => b.endedAt < d.to) || [];
  const mese = fino.filter((b) => b.endedAt >= d.to - 30 * GIORNO); const mesePieno = batt?.length && batt[0].endedAt <= d.to - 30 * GIORNO;
  const oggiB = fino.filter((b) => b.endedAt >= d.from);
  const grandi = new Set();
  for (const b of d.battles?.biggest || []) {
    const att = b.won === 'attacker'; const vince = att ? b.a : b.d; const perde = att ? b.d : b.a;
    if (!b.won || !vince || !perde) continue;
    grandi.add(b.id);
    const tot = (b.ad || 0) + (b.dd || 0); const x1 = att ? b.ad : b.dd; const y1 = att ? b.dd : b.ad; const v = { r: R(b.region), a: N(vince), b: N(perde) };
    const altra = batt && fino.filter((y) => y.endedAt < d.from && danni(y) >= tot).at(-1);
    const g = batt?.length ? Math.floor((d.to - (altra ? altra.endedAt : batt[0].endedAt)) / GIORNO) : 0;
    const record = g >= 3 ? [['cBiggest', { g: num(g) }]] : [];
    const base = 34 + Math.min(34, 200 * tot / Math.max(1, d.battles.damage)) + Math.min(20, record.length * g);
    const stretta = Math.abs(x1 - y1) / Math.max(1, Math.max(x1, y1));
    if (y1 > x1 * 1.05) metti('battle', 'hUpset', v, b.end, base + 10, [vince, perde], { sotto: [['cAgainst', { x: compatto(x1), y: compatto(y1) }], ...record], battaglia: b.id });
    else metti('battle', 'hBattle', v, b.end, base, [vince, perde], { sotto: [['cTot', { n: compatto(tot) }], ...record, ...(stretta < 0.05 ? [['cClose', { p: decimali(stretta * 100, 1) }]] : [])], battaglia: b.id });
  }
  // Vinta con molto meno danno, anche se non è fra le più grosse. Sotto i 50 milioni è rumore.
  for (const b of oggiB) {
    const w = b.wonBy === 'attacker' ? b.attacker : b.defender; const l = b.wonBy === 'attacker' ? b.defender : b.attacker;
    if (!grandi.has(b.id) && w.damages > 5e7 && l.damages > w.damages * 1.15) metti('battle', 'hUpset', { r: R(b.regionId), a: N(w.countryId), b: N(l.countryId) }, b.endedAt, 44, [w.countryId, l.countryId], { sotto: [['cAgainst', { x: compatto(w.damages), y: compatto(l.damages) }]], battaglia: b.id });
  }
  const storia = raggruppa(fino, (b) => [b.attacker.countryId, b.defender.countryId]);
  const strisce = [];
  for (const [c, l] of raggruppa(oggiB, (b) => [b.attacker.countryId, b.defender.countryId])) {
    const s = storia.get(c); const ult = s.at(-1); const bene = vincitore(ult) === c;
    let i = s.length - 1; while (i >= 0 && (vincitore(s[i]) === c) === bene) i--;
    const n = s.length - 1 - i;
    let j = i; while (j >= 0 && (vincitore(s[j]) === c) !== bene) j--;
    const rotta = i - j;
    const B = bilancio(mese, c);
    const contro = ['cLastB', { r: R(ult.regionId), b: N(bene ? perdente(ult) : vincitore(ult)) }];
    const bil = mesePieno ? [['cMonth', { g: num(30), w: num(B.w), l: num(B.p) }]] : [];
    if (n >= 6) strisce.push([n * taglia(c), 'battle', bene ? 'hStreakW' : 'hStreakL', { a: N(c), n: num(n) }, ult.endedAt, 30 + 2.5 * Math.min(14, n), [c], { sotto: [contro, ...bil] }]);
    if (rotta >= 5 && s[i + 1].endedAt >= d.from) metti('battle', bene ? 'hTurnW' : 'hTurnL', { a: N(c), n: num(rotta) }, s[i + 1].endedAt, 36 + 2.5 * Math.min(14, rotta), [c], { sotto: [contro, ...bil] });
    const O = bilancio(l, c);
    if (O.contro.length >= 3) metti('battle', 'hFronts', { a: N(c), n: num(O.contro.length) }, d.to, 26 + 7 * O.contro.length, [c], { ...tutto, sotto: [['cNat', { l: O.contro.slice(0, 6).map(([y]) => N(y)) }], ['cDay', { w: num(O.w), l: num(O.p) }]] });
  }
  for (const s of strisce.sort((a, b) => b[0] - a[0]).slice(0, 5)) metti(...s.slice(1));

  const [primo, ...altri] = d.damage || [];
  if (primo && altri.length) {
    const g = oggi(primo[0], 'countryActivePopulation');
    metti('battle', 'hTop', { a: N(primo[0]), n: compatto(primo[1]) }, d.to, 44, [primo[0]], { ...tutto, sotto: [['cBehind', { l: altri.slice(0, 3).map(([c]) => N(c)) }], ...(d.live && g ? [['cHead', { p: num(g), n: compatto(primo[1] / g) }]] : [])] });
  }
}

/** Tesori, aiuti, donazioni e prezzi. */
function soldi(d, x, metti) {
  const tr = d.transfers || {}; const somma = (l, c) => (l || []).find((r) => r[0] === c)?.[1] || 0;
  for (const [l, k, lato, ctx] of [[d.treasury?.up, 'hTreUp', tr.received, 'cRecv'], [d.treasury?.down, 'hTreDown', tr.sent, 'cSent']]) for (const [c, v] of l || []) {
    const ora = oggi(c, 'countryWealth'); const n = Math.abs(v); const q = d.live && ora > v ? n / (ora - v) : 0;
    if (n < 10_000 && !(n >= 4000 && q > 0.3)) continue;
    const b = somma(lato, c);
    metti('eco', k, { a: N(c), n: compatto(n) }, d.to, 24 + Math.min(30, n / 2000) + Math.min(14, 20 * q), [c], { ...tutto, sotto: [...(b >= n * 0.2 ? [[ctx, { x: compatto(b) }]] : []), ...(d.live ? [['cNow', { t: compatto(ora) }]] : [])] });
  }
  const aiuti = new Map();
  for (const [a, b, v, ts] of tr.biggest || []) { const y = aiuti.get(`${a}${b}`) || { a, b, v: 0, ts }; y.v += v; aiuti.set(`${a}${b}`, y); }
  for (const { a, b, v, ts } of aiuti.values()) {
    if (v < 8000) continue;
    const g = d.live ? guerreDi(b) : [];
    metti('eco', 'hAid', { a: N(a), b: N(b), n: compatto(v) }, ts, 26 + Math.min(34, v / 900), [a, b], { sotto: !g.length ? [] : g.length > 4 ? [['cWarsN', { b: N(b), n: num(g.length) }]] : [['cWarsOf', { b: N(b), l: g.map(N) }]] });
  }
  for (const [c, v] of (d.donations || []).slice(0, 2)) if (v >= 15_000) metti('eco', 'hDon', { a: N(c), n: compatto(v) }, d.to, 24 + Math.min(20, v / 2500), [c], tutto);

  const mosse = new Map([...(d.prices?.up || []), ...(d.prices?.down || [])].map(([m, v, p]) => [m, [v, p]]));
  for (const m of new Set([...mosse.keys(), ...Object.keys(x.prezzi || {})])) {
    const s = x.prezzi?.[m] || []; const i = s.findIndex((r) => r[0] === d.day);
    const v = i >= 0 ? s[i][4] : mosse.get(m)?.[0]; const p = mosse.get(m)?.[1] || 0; if (!v) continue;
    // Da quanti giorni di fila il prezzo era più basso (o più alto) di adesso.
    let su = 0; let giu = 0;
    if (i > 0) { while (su < i && s[i - 1 - su][4] < v) su++; while (giu < i && s[i - 1 - giu][4] > v) giu++; }
    const prezzo = ['cPrice', { v: decimali(v, v < 10 ? 3 : 2) }]; const g = Math.max(su, giu);
    const record = g >= 10 ? [[su > giu ? 'cHigh' : 'cLow', { n: num(g) }]] : [];
    if (Math.abs(p) >= 3) metti('eco', p > 0 ? 'hPriceUp' : 'hPriceDown', { m: nomeMerce(m), p: decimali(Math.abs(p), 1) }, d.to, 22 + Math.min(30, 3 * Math.abs(p)) + g / 6, [], { ...tutto, merce: m, sotto: [prezzo, ...record] });
    else if (g >= 25) metti('eco', su > giu ? 'hHigh' : 'hLow', { m: nomeMerce(m), n: num(g) }, d.to, 20 + g / 4, [], { ...tutto, merce: m, sotto: [prezzo] });
  }
}

/** Dal più pesante, abbassando ogni volta chi racconta lo stesso tipo di fatto o la stessa nazione. */
export function ordina(l) {
  const resto = [...l]; const out = []; const tipi = new Map(); const chi = new Map();
  const voto = (n) => n.peso * 0.7 ** (tipi.get(n.k) || 0) * 0.72 ** Math.max(0, ...n.chi.map((c) => chi.get(c) || 0));
  while (resto.length) {
    let i = 0; let m = -1;
    resto.forEach((n, j) => { const v = voto(n); if (v > m) { m = v; i = j; } });
    const [n] = resto.splice(i, 1);
    out.push(n); tipi.set(n.k, (tipi.get(n.k) || 0) + 1);
    for (const c of n.chi) chi.set(c, (chi.get(c) || 0) + 1);
  }
  return out;
}
