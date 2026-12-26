/* ══════════════════════════════════════════════════════════════
   NEWS → Scrivi — gli articoli che si scrivono da soli
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26): «li dà tutti senza un vero senso
   logico, avrebbe senso che si dia un minimo di contesto». Prima un
   articolo era la pila di tutte le tabelle disponibili. Ora è un racconto
   nell'ordine in cui lo si racconterebbe:
     1. IL FATTO: la notizia più forte della settimana, con il suo perché.
        È anche il titolo;
     2. CHI È: quanto è grande chi ne è protagonista;
     3. LA SETTIMANA: come va rispetto a quella prima, contro chi, e i
        fatti in ordine di data;
     4. ADESSO: guerre aperte, battaglie in corso, voto;
     5. I SOLDI.
   Niente tabelle: il gioco le mostra male. Chi ne vuole una la mette dal
   pannello, sapendo perché.

   I fatti sono quelli del Giornale (facts.js), un'edizione al giorno per
   sette giorni. Un capitolo senza niente da dire non esce.
   Come in blocks.js: prima si raccoglie (async), poi si scrive (sincrono,
   nella lingua dell'articolo).
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { getBattleArchive, getBattleDetail, getLiveBattles } from '../battles/api.js';
import { fetchDamageTimeline, fetchTreasury } from '../nations/api.js';
import { leggiGiornale } from './api.js';
import { C, F, GIORNO, R, VOCI, chiuse, conti, edizione, elezioni, h2, membri, nemici, nomeSogg, p, perc, posto, prezzi, tutti, ul, val } from './blocks.js';
import { articoloEdizione, contesti, frase, nelGioco, paragrafoGioco, rigaGioco, spanEntita, titoloNotizia } from './digest.js';
import { battaglie, bilancio, contesto, danni, nomeMerce, notizie, ordina, perdente, precedenti, schieramenti, vincitore } from './facts.js';
import { dT } from './i18nData.js';
import { inLingua, nT } from './i18n.js';
import { compatto, decimali, esc, giorno, nomeNazione, nomeRegione, num, quando, segno } from './util.js';

const span = (s) => spanEntita(s.t, s.id);
const zitto = (x) => Promise.resolve(x).catch((e) => { console.warn('[news] articolo:', e.message); return null; });
const capitolo = (k, ...corpo) => { const c = corpo.filter(Boolean).join(''); return c ? h2(dT(k)) + c : ''; };
const breve = (ts) => giorno(ts, { day: 'numeric', month: 'long' });
const oggi = () => giorno(Date.now(), { day: 'numeric', month: 'long', year: 'numeric' });
const coda = () => `<hr>${p(esc(dT('readAt', { t: quando(Date.now()) })), `${esc(nT('footer'))}: <a target="_blank" rel="noopener noreferrer nofollow" class="tiptap-link" href="https://wareraplus.vercel.app/">wareraplus.vercel.app</a>`)}`;

// ── I fatti ────────────────────────────────────────────────────────────
/** Le notizie delle ultime 24 ore. */
export async function delGiorno() { const d = await edizione(); return notizie(d, await contesto(d)); }

let _sett = null;
/** Sette giorni di notizie, dalle edizioni del Giornale. Un giorno che non risponde manca e basta. */
export function dellaSettimana() {
  if (_sett && Date.now() - _sett.at < 5 * 60_000) return _sett.p;
  const v = { at: Date.now() };
  v.p = (async () => {
    const giorni = [6, 5, 4, 3, 2, 1].map((n) => new Date(Date.now() - n * GIORNO).toISOString().slice(0, 10));
    const [viva, ...prima] = await Promise.all([edizione(), ...giorni.map((g) => zitto(leggiGiornale(g)))]);
    const tutte = new Map(); let padroni = null;
    // L'edizione in corso guarda 24 ore indietro e si sovrappone a ieri: lo stesso fatto
    // ha la stessa ora; un totale di giornata o una striscia, invece, vale una volta sola.
    const chiave = (n) => (n.giornata || /^h(Streak|Vote)/.test(n.k) ? `${n.k}|${n.chi[0] || n.merce}` : `${n.k}|${n.chi.join()}|${n.ts}`);
    for (const d of [...prima, viva]) {
      if (!d) { padroni = null; continue; }
      const x = await contesto(d, d.live ? null : padroni); padroni = x.fine;
      for (const n of notizie(d, x)) { const k = chiave(n); const y = tutte.get(k); if (!y || n.peso >= y.peso * 0.8) tutte.set(k, n); }
    }
    return [...tutte.values()];
  })();
  v.p.catch(() => { if (_sett === v) _sett = null; });
  _sett = v;
  return v.p;
}
/** Quelle che riguardano questi soggetti, dalla più forte. */
export async function fattiDi(soggetti) {
  const ids = tutti(soggetti); const all = new Set(soggetti.filter((s) => s.t === 'alliance').map((s) => s.id));
  const l = (await dellaSettimana()).filter((n) => n.chi.some((c) => ids.has(c)) || all.has(n.v.b?.id));
  // Una notizia smentita da quello che è successo dopo non apre: «sparisce dalla mappa» di chi ci è tornato.
  const dopo = (n, k) => l.some((x) => k.includes(x.k) && x.ts > n.ts && (n.v.r ? x.v.r?.id === n.v.r.id : x.chi[0] === n.chi[0]));
  const superata = (n) => { const k = { hWiped: ['hReborn'], hReborn: ['hWiped'], hCap: ['hCapBack', 'hCap'], hCapBack: ['hCap'], hAllyJ: ['hAllyL', 'hAllyX'] }[n.k]; return k && dopo(n, k); };
  return ordina(l.map((n) => ({ ...n, peso: n.peso * 0.92 ** Math.max(0, (Date.now() - n.ts) / GIORNO) * (superata(n) ? 0.4 : 1) })));
}

// ── Frasi ──────────────────────────────────────────────────────────────
function ritratto(s) {
  const c = conti(membri(s)); const al = s.t === 'country' && [...(state.allianceMap || [])].find(([id]) => membri({ t: 'alliance', id }).includes(s.id))?.[0];
  const x = (k) => esc(posto(s, k));
  return p(s.t === 'country' ? F('pWho', { a: span(s), p: num(c.giocatori), x: x('countryActivePopulation'), r: num(c.regioni) }) : F('pUnion', { a: span(s), m: num(c.nazioni), p: num(c.giocatori), r: num(c.regioni) }),
    al ? F('pAlly', { b: spanEntita('alliance', al) }).replace(/\.$/, (x) => (nomeSogg({ t: 'alliance', id: al }).endsWith('.') ? '' : x)) : '', F('pDone', { d: compatto(c.danni), x: x('weeklyCountryDamages') }));
}
const guerre = (n) => (n.length ? F('pWars', { l: n.slice(0, 10).map(C).join(', ') + (n.length > 10 ? ` (+${n.length - 10})` : '') }) : esc(dT('pNoWars')));
const round = (b, l) => num(b.timing?.[l]?.wonRoundsCount || 0);
const inCorso = (b) => F('pLive', { r: R(b.regionId), a: C(b.attacker.countryId), b: C(b.defender.countryId), s: `${round(b, 'attacker')}–${round(b, 'defender')}`, x: compatto(b.attacker.damages), y: compatto(b.defender.damages) });
const finita = (b) => `${frase('hBattle', { r: { t: 'region', id: b.regionId }, a: { t: 'country', id: vincitore(b) }, b: { t: 'country', id: perdente(b) } }, nelGioco)} (${esc(breve(b.endedAt))}, ${esc(dT('cDmg').toLocaleLowerCase())}: ${compatto(danni(b))})`;
/** I fatti in ordine di data, ognuno con la sua frase di contesto più importante. */
const cronaca = (l) => ul([...l].sort((a, b) => a.ts - b.ts).map((n) => `<strong>${esc(breve(n.giornata ? n.ts - 1 : n.ts))}</strong>: ${rigaGioco(n)}. ${contesti(n, nelGioco, 1)}`));
const quandoFu = (n) => breve(n.giornata ? n.ts - 1 : n.ts);

/** Come va negli ultimi sette giorni rispetto ai sette prima. */
function andamento(s, batt) {
  if (!batt?.length) return '';
  const ids = new Set(membri(s)); const ora = Date.now(); const tra = (a, b) => batt.filter((x) => x.endedAt >= ora - a * GIORNO && x.endedAt < ora - b * GIORNO);
  const q = bilancio(tra(7, 0), ids); const u = bilancio(tra(14, 7), ids);
  if (!q.n && !u.n) return esc(dT('pQuiet'));
  const [n, [w, l]] = q.contro[0] || [null, []];
  return [F('pRecord', { w: num(q.w), l: num(q.p), x: num(u.w), y: num(u.p) }), n && w + l > 1 ? F('pOften', { b: C(n), w: num(w), l: num(l) }) : ''].filter(Boolean).join(' ');
}

// ── Una nazione o un'alleanza ──────────────────────────────────────────
async function suUno(s) {
  const ids = membri(s); const set = new Set(ids); const paese = s.t === 'country';
  const [fatti, batt, vive, d, tl, tes] = await Promise.all([zitto(fattiDi([s])), zitto(battaglie()), zitto(getLiveBattles()), zitto(edizione()),
    paese ? zitto(fetchDamageTimeline(s.id, { hours: 48, days: 14 })) : null, paese ? zitto(fetchTreasury(s.id)) : null]);
  const [primo, ...altri] = fatti || []; const live = (vive || []).filter((b) => set.has(b.attacker.countryId) || set.has(b.defender.countryId));
  const giorni = (tl?.daily || []).filter((x) => !x.partial && x.d != null).slice(-7); const top = giorni.reduce((a, b) => (b.d > (a?.d || 0) ? b : a), null);
  const ora = val(state.nationMap?.get(s.id), 'countryWealth'); const fa7 = tes?.filter(([g]) => Date.parse(g) <= Date.now() - 6.5 * GIORNO).at(-1)?.[1];
  const pesi = paese ? [] : ids.map((id) => [id, val(state.nationMap?.get(id), 'weeklyCountryDamages')]).sort((a, b) => b[1] - a[1]); const somma = pesi.reduce((t, x) => t + x[1], 0);
  return () => ({
    titolo: primo ? titoloNotizia(primo) : dT('tiNation', { a: nomeSogg(s), d: oggi() }), categoria: paese ? 'news' : 'politics',
    html: (primo ? p(paragrafoGioco(primo, { data: quandoFu(primo) })) : '') + ritratto(s)
      + capitolo('sWeek', p(andamento(s, batt), top?.d && giorni.length > 3 ? F('pDays', { g: esc(giorno(Date.parse(top.day), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })), d: compatto(top.d), m: compatto(giorni.reduce((t, x) => t + x.d, 0) / giorni.length) }) : '',
        somma ? F('pWeight', { l: pesi.slice(0, 3).map(([id, v]) => `${C(id)} (${num(100 * v / somma)}%)`).join(', ') }) : ''), cronaca(altri.slice(0, 7)))
      + capitolo('sNow', p(guerre(nemici(ids))), live.length ? p(live.length > 3 ? F('pMany', { n: num(live.length) }) : '', ...live.slice(0, 3).map(inCorso)) : '',
        d && paese ? p(...elezioni(d, set).slice(0, 2).map(([c, t, x]) => `${C(c)}, ${esc(nT(t === 'president' ? 'vPresident' : 'vCongress'))}: ${esc(x)}.`)) : '')
      + (paese ? capitolo('sMoney', p(F('pTre', { t: compatto(ora), x: esc(posto(s, 'countryWealth')) }), fa7 ? F('pTreWas', { y: compatto(fa7), p: segno((ora / fa7 - 1) * 100, 0) }) : '')) : '')
      + coda() });
}

// ── Due parti ──────────────────────────────────────────────────────────
async function suDue(l) {
  const [a, b] = l; const sa = new Set(membri(a)); const sb = new Set(membri(b));
  const [r, fa, fb, vive] = await Promise.all([zitto(chiuse([...sa], { giorni: 90, fraLoro: sb })), zitto(fattiDi([a])), zitto(fattiDi([b])), zitto(getLiveBattles())]);
  const c = l.map((s) => conti(membri(s))); const va = r?.l.filter((x) => sa.has(vincitore(x))).length || 0;
  const live = (vive || []).filter((x) => (sa.has(x.attacker.countryId) && sb.has(x.defender.countryId)) || (sb.has(x.attacker.countryId) && sa.has(x.defender.countryId)));
  const guerra = [...sa].reduce((t, x) => t + (state.nationMap?.get(x)?.warsWith || []).filter((y) => sb.has(y)).length, 0);
  const davanti = VOCI.filter(([, k]) => c[0][k] > c[1][k]).length;
  const primoE = davanti * 2 >= VOCI.length ? 0 : 1;
  const comuni = new Set((fa || []).filter((n) => n.chi.some((x) => sb.has(x)))); const loro = (f) => (f || []).filter((n) => !comuni.has(n)).slice(0, 4);
  return () => ({ titolo: dT('tiVs', { a: nomeSogg(a), b: nomeSogg(b) }), categoria: 'stats',
    html: p(guerra ? F(guerra > 1 ? 'pFronts' : 'pAtWar', { a: span(a), b: span(b), n: num(guerra) }) : F('pNotAtWar', { a: span(a), b: span(b) }), r ? F(r.l.length ? 'pDuel' : 'pNoDuel', { a: span(a), b: span(b), g: num(r.giorni), n: num(r.l.length), x: num(va), y: num(r.l.length - va) }) : '')
      + [...comuni].slice(0, 1).map((n) => p(paragrafoGioco(n, { data: quandoFu(n) }))).join('')
      + capitolo('sComp', p(F('pAhead', { a: span(l[primoE]), n: num(primoE ? VOCI.length - davanti : davanti), m: num(VOCI.length) })),
        ul(VOCI.map(([k, campo, fmt]) => { const i = c[0][campo] >= c[1][campo] ? 0 : 1; const y = c[1 - i][campo]; const x = c[i][campo];
          return F('pMore', { k: esc(dT(k)), a: span(l[i]), x: fmt(x), b: span(l[1 - i]), y: fmt(y) }) + (y && x / y >= 1.5 ? ` ${F('pTimes', { n: decimali(x / y, 1).replace(/[.,٫]0$/, '') })}` : ''); })))
      + capitolo('bDuel', live.length ? p(...live.slice(0, 3).map(inCorso)) : '', r?.l.length ? ul(r.l.slice(0, 5).map(finita)) : '')
      + l.map((s, i) => { const f = loro(i ? fb : fa); return h2(nomeSogg(s)) + ritratto(s) + cronaca(f); }).join('') + coda() });
}

// ── Una battaglia ──────────────────────────────────────────────────────
async function suBattaglia({ id }) {
  const viva = (await getLiveBattles()).find((b) => b.id === id); const b = viva || (await getBattleArchive()).battles.find((x) => x.id === id);
  const [d, batt] = await Promise.all([getBattleDetail(id, { live: Boolean(viva) }), zitto(battaglie())]);
  if (!b || !d) throw new Error('battaglia');
  const A = b.attacker; const D = b.defender; const vince = b.wonBy ? vincitore(b) : null; const perde = vince === A.countryId ? D.countryId : A.countryId;
  const fine = d.finishedAt || b.endedAt || Date.now(); const soldi = d.contracts.reduce((t, x) => t + x.payout, 0); const tot = A.damages + D.damages;
  const reg = state.regionData?.[b.regionId]; const vinti = (l) => d.rounds.filter((r) => r.wonBy === l).length;
  const forza = (l, dmg) => (l.length ? l.slice(0, 5).map((x) => `${C(x.id)} (${compatto(x.damage)}${dmg ? `, ${num(100 * x.damage / dmg)}%` : ''})`).join(', ') : '');
  const lato = (k, c, l, dmg) => { const f = forza(l, dmg); const suo = l.find((x) => x.id === c); return f ? p(F('pSide', { a: C(c), n: num(l.length), l: f }), dmg && suo && suo.damage < dmg * 0.4 ? F('pHelped', { a: C(c), p: num(100 * suo.damage / dmg) }) : '') : ''; };
  const prima = precedenti(batt, vince || A.countryId, vince ? perde : D.countryId, d.startedAt || fine); const dopo = schieramenti(A.countryId, D.countryId);
  const dette = (l) => l.map(([k, v]) => frase(k, v, nelGioco)).join(' ');
  const strette = d.rounds.filter((r) => r.wonBy && r.points).map((r) => ({ n: r.number, x: r.points.attacker || 0, y: r.points.defender || 0 })).sort((x, y) => Math.abs(x.x - x.y) - Math.abs(y.x - y.y))[0];
  return () => ({ categoria: 'military',
    titolo: vince ? titoloNotizia({ k: 'hBattle', v: { r: { t: 'region', id: b.regionId }, a: { t: 'country', id: vince }, b: { t: 'country', id: perde } } }) : dT('tiFight', { r: nomeRegione(b.regionId), a: nomeNazione(A.countryId), b: nomeNazione(D.countryId) }),
    html: p(`<strong>${vince ? F('pWon', { w: C(vince), l: C(perde), r: R(b.regionId), d: esc(giorno(fine, { day: 'numeric', month: 'long' })) }) : F('pAttack', { a: C(A.countryId), b: C(D.countryId), r: R(b.regionId) })}</strong>`, reg?.initialCountry ? F(reg.isCapital ? 'pCap' : 'pCore', { r: R(b.regionId), b: C(reg.initialCountry) }) : '')
      + p(dette([...prima, ...dopo]))
      + capitolo('sHow', p(d.startedAt ? F('pLong', { h: num((fine - d.startedAt) / 3600_000), n: num(d.rounds.length) }) : '', F('pRounds', { a: C(A.countryId), x: num(vinti('attacker')), b: C(D.countryId), y: num(vinti('defender')) }), strette && d.rounds.length > 1 ? F('pTight', { n: num(strette.n), x: num(strette.x), y: num(strette.y) }) : ''),
        p(F('pDmg', { x: compatto(A.damages), y: compatto(D.damages) }), vince && ((vince === A.countryId) === (A.damages < D.damages)) && tot ? esc(dT('pLess')) : ''))
      + capitolo('sWho', lato('a', A.countryId, d.sides.attacker, A.damages), lato('d', D.countryId, d.sides.defender, D.damages), d.contracts.length ? p(F('pMerc', { n: `${num(d.contracts.length)}${d.contractsTruncated ? '+' : ''}`, m: compatto(soldi) })) : '')
      + p(spanEntita('battle', id)) + coda() });
}

// ── Il mercato ─────────────────────────────────────────────────────────
async function suMercato() {
  const [r, f] = await Promise.all([prezzi(), zitto(delGiorno())]);
  if (!r.length) throw new Error('prezzi');
  const su = r.filter((x) => x[2] > 0).length; const giu = r.filter((x) => x[2] < 0).length;
  const merci = (f || []).filter((n) => n.merce).sort((a, b) => b.peso - a.peso); const [primo, ...altri] = merci;
  const sett = r.filter((x) => x[3] != null && Math.abs(x[3]) >= 1).sort((a, b) => b[3] - a[3]);
  const voce = ([k, v, , w]) => F('pPrice', { m: `<strong>${esc(nomeMerce(k))}</strong>`, v: decimali(v, v < 10 ? 3 : 2), p: perc(w) });
  return () => ({ titolo: primo ? titoloNotizia(primo) : dT('tiMarket', { d: oggi() }), categoria: 'economy',
    html: p(primo ? paragrafoGioco(primo) : '', su || giu ? F('pMarket', { n: num(su), m: num(giu) }) : '')
      + altri.slice(0, 5).map((n) => p(paragrafoGioco(n))).join('')
      + capitolo('sUp7', ul(sett.filter((x) => x[3] > 0).slice(0, 6).map(voce))) + capitolo('sDown7', ul(sett.filter((x) => x[3] < 0).reverse().slice(0, 6).map(voce))) + coda() });
}

/**
 * Una stesura intera. @param {'mondo'|'soggetti'|'battaglia'|'mercato'} tipo
 * @returns {Promise<{ titolo: string, html: string, categoria: string, lingua: string }>}
 */
export async function scriviArticolo(tipo, x, lingua) {
  let f;
  if (tipo === 'mondo') { const d = await edizione(); const c = await contesto(d); f = () => articoloEdizione(d, notizie(d, c)); }
  else if (tipo === 'mercato') f = await suMercato();
  else if (tipo === 'battaglia') f = await suBattaglia(x);
  else f = x.length === 2 ? await suDue(x) : await suUno(x[0]);
  return { ...inLingua(lingua, f), lingua };
}
