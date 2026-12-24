/* ══════════════════════════════════════════════════════════════════════
   AREA RISERVATA — le «Risorse economiche», solo per i governi
   ----------------------------------------------------------------------
   Richiesta dell'utente (2026-12-24): «rendi questi dati visibili solo ai
   player dei governi di pasta». Sono le mediane di cittadini e soldati e le
   riserve private di OGNI nazione del mondo, cioè /citizen-wealth del
   cache-server (server/citizenWealth.js).

   Chi passa: presidente, vice o ministro di una nazione dell'alleanza
   ammessa (nazioni.js), con Discord e personaggio collegati. È lo stesso
   criterio delle curve del danno di gruppo (src/shared/govAccess.js). Il
   congresso no, il cittadino comune no, e nemmeno chi ha la pagina «La mia
   nazione» per delega: quella delega vale per i dati della SUA nazione.
   Più gli amministratori del tool.

   ⚠️ A differenza delle curve questo non è un cancello di interfaccia: il
   cache-server dà /citizen-wealth solo ai nostri processi (soloInterno in
   warera-cache-server.js), quindi questa è l'unica porta.
   ══════════════════════════════════════════════════════════════════════ */

const express = require('express');
const { dalCache, memo } = require('./fonti');
const { nazioniAmmesse } = require('./nazioni');

// Il cache-server la tiene già dieci minuti: qui basta non chiederla due
// volte per chi apre due viste di fila.
const ricchezzaCittadini = memo(2 * 60_000, function citizenWealth() { return dalCache('/citizen-wealth'); });

function buildRisorseRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione, capacitaDi }) {
  const router = express.Router();
  router.use(requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione);

  router.get('/', async (req, res) => {
    // Sotto la lente l'amministratore vede quello che vede il bersaglio.
    const amministra = Boolean(req.account.is_admin) && !req.lente;
    if (!amministra) {
      let cap;
      try { cap = await capacitaDi(req.identita); }
      catch (err) {
        console.error('[risorse] gioco non raggiungibile, accesso negato:', err.message);
        return res.status(502).json({ error: 'gioco_non_raggiungibile' });
      }
      const ammesse = new Set(nazioniAmmesse());
      if (!(cap?.gestisceNazione || []).some((id) => ammesse.has(id))) {
        return res.status(403).json({ error: 'solo_governo' });
      }
    }
    try {
      const dati = await ricchezzaCittadini();
      res.set('Cache-Control', 'private, no-store');
      res.json(dati);
    } catch (err) {
      console.error('[risorse] cache-server non raggiungibile:', err.message);
      res.status(502).json({ error: 'dati_non_disponibili' });
    }
  });

  return router;
}

module.exports = { buildRisorseRouter };
