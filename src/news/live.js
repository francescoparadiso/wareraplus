/* ══════════════════════════════════════════════════════════════
   NEWS — quello che succede ADESSO, dentro il giornale
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26): l'ultim'ora anche nel Giornale.
   Due pezzi, solo nell'edizione in corso (in quella di ieri sarebbero
   falsi):
   · la fascia ULTIM'ORA, le notizie del ticker della mappa già scaricate
     (newsTicker.js), con i nomi delle nazioni colorati e premibili;
   · le battaglie aperte con i punti del round, dalla stessa lista che
     disegna i marker sulla mappa: nessuna richiesta in più.
   Se una delle due fonti tace quel pezzo non compare, il giornale resta.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { ensureNewsData, newsTargetFor } from '../app/newsTicker.js';
import { getLiveBattles } from '../battles/api.js';
import { nT } from './i18n.js';
import { entita, vedi } from './entities.js';
import { compatto, esc, nomeNazione, nomeRegione, num, tintaNazione } from './util.js';

// ── I nomi delle nazioni dentro un testo già scritto ───────────────────
let _re = null; let _nomi = null;
function cerca() {
  const l = (state.nazioniGlobal || []).filter((n) => n.name?.length > 2);
  if (_re && _nomi.size === l.length) return _re;
  if (!l.length) return null;
  _nomi = new Map(l.map((n) => [n.name, n._id]));
  // Prima i più lunghi: «South Sudan» non è «Sudan», «Nigeria» non è «Niger».
  const v = [..._nomi.keys()].sort((a, b) => b.length - a.length).map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  _re = new RegExp(`(?<![\\p{L}\\p{N}])(${v.join('|')})(?![\\p{L}\\p{N}])`, 'gu');
  return _re;
}
/** Il testo come HTML sicuro, con ogni nazione nominata al posto del suo nome nudo. */
export function coloraNomi(testo) {
  const re = cerca();
  if (!re) return esc(testo);
  return String(testo).split(re).map((p, i) => (i % 2 ? entita('country', _nomi.get(p), p) : esc(p))).join('');
}

/** Senza il segno iniziale (🔥, 🎯…): qui lo dicono le bandiere. Il testo intero serve ancora a newsTargetFor. */
export const senzaSegno = (m) => m.replace(/^[^\p{L}\p{N}]+/u, '');

// ── Ultim'ora ──────────────────────────────────────────────────────────
const ORDINE_FASCIA = ['wars', 'sworn', 'gameEvents', 'elections', 'battles'];
const QUANTE = 40;
/** Riempie `el` con la fascia; lo nasconde se non c'è niente di fresco. */
export async function fascia(el) {
  const gruppi = await ensureNewsData().catch(() => null);
  if (!el.isConnected) return;
  // Una guerra arriva due volte, dal lato di ognuna delle due: ne basta una.
  const visti = new Set();
  const nuova = (m) => { const x = newsTargetFor(m); if (x?.kind !== 'link') return true; const k = `${x.tone}${[x.a, x.b].sort()}`; return !visti.has(k) && visti.add(k); };
  const l = ORDINE_FASCIA.flatMap((k) => (gruppi?.find((g) => g.key === k)?.messages || []).filter(nuova).slice(0, k === 'battles' ? 20 : 12)).slice(0, QUANTE);
  el.hidden = !l.length;
  if (!l.length) return;
  const copia = (i) => `<div class="wp-pp-giro"${i ? ' aria-hidden="true" inert' : ''}>${l.map((m, n) => `<span class="wp-pp-flash" data-n="${n}">${coloraNomi(senzaSegno(m))}</span>`).join('')}</div>`;
  el.innerHTML = `<b>${esc(nT('breaking'))}</b><div class="wp-pp-nastro"><div class="wp-pp-corre" style="animation-duration:${Math.max(40, l.length * 6)}s">${copia(0)}${copia(1)}</div></div>`;
  // `inert` toglie la seconda copia da tastiera e lettori; il mouse la deve poter premere.
  el.querySelector('[inert]').inert = false;
  for (const b of el.querySelectorAll('[aria-hidden] button')) b.tabIndex = -1;
  el.onclick = (e) => {
    const s = e.target.closest('.wp-pp-flash');
    if (!s || e.target.closest('.wp-pp-ent')) return;
    const m = l[s.dataset.n]; const dove = newsTargetFor(m);
    if (dove) { e.stopPropagation(); vedi(dove, senzaSegno(m)); }
  };
}

// ── Battaglie aperte ───────────────────────────────────────────────────
/** Riempie `el` con le battaglie aperte, le più combattute prima. */
export async function campo(el) {
  const l = await getLiveBattles().catch(() => []);
  if (!el.isConnected) return;
  el.hidden = !l.length;
  if (!l.length) return;
  const lato = (s, cls) => `<span class="${cls}">${entita('country', s.countryId, nomeNazione(s.countryId))}</span>`;
  const colore = (id) => tintaNazione(id) || '';
  el.innerHTML = `<h3 class="wp-pp-h3" data-sec="news-live">${esc(nT('onField'))} <small>${num(l.length)}</small></h3><ul class="wp-pp-campo">${l.map((b) => {
    const r = b.timing?.currentRound || {}; const pa = r.attacker?.points || 0; const pd = r.defender?.points || 0;
    const va = b.timing?.attacker?.wonRoundsCount || 0; const vd = b.timing?.defender?.wonRoundsCount || 0;
    const tot = b.attacker.damages + b.defender.damages; const q = tot ? (b.attacker.damages / tot) * 100 : 50;
    return `<li data-b="${b.id}"><p>${lato(b.attacker, 'a')}<b title="${esc(nT('roundPts'))}">${num(pa)} – ${num(pd)}</b>${lato(b.defender, 'd')}</p>
      <div class="wp-pp-tiro" aria-hidden="true"><i ${colore(b.attacker.countryId).replace(/"$/, `;inline-size:${q.toFixed(1)}%"`) || `style="inline-size:${q.toFixed(1)}%"`}></i><i ${colore(b.defender.countryId)}></i></div>
      <small>${b.regionId ? entita('region', b.regionId, nomeRegione(b.regionId)) : ''}<span>${esc(nT('rounds', { a: va, b: vd }))}</span><span>${esc(nT('dmgTot', { n: compatto(tot) }))}</span></small></li>`;
  }).join('')}</ul>`;
}
