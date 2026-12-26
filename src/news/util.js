/* NEWS — attrezzi comuni: testo sicuro, bandiere, nomi, date. */

import { state } from '../diplomacy/state.js';
import { linguaAttiva } from './i18n.js';
import { escapeHtml } from '../diplomacy/utils.js';

export const esc = escapeHtml;
export const ID_RE = /^[0-9a-f]{24}$/i;
const FLAG_BASE = 'https://media.warera.io/images/flags';

export const nazione = (id) => state.nationMap?.get(id) || null;
export const nomeNazione = (id) => nazione(id)?.name || '—';
export function bandiera(id, cls = 'wp-nw-flag') {
  const code = nazione(id)?.code;
  return code ? `<img class="${cls}" src="${FLAG_BASE}/${esc(code.toLowerCase())}.svg?v=16" alt="" loading="lazy">` : '';
}
// ── Il colore di una nazione come TESTO ────────────────────────────────
// Quelli della mappa sono campiture: scritti così com'erano, metà non si leggeva.
// Si tiene la tinta e si sposta la luminosità finché il contrasto basta sul fondo
// del tema (scuro e carta). Tutti e due insieme: il cambio di tema è solo CSS.
const FONDI = { scuro: '#161b22', chiaro: '#ece3d2' };
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lum = (c) => { const [r, g, b] = c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrasto = (a, b) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
function daHsl(h, s, l) { const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); }; return [f(0), f(8), f(4)]; }
const inHex = (c) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
function leggibile(hex, fondo, passo) {
  const [r, g, b] = rgb(hex); const M = Math.max(r, g, b); const m = Math.min(r, g, b); const d = M - m;
  let l = (M + m) / 2;
  const h = !d ? 0 : ((M === r ? (g - b) / d + 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6) % 1;
  // I colori di gioco sono spenti: sul testo sottile la tinta si perderebbe.
  const s = !d ? 0 : Math.max(d / (1 - Math.abs(2 * l - 1)), d > 0.08 ? 0.55 : 0);
  if (passo < 0) l = 0.6;   // sulla carta si parte dal chiaro e si scende: la tinta più viva che si legge ancora
  const f = lum(rgb(fondo));
  let c = daHsl(h, s, l);
  while (contrasto(lum(c), f) < 5.2 && l > 0 && l < 1) { l = Math.min(1, Math.max(0, l + passo)); c = daHsl(h, s, l); }
  return inHex(c);
}
const _tinte = new Map();
/** Attributo style con --c (tema scuro) e --cl (chiaro), o '' se il colore non è #rrggbb né hsl(). */
export function tinta(hex) {
  const h = /^hsl\((\d+), (\d+)%, (\d+)%\)$/.exec(hex || '');   // le alleanze: hsl()
  if (h) hex = inHex(daHsl(h[1] / 360, h[2] / 100, h[3] / 100));
  if (!/^#[0-9a-f]{6}$/i.test(hex || '')) return '';
  if (!_tinte.has(hex)) _tinte.set(hex, `style="--c:${leggibile(hex, FONDI.scuro, 0.02)};--cl:${leggibile(hex, FONDI.chiaro, -0.02)}"`);
  return _tinte.get(hex);
}
export const tintaNazione = (id) => tinta(state.nationBaseColorMap?.get(id));

// I tre conti di un articolo, disegnati: i simboli del font cambiavano peso a ogni sistema.
const segnoSvg = (d) => `<svg class="wp-nw-ico" viewBox="0 0 16 16" aria-hidden="true"><path d="${d}"/></svg>`;
export const ICO = { voti: segnoSvg('M8 3v10M3.500 7.500 8 3l4.500 4.500'), viste: segnoSvg('M1.500 8c3-5.500 10-5.500 13 0-3 5.500-10 5.500-13 0M8 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4'), commenti: segnoSvg('M2.500 3h11v8H7l-3 2.500V11H2.500z') };

export const nomeRegione = (id) => state.regionData?.[id]?.name || state.mapDataGlobal?.[id]?.name || '—';

const loc = () => (linguaAttiva() === 'ar' ? 'ar-u-nu-latn' : linguaAttiva());
export const num = (n) => Math.round(Number(n) || 0).toLocaleString(loc());
export const decimali = (n, d) => Number(n).toLocaleString(loc(), { minimumFractionDigits: d, maximumFractionDigits: d });
// In tedesco le migliaia non si abbreviano: senza arrotondare uscirebbe «134.576,3».
export const compatto = (n) => { const v = Number(n) || 0; return new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(Math.abs(v) >= 1000 ? Math.round(v) : v); };
export const segno = (n, d = 0) => new Intl.NumberFormat(loc(), { signDisplay: 'exceptZero', maximumFractionDigits: d }).format(n);
export const giorno = (ts, o = { day: 'numeric', month: 'short' }) => new Intl.DateTimeFormat(loc(), o).format(new Date(ts));
export const ora = (ts) => new Intl.DateTimeFormat(loc(), { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
export const quando = (ts) => giorno(ts, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** «3 ore fa» fino a una settimana, poi la data. */
export function fa(ts) {
  const s = (Date.now() - ts) / 1000;
  const r = new Intl.RelativeTimeFormat(loc(), { numeric: 'auto', style: 'short' });
  if (s < 3600) return r.format(-Math.max(1, Math.round(s / 60)), 'minute');
  if (s < 86400) return r.format(-Math.round(s / 3600), 'hour');
  if (s < 7 * 86400) return r.format(-Math.round(s / 86400), 'day');
  return giorno(ts, new Date(ts).getFullYear() === new Date().getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

export function ricorda(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } }
export function ricordato(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } }

export const dopo = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/** Copia HTML «ricco» più la sua sorgente: nell'editor del gioco arriva formattato, in un campo di testo il codice. */
export async function copiaHtml(html) {
  if (window.ClipboardItem && navigator.clipboard?.write) {
    const b = (t) => new Blob([html], { type: t });
    try { await navigator.clipboard.write([new ClipboardItem({ 'text/html': b('text/html'), 'text/plain': b('text/plain') })]); return true; } catch { /* sotto */ }
  }
  return copia(html);
}
/** Falso se il browser non lascia copiare: chi chiama non deve dire «copiato». */
export async function copia(testo) {
  try { await navigator.clipboard.writeText(testo); return true; } catch { /* permesso negato o pagina senza fuoco */ }
  const t = document.createElement('textarea');
  t.value = testo; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
  const ok = document.execCommand('copy'); t.remove();
  return ok;
}
