/* ══════════════════════════════════════════════════════════════
   NEWS — le entità dentro gli articoli
   ------------------------------------------------------------------
   Un articolo del gioco non scrive «Italia»: mette uno <span> vuoto con
   dentro l'id, e il nome lo risolve chi mostra. Qui si fa in due modi:
   nazioni, alleanze e regioni dai dati della mappa (nessuna richiesta),
   giocatori, unità, partiti, battaglie e articoli con UN batch per
   articolo, tenuto in memoria per la sessione.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { trpcBatchManual } from '../shared/trpcClient.js';
import { bandiera, esc, ID_RE, nazione, nomeRegione, tinta, tintaNazione } from './util.js';

const GIOCO = 'https://app.warera.io';
export const TIPI = {
  user: { k: 'userId', p: 'user', q: ['user.getUserLite', 'userId'], n: (d) => d.username, i: (d) => d.avatarUrl },
  mu: { k: 'muId', p: 'mu', q: ['mu.getById', 'muId'], n: (d) => d.name, i: (d) => d.avatarUrl },
  party: { k: 'partyId', p: 'party', q: ['party.getById', 'partyId'], n: (d) => d.name, i: (d) => d.avatarUrl },
  country: { k: 'countryId', p: 'country' },
  region: { k: 'regionId', p: 'region' },
  alliance: { k: 'allianceId', p: 'alliance', q: ['alliance.getById', 'allianceId'], n: (d) => d.name, i: (d) => d.avatarUrl },
  battle: { k: 'battleId', p: 'battle', q: ['battle.getById', 'battleId'], n: (d) => nomeBattaglia(d) },
  article: { k: 'articleId', p: 'article', q: ['article.getArticleLiteById', 'articleId'], n: (d) => d.title },
  company: { k: 'companyId', p: 'company', q: ['company.getById', 'companyId'], n: (d) => d.name },
};
const SEGNO = { user: '@', userMention: '@', mu: '⚑', party: '◆', region: '⌖', alliance: '⬡', battle: '⚔', article: '¶', company: '⚙' };

function nomeBattaglia(d) {
  const r = d.region || d.defender?.region;
  const a = nazione(d.attacker?.country)?.name; const b = nazione(d.defender?.country)?.name;
  return [r && nomeRegione(r) !== '—' ? nomeRegione(r) : null, a && b ? `${a} – ${b}` : null].filter(Boolean).join(': ') || null;
}

export const indirizzo = (tipo, id) => `${GIOCO}/${TIPI[tipo]?.p || tipo}/${id}`;

/** Da un URL del gioco all'entità. Vale anche per i percorsi relativi. */
export function daUrl(url) {
  const m = /^(?:https?:\/\/app\.warera\.io)?\/(user|mu|party|country|region|alliance|battle|article|company)\/([0-9a-f]{24})(?:[/?#].*)?$/i.exec(String(url || '').trim());
  return m ? { tipo: m[1], id: m[2].toLowerCase() } : null;
}

/** Da uno span dell'articolo a { tipo, id }, o null se non è una di quelle con una pagina. */
export function daSpan(tipo, dati) {
  if (tipo === 'userMention') tipo = 'user';
  const t = TIPI[tipo];
  if (!t) return null;
  const id = ID_RE.test(dati?.[t.k] || '') ? dati[t.k] : daUrl(dati?.fullMatch)?.id;
  return id ? { tipo, id } : null;
}

const memoria = new Map();      // "tipo:id" → { nome, img } | null
export const noto = (tipo, id) => {
  if (tipo === 'country') { const n = nazione(id); return n ? { nome: n.name, flag: id } : null; }
  if (tipo === 'region') { const n = nomeRegione(id); return n === '—' ? null : { nome: n }; }
  if (tipo === 'alliance') { const a = state.allianceMap?.get(id); if (a) return { nome: a.name, img: a.avatarUrl || null }; }
  return memoria.get(`${tipo}:${id}`) || null;
};
export const impara = (tipo, id, nome, img = null) => { if (nome) memoria.set(`${tipo}:${id}`, { nome, img }); };

/** Risolve in un batch solo quello che manca. */
export async function risolvi(lista) {
  const manca = [...new Map(lista.filter((e) => TIPI[e.tipo]?.q && !noto(e.tipo, e.id)).map((e) => [`${e.tipo}:${e.id}`, e])).values()].slice(0, 120);
  for (let i = 0; i < manca.length; i += 40) {
    const g = manca.slice(i, i + 40);
    const r = await trpcBatchManual(g.map((e) => [TIPI[e.tipo].q[0], { [TIPI[e.tipo].q[1]]: e.id }])).catch(() => []);
    g.forEach((e, j) => { if (r[j]) impara(e.tipo, e.id, TIPI[e.tipo].n(r[j]), TIPI[e.tipo].i?.(r[j]) || null); });
  }
}

/** L'etichetta di un'entità, come HTML sicuro. */
export function etichetta(tipo, id, ripiego = '') {
  const e = noto(tipo, id);
  const testa = tipo === 'country' ? bandiera(id, 'wp-nw-ent-flag') : `<i aria-hidden="true">${SEGNO[tipo] || ''}</i>`;
  return `${testa}<b>${esc(e?.nome || ripiego || `${tipo} …${id.slice(-4)}`)}</b>`;
}

/** Un nome da premere: la nazione ha bandiera e colore suoi, la regione il colore di
 *  chi la tiene oggi, l'alleanza il suo. `nudo` = senza figura (nell'apertura le
 *  bandiere sono già grandi lì sopra). */
export function entita(t, id, nome, { figura = true } = {}) {
  const a = t === 'alliance' ? state.allianceMap?.get(id) : null;
  if (!id || (t === 'alliance' && !a) || (t === 'region' && !state.regionData?.[id])) return `<b>${esc(nome)}</b>`;
  const colore = t === 'country' ? tintaNazione(id) : t === 'region' ? tintaNazione(state.regionData[id].country) : a ? tinta(state.allianceColorMap?.get(id)) : '';
  const img = !figura ? '' : t === 'country' ? bandiera(id, 'wp-pp-fl') : a?.avatarUrl ? `<img class="wp-pp-fl sq" src="${esc(a.avatarUrl)}" alt="" loading="lazy" onerror="this.remove()">` : '';
  // La figura e la prima parola non si separano a fine riga.
  const [prima, ...altre] = esc(nome).split(' ');
  return `<button type="button" class="wp-pp-ent t-${t}" data-t="${t}" data-i="${esc(id)}" ${colore}>${img ? `<span class="wp-pp-nb">${img}${prima}</span>` : prima}${altre.length ? ` ${altre.join(' ')}` : ''}</button>`;
}

/** Cerca per nome in tutto il gioco. */
export async function cercaEntita(testo) {
  const t = testo.trim();
  const url = daUrl(t);
  if (url) { await risolvi([url]); return [url]; }
  const nt = t.toLocaleLowerCase();
  // Alleanze e nazioni dai dati già in memoria: rispondono subito e con meno lettere.
  const out = [];
  for (const n of state.nazioniGlobal || []) if (n.name?.toLocaleLowerCase().includes(nt)) out.push({ tipo: 'country', id: n._id });
  for (const [id, a] of state.allianceMap || []) if (a.name?.toLocaleLowerCase().includes(nt)) out.push({ tipo: 'alliance', id });
  if (t.length >= 2) {
    const [r] = await trpcBatchManual([['search.searchAnything', { searchText: t }]]).catch(() => []);
    for (const [k, tipo] of [['userIds', 'user'], ['muIds', 'mu'], ['partyIds', 'party'], ['regionIds', 'region'], ['countryIds', 'country'], ['allianceIds', 'alliance']]) {
      for (const id of (r?.[k] || []).slice(0, 6)) if (!out.some((e) => e.id === id)) out.push({ tipo, id });
    }
  }
  const primi = out.slice(0, 24);
  await risolvi(primi);
  return primi.filter((e) => noto(e.tipo, e.id));
}

/** Chiude News e mostra il fatto sulla mappa, come le notizie del ticker (livePings.js). */
export async function vedi(bersaglio, testo) {
  (await import('../app/newsOverlay.js')).closeNewsView();
  const { pingNewsTarget } = await import('../app/livePings.js');
  setTimeout(() => pingNewsTarget(bersaglio, testo), 350);
}

/** Apre l'entità nel tool dove c'è una pagina sua. `false` = non c'è, resta il link al gioco. */
export async function apriNelTool(tipo, id) {
  const chiudi = () => import('../app/newsOverlay.js').then((m) => m.closeNewsView());
  if (tipo === 'user') { await chiudi(); (await import('../app/playersOverlay.js')).openPlayersView(id); return true; }
  if (tipo === 'mu') { await chiudi(); (await import('../app/muOverlay.js')).openMuView(id); return true; }
  if (tipo === 'country') { await chiudi(); (await import('../app/nationsOverlay.js')).openNationsView(id); return true; }
  // Una regione è un posto: si chiude il giornale e la mappa ci vola sopra.
  if (tipo === 'region') { await vedi({ kind: 'region', region: id, country: state.regionData?.[id]?.country }, nomeRegione(id)); return true; }
  if (tipo === 'alliance' && state.allianceMap?.has(id)) { await chiudi(); (await import('../panel/countryPanel.js')).selectBlocInPanel(id); return true; }
  if (tipo === 'battle') { await chiudi(); (await import('../app/battlesOverlay.js')).openBattlesView(id); return true; }
  return false;
}
