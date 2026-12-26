/* ══════════════════════════════════════════════════════════════
   WarEra+ — Overlay News
   ------------------------------------------------------------------
   Stessa meccanica degli overlay Political ed Eco (politicalOverlay.js /
   economyOverlay.js): full-screen sopra la mappa, aperto da
   "Approfondimenti → News". La vista vera (src/news/main.js) si carica
   via import() dinamico alla PRIMA apertura, così non pesa sul boot.
   Riaperture successive riusano il DOM già montato dentro #wp-news-root,
   ma ricaricano i contenuti (initNewsView è idempotente e ridisegna).
   ══════════════════════════════════════════════════════════════ */

import { trackEvent } from '../shared/analytics.js';
import { loadModule } from '../shared/lazyModule.js';
import { withModuleLoading } from '../shared/loadingScreen.js';
import { enterOverlay, leaveOverlay } from './overlayChrome.js';
import { pushBack, dropBack } from './backNav.js';

let overlayEl, backBtn, rootEl, sezione;

export function initNewsOverlay() {
  overlayEl = document.getElementById('wp-news-overlay');
  backBtn = document.getElementById('wp-news-back');
  rootEl = document.getElementById('wp-news-root');
  if (!overlayEl) return;

  backBtn.addEventListener('click', closeNewsView);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && overlayEl.classList.contains('open')) closeNewsView();
  });
}

/** `link`: scheda, articolo, giorno o bozza da un indirizzo condiviso. */
export async function openNewsView(link = {}) {
  if (!overlayEl) return;
  overlayEl.classList.add('open');
  overlayEl.setAttribute('aria-hidden', 'false');
  rootEl.style.display = 'block';

  // Sfondo a particelle nella tinta della sezione + pausa del lavoro
  // di sfondo della mappa, che resta montata sotto l'overlay.
  // Dopo .open: a overlay nascosto il canvas misurerebbe 0x0.
  enterOverlay(overlayEl, 'news');
  // Indietro del browser/telefono = closeNewsView (vedi backNav.js).
  pushBack('news', closeNewsView, isNewsViewOpen, { section: 'news' });

  await withModuleLoading('news', async () => {
    // WarEra+ 2026-12-26: la sezione ha cinque schede (src/news/main.js); la vista
    // di prima, newsView.js, è quella «In diretta».
    sezione = await loadModule(() => import('../news/main.js'), 'news');
    await sezione.initNewsSection(rootEl, link);
  });

  trackEvent('news-open');
}

export function closeNewsView() {
  if (!overlayEl) return;
  sezione?.fermaNews();
  overlayEl.classList.remove('open');
  overlayEl.setAttribute('aria-hidden', 'true');
  leaveOverlay(overlayEl);
  dropBack('news');
}

export function isNewsViewOpen() {
  return overlayEl?.classList.contains('open') ?? false;
}
