/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — client dell'API
   ------------------------------------------------------------------
   L'unica parte del tool che parla con un server AUTENTICATO. Tutto il
   resto (mappa, unità, battaglie, rendite) legge dati pubblici e non sa
   nemmeno chi sei.

   ── DOVE STA IL TOKEN, E PERCHÉ LÌ ─────────────────────────────────
   In localStorage, e viaggia nell'header Authorization. Non un cookie:
   il server di cache espone origin:'*' e i cookie obbligherebbero a
   un'allowlist con credenziali, più tutta la superficie CSRF che ne
   segue — un browser i cookie li manda da solo, un header no.
   Il prezzo è che un XSS potrebbe leggerlo; il tool però non inietta
   mai HTML di terzi, e la scelta opposta pagherebbe un rischio
   maggiore per pararne uno minore.

   ── IL RITORNO DA DISCORD ──────────────────────────────────────────
   Il server rimanda il browser su `<origin>/#wp_auth=<token>`. Passa dal
   FRAMMENTO e non dalla query per due motivi: il frammento non viene
   mandato al server nelle richieste successive e non finisce nei log di
   nessuno, e la query è già occupata dai deep-link del tool (?country=,
   ?tm=) che non vanno disturbati.

   A raccoglierlo NON è questo file ma src/app/privateOverlay.js, che è
   caricato staticamente: la cattura deve avvenire al boot, e farla da qui
   vorrebbe dire scaricare l'intera vista anche a chi non la aprirà mai.
   Qui si legge solo il token già depositato in localStorage.
   ══════════════════════════════════════════════════════════════ */

import { tokenPlusInMemoria, azzeraTokenInMemoria } from '../app/privateOverlay.js';
import { WARERA_PLUS_API_BASE } from '../diplomacy/config.js';

const TOKEN_KEY = 'wp_plus_token';

// localStorage può lanciare (modalità privata, cookie di terze parti
// bloccati, storage pieno): l'area riservata non deve poter buttare giù
// il tool per una preferenza del browser.
function safeGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function safeSet(k, v) { try { localStorage.setItem(k, v); } catch { /* ignora */ } }
function safeDel(k) { try { localStorage.removeItem(k); } catch { /* ignora */ } }

// Se lo storage era pieno al ritorno da Discord, il token sta solo in
// memoria (src/app/privateOverlay.js): senza questo ripiego la sessione
// appena creata sarebbe invisibile alla vista.
export function getToken() { return safeGet(TOKEN_KEY) || tokenPlusInMemoria(); }
export function setToken(t) { if (t) safeSet(TOKEN_KEY, t); }
export function clearToken() { safeDel(TOKEN_KEY); azzeraTokenInMemoria(); }

// ---------------------------------------------------------------------------
// Chiamate
// ---------------------------------------------------------------------------

async function call(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';

  const res = await fetch(`${WARERA_PLUS_API_BASE}${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined,
  });

  // 401 = la sessione non vale più (scaduta, o il database è stato
  // ricreato). Si butta il token invece di lasciare l'utente in un limbo
  // in cui il tool crede di essere loggato e il server no.
  if (res.status === 401) { clearToken(); return null; }
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status}`);
  return res.json();
}

/** L'account della sessione corrente, o null se non c'è o non vale più. */
export async function fetchMe() {
  if (!getToken()) return null;
  try {
    const data = await call('/auth/me');
    return data?.account || null;
  } catch (err) {
    // Server irraggiungibile: si distingue dal "non loggato", perché la
    // vista deve dire due cose diverse. Un tool giù non è un logout.
    console.warn('[area riservata] /auth/me non raggiungibile:', err.message);
    throw err;
  }
}

export async function logout() {
  try { await call('/auth/logout', { method: 'POST' }); } catch { /* si esce comunque */ }
  clearToken();
}

/* WarEra+ sfondo (2026-11-07): il server rimanda a `<origin>/#wp_auth=…`
   e la query si perde, `?wallpaper=1` compreso. Lo sfondo di Wallpaper
   Engine ripartiva così come sito NORMALE, con i <select> accesi e il
   service worker, e il browser di WE andava in crash
   (STATUS_ILLEGAL_INSTRUCTION) appena tornato da Discord. Si mette da
   parte la query qui, alla partenza, e lo script in linea in testa a
   index.html la rimette prima di qualunque altra cosa. sessionStorage come
   gli altri ritorni (accordi, votazioni): vale per la sola scheda, e non è
   il localStorage che può essere pieno. Viene chiamata al clic, mai in
   anticipo: i tre bottoni fanno `location.href = loginUrl()`. */
const RITORNO_QUERY_KEY = 'wp_auth_query';

/** URL a cui mandare il browser per iniziare il giro OAuth. */
export function loginUrl() {
  try {
    if (/[?&]wallpaper=1(&|$)/.test(location.search)) {
      sessionStorage.setItem(RITORNO_QUERY_KEY, JSON.stringify({ q: location.search, t: Date.now() }));
    }
  } catch { /* senza storage lo sfondo torna come sito normale, come prima */ }
  return `${WARERA_PLUS_API_BASE}/auth/discord/start?origin=${encodeURIComponent(location.origin)}`;
}

/** Stato del servizio, per distinguere "server giù" da "non configurato". */
export async function fetchHealth() {
  const res = await fetch(`${WARERA_PLUS_API_BASE}/health`);
  if (!res.ok) throw new Error(`health: HTTP ${res.status}`);
  return res.json();
}

// ---------------------------------------------------------------------------
// Collegamento del personaggio di gioco
// ---------------------------------------------------------------------------
// Le quattro procedure WarEra dietro a questo giro sono tutte PUBBLICHE, ma
// le chiama il SERVER e non il browser: la prova deve valere qualcosa, e una
// verifica fatta dal client è una verifica che il client può raccontare come
// vuole. Qui si parla solo con la nostra API.

/** Errore che porta con sé il codice dell'API, così la vista può tradurlo
 *  invece di mostrare "HTTP 409" a chi ha appena premuto un bottone. */
export class ApiError extends Error {
  // `dati` è il corpo della risposta: alcuni rifiuti portano con sé cosa
  // fare dopo (il 403 della nazione dice chi siede nel governo, cioè a chi
  // chiedere l'accesso).
  constructor(codice, stato, dati = null) { super(codice); this.codice = codice; this.stato = stato; this.dati = dati; }
}

async function callOrThrow(path, body) {
  const token = getToken();
  const res = await fetch(`${WARERA_PLUS_API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body || {}),
  });
  const dati = await res.json().catch(() => ({}));
  if (res.status === 401) { clearToken(); throw new ApiError('non_autenticato', 401); }
  // Col corpo, come getJson: il tetto superato dice anche quanto si puo' chiedere.
  if (!res.ok) throw new ApiError(dati.error || 'errore_server', res.status, dati);
  return dati;
}

/** Candidati per un nome: i nomi in WarEra non sono univoci, quindi la
 *  scelta la fa l'utente guardando avatar e nazione. */
export function cercaPersonaggio(username) {
  return callOrThrow('/verify/search', { username });
}

export function iniziaVerifica(warUserId) {
  return callOrThrow('/verify/start', { warUserId });
}

export function controllaVerifica() {
  return callOrThrow('/verify/check');
}

export function annullaVerifica() {
  return callOrThrow('/verify/cancel');
}

export function scollegaPersonaggio() {
  return callOrThrow('/verify/unlink');
}

/** Richiesta in corso, per ritrovare il codice riaprendo la vista invece di
 *  doverne chiedere un altro (e ripartire da capo coi trenta minuti). */
export async function statoVerifica() {
  const token = getToken();
  if (!token) return null;
  const res = await fetch(`${WARERA_PLUS_API_BASE}/verify/state`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return null;
  return (await res.json()).claim || null;
}

// ---------------------------------------------------------------------------
// Ruoli e amministrazione
// ---------------------------------------------------------------------------

async function getJson(path) {
  const token = getToken();
  const res = await fetch(`${WARERA_PLUS_API_BASE}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  const dati = await res.json().catch(() => ({}));
  if (res.status === 401) { clearToken(); throw new ApiError('non_autenticato', 401); }
  if (!res.ok) throw new ApiError(dati.error || 'errore_server', res.status, dati);
  return dati;
}

/** Ruoli propri, oppure — solo per un amministratore — quelli di un altro.
 *  La lente `asAccount` è di SOLA LETTURA lato server: serve a capire
 *  perché qualcuno non vede quello che dovrebbe, non ad agire al suo posto. */
export function leggiRuoli({ asAccount = null, refresh = false } = {}) {
  const q = new URLSearchParams();
  if (asAccount) q.set('asAccount', String(asAccount));
  if (refresh) q.set('refresh', '1');
  const qs = q.toString();
  return getJson(`/roles/me${qs ? `?${qs}` : ''}`);
}

/** Ricchezza e riserve dei cittadini di ogni nazione: il server la dà solo
 *  ai governi delle nazioni ammesse (server/plusApi/risorse.js). */
export function ricchezzaCittadini() {
  return getJson('/risorse');
}

export async function elencoAccount() {
  return (await getJson('/roles/admin/accounts')).accounts || [];
}

/** Ruoli di gioco, poteri effettivi e correzioni di UNA persona, per il pannello admin
 *  (sola lettura, nessuna riga di audit: vedi roles.js). */
export function dettaglioAccount(accountId, { refresh = false } = {}) {
  return getJson(`/roles/admin/account/${accountId}${refresh ? '?refresh=1' : ''}`);
}

export function metteDeroga(dati) {
  return callOrThrow('/roles/admin/override', dati);
}

export function togliDeroga(dati) {
  return callOrThrow('/roles/admin/override/remove', dati);
}

export function nominaAdmin(accountId, admin) {
  return callOrThrow('/roles/admin/set-admin', { accountId, admin });
}

/** Collegamento a mano, per chi un'azienda non ce l'ha. */
export function collegaAMano(accountId, warUserId, reason) {
  return callOrThrow('/verify/admin-link', { accountId, warUserId, reason });
}

// ---------------------------------------------------------------------------
// Il tavolo delle prenotazioni
// ---------------------------------------------------------------------------
// Ogni chiamata porta `asAccount` quando la lente è attiva: è il server a
// risolvere l'identità e a rifiutare le scritture, ma il client deve
// comunque dirgli chi sta guardando.

function conLente(path, asAccount) {
  return asAccount ? `${path}${path.includes('?') ? '&' : '?'}asAccount=${asAccount}` : path;
}

export function leggiTavolo({ asAccount = null } = {}) {
  return getJson(conLente('/requests', asAccount));
}

/** Una "versione" delle richieste che si vedono: cambia quando cambia qualcosa
 *  (richiesta, modifica, decisione, apertura, esito, ritiro). Leggerla costa
 *  una riga di SQL: serve al tavolo per sapere QUANDO ricaricarsi. */
export function leggiVersioneTavolo({ asAccount = null } = {}) {
  return getJson(conLente('/requests/versione', asAccount));
}

export function chiediContratto(dati) {
  return callOrThrow('/requests', dati);
}

export function approvaRichiesta(id) { return callOrThrow(`/requests/${id}/approve`); }
export function rifiutaRichiesta(id) { return callOrThrow(`/requests/${id}/reject`); }
export function segnaAperta(id) { return callOrThrow(`/requests/${id}/opened`); }
export function ritiraRichiesta(id, motivo = null) { return callOrThrow(`/requests/${id}/cancel`, motivo ? { motivo } : undefined); }
/** Cambia numeri e nota di una richiesta che aspetta ancora: stessa regola del
 *  bot (solo chi l'ha fatta), il posto in coda resta. */
export function modificaRichiesta(id, dati) { return callOrThrow(`/requests/${id}/edit`, dati); }

/** Chi viene taggato sui contratti di una nazione (server/plusApi/tag.js):
 *  la scelta, chi la riceve adesso e chi si puo' aggiungere. */
export function leggiTag(countryId, { asAccount = null } = {}) {
  return getJson(conLente(`/tag/${countryId}`, asAccount));
}
/** @param {{ruoli: string[], persone: string[]}|{predefinito: true}} scelta */
export function salvaTag(countryId, scelta) { return callOrThrow(`/tag/${countryId}`, scelta); }

export function leggiCanale(scopeType, scopeId) {
  return getJson(`/requests/webhooks/${scopeType}/${scopeId}`);
}

export function impostaCanale(scopeType, scopeId, url) {
  return callOrThrow(`/requests/webhooks/${scopeType}/${scopeId}`, { url });
}

/** Battaglie in corso, dal server di cache: pubbliche, nessuna
 *  autenticazione, e sono le stesse che alimentano i marker sulla mappa —
 *  non si apre una seconda sorgente per la stessa cosa. */
export async function battaglieInCorso() {
  const { WARERA_CACHE_BASE } = await import('../diplomacy/config.js');
  const res = await fetch(`${WARERA_CACHE_BASE}/battles`);
  if (!res.ok) return [];
  const body = await res.json();
  return body?.data || [];
}

// ---------------------------------------------------------------------------
// Chi può chiedere a chi
// ---------------------------------------------------------------------------

/** Le nazioni a cui la mia unità può chiedere contratti. Una chiamata al
 *  posto di centottanta domande, e soprattutto al posto di mostrare
 *  battaglie su cui si prenderebbe un rifiuto. */
export function nazioniAmmesse({ asAccount = null } = {}) {
  return getJson(conLente('/policy/mie/nazioni', asAccount));
}

/** La lista permessi di una nazione, con dentro se posso modificarla. */
export function leggiListaPermessi(countryId, { asAccount = null } = {}) {
  return getJson(conLente(`/policy/${countryId}`, asAccount));
}

/** Ammette o esclude una o piu' voci in un colpo solo. Il server accetta
 *  sia la forma singola sia `voci: [...]`; qui si manda sempre l'elenco,
 *  perche' aggiungere sei nazioni una alla volta voleva dire sei giri di
 *  richiesta e ricarica, con la pagina che saltava sotto le mani. */
export function aggiungiAllaLista(countryId, voci) {
  return callOrThrow(`/policy/${countryId}`, { voci: [].concat(voci) });
}

export function togliDallaLista(countryId, voci) {
  return callOrThrow(`/policy/${countryId}/remove`, { voci: [].concat(voci) });
}

/** Unità militari per nome. Pubblica, una chiamata per ricerca: serve ai
 *  moduli in cui altrimenti bisognerebbe incollare 24 caratteri
 *  esadecimali presi da chissà dove. */
export async function cercaUnita(testo) {
  const { API_BASE_URL } = await import('../diplomacy/config.js');
  const input = encodeURIComponent(JSON.stringify({ search: testo, limit: 8 }));
  const res = await fetch(`${API_BASE_URL}/trpc/mu.getManyPaginated?input=${input}`);
  if (!res.ok) return [];
  const body = await res.json();
  return (body?.result?.data?.items || []).map((m) => ({ id: m._id, nome: m.name }));
}

const _nomiUnita = new Map();
/** Il nome di un'unita' dal suo id (pubblica, in memoria per la sessione). null se non si sa. */
export async function nomeUnitaPerId(muId) {
  if (_nomiUnita.has(muId)) return _nomiUnita.get(muId);
  try {
    const { API_BASE_URL } = await import('../diplomacy/config.js');
    const input = encodeURIComponent(JSON.stringify({ muId }));
    const res = await fetch(`${API_BASE_URL}/trpc/mu.getById?input=${input}`);
    const nome = res.ok ? (await res.json())?.result?.data?.name || null : null;
    if (nome) _nomiUnita.set(muId, nome);
    return nome;
  } catch { return null; }
}

/** Le alleanze con il loro nome, dal server di cache. Sedici righe, ~29 KB:
 *  costa meno di far incollare a mano un id di ventiquattro caratteri. */
export async function elencoAlleanze() {
  const { WARERA_CACHE_BASE } = await import('../diplomacy/config.js');
  const res = await fetch(`${WARERA_CACHE_BASE}/alliances`);
  if (!res.ok) return [];
  const body = await res.json();
  return (body?.data || [])
    .map((a) => ({ id: a.allianceId, nome: a.data?.name || a.allianceId }))
    .sort((x, y) => x.nome.localeCompare(y.nome));
}

/** Svuota il tavolo dalle righe gia' chiuse. Le richieste ancora aperte
 *  non si toccano: quelle sono lavoro in corso, non storico. */
export function svuotaTavolo() {
  return callOrThrow('/requests/svuota');
}

// ---------------------------------------------------------------------------
// La mia nazione
// ---------------------------------------------------------------------------
// Quello che un cittadino puo' vedere della sua nazione. Il server decide
// QUALE nazione (quella del personaggio collegato): `paese` lo ascolta solo
// da un amministratore senza lente, per tutti gli altri e' ignorato.

function conPaese(path, paese) {
  return paese ? `${path}${path.includes('?') ? '&' : '?'}paese=${encodeURIComponent(paese)}` : path;
}

export function leggiNazione({ asAccount = null, paese = null } = {}) {
  return getJson(conLente(conPaese('/nazione', paese), asAccount));
}

/** Basi e bunker in accensione ai confini di TUTTA l'alleanza
 *  (server/plusApi/confini.js: attivazioniAlleanza). 404 da un server non
 *  ancora aggiornato: la mappa resta sui nostri confini. */
export function leggiAttivazioni({ asAccount = null, paese = null } = {}) {
  return getJson(conLente(conPaese('/nazione/attivazioni', paese), asAccount));
}

/** A parte dal quadro perche' e' la parte lenta (giocatori letti dal
 *  vivo): il quadro si disegna subito, i nemici arrivano dopo. */
export function leggiNemici({ asAccount = null, paese = null } = {}) {
  return getJson(conLente(conPaese('/nazione/nemici', paese), asAccount));
}

/** Tutti i giocatori di un nemico (pillola, colpo, danno della settimana).
 *  Pesa centinaia di righe: si chiede solo quando la tabella si apre. */
export function leggiGiocatoriNemico(nemicoId, { asAccount = null, paese = null } = {}) {
  return getJson(conLente(conPaese(`/nazione/nemici/${encodeURIComponent(nemicoId)}/giocatori`, paese), asAccount));
}

/** I nostri cittadini con aziende in regioni di altre nazioni (dal
 *  censimento aziende notturno). Si chiede solo quando la scheda si apre. */
export function leggiAziendeEstero({ asAccount = null, paese = null } = {}) {
  return getJson(conLente(conPaese('/nazione/aziende-estero', paese), asAccount));
}

/** Chi altro vede la pagina della nazione (oltre al governo, per carica).
 *  Leggerlo e cambiarlo è del governo. */
export function leggiAccessi({ asAccount = null, paese = null } = {}) {
  return getJson(conLente(conPaese('/nazione/accessi', paese), asAccount));
}

export function cercaCittadini(testo, { paese = null } = {}) {
  return getJson(conPaese(`/nazione/cittadini?q=${encodeURIComponent(testo)}`, paese));
}

export function aggiungiAccesso(warUserId, { paese = null } = {}) {
  return callOrThrow(conPaese('/nazione/accessi', paese), { warUserId });
}

export function togliAccesso(warUserId, { paese = null } = {}) {
  return callOrThrow(conPaese('/nazione/accessi/remove', paese), { warUserId });
}

/** Il canale Discord di ALLEANZA per gli avvisi di confine (solo chi guida
 *  l'alleanza in gioco). Vuoto = togli. */
export function impostaCanaleAlleanza(url, { paese = null } = {}) {
  return callOrThrow(conPaese('/nazione/canale-alleanza', paese), { url });
}

/** Il canale Discord degli avvisi di confine. Vuoto = togli. */
export function impostaCanaleConfini(url, { paese = null } = {}) {
  return callOrThrow(conPaese('/nazione/canale-confini', paese), { url });
}

// ---------------------------------------------------------------------------
// Le operazioni della nazione
// ---------------------------------------------------------------------------
// Ogni scrittura risponde con l'elenco intero già aggiornato: la lavagna si
// ridisegna da quello, senza una seconda lettura. `archiviate` viaggia anche
// sulle scritture perché l'elenco che torna sia quello che si sta guardando.

function percorsoOperazioni(sotto, { paese = null, archiviate = false } = {}) {
  return conPaese(`/operazioni${sotto}${archiviate ? '?archiviate=1' : ''}`, paese);
}

export function leggiOperazioni({ asAccount = null, ...opz } = {}) {
  return getJson(conLente(percorsoOperazioni('', opz), asAccount));
}

export function creaOperazione(dati, opz) {
  return callOrThrow(percorsoOperazioni('', opz), dati);
}

export function modificaOperazione(id, dati, opz) {
  return callOrThrow(percorsoOperazioni(`/${id}`, opz), dati);
}

export function eliminaOperazione(id, opz) {
  return callOrThrow(percorsoOperazioni(`/${id}/remove`, opz));
}

export function aggiungiPasso(opId, dati, opz) {
  return callOrThrow(percorsoOperazioni(`/${opId}/passi`, opz), dati);
}

export function modificaPasso(opId, passoId, dati, opz) {
  return callOrThrow(percorsoOperazioni(`/${opId}/passi/${passoId}`, opz), dati);
}

export function eliminaPasso(opId, passoId, opz) {
  return callOrThrow(percorsoOperazioni(`/${opId}/passi/${passoId}/remove`, opz));
}
