/* ══════════════════════════════════════════════════════════════
   NEWS — le redazioni: i giornali dei giocatori
   ------------------------------------------------------------------
   Un giornale è un gruppo di giocatori registrati nel tool che si passano
   le bozze. I permessi li decide il server (server/plusApi/giornali.js):
   qui si mostrano solo i bottoni che avrebbero effetto.

   L'edicola in fondo è pubblica: i giornali che lo vogliono e gli ultimi
   articoli usciti davvero nel gioco, non le bozze.
   ══════════════════════════════════════════════════════════════ */

import '../styles/newsWrite.css';
import { state } from '../diplomacy/state.js';
import { getLang } from '../shared/i18n.js';
import { updateBackParams } from '../app/backNav.js';
import { showToast } from '../diplomacy/utils.js';
import { lingua, nT, ORDINE } from './i18n.js';
import { erroreT, wT } from './i18nWrite.js';
import { bandiera, dopo, esc, fa, nomeNazione, ICO } from './util.js';
import { chiediSi, chiedi, chiudiPop, finestrella } from './editor.js';
import { chiSono, entraConDiscord, plus } from './drafts.js';
import { httpsUrl } from './sanitize.js';

const RUOLI = ['direttore', 'redattore', 'autore', 'lettore'];
let host = null; let ctx = null; let me = null; let perche = null; let edicola = null; let bozze = []; let aperto = null; let timer = 0; let n = 0;

const male = (err) => showToast(erroreT(err), 'error');
const tinta = (g) => (/^#[0-9a-f]{6}$/i.test(g.colore || '') ? ` style="--g:${g.colore}"` : '');
const logo = (g) => (httpsUrl(g.logo) ? `<img class="wp-rm-logo" src="${esc(httpsUrl(g.logo))}" alt="" referrerpolicy="no-referrer" loading="lazy" onerror="this.remove()">` : '');

export async function initRoomsTab(el, c) {
  host = el; ctx = c;
  if (c.giornale) aperto = Number(c.giornale) || null;
  clearInterval(timer);
  timer = setInterval(() => { if (host.isConnected && !host.hidden && host.offsetParent && !document.hidden && aperto && !host.querySelector('form.aperto')) caricaBozze(); }, 12_000);
  const io = ++n;
  const [io_, ed] = await Promise.all([chiSono(), plus('').catch(() => null)]);
  if (io !== n) return;
  ({ me, perche } = io_); edicola = ed ? ed.giornali || [] : null;
  if (aperto && !me?.giornali.some((g) => g.id === aperto)) aperto = null;
  await caricaBozze({ disegna: false });
  disegna();
}
export const ritraduciRedazioni = () => { if (host?.isConnected) disegna(); };

async function caricaBozze({ disegna: d = true } = {}) {
  if (!aperto) { bozze = []; return; }
  const g = aperto;
  try { const r = await plus(`/bozze?giornale=${g}`); if (g !== aperto) return; const uguali = JSON.stringify(r.bozze) === JSON.stringify(bozze); bozze = r.bozze; if (d && !uguali) elencoBozze(); } catch (err) { if (d === false) male(err); }
}

function disegna() {
  const g = me?.giornali.find((x) => x.id === aperto);
  updateBackParams('news', { tab: 'rooms', paper: g ? String(g.id) : null });
  host.innerHTML = `<div class="wp-rm">
    ${g ? '' : `<div class="wp-rm-apre"><div><p class="wp-rm-intro">${esc(wT('roomsIntro'))}</p>`}
    ${perche === 'login' ? `<p><button type="button" class="wp-nw-btn primary" data-a="login">${esc(wT('login'))}</button></p>`
    : perche === 'personaggio' ? `<p class="wp-nw-warn">${esc(wT('needVerify'))} <button type="button" class="wp-nw-link" data-a="privata">${esc(wT('goPrivate'))}</button></p>`
      : perche ? `<p class="wp-nw-warn">${esc(wT('noApi'))}</p>` : ''}
    ${g ? '' : `</div><ul>${wT('rolesHint').split(/(?<=[.।])\s+/).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`}
    ${me?.inviti.length ? `<section class="wp-rm-inv">${me.inviti.map((i) => `<p${tinta(i)}><span>${esc(wT('inviteFrom', { a: i.da || '—', b: i.nome, r: wT(`r_${i.ruolo}`) }))}</span><button type="button" class="wp-nw-btn primary" data-inv="${i.id}" data-si="1">${esc(wT('accept'))}</button><button type="button" class="wp-nw-btn" data-inv="${i.id}">${esc(wT('refuse'))}</button></p>`).join('')}</section>` : ''}
    ${me && !g ? `<section><div class="wp-rm-h"><h2>${esc(wT('myPapers'))}</h2><button type="button" class="wp-nw-btn${me.giornali.length ? '' : ' primary'}" data-a="crea">${esc(wT('create'))}</button></div><div class="wp-rm-form"></div>
      <div class="wp-rm-list">${me.giornali.map((x) => `<button type="button" class="wp-rm-card" data-g="${x.id}"${tinta(x)}>${logo(x)}<b dir="auto">${esc(x.nome)}</b>${x.motto ? `<i dir="auto">${esc(x.motto)}</i>` : ''}<small>${esc(wT(`r_${x.ruolo}`))} · ${esc(wT('membersN', { n: x.membri.filter((m) => m.stato === 'attivo').length }))} · ${esc(wT('drafts'))}: ${x.bozze}</small></button>`).join('')}</div></section>` : ''}
    ${g ? stanza(g) : ''}
    ${g ? '' : `<section><div class="wp-rm-h"><h2>${esc(wT('newsstand'))}</h2></div>${edicola?.length ? `<div class="wp-rm-stand">${edicola.map(banco).join('')}</div>` : `<p class="wp-nw-dim">${esc(wT(edicola ? 'standEmpty' : 'noApi'))}</p>`}</section>`}
  </div>`;
  if (g) elencoBozze();
  collega(g);
}

const banco = (g) => `<article class="wp-rm-paper"${tinta(g)}>${logo(g)}<h3 class="wp-rm-nome" dir="auto">${esc(g.nome)}</h3>${g.motto ? `<p class="wp-rm-motto" dir="auto">${esc(g.motto)}</p>` : ''}
  <p class="wp-nw-dim">${g.countryId ? `${bandiera(g.countryId)}${esc(nomeNazione(g.countryId))} · ` : ''}${g.lingua ? `${esc(lingua(g.lingua))} · ` : ''}${esc(wT('membersN', { n: g.membri }))}</p>
  ${g.articoli.length ? `<ul class="wp-pp-ul">${g.articoli.map((a) => `<li class="wp-pp-li"><button type="button" class="wp-pp-ent" data-art="${esc(a.articleId)}" dir="auto">${esc(a.titolo || wT('untitled'))}</button><time>${esc(fa(a.at))}</time></li>`).join('')}</ul>` : ''}</article>`;

function stanza(g) {
  const dirige = g.ruolo === 'direttore'; const invita = dirige || g.ruolo === 'redattore';
  return `<section class="wp-rm-room"${tinta(g)}>
    <button type="button" class="wp-nw-link" data-a="indietro">← ${esc(wT('myPapers'))}</button>
    <header class="wp-rm-mast">${logo(g)}<div><h2 dir="auto">${esc(g.nome)}</h2>${g.motto ? `<p dir="auto">${esc(g.motto)}</p>` : ''}</div>
      <span>${g.ruolo !== 'lettore' ? `<button type="button" class="wp-nw-btn primary" data-a="bozza">${esc(wT('newDraft'))}</button>` : ''}${dirige ? `<button type="button" class="wp-nw-btn" data-a="imposta">${esc(wT('settings'))}</button>` : ''}</span></header>
    <div class="wp-rm-form"></div>
    <div class="wp-rm-cols"><div><h6>${esc(wT('shared'))}</h6><div class="wp-rm-bozze"></div></div>
    <div><h6>${esc(wT('members'))}</h6><ul class="wp-rm-mem">${g.membri.map((m) => `<li><span dir="auto">${esc(m.nome)}${m.stato === 'invitato' ? ` <small>${esc(wT('pending'))}</small>` : ''}</span>
      ${dirige && !m.io ? `<select data-ruolo="${m.id}" aria-label="${esc(m.nome)}">${RUOLI.map((r) => `<option value="${r}"${r === m.ruolo ? ' selected' : ''}>${esc(wT(`r_${r}`))}</option>`).join('')}</select><button type="button" data-via="${m.id}" aria-label="${esc(wT('remove'))}" title="${esc(wT('remove'))}">×</button>` : `<small>${esc(wT(`r_${m.ruolo}`))}</small>`}</li>`).join('')}</ul>
      ${invita ? `<button type="button" class="wp-nw-btn" data-a="invita">${esc(wT('addMember'))}</button>` : ''}
      <p class="wp-nw-dim">${esc(wT('rolesHint'))}</p>
      <button type="button" class="wp-nw-link" data-a="esci">${esc(wT('leave'))}</button></div></div></section>`;
}

function elencoBozze() {
  const el = host.querySelector('.wp-rm-bozze'); if (!el) return;
  const riga = (b) => `<li><button type="button" data-b="${b.id}"><b dir="auto">${esc(b.titolo || wT('untitled'))}</b><small><span class="wp-rm-st ${b.stato}">${esc(wT(`st_${b.stato}`))}</span> ${b.scrive ? `<em>${esc(wT('writing', { n: b.scrive }))}</em>` : esc(wT('lastBy', { n: b.aggiornatoDa || b.autore || '—', t: fa(b.aggiornato) }))}${b.commenti ? ` · ${ICO.commenti} ${b.commenti}` : ''}</small></button></li>`;
  const vive = bozze.filter((b) => b.stato !== 'pubblicato'); const uscite = bozze.filter((b) => b.stato === 'pubblicato' && b.articleId);
  el.innerHTML = `${vive.length ? `<ul class="wp-rm-ul">${vive.map(riga).join('')}</ul>` : `<p class="wp-nw-dim">${esc(wT('noDrafts'))}</p>`}
    ${uscite.length ? `<h6>${esc(wT('out'))}</h6><ul class="wp-pp-ul">${uscite.map((b) => `<li class="wp-pp-li"><button type="button" class="wp-pp-ent" data-art="${esc(b.articleId)}" dir="auto">${esc(b.titolo || wT('untitled'))}</button><time>${esc(fa(b.pubblicatoIl))}</time></li>`).join('')}</ul>` : ''}`;
}

function modulo(g = null) {
  const el = host.querySelector('.wp-rm-form');
  if (el.firstChild) { el.replaceChildren(); return; }
  const v = g || { nome: '', motto: '', logo: '', colore: '#c0392b', lingua: getLang(), countryId: '', pubblico: true };
  const naz = [...(state.nazioniGlobal || [])].sort((a, b) => a.name.localeCompare(b.name));
  const o = (x, t, on) => `<option value="${esc(x)}"${on ? ' selected' : ''}>${esc(t)}</option>`;
  el.innerHTML = `<form class="aperto"><label>${esc(wT('fName'))}<input class="wp-nw-in" name="nome" maxlength="60" required minlength="2" value="${esc(v.nome)}"></label><label>${esc(wT('fMotto'))}<input class="wp-nw-in" name="motto" maxlength="140" value="${esc(v.motto || '')}"></label>
    <label>${esc(wT('fLogo'))}<input class="wp-nw-in" name="logo" maxlength="500" value="${esc(v.logo || '')}"></label>
    <div class="wp-rm-row"><label>${esc(wT('fColor'))}<input type="color" name="colore" value="${esc(v.colore || '#c0392b')}"></label>
      <label>${esc(nT('fLang'))}<select class="wp-nw-in" name="lingua">${o('', '—', !v.lingua)}${[...new Set([...ORDINE, v.lingua].filter(Boolean))].map((l) => o(l, lingua(l), l === v.lingua)).join('')}</select></label>
      <label>${esc(nT('fNation'))}<select class="wp-nw-in" name="countryId">${o('', '—', !v.countryId)}${naz.map((x) => o(x._id, x.name, x._id === v.countryId)).join('')}</select></label></div>
    <label class="wp-nw-switch"><input type="checkbox" name="pubblico"${v.pubblico ? ' checked' : ''}><i></i>${esc(wT('fPublic'))}</label>
    <output class="wp-nw-dim" role="alert"></output>
    <div class="wp-rm-row"><button class="wp-nw-btn primary">${esc(wT(g ? 'save' : 'create'))}</button><button type="button" class="wp-nw-btn" data-a="annulla">${esc(wT('cancel'))}</button>${g ? `<button type="button" class="wp-nw-btn danger" data-a="chiudi">${esc(wT('closePaper'))}</button>` : ''}</div></form>`;
  const f = el.firstChild; f.nome.focus();
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const d = Object.fromEntries(['nome', 'motto', 'logo', 'colore', 'lingua', 'countryId'].map((k) => [k, f[k].value.trim()])); d.pubblico = f.pubblico.checked;
    try { const r = await plus(g ? `/${g.id}` : '/', d); me = r; if (r.creato) { aperto = r.creato; bozze = []; } edicola = (await plus('').catch(() => null))?.giornali || edicola; disegna(); } catch (err) { f.querySelector('output').textContent = erroreT(err); }
  });
  f.querySelector('[data-a=annulla]').addEventListener('click', () => el.replaceChildren());
  f.querySelector('[data-a=chiudi]')?.addEventListener('click', (e) => chiedi(e.currentTarget, { testo: wT('closeQ', { n: g.nome }), ph: wT('fName'), azione: wT('closePaper'), prova: async (v2) => {
    try { me = await plus(`/${g.id}/remove`, { conferma: v2 }); } catch (err) { return erroreT(err); }
    aperto = null; edicola = (await plus('').catch(() => null))?.giornali || edicola; disegna(); return true;
  } }));
}

function invita(btn, g) {
  finestrella(btn, (el) => {
    const ruoli = g.ruolo === 'direttore' ? RUOLI : ['autore', 'lettore'];
    el.innerHTML = `<p class="wp-nw-dim">${esc(wT('addHint'))}</p><select class="wp-nw-in" aria-label="${esc(wT('members'))}">${ruoli.map((r) => `<option value="${r}"${r === 'autore' ? ' selected' : ''}>${esc(wT(`r_${r}`))}</option>`).join('')}</select><input class="wp-nw-in" type="search" placeholder="${esc(wT('addMember'))}" aria-label="${esc(wT('addMember'))}"><div class="wp-ed-res"></div><output class="wp-nw-dim" role="alert"></output>`;
    const res = el.querySelector('.wp-ed-res'); let k = 0;
    el.querySelector('input').addEventListener('input', dopo(async (e) => {
      const io = ++k; const q = e.target.value.trim();
      const l = q.length < 2 ? null : (await plus(`/giocatori?q=${encodeURIComponent(q)}`).catch(() => ({ giocatori: [] }))).giocatori;
      if (io === k) res.innerHTML = !l ? '' : l.map((x) => `<button type="button" data-u="${esc(x.warUserId)}">@ <b>${esc(x.nome)}</b></button>`).join('') || `<p class="wp-nw-dim">${esc(wT('nothing'))}</p>`;
    }, 250));
    res.addEventListener('click', async (e) => {
      const u = e.target.closest('[data-u]')?.dataset.u; if (!u) return;
      try { me = await plus(`/${g.id}/membri`, { warUserId: u, ruolo: el.querySelector('select').value }); chiudiPop(); disegna(); } catch (err) { el.querySelector('output').textContent = erroreT(err); }
    });
  }, 'wp-ed-cerca');
}

function collega(g) {
  const b = (k, fn) => host.querySelector(`[data-a="${k}"]`)?.addEventListener('click', (e) => fn(e.currentTarget));
  b('login', () => entraConDiscord('rooms'));
  b('privata', async () => { (await import('../app/newsOverlay.js')).closeNewsView(); (await import('../app/privateOverlay.js')).openPrivateView(); });
  b('crea', () => modulo()); b('imposta', () => modulo(g)); b('invita', (x) => invita(x, g));
  b('indietro', () => { aperto = null; disegna(); });
  b('bozza', async (x) => { x.disabled = true; try { const { bozza } = await plus('/bozze', { giornaleId: g.id, titolo: '', html: '', lingua: g.lingua || getLang(), categoria: 'news' }); ctx.vai('write', { draft: String(bozza.id) }); } catch (err) { male(err); x.disabled = false; } });
  b('esci', (x) => chiediSi(x, wT('leaveQ', { n: g.nome }), wT('leave'), () => membro(g.membri.find((m) => m.io).id, { rimuovi: true })));
  const membro = async (id, body) => { try { me = await plus(`/${g.id}/membri/${id}`, body); if (!me.giornali.some((x) => x.id === g.id)) aperto = null; } catch (err) { male(err); } disegna(); };
  for (const s of host.querySelectorAll('[data-ruolo]')) s.addEventListener('change', () => membro(s.dataset.ruolo, { ruolo: s.value }));
  for (const x of host.querySelectorAll('[data-via]')) x.addEventListener('click', () => chiediSi(x, `${wT('remove')}: ${g.membri.find((m) => String(m.id) === x.dataset.via).nome}?`, wT('remove'), () => membro(x.dataset.via, { rimuovi: true })));
  for (const x of host.querySelectorAll('[data-inv]')) x.addEventListener('click', async () => { x.disabled = true; try { me = await plus(`/${x.dataset.inv}/invito`, { accetta: x.dataset.si === '1' }); if (x.dataset.si) { aperto = Number(x.dataset.inv); await caricaBozze({ disegna: false }); } } catch (err) { male(err); } disegna(); });
  for (const x of host.querySelectorAll('[data-g]')) x.addEventListener('click', async () => { aperto = Number(x.dataset.g); bozze = []; await caricaBozze({ disegna: false }); disegna(); });
  host.firstElementChild.addEventListener('click', (e) => {
    const a = e.target.closest('[data-art]'); if (a) ctx.onOpen(a.dataset.art);
    const z = e.target.closest('[data-b]'); if (z) ctx.vai('write', { draft: z.dataset.b });
  });
}
