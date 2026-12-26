/* NEWS — un filtro a scelta multipla: bottone, ricerca, caselle coi conteggi. */

import { esc } from './util.js';
import { nT } from './i18n.js';

let aperto = null;
document.addEventListener('pointerdown', (e) => { if (aperto && !aperto.box.contains(e.target)) aperto.chiudi(); });

/**
 * @param {{ nome: string, voci: { v: string, l: string, n?: number, icona?: string }[], scelte: string[], cerca?: boolean, onChange: (s: string[]) => void }} o
 */
export function menuFiltro({ nome, voci, scelte, cerca = voci.length > 12, onChange }) {
  const box = document.createElement('div');
  box.className = 'wp-nw-fm';
  const sel = new Set(scelte);
  const titolo = () => {
    const l = voci.filter((x) => sel.has(x.v)).map((x) => x.l);
    return l.length ? `${esc(l[0])}${l.length > 1 ? ` +${l.length - 1}` : ''}` : esc(nT('all'));
  };
  box.innerHTML = `<button type="button" class="wp-nw-fbtn" aria-haspopup="true" aria-expanded="false"><span>${esc(nome)}</span><b></b></button>`;
  const btn = box.firstElementChild;
  const aggiorna = () => { btn.querySelector('b').innerHTML = titolo(); btn.classList.toggle('on', sel.size > 0); };
  aggiorna();

  const righe = (q) => {
    const t = q.trim().toLocaleLowerCase();
    // Le scelte già fatte restano in cima: chi riapre il filtro le toglie senza cercarle.
    return [...voci].filter((x) => !t || x.l.toLocaleLowerCase().includes(t)).sort((x, y) => sel.has(y.v) - sel.has(x.v))
      .map((x) => `<label class="wp-nw-fopt"><input type="checkbox" value="${esc(x.v)}"${sel.has(x.v) ? ' checked' : ''}><span>${x.icona || ''}${esc(x.l)}</span>${x.n != null ? `<i>${x.n}</i>` : ''}</label>`).join('')
      || `<p class="wp-nw-dim">—</p>`;
  };
  const api = {
    box,
    chiudi() { box.querySelector('.wp-nw-fpop')?.remove(); btn.setAttribute('aria-expanded', 'false'); if (aperto === api) aperto = null; },
  };
  btn.addEventListener('click', () => {
    if (box.querySelector('.wp-nw-fpop')) { api.chiudi(); return; }
    aperto?.chiudi();
    aperto = api;
    const pop = document.createElement('div');
    pop.className = 'wp-nw-fpop';
    pop.innerHTML = `${cerca ? `<input type="search" class="wp-nw-in" placeholder="${esc(nT('filterFind'))}" aria-label="${esc(nT('filterFind'))}">` : ''}<div class="wp-nw-flist">${righe('')}</div>`;
    box.append(pop);
    btn.setAttribute('aria-expanded', 'true');
    // Vicino al bordo la tendina si apre verso l'interno.
    const r = pop.getBoundingClientRect();
    if (r.right > document.documentElement.clientWidth - 8) pop.classList.add('dx');
    const lista = pop.querySelector('.wp-nw-flist');
    pop.querySelector('input[type=search]')?.addEventListener('input', (e) => { lista.innerHTML = righe(e.target.value); });
    if (matchMedia('(hover: hover)').matches) pop.querySelector('input')?.focus();
    lista.addEventListener('change', (e) => {
      if (e.target.checked) sel.add(e.target.value); else sel.delete(e.target.value);
      aggiorna(); onChange([...sel]);
    });
  });
  box.addEventListener('keydown', (e) => { if (e.key === 'Escape' && box.querySelector('.wp-nw-fpop')) { e.stopPropagation(); api.chiudi(); btn.focus(); } });
  return box;
}
