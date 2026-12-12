/* ══════════════════════════════════════════════════════════════
   WarEra+ — Modalità sfondo (Wallpaper Engine): il solo flag
   ------------------------------------------------------------------
   Lo sfondo di Wallpaper Engine (cartella wallpaper/ in radice) è un
   involucro che porta QUESTO sito nella propria pagina con `?wallpaper=1`. Il
   flag sta in un file a parte, minuscolo, perché lo leggono moduli che
   non devono tirarsi dietro tutto src/app/wallpaperMode.js: main.js
   (contatori e analytics), analytics.js, il pannello nazione.

   Deciso una volta al caricamento, come IS_LIVE: lo sfondo non diventa
   una pagina normale a metà sessione, e una pagina normale non diventa
   uno sfondo.
   ══════════════════════════════════════════════════════════════ */

/* ⚠️ Dal 2026-12-11 (aggiornamento di Wallpaper Engine) il suo browser BLOCCA
   ogni navigazione da una pagina locale verso un sito esterno — anche
   example.com: `location.replace` e `Page.navigate` finiscono in
   net::ERR_ABORTED e lo sfondo restava su "Loading…". L'involucro
   (wallpaper/index.html) allora scarica l'HTML del sito e lo SCRIVE nella
   propria pagina (document.write). In quella pagina però `location` è
   `file://…` e senza query, e replaceState non può cambiarla su un
   file://: l'involucro passa quindi query, frammento e indirizzo del sito
   in tre variabili globali. Sul sito normale non esistono e vale `location`. */
export const PAGE_SEARCH = window.__WP_SEARCH__ ?? window.location.search;
export const PAGE_HASH = window.__WP_HASH__ ?? window.location.hash;
/** True quando la pagina è l'involucro locale con il sito scritto dentro. */
export const IS_EMBEDDED = typeof window.__WP_SEARCH__ === 'string';
/** L'indirizzo del sito: quello vero anche quando `location` è un file://. */
export const SITE_ORIGIN = window.__WP_SITE__ || window.location.origin;

export const IS_WALLPAPER = (() => {
  try { return new URLSearchParams(PAGE_SEARCH).get('wallpaper') === '1'; }
  catch { return false; }
})();
