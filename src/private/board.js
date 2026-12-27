/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — battaglie, tavolo, lista permessi
   ------------------------------------------------------------------
   Tre schede, e a ciascuno compaiono solo quelle che lo riguardano:

     · BATTAGLIE   a chi comanda un'unità. Dove posso portarla stasera,
                   ordinate per quanto già si sta pagando.
     · TAVOLO      a tutti quelli che hanno un potere: le richieste, con
                   accanto quello che ha detto il gioco.
     · LISTA       al governo di una nazione: con chi lavoriamo.

   ── DUE COLONNE CHE NON SI FONDONO ─────────────────────────────────
   Sul tavolo, a sinistra quello che hanno detto le persone, a destra
   quello che ha detto il gioco. È il motivo per cui esiste: senza la
   seconda resta una chat con più passaggi; senza la prima non si sa a
   chi il contratto era stato promesso.

   ── I BOTTONI SEGUONO I POTERI, NON I DESIDERI ─────────────────────
   Compaiono solo le azioni che il server accetterebbe da questa
   identità. Un bottone che promette e poi risponde 403 è peggio di un
   bottone assente.
   ══════════════════════════════════════════════════════════════ */

import { pvT, pvErr } from './i18n.js';
import { leggiNumero, mostraNumero } from './numeri.js';
import {
  leggiTavolo, leggiVersioneTavolo, chiediContratto, approvaRichiesta, rifiutaRichiesta,
  segnaAperta, ritiraRichiesta, modificaRichiesta, leggiTag, salvaTag, battaglieInCorso,
  nazioniAmmesse, leggiListaPermessi, aggiungiAllaLista, togliDallaLista,
  leggiCanale, impostaCanale, svuotaTavolo, elencoAlleanze, ApiError,
} from './api.js';
import {
  preparaBattaglie, indicizzaBattaglie, nomeNazione, urlBandiera,
  caricaFinanziatori, finanziatoriDi, finanziamentiRicevuti,
} from './battles.js';
import { creaSelettoreEntita } from './selettori.js';
import { compatto, scelta } from './pezzi.js';
import { tvT } from './i18nTavolo.js';
import { crT } from './i18nCruscotto.js';
import { governmentRoleLabel } from '../shared/government.js';

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

const num = (n) => (n == null ? '—' : Math.round(Number(n)).toLocaleString());

function bottone(cls, testo, onClick) {
  const b = el('button', `wp-pv-btn ${cls}`, testo);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}

/** Ogni quanto si chiede al server "e' cambiato qualcosa?" a scheda aperta. */
const AUTO_OGNI_MS = 8000;

/** La "versione" di un elenco di richieste: quante sono e l'ultima modifica.
 *  ⚠️ Stessa formula di `GET /requests/versione` (server/plusApi/requests.js):
 *  se cambia una, deve cambiare l'altra, o il tavolo si ricaricherebbe ad ogni
 *  controllo (o mai). */
const versioneDi = (righe) => `${righe.length}:${righe.reduce((m, r) => Math.max(m, r.updatedAt || 0), 0)}:${righe.reduce((s, r) => s + (r.posizione || 0), 0)}`;

/**
 * L'ordine delle righe dentro una battaglia: quello della CODA. Le in attesa per
 * ordine di arrivo (chi e' primo sta in alto), poi approvate, poi con l'asta
 * aperta, poi le chiuse (la piu' recente per prima). Prima il server le dava dalla
 * piu' recente: una richiesta riportata davanti dopo un furto finiva in fondo.
 */
const rangoRiga = (r) => (r.status === 'pending' ? 0 : r.status === 'approved' ? (r.openedAt ? 2 : 1) : 3);
function ordineCoda(a, b) {
  const ra = rangoRiga(a); const rb = rangoRiga(b);
  if (ra !== rb) return ra - rb;
  if (ra === 3) return (b.createdAt || 0) - (a.createdAt || 0);
  return ((a.createdAt || 0) - (b.createdAt || 0)) || (a.id - b.id);
}

function quando(ms) {
  if (!ms) return null;
  return new Date(ms).toLocaleString(undefined,
    { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

/** Due errori che esistono solo per i tag; gli altri sono di tutta l'area. */
const detto = (c) => (c === 'nessun_destinatario' ? tvT('errNobody') : c === 'non_puo_approvare' ? tvT('errCannot') : pvErr(c));

export function creaTavolo(ctx) {
  let dati = null;              // { richieste, capacita, lente }
  let battaglie = null;         // preparate e ordinate
  let ammesse = null;           // Set di countryId
  let liste = new Map();        // countryId → lista permessi
  let canali = new Map();       // "tipo:id" → { configurato }
  // I nomi delle alleanze: sedici righe, una fetch per sessione. Servono
  // alla lista permessi, che altrimenti direbbe "questa alleanza" e un id
  // di ventiquattro caratteri.
  let nomiAlleanze = new Map();
  let caricamento = false;
  let errore = null;
  // Quando i dati sono stati letti l'ultima volta (a buon fine): accanto al
  // tasto "Aggiorna", cosi' si sa quanto e' vecchio quello che si guarda.
  let aggiornatoIl = null;
  // Aggiornamento automatico: la versione dei dati che si stanno guardando, il
  // timer che chiede al server se e' cambiata, e la riga "Aggiorna" disegnata per
  // ultima (se non e' piu' nella pagina il tavolo non e' piu' visibile: si smette).
  let versione = null;
  let timerAuto = null;
  let rigaAttuale = null;
  let apertaId = null;          // battaglia con il modulo aperto
  let ricerca = '';             // il filtro dell'elenco battaglie
  // Cio' che si e' scritto nel modulo: sopravvive al ridisegno (un errore del
  // server cancellava tutto) e al cambio di battaglia.
  const bozza = { danno: '', taglia: '', subito: '', nota: '', pro: false, lato: null, unita: null };
  let modificaId = null;        // richiesta che si sta correggendo
  let bozzaModifica = null;
  let ritiroId = null;          // richiesta che si sta ritirando
  let tag = new Map();          // countryId → chi viene taggato (server/plusApi/tag.js)
  const bozzeTag = new Map();
  let occupato = false;
  // Tre sezioni invece di un elenco di schede tutte uguali: si arriva
  // qui per fare UNA cosa, e le altre due non devono essere in mezzo.
  // L'amministrazione stava qui come quarta linguetta; ora è una sezione
  // apribile a sé in main.js, perché non è una cosa di contratti.
  let sezione = null;           // 'battaglie' | 'tavolo' | 'impostazioni'; null = da decidere
  // Le battaglie vive indicizzate per id: il tavolo raggruppa le richieste
  // per battaglia, e per farlo deve sapere se quella battaglia e' ancora
  // aperta e come sta andando.
  let battaglieIdx = new Map();
  // Cosa mostrare del tavolo. Il predefinito e' "quello che aspetta": si
  // apre il tavolo per vedere cosa va deciso, non cosa e' gia' finito —
  // ma lo storico e' un filtro fra gli altri, non una porta separata.
  let filtroStato = 'attive';   // attive | pending | aperte | chiuse | tutte
  let ordine = 'costo';         // costo | danno | recente | attesa
  // Le battaglie richiuse a mano. Un insieme di chi e' CHIUSO e non di chi
  // e' aperto: cosi' una battaglia nuova arriva gia' aperta, che e' quello
  // che si vuole guardare.
  const gruppiChiusi = new Set();
  // Con quale cappello si sta guardando il tavolo. Chi ha un solo ruolo
  // non vede nemmeno la scelta: sarebbe una domanda con una risposta sola.
  let cappello = 'governo';     // 'governo' | 'comandante'

  const stretto = () => window.innerWidth < 1000;

  async function carica() {
    caricamento = true; errore = null; ctx.ridisegna();
    const lente = ctx.lente();
    try {
      dati = await leggiTavolo({ asAccount: lente });

      const cap = dati.capacita || {};
      // Le battaglie servono a due mestieri diversi. Al comandante come
      // ELENCO di dove portare l'unita' — e li' ha senso solo per chi puo'
      // chiedere. Al ministro come CONTESTO delle righe che deve decidere:
      // un budget senza accanto la battaglia che lo giustifica e' una cifra
      // e basta. Per questo l'indice si costruisce sempre, e l'elenco no.
      if (cap.chiedePer?.length || cap.approvaPer?.length || cap.admin) {
        const [p, b] = await Promise.all([
          cap.chiedePer?.length
            ? nazioniAmmesse({ asAccount: lente }).catch(() => ({ countryIds: [] }))
            : Promise.resolve({ countryIds: [] }),
          battaglieInCorso().catch(() => []),
        ]);
        ammesse = new Set(p.countryIds || []);
        battaglieIdx = indicizzaBattaglie(b, ammesse);
        if (cap.chiedePer?.length) {
          battaglie = await preparaBattaglie(b, ammesse);
          // Le stesse battaglie, ma queste hanno dentro la taglia gia'
          // pagata: costa una batch sola ed e' utile anche al tavolo.
          for (const x of battaglie) battaglieIdx.set(x.id, x);
        }
        // Una fetch per sessione, non una per battaglia: si scarica la
        // lista globale dei bonifici e la si filtra in memoria.
        caricaFinanziatori().then(() => ctx.ridisegna());
      }

      // Le liste permessi delle nazioni che questa persona governa.
      liste = new Map();
      // Una lista che non si legge non deve rompere la vista.
      await Promise.all((cap.gestisceNazione || []).map((cid) => leggiListaPermessi(cid, { asAccount: lente }).then((l) => liste.set(cid, l), () => {})));
      // Chi viene taggato: un server non ancora aggiornato risponde 404 e la
      // scheda non compare.
      const nuovi = new Map();
      await Promise.all((cap.gestisceNazione || []).map((cid) => leggiTag(cid, { asAccount: lente }).then((t) => nuovi.set(cid, t), () => {})));
      tag = nuovi;

      // I nomi delle alleanze servono solo a chi ha una lista da leggere:
      // e' una fetch, e non si paga a chi non la usera'.
      if (liste.size && !nomiAlleanze.size) {
        try {
          nomiAlleanze = new Map((await elencoAlleanze()).map((a) => [a.id, a.nome]));
        } catch { /* si mostra l'id: brutto, ma non e' un guasto */ }
      }

      // I canali di avviso: uno per ogni nazione che governa e per ogni
      // unita' che comanda. Si legge solo SE e' configurato, mai l'URL —
      // contiene il token del canale, e chi lo legge puo' scriverci
      // dentro per sempre.
      canali = new Map();
      const ambiti = [...(cap.gestisceNazione || []).map((id) => ['country', id]), ...(cap.chiedePer || []).map((id) => ['mu', id])];
      await Promise.all(ambiti.map(([tipo, id]) => leggiCanale(tipo, id).then((c) => canali.set(`${tipo}:${id}`, c), () => {})));
    } catch (err) {
      errore = err instanceof ApiError ? detto(err.codice) : pvT('errErrore_server');
    } finally {
      caricamento = false;
      if (!errore) aggiornatoIl = Date.now();
      // La versione di CIO' CHE SI VEDE adesso: il prossimo controllo la
      // confronta con quella del server.
      if (dati?.richieste) versione = versioneDi(dati.richieste);
      ctx.ridisegna();
    }
  }

  /**
   * Il controllo automatico. Ogni pochi secondi chiede al server la versione
   * delle richieste e, SE E' CAMBIATA, ricarica: una richiesta nuova, una
   * modifica, un'approvazione, un'asta aperta o chiusa — fatte da chiunque,
   * dal sito o dal bot Discord — compaiono senza premere "Aggiorna".
   *
   * Non ricarica quando farlo farebbe danni:
   *  · scheda nascosta o overlay chiuso (nessuno guarda);
   *  · si sta gia' caricando o agendo;
   *  · un modulo di richiesta e' aperto, o il cursore e' dentro un campo / un
   *    menu: il ridisegno riscrive la pagina e cancellerebbe cio' che si sta
   *    digitando. Si riprova al giro dopo.
   * Un errore di rete non si mostra: e' un controllo di sfondo, e il tasto
   * "Aggiorna" resta per chi vuole forzare.
   */
  const scrive = () => Boolean((sezione === 'battaglie' && apertaId) || modificaId || ritiroId || sezione === 'impostazioni');
  async function controllaNovita() {
    // La riga "Aggiorna" fuori dalla pagina = il tavolo non e' la pagina aperta
    // (si e' passati ad un'altra scheda dell'area): si ferma il timer.
    if (!rigaAttuale?.isConnected) { fermaAuto(); return; }
    if (document.hidden) return;
    const overlay = document.getElementById('wp-private-overlay');
    if (overlay && !overlay.classList.contains('open')) return;
    if (caricamento || occupato || scrive() || !dati || versione == null) return;
    const attivo = document.activeElement;
    if (attivo && /^(INPUT|TEXTAREA|SELECT)$/.test(attivo.tagName)) return;

    try {
      const { versione: nuova } = await leggiVersioneTavolo({ asAccount: ctx.lente() });
      // Nel frattempo la persona puo' aver cominciato a scrivere o ad agire.
      if (nuova && nuova !== versione && !caricamento && !occupato && !scrive()) await carica();
    } catch { /* controllo di sfondo: si riprova al giro dopo */ }
  }

  function avviaAuto() {
    if (timerAuto) return;
    timerAuto = setInterval(() => { controllaNovita(); }, AUTO_OGNI_MS);
  }

  function fermaAuto() {
    if (timerAuto) { clearInterval(timerAuto); timerAuto = null; }
  }

  /** "Aggiorna": rilegge richieste, battaglie e liste. Il tavolo si riscrive da
   *  solo solo quando si agisce; chi lo tiene aperto per vedere se arriva una
   *  richiesta nuova non ha altro modo di saperlo che ricaricare la pagina. */
  function rigaAggiorna() {
    const riga = el('div', 'wp-pv-aggiorna-riga');
    // Il tavolo e' sulla pagina: si tiene d'occhio (vedi controllaNovita).
    rigaAttuale = riga;
    avviaAuto();
    if (aggiornatoIl) {
      const ora = new Date(aggiornatoIl).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      riga.appendChild(el('span', 'wp-pv-note', `${pvT('updatedAt')} ${ora}`));
    }
    const b = bottone('wp-pv-btn-quiet wp-pv-btn-small', caricamento ? '…' : `↻ ${pvT('refreshBoard')}`, () => {
      if (!caricamento && !occupato) carica();
    });
    b.disabled = caricamento || occupato;
    riga.appendChild(b);
    return riga;
  }

  async function azione(fn) {
    if (occupato) return;
    occupato = true; errore = null; ctx.ridisegna();
    try { await fn(); await carica(); }
    catch (err) {
      errore = err instanceof ApiError ? detto(err.codice) : pvT('errErrore_server');
      // Il tetto superato dice anche quanto si puo' chiedere (danno o taglia).
      if (err instanceof ApiError && err.dati?.tetto != null) errore += ` (max ${Number(err.dati.tetto).toLocaleString()})`;
    }
    finally { occupato = false; ctx.ridisegna(); }
  }

  /** Salva chi si tagga e rilegge solo quello, non tutto il tavolo: la scheda
   *  cambia subito. */
  async function salvaDestinatari(countryId, scelta) {
    if (occupato) return;
    occupato = true; errore = null; ctx.ridisegna();
    try { await salvaTag(countryId, scelta); tag.set(countryId, await leggiTag(countryId)); bozzeTag.delete(countryId); }
    catch (err) { errore = err instanceof ApiError ? detto(err.codice) : pvT('errErrore_server'); }
    finally { occupato = false; ctx.ridisegna(); }
  }

  /** Tutte le schede, in un frammento: chi le monta decide dove. */
  function render() {
    try { return disegnaSezioni(); }
    catch (err) {
      // Un guasto in una sezione non deve portarsi via profilo e ruoli:
      // si perde la sezione, non la pagina.
      console.error('[tavolo] disegno fallito:', err);
      const f = document.createDocumentFragment();
      f.appendChild(el('p', 'wp-pv-error', pvT('errErrore_server')));
      f.appendChild(el('p', 'wp-pv-note', String(err?.message || err)));
      return f;
    }
  }

  function disegnaSezioni() {
    const frag = document.createDocumentFragment();

    if (!dati && !caricamento) carica();
    if (!dati) {
      if (errore) frag.appendChild(el('p', 'wp-pv-error', errore));
      if (caricamento) frag.appendChild(el('p', 'wp-pv-note', crT('loading')));
      return frag;
    }

    const cap = dati.capacita || {};
    const puoChiedere = Boolean(cap.chiedePer?.length) && !dati.lente;
    const haImpostazioni = (liste.size || canali.size) && !dati.lente;

    const sezioni = [];
    sezioni.push(['tavolo', tvT('secBoard')]);
    if (puoChiedere) sezioni.push(['battaglie', tvT('secAsk')]);
    if (haImpostazioni) sezioni.push(['impostazioni', pvT('settingsTitle')]);

    // Si parte da dove c'e' da fare: chi ha richieste sul tavolo le vede, un
    // comandante che non ne ha nessuna trova subito dove chiederne.
    sezione ??= puoChiedere && !cap.approvaPer?.length && !dati.richieste.some((r) => APERTI.includes(r.status)) ? 'battaglie' : 'tavolo';
    if (!sezioni.some(([k]) => k === sezione)) sezione = 'tavolo';

    const testa = el('div', 'wp-tv-barra');
    if (sezioni.length > 1) testa.appendChild(barraSezioni(sezioni));
    testa.appendChild(rigaAggiorna());
    frag.appendChild(testa);
    // Un errore del modulo si legge nel modulo, accanto a cio' che va corretto.
    const nelModulo = (sezione === 'battaglie' && apertaId) || (sezione === 'tavolo' && modificaId);
    if (errore && !nelModulo) frag.appendChild(el('p', 'wp-pv-error', errore));

    if (sezione === 'battaglie') frag.appendChild(paginaChiedi(cap));
    else if (sezione === 'tavolo') frag.appendChild(cardTavolo(cap));
    else {
      const imp = el('div', 'wp-tv-impostazioni');
      for (const [cid, t] of tag) imp.appendChild(cardTag(cid, t));
      for (const [cid, lista] of liste) imp.appendChild(cardLista(cid, lista));
      if (canali.size) imp.appendChild(cardCanali());
      frag.appendChild(imp);
    }
    return frag;
  }

  function barraSezioni(sezioni) {
    const barra = el('nav', 'wp-pv-sezioni');
    for (const [chiave, testo] of sezioni) {
      const b = el('button', `wp-pv-sezione${sezione === chiave ? ' attiva' : ''}`, testo);
      b.type = 'button';
      b.addEventListener('click', () => { sezione = chiave; errore = null; ctx.ridisegna(); });
      barra.appendChild(b);
    }
    return barra;
  }

  // ── Chiedere un contratto ─────────────────────────────────────────────
  // Rifatta il 2026-12-27. Prima ogni battaglia era una scheda alta con in fondo
  // un bottone, e il modulo si apriva li' dentro, in colonna: con venti battaglie
  // si scorreva piu' di quanto si scegliesse, e mandandone due di fila si
  // riscriveva tutto da capo. Adesso sono due meta' della stessa pagina: a
  // sinistra l'elenco, una riga per battaglia; a destra il modulo, che resta dov'e'
  // e tiene cio' che si e' scritto (`bozza`) mentre si cambia battaglia.
  function paginaChiedi(cap) {
    const box = el('div', 'wp-tv-chiedi');
    const lista = el('div', 'wp-tv-elenco');
    box.appendChild(lista);
    if (!battaglie || !battaglie.length) {
      lista.appendChild(el('p', 'wp-cr-vuoto', battaglie ? pvT('noBattlesFor') : '…'));
      return box;
    }

    const cerca = el('input', 'wp-pv-input wp-tv-cerca');
    cerca.type = 'search'; cerca.placeholder = tvT('search'); cerca.value = ricerca;
    cerca.setAttribute('aria-label', tvT('search'));
    const testa = el('div', 'wp-tv-btl wp-tv-btl-testa');
    testa.append(el('span', null, tvT('colBattle')), el('span', null, tvT('colDamage')), el('span', 'num', pvT('bountyPaid')));
    const righe = battaglie.map((b) => [b, rigaBattaglia(b)]);
    const filtra = () => {
      const q = ricerca.trim().toLocaleLowerCase();
      for (const [b, nodo] of righe) nodo.hidden = Boolean(q) && !`${b.etichetta} ${b.regione || ''} ${b.parti.map((p) => p.nome).join(' ')}`.toLocaleLowerCase().includes(q);
    };
    cerca.addEventListener('input', () => { ricerca = cerca.value; filtra(); });
    filtra();
    lista.append(cerca, testa, ...righe.map(([, n]) => n));

    const scelta = battaglie.find((b) => b.id === apertaId);
    const modulo = el('aside', 'wp-tv-modulo');
    if (scelta) modulo.appendChild(moduloRichiesta(scelta, cap));
    else modulo.append(el('h3', 'wp-pv-h3', tvT('pick')), el('p', 'wp-pv-note', tvT('pickBody')));
    // Su schermo stretto le due meta' non stanno affiancate: il modulo va
    // subito sotto la riga scelta, non in fondo a venti battaglie.
    if (scelta && stretto()) righe.find(([b]) => b === scelta)[1].after(modulo);
    else box.appendChild(modulo);
    return box;
  }

  function rigaBattaglia(b) {
    const box = el('button', `wp-tv-btl${apertaId === b.id ? ' scelta' : ''}`);
    box.type = 'button';
    box.setAttribute('aria-pressed', String(apertaId === b.id));
    box.addEventListener('click', () => { apertaId = apertaId === b.id && stretto() ? null : b.id; errore = null; ctx.ridisegna(); });
    const nome = el('span', 'wp-tv-btl-nome');
    nome.appendChild(el('strong', null, b.regione || b.etichetta));
    const mie = dati.richieste.filter((r) => r.battleId === b.id && APERTI.includes(r.status) && dati.capacita?.chiedePer?.includes(r.muId)).length;
    if (mie) nome.appendChild(el('span', 'wp-tv-mie', tvT('mine', { n: mie })));
    const fin = finanziatoriDi(b);
    if (fin?.perParte.length) {
      nome.appendChild(el('span', 'wp-cr-nota', `${pvT('financiers')}: ${fin.perParte.flatMap((p) => p.voci).slice(0, 3).map((v) => `${nomeNazione(v.from) || '?'} ${num(v.money)}`).join(', ')}`));
    }
    const taglia = el('span', 'num'); taglia.appendChild(el('strong', null, b.taglia == null ? '—' : num(b.taglia)));
    box.append(nome, scontro(b), taglia);
    return box;
  }

  /** I due lati su una barra sola: chi sta davanti si vede da dove cade il
   *  confine. Il lato che non accetta la tua unita' e' spento. */
  function scontro(b) {
    const box = el('span', 'wp-tv-scontro');
    const tot = b.parti.reduce((s, p) => s + p.danno, 0);
    const barra = el('span', 'wp-tv-scontro-barra');
    for (const p of b.parti) {
      const lato = el('span', `wp-tv-lato${p.ammessa === false ? ' esclusa' : ''}`);
      if (p.bandiera) {
        const f = el('img', 'wp-cr-bandiera'); f.src = p.bandiera; f.alt = ''; f.loading = 'lazy';
        f.addEventListener('error', () => f.remove()); lato.appendChild(f);
      }
      lato.append(el('span', 'wp-tv-lato-nome', p.nome || '?'), el('span', 'wp-cr-nota', compatto(p.danno)));
      lato.dataset.tip = `${p.nome || '?'}, ${p.side === 'attacker' ? pvT('sideAttacker') : pvT('sideDefender')}\n${num(p.danno)}`;
      box.appendChild(lato);
      const i = el('i'); i.style.width = `${tot ? (p.danno / tot) * 100 : 50}%`; if (p.colore) i.style.background = p.colore;
      barra.appendChild(i);
    }
    box.appendChild(barra);
    return box;
  }

  /** Il modulo: per una battaglia nuova o, con `r`, per correggere una richiesta
   *  che aspetta. Stesso modulo perche' sono gli stessi numeri. */
  function moduloRichiesta(b, cap, r = null) {
    const form = el('form', 'wp-pv-form wp-tv-form');
    const z = r ? (bozzaModifica ??= { danno: mostraNumero(r.minDamage), taglia: String(r.perK ?? ''), subito: r.burstDamage ? mostraNumero(r.burstDamage) : '', nota: r.note || '', pro: r.professionalsOnly }) : bozza;
    if (!r) {
      const t = el('div', 'wp-tv-form-testa');
      t.append(el('strong', 'wp-tv-form-titolo', b.regione || b.etichetta));
      const x = bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('cancel'), () => { apertaId = null; errore = null; ctx.ridisegna(); });
      t.appendChild(x); form.appendChild(t);
    }

    // Solo gli schieramenti la cui nazione ammette questa unità: gli altri non
    // sono una scelta, sono un rifiuto rimandato.
    let lato = b?.lati?.find((s) => `${s.side}|${s.countryId}` === z.lato) || b?.lati?.[0] || null;
    let unita = cap.chiedePer?.includes(z.unita) ? z.unita : cap.chiedePer?.[0];
    const opzioni = (voci, attiva, onCambio, nome) => {
      const g = el('div', 'wp-cr-scelta wp-tv-opzioni'); g.setAttribute('role', 'radiogroup'); g.setAttribute('aria-label', nome);
      const nodi = voci.map(([k, testo, icona]) => {
        const o = el('button', k === attiva ? 'attiva' : ''); o.type = 'button';
        o.setAttribute('role', 'radio'); o.setAttribute('aria-checked', String(k === attiva));
        if (icona) { const f = el('img', 'wp-cr-bandiera'); f.src = icona; f.alt = ''; f.addEventListener('error', () => f.remove()); o.appendChild(f); }
        o.appendChild(el('span', null, testo));
        o.addEventListener('click', () => { for (const x of nodi) { x.classList.toggle('attiva', x === o); x.setAttribute('aria-checked', String(x === o)); } onCambio(k); aggiorna(); });
        return o;
      });
      g.append(...nodi);
      return etichetta(nome, g);
    };
    if (!r) {
      form.appendChild(opzioni(b.lati.map((s) => [`${s.side}|${s.countryId}`, s.nome || nomeNazione(s.countryId) || '?', urlBandiera(s.countryId)]),
        lato && `${lato.side}|${lato.countryId}`, (k) => { z.lato = k; lato = b.lati.find((s) => `${s.side}|${s.countryId}` === k); }, pvT('side')));
      if (cap.chiedePer.length > 1) form.appendChild(opzioni(cap.chiedePer.map((id) => [id, ctx.nomeUnita?.(id) || id]), unita, (k) => { z.unita = k; unita = k; }, pvT('unit')));
    }

    // ── Danno, tariffa, danno subito ───────────────────────────────────
    // ⚠️ Campi di TESTO e non `type=number` (dal 2026-11-18): si scrive "10M",
    // "500k", "1,5m" come in chat e nel bot (numeri.js). Accanto si vede come e'
    // stato CAPITO: uno zero di troppo salta all'occhio.
    const campoNumero = (chiave, titolo, segnaposto, sotto, obbligatorio) => {
      const c = campo('text', titolo, segnaposto, { obbligatorio });
      c.input.inputMode = 'decimal'; c.input.value = z[chiave] || '';
      c.sotto = el('span', 'wp-pv-suggerimento', sotto || ''); c.wrap.appendChild(c.sotto); c.base = sotto || '';
      c.input.addEventListener('input', () => { z[chiave] = c.input.value; aggiorna(); });
      return c;
    };
    const danno = campoNumero('danno', pvT('minDamage'), '10M', '', true);
    const taglia = campoNumero('taglia', pvT('bountyL'), '0.08', pvT('bountyHint'), true);
    const subito = campoNumero('subito', tvT('burst'), '2M', tvT('burstHint'));
    const scalini = el('div', 'wp-pv-scalini-riga');
    for (const v of [500000, 1000000, 2000000, 5000000, 10000000]) {
      const s = el('button', 'wp-pv-scalino', v >= 1000000 ? `${v / 1000000}M` : `${v / 1000}k`); s.type = 'button';
      s.addEventListener('click', () => { danno.input.value = s.textContent; z.danno = s.textContent; aggiorna(); });
      scalini.appendChild(s);
    }
    danno.wrap.insertBefore(scalini, danno.sotto);
    const due = el('div', 'wp-tv-due'); due.append(taglia.wrap, subito.wrap);

    const nota = campo('text', pvT('noteL'), pvT('notePh')); nota.input.value = z.nota || ''; nota.input.maxLength = 500;
    nota.input.addEventListener('input', () => { z.nota = nota.input.value; });
    // Non una spunta muta: e' la sola difesa tecnica contro il furto del
    // contratto, e chi non sa cosa fa non la usa.
    const pro = el('label', 'wp-pv-opzione'); const proBox = el('input'); proBox.type = 'checkbox'; proBox.checked = Boolean(z.pro);
    proBox.addEventListener('change', () => { z.pro = proBox.checked; });
    const proTesti = el('span', 'wp-pv-opzione-testi');
    proTesti.append(el('strong', null, pvT('proOnly')), el('span', 'wp-pv-suggerimento', pvT('proOnlyHint')));
    pro.append(proBox, proTesti);

    // Il totale non si chiede, si calcola: e' il numero che esce davvero dal
    // tesoro, ed e' guardandolo che ci si accorge dello zero di troppo.
    const totale = el('div', 'wp-tv-totale'); const totTesto = el('span', 'wp-cr-nota'); const totVal = el('strong', null, '—');
    totale.append(totTesto, totVal);
    const invia = el('button', 'wp-pv-btn wp-pv-btn-primary', r ? tvT('save') : pvT('send')); invia.type = 'submit';

    const D = () => leggiNumero(danno.input.value); const T = () => leggiNumero(taglia.input.value, { decimali: true }); const S = () => leggiNumero(subito.input.value);
    const budget = () => ((D() || 0) / 1000) * (T() || 0);
    function aggiorna() {
      const capito = (c, v) => { const pieno = c.input.value.trim() !== ''; c.sotto.textContent = !pieno ? c.base : Number.isFinite(v) ? `= ${mostraNumero(v)}` : '?'; };
      capito(danno, D()); capito(subito, S());
      const v = budget();
      totTesto.textContent = tvT('costs', { n: nomeNazione(r ? r.countryId : lato?.countryId) || '—' });
      totVal.textContent = v > 0 ? v.toLocaleString(undefined, { maximumFractionDigits: 2 }) : '—';
      invia.disabled = occupato || !(D() >= 1000) || !(T() >= 0.001 && T() <= 5) || (subito.input.value.trim() !== '' && !(S() >= 1000));
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (invia.disabled) return;
      const numeri = { minDamage: D(), perK: T(), professionalsOnly: proBox.checked, note: nota.input.value.trim() || null };
      azione(async () => {
        if (r) { await modificaRichiesta(r.id, { ...numeri, burstDamage: S() || 0 }); modificaId = null; bozzaModifica = null; return; }
        // Si manda il totale calcolato, che e' cio' che l'asta vuole, e anche la
        // tariffa: il tavolo mostra quella, il gioco quello.
        await chiediContratto({
          ...numeri, battleId: b.id, battleLabel: b.etichetta, side: lato.side, countryId: lato.countryId,
          muId: unita, muNome: ctx.nomeUnita?.(unita) || null, budget: budget() || null, ...(S() ? { burstDamage: S() } : {}),
        });
        apertaId = null; z.nota = '';
        // Mandata: si va a vederla in coda, che e' la conferma migliore.
        sezione = 'tavolo'; cappello = 'comandante'; filtroStato = 'attive';
      });
    });

    form.append(danno.wrap, due, nota.wrap, pro, totale);
    if (errore) form.appendChild(el('p', 'wp-pv-error', errore));
    const piede = el('div', 'wp-pv-azioni'); piede.appendChild(invia);
    if (r) piede.append(bottone('wp-pv-btn-quiet', pvT('cancel'), () => { modificaId = null; bozzaModifica = null; errore = null; ctx.ridisegna(); }), el('span', 'wp-cr-nota', tvT('editNote')));
    form.appendChild(piede);
    aggiorna();
    return form;
  }

  // ── Tavolo ───────────────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════
  // UNA BATTAGLIA, UNA SCHEDA
  // ------------------------------------------------------------------
  // Il tavolo era un elenco piatto di richieste, ordinato per niente.
  // Funzionava finché ce n'erano tre. Un capo di stato però non decide
  // una richiesta per volta: decide UNA BATTAGLIA — quante unità ci
  // stanno andando, quanto gli costerebbe dire di sì a tutte, quanto ha
  // già messo sul tavolo e quanto gliel'hanno pagato gli alleati. Quelle
  // quattro cifre, sparse su righe scollegate, non le somma nessuno a
  // mente.
  //
  // Quindi: le richieste si raggruppano per battaglia, ogni gruppo porta
  // i suoi totali, e i totali di tutte le battaglie stanno in cima.
  //
  // ⚠️ I QUATTRO NUMERI NON SONO LA STESSA COSA, e restano distinti anche
  // dove sommarli sarebbe comodo:
  //   · in attesa   quanto costerebbe approvare tutto quello che aspetta
  //   · approvato   detto sì, asta non ancora aperta: impegnato, non uscito
  //   · aperto      messo davvero all'asta — il valore VERO se lo sappiamo
  //                 (`apertBudget`), perché un contratto quasi mai combacia
  //                 con la richiesta: si chiedono 4M a 0,10 e se ne aprono
  //                 3,9M a 0,08
  //   · ricevuto    arrivato nel tesoro da altre nazioni mentre la
  //                 battaglia era aperta
  // Il quarto NON è una spesa e non va sottratto dagli altri: è un fatto
  // che sta accanto, e chi guarda decide da sé se si compensano.
  // ══════════════════════════════════════════════════════════════════

  const APERTI = ['pending', 'approved'];

  /** I soldi di un insieme di righe, nei tre stati che non si sommano. */
  function soldiDi(righe) {
    let attesa = 0; let approvato = 0; let aperto = 0;
    for (const r of righe) {
      const b = Number(r.budget) || 0;
      // Aperta all'asta: conta come è stata aperta DAVVERO, quando lo
      // sappiamo. È il secondo numero quello che esce dal tesoro.
      if (r.openedAt) aperto += (r.apertBudget != null ? Number(r.apertBudget) : b);
      else if (r.status === 'approved') approvato += b;
      else if (r.status === 'pending') attesa += b;
    }
    return { attesa, approvato, aperto };
  }

  /** Quanto è arrivato da altre nazioni, senza contare due volte la stessa
   *  coppia battaglia+nazione: due richieste sulla stessa battaglia
   *  guardano lo stesso tesoro e la stessa finestra. */
  function ricevutoDi(righe) {
    const viste = new Set();
    let totale = 0; let noto = false; let fuoriPortata = false;
    for (const r of righe) {
      const chiave = `${r.battleId}:${r.countryId}`;
      if (viste.has(chiave)) continue;
      viste.add(chiave);
      const b = battaglieIdx.get(r.battleId);
      // Battaglia non più fra le vive: non sappiamo quando è cominciata,
      // quindi non sappiamo su che finestra guardare. Zero sarebbe una
      // bugia — si dichiara che manca.
      if (!b?.inizio) { fuoriPortata = true; continue; }
      const f = finanziamentiRicevuti(r.countryId, b.inizio, Date.now());
      if (!f) continue;
      noto = true;
      if (f.fuoriPortata) fuoriPortata = true;
      totale += f.totale;
    }
    return { totale, noto, fuoriPortata };
  }

  const inGioco = (r) => Boolean(r.openedAt) && r.status !== 'closed';
  const chiusa = (r) => !APERTI.includes(r.status);

  const FILTRI = [
    ['attive', 'fltActive', (r) => APERTI.includes(r.status)],
    ['pending', 'fltPending', (r) => r.status === 'pending'],
    ['aperte', 'fltOpened', inGioco],
    ['chiuse', 'fltClosed', chiusa],
    ['tutte', 'fltAll', () => true],
  ];

  function cardTavolo(cap) {
    const card = el('div', 'wp-tv-tavolo');

    // ── Due mestieri, due elenchi ──────────────────────────────────────
    // Chi comanda un'unita' E siede in un governo vedeva le stesse righe
    // per due ragioni diverse, senza sapere quale: "l'ho chiesta io" e
    // "devo deciderla io" sono domande opposte, e mescolarle rende il
    // tavolo illeggibile proprio a chi ne ha piu' bisogno.
    const comeComandante = (r) => cap.chiedePer?.includes(r.muId);
    const comeGoverno = (r) => cap.approvaPer?.includes(r.countryId);

    const haDueCappelli = Boolean(cap.chiedePer?.length) && Boolean(cap.approvaPer?.length);
    if (!haDueCappelli) cappello = cap.approvaPer?.length ? 'governo' : 'comandante';

    // Un amministratore senza lente vede tutto: non e' un cappello, e'
    // l'assenza di cappelli.
    const suoi = cap.admin && !dati.lente && !haDueCappelli
      ? dati.richieste
      : dati.richieste.filter(cappello === 'governo' ? comeGoverno : comeComandante);

    if (haDueCappelli) card.appendChild(scegliCappello(cap));

    // La frase dice cosa c'e' da fare; i totali sotto si calcolano su TUTTE le
    // righe di questo cappello, non su quelle filtrate: "quanto ho speso" non
    // deve cambiare perché sto guardando solo quelle che aspettano.
    const inCoda = suoi.filter((r) => r.status === 'pending').length;
    const vive = suoi.filter((r) => APERTI.includes(r.status)).length;
    const testa = el('div', 'wp-tv-testa');
    testa.appendChild(el('h2', 'wp-cr-frase', cappello === 'governo'
      ? (inCoda === 1 ? tvT('decide1') : inCoda ? tvT('decide', { n: inCoda }) : tvT('decide0'))
      : (vive ? tvT('going', { n: vive }) : tvT('going0'))));
    testa.appendChild(strisciaTotali(suoi));
    card.appendChild(testa);
    card.appendChild(barraFiltri(suoi, cap));

    const filtro = (FILTRI.find(([k]) => k === filtroStato) || FILTRI[0])[2];
    const visibili = suoi.filter(filtro);
    if (!visibili.length) {
      card.appendChild(el('p', 'wp-cr-vuoto', suoi.length ? pvT('noneForFilter') : pvT('empty')));
      return card;
    }
    for (const g of raggruppa(visibili)) card.appendChild(cardGruppo(g, cap));
    return card;
  }

  /** I quattro numeri in cima: cosa aspetta, cosa è impegnato, cosa è
   *  uscito, cosa è arrivato. */
  function strisciaTotali(righe) {
    const { attesa, approvato, aperto } = soldiDi(righe);
    const ric = ricevutoDi(righe);

    const box = el('div', 'wp-pv-totali');
    const voce = (chiave, valore, cls, suggerimento) => {
      const v = el('div', `wp-pv-totale-voce${cls ? ` ${cls}` : ''}`);
      v.appendChild(el('span', 'wp-pv-label', chiave ? pvT(chiave) : tvT('waiting')));
      v.appendChild(el('strong', 'wp-pv-totale-val', valore));
      if (suggerimento) v.appendChild(el('span', 'wp-pv-suggerimento', suggerimento));
      box.appendChild(v);
    };

    voce(cappello === 'governo' ? 'sumWaiting' : null, num(attesa), 'wp-pv-totale-attesa');
    voce('sumApproved', num(approvato));
    voce('sumOpened', num(aperto), null, pvT('sumOpenedHint'));
    // "Non lo sappiamo" e "nessuno ha mandato niente" non disegnano lo
    // stesso zero: il primo è un buco di copertura dell'archivio bonifici.
    voce('sumReceived', ric.noto ? num(ric.totale) : '—', 'wp-pv-totale-ric',
      ric.fuoriPortata ? pvT('receivedPartial') : null);
    return box;
  }

  /** Le linguette di stato con quanto c'è dietro ciascuna, l'ordinamento
   *  e — a chi amministra — lo svuota-tavolo. */
  function barraFiltri(righe, cap) {
    const barra = el('div', 'wp-pv-barra-filtri');

    const chip = el('div', 'wp-pv-chip-riga');
    for (const [chiave, etich, fn] of FILTRI) {
      const n = righe.filter(fn).length;
      const b = el('button', `wp-pv-chip${filtroStato === chiave ? ' attivo' : ''}`);
      b.type = 'button';
      b.appendChild(el('span', null, chiave === 'pending' && cappello !== 'governo' ? tvT('waiting') : pvT(etich)));
      b.appendChild(el('span', 'wp-pv-chip-n', String(n)));
      // Una linguetta vuota si mostra ma non si preme: toglierla farebbe
      // ballare la barra ad ogni cambio di stato, e cercare "chiuse" dove
      // ieri stava è peggio che trovarla spenta.
      b.disabled = !n && chiave !== 'tutte';
      b.addEventListener('click', () => { filtroStato = chiave; ctx.ridisegna(); });
      chip.appendChild(b);
    }
    barra.appendChild(chip);

    const coda = el('div', 'wp-pv-barra-coda');
    const ord = el('select', 'wp-pv-select wp-pv-select-piccola');
    for (const [v, k] of [['costo', 'sortCost'], ['danno', 'sortDamage'],
      ['attesa', 'sortWaiting'], ['recente', 'sortRecent']]) {
      const o = el('option', null, pvT(k)); o.value = v;
      if (ordine === v) o.selected = true;
      ord.appendChild(o);
    }
    ord.addEventListener('change', () => { ordine = ord.value; ctx.ridisegna(); });
    coda.appendChild(etichetta(pvT('sortLabel'), ord));

    if (cap.admin && !dati.lente && righe.some(chiusa)) {
      coda.appendChild(bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('clearBoard'), () => {
        // Una conferma, perche' cancella davvero e non si torna indietro.
        // L'audit resta: chi ha chiesto e chi ha approvato non si perde
        // con la riga, ed e' quello il registro che conta.
        // eslint-disable-next-line no-alert
        if (!window.confirm(pvT('clearBoardConfirm'))) return;
        azione(async () => { await svuotaTavolo(); filtroStato = 'attive'; });
      }));
    }
    barra.appendChild(coda);
    return barra;
  }

  /** Le righe in gruppi per battaglia, già ordinati. */
  function raggruppa(righe) {
    const m = new Map();
    for (const r of righe) {
      let g = m.get(r.battleId);
      if (!g) {
        g = {
          battleId: r.battleId,
          etichetta: r.battleLabel || r.battleId,
          viva: battaglieIdx.get(r.battleId) || null,
          righe: [],
        };
        m.set(r.battleId, g);
      }
      g.righe.push(r);
    }

    const gruppi = [...m.values()];
    for (const g of gruppi) {
      g.righe.sort(ordineCoda);
      g.soldi = soldiDi(g.righe);
      g.ricevuto = ricevutoDi(g.righe);
      g.impegnato = g.soldi.attesa + g.soldi.approvato + g.soldi.aperto;
      g.inAttesa = g.righe.filter((r) => r.status === 'pending').length;
      g.ultima = Math.max(...g.righe.map((r) => r.createdAt || 0));
      // L'etichetta salvata nella richiesta è di quando è stata scritta;
      // se la battaglia è ancora viva quella di adesso è più giusta.
      if (g.viva?.etichetta) g.etichetta = g.viva.etichetta;
    }

    const per = {
      costo: (x, y) => y.impegnato - x.impegnato,
      danno: (x, y) => (y.viva?.danno ?? -1) - (x.viva?.danno ?? -1),
      attesa: (x, y) => (y.inAttesa - x.inAttesa) || (y.impegnato - x.impegnato),
      recente: (x, y) => y.ultima - x.ultima,
    };
    return gruppi.sort(per[ordine] || per.costo);
  }

  /** Una battaglia: la testa dice dove, come va e quanto costa; sotto le
   *  richieste in tabella, coi numeri incolonnati — si confrontano fra loro. */
  function cardGruppo(g, cap) {
    const chiuso = gruppiChiusi.has(g.battleId);
    const box = el('section', `wp-tv-gruppo${chiuso ? ' chiuso' : ''}`);
    const testa = el('button', 'wp-tv-gruppo-testa');
    testa.type = 'button';
    testa.setAttribute('aria-expanded', String(!chiuso));
    testa.addEventListener('click', () => {
      if (chiuso) gruppiChiusi.delete(g.battleId); else gruppiChiusi.add(g.battleId);
      ctx.ridisegna();
    });
    const nome = el('span', 'wp-tv-gruppo-nome');
    nome.appendChild(el('strong', null, g.viva?.regione || g.etichetta));
    // Se la battaglia non è più fra le vive lo si dice: le cifre restano vere,
    // ma "ci sto ancora dentro" non lo è più.
    if (!g.viva) nome.appendChild(el('span', 'wp-cr-nota', pvT('battleOver')));
    else if (g.viva.taglia != null) nome.appendChild(el('span', 'wp-cr-nota', `${pvT('bountyPaid')} ${num(g.viva.taglia)}`));
    testa.appendChild(nome);
    testa.appendChild(g.viva ? scontro(g.viva) : el('span'));
    const soldi = el('span', 'wp-tv-gruppo-soldi');
    for (const [k, v, cls] of [['sumWaiting', g.soldi.attesa, 'attesa'], ['sumApproved', g.soldi.approvato, ''], ['sumOpened', g.soldi.aperto, ''],
      ['sumReceived', g.ricevuto.noto ? g.ricevuto.totale : 0, 'ric']]) {
      if (!v) continue;
      const s = el('span', cls); s.append(el('span', 'wp-cr-nota', k === 'sumWaiting' && cappello !== 'governo' ? tvT('waiting') : pvT(k)), el('strong', null, num(v))); soldi.appendChild(s);
    }
    testa.appendChild(soldi);
    box.appendChild(testa);
    if (chiuso) return box;

    const tab = el('div', 'wp-tv-righe');
    const th = el('div', 'wp-tv-riga wp-tv-riga-testa');
    th.append(el('span', null, pvT('queuePos')), el('span', null, pvT('unit')), el('span', 'num', tvT('colDamage')), el('span', 'num', tvT('colRate')), el('span', 'num', tvT('colTotal')), el('span'));
    tab.appendChild(th);
    for (const r of g.righe) tab.appendChild(rigaRichiesta(r, cap));
    box.appendChild(tab);
    return box;
  }

  /** Le due linguette del tavolo, con il conteggio di cosa aspetta. */
  function scegliCappello(cap) {
    const conta = (f) => dati.richieste.filter((r) => f(r) && APERTI.includes(r.status)).length;
    const voci = [
      ['governo', pvT('hatGovernment'), conta((r) => cap.approvaPer?.includes(r.countryId))],
      ['comandante', pvT('hatCommander'), conta((r) => cap.chiedePer?.includes(r.muId))],
    ].map(([k, t, n]) => [k, n ? `${t} (${n})` : t]);
    return scelta(voci, cappello, (k) => { cappello = k; filtroStato = 'attive'; ctx.ridisegna(); });
  }

  const nomeStato = (r) => pvT(inGioco(r) ? 'fltOpened' : `st${r.status.charAt(0).toUpperCase()}${r.status.slice(1)}`);

  function rigaRichiesta(r, cap) {
    const box = el('div', `wp-tv-voce st-${r.status}${r.openedAt ? ' aperta' : ''}`);
    const riga = el('div', 'wp-tv-riga');
    // La POSIZIONE in coda (la stessa del bot): conta quella, non quando e' stata
    // fatta. Una richiesta riaccodata dopo un furto la mantiene.
    riga.appendChild(r.posizione ? el('strong', 'wp-tv-pos', `${r.posizione}/${r.inCoda}`) : el('span', 'wp-tv-stato', nomeStato(r)));

    const chi = el('div', 'wp-tv-chi');
    chi.appendChild(el('strong', null, r.muNome || '?'));
    // Lo SCHIERAMENTO si ripete: due unità sulla stessa battaglia possono
    // servire lati opposti, ed è l'unica cosa che distingue le due righe.
    const sotto = el('span', 'wp-cr-nota wp-tv-chi-sotto');
    const f = r.countryId && urlBandiera(r.countryId);
    if (f) { const i = el('img', 'wp-cr-bandiera'); i.src = f; i.alt = ''; i.addEventListener('error', () => i.remove()); sotto.appendChild(i); }
    sotto.appendChild(el('span', null, nomeNazione(r.countryId) || ''));
    if (r.professionalsOnly) sotto.appendChild(el('span', 'wp-tv-pro', pvT('proOnly')));
    chi.appendChild(sotto);
    riga.appendChild(chi);

    const n = (titolo, v, extra) => { const s = el('span', 'num'); s.dataset.t = titolo; s.appendChild(el('strong', null, v)); if (extra) s.appendChild(el('span', 'wp-cr-nota', extra)); return s; };
    riga.append(n(tvT('colDamage'), num(r.minDamage), r.burstDamage ? `${tvT('burst')} ${compatto(r.burstDamage)}` : null), n(tvT('colRate'), r.perK ?? '—'), n(tvT('colTotal'), num(r.budget)));
    riga.appendChild(azioniRiga(r, cap) || el('span'));
    box.appendChild(riga);
    if (r.note) box.appendChild(el('p', 'wp-tv-nota', r.note));

    if (modificaId === r.id) box.appendChild(moduloRichiesta(null, cap, r));
    else if (ritiroId === r.id) box.appendChild(moduloRitiro(r));

    // Come e' andata: aperto se c'e' gia' un esito, altrimenti dietro
    // «Dettagli» — chi decide guarda i numeri, chi rilegge l'archivio questo.
    const voci = [];
    if (r.richiedente) voci.push(tvT('asked', { n: r.richiedente, when: quando(r.createdAt) }));
    // La colonna sul server si chiama `approved_by` ma ci scrive dentro anche il
    // rifiuto: e' `status` a dire in che verso e' andata.
    if (r.approvatore) voci.push(`${r.status === 'rejected' ? pvT('rejectedBy') : pvT('approvedBy')} ${r.approvatore}, ${quando(r.approvedAt)}`);
    if (r.apritore) voci.push(`${pvT('openedBy')} ${r.apritore}, ${quando(r.openedAt)}`);
    // Si chiedono 4M a 0,10 e se ne aprono 3,9 a 0,08: e' normale, ma vederlo
    // scritto toglie il dubbio a chi rilegge fra un mese.
    if ((r.apertMinDamage != null && r.apertMinDamage !== r.minDamage) || (r.apertBudget != null && Math.abs((r.apertBudget || 0) - (r.budget || 0)) > 0.01)) {
      voci.push(`${pvT('opened')}: ${num(r.apertMinDamage)}, ${num(r.apertBudget)}`);
    }
    if (r.annullatore) voci.push(`${tvT('withdrawn', { n: r.annullatore })}${r.motivoAnnullo ? `: ${r.motivoAnnullo}` : ''}`);
    // Approvare una richiesta della propria unita' e' legittimo, ma non deve
    // passare inosservato a chi rileggera' l'archivio.
    if (cap.chiedePer?.includes(r.muId) && cap.approvaPer?.includes(r.countryId)) voci.push(pvT('bothHats'));

    const piede = el('div', 'wp-tv-piede');
    if (r.openedAt) {
      piede.appendChild(r.esito
        ? el('strong', `wp-pv-esito wp-pv-esito-${r.esito}`, `${pvT(`es${r.esito.charAt(0).toUpperCase()}${r.esito.slice(1)}`)}${r.winnerMu && r.esito === 'altra_unita' ? `: ${r.winnerMu}` : ''}`)
        : el('span', 'wp-pv-esito-attesa', pvT('notVerifiedYet')));
    }
    const d = el('details', 'wp-tv-dettagli');
    d.appendChild(el('summary', null, voci[0] || tvT('details')));
    for (const v of voci.slice(1)) d.appendChild(el('p', null, v));
    if (voci.length > 1) piede.appendChild(d); else if (voci.length) piede.appendChild(el('span', 'wp-cr-nota', voci[0]));
    box.appendChild(piede);
    return box;
  }

  /** Ritirare e' definitivo e lo leggono gli altri: una riga per dire perche',
   *  che fa anche da conferma. */
  function moduloRitiro(r) {
    const form = el('form', 'wp-pv-riga wp-tv-ritiro');
    const i = el('input', 'wp-pv-input'); i.type = 'text'; i.maxLength = 200; i.placeholder = tvT('why'); i.setAttribute('aria-label', tvT('why'));
    const si = el('button', 'wp-pv-btn wp-pv-btn-primary wp-pv-btn-small', pvT('withdraw')); si.type = 'submit'; si.disabled = occupato;
    form.append(i, si, bottone('wp-pv-btn-quiet wp-pv-btn-small', pvT('cancel'), () => { ritiroId = null; ctx.ridisegna(); }));
    form.addEventListener('submit', (e) => { e.preventDefault(); azione(async () => { await ritiraRichiesta(r.id, i.value.trim() || null); ritiroId = null; }); });
    setTimeout(() => i.isConnected && i.focus(), 0);
    return form;
  }

  function azioniRiga(r, cap) {
    if (dati.lente || modificaId === r.id || ritiroId === r.id) return null;
    const azioni = el('div', 'wp-tv-azioni');
    // Chi ha due cappelli decide da quello di governo: nell'elenco di cio' che
    // ha chiesto, «Approva» accanto a «Modifica» confondeva i due mestieri.
    const puoApprovare = cappello === 'governo' && cap.approvaPer?.includes(r.countryId);
    const puoChiedere = cap.chiedePer?.includes(r.muId);

    const b = (testo, cls, fn) => {
      const x = bottone(`${cls} wp-pv-btn-small`, testo, fn);
      x.disabled = occupato;
      azioni.appendChild(x);
    };

    if (r.status === 'pending' && puoApprovare) {
      b(pvT('approve'), 'wp-pv-btn-primary', () => azione(() => approvaRichiesta(r.id)));
      b(pvT('reject'), 'wp-pv-btn-quiet', () => azione(() => rifiutaRichiesta(r.id)));
    }
    if (r.status === 'approved' && !r.openedAt && puoApprovare) {
      b(pvT('markOpened'), 'wp-pv-btn-primary', () => azione(() => segnaAperta(r.id)));
    }
    // Chi l'ha scritta la corregge finche' aspetta (stessa regola del bot).
    if (r.status === 'pending' && r.mia) b(tvT('edit'), 'wp-pv-btn-quiet', () => { modificaId = r.id; bozzaModifica = null; ritiroId = null; errore = null; ctx.ridisegna(); });
    // Il governo che non vuole una richiesta la rifiuta: «ritira» accanto a
    // «rifiuta» era un terzo bottone per la stessa cosa.
    if (APERTI.includes(r.status) && (puoChiedere || (puoApprovare && r.status === 'approved'))) {
      b(pvT('withdraw'), 'wp-pv-btn-quiet', () => { ritiroId = r.id; modificaId = null; ctx.ridisegna(); });
    }
    return azioni.children.length ? azioni : null;
  }

  // ── Chi viene taggato ────────────────────────────────────────────────
  // Stessa scelta del bot (Government → Who's tagged): il server la tiene e la
  // controlla (server/plusApi/tag.js), qui si spuntano ruoli e giocatori. Chi non
  // ha collegato Discord si vede ma non si puo' chiamare, e lo si dice.
  function cardTag(countryId, t) {
    const card = el('div', 'wp-pv-card');
    card.append(el('h2', 'wp-pv-h2', liste.size > 1 ? `${tvT('tagTitle')}, ${nomeNazione(countryId) || ''}` : tvT('tagTitle')), el('p', 'wp-pv-body', tvT('tagBody')));
    const modificabile = t.puoiModificare && !dati.lente;
    const z = bozzeTag.get(countryId) || { ruoli: new Set(t.ruoli.filter((x) => x.scelto).map((x) => x.id)), persone: new Set(t.persone.filter((p) => p.singolo).map((p) => p.id)) };
    const adesso = el('p', 'wp-tv-tag-adesso');
    const spunta = (insieme, id, testi, spento) => {
      const l = el('label', 'wp-tv-tag-voce'); const c = el('input'); c.type = 'checkbox';
      c.checked = insieme.has(id); c.disabled = !modificabile || spento || occupato;
      c.addEventListener('change', () => { if (c.checked) insieme.add(id); else insieme.delete(id); bozzeTag.set(countryId, z); aggiorna(); });
      l.append(c, testi);
      return l;
    };
    const testi = (nome, sotto) => { const s = el('span'); s.append(el('strong', null, nome)); if (sotto) s.append(el('span', 'wp-cr-nota', sotto)); return s; };
    const ruoli = el('div', 'wp-tv-tag-col'); ruoli.appendChild(el('h3', 'wp-pv-h3', tvT('tagRoles')));
    for (const x of t.ruoli) {
      const chi = t.persone.filter((p) => (p.cariche || []).includes(x.id)).map((p) => p.nome).join(', ');
      ruoli.appendChild(spunta(z.ruoli, x.id, testi(governmentRoleLabel(x.id), chi || '—')));
    }
    const persone = el('div', 'wp-tv-tag-col'); persone.appendChild(el('h3', 'wp-pv-h3', tvT('tagPeople')));
    const note = new Map();
    for (const p of t.persone) {
      const cariche = p.titolo || (p.cariche || []).map((c) => governmentRoleLabel(c)).join(', ');
      const s = testi(p.nome || '?', cariche); const extra = el('span', 'wp-cr-nota'); s.appendChild(extra); note.set(p.id, extra);
      persone.appendChild(spunta(z.persone, p.id, s, false));
    }
    const griglia = el('div', 'wp-tv-tag'); griglia.append(ruoli, persone);
    card.append(adesso, griglia);

    function aggiorna() {
      const chiamati = t.persone.filter((p) => p.collegato && (z.persone.has(p.id) || (p.cariche || []).some((c) => z.ruoli.has(c))));
      adesso.textContent = chiamati.length ? tvT('tagNow', { n: chiamati.map((p) => p.nome).join(', ') }) : tvT('tagNone');
      adesso.classList.toggle('nessuno', !chiamati.length);
      for (const p of t.persone) {
        const via = !z.persone.has(p.id) && (p.cariche || []).some((c) => z.ruoli.has(c));
        note.get(p.id).textContent = !p.collegato ? tvT('tagNoLink') : via ? tvT('tagViaRole') : '';
      }
    }
    aggiorna();

    if (modificabile) {
      const az = el('div', 'wp-pv-azioni');
      const s = bottone('wp-pv-btn-primary wp-pv-btn-small', tvT('tagSave'), () => {
        if (!z.ruoli.size && !z.persone.size) { errore = tvT('errNobody'); ctx.ridisegna(); return; }
        salvaDestinatari(countryId, { ruoli: [...z.ruoli], persone: [...z.persone] });
      });
      s.disabled = occupato; az.appendChild(s);
      if (!t.predefinita) { const d = bottone('wp-pv-btn-quiet wp-pv-btn-small', tvT('tagDefault'), () => salvaDestinatari(countryId, { predefinito: true })); d.disabled = occupato; az.appendChild(d); }
      az.appendChild(el('span', 'wp-cr-nota', t.predefinita ? tvT('tagIsDefault') : t.da ? tvT('tagBy', { n: t.da, when: quando(t.il) }) : ''));
      card.appendChild(az);
    } else card.appendChild(el('p', 'wp-pv-note', tvT('tagReadonly')));
    return card;
  }

  // ── Lista permessi ───────────────────────────────────────────────────
  // ══════════════════════════════════════════════════════════════════
  // "CHI PUÒ BIDDARE PER ME" È LA DOMANDA, LE CORREZIONI SONO LA RISPOSTA
  // ------------------------------------------------------------------
  // Qui prima c'era solo il delta: due o tre righe di eccezioni e, sotto,
  // "niente aggiunto: vale il predefinito dell'alleanza". Corretto e
  // inutile — nessuno apre quella scheda per sapere quali eccezioni ha
  // scritto, la apre per sapere CHI può chiedergli dei soldi. Ricavarlo
  // voleva dire tenere a mente l'alleanza, incrociarla con gli allow e
  // sottrarre i deny: lavoro che il server fa una volta (`risolta`) e che
  // l'utente rifaceva ogni volta.
  //
  // Quindi due elenchi, in quest'ordine: prima chi può chiedere ADESSO,
  // poi — sotto, più piccole — le correzioni che ce l'hanno portato. E le
  // correzioni si scrivono a più voci per volta, perché una lista si
  // compila a blocchi ("questi sei alleati sì, quest'unità no") e farlo
  // una riga alla volta erano sei ricariche di pagina.
  // ══════════════════════════════════════════════════════════════════

  const VIE = {
    propria: 'viaOwn',
    alleanza: 'viaAlliance',
    aggiunta: 'viaAdded',
    alleanza_aggiunta: 'viaAllianceAdded',
  };

  function nomeAlleanza(id) {
    return (id && nomiAlleanze.get(id)) || null;
  }

  function cardLista(countryId, lista) {
    const card = el('div', 'wp-pv-card');
    const titolo = nomeNazione(countryId)
      ? `${pvT('listTitle')} — ${nomeNazione(countryId)}` : pvT('listTitle');
    card.appendChild(el('h2', 'wp-pv-h2', titolo));
    card.appendChild(el('p', 'wp-pv-body', pvT('listBody')));

    const r = lista.risolta;
    const modificabile = lista.puoiModificare && !dati.lente;

    // Un server non ancora rideployato non manda `risolta`: si degrada
    // alle sole correzioni invece di disegnare una scheda vuota.
    if (!r) card.appendChild(el('p', 'wp-pv-note', pvT('resolvedUnavailable')));
    else card.appendChild(bloccoRisolta(countryId, r, modificabile));

    const voci = lista.voci || [];
    const corr = el('div', 'wp-pv-correzioni');
    corr.appendChild(el('h3', 'wp-pv-h3', pvT('correctionsTitle')));
    if (!voci.length) corr.appendChild(el('p', 'wp-pv-note', pvT('listNoEntries')));
    else {
      const ul = el('div', 'wp-pv-lista');
      for (const v of voci) ul.appendChild(rigaLista(countryId, v, modificabile));
      corr.appendChild(ul);
    }
    card.appendChild(corr);

    if (modificabile) card.appendChild(moduloLista(countryId));
    else if (!lista.puoiModificare) card.appendChild(el('p', 'wp-pv-note', pvT('listCantEdit')));
    return card;
  }

  /** Chi può chiedere adesso: nazioni con accanto da dove viene il
   *  permesso, e le unità ammesse o escluse una per una. */
  function bloccoRisolta(countryId, r, modificabile) {
    const box = el('div', 'wp-pv-risolta');

    const testa = el('div', 'wp-pv-risolta-testa');
    testa.appendChild(el('h3', 'wp-pv-h3', pvT('whoCanBid')));
    testa.appendChild(el('span', 'wp-pv-badge', `${r.nazioni.length} · ${pvT('nationsN')}`));
    if (r.allianceId) {
      testa.appendChild(el('span', 'wp-pv-badge',
        nomeAlleanza(r.allianceId) || pvT('listDefault')));
    }
    box.appendChild(testa);
    box.appendChild(el('p', 'wp-pv-suggerimento', pvT('whoCanBidHint')));

    // Il filtro non ridisegna la vista: nasconde le tessere sul posto.
    // Ridisegnare ad ogni tasto premuto vorrebbe dire perdere il fuoco
    // del campo, che è il modo più veloce di rendere inusabile un filtro.
    const cerca = el('input', 'wp-pv-input wp-pv-input-filtro');
    cerca.type = 'search';
    cerca.placeholder = pvT('filterPh');
    cerca.autocomplete = 'off';
    box.appendChild(cerca);

    const griglia = el('div', 'wp-pv-tessere');
    const ordinate = [...r.nazioni].sort((a, b) => {
      // Sé stessi in cima, poi gli aggiunti singolarmente (sono le
      // decisioni prese a mano, quelle che uno rilegge), poi il resto in
      // ordine di nome.
      const peso = (x) => (x.via === 'propria' ? 0 : x.via === 'aggiunta' ? 1 : 2);
      return peso(a) - peso(b)
        || String(nomeNazione(a.countryId) || a.countryId)
          .localeCompare(String(nomeNazione(b.countryId) || b.countryId));
    });

    for (const n of ordinate) {
      const nome = nomeNazione(n.countryId) || n.nome || n.countryId;
      const t = el('div', `wp-pv-tessera wp-pv-via-${n.via}`);
      t.dataset.cerca = nome.toLowerCase();

      const bandiera = urlBandiera(n.countryId);
      if (bandiera) {
        const f = el('img', 'wp-pv-tessera-bandiera');
        f.src = bandiera; f.alt = ''; f.loading = 'lazy';
        f.addEventListener('error', () => { f.style.display = 'none'; });
        t.appendChild(f);
      }
      const testi = el('div', 'wp-pv-tessera-testi');
      testi.appendChild(el('strong', 'wp-pv-tessera-nome', nome));
      const via = el('span', 'wp-pv-tessera-via', pvT(VIE[n.via] || n.via));
      if (n.via === 'alleanza_aggiunta' && nomeAlleanza(n.allianceId)) {
        via.textContent = `${pvT('viaAllianceAdded')} · ${nomeAlleanza(n.allianceId)}`;
      }
      testi.appendChild(via);
      t.appendChild(testi);

      // L'azione dipende da COME è entrato: chi c'è per via dell'alleanza
      // si toglie escludendolo (un deny), chi è stato aggiunto a mano si
      // toglie cancellando la riga che l'ha messo. Sono due gesti diversi
      // e un bottone solo che li facesse entrambi mentirebbe su uno dei due.
      if (modificabile && n.via !== 'propria') {
        const azione2 = n.via === 'aggiunta'
          ? { testo: pvT('remove'), fn: () => togliDallaLista(countryId, [{ entryType: 'country', entryId: n.countryId }]) }
          : { testo: pvT('excludeThis'), fn: () => aggiungiAllaLista(countryId, [{ entryType: 'country', entryId: n.countryId, mode: 'deny', nome }]) };
        const b = el('button', 'wp-pv-tessera-via-btn', azione2.testo);
        b.type = 'button'; b.disabled = occupato;
        b.addEventListener('click', () => azione(azione2.fn));
        t.appendChild(b);
      }
      griglia.appendChild(t);
    }
    box.appendChild(griglia);

    const nessuno = el('p', 'wp-pv-note', pvT('noMatch'));
    nessuno.hidden = true;
    box.appendChild(nessuno);

    cerca.addEventListener('input', () => {
      const q = cerca.value.trim().toLowerCase();
      let visti = 0;
      for (const t of griglia.children) {
        const ok = !q || (t.dataset.cerca || '').includes(q);
        t.hidden = !ok;
        if (ok) visti += 1;
      }
      nessuno.hidden = visti > 0;
    });

    // ── Le unità, a parte ──────────────────────────────────────────────
    // Una nazione ammessa vale per tutte le sue unità; le voci `mu` sono
    // eccezioni puntuali. Mescolarle nello stesso elenco confonderebbe due
    // cose di scala diversa.
    for (const [titolo, elenco, modo] of [
      [pvT('unitsExtra'), r.unitaAmmesse, 'allow'],
      [pvT('unitsOut'), r.unitaEscluse, 'deny'],
    ]) {
      if (!elenco?.length) continue;
      const sez = el('div', `wp-pv-unita-extra wp-pv-lista-${modo}`);
      sez.appendChild(el('span', 'wp-pv-label', titolo));
      const riga = el('div', 'wp-pv-gettoni');
      for (const u of elenco) {
        const g = el('span', 'wp-pv-gettone wp-pv-gettone-mu');
        g.appendChild(el('span', 'wp-pv-gettone-nome',
          u.nome || ctx.nomeUnita?.(u.muId) || u.muId));
        if (modificabile) {
          const via = el('button', 'wp-pv-gettone-via', '×');
          via.type = 'button'; via.title = pvT('remove'); via.disabled = occupato;
          via.addEventListener('click', () => azione(() =>
            togliDallaLista(countryId, [{ entryType: 'mu', entryId: u.muId }])));
          g.appendChild(via);
        }
        riga.appendChild(g);
      }
      sez.appendChild(riga);
      box.appendChild(sez);
    }

    return box;
  }

  function rigaLista(countryId, v, modificabile) {
    const riga = el('div', `wp-pv-lista-riga wp-pv-lista-${v.mode}`);
    riga.appendChild(el('span', 'wp-pv-lista-modo',
      v.mode === 'allow' ? pvT('listAllowed') : pvT('listDenied')));
    riga.appendChild(el('span', 'wp-pv-lista-tipo',
      v.entryType === 'country' ? pvT('scopeCountry')
        : v.entryType === 'alliance' ? pvT('scopeAlliance') : pvT('scopeMu')));
    // Il nome com'era all'aggiunta è la sola cosa che il server sappia di
    // un'unità militare; per nazioni e alleanze si preferisce quello vivo,
    // che segue i cambi di nome del gioco.
    riga.appendChild(el('span', 'wp-pv-lista-chi',
      v.entryType === 'country' ? (nomeNazione(v.entryId) || v.nome || v.entryId)
        : v.entryType === 'alliance' ? (nomeAlleanza(v.entryId) || v.nome || v.entryId)
          : (v.nome || ctx.nomeUnita?.(v.entryId) || v.entryId)));
    if (v.nota) riga.appendChild(el('span', 'wp-pv-lista-nota', v.nota));

    if (modificabile) {
      const x = el('button', 'wp-pv-btn wp-pv-btn-quiet wp-pv-btn-small', pvT('remove'));
      x.type = 'button'; x.disabled = occupato;
      x.addEventListener('click', () => azione(() =>
        togliDallaLista(countryId, [{ entryType: v.entryType, entryId: v.entryId }])));
      riga.appendChild(x);
    }
    return riga;
  }

  function moduloLista(countryId) {
    const form = el('form', 'wp-pv-form wp-pv-form-lista');
    form.appendChild(el('h3', 'wp-pv-h3', pvT('addTitle')));

    // Chi si ammette o si esclude si sceglie per NOME, e a più voci per
    // volta: nazioni, unità e alleanze anche mescolate, perché chi apre
    // questa scheda ha in testa un elenco di nomi, non tre elenchi divisi
    // per natura dell'oggetto.
    const chi = creaSelettoreEntita({ tipi: ['country', 'alliance', 'mu'], multiplo: true });

    const modo = el('select', 'wp-pv-select');
    for (const [v, t] of [['allow', pvT('allow')], ['deny', pvT('deny')]]) {
      const o = el('option', null, t); o.value = v; modo.appendChild(o);
    }

    const nota = el('input', 'wp-pv-input');
    nota.type = 'text'; nota.placeholder = pvT('reasonPh'); nota.autocomplete = 'off';

    const salva = el('button', 'wp-pv-btn wp-pv-btn-primary wp-pv-btn-small', pvT('addSelected'));
    salva.type = 'submit';
    // Il bottone dice quante ne sta per scrivere e resta spento finché non
    // c'è niente da scrivere: premere e non veder succedere niente è il
    // modo più veloce di far credere che il tool sia rotto.
    const aggiorna = (n) => {
      salva.disabled = occupato || !n;
      salva.textContent = n ? `${pvT('addSelected')} (${n})` : pvT('addSelected');
    };
    chi.onCambio(aggiorna);
    aggiorna(0);

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const scelte = chi.scelte();
      if (!scelte.length) return;
      const testoNota = nota.value.trim() || null;
      azione(async () => {
        await aggiungiAllaLista(countryId,
          scelte.map((v) => ({ ...v, mode: modo.value, nota: testoNota })));
        chi.svuota();
        nota.value = '';
      });
    });

    form.appendChild(chi.wrap);
    form.appendChild(nota);
    const r = el('div', 'wp-pv-riga');
    r.appendChild(etichetta(pvT('mode'), modo));
    r.appendChild(salva);
    form.appendChild(r);
    return form;
  }

  // ── Canali Discord ───────────────────────────────────────────────────
  function cardCanali() {
    const card = el('div', 'wp-pv-card');
    card.appendChild(el('h2', 'wp-pv-h2', pvT('channelTitle')));
    card.appendChild(el('p', 'wp-pv-body', pvT('channelBody')));

    for (const [chiave, stato] of canali) {
      const [tipo, id] = chiave.split(':');
      card.appendChild(rigaCanale(tipo, id, stato));
    }
    return card;
  }

  function rigaCanale(tipo, id, stato) {
    const box = el('div', 'wp-pv-canale');

    const testa = el('div', 'wp-pv-canale-testa');
    testa.appendChild(el('strong', null,
      tipo === 'country' ? (nomeNazione(id) || id) : (ctx.nomeUnita?.(id) || id)));
    testa.appendChild(el('span', `wp-pv-badge${stato?.configurato ? ' wp-pv-badge-ok' : ''}`,
      stato?.configurato ? pvT('channelSet') : pvT('channelNone')));
    box.appendChild(testa);

    const form = el('form', 'wp-pv-riga');
    const url = el('input', 'wp-pv-input');
    url.type = 'url';
    url.placeholder = pvT('channelPh');
    url.autocomplete = 'off';

    const salva = el('button', 'wp-pv-btn wp-pv-btn-primary wp-pv-btn-small', pvT('channelSave'));
    salva.type = 'submit'; salva.disabled = occupato;
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      azione(() => impostaCanale(tipo, id, url.value.trim()));
    });
    form.appendChild(url); form.appendChild(salva);

    if (stato?.configurato) {
      // Togliere = salvare vuoto: una sola strada lato server, e nessun
      // dubbio su cosa succede premendo.
      const via = el('button', 'wp-pv-btn wp-pv-btn-quiet wp-pv-btn-small', pvT('channelClear'));
      via.type = 'button'; via.disabled = occupato;
      via.addEventListener('click', () => azione(() => impostaCanale(tipo, id, '')));
      form.appendChild(via);
    }

    box.appendChild(form);
    return box;
  }

  function etichetta(testo, controllo) {
    const w = el('div', 'wp-pv-campo');
    w.appendChild(el('span', 'wp-pv-label', testo));
    w.appendChild(controllo);
    return w;
  }

  function campo(tipo, testo, placeholder, { obbligatorio = false } = {}) {
    const wrap = el('div', 'wp-pv-campo');
    const lab = el('span', 'wp-pv-label', testo);
    if (obbligatorio) lab.appendChild(el('span', 'wp-pv-obbligatorio', ` (${pvT('required')})`));
    wrap.appendChild(lab);
    const input = el('input', 'wp-pv-input');
    input.type = tipo; input.placeholder = placeholder || ''; input.autocomplete = 'off';
    if (obbligatorio) input.required = true;
    wrap.appendChild(input);
    return { wrap, input };
  }

  // ── Quanto aspetta una firma ─────────────────────────────────────────
  // La sezione Contratti si apre cliccando, e chiusa non carica niente —
  // ma "tre richieste aspettano te" deve vedersi anche da chiusa. Si conta
  // solo quello che QUESTA persona può approvare: le richieste della sua
  // unità che aspettano un altro non sono lavoro suo.
  const contaInAttesa = (d) => {
    const cap = d?.capacita || {};
    return (d?.richieste || []).filter((r) => r.status === 'pending' && cap.approvaPer?.includes(r.countryId)).length;
  };

  /** Il conto se il tavolo è già caricato, null altrimenti. */
  function inAttesa() { return dati ? contaInAttesa(dati) : null; }

  /** Il conto anche a tavolo non caricato: una sola lettura, senza
   *  battaglie, liste e canali che il tavolo aperto si porta dietro. */
  async function contaAttesa() {
    if (dati) return contaInAttesa(dati);
    try { return contaInAttesa(await leggiTavolo({ asAccount: ctx.lente() })); }
    catch { return null; }
  }

  return {
    render, ricarica: carica, inAttesa, contaAttesa,
    // Per la plancia (cruscotto.js): le battaglie dove l'unita' e' ammessa e le
    // richieste, senza rileggerle, e il modulo gia' aperto su una battaglia.
    precarica: () => { if (!dati && !caricamento && !errore) carica(); },
    battaglie: () => battaglie, richieste: () => dati?.richieste || null, errore: () => errore,
    chiediPer: (battleId) => { sezione = 'battaglie'; apertaId = battleId; },
    vaiAlTavolo: () => { sezione = 'tavolo'; filtroStato = 'attive'; },
  };
}
