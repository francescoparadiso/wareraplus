// ═══════════════════════════════════════════════════════════════════════════
// Helper per generare l'HTML degli articoli nel formato "Copy HTML" di
// Arcana (arcana.warera.wiki/news): TipTap con classi tiptap-*, entità come
// span data-content-link, colori e font nella palette di articles/README.md.
//
// Perché esiste: gli articoli sono lunghi (100-160 KB di HTML) e pieni di
// span lunghi dove un id sbagliato passa inosservato. Si scrive il testo con
// questi helper (template literal) e l'HTML esce giusto, con gli stessi
// attributi degli articoli già pubblicati (verificato sull'articolo
// presidenziale del 3 dicembre 2026, leggendolo da article.getArticleById).
//
// Uso:  const A = require('./arcana');  A.p`Testo ${A.user(id)} e ${A.party(id)}`
// ═══════════════════════════════════════════════════════════════════════════
'use strict';

const AMBER = 'rgb(217, 119, 6)';
const GREEN = 'rgb(26, 125, 63)';
const RED = 'rgb(220, 53, 69)';
const GREY = 'rgb(107, 114, 128)';
const BLUE = 'rgb(37, 99, 235)';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => esc(s).replace(/"/g, '&quot;');

// Valori già HTML: i template li lasciano passare senza escape.
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(s);
const join = (strings, vals) => strings.reduce((out, s, i) => {
  const v = i < vals.length ? vals[i] : '';
  const vs = v instanceof Raw ? v.s : Array.isArray(v) ? v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('') : esc(v == null ? '' : v);
  return out + s + vs;
}, '');
// Il testo dei template è HTML scritto a mano (<strong>, ecc.): non si
// riesegue l'escape sulle parti fisse, solo sui valori interpolati.
const t = (strings, ...vals) => raw(join(strings, vals));

// ── entità: span vuoto, il nome lo mette l'editor ───────────────────────────
function entity(type, key, id) {
  const data = `{&quot;${key}&quot;:&quot;${id}&quot;,&quot;fullMatch&quot;:&quot;https://app.warera.io/${type}/${id}&quot;}`;
  return raw(`<span data-content-link="" data-content-type="${type}" data-content-data="${data}" data-original-text="https://app.warera.io/${type}/${id}"></span>`);
}
const user = (id) => entity('user', 'userId', id);
const party = (id) => entity('party', 'partyId', id); // senza partyId il link non si risolve
const country = (id) => entity('country', 'countryId', id);

// ── inline ──────────────────────────────────────────────────────────────────
const color = (c, inner) => raw(`<span style="color: ${c};">${inner instanceof Raw ? inner.s : esc(inner)}</span>`);
const amber = (s) => color(AMBER, raw(`<strong>${esc(s)}</strong>`));   // etichetta di paragrafo
const green = (s) => color(GREEN, raw(`<strong>${esc(s)}</strong>`));   // risultato / sintesi
const red = (s) => color(RED, raw(`<strong>${esc(s)}</strong>`));       // cariche vuote, affluenza < 40%
const grey = (s) => color(GREY, raw(`<em>${esc(s)}</em>`));             // note brevi
const b = (s) => raw(`<strong>${esc(s)}</strong>`);
const link = (href, text, inner) => raw(`<a target="_blank" rel="noopener noreferrer nofollow" class="tiptap-link" href="${escAttr(href)}">${inner || esc(text)}</a>`);

// ── blocchi ─────────────────────────────────────────────────────────────────
const P = (inner, align = 'left') => raw(`<p class="tiptap-block" style="text-align: ${align};">${inner instanceof Raw ? inner.s : esc(inner)}</p>`);
const p = (strings, ...vals) => P(t(strings, ...vals));
const h2 = (text, c = AMBER) => raw(`<h2 style="text-align: left;"><span style="font-family: Texturina, serif; color: ${c};">${esc(text)}</span></h2>`);
const lead = (inner) => raw(`<p class="tiptap-block" style="text-align: left;"><span style="font-family: Texturina, serif; color: ${AMBER};"><strong>${inner instanceof Raw ? inner.s : esc(inner)}</strong></span></p>`);
const hr = () => raw('<hr>');
const img = (src) => raw(`<img class="tiptap-image" src="${escAttr(src)}">`);
const caption = (href, text) => P(raw(`<a target="_blank" rel="noopener noreferrer nofollow" class="tiptap-link" href="${escAttr(href)}"><span style="color: ${GREY};"><em>${esc(text)}</em></span></a>`), 'center');
const ul = (items) => raw(`<ul>${items.map((x) => `<li>${(x instanceof Raw ? x.s : P(x).s)}</li>`).join('')}</ul>`);
const ol = (items) => raw(`<ol>${items.map((x) => `<li>${(x instanceof Raw ? x.s : P(x).s)}</li>`).join('')}</ol>`);
const quote = (...paras) => raw(`<blockquote class="tiptap-blockquote">${paras.map((x) => (x instanceof Raw ? x.s : P(x).s)).join('')}</blockquote>`);
// Callout di WarEra/Arcana: tipi info | success | warning | error. L'editor
// lo mostra come riquadro colorato; "Copy HTML" lo conserva.
const callout = (type, ...blocks) => raw(`<div data-callout="${type}" class="tiptap-callout">${blocks.map((x) => (x instanceof Raw ? x.s : P(x).s)).join('')}</div>`);

const TOOL = 'https://wareraplus.vercel.app/';
const toolLink = (qs, text) => link(`${TOOL}${qs}`, text, `<span style="color: ${GREY};"><em>${esc(text)}</em></span>`);

module.exports = { AMBER, GREEN, RED, GREY, BLUE, esc, raw, t, Raw, user, party, country, color, amber, green, red, grey, b, link, P, p, h2, lead, hr, img, caption, ul, ol, quote, callout, TOOL, toolLink };
