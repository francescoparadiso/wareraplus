/* ══════════════════════════════════════════════════════════════════════
   GIORNALI — redazioni di giocatori e bozze condivise
   ----------------------------------------------------------------------
   Richiesta dell'utente (2026-12-26): creare dei giornali, aggiungerci
   giocatori registrati nel tool e passarsi le bozze degli articoli. È il
   lato server di News → Scrivi e News → Giornali (src/news/).

   ── CHI PUÒ COSA ──────────────────────────────────────────────────────
     direttore  tutto: nome del giornale, membri, ruoli, chiusura
     redattore  invita, scrive ogni bozza, la dichiara «pronta»
     autore     crea bozze, scrive le sue e quelle aperte a tutti
     lettore    legge e commenta
   Un giornale ha sempre almeno un direttore: l'ultimo non può uscire né
   retrocedersi, può nominarne un altro o chiudere il giornale.

   ── SI ENTRA DICENDO SÌ ───────────────────────────────────────────────
   Aggiungere una persona crea un INVITO: finché non lo accetta non vede le
   bozze e non compare fra i membri. Si invitano solo account con il
   personaggio collegato, e la ricerca dà solo il nome di gioco.

   ── UNO SCRIVE, GLI ALTRI VEDONO ──────────────────────────────────────
   Due persone sulla stessa bozza si risolvono in due strati:
     1. il BLOCCO: chi scrive lo prende e lo rinnova (LOCK_MS). Gli altri
        vedono chi sta scrivendo e il testo che si aggiorna. Scade da sé se
        si chiude la scheda; un redattore può prenderlo comunque;
     2. la REVISIONE: ogni salvataggio dice da quale `rev` parte. Se nel
        frattempo è cambiata il server risponde 409 con la versione nuova e
        non scrive niente. È questo che protegge il testo; il blocco serve
        solo a non arrivarci.
   Niente scrittura a quattro mani nello stesso paragrafo: vorrebbe un
   canale aperto per ogni lettore su una macchina da 954 MB.

   ── L'HTML È DI TERZI ─────────────────────────────────────────────────
   Il testo si salva com'è arrivato e NON è sicuro da mettere in pagina: chi
   lo mostra passa da src/news/sanitize.js o dallo schema dell'editor.

   ── NIENTE LENTE ──────────────────────────────────────────────────────
   L'amministratore non può guardare le bozze con gli occhi di un altro
   (`?asAccount=` risponde 403): sono testi privati, non permessi da
   verificare.
   ══════════════════════════════════════════════════════════════════════ */

const express = require('express');
const { getDb, audit } = require('./db');
const { trpcGet } = require('./wareraApi');

const RUOLI = ['direttore', 'redattore', 'autore', 'lettore'];
const STATI = ['idea', 'bozza', 'revisione', 'pronto', 'pubblicato'];
const LOCK_MS = 45_000;
const VERSIONE_OGNI_MS = 5 * 60_000;
const MAX = { giornaliPropri: 5, membri: 60, bozzeGiornale: 500, bozzePersonali: 100, versioni: 40, commenti: 300, html: 400_000 };
const ID_RE = /^[0-9a-f]{24}$/i;

class Rifiuto extends Error {
  constructor(codice, stato = 400, dati = null) { super(codice); this.codice = codice; this.stato = stato; this.dati = dati; }
}

const una = (sql, ...a) => getDb().prepare(sql).get(...a) || null;
const tante = (sql, ...a) => getDb().prepare(sql).all(...a);
const fai = (sql, ...a) => getDb().prepare(sql).run(...a);
function tx(fn) {
  getDb().exec('BEGIN IMMEDIATE');
  try { const r = fn(); getDb().exec('COMMIT'); return r; } catch (err) { getDb().exec('ROLLBACK'); throw err; }
}

// ── Pulizia di quello che arriva ───────────────────────────────────────
const breve = (v, max) => { const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : ''; return s || null; };
const lungo = (v, max) => { const s = typeof v === 'string' ? v.trim().slice(0, max) : ''; return s || null; };
const idNum = (v) => { const n = Number(v); if (!Number.isInteger(n) || n < 1) throw new Rifiuto('id_non_valido', 404); return n; };
const lingua = (v) => (/^[a-z]{2}(-[A-Za-z]{2,8}){0,2}$/.test(v || '') ? v : null);
const categoria = (v) => (/^[a-zA-Z]{2,24}$/.test(v || '') ? v : null);
function immagine(v) {
  if (!v) return null;
  let u;
  try { u = new URL(String(v).trim()); } catch { throw new Rifiuto('logo_non_valido'); }
  if (u.protocol !== 'https:' || u.href.length > 500) throw new Rifiuto('logo_non_valido');
  return u.href;
}

function campiGiornale(b = {}) {
  const nome = breve(b.nome, 60);
  if (!nome || nome.length < 2) throw new Rifiuto('nome_mancante');
  return {
    nome, motto: breve(b.motto, 140), logo: immagine(b.logo),
    colore: /^#[0-9a-f]{6}$/i.test(b.colore || '') ? b.colore : null,
    lingua: lingua(b.lingua), country: ID_RE.test(b.countryId || '') ? b.countryId : null,
    pubblico: b.pubblico === false ? 0 : 1,
  };
}

// ── Permessi ───────────────────────────────────────────────────────────
const membro = (gid, aid) => una('SELECT * FROM giornale_membro WHERE giornale_id = ? AND account_id = ?', gid, aid);

function attivo(gid, aid, ruoli = RUOLI) {
  const m = membro(gid, aid);
  // Lo stesso 404 per «non esiste» e «non sei dei nostri»: chi prova gli id a caso non impara niente.
  if (!m || m.stato !== 'attivo') throw new Rifiuto('giornale_sconosciuto', 404);
  if (!ruoli.includes(m.ruolo)) throw new Rifiuto('ruolo_insufficiente', 403);
  return m;
}

/** La bozza e cosa ci può fare chi guarda. */
function apri(id, aid) {
  const b = una('SELECT * FROM bozza WHERE id = ?', idNum(id));
  if (!b) throw new Rifiuto('bozza_sconosciuta', 404);
  const mia = b.author_id === aid;
  if (!b.giornale_id) {
    if (!mia) throw new Rifiuto('bozza_sconosciuta', 404);
    return { b, scrive: true, dirige: true, commenta: true };
  }
  const m = membro(b.giornale_id, aid);
  if (!m || m.stato !== 'attivo') throw new Rifiuto('bozza_sconosciuta', 404);
  const dirige = m.ruolo === 'direttore' || m.ruolo === 'redattore';
  return { b, dirige, commenta: true, ruolo: m.ruolo, scrive: dirige || (m.ruolo === 'autore' && (mia || !b.chiusa)) };
}

const direttori = (gid) => una("SELECT count(*) AS n FROM giornale_membro WHERE giornale_id = ? AND ruolo = 'direttore' AND stato = 'attivo'", gid).n;

// ── Forme esposte ──────────────────────────────────────────────────────
const NOME = "coalesce(a.war_username, a.discord_username)";
const formaGiornale = (g) => ({ id: g.id, nome: g.nome, motto: g.motto, logo: g.logo, colore: g.colore, lingua: g.lingua, countryId: g.country_id, pubblico: Boolean(g.pubblico), creato: g.created_at });
const membri = (gid) => tante(`SELECT m.account_id AS id, m.ruolo, m.stato, m.at, ${NOME} AS nome, a.war_user_id AS warUserId
  FROM giornale_membro m JOIN account a ON a.id = m.account_id WHERE m.giornale_id = ?
  ORDER BY CASE m.ruolo WHEN 'direttore' THEN 0 WHEN 'redattore' THEN 1 WHEN 'autore' THEN 2 ELSE 3 END, m.at`, gid);

const RIGA_BOZZA = `SELECT b.id, b.giornale_id AS giornaleId, b.titolo, b.lingua, b.categoria, b.stato, b.chiusa, b.rev, b.article_id AS articleId,
  b.published_at AS pubblicatoIl, b.created_at AS creato, b.updated_at AS aggiornato, length(b.html) AS peso, b.author_id AS autoreId,
  (SELECT ${NOME} FROM account a WHERE a.id = b.author_id) AS autore,
  (SELECT ${NOME} FROM account a WHERE a.id = b.updated_by) AS aggiornatoDa,
  (SELECT count(*) FROM bozza_commento c WHERE c.bozza_id = b.id AND c.risolto = 0) AS commenti,
  CASE WHEN b.lock_until > ? THEN (SELECT ${NOME} FROM account a WHERE a.id = b.lock_by) END AS scrive`;

const elencoBozze = (gid, aid) => (gid
  ? tante(`${RIGA_BOZZA} FROM bozza b WHERE b.giornale_id = ? ORDER BY b.updated_at DESC`, Date.now(), gid)
  : tante(`${RIGA_BOZZA} FROM bozza b WHERE b.giornale_id IS NULL AND b.author_id = ? ORDER BY b.updated_at DESC`, Date.now(), aid)
).map((r) => ({ ...r, chiusa: Boolean(r.chiusa), mia: r.autoreId === aid, autoreId: undefined }));

function blocco(b, aid) {
  if (!b.lock_by || !(b.lock_until > Date.now())) return null;
  const a = una(`SELECT ${NOME} AS nome FROM account a WHERE a.id = ?`, b.lock_by);
  return { mio: b.lock_by === aid, nome: a?.nome || null, fino: b.lock_until };
}

const commentiDi = (id, aid) => tante(`SELECT c.id, c.testo, c.risolto, c.at, c.by_id, ${NOME} AS nome
  FROM bozza_commento c LEFT JOIN account a ON a.id = c.by_id WHERE c.bozza_id = ? ORDER BY c.at`, id)
  .map((c) => ({ id: c.id, testo: c.testo, risolto: Boolean(c.risolto), at: c.at, nome: c.nome, mio: c.by_id === aid }));

function formaBozza({ b, scrive, dirige }, aid) {
  const riga = una(`${RIGA_BOZZA} FROM bozza b WHERE b.id = ?`, Date.now(), b.id);
  return {
    ...riga, autoreId: undefined, chiusa: Boolean(riga.chiusa), mia: b.author_id === aid, html: b.html,
    puoi: { scrivere: scrive, dirigere: dirige, eliminare: b.author_id === aid || dirige },
    blocco: blocco(b, aid), commenti: commentiDi(b.id, aid),
    versioni: tante(`SELECT v.rev, v.titolo, v.at, length(v.html) AS peso, ${NOME} AS nome FROM bozza_versione v LEFT JOIN account a ON a.id = v.by_id WHERE v.bozza_id = ? ORDER BY v.rev DESC`, b.id),
  };
}

function quadro(aid) {
  const righe = tante(`SELECT g.*, m.ruolo, m.stato AS mio_stato, (SELECT ${NOME} FROM account a WHERE a.id = m.invited_by) AS da
    FROM giornale_membro m JOIN giornale g ON g.id = m.giornale_id WHERE m.account_id = ? ORDER BY g.nome COLLATE NOCASE`, aid);
  return {
    giornali: righe.filter((g) => g.mio_stato === 'attivo').map((g) => ({
      ...formaGiornale(g), ruolo: g.ruolo, membri: membri(g.id).map((m) => ({ ...m, io: m.id === aid })),
      bozze: una("SELECT count(*) AS n FROM bozza WHERE giornale_id = ? AND stato <> 'pubblicato'", g.id).n,
      pubblicati: una("SELECT count(*) AS n FROM bozza WHERE giornale_id = ? AND stato = 'pubblicato'", g.id).n,
    })),
    inviti: righe.filter((g) => g.mio_stato === 'invitato').map((g) => ({ ...formaGiornale(g), ruolo: g.ruolo, da: g.da })),
    personali: una('SELECT count(*) AS n FROM bozza WHERE giornale_id IS NULL AND author_id = ?', aid).n,
  };
}

const usciti = (gid, n) => tante(`SELECT b.article_id AS articleId, b.titolo, b.lingua, b.published_at AS at,
  (SELECT ${NOME} FROM account a WHERE a.id = b.author_id) AS autore
  FROM bozza b WHERE b.giornale_id = ? AND b.stato = 'pubblicato' AND b.article_id IS NOT NULL ORDER BY b.published_at DESC LIMIT ?`, gid, n);

// ── Scritture sulle bozze ──────────────────────────────────────────────
function testoBozza(body) {
  const html = typeof body.html === 'string' ? body.html : '';
  if (html.length > MAX.html) throw new Rifiuto('testo_troppo_lungo');
  return { titolo: breve(body.titolo, 200) || '', html, lingua: lingua(body.lingua), categoria: categoria(body.categoria) };
}

function conta(gid, aid) {
  const n = gid ? una('SELECT count(*) AS n FROM bozza WHERE giornale_id = ?', gid).n : una('SELECT count(*) AS n FROM bozza WHERE giornale_id IS NULL AND author_id = ?', aid).n;
  if (n >= (gid ? MAX.bozzeGiornale : MAX.bozzePersonali)) throw new Rifiuto('troppe_bozze');
}

/** La versione che si sta per sostituire, se è di un altro o ha più di cinque minuti. */
function conservaVersione(b, chi) {
  const ultima = una('SELECT at, by_id FROM bozza_versione WHERE bozza_id = ? ORDER BY rev DESC LIMIT 1', b.id);
  const cambiaMano = b.updated_by !== chi;
  if (!b.html || (ultima && !cambiaMano && Date.now() - ultima.at < VERSIONE_OGNI_MS)) return;
  fai('INSERT OR IGNORE INTO bozza_versione (bozza_id, rev, titolo, html, by_id, at) VALUES (?, ?, ?, ?, ?, ?)', b.id, b.rev, b.titolo, b.html, b.updated_by, Date.now());
  fai('DELETE FROM bozza_versione WHERE bozza_id = ? AND rev NOT IN (SELECT rev FROM bozza_versione WHERE bozza_id = ? ORDER BY rev DESC LIMIT ?)', b.id, b.id, MAX.versioni);
}

function buildGiornaliRouter({ requireAuth }) {
  const router = express.Router();
  const gestisci = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (err) {
      if (err instanceof Rifiuto) return res.status(err.stato).json({ error: err.codice, ...(err.dati || {}) });
      console.error('[giornali] errore:', err.message);
      res.status(500).json({ error: 'errore_server' });
    }
  };

  // ── Edicola: pubblica ───────────────────────────────────────────────
  router.get('/', gestisci((req, res) => {
    const righe = tante(`SELECT g.*, (SELECT count(*) FROM giornale_membro m WHERE m.giornale_id = g.id AND m.stato = 'attivo') AS n,
        (SELECT max(published_at) FROM bozza b WHERE b.giornale_id = g.id AND b.stato = 'pubblicato') AS ultimo
      FROM giornale g WHERE g.pubblico = 1 ORDER BY ultimo DESC NULLS LAST, g.created_at DESC LIMIT 200`);
    res.json({ giornali: righe.map((g) => ({ ...formaGiornale(g), membri: g.n, ultimo: g.ultimo, articoli: usciti(g.id, 4) })) });
  }));

  router.get('/:id/pubblico', gestisci((req, res) => {
    const g = una('SELECT * FROM giornale WHERE id = ? AND pubblico = 1', idNum(req.params.id));
    if (!g) throw new Rifiuto('giornale_sconosciuto', 404);
    res.json({ ...formaGiornale(g), articoli: usciti(g.id, 60),
      membri: membri(g.id).filter((m) => m.stato === 'attivo' && m.ruolo !== 'lettore').map(({ nome, ruolo, warUserId }) => ({ nome, ruolo, warUserId })) });
  }));

  // ── Da qui in poi: Discord con il personaggio collegato ─────────────
  router.use(requireAuth, (req, res, next) => {
    if (req.query.asAccount) return res.status(403).json({ error: 'lente_non_disponibile' });
    if (!req.account.war_user_id) return res.status(403).json({ error: 'non_verificato' });
    next();
  });

  router.get('/me', gestisci((req, res) => res.json(quadro(req.account.id))));

  /** Chi si può invitare: solo account collegati, solo il nome di gioco. */
  router.get('/giocatori', gestisci((req, res) => {
    const t = breve(req.query.q, 40);
    if (!t || t.length < 2) return res.json({ giocatori: [] });
    const like = t.replace(/[\\%_]/g, '\\$&');
    res.json({ giocatori: tante(`SELECT war_user_id AS warUserId, war_username AS nome FROM account
      WHERE war_user_id IS NOT NULL AND id <> ? AND war_username LIKE ? ESCAPE '\\'
      ORDER BY (war_username LIKE ? ESCAPE '\\') DESC, length(war_username) LIMIT 10`, req.account.id, `%${like}%`, `${like}%`) });
  }));

  // ── Bozze ───────────────────────────────────────────────────────────
  router.get('/bozze', gestisci((req, res) => {
    const gid = req.query.giornale ? idNum(req.query.giornale) : null;
    if (gid) attivo(gid, req.account.id);
    res.json({ bozze: elencoBozze(gid, req.account.id) });
  }));

  router.post('/bozze', gestisci((req, res) => {
    const aid = req.account.id;
    const gid = req.body?.giornaleId ? idNum(req.body.giornaleId) : null;
    if (gid) attivo(gid, aid, ['direttore', 'redattore', 'autore']);
    conta(gid, aid);
    const t = testoBozza(req.body || {});
    const ora = Date.now();
    const r = fai(`INSERT INTO bozza (giornale_id, author_id, titolo, html, lingua, categoria, updated_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, gid, aid, t.titolo, t.html, t.lingua, t.categoria, aid, ora, ora);
    res.json({ bozza: formaBozza(apri(r.lastInsertRowid, aid), aid) });
  }));

  router.get('/bozze/:id', gestisci((req, res) => {
    res.json({ bozza: formaBozza(apri(req.params.id, req.account.id), req.account.id) });
  }));

  /** Cosa è cambiato da `rev`: lo chiede ogni pochi secondi chi guarda. */
  router.get('/bozze/:id/vivo', gestisci((req, res) => {
    const { b } = apri(req.params.id, req.account.id);
    const nuova = b.rev !== Number(req.query.rev);
    res.json({ rev: b.rev, stato: b.stato, blocco: blocco(b, req.account.id), commenti: commentiDi(b.id, req.account.id), ...(nuova ? { titolo: b.titolo, html: b.html } : {}) });
  }));

  router.post('/bozze/:id', gestisci((req, res) => {
    const aid = req.account.id;
    const x = apri(req.params.id, aid);
    if (!x.scrive) throw new Rifiuto('ruolo_insufficiente', 403);
    const body = req.body || {};
    const t = testoBozza(body);
    const rev = tx(() => {
      const b = una('SELECT * FROM bozza WHERE id = ?', x.b.id);
      if (Number(body.rev) !== b.rev) throw new Rifiuto('conflitto', 409, { bozza: formaBozza({ ...x, b }, aid) });
      const l = blocco(b, aid);
      if (l && !l.mio) throw new Rifiuto('sta_scrivendo_un_altro', 409, { blocco: l });
      if (b.titolo === t.titolo && b.html === t.html && b.lingua === t.lingua && b.categoria === t.categoria) return b.rev;
      conservaVersione(b, aid);
      fai('UPDATE bozza SET titolo = ?, html = ?, lingua = ?, categoria = ?, rev = rev + 1, updated_by = ?, updated_at = ?, lock_by = ?, lock_until = ? WHERE id = ?',
        t.titolo, t.html, t.lingua, t.categoria, aid, Date.now(), aid, Date.now() + LOCK_MS, b.id);
      return b.rev + 1;
    });
    res.json({ rev, at: Date.now() });
  }));

  router.post('/bozze/:id/blocco', gestisci((req, res) => {
    const aid = req.account.id;
    const { b, scrive, dirige } = apri(req.params.id, aid);
    if (!scrive) throw new Rifiuto('ruolo_insufficiente', 403);
    const l = blocco(b, aid);
    if (req.body?.lascia) {
      if (l?.mio) fai('UPDATE bozza SET lock_by = NULL, lock_until = NULL WHERE id = ?', b.id);
      return res.json({ blocco: l?.mio ? null : l, rev: b.rev });
    }
    if (l && !l.mio && !(req.body?.forza && dirige)) return res.json({ blocco: l, rev: b.rev });
    fai('UPDATE bozza SET lock_by = ?, lock_until = ? WHERE id = ?', aid, Date.now() + LOCK_MS, b.id);
    res.json({ blocco: { mio: true, nome: req.account.war_username, fino: Date.now() + LOCK_MS }, rev: b.rev });
  }));

  router.post('/bozze/:id/stato', gestisci(async (req, res) => {
    const aid = req.account.id;
    const { b, scrive, dirige } = apri(req.params.id, aid);
    const stato = String(req.body?.stato || '');
    if (!STATI.includes(stato)) throw new Rifiuto('stato_non_valido');
    if (!scrive || (stato === 'pronto' && !dirige)) throw new Rifiuto('ruolo_insufficiente', 403);
    let articolo = null;
    if (stato === 'pubblicato') {
      articolo = (/([0-9a-f]{24})(?:[/?#].*)?$/i.exec(String(req.body?.articolo || '').trim()) || [])[1];
      if (!articolo) throw new Rifiuto('articolo_mancante');
      const a = await trpcGet('article.getArticleLiteById', { articleId: articolo }).catch(() => null);
      if (!a) throw new Rifiuto('articolo_non_trovato', 404);
      fai('UPDATE bozza SET published_at = ? WHERE id = ?', Date.parse(a.publishedAt || a.createdAt) || Date.now(), b.id);
    }
    fai('UPDATE bozza SET stato = ?, article_id = ?, updated_at = ? WHERE id = ?', stato, articolo, Date.now(), b.id);
    res.json({ bozza: formaBozza(apri(b.id, aid), aid) });
  }));

  router.post('/bozze/:id/chiusa', gestisci((req, res) => {
    const x = apri(req.params.id, req.account.id);
    if (!x.dirige && x.b.author_id !== req.account.id) throw new Rifiuto('ruolo_insufficiente', 403);
    fai('UPDATE bozza SET chiusa = ? WHERE id = ?', req.body?.chiusa ? 1 : 0, x.b.id);
    res.json({ bozza: formaBozza(apri(x.b.id, req.account.id), req.account.id) });
  }));

  /** Dal cassetto personale a un giornale, o indietro. Solo l'autore: è il suo testo. */
  router.post('/bozze/:id/sposta', gestisci((req, res) => {
    const aid = req.account.id;
    const { b } = apri(req.params.id, aid);
    if (b.author_id !== aid) throw new Rifiuto('ruolo_insufficiente', 403);
    const gid = req.body?.giornaleId ? idNum(req.body.giornaleId) : null;
    if (gid) attivo(gid, aid, ['direttore', 'redattore', 'autore']);
    if (gid !== b.giornale_id) {
      conta(gid, aid);
      fai('UPDATE bozza SET giornale_id = ?, lock_by = NULL, lock_until = NULL, updated_at = ? WHERE id = ?', gid, Date.now(), b.id);
    }
    res.json({ bozza: formaBozza(apri(b.id, aid), aid) });
  }));

  router.post('/bozze/:id/remove', gestisci((req, res) => {
    const { b, dirige } = apri(req.params.id, req.account.id);
    if (!dirige && b.author_id !== req.account.id) throw new Rifiuto('ruolo_insufficiente', 403);
    fai('DELETE FROM bozza WHERE id = ?', b.id);
    audit(req.account.id, 'bozza.elimina', `bozza:${b.id}`, { titolo: b.titolo, giornale: b.giornale_id });
    res.json({ ok: true });
  }));

  router.get('/bozze/:id/versioni/:rev', gestisci((req, res) => {
    const { b } = apri(req.params.id, req.account.id);
    const v = una('SELECT rev, titolo, html, at FROM bozza_versione WHERE bozza_id = ? AND rev = ?', b.id, idNum(req.params.rev));
    if (!v) throw new Rifiuto('versione_sconosciuta', 404);
    res.json(v);
  }));

  router.post('/bozze/:id/commenti', gestisci((req, res) => {
    const { b } = apri(req.params.id, req.account.id);
    const testo = lungo(req.body?.testo, 2000);
    if (!testo) throw new Rifiuto('testo_mancante');
    if (una('SELECT count(*) AS n FROM bozza_commento WHERE bozza_id = ?', b.id).n >= MAX.commenti) throw new Rifiuto('troppi_commenti');
    fai('INSERT INTO bozza_commento (bozza_id, by_id, testo, at) VALUES (?, ?, ?, ?)', b.id, req.account.id, testo, Date.now());
    res.json({ commenti: commentiDi(b.id, req.account.id) });
  }));

  router.post('/bozze/:id/commenti/:cid', gestisci((req, res) => {
    const { b, dirige } = apri(req.params.id, req.account.id);
    const c = una('SELECT * FROM bozza_commento WHERE id = ? AND bozza_id = ?', idNum(req.params.cid), b.id);
    if (!c) throw new Rifiuto('commento_sconosciuto', 404);
    if (req.body?.elimina) {
      if (c.by_id !== req.account.id && !dirige) throw new Rifiuto('ruolo_insufficiente', 403);
      fai('DELETE FROM bozza_commento WHERE id = ?', c.id);
    } else fai('UPDATE bozza_commento SET risolto = ? WHERE id = ?', req.body?.risolto ? 1 : 0, c.id);
    res.json({ commenti: commentiDi(b.id, req.account.id) });
  }));

  // ── Giornali ────────────────────────────────────────────────────────
  router.post('/', gestisci((req, res) => {
    const aid = req.account.id;
    const c = campiGiornale(req.body);
    if (una("SELECT count(*) AS n FROM giornale_membro WHERE account_id = ? AND ruolo = 'direttore'", aid).n >= MAX.giornaliPropri) throw new Rifiuto('troppi_giornali');
    if (una('SELECT 1 FROM giornale WHERE nome = ? COLLATE NOCASE', c.nome)) throw new Rifiuto('nome_gia_usato');
    const ora = Date.now();
    const gid = tx(() => {
      const r = fai(`INSERT INTO giornale (nome, motto, logo, colore, lingua, country_id, pubblico, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, c.nome, c.motto, c.logo, c.colore, c.lingua, c.country, c.pubblico, aid, ora, ora);
      fai("INSERT INTO giornale_membro (giornale_id, account_id, ruolo, stato, at) VALUES (?, ?, 'direttore', 'attivo', ?)", r.lastInsertRowid, aid, ora);
      return Number(r.lastInsertRowid);
    });
    audit(aid, 'giornale.crea', `giornale:${gid}`, { nome: c.nome });
    res.json({ ...quadro(aid), creato: gid });
  }));

  router.post('/:id', gestisci((req, res) => {
    const gid = idNum(req.params.id);
    attivo(gid, req.account.id, ['direttore']);
    const c = campiGiornale(req.body);
    if (una('SELECT 1 FROM giornale WHERE nome = ? COLLATE NOCASE AND id <> ?', c.nome, gid)) throw new Rifiuto('nome_gia_usato');
    fai('UPDATE giornale SET nome = ?, motto = ?, logo = ?, colore = ?, lingua = ?, country_id = ?, pubblico = ?, updated_at = ? WHERE id = ?',
      c.nome, c.motto, c.logo, c.colore, c.lingua, c.country, c.pubblico, Date.now(), gid);
    res.json(quadro(req.account.id));
  }));

  router.post('/:id/remove', gestisci((req, res) => {
    const gid = idNum(req.params.id);
    attivo(gid, req.account.id, ['direttore']);
    const g = una('SELECT nome FROM giornale WHERE id = ?', gid);
    const n = una('SELECT count(*) AS n FROM bozza WHERE giornale_id = ?', gid).n;
    // Il nome riscritto a mano: chiudere un giornale porta via anche le bozze degli altri.
    if (breve(req.body?.conferma, 60) !== g.nome) throw new Rifiuto('conferma_sbagliata', 400, { bozze: n });
    fai('DELETE FROM giornale WHERE id = ?', gid);
    audit(req.account.id, 'giornale.elimina', `giornale:${gid}`, { nome: g.nome, bozze: n });
    res.json(quadro(req.account.id));
  }));

  router.post('/:id/membri', gestisci((req, res) => {
    const gid = idNum(req.params.id);
    const io = attivo(gid, req.account.id, ['direttore', 'redattore']);
    const ruolo = String(req.body?.ruolo || 'autore');
    if (!RUOLI.includes(ruolo)) throw new Rifiuto('ruolo_non_valido');
    if (io.ruolo !== 'direttore' && (ruolo === 'direttore' || ruolo === 'redattore')) throw new Rifiuto('ruolo_insufficiente', 403);
    const chi = una('SELECT id FROM account WHERE war_user_id = ?', String(req.body?.warUserId || ''));
    if (!chi) throw new Rifiuto('giocatore_non_registrato', 404);
    if (membro(gid, chi.id)) throw new Rifiuto('gia_nel_giornale');
    if (membri(gid).length >= MAX.membri) throw new Rifiuto('troppi_membri');
    fai("INSERT INTO giornale_membro (giornale_id, account_id, ruolo, stato, invited_by, at) VALUES (?, ?, ?, 'invitato', ?, ?)", gid, chi.id, ruolo, req.account.id, Date.now());
    res.json(quadro(req.account.id));
  }));

  /** Sì o no a un invito. */
  router.post('/:id/invito', gestisci((req, res) => {
    const gid = idNum(req.params.id);
    const m = membro(gid, req.account.id);
    if (!m || m.stato !== 'invitato') throw new Rifiuto('invito_sconosciuto', 404);
    if (req.body?.accetta) fai("UPDATE giornale_membro SET stato = 'attivo', at = ? WHERE giornale_id = ? AND account_id = ?", Date.now(), gid, req.account.id);
    else fai('DELETE FROM giornale_membro WHERE giornale_id = ? AND account_id = ?', gid, req.account.id);
    res.json(quadro(req.account.id));
  }));

  router.post('/:id/membri/:aid', gestisci((req, res) => {
    const gid = idNum(req.params.id);
    const aid = idNum(req.params.aid);
    const io = attivo(gid, req.account.id);
    const lui = membro(gid, aid);
    if (!lui) throw new Rifiuto('membro_sconosciuto', 404);
    const esco = aid === req.account.id;
    const ultimo = lui.ruolo === 'direttore' && lui.stato === 'attivo' && direttori(gid) === 1;
    if (req.body?.rimuovi) {
      // Si esce da soli; il direttore toglie chiunque, un redattore solo autori e lettori.
      const posso = esco || io.ruolo === 'direttore' || (io.ruolo === 'redattore' && ['autore', 'lettore'].includes(lui.ruolo));
      if (!posso) throw new Rifiuto('ruolo_insufficiente', 403);
      if (ultimo) throw new Rifiuto('ultimo_direttore');
      fai('DELETE FROM giornale_membro WHERE giornale_id = ? AND account_id = ?', gid, aid);
      fai('UPDATE bozza SET lock_by = NULL, lock_until = NULL WHERE giornale_id = ? AND lock_by = ?', gid, aid);
    } else {
      if (io.ruolo !== 'direttore') throw new Rifiuto('ruolo_insufficiente', 403);
      const ruolo = String(req.body?.ruolo || '');
      if (!RUOLI.includes(ruolo)) throw new Rifiuto('ruolo_non_valido');
      if (ultimo && ruolo !== 'direttore') throw new Rifiuto('ultimo_direttore');
      fai('UPDATE giornale_membro SET ruolo = ? WHERE giornale_id = ? AND account_id = ?', ruolo, gid, aid);
    }
    res.json(quadro(req.account.id));
  }));

  return router;
}

module.exports = { buildGiornaliRouter };
