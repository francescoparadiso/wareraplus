/* ══════════════════════════════════════════════════════════════════════
   AREA RISERVATA — chi si tagga quando un contratto aspetta una decisione
   ----------------------------------------------------------------------
   Fino al 27 dicembre 2026 il bot taggava TUTTI quelli che potevano
   approvare: presidente, vice, ogni ministro col diritto. Con governi da
   venti ministri voleva dire svegliare mezza nazione a ogni richiesta, e un
   tag che arriva a tutti lo legge nessuno.

   Ora lo decide il governo, dal sito (Contratti → Impostazioni) o dal bot
   (Government → Who's tagged), nazione per nazione:

     ruoli    — un gruppo intero ("i ministri della difesa"): chi ricopre la
                carica ADESSO, quindi segue le nomine da solo
     persone  — un giocatore preciso, anche se la sua carica non è scelta

   ── IL PREDEFINITO ────────────────────────────────────────────────────
   Solo i ministri della difesa. Una nazione senza riga in `tag_scelta` usa
   quello: non si scrive una riga per dirlo, così se un giorno il
   predefinito cambia, cambia per tutti quelli che non hanno scelto.

   ── LA SCELTA RESTRINGE, NON CONCEDE ──────────────────────────────────
   Si parte SEMPRE da chi può approvare (`candidati`, la stessa regola del
   bottone) e la scelta tiene una parte di quell'elenco. Mettere qui un
   giocatore non gli dà nessun potere, e uno che perde il diritto smette di
   essere taggato senza che nessuno tocchi la lista.

   ── SE NON C'È NESSUNO DA TAGGARE ─────────────────────────────────────
   Nessun ripiego silenzioso sul resto del governo: il predefinito l'ha
   chiesto chi usa lo strumento, e un tag che arriva a chi si era tolto è
   peggio di nessun tag. Però si dice: nel messaggio del bot, nel pannello e
   nelle impostazioni del sito.
   ══════════════════════════════════════════════════════════════════════ */

const express = require('express');
const { getDb, findAccountByWarUserId, audit } = require('./db');
const { calcolaEffettivi } = require('./roles');
const { TITOLI_MINISTRO, membriGoverno, haDiritto } = require('./governo');
const { governo, nomiUtenti, memo } = require('./fonti');

const RUOLI = ['president', 'vicePresident', ...TITOLI_MINISTRO];
const PREDEFINITI = ['minOfDefense'];
const MAX_PERSONE = 25;                                  // quante ne mostra un menu di Discord
const ID_VALIDO = /^[a-f0-9]{24}$/;

// ---------------------------------------------------------------------------
// Chi può approvare, adesso
// ---------------------------------------------------------------------------

/**
 * Tutti quelli che possono decidere sui contratti di questa nazione, taggabili
 * o no. Cinque minuti di memoria: ogni calcolo costa due richieste al gioco per
 * ministro. La SCELTA non è qui dentro, quindi cambiarla vale subito.
 * @returns {Promise<{warId, nome, cariche:string[], titolo:string|null, discordId:string|null}[]>}
 */
const candidati = memo(5 * 60_000, async (countryId) => {
  const gov = await governo(countryId);
  const m = new Map();                                    // warId → candidato
  for (const x of membriGoverno(gov)) {
    if (!haDiritto(gov, x.user, 'manageMercenaryContracts')) continue;
    const c = m.get(x.user) || { warId: x.user, nome: null, cariche: [], titolo: null, account: null };
    c.cariche.push(x.carica);
    c.titolo = c.titolo || x.customTitle || null;
    m.set(x.user, c);
  }
  for (const c of m.values()) c.account = findAccountByWarUserId(c.warId);

  // Le deroghe che CONCEDONO l'approvazione: il gioco non le conosce.
  const concesse = getDb().prepare(`
    SELECT DISTINCT a.* FROM role_override o JOIN account a ON a.id = o.account_id
    WHERE o.scope_type = 'country' AND o.scope_id = ? AND o.mode = 'grant' AND a.war_user_id IS NOT NULL
  `).all(countryId);
  for (const a of concesse) {
    if (!m.has(a.war_user_id)) m.set(a.war_user_id, { warId: a.war_user_id, nome: a.war_username, cariche: [], titolo: null, account: a });
  }

  const out = [];
  for (const c of m.values()) {
    if (c.account) {
      // La regola vera, quella con cui il bottone decide (deroghe e revoche
      // comprese): niente tag a chi poi si sentirebbe rispondere "non puoi".
      try {
        const e = await calcolaEffettivi(c.account, {});
        // Gioco muto: vale il diritto appena letto dal governo. Chi è qui solo
        // per deroga passa comunque, le deroghe non vengono dal gioco.
        if (!e.capacita.approvaPer.includes(countryId) && !(e.erroreGioco && c.cariche.length)) continue;
      } catch { if (!c.cariche.length) continue; }
    }
    out.push({
      warId: c.warId, nome: c.account?.war_username || c.nome, cariche: c.cariche, titolo: c.titolo,
      discordId: c.account?.discord_id || null,
    });
  }
  const nomi = await nomiUtenti(out.filter((c) => !c.nome).map((c) => c.warId));
  for (const c of out) if (!c.nome) c.nome = nomi[c.warId]?.username || nomi[c.warId]?.name || null;
  return out;
});

// ---------------------------------------------------------------------------
// La scelta della nazione
// ---------------------------------------------------------------------------

const elenco = (testo) => { try { const v = JSON.parse(testo); return Array.isArray(v) ? v : []; } catch { return []; } };

/** I destinatari scelti, o il predefinito. `persone` porta il nome com'era al
 *  momento della scelta: chi ha lasciato il governo si deve poter riconoscere
 *  per toglierlo. */
function leggiScelta(countryId) {
  const r = getDb().prepare(`
    SELECT t.*, a.war_username, a.discord_username FROM tag_scelta t
    LEFT JOIN account a ON a.id = t.updated_by WHERE t.country_id = ?
  `).get(countryId);
  if (!r) return { ruoli: [...PREDEFINITI], persone: [], predefinita: true, da: null, il: null };
  return {
    ruoli: elenco(r.ruoli), persone: elenco(r.persone), predefinita: false,
    da: r.war_username || r.discord_username || null, il: r.updated_at,
  };
}

const scelto = (scelta, c) => c.cariche.some((x) => scelta.ruoli.includes(x))
  || scelta.persone.some((p) => p.id === c.warId);

/** Per un avviso: gli id Discord da taggare, e chi è fra i destinatari ma non
 *  ha collegato il tool (per nome; quelli senza nome si contano e basta, mai
 *  un id esadecimale in un canale). */
async function destinatari(countryId) {
  const scelta = leggiScelta(countryId);
  const dentro = (await candidati(countryId)).filter((c) => scelto(scelta, c));
  const senza = dentro.filter((c) => !c.discordId);
  return {
    tag: [...new Set(dentro.map((c) => c.discordId).filter(Boolean))],
    senzaDiscord: senza.map((c) => c.nome).filter(Boolean),
    senzaNome: senza.filter((c) => !c.nome).length,
  };
}

/** Tutto quello che serve a disegnare la scelta, sul sito e sul bot. */
async function quadroTag(countryId) {
  const scelta = leggiScelta(countryId);
  const tutti = await candidati(countryId);
  const persone = tutti.map((c) => ({
    id: c.warId, nome: c.nome, cariche: c.cariche, titolo: c.titolo, discordId: c.discordId,
    taggato: Boolean(c.discordId) && scelto(scelta, c),
    scelto: scelto(scelta, c),
    singolo: scelta.persone.some((p) => p.id === c.warId),
  }));
  const ids = new Set(tutti.map((c) => c.warId));
  return {
    countryId, predefiniti: PREDEFINITI, predefinita: scelta.predefinita, da: scelta.da, il: scelta.il,
    // Un ruolo si offre se qualcuno di quella carica può approvare; quelli già
    // scelti (e il predefinito) restano comunque, per poterli togliere.
    ruoli: RUOLI.map((id) => ({
      id, scelto: scelta.ruoli.includes(id), quanti: tutti.filter((c) => c.cariche.includes(id)).length,
    })).filter((r) => r.quanti || r.scelto || PREDEFINITI.includes(r.id)),
    persone,
    // Scelti per nome che oggi non possono più approvare: non vengono taggati.
    decaduti: scelta.persone.filter((p) => !ids.has(p.id)),
  };
}

/**
 * Cambia i destinatari. `ruoli` / `persone` assenti = restano com'erano (il bot
 * ha due menu separati). Il permesso lo controlla chi chiama.
 */
async function salvaScelta(countryId, corpo, account) {
  if (corpo?.predefinito) {
    getDb().prepare('DELETE FROM tag_scelta WHERE country_id = ?').run(countryId);
    audit(account.id, 'tag.predefinito', `country:${countryId}`, null);
    return { ok: true };
  }
  const prima = leggiScelta(countryId);
  const listaOk = (v) => v === undefined || (Array.isArray(v) && v.length <= 60 && v.every((x) => typeof x === 'string'));
  if (!listaOk(corpo?.ruoli) || !listaOk(corpo?.persone)) return { codice: 400, error: 'parametri_non_validi' };

  const ruoli = corpo.ruoli === undefined ? prima.ruoli : [...new Set(corpo.ruoli)];
  if (ruoli.some((r) => !RUOLI.includes(r))) return { codice: 400, error: 'parametri_non_validi' };

  let { persone } = prima;
  if (corpo.persone !== undefined) {
    const ids = [...new Set(corpo.persone)];
    if (ids.some((id) => !ID_VALIDO.test(id)) || ids.length > MAX_PERSONE) return { codice: 400, error: 'parametri_non_validi' };
    let tutti;
    try { tutti = await candidati(countryId); } catch { return { codice: 502, error: 'gioco_non_raggiungibile' }; }
    const noti = new Map([...prima.persone.map((p) => [p.id, p.nome]), ...tutti.map((c) => [c.warId, c.nome])]);
    // Solo chi può approvare (o chi c'era già e magari è decaduto: tenerlo in
    // lista non gli dà niente, e impedire di salvare per colpa sua sì).
    if (ids.some((id) => !noti.has(id))) return { codice: 400, error: 'non_puo_approvare' };
    persone = ids.map((id) => ({ id, nome: noti.get(id) || null }));
  }
  if (!ruoli.length && !persone.length) return { codice: 400, error: 'nessun_destinatario' };

  getDb().prepare(`
    INSERT INTO tag_scelta (country_id, ruoli, persone, updated_by, updated_at) VALUES (?,?,?,?,?)
    ON CONFLICT(country_id) DO UPDATE SET ruoli = excluded.ruoli, persone = excluded.persone,
      updated_by = excluded.updated_by, updated_at = excluded.updated_at
  `).run(countryId, JSON.stringify(ruoli), JSON.stringify(persone), account.id, Date.now());
  audit(account.id, 'tag.scelta', `country:${countryId}`, { ruoli, persone: persone.map((p) => p.id) });
  return { ok: true };
}

const puoScegliere = (cap, countryId) => Boolean(cap.admin || cap.gestisceNazione?.includes(countryId));

// ---------------------------------------------------------------------------
// Rotte del sito
// ---------------------------------------------------------------------------

function buildTagRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, capacitaDi }) {
  const router = express.Router();
  router.use(requireAuth, risolviIdentita, bloccaScrittureSottoLente);

  router.get('/:countryId', async (req, res) => {
    const { countryId } = req.params;
    try {
      const cap = await capacitaDi(req.identita);
      const puo = puoScegliere(cap, countryId);
      if (!puo && !cap.approvaPer?.includes(countryId)) return res.status(403).json({ error: 'non_governi_questa_nazione' });
      const q = await quadroTag(countryId);
      // L'id Discord di un altro non serve alla pagina: basta sapere se c'è.
      res.json({ ...q, persone: q.persone.map(({ discordId, ...p }) => ({ ...p, collegato: Boolean(discordId) })), puoiModificare: puo });
    } catch (err) {
      console.warn('[tag] quadro non calcolato:', err.message);
      res.status(502).json({ error: 'gioco_non_raggiungibile' });
    }
  });

  router.post('/:countryId', async (req, res) => {
    const { countryId } = req.params;
    if (!ID_VALIDO.test(countryId)) return res.status(400).json({ error: 'parametri_non_validi' });
    let cap;
    try { cap = await capacitaDi(req.identita); } catch { return res.status(502).json({ error: 'gioco_non_raggiungibile' }); }
    if (!puoScegliere(cap, countryId)) return res.status(403).json({ error: 'non_governi_questa_nazione' });
    const r = await salvaScelta(countryId, req.body || {}, req.identita);
    if (!r.ok) return res.status(r.codice).json({ error: r.error });
    res.json({ ok: true });
  });

  return router;
}

module.exports = { buildTagRouter, candidati, destinatari, quadroTag, salvaScelta, puoScegliere };
