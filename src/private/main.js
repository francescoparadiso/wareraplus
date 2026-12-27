/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — la vista
   ------------------------------------------------------------------
   L'unica stanza chiusa del tool. Tutto il resto — mappa, unità,
   battaglie, rendite, statistiche — resta aperto a chiunque senza
   login: questa è una stanza in più, non un portone davanti
   all'ingresso, e la vista lo dice a chi ci entra per la prima volta.

   Arriva con import() dinamico alla prima apertura: chi non la apre
   non ne scarica un byte.

   ── STATI ──────────────────────────────────────────────────────────
     server-giu   → lo dice, e chiarisce che il resto del tool non ne
                    risente. Distinto da "non entrato" di proposito:
                    "non sei entrato" e "non si può entrare" sono cose
                    diverse, e confonderle manda l'utente a premere un
                    bottone che non può funzionare.
     ospite       → cos'è + "Entra con Discord"
     ricerca      → cerca il tuo nome nel gioco
     scelta       → quale di questi omonimi sei
     codice       → metti WP-XXXXXX nel nome di un'azienda
     collegato    → chi sei, in gioco e su Discord

   Il collegamento è a passi separati e non un modulo unico perché ogni
   passo fallisce per conto suo (nome inesistente, gioco che non
   risponde, personaggio già preso da un altro account), e ogni
   fallimento deve poter dire cosa fare senza far ricominciare da capo.
   ══════════════════════════════════════════════════════════════ */

import '../styles/private.css';
import '../styles/privateTavolo.css';
import { governmentRoleLabel } from '../shared/government.js';
import { IS_LIVE } from '../shared/deployEnv.js';
import { pvT, pvErr } from './i18n.js';
import {
  fetchMe, logout, loginUrl, getToken,
  cercaPersonaggio, iniziaVerifica, controllaVerifica, annullaVerifica,
  scollegaPersonaggio, statoVerifica, leggiRuoli, ApiError,
} from './api.js';
import { state } from '../diplomacy/state.js';
import { getFlagUrl, getNationCode } from '../panel/nationFlag.js';
import { renderDeroghe, creaPannelloAdmin } from './admin.js';
import { creaTavolo } from './board.js';
import { creaQuadroNazione } from './nazione.js';
import { creaOperazioni } from './operazioni.js';
import { nzT } from './i18nNazione.js';
import { opT } from './i18nOperazioni.js';
import { creaPanoramica } from './panoramica.js';
import { creaCruscotto } from './cruscotto.js';
import { scenario } from './scenario.js';
import { crT } from './i18nCruscotto.js';
import { getMeId, setMe } from '../shared/me.js';

let rootEl = null;
let account = null;
let erroreRete = false;
let erroreAccesso = null;

// Stato del solo flusso di collegamento. Vive qui e non sul server
// perché sono passaggi di interfaccia: il server conosce la richiesta in
// corso (il codice), non a che schermata è arrivato l'utente.
let passo = 'ricerca';        // 'ricerca' | 'scelta' | 'codice'
let candidati = [];
let claim = null;             // { code, expiresAt, warUsername }
let messaggio = null;         // { testo, aziende? }
let occupato = false;
let tickScadenza = null;

// Ruoli: derivati dal gioco, deroghe e capacita' effettive, tenuti
// separati perche' l'interfaccia deve poter mostrare che una capacita'
// viene da una correzione e non dalla carica.
let ruoli = null;
let comeAltri = null;         // id dell'account che si sta guardando
let tavolo = null;
let quadro = null;            // la mia nazione (nazione.js)
let operazioni = null;        // la lavagna delle operazioni (operazioni.js)
let cruscotto = null;         // la plancia (cruscotto.js)
let contoAperto = false;      // il riquadro del profilo, dalla barra
let restoAperto = false;      // «tutto quello che fa quest'area», in fondo alla plancia
let pannelloAdmin = null;

// Quante richieste aspettano una decisione, per scriverlo sulla sezione
// Contratti anche quando è chiusa: un presidente che non la apre deve
// comunque sapere che c'è qualcosa da firmare.
let attesaContratti = null;
let attesaChiesta = false;

// Quale pagina dell'area è aperta. Una preferenza di chi guarda, in
// localStorage come ogni altra comodità per-browser del tool. Chi non ha mai
// scelto parte dalla plancia della sua carica.
// Vale finché la scheda del browser resta aperta: ogni visita parte dalla
// nazione, sulla sezione della propria carica.
const SCHEDA_KEY = 'wp_pv_scheda';
let schedaAttiva = (() => { try { return sessionStorage.getItem(SCHEDA_KEY) || 'start'; } catch { return 'start'; } })();

export async function initPrivateView(container, { authError = null, comeAccount = null } = {}) {
  rootEl = container;
  erroreAccesso = authError;
  if (comeAccount && comeAccount !== comeAltri) {
    // Si arriva qui dall'amministrazione con un'altra persona da guardare:
    // tavolo e nazione in memoria sono di chi si guardava prima.
    comeAltri = comeAccount;
    azzeraPagine();
  }
  render();
  await refresh();

  // Il modulo resta in memoria fra un'apertura e l'altra, e con lui i dati
  // della nazione: riaprendo la vista dopo un'ora si leggeva ancora il
  // tesoro di un'ora prima. Si rilegge ad ogni apertura — "aggiornate" è
  // metà della promessa di questa scheda.
  if (quadro) quadro.ricarica();
  // Stessa regola per la lavagna: chi torna dalla mappa deve trovare gli
  // stati che nel frattempo gli altri hanno spostato.
  if (operazioni) operazioni.ricarica();

  window.addEventListener('wareraplus:langchange', render);
  // Un clic fuori chiude il riquadro del profilo, come ogni menu.
  document.addEventListener('pointerdown', chiudiConto);
}

function chiudiConto(e) {
  const d = rootEl?.querySelector('.wp-pv-conto[open]');
  if (d && !d.contains(e.target)) d.open = false;
}

/** Chiamata dall'esterno quando l'amministrazione chiede di guardare con
 *  gli occhi di un altro: la lente vive QUI, dove sta la vista vera. */
export async function guardaComeDaFuori(accountId) {
  await guardaCome(accountId);
}

async function refresh() {
  erroreRete = false;
  erroreAccesso = null;
  try {
    account = await fetchMe();
    // Una richiesta lasciata a metà si ritrova riaprendo la vista: il
    // codice vive mezz'ora, e non deve costare un giro da capo solo
    // perché nel frattempo si è chiuso l'overlay per guardare la mappa.
    if (account && !account.verificato) {
      claim = await statoVerifica();
      passo = claim ? 'codice' : 'ricerca';
    }
    if (account) await caricaRuoli();
    // Chi ha collegato il personaggio qui non deve rifarlo nei Preferiti:
    // si imposta da solo, ma MAI sopra una scelta già fatta.
    if (account?.verificato && account.warUserId && !comeAltri && !getMeId()) setMe(account.warUserId);
  } catch {
    account = null;
    erroreRete = true;
  }
  render();
}

async function caricaRuoli({ refresh = false } = {}) {
  try {
    ruoli = await leggiRuoli({ asAccount: comeAltri, refresh });
  } catch {
    // I ruoli sono un di piu': se il gioco non risponde la vista resta
    // usabile e lo dice, invece di sembrare vuota.
    ruoli = null;
  }
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

function bottone(cls, testo, onClick) {
  const b = el('button', `wp-pv-btn ${cls}`, testo);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** Traduce l'errore dell'API e ridisegna. Gli errori del server arrivano
 *  come codici (`personaggio_gia_collegato`), mai come frasi: la lingua la
 *  sceglie il client, che è l'unico a sapere quale ha scelto l'utente. */
function segnala(err) {
  messaggio = { testo: err instanceof ApiError ? pvErr(err.codice) : pvT('errErrore_server') };
  if (err instanceof ApiError && err.codice === 'non_autenticato') { account = null; claim = null; }
}

async function conAttesa(fn) {
  if (occupato) return;
  occupato = true; messaggio = null; render();
  try { await fn(); } catch (err) { segnala(err); } finally { occupato = false; render(); }
}

// ---------------------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------------------

function render() {
  try { disegna(); }
  catch (err) {
    // ⚠️ Una vista che lancia lasciava la pagina VUOTA, e una pagina vuota
    // non dice niente: e' successo davvero — un nome sbagliato dentro una
    // funzione e tutta l'area riservata spariva aprendo una linguetta.
    // Meglio un riquadro che ammette il guasto: si vede che c'e' un
    // problema invece di credere che non ci sia niente da vedere.
    console.error('[area riservata] disegno fallito:', err);
    if (!rootEl) return;
    rootEl.textContent = '';
    const box = el('div', 'wp-pv');
    box.appendChild(el('p', 'wp-pv-error', pvT('errErrore_server')));
    const dett = el('p', 'wp-pv-note', String(err?.message || err));
    box.appendChild(dett);
    rootEl.appendChild(box);
  }
}

function disegna() {
  if (!rootEl) return;
  // Il conto alla rovescia si ferma ad ogni ridisegno: senza, ogni render
  // ne lascerebbe uno vivo e dopo dieci passaggi ce ne sarebbero dieci.
  if (tickScadenza) { clearInterval(tickScadenza); tickScadenza = null; }
  rootEl.textContent = '';

  const wrap = el('div', 'wp-pv');

  const errAccesso = pvErr(erroreAccesso);
  if (errAccesso) wrap.appendChild(el('p', 'wp-pv-error', errAccesso));

  // ── Una barra e la pagina (2026-12-27) ─────────────────────────────
  // Prima c'era una colonna fissa col profilo, che toglieva un quinto dello
  // schermo a ogni pagina per dire una cosa che non cambia mai. Chi sei sta
  // nella barra, con le pagine; il resto (poteri, scollega, esci) si apre dal
  // nome. La carica sceglie il colore di tutta l'area: vedi cruscotto.js.
  const corpo = el('div', 'wp-pv-dx');
  let schede = null;

  if (erroreRete) corpo.appendChild(colonna(cardIndisponibile()));
  else if (!account) corpo.appendChild(colonna(cardOspite()));
  else {
    // ── Con la lente attiva si vede SOLO quella persona ────────────────
    // Il flusso di verifica e il pannello amministratore riguardano me, non
    // lei: mostrarli accanto ai suoi ruoli faceva credere che fossero i suoi.
    if (comeAltri) corpo.appendChild(strisciaLente());

    if (!comeAltri && !account.verificato) {
      const passoOra = passo === 'codice' && claim ? cardCodice() : passo === 'scelta' ? cardScelta() : cardRicerca();
      // Anche prima del collegamento si vede cosa si sblocca: è il motivo
      // per cui vale la pena farlo.
      corpo.appendChild(colonna(passoOra, account.admin ? null : cardPanoramica()));
      if (account.admin) schede = ['admin'];
    } else schede = chiaviSchede();
  }

  if (account) wrap.appendChild(barraArea(schede));
  if (schede) corpo.appendChild(areaSchede(schede));
  if (schede && !['admin'].includes(schede[0])) wrap.dataset.pros = creaOCruscotto().prospettiva();
  wrap.appendChild(corpo);

  if (!IS_LIVE) wrap.appendChild(el('p', 'wp-pv-devnote', pvT('devWarning')));
  rootEl.appendChild(wrap);
  vestiFondo(wrap.dataset.pros && schedaAttiva === 'start' ? wrap.dataset.pros : null);
}

/** Una colonna centrata, per i passi del collegamento: si legge e si preme un
 *  bottone, non si scorre una tabella. */
function colonna(...figli) {
  const c = el('div', 'wp-pv-colonna');
  c.append(...figli.filter(Boolean));
  return c;
}

const nazioneAmmessa = () => ruoli?.nazione?.abilitata !== false;

/**
 * Le pagine di chi guarda. La nazione (`start`, cruscotto.js) c'è per tutti, anche per chi sta in una
 * nazione non abilitata: le restano i dati pubblici. Il permesso vero è il
 * filtro sul server (server/plusApi/nazioni.js), questo è solo l'annuncio.
 *
 * ⚠️ I CONTRATTI non passano dal filtro nazione (server/plusApi/index.js): chi
 * comanda un'unita' o governa una nazione vede il tavolo anche da una nazione
 * non abilitata. Compaiono solo a chi ha almeno un potere: a un cittadino
 * senza cariche sarebbero una pagina vuota.
 */
function chiaviSchede() {
  const cap = ruoli?.capacita;
  const chiavi = nazioneAmmessa() ? ['start', 'operazioni'] : ['start'];
  if (comeAltri || (cap && (cap.chiedePer?.length || cap.approvaPer?.length || cap.gestisceNazione?.length || cap.admin))) chiavi.push('contratti');
  if (account.admin && !comeAltri) chiavi.push('admin');
  return chiavi;
}

/**
 * "L'area non e' aperta alla tua nazione". Elenca QUALI sono le nazioni
 * ammesse invece di dire solo di no: senza l'elenco l'unica reazione
 * possibile e' chiedere in chat se sia un guasto, e il piu' delle volte
 * la risposta e' che non lo e'.
 *
 * L'elenco arriva dal server (`ammesse`) e non da una costante nel
 * bundle: sarebbe la seconda copia della stessa lista, e si scoprirebbe
 * disallineata il giorno in cui se ne aggiunge una.
 */
function cardNazioneNonAbilitata(nazione) {
  const card = el('div', 'wp-pv-card');
  card.appendChild(el('h2', 'wp-pv-h2', pvT('natTitle')));
  card.appendChild(el('p', 'wp-pv-body', pvT('natBody')));
  // Il nome dell'alleanza arriva dal server insieme all'elenco: server
  // vecchio senza il campo = niente riga, l'elenco resta comunque.
  if (nazione.alleanza) card.appendChild(el('p', 'wp-pv-body', `⚔ ${nazione.alleanza}`));

  const elenco = el('ul', 'wp-pv-nazioni');
  for (const n of nazione.ammesse || []) {
    const li = el('li');
    // La bandiera e' la stessa che la scheda profilo mette accanto al
    // nome: qui riconoscere la propria (o non trovarla) e' il punto.
    const naz = state.nationMap?.get(n.id);
    const url = naz ? getFlagUrl(getNationCode(n.id, naz)) : null;
    if (url) {
      const img = el('img', 'wp-pv-nazione-flag');
      img.src = url; img.alt = ''; img.loading = 'lazy';
      li.appendChild(img);
    }
    li.appendChild(el('span', null, naz?.name || n.nome || n.id));
    elenco.appendChild(li);
  }
  if (elenco.childElementCount) card.appendChild(elenco);

  // Perche' proprio io sono fuori: "non ti sei ancora verificato" si
  // risolve in due minuti, "la tua nazione non c'e'" no. Dirle con lo
  // stesso messaggio manda a chiedere aiuto chi doveva solo finire.
  if (nazione.motivo === 'non_verificato' || nazione.motivo === 'nazione_sconosciuta') {
    card.appendChild(el('p', 'wp-pv-note', pvT('natUnverified')));
  } else {
    const mia = ruoli?.derivati?.countryId;
    const nome = mia ? (state.nationMap?.get(mia)?.name || mia) : pvT('natUnknown');
    card.appendChild(el('p', 'wp-pv-note', `${pvT('natYours')}: ${nome}`));
  }
  return card;
}

function cardOspite() {
  const card = el('div', 'wp-pv-card');
  card.appendChild(el('h2', 'wp-pv-h2', pvT('whatFor')));
  card.appendChild(el('p', 'wp-pv-body', pvT('whatForBody')));
  // location.assign e non fetch: il giro OAuth è una navigazione, deve
  // portarsi dietro il browser fino a Discord e riportarlo indietro.
  card.appendChild(bottone('wp-pv-btn-discord', pvT('signIn'), () => location.assign(loginUrl())));
  card.appendChild(el('p', 'wp-pv-note', pvT('signInNote')));
  return card;
}

/**
 * La card profilo: tutto quello che dice "chi sei" in un posto solo, in
 * alto a sinistra. Nome Discord e personaggio di gioco sono due identita'
 * diverse e vanno lette insieme; bandiera e stemma dell'unita' rendono
 * la cosa riconoscibile prima ancora di leggere.
 *
 * Ci sta dentro anche il "prossimo passo": era una card separata, ma
 * parla di TE, non di quello che puoi fare — accanto alle battaglie
 * sembrava un'altra sezione da guardare.
 */
function cardProfilo() {
  const card = el('div', 'wp-pv-card wp-pv-profilo');

  // ── Discord ─────────────────────────────────────────────────────────
  const testa = el('div', 'wp-pv-profilo-testa');
  if (account.discordAvatar) {
    const img = el('img', 'wp-pv-avatar');
    img.src = account.discordAvatar; img.alt = '';
    img.width = 48; img.height = 48;
    testa.appendChild(img);
  }
  const nomi = el('div', 'wp-pv-profilo-nomi');
  nomi.appendChild(el('strong', 'wp-pv-profilo-pg', account.warUsername || account.discordUsername));
  const sotto = el('span', 'wp-pv-profilo-discord', account.discordUsername);
  nomi.appendChild(sotto);
  testa.appendChild(nomi);
  if (account.admin) testa.appendChild(el('span', 'wp-pv-badge wp-pv-badge-admin', 'admin'));
  card.appendChild(testa);

  const d = ruoli?.derivati;

  // ── Nazione e unita', con bandiera e stemma ────────────────────────
  if (d) {
    const righe = el('div', 'wp-pv-profilo-righe');
    righe.appendChild(rigaProfilo(
      pvT('profileNation'),
      bandieraNazione(d.countryId),
      nomeNazionePv(d.countryId) || pvT('profileNoNation'),
      d.carica ? nomeCarica(d.carica) : null,
    ));
    righe.appendChild(rigaProfilo(
      pvT('profileUnit'),
      d.muAvatar ? immagine(d.muAvatar) : null,
      d.muNome || pvT('profileNoUnit'),
      d.ruoloMu ? pvT(d.ruoloMu) : null,
    ));
    card.appendChild(righe);
  }

  // ── Cosa puoi fare ─────────────────────────────────────────────────
  const cap = ruoli?.capacita || {};
  const elenco = el('ul', 'wp-pv-capacita');
  if (cap.approvaPer?.length) elenco.appendChild(el('li', null, pvT('canApprove')));
  if (cap.chiedePer?.length) elenco.appendChild(el('li', null, pvT('canRequest')));
  if (!elenco.children.length) elenco.appendChild(el('li', 'wp-pv-cap-vuota', pvT('canNothingYet')));
  card.appendChild(elenco);

  const deroghe = renderDeroghe(ruoli?.deroghe, account.admin && comeAltri
    ? { accountId: comeAltri, onCambio: async () => { await caricaRuoli(); render(); } }
    : {});
  if (deroghe) {
    card.appendChild(el('p', 'wp-pv-note', pvT('overridden')));
    card.appendChild(deroghe);
  }

  if (ruoli?.erroreGioco || !ruoli) card.appendChild(el('p', 'wp-pv-note', pvT('roleUnavailable')));

  // ── Azioni sul proprio account ─────────────────────────────────────
  if (!comeAltri) {
    const azioni = el('div', 'wp-pv-azioni');
    azioni.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('refreshRoles'), async () => {
      await caricaRuoli({ refresh: true }); render();
    }));
    if (account.verificato) {
      azioni.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('unlink'), () => conAttesa(async () => {
        account = (await scollegaPersonaggio()).account;
        passo = 'ricerca'; candidati = []; claim = null;
        await caricaRuoli({ refresh: true });
      })));
    }
    azioni.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('signOut'), async () => {
      await logout(); account = null; claim = null; passo = 'ricerca'; candidati = [];
      contoAperto = false; pannelloAdmin = null; azzeraPagine(); render();
    }));
    card.appendChild(azioni);
  }

  const msg = boxMessaggio(); if (msg) card.appendChild(msg);
  return card;
}

function rigaProfilo(etichetta, immagineEl, nome, ruolo) {
  const riga = el('div', 'wp-pv-profilo-riga');
  riga.appendChild(el('span', 'wp-pv-label', etichetta));
  const corpo = el('div', 'wp-pv-profilo-corpo');
  if (immagineEl) corpo.appendChild(immagineEl);
  corpo.appendChild(el('strong', 'wp-pv-profilo-valore', nome));
  riga.appendChild(corpo);
  if (ruolo) riga.appendChild(el('span', 'wp-pv-profilo-ruolo', ruolo));
  return riga;
}

function immagine(url, cls = 'wp-pv-stemma') {
  const i = el('img', cls);
  i.src = url; i.alt = ''; i.loading = 'lazy';
  i.addEventListener('error', () => { i.style.display = 'none'; });
  return i;
}

/** Bandiera dalla stessa sorgente del pannello nazione: nessuna seconda
 *  strada per la stessa immagine. */
function bandieraNazione(countryId) {
  if (!countryId) return null;
  const n = state.nationMap?.get(countryId);
  if (!n) return null;
  const url = getFlagUrl(getNationCode(countryId, n));
  return url ? immagine(url, 'wp-pv-bandiera') : null;
}

function nomeNazionePv(countryId) {
  return state.nationMap?.get(countryId)?.name || null;
}

function boxMessaggio() {
  if (!messaggio) return null;
  const box = el('div', 'wp-pv-msg');
  box.appendChild(el('p', 'wp-pv-msg-testo', messaggio.testo));
  // L'elenco delle aziende lette non è un dettaglio tecnico: è ciò che
  // permette di capire da soli cos'è andato storto (azienda sbagliata,
  // codice scritto male, gioco non ancora aggiornato).
  if (messaggio.aziende?.length) {
    const ul = el('ul', 'wp-pv-aziende');
    for (const nome of messaggio.aziende) ul.appendChild(el('li', null, nome));
    box.appendChild(ul);
  }
  return box;
}

function cardRicerca() {
  const card = el('div', 'wp-pv-card');
  card.appendChild(el('h2', 'wp-pv-h2', pvT('linkTitle')));
  card.appendChild(el('p', 'wp-pv-body', pvT('linkBody')));

  const form = el('form', 'wp-pv-form');
  const lab = el('label', 'wp-pv-label', pvT('nameLabel'));
  lab.htmlFor = 'wp-pv-nome';

  const input = el('input', 'wp-pv-input');
  input.id = 'wp-pv-nome';
  input.type = 'text';
  input.placeholder = pvT('namePh');
  input.autocomplete = 'off';
  input.maxLength = 40;
  input.disabled = occupato;

  const invia = el('button', 'wp-pv-btn wp-pv-btn-primary', occupato ? pvT('searching') : pvT('search'));
  invia.type = 'submit';
  invia.disabled = occupato;

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const nome = input.value.trim();
    conAttesa(async () => {
      const r = await cercaPersonaggio(nome);
      candidati = r.candidati || [];
      if (!candidati.length) { messaggio = { testo: pvT('noCandidates') }; return; }
      passo = 'scelta';
    });
  });

  form.appendChild(lab);
  const riga = el('div', 'wp-pv-riga');
  riga.appendChild(input); riga.appendChild(invia);
  form.appendChild(riga);
  card.appendChild(form);

  const msg = boxMessaggio(); if (msg) card.appendChild(msg);
  // Il focus dopo il render: prima l'elemento non è ancora nel documento.
  queueMicrotask(() => { if (!occupato) input.focus(); });
  return card;
}

function cardScelta() {
  const card = el('div', 'wp-pv-card');
  card.appendChild(el('h2', 'wp-pv-h2', pvT('pickTitle')));

  const lista = el('div', 'wp-pv-candidati');
  for (const c of candidati) {
    const b = el('button', 'wp-pv-candidato');
    b.type = 'button';
    b.disabled = occupato;
    if (c.avatarUrl) {
      const img = el('img', 'wp-pv-avatar wp-pv-avatar-sm');
      img.src = c.avatarUrl; img.alt = ''; img.width = 32; img.height = 32;
      img.loading = 'lazy';
      b.appendChild(img);
    }
    b.appendChild(el('span', 'wp-pv-candidato-nome', c.username));
    b.addEventListener('click', () => conAttesa(async () => {
      claim = await iniziaVerifica(c.warUserId);
      passo = 'codice';
    }));
    lista.appendChild(b);
  }
  card.appendChild(lista);

  card.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('cancel'), () => {
    passo = 'ricerca'; candidati = []; messaggio = null; render();
  }));

  const msg = boxMessaggio(); if (msg) card.appendChild(msg);
  return card;
}

function cardCodice() {
  const card = el('div', 'wp-pv-card');
  card.appendChild(el('h2', 'wp-pv-h2', pvT('codeTitle')));

  const box = el('div', 'wp-pv-codice');
  box.appendChild(el('code', 'wp-pv-codice-testo', claim.code));
  card.appendChild(box);

  card.appendChild(el('p', 'wp-pv-body', pvT('codeBody')));

  // Il tempo che resta si aggiorna da solo: un codice scaduto senza
  // preavviso è la strada più breve per un tentativo sprecato.
  const resta = el('p', 'wp-pv-note');
  const aggiorna = () => {
    const ms = claim ? claim.expiresAt - Date.now() : 0;
    if (ms <= 0) {
      claim = null; passo = 'ricerca';
      messaggio = { testo: pvT('errCodice_scaduto') };
      render();
      return;
    }
    resta.textContent = `${pvT('expiresIn')} ${Math.ceil(ms / 60000)} ${pvT('minutes')}`;
  };
  aggiorna();
  tickScadenza = setInterval(aggiorna, 15000);
  card.appendChild(resta);

  const azioni = el('div', 'wp-pv-azioni');

  const controlla = el('button', 'wp-pv-btn wp-pv-btn-primary', occupato ? pvT('checking') : pvT('checkNow'));
  controlla.type = 'button';
  controlla.disabled = occupato;
  controlla.addEventListener('click', () => conAttesa(async () => {
    const r = await controllaVerifica();
    if (r.ok) { account = r.account; claim = null; await caricaRuoli({ refresh: true }); return; }
    messaggio = r.motivo === 'nessuna_azienda'
      ? { testo: pvT('noCompanies') }
      : { testo: pvT('notFound'), aziende: r.aziende };
  }));
  azioni.appendChild(controlla);

  azioni.appendChild(bottone('wp-pv-btn-quiet', pvT('cancel'), () => conAttesa(async () => {
    await annullaVerifica();
    claim = null; passo = 'ricerca'; candidati = [];
  })));
  card.appendChild(azioni);

  const msg = boxMessaggio(); if (msg) card.appendChild(msg);
  return card;
}

/** Passa a guardare (in sola lettura) quello che vede un altro. */
async function guardaCome(accountId) {
  comeAltri = accountId;
  await caricaRuoli();
  azzeraPagine();
  render();
}

/** Chi si sta guardando, sempre in vista: tutto quello che c'è sotto è suo. */
function strisciaLente() {
  const box = el('div', 'wp-pv-lente');
  const chi = ruoli?.account;
  box.appendChild(el('strong', null, `${pvT('viewingAs')} ${chi ? chi.warUsername || chi.discordUsername : ''}`));
  box.appendChild(el('span', 'wp-pv-note', pvT('readOnlyNote')));
  box.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('backToMe'), async () => {
    comeAltri = null; await caricaRuoli(); azzeraPagine(); render();
  }));
  return box;
}

/** Le pagine in memoria sono di chi si guardava prima: senza buttarle, per un
 *  istante si vedrebbero le proprie richieste attribuite a un'altra persona. */
function azzeraPagine() {
  tavolo = null; quadro = null; operazioni = null;
  cruscotto?.distruggi(); cruscotto = null;
  azzeraAttesa();
}

/** Il tavolo si costruisce una volta sola: ricrearlo ad ogni render
 *  perderebbe il suo stato (modulo aperto, righe caricate) ogni volta che
 *  qualcuno preme un bottone qualsiasi della pagina. */
function creaOTavolo() {
  if (!tavolo) {
    tavolo = creaTavolo({
      ridisegna: render,
      lente: () => comeAltri,
      nomeUnita: (id) => (ruoli?.derivati?.muId === id ? ruoli.derivati.muNome : null),
      apriComeAltri: guardaCome,
      ruoliCambiati: async () => { await caricaRuoli({ refresh: true }); render(); },
    });
  }
  return tavolo;
}

/** Stessa regola del tavolo: costruito una volta, tiene il suo stato
 *  (dati letti, nemici aperti) fra un ridisegno e l'altro. */
function creaOQuadro() {
  if (!quadro) quadro = creaQuadroNazione({
    ridisegna: render, lente: () => comeAltri,
    vaiSezione: (v) => { if (schedaAttiva !== 'start') vaiScheda('start'); creaOCruscotto().vai(v); },
  });
  return quadro;
}

/** Stessa regola: costruita una volta, tiene l'operazione scelta e i
 *  moduli aperti fra un ridisegno e l'altro. La nazione è quella del
 *  quadro: l'amministratore che ne guarda un'altra vede i piani di quella. */
function creaOOperazioni() {
  if (!operazioni) {
    operazioni = creaOperazioni({ ridisegna: render, lente: () => comeAltri, paese: () => quadro?.paese() || null });
  }
  return operazioni;
}

/** Il colore di fondo e la scena ai lati della sezione aperta; null altrove. */
function vestiFondo(pros) {
  if (pros) rootEl.dataset.fondo = pros; else delete rootEl.dataset.fondo;
  rootEl.querySelector('.wp-cr-scena')?.remove();
  if (pros) rootEl.prepend(scenario(pros));
}

/** La mia nazione, a sezioni: costruita una volta, tiene la mappa e le scelte. */
function creaOCruscotto() {
  if (!cruscotto) {
    cruscotto = creaCruscotto({
      ruoli: () => ruoli, account: () => account, quadro: creaOQuadro, tavolo: creaOTavolo,
      lente: () => comeAltri, attesa: contrattiInAttesa, nazioneAmmessa,
      vaiScheda, cambiata: () => { const w = rootEl?.querySelector('.wp-pv'); if (w) w.dataset.pros = cruscotto.prospettiva(); vestiFondo(cruscotto.prospettiva()); },
    });
  }
  return cruscotto;
}

function vaiScheda(k) {
  schedaAttiva = k;
  try { sessionStorage.setItem(SCHEDA_KEY, k); } catch { /* resta per questa apertura */ }
  render();
  rootEl?.scrollTo?.({ top: 0 });
}

function creaOAdmin() {
  if (!pannelloAdmin) {
    pannelloAdmin = creaPannelloAdmin({
      ridisegna: render,
      // "Vedi come" cambia l'identità di tutta l'area, non solo di questa
      // sezione: per questo vive qui e non nel pannello.
      apriComeAltri: guardaCome,
      // Una deroga appena concessa cambia i poteri: ruoli e tavolo vanno
      // riletti, altrimenti restano quelli di un minuto fa. Era un bug
      // reale — si concedeva una carica e il bottone non compariva.
      ruoliCambiati: async () => { await caricaRuoli({ refresh: true }); await tavolo?.ricarica(); render(); },
    });
  }
  return pannelloAdmin;
}

function azzeraAttesa() { attesaContratti = null; attesaChiesta = false; }

// ---------------------------------------------------------------------------
// Le pagine dell'area
// ---------------------------------------------------------------------------

/**
 * I bottoni in cima e la pagina scelta. Si costruisce SOLO la pagina
 * aperta: il tavolo dei contratti non aperto non scarica battaglie, liste
 * permessi e canali — mezza dozzina di richieste risparmiate.
 *
 * Due numeri però devono vedersi dal bottone, a pagina chiusa: quante
 * richieste aspettano la firma di chi guarda, e quanti allarmi nuovi sono
 * arrivati dai confini. Per il secondo la nazione si carica comunque: è
 * la pagina di partenza, e un allarme che si vede solo entrandoci arriva
 * tardi.
 */
function areaSchede(chiavi) {
  const frag = document.createDocumentFragment();
  const q = creaOQuadro();
  if (nazioneAmmessa()) q.precarica();
  if (schedaAttiva === 'start') {
    frag.appendChild(creaOCruscotto().render());
    // Fuori dal perimetro si dice, e si dice perché: senza, chi non trova la
    // sua nazione chiede in chat se sia un guasto.
    if (!nazioneAmmessa() && !comeAltri) frag.appendChild(cardNazioneNonAbilitata(ruoli.nazione));
    if (!comeAltri) frag.appendChild(tuttoIlResto());
  } else if (schedaAttiva === 'operazioni') frag.appendChild(creaOOperazioni().render());
  else if (schedaAttiva === 'contratti') frag.appendChild(creaOTavolo().render());
  else if (schedaAttiva === 'admin') frag.appendChild(creaOAdmin().render());
  return frag;
}

/** «Tutto quello che fa quest'area» (panoramica.js), chiuso in fondo alla
 *  plancia: serve la prima volta, non a ogni apertura. */
function tuttoIlResto() {
  const d = el('details', 'wp-pv-resto');
  d.appendChild(el('summary', null, crT('whatElse')));
  d.open = restoAperto;
  d.addEventListener('toggle', () => { restoAperto = d.open; if (d.open && d.childElementCount < 2) d.appendChild(cardPanoramica(quadro?.accesso())); });
  if (restoAperto) d.appendChild(cardPanoramica(quadro?.accesso()));
  return d;
}

/** Il congresso non è una carica di governo: lo nomina il dizionario di qui. */
const nomeCarica = (c) => (c === 'congress' ? pvT(c) : governmentRoleLabel(c));

/** La barra: chi sei, le pagine. */
function barraArea(chiavi) {
  const barra = el('header', 'wp-pv-barra');
  const conto = el('details', 'wp-pv-conto');
  conto.open = contoAperto;
  conto.addEventListener('toggle', () => { contoAperto = conto.open; });
  const chi = el('summary', 'wp-pv-conto-chi');
  chi.title = crT('profile');
  const visto = comeAltri ? ruoli?.account : account;
  const foto = visto?.discordAvatar || (comeAltri ? null : account.discordAvatar);
  if (foto) chi.appendChild(immagine(foto, 'wp-pv-avatar'));
  const d = ruoli?.derivati;
  const testi = el('span', 'wp-pv-conto-testi');
  testi.appendChild(el('strong', null, visto?.warUsername || visto?.discordUsername || '?'));
  const sotto = el('span', 'wp-pv-conto-ruolo');
  const b = d && bandieraNazione(d.countryId);
  if (b) sotto.appendChild(b);
  sotto.appendChild(el('span', null, (d?.carica && (d.titoloCarica || nomeCarica(d.carica))) || (d?.ruoloMu && pvT(d.ruoloMu)) || nomeNazionePv(d?.countryId) || visto?.discordUsername || ''));
  testi.appendChild(sotto);
  chi.appendChild(testi);
  conto.appendChild(chi);
  conto.appendChild(cardProfilo());
  barra.appendChild(conto);

  if (chiavi) {
    // Le operazioni le vede chi vede la nazione (stessa regola sul server):
    // finché il quadro non ha risposto la pagina resta, e sparisce solo
    // davanti a un no.
    if (quadro?.accesso() === false) chiavi.splice(0, chiavi.length, ...chiavi.filter((k) => k !== 'operazioni'));
    if (!chiavi.includes(schedaAttiva)) schedaAttiva = chiavi[0];
    if (chiavi.length > 1) barra.appendChild(barraSchede(chiavi));
  }
  return barra;
}

function barraSchede(chiavi) {
  const nav = el('nav', 'wp-pv-schede');
  nav.setAttribute('role', 'tablist');
  const voci = {
    start: [nzT('natTitle'), crT('tabHint')],
    operazioni: [opT('tab'), opT('tabHint')],
    contratti: [nzT('secContracts'), nzT('secContractsHint')],
    admin: [nzT('secAdmin'), nzT('secAdminHint')],
  };
  for (const k of chiavi) {
    const [testo, suggerimento] = voci[k];
    const attiva = schedaAttiva === k;
    const b = el('button', `wp-pv-scheda${attiva ? ' attiva' : ''}`);
    b.type = 'button';
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(attiva));
    if (suggerimento) b.title = suggerimento;
    b.appendChild(el('span', null, testo));
    if (k === 'contratti') {
      const n = contrattiInAttesa();
      if (n) {
        const c = el('span', 'wp-pv-scheda-n', String(n));
        c.title = nzT('secWaiting');
        b.appendChild(c);
      }
    }
    if (k === 'start') {
      const n = quadro?.nuovi() || 0;
      if (n) b.appendChild(el('span', 'wp-pv-scheda-n wp-pv-scheda-n-allarme', String(n)));
    }
    if (k === 'operazioni') {
      const n = operazioni?.inCorso() || 0;
      if (n) {
        const c = el('span', 'wp-pv-scheda-n', String(n));
        c.title = opT('tabRunning');
        b.appendChild(c);
      }
    }
    b.addEventListener('click', () => vaiScheda(k));
    nav.appendChild(b);
  }
  // Su un telefono le schede scorrono: quella aperta deve vedersi. Si muove
  // solo la barra, mai la pagina (scrollIntoView sposterebbe anche quella).
  requestAnimationFrame(() => {
    const a = nav.querySelector('.attiva');
    if (a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - nav.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2;
  });
  return nav;
}

/** Quante richieste aspettano la firma di chi guarda. Chiesto una volta
 *  sola a pagina chiusa: una lettura, senza il resto del tavolo. */
function contrattiInAttesa() {
  const t = creaOTavolo();
  const n = t.inAttesa();
  if (n != null) return n;
  if (attesaContratti === null && !attesaChiesta) {
    attesaChiesta = true;
    t.contaAttesa().then((x) => { attesaContratti = x; render(); });
  }
  return attesaContratti;
}

/** "Cosa puoi fare": le funzioni, aperte o no, con il bottone per andarci.
 *  `accessoNazione` lo conosce solo chi ha già il quadro della nazione. */
function cardPanoramica(accessoNazione = null) {
  return creaPanoramica({ account, ruoli, accessoNazione }, vaiScheda);
}

function cardIndisponibile() {
  const card = el('div', 'wp-pv-card wp-pv-card-down');
  card.appendChild(el('h2', 'wp-pv-h2', pvT('unavailable')));
  card.appendChild(el('p', 'wp-pv-body', pvT('unavailableBody')));
  card.appendChild(bottone('wp-pv-btn-quiet', pvT('retry'), () => refresh()));
  return card;
}

/** Vero se c'è un token salvato — non garantisce che valga ancora, serve
 *  solo a decidere se vale la pena chiedere al server. */
export function haSessione() { return Boolean(getToken()); }
