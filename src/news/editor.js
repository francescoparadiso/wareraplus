/* ══════════════════════════════════════════════════════════════
   NEWS — l'editor: barra, finestrelle, citazioni con @
   ------------------------------------------------------------------
   Le estensioni (e il formato del gioco) stanno in editorExt.js; qui c'è
   solo come si preme. La barra è un elenco di dati: aggiungere un comando
   è una riga.
   ══════════════════════════════════════════════════════════════ */

import { Editor } from '@tiptap/core';
import { attrEntita, chiaveTrova, daVideo, estensioni, trovaTutti } from './editorExt.js';
import { cercaEntita, daUrl, etichetta } from './entities.js';
import { EVIDENZE, httpsUrl } from './sanitize.js';
import { wT } from './i18nWrite.js';
import { dopo, esc, ricorda, ricordato } from './util.js';

const FONT = ['Georgia', 'Times New Roman', 'Arial', 'Verdana', 'Ubuntu Sans', 'Saira', 'Michroma', 'Texturina', 'MedievalSharp', 'Skranji', 'Black Ops One', 'Bungee', 'Silkscreen', 'Lacquer', 'Creepster', 'Amiri', 'monospace'];
const MISURE = ['0.75em', '0.85em', null, '1.2em', '1.4em', '1.875em'];
const TINTE = ['#e03131', '#f08c00', '#ffd43b', '#2f9e44', '#12b886', '#1c7ed6', '#4c6ef5', '#7950f2', '#c2255c', '#8d6748', '#868e96', '#ffffff'];
const FACCE = '😀 😂 😅 😉 😍 😎 🤔 😐 😢 😡 🥶 🤡 💀 👻 👍 👎 👏 🙏 💪 🤝 ✌️ 👀 ❤️ 💔 🔥 ⭐ ✨ 🎉 🏆 🥇 🥈 🥉 ⚔️ 🛡️ 🏹 💣 💥 🚀 ✈️ 🚢 🪖 🎖️ 🏴 🏳️ 🚩 🗺️ 📍 🏰 🏭 ⚙️ 🔧 ⛏️ 🪵 🌾 🍞 🐟 💊 💰 💵 📈 📉 📊 📰 📢 📣 🗳️ 📜 ✍️ 📌 🔗 ⏰ 📅 ✅ ❌ ⚠️ ❓ ❗ 💡 🔴 🟠 🟡 🟢 🔵 🟣'.split(' ');

const svg = (d) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const p = (d) => svg(`<path d="${d}"/>`);
const I = {
  undo: p('M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-4'), redo: p('m15 14 5-5-5-5M20 9H9a5 5 0 0 0 0 10h4'),
  bold: '<b>B</b>', italic: '<i>I</i>', under: '<u>U</u>', strike: '<s>S</s>', code: p('m8 7-5 5 5 5M16 7l5 5-5 5'),
  spoiler: p('M3 3l18 18M10 5.2A9 9 0 0 1 21 12a13 13 0 0 1-2 2.8M6.500 6.500A13 13 0 0 0 3 12a9.500 9.500 0 0 0 13 5'),
  color: '<span class="wp-ed-a">A</span>', highlight: p('m9 15 8-10 4 3-8 10zM9 15l-3 5h6l1-2M3 21h6'),
  alignL: p('M4 6h16M4 10h10M4 14h16M4 18h10'), alignC: p('M4 6h16M7 10h10M4 14h16M7 18h10'), alignR: p('M4 6h16M10 10h10M4 14h16M10 18h10'), alignJ: p('M4 6h16M4 10h16M4 14h16M4 18h16'),
  ul: p('M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01'), ol: p('M10 6h10M10 12h10M10 18h10M4 4.500h1V9M4 14.500c2-1.500 2 .500 0 3h2'),
  quote: p('M5 6h5v6c0 3-2 5-4 6M14 6h5v6c0 3-2 5-4 6'), codeBlock: p('M4 4h16v16H4zM10 9l-3 3 3 3M14 9l3 3-3 3'), hr: p('M3 12h18'),
  link: p('M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1'), image: p('M4 5h16v14H4zM4 16l5-5 4 4 2-2 5 5M15 9h.01'),
  video: p('M3 6h18v12H3zM10 9.500v5l4.500-2.500z'), callout: p('M12 8v5M12 16h.01M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18'), collapsible: p('M4 5h16M4 5v14h16V5M8 11l4 3 4-3'),
  table: p('M4 5h16v14H4zM4 10h16M4 15h16M10 5v14M15 5v14'), entity: '<b>@</b>', emoji: p('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8.500 14a4 4 0 0 0 7 0M9 9.500h.01M15 9.500h.01'), clear: p('M5 5h13M11 5 8 19M14 14l6 6M20 14l-6 6'),
};

let pop = null;
function chiudiPop() { pop?.el.remove(); pop?.btn?.setAttribute('aria-expanded', 'false'); pop = null; }
document.addEventListener('pointerdown', (e) => { if (pop && !pop.el.contains(e.target) && !pop.btn?.contains(e.target)) chiudiPop(); });

/** Una finestrella sotto un bottone. `monta(el)` la riempie; Esc e un clic fuori la chiudono. */
export function finestrella(btn, monta, cls = '') {
  if (pop?.btn === btn) { chiudiPop(); return; }
  chiudiPop();
  const el = document.createElement('div');
  el.className = `wp-ed-pop ${cls}`;
  btn.closest('.wp-nw').append(el);
  pop = { el, btn };
  btn.setAttribute('aria-expanded', 'true');
  monta(el);
  const casa = btn.closest('.wp-nw').getBoundingClientRect(); const r = btn.getBoundingClientRect(); const w = el.offsetWidth;
  el.style.left = `${Math.max(8, Math.min(r.left - casa.left, casa.width - w - 8))}px`;
  // Un bottone in fondo allo schermo apre verso l'alto.
  const su = r.bottom + el.offsetHeight + 12 > innerHeight && r.top - el.offsetHeight > 50;
  el.style.top = `${su ? r.top - casa.top - el.offsetHeight - 6 : r.bottom - casa.top + 6}px`;
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); chiudiPop(); btn.focus(); } });
  if (matchMedia('(hover: hover)').matches) el.querySelector('input:not([type=color]), textarea, button')?.focus();
}
export { chiudiPop };

/** Una casella con conferma. `prova(v)` ritorna false se il valore non va. */
export function chiedi(btn, { testo, ph, valore = '', azione = wT('insert'), extra = '', prova }) {
  finestrella(btn, (el) => {
    el.innerHTML = `<form class="wp-ed-ask">${testo ? `<p>${esc(testo)}</p>` : ''}<input class="wp-nw-in" type="text" placeholder="${esc(ph)}" aria-label="${esc(ph)}" value="${esc(valore)}"><div><button class="wp-nw-btn primary">${esc(azione)}</button>${extra}</div><output class="wp-nw-dim" role="alert"></output></form>`;
    el.firstChild.addEventListener('submit', async (e) => {
      e.preventDefault();
      const esito = await prova(el.querySelector('input').value.trim());
      if (esito === false) el.querySelector('output').textContent = wT('badUrl');
      else if (typeof esito === 'string') el.querySelector('output').textContent = esito;
      else chiudiPop();
    });
  });
}

/** Conferma prima di qualcosa che non si recupera. */
export function chiediSi(btn, testo, azione, fai) {
  finestrella(btn, (el) => {
    el.innerHTML = `<div class="wp-ed-ask"><p>${esc(testo)}</p><div><button type="button" class="wp-nw-btn danger" data-a="si">${esc(azione)}</button><button type="button" class="wp-nw-btn" data-a="no">${esc(wT('cancel'))}</button></div></div>`;
    el.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) { chiudiPop(); if (a === 'si') fai(); } });
    setTimeout(() => el.querySelector('[data-a=no]')?.focus());
  });
}

function tavolozza(btn, { nomi, scegli, togli, chiave }) {
  finestrella(btn, (el) => {
    const recenti = chiave ? ricordato(chiave, []).filter((c) => /^#[0-9a-f]{6}$/i.test(c)) : [];
    const g = (l) => `<div class="wp-ed-sw">${l.map((c) => (nomi ? `<button type="button" data-c="${c}" data-v="${c}" aria-label="${c}" title="${c}"></button>` : `<button type="button" data-v="${c}" style="background:${c}" aria-label="${c}" title="${c}"></button>`)).join('')}</div>`;
    el.innerHTML = `<div class="${nomi ? 'wp-art' : ''} wp-ed-tav">${g(nomi || TINTE)}</div>${recenti.length ? `<p>${esc(wT('recent'))}</p>${g(recenti)}` : ''}
      ${nomi ? '' : '<form class="wp-ed-hex"><input type="color" value="#1c7ed6" aria-label="#"><input class="wp-nw-in" maxlength="7" placeholder="#1c7ed6" aria-label="#hex"><button class="wp-nw-btn">OK</button></form>'}
      <button type="button" class="wp-nw-link" data-a="no">${esc(wT('noColor'))}</button>`;
    const usa = (c) => { if (chiave) ricorda(chiave, [c, ...recenti.filter((x) => x !== c)].slice(0, 8)); scegli(c); chiudiPop(); };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-v]'); if (b) usa(b.dataset.v); if (e.target.closest('[data-a=no]')) { togli(); chiudiPop(); } });
    const f = el.querySelector('form');
    if (!f) return;
    const [ruota, hex] = f.querySelectorAll('input');
    ruota.addEventListener('input', () => { hex.value = ruota.value; });
    f.addEventListener('submit', (e) => { e.preventDefault(); const v = `#${hex.value.replace('#', '')}`; if (/^#[0-9a-f]{6}$/i.test(v)) usa(v); else hex.focus(); });
  });
}

/** Ricerca di un'entità con elenco. Usata dal bottone @ e dall'invito nelle redazioni. */
function cercaIn(el, { onScelta }) {
  el.innerHTML = `<input class="wp-nw-in" type="search" placeholder="${esc(wT('entityPh'))}" aria-label="${esc(wT('entityPh'))}"><div class="wp-ed-res" role="listbox"></div>`;
  const inp = el.querySelector('input'); const res = el.querySelector('.wp-ed-res'); let n = 0;
  const vai = dopo(async () => {
    const io = ++n; const q = inp.value.trim();
    if (!q) { res.innerHTML = ''; return; }
    const l = await cercaEntita(q).catch(() => []);
    if (io === n) res.innerHTML = l.length ? l.map(voceEnt).join('') : `<p class="wp-nw-dim">${esc(wT('nothing'))}</p>`;
  }, 250);
  inp.addEventListener('input', vai);
  inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); res.querySelector('button')?.click(); } if (e.key === 'ArrowDown') { e.preventDefault(); res.querySelector('button')?.focus(); } });
  res.addEventListener('keydown', (e) => { const b = document.activeElement; if (e.key === 'ArrowDown') { e.preventDefault(); b.nextElementSibling?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (b.previousElementSibling || inp).focus(); } });
  res.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) onScelta(b.dataset.t, b.dataset.i); });
}
const voceEnt = (x) => `<button type="button" role="option" data-t="${x.tipo}" data-i="${x.id}">${etichetta(x.tipo, x.id)}</button>`;

/** Link a pagine del gioco scritti per esteso: diventano citazioni. Ritorna quanti ce ne sono. */
export function convertiLink(ed, { solo = false } = {}) {
  const l = [];
  ed.state.doc.descendants((n, pos) => {
    if (n.type.name === 'codeBlock') return false;
    if (!n.isText || n.marks.some((x) => x.type.name === 'code')) return true;
    for (const m of n.text.matchAll(/https?:\/\/app\.warera\.io\/[a-z]+\/[0-9a-f]{24}(?![\w/?#])/gi)) {
      const e = daUrl(m[0]);
      if (e) l.push({ from: pos + m.index, to: pos + m.index + m[0].length, e });
    }
    return true;
  });
  if (!solo && l.length) {
    const tr = ed.state.tr;
    for (const x of l.reverse()) tr.replaceWith(x.from, x.to, ed.schema.nodes.contentLink.create(attrEntita(x.e.tipo, x.e.id)));
    ed.view.dispatch(tr);
  }
  return l.length;
}

export function creaEditor({ host, html = '', modificabile = true, onChange, comandi = null }) {
  host.innerHTML = '<div class="wp-ed-bar" role="toolbar"></div><div class="wp-ed-tbar" role="toolbar" hidden></div><form class="wp-ed-find" hidden></form><div class="wp-ed-doc" data-nosort data-nosections></div>';
  // data-nosort e data-nosections: viewTools scriverebbe dentro il testo di chi sta scrivendo.
  const [barra, tbar, trova, doc] = host.children;
  let muto = false;
  const ed = new Editor({
    element: doc, extensions: estensioni(), content: html, editable: modificabile, enableInputRules: true,
    editorProps: {
      attributes: { class: 'wp-art wp-ed-art', role: 'textbox', 'aria-multiline': 'true', spellcheck: 'true' },
      handlePaste(view, ev) {
        const t = ev.clipboardData?.getData('text/plain')?.trim() || '';
        // Un articolo copiato come sorgente (Copy HTML di altri strumenti): si legge come testo formattato.
        if (/^<(p|h[1-4]|div|ul|ol|blockquote|img|table|details)\b[^>]*>[\s\S]*>$/.test(t) && !ev.clipboardData.getData('text/html')) { ed.chain().focus().insertContent(t).run(); return true; }
        if (/\s/.test(t)) return false;
        const e = daUrl(t);
        if (e && ed.state.selection.empty) { ed.chain().focus().insertContent([{ type: 'contentLink', attrs: attrEntita(e.tipo, e.id) }, { type: 'text', text: ' ' }]).run(); return true; }
        const v = daVideo(t);
        if (v && !ed.state.selection.$from.parent.textContent) { ed.chain().focus().insertContent({ type: 'video', attrs: v }).run(); return true; }
        return false;
      },
      handleKeyDown: (_v, e) => citazione.tasto(e),
    },
    onUpdate: () => { if (!muto) onChange?.(); },
    onTransaction: () => stato(),
    onSelectionUpdate: () => citazione.guarda(),
    onBlur: () => setTimeout(() => citazione.via(), 150),
  });
  const c = () => ed.chain().focus();

  // ── @ e / mentre si scrive ───────────────────────────────────────────
  // «@» cita un'entità; «/» a inizio parola cerca fra i dati di gioco (dataPanel.js: comandi).
  const citazione = {
    el: null, giro: 0, da: 0, voci: null,
    via() { this.giro++; this.el?.remove(); this.el = null; },
    guarda: dopo(() => citazione.cerca(), 220),
    async cerca() {
      const { $from, empty } = ed.state.selection;
      const testo = empty && ed.isEditable && ed.isFocused && !ed.isActive('code') && !ed.isActive('codeBlock') ? $from.parent.textBetween(0, $from.parentOffset, '\n', '\ufffc') : '';
      const m = /(?:^|[\s(])@([\p{L}\p{N}_.-]{2,30})$/u.exec(testo); const c2 = !m && comandi && /(?:^|\s)\/([\p{L}\p{M}\p{N}]*(?: [\p{L}\p{M}\p{N}]+){0,2})$/u.exec(testo);
      if (!m && !c2) { this.via(); return; }
      const io = ++this.giro; this.da = $from.pos - (m || c2)[1].length - 1;
      this.voci = c2 ? comandi(c2[1]) : null;
      const l = this.voci || await cercaEntita(m[1]).catch(() => []);
      if (io !== this.giro) return;
      this.el?.remove(); this.el = null;
      if (!l.length) return;
      this.el = document.createElement('div'); this.el.className = `wp-ed-pop wp-ed-res${this.voci ? ' wp-ed-cmd' : ''}`;
      this.el.innerHTML = this.voci ? l.map((x, i) => `<button type="button" role="option" data-i="${i}">${x.html}</button>`).join('') : l.slice(0, 8).map(voceEnt).join('');
      this.el.firstElementChild.classList.add('on');
      const casa = host.closest('.wp-nw'); casa.append(this.el);
      const a = ed.view.coordsAtPos(this.da); const r = casa.getBoundingClientRect();
      this.el.style.left = `${Math.max(8, Math.min(a.left - r.left, r.width - this.el.offsetWidth - 8))}px`; this.el.style.top = `${a.bottom + this.el.offsetHeight + 8 > innerHeight && a.top - this.el.offsetHeight > 60 ? a.top - r.top - this.el.offsetHeight - 4 : a.bottom - r.top + 4}px`;
      this.el.addEventListener('pointerdown', (e) => { e.preventDefault(); const b = e.target.closest('[data-i]'); if (b) this.scegli(b); });
    },
    scegli(b) {
      if (this.voci) {
        const x = this.voci[b.dataset.i]; const da = this.da;
        this.via(); ed.chain().focus().deleteRange({ from: da, to: ed.state.selection.from }).run(); x.fai();
        return;
      }
      const a = attrEntita(b.dataset.t, b.dataset.i); const da = this.da;
      this.via();
      ed.chain().focus().insertContentAt({ from: da, to: ed.state.selection.from }, [{ type: 'contentLink', attrs: a }, { type: 'text', text: ' ' }]).run();
    },
    tasto(e) {
      if (!this.el) return false;
      const on = this.el.querySelector('.on');
      if (e.key === 'Escape') { e.stopPropagation(); this.via(); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') { this.scegli(on); return true; }
      const n = e.key === 'ArrowDown' ? on.nextElementSibling : e.key === 'ArrowUp' ? on.previousElementSibling : null;
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false;
      if (n) { on.classList.remove('on'); n.classList.add('on'); n.scrollIntoView({ block: 'nearest' }); }
      return true;
    },
  };

  // ── La barra ─────────────────────────────────────────────────────────
  const inserisciEnt = (t, i) => { c().insertContent([{ type: 'contentLink', attrs: attrEntita(t, i) }, { type: 'text', text: ' ' }]).run(); chiudiPop(); };
  const AZIONI = {
    undo: [() => c().undo().run(), null, () => ed.can().undo()], redo: [() => c().redo().run(), null, () => ed.can().redo()],
    bold: [() => c().toggleBold().run(), 'bold'], italic: [() => c().toggleItalic().run(), 'italic'], under: [() => c().toggleUnderline().run(), 'underline'], strike: [() => c().toggleStrike().run(), 'strike'],
    code: [() => c().toggleCode().run(), 'code'], spoiler: [() => c().toggleSpoiler().run(), 'spoiler'],
    color: [(b) => tavolozza(b, { chiave: 'we_news_colors', scegli: (x) => c().setColor(x).run(), togli: () => c().unsetColor().run() })],
    highlight: [(b) => tavolozza(b, { nomi: EVIDENZE, scegli: (x) => c().setHighlight({ color: x }).run(), togli: () => c().unsetHighlight().run() }), 'highlight'],
    ...Object.fromEntries([['alignL', 'left'], ['alignC', 'center'], ['alignR', 'right'], ['alignJ', 'justify']].map(([k, a]) => [k, [() => (ed.isActive({ textAlign: a }) ? c().unsetTextAlign() : c().setTextAlign(a)).run(), { textAlign: a }]])),
    ul: [() => c().toggleBulletList().run(), 'bulletList'], ol: [() => c().toggleOrderedList().run(), 'orderedList'], quote: [() => c().toggleBlockquote().run(), 'blockquote'], codeBlock: [() => c().toggleCodeBlock().run(), 'codeBlock'], hr: [() => c().setHorizontalRule().run()],
    link: [(b) => {
      const ora = ed.getAttributes('link').href || '';
      chiedi(b, { ph: wT('linkPh'), valore: ora, azione: wT('ok'), prova: (v) => {
        if (!v) { c().extendMarkRange('link').unsetLink().run(); return true; }
        const u = /^https?:\/\//i.test(v) ? v : `https://${v}`;
        try { if (!new URL(u).hostname.includes('.')) return false; } catch { return false; }
        if (ed.state.selection.empty && !ora) c().insertContent([{ type: 'text', text: u, marks: [{ type: 'link', attrs: { href: u } }] }, { type: 'text', text: ' ' }]).run();
        else c().extendMarkRange('link').setLink({ href: u }).run();
        return true;
      } });
    }, 'link'],
    image: [(b) => chiedi(b, { testo: wT('imageHint'), ph: wT('imagePh'), prova: (v) => { const u = httpsUrl(v); if (!u) return false; c().setImage({ src: u }).run(); return true; } })],
    video: [(b) => chiedi(b, { ph: 'https://www.youtube.com/watch?v=…', prova: (v) => { const x = daVideo(v); if (!x) return false; c().insertContent({ type: 'video', attrs: x }).run(); return true; } })],
    callout: [(b) => finestrella(b, (el) => {
      el.innerHTML = [['info', 'coInfo'], ['warning', 'coWarn'], ['error', 'coErr'], ['success', 'coOk']].map(([k, t]) => `<button type="button" class="wp-ed-voce ${k}" data-k="${k}">${esc(wT(t))}</button>`).join('');
      el.addEventListener('click', (e) => { const k = e.target.closest('[data-k]')?.dataset.k; if (k) { c().setCallout(k).run(); chiudiPop(); } });
    }), 'callout'],
    collapsible: [() => (ed.isActive('collapsible') ? c().lift('collapsible') : c().setCollapsible()).run(), 'collapsible'],
    table: [(b) => finestrella(b, (el) => {
      el.innerHTML = `<div class="wp-ed-grid">${Array.from({ length: 48 }, (_, i) => `<button type="button" data-r="${Math.floor(i / 8) + 1}" data-c="${(i % 8) + 1}" aria-label="${(i % 8) + 1} × ${Math.floor(i / 8) + 1}"></button>`).join('')}</div><output>&nbsp;</output>`;
      const segna = (x) => { for (const q of el.querySelectorAll('[data-r]')) q.classList.toggle('on', Number(q.dataset.r) <= Number(x.dataset.r) && Number(q.dataset.c) <= Number(x.dataset.c)); el.querySelector('output').textContent = x.ariaLabel; };
      for (const ev of ['pointerover', 'focusin']) el.addEventListener(ev, (e) => { const x = e.target.closest('[data-r]'); if (x) segna(x); });
      el.addEventListener('click', (e) => { const x = e.target.closest('[data-r]'); if (x) { c().insertTable({ rows: Number(x.dataset.r), cols: Number(x.dataset.c), withHeaderRow: true }).run(); chiudiPop(); } });
    }), 'table'],
    entity: [(b) => finestrella(b, (el) => cercaIn(el, { onScelta: inserisciEnt }), 'wp-ed-cerca')],
    emoji: [(b) => finestrella(b, (el) => {
      el.innerHTML = `<div class="wp-ed-emo">${FACCE.map((x) => `<button type="button">${x}</button>`).join('')}</div>`;
      el.addEventListener('click', (e) => { const x = e.target.closest('button'); if (x) c().insertContent(x.textContent).run(); });
    })],
    clear: [() => c().unsetAllMarks().clearNodes().unsetTextAlign().run()],
  };
  const T = {
    tRowA: () => c().addRowBefore(), tRowB: () => c().addRowAfter(), tColL: () => c().addColumnBefore(), tColR: () => c().addColumnAfter(), tDelRow: () => c().deleteRow(), tDelCol: () => c().deleteColumn(),
    tHead: () => c().toggleHeaderRow(), tMerge: () => c().mergeCells(), tSplit: () => c().splitCell(),
    tPinR: () => c().updateAttributes('table', { pinRow: ed.getAttributes('table').pinRow ? null : true }), tPinC: () => c().updateAttributes('table', { pinCol: ed.getAttributes('table').pinCol ? null : true }), tDel: () => c().deleteTable(),
  };
  const btn = (k, et = wT(k)) => `<button type="button" data-k="${k}" title="${esc(et)}" aria-label="${esc(et)}">${I[k]}</button>`;
  const gr = (...k) => `<span class="wp-ed-g">${k.map((x) => btn(x)).join('')}</span>`;
  function disegna() {
    barra.setAttribute('aria-label', wT('tools'));
    barra.innerHTML = `${gr('undo', 'redo')}<span class="wp-ed-g"><select data-s="blocco" aria-label="${esc(wT('para'))}"><option value="0">${esc(wT('para'))}</option>${[1, 2, 3, 4].map((n) => `<option value="${n}">${esc(wT('head', { n }))}</option>`).join('')}</select>
      <select data-s="font" aria-label="${esc(wT('font'))}"><option value="">${esc(wT('font'))}</option>${FONT.map((f) => `<option style="font-family:'${f}'">${f}</option>`).join('')}</select>
      <select data-s="size" aria-label="${esc(wT('size'))}">${MISURE.map((m) => `<option value="${m || ''}">${m ? `${Math.round(parseFloat(m) * 100)}%` : esc(wT('normal'))}</option>`).join('')}</select></span>
      ${gr('bold', 'italic', 'under', 'strike', 'code', 'spoiler', 'color', 'highlight', 'clear')}${gr('alignL', 'alignC', 'alignR', 'alignJ')}${gr('ul', 'ol', 'quote', 'codeBlock', 'hr')}${gr('entity', 'link', 'image', 'video', 'callout', 'collapsible', 'table', 'emoji')}`;
    tbar.innerHTML = `${Object.keys(T).map((k) => `<button type="button" data-t="${k}">${esc(wT(k))}</button>`).join('')}<button type="button" data-t="tCell">${esc(wT('tCell'))}</button>`;
    trova.innerHTML = `<input class="wp-nw-in" name="q" placeholder="${esc(wT('findPh'))}" aria-label="${esc(wT('findPh'))}"><input class="wp-nw-in" name="r" placeholder="${esc(wT('replPh'))}" aria-label="${esc(wT('replPh'))}"><output class="wp-nw-dim"></output><button class="wp-nw-btn">${esc(wT('next'))}</button><button type="button" class="wp-nw-btn" data-a="tutti">${esc(wT('replAll'))}</button><button type="button" class="wp-nw-btn" data-a="x" aria-label="${esc(wT('close'))}">×</button>`;
    stato();
  }
  let _t = 0;
  function stato() {
    clearTimeout(_t);
    _t = setTimeout(() => {
      if (ed.isDestroyed) return;
      for (const b of barra.querySelectorAll('[data-k]')) {
        const [, attivo, puo] = AZIONI[b.dataset.k];
        const on = Boolean(attivo) && ed.isActive(attivo);
        b.classList.toggle('on', on); if (attivo) b.setAttribute('aria-pressed', on);
        b.disabled = !ed.isEditable || (puo ? !puo() : false);
      }
      const s = (k) => barra.querySelector(`[data-s=${k}]`);
      for (const x of barra.querySelectorAll('select')) x.disabled = !ed.isEditable;
      if (s('blocco')) {
        s('blocco').value = String(ed.isActive('heading') ? ed.getAttributes('heading').level : 0);
        const ts = ed.getAttributes('textStyle'); const f = (ts.fontFamily || '').split(',')[0].replace(/["']/g, '');
        s('font').value = FONT.includes(f) ? f : ''; s('size').value = MISURE.includes(ts.fontSize) ? ts.fontSize || '' : '';
        barra.querySelector('.wp-ed-a').style.borderColor = ts.color || 'currentColor';
      }
      tbar.hidden = !ed.isEditable || !ed.isActive('table');
      for (const b of tbar.querySelectorAll('[data-t=tPinR],[data-t=tPinC]')) b.classList.toggle('on', Boolean(ed.getAttributes('table')[b.dataset.t === 'tPinR' ? 'pinRow' : 'pinCol']));
      const t = chiaveTrova.getState(ed.state);
      if (!trova.hidden) trova.querySelector('output').textContent = t.q ? wT('found', { n: t.n }) : '';
    }, 30);
  }
  // Il mousedown resta fuori dal testo: la selezione non si perde premendo un bottone.
  for (const b of [barra, tbar]) b.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  barra.addEventListener('click', (e) => { const b = e.target.closest('[data-k]'); if (b) AZIONI[b.dataset.k][0](b); });
  barra.addEventListener('change', (e) => {
    const v = e.target.value;
    if (e.target.dataset.s === 'blocco') (Number(v) ? c().setHeading({ level: Number(v) }) : c().setParagraph()).run();
    if (e.target.dataset.s === 'font') (v ? c().setFontFamily(v) : c().unsetFontFamily()).run();
    if (e.target.dataset.s === 'size') (v ? c().setFontSize(v) : c().unsetFontSize()).run();
  });
  tbar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-t]'); if (!b) return;
    if (b.dataset.t === 'tCell') tavolozza(b, { nomi: EVIDENZE, scegli: (x) => c().setCellAttribute('cellColor', x).run(), togli: () => c().setCellAttribute('cellColor', null).run() });
    else T[b.dataset.t]().run();
  });
  const cerca = (m) => ed.view.dispatch(ed.state.tr.setMeta(chiaveTrova, m));
  const mostraTrova = (si = trova.hidden) => { trova.hidden = !si; if (si) { trova.q.focus(); trova.q.select(); cerca({ q: trova.q.value, i: 0 }); } else cerca({ q: '', i: 0 }); };
  trova.addEventListener('input', (e) => { if (e.target.name === 'q') cerca({ q: e.target.value, i: 0 }); });
  trova.addEventListener('submit', (e) => { e.preventDefault(); const t = chiaveTrova.getState(ed.state); cerca({ i: t.i + 1 }); host.querySelector('.wp-ed-hit.on')?.scrollIntoView({ block: 'center' }); });
  trova.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); mostraTrova(false); ed.commands.focus(); } });
  trova.addEventListener('click', (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'x') mostraTrova(false);
    if (a === 'tutti' && ed.isEditable) {
      const tr = ed.state.tr; const r = trova.r.value;
      for (const x of trovaTutti(ed.state.doc, trova.q.value).reverse()) if (r) tr.insertText(r, x.from, x.to); else tr.delete(x.from, x.to);
      ed.view.dispatch(tr);
    }
  });
  host.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); mostraTrova(true); } });
  disegna();

  return {
    ed, disegna, mostraTrova,
    html: () => (ed.isEmpty ? '' : ed.getHTML()),
    /** Cambia il testo senza passare per una modifica di chi scrive. */
    metti(h, { storia = false } = {}) {
      muto = true;
      ed.chain().setMeta('addToHistory', storia).setContent(h || '', false, { preserveWhitespace: false }).run();
      muto = false;
    },
    /** Un blocco pronto va DOPO quello in cui si trova il cursore, mai dentro una cella o un riquadro. */
    inserisci(h) {
      const { $from } = ed.state.selection;
      if (!$from.depth) { c().insertContent(h).run(); return; }
      const vuoto = $from.depth === 1 && !$from.parent.content.size;
      c().insertContentAt(vuoto ? { from: $from.before(1), to: $from.after(1) } : $from.after(1), h).run();
    },
    abilita: (si) => { ed.setEditable(si, false); host.classList.toggle('sola', !si); stato(); },
    distruggi: () => { chiudiPop(); citazione.via(); ed.destroy(); },
  };
}
