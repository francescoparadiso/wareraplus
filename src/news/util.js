/* NEWS — attrezzi comuni: testo sicuro, bandiere, nomi, date. */

import { state } from '../diplomacy/state.js';
import { getLang } from '../shared/i18n.js';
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
export const nomeRegione = (id) => state.regionData?.[id]?.name || state.mapDataGlobal?.[id]?.name || '—';

const loc = () => (getLang() === 'ar' ? 'ar-u-nu-latn' : getLang());
export const num = (n) => Math.round(Number(n) || 0).toLocaleString(loc());
export const compatto = (n) => new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(Number(n) || 0);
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
