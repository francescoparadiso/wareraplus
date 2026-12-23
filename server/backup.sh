#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
#  WarEra+ — backup degli archivi che non si rifanno
#  ---------------------------------------------------------------------
#  Perché esiste: fino al 2026-09-19 gran parte di questi dati esisteva
#  anche nel database di un altro tool della comunità, da cui è venuto
#  `import/`. Quel database chiude. Da qui in poi il VPS è l'UNICA copia
#  al mondo di: bonifici fra tesori dal 25 aprile, ricchezza giornaliera
#  dal 19 giugno, prezzi dal 9 aprile, diplomazia dal 13 aprile,
#  battaglie aperte dal 9 aprile, salari e tasse di 51 giorni.
#
#  Nessuno di questi si ricostruisce: il gioco espone solo l'ADESSO. Un
#  disco perso qui non è un disservizio, è la cancellazione di cinque
#  mesi di storia di WarEra.
#
#  ── COSA SALVA, E COSA NO ─────────────────────────────────────────────
#    cache.tar.zst        `cache/` (gli archivi JSON del cache-server)
#    battle-timeline.tar  `cache/battle-timeline/`, a parte: i file sono già
#                         .json.gz e non cambiano più (uno per battaglia
#                         chiusa), quindi nel bucket si caricano una volta
#                         sola e qui il tar non li ricomprime
#    plus / plus-dev      i due database di plusApi (live e dev)
#    donations, player-parts   i due sqlite della cache
#  NON salva `bootstrap-raw-battles.json` (244 MB di risposte grezze che il
#  bootstrap notturno riscarica da solo, vedi battleArchive.js) né
#  `gear-market.sqlite` (le vendite si potano a 14 giorni e l'API le rifà
#  in un giorno; il riassunto che non si rifà sta in gear-price-daily.json,
#  che è nel tar).
#
#  ── PERCHÉ `VACUUM INTO` E NON `cp` (o il tar) ────────────────────────
#  plusApi e il cache-server scrivono mentre giriamo, e SQLite è in
#  modalità WAL: copiare il file prende un database a metà, senza il WAL
#  che lo completa. `VACUUM INTO` chiede a SQLite una copia COERENTE e già
#  compattata, senza fermare nessuno. Per questo gli sqlite della cache
#  sono esclusi dal tar e passano da qui.
#
#  ── PERCHÉ ZSTD, E SENZA DUE INDICI (dal 2026-12-04) ──────────────────
#  Misurato sul plus.sqlite del 4 dicembre (558 MB): gzip 157 MB. Due dei
#  suoi indici (idx_wealth_mu_slot, idx_wealth_user_slot: 228 MB) sono
#  ricostruibili — plusApi/db.js li ricrea all'avvio con IF NOT EXISTS —
#  e la copia li butta via; zstd -9 con finestra da 32 MB fa il resto:
#  58 MB. Il tar della cache: 41 MB gzip → ~24 MB. Il livello e la finestra
#  sono scelti per la RAM, non per lo spazio: -12 a finestra da 128 MB dà
#  53 MB ma usa 290 MB di memoria, e il VPS ne ha ~160 liberi; -9 a 32 MB
#  ne usa 76. Si scompatta senza opzioni: `zstd -d file.zst`,
#  `tar -I zstd -xf cache.tar.zst`.
#
#  ── PER_BUCKET=1 ──────────────────────────────────────────────────────
#  Lo passa backup-bucket.sh. La copia per il bucket:
#    · non ha battle-timeline.tar (la carica a parte, una volta per file);
#    · ha il database dev SENZA le righe di wealth_snapshot: è la stessa
#      classifica mondiale che il live fotografa, presa due volte, e da
#      sola faceva metà del peso del dev (decisione del 2026-12-04). Un dev
#      ripristinato se la ricopia dal live. Le copie locali in ~/backup
#      (cron della domenica) restano intere.
#
#  ── USO ───────────────────────────────────────────────────────────────
#    ./backup.sh              → una copia in ~/backup/, ruota le vecchie
#    ./backup.sh /altra/dir   → altrove
#  Da cron (domenica alle 04:00, quando il gioco è vuoto e il bootstrap
#  battaglie ha finito):
#    0 4 * * 0 /home/ubuntu/warera-cache-server/backup.sh >> /home/ubuntu/backup/backup.log 2>&1
#
#  ⚠️ Una copia sullo STESSO disco non è un backup: protegge da un bug di
#  potatura o da un import sbagliato, non dalla perdita della macchina.
#  Il passo che conta è portarsela via — vedi server/README.md.
# ═══════════════════════════════════════════════════════════════════════
set -euo pipefail

DEST="${1:-$HOME/backup}"
COPIE_DA_TENERE="${COPIE_DA_TENERE:-4}"
PER_BUCKET="${PER_BUCKET:-0}"
CACHE_DIR="$HOME/warera-cache-server/cache"
PLUS_DIR="$HOME/warera-plus-api/data"
PLUS_DEV_DIR="$HOME/warera-plus-api/data-dev"
# -T1 e finestra 2^25: tetto di ~80 MB di RAM (vedi la testata).
ZSTD=(nice -n 19 zstd -q -T1 -9 --long=25)

STAMP="$(date +%Y%m%d-%H%M)"
WORK="$DEST/$STAMP"
mkdir -p "$WORK"

echo "[backup] $STAMP → $WORK (per bucket: $PER_BUCKET)"

# tar esce con 1 quando un file cambia mentre lo legge: con `set -e` questo
# uccideva lo script, e dall'8 al 29 novembre le copie della domenica si
# sono fermate al tar, senza i database (le ha caricate monche anche
# backup-bucket.sh). Un file JSON riscritto a metà giro non è un problema:
# il cache-server scrive con rename, il tar prende la versione vecchia o la
# nuova. Si accetta 1, si ferma su 2 (errore vero).
tar_ok() {
  local st=$1
  if [ "$st" -gt 1 ]; then echo "[backup] ERRORE: tar uscito con $st"; exit "$st"; fi
}

# ── 1. Gli archivi del cache-server ────────────────────────────────────
if [ -d "$CACHE_DIR" ]; then
  set +e
  tar -cf - --warning=no-file-changed \
      --exclude='bootstrap-raw-battles.json' \
      --exclude='gear-market.sqlite*' \
      --exclude='player-parts.sqlite*' \
      --exclude='donations.sqlite*' \
      --exclude='archivio.sqlite*' \
      --exclude='battle-timeline' \
      -C "$(dirname "$CACHE_DIR")" "$(basename "$CACHE_DIR")" \
    | "${ZSTD[@]}" -o "$WORK/cache.tar.zst"
  st=("${PIPESTATUS[@]}")
  set -e
  tar_ok "${st[0]}"
  [ "${st[1]}" = 0 ] || { echo "[backup] ERRORE: zstd uscito con ${st[1]}"; exit 1; }
  echo "[backup] cache.tar.zst $(du -h "$WORK/cache.tar.zst" | cut -f1)"

  if [ "$PER_BUCKET" != 1 ] && [ -d "$CACHE_DIR/battle-timeline" ]; then
    set +e
    tar -cf "$WORK/battle-timeline.tar" --warning=no-file-changed \
        -C "$CACHE_DIR" battle-timeline
    st=$?
    set -e
    tar_ok "$st"
    echo "[backup] battle-timeline.tar $(du -h "$WORK/battle-timeline.tar" | cut -f1)"
  fi
else
  echo "[backup] ATTENZIONE: $CACHE_DIR non esiste, saltato"
fi

# ── 2. Gli sqlite ──────────────────────────────────────────────────────
# salva_sqlite <cartella> <nome nella copia> [file] [SQL da eseguire sulla copia]
# Il SQL gira sulla COPIA, mai sulla sorgente; dopo, un secondo VACUUM
# restituisce le pagine liberate (senza, il file resterebbe grande uguale).
salva_sqlite() {
  local sorgente="$1/${3:-plus.sqlite}" nome="$2" dopo="${4:-}"
  [ -f "$sorgente" ] || { echo "[backup] $sorgente non esiste, saltato"; return 0; }
  # `readOnly` no: VACUUM INTO deve poter leggere il WAL. Non scrive sulla
  # sorgente, scrive solo la copia.
  SORGENTE="$sorgente" COPIA="$WORK/$nome.sqlite" DOPO="$dopo" \
  node --disable-warning=ExperimentalWarning -e "
    const { DatabaseSync } = require('node:sqlite');
    const { SORGENTE, COPIA, DOPO } = process.env;
    const db = new DatabaseSync(SORGENTE);
    db.exec(\"VACUUM INTO '\" + COPIA.replace(/'/g, \"''\") + \"'\");
    db.close();
    if (DOPO) {
      const c = new DatabaseSync(COPIA);
      c.exec(DOPO);
      c.exec('VACUUM');
      c.close();
    }
  "
  "${ZSTD[@]}" --rm "$WORK/$nome.sqlite" -o "$WORK/$nome.sqlite.zst"
  echo "[backup] $nome.sqlite.zst $(du -h "$WORK/$nome.sqlite.zst" | cut -f1)"
}
# I due indici che plusApi/db.js ricrea all'avvio: 228 MB su 558.
SENZA_INDICI='DROP INDEX IF EXISTS idx_wealth_mu_slot; DROP INDEX IF EXISTS idx_wealth_user_slot;'
salva_sqlite "$PLUS_DIR" plus plus.sqlite "$SENZA_INDICI"
if [ "$PER_BUCKET" = 1 ]; then
  salva_sqlite "$PLUS_DEV_DIR" plus-dev plus.sqlite "$SENZA_INDICI DELETE FROM wealth_snapshot;"
else
  salva_sqlite "$PLUS_DEV_DIR" plus-dev plus.sqlite "$SENZA_INDICI"
fi
# Gli sqlite della cache: il giro mattutino della ricchezza per categoria
# (05:00-07:00 italiane) e le donazioni scrivono a blocchi, il tar li
# prenderebbe a metà.
salva_sqlite "$CACHE_DIR" player-parts player-parts.sqlite
salva_sqlite "$CACHE_DIR" donations donations.sqlite
# Gli archivi che stavano nei JSON (server/archivio.js): diplomazia e battaglie
# giorno per giorno, danni, ticker, spostamenti. NON si rifanno.
salva_sqlite "$CACHE_DIR" archivio archivio.sqlite

# ── 3. Cosa c'era dentro, in chiaro ────────────────────────────────────
# Un backup che non dice cosa contiene si scopre incompleto il giorno in
# cui serve. Questo file si legge senza scompattare niente.
{
  echo "backup WarEra+ del $(date -Is) (per bucket: $PER_BUCKET)"
  echo
  echo "## come si scompatta"
  echo "  tar -I zstd -xf cache.tar.zst        zstd -d plus.sqlite.zst"
  echo "  Nei plus.sqlite mancano idx_wealth_mu_slot e idx_wealth_user_slot:"
  echo "  plusApi li ricrea da solo al primo avvio."
  [ "$PER_BUCKET" = 1 ] && echo "  plus-dev.sqlite è SENZA le righe di wealth_snapshot (stessa classifica del live)."
  [ "$PER_BUCKET" = 1 ] && echo "  battle-timeline/ non è qui: sta nella cartella battle-timeline/ del bucket."
  echo
  echo "## righe negli archivi che non si rifanno"
  for f in money-transfers price-history order-money player-money-days labour-history; do
    [ -f "$CACHE_DIR/$f.json" ] && echo "  $f.json  $(du -h "$CACHE_DIR/$f.json" | cut -f1)"
  done
  [ -d "$CACHE_DIR/battle-timeline" ] && echo "  battle-timeline/  $(ls "$CACHE_DIR/battle-timeline" | wc -l) battaglie"
  echo
  echo "## ricchezza giornaliera (plusApi live)"
  node --disable-warning=ExperimentalWarning -e "
    const { DatabaseSync } = require('node:sqlite');
    try {
      const db = new DatabaseSync('$PLUS_DIR/plus.sqlite', { readOnly: true });
      const t = db.prepare('SELECT COUNT(*) n, MIN(slot) a, MAX(slot) b FROM wealth_snapshot').get();
      console.log('  righe ' + t.n + ', dal ' + t.a + ' al ' + t.b);
    } catch (e) { console.log('  non leggibile: ' + e.message); }
  " 2>/dev/null || echo "  non leggibile"
  echo
  ls -l "$WORK" | tail -n +2
  echo
  df -h / | tail -1
} > "$WORK/CONTENUTO.txt"

# ── 4. Rotazione ───────────────────────────────────────────────────────
# Si tiene COPIE_DA_TENERE cartelle. Il database cresce di ~1,1 GB
# all'anno, quindi anche le copie crescono: se un giorno il disco stringe,
# la risposta è alzare la cadenza o portarle via più spesso, non potare
# l'archivio (vedi PAVIMENTO in plusApi/wealth.js).
cd "$DEST"
ls -1d 20*-* 2>/dev/null | sort -r | tail -n +"$((COPIE_DA_TENERE + 1))" | while read -r vecchia; do
  echo "[backup] rimuovo la copia vecchia $vecchia"
  rm -rf "$vecchia"
done

echo "[backup] fatto: $(du -sh "$WORK" | cut -f1) in $WORK"
df -h / | tail -1
