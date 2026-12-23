#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
#  WarEra+ — copia notturna del database DEV di plusApi, sul VPS 2
#  ---------------------------------------------------------------------
#  Dal 2026-12-23 l'istanza dev sta sul VPS 2, dove backup.sh del VPS 1 non
#  arriva. Copia tutte le tabelle TRANNE `wealth_snapshot`: è la stessa
#  classifica mondiale che il live ha già (e che va nel bucket), ed è il 99%
#  del file. Restano ~1 MB: accordi, votazioni, operazioni e utenti di prova.
#  Tiene 14 copie in data-dev/backup/. ⚠️ Stesso disco: protegge da uno
#  sbaglio, non dalla perdita della macchina.
#  Lo lancia warera-plus-api-dev-backup.timer (03:30 UTC).
# ═══════════════════════════════════════════════════════════════════════
set -euo pipefail
DATI="${1:-/opt/warera-plus-api-dev/data-dev}"
DEST="$DATI/backup"
COPIE="${COPIE:-14}"
mkdir -p "$DEST"
FILE="$DEST/plus-dev-$(date -u +%Y%m%d-%H%M).sqlite"
SORGENTE="$DATI/plus.sqlite" COPIA="$FILE" node --disable-warning=ExperimentalWarning -e "
  const { DatabaseSync } = require('node:sqlite');
  const { SORGENTE, COPIA } = process.env;
  const db = new DatabaseSync(COPIA);
  db.exec(\"ATTACH '\" + SORGENTE.replace(/'/g, \"''\") + \"' AS s\");
  db.exec('PRAGMA s.busy_timeout = 10000; PRAGMA foreign_keys = OFF; BEGIN');
  const oggetti = db.prepare(\"SELECT type, name, tbl_name, sql FROM s.sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%'\").all();
  const righe = {};
  for (const t of oggetti.filter((o) => o.type === 'table')) {
    db.exec(t.sql);
    if (t.name === 'wealth_snapshot') continue;
    righe[t.name] = Number(db.prepare('INSERT INTO main.\"' + t.name + '\" SELECT * FROM s.\"' + t.name + '\"').run().changes);
  }
  if (db.prepare(\"SELECT 1 FROM s.sqlite_master WHERE name = 'sqlite_sequence'\").get()) db.exec('DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence SELECT * FROM s.sqlite_sequence');
  for (const o of oggetti.filter((x) => x.type !== 'table' && !/^idx_wealth_/.test(x.name))) db.exec(o.sql);
  const v = db.prepare('PRAGMA s.user_version').get().user_version;
  db.exec('COMMIT; PRAGMA user_version = ' + v);
  if (db.prepare('PRAGMA main.integrity_check').get().integrity_check !== 'ok') throw new Error('copia non integra');
  console.log('[backup-dev] ' + Object.keys(righe).length + ' tabelle, ' + Object.values(righe).reduce((a, b) => a + b, 0) + ' righe');
  db.close();
"
zstd -q --rm "$FILE"
ls -1 "$DEST"/plus-dev-*.zst | sort | head -n -"$COPIE" | xargs -r rm --
echo "[backup-dev] $(du -h "$FILE.zst" | cut -f1) $FILE.zst"
