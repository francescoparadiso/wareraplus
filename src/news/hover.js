/* NEWS — al passaggio su un nome: la sua scheda (la stessa della mappa) e tutti gli
   altri punti della pagina in cui compare. Col dito no: lì il tocco apre la pagina. */

import { state } from '../diplomacy/state.js';
import { hide as chiudiScheda, showTipFor } from '../diplomacy/nationTooltip.js';

let _attesa = 0; let _su = null; let _dove = null;

export function spegni() {
  clearTimeout(_attesa);
  if (!_su) return;
  _su = null; chiudiScheda();
  for (const x of _dove?.querySelectorAll('.wp-pp-ent.on') || []) x.classList.remove('on');
}

export function anteprime(pp) {
  spegni();
  if (pp.dataset.hover) return;
  pp.dataset.hover = '1';
  const accendi = (el) => {
    if (el === _su) return;
    spegni();
    if (!el) return;
    _su = el; _dove = pp;
    const { t, i } = el.dataset;
    for (const x of pp.querySelectorAll(`.wp-pp-ent[data-i="${CSS.escape(i)}"]`)) x.classList.add('on');
    _attesa = setTimeout(() => {
      if (!el.isConnected || el !== _su) return;
      if (t === 'country') showTipFor(el, { country: i });
      if (t === 'region') showTipFor(el, { country: state.regionData?.[i]?.country, region: i });
      if (t === 'alliance') showTipFor(el, { alliance: i });
    }, 160);
  };
  pp.addEventListener('pointerover', (e) => { if (e.pointerType === 'mouse') accendi(e.target.closest('.wp-pp-ent')); });
  pp.addEventListener('pointerleave', spegni);
  pp.addEventListener('focusin', (e) => { if (e.target.matches('.wp-pp-ent:focus-visible')) accendi(e.target); });
  pp.addEventListener('focusout', spegni);
  const scorre = pp.closest('#wp-news-root');
  if (scorre && !scorre.dataset.hover) { scorre.dataset.hover = '1'; scorre.addEventListener('scroll', spegni, { passive: true }); }
}
