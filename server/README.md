# warera-cache-server

Non fa parte del build di `wareraPlus` (Vite/Vercel) — gira su un VPS separato
(vedi CLAUDE.md/memoria di progetto per l'infrastruttura: nginx + systemd +
`warera-oracle.duckdns.org/warera-cache/`). Tenuto qui solo per versionarlo
insieme al client che lo consuma (`src/diplomacy/cacheClient.js`), non per
deployarlo da qui — il deploy resta manuale sul VPS.

## Deploy di un aggiornamento

> **Danni per unità (`muBattleDamage.js`, 2026-10-18).** Oltre al modulo,
> UNA volta sola il seme del recupero (nel repo sta in `import/`, sul VPS
> accanto agli altri import, nella cartella del server):
>
> ```bash
> scp -i ../Server/ssh-key-2026-08-18.key server/import/muBattleSeed.js ubuntu@79.72.45.17:/home/ubuntu/warera-cache-server/
> ssh -i ../Server/ssh-key-2026-08-18.key ubuntu@79.72.45.17 "cd warera-cache-server && node --max-old-space-size=700 muBattleSeed.js"
> ```
>
> Legge `bootstrap-raw-battles.json` (255 MB) in un processo suo e scrive
> `cache/mu-backfill-seed.json`. Si può lanciare prima o dopo il riavvio: se
> la coda del recupero esiste già, il modulo ci aggiunge il seme al giro dopo.

Host attuale: `ubuntu@79.72.45.17` (`warera-oracle.duckdns.org`), chiave e
appunti in `warera/Server/`. In pratica:

Entrambi i comandi si lanciano **dal PC, dalla root del repo**
(`warEra/wareraPlus/`) — non da dentro una sessione ssh sul VPS, dove la
cartella `server/` non esiste. La chiave sta una cartella più in su, in
`warera/Server/`, da cui il `../` nel percorso.

```bash
scp -i ../Server/ssh-key-2026-08-18.key server/*.js server/package.json ubuntu@79.72.45.17:/home/ubuntu/warera-cache-server/
ssh -i ../Server/ssh-key-2026-08-18.key ubuntu@79.72.45.17 "cd warera-cache-server && for f in *.js; do node --check \$f || exit 1; done && echo PREFLIGHT-OK"
```

Sempre **tutti** i moduli: i loro `require` stanno in cima al file, quindi basta
che ne manchi uno perché il processo muoia al caricamento. Il controllo è solo
`node --check`, che si ferma alla sintassi: eseguire il server per provarlo
aprirebbe la porta 3001 e i cron accanto a quello vivo.

Solo se stampa `PREFLIGHT-OK`:

```bash
ssh -i ../Server/ssh-key-2026-08-18.key ubuntu@79.72.45.17 "sudo systemctl restart warera-cache && sleep 20 && journalctl -u warera-cache -n 40 --no-pager"
```

Prima di copiare, un `md5sum` dei due lati dice quali file sono davvero
cambiati — e soprattutto se sul VPS c'e' una modifica che il repo non ha,
che una copia cieca cancellerebbe in silenzio.

`package.json` dichiara `"type": "commonjs"` — sul VPS non serviva
finché la cartella era senza package.json, ma copiarlo mette al riparo dal
caso in cui qualcosa ne crei uno.

1. Copia i file sul VPS, nella cartella dove già gira
   (sovrascrive il file esistente — la cartella `cache/` con i dati salvati
   NON va toccata, resta dov'è).
2. `sudo systemctl restart warera-cache` (vedi "I servizi" qui sotto).
3. Verifica: `curl https://warera-oracle.duckdns.org/warera-cache/health`.

## I servizi (systemd, dal 2026-12-23)

Fino al 23 dicembre 2026 i processi li teneva **pm2**. Costava ~45 MB di RAM,
su un VPS che ne ha 954, per fare quello che systemd fa già.

| servizio | cartella | porta | ambiente |
|---|---|---|---|
| `warera-cache` | `~/warera-cache-server` | 3001 | `/etc/warera/warera-cache.env` |
| `warera-plus-api` | `~/warera-plus-api` | 3002 | `/etc/warera/warera-plus-api.env` |

`warera-plus-api-dev` dal 2026-12-23 sta sul **VPS 2**: vedi `plusApi/README.md`.

```bash
systemctl status warera-cache                  # vivo? da quando? quanta memoria?
sudo systemctl restart warera-cache
journalctl -u warera-cache -f                  # il log in diretta (prima: pm2 logs)
journalctl -u warera-cache --since "1 hour ago" -p err
sudo nano /etc/warera/warera-plus-api.env      # chiavi e variabili (solo root), poi restart
```

Dove questo file e i commenti nel codice dicono ancora `pm2 restart X`, vale
`sudo systemctl restart X`. Le variabili d'ambiente stanno SOLO in `/etc/warera/`:
`ecosystem.config.js` non lo legge più nessuno.

## Memoria e disco: cosa è stato fatto (2026-12-23)

Il VPS non ha un problema di spazio, ha un problema di **memoria**: quando la
RAM finisce il kernel sposta pagine su disco, e ogni richiesta che le tocca
aspetta. Per questo:

- **zswap** (`/etc/systemd/system/zswap.service`): le pagine destinate alla
  swap si comprimono in RAM (lz4, fino al 25%) e vanno su disco solo se non ci
  stanno. Stato: `sudo grep -r "" /sys/kernel/debug/zswap/`;
- **`cache/archivio.sqlite`** (`archivio.js`): diplomazia e battaglie giorno per
  giorno, ticker, danni, spostamenti. Erano JSON riletti e riscritti interi per
  ogni riga nuova. ⚠️ Sono dati che non si rifanno: è nel backup, non toglierlo.
  Gli originali migrati stanno in `cache-migrati/`. Per tornare indietro:
  `node archivio.js esporta <cartella>` riscrive i JSON com'erano;
- il **censimento aziende** gira in un processo suo (`companyCensusProcess.js`),
  che finito il giro restituisce tutta la memoria. Di notte in `ps` se ne vedono due;
- in memoria restano solo le versioni **compresse** di file serviti e classifiche;
- `writeCache` scrive con tmp + rename: un arresto a metà non tronca più un file;
- spenti i servizi di sistema che qui non servono: `multipathd`, `ModemManager`,
  `fwupd`.

`server/misura.sh <nome> <minuti>` (sul VPS in `~/misura.sh`) misura swap, disco e tempi di risposta: va lanciato
prima e dopo una modifica che tocca la memoria (i risultati in `~/misure/`).

## Radar dei proxy (`/proxy-index`)

`pollProxyIndex()` gira ogni 6 ore (:45) e calcola, per ogni nazione, quale
altra nazione la controlla e con che sicurezza. Il client ha già un suo
punteggio (`src/proxy/radar.js`) su tre segnali pubblici; qui se ne aggiunge
il più forte, **la lingua di chi governa**, che dal browser costerebbe una
`user.getUserById` per ogni membro di governo (~1.600 chiamate).

Costo: due richieste per i governi (`government.getByCountryId` in batch da
100) più le lingue ancora sconosciute, in batch da **35** — non 100:
verificato dal vivo che 100 `user.getUserById` in un solo GET batch superano
la lunghezza massima dell'URL e tornano **HTTP 414**. La mappa
utente→lingua è persistente (`cache/user-locales.json`, TTL 30 giorni),
quindi il primo giro dopo il deploy costa ~50 richieste e i successivi quasi
niente: le elezioni rinnovano circa 1,4 volti per nazione a tornata.

Il primo giro parte all'avvio **solo se l'indice non esiste ancora**, così un
`pm2 restart` non ripaga quel conto ogni volta.

Se questo endpoint non risponde il client non se ne accorge: ricalcola in
proprio i tre segnali che sa fare e mostra quelli (misurato: 145 ms).

## Novità: directory unità militari (`/mu-directory`)

`pollMuDirectory()` gira ogni 30 minuti (:12 e :42) e pagina a cursore
`mu.getManyPaginated` via Worker — oggi 1379 unità, 14 pagine. Salva una
versione ridotta (nome, nazione, regione, numero membri, avatar, le sei
`rankings` mu*): 557 KB invece dei 2,0 MB grezzi, perché i ~16k userId dei
membri sono i tre quarti del payload e non servono a una lista.

Il DETTAGLIO di una singola unità non passa da qui: il client chiama
`mu.getById` on-demand solo per l'unità che apre (i membri cambiano di
continuo). Finché questo file non è deployato, `/mu-directory` risponde 404
e il client ricade da solo sulla paginazione diretta — funziona, ma sono 14
richieste per ogni utente invece di una.

### Nazionalità "de facto" dei membri

Sempre dentro `pollMuDirectory`: per ogni unità si conta da quali nazioni
vengono i suoi membri, così il tool può segnalare le MU registrate sotto una
nazione ma composte in maggioranza da cittadini di un'altra (verificato:
6 delle prime 25 per danni settimanali).

La nazione di un utente si sa solo da `user.getUserLite`, una chiamata per
utente, ~4,3 KB l'una: risolvere tutti i 16k membri ad ogni giro sarebbe
~65 MB ogni 30 minuti. Si tiene quindi la mappa persistente
`mu-user-countries.json` (`userId → [countryId, timestamp]`) e ogni giro ne
risolve al massimo `MU_USER_LOOKUP_BUDGET` = 2000 fra sconosciuti e più
vecchi di 14 giorni.

**Conseguenza al primo avvio dopo il deploy**: servono ~8 giri (≈4 ore)
perché la mappa si riempia; nel frattempo la composizione esce parziale —
il campo `known` dice su quanti membri è calcolata, e il client mostra le
percentuali su quelli. La mappa viene potata ad ogni giro dei membri non
più tesserati, quindi non cresce indefinitamente (~16k voci, ~700 KB).

### Stile di gioco: guerra / economia (`/mu-playstyle-by-country`)

Dalla **stessa** risposta `user.getUserLite` già scaricata per la nazionalità
si ricava anche come gioca l'utente, guardando dove ha messo i punti abilità
(`classifyPlaystyle`). Costo aggiuntivo in chiamate: zero.

Il metodo, con le verifiche che lo sostengono, è documentato in
`src/mu/playstyle.js` — in breve: contano solo i `level` delle skill (non
`value`/`total`, che includono armi, equipaggiamento e basi che hanno tutti),
un livello *n* costa `n(n+1)/2` punti (verificato contro `spentSkillPoints`
su 900 utenti, 900 su 900), le skill neutre restano fuori, e le soglie 0,3 /
0,7 vengono dalla distribuzione reale, che è bimodale.

La mappa passa quindi da `[countryId, ts]` a `[countryId, ts, stile]`.
**Migrazione automatica**: le voci a due elementi scritte dalla versione
precedente vengono rimesse in coda di risoluzione con priorità, quindi dopo
il deploy la mappa si aggiorna da sola in ~8 giri senza cancellare niente.

Due uscite: il conteggio per unità (campo `playstyle` di ogni voce di
`/mu-directory`) e l'aggregato per nazione (`/mu-playstyle-by-country`,
qualche KB — sta in un endpoint suo perché il pannello nazione non deve
scaricare 1 MB di directory per mostrare tre numeri).

### Censimento cittadini (`/citizens`)

`user.getUsersByCountry` elenca **tutti** i cittadini di una nazione (solo
`_id` e `createdAt`, 100 per pagina, a cursore). Non e' un campione: e'
l'elenco vero. Misurato dal vivo — Italia 430 cittadini contro i 401 di
`rankings.countryActivePopulation`, e su 14 nazioni il rapporto sta stabile
a 1,07: la classifica conta gli **attivi**, questo conta gli **iscritti**.

`pollCitizens` (ogni ora, :36) chiede la pagina successiva di tutte le
nazioni che ne hanno ancora una, in batch da 100 procedure: il censimento
completo del mondo sono **13 richieste, 1,3 MB, 4 secondi** (16.784
cittadini in 180 nazioni, 12 giri). Endpoint `/citizens` → per nazione
`{ n, new24h, new7d }` (gli elenchi di userId restano sul server).

Cosa cambia a valle:

- **utente → nazione arriva gratis**: prima la si scopriva spendendo una
  `user.getUserLite` per ogni membro di unita' militare, con ~4 ore di
  riscaldamento dopo ogni deploy. Ora il censimento la porta al primo giro,
  ed e' anche piu' corretta: chi cambiava paese restava contato nel vecchio
  (misurato: una nazione al 104% dei suoi cittadini reali).
- **stile di gioco sul censimento**: `playstyleByCountry` itera sui
  cittadini censiti, non piu' sui soli tesserati, e ogni voce porta `total`
  = cittadini della nazione. Il client mostra la copertura vera ("430 su
  430") al posto della formula "sui cittadini tesserati in una unita'
  militare". Copertura misurata dopo il primo giro: **100%**.
- la coda di risoluzione skill copre ora cittadini censiti + membri MU
  (~19k voci): stesso ordine di grandezza di prima, non lavoro in piu'.

### Chi e' arrivato e chi se n'e' andato (`/citizen-moves`)

`server/citizenMoves.js`. Richiesta dell'utente: «una lista di tutti i
giocatori che si sono trasferiti o che hanno lasciato il paese negli
ultimi 7 giorni». WarEra non pubblica niente del genere — `getUserLite`
dice dove uno sta **adesso**, e basta. Un trasferimento quindi non e' un
dato che si scarica: e' una **differenza fra due fotografie**, e qualcuno
deve aver scattato la prima.

Le fotografie ci sono gia': e' il censimento qui sopra, che ogni ora
ricostruisce l'elenco completo dei cittadini di ogni nazione e finora
buttava via tutto tranne il conteggio. **Zero chiamate nuove.**

Endpoint: `/citizen-moves?countryId=…&days=7` → `{ coverageFrom,
arrivals: [{u, username, avatarUrl, from, at}], departures: [{…, to}] }`.
`to: null` = sparito dal censimento (account cancellato), non trasferito.
I nomi si risolvono solo per gli id che compaiono nella risposta (poche
decine), via `resolveUsersLite`.

⚠️ **Accumula e non recupera**, come i bonifici fra tesori e il danno
orario: prima del primo scatto non c'e' niente da confrontare, i sette
giorni pieni arrivano una settimana dopo il deploy e un'ora saltata e'
persa. `coverageFrom` dice da quando in qua l'archivio guardava, e il
client lo dichiara in una fascia invece di mostrare una lista vuota.
Retention 30 giorni (la vista ne chiede 7: allargare la finestra non
richiede di riaccumulare).

⚠️ **La guardia contro le partenze finte.** `pollCitizens` sfoglia a
cursore e una pagina persa viene saltata in silenzio: diffare una
fotografia monca trasformerebbe duecento cittadini "spariti" in duecento
partenze inventate — credibili, quindi il tipo di errore peggiore. Se il
censimento nuovo e' sotto il 90% del precedente nel totale, o sotto il 70%
in una singola nazione da almeno 25 cittadini, **il giro si scarta intero**
e la fotografia buona resta quella di prima. Meglio un'ora di buco che una
lista inventata.

`/health` riporta `citizenMoves` con movimenti in archivio, dimensione
dell'ultima fotografia e `copreDa`.

Chi la mostra: il blocco "sotto osservazione" in cima al pannello nazione
(`src/panel/nationWatch.js`). Senza rideploy l'endpoint risponde 404 e la
sezione non compare — il resto del pannello e' identico.

### Nome e avatar dei giocatori (`/users-lite`)

I grafici parlamento mostrano faccia e nome di ogni eletto e di ogni membro
del governo. Il client li prendeva da `user.getUserLite`, una chiamata per
utente accorpata in batch da 50: per un blocco di venti nazioni sono ~300
utenti in sei richieste al Worker, e ogni utente arriva **intero** (~3,8 KB:
skill, ranking, statistiche) per i due campi che servono.

`resolveUsersLite` tiene una mappa `userId → [username, avatarUrl, ts]` con
TTL 7 giorni (nome e avatar cambiano di rado) e la serve in una richiesta
sola; gli utenti mancanti li scarica il server, con un tetto di 300 per
richiesta. Misurato su 36 eletti: **191 KB in 343 ms** dal Worker contro
**5,4 KB in 79 ms** da qui.

Insieme a `/elections?countryIds=` e `/elections-detail?ids=` (stessa
ragione: una richiesta per l'intero blocco invece di una per nazione), il
parlamento di un blocco da 12 nazioni è passato da ~27 richieste HTTP a 5.

### Danno di oggi (`/daily-damage`)

WarEra pubblica il danno **settimanale** cumulato di ogni nazione, mai quello
giornaliero. Il giorno di gioco però cambia alle **02:00 italiane**, quindi
alle 02:01 `Europe/Rome` (fuso esplicito nel `cron.schedule`: il server può
stare ovunque) `snapshotDailyDamage` fotografa il settimanale di tutte le
nazioni dalla cache `countries` già aggiornata — zero chiamate a WarEra.

Nello stesso scatto (stesso istante, altrimenti "danno di oggi" di una
nazione e delle sue unità non sarebbero confrontabili) c'è anche il
settimanale di ogni **unità militare**, preso dalla cache `mu-directory`:
`byCountry` e `byMu`.

Il client sottrae voce per voce (`src/shared/dailyDamage.js`, usato da
pannello nazione, pannello alleanza/sfera, statistiche alleanze e scheda
unità): differenze negative — reset settimanale del contatore — contano
zero, e chi non ha voce nello scatto resta fuori invece di far entrare in
"oggi" tutto il suo cumulato.

Al primissimo avvio, se il file non esiste, se ne fa uno subito: vale meno
(parte dall'avvio, non dal cambio giorno) e infatti il client scrive
"Since HH:MM" invece di "Today" finché non passano le 02:00.

### Storico danni (`/damage-history`)

`daily-damage-baseline.json` si riscrive ogni notte: serve al "danno di oggi"
e basta. Lo stesso scatto delle 02:01 si **accoda** anche in
`cache/damage-history.json`, una riga per giorno di gioco, mai potata
(`archiveDailyDamage`): per ogni unità militare `[settimanale, totale,
membri]`, per ogni nazione `[settimanale, totale]`. Il gioco non dice quanto
ha fatto una MU in un giorno passato, e fino al 2026-10-12 l'unico storico
erano i backup settimanali, che ruotano dopo quattro copie.

Si salva anche il **totale di sempre** (`muDamages` / `countryDamages`)
perché non si azzera al reset della settimana: danno fra due giorni qualsiasi
= totale(dopo) − totale(prima), senza sapere quando è caduto il reset. Il
primo scatto di un giorno vince (un riavvio non lo riscrive). ~40 KB al
giorno, ~15 MB l'anno; il file sta in `cache/`, quindi `backup.sh` lo prende
già.

`src` dice da dove viene il giorno: `daily` (lo scatto delle 02:01),
`backup` (ricostruito a posteriori dai backup settimanali: 20 e 27 set, 4 e
11 ott 2026, MU e nazioni) o `dump` (dal dump PostgreSQL di terzi: solo
nazioni, solo totale, giornaliero dal 19 giu al 17 set 2026, `t` messo a
mezzogiorno UTC). Ora diversa da giorno a giorno: chi fa differenze usa `t`.

`/damage-history?mu=<id>` o `?country=<id>` → `{ tz, id, kind, days: [{ day,
t, src, weekly, total, members? }] }`. Una serie per richiesta: il file
intero non va mandato al browser.

### Danno ora per ora e giocatori pillati (`/damage-timeline`)

`server/damageTimeline.js`. Due serie sulla stessa griglia oraria, perché la
domanda che ci si fa è una sola: **il picco di danno di una nazione cade dove
cade il picco di pillole?** Se sì quella nazione si coordina; se le barre
hanno una punta e la linea delle pillole resta piatta, quella punta è
arrivata da fuori (mercenari, alleati) o senza preparazione.

Come il danno di oggi qui sopra, **non costa una sola chiamata a WarEra**: il
danno lo campiona dalla cache `countries` una volta all'ora, le pillole
escono da un campo delle risposte `user.getUserLite` che il giro dei
cittadini scarica già per lo stile di gioco e che finiva nel cestino.

Le due metà però si comportano in modo **opposto**, ed è la cosa da sapere
prima di guardare il grafico appena dopo un deploy.

**Il danno accumula e non si recupera.** Esiste solo il cumulato settimanale,
quindi il danno di un'ora è la differenza fra due letture: un'ora in cui
nessuno stava guardando è persa per sempre, esattamente come i bonifici fra
tesori. Il campione va a `:02` (subito dopo `pollCountries` a `:00`) proprio
perché l'intervallo fra due campioni coincida con l'ora solare e il secchio
sia etichettato con l'ora che contiene davvero. Se i due campioni distano
molto meno o molto più di un'ora — riavvio pm2, server fermo — quell'ora
resta **assente**: spalmare 18 minuti di danno sull'etichetta di un'ora
intera darebbe un numero sbagliato e credibile, che è il tipo di errore
peggiore. Il client disegna il buco come buco.

Al reset settimanale il cumulato riparte da zero: in quell'ora il valore
nuovo è già il danno fatto dal reset in poi, quindi si usa quello e l'ora si
marca `r: 1` (il pezzo prima dello zero è perso, e la vista lo dichiara).
Il reset si riconosce dal fatto che scendono TUTTE le nazioni insieme: una
sola che scende è una correzione del gioco, non l'inizio della settimana.

**Le pillole invece si ricostruiscono all'indietro, e ci sono subito.** La
pillola è l'item `cocain`: `gameConfig.items.cocain.flatStats` dà
`percentAttack: 60`, `buffDurationHours: 8`, `debuffDurationHours: 15.5`
(riletti ogni 6 ore, non scritti a mano: se il gioco ribilancia, ribilancia
anche questo). `user.getUserLite` porta:

```
buff attivo   → buffs: { buffCodes: ['cocain'],   buffEndAt }
dopo-sbornia  → buffs: { debuffCodes: ['cocain'], debuffEndAt }
```

Sono timestamp **futuri e fissi**, quindi l'ora della presa si calcola
all'indietro ed è esatta al millisecondo:

```
in buff   → presa = buffEndAt   − 8h
in debuff → presa = debuffEndAt − 8h − 15,5h   (= − 23,5h)
```

Un giocatore osservato in un qualunque momento delle 23,5 ore successive
racconta quindi la stessa pillola, e siccome ogni cittadino viene
rirosolto entro `REFRESH_WINDOW_MS` (2 ore) non ne sfugge nessuna. La
chiave di dedup è `userId|presa`, potata a 26 ore.

Conseguenza pratica: **la curva delle ultime 23 ore è piena dopo ~2 ore dal
deploy**, comprese le pillole prese prima che il modulo esistesse. Solo la
coda delle ultime ~2,5 ore può ancora crescere (`pill.settledUntil`), e il
client la tratteggia invece di farla leggere come un calo serale.

La risposta espone tre date che dicono cose diverse e vanno tenute distinte:
`coverageFrom` (da quando c'è il danno), `pill.seenFrom` (da quando un
conteggio di pillole a zero vale zero davvero) e `pill.completeFrom` (da
quando il giro dei cittadini ha coperto tutta la popolazione almeno una
volta). Un'ora fuori copertura torna `null`, mai `0`.

`/health` riporta `damageTimeline` con ore in archivio, nazioni, pillole
nella finestra di dedup e le durate in uso.

⚠️ **Non provare a riempire il danno orario dall'archivio battaglie.** `ad` e
`dd` di `battleArchive.js` sono il totale di uno schieramento a battaglia
CONCLUSA: spalmarli sulle ore della battaglia darebbe una curva credibile e
inventata, in cui si vedrebbe il picco delle battaglie aperte invece di
quello dei colpi. È la stessa trappola di `countryBounty`.

### Quando si ricontrolla un utente

Non un TTL fisso, ma il regolamento del gioco (`gameConfig.getGameConfig()
.user.resetSkillDaysCooldown = 7`, verificato dal vivo):

- chi ha resettato le skill **meno di 7 giorni fa** non può averle
  ricambiate: si salta, è una certezza, non una stima (~27% dei membri in
  regime stazionario);
- chi **può** aver cambiato (mai resettato, o cooldown scaduto) viene
  ricontrollato entro `REFRESH_WINDOW_MS` = **2 ore**, a fette di
  `pool / 4` per giro (pollMuDirectory gira ogni 30 min), i più in ritardo
  per primi. Due ore e non un giorno perché quello che conta non è il
  singolo utente — che può cambiare al massimo una volta a settimana — ma
  l'aggregato per nazione, cioè accorgersi mentre sta succedendo che venti
  persone hanno spostato le skill sulla guerra.

`MU_USER_LOOKUP_BUDGET` (20.000) è solo un tetto di sicurezza per il cold
start e le migrazioni di schema, non il regolatore normale. Misurato:
~286 ms per chunk da 100 verso il Worker, quindi anche risolvere l'intera
popolazione (16k membri, 162 chunk) sono ~46 s e ~210 richieste/min, sotto
il limite di 500/min — e `pollMuDirectory` gira a :12/:42, minuti in cui
nessun altro poll tocca il Worker.

### Storico: `/mu-playstyle-history?countryId=…&since=…`

Una nazione può avere battaglie ovunque e restare economica (l'Italia, con
guerre in corso, ha comunque la maggioranza dei cittadini sull'economia):
il "war mode" non si legge dalle guerre ma da dove la gente mette i punti
abilità. Da qui lo storico, che risponde a "quanti sono passati alla
guerra da ieri?".

Costa **zero chiamate**: `playstyleByCountry()` gira già ad ogni poll sulla
mappa in RAM, l'unica aggiunta è non buttare via il valore precedente. Si
scrive una riga solo quando i numeri di quella nazione **cambiano**
(delta encoding): salvare 48 fotografie identiche al giorno per 151 nazioni
gonfierebbe il file senza aggiungere informazione. Formato compatto per
nazione: `[ts, war, eco, mixed, undecided, known]`, ritenzione 90 giorni (30 fino al 2026-10-29; il passato già potato non torna) —
ma l'ultimo campione di ogni nazione si tiene **sempre**, altrimenti una
nazione ferma da più di un mese sparirebbe invece di risultare "ferma".

## Novità di questa versione (vedi commento in testa al file)

- Fix: `pollBattles()` leggeva un campo (`regionId`) che non esiste su una
  battaglia — `/battle-regions` era sempre vuoto.
- Nuovo: storico eventi ticker (guerre/sworn enemy/popolazione/tesoro)
  calcolato qui invece che nel browser di ogni utente — stesso file
  `ticker-history.json` già usato per le elezioni, nuovo campo `category`.
- Nuovo: storico ownership delle regioni (backend della time machine) —
  `region-history-keyframes.json` (checkpoint settimanali) +
  `region-history-events.json` (ogni cambio di proprietario, per sempre).
  Endpoint: `/region-history/range`, `/region-history/at?ts=`,
  `/region-history/events?since=&until=`.

## File di cache creati la prima volta che girano i poll nuovi

Non serve crearli a mano — `writeCache()`/`readCache()` li creano/leggono da
soli, con fallback a un default vuoto finché il primo poll utile non è
passato. `region-history-keyframes.json` in particolare si autopopola con un
keyframe "genesi" (1 maggio 2025, `GENESIS_TS`, dal campo `initialCountry` di
ogni regione) al primo poll di `pollRegionsObject()` dopo il deploy.

## Round 3 — bootstrap storico a ritmo lento

Scarica **una pagina di battaglie risolte al minuto** (100 battaglie/pagina,
via il Worker) in `bootstrap-raw-battles.json`, riprendendo da dove si era
fermato a ogni riavvio (`bootstrap-state.json`). Quando ha finito (nessuna
pagina in più), fa UN SOLO replay cronologico che sostituisce interamente
`region-history-keyframes/events.json` con la ricostruzione precisa (ogni
trasferimento datato al momento reale della battaglia, non più un unico
salto cumulativo dalla genesi a "adesso").

Parte da solo al deploy, nessun comando da lanciare. Per controllare a che
punto è:

```bash
curl https://warera-oracle.duckdns.org/warera-cache/bootstrap-status
```

Risponde `{ cursor, done, finalized, pagesFetched, battlesFetched }` —
`finalized:true` significa che la ricostruzione è completa e
`region-history-*` riflette già la storia dettagliata. Se il numero di
battaglie storiche è grande può volerci da qualche ora a qualche giorno
(1 pagina/minuto = ~1440 pagine/giorno = ~144.000 battaglie/giorno) — non è
un problema lasciarlo girare in background, la time machine funziona anche
mentre il bootstrap è ancora a metà, solo con la storia meno dettagliata di
prima finché non finisce.

## Round 4 — sorgente esterna (spywarera.com), sostituisce di fatto il bootstrap

`pollExternalHistory()` sincronizza ogni ora (`:25`, più una volta subito
all'avvio) con `https://spywarera.com/timemachine/map/events` — un endpoint
JSON pubblico che ha già lo storico ownership regioni completo dal 1 maggio
2025 a oggi, più affidabile della nostra ricostruzione. Ad ogni sync
**sostituisce interamente** `region-history-keyframes/events.json` con la
versione esterna + i soli eventi propri più recenti dell'ultimo evento
esterno noto (il "ponte" per il ritardo fra un loro poll e il prossimo). Se
il fetch fallisce non tocca nulla — resta l'ultimo stato buono.

```bash
curl https://warera-oracle.duckdns.org/warera-cache/region-history/external-status
```

Risponde `{ fetchedAt, generatedAt, externalEventsCount, externalLastTs, bridgeEventsCount }`.

**Bootstrap (round 3) DISATTIVATO**: dato che questo sync sovrascrive
`region-history-*` ogni ora con una fonte già completa, il bootstrap era
ridondante (1 pagina/minuto, poteva metterci ore/giorni per un risultato che
questo round rimpiazza comunque entro l'ora) — `cron.schedule('* * * * *',
pollBootstrapPage)` e la chiamata all'avvio sono commentate. Funzione e
endpoint `/bootstrap-status` restano nel file intatti, si riattiva togliendo
i due commenti se in futuro serve di nuovo (es. spywarera.com irraggiungibile
a lungo).

## Round 5 — peso delle risposte (gzip + /ticker/summary)

**Da deployare**: finché questo file non è aggiornato sul VPS il client
continua a funzionare, ma resta sul percorso vecchio e pesante (ricade su
`/ticker` e riprova `/ticker/summary` ogni mezz'ora).

- **gzip**: le risposte JSON uscivano non compresse (né da qui né da nginx).
  Ora vengono compresse sopra 1 KB, con `zlib` invece del middleware
  `compression` per non aggiungere una dipendenza npm da installare a mano.
  Misurato su `/ticker`: 1.393.778 → 134.224 byte.
- **`/ticker/summary?since=&windows=ts1,ts2`** (nuovo): il client non usa i
  singoli eventi di popolazione/tesoro, li somma per nazione su una finestra.
  Ora la somma la fa il server: risposta di ~4 KB compressi contro 1,4 MB, e
  soprattutto non cresce più con lo storico (la ritenzione a 14 giorni la
  faceva crescere ogni giorno). `/ticker` resta invariato per i client vecchi.
  Verificato: gli aggregati coincidono esattamente con quelli calcolati dal
  client (580 valori confrontati su 2 finestre, zero differenze).
- **`ticker-history.json` scritto compatto** (senza indentazione): è il file
  che cresce di più e viene riletto e riscritto ad ogni poll.

```bash
curl -s "https://warera-oracle.duckdns.org/warera-cache/ticker/summary?since=$(( ($(date +%s) - 172800) * 1000 ))&windows=$(( ($(date +%s) - 86400) * 1000 ))" | head -c 300
```


## Round 6 — archivio battaglie e spese di guerra (`battleArchive.js`)

**Da deployare**: `battleArchive.js` è un file NUOVO — va copiato anche lui,
non basta aggiornare `warera-cache-server.js`.

```bash
scp server/warera-cache-server.js server/battleArchive.js <utente>@<vps>:<percorso>/
ssh <utente>@<vps> "sudo systemctl restart warera-cache"
```

Risponde a due domande che il gioco non risponde da nessuna parte: quanto è
costata una battaglia (taglia pagata + contratti mercenari) e quanto spende
una nazione al giorno per combattere. Endpoint nuovi:

- `GET /battle-archive` — battaglie concluse degli ultimi 90 giorni, righe
  compatte (chiavi corte: il file viaggia intero verso il browser).
- `GET /war-expenses` — serie giornaliera `byDay[YYYY-MM-DD][countryId]`.
  Derivata al momento della richiesta dai due archivi: costa niente e resta
  sempre coerente con l'ultimo giro di poll.
- `GET /war-flows` — chi INCASSA i contratti (dal 2026-11-13):
  `byDay[giorno][nazione che paga][nazione dell'unità vincitrice] = [monete, contratti]`,
  più `coverageFrom` (primo giorno completo) e `complete`. L'unità si traduce in
  nazione in LETTURA, con `mu-directory` di adesso: maggioranza vera (≥ 50% su ≥ 3
  membri noti) altrimenti la nazione di registrazione. Archivio `merc-mu-archive`
  e cursore `merc-mu-archive-state` PROPRI: quello dei contratti ha già finito il
  bootstrap e il suo `seen` impedirebbe di rileggere le aste vecchie. Il giro
  incrementale alimenta entrambi dalle stesse pagine (nessuna richiesta in più);
  i giorni vecchi li recupera `pollMercMuBootstrap`, di notte, una notte sola.
  Senza deploy risponde 404: la scheda Spese di guerra perde le colonne
  «Incassato»/«Saldo» e lo dichiara. `/health` → `battleArchive.flows`.
- `GET /battle-archive/status` — stato dei due bootstrap (anche in `/health`).

### Il bootstrap gira SOLO di notte

Il primo riempimento è l'unico lavoro pesante: ~72 pagine di battaglie (ognuna
con 100 chiamate di classifica) e ~700 pagine di aste mercenarie. Gira quindi
**solo fra le 02:00 e le 06:59 italiane**, quando il gioco è vuoto, per non
contendere il rate limit ai giocatori veri. In quelle cinque ore copre tutti e
novanta i giorni, quindi **una notte sola basta**. Il cursore è su disco: un
`pm2 restart` riprende da dov'era, non ricomincia.

Il giro **incrementale** invece è attivo tutto il giorno (una o due richieste
ogni 20 minuti) e aggancia solo le battaglie e i contratti nuovi.

```bash
# quanto è avanti il bootstrap
curl -s https://warera-oracle.duckdns.org/warera-cache/battle-archive/status | head -c 600
```

### ⚠️ La trappola da non rifare

`country.getAllCountries` porta già `rankings.countryBounty`, che sembra la
risposta pronta a "quanto ha speso di taglie questa nazione", a costo zero.
**Non lo è**: misurato su tutte e 180 le nazioni, correla 0,87 col danno
totale e 0,11 con la ricchezza — è quanto i *cittadini* hanno incassato
combattendo, non quanto il governo ha pagato. La spesa vera si ricava solo
battaglia per battaglia, che è quello che fa questo modulo. Il commento in
testa a `battleArchive.js` lo ripete per chi ci passasse fra sei mesi.

## Round 7 — contatore visite (`/visits`)

Endpoint nuovo, tutto dentro `warera-cache-server.js` (nessun file in più da
copiare). Serve alla pill in fondo alla mappa (`src/app/visitorCounter.js`).

Il client manda un identificativo casuale che si è generato da solo e tiene in
localStorage; il server lo ricorda per la giornata corrente. Stesso browser
che ricarica dieci volte = una visita; domani ne conta un'altra. **Nessun IP
viene letto o salvato** — il che, oltre a essere la cosa giusta, evita anche il
problema pratico che dietro nginx `req.ip` sarebbe 127.0.0.1 per tutti.

Il totale mostrato è `VISITS_SEED + quello contato qui`. `VISITS_SEED = 1325`
sono i visitatori misurati da Vercel Analytics dalla messa online fino al
2026-08-31, giorno in cui il contatore proprio ha cominciato a girare: è la
stessa unità di misura (visite giornaliere uniche), quindi i due numeri si
sommano senza mescolare grandezze diverse. **Il seme vive qui, non nel
client**: correggerlo è un `pm2 restart`, non un deploy su Vercel.

```bash
curl -s "https://warera-oracle.duckdns.org/warera-cache/visits?id=prova"
# {"total":1326,"today":1,"seed":1325,"countedHere":1}
# `&count=0` legge senza incrementare
```

Su disco: `cache/visits.json`, che tiene il totale proprio e gli id degli
ultimi 3 giorni (servono solo a deduplicare dentro la giornata, poi si
buttano). **Non cancellarlo a un deploy**, o il conteggio proprio riparte da
zero e resta solo il seme. Vale la regola generale: la cartella `cache/` non
si tocca.

Finché non rideployi, `/visits` risponde 404 e la pill semplicemente non
compare — mai uno zero né un segnaposto, come per tutto il resto che passa dal
VPS.

### Chi c'è adesso (`online` nella risposta di `/visits`)

Stesso endpoint, campo in più. Il client ripassa una volta al minuto con
`count=0` (dice "ci sono ancora" senza gonfiare il totale) e il server conta
gli id distinti visti negli ultimi 5 minuti.

La mappa delle presenze sta **in memoria, non su disco**: vale cinque minuti, e
scriverla a ogni battito sarebbe un `writeFileSync` ogni pochi secondi per un
numero che dopo un riavvio si ricostruisce da sé nel giro di un minuto. Quindi
subito dopo un `pm2 restart` il pallino dice 1 o 2 e risale da solo — non è un
guasto.

La finestra (5 min) è volutamente più larga del battito (1 min): una scheda che
tarda un giro non deve sparire e riapparire facendo ballare il numero. Il ritmo
viaggia nella risposta (`heartbeatMs`), non in una costante nel client:
cambiarlo è un `pm2 restart`, non un deploy su Vercel.

```bash
curl -s "https://warera-oracle.duckdns.org/warera-cache/visits?id=tizio&count=0"
# {"total":1331,"today":6,"online":8,"heartbeatMs":60000,"seed":1325,"countedHere":6}
```

---

## Backup: da oggi siamo l'unica copia (`backup.sh`)

Fino al **2026-09-19** una buona metà degli archivi qui sopra esisteva
anche altrove: il database di un altro tool della comunità, quello da cui
viene tutto `import/`. Quel database **chiude**. Da qui in poi il VPS è
l'unica copia al mondo di:

| Archivio | Da quando | Si rifà? |
|---|---|---|
| Bonifici fra tesori | 25 apr 2026 | no — l'API tiene ~70 ore |
| Ricchezza giornaliera | 19 giu 2026 | no — esiste solo "quanto ha adesso" |
| Prezzi di mercato | 9 apr 2026 | no — esiste solo "quanto costa adesso" |
| Diplomazia giorno per giorno | 13 apr 2026 | no — ieri non è interrogabile |
| Battaglie aperte per giorno | 9 apr 2026 | no — stessa ragione |
| Salari e tasse | 29 lug → 17 set 2026 | no, e non cresce più (archivio chiuso) |

Perdere quel disco non è un disservizio di qualche ora: è la cancellazione
di cinque mesi di storia di WarEra che nessuno potrà riscrivere.

### Sul server

```bash
chmod +x ~/warera-cache-server/backup.sh
~/warera-cache-server/backup.sh          # una copia in ~/backup/, tiene le ultime 4
```

Salva `cache/` (senza `bootstrap-raw-battles.json`: 244 MB che il bootstrap
notturno rifà da solo, e senza `gear-market.sqlite`, che l'API rifà in un
giorno) in `cache.tar.zst`, `cache/battle-timeline/` a parte in
`battle-timeline.tar`, e con `VACUUM INTO` i cinque sqlite: `archivio` (cache-server), i due
`plus.sqlite` (live e dev), `player-parts` e `donations`. `VACUUM INTO` è
l'unico modo di copiarli **mentre qualcuno scrive** senza prendersi un
database a metà. Dentro ogni copia c'è un `CONTENUTO.txt` che dice quante
righe e da quando, e come si scompatta, leggibile senza scompattare niente.

Dal 2026-12-04 la copia è in **zstd** (`-9 --long=25`, al massimo ~80 MB
di RAM: `-12` a finestra lunga comprime il 10% meglio ma ne usa 290, e il
VPS ne ha ~160 liberi) e i `plus.sqlite` sono **senza i due indici**
`idx_wealth_mu_slot` / `idx_wealth_user_slot` (228 MB su 558), che
`plusApi/db.js` ricrea da solo all'avvio. Per ripristinare:

```bash
tar -I zstd -xf cache.tar.zst          # ricrea cache/
zstd -d plus.sqlite.zst                # poi in ~/warera-plus-api/data/
tar -xf battle-timeline.tar -C cache/  # solo nelle copie locali
```

⚠️ Dall'8 al 29 novembre le copie della domenica si fermavano al tar
(`file changed as we read it` esce con 1, e `set -e` chiudeva lo script):
contenevano solo la cache, senza i database. Ora il tar accetta l'uscita 1
e si ferma solo su un errore vero.

Da cron, la domenica alle 04:00 (gioco vuoto, bootstrap battaglie finito):

```bash
crontab -e
# 0 4 * * 0 /home/ubuntu/warera-cache-server/backup.sh >> /home/ubuntu/backup/backup.log 2>&1
```

### ⚠️ Il passo che conta davvero

Una copia sullo stesso disco protegge da un bug di potatura o da un import
sbagliato, **non dalla perdita della macchina**. Dal 2026-10-20 le copie
escono dal VPS da sole, ogni giorno, con `backup-bucket.sh`.

#### Nel bucket Oracle (automatico)

Bucket `warera-backup` (namespace `axup2ubhcv9s`, eu-milan-1, privato).
`backup-bucket.sh` fa una copia con `PER_BUCKET=1 backup.sh` e la carica:

| Cartella nel bucket | Quando | La tiene per |
|---|---|---|
| `giornaliero/<stamp>/` | ogni giorno 04:30 UTC | 14 giorni |
| `settimanale/<stamp>/` | la domenica, stessa ora | 84 giorni (12 settimane) |
| `battle-timeline/<id>.json.gz` | ogni giorno, solo i file nuovi | per sempre |

La copia per il bucket è diversa da quella locale in due cose: non porta
`battle-timeline.tar` (quei file non cambiano più una volta scritti, uno
per battaglia chiusa: si caricano una volta sola nella loro cartella e
rclone salta quelli già su) e il database **dev è senza le righe di
`wealth_snapshot`**, che sono la stessa classifica mondiale fotografata dal
live (decisione del 2026-12-04: era metà del peso di ogni copia). Un dev
ripristinato se la ricopia dal live; le copie locali in `~/backup` restano
intere.

La pulizia la fanno le **regole di ciclo di vita del bucket**, una per
prefisso (`giornaliero/`, `settimanale/`, più i caricamenti multipart
interrotti dopo 7 giorni), non lo script. `battle-timeline/` non deve avere
nessuna regola. L'account è Free Tier: oltre i 20 GB si rifiuta, non si
paga — e i 20 GB sono di tutto l'Object Storage dell'account, bot PSI
compreso.

**Quanto pesa** (misurato il 2026-12-04 sui file veri):

| | Prima (gzip) | Adesso (zstd) | Crescita a copia |
|---|---|---|---|
| `plus.sqlite` | 157 MB | 58 MB | ~11 MB/mese (ricchezza mondiale) |
| `plus-dev.sqlite` | 155 MB | 0,9 MB | — |
| cache (JSON) | 117 MB | 24 MB | ~5 MB/mese |
| `donations.sqlite` | dentro la cache, copiato a metà | 10 MB | ~14 MB/mese |
| `player-parts.sqlite` | dentro la cache, copiato a metà | 7 MB | ~7 MB/mese |
| `battle-timeline/` | dentro la cache, 49 MB a copia | una volta sola: 49 MB | ~30 MB/mese in tutto |
| **una copia** | **409 MB** | **98 MB** | **~37 MB/mese** |

Con 30 giornaliere + 26 settimanali e la copia di prima il bucket avrebbe
passato i 20 GB nell'estate 2027. Con 14 + 12 e la copia di adesso: ~8 GB
a giugno 2027, ~14 GB a dicembre 2027, 20 GB verso metà 2028. Gli archivi
non si potano (vedi i pavimenti più sotto), quindi le copie crescono
sempre: quando ci si avvicina, la strada è caricare **una volta sola**, a
pezzi mensili come `battle-timeline/`, le righe vecchie di ricchezza,
donazioni e parti, non accorciare ancora la conservazione. Le copie gzip
di prima del 4 dicembre escono da sole entro 14 giorni (giornaliere) e
84 (settimanali).

Come entra il VPS, senza nessuna chiave sul disco:

- **dynamic group** `warera-vps-backup` (dominio Default) = l'istanza
  `warera-cache-server` per OCID;
- **policy** `warera-backup` (root) — il VPS può solo `OBJECT_CREATE`,
  `OBJECT_INSPECT`, `OBJECT_READ` su quel bucket. **Niente delete, niente
  overwrite** (provato: entrambi rifiutati). Chi prendesse il VPS può
  aggiungere file, non svuotare i backup. La terza riga della policy
  (`Allow service objectstorage-eu-milan-1 to manage object-family in
  tenancy`) è quella che fa funzionare le regole di ciclo di vita.

Sul VPS, una volta sola:

```bash
# rclone ≥ 1.61 (quello di apt è il 1.60, senza il backend Oracle): binario ufficiale
V=v1.68.2; Z=rclone-$V-linux-amd64.zip; mkdir -p ~/bin && cd /tmp
curl -fsSLO https://downloads.rclone.org/$V/$Z
curl -fsSL https://downloads.rclone.org/$V/SHA256SUMS | grep " $Z\$" | sha256sum -c -
python3 -c "import zipfile;zipfile.ZipFile('$Z').extract('rclone-$V-linux-amd64/rclone','.')"
install -m 0755 rclone-$V-linux-amd64/rclone ~/bin/rclone

# ~/.config/rclone/rclone.conf
# [oci]
# type = oracleobjectstorage
# provider = instance_principal_auth
# namespace = axup2ubhcv9s
# compartment = <OCID del tenancy>
# region = eu-milan-1
# no_check_bucket = true

# cron (accanto a quello di backup.sh)
# 30 4 * * * /home/ubuntu/warera-cache-server/backup-bucket.sh >> /home/ubuntu/backup/backup-bucket.log 2>&1
```

Per controllare: `tail ~/backup/backup-bucket.log` (ogni giro finisce con
`caricato e verificato`) oppure `~/bin/rclone lsl oci:warera-backup`.
Per ripristinare: `~/bin/rclone copy oci:warera-backup/giornaliero/<stamp> ./ripristino/`
e `~/bin/rclone copy oci:warera-backup/battle-timeline ./ripristino/cache/battle-timeline/`,
poi si scompatta come sopra (le copie fino al 4 dicembre 2026 sono in gzip).
Richiede `zstd` sul VPS (`sudo apt install zstd`, già presente).

#### Sul PC (a mano)

Il bucket sta sullo **stesso account Oracle** del VPS: un account sospeso
li porta via insieme. Ogni tanto una copia fuori da Oracle, dalla cartella
che contiene la chiave (il percorso cambia da PC a PC):

```bash
rsync -avz -e "ssh -i <cartella-chiave>/ssh-key-2026-08-18.key" ubuntu@79.72.45.17:/home/ubuntu/backup/ ./backup-vps/
```

### Non c'è più una scadenza (i "pavimenti")

Le retention a giorni sono state tolte dove l'archivio non si rifà, perché
erano date di scadenza silenziose: il **22 ottobre 2026** i bonifici
avrebbero iniziato a cancellare aprile, il **16 dicembre** la ricchezza
avrebbe iniziato a cancellare giugno, un giorno al giorno e senza dirlo.
Al loro posto c'è un `PAVIMENTO` (una data prima di qualunque riga
esistente): si tiene tutto, e la potatura resta solo come rete contro
etichette malformate.

- `moneyTransfers.js` — ~36 bonifici al giorno nel mondo, ~13.000 righe
  all'anno: qualche centinaio di KB.
- `plusApi/wealth.js` — ~17.000 righe al giorno, **~1,1 GB all'anno** per
  deploy. Misurato su 45 GB di disco con 39 liberi.
- `priceHistory.js` — meno di 1 MB all'anno.
- `orderMoney.js` — ~3 KB a campione, un campione all'ora per 14 giorni e poi
  uno al giorno: qualche MB all'anno. Non si pota: un campione dei soldi fermi
  negli ordini non si rifà.

**L'unico rimasto con una scadenza è `dayHistory.js` (400 giorni, cioè
maggio 2027)**, e la ragione è la RAM, non il disco: quel modulo tiene
l'archivio intero in memoria per non riparsare megabyte ad ogni richiesta,
e il VPS ha 954 MB totali con ~335 liberi. Alzarlo e basta sposterebbe il
problema su una risorsa più scarsa. La strada giusta, quando servirà, è
tenere caldi in memoria solo gli ultimi mesi e leggere i vecchi da disco a
richiesta.

## La ricchezza mondiale, e perché lo scatto è cambiato

`plusApi/wealth.js` fotografava ~450 giocatori: i membri delle unità
italiane, cioè quelli che la vista mostra. Andava bene finché la
classifica intera la teneva qualcun altro (~16.500 giocatori al giorno
nell'archivio importato). Con quel database chiuso, archiviare 450
giocatori su 17.000 vorrebbe dire tenere il 2,6% di quello che c'era il
mese prima.

Costa **una richiesta al giorno**: `ranking.getRanking
{rankingType:'userWealth'}` è pubblica, ignora `limit`/`page` e risponde
con la classifica intera in un colpo (misurato: 17.143 giocatori, 3,0 MB).
Entra con `INSERT OR IGNORE` subito dopo il giro sulle unità, così non
sovrascrive le righe che hanno lo `username` (la classifica non ce l'ha) —
ma porta il `mu`, che le righe importate non avevano.

```bash
curl -s https://warera-oracle.duckdns.org/warera-plus-api/health | python3 -m json.tool | grep -A6 ricchezza
# `giocatoriUltimoScatto` è il numero da guardare: decine di migliaia = la
# classifica sta entrando, qualche centinaio = è rimasto solo il giro unità.
```

## Round 8 — censimento aziende (`companyCensus.js`) e storico ricchezza (`/player-wealth`)

Due rotte nuove per due schede nuove di Economia (Produzione, Ricchezza).

**`/company-census`** — per risorsa: aziende di proprietari attivi, quante
con dipendenti, dipendenti, salari e tasse sui salari al giorno; `?item=`
aggiunge il dettaglio per nazione, `?countryId=` restringe a una nazione.
Un giro al giorno alle **03:20 italiane** (~1.500 richieste lente, un'ora
scarsa, tutte da api2 con la chiave): parte dai cittadini del censimento
orario, chiede le loro aziende e poi `work.getStatsByCompany` per le sole
aziende con dipendenti. Al **primo avvio** senza fotografia parte subito,
senza aspettare la notte. Il motivo per cui non si sfoglia l'elenco di
tutte le aziende (160.000+, ordinato per un campo che non è l'attività)
sta in testa al file.

⚠️ Le statistiche di lavoro sono **token-gated**: senza `WARERA_API_TOKEN`
in `/etc/warera/warera-cache.env` i salari restano a zero. Si vede in `/health`:

```bash
curl -s https://warera-oracle.duckdns.org/warera-cache/health | python3 -m json.tool | grep -A14 companyCensus
# copertura.statsOk deve essere uguale (o quasi) a copertura.statsAsked.
```

**`/player-wealth?userId=`** — lo storico ricchezza di un giocatore. Il
dato non è qui: sta nel database di **warera-plus-api** (la classifica
mondiale fotografata ogni notte), che il cache-server chiede sulla
loopback a `http://127.0.0.1:3002/pubblico/ricchezza/giocatore/:id`
(variabile `PLUS_API_LOCAL` per cambiarlo). Sempre l'istanza LIVE, anche
per il deploy dev: è un dato pubblico in sola lettura e il database dev la
classifica mondiale non ce l'ha. Quindi servono **due deploy**: questo
file e `server/plusApi/` (vedi il suo README). Con uno solo dei due la
rotta risponde 404/502 e la scheda mostra la sola ricchezza di adesso.

## Round 9 — mercato dell'equipaggiamento (`gearMarket.js`, `/gear-market`)

Alimenta la scheda **Crafting** di Economia (ROI di un craft casuale, valore
delle casse). Da `transaction.getPaginatedTransactions` (token-gated: la
chiave del VPS, come i bonifici) legge quattro tipi — `itemMarket` (prezzo +
codice + tiri del pezzo), `craftItem`, `openCase`, `dismantleItem` — e ne
ricava le **curve prezzo(tiro)** di ogni pezzo e le frequenze di uscita.

- Un giro ogni 10 minuti (`:08,:18,…`), ~45 richieste: vendite e craft si
  leggono TUTTI (si ferma al segno già visto), le casse e gli smontaggi si
  campionano. Il tetto dell'API è 100 righe a pagina (200 → errore).
- **Primo avvio**: se non c'è nessuna vendita sfoglia ~450 pagine (400 ms
  l'una, qualche minuto, senza bloccare l'avvio) = tutto quello che l'API
  ricorda (oltre un giorno, ~1.260 vendite l'ora il 2026-11-11). Il modello
  ha la sua finestra piena (7 giorni) dopo una settimana.
- Archivio: `cache/gear-market.sqlite`, su disco, **escluso dal tar di
  `backup.sh`** (dato derivato). ⚠️ Le vendite grezze si potano a 14 giorni,
  a differenza degli altri archivi: un prezzo di tre settimane fa non è storia,
  è un dato sbagliato. I contatori `events` (craft, casse) non si potano.
- Senza redeploy `/gear-market` risponde 404 e la scheda dice che il server non
  c'è, senza ripiego (il gioco non pubblica i tiri delle vendite altrove).
  `/health` → `gearMarket` (vendite, primo/ultimo istante, eventi).
- Le transazioni `craftItem` registrano solo le scraps: l'acciaio per craft
  (dalla schermata «Craft items» del gioco) è una costante in
  `src/economy/craftingModel.js`.

## Round 10 — articoli e giornale (`articles.js`, `digest.js`)

`/articles` è l'archivio degli articoli del gioco: serve perché l'API di WarEra filtra
solo lingua e categoria, mentre qui ci sono anche nazionalità dell'autore, ricerca nel
testo e ordinamenti. `/digest` è l'edizione del giorno della sezione News
(`?day=AAAA-MM-GG` per una passata), fatta con gli archivi che il server ha già.

Al deploy si copiano `articles.js`, `digest.js`, `damageTimeline.js`,
`warera-cache-server.js` e `backup.sh`, poi `sudo systemctl restart warera-cache`.
Le testate dei due moduli dicono da dove viene ogni dato e quanto costa.
