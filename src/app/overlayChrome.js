/* ══════════════════════════════════════════════════════════════
   WarEra+ — Chrome condiviso degli overlay di "Approfondimenti"
   ------------------------------------------------------------------
   Eco, Unità Militari, News e Statistiche alleanze hanno la stessa
   apertura/chiusura: sfondo
   a particelle nella tinta della sezione (src/shared/particlesBackground.js,
   lo stesso motore dello sfondo storico di Political) e pausa del lavoro
   di sfondo della mappa, che resta montata sotto l'overlay (mapIdle.js).
   Prima ognuno dei tre lo faceva a modo suo (cioè: non lo faceva), da
   cui la disomogeneità grafica che questo file elimina.

   Political NON passa da qui: ha il proprio canvas dentro il template
   della vista (#bgCanvas) ed è già agganciato a
   pausePoliticalRendering/resumePoliticalRendering — vedi
   politicalOverlay.js.

   Le tinte sono le stesse dichiarate come --wp-ov-accent in shell.css:
   se ne cambi una, cambiala in tutti e due i posti.
   ══════════════════════════════════════════════════════════════ */

import { startParticles } from '../shared/particlesBackground.js';
import { pauseMapBackgroundWork, resumeMapBackgroundWork } from './mapIdle.js';

/* Due tinte per sezione, non una: ogni nodo pesca la propria posizione
   sulla rampa fra le due (vedi particlesBackground.js), così il campo
   sfuma invece di essere monocromo. La PRIMA tinta è quella dichiarata
   come --wp-ov-accent in shell.css e usata dal chrome (filo della
   topbar, pallino del titolo, hover): se ne cambi una, cambiala in tutti
   e due i posti. La seconda vive solo qui. */
export const OVERLAY_TINTS = {
  // verde → verde acqua
  eco:      { rgbDark: '63,185,80',   rgbDark2: '57,208,216',
              rgbLight: '26,127,55',  rgbLight2: '17,138,144' },
  // rosso → arancio
  mu:       { rgbDark: '229,72,77',   rgbDark2: '240,136,62',
              rgbLight: '176,32,38',  rgbLight2: '181,96,25' },
  // blu → ciano
  news:     { rgbDark: '88,166,255',  rgbDark2: '57,208,216',
              rgbLight: '26,96,182',  rgbLight2: '17,138,144' },
  // viola → rosa
  alliance: { rgbDark: '163,113,247', rgbDark2: '247,120,186',
              rgbLight: '110,66,193', rgbLight2: '183,52,124' },
  // ambra → oro pallido (Guida: tinta propria, distinta dall'oro di Political)
  guide:    { rgbDark: '210,153,34',  rgbDark2: '240,136,62',
              rgbLight: '154,103,0',  rgbLight2: '181,96,25' },
  // acciaio → indaco (Area riservata: volutamente fredda e diversa da
  // tutte le altre — non è una sezione di dati e non deve sembrarlo)
  private:  { rgbDark: '125,148,173', rgbDark2: '129,140,248',
              rgbLight: '71,94,122',  rgbLight2: '79,70,229' },
  // oro → verde (Economia: prezzi e produzione)
  market:   { rgbDark: '227,179,65',  rgbDark2: '63,185,80',
              rgbLight: '138,100,16', rgbLight2: '26,127,55' },
  // ciano → verde acqua
  nations:  { rgbDark: '57,208,216',  rgbDark2: '63,185,80',
              rgbLight: '17,138,144', rgbLight2: '26,127,55' },
  // arancio bruciato → rosso (Battaglie: guerra e denaro, tinta sua —
  // vicina ma distinta dal rosso pieno delle Unità Militari)
  battles:  { rgbDark: '219,109,40',  rgbDark2: '229,72,77',
              rgbLight: '154,72,17',  rgbLight2: '176,32,38' },
  // rosa → viola (Giocatori: le persone, tinta che nessun'altra sezione usa)
  players:  { rgbDark: '236,72,153',  rgbDark2: '168,85,247',
              rgbLight: '190,24,93',  rgbLight2: '126,34,206' },
  // ciano NAP → acciaio (Accordi: la stessa tinta dei NAP sulla mappa,
  // perché è quello che la sezione ci mette)
  accordi:  { rgbDark: '0,212,255',   rgbDark2: '125,148,173',
              rgbLight: '0,119,163',  rgbLight2: '71,94,122' },
  // lime → oro (Tornei: la gara, tinta che nessun'altra sezione usa)
  tournament: { rgbDark: '163,230,53', rgbDark2: '250,204,21',
              rgbLight: '77,124,15',  rgbLight2: '161,98,7' },
  // menta → azzurro cielo (Altri strumenti: porta fuori dall'app, tinta
  // che nessun'altra sezione usa)
  tools:    { rgbDark: '52,211,153',  rgbDark2: '56,189,248',
              rgbLight: '4,120,87',   rgbLight2: '3,105,161' },
};

const _stoppers = new WeakMap();

/**
 * Da chiamare quando l'overlay diventa visibile (dopo aver aggiunto la
 * classe .open: il canvas si misura sul proprio box, che a overlay
 * nascosto sarebbe 0x0).
 * @param {HTMLElement} overlayEl
 * @param {keyof typeof OVERLAY_TINTS} tint
 */
export function enterOverlay(overlayEl, tint) {
  if (!overlayEl || _stoppers.has(overlayEl)) return;   // già aperto
  const canvas = overlayEl.querySelector('.wp-overlay-bg');
  const stop = canvas ? startParticles(canvas, OVERLAY_TINTS[tint] || {}) : () => {};
  _stoppers.set(overlayEl, stop);
  pauseMapBackgroundWork();
}

/** Simmetrica: ferma il loop delle particelle e fa ripartire la mappa. */
export function leaveOverlay(overlayEl) {
  if (!overlayEl) return;
  const stop = _stoppers.get(overlayEl);
  if (!stop) return;   // non era aperto: niente da fermare
  stop();
  _stoppers.delete(overlayEl);
  // Il canvas resterebbe grande come lo schermo anche a sezione chiusa,
  // uno per ogni sezione aperta nella sessione: si restituisce la memoria.
  // Dopo la dissolvenza, e solo se nel frattempo non è stata riaperta
  // (startParticles rimisura il canvas da sé).
  setTimeout(() => {
    const canvas = overlayEl.querySelector('.wp-overlay-bg');
    if (canvas && !_stoppers.has(overlayEl)) canvas.width = canvas.height = 1;
  }, 600);
  resumeMapBackgroundWork();
}
