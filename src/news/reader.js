/* ══════════════════════════════════════════════════════════════
   NEWS — l'articolo aperto
   ------------------------------------------------------------------
   Il testo arriva dal gioco al momento e passa da sanitize.js. La
   traduzione lavora su una COPIA del corpo: l'originale resta pronto e
   si torna indietro senza riscaricare niente.
   ══════════════════════════════════════════════════════════════ */

import { categoria, lingua, nT } from './i18n.js';
import { eSalvato, leggiArticolo, leggiUtente, rigaDaArticolo, salvaArticolo } from './api.js';
import { bandiera, copia, esc, nomeNazione, num, quando, ICO } from './util.js';
import { corpoArticolo } from './sanitize.js';
import { autoOn, daTradurre, googleUrl, traduci, traduciCorpo } from './translate.js';
import { apriNelTool, impara, indirizzo } from './entities.js';

let giro = 0;

export async function apriLettore(el, id, { onBack, onAuthor, onEdit }) {
  const mio = ++giro;
  el.innerHTML = `<div class="wp-nw-reader"><button type="button" class="wp-nw-link" data-a="back">← ${esc(nT('back'))}</button><p class="wp-nw-empty">${esc(nT('loading'))}</p></div>`;
  el.querySelector('[data-a=back]').addEventListener('click', onBack);
  let a;
  try { a = await leggiArticolo(id); } catch (err) { console.warn('[news] articolo:', err.message); }
  if (mio !== giro) return;
  if (!a) { el.querySelector('.wp-nw-empty').textContent = nT(a === null ? 'notFound' : 'loadError'); return; }

  const r = rigaDaArticolo(a);
  const originale = corpoArticolo(a.content);
  const box = el.querySelector('.wp-nw-reader');
  const estera = daTradurre(r.lang);
  box.innerHTML = `
    <nav class="wp-nw-rbar">
      <button type="button" class="wp-nw-link" data-a="back">← ${esc(nT('back'))}</button>
      <span class="wp-nw-ract">
        ${estera ? `<button type="button" class="wp-nw-btn primary" data-a="tr">${esc(nT('translate'))}</button>` : ''}
        <button type="button" class="wp-nw-btn" data-a="save"></button>
        <button type="button" class="wp-nw-btn" data-a="link">${esc(nT('copyLink'))}</button>
        <button type="button" class="wp-nw-btn" data-a="edit">${esc(nT('useInEditor'))}</button>
        <a class="wp-nw-btn" href="${indirizzo('article', id)}" target="_blank" rel="noopener">${esc(nT('openGame'))} ↗</a>
      </span>
    </nav>
    <article class="wp-nw-sheet">
      <span class="wp-nw-ckick">${esc(categoria(r.cat || 'other'))}<i>${esc(lingua(r.lang || 'en'))}</i></span>
      <h1 class="wp-nw-rtit" dir="auto">${esc(r.title)}</h1>
      <p class="wp-nw-rby"><span data-p="chi"></span><time>${esc(quando(r.pub))}</time><span>${esc(nT('minutes', { n: Math.max(1, Math.round(r.len / 1100)) }))}</span></p>
      <p class="wp-nw-trnote" data-p="tr" hidden></p>
      <div data-p="corpo"></div>
      <footer class="wp-nw-rfoot"><span>${ICO.voti} ${num(r.likes)} ${esc(nT('likes'))}</span><span>${ICO.viste} ${num(r.views)} ${esc(nT('views'))}</span><span>${ICO.commenti} ${num(r.comments)} ${esc(nT('comments'))}</span><button type="button" class="wp-nw-link" data-a="autore" hidden></button></footer>
    </article>`;
  const p = (k) => box.querySelector(`[data-p="${k}"]`); const b = (k) => box.querySelector(`[data-a="${k}"]`);
  p('corpo').dir = 'auto';
  p('corpo').append(originale);

  b('back').addEventListener('click', onBack);
  const salva = () => { b('save').textContent = nT(eSalvato(id) ? 'saved' : 'save'); b('save').classList.toggle('on', eSalvato(id)); };
  salva();
  b('save').addEventListener('click', () => { salvaArticolo(id); salva(); });
  b('link').addEventListener('click', async (e) => {
    const t = e.currentTarget;
    const ok = await copia(`${location.origin}/?section=news&tab=articles&article=${id}`);
    t.textContent = nT(ok ? 'copied' : 'copyFail'); setTimeout(() => { t.textContent = nT('copyLink'); }, 1600);
  });
  b('edit').addEventListener('click', () => onEdit({ titolo: r.title, html: a.content, lingua: r.lang, categoria: r.cat }));
  // Le entità con una pagina nel tool si aprono qui, le altre nel gioco.
  box.addEventListener('click', async (e) => {
    const x = e.target.closest('.wp-art-ent');
    if (!x || e.ctrlKey || e.metaKey || !['user', 'mu', 'country', 'battle'].includes(x.dataset.t)) return;
    e.preventDefault();
    if (!await apriNelTool(x.dataset.t, x.dataset.i)) window.open(x.href, '_blank', 'noopener');
  });

  leggiUtente(r.author).then((u) => {
    if (!u || mio !== giro) return;
    impara('user', r.author, u.username, u.avatarUrl);
    p('chi').innerHTML = `${u.avatarUrl ? `<img class="wp-nw-ava" src="${esc(u.avatarUrl)}" alt="" onerror="this.remove()">` : ''}<bdi>${esc(u.username)}</bdi>${u.country ? ` ${bandiera(u.country)} ${esc(nomeNazione(u.country))}` : ''}`;
    b('autore').hidden = false; b('autore').textContent = nT('byAuthor', { a: u.username });
    b('autore').addEventListener('click', () => onAuthor(r.author, u.username));
  });

  if (!estera) return;
  let tradotto = null; let mostra = false; let lavora = false;
  const nota = p('tr'); const tit = box.querySelector('.wp-nw-rtit');
  const posa = () => {
    p('corpo').replaceChildren(mostra ? tradotto.corpo : originale);
    tit.textContent = mostra ? tradotto.titolo : r.title;
    b('tr').textContent = nT(mostra ? 'original' : 'translate');
    nota.hidden = !mostra;
    if (mostra) nota.innerHTML = `${esc(nT(tradotto.motore === 'browser' ? 'byBrowser' : 'byMyMemory'))}${tradotto.parziale ? ` · ${esc(nT('trPartial'))} ${google()}` : ''}`;
  };
  const google = () => `<a href="${esc(googleUrl(`${r.title}\n\n${originale.innerText || originale.textContent}`, r.lang))}" target="_blank" rel="noopener">${esc(nT('trGoogle'))} ↗</a>`;
  const traduciTutto = async () => {
    if (lavora) return;
    if (tradotto) { mostra = !mostra; posa(); return; }
    lavora = true; b('tr').disabled = true; nota.hidden = false;
    const avanza = (che, x) => { nota.textContent = nT(che === 'scarica' ? 'downloading' : 'translating', { n: Math.round((x || 0) * 100) }); };
    avanza('traduci', 0);
    const fermo = () => mio !== giro;
    let titolo = r.title; let motore = null;
    try { const t = await traduci(r.title, r.lang, { avanza }); titolo = t.testo; motore = t.motore; } catch { /* si prova comunque il testo */ }
    const corpo = originale.cloneNode(true);
    corpo.addEventListener('click', (e) => e.target.closest('.wp-art-spoiler')?.classList.toggle('on'));
    const e = await traduciCorpo(corpo, r.lang, { avanza, fermo });
    if (fermo()) return;
    lavora = false; b('tr').disabled = false;
    if (!motore && !e.motore) { nota.innerHTML = `${esc(nT('trFail'))} ${google()}`; return; }
    tradotto = { corpo, titolo, motore: motore || e.motore, parziale: e.parziale };
    mostra = true; posa();
  };
  b('tr').addEventListener('click', traduciTutto);
  if (autoOn()) traduciTutto();
}

export const chiudiLettore = () => { giro++; };
