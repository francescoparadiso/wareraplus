/* ══════════════════════════════════════════════════════════════
   NEWS — dove stanno le bozze
   ------------------------------------------------------------------
   Due cassetti con le stesse operazioni:
     · questo dispositivo (localStorage): senza accesso, subito;
     · l'account (warera-plus-api, /giornali/bozze): si ritrova da un altro
       computer e si condivide con una redazione.
   Un server muto non deve far perdere una riga: chi scrive sull'account
   tiene comunque una copia d'emergenza qui (`salvagente`).
   ══════════════════════════════════════════════════════════════ */

import { WARERA_PLUS_API_BASE } from '../diplomacy/config.js';
import { ApiError, clearToken, getToken, loginUrl } from '../private/api.js';
import { ricorda, ricordato } from './util.js';

// ── L'account ──────────────────────────────────────────────────────────
export async function plus(path, body) {
  const t = getToken();
  const res = await fetch(`${WARERA_PLUS_API_BASE}/giornali${path}`, {
    method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20_000),
    headers: { ...(t ? { Authorization: `Bearer ${t}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await res.json().catch(() => ({}));
  if (res.status === 401) { clearToken(); throw new ApiError('non_autenticato', 401); }
  if (!res.ok) throw new ApiError(d.error || 'errore_server', res.status, d);
  return d;
}

/** `me`: { giornali, inviti, personali }; `perche`: login | personaggio | server. */
export async function chiSono() {
  if (!getToken()) return { me: null, perche: 'login' };
  try { return { me: await plus('/me'), perche: null }; } catch (err) {
    return { me: null, perche: err.message === 'non_autenticato' ? 'login' : err.message === 'non_verificato' ? 'personaggio' : 'server' };
  }
}

/** Il ritorno da Discord atterra di nuovo in News (src/app/privateOverlay.js). */
export function entraConDiscord(tab = 'rooms', bozza = '') {
  try { sessionStorage.setItem('wp_after_login', `news:${tab}:${bozza}`); } catch { /* si atterra sull'area riservata */ }
  location.href = loginUrl();
}

// ── Il dispositivo ─────────────────────────────────────────────────────
const INDICE = 'we_news_drafts'; const chiave = (id) => `we_news_draft_${id}`;
const MAX_VERSIONI = 12; const VERSIONE_OGNI_MS = 5 * 60_000;
const riga = (b) => ({ id: b.id, titolo: b.titolo, lingua: b.lingua, at: b.at });

export const locali = () => ricordato(INDICE, []).sort((a, b) => b.at - a.at);
export const leggiLocale = (id) => ricordato(chiave(id), null);
export function nuovaLocale({ titolo = '', html = '', lingua = 'en', categoria = 'news' } = {}) {
  return { id: `l${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, titolo, html, lingua, categoria, at: Date.now(), versioni: [] };
}
/** @returns {boolean} false se il browser non ha più spazio. */
export function salvaLocale(b) {
  const prima = leggiLocale(b.id);
  if (prima?.html && prima.html !== b.html && Date.now() - (b.versioni[0]?.at || 0) > VERSIONE_OGNI_MS) b.versioni = [{ at: prima.at, titolo: prima.titolo, html: prima.html }, ...b.versioni].slice(0, MAX_VERSIONI);
  b.at = Date.now();
  let ok = ricorda(chiave(b.id), b);
  // Senza spazio si rinuncia alla storia prima che al testo.
  while (!ok && b.versioni.length) { b.versioni = b.versioni.slice(0, Math.floor(b.versioni.length / 2)); ok = ricorda(chiave(b.id), b); }
  return ok && ricorda(INDICE, [riga(b), ...locali().filter((x) => x.id !== b.id)]);
}
export function eliminaLocale(id) {
  try { localStorage.removeItem(chiave(id)); } catch { /* storage spento */ }
  ricorda(INDICE, locali().filter((x) => x.id !== id));
}

// ── Modelli di chi scrive ──────────────────────────────────────────────
const MODELLI = 'we_news_templates';
export const modelli = () => ricordato(MODELLI, []);
export const salvaModello = (nome, html) => ricorda(MODELLI, [{ id: Date.now(), nome, html }, ...modelli()].slice(0, 20));
export const eliminaModello = (id) => ricorda(MODELLI, modelli().filter((x) => x.id !== id));
