/* ═══════════════════════════════════════════════════════════════════════
   WarEra+ — Guerra / Eco dal livello 20 in su, giorno per giorno, dai BACKUP
   -----------------------------------------------------------------------
   Perché esiste: fino al 2026-12-24 lo storico dello stile di gioco salvava i
   totali per nazione senza il livello, quindi la quota "dal 20 in su" non si
   può ricavare da lì. Ma ogni backup contiene la mappa dei giocatori di quel
   momento (mu-user-countries: stile, livello, prestigio) e il censimento
   (citizens-by-country: chi sta dove): si riconta, con le stesse regole di
   playstyleByCountry. Non è una stima: è rileggere ciò che il server sapeva.

   ⚠️ Si salta tutto fra il 7 novembre 15:00 e il 12 novembre UTC: il gioco
   aveva tolto le abilità dalla risposta e ogni giocatore riletto finiva
   "senza punti" (vedi PLAYSTYLE_GAP_FROM nel server).

   Scrive cache/playstyle-g20-backfill.json; il server lo infila nello storico
   al giro dopo e lo rinomina `.fatto`. Il bucket pota i giornalieri a 14
   giorni e i settimanali a 84: lanciarlo più tardi trova MENO copie.

   Uso, sul VPS, dalla cartella del cache-server (una copia per volta su disco,
   poi cancellata; pochi minuti):
     nice -n 19 node import/stileDaiBackup.js [--prova]
   ═══════════════════════════════════════════════════════════════════════ */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync, execSync } = require('child_process');

const PROVA = process.argv.includes('--prova');
const CACHE = fs.existsSync(path.join(process.cwd(), 'cache')) ? path.join(process.cwd(), 'cache') : path.join(__dirname, '..', 'cache');
const RCLONE = process.env.RCLONE || path.join(os.homedir(), 'bin', 'rclone');
const REMOTE = process.env.REMOTE || 'oci:warera-backup';
const DISCO = path.join(os.homedir(), 'backup');
const GAP = [Date.UTC(2026, 10, 7, 15), Date.UTC(2026, 10, 12)];
const NOMI = ['cache/mu-user-countries.json', 'cache/citizens-by-country.json'];
// Uguali a BUILD_LEVEL / isGrown / PS_IDX del server.
const grande = st => (st?.[2] || 0) >= 20 || (st?.[10] || 0) > 0;
const IDX = { w: 0, e: 1, m: 2, u: 3 };

const quando = (stamp) => {
  const m = /^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)/.exec(stamp);
  return m ? Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : null;
};
const copie = new Map();   // stamp → { file } sul disco, o { remoto }
for (const tipo of ['settimanale', 'giornaliero']) {
  let righe = [];
  try { righe = execFileSync(RCLONE, ['lsf', '-R', '--files-only', '--include', '*cache.tar*', `${REMOTE}/${tipo}`]).toString().split('\n').filter(Boolean); }
  catch { console.warn(`bucket ${tipo}: elenco non leggibile, salto`); }
  for (const r of righe) copie.set(r.split('/')[0], { remoto: `${REMOTE}/${tipo}/${r}` });
}
for (const d of fs.existsSync(DISCO) ? fs.readdirSync(DISCO) : []) {
  for (const n of ['cache.tar.zst', 'cache.tar.gz']) {
    const f = path.join(DISCO, d, n);
    if (fs.existsSync(f)) copie.set(d, { file: f });
  }
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'stile-'));
const data = {};
let lette = 0;
try {
  for (const [stamp, c] of [...copie].sort()) {
    const t = quando(stamp);
    if (!t || (t >= GAP[0] && t < GAP[1])) { console.log(`${stamp}: saltata`); continue; }
    let f = c.file;
    try {
      if (!f) {
        f = path.join(tmp, path.basename(c.remoto));
        execFileSync(RCLONE, ['copyto', c.remoto, f], { stdio: 'ignore' });
      }
      execSync(`tar ${f.endsWith('.zst') ? '-I zstd' : '-z'} -xf '${f}' -C '${tmp}' ${NOMI.join(' ')}`, { stdio: 'ignore' });
      const [utenti, censo] = NOMI.map(n => JSON.parse(fs.readFileSync(path.join(tmp, n), 'utf8')));
      // L'ora del punto è quella dei dati, non quella del tar.
      const ts = utenti.fetchedAt || censo.fetchedAt || t;
      let tot = 0, su = 0, guerra = 0;
      for (const [cid, riga] of Object.entries(censo.data || {})) {
        const r = [ts, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        for (const id of riga.ids || []) {
          const e = utenti.data?.[id];
          if (!e?.[2]) continue;
          const i = IDX[e[2]] ?? 3;
          r[1 + i]++; r[5]++;
          if (grande(e[4])) { r[6 + i]++; su++; if (i === 0) guerra++; }
        }
        if (r[5]) { (data[cid] ||= []).push(r); tot += r[5]; }
      }
      lette++;
      console.log(`${stamp}: ${tot} giocatori, ${su} dal 20 in su, guerra ${(guerra / su * 100).toFixed(1)}%  (${new Date(ts).toISOString()})`);
    } catch (e) { console.warn(`${stamp}: illeggibile (${String(e.message).slice(0, 90)})`); }
    if (!c.file && f) fs.rmSync(f, { force: true });
  }
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }

for (const s of Object.values(data)) s.sort((a, b) => a[0] - b[0]);
console.log(`\n${lette} copie lette, ${Object.keys(data).length} nazioni`);
if (!lette) process.exit(1);
if (PROVA) { console.log('--prova: niente scritto'); process.exit(0); }
const out = path.join(CACHE, 'playstyle-g20-backfill.json');
fs.writeFileSync(out + '.tmp', JSON.stringify({ createdAt: Date.now(), data }));
fs.renameSync(out + '.tmp', out);
console.log(`scritto ${out}`);
