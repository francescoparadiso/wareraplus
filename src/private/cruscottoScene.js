/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — le prospettive della plancia
   ------------------------------------------------------------------
   Una funzione per carica. Ognuna risponde alla domanda con cui quella
   persona apre la pagina, e per questo ognuna ha una FIGURA diversa in
   cima e non la stessa griglia di numeri con altre etichette:

     stato           la cosa più grave di adesso e sei porte, una per ministero
     difesa          la mappa dei confini: cosa si accende, dove, fra quanto
     economia        il flusso dei soldi: cosa entra nel tesoro e cosa esce
     esteri          il mondo per relazione, con i soldi che si muovono
     interni         i cittadini, uno per uno
     comunicazione   gli articoli, per giorno e per lettori
     impostazioni    accessi e canali Discord
     comando         le battaglie dove portare l'unità
     cittadino       la propria nazione, coi soli dati pubblici

   ⚠️ UN DATO STA IN UNA SEZIONE SOLA (2026-12-27: plancia e «La mia nazione»
   erano due pagine con battaglie, nemici, tesoro e voti ripetuti). Le schede
   del quadro si chiedono per nome con dalQuadro().

   Ogni scena riceve `k` (vedi cruscotto.js) e restituisce
   { figura, testa, sezioni }. Non tiene stato: quello che si sceglie
   (regione, periodo, raggruppamento) sta in `k.st`, i dati arrivano da
   `k.leggi(chiave, fn)` che dà undefined mentre legge e null se non c'è.
   Un dato che manca si dice («non disponibile»), mai uno zero.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { countryAnchor } from '../diplomacy/flowGeometry.js';
import { crT } from './i18nCruscotto.js';
import { nzT } from './i18nNazione.js';
import { pvT } from './i18n.js';
import { leggiAttivazioni } from './api.js';
import { nomeNazione, nomeRegione } from './battles.js';
import { sezPetrolio } from './petrolio.js';
import {
  el, con, legame, num, compatto, conSegno, percento, giorno, quando, relativo,
  bandiera, paese, persona, segnoDifesa, sezione, vuoto, tabella, barre, legenda, scelta, svg, tela, linea, colonne,
} from './pezzi.js';

const G = 86400_000;
const H = 3600_000;

// ═══════════════════════════════════════════════════════════════════
//  In comune
// ═══════════════════════════════════════════════════════════════════

/** Il rapporto con chi possiede una regione. Stessa regola del server
 *  (server/plusApi/confini.js: relazione): alleato = stessa `allianceId`, mai
 *  il campo `allies`, che è un fossile. */
function relazione(cid, owner) {
  if (owner === cid) return 'nostra';
  const noi = state.nationMap?.get(cid); const loro = state.nationMap?.get(owner);
  if (!noi || !loro) return 'neutrale';
  if (noi.enemy === owner) return 'nemico_giurato';
  if ((noi.warsWith || []).includes(owner)) return 'guerra';
  if (noi.allianceId && loro.allianceId === noi.allianceId) return 'alleato';
  if ((noi.defensivePacts || []).includes(owner)) return 'patto';
  const nap = Date.parse(noi.nonAggressionUntil?.[owner] || '');
  return Number.isFinite(nap) && nap > Date.now() ? 'nap' : 'neutrale';
}
const OSTILE = new Set(['guerra', 'nemico_giurato']);
const AMICO = new Set(['alleato', 'patto', 'nap', 'nostra']);
const tono = (rel) => (rel === 'nostra' ? 'nostra' : OSTILE.has(rel) ? 'ostile' : AMICO.has(rel) ? 'amica' : 'neutra');
const TINTA = { nostra: ['--pv-accent', 0.42], ostile: ['--ins-war', 0.42], amica: ['--cr-amica', 0.26] };

function tintaRelazioni(cid) {
  const visti = new Map();
  return (id, owner) => {
    if (!visti.has(owner)) visti.set(owner, tono(relazione(cid, owner)));
    const t = TINTA[visti.get(owner)];
    return t ? { colore: t[0], forza: t[1] } : null;
  };
}
const regioniDi = (cid) => (state.baseGeoJSON?.features || []).filter((f) => f.properties?.countryId === cid).map((f) => f.properties.regionId);
const nomeDifesa = (tipo, livello) => `${crT(tipo === 'bunker' ? 'lgBunker' : 'lgBase')}${livello ? ` ${livello}` : ''}`;
const segnoRelazione = (rel) => (rel === 'nostra' ? el('span', 'wp-cr-rel nostra', crT('lgOurs')) : el('span', `wp-cr-rel ${tono(rel)}`, nzT(`rel_${rel}`)));
const attesa = (v) => vuoto(v === undefined ? crT('loading') : crT('noData'));

/** Titolo e frase in cima. */
const frase = (titolo, sotto) => [el('h2', 'wp-cr-frase', titolo), sotto && el('p', 'wp-cr-sotto', sotto)];

function sezTesoro(k, H0 = 220) {
  const g = k.leggi(`tesoro:${k.cid}`, async () => (await import('../nations/api.js')).fetchTreasury(k.cid));
  if (!g) return sezione('tesoro', crT('sTreasury'), attesa(g));
  const serie = g.slice(-90).map(([d, v]) => ({ t: Date.parse(`${d}T00:05:00Z`), v: Number(v) })).filter((p) => Number.isFinite(p.v));
  if (serie.length < 2) return sezione('tesoro', crT('sTreasury'), attesa(null));
  return sezione('tesoro', crT('sTreasury'), linea(serie, { nome: crT('flTreasury'), H: H0 }));
}

function sezVoti(k) {
  const voci = [];
  const e = k.d?.elezioni;
  const riga = (nome, quandoTx, vivo, clic) => {
    const r = con(el(clic ? 'button' : 'div', `wp-cr-voce${vivo ? ' viva' : ''}`), el('span', null, nome), el('span', 'wp-cr-voce-q', quandoTx));
    if (clic) { r.type = 'button'; r.addEventListener('click', clic); }
    return r;
  };
  const elez = k.d ? null : k.leggi(`elez:${k.cid}`, async () => (await import('../diplomacy/cacheClient.js')).fetchOpenElectionsViaCache());
  for (const x of (elez || []).filter?.((y) => (y.countryId || y.country) === k.cid) || []) {
    voci.push(riga(crT(String(x.type).startsWith('congress') ? 'vCong' : 'vPres'), crT('now'), true, () => k.politica()));
  }
  for (const x of e?.inCorso || []) voci.push(riga(crT(x.tipo === 'president' ? 'vPres' : 'vCong'), crT('voteOpen', { when: quando(x.fine) }), true, () => k.politica()));
  if (e?.prossime?.presidente) voci.push(riga(crT('vPres'), relativo(e.prossime.presidente)));
  if (e?.prossime?.congresso) voci.push(riga(crT('vCong'), relativo(e.prossime.congresso)));
  const v = k.votazioni();
  for (const x of (v?.votazioni || []).slice(0, 5)) {
    const viva = x.stato === 'aperta';
    voci.push(riga(x.titolo, viva ? crT('voteOpen', { when: quando(x.chiude) }) : `${crT('voteDone')}, ${giorno(x.chiude)}`, viva, () => k.politica(true)));
  }
  return sezione('voti', crT('sVotes'), voci.length ? con(el('div', 'wp-cr-voci'), ...voci) : v ? vuoto(crT('votesNone')) : attesa(v));
}

function sezBattaglie(k) {
  const lista = k.d?.battaglie || [];
  if (!lista.length) return sezione('battaglie', crT('sBattles'), vuoto(crT('brNoBattles')));
  const box = el('div', 'wp-cr-btl-lista');
  for (const b of lista) {
    const max = Math.max(1, b.dannoRound?.noi || 0, b.dannoRound?.loro || 0);
    const lato = (chi, id, d, p) => {
      const barra = el('i'); barra.style.width = `${((d || 0) / max) * 100}%`;
      return con(el('div', `wp-cr-lato ${chi}`), paese(id), con(el('div', 'wp-cr-barra-pista'), barra), el('strong', null, num(p ?? 0)), el('span', 'wp-cr-lato-d', compatto(d || 0)));
    };
    const r = con(el('div', 'wp-cr-btl'),
      con(el('div', 'wp-cr-btl-testa'),
        k.mappaViva ? legame(b.regione, () => k.scegli(b.regioneId), 'wp-cr-btl-nome') : el('strong', 'wp-cr-btl-nome', b.regione),
        el('span', 'wp-cr-nota', crT('roundsN', { a: b.round?.noi ?? 0, b: b.round?.loro ?? 0, n: b.round?.perVincere ?? 2 }))),
      lato('noi', k.cid, b.dannoRound?.noi, b.punti?.noi), lato('loro', b.avversario, b.dannoRound?.loro, b.punti?.loro));
    box.appendChild(r);
  }
  return sezione('battaglie', crT('sBattles'), box);
}

/** Una scheda del quadro (nazione.js) vestita da sezione della pagina: stesso
 *  titolo delle altre, quindi si chiude e si sposta come loro. Il titolo tolto
 *  resta scritto sul nodo, perché alcune schede sopravvivono ai ridisegni. */
function dalQuadro(k, nome, larga = false) {
  const n = k.scheda(nome);
  if (!n) return null;
  const h = n.querySelector('.wp-pv-h2');
  if (h) { n.dataset.titolo = h.textContent; h.remove(); }
  return sezione(`q-${nome}`, n.dataset.titolo || nome, n, { larga });
}

// ═══════════════════════════════════════════════════════════════════
//  Difesa — e la mappa che condivide con «Tutto»
// ═══════════════════════════════════════════════════════════════════

/** Tutto quello che la mappa dei confini sa, per regione. */
function teatro(k) {
  const c = k.d?.confini || {};
  const alleanza = k.st.ambito === 'alleanza';
  const att = alleanza ? k.leggi(`att:${k.cid}`, () => leggiAttivazioni(k.lente())) : null;
  const per = new Map();
  const di = (id, base) => { if (!per.has(id)) per.set(id, { id, difese: [], ...base }); return per.get(id); };

  for (const [lista, nostra] of [[c.proprie || [], true], [c.confinanti || [], false]]) {
    for (const r of lista) {
      const reg = di(r.id, { nome: r.nome, ownerId: nostra ? k.cid : r.ownerId, rel: nostra ? 'nostra' : r.relazione, confinaCon: r.confinaCon || [] });
      for (const tipo of ['bunker', 'base']) {
        const x = r.difese?.[tipo];
        if (x?.livello) reg.difese.push({ tipo, livello: x.livello, stato: x.stato, dal: x.dal, attivoDal: x.attivoDal });
      }
    }
  }
  if (att) {
    for (const [lista, stato] of [[att.inCorso, 'pending'], [att.attive, 'active']]) {
      for (const x of lista) {
        if (per.has(x.regionId) && !per.get(x.regionId).soloAlleanza) continue;   // già letta, e meglio, dal quadro
        const reg = di(x.regionId, { nome: x.nome, ownerId: x.ownerId, rel: x.relazione, confinaCon: [], tocca: x.tocca, soloAlleanza: true });
        reg.difese.push({ tipo: x.tipo, livello: x.livello, stato, dal: x.dal, attivoDal: x.attivoDal });
      }
    }
  }
  for (const b of k.d?.battaglie || []) {
    if (b.regioneId) di(b.regioneId, { nome: b.regione, ownerId: null, rel: b.lato === 'defender' ? 'nostra' : 'guerra', confinaCon: [] }).battaglia = b;
  }

  const accensioni = [];
  for (const r of per.values()) for (const x of r.difese) if (x.stato === 'pending') accensioni.push({ ...x, regione: r });
  accensioni.sort((a, b) => (a.attivoDal || 0) - (b.attivoDal || 0));
  const eventi = (att?.eventi || c.eventi || []).map((e) => ({ ...e, relazione: e.relazione || relazione(k.cid, e.ownerId) }));
  return { per, accensioni, eventi, dal: att?.dal || c.sorvegliateDal, pendingOre: c.pendingOre || 12, attesa: alleanza && att === undefined, assente: alleanza && att === null };
}

const frazione = (x, ore) => Math.max(0.02, Math.min(1, 1 - (x.attivoDal - Date.now()) / (ore * H)));
const restano = (ms) => { const m = Math.max(0, Math.round((ms - Date.now()) / 60000)); return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}` : `${m} min`; };

function segniTeatro(k, t) {
  const segni = [];
  for (const r of t.per.values()) {
    const vive = r.difese.filter((x) => x.stato === 'pending' || x.stato === 'active' || (k.st.spente && x.stato === 'disabled'));
    if (!vive.length && !r.battaglia) continue;
    const righe = vive.map((x) => `${nomeDifesa(x.tipo, x.livello)}\t${x.stato === 'pending' ? restano(x.attivoDal) : nzT(x.stato === 'active' ? 'df_active' : 'df_disabled')}`);
    if (r.battaglia) righe.unshift(`${crT('lgBattle')}\t${num(r.battaglia.punti?.noi)} : ${num(r.battaglia.punti?.loro)}`);
    segni.push({
      regionId: r.id, nome: `${r.nome}: ${righe.map((x) => x.replace('\t', ' ')).join(', ')}`,
      tip: `${r.nome}\n${righe.join('\n')}`,
      pezzi: () => [
        ...(r.battaglia ? [segnoBattaglia(r.battaglia)] : []),
        ...vive.map((x) => {
          const s = el('span', `wp-cr-difesa ${tono(r.rel)} ${x.stato}`);
          if (x.stato === 'pending') s.style.setProperty('--p', frazione(x, t.pendingOre).toFixed(3));
          return con(s, segnoDifesa(x.tipo), x.stato === 'pending' ? el('b', null, restano(x.attivoDal)) : null);
        }),
      ],
    });
  }
  return segni;
}

/** L'anello di una battaglia: la fetta è la nostra parte del danno del round. */
function segnoBattaglia(b) {
  const noi = b.dannoRound?.noi || 0; const loro = b.dannoRound?.loro || 0;
  const s = el('span', 'wp-cr-segno-btl');
  s.style.setProperty('--p', (noi + loro ? noi / (noi + loro) : 0.5).toFixed(3));
  return s;
}

function mappaTeatro(k, t) {
  const proprie = new Set(regioniDi(k.cid));
  const alleanza = k.st.ambito === 'alleanza';
  const vicine = (k.d?.confini?.confinanti || []).map((r) => r.id);
  return k.mappa({
    tinta: tintaRelazioni(k.cid), proprie, segni: segniTeatro(k, t), archi: [], scelta: k.st.regione,
    fuoco: alleanza ? [...t.per.values()].filter((r) => r.soloAlleanza || proprie.has(r.id)).map((r) => r.id) : [...proprie, ...vicine],
  });
}

function dettaglioRegione(k, t) {
  const id = k.st.regione;
  const f = (state.baseGeoJSON?.features || []).find((x) => x.properties?.regionId === id)?.properties;
  const owner = t.per.get(id)?.ownerId || f?.countryId;
  const r = t.per.get(id) || { nome: nomeRegione(id), difese: [], confinaCon: [] };
  const rel = relazione(k.cid, owner);
  const box = el('div', 'wp-cr-regione');
  const chiudi = legame('×', () => k.scegli(null), 'wp-cr-x');
  chiudi.setAttribute('aria-label', pvT('cancel'));
  con(box, con(el('div', 'wp-cr-regione-testa'), el('h2', 'wp-cr-frase', r.nome || nomeRegione(id) || '?'), chiudi),
    con(el('p', 'wp-cr-regione-chi'), paese(owner), segnoRelazione(rel)));
  const voci = r.difese.map((x) => con(el('div', `wp-cr-regione-difesa ${x.stato}`), segnoDifesa(x.tipo), el('span', null, nomeDifesa(x.tipo, x.livello)),
    el('strong', null, x.stato === 'pending' ? restano(x.attivoDal) : nzT(x.stato === 'active' ? 'df_active' : 'df_disabled')),
    el('span', 'wp-cr-nota', x.stato === 'pending' ? quando(x.attivoDal) : x.dal ? relativo(x.dal) : '')));
  con(box, ...voci);
  if (r.confinaCon?.length) box.appendChild(el('p', 'wp-cr-nota', crT('borders', { r: r.confinaCon.join(', ') })));
  if (r.tocca?.length) box.appendChild(el('p', 'wp-cr-nota', crT('borders', { r: r.tocca.map(nomeNazione).filter(Boolean).join(', ') })));
  if (r.battaglia) box.appendChild(el('p', 'wp-cr-sotto', crT('brBattle', { r: r.nome, a: num(r.battaglia.punti?.noi), b: num(r.battaglia.punti?.loro) })));
  for (const e of t.eventi.filter((x) => x.regionId === id).slice(0, 4)) {
    box.appendChild(el('p', 'wp-cr-nota', `${nomeDifesa(e.tipo, e.livelloA)} ${nzT(`ev_${e.evento}`)}, ${relativo(e.at)}`));
  }
  return box;
}

/* Due domande, due figure (2026-12-27). Prima stavano sulla stessa riga, un
   segno per evento: con l'alleanza sono ~70 cambi al giorno e veniva un
   tappeto di scudi.
     · cosa si accende, e fra quanto: pochi segni, ognuno col suo nome;
     · chi si sta armando: accensioni per nazione e per giorno, in numeri. */

const PESO_REL = { ostile: 0, neutra: 1, amica: 2, nostra: 3 };
const ICONA = { bunker: 'M6 .5 11 2.500v3.700C11 9.200 8.800 11 6 12 3.200 11 1 9.200 1 6.200V2.500z', base: 'M6 .5 11.500 7H8.500v4.500h-5V7H.5z' };

/** Le prossime dodici ore: ogni accensione al suo minuto, col nome della
 *  regione. I nomi che si toccherebbero scendono di una riga. */
function prossime(k, t) {
  const fine = t.pendingOre * H; const RIGA = 26; const SOTTO = 26;
  const disponi = (W) => {
    const ora = Date.now(); const corsie = [];
    const x = (ms) => 8 + (Math.max(0, Math.min(fine, ms - ora)) / fine) * (W - 24);
    const voci = t.accensioni.map((a) => {
      const nome = `${a.regione.nome}, ${restano(a.attivoDal)}`;
      const largo = 26 + nome.length * 7.3; const px = x(a.attivoDal);
      const aSinistra = px + largo > W;
      const da = aSinistra ? Math.max(0, px - largo + 12) : px; const fino = da + largo;
      let c = corsie.findIndex((l) => l.every(([p, q]) => fino + 8 < p || da > q + 8));
      if (c < 0) c = corsie.push([]) - 1;
      corsie[c].push([da, fino]);
      return { a, nome, px, aSinistra, c };
    });
    return { ora, x, voci, base: corsie.length * RIGA + 8 };
  };
  return tela((W) => disponi(W).base + SOTTO, (s, W) => {
    const { ora, x, voci, base } = disponi(W);
    const passo = (W < 600 ? 4 : 2) * H;
    svg('rect', { x: 0, y: 0, width: W, height: base, class: 'wp-cr-futuro' }, s);
    const primo = new Date(ora); primo.setMinutes(0, 0, 0);
    for (let ms = primo.getTime() + H; ms < ora + fine; ms += H) {
      if (new Date(ms).getHours() * H % passo || ms - ora < passo * 0.45) continue;
      svg('line', { x1: x(ms), x2: x(ms), y1: 0, y2: base, class: 'wp-cr-asse' }, s);
      svg('text', { x: Math.min(W - 18, x(ms)), y: base + 18, class: 'wp-cr-tacca', 'text-anchor': 'middle' }, s, new Date(ms).toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' }));
    }
    svg('line', { x1: 1, x2: 1, y1: 0, y2: base, class: 'wp-cr-ora' }, s);
    svg('text', { x: 0, y: base + 18, class: 'wp-cr-tacca wp-cr-ora-t' }, s, crT('now'));
    for (const { a, nome, px, aSinistra, c } of voci) {
      const tip = `${a.regione.nome}, ${nomeNazione(a.regione.ownerId) || '?'}\n${nomeDifesa(a.tipo, a.livello)}\t${restano(a.attivoDal)}\n${quando(a.attivoDal)}`;
      const g = svg('g', { transform: `translate(${px.toFixed(1)} ${c * RIGA + 11})`, class: `wp-cr-ev ${tono(a.regione.rel)}${a.regione.id === k.st.regione ? ' scelto' : ''}`, 'data-tip': tip, tabindex: 0, role: 'button', 'aria-label': tip.replace(/[\n\t]/g, ' ') }, s);
      const largo = nome.length * 7.3 + 22;
      svg('rect', { x: aSinistra ? -largo : -8, y: -4, width: largo + 12, height: RIGA - 4, fill: 'transparent' }, g);
      svg('path', { d: ICONA[a.tipo] || ICONA.base, transform: 'translate(-6 0)' }, g);
      svg('text', { x: aSinistra ? -12 : 12, y: 11, class: 'wp-cr-ev-t', 'text-anchor': aSinistra ? 'end' : 'start' }, g, nome);
      const vai = () => k.scegli(a.regione.id, true);
      g.addEventListener('click', vai);
      g.addEventListener('keydown', (e) => { if (e.key === 'Enter') vai(); });
    }
  }, crT('nxTitle', { h: t.pendingOre }));
}

/** Chi si sta armando: una riga per nazione (prima chi ci è ostile), una
 *  casella per giorno col numero di accensioni avviate. La casella apre
 *  l'elenco. I giorni prima della sorveglianza sono tratteggiati: lì nessuno
 *  guardava, che è diverso da «niente». */
function calendario(k, t) {
  const quanti = window.innerWidth < 640 ? 7 : 14;
  const giorni = Array.from({ length: quanti }, (_, i) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (quanti - 1 - i)); return d.getTime(); });
  const indice = (at) => { for (let i = quanti - 1; i >= 0; i -= 1) if (at >= giorni[i]) return i; return -1; };
  const righe = new Map();
  for (const e of t.eventi) {
    const i = indice(e.at);
    if (i < 0 || e.evento !== 'attivazione') continue;
    const r = righe.get(e.ownerId) || { id: e.ownerId, rel: e.relazione, n: Array(quanti).fill(0), tot: 0 };
    r.n[i] += 1; r.tot += 1; righe.set(e.ownerId, r);
  }
  if (!righe.size) return vuoto(t.dal ? crT('stripEmpty', { when: giorno(t.dal) }) : crT('noData'));
  const tutte = [...righe.values()].sort((a, b) => PESO_REL[tono(a.rel)] - PESO_REL[tono(b.rel)] || b.tot - a.tot);
  const viste = k.st.calTutte ? tutte : tutte.slice(0, 8);
  const max = Math.max(...tutte.flatMap((r) => r.n));
  const sel = k.st.cal || null;                 // { id, i }: i null = tutti i giorni
  const scegli = (id, i) => k.cambia({ cal: sel && sel.id === id && sel.g === (i == null ? null : giorni[i]) ? null : { id, g: i == null ? null : giorni[i] } });

  const tab = el('table', 'wp-cr-cal');
  const testa = el('tr');
  testa.appendChild(el('th', null, crT('cNation')));
  giorni.forEach((g, i) => {
    const d = new Date(g); const th = el('th', 'g', quanti > 7 && (i === 0 || d.getDate() === 1) ? giorno(g) : String(d.getDate()));
    if (i === quanti - 1) th.classList.add('oggi');
    testa.appendChild(th);
  });
  testa.appendChild(el('th', 'g', crT('hsTot')));
  const corpo = el('tbody');
  const riga = (r, nome) => {
    const tr = el('tr', r.id ? tono(r.rel) : 'tutte');
    tr.appendChild(con(el('td'), nome));
    r.n.forEach((n, i) => {
      const ignoto = t.dal && giorni[i] + G <= t.dal;
      const td = el('td', `g${ignoto ? ' ignoto' : ''}`);
      if (n && r.id) {
        const b = el('button', `wp-cr-cal-c${sel?.id === r.id && sel.g === giorni[i] ? ' scelta' : ''}`, String(n));
        b.type = 'button';
        b.style.setProperty('--q', `${Math.round(20 + 60 * (n / max))}%`);
        b.dataset.tip = `${nomeNazione(r.id) || '?'}\n${giorno(giorni[i])}\t${n}`;
        b.setAttribute('aria-label', `${nomeNazione(r.id) || '?'}, ${giorno(giorni[i])}: ${n}`);
        b.addEventListener('click', () => scegli(r.id, i));
        td.appendChild(b);
      } else if (n) td.textContent = String(n);
      tr.appendChild(td);
    });
    tr.appendChild(el('td', 'g tot', String(r.tot)));
    corpo.appendChild(tr);
  };
  for (const r of viste) riga(r, con(legame('', () => scegli(r.id, null), 'wp-cr-cal-n'), paese(r.id), r.rel === 'nostra' ? null : segnoRelazione(r.rel)));
  if (tutte.length > 1) riga({ id: null, n: giorni.map((_, i) => tutte.reduce((s, r) => s + r.n[i], 0)), tot: tutte.reduce((s, r) => s + r.tot, 0) }, crT('hsSum', { n: tutte.length }));
  const scorri = con(el('div', 'wp-cr-tab-scorri'), con(tab, con(el('thead'), testa), corpo));
  // Righe tagliate alle prime otto e una riga di somma: niente ordinamento.
  scorri.dataset.nosort = '';
  const fuori = [scorri];
  if (tutte.length > 8) fuori.push(legame(crT(k.st.calTutte ? 'hsLess' : 'hsAll', { n: tutte.length }), () => k.cambia({ calTutte: !k.st.calTutte })));
  if (sel) {
    // Dal numero, proprio quelle accensioni; dal nome, ogni cambio della nazione.
    const ev = t.eventi.filter((e) => e.ownerId === sel.id && indice(e.at) >= 0 && (sel.g == null || (e.evento === 'attivazione' && giorni[indice(e.at)] === sel.g))).sort((a, b) => b.at - a.at);
    if (ev.length) {
      const chiudi = legame('×', () => k.cambia({ cal: null }), 'wp-cr-x'); chiudi.setAttribute('aria-label', pvT('cancel'));
      fuori.push(con(el('div', 'wp-cr-cal-det'),
        con(el('div', 'wp-cr-cal-det-t'), con(el('strong'), paese(sel.id)), el('span', 'wp-cr-nota', sel.g == null ? '' : giorno(sel.g)), chiudi),
        tabella([[crT('cWork')], [crT('sRegions')], [crT('hsWhat')], [crT('hsWhen'), 1]], ev.slice(0, 60).map((e) => [
          con(el('span', 'wp-cr-paese'), segnoDifesa(e.tipo), el('span', null, nomeDifesa(e.tipo, e.livelloA))), e.regionNome || nomeRegione(e.regionId) || '?',
          nzT(`ev_${e.evento}`), { v: e.at, n: quando(e.at) }]), { onRiga: (i) => k.scegli(ev[i].regionId, true) })));
    }
  }
  return con(el('div', 'wp-cr-cal-box'), ...fuori);
}

function striscia(k, t) {
  const titolo = (testo, sec) => { const h = el('h3', 'wp-cr-h3', testo); h.dataset.sec = sec; return h; };
  return con(el('div', 'wp-cr-striscia'),
    con(el('section', 'wp-cr-sez'), titolo(crT('nxTitle', { h: t.pendingOre }), 'prossime'),
      t.accensioni.length ? prossime(k, t) : vuoto(t.attesa ? crT('loading') : t.assente ? crT('noData') : crT('pendingNone'))),
    con(el('section', 'wp-cr-sez'), titolo(crT('hsTitle'), 'calendario'), el('p', 'wp-cr-nota', crT('hsNote')),
      t.attesa ? vuoto(crT('loading')) : calendario(k, t)));
}

function testaDifesa(k, t) {
  if (k.st.regione) return [dettaglioRegione(k, t)];
  if (k.st.ambito === 'alleanza' && !t.attesa) {
    // Il server non ha (ancora) le costruzioni dell'alleanza: lo si dice, o il
    // pulsante sembra rotto (la mappa resta sui nostri confini).
    if (t.assente) return frase(crT('brAllyNone'), crT('brAllyNoneSub'));
    const ostili = t.accensioni.filter((x) => !AMICO.has(x.regione.rel)).length;
    if (!t.accensioni.length) return frase(crT('brAllyQuiet'), '');
    return frase(crT('brAllyN', { n: t.accensioni.length, when: relativo(t.accensioni[0].attivoDal) }), crT('brAllySplit', { a: ostili, b: t.accensioni.length - ostili }));
  }
  const minacce = t.accensioni.filter((x) => !AMICO.has(x.regione.rel));
  const prima = minacce[0];
  const titolo = !prima ? crT('brQuiet')
    : minacce.length === 1 ? crT('brPending1', { what: nomeDifesa(prima.tipo, prima.livello), r: prima.regione.nome, when: relativo(prima.attivoDal) })
      : crT('brPendingN', { n: minacce.length, when: relativo(prima.attivoDal) });
  const b = (k.d.battaglie || [])[0];
  const sotto = b ? crT('brBattle', { r: b.regione, a: num(b.punti?.noi), b: num(b.punti?.loro) }) : crT('brNoBattles');
  return frase(titolo, sotto);
}

function comandiMappa(k) {
  const spente = el('label', 'wp-cr-spunta');
  const c = el('input'); c.type = 'checkbox'; c.checked = Boolean(k.st.spente);
  c.addEventListener('change', () => k.cambia({ spente: c.checked }));
  con(spente, c, el('span', null, crT('showOff')));
  return con(el('div', 'wp-cr-comandi'),
    scelta([['nostri', crT('scopeOurs')], ['alleanza', crT('scopeAlly')]], k.st.ambito || 'nostri', (v) => k.cambia({ ambito: v, regione: null })), spente);
}
const legendaMappa = () => legenda([
  ['nostra', crT('lgOurs')], ['ostile', crT('lgHostile')], ['amica', crT('lgFriend')], ['neutra', crT('lgNeutral')],
  [segnoDifesa('bunker'), crT('lgBunker')], [segnoDifesa('base'), crT('lgBase')],
]);

export function difesa(k) {
  const t = teatro(k);
  return {
    figura: mappaTeatro(k, t), testa: [...testaDifesa(k, t), comandiMappa(k), legendaMappa()], sotto: striscia(k, t),
    sezioni: [
      dalQuadro(k, 'allarmi', true), dalQuadro(k, 'nemici', true), sezBattaglie(k), dalQuadro(k, 'guerra'),
      dalQuadro(k, 'militari', true), dalQuadro(k, 'forza', true), dalQuadro(k, 'regioni', true), dalQuadro(k, 'unita'),
    ],
  };
}

// ═══════════════════════════════════════════════════════════════════
//  Economia
// ═══════════════════════════════════════════════════════════════════

/** Le voci del flusso in `gg` giorni. Tasse e sviluppo sono il ritmo di
 *  ADESSO riportato sul periodo (il gioco non ne tiene lo storico): la nota
 *  sotto la figura lo dice, e dice quanto non torna. */
function vociFlusso(k, gg) {
  const da = Date.now() - gg * G;
  const don = k.leggi(`don:${k.cid}`, async () => (await import('../nations/api.js')).fetchDonations(k.cid, 30));
  const tes = k.leggi(`tesoro:${k.cid}`, async () => (await import('../nations/api.js')).fetchTreasury(k.cid));
  const bon = k.leggi('bonifici', async () => (await import('../battles/moneyTransfers.js')).fetchMoneyTransfers());
  if (don === undefined || tes === undefined || bon === undefined) return undefined;
  const giornoDa = new Date(da).toISOString().slice(0, 10);
  const somma = (righe, i) => righe.reduce((s, r) => s + (Number(r[i]) || 0), 0);
  const tr = (bon?.transfers || []).filter((x) => x.at >= da);
  const spese = (k.d.guerra?.spese?.giorni || []).slice(-gg);
  const ultimi = tes ? tes.slice(-(gg + 1)) : [];
  return {
    entra: [
      ['flIncome', (k.d.paese.rendita?.total || 0) * 24 * gg],
      ['flDonations', don ? somma(don.daily.filter((r) => r[0] > giornoDa), 1) : null],
      ['flAid', bon ? tr.filter((x) => x.to === k.cid).reduce((s, x) => s + x.money, 0) : null],
    ],
    esce: [
      ['bounties', spese.reduce((s, g) => s + (g.taglie || 0), 0)],
      ['contracts', spese.reduce((s, g) => s + (g.contratti || 0), 0)],
      ['flAidOut', bon ? tr.filter((x) => x.from === k.cid).reduce((s, x) => s + x.money, 0) : null],
    ],
    delta: ultimi.length > 1 ? k.d.paese.tesoro - Number(ultimi[0][1]) : null,
    donatori: don?.treasury?.donors ?? null,
  };
}

/** Il flusso: nastri che entrano nel tesoro da sinistra ed escono a destra,
 *  spessi quanto i soldi. Sotto i 640px i nastri non hanno spazio per i nomi:
 *  li sostituiscono due elenchi di barre con gli stessi numeri. */
function flusso(k, f, gg) {
  const tot = (l) => l.reduce((s, [, v]) => s + (v || 0), 0);
  const maxT = Math.max(1, tot(f.entra), tot(f.esce));
  const box = el('div', 'wp-cr-flusso');
  const alto = 380;
  box.append(tela(alto, (s, W) => {
    if (W < 640) return;
    const sp = 14; const util = alto - 40 - sp * 2; const sc = util / maxT;
    const bx = W / 2; const bw = 14; const nx = 190;
    const colonna = (lista, x, verso) => {
      const h = lista.map(([, v]) => Math.max(v ? 3 : 1, (v || 0) * sc));
      const totH = h.reduce((a, b) => a + b, 0);
      // Una voce sottile ha comunque il posto per il suo nome.
      const posto = h.map((x) => Math.max(x, 40));
      let y = Math.max(0, (alto - posto.reduce((a, b) => a + b, 0) - sp * (lista.length - 1)) / 2);
      let yc = (alto - totH) / 2;
      lista.forEach(([nome, v], i) => {
        const x0 = verso > 0 ? nx : bx + bw / 2; const x1 = verso > 0 ? bx - bw / 2 : W - nx;
        const yy = y + (posto[i] - h[i]) / 2;
        const a = verso > 0 ? yy : yc; const b = verso > 0 ? yc : yy; const m = (x0 + x1) / 2;
        if (v) {
          svg('path', {
            d: `M${x0} ${a}C${m} ${a} ${m} ${b} ${x1} ${b}V${b + h[i]}C${m} ${b + h[i]} ${m} ${a + h[i]} ${x0} ${a + h[i]}Z`,
            class: `wp-cr-nastro ${verso > 0 ? 'entra' : 'esce'} n${i}`, 'data-tip': `${crT(nome)}\n${num(v)}\n${percento(v / tot(lista))}`,
          }, s);
        }
        const tx = verso > 0 ? nx - 14 : W - nx + 14; const an = verso > 0 ? 'end' : 'start'; const cy = yy + h[i] / 2;
        svg('text', { x: tx, y: cy - 2, 'text-anchor': an, class: 'wp-cr-flusso-n' }, s, v == null ? '—' : compatto(v));
        svg('text', { x: tx, y: cy + 15, 'text-anchor': an, class: 'wp-cr-flusso-t' }, s, crT(nome));
        y += posto[i] + sp; yc += h[i];
      });
      return totH;
    };
    const a = colonna(f.entra, 0, 1); const b = colonna(f.esce, 0, -1);
    const hh = Math.max(a, b, 60);
    svg('rect', { x: bx - bw / 2, y: (alto - hh) / 2 - 8, width: bw, height: hh + 16, rx: 7, class: 'wp-cr-tesoro' }, s);
  }, crT('flTreasury')));
  const elenco = (titolo, lista, cls) => con(el('div', `wp-cr-flusso-lista ${cls}`), el('div', 'wp-cr-h4', `${titolo} ${compatto(tot(lista))}`), barre(lista.map(([n, v]) => ({ chi: crT(n), v: v || 0 }))));
  box.append(con(el('div', 'wp-cr-flusso-stretto'), elenco(crT('flIn'), f.entra, 'entra'), elenco(crT('flOut'), f.esce, 'esce')));
  const saldo = tot(f.entra) - tot(f.esce);
  box.append(el('p', 'wp-cr-nota', f.delta == null ? crT('flNoteNo') : crT('flNote', { d: conSegno(f.delta), s: conSegno(saldo), n: gg })));
  return box;
}

export function economia(k) {
  const gg = k.st.giorni || 14;
  const f = vociFlusso(k, gg);
  const don = k.leggi(`don:${k.cid}`, async () => (await import('../nations/api.js')).fetchDonations(k.cid, 30));
  const chi = k.leggi(`top:${k.cid}`, () => k.cache(`/top-donors?country=${k.cid}&days=30&limit=20`));
  const conf = k.leggi('donPaesi', async () => (await import('../nations/api.js')).fetchDonationsByCountry(30));
  const totE = f ? f.entra.reduce((s, [, v]) => s + (v || 0), 0) : 0;

  const sez = [dalQuadro(k, 'economia', true), sezTesoro(k), sezPetrolio(k)];
  if (don) {
    const giorni = don.daily.map((r) => ({ t: Date.parse(`${r[0]}T12:00:00Z`), parti: [r[1] || 0, r[2] || 0] }));
    sez.push(sezione('donazioni', crT('sDonations'), [colonne(giorni, { nomi: [crT('toTreasury'), crT('toUnits')], H: 220 }), legenda([['serie-0', crT('toTreasury')], ['serie-1', crT('toUnits')]])]));
  } else sez.push(sezione('donazioni', crT('sDonations'), attesa(don)));

  if (chi?.top?.length) {
    sez.push(sezione('donatori', crT('sDonors'), barre(chi.top.slice(0, 12).map(([u, t, m, n, at]) => ({
      chi: persona(chi.users?.[u]?.[1], chi.users?.[u]?.[0]), v: t + m, parti: [t, m],
      tip: `${chi.users?.[u]?.[0] || '?'}\n${crT('toTreasury')}\t${num(t)}\n${crT('toUnits')}\t${num(m)}\n${relativo(at)}`,
    }))), { nota: crT('donorsN', { n: num(chi.donors) }) }));
  } else sez.push(sezione('donatori', crT('sDonors'), attesa(chi === undefined ? undefined : null)));
  if (don?.byMu?.length) sez.push(sezione('unita', crT('sUnitsRec'), barre(don.byMu.slice(0, 12).map((m) => ({ chi: m.name || '?', v: m.money, tip: `${m.name}\n${num(m.money)}\n${crT('donorsN', { n: num(m.donors) })}`, clic: () => k.unita(m.id) })))));

  if (conf?.countries) {
    const righe = conf.countries.map(([id, t, u]) => ({ id, att: Number(state.nationMap?.get(id)?.rankings?.countryActivePopulation?.value) || 0, tot: (t || 0) + (u || 0) }))
      .filter((r) => r.att >= 50 && nomeNazione(r.id)).map((r) => ({ ...r, v: r.tot / r.att })).sort((a, b) => b.v - a.v);
    const io = righe.findIndex((r) => r.id === k.cid);
    const mostra = righe.slice(0, 8);
    if (io >= 8) mostra.push(righe[io]);
    if (righe.length) {
      sez.push(sezione('confronto', crT('sCompare'), barre(mostra.map((r) => ({ chi: paese(r.id), v: r.v, noi: r.id === k.cid, tip: `${nomeNazione(r.id)}\n${num(r.tot)}\n${crT('cActive')}\t${num(r.att)}` })), { formato: (v) => compatto(v) }),
        { nota: io >= 0 ? crT('rankOf', { r: io + 1, n: righe.length }) : null }));
    }
  }
  sez.push(sezPartner(k), dalQuadro(k, 'bonifici'), dalQuadro(k, 'estero', true));

  const p = f?.entra[1][1] != null && totE ? percento(f.entra[1][1] / totE) : null;
  return {
    figura: f ? flusso(k, f, gg) : f === undefined ? vuoto(crT('loading')) : attesa(null), tipo: 'flusso',
    testa: [
      ...frase(f?.delta != null ? crT('brTreasury', { v: compatto(k.d.paese.tesoro), d: conSegno(f.delta), n: gg }) : `${crT('flTreasury')} ${compatto(k.d.paese.tesoro)}`,
        p && chi?.donors ? crT('brDonors', { p, n: num(chi.donors) }) : null),
      scelta([[7, crT('days', { n: 7 })], [14, crT('days', { n: 14 })]], gg, (v) => k.cambia({ giorni: v })),
    ],
    sezioni: sez,
  };
}

function sezPartner(k) {
  const l = k.d?.bonifici?.quattordici?.partner || [];
  return sezione('partner', crT('sPartners'), l.length
    ? [barre(l.map((x) => ({ chi: paese(x.paese), v: x.entrati + x.usciti, parti: [x.entrati, x.usciti], tip: `${nomeNazione(x.paese)}\n${crT('received')}\t${num(x.entrati)}\n${crT('sent')}\t${num(x.usciti)}` }))), legenda([['serie-0', crT('received')], ['serie-1', crT('sent')]])]
    : vuoto(crT('partnersNone')));
}

// ═══════════════════════════════════════════════════════════════════
//  Esteri
// ═══════════════════════════════════════════════════════════════════

export function esteri(k) {
  const noi = state.nationMap?.get(k.cid) || {};
  const guerre = (noi.warsWith || []).filter((id) => nomeNazione(id));
  const archivio = k.leggi('accordi', async () => {
    const [{ leggiAccordi }, m] = await Promise.all([import('../accordi/api.js'), import('../diplomacy/accordiNaps.js')]);
    const l = (await leggiAccordi()).accordi || [];
    return l.filter((a) => m.accordoInVigore(a)).map((a) => {
      const A = [...m.nazioniParte(a.parteA)]; const B = [...m.nazioniParte(a.parteB)];
      return { a, altri: A.includes(k.cid) ? B : B.includes(k.cid) ? A : null };
    }).filter((x) => x.altri);
  });
  const patti = [...(archivio || [])].sort((x, y) => (x.a.fine || Infinity) - (y.a.fine || Infinity));
  const scade = patti.find((x) => x.a.fine);
  const centro = countryAnchor(k.cid);
  const archi = [];
  for (const x of k.d?.bonifici?.quattordici?.partner || []) {
    const q = countryAnchor(x.paese);
    if (!q || !centro) continue;
    if (x.usciti > 0) archi.push({ da: centro, a: q, valore: x.usciti, colore: '--ins-mixed' });
    if (x.entrati > 0) archi.push({ da: q, a: centro, valore: x.entrati, colore: '--ins-eco' });
  }
  const membri = [...(state.nationMap?.values() || [])].filter((n) => noi.allianceId && n.allianceId === noi.allianceId);
  const val = (n, c) => Number(n.rankings?.[c]?.value) || 0;
  const sel = k.st.regione && (state.baseGeoJSON?.features || []).find((f) => f.properties?.regionId === k.st.regione)?.properties.countryId;

  const gruppi = new Map();
  for (const n of state.nationMap?.values() || []) { const r = relazione(k.cid, n._id); if (r !== 'neutrale' && r !== 'nostra') gruppi.set(r, [...(gruppi.get(r) || []), n._id]); }
  const rel = el('div', 'wp-cr-relazioni');
  for (const r of ['nemico_giurato', 'guerra', 'patto', 'nap', 'alleato']) {
    if (!gruppi.get(r)?.length) continue;
    con(rel, con(el('div', 'wp-cr-relazione'), segnoRelazione(r), con(el('div', 'wp-cr-gettoni'), ...gruppi.get(r).map((id) => { const b = legame('', () => k.nazione(id), 'wp-cr-gettone'); b.appendChild(paese(id)); return b; }))));
  }
  return {
    figura: k.mappa({ tinta: tintaRelazioni(k.cid), proprie: new Set(regioniDi(k.cid)), segni: [], archi, fuoco: [], scelta: k.st.regione }),
    testa: [
      ...(sel ? [con(el('div', 'wp-cr-regione'), con(el('div', 'wp-cr-regione-testa'), el('h2', 'wp-cr-frase', nomeNazione(sel) || '?'), legame('×', () => k.scegli(null), 'wp-cr-x')), con(el('p', 'wp-cr-regione-chi'), bandiera(sel), segnoRelazione(relazione(k.cid, sel))), el('p', 'wp-cr-sotto', `${crT('cWeekDmg')}: ${compatto(val(state.nationMap.get(sel) || {}, 'weeklyCountryDamages'))}`), legame(crT('seeAll'), () => k.nazione(sel)))]
        : frase(guerre.length ? crT('brWars', { n: guerre.map(nomeNazione).join(', ') }) : crT('brPeace'), archivio ? (scade ? crT('brPacts', { n: patti.length, when: relativo(scade.a.fine) }) : patti.length ? null : crT('brNoPacts')) : null)),
      legenda([['nostra', crT('lgOurs')], ['ostile', crT('lgHostile')], ['amica', crT('lgFriend')], ['neutra', crT('lgNeutral')]]),
      archi.length ? el('p', 'wp-cr-nota', crT('arcsNote')) : null,
    ],
    sezioni: [
      sezione('relazioni', crT('sRelations'), rel),
      sezione('accordi', crT('sPacts'), archivio ? (patti.length ? tabella([[crT('sPacts')], [crT('cNation')], ['', 1]], patti.map(({ a, altri }) => [a.titolo || '—', con(el('span', 'wp-cr-gettoni'), ...altri.slice(0, 4).map(paese), altri.length > 4 ? el('span', 'wp-cr-nota', `+${altri.length - 4}`) : null), { v: a.fine || 9e15, n: a.fine ? relativo(a.fine) : crT('noEnd') }]), { onRiga: () => k.accordi() }) : vuoto(crT('brNoPacts'))) : attesa(archivio), { azione: legame(crT('seeAll'), () => k.accordi()) }),
      membri.length ? sezione('alleanza', state.allianceMap?.get(noi.allianceId)?.name || crT('sAlliance'), tabella([[crT('cNation')], [crT('cActive'), 1], [crT('cWeekDmg'), 1], [crT('flTreasury'), 1]],
        membri.sort((a, b) => val(b, 'weeklyCountryDamages') - val(a, 'weeklyCountryDamages')).map((n) => [{ v: n.name, n: paese(n._id) }, ...['countryActivePopulation', 'weeklyCountryDamages', 'countryWealth'].map((c) => ({ v: val(n, c), n: compatto(val(n, c)) }))]), { onRiga: (i) => k.nazione(membri[i]._id) })) : null,
    ],
  };
}

// ═══════════════════════════════════════════════════════════════════
//  Interni
// ═══════════════════════════════════════════════════════════════════

const BUILD_LEVEL = 20;      // la stessa soglia di src/mu/playstyle.js
const MAX_PUNTI = 1500;
const stileDi = (u) => (!(u.pr > 0) && (u.lv || 0) < BUILD_LEVEL ? 'leveling' : u.ps === 'war' || u.ps === 'eco' ? u.ps : 'mixed');
const COLORE_STILE = { war: '--ins-war', eco: '--ins-eco', mixed: '--ins-mixed', leveling: '--ins-neutral' };

/** I cittadini, un punto per uno. Raggruppati come si chiede; dentro il gruppo
 *  chi ha giocato da poco sta davanti, e si vede quanto un gruppo è vivo. */
function folla(k, gente, per, tutti, dona, giorni) {
  const donato = (u) => dona?.get(u.id) || 0; const donatoIn = crT('apDonLong', { d: giorni });
  const gruppi = per === 'livello'
    ? [[0, 19], [20, 29], [30, 39], [40, 49], [50, 999]].map(([a, b]) => [b > 900 ? `${a}+` : `${a || 1}–${b}`, (u) => (u.lv || 0) >= a && (u.lv || 0) <= b])
    : per === 'danno'
      ? [[crT('fNone'), (u) => !(u.wk > 0)], ['< 1M', (u) => u.wk > 0 && u.wk < 1e6], ['1–10M', (u) => u.wk >= 1e6 && u.wk < 1e7], ['> 10M', (u) => u.wk >= 1e7]]
      : per === 'dono'
        ? [[crT('fNoGift'), (u) => !(donato(u) > 0)], ['< 100', (u) => donato(u) > 0 && donato(u) < 100], ['100–1K', (u) => donato(u) >= 100 && donato(u) < 1000], ['> 1K', (u) => donato(u) >= 1000]]
        : ['war', 'eco', 'mixed', 'leveling'].map((s) => [crT(`st${s[0].toUpperCase()}${s.slice(1)}`), (u) => stileDi(u) === s]);
  const liste = gruppi.map(([nome, fn]) => [nome, gente.filter(fn).sort((a, b) => (b.seen || 0) - (a.seen || 0))]);
  // Quanto mette ogni gruppo: su TUTTI i cittadini, anche quelli senza punto.
  const somma = (l, fn) => l.reduce((a, u) => a + (fn(u) || 0), 0);
  const apporti = gruppi.map(([, fn]) => { const l = tutti.filter(fn); return { n: l.length, dmg: somma(l, (u) => u.wk), don: somma(l, donato) }; });
  const totDmg = somma(apporti, (a) => a.dmg); const totDon = somma(apporti, (a) => a.don);
  // Dove sta ogni gruppo. Su schermo largo una colonna per gruppo, larga in
  // proporzione alla radice dei membri; su telefono uno sotto l'altro, perché
  // quattro colonne lì si scrivono addosso. Il passo è il più grande che sta
  // nell'altezza: pochi cittadini fanno punti grandi, molti fanno punti piccoli.
  const disponi = (W) => {
    const conta = liste.map(([, l]) => l.length);
    if (W < 640) {
      const righe = (P) => conta.map((n) => Math.ceil(n / Math.floor(W / P)));
      let P = 20; while (P > 5 && righe(P).reduce((a, b) => a + b, 0) * P > 420) P -= 0.5;
      let y = 0;
      const posti = righe(P).map((r) => { const q = { x: 0, y, w: W, P, base: y + 50 + r * P }; y = q.base + 76; return q; });
      return { posti, H: y };
    }
    const pesi = conta.map((n) => Math.sqrt(n) + 3); const tot = pesi.reduce((a, b) => a + b, 0);
    const w = pesi.map((p) => (W * p) / tot - 24);
    const alt = (P) => Math.max(...conta.map((n, i) => Math.ceil(n / Math.max(1, Math.floor(w[i] / P))) * P));
    let P = 26; while (P > 5 && alt(P) > 260) P -= 0.5;
    const base = 58 + alt(P); let x = 0;
    return { posti: w.map((q) => { const o = { x, y: 0, w: q, P, base }; x += q + 24; return o; }), H: base + (dona ? 110 : 58) };
  };
  return tela((W) => Math.round(disponi(W).H), (s, W) => {
    const ora = Date.now(); const stretto = W < 640;
    const { posti } = disponi(W);
    liste.forEach(([nome, l], i) => {
      const { x, y, w, P, base } = posti[i];
      const c = Math.max(1, Math.floor(w / P));
      svg('text', { x: x + 2, y: y + 18, class: 'wp-cr-flusso-n' }, s, num(l.length));
      svg('text', { x: x + 2, y: y + 36, class: 'wp-cr-flusso-t' }, s, nome);
      l.forEach((u, j) => {
        const eta = (ora - (u.seen || 0)) / G;
        svg('circle', {
          cx: (x + P / 2 + (j % c) * P).toFixed(1), cy: (y + 46 + P / 2 + Math.floor(j / c) * P).toFixed(1),
          r: (P * (0.18 + 0.27 * Math.min(1, (u.lv || 1) / 55))).toFixed(1),
          style: `fill:var(${COLORE_STILE[stileDi(u)]});opacity:${eta < 1 ? 1 : eta < 2 ? 0.6 : 0.3}`,
          'data-tip': `${u.u}\n${nzT('lv')}${u.lv ?? '?'}\t${crT(`st${stileDi(u)[0].toUpperCase()}${stileDi(u).slice(1)}`)}\n${crT('cWeekDmg')}\t${compatto(u.wk || 0)}${dona ? `\n${donatoIn}\t${compatto(donato(u))}` : ''}\n${relativo(u.seen)}`,
        }, s);
      });
      const a = apporti[i];
      svg('line', { x1: x + 2, x2: x + w, y1: base + 2, y2: base + 2, class: 'wp-cr-asse' }, s);
      const riga = (px, py, valore, totale, che, titolo) => {
        const tip = `${nome}\n${titolo}\t${num(Math.round(valore))}\n${crT('apEach')}\t${compatto(a.n ? valore / a.n : 0)}`;
        svg('text', { x: px, y: py, class: 'wp-cr-flusso-n', 'data-tip': tip }, s, compatto(valore));
        svg('text', { x: px, y: py + 18, class: 'wp-cr-flusso-t', 'data-tip': tip }, s, `${che} ${percento(totale ? valore / totale : 0)}`);
      };
      riga(x + 2, base + 26, a.dmg, totDmg, crT('apDmg'), crT('cWeekDmg'));
      if (dona) riga(stretto ? W / 2 : x + 2, stretto ? base + 26 : base + 78, a.don, totDon, crT('apDon'), donatoIn);
    });
  }, crT('p_interni'));
}

export function interni(k) {
  const cit = k.leggi(`cit:${k.cid}`, async () => (await import('../nations/api.js')).fetchCountryCitizens(k.cid));
  const mov = k.leggi(`mov:${k.cid}`, () => k.cache(`/citizen-moves?countryId=${k.cid}&days=30`));
  // Chi ha donato quanto (tesoro + unità di qui): un server non aggiornato
  // risponde 404, e sotto i gruppi resta il solo danno.
  // Raggruppando per donazione della settimana valgono 7 giorni ovunque, anche
  // sotto i gruppi: due periodi nella stessa figura si leggerebbero come un errore.
  const per = k.st.per || 'stile';
  const giorni = per === 'dono' ? 7 : 30;
  const don = k.leggi(`apporto${giorni}:${k.cid}`, () => k.cache(`/top-donors?country=${k.cid}&days=${giorni}&limit=2000&names=0`));
  const dona = don?.top ? new Map(don.top.map(([id, t, m]) => [id, t + m])) : null;
  const tutti = cit?.rows || [];
  const gente = [...tutti].sort((a, b) => (b.seen || 0) - (a.seen || 0)).slice(0, MAX_PUNTI);
  const oggi = tutti.filter((u) => Date.now() - (u.seen || 0) < G).length;
  const movim = (titolo, l, campo) => con(el('div', 'wp-cr-mov'), el('div', 'wp-cr-h4', `${titolo} (${l.length})`),
    l.length ? con(el('div', 'wp-cr-voci'), ...l.slice(0, 10).map((m) => con(el('div', 'wp-cr-voce'), con(el('span', 'wp-cr-paese'), persona(m.avatarUrl, m.username), el('span', 'wp-cr-nota', m.level ? `${nzT('lv')}${m.level}` : '')), con(el('span', 'wp-cr-voce-q'), paese(m[campo]), el('span', 'wp-cr-nota', relativo(m.at))))))
      : vuoto(crT('movesNone', { d: 30 })));
  const reg = k.d.confini?.proprie || [];
  return {
    tipo: 'folla',
    figura: per === 'dono' && !dona ? attesa(don === undefined ? undefined : null)
      : gente.length ? folla(k, gente, per, tutti, dona, giorni) : attesa(cit === undefined ? undefined : null),
    testa: [
      ...frase(cit ? crT('brPeople', { n: num(tutti.length), a: num(oggi) }) : crT('p_interni'), mov ? crT('brMoves', { d: 30, a: mov.arrivals.length, b: mov.departures.length }) : null),
      scelta([['stile', crT('gStyle')], ['livello', crT('gLevel')], ['danno', crT('gFight')], ['dono', crT('gDonate')]], per, (v) => k.cambia({ per: v })),
      el('p', 'wp-cr-nota', `${crT('dotNote')}${tutti.length > gente.length ? ` ${nzT('shownOf').replace('{n}', num(gente.length)).replace('{tot}', num(tutti.length))}` : ''}`),
      el('p', 'wp-cr-nota', crT(don === null ? 'apNoteNo' : 'apNote', { d: giorni })),
    ],
    sezioni: [
      dalQuadro(k, 'popolo', true),
      sezione('movimenti', crT('sMoves'), mov ? con(el('div', 'wp-cr-due'), movim(crT('arrivals'), mov.arrivals, 'from'), movim(crT('departures'), mov.departures, 'to')) : attesa(mov), { larga: true }),
      dalQuadro(k, 'livelli', true), dalQuadro(k, 'top'),
      sezione('regioni', crT('sRegions'), tabella([[crT('sRegions')], [crT('cDev'), 1], [nzT('deposit')]], reg.map((r) => [r.nome, { v: r.sviluppo, n: num(r.sviluppo) }, r.giacimento ? `${r.giacimento.tipo}${r.giacimento.bonus ? ` +${r.giacimento.bonus}%` : ''}` : '—']))),
      dalQuadro(k, 'governo'), dalQuadro(k, 'elezioni'), sezVoti(k),
    ],
  };
}

// ═══════════════════════════════════════════════════════════════════
//  Comunicazione
// ═══════════════════════════════════════════════════════════════════

function costellazione(k, art) {
  return tela(340, (s, W, HH) => {
    const B = 24; const da = Date.now() - 30 * G; const maxV = Math.max(10, ...art.map((a) => a.views || 0));
    // Radice: un articolo da duemila letture non deve schiacciare gli altri.
    const y = (v) => 14 + (1 - Math.sqrt(v / maxV)) * (HH - B - 34); const x = (t) => 24 + ((t - da) / (30 * G)) * (W - 90);
    for (const v of [0, 0.1, 0.4, 1].map((q) => Math.round(maxV * q))) {
      svg('line', { x1: 0, x2: W - 50, y1: y(v), y2: y(v), class: 'wp-cr-asse' }, s);
      svg('text', { x: W - 44, y: y(v) + 4, class: 'wp-cr-tacca' }, s, compatto(v));
    }
    for (let i = 28; i >= 0; i -= W < 640 ? 14 : 7) svg('text', { x: x(Date.now() - i * G), y: HH - 4, class: 'wp-cr-tacca', 'text-anchor': 'middle' }, s, giorno(Date.now() - i * G));
    const top = [...art].sort((a, b) => b.views - a.views).slice(0, W < 640 ? 1 : 3);
    const scritti = [];
    for (const a of [...art].sort((p, q) => (q.likes || 0) - (p.likes || 0))) {
      const cx = x(a.pub); const cy = y(a.views || 0); const r = 4 + Math.sqrt(a.likes || 0) * 1.7;
      svg('line', { x1: cx, x2: cx, y1: cy, y2: y(0), class: 'wp-cr-gambo' }, s);
      const c = svg('circle', { cx, cy, r, class: 'wp-cr-stella', tabindex: 0, role: 'button', 'aria-label': a.title, 'data-tip': `${a.title}\n${k.autore(a)}, ${giorno(a.pub)}\n${crT('views')}\t${num(a.views)}\n${crT('likes')}\t${num(a.likes)}\n${crT('comments')}\t${num(a.comments)}` }, s);
      c.addEventListener('click', () => k.articolo(a.id));
      c.addEventListener('keydown', (e) => { if (e.key === 'Enter') k.articolo(a.id); });
      if (top.includes(a)) {
        const fine = cx > W * 0.6; const t = a.title.length > 38 ? `${a.title.slice(0, 36)}…` : a.title;
        const x0 = fine ? cx - r - 7 - t.length * 7 : cx + r + 7; const qui = [x0, x0 + t.length * 7, cy];
        if (scritti.some((z) => z[0] < qui[1] && qui[0] < z[1] && Math.abs(z[2] - cy) < 17)) continue;
        scritti.push(qui);
        svg('text', { x: cx + (fine ? -r - 7 : r + 7), y: cy + 4, class: 'wp-cr-flusso-t', 'text-anchor': fine ? 'end' : 'start' }, s, t);
      }
    }
  }, crT('p_comunicazione'));
}

/** Tutti gli articoli del mese: il server ne dà 60 a pagina. */
const leggiArt = (k) => k.leggi(`art:${k.cid}`, async () => {
  const tutto = await k.cache(`/articles?country=${k.cid}&days=30&limit=60`);
  while (tutto.items.length < Math.min(tutto.total, 300)) {
    const p = await k.cache(`/articles?country=${k.cid}&days=30&limit=60&offset=${tutto.items.length}`);
    if (!p.items.length) break;
    tutto.items.push(...p.items); Object.assign(tutto.users, p.users);
  }
  return tutto;
});
function sezLetti(k, art) {
  return sezione('letti', crT('sMostRead'), art ? (art.items.length ? tabella([[crT('articlesN')], [crT('views'), 1], [crT('likes'), 1], [crT('comments'), 1]],
    [...art.items].sort((a, b) => b.views - a.views).slice(0, 8).map((a) => [{ v: a.title, n: con(el('span', 'wp-cr-art'), el('span', null, a.title), el('span', 'wp-cr-nota', `${k.autore(a)}, ${relativo(a.pub)}`)) }, { v: a.views, n: num(a.views) }, { v: a.likes, n: num(a.likes) }, { v: a.comments, n: num(a.comments) }]),
    { onRiga: (i) => k.articolo([...art.items].sort((a, b) => b.views - a.views)[i].id) }) : vuoto(crT('brNoArticles'))) : attesa(art));
}

export function comunicazione(k) {
  const art = leggiArt(k);
  k.autore = (a) => art?.users?.[a.author]?.[0] || '?';
  const l = art?.items || [];
  const letture = l.reduce((s, a) => s + (a.views || 0), 0);
  const primo = [...l].sort((a, b) => b.views - a.views)[0];
  const autori = new Map();
  for (const a of l) { const x = autori.get(a.author) || { n: 0, v: 0, a }; x.n++; x.v += a.views || 0; autori.set(a.author, x); }
  return {
    tipo: 'stelle',
    figura: l.length ? costellazione(k, l) : attesa(art === undefined ? undefined : null),
    testa: [
      ...frase(art ? (l.length ? crT('brArticles', { n: num(l.length), v: num(letture) }) : crT('brNoArticles')) : crT('p_comunicazione'), primo ? crT('brBest', { t: primo.title, v: num(primo.views) }) : null),
      legame(crT('writeOne'), () => k.scrivi(), 'wp-pv-btn wp-pv-btn-primary'),
      el('p', 'wp-cr-nota', crT('artNote')),
    ],
    sezioni: [
      sezLetti(k, art),
      sezione('autori', crT('sAuthors'), autori.size ? barre([...autori.values()].sort((a, b) => b.v - a.v).slice(0, 10).map((x) => ({ chi: persona(art.users?.[x.a.author]?.[1], k.autore(x.a)), v: x.v, tip: `${k.autore(x.a)}\n${crT('articlesN')}\t${num(x.n)}\n${crT('views')}\t${num(x.v)}` })), { formato: num }) : attesa(art)),
    ],
  };
}

// ═══════════════════════════════════════════════════════════════════
//  Situazione — presidente, vice, consiglieri
// ═══════════════════════════════════════════════════════════════════

/** La forma di una serie, senza assi: la porta di un ministero. */
function forma(valori, aBarre = false) {
  const v = (valori || []).filter((x) => Number.isFinite(x));
  if (v.length < 2) return null;
  const s = svg('svg', { viewBox: '0 0 100 40', preserveAspectRatio: 'none', class: 'wp-cr-forma', 'aria-hidden': 'true' });
  const hi = Math.max(...v); const lo = aBarre ? 0 : Math.min(...v); const y = (x) => 38 - ((x - lo) / ((hi - lo) || 1)) * 34;
  if (aBarre) v.forEach((x, i) => svg('rect', { x: (i / v.length) * 100 + 0.8, width: 100 / v.length - 1.6, y: x ? y(x) : 37, height: x ? 40 - y(x) : 3 }, s));
  else {
    const pti = v.map((x, i) => `${((i / (v.length - 1)) * 100).toFixed(2)},${y(x).toFixed(2)}`).join(' ');
    svg('polygon', { points: `0,40 ${pti} 100,40` }, s); svg('polyline', { points: pti }, s);
  }
  return s;
}
/** Quanti al giorno, ultimi 14 giorni. */
const alGiorno = (quandi) => {
  const g = Array(14).fill(0); const oggi = Math.floor(Date.now() / G);
  for (const at of quandi) { const i = 13 - (oggi - Math.floor(at / G)); if (i >= 0 && i < 14) g[i]++; }
  return g;
};

function porte(k, t) {
  const d = k.d; const art = leggiArt(k);
  const attesaFirma = k.contrattiInAttesa();
  const minacce = t.accensioni.filter((x) => !AMICO.has(x.regione.rel)).length;
  const guerre = (state.nationMap?.get(k.cid)?.warsWith || []).filter((id) => nomeNazione(id));
  const min = (carica) => (d.governo?.cariche || []).find((c) => c.carica === carica)?.persona?.nome || null;
  const porta = (cls, nome, valore, testo, clic, figura, chi) => con(legame('', clic, `wp-cr-porta wp-cr-c-${cls}`),
    con(el('span', 'wp-cr-porta-testa'), el('span', 'wp-cr-porta-n', nome), chi ? el('span', 'wp-cr-nota', chi) : null),
    el('strong', null, valore), el('span', 'wp-cr-porta-t', testo), figura);
  const b = (d.battaglie || [])[0];
  const delta = d.storico?.tesoro7g != null ? d.paese.tesoro - d.storico.tesoro7g : d.variazioni?.tesoro?.delta;
  const bandiere = con(el('span', 'wp-cr-porta-bandiere'), ...guerre.slice(0, 6).map((id) => bandiera(id)));
  return con(el('div', 'wp-cr-porte'),
    porta('difesa', crT('p_difesa'), num(minacce), b ? crT('brBattle', { r: b.regione, a: num(b.punti?.noi), b: num(b.punti?.loro) }) : crT('sPending'), () => k.vaiPros('difesa'),
      forma(alGiorno(t.eventi.filter((e) => e.evento === 'attivazione').map((e) => e.at)), true), min('minOfDefense')),
    porta('economia', crT('p_economia'), compatto(d.paese.tesoro), delta != null ? `${crT('flTreasury')}, ${conSegno(delta)} ${nzT('in7d')}` : crT('flTreasury'), () => k.vaiPros('economia'),
      forma((d.storico?.tesoro || []).map((x) => x.v)), min('minOfEconomy')),
    porta('esteri', crT('p_esteri'), num(guerre.length), guerre.length ? crT('brWars', { n: guerre.slice(0, 3).map(nomeNazione).join(', ') + (guerre.length > 3 ? '…' : '') }) : crT('brPeace'), () => k.vaiPros('esteri'), bandiere, min('minOfForeignAffairs')),
    porta('interni', crT('p_interni'), num(d.paese.popolazioneAttiva?.valore), crT('cActive'), () => k.vaiPros('interni'),
      forma((d.storico?.popolazione || []).map((x) => x.v)), min('minOfInterior')),
    porta('comunicazione', crT('p_comunicazione'), art ? num(art.items.length) : art === null ? '—' : '…', crT('articlesN'), () => k.vaiPros('comunicazione'),
      forma(alGiorno((art?.items || []).map((a) => a.pub)), true), min('minOfCommunication')),
    porta(`contratti${attesaFirma ? ' viva' : ''}`, crT('contracts'), num(attesaFirma || 0), nzT('secWaiting'), () => k.vaiScheda('contratti'), null, null));
}

function sezDecisioni(k) {
  const voci = [];
  const v = (testo, n, clic) => { if (!n) return; const b = con(el('button', 'wp-cr-voce viva'), el('span', null, testo), el('strong', null, num(n))); b.type = 'button'; b.addEventListener('click', clic); voci.push(b); };
  v(crT('decContracts'), k.contrattiInAttesa(), () => k.vaiScheda('contratti'));
  v(crT('decVotes'), (k.votazioni()?.votazioni || []).filter((x) => x.stato === 'aperta').length, () => k.politica(true));
  for (const x of k.d.elezioni?.inCorso || []) voci.push(con(el('div', 'wp-cr-voce viva'), el('span', null, crT(x.tipo === 'president' ? 'vPres' : 'vCong')), legame(crT('voteOpen', { when: quando(x.fine) }), () => k.politica())));
  for (const x of k.daFare()) voci.push(con(el('div', `wp-cr-voce wp-pv-nz-liv-${x.livello}`), con(el('span', 'wp-cr-da-fare'), el('i', 'wp-pv-nz-pallino'), el('span', null, x.testo)), x.azione ? legame(...x.azione) : null));
  return sezione('decisioni', crT('sDecide'), voci.length ? con(el('div', 'wp-cr-voci'), ...voci) : vuoto(crT('decNone')));
}

/** In cima la cosa più grave di adesso (sintesi() in nazione.js), poi le sei
 *  porte. Niente mappa e niente tabelle: quelle stanno ognuna nella sua. */
export function stato(k) {
  const [prima, ...altre] = k.sintesi();
  return {
    tipo: 'situazione', figura: porte(k, teatro(k)),
    testa: [
      ...frase(prima ? prima.titolo : nzT('nowAllClear'), prima?.testo),
      prima?.vai ? legame(nzT('frontDetails'), prima.vai) : null,
      altre.length ? con(el('div', 'wp-cr-anche'), ...altre.slice(0, 3).map((v) => {
        const b = con(el('button', `wp-cr-anche-riga wp-pv-nz-liv-${v.livello}`), el('i', 'wp-pv-nz-pallino'), el('span', null, v.titolo));
        b.type = 'button'; b.addEventListener('click', v.vai); return b;
      })) : null,
    ],
    sezioni: [sezDecisioni(k), dalQuadro(k, 'classifiche')],
  };
}

/** Accessi e canali Discord: servono una volta, e non hanno una figura. */
export function impostazioni(k) {
  return { tipo: 'piana', testa: frase(nzT('viewSettings')), figura: null, sezioni: [con(el('div', 'wp-cr-sez larga'), k.scheda('impostazioni'))] };
}

// ═══════════════════════════════════════════════════════════════════
//  Comando di un'unità
// ═══════════════════════════════════════════════════════════════════

export function comando(k) {
  const tav = k.tavolo(); tav.precarica();
  const lista = tav.battaglie(); const mie = (tav.richieste() || []).filter((r) => k.ruoli.capacita?.chiedePer?.includes(r.muId));
  const unita = k.ruoli.derivati?.muNome || crT('p_comando');
  const grezze = k.leggi('battaglieVive', async () => new Map((await (await import('./api.js')).battaglieInCorso()).map((b) => [b._id, b.defender?.region || b.attacker?.region])));
  const chiedi = (b) => { tav.chiediPer(b.id); k.vaiScheda('contratti'); };
  const prima = (lista || []).find((b) => b.taglia != null);
  const segni = (lista || []).map((b) => ({ b, r: grezze?.get(b.id) })).filter((x) => x.r).map(({ b, r }) => ({
    regionId: r, nome: b.regione || b.etichetta,
    tip: `${b.regione || ''}\n${b.parti.map((p) => `${p.nome}\t${compatto(p.danno)}`).join('\n')}${b.taglia != null ? `\n${crT('cPaid')}\t${num(b.taglia)}` : ''}`,
    pezzi: () => { const s = el('span', 'wp-cr-segno-btl'); const tot = b.parti.reduce((q, p) => q + p.danno, 0); s.style.setProperty('--p', (tot ? b.parti[0].danno / tot : 0.5).toFixed(3)); return [s]; },
    battaglia: b,
  }));
  const sel = segni.find((s) => s.regionId === k.st.regione)?.battaglia;
  return {
    figura: k.mappa({ tinta: k.cid ? tintaRelazioni(k.cid) : () => null, proprie: new Set(regioniDi(k.cid)), segni, archi: [], fuoco: [], scelta: k.st.regione }),
    testa: [...frase(lista ? crT('brUnit', { n: num(lista.length), u: unita }) : crT('loading'), sel ? sel.etichetta : prima ? crT('brUnitBest', { r: prima.regione || prima.etichetta, v: num(prima.taglia) }) : null),
      sel || prima ? legame(crT('askContract'), () => chiedi(sel || prima), 'wp-pv-btn wp-pv-btn-primary') : null],
    sezioni: [
      sezione('dove', crT('sWhere'), lista ? (lista.length ? tabella([[crT('cBattle')], [crT('sRelations')], [crT('cDamage'), 1], [crT('cPaid'), 1], ['']], lista.slice(0, 14).map((b) => [
        b.regione || b.etichetta, con(el('span', 'wp-cr-gettoni'), ...b.parti.map((p) => paese(p.countryId))), { v: b.danno, n: compatto(b.danno) }, { v: b.taglia ?? -1, n: num(b.taglia) },
        el('span', 'wp-cr-legame', crT('askContract'))]), { onRiga: (i) => chiedi(lista[i]) }) : vuoto(pvT('noBattlesFor'))) : attesa(tav.errore() ? null : undefined), { larga: true }),
      sezione('mie', crT('sMine'), mie.some((r) => ['pending', 'approved'].includes(r.status)) ? con(el('div', 'wp-cr-voci'), ...mie.filter((r) => ['pending', 'approved'].includes(r.status)).slice(0, 8).map((r) => con(el('div', 'wp-cr-voce'), el('span', null, r.battleLabel || '?'), el('span', 'wp-cr-voce-q', `${compatto(r.minDamage)}, ${pvT(`st${r.status[0].toUpperCase()}${r.status.slice(1)}`)}`)))) : vuoto(crT('mineNone')), { azione: legame(crT('seeAll'), () => { tav.vaiAlTavolo(); k.vaiScheda('contratti'); }) }),
      k.cid ? sezVoti(k) : null,
    ],
  };
}

// ═══════════════════════════════════════════════════════════════════
//  Cittadino: soli dati pubblici
// ═══════════════════════════════════════════════════════════════════

export function cittadino(k) {
  const n = state.nationMap?.get(k.cid);
  const art = leggiArt(k);
  k.autore = (a) => art?.users?.[a.author]?.[0] || '?';
  const guerre = (n?.warsWith || []).filter((id) => nomeNazione(id));
  const mie = regioniDi(k.cid);
  return {
    figura: k.mappa({ tinta: tintaRelazioni(k.cid), proprie: new Set(mie), segni: [], archi: [], fuoco: mie, scelta: k.st.regione }),
    testa: [...frase(n?.name || crT('p_cittadino'), guerre.length ? crT('brWars', { n: guerre.map(nomeNazione).join(', ') }) : crT('brPeace')),
      legenda([['nostra', crT('lgOurs')], ['ostile', crT('lgHostile')], ['amica', crT('lgFriend')], ['neutra', crT('lgNeutral')]]),
      legame(crT('seeAll'), () => k.nazione(k.cid))],
    sezioni: [sezVoti(k), sezTesoro(k), sezLetti(k, art)],
  };
}
