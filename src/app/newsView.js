/* ══════════════════════════════════════════════════════════════
   WarEra+ — Vista "News" (Approfondimenti)
   ------------------------------------------------------------------
   Richiesta esplicita dell'utente: "nella sezione insight vorrei che
   facessi un notiziario con tutte le info del ticker, chiamato News".

   Il ticker in cima alla mappa fa scorrere un ASSAGGIO delle notizie
   (max 5 per categoria, mescolate, tagliate a 30 — vedi
   newsTicker.js:_rebuildMessages): passano una alla volta e non si
   possono rileggere. Qui c'è lo stesso materiale ma completo, fermo e
   raggruppato per categoria, con il conteggio di quante notizie ci sono
   per ognuna.

   Zero logica duplicata e zero nuove chiamate di rete: i testi già
   tradotti arrivano da newsTicker.js:getNewsGroups(), che riusa i dati
   grezzi che il ticker ha comunque scaricato (le elezioni sono una
   chiamata per OGNI nazione — rifarle qui riaprirebbe il problema dei
   429 risolto col batching).

   i18n: dizionario LOCALE come per le barre menù (desktopMenuBar.js:
   MB_DICT) invece di aggiungere chiavi a shared/i18n.js — le etichette
   sono solo di questa vista, tenerle qui la lascia autonoma. I testi
   delle notizie sono invece già tradotti a monte (chiavi ticker_*).
   ══════════════════════════════════════════════════════════════ */

import '../styles/news.css';
import '../styles/newsPlus.css';
import { getNewsGroups, ensureNewsData, newsTargetFor } from './newsTicker.js';
import { nT } from '../news/i18n.js';
import { coloraNomi, fascia, senzaSegno } from '../news/live.js';
import { anteprime, spegni } from '../news/hover.js';
import { apriNelTool, vedi } from '../news/entities.js';
import { getLang } from '../shared/i18n.js';
import { trackEvent } from '../shared/analytics.js';

const NV_DICT = {
  en: { refresh: 'Refresh', loading: 'Printing the edition…', empty: 'No news at the moment', emptyCat: 'Nothing in this category', updated: 'Updated at', stories: 'stories', searchPh: 'Search the edition — e.g. Italy, sworn…', results: 'results for', noMatch: 'No story matches', battles: 'Ongoing battles', elections: 'Elections', wars: 'New wars', sworn: 'Sworn enemies', gameEvents: 'World events', stats24: 'Last 24 hours', sinceVisit: 'Since your last visit' },
  it: { refresh: 'Aggiorna', loading: 'Stampa dell\'edizione…', empty: 'Nessuna notizia al momento', emptyCat: 'Nulla in questa categoria', updated: 'Aggiornato alle', stories: 'notizie', searchPh: 'Cerca nell\'edizione — es. Italy, sworn…', results: 'risultati per', noMatch: 'Nessuna notizia corrisponde a', battles: 'Battaglie in corso', elections: 'Elezioni', wars: 'Nuove guerre', sworn: 'Nemici giurati', gameEvents: 'Eventi nel mondo', stats24: 'Ultime 24 ore', sinceVisit: 'Dall\'ultima visita' },
  es: { refresh: 'Actualizar', loading: 'Imprimiendo la edición…', empty: 'No hay noticias por ahora', emptyCat: 'Nada en esta categoría', updated: 'Actualizado a las', stories: 'noticias', searchPh: 'Buscar en la edición — p. ej. Italy, sworn…', results: 'resultados para', noMatch: 'Ninguna noticia coincide con', battles: 'Batallas en curso', elections: 'Elecciones', wars: 'Nuevas guerras', sworn: 'Enemigos jurados', gameEvents: 'Eventos del mundo', stats24: 'Últimas 24 horas', sinceVisit: 'Desde tu última visita' },
  de: { refresh: 'Aktualisieren', loading: 'Ausgabe wird gedruckt…', empty: 'Derzeit keine Nachrichten', emptyCat: 'Nichts in dieser Kategorie', updated: 'Aktualisiert um', stories: 'Meldungen', searchPh: 'Ausgabe durchsuchen — z. B. Italy, sworn…', results: 'Treffer für', noMatch: 'Keine Meldung passt zu', battles: 'Laufende Schlachten', elections: 'Wahlen', wars: 'Neue Kriege', sworn: 'Erzfeinde', gameEvents: 'Weltgeschehen', stats24: 'Letzte 24 Stunden', sinceVisit: 'Seit deinem letzten Besuch' },
  fr: { refresh: 'Actualiser', loading: 'Impression de l\'édition…', empty: 'Aucune actualité pour le moment', emptyCat: 'Rien dans cette catégorie', updated: 'Mis à jour à', stories: 'actualités', searchPh: 'Rechercher dans l\'édition — ex. Italy, sworn…', results: 'résultats pour', noMatch: 'Aucune actualité ne correspond à', battles: 'Batailles en cours', elections: 'Élections', wars: 'Nouvelles guerres', sworn: 'Ennemis jurés', gameEvents: 'Événements du monde', stats24: 'Dernières 24 heures', sinceVisit: 'Depuis votre dernière visite' },
  nl: { refresh: 'Vernieuwen', loading: 'Editie wordt gedrukt…', empty: 'Momenteel geen nieuws', emptyCat: 'Niets in deze categorie', updated: 'Bijgewerkt om', stories: 'berichten', searchPh: 'Zoek in de editie — bv. Italy, sworn…', results: 'resultaten voor', noMatch: 'Geen bericht komt overeen met', battles: 'Lopende veldslagen', elections: 'Verkiezingen', wars: 'Nieuwe oorlogen', sworn: 'Aartsvijanden', gameEvents: 'Wereldgebeurtenissen', stats24: 'Laatste 24 uur', sinceVisit: 'Sinds je laatste bezoek' },
  sv: { refresh: 'Uppdatera', loading: 'Upplagan trycks…', empty: 'Inga nyheter just nu', emptyCat: 'Inget i den här kategorin', updated: 'Uppdaterad kl.', stories: 'nyheter', searchPh: 'Sök i upplagan — t.ex. Italy, sworn…', results: 'träffar för', noMatch: 'Ingen nyhet matchar', battles: 'Pågående strider', elections: 'Val', wars: 'Nya krig', sworn: 'Svurna fiender', gameEvents: 'Världshändelser', stats24: 'Senaste 24 timmarna', sinceVisit: 'Sedan ditt senaste besök' },
  pt: { refresh: 'Atualizar', loading: 'A imprimir a edição…', empty: 'Sem notícias de momento', emptyCat: 'Nada nesta categoria', updated: 'Atualizado às', stories: 'notícias', searchPh: 'Procurar na edição — ex. Italy, sworn…', results: 'resultados para', noMatch: 'Nenhuma notícia corresponde a', battles: 'Batalhas em curso', elections: 'Eleições', wars: 'Novas guerras', sworn: 'Inimigos jurados', gameEvents: 'Eventos mundiais', stats24: 'Últimas 24 horas', sinceVisit: 'Desde a sua última visita' },
  ar: { refresh: 'تحديث', loading: 'جارٍ طباعة العدد…', empty: 'لا توجد أخبار حالياً', emptyCat: 'لا شيء في هذه الفئة', updated: 'آخر تحديث', stories: 'أخبار', searchPh: '…ابحث في العدد — مثل Italy أو sworn', results: 'نتائج لـ', noMatch: 'لا يوجد خبر مطابق لـ', battles: 'معارك جارية', elections: 'الانتخابات', wars: 'حروب جديدة', sworn: 'أعداء محلفون', gameEvents: 'أحداث العالم', stats24: 'آخر 24 ساعة', sinceVisit: 'منذ زيارتك الأخيرة' },
  hi: { refresh: 'ताज़ा करें', loading: 'संस्करण छप रहा है…', empty: 'अभी कोई समाचार नहीं', emptyCat: 'इस श्रेणी में कुछ नहीं', updated: 'अपडेट समय', stories: 'समाचार', searchPh: 'संस्करण में खोजें — जैसे Italy, शत्रु…', results: 'परिणाम:', noMatch: 'कोई समाचार मेल नहीं खाता', battles: 'जारी लड़ाइयाँ', elections: 'चुनाव', wars: 'नए युद्ध', sworn: 'घोषित शत्रु', gameEvents: 'विश्व की घटनाएँ', stats24: 'पिछले 24 घंटे', sinceVisit: 'आपकी पिछली यात्रा के बाद से' },
};
function nvT(key) {
  return NV_DICT[getLang()]?.[key] ?? NV_DICT.en[key] ?? key;
}

let rootEl = null;
let loading = false;
// Ultimi gruppi disegnati e testo cercato: la ricerca filtra SOLO il corpo
// (vedi renderBody), senza rifare né la testata né il ticker — che
// altrimenti si ricostruirebbero ad ogni tasto premuto, riavviando
// l'animazione del nastro e facendo perdere il fuoco al campo.
let lastGroups = null;
let query = '';

// Confronto senza accenti né maiuscole: cercare "italy" o "ITALY" o
// "Türkiye" scrivendo "turkiye" deve funzionare comunque.
function norm(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

// Filtro: tutti i termini scritti devono comparire (AND), ciascuno nel
// testo della notizia OPPURE nel nome/chiave della categoria. La chiave
// serve perché è in inglese e stabile: l'utente ha chiesto esplicitamente
// che scrivere "sworn" trovi i nemici giurati anche con l'interfaccia in
// italiano, dove la notizia dice "nemico giurato".
function filterGroups(groups, q) {
  const terms = norm(q).split(/\s+/).filter(Boolean);
  if (!terms.length) return groups;
  return groups.map(g => {
    const cat = `${norm(g.key)} ${norm(nvT(g.key))}`;
    return {
      ...g,
      messages: g.messages.filter(m => {
        const hay = `${norm(m)} ${cat}`;
        return terms.every(term => hay.includes(term));
      }),
    };
  });
}

export async function initNewsView(container) {
  rootEl = container;
  bindLangChange();
  render({ pending: true });
  // Alla PRIMA apertura i dati potrebbero non essere ancora arrivati (il
  // ticker fa il suo primo giro poco dopo il boot): ensureNewsData li
  // aspetta invece di mostrare una pagina vuota, e non tocca la rete se
  // ci sono già.
  await load(false);
  trackEvent('news-view-open');
}

// BUG FIX (segnalato dall'utente): cambiando lingua l'intestazione si
// traduceva subito ma le NOTIZIE restavano nella lingua precedente fino a
// un ricaricamento della pagina. Il ticker sulla mappa questo caso lo
// gestiva già (newsTicker.js si riformatta su 'wareraplus:langchange'),
// questa vista no.
//
// Basta ridisegnare: getNewsGroups() riformatta i messaggi dai dati grezzi
// già scaricati chiamando t() con la lingua nuova — nessuna chiamata di
// rete (rifare le elezioni, una per nazione, ad ogni cambio lingua
// riaprirebbe il problema dei 429 risolto col batching). Il testo cercato
// resta quello che è: è roba scritta dall'utente, non da tradurre.
let langBound = false;
function bindLangChange() {
  if (langBound) return; // una sola volta: initNewsView gira ad ogni apertura
  langBound = true;
  window.addEventListener('wareraplus:langchange', () => {
    if (!rootEl || !lastGroups) return;
    lastGroups = getNewsGroups() || lastGroups;
    render({ groups: lastGroups });
  });
}

/** La mappa ha i colori delle nazioni solo a caricamento finito (news/main.js). */
export function ridisegnaDiretta() { if (rootEl?.isConnected && lastGroups) render({ groups: getNewsGroups() || lastGroups }); }

async function load(force) {
  if (loading) return;
  loading = true;
  try {
    lastGroups = await ensureNewsData({ force });
    render({ groups: lastGroups });
  } catch (err) {
    console.warn('WarEra+ newsView: caricamento fallito', err);
    lastGroups = getNewsGroups();
    render({ groups: lastGroups });
  } finally {
    loading = false;
  }
}

function render({ groups, pending } = {}) {
  if (!rootEl) return;

  if (pending) {
    rootEl.innerHTML = `<div class="wp-news-empty">${escapeHtml(nvT('loading'))}</div>`;
    return;
  }

  const total = (groups || []).reduce((sum, g) => sum + g.messages.length, 0);
  const time = new Date().toLocaleTimeString(document.documentElement.lang || undefined, { hour: '2-digit', minute: '2-digit' });

  // La testata da quotidiano è della scheda Giornale (dal 2026-12-26): qui
  // si cerca e si aggiorna, quindi in cima stanno ricerca, ora e bottone.
  // La fascia ULTIM'ORA è la stessa del Giornale (src/news/live.js), coi
  // nomi delle nazioni colorati; la ricerca non la filtra, altrimenti
  // ripartirebbe da capo a ogni tasto.
  rootEl.innerHTML = `
    <div class="wp-news-paper">
      <div class="wp-pp-flashes" hidden></div>
      <div class="wp-news-top">
        ${total ? `<input type="search" id="wp-news-search-input" class="wp-nw-in" placeholder="${escapeHtml(nvT('searchPh'))}" aria-label="${escapeHtml(nvT('searchPh'))}" value="${escapeHtml(query)}" autocomplete="off">` : ''}
        <span id="wp-news-search-count" role="status" data-n="${total}" data-t="${escapeHtml(time)}"></span>
        <button type="button" class="wp-nw-btn" id="wp-news-refresh">${escapeHtml(nvT('refresh'))}</button>
      </div>
      <div class="wp-news-body" id="wp-news-body">${total ? '' : `<div class="wp-news-empty">${escapeHtml(nvT('empty'))}</div>`}</div>
    </div>`;
  bindRefresh();
  if (!total) return;
  bindSearch();
  fascia(rootEl.querySelector('.wp-pp-flashes'));
  anteprime(rootEl.querySelector('.wp-news-paper'));
  renderBody();
}

// Corpo dell'edizione (rubriche), l'unica parte che la ricerca
// ridisegna. Campo di ricerca e nastro restano dov'erano: così
// l'animazione del ticker non riparte e il campo non perde il fuoco
// mentre si scrive.
function renderBody() {
  const body = rootEl?.querySelector('#wp-news-body');
  if (!body || !lastGroups) return;

  const groups = filterGroups(lastGroups, query);
  const shown = groups.reduce((sum, g) => sum + g.messages.length, 0);

  const countEl = rootEl.querySelector('#wp-news-search-count');
  if (countEl) countEl.textContent = query.trim() ? `${shown} ${nvT('results')} “${query.trim()}”` : `${countEl.dataset.n} ${nvT('stories')} · ${nvT('updated')} ${countEl.dataset.t}`;

  if (!shown) {
    body.innerHTML = `<div class="wp-news-empty">${escapeHtml(nvT('noMatch'))} “${escapeHtml(query.trim())}”</div>`;
    return;
  }

  // Con la ricerca attiva le categorie senza risultati sparirebbero
  // lasciando titoli a zero: si mostrano solo quelle che hanno qualcosa.
  // Senza ricerca restano tutte (anche vuote, con la riga "nulla qui"),
  // così l'indice della pagina non balla fra un aggiornamento e l'altro.
  const filtering = !!query.trim();
  const sections = groups
    .filter(g => !filtering || g.messages.length)
    .map(g => `
    <section class="wp-news-rubric">
      <h3 class="wp-news-rubric-title" data-sec="news-${g.key}">${escapeHtml(nvT(g.key))} <small>${g.messages.length}</small></h3>
      ${g.messages.length
        ? `<ul class="wp-news-list">${g.messages.map(m => `<li class="wp-news-item" data-k="${escapeHtml(m)}"><span>${coloraNomi(senzaSegno(m))}</span>${newsTargetFor(m) ? mappa(senzaSegno(m)) : ''}</li>`).join('')}</ul>`
        : `<div class="wp-news-group-empty">${escapeHtml(nvT('emptyCat'))}</div>`}
    </section>`).join('');

  body.innerHTML = `<div class="wp-news-columns">${sections}</div>`;
  // WarEra+: il nome di una nazione apre la sua pagina, il resto della riga
  // chiude la vista e si "trova" sulla mappa (newsTargetFor → pingNewsTarget).
  body.onclick = (e) => {
    const nome = e.target.closest('.wp-pp-ent');
    if (nome) { spegni(); apriNelTool(nome.dataset.t, nome.dataset.i); return; }
    const riga = e.target.closest('.wp-news-item');
    const dove = riga && newsTargetFor(riga.dataset.k);
    if (dove) { spegni(); vedi(dove, senzaSegno(riga.dataset.k)); }
  };
}

const mappa = (testo) => `<button type="button" class="wp-pp-map" aria-label="${escapeHtml(`${nT('onMap')}: ${testo}`)}" title="${escapeHtml(nT('onMap'))}"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2.500 5 7.500 3l5 2 5-2v12l-5 2-5-2-5 2zM7.500 3v12M12.500 5v12"/></svg></button>`;

function bindSearch() {
  const input = rootEl?.querySelector('#wp-news-search-input');
  if (!input) return;
  input.addEventListener('input', () => { query = input.value; renderBody(); });
  // Esc svuota il campo senza doverlo selezionare tutto a mano.
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && input.value) {
      e.stopPropagation(); // altrimenti l'Esc chiuderebbe l'intero overlay
      input.value = ''; query = ''; renderBody();
    }
  });
}

function bindRefresh() {
  const btn = rootEl?.querySelector('#wp-news-refresh');
  if (!btn) return;
  btn.addEventListener('click', () => {
    btn.disabled = true;
    trackEvent('news-view-refresh');
    load(true).finally(() => { /* render() ricrea il bottone, niente da riabilitare */ });
  });
}

// I messaggi contengono nomi di nazioni/alleanze scelti dai giocatori:
// vanno trattati come testo, mai come markup.
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}
