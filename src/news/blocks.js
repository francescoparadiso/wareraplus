/* ══════════════════════════════════════════════════════════════
   NEWS — i dati del tool già scritti: pezzi e articoli interi
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26): «più evidente e semplice fare roba
   automatica con i dati dal tool». Un PEZZO è una tabella o un elenco su
   un soggetto (il mondo, una nazione, un'alleanza, due a confronto); un
   ARTICOLO è una stesura intera fatta degli stessi pezzi più le frasi che
   li legano, pronta da correggere.

   Ogni pezzo lavora in due tempi: `await prendi(soggetti)` raccoglie i
   dati e restituisce una funzione SINCRONA che li scrive. Serve perché il
   testo esce nella lingua dell'articolo e non in quella dell'interfaccia,
   e la lingua si può imporre solo a codice senza attese (i18n.js:
   inLingua). Una fonte che non risponde dà un pezzo vuoto, mai un numero
   finto: nell'articolo quel capitolo salta.

   Un'alleanza è la somma dei suoi membri: la stessa funzione serve per
   uno e per venti, basta passarle l'elenco delle nazioni.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { trpcBatchManual } from '../shared/trpcClient.js';
import { governmentMembers } from '../shared/government.js';
import { getBattleArchive, getBattleDetail, getLiveBattles } from '../battles/api.js';
import { loadPriceHistory, priceSeries } from '../market/api.js';
import { fetchDamageTimeline } from '../nations/api.js';
import { leggiGiornale } from './api.js';
import { articoloEdizione, nomeMerce, notizie, rigaGioco, spanEntita } from './digest.js';
import { noto } from './entities.js';
import { dT } from './i18nData.js';
import { inLingua, linguaAttiva, nT } from './i18n.js';
import { wT } from './i18nWrite.js';
import { compatto, decimali, esc, giorno, nomeNazione, nomeRegione, num, quando, segno } from './util.js';

const GIORNO = 86400_000;
const C = (id) => (id ? spanEntita('country', id) : '—');
const R = (id) => (id ? spanEntita('region', id) : '—');
const dx = (x) => ({ x, dx: true });
const tab = (teste, righe) => (righe.length ? `<table><tbody><tr>${teste.map((t, i) => `<th><p${righe[0][i]?.dx ? ' style="text-align: right;"' : ''}>${esc(t)}</p></th>`).join('')}</tr>${righe.map((r) => `<tr>${r.map((c) => (c?.dx ? `<td><p style="text-align: right;">${c.x}</p></td>` : `<td><p>${c}</p></td>`)).join('')}</tr>`).join('')}</tbody></table>` : '');
const ul = (l) => (l.length ? `<ul class="tight" data-tight="true">${l.map((x) => `<li><p>${x}</p></li>`).join('')}</ul>` : '');
/** Una frase del dizionario con dentro HTML già pronto. */
const F = (k, v) => { const l = Object.entries(v); return esc(dT(k, Object.fromEntries(l.map(([n], i) => [n, `\u0001${i}\u0002`])))).replace(/\u0001(\d+)\u0002/g, (_, i) => l[i][1]); };
const p = (...x) => `<p>${x.filter(Boolean).join(' ')}</p>`;

// ── Soggetti ───────────────────────────────────────────────────────────
export const membri = (s) => (s.t === 'country' ? [s.id] : (state.allianceMap?.get(s.id)?.memberCountries || []).map((m) => m.country).filter(Boolean));
export const nomeSogg = (s) => noto(s.t, s.id)?.nome || '—';
const span = (s) => spanEntita(s.t, s.id);
const val = (n, k) => n?.rankings?.[k]?.value || 0;
const posto = (s, k) => { const r = s.t === 'country' && state.nationMap?.get(s.id)?.rankings?.[k]?.rank; return r ? ` (#${r})` : ''; };
function conti(ids) {
  const l = ids.map((id) => state.nationMap?.get(id)).filter(Boolean); const dentro = new Set(ids);
  const s = (k) => l.reduce((t, n) => t + val(n, k), 0);
  const giocatori = s('countryActivePopulation'); const danni = s('weeklyCountryDamages');
  return { nazioni: l.length, giocatori, danni, testa: giocatori ? danni / giocatori : 0, tesoro: s('countryWealth'), regioni: Object.values(state.regionData || {}).filter((r) => dentro.has(r.country)).length };
}
const VOCI = [['cPlayers', 'giocatori', num, 'countryActivePopulation'], ['cWeek', 'danni', compatto, 'weeklyCountryDamages'], ['cHead', 'testa', compatto, 'weeklyCountryDamagesPerCitizen'], ['cMoney', 'tesoro', compatto, 'countryWealth'], ['cRegions', 'regioni', num, null]];
/** I numeri da infilare in una frase: [etichetta nella lingua di chi scrive, valore nel formato dell'articolo]. */
export const numeri = (s, lingua) => { const c = conti(membri(s)); return VOCI.map(([k, campo, fmt]) => [dT(k), inLingua(lingua, () => fmt(c[campo]))]); };

// ── Fonti ──────────────────────────────────────────────────────────────
let _gior = null;
const edizione = () => { if (!_gior || Date.now() - _gior.at > 120_000) { const v = { at: Date.now() }; v.p = leggiGiornale().catch((e) => { _gior = null; throw e; }); _gior = v; } return _gior.p; };
const tutti = (l) => new Set(l.flatMap(membri));
async function chiuse(ids, { giorni = 30, fraLoro = null } = {}) {
  const a = await getBattleArchive(); const da = Date.now() - giorni * GIORNO; const s = new Set(ids);
  const l = a.battles.filter((b) => b.endedAt >= da && b.wonBy && (fraLoro ? (s.has(b.attacker.countryId) && fraLoro.has(b.defender.countryId)) || (s.has(b.defender.countryId) && fraLoro.has(b.attacker.countryId)) : s.has(b.attacker.countryId) || s.has(b.defender.countryId)));
  // Quanti giorni guarda DAVVERO: senza server l'archivio è corto, e la frase lo deve dire.
  const prima = a.battles.at(-1)?.endedAt || Date.now();
  return { l, giorni: Math.max(1, Math.min(giorni, Math.round((Date.now() - prima) / GIORNO))) };
}
const vincitore = (b) => (b.wonBy === 'attacker' ? b.attacker : b.defender).countryId;
const punti = (b) => `${num(b.timing?.currentRound?.attacker?.points || 0)} – ${num(b.timing?.currentRound?.defender?.points || 0)}`;
const nemici = (ids) => { const s = new Set(ids); const out = new Set(ids.flatMap((id) => state.nationMap?.get(id)?.warsWith || []).filter((x) => !s.has(x) && state.nationMap?.has(x))); return [...out]; };

const tabChiuse = (l) => tab([dT('cDay'), dT('cRegion'), dT('cAtk'), dT('cDef'), dT('cWon'), dT('cDmg')], l.map((b) => [esc(giorno(b.endedAt)), R(b.regionId), C(b.attacker.countryId), C(b.defender.countryId), C(vincitore(b)), dx(compatto(b.attacker.damages + b.defender.damages))]));
const elezioni = (d, ids) => [...(d.elections?.upcoming || []).map(([c, t, da, a]) => [c, t, da <= Date.now() && a > Date.now() ? nT('vOpen') : nT('vFrom', { t: quando(da) })]), ...(d.elections?.closed || []).map(([c, t, , n]) => [c, t, nT('vDone', { n: num(n) })])].filter((x) => !ids || ids.has(x[0]));
const conq = (c) => c.map(([r, da, a, ts]) => `${R(r)}: ${C(da)} → ${C(a)} (${esc(quando(ts))})`);

// ── I pezzi ────────────────────────────────────────────────────────────
// per: quanti e quali soggetti vuole ('mondo' = nessuno). quanto: un assaggio gratuito, dai dati in memoria.
export const PEZZI = [
  { id: 'bVs', per: 'due', prendi: async (l) => { const c = l.map((s) => conti(membri(s))); return () => tab(['', ...l.map(nomeSogg)], VOCI.map(([k, campo, fmt, r]) => [esc(dT(k)), ...c.map((x, i) => dx(x[campo] === Math.max(...c.map((y) => y[campo])) ? `<strong>${esc(fmt(x[campo]))}</strong>${esc(posto(l[i], r))}` : esc(fmt(x[campo]) + posto(l[i], r))))])); } },
  { id: 'bDuel', per: 'due', prendi: async (l) => { const r = await chiuse(membri(l[0]), { giorni: 90, fraLoro: new Set(membri(l[1])) }); return () => tabChiuse(r.l.slice(0, 12)); } },
  { id: 'bFacts', per: 'uno', prendi: async ([s]) => { const c = conti(membri(s)); return () => tab(['', nomeSogg(s)], [...(s.t === 'alliance' ? [[esc(dT('cMembers')), dx(num(c.nazioni))]] : []), ...VOCI.map(([k, campo, fmt, r]) => [esc(dT(k)), dx(esc(fmt(c[campo]) + posto(s, r)))])]); } },
  { id: 'b24', per: 'sogg', prendi: async (l) => { const d = await edizione(); const ids = tutti(l); const c = (d.conquests?.items || []).filter(([, da, a]) => ids.has(da) || ids.has(a));
    return () => ul([...notizie(d).filter((n) => n.sez !== 'conq' && n.chi.some((x) => ids.has(x))).slice(0, 14).map(rigaGioco), ...conq(c.slice(0, 14))]); } },
  { id: 'bLive', per: 'tutti', quanto: (l) => { const ids = tutti(l); return (state.activeBattles || []).filter((b) => !l.length || ids.has(b.attacker?.country) || ids.has(b.defender?.country)).length; },
    prendi: async (l) => { const ids = tutti(l); const b = (await getLiveBattles()).filter((x) => !l.length || ids.has(x.attacker.countryId) || ids.has(x.defender.countryId)).slice(0, 25);
      return () => tab([dT('cRegion'), dT('cAtk'), dT('cDef'), dT('cRounds'), dT('cDmg')], b.map((x) => [R(x.regionId), C(x.attacker.countryId), C(x.defender.countryId), `${x.timing?.attacker?.wonRoundsCount || 0}–${x.timing?.defender?.wonRoundsCount || 0} (${punti(x)})`, dx(compatto(x.attacker.damages + x.defender.damages))])); } },
  { id: 'bRecent', per: 'sogg', prendi: async (l) => { const r = await chiuse([...tutti(l)], { giorni: 30 }); return () => tabChiuse(r.l.slice(0, 10)); } },
  { id: 'bWars', per: 'uno', quanto: ([s]) => nemici(membri(s)).length, prendi: async ([s]) => { const n = nemici(membri(s)); return () => (n.length ? p(n.map(C).join(', ')) : ''); } },
  { id: 'bGov', per: 'nazione', prendi: async ([s]) => { const [g] = await trpcBatchManual([['government.getByCountryId', { countryId: s.id }]]); return () => ul(governmentMembers(g, linguaAttiva()).map((m) => `${esc(m.label)}: ${spanEntita('user', m.user)}`)); } },
  { id: 'bMembers', per: 'alleanza', quanto: ([s]) => membri(s).length, prendi: async ([s]) => { const l = membri(s).map((id) => [id, conti([id])]).sort((a, b) => b[1].giocatori - a[1].giocatori); return () => tab([dT('cMembers'), dT('cPlayers'), dT('cWeek'), dT('cRegions')], l.map(([id, c]) => [C(id), dx(num(c.giocatori)), dx(compatto(c.danni)), dx(num(c.regioni))])); } },
  { id: 'bPacts', per: 'nazione', quanto: ([s]) => state.diplomacyData?.get(s.id)?.defensivePacts?.length || 0, prendi: async ([s]) => { const l = state.diplomacyData?.get(s.id)?.defensivePacts || []; return () => (l.length ? p(l.map(C).join(', ')) : ''); } },
  { id: 'bDays', per: 'nazione', prendi: async ([s]) => { const d = await fetchDamageTimeline(s.id, { hours: 48, days: 14 }); const l = (d?.daily || []).filter((x) => !x.partial && x.d != null).slice(-7); return () => tab([dT('cDay'), dT('cDmg')], l.map((x) => [esc(giorno(Date.parse(x.day), { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' })), dx(compatto(x.d))])); } },
  { id: 'bDay', per: 'mondo', prendi: async () => { const d = await edizione(); return () => articoloEdizione(d).html; }, titolo: false },
  { id: 'bConq', per: 'mondo', prendi: async () => { const d = await edizione(); return () => ul(conq((d.conquests?.items || []).slice(0, 30))); } },
  { id: 'bTop', per: 'mondo', prendi: async () => { const l = [...(state.nazioniGlobal || [])].sort((a, b) => val(b, 'countryActivePopulation') - val(a, 'countryActivePopulation')).slice(0, 10); return () => tab([dT('cMembers'), dT('cPlayers'), dT('cWeek'), dT('cRegions')], l.map((n) => { const c = conti([n._id]); return [C(n._id), dx(num(c.giocatori)), dx(compatto(c.danni)), dx(num(c.regioni))]; })); } },
  { id: 'bAlly', per: 'mondo', prendi: async () => { const l = [...(state.allianceMap?.keys() || [])].map((id) => [id, conti(membri({ t: 'alliance', id }))]).filter((x) => x[1].nazioni).sort((a, b) => b[1].giocatori - a[1].giocatori); return () => tab([dT('cAlly'), dT('cMembers'), dT('cPlayers'), dT('cWeek')], l.map(([id, c]) => [spanEntita('alliance', id), dx(num(c.nazioni)), dx(num(c.giocatori)), dx(compatto(c.danni))])); } },
  { id: 'bPrices', per: 'mondo', prendi: async () => { const r = await prezzi(); return () => tabPrezzi(r); } },
  { id: 'bVotes', per: 'mondo', prendi: async () => { const d = await edizione(); return () => ul(elezioni(d).slice(0, 14).map(([c, t, s]) => `${C(c)}, ${esc(nT(t === 'president' ? 'vPresident' : 'vCongress'))}: ${esc(s)}`)); } },
];
const VA = { mondo: () => true, tutti: () => true, sogg: (l) => l.length > 0, uno: (l) => l.length === 1, due: (l) => l.length === 2, nazione: (l) => l.length === 1 && l[0].t === 'country', alleanza: (l) => l.length === 1 && l[0].t === 'alliance' };
/** I pezzi che hanno senso per questi soggetti: prima i loro, poi quelli del mondo. */
export const pezziPer = (l) => ({ suoi: l.length ? PEZZI.filter((x) => x.per !== 'mondo' && VA[x.per](l)) : [], mondo: PEZZI.filter((x) => x.per === 'mondo' || (!l.length && x.per === 'tutti')) });

async function prezzi() {
  const [[r]] = await Promise.all([trpcBatchManual([['itemTrading.getPrices', {}]]), loadPriceHistory(10).catch(() => null)]);
  const oggi = new Date().toLocaleDateString('sv', { timeZone: 'Europe/Rome' });   // il giorno delle candele
  const var_ = (code, v, g) => { const s = priceSeries(code).filter((c) => c[0] < oggi); const c = s.at(-g); return c?.[4] ? (v / c[4] - 1) * 100 : null; };
  return Object.entries(r || {}).filter(([, v]) => Number(v) > 0).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, v, var_(k, v, 1), var_(k, v, 7)]);
}
const perc = (x) => (x == null ? '—' : `${segno(x, 1)}%`);
const tabPrezzi = (r) => tab([wT('cItem'), wT('cPrice'), dT('c24'), dT('c7')], r.map(([k, v, a, b]) => [esc(nomeMerce(k)), dx(decimali(v, v < 10 ? 3 : 2)), dx(perc(a)), dx(perc(b))]));

/** Un pezzo solo, col suo titoletto, nella lingua dell'articolo. Stringa vuota = nessun dato. */
export async function scriviPezzo(id, soggetti, lingua) {
  const z = PEZZI.find((x) => x.id === id); const f = await z.prendi(z.per === 'mondo' ? [] : soggetti);
  return inLingua(lingua, () => { const h = f(); return h ? `${z.titolo === false ? '' : `<h3>${esc(dT(id))}</h3>`}${h}` : ''; });
}

// ── Gli articoli ───────────────────────────────────────────────────────
const h2 = (t) => `<h2>${esc(t)}</h2>`;
const capitolo = (t, corpo) => (corpo ? h2(t) + corpo : '');
const data = () => giorno(Date.now(), { day: 'numeric', month: 'long', year: 'numeric' });
const coda = () => `${h2(wT('sNext'))}<p></p><hr>${p(esc(dT('readAt', { t: quando(Date.now()) })), `${esc(nT('footer'))}: <a target="_blank" rel="noopener noreferrer nofollow" class="tiptap-link" href="https://wareraplus.vercel.app/">wareraplus.vercel.app</a>`)}`;
/** Un pezzo dentro un articolo: se la sua fonte tace, il capitolo salta e il resto esce. */
const prendi = (id, l) => PEZZI.find((x) => x.id === id).prendi(l).catch((e) => { console.warn(`[news] ${id}:`, e.message); return () => ''; });

function ritratto(s) {
  const c = conti(membri(s)); const n = nemici(membri(s)); const al = s.t === 'country' && [...(state.allianceMap || [])].find(([id]) => membri({ t: 'alliance', id }).includes(s.id))?.[0];
  const x = (k) => esc(posto(s, k));
  return p(s.t === 'country' ? F('pWho', { a: span(s), p: num(c.giocatori), x: x('countryActivePopulation'), r: num(c.regioni) }) : F('pUnion', { a: span(s), m: num(c.nazioni), p: num(c.giocatori), r: num(c.regioni) }), al ? F('pAlly', { b: spanEntita('alliance', al) }) : '')
    + p(F('pWeek', { d: compatto(c.danni), x: x('weeklyCountryDamages'), t: compatto(c.tesoro), y: x('countryWealth') }), n.length ? F('pWars', { l: n.slice(0, 12).map(C).join(', ') + (n.length > 12 ? ` (+${n.length - 12})` : '') }) : esc(dT('pNoWars')));
}

async function suUno(s) {
  const nome = nomeSogg(s); const ids = s.t === 'country' ? ['b24', 'bLive', 'bRecent', 'bGov', 'bDays'] : ['b24', 'bLive', 'bRecent', 'bMembers'];
  const f = await Promise.all(ids.map((id) => prendi(id, [s])));
  return () => ({ titolo: dT('tiNation', { a: nome, d: data() }), categoria: s.t === 'country' ? 'news' : 'politics', html: ritratto(s) + ids.map((id, i) => capitolo(dT(id), f[i]())).join('') + coda() });
}
async function suDue(l) {
  const [a, b] = l; const r = await chiuse(membri(a), { giorni: 90, fraLoro: new Set(membri(b)) }).catch(() => null);
  const [vs, live] = await Promise.all([prendi('bVs', l), prendi('bLive', l)]);
  const sa = new Set(membri(a)); const va = r?.l.filter((x) => sa.has(vincitore(x))).length || 0;
  const v = r && { a: span(a), b: span(b), g: num(r.giorni), n: num(r.l.length), x: num(va), y: num(r.l.length - va) };
  return () => ({ titolo: dT('tiVs', { a: nomeSogg(a), b: nomeSogg(b) }), categoria: 'stats', html: ritratto(a) + ritratto(b) + capitolo(dT('bVs'), vs()) + (r ? capitolo(dT('bDuel'), p(F(r.l.length ? 'pDuel' : 'pNoDuel', v)) + tabChiuse(r.l.slice(0, 10))) : '') + capitolo(dT('bLive'), live()) + coda() });
}
async function suBattaglia({ id }) {
  const viva = (await getLiveBattles()).find((b) => b.id === id); const b = viva || (await getBattleArchive()).battles.find((x) => x.id === id);
  const d = await getBattleDetail(id, { live: Boolean(viva) });
  if (!b || !d) throw new Error('battaglia');
  const A = b.attacker; const D = b.defender; const vince = b.wonBy ? vincitore(b) : null; const perde = vince === A.countryId ? D.countryId : A.countryId;
  const lato = (l) => tab([dT('cMembers'), dT('cDmg')], l.slice(0, 10).map((x) => [C(x.id), dx(compatto(x.damage))]));
  const fine = d.finishedAt || b.endedAt || Date.now(); const soldi = d.contracts.reduce((t, x) => t + x.payout, 0);
  return () => ({ categoria: 'military',
    titolo: vince ? nT('hBattle', { r: nomeRegione(b.regionId), a: nomeNazione(vince), b: nomeNazione(perde) }) : dT('tiFight', { r: nomeRegione(b.regionId), a: nomeNazione(A.countryId), b: nomeNazione(D.countryId) }),
    html: p(vince ? F('pWon', { w: C(vince), l: C(perde), r: R(b.regionId), d: esc(giorno(fine, { day: 'numeric', month: 'long' })) }) : F('pAttack', { a: C(A.countryId), b: C(D.countryId), r: R(b.regionId) }), F('pDmg', { x: compatto(A.damages), y: compatto(D.damages) }))
      + p(d.startedAt ? F('pLong', { h: num((fine - d.startedAt) / 3600_000), n: num(d.rounds.length) }) : '', d.contracts.length ? F('pMerc', { n: `${num(d.contracts.length)}${d.contractsTruncated ? '+' : ''}`, m: compatto(soldi) }) : '', spanEntita('battle', id))
      + capitolo(dT('sAtk'), lato(d.sides.attacker)) + capitolo(dT('sDef'), lato(d.sides.defender))
      + capitolo(dT('cRounds'), tab(['', dT('cAtk'), dT('cDef'), dT('cWon')], d.rounds.filter((r) => r.wonBy).map((r) => [num(r.number), dx(num(r.points?.attacker || 0)), dx(num(r.points?.defender || 0)), C(r.wonBy === 'attacker' ? A.countryId : D.countryId)])))
      + coda() });
}
async function suMercato() {
  const r = await prezzi(); const su = r.filter((x) => x[2] > 0).length; const giu = r.filter((x) => x[2] < 0).length;
  if (!r.length) throw new Error('prezzi');
  return () => ({ titolo: dT('tiMarket', { d: data() }), categoria: 'economy', html: (su || giu ? p(F('pMarket', { n: num(su), m: num(giu) })) : '') + tabPrezzi(r) + `${h2(wT('sAdvice'))}<p></p>${coda().replace(/^<h2>.*?<\/h2><p><\/p>/, '')}` });
}

/**
 * Una stesura intera. @param {'mondo'|'soggetti'|'battaglia'|'mercato'} tipo
 * @returns {Promise<{ titolo: string, html: string, categoria: string, lingua: string }>}
 */
export async function scriviArticolo(tipo, x, lingua) {
  let f;
  if (tipo === 'mondo') { const d = await edizione(); f = () => articoloEdizione(d); }
  else if (tipo === 'mercato') f = await suMercato();
  else if (tipo === 'battaglia') f = await suBattaglia(x);
  else f = x.length === 2 ? await suDue(x) : await suUno(x[0]);
  return { ...inLingua(lingua, f), lingua };
}

/** Le battaglie fra cui scegliere: aperte, poi le più grosse degli ultimi due giorni. */
export async function battaglieDaScegliere(soggetti = []) {
  const ids = tutti(soggetti); const va = (b) => !soggetti.length || ids.has(b.attacker.countryId) || ids.has(b.defender.countryId);
  const [vive, arch] = await Promise.all([getLiveBattles(), getBattleArchive()]);
  const peso = (b) => b.attacker.damages + b.defender.damages;
  const da = Date.now() - (soggetti.length ? 14 : 2) * GIORNO;
  return [...vive.filter(va).slice(0, 12), ...arch.battles.filter((b) => b.endedAt >= da && va(b)).sort((a, b) => peso(b) - peso(a)).slice(0, 18)];
}
