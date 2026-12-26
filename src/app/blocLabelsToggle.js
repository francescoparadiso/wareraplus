/* ══════════════════════════════════════════════════════════════
   WarEra+ — Toggle nomi alleanze
   ------------------------------------------------------------------
   Componente NUOVO. Stesso meccanismo già usato dal toggle esistente
   'Show Nation Names' (#checkLabels, in diplomacy/main.js): basta
   aggiornare lo stato e forzare un repaint della mappa, che ridisegna
   le etichette leggendo state.showBlocLabels (vedi labels.js).
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { trackEvent } from '../shared/analytics.js';

const STRETCH_KEY = 'we_stretch_names';
/** «Nomi lungo i territori»: spento, tornano le etichette con la bandiera (territoryNames.js). */
function initStretchToggle() {
  try { state.stretchNames = localStorage.getItem(STRETCH_KEY) !== '0'; } catch { /* storage spento */ }
  const checkbox = document.getElementById('wp-checkStretchNames');
  if (!checkbox) return;
  checkbox.checked = state.stretchNames;
  checkbox.addEventListener('change', () => {
    state.stretchNames = checkbox.checked;
    try { localStorage.setItem(STRETCH_KEY, checkbox.checked ? '1' : '0'); } catch { /* storage spento */ }
    if (state.map) state.map.triggerRepaint();
    trackEvent('stretch-names-toggle', { on: checkbox.checked });
  });
}

export function initBlocLabelsToggle() {
  initStretchToggle();
  const checkbox = document.getElementById('wp-checkBlocLabels');
  if (!checkbox) return;
  checkbox.checked = state.showBlocLabels;
  checkbox.addEventListener('change', () => {
    state.showBlocLabels = checkbox.checked;
    if (state.map) state.map.triggerRepaint();
    trackEvent('bloc-labels-toggle', { visible: checkbox.checked });
  });
}
