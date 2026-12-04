#!/usr/bin/env bash
# ═══════════════════════════════════════════════════════════════════════
#  WarEra+ — backup portato FUORI dal VPS (Oracle Object Storage)
#  ---------------------------------------------------------------------
#  Perché esiste: `backup.sh` scrive sullo stesso disco degli archivi, e
#  il suo stesso commento lo dice — una copia lì protegge da un bug di
#  potatura, non dalla perdita della macchina. Questo script fa una copia
#  con `backup.sh` e la carica nel bucket `warera-backup` (eu-milan-1),
#  che vive su sistemi separati dalle VM: sopravvive a un disco rotto, a
#  una VM cancellata o al trasloco sulla A1.
#
#  ── GIORNALIERO, SETTIMANALE E BATTLE-TIMELINE ───────────────────────
#  Ogni giorno una copia in `giornaliero/<stamp>/`; la domenica in
#  `settimanale/<stamp>/`. La copia la fa `backup.sh` con PER_BUCKET=1
#  (zstd, senza i due indici ricostruibili, dev senza la classifica della
#  ricchezza: vedi la sua testata). I file di `cache/battle-timeline/`
#  invece non cambiano più una volta scritti (uno per battaglia chiusa):
#  vanno in `battle-timeline/` del bucket UNA volta sola, e rclone salta
#  quelli che ci sono già. Quella cartella non ha scadenza.
#
#  La pulizia NON la fa questo script: sono le regole di ciclo di vita del
#  bucket, una per prefisso — `giornaliero/` dopo 14 giorni, `settimanale/`
#  dopo 84 (12 settimane), nessuna su `battle-timeline/`.
#
#  ── QUANTO PESA (misurato il 2026-12-04 sui file veri) ────────────────
#  Prima: 409 MB a copia in gzip (plus 157, plus-dev 155, cache 117) e
#  ~+125 MB al mese A COPIA; con 30 giornaliere e 26 settimanali il bucket
#  avrebbe passato i 20 GB del piano gratuito nell'estate 2027.
#  Adesso: ~105 MB a copia (plus 58, cache 24, donazioni 10, parti 7, dev
#  ~2), che crescono di ~37 MB al mese a copia (ricchezza ~11, donazioni
#  ~14, parti ~7, resto ~5: archivi che non si potano), più battle-timeline/
#  una volta sola: 49 MB oggi, ~+30 MB al mese in tutto.
#  Con 14 giornaliere + 12 settimanali: ~8 GB a giugno 2027, ~14 GB a
#  dicembre 2027, 20 GB verso metà 2028. Quando ci si avvicina, la strada
#  è caricare UNA volta sola, a pezzi mensili come battle-timeline, le
#  righe vecchie degli archivi che crescono, non accorciare ancora.
#
#  ── PERCHÉ IL VPS NON PUÒ CANCELLARE ──────────────────────────────────
#  Il VPS entra nel bucket come "instance principal" (dynamic group
#  `warera-vps-backup`): nessuna chiave sul disco. E la policy gli dà solo
#  OBJECT_CREATE / INSPECT / READ — niente DELETE, niente OVERWRITE. Chi
#  prendesse il VPS può aggiungere file al bucket, non svuotarlo. Per lo
#  stesso motivo i caricamenti multipart interrotti li pulisce la regola
#  del bucket (7 giorni), non rclone.
#
#  ── USO ───────────────────────────────────────────────────────────────
#    ./backup-bucket.sh                → giornaliero (settimanale la domenica)
#    ./backup-bucket.sh giornaliero    → forza il tipo
#  Da cron, ogni giorno alle 04:30 UTC (dopo il backup.sh della domenica,
#  che resta la copia LOCALE intera in ~/backup):
#    30 4 * * * /home/ubuntu/warera-cache-server/backup-bucket.sh >> /home/ubuntu/backup/backup-bucket.log 2>&1
#  Richiede zstd (apt), ~/bin/rclone (≥ 1.61, quello di apt è troppo
#  vecchio) e il remote `oci` in ~/.config/rclone/rclone.conf — vedi
#  server/README.md.
# ═══════════════════════════════════════════════════════════════════════
set -euo pipefail

RCLONE="${RCLONE:-$HOME/bin/rclone}"
REMOTE="${REMOTE:-oci:warera-backup}"
QUI="$(cd "$(dirname "$0")" && pwd)"
TMP="$HOME/backup-bucket-tmp"
TIMELINE="$HOME/warera-cache-server/cache/battle-timeline"

if [ "$(date -u +%u)" = 7 ]; then TIPO=settimanale; else TIPO=giornaliero; fi
TIPO="${1:-$TIPO}"

echo "[bucket] $(date -Is) tipo=$TIPO"

# ── 1. La copia da caricare ────────────────────────────────────────────
# Anche la domenica se ne fa una nuova invece di riusare quella delle 04:00
# di backup.sh: quella è la copia locale intera (battle-timeline compresa,
# dev con la ricchezza), questa è quella fatta per il bucket.
rm -rf "$TMP"
PER_BUCKET=1 nice -n 19 ionice -c3 "$QUI/backup.sh" "$TMP"
SORGENTE="$(ls -1d "$TMP"/20*-* | sort | tail -n 1)"
STAMP="$(basename "$SORGENTE")"
DEST="$REMOTE/$TIPO/$STAMP"

# ── 2. Caricamento e verifica ──────────────────────────────────────────
# --immutable: un file già presente e diverso è un errore, mai una
# sovrascrittura (che comunque la policy rifiuterebbe).
"$RCLONE" copy "$SORGENTE" "$DEST" --immutable --retries 5 --low-level-retries 20
"$RCLONE" check "$SORGENTE" "$DEST" --one-way
echo "[bucket] caricato e verificato: $DEST ($(du -sh "$SORGENTE" | cut -f1))"

# ── 3. battle-timeline: solo i file nuovi ──────────────────────────────
# Dopo la copia del giorno, e senza fermare lo script se fallisce: la copia
# è già su, e quello che manca lo riprende il giro di domani.
if [ -d "$TIMELINE" ]; then
  if "$RCLONE" copy "$TIMELINE" "$REMOTE/battle-timeline" --immutable \
       --transfers 8 --retries 5 --low-level-retries 20 \
     && "$RCLONE" check "$TIMELINE" "$REMOTE/battle-timeline" --one-way 2>/dev/null; then
    echo "[bucket] battle-timeline verificata: $(ls "$TIMELINE" | wc -l) battaglie"
  else
    echo "[bucket] ATTENZIONE: battle-timeline incompleta nel bucket, riprova domani"
  fi
fi

# ── 4. Pulizia della copia temporanea (mai di quelle in ~/backup) ──────
rm -rf "$TMP"
