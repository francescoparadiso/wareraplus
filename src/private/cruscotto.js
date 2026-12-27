/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — la mia nazione, a sezioni (2026-12-27)
   ------------------------------------------------------------------
   Prima erano due pagine, la plancia e «La mia nazione», con mezzi dati
   ripetuti: richiesta dell'utente di fonderle, con una grafica che cambia
   in base a cosa si guarda. Ora è una: Situazione, Difesa, Economia, Esteri,
   Interni, Comunicazione, Impostazioni (cruscottoScene.js), ognuna con la sua
   figura, il suo colore di fondo e la sua scena ai lati (scenario.js).

   Si apre sulla sezione della propria CARICA: il ministro dell'economia
   sull'Economia, quello della difesa sulla Difesa. La carica decide solo da
   dove si PARTE: le altre sono a un clic, perché in un governo piccolo una
   persona copre due ministeri. Quella scelta vale finché la scheda del browser
   resta aperta (sessionStorage): alla visita dopo si riparte dalla propria.

   ── COSA NON FA ────────────────────────────────────────────────────
   Non apre dati nuovi: legge il quadro della nazione già caricato
   (nazione.js), il tavolo dei contratti (board.js) e gli archivi pubblici
   del cache-server. Chi non ha accesso alla nazione vede solo prospettive
   fatte di dati pubblici; il permesso lo decide il server, non questa vista.

   ── IL COLORE ──────────────────────────────────────────────────────
   Due cose distinte (privateCruscotto.css): l'accento, su `.wp-pv[data-pros]`,
   resta anche in operazioni e contratti; il fondo e la scena ai lati, su
   `#wp-private-root[data-fondo]`, ci sono solo in questa pagina.

   ── IL NODO RESTA ──────────────────────────────────────────────────
   main.js ridisegna l'area a ogni evento. La plancia tiene un nodo suo e
   lo ridisegna solo quando i dati sono cambiati davvero: senza, la mappa
   ripartirebbe da capo a ogni conteggio di contratti.
   ══════════════════════════════════════════════════════════════ */

import '../styles/privateCruscotto.css';
import { trackEvent } from '../shared/analytics.js';
import { WARERA_CACHE_BASE } from '../diplomacy/config.js';
import { state } from '../diplomacy/state.js';
import { crT } from './i18nCruscotto.js';
import { creaMappa } from './cruscottoMappa.js';
import { el, con, vuoto, legame } from './pezzi.js';
import { nzT } from './i18nNazione.js';
import { pvT } from './i18n.js';
import * as scene from './cruscottoScene.js';

/** Da quale prospettiva parte ogni carica. Vice e consigliere guardano tutto,
 *  come il presidente. */
const DI_CARICA = {
  president: 'stato', vicePresident: 'stato', chiefOfStaff: 'stato', advisor: 'stato',
  minOfDefense: 'difesa', minOfEconomy: 'economia', minOfForeignAffairs: 'esteri',
  minOfInterior: 'interni', minOfCommunication: 'comunicazione',
};
const DI_GOVERNO = ['stato', 'difesa', 'economia', 'esteri', 'interni', 'comunicazione'];
const nomeSezione = (v) => (v === 'impostazioni' ? nzT('viewSettings') : crT(`p_${v}`));
const CHIAVE = 'wp_pv_prospettiva';
const VECCHIO_MS = 10 * 60_000;
const RIPROVA_MS = 25_000;

/** Le sezioni aperte a questa persona, e quella di partenza. */
export function prospettive(ruoli, accesso, conImpostazioni = false) {
  const comanda = Boolean(ruoli?.capacita?.chiedePer?.length);
  const l = accesso ? [...DI_GOVERNO] : ['cittadino'];
  if (comanda) l.push('comando');
  if (accesso && conImpostazioni) l.push('impostazioni');
  const propria = accesso ? DI_CARICA[ruoli?.derivati?.carica] || (comanda ? 'comando' : 'stato') : (comanda ? 'comando' : 'cittadino');
  return { voci: l, propria };
}

/**
 * @param {object} ctx  ruoli(), account(), quadro(), tavolo(), lente(), attesa(),
 *                      vaiScheda(k), cambiata() (la prospettiva: main.js ricolora)
 */
export function creaCruscotto(ctx) {
  const nodo = el('div', 'wp-cr');
  const letti = new Map();          // chiave → { v, at, inCorso }
  const stati = {};                 // prospettiva → scelte di chi guarda
  let mappa = null;
  let firma = [];
  let inCoda = 0;
  let geografia = 0;
  let usataMappa = false;

  // La scelta vale per persona E carica: chi cambia ministero riparte dal
  // suo, non da quello di prima.
  const chiaveScelta = () => `${ctx.ruoli()?.derivati?.warUserId || ''}|${ctx.ruoli()?.derivati?.carica || ''}`;
  const salvate = () => { try { return JSON.parse(sessionStorage.getItem(CHIAVE)) || {}; } catch { return {}; } };

  function attiva() {
    // Finché il server non ha detto se la nazione si vede si suppone di sì:
    // il colore dell'area non deve cambiare un secondo dopo l'apertura.
    const acc = ctx.quadro().accesso();
    const p = prospettive(ctx.ruoli(), acc === true || (acc === null && ctx.nazioneAmmessa() && Boolean(ctx.ruoli()?.derivati?.carica)), ctx.quadro().impostazioni());
    const s = ctx.lente() ? null : salvate()[chiaveScelta()];
    return p.voci.includes(s) ? s : p.propria;
  }

  function cambiaPros(p) {
    trackEvent('private-dashboard-view', { view: p });
    if (!ctx.lente()) { try { sessionStorage.setItem(CHIAVE, JSON.stringify({ ...salvate(), [chiaveScelta()]: p })); } catch { /* vale per questa apertura */ } }
    ctx.cambiata();
    disegna();
    nodo.closest('#wp-private-root')?.scrollTo?.({ top: 0 });
  }

  const chiediDisegno = () => {
    clearTimeout(inCoda);
    // Le letture arrivano a raffica: un disegno per tutte.
    inCoda = setTimeout(() => { if (nodo.isConnected) disegna(); }, 60);
  };

  function leggi(chiave, fn) {
    const c = letti.get(chiave) || {};
    if (!c.inCorso && (!c.at || Date.now() - c.at > (c.v === null ? RIPROVA_MS : VECCHIO_MS))) {
      c.inCorso = true;
      letti.set(chiave, c);
      Promise.resolve().then(fn).then((v) => { c.v = v ?? null; }, (err) => {
        console.warn(`[plancia] ${chiave} non disponibile:`, err.message);
        c.v ??= null;
      }).finally(() => { c.inCorso = false; c.at = Date.now(); chiediDisegno();
        // Un archivio lento risponde alla seconda: una prova in più da sola,
        // poi solo quando la pagina si ridisegna.
        if (c.v === null && !c.riprovato) { c.riprovato = true; setTimeout(chiediDisegno, RIPROVA_MS + 500); }
      });
    }
    return c.v;
  }

  async function cache(path) {
    const res = await fetch(`${WARERA_CACHE_BASE}${path}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  function contesto(pros) {
    const q = ctx.quadro(); const r = ctx.ruoli() || {};
    const st = (stati[pros] ??= {});
    const cambia = (m) => { Object.assign(st, m); disegna(); };
    return {
      d: q.dati(), ruoli: r, st, cambia, leggi, cache,
      cid: q.dati()?.paese?.id || r.derivati?.countryId || null,
      lente: () => ({ asAccount: ctx.lente(), paese: q.paeseScelto() }),
      tavolo: ctx.tavolo, contrattiInAttesa: ctx.attesa,
      scheda: q.scheda, sintesi: q.sintesi, daFare: q.daFare,
      get mappaViva() { return usataMappa; },
      scegli(id, centra = false) {
        cambia({ regione: id === st.regione ? null : id });
        if (st.regione && centra && mappa) {
          mappa.centra(st.regione);
          nodo.querySelector('.wp-cr-eroe')?.scrollIntoView({ block: 'nearest', behavior: document.body.classList.contains('wp-no-motion') ? 'auto' : 'smooth' });
        }
      },
      mappa(modello) {
        mappa ??= creaMappa({
          onScegli: (id) => { const p = attiva(); const s = (stati[p] ??= {}); s.regione = id === s.regione ? null : id; disegna(); },
          testi: { nome: crT('mapName'), piu: crT('zoomIn'), meno: crT('zoomOut'), centra: crT('recentre') },
        });
        usataMappa = true;
        mappa.aggiorna(modello);
        return mappa.nodo;
      },
      votazioni() {
        const cid = this.cid;
        return cid ? leggi(`voti:${cid}`, async () => (await import('../political/votesApi.js')).leggiVotazioni(cid)) : null;
      },
      vaiScheda: ctx.vaiScheda, vaiPros: cambiaPros,
      politica: (voti = false) => apri(async () => (await import('../app/politicalOverlay.js')).openPoliticalView(this_cid(), state.nationMap?.get(this_cid())?.name || '', voti ? { openVotes: true } : {})),
      nazione: (id) => apri(async () => (await import('../app/nationsOverlay.js')).openNationsView(id)),
      unita: (id) => apri(async () => (await import('../app/muOverlay.js')).openMuView(id)),
      accordi: () => apri(async () => (await import('../app/accordiOverlay.js')).openAccordiView()),
      articolo: (id) => apri(async () => (await import('../app/newsOverlay.js')).openNewsView({ tab: 'articles', article: id })),
      scrivi: () => apri(async () => (await import('../app/newsOverlay.js')).openNewsView({ tab: 'write' })),
    };
    function this_cid() { return q.dati()?.paese?.id || r.derivati?.countryId || undefined; }
  }

  async function apri(fn) {
    try {
      (await import('../app/privateOverlay.js')).closePrivateView();
      await fn();
    } catch (err) { console.error('[plancia] apertura fallita:', err); }
  }

  function barraSezioni(voci, pros) {
    const nav = el('nav', 'wp-cr-nav');
    nav.setAttribute('role', 'tablist');
    for (const v of voci) {
      const b = legame('', () => cambiaPros(v), `wp-cr-nav-b wp-cr-c-${v}${v === pros ? ' attiva' : ''}`);
      b.setAttribute('role', 'tab');
      b.setAttribute('aria-selected', String(v === pros));
      con(b, el('span', null, nomeSezione(v)));
      const n = v === 'difesa' ? ctx.quadro().nuovi() : 0;
      if (n) b.appendChild(el('span', 'wp-pv-scheda-n wp-pv-scheda-n-allarme', String(n)));
      nav.appendChild(b);
    }
    // Su un telefono scorrono: quella aperta deve vedersi.
    requestAnimationFrame(() => { const a = nav.querySelector('.attiva'); if (a && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = a.offsetLeft - nav.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2; });
    return nav;
  }

  function disegna() {
    clearTimeout(inCoda);
    const q = ctx.quadro();
    const p = prospettive(ctx.ruoli(), q.accesso() === true, q.impostazioni());
    // Il permesso sulla nazione non è ancora arrivato: né la plancia del
    // ministro né quella del cittadino, che lampeggerebbe e sparirebbe.
    if (q.accesso() === null && !q.errore() && ctx.nazioneAmmessa()) {
      nodo.replaceChildren(con(el('div', 'wp-cr-eroe attesa'), con(el('div', 'wp-cr-testa'), vuoto(crT('loading')))));
      return;
    }
    const pros = p.voci.includes(attiva()) ? attiva() : p.propria;
    usataMappa = false;
    let s;
    try { s = scene[pros](contesto(pros)); } catch (err) {
      console.error('[plancia] disegno fallito:', err);
      nodo.replaceChildren(el('p', 'wp-pv-error', pvT('errErrore_server')), el('p', 'wp-pv-note', String(err?.message || err)));
      return;
    }
    const eroe = con(el('div', `wp-cr-eroe${usataMappa ? ' mappa' : ` ${s.tipo || ''}`}`), usataMappa ? s.figura : null,
      con(el('div', 'wp-cr-testa'), ...s.testa), usataMappa || !s.figura ? null : con(el('div', 'wp-cr-figura'), s.figura));
    const corpo = con(el('div', 'wp-cr-corpo'), ...s.sezioni);
    // Alcune schede tengono un campo di ricerca che sopravvive al ridisegno:
    // rimetterlo nella pagina gli toglierebbe il fuoco a metà parola.
    const fuoco = nodo.contains(document.activeElement) ? document.activeElement : null;
    const cursore = fuoco?.selectionStart;
    nodo.replaceChildren(...[
      q.errore() && q.accesso() === null ? con(el('p', 'wp-pv-error', q.errore()), document.createTextNode(' '), legame(pvT('retry'), () => q.ricarica())) : null,
      con(el('div', 'wp-cr-capo'), q.testata(), p.voci.length > 1 ? barraSezioni(p.voci, pros) : null),
      eroe, s.sotto || null, corpo, q.negato(),
    ].filter(Boolean));
    if (fuoco && nodo.contains(fuoco)) {
      fuoco.focus({ preventScroll: true });
      if (cursore != null) try { fuoco.setSelectionRange(cursore, cursore); } catch { /* non è un campo di testo */ }
    }
    if (!usataMappa && mappa) { mappa.distruggi(); mappa = null; }
    // Aperta da un link, la plancia può arrivare prima della geografia: senza
    // un secondo disegno la mappa resterebbe vuota finché non cambia un dato.
    clearTimeout(geografia);
    if (usataMappa && !state.baseGeoJSON) geografia = setTimeout(chiediDisegno, 700);
  }

  return {
    prospettiva: attiva, vai: cambiaPros,
    /** Il nodo, ridisegnato solo se è cambiato qualcosa che mostra. */
    render() {
      const q = ctx.quadro(); const t = ctx.tavolo();
      const f = [q.versione(), ctx.ruoli(), t.richieste(), t.battaglie(), ctx.attesa(), document.documentElement.lang];
      if (f.some((x, i) => x !== firma[i]) || !nodo.firstChild) { firma = f; disegna(); }
      return nodo;
    },
    distruggi() { clearTimeout(inCoda); clearTimeout(geografia); mappa?.distruggi(); mappa = null; nodo.remove(); },
  };
}
