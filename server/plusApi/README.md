# warera-plus-api — area riservata

Processo **separato** dal cache-server, e ne girano **due istanze**: una per
il deploy live e una per il dev, con database distinti. Il perché sta in
testa a `index.js`; qui c'è solo come si mette in piedi e come si aggiorna.

| | live | dev |
|---|---|---|
| macchina | VPS 1 (`79.72.45.17`) | **VPS 2** (`10.0.0.10`), dal 2026-12-23 |
| cartella | `~/warera-plus-api` | `/opt/warera-plus-api-dev` |
| ambiente | `/etc/warera/warera-plus-api.env` | `/etc/warera-plus-api-dev.env` |
| porta (solo `127.0.0.1`) | 3002 | 3003 |
| cartella dati | `data/` | `data-dev/` |
| percorso pubblico | `/warera-plus-api/` | `/warera-plus-api-dev/` |
| applicazione Discord | `WarEra+` | `WarEra+ dev` |
| origin ammesso | `wareraplus.vercel.app` | `wareraplus-dev.vercel.app`, `localhost:5173` |

⚠️ Come il cache-server, **non si deploya da Vercel**: il push su `dev` o
`main` pubblica solo il client. Questo va copiato a mano sul VPS.

**Il dev sta sul VPS 2** (sul VPS 1 la memoria serve al cache-server). L'indirizzo
pubblico è lo stesso di prima: nginx del VPS 1 inoltra `/warera-plus-api-dev/` in
rete privata a Caddy del VPS 2 (`plus-dev.129-152-5-28.sslip.io`, che accetta solo
`10.0.0.149`), e Caddy alla 3003. La 3003 in rete privata è chiusa dalle regole di
Oracle, per questo passa da Caddy. Il dev legge il cache-server dall'indirizzo
pubblico (`CACHE_BASE`), non dalla loopback. I dati di prima dello spostamento sono
rimasti sul VPS 1 in `~/warera-plus-api/data-dev.spostato-20261223`.

## Primo impianto (una volta sola)

```bash
ssh -i ../serverOracle/ssh-key-2026-08-18.key ubuntu@79.72.45.17 \
  "mkdir -p ~/warera-plus-api/data ~/warera-plus-api/data-dev \
   && cd ~/warera-plus-api && npm init -y && npm i express cors"
```

Poi i servizi e il loro ambiente, che contiene i segreti: solo **sul VPS**, mai
nel repo.

Dal 2026-12-23 sono due servizi systemd (`warera-plus-api` sulla 3002 del VPS 1,
`warera-plus-api-dev` sulla 3003 del VPS 2; prima li teneva pm2, e `ecosystem.config.js` non lo
legge più nessuno). L'ambiente sta nei file della tabella qui sopra, di root, 600:

```ini
WP_ENV="live"
PORT="3002"
DATA_DIR="./data"
DISCORD_CLIENT_SECRET="…"
SESSION_SECRET="…"
PUBLIC_BASE="https://warera-oracle.duckdns.org/warera-plus-api"
ALLOWED_ORIGINS="https://wareraplus.vercel.app"
```

Per il dev: `dev`, `3003`, `./data-dev`, `…/warera-plus-api-dev` e
`https://wareraplus-dev.vercel.app,http://localhost:5173`.

I due `SESSION_SECRET` vanno **diversi** fra loro (`openssl rand -hex 32`):
firmano lo state OAuth e proteggono le sessioni, e non c'è ragione perché una
compromessa valga anche per l'altra.

Gli **Application ID** di Discord non stanno qui: sono pubblici e vivono in
`auth.js`. Solo i due *secret* passano dall'ambiente.

## nginx

Due `location` dentro il server block di `/etc/nginx/sites-available/warera-cache`,
accanto a quella del cache-server (le direttive sono ripetute per esteso in
entrambe: due blocchi corti si leggono meglio di un file incluso in piu'):

```nginx
location /warera-plus-api/ {
    proxy_pass http://127.0.0.1:3002/;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;      # per gli avvisi in tempo reale (SSE)
    proxy_read_timeout 3600s; # idem
}
```

e la gemella per il dev, verso Caddy del VPS 2:

```nginx
location /warera-plus-api-dev/ {
    proxy_pass https://10.0.0.10/;
    proxy_ssl_server_name on;
    proxy_ssl_name plus-dev.129-152-5-28.sslip.io;
    proxy_set_header Host plus-dev.129-152-5-28.sslip.io;
    # … X-Real-IP, X-Forwarded-*, proxy_buffering e proxy_read_timeout come sopra
}
```

Prima di ricaricare,
sempre `sudo nginx -t`: una config rotta porterebbe giu' anche il
cache-server, che sta nello stesso file.

La barra finale in `proxy_pass http://127.0.0.1:3002/` **non è decorativa**:
è ciò che toglie il prefisso, così Express vede `/health` e non
`/warera-plus-api/health`.

## Migrazioni del database

Girano da sole all'avvio (`db.js: migrate()`), sono ripetibili e non
chiedono niente: dopo lo scp basta il riavvio. Valgono per **tutti e
due** i database — `data/` del live e `data-dev/` del dev — perché ognuno
le esegue quando il suo processo riparte.

Fatte finora:

- `account.is_admin`
- `request.apert_min_damage`, `request.apert_budget`
- `request_allow.nome` — il nome di chi si ammette o si esclude, com'era
  al momento dell'aggiunta. Il server non sa come si chiama un'unità
  militare, quindi senza questa colonna una voce riletta il giorno dopo
  era ventiquattro caratteri esadecimali.
- `wealth_snapshot` — la ricchezza giornaliera dei membri delle unità
  italiane. Tabella NUOVA, quindi nasce dalla `CREATE TABLE IF NOT EXISTS`
  dello schema e non da `migrate()`: un database che esiste già se la
  ritrova al primo riavvio, vuota.

## Il bilancio delle unita' (`wealth.js`)

Uno scatto al giorno della ricchezza di ogni membro delle unita' italiane —
registrate in Italia o italiane *de facto* — alle **02:00 italiane**. La
differenza fra due scatti e' quello che quel giocatore ha guadagnato o
speso nel giorno in mezzo, ed e' l'unico modo di saperlo: il gioco espone
la ricchezza di adesso e nient'altro.

Il **primo giorno** si scatta anche in mezzo, ogni 4 ore, cosi' un
raffronto c'e' gia' la sera stessa invece che il giorno dopo: quegli
scatti hanno un'etichetta con l'ora (`2026-09-04T20`) accanto a quella
del giorno (`2026-09-04`), e ogni colonna dichiara quante ore copre. Il
rodaggio finisce da se' appena in archivio ci sono due giorni, e da li'
la serie mostrata usa solo gli scatti giornalieri.

⚠️ **Lo storico non si recupera a ritroso, si accumula.** I sette giorni
pieni arrivano dopo una settimana, e un giorno saltato e' perso per
sempre. Stesso vincolo dei
bonifici fra tesori (`server/moneyTransfers.js`), e come la' va detto
nell'interfaccia invece di far sembrare un buco di copertura un "non ha
speso niente". Cancellare `wealth_snapshot` butta via dati che non
tornano piu'.

Non serve nessuna variabile d'ambiente nuova: le unita' italiane si
leggono dal cache-server sulla loopback (`http://127.0.0.1:3001`,
sovrascrivibile con `CACHE_BASE`) e la nazione si cerca per codice
(`WEALTH_COUNTRY_CODE`, `IT` di suo). Quindi per questa modifica il
riavvio normale basta.

Costo: una richiesta al cache-server, una ventina di `mu.getById` e i
membri risolti a blocchi di 30 con `user.getUserLite`. Tutte procedure
pubbliche: nessuna chiave, nessun consumo del Worker.

Lo scatto parte da se' al primo avvio con l'archivio vuoto, a qualunque
ora — quel primo intervallo copre meno di 24 ore e la vista lo dichiara.
`/health` riporta `ricchezza` con giorni in archivio, primo e ultimo, e
l'esito dell'ultimo scatto. Un amministratore puo' forzarne uno con
`POST /wealth/scatta`.

## La mia nazione (`nazione.js`, `confini.js`, `nemici.js`, `fonti.js`)

Quello che un **cittadino** di una nazione abilitata vede della sua
nazione, senza bisogno di cariche. Tre rotte, tutte dietro al filtro
nazione:

- `GET /nazione` — tesoro e classifiche in diretta, governo, battaglie in
  corso, ultime 48 ore (danno + pillati), bonifici 72 ore, regioni con basi
  e bunker, confinanti straniere, eventi di confine degli ultimi 14 giorni.
  Un amministratore può passare `?paese=<id>`.
- `GET /nazione/nemici` — per ogni nazione in `warsWith` più il nemico
  giurato: pillole adesso (con le scadenze), danno osservato, potenziale.
  Legge `user.getUserLite` su 90 giocatori per nemico, in cache 10 minuti.
- `GET /nazione/attivazioni` — basi e bunker accesi, spenti e in accensione nelle
  regioni dell'alleanza e delle confinanti, coi cambi degli ultimi 14 giorni: la
  mappa e la linea del tempo della plancia. Riusa la sorveglianza dei confini,
  nessuna richiesta in più al gioco.
- `POST /nazione/canale-confini` — il webhook Discord degli allarmi di
  confine (`webhook` con `scope_type='confini'`). Solo il governo.

La **sorveglianza dei confini** gira da sola ogni 10 minuti anche se
nessuno guarda: `region.getById` in batch sulle regioni delle nazioni
abilitate e su quelle straniere che le toccano (~33 oggi, 1-2 richieste
pubbliche). Due tabelle nuove, `border_state` e `border_event`, nate dalla
`CREATE TABLE IF NOT EXISTS` al primo riavvio. Il primo giro fotografa e
non avvisa. `/health` riporta `confini` con l'ultimo giro e da quando si
sorveglia.

Nessuna variabile d'ambiente nuova: il cache-server si legge sulla
loopback come fa già `wealth.js`.

Le **frecce** sulle tessere ("di quanto è cambiato, rispetto a quando")
leggono tesoro e giocatori attivi dal ticker del cache-server (14 giorni)
e il danno di oggi dalla curva oraria (ieri alla stessa ora). Per tutto il
resto — sviluppo, danno per cittadino, bonus, disordini, tasse, posizioni
in classifica — il gioco non ha storia: `istantanee.js` fotografa i numeri
delle nazioni abilitate ogni ora alle :15 (tabella `nation_snapshot`,
35 giorni). Si accumula dal primo avvio: per un giorno le frecce di quei
numeri confrontano con la fotografia più vecchia e scrivono quale.
`/health` riporta `istantanee` con l'ultima fotografia.

## Le risorse economiche (`risorse.js`)

`GET /risorse`: ricchezza ordinata di cittadini e soldati e riserve private di ogni
nazione (è `/citizen-wealth` del cache-server). Passano presidente, vice e ministri
di una nazione ammessa e gli amministratori; congresso, cittadini e delegati no
(403 `solo_governo`). Il cache-server la dà solo a noi: loopback per il live, IP
pubblico del VPS 2 per il dev (`soloInterno`, `WP_IP_INTERNI`). Nessuna variabile
d'ambiente nuova qui.

## Le operazioni (`operazioni.js`)

La lavagna dei piani della nazione: un'operazione è una catena di passi
(attacco, difesa, rivolta, pillole, contratto, altro) con regione, orario,
priorità, incaricato e stato, più le frecce "questo dopo quello". Le vede
chi vede la nazione (`contestoNazione` in `nazione.js`, stessa regola);
le scrive il governo; lo **stato** di un passo lo sposta chiunque le veda.

- `GET /operazioni` (`?archiviate=1` per includere le archiviate)
- `POST /operazioni` — nuova (`titolo`, `nota`)
- `POST /operazioni/:id` — titolo, nota, `stato` attiva/archiviata
- `POST /operazioni/:id/remove`
- `POST /operazioni/:id/passi` — nuovo passo (`dopo: [id…]` per le frecce)
- `POST /operazioni/:id/passi/:pid` — modifica; senza governo solo `{stato}`
- `POST /operazioni/:id/passi/:pid/remove`

Ogni scrittura risponde con l'elenco intero aggiornato. Tre tabelle nuove
(`operation`, `op_step`, `op_link`) nate dalla `CREATE TABLE IF NOT EXISTS`
al primo riavvio: nessuna migrazione. Le frecce che chiuderebbero un cerchio
si rifiutano (`ciclo`). `/health` → `db.operazioni`, `db.passiOperazioni`.

## Gli accordi (`accordi.js`)

L'archivio dei patti di non belligeranza (sezione "Accordi" del client).
Una parte è una nazione o un'alleanza; i membri di un'alleanza si rileggono
dal gioco ogni volta. **Leggere è pubblico, senza login**; scrive il governo
(`gestisceNazione`) di una delle nazioni coinvolte, senza filtro P.A.S.T.A.

- `GET /accordi` — tutti (pubblico)
- `GET /accordi/:id/controllo` — battaglie del periodo: attacchi diretti e
  danno di una parte contro l'altra rispetto al tetto (pubblico, 3' di memo;
  le classifiche delle battaglie concluse si leggono una volta sola)
- `GET /accordi/me` — cosa può fare chi guarda
- `POST /accordi` · `POST /accordi/:id` · `POST /accordi/:id/remove`

Una tabella nuova (`accordo`) dalla `CREATE TABLE IF NOT EXISTS`: nessuna
migrazione. Cancellare scrive il patto intero nell'`audit`. `/health` →
`db.accordi`. Il CORS resta l'allowlist: la lettura "pubblica" è per il
tool, non per siti terzi.

## Le votazioni (`votazioni.js`)

Le votazioni del congresso e i referendum (vista "Votazioni" di Political).
Corpo elettorale `congresso`, `istituzioni` (congresso + governo) o
`referendum`; scrutinio `palese` o `segreto`; esito `pubblico` o riservato
alle `istituzioni`. Le regole (chi crea, chi vede, il segreto, i tempi dello
scrutinio) stanno nella testata del file.

- `GET /votazioni?nazione=ID` — archivio della nazione + `poteri` di chi
  guarda (login facoltativo)
- `GET /votazioni/:id` — dettaglio, con il corpo elettorale fotografato
- `GET /votazioni/:id/scrutinio` — la sequenza sigillata, da `scrutinioAlle`
- `POST /votazioni` · `POST /votazioni/:id/voto` · `POST /votazioni/:id/ritira`
- `POST /votazioni/:id/chiudi` — "hanno votato tutti": urne chiuse adesso,
  scrutinio fra 10 s (`count_at`). Solo l'autore o l'amministratore, solo a
  partecipazione completa, mai nel referendum
- `POST /votazioni/:id/elimina` — cancella per sempre (solo amministratore,
  a cascata su elettori, voti e schede); nell'audit resta cosa era, mai chi
  ha votato cosa
- `POST /votazioni/canale` — il webhook Discord degli avvisi della nazione
  (scope `votazioni`, lo imposta il governo; url vuoto = toglierlo)

Avvisi su Discord, in inglese, tre per votazione: apertura, INIZIO dello
scrutinio (link per guardarlo in diretta) ed esito a scrutinio FINITO —
mai prima, o rovinerebbe la diretta. Con esito riservato solo il link,
senza numeri; mai il testo della proposta. Colonne `notified_*` in
`votazione` (migrazione automatica): un riavvio non ne rimanda nessuno.

**Due votazioni finte per provare le animazioni** (una palese, una
segreta, voti finti dei membri veri del congresso, scrutinio fra pochi
minuti). Solo sul dev: con `WP_ENV=live` o `DATA_DIR=./data` si rifiuta.

```bash
# sul VPS 2
cd /opt/warera-plus-api-dev && sudo -u warera-dev DATA_DIR=./data-dev WP_ENV=dev node --disable-warning=ExperimentalWarning votazioniFinte.js --tra 3
```

Cinque tabelle nuove dalla `CREATE TABLE IF NOT EXISTS`, nessuna migrazione.
Un giro ogni 20 s apre le programmate (fotografa il congresso dal gioco) e
sigilla le scadute: `/health` → `votazioni` (`errore` che resta = il gioco
non risponde all'apertura, e la votazione resta "in apertura" senza
accettare voti). ⚠️ `votazione_scheda` si svuota al sigillo apposta: le
schede segrete da lì esistono solo rimescolate dentro `votazione.result`.

## Il bot Discord dei contratti (`bot.js`)

Porta server-a-server per il bot che gira sul **secondo VPS**
(`server/discordBot/`, che ha il suo README). Autenticata da un segreto
condiviso, **`BOT_TOKEN`**, nell'`env` di ogni istanza in
`/etc/warera/<servizio>.env` (uno per live, uno per dev: `openssl rand -hex 32`).
Senza `BOT_TOKEN` tutte le rotte `/bot/*` rispondono 503 e il tool funziona
come prima, con i webhook.

- `GET /bot/eventi?dopo=<id>` — gli avvisi in coda (`bot_event`), già arricchiti
  con canale, richiesta aggiornata e chi **taggare** (`approvaPer` del governo
  + deroghe, solo chi ha collegato Discord); `?dopo=ultimo` per la prima
  partenza
- `POST /bot/azione` — `approve` / `reject` / `opened` / `cancel` per conto di
  un id Discord: stesse funzioni e stessi permessi della pagina
  (`requests.js: azione*`), più il filtro nazione
- `GET /bot/battaglie` — dove l'unità del comandante può chiedere (il menu di
  "Request a contract")
- `POST /bot/richiesta` — nazione che paga, etichetta e totale li ricava il server
- `POST /bot/modifica` — corregge una richiesta ancora `pending`, solo chi l'ha fatta
- `GET /bot/mie` — le richieste vive di chi chiede ("Edit mine" / "Withdraw mine")
- `GET /bot/coda?vista=unit|nation` — `/contract-queue`: richieste con posizione
  in coda (ordine di arrivo fra le `pending` della nazione) e mediana dei tempi
  di decisione a 7 giorni; `unit` per i comandanti (`chiedePer`), `nation` per
  chi approva o gestisce la nazione
- `GET /bot/scrivania?scope&scopeId` — i dati dello sportello (governo che può
  approvare, richieste vive + chiuse nelle ultime 24 h)
- `POST /bot/scrivania/stato` — apre/chiude lo sportello (solo governo): con lo
  sportello chiuso anche `azioneCrea` del **sito** risponde `sportello_chiuso`; imposta anche i **tetti** (`maxDamage`, `maxRate`; assenti = invariati, null = nessuno):
  `azioneCrea`/`azioneModifica` rispondono `422 oltre_il_tetto` (`campo`, `tetto`). `GET /bot/limiti?scopeId` li legge
- `GET /bot/approvatori?scopeId` — chi viene taggato e chi no
- `GET /bot/contratti-attivi?scopeId` — i contratti vinti e ancora in corso di una
  nazione (round dell'asta = round corrente della battaglia); `POST /bot/chiedi-burst`
  — "Ask burst": solo governo, rivalida che sia attivo, limite 10 min per contratto,
  risponde chi avvisare (`tag` e `destinatari` coi nomi) e i dati per il DM; le
  aste vinte si leggono a cursore, tutte
- `POST /bot/canale` — il canale degli avvisi di nazione (governo) o unità
  (comandante); l'ambito lo decide il server da chi chiama.
  Per la nazione c'è `battleId` (vuoto = board generale): una board per battaglia,
  verificata in corso e con la nazione fra i contendenti. `GET /bot/battaglie-nazione`
  per l'autocompletamento. `scrivania`, `limiti`, `scrivania/stato` e `contratti-attivi`
  prendono `board` / `battleId` (assente in `scrivania` = tutte le richieste della nazione)

Tre tabelle dalla `CREATE TABLE IF NOT EXISTS` (`bot_channel` per le unità, `bot_board` per le board delle nazioni — una per battaglia, vedi il README del bot —,
`bot_event`): nessuna migrazione. Gli eventi si potano da soli a 7 giorni.
`avvisa()` manda un avviso al bot **solo se** il bot ha chiesto negli ultimi 90
secondi **e** l'ambito ha un canale del bot; altrimenti va al webhook come
prima. `/health` → `bot` (`token`, `ultimoContatto`, `vivo`) e
`db.canaliBot`, `db.eventiBot`.

`BOT_TOKEN` sta in `/etc/warera/warera-plus-api.env`: dopo averlo cambiato basta il
riavvio del servizio.

## Chi viene taggato per i contratti (`tag.js`)

Di partenza solo i ministri della difesa. Il governo sceglie **cariche** intere e
**singoli giocatori**, dal sito (Contratti → Impostazioni) o dal bot
(*Government → Who's tagged*): è la stessa scelta, tabella `tag_scelta`, una riga per
nazione; niente riga = predefinito.

- `GET /tag/:countryId` — cariche, giocatori fra cui scegliere e chi è taggato adesso
- `POST /tag/:countryId` — `{ ruoli, persone }` oppure `{ predefinito: true }`

Si può scegliere solo fra chi **può aprire i contratti** (`approvaPer`: presidente,
vice, diritto `manageMercenaryContracts`, deroghe), e lo si ricontrolla a ogni avviso:
chi perde il diritto non viene più taggato anche se è ancora nella scelta. Si tagga solo chi
ha collegato Discord al tool.

`POST /requests/:id/edit` corregge dal sito una richiesta ancora in attesa, solo chi
l'ha fatta: stessa funzione del bot (`azioneModifica`).

## Contratto rubato: si rimette in coda (`watcher.js: riaccodaRubata`)

Quando il verdetto è `altra_unita` (l'asta approvata l'ha vinta un'altra unità) il
watcher crea una **nuova richiesta** `pending` con gli stessi dati (burst, nota,
taglia…) e la **stessa ora di arrivo** di quella rubata: la posizione in coda è
l'ordine di arrivo, quindi torna dove stava, di solito in cima. La rubata resta
chiusa con il suo esito (è la storia); la nuova porta `request.requeue_of` (colonna
nuova, migrazione automatica) e `riAccodata: true` nella forma pubblica.

- **Da riapprovare**: il governo la vede come una richiesta nuova (carta, tag, lista
  della coda) con la dicitura "stolen contract put back in the queue".
- **Avvisi**: canale della nazione e dell'unità (testo con "put back in the queue"),
  messaggio privato a richiedente + comandanti (`dm.js`, tipo `rubata`).
- **Condizioni**: non si riaccoda due volte la stessa (`requeue_of`), e non se la
  **battaglia è finita** (se non si riesce a saperlo, cache-server giù, si riaccoda
  comunque: il governo può rifiutarla, non può riavere una richiesta persa in silenzio).
- Solo `altra_unita`: `parametri_diversi`, `nessuna_offerta` e `mai_aperta` non
  si riaccodano.

## I giornali (`giornali.js`)

Redazioni di giocatori e bozze condivise, per News → Scrivi e Redazioni. Le tabelle le
crea `db.js` all'avvio. Le rotte stanno sotto `/giornali` e accettano corpi fino a
700 KB (una bozza è HTML): se nginx ha un `client_max_body_size` più basso, i
salvataggi lunghi falliscono con 413. Si entra in un giornale solo accettando un
invito, e l'amministratore non può leggere le bozze altrui.

## Aggiornare

```bash
scp -i ../serverOracle/ssh-key-2026-08-18.key server/plusApi/*.js server/plusApi/package.json \
  ubuntu@79.72.45.17:/home/ubuntu/warera-plus-api/
```

⚠️ `*.js` e non `*` — `ecosystem.config.js` sta solo sul VPS e non va
sovrascritto, e le cartelle `data/` e `data-dev/` non si toccano mai.

Poi il preflight, e solo se stampa `PREFLIGHT-OK`:

```bash
ssh -i ../serverOracle/ssh-key-2026-08-18.key ubuntu@79.72.45.17 \
  "cd warera-plus-api && node --check index.js && node --check auth.js && node --check db.js && node --check wealth.js && node --check fonti.js && node --check confini.js && node --check nemici.js && node --check nazione.js && node --check istantanee.js && node --check operazioni.js && node --check accordi.js && node --check risorse.js && node --check votazioni.js && node --check votazioniFinte.js && node --check notify.js && node --check requests.js && node --check watcher.js && node --check bot.js && echo PREFLIGHT-OK"
```

```bash
ssh -i ../serverOracle/ssh-key-2026-08-18.key ubuntu@79.72.45.17 \
  "sudo systemctl restart warera-plus-api && sleep 5 && journalctl -u warera-plus-api -n 20 --no-pager"
```

Il **dev**, che va aggiornato e provato PRIMA, sta sul VPS 2 (dalla cartella
`../Server`: il percorso della chiave deve essere relativo):

```bash
K=ssh-key-2026-08-18.key; P="ssh -i $K -W %h:%p ubuntu@79.72.45.17"
tar -C ../wareraplus/server/plusApi -czf - --exclude=node_modules --exclude='*.md' . | ssh -i $K -o "ProxyCommand=$P" ubuntu@10.0.0.10 \
  "sudo tar -xzf - --no-same-owner -C /opt/warera-plus-api-dev && cd /opt/warera-plus-api-dev && for f in *.js; do node --check \$f || exit 1; done && sudo systemctl restart warera-plus-api-dev && sleep 5 && sudo journalctl -u warera-plus-api-dev -n 20 --no-pager"
```

Backup del dev: `backup-dev.sh` ogni notte sul VPS 2 (`data-dev/backup/`, 14 copie),
senza la classifica della ricchezza, che è la stessa del live.

I segreti e gli origin si cambiano in `/etc/warera/<servizio>.env`
(`sudo nano …`) e valgono dal riavvio: lo stesso comando qui sopra.

## Verifica

```bash
curl -s https://warera-oracle.duckdns.org/warera-plus-api-dev/health
```

Dichiara cosa manca senza stampare mai un valore: `discord.clientSecret`
(`caricato` / `SEGNAPOSTO` / `MANCANTE`), `sessionSecret` (`caricato` / `EFFIMERO`, cioè le
sessioni cadono ad ogni restart), `allowedOrigins` e i conteggi del database.
Dopo un redeploy che perde una env var il sintomo sarebbe altrimenti "il
login non funziona", e si perde un'ora a cercarlo nel posto sbagliato.

## Se qualcosa non va

**`Invalid OAuth2 redirect_uri`** — `PUBLIC_BASE` non combacia col redirect
registrato su Discord. Deve essere identico carattere per carattere:
`/health` stampa quello che il server sta usando.

**Il login torna con `wp_auth_error=origin_non_ammessa`** — l'URL da cui è
partita la richiesta non è in `ALLOWED_ORIGINS`. Succede quando cambia il
dominio del deploy.

**Deslogga di continuo** — `SESSION_SECRET` non è nell'ambiente e ne viene
generato uno nuovo ad ogni avvio. `/health` lo dice: `EFFIMERO`.
