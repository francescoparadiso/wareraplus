/* ══════════════════════════════════════════════════════════════
   NEWS — la scheda «Scrivi»
   ------------------------------------------------------------------
   Una bozza alla volta, da uno dei due cassetti di drafts.js. Per quelle
   sull'account vale la penna unica del server: scrive uno, gli altri
   vedono il testo cambiare. Chi la tiene la rinnova ogni venti secondi;
   dopo cinque minuti senza un tasto la lascia, così una scheda
   dimenticata aperta non ferma la redazione.

   Una riga scritta non si perde mai: se il server non risponde c'è il
   salvagente in localStorage, e se qualcun altro ha salvato nel mezzo la
   propria versione diventa una bozza su questo dispositivo.

   Pubblicare: il gioco non ha una procedura aperta ai siti, quindi si
   copia e si incolla nel suo editor (stesso HTML, vedi editorExt.js).
   ══════════════════════════════════════════════════════════════ */

import '../styles/newsWrite.css';
import { getLang } from '../shared/i18n.js';
import { updateBackParams } from '../app/backNav.js';
import { showToast } from '../diplomacy/utils.js';
import { categoria, lingua, nT, ORDINE } from './i18n.js';
import { erroreT, wT } from './i18nWrite.js';
import { copia, copiaHtml, dopo, esc, fa, ID_RE, ora, ricorda, ricordato, ICO } from './util.js';
import { chiediSi, chiedi, chiudiPop, convertiLink, creaEditor, finestrella } from './editor.js';
import { chiSono, eliminaLocale, eliminaModello, entraConDiscord, leggiLocale, locali, modelli, nuovaLocale, plus, salvaLocale, salvaModello } from './drafts.js';
import { corpoArticolo } from './sanitize.js';
import { creaDati } from './dataPanel.js';
import { dT } from './i18nData.js';
import { MODELLI } from './templates.js';

const LINGUE = ['ar', 'en', 'es', 'de', 'nl', 'tr', 'pt', 'lt', 'it', 'ro', 'uk', 'fr', 'sv', 'pl', 'hr', 'lv', 'sr', 'id', 'el', 'hi', 'cs', 'hu', 'he', 'ja', 'no', 'da', 'fi', 'bg', 'ru', 'et', 'zh-Hant-TW'];
const CATEGORIE = ['news', 'politics', 'military', 'economy', 'election', 'guide', 'stats', 'entertainment', 'giveaway', 'begging', 'other'];
const ULTIMA = 'we_news_draft_last'; const RIPOSO_MS = 5 * 60_000;
const salvagente = (id) => `we_news_sos_${id}`;

let host = null; let E = null; let D = null; let scheda = 'dati'; let me = null; let perche = null;
let cur = null;             // { id, conto, titolo, html, lingua, categoria, rev?, b? , versioni? }
let scrivo = false; let sporca = false; let inVolo = null; let ultimoTasto = 0; let orologio = 0; let tic = 0; let turno = 0;

const $ = (s) => host.querySelector(s);
const condivisa = () => Boolean(cur?.conto && cur.b.giornaleId);
const avviso = (t, tipo = 'info') => showToast(t, tipo);
const opz = (l, v, nome) => [...new Set([...l, v].filter(Boolean))].map((x) => `<option value="${esc(x)}"${x === v ? ' selected' : ''}>${esc(nome(x))}</option>`).join('');

export async function initWriteTab(el, { bozza } = {}) {
  const mio = ++turno;
  smonta();
  host = el;
  host.innerHTML = `<div class="wp-ed">
    <section class="wp-ed-main">
      <div class="wp-ed-banner" hidden></div>
      <input class="wp-ed-title" maxlength="200" dir="auto">
      <div class="wp-ed-meta"></div>
      <div class="wp-ed-host"></div>
      <div class="wp-ed-prev wp-nw-sheet" hidden></div>
      <footer class="wp-ed-foot"><span class="wp-ed-cnt"></span><span class="wp-ed-save" role="status"></span><span class="wp-ed-act"></span></footer>
      <div class="wp-ed-comm"></div>
    </section>
    <aside class="wp-ed-side"><div class="wp-ed-sw2" role="tablist"></div><div class="wp-dt" role="tabpanel"></div><div class="wp-ed-bozze" role="tabpanel"></div></aside></div>`;
  D = creaDati({
    lingua: () => cur?.lingua || getLang(), puo: () => scrivo,
    inserisci: (h) => { anteprima(false); E.inserisci(h); foglioGiu(); },
    testo: (t) => { anteprima(false); E.ed.chain().focus().insertContent(`${/[\s(]$|^$/.test(prima()) ? '' : ' '}${t}`).run(); foglioGiu(); },
    articolo: riempi,
    modelli: () => [...MODELLI.map(([k, cat, fn]) => [wT(k), () => riempi({ html: pulito(fn()), categoria: cat })]), ...modelli().map((m) => [m.nome, () => riempi({ html: m.html })])],
  });
  E = creaEditor({ host: $('.wp-ed-host'), onChange: toccata, comandi: D.comandi });
  $('.wp-ed-doc').insertAdjacentHTML('beforeend', '<div class="wp-ed-start" hidden></div>');
  schede();
  $('.wp-ed-title').addEventListener('input', toccata);
  orologio = setInterval(giro, 4000);
  ({ me, perche } = await chiSono());
  if (mio !== turno) return;
  // Ciò che chiede l'indirizzo, poi l'ultima aperta, poi un foglio bianco.
  const voluta = bozza || ricordato(ULTIMA, null);
  let ok = false;
  if (voluta && /^\d+$/.test(voluta) && me) ok = await apriConto(voluta);
  else if (voluta) ok = apriLocale(voluta);
  if (!ok && mio === turno) mettiLocale(nuovaLocale({ lingua: getLang() }));
  lato();
}

/** Il testo del paragrafo prima del cursore: serve a sapere se ci vuole uno spazio. */
const prima = () => { const { $from } = E.ed.state.selection; return $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc'); };
const pulito = (h) => h.replace(/<p><\/p>(?=<(?:ul|ol|table|details))/g, '');

/** Un articolo già steso va nel foglio aperto se è bianco, altrimenti in una bozza nuova: mai sopra un testo. */
async function riempi({ titolo = '', html, categoria: c, lingua: l }) {
  foglioGiu();
  if (!scrivo || !E.ed.isEmpty) { await nuovaDa({ titolo, html, categoria: c, lingua: l || cur?.lingua }); return; }
  if (titolo && !$('.wp-ed-title').value.trim()) $('.wp-ed-title').value = titolo;
  if (CATEGORIE.includes(c)) cur.categoria = c;
  E.metti(html, { storia: true });
  testa(); toccata(); vuoto();
  host.closest('#wp-news-root')?.scrollTo({ top: 0 });
}

// ── La colonna: dati di gioco, oppure bozze ────────────────────────────
function schede(quale = scheda) {
  scheda = quale;
  const sw = $('.wp-ed-sw2');
  sw.innerHTML = `${[['dati', dT('panel')], ['bozze', wT('drafts')]].map(([k, t]) => `<button type="button" role="tab" data-k="${k}" aria-selected="${k === scheda}">${esc(t)}</button>`).join('')}<button type="button" class="wp-ed-giu" aria-label="${esc(wT('close'))}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 5 10 10M15 5 5 15"/></svg></button>`;
  sw.onclick = (e) => { const b = e.target.closest('button'); if (!b) return; if (b.dataset.k) { schede(b.dataset.k); sw.querySelector(`[data-k=${b.dataset.k}]`).focus(); } else foglioGiu(); };
  $('.wp-dt').hidden = scheda !== 'dati'; $('.wp-ed-bozze').hidden = scheda !== 'bozze';
}
/** Sotto i 1000 px la colonna è un foglio che sale dal basso: si apre dal piede, si chiude da sé dopo l'uso. */
function foglioSu(k) { const s = $('.wp-ed-side'); const gia = s.classList.contains('su') && scheda === k; schede(k); s.classList.toggle('su', !gia); }
const foglioGiu = () => host?.querySelector('.wp-ed-side')?.classList.remove('su');

export const aggiornaDati = () => D?.aggiorna();

/** Le proposte stanno sul foglio finché è bianco. */
function vuoto() {
  const el = $('.wp-ed-start'); const si = Boolean(E?.ed.isEmpty && scrivo);
  if (si && el.hidden) D.partenze(el);
  el.hidden = !si; $('.wp-ed-doc').classList.toggle('bianco', si);
}

function smonta() { clearInterval(orologio); E?.distruggi(); E = null; D = null; }

/** Un testo che arriva da fuori (articolo, edizione, modello) apre una bozza nuova. */
export async function nuovaDa({ titolo = '', html = '', lingua: l, categoria: c } = {}) {
  await lascia();
  const b = nuovaLocale({ titolo, html, lingua: l || getLang(), categoria: CATEGORIE.includes(c) ? c : 'news' });
  mettiLocale(b);
  if (html) { sporca = true; await salva(); }
  lato();
}

// ── Aprire ─────────────────────────────────────────────────────────────
function mettiLocale(b) { cur = { ...b, conto: false }; scrivo = true; posa(); }
function apriLocale(id) { const b = leggiLocale(id); if (!b) return false; mettiLocale(b); return true; }

async function apriConto(id) {
  let b;
  try { ({ bozza: b } = await plus(`/bozze/${id}`)); } catch (err) { avviso(erroreT(err), 'error'); return false; }
  prendi(b);
  scrivo = false;
  if (b.puoi.scrivere && (!b.blocco || b.blocco.mio)) await impugna();
  posa();
  // Il testo rimasto fuori l'ultima volta che il server non rispondeva.
  const s = ricordato(salvagente(id), null);
  if (s && (s.html !== b.html || s.titolo !== b.titolo)) {
    if (s.rev === b.rev && scrivo) { cur.titolo = s.titolo; cur.html = s.html; posa(); sporca = true; salva(); } else { salvaLocale(nuovaLocale({ ...s, lingua: b.lingua || 'en' })); avviso(wT('conflict')); }
  }
  via(salvagente(id));
  return true;
}
const via = (k) => { try { localStorage.removeItem(k); } catch { /* storage spento */ } };
function prendi(b) { cur = { id: String(b.id), conto: true, b, rev: b.rev, titolo: b.titolo, html: b.html, lingua: b.lingua || getLang(), categoria: b.categoria || 'news' }; }

async function impugna(forza = false) {
  try {
    const r = await plus(`/bozze/${cur.id}/blocco`, { forza });
    cur.b.blocco = r.blocco; scrivo = Boolean(r.blocco?.mio); ultimoTasto = Date.now();
    if (scrivo && r.rev !== cur.rev) { const { bozza } = await plus(`/bozze/${cur.id}`); prendi(bozza); }
  } catch (err) { scrivo = false; avviso(erroreT(err), 'error'); }
}

// ── Salvare ────────────────────────────────────────────────────────────
function toccata() {
  if (!scrivo) return;
  sporca = true; ultimoTasto = Date.now();
  conta(); vuoto(); segnaSalva('saving'); dopoSalva();
}
const dopoSalva = dopo(() => salva(), 1300);
const foglio = () => ({ titolo: $('.wp-ed-title').value.trim(), html: E.html(), lingua: cur.lingua, categoria: cur.categoria });

async function salva() {
  if (!sporca || !cur || !E) return;
  if (inVolo) { await inVolo; return salva(); }
  const c = cur; const f = foglio();
  sporca = false; Object.assign(c, f);
  if (!c.conto) {
    if (!f.titolo && !f.html && !leggiLocale(c.id)) { segnaSalva(''); return; }
    const nuova = !leggiLocale(c.id);
    if (salvaLocale(c)) segnaSalva('savedAt'); else { segnaSalva(''); banda(wT('storageFull')); }
    ricorda(ULTIMA, c.id);
    lato(nuova);
    return;
  }
  inVolo = plus(`/bozze/${c.id}`, { ...f, rev: c.rev }).then((r) => {
    c.rev = r.rev; via(salvagente(c.id)); rinomina(c, r.at);
    if (c === cur) segnaSalva('savedAt');
  }, (err) => {
    if (err.stato === 409) {
      salvaLocale(nuovaLocale(f));
      if (c === cur) apriConto(c.id).then(() => { banda(wT('conflict')); lato(); });
    } else {
      ricorda(salvagente(c.id), { ...f, rev: c.rev });
      if (c !== cur) return;
      sporca = true; segnaSalva('saveFail');
      if (err.stato >= 400 && err.stato < 500 && err.stato !== 429) { avviso(erroreT(err), 'error'); return; }   // riprova alla prossima modifica
      setTimeout(() => { if (c === cur) salva(); }, 8000);
    }
  }).finally(() => { inVolo = null; });
  await inVolo;
}

/** Salva e posa la penna: si cambia bozza, scheda, o si chiude la sezione. */
async function lascia() {
  chiudiPop();
  if (!cur || !E) return;
  const c = cur; const penna = scrivo;
  await salva();
  if (c.conto && penna) plus(`/bozze/${c.id}/blocco`, { lascia: true }).catch(() => { /* scade da sola */ });
}
export function lasciaScrivi() { clearInterval(orologio); turno++; return lascia(); }
window.addEventListener('pagehide', () => { if (sporca && cur && E) { const f = foglio(); if (cur.conto) ricorda(salvagente(cur.id), { ...f, rev: cur.rev }); else salvaLocale({ ...cur, ...f }); } });

// ── Il giro: rinnova la penna, o guarda scrivere gli altri ─────────────
async function giro() {
  if (!cur?.conto || document.hidden || !host?.isConnected || inVolo) return;
  const c = cur; tic++;
  if (scrivo && tic % 5) return;
  try {
    if (scrivo && condivisa() && Date.now() - ultimoTasto > RIPOSO_MS) { await lascia(); if (c !== cur) return; scrivo = false; c.b.blocco = null; stato(); return; }
    if (scrivo) {
      const r = await plus(`/bozze/${c.id}/blocco`, {});
      if (c === cur && !r.blocco?.mio) { const f = foglio(); if (sporca) salvaLocale(nuovaLocale(f)); sporca = false; await apriConto(c.id); return; }
    }
    const v = await plus(`/bozze/${c.id}/vivo?rev=${c.rev}`);
    if (c !== cur) return;
    c.b.blocco = v.blocco; c.b.stato = v.stato;
    if (JSON.stringify(v.commenti) !== JSON.stringify(c.b.commenti)) { c.b.commenti = v.commenti; commenti(); }
    if (!scrivo && v.html !== undefined) { c.rev = v.rev; c.titolo = v.titolo; c.html = v.html; $('.wp-ed-title').value = v.titolo; E.metti(v.html); conta(); rinomina(c, Date.now()); }
    if (!scrivo) stato();
  } catch (err) { if (err.stato === 404 && c === cur) { avviso(erroreT(err), 'error'); mettiLocale(nuovaLocale({ lingua: getLang() })); lato(); } }
}

// ── Disegno ────────────────────────────────────────────────────────────
function posa() {
  sporca = false;
  $('.wp-ed-title').value = cur.titolo; $('.wp-ed-title').placeholder = wT('titlePh'); $('.wp-ed-title').setAttribute('aria-label', wT('titlePh'));
  E.metti(cur.html);
  anteprima(false); testa(); stato(); conta(); commenti(); segnaSalva('');
  ricorda(ULTIMA, cur.id);
  updateBackParams('news', { tab: 'write', draft: cur.conto ? cur.id : null });
}
const conta = () => { const s = E.ed.storage.characterCount; $('.wp-ed-cnt').textContent = `${wT('words', { n: s.words() })} · ${wT('chars', { n: s.characters() })}`; };
const segnaSalva = (k) => { $('.wp-ed-save').textContent = k ? wT(k, { t: ora(Date.now()) }) : ''; };
function banda(testo, bottoni = '') { const b = $('.wp-ed-banner'); b.hidden = !testo; b.innerHTML = `<span>${esc(testo)}</span>${bottoni}`; }

/** Chi può scrivere adesso, e cosa lo dice. */
function stato() {
  E.abilita(scrivo); $('.wp-ed-title').readOnly = !scrivo;
  vuoto(); D.colonna($('.wp-dt'));
  const b = cur.conto ? cur.b : null;
  if (!b || scrivo) { banda(''); return; }
  if (!b.puoi.scrivere) banda(b.blocco ? wT('lockBy', { n: b.blocco.nome }) : wT('readOnly'));
  else if (b.blocco && !b.blocco.mio) banda(wT('lockBy', { n: b.blocco.nome }), b.puoi.dirigere ? `<button type="button" class="wp-nw-btn" data-a="forza">${esc(wT('takeOver'))}</button>` : '');
  else banda(wT('freeNow'), `<button type="button" class="wp-nw-btn primary" data-a="penna">${esc(wT('startW'))}</button>`);
  $('.wp-ed-banner [data-a]')?.addEventListener('click', async (e) => {
    e.currentTarget.disabled = true; await impugna(e.currentTarget.dataset.a === 'forza'); posa();
  });
}

const giornaliMiei = () => (me?.giornali || []).filter((g) => g.ruolo !== 'lettore');
const nomeGiornale = (id) => me?.giornali.find((g) => g.id === id)?.nome || '—';

function testa() {
  const m = $('.wp-ed-meta'); const b = cur.b;
  const posto = cur.conto ? (b.giornaleId ? `g${b.giornaleId}` : 'conto') : 'qui';
  const posti = [...(cur.conto ? [] : [['qui', wT('onDevice')]]), ...(me ? [['conto', wT('onAccount')], ...giornaliMiei().map((g) => [`g${g.id}`, g.nome])] : [])];
  if (!posti.some((p) => p[0] === posto)) posti.push([posto, nomeGiornale(b?.giornaleId)]);
  const stati = ['idea', 'bozza', 'revisione', ...(b?.puoi.dirigere ? ['pronto'] : [])];
  if (b && !stati.includes(b.stato)) stati.push(b.stato);
  const sel = (k, et, o, no) => `<label class="wp-nw-sel"><span>${esc(et)}</span><select data-m="${k}"${no ? ' disabled' : ''}>${o}</select></label>`;
  m.innerHTML = `${sel('lingua', '', opz(LINGUE, cur.lingua, lingua))}${sel('categoria', '', opz(CATEGORIE, cur.categoria, categoria))}
    ${posti.length > 1 ? sel('posto', wT('moveTo'), posti.map(([v, n]) => `<option value="${v}"${v === posto ? ' selected' : ''}>${esc(n)}</option>`).join(''), cur.conto && !b.mia) : ''}
    ${condivisa() ? sel('stato', wT('status'), stati.map((s) => `<option value="${s}"${s === b.stato ? ' selected' : ''}>${esc(wT(`st_${s}`))}</option>`).join(''), !b.puoi.scrivere) : ''}
    ${condivisa() && (b.mia || b.puoi.dirigere) ? `<label class="wp-nw-switch"><input type="checkbox" data-m="chiusa"${b.chiusa ? ' checked' : ''}><i></i>${esc(wT('onlyMe'))}</label>` : ''}<button type="button" class="wp-nw-btn wp-ed-nuovo">${esc(wT('newDraft'))}</button>`;
  m.querySelector('.wp-ed-nuovo').addEventListener('click', () => nuovaDa());
  m.querySelector('[data-m=lingua]').setAttribute('aria-label', lingua(cur.lingua)); m.querySelector('[data-m=categoria]').setAttribute('aria-label', categoria(cur.categoria));
  for (const x of m.querySelectorAll('[data-m]')) x.addEventListener('change', () => cambia(x));
  $('.wp-ed-act').innerHTML = `<button type="button" class="wp-nw-btn wp-ed-solom" data-a="dati">${esc(dT('panel'))}</button><button type="button" class="wp-nw-btn wp-ed-solom" data-a="bozze">${esc(wT('drafts'))}</button><button type="button" class="wp-nw-btn" data-a="strumenti">${esc(wT('tools'))}</button><button type="button" class="wp-nw-btn" data-a="prev">${esc(wT('preview'))}</button><button type="button" class="wp-nw-btn primary" data-a="pub">${esc(wT('publish'))}</button>`;
  const a = (k) => $(`.wp-ed-act [data-a=${k}]`);
  a('dati').addEventListener('click', () => foglioSu('dati')); a('bozze').addEventListener('click', () => foglioSu('bozze'));
  a('strumenti').addEventListener('click', (e) => strumenti(e.currentTarget));
  a('prev').addEventListener('click', () => anteprima($('.wp-ed-prev').hidden));
  a('pub').addEventListener('click', (e) => pubblica(e.currentTarget));
}

async function cambia(x) {
  const k = x.dataset.m;
  if (k === 'lingua' || k === 'categoria') { cur[k] = x.value; if (scrivo) toccata(); return; }
  x.disabled = true;
  try {
    if (k === 'stato') cur.b.stato = (await plus(`/bozze/${cur.id}/stato`, { stato: x.value })).bozza.stato;
    if (k === 'chiusa') cur.b.chiusa = (await plus(`/bozze/${cur.id}/chiusa`, { chiusa: x.checked })).bozza.chiusa;
    if (k === 'posto') await sposta(x.value);
  } catch (err) { avviso(erroreT(err), 'error'); }
  testa(); lato();
}

async function sposta(dove) {
  const giornaleId = dove.startsWith('g') ? Number(dove.slice(1)) : null;
  if (!cur.conto) {
    const { bozza } = await plus('/bozze', { ...foglio(), giornaleId });
    // Solo adesso che il server ce l'ha: la copia qui non serve più.
    eliminaLocale(cur.id);
    prendi(bozza); await impugna(); posa();
    return;
  }
  await salva();
  prendi((await plus(`/bozze/${cur.id}/sposta`, { giornaleId })).bozza);
  await impugna(); posa();
}

// ── La colonna delle bozze ─────────────────────────────────────────────
let _conto = []; let _latoN = 0;
async function lato(ricarica = true) {
  const n = ++_latoN;
  disegnaLato();
  if (!me || !ricarica) return;
  const gruppi = await Promise.all([null, ...me.giornali].map((g) => plus(`/bozze${g ? `?giornale=${g.id}` : ''}`).then((r) => ({ g, l: r.bozze }), () => null)));
  if (n !== _latoN || !host?.isConnected) return;
  _conto = gruppi.filter(Boolean);
  disegnaLato();
}
/** Il titolo nella colonna segue quello che si scrive, senza richiedere l'elenco. */
function rinomina(c, at) {
  const x = _conto.flatMap((g) => g.l).find((y) => String(y.id) === c.id);
  if (!x) return;
  const cambia = x.titolo !== c.titolo; x.titolo = c.titolo; x.aggiornato = at;
  if (cambia) disegnaLato();
}
function disegnaLato() {
  const el = $('.wp-ed-bozze'); if (!el) return;
  // Sull'account può eliminare chi l'ha scritta e chi dirige il giornale: gli altri non vedono il cestino.
  const posso = (x, conto, g) => !conto || x.mia || ['direttore', 'redattore'].includes(g?.ruolo);
  const voce = (x, conto, g) => `<li>${posso(x, conto, g) ? `<button type="button" class="wp-ed-via" data-via="${x.id}"${conto ? ' data-c="1"' : ''} title="${esc(wT('delete'))}" aria-label="${esc(`${wT('delete')}: ${x.titolo || wT('untitled')}`)}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4.500h11M6 4.500V2.500h4v2M4 4.500l.6 9h6.800l.6-9M6.700 7v4M9.300 7v4"/></svg></button>` : ''}<button type="button" data-${conto ? 'conto' : 'qui'}="${x.id}"${String(x.id) === cur?.id ? ' aria-current="true"' : ''}><b dir="auto">${esc(x.titolo || wT('untitled'))}</b>
    <small>${conto && x.giornaleId ? `${esc(wT(`st_${x.stato}`))} · ` : ''}${x.scrive && String(x.id) !== cur?.id ? `<em>${esc(wT('writing', { n: x.scrive }))}</em>` : `${conto && x.giornaleId ? `${esc(x.autore || '')} · ` : ''}${esc(fa(conto ? x.aggiornato : x.at))}`}${x.commenti ? ` · ${ICO.commenti} ${x.commenti}` : ''}</small></button></li>`;
  const gruppo = (t, l, conto, g) => (l.length ? `<h6>${esc(t)}</h6><ul>${l.map((x) => voce(x, conto, g)).join('')}</ul>` : '');
  const qui = locali();
  const corpo = gruppo(wT('onDevice'), qui, false) + _conto.map(({ g, l }) => gruppo(g ? g.nome : wT('onAccount'), l.filter((x) => x.stato !== 'pubblicato'), true, g)).join('');
  el.innerHTML = `${corpo || `<p class="wp-nw-dim">${esc(wT('noDrafts'))}</p>`}
    ${perche === 'login' ? `<p class="wp-nw-dim">${esc(wT('loginSave'))}</p><button type="button" class="wp-nw-btn" data-a="login">${esc(wT('login'))}</button>` : perche ? `<p class="wp-nw-dim">${esc(wT(perche === 'server' ? 'noApi' : 'needVerify'))}</p>` : ''}
    ${modelli().length ? `<h6>${esc(wT('templates'))}</h6>${modelli().map((m) => `<span class="wp-ed-mio"><button type="button" class="wp-ed-voce" data-m="${m.id}" dir="auto">${esc(m.nome)}</button><button type="button" data-x="${m.id}" aria-label="${esc(`${wT('delete')}: ${m.nome}`)}">×</button></span>`).join('')}` : ''}`;
  for (const b of el.querySelectorAll('[data-m]')) b.addEventListener('click', () => { const m = modelli().find((x) => x.id === Number(b.dataset.m)); if (m) riempi({ html: m.html }); });
  for (const b of el.querySelectorAll('[data-x]')) b.addEventListener('click', () => { eliminaModello(Number(b.dataset.x)); disegnaLato(); });
  el.querySelector('[data-a=login]')?.addEventListener('click', async () => { await lascia(); entraConDiscord('write'); });
  for (const b of el.querySelectorAll('[data-via]')) b.addEventListener('click', () => eliminaUna(b, b.dataset.via, Boolean(b.dataset.c)));
  for (const b of el.querySelectorAll('[data-qui],[data-conto]')) b.addEventListener('click', async () => {
    const id = b.dataset.qui || b.dataset.conto;
    if (id === cur.id) return;
    await lascia();
    if (b.dataset.conto) { if (!await apriConto(id)) return; } else apriLocale(id);
    disegnaLato(); foglioGiu();
  });
}

// ── Anteprima, strumenti, pubblicazione ────────────────────────────────
function anteprima(si) {
  const p = $('.wp-ed-prev'); p.hidden = !si; $('.wp-ed-host').hidden = si; $('.wp-ed-title').hidden = si;
  p.replaceChildren();
  if (si) { const h = document.createElement('h1'); h.className = 'wp-nw-rtit'; h.dir = 'auto'; h.textContent = $('.wp-ed-title').value || wT('untitled'); const c = corpoArticolo(E.html()); c.dir = 'auto'; p.append(h, c); }
  const b = $('.wp-ed-act [data-a=prev]'); if (b) b.textContent = wT(si ? 'edit' : 'preview');
}

function strumenti(btn) {
  const voci = [['find', () => { anteprima(false); E.mostraTrova(true); }], ['importA', () => importa(btn)], ['exportH', esporta], ['versions', () => versioni(btn)], ['trCopy', () => traduciCopia(btn)],
    ['saveTpl', () => chiedi(btn, { ph: wT('fName'), valore: $('.wp-ed-title').value, azione: wT('save'), prova: (v) => { if (!v) return wT('ckTitle'); if (!salvaModello(v.slice(0, 80), E.html())) return wT('storageFull'); disegnaLato(); return true; } })],
    ...(!cur.conto || cur.b.puoi.eliminare ? [['delete', () => elimina(btn)]] : [])].filter((v) => scrivo || !v[2]);
  finestrella(btn, (el) => {
    el.innerHTML = voci.map(([k], i) => `<button type="button" class="wp-ed-voce${k === 'delete' ? ' error' : ''}" data-i="${i}">${esc(wT(k))}</button>`).join('');
    el.addEventListener('click', (e) => { const i = e.target.closest('[data-i]')?.dataset.i; if (i) { chiudiPop(); voci[i][1](); } });
  });
}
const importa = (btn) => chiedi(btn, { ph: wT('importPh'), azione: wT('importA'), prova: async (v) => {
  if (/^<\w/.test(v)) { nuovaDa({ html: v }); return true; }
  const id = (/article\/([0-9a-f]{24})/i.exec(v) || [])[1] || (ID_RE.test(v) ? v : null);
  if (!id) return false;
  const a = await (await import('./api.js')).leggiArticolo(id).catch(() => null);
  if (!a) return wT('e_articolo_non_trovato');
  nuovaDa({ titolo: a.title, html: a.content, lingua: a.language, categoria: a.category });
  return true;
} });
function esporta() {
  const t = $('.wp-ed-title').value || wT('untitled');
  const u = URL.createObjectURL(new Blob([`<!doctype html><meta charset="utf-8"><title>${esc(t)}</title>\n<h1>${esc(t)}</h1>\n${E.html()}\n`], { type: 'text/html' }));
  const a = document.createElement('a'); a.href = u; a.download = `${t.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80)}.html`; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 5000);
}
async function versioni(btn) {
  await salva();
  if (cur.conto) try { cur.b.versioni = (await plus(`/bozze/${cur.id}`)).bozza.versioni; } catch { /* resta l'elenco di prima */ }
  const l = cur.conto ? cur.b.versioni : leggiLocale(cur.id)?.versioni || [];
  finestrella(btn, (el) => {
    el.innerHTML = l.length ? l.map((v, i) => `<div class="wp-ed-ver"><span dir="auto">${esc(v.titolo || wT('untitled'))}<small>${esc(fa(v.at))}${v.nome ? ` · ${esc(v.nome)}` : ''}</small></span>${scrivo ? `<button type="button" class="wp-nw-btn" data-i="${i}">${esc(wT('restore'))}</button>` : ''}</div>`).join('') : `<p class="wp-nw-dim">${esc(wT('noVersions'))}</p>`;
    el.addEventListener('click', async (e) => {
      const i = e.target.closest('[data-i]')?.dataset.i; if (!i) return;
      chiudiPop();
      try {
        const v = cur.conto ? await plus(`/bozze/${cur.id}/versioni/${l[i].rev}`) : l[i];
        $('.wp-ed-title').value = v.titolo; E.metti(v.html, { storia: true }); toccata();
      } catch (err) { avviso(erroreT(err), 'error'); }
    });
  });
}
function traduciCopia(btn) {
  finestrella(btn, (el) => {
    el.innerHTML = `<form class="wp-ed-ask"><p>${esc(wT('trWarn'))}</p><label class="wp-nw-sel"><span>${esc(wT('trInto'))}</span><select>${opz(ORDINE.filter((l) => l !== cur.lingua), null, lingua)}</select></label><div><button class="wp-nw-btn primary">${esc(wT('trCopy'))}</button></div><output class="wp-nw-dim" role="status"></output></form>`;
    el.firstChild.addEventListener('submit', async (e) => {
      e.preventDefault();
      const a = el.querySelector('select').value; const out = el.querySelector('output'); el.querySelector('button').disabled = true;
      const { traduci, traduciCorpo } = await import('./translate.js');
      const f = foglio(); const doc = new DOMParser().parseFromString(f.html, 'text/html');
      const avanza = (_c, x) => { out.textContent = `${Math.round((x || 0) * 100)}%`; };
      const titolo = f.titolo ? await traduci(f.titolo, f.lingua, { a, avanza }).then((r) => r.testo, () => f.titolo) : '';
      const r = await traduciCorpo(doc.body, f.lingua, { a, avanza, fermo: () => !el.isConnected });
      if (!el.isConnected) return;
      if (!r.motore) { out.textContent = wT('err'); el.querySelector('button').disabled = false; return; }
      chiudiPop();
      await nuovaDa({ titolo, html: doc.body.innerHTML, lingua: a, categoria: f.categoria });
    });
  });
}
/** Dal cestino della colonna o dal menu Strumenti. Quella aperta lascia il posto a un foglio bianco. */
const eliminaUna = (btn, id, conto) => chiediSi(btn, wT('delDraftQ'), wT('delete'), async () => {
  const aperta = cur && String(cur.id) === String(id);
  // Un salvataggio in partenza la farebbe rinascere.
  const sospesa = aperta && sporca; if (aperta) sporca = false;
  try { if (conto) await plus(`/bozze/${id}/remove`, {}); else eliminaLocale(id); } catch (err) { if (sospesa) toccata(); avviso(erroreT(err), 'error'); return; }
  via(salvagente(id));
  for (const g of _conto) g.l = g.l.filter((x) => String(x.id) !== String(id));
  if (aperta) mettiLocale(nuovaLocale({ lingua: getLang() }));
  lato();
});
const elimina = (btn) => eliminaUna(btn, cur.id, Boolean(cur.conto));

/** Le immagini che non si caricano, provate davvero. */
async function immaginiRotte(html) {
  const l = [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll('img[src]')].map((i) => i.getAttribute('src'));
  const esiti = await Promise.all([...new Set(l)].slice(0, 60).map((src) => new Promise((ok) => { const i = new Image(); i.referrerPolicy = 'no-referrer'; i.onload = () => ok(true); i.onerror = () => ok(false); setTimeout(() => ok(true), 8000); i.src = src; })));
  return esiti.filter((x) => !x).length;
}
function pubblica(btn) {
  finestrella(btn, (el) => {
    const link = convertiLink(E.ed, { solo: true });
    const guai = [...(!$('.wp-ed-title').value.trim() ? [wT('ckTitle')] : []), ...(E.ed.isEmpty ? [wT('ckBody')] : [])];
    el.innerHTML = `<h6>${esc(wT('checks'))}</h6><ul class="wp-ed-ck">${guai.map((g) => `<li>${esc(g)}</li>`).join('')}${link ? `<li>${esc(wT('ckLink', { n: link }))}${scrivo ? ` <button type="button" class="wp-nw-link" data-a="fix">${esc(wT('ckFix'))}</button>` : ''}</li>` : ''}</ul>
      <p class="wp-nw-dim">${esc(wT('pubHow'))}</p>
      <ol class="wp-ed-passi"><li><button type="button" class="wp-nw-btn" data-a="t">${esc(wT('pub1'))}</button></li><li><button type="button" class="wp-nw-btn primary" data-a="h">${esc(wT('pub2'))}</button></li><li><a class="wp-nw-btn" href="https://app.warera.io/articles" target="_blank" rel="noopener">${esc(wT('pub3'))} ↗</a></li></ol>
      ${cur.conto && cur.b.puoi.scrivere ? `<form class="wp-ed-ask"><p>${esc(wT('pubLink'))}</p><input class="wp-nw-in" placeholder="https://app.warera.io/article/…" aria-label="${esc(wT('pubLink'))}"><div><button class="wp-nw-btn">${esc(wT('st_pubblicato'))}</button></div><output class="wp-nw-dim" role="alert"></output></form>` : ''}`;
    const ul = el.querySelector('ul');
    const bene = () => { if (!ul.children.length) ul.innerHTML = `<li class="ok">${esc(wT('ckOk'))}</li>`; };
    immaginiRotte(E.html()).then((n) => { if (n) ul.insertAdjacentHTML('beforeend', `<li>${esc(wT('ckImg', { n }))}</li>`); bene(); });
    el.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      if (b.dataset.a === 'fix') { convertiLink(E.ed); b.parentElement.remove(); bene(); return; }
      const ok = b.dataset.a === 't' ? await copia($('.wp-ed-title').value) : await copiaHtml(E.html());
      b.classList.toggle('fatto', ok);
      if (!ok) b.title = nT('copyFail');
    });
    el.querySelector('form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await salva(); const { bozza } = await plus(`/bozze/${cur.id}/stato`, { stato: 'pubblicato', articolo: el.querySelector('input').value }); cur.b.stato = bozza.stato; chiudiPop(); testa(); lato(); } catch (err) { el.querySelector('output').textContent = erroreT(err); }
    });
  }, 'wp-ed-pub');
}

// ── Commenti ───────────────────────────────────────────────────────────
function commenti() {
  const el = $('.wp-ed-comm');
  if (!condivisa()) { el.replaceChildren(); return; }
  const l = cur.b.commenti || [];
  const righe = l.map((c) => `<li class="${c.risolto ? 'risolto' : ''}"><p><b>${esc(c.nome || '—')}</b> <time>${esc(fa(c.at))}</time></p><p dir="auto">${esc(c.testo)}</p><button type="button" class="wp-nw-link" data-c="${c.id}" data-r="${c.risolto ? 0 : 1}">${esc(wT(c.risolto ? 'reopen' : 'resolve'))}</button>${c.mio || cur.b.puoi.dirigere ? ` <button type="button" class="wp-nw-link" data-c="${c.id}" data-r="x">${esc(wT('delete'))}</button>` : ''}</li>`).join('');
  // Chi sta scrivendo una nota non deve perderla quando arriva quella di un altro.
  const ta = el.querySelector('textarea'); const testo = ta?.value || ''; const fuoco = document.activeElement === ta && ta;
  el.innerHTML = `<h6>${esc(wT('comments'))}</h6><ul>${righe}</ul><form><textarea class="wp-nw-in" rows="2" maxlength="2000" dir="auto" placeholder="${esc(wT('commentPh'))}" aria-label="${esc(wT('commentPh'))}"></textarea><button class="wp-nw-btn">${esc(wT('send'))}</button></form>`;
  const t = el.querySelector('textarea'); t.value = testo; if (fuoco) t.focus();
  const manda = async (path, body) => { try { cur.b.commenti = (await plus(`/bozze/${cur.id}/commenti${path}`, body)).commenti; commenti(); } catch (err) { avviso(erroreT(err), 'error'); } };
  el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); const v = t.value.trim(); if (!v) return; t.value = ''; manda('', { testo: v }); });
  el.querySelector('ul').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) manda(`/${b.dataset.c}`, b.dataset.r === 'x' ? { elimina: true } : { risolto: b.dataset.r === '1' }); });
}

export function ritraduciScrivi() {
  if (!host?.isConnected || !cur || !E) return;
  $('.wp-ed-title').placeholder = wT('titlePh');
  $('.wp-ed-start').hidden = true;   // si ridisegna nella lingua nuova
  E.disegna(); testa(); schede(); stato(); conta(); commenti(); disegnaLato();
}
