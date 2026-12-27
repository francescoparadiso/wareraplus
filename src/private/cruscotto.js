/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — la plancia: una dashboard per carica (2026-12-27)
   ------------------------------------------------------------------
   Richiesta dell'utente: «una dashboard personalizzata anche graficamente,
   in stile futuristico, in base a chi logga». Chi entra trova la propria:
   il ministro della difesa la mappa dei confini con basi e bunker in
   accensione, quello dell'economia il flusso dei soldi, e così via
   (cruscottoScene.js). La carica decide solo da dove si PARTE: chi vede la
   nazione può passare alle altre, perché in un governo piccolo una persona
   copre due ministeri e un presidente li guarda tutti.

   ── COSA NON FA ────────────────────────────────────────────────────
   Non apre dati nuovi: legge il quadro della nazione già caricato
   (nazione.js), il tavolo dei contratti (board.js) e gli archivi pubblici
   del cache-server. Chi non ha accesso alla nazione vede solo prospettive
   fatte di dati pubblici; il permesso lo decide il server, non questa vista.

   ── IL COLORE ──────────────────────────────────────────────────────
   Ogni prospettiva ha il suo accento. Sta su `.wp-pv[data-pros]`
   (privateCruscotto.css) e non qui dentro, così prende TUTTA l'area
   riservata: anche nazione, operazioni e contratti hanno il colore di chi
   le guarda.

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
import { el, con, scelta, vuoto, legame } from './pezzi.js';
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
const CHIAVE = 'wp_pv_prospettiva';
const VECCHIO_MS = 10 * 60_000;
const RIPROVA_MS = 25_000;

/** Le prospettive aperte a questa persona, con davanti quella di partenza. */
export function prospettive(ruoli, accesso) {
  const comanda = Boolean(ruoli?.capacita?.chiedePer?.length);
  const l = accesso ? [...DI_GOVERNO] : ['cittadino'];
  if (comanda) l.push('comando');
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
  const salvate = () => { try { return JSON.parse(localStorage.getItem(CHIAVE)) || {}; } catch { return {}; } };

  function attiva() {
    // Finché il server non ha detto se la nazione si vede si suppone di sì:
    // il colore dell'area non deve cambiare un secondo dopo l'apertura.
    const acc = ctx.quadro().accesso();
    const p = prospettive(ctx.ruoli(), acc === true || (acc === null && ctx.nazioneAmmessa() && Boolean(ctx.ruoli()?.derivati?.carica)));
    const s = ctx.lente() ? null : salvate()[chiaveScelta()];
    return p.voci.includes(s) ? s : p.propria;
  }

  function cambiaPros(p) {
    trackEvent('private-dashboard-view', { view: p });
    if (!ctx.lente()) { try { localStorage.setItem(CHIAVE, JSON.stringify({ ...salvate(), [chiaveScelta()]: p })); } catch { /* vale per questa apertura */ } }
    ctx.cambiata();
    disegna();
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
      d: q.dati(), n: q.nemici(), nemiciErrore: Boolean(q.errore()), ruoli: r, st, cambia, leggi, cache,
      cid: q.dati()?.paese?.id || r.derivati?.countryId || null,
      lente: () => ({ asAccount: ctx.lente(), paese: q.paeseScelto() }),
      tavolo: ctx.tavolo, contrattiInAttesa: ctx.attesa, allarmi: () => q.nuovi(),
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
      vaiNazione: (v, nemico = null) => { ctx.vaiScheda('nazione'); q.vai(v, nemico); },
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

  function disegna() {
    clearTimeout(inCoda);
    const q = ctx.quadro();
    const p = prospettive(ctx.ruoli(), q.accesso() === true);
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
    const barra = p.voci.length > 1
      ? con(el('div', 'wp-cr-sguardo'), el('span', 'wp-cr-nota', crT('viewpoint')), scelta(p.voci.map((v) => [v, crT(`p_${v}`)]), pros, cambiaPros, crT('viewpoint')))
      : null;
    const eroe = con(el('div', `wp-cr-eroe${usataMappa ? ' mappa' : ` ${s.tipo || ''}`}`), usataMappa ? s.figura : null,
      con(el('div', 'wp-cr-testa'), ...s.testa), usataMappa ? null : con(el('div', 'wp-cr-figura'), s.figura));
    const corpo = con(el('div', 'wp-cr-corpo'), ...s.sezioni);
    nodo.replaceChildren(...[
      q.errore() && q.accesso() === null ? con(el('p', 'wp-pv-error', q.errore()), document.createTextNode(' '), legame(pvT('retry'), () => q.ricarica())) : null,
      barra, eroe, s.sotto || null, corpo,
    ].filter(Boolean));
    if (!usataMappa && mappa) { mappa.distruggi(); mappa = null; }
    // Aperta da un link, la plancia può arrivare prima della geografia: senza
    // un secondo disegno la mappa resterebbe vuota finché non cambia un dato.
    clearTimeout(geografia);
    if (usataMappa && !state.baseGeoJSON) geografia = setTimeout(chiediDisegno, 700);
  }

  return {
    prospettiva: attiva,
    /** Il nodo, ridisegnato solo se è cambiato qualcosa che mostra. */
    render() {
      const q = ctx.quadro(); const t = ctx.tavolo();
      const f = [q.dati(), q.nemici(), q.accesso(), q.errore(), ctx.ruoli(), t.richieste(), t.battaglie(), ctx.attesa(), document.documentElement.lang];
      if (f.some((x, i) => x !== firma[i]) || !nodo.firstChild) { firma = f; disegna(); }
      return nodo;
    },
    distruggi() { clearTimeout(inCoda); clearTimeout(geografia); mappa?.distruggi(); mappa = null; nodo.remove(); },
  };
}
