/* ══════════════════════════════════════════════════════════════
   NEWS — l'editor parla l'HTML del gioco
   ------------------------------------------------------------------
   WarEra scrive gli articoli con TipTap: stessa libreria qui, e ogni
   estensione rende ESATTAMENTE i tag che il gioco pubblica (letti da
   3.000 articoli usciti). È questo che fa funzionare «copia e incolla»:
   un formato che il gioco non riconosce sparisce all'incolla.

   Quello che qui non si può creare (sondaggi e lotterie, che vivono nel
   database del gioco) si conserva com'è: importare e ricopiare un articolo
   non deve perderlo.
   ══════════════════════════════════════════════════════════════ */

import { Extension, Mark, Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import Underline from '@tiptap/extension-underline';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import Highlight from '@tiptap/extension-highlight';
import TextAlign from '@tiptap/extension-text-align';
import TextStyle from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import Table from '@tiptap/extension-table';
import TableRow from '@tiptap/extension-table-row';
import TableCell from '@tiptap/extension-table-cell';
import TableHeader from '@tiptap/extension-table-header';
import Placeholder from '@tiptap/extension-placeholder';
import CharacterCount from '@tiptap/extension-character-count';
import { daSpan, etichetta, indirizzo, risolvi, TIPI } from './entities.js';
import { EVIDENZE, httpsUrl } from './sanitize.js';
import { nT } from './i18n.js';
import { wT } from './i18nWrite.js';

const TIPI_CO = ['info', 'warning', 'error', 'success'];

// ── Marcature ──────────────────────────────────────────────────────────
const Spoiler = Mark.create({
  name: 'spoiler',
  parseHTML: () => [{ tag: 'span[data-spoiler]', priority: 60 }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { 'data-spoiler': '', class: 'tiptap-spoiler' }), 0],
  addCommands() { return { toggleSpoiler: () => ({ commands }) => commands.toggleMark(this.name) }; },
});

const Evidenza = Highlight.extend({
  addAttributes: () => ({
    color: {
      default: 'yellow',
      parseHTML: (e) => (EVIDENZE.includes(e.getAttribute('data-color')) ? e.getAttribute('data-color') : 'yellow'),
      renderHTML: (a) => ({ 'data-color': a.color }),
    },
  }),
}).configure({ multicolor: true, HTMLAttributes: { class: 'tiptap-highlight' } });

const Dimensione = Extension.create({
  name: 'fontSize',
  addGlobalAttributes: () => [{ types: ['textStyle'], attributes: { fontSize: {
    default: null,
    parseHTML: (e) => (/^\d{1,2}(\.\d+)?(em|rem|px|%)$/.test(e.style.fontSize) ? e.style.fontSize : null),
    renderHTML: (a) => (a.fontSize ? { style: `font-size: ${a.fontSize}` } : {}),
  } } }],
  addCommands: () => ({
    setFontSize: (v) => ({ chain }) => chain().setMark('textStyle', { fontSize: v }).run(),
    unsetFontSize: () => ({ chain }) => chain().setMark('textStyle', { fontSize: null }).removeEmptyTextStyle().run(),
  }),
});

// ── Blocchi ────────────────────────────────────────────────────────────
const Riquadro = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ kind: { default: 'info', parseHTML: (e) => (TIPI_CO.includes(e.getAttribute('data-callout')) ? e.getAttribute('data-callout') : 'info'), renderHTML: (a) => ({ 'data-callout': a.kind }) } }),
  parseHTML: () => [{ tag: 'div[data-callout]' }],
  renderHTML: ({ HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { class: 'tiptap-callout' }), 0],
  addCommands() {
    return { setCallout: (kind) => ({ editor, commands }) => (editor.isActive(this.name)
      ? (editor.isActive(this.name, { kind }) ? commands.lift(this.name) : commands.updateAttributes(this.name, { kind })) : commands.wrapIn(this.name, { kind })) };
  },
});

const Sezione = Node.create({
  name: 'collapsible', group: 'block', content: 'collapsibleSummary collapsibleBody', defining: true, isolating: true,
  addAttributes: () => ({ open: { default: false, parseHTML: (e) => e.hasAttribute('open'), renderHTML: (a) => (a.open ? { open: 'open' } : {}) } }),
  parseHTML: () => [{ tag: 'details' }],
  renderHTML: ({ HTMLAttributes }) => ['details', mergeAttributes(HTMLAttributes, { class: 'tiptap-collapsible' }), 0],
  addCommands() {
    return { setCollapsible: () => ({ chain, state }) => {
      const { $from, $to } = state.selection;
      const giro = $from.blockRange($to);
      if (!giro) return false;
      const dentro = giro.parent.slice(giro.startIndex ? giro.start - $from.start(giro.depth) : 0, giro.end - $from.start(giro.depth)).content.toJSON();
      return chain().insertContentAt({ from: giro.start, to: giro.end }, { type: this.name, attrs: { open: false }, content: [
        { type: 'collapsibleSummary' }, { type: 'collapsibleBody', content: dentro?.length ? dentro : [{ type: 'paragraph' }] }] }).setTextSelection(giro.start + 2).run();
    } };
  },
  // Nell'editor il contenuto si vede sempre: il triangolo dice solo come nascerà nell'articolo.
  addNodeView: () => ({ node, editor, getPos }) => {
    const dom = document.createElement('div'); dom.className = 'wp-ed-det';
    const b = document.createElement('button'); b.type = 'button'; b.contentEditable = 'false'; b.className = 'wp-ed-tri';
    const c = document.createElement('div');
    const segna = (n) => { b.setAttribute('aria-pressed', n.attrs.open); b.textContent = n.attrs.open ? '▾' : '▸'; };
    segna(node); b.setAttribute('aria-label', wT('collapsible'));
    b.addEventListener('click', () => { if (editor.isEditable) editor.view.dispatch(editor.state.tr.setNodeAttribute(getPos(), 'open', !editor.state.doc.nodeAt(getPos()).attrs.open)); });
    dom.append(b, c);
    return { dom, contentDOM: c, update: (n) => { if (n.type.name !== 'collapsible') return false; segna(n); return true; }, ignoreMutation: (m) => !c.contains(m.target) };
  },
});
const Sommario = Node.create({
  name: 'collapsibleSummary', content: 'inline*', defining: true, selectable: false,
  parseHTML: () => [{ tag: 'summary' }],
  renderHTML: () => ['summary', { class: 'tiptap-collapsible-summary' }, 0],
  addKeyboardShortcuts() {
    return { Enter: ({ editor }) => {
      const { $from } = editor.state.selection;
      return $from.parent.type.name === this.name ? editor.commands.setTextSelection($from.after() + 2) : false;
    } };
  },
});
const Corpo = Node.create({
  name: 'collapsibleBody', content: 'block+', defining: true, selectable: false,
  parseHTML: () => [{ tag: 'div[data-collapsible-body]', contentElement: (e) => e.querySelector('.tiptap-collapsible-body-content') || e }],
  renderHTML: () => ['div', { 'data-collapsible-body': '', class: 'tiptap-collapsible-body' }, ['div', { class: 'tiptap-collapsible-body-inner' }, ['div', { class: 'tiptap-collapsible-body-content' }, 0]]],
});

// ── Tabelle ────────────────────────────────────────────────────────────
const blocca = (nome) => ({ default: null, parseHTML: (e) => (e.hasAttribute(nome) && e.getAttribute(nome) !== 'false' ? true : null), renderHTML: (a) => (a[nome === 'data-pin-row' ? 'pinRow' : 'pinCol'] ? { [nome]: '' } : {}) });
const Tabella = Table.extend({
  addAttributes() { return { ...this.parent?.(), pinRow: blocca('data-pin-row'), pinCol: blocca('data-pin-column') }; },
}).configure({ resizable: false, cellMinWidth: 100 });
const tinta = { cellColor: { default: null, parseHTML: (e) => (EVIDENZE.includes(e.getAttribute('data-color')) ? e.getAttribute('data-color') : null), renderHTML: (a) => (a.cellColor ? { 'data-color': a.cellColor } : {}) } };
const Cella = TableCell.extend({ addAttributes() { return { ...this.parent?.(), ...tinta }; } });
const Testa = TableHeader.extend({ addAttributes() { return { ...this.parent?.(), ...tinta }; } });

// ── Video ──────────────────────────────────────────────────────────────
/** @returns {{ kind: 'youtube'|'tiktok', id: string }|null} */
export function daVideo(v) {
  const s = String(v || '').trim();
  const y = /^https?:\/\/(?:www\.|m\.)?(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{6,20})/.exec(s);
  if (y) return { kind: 'youtube', id: y[1] };
  const t = /^https?:\/\/(?:www\.)?tiktok\.com\/(?:@[\w.-]+\/video\/|embed\/(?:v2\/)?)(\d{8,25})/.exec(s);
  return t ? { kind: 'tiktok', id: t[1] } : null;
}
const cornice = ({ kind, id }) => (kind === 'youtube'
  ? ['div', { 'data-youtube-video': '' }, ['iframe', { class: 'tiptap-youtube', width: 320, height: 240, allowfullscreen: 'true', src: `https://www.youtube-nocookie.com/embed/${id}?modestbranding=1&rel=1`, start: 0 }]]
  : ['div', { class: 'tiptap-tiktok' }, ['iframe', { src: `https://www.tiktok.com/embed/v2/${id}`, videoid: id, width: 325, height: 580, allow: 'encrypted-media; fullscreen', allowfullscreen: 'true', frameborder: 0, scrolling: 'no' }]]);
const Video = Node.create({
  name: 'video', group: 'block', atom: true, draggable: true,
  addAttributes: () => ({ kind: { default: 'youtube', rendered: false }, id: { default: null, rendered: false } }),
  parseHTML: () => [{ tag: 'div[data-youtube-video], div.tiptap-tiktok', getAttrs: (e) => daVideo(e.querySelector('iframe')?.getAttribute('src')) || false }, { tag: 'iframe', getAttrs: (e) => daVideo(e.getAttribute('src')) || false }],
  renderHTML: ({ node }) => cornice(node.attrs),
  // Nell'editor niente cornice: un video che parte sotto il cursore disturba, e ruba i clic.
  addNodeView: () => ({ node }) => {
    const dom = document.createElement('div'); dom.className = 'wp-ed-video';
    if (node.attrs.kind === 'youtube') { const i = document.createElement('img'); i.src = `https://i.ytimg.com/vi/${encodeURIComponent(node.attrs.id)}/hqdefault.jpg`; i.alt = ''; i.referrerPolicy = 'no-referrer'; dom.append(i); }
    const s = document.createElement('span'); s.textContent = `▶ ${node.attrs.kind === 'youtube' ? 'YouTube' : 'TikTok'}`; dom.append(s);
    return { dom };
  },
});

/** Sondaggi e lotterie del gioco: si tengono, non si creano. */
const Gioco = Node.create({
  name: 'gameWidget', group: 'block', atom: true,
  addAttributes: () => ({ kind: { default: 'poll', rendered: false }, id: { default: '', rendered: false } }),
  parseHTML: () => [
    { tag: 'div[data-poll-id]', getAttrs: (e) => ({ kind: 'poll', id: e.getAttribute('data-poll-id') }) },
    { tag: 'div[data-giveaway-id]', getAttrs: (e) => ({ kind: 'giveaway', id: e.getAttribute('data-giveaway-id') }) }],
  renderHTML: ({ node: { attrs: a } }) => ['div', { [`data-${a.kind}-id`]: a.id, class: `tiptap-${a.kind}` }],
  addNodeView: () => ({ node }) => { const dom = document.createElement('div'); dom.className = 'wp-art-gioco'; dom.textContent = nT(node.attrs.kind === 'poll' ? 'poll' : 'giveaway'); return { dom }; },
});

// ── Entità ─────────────────────────────────────────────────────────────
export function attrEntita(tipo, id) {
  const url = indirizzo(tipo, id);
  return { tipo, dati: JSON.stringify({ [TIPI[tipo].k]: id, fullMatch: url }), testo: url };
}
const Entita = Node.create({
  name: 'contentLink', group: 'inline', inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({
    tipo: { default: 'user', parseHTML: (e) => e.getAttribute('data-content-type'), renderHTML: (a) => ({ 'data-content-type': a.tipo }) },
    dati: { default: '{}', parseHTML: (e) => e.getAttribute('data-content-data') || '{}', renderHTML: (a) => ({ 'data-content-data': a.dati }) },
    testo: { default: '', parseHTML: (e) => e.getAttribute('data-original-text') || '', renderHTML: (a) => ({ 'data-original-text': a.testo }) },
  }),
  parseHTML: () => [{ tag: 'span[data-content-link]', priority: 70 }],
  renderHTML: ({ HTMLAttributes }) => ['span', { 'data-content-link': '', ...HTMLAttributes }],
  renderText: ({ node }) => node.attrs.testo,
  addNodeView: () => ({ node }) => {
    const { tipo, dati, testo } = node.attrs;
    let d = {}; try { d = JSON.parse(dati) || {}; } catch { /* resta il testo */ }
    const dom = document.createElement('span');
    const x = daSpan(tipo, d);
    dom.dataset.contentLink = '';
    const img = tipo === 'image' && httpsUrl(d.url);
    if (img) { const i = document.createElement('img'); i.src = img; i.alt = ''; i.referrerPolicy = 'no-referrer'; dom.append(i); return { dom }; }
    dom.className = x ? 'wp-art-ent' : 'wp-art-chan';
    if (!x) { dom.textContent = tipo === 'emote' ? `:${d.emoteName || ''}:` : tipo === 'channelMention' ? `#${d.tag || ''}` : testo; return { dom }; }
    dom.innerHTML = etichetta(x.tipo, x.id);
    risolvi([x]).then(() => { dom.innerHTML = etichetta(x.tipo, x.id); });
    return { dom };
  },
});

// ── Trova e sostituisci ────────────────────────────────────────────────
export const chiaveTrova = new PluginKey('trova');
export function trovaTutti(doc, q) {
  const out = []; const t = q.toLocaleLowerCase();
  if (!t) return out;
  doc.descendants((n, pos) => {
    if (!n.isTextblock) return true;
    // Un testo spezzato fra grassetto e no si trova lo stesso; un'entità conta un carattere che non corrisponde mai.
    const s = n.textBetween(0, n.content.size, '\n', '\ufffc').toLocaleLowerCase();
    if (s.length === n.content.size) for (let i = s.indexOf(t); i >= 0; i = s.indexOf(t, i + t.length)) out.push({ from: pos + 1 + i, to: pos + 1 + i + t.length });
    return false;
  });
  return out;
}
const Trova = Extension.create({
  name: 'trova',
  addProseMirrorPlugins: () => [new Plugin({
    key: chiaveTrova,
    state: {
      init: () => ({ q: '', i: 0, set: DecorationSet.empty, n: 0 }),
      apply(tr, p) {
        const m = tr.getMeta(chiaveTrova);
        if (!m && !(tr.docChanged && p.q)) return p;
        const q = m?.q ?? p.q; const l = trovaTutti(tr.doc, q);
        const i = l.length ? (((m?.i ?? p.i) % l.length) + l.length) % l.length : 0;
        return { q, i, n: l.length, ora: l[i], set: DecorationSet.create(tr.doc, l.map((x, j) => Decoration.inline(x.from, x.to, { class: j === i ? 'wp-ed-hit on' : 'wp-ed-hit' }))) };
      },
    },
    props: { decorations: (s) => chiaveTrova.getState(s).set },
  })],
});

export const estensioni = () => [
  StarterKit.configure({
    heading: { levels: [1, 2, 3, 4] },
    paragraph: { HTMLAttributes: { class: 'tiptap-block' } },
    blockquote: { HTMLAttributes: { class: 'tiptap-blockquote' } },
    bulletList: { HTMLAttributes: { class: 'tight', 'data-tight': 'true' } },
    orderedList: { HTMLAttributes: { class: 'tight', 'data-tight': 'true' } },
    code: { HTMLAttributes: { class: 'tiptap-code' } },
  }),
  Underline, Spoiler, Evidenza, TextStyle, Color, FontFamily, Dimensione,
  Link.configure({ openOnClick: false, autolink: true, HTMLAttributes: { target: '_blank', rel: 'noopener noreferrer nofollow', class: 'tiptap-link' }, isAllowedUri: (u) => /^https?:\/\//i.test(u) }),
  Image.extend({ parseHTML: () => [{ tag: 'img[src]', getAttrs: (e) => (httpsUrl(e.getAttribute('src')) ? null : false) }] }).configure({ HTMLAttributes: { class: 'tiptap-image' } }),
  TextAlign.configure({ types: ['heading', 'paragraph'], alignments: ['left', 'center', 'right', 'justify'], defaultAlignment: null }),
  Tabella, TableRow, Cella, Testa,
  Riquadro, Sezione, Sommario, Corpo, Video, Gioco, Entita, Trova,
  Placeholder.configure({ includeChildren: true, placeholder: ({ node, editor }) => (node.type.name === 'collapsibleSummary' ? wT('sumPh') : editor.isEmpty ? wT('bodyPh') : '') }),
  CharacterCount,
];

