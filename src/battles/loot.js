/* ══════════════════════════════════════════════════════════════
   WarEra+ — Battaglie: scheda «Bottino»
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-24), da uno userscript visto in giro: in
   quale battaglia in corso si prende un epico col danno più basso?

   ── DA DOVE ARRIVA ─────────────────────────────────────────────────
   La classifica del danno per giocatore porta già il premio che spetterebbe
   adesso a ogni riga (`lootItem`), e i premi vanno in ordine di danno: basta
   leggerla fino al primo premio sotto l'epico. Come funziona e come è stato
   misurato sta in testa a server/battleLoot.js, che fa il conto per tutti e
   lo tiene 90 secondi (`/battle-loot`).
   Senza server (o prima del rideploy) lo stesso conto lo fa il browser: di
   solito una o due pagine a battaglia, in blocchi. ⚠️ `lootTier` e `addPage` sono gli
   stessi dei due lati: se cambi uno, cambia l'altro.

   ── COSA DICHIARA ──────────────────────────────────────────────────
   La soglia è quella di ADESSO, non una previsione: i premi crescono col
   danno e gli altri continuano a colpire. Una battaglia non letta o passata
   a un altro round dopo la lettura si conta a parte, mai come «nessun epico».
   Nazioni, regione e tempi vengono dalle battaglie in corso che la sezione
   ha già (getLiveBattles).
   ══════════════════════════════════════════════════════════════ */

import { escapeHtml, trpcBatch } from '../diplomacy/utils.js';
import { fetchBattleLootViaCache } from '../diplomacy/cacheClient.js';
import { stimaBattaglia, fraQuanto } from '../shared/battleTiming.js';
import { getLiveBattles } from './api.js';
import { fmtNum, regionName, sideHtml, typeLabel } from './battleList.js';
import { lootT } from './lootI18n.js';

const GAME_BATTLE_URL = 'https://app.warera.io/battle/';
const TTL_MS = 90 * 1000;
const PAGE = 100;
const MAX_PAGES = 50;   // vedi server/battleLoot.js: gli epici possono superare la 1.500ª posizione
// ~230 caratteri di URL a chiamata: 50 insieme supererebbero gli ~8 KB (431).
const CHUNK = 20;
const WEAPON_TIER = { knife: 1, gun: 2, rifle: 3, sniper: 4, tank: 5, jet: 6 };
const TIERS = [[4, 'epic'], [5, 'legendary'], [6, 'mythic']];

let _scope = 'round';            // 'round' | 'battle'
let _tournaments = false;        // ai tornei colpiscono solo gli iscritti
let _myDmg = '';
const _cache = new Map();        // scope -> { at, data }
const _inflight = new Map();
let _error = false;

export const getLootLinkState = () => (_scope === 'battle' ? { by: 'battle' } : {});
export function setLootLinkState({ by } = {}) { _scope = by === 'battle' ? 'battle' : 'round'; }

/* ── Lettura ── */

function lootTier(code) {
  if (WEAPON_TIER[code]) return WEAPON_TIER[code];
  const m = /^[a-z]+([1-6])$/i.exec(code || '');
  return m ? Number(m[1]) : null;
}

function addPage(job, page) {
  if (!page || !Array.isArray(page.items)) { job.failed = true; return false; }
  if (page.itemCount != null) job.players = page.itemCount;
  for (const row of page.items) {
    const value = Number(row.value);
    if (job.top == null && value > 0) job.top = value;
    if (!row.lootItem) return false;
    const tier = lootTier(row.lootItem.code);
    if (tier == null || !(value > 0)) { job.failed = true; return false; }
    if (tier < 4) return false;
    const cut = job.cuts[tier] || (job.cuts[tier] = { v: value, n: 0 });
    cut.v = Math.min(cut.v, value);
    cut.n += 1;
  }
  job.cursor = page.nextCursor || null;
  if (!job.cursor || !page.items.length) return false;
  if (job.pages >= MAX_PAGES) { job.failed = true; return false; }
  return true;
}

async function buildInBrowser(scope, live) {
  const jobs = live.filter(b => b.timing?.currentRound?._id).map(b => ({
    id: b.id, rid: b.timing.currentRound._id, cuts: {}, top: null, players: 0, pages: 0, cursor: null, failed: false,
  }));
  let todo = jobs;
  while (todo.length) {
    const next = [];
    for (let i = 0; i < todo.length; i += CHUNK) {
      const part = todo.slice(i, i + CHUNK);
      const res = await trpcBatch(part.map(j => ['battleRanking.getRanking', {
        ...(scope === 'round' ? { roundId: j.rid } : { battleId: j.id }),
        type: 'user', dataType: 'damage', side: 'merged', limit: PAGE,
        ...(j.cursor ? { cursor: j.cursor } : {}),
      }]), { useWorker: true });
      part.forEach((j, k) => { j.pages += 1; if (addPage(j, res[k])) next.push(j); });
    }
    todo = next;
  }
  if (!jobs.length || jobs.every(j => j.failed)) return null;
  return { fetchedAt: Date.now(), scope, failed: jobs.filter(j => j.failed).map(j => j.id), battles: jobs.filter(j => !j.failed) };
}

/** Carica le soglie della vista scelta. Non lancia mai: in errore resta
 *  l'ultima lettura buona, o la scheda dice che le classifiche non rispondono. */
export async function loadLoot({ force = false } = {}) {
  const scope = _scope;
  const hit = _cache.get(scope);
  if (!force && hit && Date.now() - hit.at < TTL_MS) return;
  if (_inflight.has(scope)) return _inflight.get(scope);
  const p = (async () => {
    const live = await getLiveBattles({ force: true });
    const loot = await fetchBattleLootViaCache(scope) || await buildInBrowser(scope, live);
    if (!loot) throw new Error('classifiche non disponibili');
    _cache.set(scope, { at: Date.now(), data: { ...loot, live: new Map(live.map(b => [b.id, b])) } });
    _error = false;
  })().catch(err => {
    console.warn('WarEra+ bottino:', err.message);
    _error = true;
  }).finally(() => _inflight.delete(scope));
  _inflight.set(scope, p);
  return p;
}

/* ── Disegno ── */

/** "150K", "1,2M", "150.000", "150000" → numero, o null. */
export function parseDamage(text) {
  const m = /^(\d[\d.,\s]*)([km])?$/i.exec(String(text || '').trim());
  if (!m) return null;
  let s = m[1].replace(/\s/g, '');
  // Gruppi da tre = migliaia ("150.000"), ma non col suffisso ("1.250M").
  if (!m[2] && /^\d{1,3}([.,]\d{3})+$/.test(s)) s = s.replace(/[.,]/g, '');
  else s = s.replace(',', '.');
  const n = Number(s) * ({ k: 1e3, m: 1e6 }[(m[2] || '').toLowerCase()] || 1);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function cutHtml(cut, tier, key, mine) {
  if (!cut) return `<td class="wp-btl-num wp-btl-lt wp-btl-lt${tier}" data-label="${escapeHtml(lootT(key))}">—</td>`;
  const reach = mine != null && mine > cut.v;
  return `<td class="wp-btl-num wp-btl-lt wp-btl-lt${tier}${reach ? ' reach' : ''}" data-sort="${cut.v}" data-label="${escapeHtml(lootT(key))}"
      title="${escapeHtml(`${Math.round(cut.v).toLocaleString()} · ${lootT('count', { n: cut.n })}`)}"><b>${fmtNum(cut.v)}</b><span class="wp-btl-sub">×${cut.n}</span></td>`;
}

function rowHtml({ b, l }, mine) {
  const s = stimaBattaglia(b.timing);
  const end = _scope === 'round' ? s.fineRound : s.prima;
  const region = regionName(b.regionId);
  return `
    <tr class="wp-btl-row wp-btl-lrow" data-id="${b.id}">
      <td class="wp-btl-lbattle">
        <span class="wp-btl-match">${sideHtml(b.defender, false)}<span class="wp-btl-vs">vs</span>${sideHtml(b.attacker, false)}<span class="wp-btl-type">${typeLabel(b.type)}</span></span>
        <span class="wp-btl-lmeta">${region ? `${escapeHtml(region)} · ` : ''}<a href="${GAME_BATTLE_URL}${b.id}" target="_blank" rel="noopener">${escapeHtml(lootT('openGame'))} ↗</a></span>
      </td>
      ${TIERS.map(([t, key]) => cutHtml(l.cuts[t], t, key, mine)).join('')}
      <td class="wp-btl-num wp-btl-lround" data-sort="${s.round}" data-label="${escapeHtml(lootT('colRound'))}">${s.round}<span class="wp-btl-sub">${escapeHtml(lootT('points', { pa: s.pa, pd: s.pd }))}</span></td>
      <td class="wp-btl-num wp-btl-lend" data-sort="${Math.round(end)}" data-label="${escapeHtml(lootT('colEnd'))}">${escapeHtml(fraQuanto(end))}</td>
      <td class="wp-btl-num wp-btl-lplayers" data-label="${escapeHtml(lootT('colPlayers'))}">${l.players || '—'}</td>
    </tr>`;
}

function resultHtml(data) {
  const mine = parseDamage(_myDmg);
  const wanted = (b) => b && (_tournaments || b.type !== 'tournament');
  const rows = [];
  let changed = 0;
  for (const l of data.battles) {
    const b = data.live.get(l.id);
    if (!wanted(b)) continue;
    if (_scope === 'round' && b.timing?.currentRound?._id !== l.rid) { changed += 1; continue; }
    rows.push({ b, l });
  }
  const failed = data.failed.filter(id => wanted(data.live.get(id))).length;
  // Soglia più bassa prima; senza epici in fondo, e fra loro le più combattute.
  rows.sort((x, y) => (x.l.cuts[4]?.v ?? Infinity) - (y.l.cuts[4]?.v ?? Infinity) || (y.l.top || 0) - (x.l.top || 0));
  const reach = mine == null ? 0 : rows.filter(({ l }) => TIERS.some(([t]) => l.cuts[t] && mine > l.cuts[t].v)).length;
  const notices = [
    mine != null ? `<div class="wp-btl-notice">${escapeHtml(lootT('reach', { n: reach }))}</div>` : '',
    failed ? `<div class="wp-btl-notice warn">${escapeHtml(lootT('failed', { n: failed }))}</div>` : '',
    changed ? `<div class="wp-btl-notice">${escapeHtml(lootT('changed', { n: changed }))}</div>` : '',
  ].join('');
  if (!rows.length) return `${notices}<div class="wp-btl-empty">${escapeHtml(lootT('empty'))}</div>`;
  return `${notices}
    <div class="wp-btl-tablewrap">
      <table class="wp-btl-table wp-btl-loot">
        <thead><tr>
          <th>${lootT('colBattle')}</th>
          ${TIERS.map(([t, key]) => `<th class="wp-btl-num wp-btl-lt${t}">${lootT(key)}</th>`).join('')}
          <th class="wp-btl-num">${lootT('colRound')}</th>
          <th class="wp-btl-num">${lootT('colEnd')}</th>
          <th class="wp-btl-num">${lootT('colPlayers')}</th>
        </tr></thead>
        <tbody>${rows.map(r => rowHtml(r, mine)).join('')}</tbody>
      </table>
    </div>`;
}

export function renderLoot(loadingText) {
  const hit = _cache.get(_scope);
  const chip = (id, key) => `<button type="button" class="wp-btl-chip${_scope === id ? ' active' : ''}" data-lscope="${id}" aria-pressed="${_scope === id}">${lootT(key)}</button>`;
  const time = hit && new Date(hit.data.fetchedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  let body;
  if (hit) body = resultHtml(hit.data);
  else if (_error) body = `<div class="wp-btl-empty">${escapeHtml(lootT('error'))}<br><button type="button" class="wp-btl-load wp-btl-lretry">${lootT('retry')}</button></div>`;
  else body = `<div class="wp-btl-loading">${loadingText}</div>`;
  return `
    <p class="wp-btl-lintro">${escapeHtml(lootT('intro'))}</p>
    <div class="wp-btl-toolbar">
      <div class="wp-btl-filters"><span class="wp-btl-lbl">${lootT('scope')}</span>${chip('round', 'scopeRound')}${chip('battle', 'scopeBattle')}</div>
      <label class="wp-btl-lmine"><span class="wp-btl-lbl">${lootT('myDmg')}</span>
        <input type="text" inputmode="text" autocomplete="off" class="wp-btl-search" id="wp-btl-ldmg" placeholder="${escapeHtml(lootT('myDmgPh'))}" value="${escapeHtml(_myDmg)}"></label>
      <div class="wp-btl-filters"><button type="button" class="wp-btl-chip${_tournaments ? ' active' : ''}" id="wp-btl-ltour" aria-pressed="${_tournaments}">${lootT('tournaments')}</button></div>
      ${time ? `<span class="wp-btl-meta">${escapeHtml(lootT('updated', { t: time }))}</span>` : ''}
    </div>
    <div id="wp-btl-lresult">${body}</div>
    <p class="wp-btl-foot">${escapeHtml(lootT('note'))}</p>`;
}

export function wireLoot(root, { repaint, reload }) {
  root.querySelectorAll('[data-lscope]').forEach(el => el.addEventListener('click', () => {
    if (_scope === el.dataset.lscope) return;
    _scope = el.dataset.lscope;
    _error = false;
    repaint();
    reload();
  }));
  root.querySelector('#wp-btl-ltour')?.addEventListener('click', () => { _tournaments = !_tournaments; repaint(); });
  // Si ridisegna solo il risultato: il campo tiene fuoco e cursore.
  root.querySelector('#wp-btl-ldmg')?.addEventListener('input', (e) => {
    _myDmg = e.target.value;
    const hit = _cache.get(_scope);
    const box = root.querySelector('#wp-btl-lresult');
    if (hit && box) box.innerHTML = resultHtml(hit.data);
  });
  root.querySelector('.wp-btl-lretry')?.addEventListener('click', () => { _error = false; repaint(); reload(); });
}
