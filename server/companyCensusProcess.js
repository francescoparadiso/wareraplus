/* ═══════════════════════════════════════════════════════════════════════
   IL CENSIMENTO AZIENDE, NEL SUO PROCESSO
   -----------------------------------------------------------------------
   Lo lancia companyCensus.js: avviaCensimento() (cron delle 03:20, primo
   avvio, file force-company-census). Fa UN giro e finisce: il perché è
   spiegato là, in "IL PROCESSO SEPARATO". Non apre porte e non ha poll.
   ═══════════════════════════════════════════════════════════════════════ */

const os = require('os');
const { trpcBatch, readCache, writeCache } = require('./trpc');
const { initCompanyCensus, runCompanyCensus } = require('./companyCensus');

// Il server che risponde alla gente viene prima di questo giro.
try { os.setPriority(10); } catch { /* pazienza */ }
// Padre morto o riavviato: non si resta a girare da soli.
process.on('disconnect', () => process.exit(1));

initCompanyCensus({ trpcBatch, readCache, writeCache, citizensFile: 'citizens-by-country' });
runCompanyCensus(JSON.parse(process.env.CENSIMENTO || '{}'))
  .then(() => process.exit(0))
  .catch((err) => { console.error('[company-census] giro fallito:', err.message); process.exit(1); });
