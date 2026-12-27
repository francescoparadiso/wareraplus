# STRUTTURA.md — WarEra+

L'albero del progetto commentato file per file. Sta qui e non in
`CLAUDE.md` perché quello viene caricato per intero all'inizio di ogni
sessione di Claude Code: 850 righe di albero erano più di metà del file.
Per la mappa a colpo d'occhio vedi `README.md`; per regole, flussi e
trappole `CLAUDE.md`.

Quando aggiungi o sposti un modulo, aggiorna la sua riga **qui**.

```
wareraPlus/
├── index.html                  ← shell principale (markup Diplomacy + pannello + overlay)
├── vite.config.js              ← build + PWA
├── vercel.json
├── server/
│   ├── discordBot/             ← NUOVO (2026-11-16) — bot Discord dei contratti, sul
│   │                              SECONDO VPS (a1-creator, systemd: contratti-bot.service).
│   │                              contratti.js = lo SPORTELLO a bottoni (`/contract-desk
│   │                              post`: richiesta con menu+modulo, modifica, ritiro,
│   │                              governo che decide / apre-chiude / vede chi è taggato)
│   │                              + carte con Approva/Rifiuta; index.js = avvio. Nessun
│   │                              database: ritira gli avvisi da plusApi (`/bot/eventi`),
│   │                              li scrive taggando i ministri collegati al tool, e
│   │                              inoltra i bottoni a plusApi, che decide. Vedi il README.
│   │                              Lato server: server/plusApi/bot.js (+ notify.js,
│   │                              requests.js: azioni riusabili; tag.js: CHI si tagga,
│   │                              scelto dal governo sul sito o nel bot). Senza BOT_TOKEN è
│   │                              spento e restano i webhook.
│   ├── warera-cache-server.js  ← server di cache su VPS (Node, systemd) — poll periodico
│   │                              delle API WarEra al posto dei browser utente
│   ├── battleArchive.js        ← NUOVO — archivio battaglie concluse (90 gg) coi loro
│   │                              costi + serie giornaliera delle spese per nazione.
│   │                              Bootstrap SOLO fra le 02:00 e le 06:59 italiane
│   │                              (gioco vuoto), giro incrementale tutto il giorno.
│   │                              Endpoint: /battle-archive, /war-expenses,
│   │                              /battle-archive/status, /war-flows (chi INCASSA i
│   │                              contratti: pagante → nazione dell'unità vincitrice,
│   │                              giorno per giorno; archivio e bootstrap propri).
│   ├── muBattleDamage.js       ← NUOVO — danni di OGNI unità giorno per giorno, sommati
│   │                              battaglia per battaglia dalla classifica per unità
│   │                              (battleRanking type 'mu'). Giro incrementale ogni 20
│   │                              min sulle battaglie dell'archivio; recupero di TUTTE
│   │                              le battaglie note (dal mag 2025) solo di notte, 75 al
│   │                              minuto, ~una notte. ⚠️ il giorno è quello in cui la
│   │                              battaglia FINISCE (UTC): settimane e cumulati sì,
│   │                              barre giornaliere no. Endpoint: /mu-damage-history.
│   ├── donations.js         ← NUOVO (2026-11-13) — archivio sqlite delle donazioni
│   │                          (transactionType 'donation'); /donations?country=&days=.
│   │                          /top-donors?country=&days=: i primi donatori di una nazione.
│   │                          Righe {money, buyerId, sellerCountryId|sellerMuId|
│   │                          sellerPartyId}: buyerId DONA, seller*Id RICEVE (verso del
│   │                          gioco). Salva gli id grezzi e classifica in lettura.
│   ├── moneyTransfers.js    ← NUOVO — archivio dei finanziamenti fra nazioni
│   │                              (bonifici da tesoro a tesoro), retention 90 gg.
│   │                              ⚠️ NIENTE bootstrap e non è una dimenticanza:
│   │                              l'API tiene una finestra scorrevole di ~3
│   │                              giorni (misurato: 104 righe / ~70 ore, poi il
│   │                              cursore finisce), quindi i 90 giorni si
│   │                              ACCUMULANO dal primo avvio e NON si recuperano
│   │                              a ritroso. Endpoint: /money-transfers, che
│   │                              espone `coverageFrom` — da quando in qua
│   │                              l'archivio guardava.
│   ├── damageTimeline.js       ← NUOVO — danno ORA PER ORA per nazione + quanti
│   │                              giocatori erano sotto pillola in quell'ora.
│   │                              Zero fetch proprie: campiona la cache `countries`
│   │                              una volta all'ora alle :12 (il gioco ricalcola le
│   │                              classifiche verso le hh:01: prima si campionava alle
│   │                              :02 e il danno finiva sull'ora DOPO, e la mezz'ora
│   │                              dava denti di sega — lo storico si riallinea in
│   │                              lettura, vedi `lag` delle epoche) e legge `buffs` dentro le
│   │                              risposte getUserLite che il giro cittadini scarica
│   │                              già. ⚠️ le due metà si comportano in modo OPPOSTO —
│   │                              il danno ACCUMULA dal primo avvio (è la differenza
│   │                              fra due letture del cumulato settimanale, a ritroso
│   │                              non esiste), le pillole si RICOSTRUISCONO indietro
│   │                              di 23,5 ore da `buffEndAt`/`debuffEndAt`, quindi
│   │                              quella curva c'è già al primo giro.
│   │                              Endpoint: /damage-timeline.
│   ├── citizenMoves.js         ← NUOVO — chi e' arrivato e chi se n'e' andato
│   │                              da una nazione. ZERO fetch: confronta il censimento
│   │                              cittadini (pollCitizens, gia' orario alle :36) con
│   │                              quello dell'ora prima — WarEra dice solo dove uno sta
│   │                              ADESSO, quindi un trasferimento E' per forza una
│   │                              differenza fra due fotografie. ⚠️ accumula e non
│   │                              recupera (come i bonifici): 7 giorni pieni una
│   │                              settimana dopo il deploy, `coverageFrom` lo dichiara.
│   │                              ⚠️ se il censimento nuovo e' molto piu' piccolo del
│   │                              precedente il giro si SCARTA intero: una pagina persa
│   │                              diventerebbe duecento partenze inventate.
│   │                              ⚠️ user.getUsersByCountry elenca solo gli ATTIVI (3
│   │                              giorni offline = fuori elenco, ma ancora cittadino):
│   │                              una sparizione NON è una partenza. /citizen-moves
│   │                              rilegge dal vivo chi compare (getUserLite, cache 1h):
│   │                              stessa nazione = inattivo, contato a parte; e mostra
│   │                              solo livello 10+ (o prestigio).
│   │                              Endpoint: /citizen-moves, e /migration-flows (lo
│   │                              stesso archivio per coppie da → a, tutto il mondo:
│   │                              livello e nazione di adesso da mu-user-countries,
│   │                              zero chiamate; conta SPOSTAMENTI, non persone, se
│   │                              no il saldo di chi fa andata e ritorno sbaglia).
│   ├── citizenWealth.js       ← NUOVO (2026-12-23) — /citizen-wealth: per ogni nazione le
│   │                             ricchezze ORDINATE di cittadini 20+ e soldati (35+, 50M di
│   │                             danni), più monete e oggetti dall'archivio di playerParts.js.
│   │                             ⚠️ non pubblica: solo i nostri processi, i governi passano
│   │                             da plusApi/risorse.js
│   ├── fullRanking.js          ← NUOVO (2026-11-17) — classifiche INTERE dei giocatori
│   │                             a pagine (ranking.getRankingPage, 50 a pagina, con la
│   │                             chiave), in memoria, e la rotta /ranking-full. ⚠️ dalla
│   │                             v0.28.3 ranking.getRanking dà solo i PRIMI 100: ci
│   │                             passano tournament.js, playerParts.js, plusApi/wealth.js
│   │                             (via loopback) e le classifiche di Giocatori.
│   ├── tournament.js           ← NUOVO (2026-10-25) — /tournament e /tournament/team:
│   │                             forza delle squadre sugli ULTIMI 7 GIORNI (fotografie
│   │                             della classifica in cache/weekly-snaps/ ogni 6 ore),
│   │                             danno per round delle partite finite, registro delle
│   │                             previsioni scritte prima di ogni partita.
│   ├── tournamentCapacity.js   ← NUOVO (2026-11-23) — capacità di un iscritto a un
│   │                             torneo MU: danno in 12 ore da vita, fame e statistiche
│   │                             col tetto di rarità del torneo, e (partite in corso)
│   │                             quanto resta dall'inizio della battaglia con le pillole.
│   │                             Usato da tournament.js (cache/tournament-players).
│   ├── priceHistory.js         ← NUOVO — storico dei prezzi: un campione all'ora di
│   │                              itemTrading.getPrices (PUBBLICA, tutte le risorse
│   │                              in una richiesta) ridotto a una candela al giorno
│   │                              per risorsa. Rendite di produzione sa dire cosa
│   │                              conviene ADESSO perché il gioco non pubblica altro;
│   │                              da qui in poi sa anche da dove viene quel prezzo.
│   │                              Endpoint: /price-history?days=N.
│   ├── orderMoney.js           ← NUOVO (2026-11-03) — soldi bloccati negli ordini
│   │                              d'acquisto: un campione all'ora (:42) di
│   │                              tradingOrder.getTopOrders, 100 ordini per risorsa
│   │                              (il massimo che accetta), quantità × prezzo per
│   │                              risorsa, unità e nazione del compratore (mappa
│   │                              mu-user-countries) + somma dei tesori. ⚠️ Il totale
│   │                              è un MINIMO: i libri al tetto sono segnati. Il
│   │                              soldi negli ordini stanno FUORI dalla ricchezza dei
│   │                              giocatori (il gioco li toglie dal portafoglio).
│   │                              Endpoint: /order-money?days=N[&country=|&mu=].
│   ├── gearMarket.js           ← NUOVO (2026-11-11) — mercato dell'equipaggiamento:
│   │                              vendite VERE (prezzo + tiri del pezzo), craft e casse
│   │                              aperte, da transaction.getPaginatedTransactions
│   │                              (chiave del VPS) ogni 10 minuti. Archivio sqlite su
│   │                              DISCO (cache/gear-market.sqlite, escluso dal tar del
│   │                              backup: l'API lo rifà in un giorno). Costruisce le
│   │                              curve prezzo(tiro) per ogni pezzo (mediana pesata con
│   │                              nucleo gaussiano, PAV sulle armature) e le frequenze di
│   │                              uscita. ⚠️ Vendite grezze potate a 14 giorni di
│   │                              proposito (un prezzo vecchio è un dato sbagliato); i
│   │                              contatori di craft e casse no. Endpoint: /gear-market.
│   ├── playerParts.js          ← NUOVO (2026-11-03, rifatto 2026-11-04) — la
│   │                              ricchezza dei giocatori DIVISA per categoria
│   │                              (aziende, equipaggiamento, armi, oggetti, soldi:
│   │                              user.getUserById → stats.wealth, PUBBLICA; la
│   │                              somma torna al totale). Un giro al giorno fra le
│   │                              05:00 e le 06:59 italiane su tutta la classifica
│   │                              userWealth (~17.000 getUserById, ~5 minuti), più
│   │                              uno al primo avvio se l'archivio è vuoto.
│   │                              Archivi: cache/player-parts.sqlite (una riga per
│   │                              giocatore e giorno, su DISCO: il VPS ha l'85% di
│   │                              RAM già usata) e cache/player-money-days.json
│   │                              (mondo, nazioni, prime 150 unità: i portafogli
│   │                              sommati, per la scheda Soldi). Endpoint:
│   │                              /player-parts?userId= e /player-money?days=.
│   ├── populationHistory.js    ← NUOVO — la popolazione ATTIVA nel tempo: totale del
│   │                              mondo ora per ora e ogni nazione giorno per giorno,
│   │                              da countryActivePopulation a ogni giro della
│   │                              diplomazia (ore per nazione: ultimi 90 giorni).
│   │                              I primi 14 giorni ricostruiti a ritroso
│   │                              dal ticker. Endpoint: /population-history.
│   ├── archivio.js             ← NUOVO (2026-12-23) — cache/archivio.sqlite: gli
│   │                              archivi che erano JSON riscritti interi (dayHistory,
│   │                              ticker, damage-history, muBattleDamage, citizenMoves).
│   │                              Migrazione dal JSON con verifica; `node archivio.js
│   │                              esporta <cartella>` rifà i JSON. ⚠️ Dati che non si
│   │                              rifanno: è nel backup.
│   ├── trpc.js                 ← NUOVO (2026-12-23) — trpcBatch, privilegedFetch e
│   │                              readCache/writeCache, usati dal server e dal processo
│   │                              del censimento.
│   ├── dayHistory.js           ← NUOVO — la giornata storica: diplomazia (patti,
│   │                              guerre, nemico giurato, tesoro) e battaglie aperte,
│   │                              giorno per giorno. Toglie alla time machine il suo
│   │                              limite dichiarato — mostrava solo l'ownership perché
│   │                              nient'altro era salvato nel tempo, e adesso questi
│   │                              campi lo sono. Zero fetch: lo scatto delle 02:05
│   │                              legge le cache countries/diplomacy/battles.
│   │                              Endpoint: /day-history?day=YYYY-MM-DD.
│   ├── allianceHistory.js      ← NUOVO — le alleanze nel tempo, per la time machine,
│   │                              dal registro eventi del gioco (PUBBLICO, completo dal
│   │                              lancio): BILATERALI dal 1 mag 2025 al 10 giu 2026, poi
│   │                              a BLOCCO. ⚠️ il campo `allies` delle nazioni e' un
│   │                              fossile del 10 giugno. ⚠️ i blocchi si rigiocano
│   │                              ALL'INDIETRO da oggi (chi fonda non riceve "joined"),
│   │                              e i cambi di nome non sono nel registro: si mostra il
│   │                              nome di oggi + "allora si chiamava". Endpoint:
│   │                              /alliance-history.
│   ├── articles.js             ← NUOVO — archivio degli articoli del gioco (/articles): lingua,
│   │                              categoria, nazionalità dell'autore, ricerca, ordinamenti.
│   │                              Il gioco filtra solo lingua e categoria.
│   ├── digest.js               ← NUOVO — «Il WarEra Times» (/digest): l'edizione del giorno
│   │                              dagli archivi che il server ha già (conquiste, battaglie,
│   │                              guerre, alleanze, tesori, prezzi, elezioni, articoli).
│   ├── politicalHistory.js     ← NUOVO — storico politico. Elezioni RIASSUNTE e
│   │                              presidenti nel tempo (completi dal lancio: sono già
│   │                              in `elections-by-country`), più tre archivi che
│   │                              ACCUMULANO dal deploy: iscritti ai partiti (un punto
│   │                              quando il numero cambia, da pollParties), cambi di
│   │                              casacca (diff orario utente→partito, stessa guardia
│   │                              anti-giro-monco di citizenMoves) e governi (li passa
│   │                              il radar dei proxy, che government.getByCountryId lo
│   │                              chiede già ogni 6 ore). Zero fetch nuove.
│   │                              Endpoint: /political-history, /political-overview,
│   │                              /presidents.
│   ├── labourHistory.js        ← NUOVO — lavoro e tasse: ogni pagamento di salario
│   │                              del gioco, aggregato per nazione. Archivio CHIUSO
│   │                              (29 lug → 17 set 2026) e senza poll: sono ~550.000
│   │                              pagamenti al giorno, undicimila pagine da sfogliare.
│   │                              ⚠️ DUE serie che non si sommano mai: per nazione del
│   │                              LAVORATORE (salari incassati, tasse trattenute) e per
│   │                              nazione dove OPERA l'azienda (il gettito vero, che è
│   │                              chi incassa davvero). Endpoint: /labour-history.
│   ├── battleLoot.js           ← NUOVO (2026-12-24) — bottino: per ogni battaglia in
│   │                              corso, il danno più basso che ora prende un epico,
│   │                              leggendario o mitico. I premi vanno in ordine di danno,
│   │                              quindi la classifica si legge solo fino al primo premio
│   │                              sotto l'epico. A richiesta, 90 s in memoria, nessun poll.
│   │                              Endpoint: /battle-loot?scope=round|battle.
│   ├── battleOrders.js         ← NUOVO (2026-11-12) — registro degli ORDINI NAZIONALI
│   │                              nelle battaglie: quale nazione ha dato un ordine su
│   │                              quale lato, da quando a quando, anche se TOLTO. Il
│   │                              gioco li butta a battaglia finita e non tiene quelli
│   │                              tolti: si accumula dal deploy. Legge gli
│   │                              `countryOrders` dell'elenco che battleTimeline già
│   │                              scarica ogni minuto (zero richieste in più) e chiede
│   │                              getByBattle solo per l'ora esatta dei nuovi. Aperte in
│   │                              cache/battle-orders.json, chiuse in
│   │                              cache/battle-orders-closed.jsonl, mai potate.
│   │                              Endpoint: /battle-orders?ids=. Lo usa il controllo
│   │                              dei patti (Accordi).
│   ├── battleTimeline.js       ← NUOVO — l'andamento di ogni battaglia: un campione
│   │                              AL MINUTO (danno e punti del round per lato, una
│   │                              pagina di getBattles per tutte) e il danno PER
│   │                              NAZIONE a ogni tick (classifiche lette solo per le
│   │                              battaglie col tick avanzato, un batch). Serve a
│   │                              vedere QUANDO entra una nazione e se la battaglia si
│   │                              gira lì. ⚠️ ACCUMULA dal deploy (2026-10-07): il gioco
│   │                              non lo tiene da nessuna parte (getLastHits = ultimi 5
│   │                              colpi, roundsHistory = solo i finali). Battaglie vive
│   │                              in memoria, chiuse in cache/battle-timeline/<id>.json.gz,
│   │                              nessuna potatura (~250 MB/anno stimati).
│   │                              Dal 2026-10-20 ogni campione porta anche il
│   │                              salvadanaio della taglia dei due lati (gratis: è
│   │                              già in getBattles) → la taglia pagata nel tempo.
│   │                              Endpoint: /battle-timeline?battleId=.
│   ├── companyCensusProcess.js ← il giro del censimento in un processo suo (lo lancia
│   │                              avviaCensimento() di companyCensus.js): finito il
│   │                              giro la memoria torna al sistema.
│   ├── companyCensus.js        ← NUOVO — per risorsa: aziende di proprietari
│   │                              ATTIVI, quante con dipendenti, dipendenti,
│   │                              salari e TASSE SUI SALARI (salari × taxes.income
│   │                              della nazione dove opera l'azienda). Un giro al
│   │                              giorno alle 03:20 italiane: cittadini del censimento
│   │                              → company.getCompanies {userId} → getById → e solo
│   │                              per chi ha dipendenti work.getStatsByCompany
│   │                              (TOKEN-GATED, 31 giorni di salari a ritroso).
│   │                              ⚠️ NON si sfoglia l'elenco di tutte le aziende:
│   │                              sono 160.000+ e l'ordine (`movedUpAt`) NON è
│   │                              l'ultima produzione (~1.000 "mosse" al giorno).
│   │                              ⚠️ Non conta la tassa sul lavoro in proprio né
│   │                              quella di mercato, e la vista lo scrive.
│   │                              Endpoint: /company-census.
│   │                              Dal 2026-10-26 lo stesso giro mette da parte, per
│   │                              nazione del proprietario, le aziende in regioni di
│   │                              ALTRE nazioni (file company-abroad, zero richieste in
│   │                              più). Endpoint: /company-abroad?countryId=.
│   │                              Dal 2026-11-26 tiene anche, notte per notte, QUANTE
│   │                              aziende stanno in ogni nazione (`countryDays`: [tot, con
│   │                              dipendenti, disabilitate], per
│   │                              nazione della regione); le notti prima vengono dai
│   │                              backup (company-count-backfill.json, vedi
│   │                              import/aziendeDaiBackup.js). Endpoint: /company-count.
│   ├── import/                 ← NUOVO — import UNA TANTUM da un archivio esterno
│   │   ├── bonifici.js            (il dump PostgreSQL di un altro tool della
│   │   ├── ricchezza.js            comunità, passato dal suo autore). Servono solo
│   │   ├── prezzi.js               per i dati che WarEra NON espone a ritroso:
│   │   ├── diplomazia.js           bonifici fra tesori, ricchezza giornaliera dei
│   │   ├── battaglie.js            giocatori, prezzi, diplomazia, battaglie aperte,
│   │   ├── lavoro.js               salari e tasse.
│   │   ├── stileDaiBackup.js       (rilegge dai backup guerra/eco dal livello 20 in
│   │   │                           su, giorno per giorno: playstyle-g20-backfill.json,
│   │   │                           che il server unisce allo storico una volta sola)
│   │   ├── aziendeDaiBackup.js     (nemmeno questo: rilegge il company-census.json di
│   │   │                            ogni backup, disco + bucket, e ne tiene le aziende
│   │   │                            per nazione di quella notte → company-count-backfill)
│   │   ├── muBattleSeed.js         (questo NON viene dal dump: estrae id e fine delle
│   │   │                            15.240 battaglie del vecchio bootstrap da 255 MB,
│   │   │                            il seme del recupero di muBattleDamage.js)
│   │   └── README.md               Vedi il suo README per la procedura e per le due
│   │                               retention allargate (senza, il primo giro di
│   │                               manutenzione pota quello che l'import ha appena
│   │                               scritto).
│   ├── backup.sh               ← NUOVO — copia degli archivi che non si rifanno (cache/ +
│   │                              i due plus.sqlite con VACUUM INTO) in ~/backup, 4 a
│   │                              rotazione, cron domenica 04:00 UTC. Stesso disco.
│   ├── backup-bucket.sh        ← NUOVO — porta la copia FUORI dal VPS: bucket Oracle
│   │                              `warera-backup`, ogni giorno alle 04:30 UTC
│   │                              (giornaliero/ 30 gg, settimanale/ 180 gg, li pota il
│   │                              bucket). Il VPS entra come instance principal e può
│   │                              solo aggiungere: niente delete, niente overwrite.
│   └── README.md               ← deploy a mano (scp + pm2 restart), vedi ⚠️ in fondo
├── wallpaper/                  ← NUOVO — lo sfondo di Wallpaper Engine (Steam Workshop).
│                                  NON contiene il tool: index.html porta la pagina sul
│                                  sito con ?wallpaper=1 (src/app/wallpaperMode.js), le
│                                  proprietà di project.json nell'URL e la chiave nel
│                                  frammento #k=. ⚠️ Il browser di Wallpaper Engine va in
│                                  CRASH su qualunque iframe di altro sito e su ogni
│                                  <select> con antenato fixed/absolute: niente iframe, e
│                                  con ?wallpaper=1 i <select> sono spenti (in linea in
│                                  testa a index.html). Fuori da build e deploy Vercel.
│                                  Prova, debug remoto e pubblicazione nel suo README.
├── tools/
│   └── checkOceanRoutes.mjs    ← NUOVO — `npm run check:routes`: prova le rotte
│                                  marittime contro i poligoni di map.getMapData (esce 1
│                                  se una passa sopra la terraferma). Fuori dal bundle.
├── public/
│   ├── icons/
│   └── political/              ← Political View ORIGINALE (script globali), NON PIÙ USATO
│       ├── index.html, style.css                a runtime — resta solo come riferimento/
│       ├── config.js, api.js, main.js, ...       rollback fisico (Fase 2). Vedi src/political/
│       └── parties_<countryId>.csv               per la versione attiva a moduli ES.
└── src/
    ├── main.js                 ← entry point: importa diplomacy/main.js, inizializza i
    │                              componenti NUOVI, gestisce i deep-link ?country= e ?tm=
    ├── diplomacy/               ← Diplomacy View (moduli ES) + aggiunte WarEra+
    │   ├── main.js              ← init(), refreshData(), event listener della UI
    │   ├── state.js             ← unico oggetto state condiviso (mutato in place)
    │   ├── config.js            ← API_BASE_URL, WORKER_API_BASE, WARERA_CACHE_BASE,
    │   │                          ECO_PROXY_BASE, COLORS, THEMES, LAYER_IDS
    │   ├── map.js                ← MapLibre: layer, sorgenti, rendering
    │   ├── ui.js, diplomacy.js, labels.js, patterns.js
    │   ├── viewScale.js         ← NUOVO (2026-12-23) — la SCALA delle viste tematiche: otto fasce,
    │   │                          quattro con circa lo stesso numero di nazioni e quattro che
    │   │                          dividono per grandezza il quinto più alto; un colore per
    │   │                          argomento (RAMPS, scuro e chiaro), due colori opposti solo
    │   │                          dove c'è un saldo. Mappa, legenda e barre del pannello
    │   │                          leggono la stessa scala: un colore nuovo si mette lì, non
    │   │                          nella vista. Le tinte sono provate anche per i daltonici.
    │   ├── labelLayout.js       ← NUOVO (2026-12-23) — quali nomi si vedono e dove: prima chi
    │   │                          conta nella vista (saldo, voto, rapporti con la nazione
    │   │                          scelta), poi gli altri avvicinandosi. Una scelta per quarto
    │   │                          di zoom, in pixel di mondo: trascinando non cambia niente.
    │   │                          Scansa punti e schede battaglia (state.battleSpots, scritto
    │   │                          da battleMarkers.js). Il disegno resta in labels.js.
    │   ├── territoryNames.js    ← NUOVO (2026-12-26) — i nomi stirati sui territori, come nel gioco:
    │   │                          regioni confinanti dello stesso padrone = una sagoma, dentro
    │   │                          la sagoma la curva più lunga, sulla curva il nome. Vale per
    │   │                          nazioni e alleanze (oltre zoom GROUPS_UNTIL si passa alle
    │   │                          nazioni). Il conto va a rate di 30 ms, il disegno su una tela
    │   │                          a parte che si sposta con la mappa. Le viste coi numeri sotto
    │   │                          il nome (NUMBERED in labels.js) restano ai nomi dritti.
    │   ├── viewLegend.js, legendI18n.js ← NUOVI — la legenda di tutte le viste tematiche
    │   │                          (renderViewLegend, chiamata da ui.js): passando su una
    │   │                          fascia si accendono le sue nazioni, col clic restano accese.
    │   │                          Testi nelle 10 lingue in legendI18n.js, CSS in mapLegend.css.
    │   │                          In Alleanze e Sfere parte chiusa: l'elenco è nel pannello.
    │   ├── alliances.js, naps.js (solo NAP manuali), sphereOfInfluence.js (solo il colore: il CSV delle sfere è stato tolto il 2026-11-12, restano i rilevamenti del radar), blocs.js (dead, vedi sotto)
    │   ├── accordiNaps.js       ← NUOVO — gli Accordi in vigore come NAP sulla mappa: si
    │   │                          aggiungono a externalNapsSet/List (source 'accordi'),
    │   │                          alleanze espanse nei membri di adesso, riletti ogni 10'.
    │   │                          Dal 2026-10-23 UNICA fonte: il CSV dei NAP non si carica più.
    │   ├── battleMarkers.js, battleHeatmap.js, battleFront.js, battleFront/
    │   │                        (battleMarkers: WarEra+ il marcatore LAMPEGGIA nel
    │   │                        colore del lato che passa avanti nel round in corso —
    │   │                        stesso round, mai al cambio round; CSS in shell.css.
    │   │                        Dal 2026-12-24 il segnaposto ha tre misure (scheda, piccola,
    │   │                        tondo con le due bandiere) con punti, round vinti,
    │   │                        barra del fronte e taglia incassabile, legato al punto
    │   │                        da un gambo: _placeMarkers dà a ognuno la più ricca
    │   │                        che ci sta, chi non trova posto è un puntino. Sotto zoom
    │   │                        3,5 sono minuscoli e quelli vicini stanno in uno solo
    │   │                        con la bolla "+N" (_groupMarkers). Passandoci sopra, l'anteprima. Fuori da
    │   │                        Diplomazia e Bonus battaglia è un PUNTO: syncMarkerStyle.
    │   │                        battleFront: solo il muro dal vivo, montato nel pannello.
    │   │                        battleHeatmap: completeNations rimette le cittadinanze
    │   │                        che la classifica per nazione del gioco perde)
    │   ├── nationTooltip.js, nationTipContent.js ← il riquadro al passaggio su una
    │   │                        nazione: il primo decide quando compare e dove sta (e
    │   │                        illumina il confine), il secondo cosa dice. Prima la
    │   │                        risposta alla vista aperta (viewAnswer: rapporto con la
    │   │                        nazione scelta o con la tua, attivi, danni, passaggi di
    │   │                        mano della regione…), poi numeri col posto mondiale,
    │   │                        guerre, patti e battaglie. Vista nuova = un caso in
    │   │                        viewAnswer. Zero richieste. CSS in nationTip.css.
    │   ├── battlePanel.js, battleTexts.js, sideColors.js ← NUOVI — la battaglia aperta:
    │   │                        pannello a destra (foglio dal basso sotto i 768 px)
    │   │                        con tre viste, Fronte (muro + scia nel tempo da
    │   │                        trascinare, guida battleReplay), Spese (taglia in
    │   │                        palio, taglie e contratti, bonifici, nazione per
    │   │                        nazione) e Chi combatte. Si allarga dal bordo (linguetta sul
    │   │                        telefono), la misura resta. Inquadra la mappa e
    │   │                        chiudendo torna dov'era. Testi e formati nelle 9
    │   │                        lingue in battleTexts.js; i due colori dei lati
    │   │                        (azzurro difende, arancio attacca) in sideColors.js
    │   │                        e in cima a styles/battlePanel.css: cambiarli insieme.
    │   ├── battleFlows.js     ← NUOVO — al clic su una battaglia: frecce dalla
    │   │                        CAPITALE delle prime 5 nazioni per lato (sopra il
    │   │                        5% del lato: con tutte le ≥1% era illeggibile) alla
    │   │                        regione. Spessore ∝ √danno, nessun numero (la quota
    │   │                        la scrive già la heatmap sulla nazione).
    │   │                        Animazione: trattini che scorrono (line-dasharray
    │   │                        ciclata) + onde d'impatto sulla regione. Zero fetch,
    │   │                        legge state.battleHeatmapData.
    │   ├── electionsLive.js   ← NUOVO — vista Elezioni in diretta: a ogni giro (3 min)
    │   │                        dove i voti sono saliti la tinta dell'affluenza passa
    │   │                        al colore nuovo in transizione e la capitale batte
    │   │                        con "+N voti". Il ridisegno finale lo fa lei.
    │   │                        Quando un'elezione si CHIUDE fra due giri: un'onda
    │   │                        sulla nazione nel colore del partito vincitore (lo
    │   │                        stesso stringToColor di Political) col suo nome.
    │   │                        Nomi da /parties?countryId= (/parties-detail pesa
    │   │                        1,1 MB). Si vede solo con la vista Elezioni aperta.
    │   │                        Per rivederla: il riepilogo elenca le "Appena chiuse"
    │   │                        (48 ore, /elections?closed=48) e un clic su una riga
    │   │                        vola sulla nazione e rifà l'onda.
    │   ├── battleReplay.js    ← NUOVO — replay di una battaglia. Con una battaglia
    │   │                        aperta lo guida il pannello (oggetto `replay`,
    │   │                        attachBattleReplay); la barra con play/pausa/cursore
    │   │                        resta per chi arriva dall'archivio (replayOnMap). Da /battle-timeline ricostruisce la
    │   │                        classifica per nazione a ogni tick e la mette AL
    │   │                        POSTO di state.battleHeatmapData.nations finché
    │   │                        dura (heatmap, etichette, legenda e frecce la
    │   │                        seguono da sole). Il giro live dei 10 s si ferma
    │   │                        intanto. Solo battaglie registrate dal 2026-10-07.
    │   │                        Sul cursore i SEGNI di sorpassi e ingressi delle
    │   │                        nazioni grosse (analyzeTimeline della scheda), clic =
    │   │                        salto lì.
    │   ├── flowGeometry.js    ← NUOVO — condivisa da tutte le frecce (battaglie,
    │   │                        migrazioni, sfere, time machine): punto di aggancio
    │   │                        di una nazione (capitale se sua, se no etichetta),
    │   │                        archi in Mercatore, brightenColor per le linee.
    │   ├── damagePulse.js     ← NUOVO — in vista Danni: un cuore sulla capitale di
    │   │                        ogni nazione, grande e veloce quanto il danno
    │   │                        dell'ULTIMA ORA completa, alone ambra → rosa con la
    │   │                        quota di attivi pillati. Da /damage-pulse (tutte le
    │   │                        nazioni, un'ora), nessun ripiego.
    │   ├── mapPulses.js       ← NUOVO — tre animazioni di vista, dati GIÀ in pagina:
    │   │                        Produzione = i giacimenti pulsano più in fretta
    │   │                        quanto più sono vicini alla scadenza; Popolazione =
    │   │                        le nazioni respirano in verde/rosso con gli attivi
    │   │                        guadagnati/persi in 24h; Finanziamenti senza nazione
    │   │                        a fuoco = monete che salgono/scendono sulle capitali
    │   │                        col tesoro ±2% in 24h. Popolazione e tesoro sono gli
    │   │                        aggregati del ticker, annunciati con l'evento
    │   │                        `wareraplus:ticker-data`: prima del primo giro del
    │   │                        ticker non c'è niente da disegnare.
    │   ├── sphereLinks.js     ← NUOVO — in vista Sfera: fili potenza → proxy nel
    │   │                        colore della sfera, tratteggiati perché stimati dal
    │   │                        radar (gli stessi gruppi che tingono la mappa),
    │   │                        con un impulso di luce che corre verso il proxy.
    │   │                        Di partenza SOLO la sfera aperta nel pannello
    │   │                        (state.selectedSphereId): tutte insieme erano ~60
    │   │                        fili. Comandi nel pannello: sfera aperta / tutte /
    │   │                        nessuno (`we_sphere_links`).
    │   ├── bonusView.js       ← NUOVO — vista mappa "Bonus battaglia": si clicca
    │   │                        una battaglia e ogni nazione prende il colore del
    │   │                        bonus PIÙ ALTO dei suoi cittadini lì — blu se le
    │   │                        conviene difendere, rosso attaccare, più pieno
    │   │                        fino al massimo. Passa per la heatmap di sempre
    │   │                        (setBattleHeatmap → onBattleSelected, colori in
    │   │                        battleHeatmap.js: state.battleBonusMap); dettagli
    │   │                        e "il tuo bonus" nel riepilogo del pannello
    │   │                        (viewOverview.js: battleBonusHtml). Sulla mappa
    │   │                        solo le voci della NAZIONE: ordine e QG dell'unità
    │   │                        sono del singolo giocatore. Testi in 10 lingue qui.
    │   ├── battleSpending.js  ← NUOVO — quanto è costata una battaglia: taglie
    │   │                        pagate (classifica "money" per nazione) + contratti
    │   │                        mercenari aggiudicati, per schieramento. Tre procedure
    │   │                        PUBBLICHE su api6 (nessun consumo del Worker), un
    │   │                        batch per aggiornamento, cache 60s. Il tooltip
    │   │                        battaglia lo carica solo alla prima apertura della
    │   │                        sezione "Battle spending". Gemello lato archivio:
    │   │                        src/battles/api.js (stesse procedure, altra scala).
    │   ├── builderPreview.js ← NUOVO — le alleanze costruite in Alliance
    │   │                        Builder dipinte SULLA MAPPA ("Show on map"):
    │   │                        una fotografia dei blocchi del builder in
    │   │                        state.builderPreview, che vista Alleanze,
    │   │                        etichette, legenda e riepilogo pannello
    │   │                        leggono PRIMA di blocColorMap/externalBlocsInfo
    │   │                        (dato di gioco, mai toccato). Non è un
    │   │                        collegamento vivo: si aggiorna ripremendo il
    │   │                        bottone. Cade da sola uscendo dalla vista.
    │   ├── blocDamageCurves.js ← NUOVO — danno ora per ora + pillati di un
    │   │                        GRUPPO di nazioni: nella scheda di un'alleanza e,
    │   │                        sovrapposti, nel Fazione 1 vs 2 e nel 1 vs 2 di
    │   │                        Statistiche nazioni (nationCompare.js). Il server somma
    │   │                        con /damage-timeline?countryIds=a,b,c e ripete
    │   │                        `countryIds` nella risposta: ⚠️ un server vecchio
    │   │                        ignora il parametro e manda il MONDO, quindi senza
    │   │                        quell'eco si ricade sulle nazioni una per una
    │   │                        (una volta per sessione ciascuna, 6 alla volta).
    │   │                        ⚠️ Visibili SOLO ai GOVERNI P.A.S.T.A. verificati
    │   │                        (Discord + personaggio, /roles/me →
    │   │                        nazione.abilitata E capacita.gestisceNazione non
    │   │                        vuota: presidente, vice, ministri — il cittadino
    │   │                        comune no) + admin: senza token nessuna richiesta
    │   │                        e la sezione non compare. Cancello di interfaccia,
    │   │                        la serie per nazione resta pubblica.
    │   ├── blocWealthHistory.js ← NUOVO (2026-11-22) — la ricchezza (somma dei
    │   │                        tesori, countryWealth) di un GRUPPO di nazioni giorno
    │   │                        per giorno: nella pagina di un'alleanza e, sovrapposte,
    │   │                        nel Fazione 1 vs 2 e nel 1 vs 2 di Statistiche nazioni
    │   │                        (nationCompare.js). Dati da /treasury-history (lo
    │   │                        scatto delle 02:05 di dayHistory.js, nessun poll nuovo),
    │   │                        più il valore di adesso come ultimo punto. ⚠️ Parte dal
    │   │                        19 set 2026: i giorni importati non hanno il tesoro.
    │   │                        Selettore «Ricchezza dei cittadini»: la somma della
    │   │                        ricchezza dei cittadini (/citizens-wealth-history,
    │   │                        aggregati di server/playerParts.js, dal 4 nov 2026),
    │   │                        ogni giocatore nella nazione di cui era cittadino QUEL
    │   │                        giorno; la stessa serie ha una carta sua nella scheda
    │   │                        Economia della nazione (ecoSection.js).
    │   │                        Nazioni = membri di OGGI. Pubblica, nessun cancello;
    │   │                        senza rideploy del cache-server la rotta è 404 e la
    │   │                        sezione lo dice (pagina) o non compare (1 vs 2).
    │   ├── blocStatsI18n.js ← NUOVO — traduzioni (10 lingue) di Statistiche
    │   │                        alleanze: la CHIAVE è il testo inglese, bT('Weekly
    │   │                        damage'), e ciò che manca ricade sull'inglese.
    │   ├── dualBadges.js, blocStats.js (la scheda di un'alleanza è una PAGINA nel suo contenitore, non un popup: openBlocDetail/renderBlocDetail), weeklyDamage.js, population.js,
    │   │   regions.js, nationTooltip.js, utils.js
    │   ├── cacheClient.js       ← NUOVO — client del server di cache: OGNI funzione ha
    │   │                          fallback se il VPS non risponde (mai un nuovo SPOF)
    │   ├── contestedHeatmap.js, warIntensityHeatmap.js, playstyleHeatmap.js,
    │   │   playstyleTrendHeatmap.js  ← NUOVE viste mappa (regioni contese, storico
    │   │                                bellico, guerra vs eco, trend stile di gioco)
    │   ├── borderStyle.js       ← NUOVO — bordi come nella mappa del gioco: interni nella
    │   │                          tinta della nazione, nazionali colorati per relazione
    │   ├── oceanRoutes.js       ← NUOVO — geometria condivisa delle rotte marittime
    │   │                          (stretti e tappe IN MARE: `npm run check:routes`)
    │   ├── fxCanvas.js          ← NUOVO (2026-12-23) — le animazioni della mappa (ping, cuori,
    │   │                          respiri, monete, comete, impulsi, onde) su un canvas loro:
    │   │                          setFx(nome, forme). Mai più setData a ogni fotogramma —
    │   │                          rifà tutti i tile e ridisegna l'intera mappa.
    │   ├── shipOverlay.js       ← NUOVO — le navi delle rotte su un canvas sopra la
    │   │                          mappa: moto fluido a velocità costante, zero repaint
    │   │                          di MapLibre, condiviso dai due temi
    │   ├── oceanBackground.js   ← NUOVO — rotte animate, tema scuro
    │   ├── regionGraph.js       ← NUOVO — nome, regioni confinanti e punto sulla mappa di
    │   │                          ogni regione, da state.mapDataGlobal (zero fetch). Era la
    │   │                          base della vista "Distanze", tolta il 2026-11-17 (dalla
    │   │                          v0.28.3 niente più casse sulla mappa né ritorno gratis a
    │   │                          casa); l'usano la lavagna delle operazioni e mapPulses.js.
    │   ├── migrationFlows.js    ← NUOVO — vista mappa "Migrazioni": saldo dei cambi di
    │   │                          cittadinanza per nazione (rosso perde, verde guadagna,
    │   │                          assoluto o ogni 100 cittadini 10+) e, cliccando una
    │   │                          nazione, frecce curve DALLA CAPITALE verso dove vanno i suoi giocatori
    │   │                          (arancio) e da dove arrivano (azzurro). Una richiesta a
    │   │                          /migration-flows per tutto il mondo, NESSUN ripiego (non
    │   │                          esiste una chiamata WarEra equivalente). Riepilogo in
    │   │                          viewOverview.js, testi in migrationI18n.js (10 lingue).
    │   │                          Cursore GIORNO PER GIORNO (30 gg, /migration-flows?
    │   │                          daily=1): un giorno scelto sostituisce la finestra
    │   │                          per mappa, classifiche e frecce; con una nazione a
    │   │                          fuoco le barre sono il SUO saldo (quando parte un
    │   │                          esodo). Giorni prima di coverageFrom = buco.
    │   │                          Effetto "volo" 3D finto: ombra a terra sotto l'arco +
    │   │                          comete animate (~30 fps, sorgente propria). Ferme con
    │   │                          scheda nascosta, time machine, overlay (mapIdle.js).
    │   │                          ⚠️ NON guarda prefers-reduced-motion: Windows con le
    │   │                          animazioni spente lo dichiara e l'utente non vedeva
    │   │                          nessun movimento.
    │   │                          ⚠️ text-font delle etichette MapLibre: solo font che
    │   │                          fonts.openmaptiles.org ha davvero ('Open Sans Bold').
    │   │                          'Noto Sans Regular' risponde con una pagina HTML e fa
    │   │                          cadere l'INTERA sorgente («Unimplemented type: 4»).
    │   ├── fundingFlows.js      ← NUOVO — vista mappa "Finanziamenti": saldo dei
    │   │                          bonifici fra tesori (oro riceve, viola dà; 7/30/90 gg
    │   │                          o tutto l'archivio, dal 25 apr 2026) e, cliccando una
    │   │                          nazione, archi da chi la finanzia e verso chi finanzia
    │   │                          lei con MONETE che scorrono nel verso del denaro. Con
    │   │                          una nazione a fuoco si colorano solo lei e i partner.
    │   │                          Dati: la stessa fetchMoneyTransfers della scheda
    │   │                          battaglia (src/battles/moneyTransfers.js), conti in
    │   │                          memoria. Testi in fundingI18n.js.
    │   ├── politicsHeatmap.js   ← NUOVO — vista mappa "Elezioni": dove si vota (rosso,
    │   │                          sfumato per AFFLUENZA di adesso = voti / popolazione
    │   │                          attiva, scala fissa 0–100% ponderata a radice)
    │   │                          e dove sono aperte le candidature (oro), da
    │   │                          /elections?open=1 (la rotta dei ticker)
    │   ├── antiqueTheme.js      ← NUOVO — estetica "mappa antica", tema chiaro
    │   ├── darkFleetTheme.js    ← NUOVO — easter egg illustrati, tema scuro
    │   ├── oceanImages.js, shipTooltip.js  ← i disegni del mare come sorgenti `image` (una texture
    │   │                          ciascuno, non icone; originali in tools/ocean-originals/)
    │   │                          + tooltip navi
    │   └── data/antarctica.geo.json
    ├── political/               ← Political View a moduli ES, attiva a runtime (Fase 2)
    │   ├── main.js              ← orchestratore: initPoliticalView(countryId, {openSenate})
    │   ├── config.js            ← stato condiviso (export let + setter), tema, cache TTL
    │   ├── api.js               ← localFetch, adapter su shared/trpcClient.js
    │   ├── loading.js, i18n.js, ui.js, ticker.js, domTemplate.js, backgroundCanvas.js
    │   ├── senateChamber.js     ← Vista Senato: geometria dell'aula (seggi, spicchi, etichette);
    │   │                         il governo sta nel centro e decide il primo raggio.
    │   │                         Stile in src/styles/senate.css, il resto in senate.js
    │   ├── parliament.js, senate.js, congress.js, presidential.js, party.js,
    │   │   organizer.js, panels.js
    │   ├── (nessun equivalente di embed.js — era dead code nell'originale, non portato)
    │   ├── nav.js, navI18n.js   ← NUOVO (2026-12-22) — testata (bandiera, presidente,
    │   │                          partito al governo), le sette linguette e la barra
    │   │                          «quale elezione». La linguetta aperta sta in
    │   │                          #wp-political-root[data-tab]; main.js passa le azioni
    │   │                          con initNav(). I vecchi #countrySelect ed
    │   │                          #electionSelect restano (il secondo nascosto): sono
    │   │                          loro lo stato, le linguette li comandano
    │   ├── links.js             ← NUOVO — ponti verso Unità Militari e Statistiche
    │   │                          nazioni: unità + guerra/eco nella scheda giocatore e
    │   │                          nella "Composizione" del partito, da getUserLite che
    │   │                          Political scarica GIÀ (porta `mu` e `skills`)
    │   ├── history.js, world.js ← NUOVO — viste "Storia" (presidenti, affluenza,
    │   │                          iscritti, cambi di casacca, governi) e "Mondo"
    │   │                          (calendario elettorale + confronto fra nazioni)
    │   ├── membersChart.js      ← NUOVO — "Iscritti nel tempo" della Storia, esplorabile:
    │   │                          TUTTI i partiti (niente più taglio ai 6 più grandi di
    │   │                          adesso, che nascondeva quelli in declino), legenda che
    │   │                          spegne/isola, zoom, striscia, riquadro, Allarga.
    │   │                          ⚠️ da allargato toglie il blur al .panel (fa da
    │   │                          contenitore ai fixed)
    │   ├── congressLists.js     ← NUOVO (dic 2026) — congresso a LISTE: pannello delle liste (partito, nomi,
    │   │                          voti e %, seggi) e dei loro eletti, in candidatura / voto (seggi
    │   │                          proiettati D'Hondt) / risultato. La forma a liste → forma vecchia la
    │   │                          traduce `normalizeCongressList` in diplomacy/cacheClient.js
    │   ├── simUncertainty.js    ← NUOVO — intervallo 80% dei seggi nel simulatore,
    │   │                          dalla volatilità storica della nazione (mediana delle
    │   │                          ultime 5 coppie di congressi). Retrotest su 25
    │   │                          nazioni: copertura 88,8%, larghezza media 4 seggi
    │   ├── votes.js             ← NUOVO (2026-10-23) — vista "Votazioni": elenco della
    │   │                          nazione (in corso, programmate, archivio con filtri),
    │   │                          modulo per crearne una (governo e congresso), scheda
    │   │                          con la cabina a quattro voti e, a scrutinio finito,
    │   │                          tabellone e dettaglio per partito / schede nulle. Le
    │   │                          fasi si contano sull'ORA DEL SERVER (scarto misurato a
    │   │                          ogni risposta); il giro ogni 20 s ridisegna solo se una
    │   │                          fase cambia, altrimenti aggiorna l'affluenza al suo
    │   │                          posto (la nota di una scheda nulla non si perde).
    │   │                          Dati da /votazioni su warera-plus-api
    │   │                          (server/plusApi/votazioni.js). Link ?tab=votes&vote=id.
    │   │                          Stili in src/styles/politicalVotes.css.
    │   ├── votesHemicycle.js    ← NUOVO — l'emiciclo dello scrutinio PALESE: i seggi
    │   │                          (geometria di parliament.js, per partito) si
    │   │                          accendono verdi/rossi in diretta, poi tabellone e
    │   │                          timbro. Nessun "play": ogni fotogramma disegna lo
    │   │                          stato a `ora del server − scrutinioAlle`, quindi
    │   │                          tutti vedono lo stesso seggio nello stesso istante.
    │   │                          Referendum: ≤400 pallini proporzionali. A votazione
    │   │                          conclusa tutto acceso, con "Rivedi" (solo locale).
    │   ├── votesUrn.js          ← NUOVO — l'urna dello scrutinio SEGRETO: una scheda alla
    │   │                          volta esce, si gira (con la nota se nulla) e vola sul
    │   │                          suo mucchio; barra del sì verso la soglia, poi
    │   │                          tabellone e timbro. In congresso 3 s per ogni scheda,
    │   │                          sempre uguali; solo il referendum accelera (spoglio
    │   │                          rapido oltre le 40).
    │   │                          Stesso principio dell'emiciclo (ora del server). ⚠️ la
    │   │                          scaletta è la formula di durataScrutinio del server:
    │   │                          cambiarne una sola sfasa l'animazione dall'esito.
    │   ├── votesApi.js, votesI18n.js ← client dell'API (token dell'area riservata,
    │   │                          ritorno da Discord `votazioni:<paese>:<id>`) e
    │   │                          dizionario a 10 lingue
    │   └── plusApi.js, plusCharts.js, plusViews.js, plusI18n.js (10 lingue)
    ├── mu/                       ← NUOVO — Esplora Unità Militari
    │   ├── main.js              ← initMuView(container) + openMuDetail(muId)
    │   ├── api.js               ← directory dal server di cache (/mu-directory) con
    │   │                          fallback a paginazione diretta; dettaglio e membri
    │   │                          on-demand. La directory sta in MEMORIA per la
    │   │                          sessione (~550 KB), mai in localStorage.
    │   ├── i18n.js, ui.js       ← dizionario locale (10 lingue) e pezzi di UI comuni
    │   ├── playstyle.js         ← classificatore guerra/economia dai punti abilità
    │   │                          (gemello di classifyPlaystyle nel cache-server: se
    │   │                          cambi soglie o elenchi di skill, cambiali in tutti e due)
    │   ├── muList.js            ← elenco a TABELLA (colonne ordinabili, righe tinte
    │   │                          per tier, colonna "Composizione" coi membri per
    │   │                          nazione + marchio "de facto"), blocchi da 60 righe
    │   ├── muDetail.js          ← scheda unità: sei classifiche + composizione per
    │   │                          nazionalità (calcolata dal vivo sui membri) + membri
    │   │                          + tipo/sponsor/HQ e lega settimanale (v0.28.3)
    │   ├── muType.js            ← NUOVO (2026-11-17) — cartellino del tipo di unità
    │   │                          (Paramilitare / Esercito di Stato con nazione sponsor /
    │   │                          Mercenaria privata) e riquadro della lega settimanale
    │   │                          (muLeague.getMuLeague: girone, punti, premi, ▲▼).
    │   │                          ⚠️ division 0-15, la 15 è la più alta: si mostra +1
    │   ├── ranking.js           ← classifiche, ordinate dalla directory (zero fetch)
    │   ├── muCompare.js         ← NUOVO — linguetta "⚔ 1 vs 1": un'unità contro un'altra,
    │   │                          nello stile del versus comune (shared/versus.js): sei
    │   │                          classifiche, membri, danni e ricchezza per membro, come
    │   │                          giocano i membri, e "DANNI NEL TEMPO" — distacco cumulato
    │   │                          e settimane, di serie da quando esistono entrambe, da
    │   │                          /mu-damage-history (senza rotta il riquadro non c'è).
    │   │                          Bottone "Confronta" nella scheda di un'unità.
    │   │                          Link: ?section=mu&tab=compare&mua=&mub=.
    │   ├── muWealth.js          ← NUOVO — linguetta "Bilancio", l'unica parte CHIUSA
    │   │                          della vista. DUE schermate: ELENCO delle unità con i
    │   │                          loro numeri (zero fetch a WarEra: il server lo calcola
    │   │                          in SQL, quindi "chi sta perdendo" si legge invece di
    │   │                          aprire trenta schede — con ricerca, filtri e colonne
    │   │                          ordinabili) e SCHEDA di una unità, che legge la
    │   │                          ricchezza dal vivo perché le serve il giorno IN CORSO.
    │   │                          Chi comanda UNA sola unità salta l'elenco. Verdetto
    │   │                          guadagna/perde/in pari, barre sulla linea dello zero.
    │   │                          Compare solo a chi COMANDA in gioco un'unità italiana
    │   │                          o de facto italiana ed è entrato con Discord. Chunk a
    │   │                          parte: import() alla prima apertura.
    │   └── wealthApi.js         ← NUOVO — client di /wealth sull'area riservata. Se non
    │                              c'è un token NON parte nessuna richiesta: la vista
    │                              unità è pubblica e si apre migliaia di volte.
    ├── nations/                  ← NUOVO — Statistiche nazioni
    │   ├── main.js              ← initNationsView(container) + openNationDetail(countryId);
    │   │                          tab panoramica / 1 vs 2 / grafici + scheda nazione
    │   ├── api.js               ← nazioni da state.nazioniGlobal (zero fetch) e elenco
    │   │                          cittadini dal cache-server (/country-citizens), con
    │   │                          fallback diretto LIMITATO a 150 utenti se il server manca
    │   ├── metrics.js           ← le metriche in un posto solo (panoramica, 1vs2 e scheda
    │   │                          leggono le stesse definizioni). «Aziende» è l'unica
    │   │                          che viene dal server (/company-count, companyCount.js)
    │   ├── companyCount.js      ← NUOVO (2026-11-26) — aziende che STANNO nella nazione:
    │   │                          /company-count (tutte, ultima notte → scheda e 1vs2) e
    │   │                          ?countryId= (serie → carta della scheda Economia, con
    │   │                          selettore 7/30/60/90 g). Dizionario a 10 lingue dentro.
    │   │                          ⚠️ proprietari attivi negli ultimi 3 giorni (soglia del
    │   │                          censimento); notti prima del 26/11 dai backup, buchi veri.
    │   │                          Filtro attive (dipendenti in rosa) / inattive /
    │   │                          disabilitate (disabledAt): attive dal 20/11, disabilitate
    │   │                          dal 27/11. Metriche «Aziende» e «Aziende attive» con
    │   │                          `list: false`: in scheda e 1vs2, non nell'elenco.
    │   ├── charts.js            ← ciambelle/barre in SVG scritto a mano, niente Chart.js
    │   ├── labourSection.js     ← NUOVO — "Lavoro e tasse" nella scheda nazione:
    │   │                          salari incassati dai cittadini, quota guadagnata
    │   │                          fuori casa, tasse trattenute, gettito dello Stato,
    │   │                          chi li paga e per cosa lavorano. ⚠️ trattenute e
    │   │                          gettito NON si sommano: le prime le incassa la
    │   │                          nazione dove opera l'azienda. Archivio chiuso, e la
    │   │                          fascia in cima lo dichiara.
    │   ├── ecoSection.js        ← NUOVO (2026-11-13) — scheda ECONOMIA della nazione:
    │   │                          tesoro (countryWealth, mai `country.money`) con storia
    │   │                          e variazione 7/30 giorni, bonifici fra tesori in
    │   │                          entrata/uscita, DONAZIONI dei giocatori giorno per
    │   │                          giorno (al tesoro della nazione / alle sue unità), e
    │   │                          quanto ha ricevuto ogni unità. Dal 2026-11-26 anche le
    │   │                          AZIENDE nella nazione nel tempo (companyCount.js).
    │   │                          Dati: /country-treasury, /money-transfers, /donations,
    │   │                          /company-count.
    │   │                          ⚠️ una donation va da un giocatore (buyerId) a chi
    │   │                          riceve (seller*Id), non viceversa: vedi server/donations.js.
    │   ├── muSection.js         ← NUOVO (2026-11-13) — scheda UNITÀ MILITARI della
    │   │                          nazione (registrate lì): membri, danno, ricchezza,
    │   │                          guerra/eco. Zero richieste nuove: directory MU.
    │   ├── stateArmies.js       ← NUOVO (2026-11-17) — sotto muSection: gli ESERCITI DI
    │   │                          STATO che la nazione sponsorizza (muSponsorship.getByCountry)
    │   │                          e quanto le costano (stateArmyExpense.getLedger: petrolio
    │   │                          dell'HQ per giorno UTC, carta delle leggi), stimati in
    │   │                          monete ai prezzi di oggi. Pubbliche, cache 5 minuti.
    │   ├── i18nEco.js           ← dizionario delle due schede (EN/IT/ES/DE/FR)
    │   ├── populationChart.js   ← NUOVO — la popolazione attiva nel tempo: del mondo in
    │   │                          cima ai Grafici, di una nazione in cima alla scheda
    │   │                          Cittadini (/population-history[?countryId=]).
    │   ├── damageCurves.js      ← NUOVO — nella scheda nazione: il danno ORA PER ORA
    │   │                          con sopra, sullo stesso riquadro e su un secondo
    │   │                          asse, la linea dei giocatori PILLATI (item `cocain`,
    │   │                          +60% attacco per 8 ore). Le due serie stanno insieme
    │   │                          apposta: la domanda è se il picco di danno cade dove
    │   │                          cade il picco di pillole. Sotto, la curva del danno
    │   │                          a 14 giorni. Dati da /damage-timeline; se il server
    │   │                          non ce l'ha la sezione non compare.
    │   │                          ⚠️ un'ora senza misura è `d: null` e si disegna come
    │   │                          BUCO (barra assente, linea spezzata), mai come zero.
    │   ├── playstyleTrend.js    ← NUOVO (2026-10-29) — nella scheda "Stile di gioco":
    │   │                          giocatori guerra / economia (e, spegnibili, ibridi e
    │   │                          senza punti) nel tempo, da 24 ore a 90 giorni. Dati da
    │   │                          /mu-playstyle-history, lo storico che il server già
    │   │                          salva per il "da ieri" del pannello mappa: nessun
    │   │                          lavoro lato server. ⚠️ Lo storico è a delta (una riga
    │   │                          solo quando i numeri cambiano): la serie è a SCALINI e
    │   │                          si scarica sempre l'intera ritenzione, perché il valore
    │   │                          a inizio finestra è l'ultima riga PRIMA dell'inizio.
    │   │                          Anche per un GRUPPO (renderGroupPlaystyleTrend): la pagina di
    │   │                          un'alleanza (Statistiche alleanze) somma le serie delle nazioni
    │   │                          membre. ⚠️ Una nazione senza riga a inizio finestra si riempie
    │   │                          all'indietro col primo valore noto, e la nota lo dichiara.
    │   │                          Dal 2026-12-22 solo la LETTURA dello storico (scalini,
    │   │                          somma di più nazioni, finestra): il disegno, uno per
    │   │                          nazione e alleanza, è in playstyleOverview.js.
    │   ├── nationHead.js        ← NUOVO (2026-12-22) — la parte alta della scheda: la
    │   │                          nazione come riga ingrandita della classifica dei danni
    │   │                          settimanali (3 sopra e 3 sotto, 2+2 su telefono) e il
    │   │                          PROFILO: ogni metrica con la posizione fra tutte le
    │   │                          nazioni sullo stesso asse. ⚠️ l'asse è la quota di nazioni
    │   │                          con un valore più basso, non il valore: la linea è metà
    │   │                          classifica. Zero richieste: legge le metriche già in memoria.
    │   │                          Il disegno è in shared/insHead.js, qui i dati della nazione.
    │   ├── playstyleOverview.js ← NUOVO (2026-12-22) — «Giocatori nel tempo»: barra
    │   │                          proporzionale e quattro gruppi, ognuno col suo numero e la
    │   │                          sua curva. ⚠️ ogni curva ha la SUA scala: le altezze non
    │   │                          si confrontano fra loro. Vale per nazione e alleanza.
    │   │                          Serie da playstyleTrend.js.
    │   ├── nationList.js, nationCompare.js, nationDetail.js, i18n.js (10 lingue)
    ├── players/                  ← NUOVO (2026-10-14) — Giocatori: voce di Approfondimenti
    │   │                            (2026-11-03: la scheda Ricchezza si divide nelle cinque
    │   │                            CATEGORIE del gioco, selezionabili — partsChart.js,
    │   │                            i18nParts.js; 2026-11-11: vista "Potere d'acquisto",
    │   │                            valore ÷ indice dei prezzi di pillole, cibo e
    │   │                            proiettili, in monete di oggi — purchasingPower.js)
    │   │                            e destinazione del clic su un cittadino (Statistiche
    │   │                            nazioni → Cittadini; Ctrl/clic centrale aprono ancora il
    │   │                            profilo sul gioco). Partenza: ricerca, "Sono io" (stessa
    │   │                            chiave `we_my_player` della scheda Ricchezza), visti di
    │   │                            recente, classifiche mondiali (ranking.getRanking, la
    │   │                            ladder intera ~470 KB gz, solo all'apertura, in memoria).
    │   │                            Scheda: numeri con posizione mondiale (getUserLite) e
    │   │                            NELLA SUA NAZIONE (/country-citizens), e cinque schede —
    │   │                            Battaglie (col bottino, poolLoot), Ricchezza
    │   │                            (/player-wealth), Aziende e lavoro, Politica, Abilità ed
    │   │                            equipaggiamento. Confronto 1 vs 1 dalla scheda
    │   │                            o dalla partenza (riquadro "1 vs 1", due posti).
    │   │                            ?section=players&player=ID(&vs=ID).
    │   │                            ⚠️ work.getStatsByUserId (con chiave, via proxy) è la
    │   │                            somma ESATTA di getStatsByCompany sulle SUE aziende:
    │   │                            `wage` = salari che PAGA, non quello che incassa
    │   │                            lavorando per altri (verificato 2026-10-14).
    │   │                            ⚠️ La politica legge /political-history della nazione
    │   │                            di OGGI: la carriera prima di un cambio di cittadinanza
    │   │                            non c'è, e la vista lo scrive.
    │   ├── api.js               ← ⚠️ "le battaglie di un giocatore" NON esistono come
    │   │                          procedura e nessuna transazione porta l'id della
    │   │                          battaglia: si chiede battleLootSummary.getByBattleAndUser
    │   │                          (pubblica, 404 = non c'era) per le in corso + le concluse
    │   │                          degli ultimi N giorni dall'archivio, 25 per batch. 3 giorni
    │   │                          ≈ 7 richieste, "cerca più indietro" fino a 31. Il
    │   │                          riepilogo NON dice lo schieramento: la vista non indovina.
    │   │                          I 404 in console sono i batch dove non ha combattuto.
    │   └── main.js, i18n.js (10 lingue); stile in styles/players.css (wp-ply-*), il versus in styles/versus.css
    ├── economy/                  ← NUOVO — Economia: UNA voce di Approfondimenti,
    │   │                            TRE schede (Prezzi, Produzione, Ottimizzatore).
    │   │                            Dal 2026-10-30 NON ci sono più le Rendite di
    │   │                            produzione (con i dipendenti la paga non la
    │   │                            decidi tu e il gioco mostra già il guadagno:
    │   │                            una tabella di rendite per punto con una paga
    │   │                            simulata non diceva niente di più) e la
    │   │                            Ricchezza è passata in Giocatori
    │   │                            (src/players/main.js). I vecchi link
    │   │                            ?tab=yields e ?tab=wealth ricadono sui Prezzi e
    │   │                            sul "mio" giocatore.
    │   │                            ⚠️ Per AFFIANCAMENTO, non per fusione:
    │   │                            src/eco/* non è toccato dentro. Ogni scheda ha
    │   │                            il suo contenitore, ci si monta la vista con la
    │   │                            sua init*(container), e cambiare scheda NASCONDE
    │   │                            invece di smontare. Restano quindi più
    │   │                            dizionari (economy/i18n.js, i18nPlus.js, testi
    │   │                            interni di eco/main.js): è voluto.
    │   ├── main.js               ← initEconomyView(container, {tab}) +
    │   │                          stopEconomyView(). import() per scheda alla prima
    │   │                          apertura: chi entra per i prezzi non si scarica
    │   │                          anche l'Ottimizzatore. Cambiando scheda ferma il
    │   │                          timer di quella che si lascia e lo riattacca
    │   │                          rientrando (le tre init* sono riapribili).
    │   ├── prices.js             ← la scheda PREZZI: elenco di tutte le risorse con
    │   │                          prezzo, denaro/lettera del libro ordini e
    │   │                          variazioni 24h/7g/30g, e per ognuna la sua scheda
    │   │                          col grafico. ZERO fetch proprie — prezzi e libro
    │   │                          ordini li chiede a market/api.js, lo storico a
    │   │                          /price-history.
    │   ├── candleChart.js        ← NUOVO — le candele (SVG a mano). ⚠️ NON sostituisce
    │   │                          market/priceChart.js: quello disegna le sole
    │   │                          chiusure perché sta in una riga alta 88px, questo
    │   │                          massimo/minimo/corpo perché ha una pagina. Un
    │   │                          giorno senza candela è un BUCO in entrambi.
    │   │                          Disegna anche le serie a un valore al giorno
    │   │                          (mode 'line'): l'esploratore accetta `righe` per
    │   │                          non mostrare apertura/massimo/minimo di una tassa.
    │   ├── money.js              ← NUOVO (2026-11-03) — scheda SOLDI: portafogli dei
    │   │                            giocatori (/player-money), tesori delle nazioni
    │   │                            (countryWealth, mai `country.money`, fermo da mesi)
    │   │                            e soldi negli ordini d'acquisto (/order-money), per
    │   │                            nazione / unità. NESSUN ripiego. Dizionario in
    │   │                            economy/i18nMoney.js.
    │   ├── crafting.js           ← NUOVO (2026-11-11) — scheda CRAFTING: ROI di un
    │   │                            craft casuale per rarità (costo, valore atteso,
    │   │                            probabilità di profitto, pezzo per pezzo, lotti) e
    │   │                            valore delle casse (quattro strategie). Prezzi da
    │   │                            getPrices (market/api.js: loadSpotPrices), valore dei
    │   │                            tiri da /gear-market; senza server niente ripiego.
    │   │                            Matematica pura in craftingModel.js (provata contro
    │   │                            una dashboard di terzi), dizionario i18nCraft.js.
    │   │                            Pezzi mostrati come «Elmo T5» (numero = tier) con le
    │   │                            icone del gioco (media.warera.io/images/items/).
    │   ├── production.js         ← NUOVO (2026-10-08) — scheda PRODUZIONE: per
    │   │                          risorsa aziende, dipendenti, salari e tasse sui
    │   │                          salari al giorno, filtro per nazione, e per ogni
    │   │                          risorsa in quali nazioni si produce. Tutto da
    │   │                          /company-census, NESSUN ripiego (servirebbero
    │   │                          ~50.000 chiamate e la chiave): senza server lo dice.
    │   ├── (playerWealth.js TOLTO il 2026-10-30)  ← la scheda RICCHEZZA guardava UN
    │   │                          giocatore, non il mercato, e Giocatori ne aveva già
    │   │                          una scarna: resta quella, in src/players/main.js,
    │   │                          con la versione ricca (posizione, variazioni in %,
    │   │                          finestre 30/90/tutto, giorni migliori e peggiori).
    │   │                          I vecchi link ?section=economy&tab=wealth aprono il
    │   │                          "mio" giocatore (src/main.js). ⚠️ La differenza fra
    │   │                          due giorni è il saldo NETTO, non "spese".
    │   └── i18nPlus.js           ← dizionario (10 lingue) della scheda Produzione e,
    │                              in prestito, della Ricchezza di Giocatori (plusT)
    ├── eco/                      ← NUOVO — Ottimizzatore industriale (port del bot Discord
    │   │                            "WarEra Eco Optimizer" di ArgusIA; la sua card in
    │   │                            cima è stata tolta con la v0.27). Dal 2026-09-19
    │   │                            è la TERZA SCHEDA di src/economy/, non più una
    │   │                            voce di menù sua: il codice qui dentro non è
    │   │                            cambiato, cambia solo chi chiama initEcoView().
    │   │                            ⚠️ Riscritto per la v0.27 (dipendenti NPC, niente
    │   │                            mercato del lavoro): via Posizione, Lavoratori,
    │   │                            Assunzioni e paga da lavoro (storia git), restano
    │   │                            Aziende + Competenze sul dato MISURATO di
    │   │                            work.getStatsByCompany. Vedi AGGIORNAMENTO-v0.27.md.
    │   ├── main.js              ← orchestratore + rendering (era bot.py + embeds.py)
    │   ├── api.js               ← ecoCall via ECO_PROXY_BASE (proxy), dati di gioco;
    │   │                          interruttore `?api=dev` (solo build non-live) che
    │   │                          punta su apidev.warera.io con una chiave in memoria
    │   ├── gameData.js, resolve.js
    │   ├── account.js           ← aziende + work.getStatsByCompany + tassa della nazione
    │   │                          + employee.getCompanyRoster (rosa, dal 2026-10-28)
    │   ├── companies.js         ← scheda Aziende: margine dei dipendenti, segnali,
    │   │                          conti e avvisi dipendente per dipendente (pura)
    │   └── skills.js            ← scheda Competenze: Companies/Energy/Production/
    │                              Management sul budget delle abilità eco (pura)
    ├── market/                   ← il data layer dei PREZZI. Era la vista Rendite di
    │   │                            produzione, tolta il 2026-10-30 (main.js, model.js,
    │   │                            i18n.js e market.css sono nella storia di git):
    │   │                            ne restano due file, usati da economy/prices.js.
    │   ├── api.js                ← due orologi: prezzi + libro ordini (PUBBLICI, diretti
    │   │                          su api6, TTL 5 min, giro automatico mentre la scheda
    │   │                          è aperta) e lo STORICO dal server di cache
    │   │                          (/price-history), senza fallback — il gioco non sa
    │   │                          dire quanto costava ieri, quindi se il server non ce
    │   │                          l'ha la sezione andamento non compare e basta.
    │   └── priceChart.js         ← NUOVO — la linea delle chiusure (SVG a mano, come
    │   │                          nations/charts.js) + variazione 7/30 giorni. Un
    │   │                          giorno senza candela è un BUCO: la linea si spezza,
    │   │                          mai uno zero.
    ├── accordi/                  ← NUOVO (2026-10-23) — Accordi: archivio dei patti di non
    │   │                            belligeranza (nazione–nazione, nazione–alleanza,
    │   │                            alleanza–alleanza), con testo, inizio/fine, unità fuori
    │   │                            dal patto e tetto ai danni per battaglia. Leggere è
    │   │                            pubblico; scrive il governo di una nazione coinvolta
    │   │                            (login Discord + personaggio collegato, SENZA filtro
    │   │                            P.A.S.T.A.). Dati da /accordi su warera-plus-api
    │   │                            (server/plusApi/accordi.js). Stili in accordi.css.
    │   ├── main.js               ← elenco con filtri, modulo (costruito una volta, non
    │   │                          ridisegnato mentre si scrive), controllo battaglie
    │   │                          (/accordi/:id/controllo: attacchi diretti e tetto)
    │   ├── api.js                ← lettura pubblica, scrittura col token di private/api.js;
    │   │                          "Entra con Discord" torna qui (wp_after_login)
    │   └── i18n.js               ← dizionario locale (10 lingue)
    ├── battles/                  ← NUOVO — Battaglie: una voce, due schede.
    │   │                            "Archivio battaglie" (in corso + concluse, con danno,
    │   │                            taglia pagata e contratti mercenari) e "Spese di
    │   │                            guerra" (quanto spende ogni nazione al giorno).
    │   ├── loot.js               ← NUOVO (2026-12-24) — scheda «Bottino»: soglie di
    │   │                          epico/leggendario/mitico per battaglia, round o
    │   │                          battaglia intera. Da /battle-loot, altrimenti lo stesso
    │   │                          conto nel browser. Testi in lootI18n.js.
    │   ├── api.js                ← server di cache (/battle-archive, /war-expenses) con
    │   │                          fallback nel browser: ~10 giorni di elenco e i costi
    │   │                          caricati SOLO per la riga che l'utente apre. Mai 800
    │   │                          richieste per riempire una tabella. Le battaglie IN
    │   │                          CORSO (getLiveBattles) riusano fetchActiveBattles()
    │   │                          di battleHeatmap.js — stessa sorgente dei marker
    │   │                          sulla mappa, nessuna fetch nuova, TTL 4 min contro i
    │   │                          ~2 della mappa. Su una battaglia viva le cache per
    │   │                          battaglia si saltano ({live:true}): taglia,
    │   │                          classifiche e dettaglio crescono ancora.
    │   ├── battleDetail.js       ← scheda di UNA battaglia (a linguette; per le
    │   │                          battaglie in corso anche "Bonus": le nazioni con
    │   │                          un bonus loro, difesa | attacco, più il tuo — da
    │   │                          shared/battleBonus.js): scomposizione per
    │   │                          nazione e per unità militare (danno, quota del
    │   │                          lato, taglia INCASSATA) + elenco dei contratti
    │   │                          mercenari, e in CIMA i FINANZIATORI: le nazioni che
    │   │                          hanno versato nel tesoro dei due belligeranti mentre
    │   │                          la battaglia era aperta (due tabelle, una per
    │   │                          schieramento).
    │   │                          ⚠️ la colonna taglia qui è "incassato",
    │   │                          non "speso": coincidono solo sommando il lato.
    │   │                          Nazioni, Alleanze e Unità anche ROUND PER ROUND
    │   │                          (getRoundRanking: ⚠️ `roundId` DA SOLO, con
    │   │                          `battleId` accanto risponde vuoto). In Bonus due
    │   │                          interruttori sommano a mano ordine e QG d'unità.
    │   │                          Una battaglia viva aperta si rilegge a ogni tick.
    │   ├── moneyTransfers.js ← NUOVO — i bonifici da tesoro a tesoro
    │   │                  (`transaction.getPaginatedTransactions`, tipo
    │   │                  countryMoneyTransfer). Sono POCHI: ~36 al giorno in tutto
    │   │                  il mondo e il cursore si esaurisce in tre pagine, quindi
    │   │                  si scarica UNA lista per sessione e la si filtra in
    │   │                  memoria sulla finestra della singola battaglia — aprire
    │   │                  venti battaglie costa quanto aprirne una. ⚠️ procedura
    │   │                  TOKEN-GATED (401 su api6): passa dal proxy, unica della
    │   │                  sezione a farlo. Lo storico copre ~3 giorni: per una
    │   │                  battaglia più vecchia la vista dice "fuori portata", non
    │   │                  "nessun finanziamento".
    │   ├── battleTimeline.js ← NUOVO — "Andamento della battaglia" nella scheda,
    │   │                  sotto i finanziatori: danno al minuto per lato + punti
    │   │                  del round, i SORPASSI (cambio di segno del danno del
    │   │                  round, con chi ha spinto nei 10 minuti prima e chi era
    │   │                  "appena entrata") e l'ora d'ingresso di ogni nazione
    │   │                  (±2 min: il danno per nazione esce solo al tick). Da
    │   │                  /battle-timeline, nessun fallback: senza server, o per
    │   │                  una battaglia chiusa prima del deploy, non compare.
    │   │                  ⚠️ una battaglia già aperta al primo sguardo ha la prima
    │   │                  lettura come FONDO (`baseAt`): chi c'era non è un
    │   │                  ingresso. Testi in timelineI18n.js (10 lingue).
    │   │                  + SOLDI SPESI (analyzeMoney), scheda a sé "Timeline taglie": totale,
    │   │                  taglia e contratti cumulati, per lato. Taglia =
    │   │                  discesa del salvadanaio (solo battaglie registrate
    │   │                  dopo il rideploy del 2026-10-20); ⚠️ un calo oltre
    │   │                  1 per 1k di danno è una taglia RIMESSA, non pagata.
    │   │                  Contratti = aste aggiudicate all'ora di chiusura
    │   │                  (ci sono sempre). La taglia pagata prima della
    │   │                  registrazione = taglia della testata − registrata:
    │   │                  punto di partenza, così la fine coincide con la scheda.
    │   ├── timelineChart.js ← NUOVO — il grafico di battleTimeline.js reso
    │   │                  esplorabile: zoom (rotella, pizzico, trascinamento,
    │   │                  scorciatoie per round), striscia di navigazione per
    │   │                  spostarsi, riquadro al passaggio, "Allarga" a tutta
    │   │                  finestra (alza l'overlay sopra le barre del menu) e
    │   │                  sorpassi vicini raggruppati in una pillola "2–5".
    │   │                  Disegna a pixel veri (ridisegna al resize) e accorpa
    │   │                  le barre a 2px come MEDIA pesata sul tempo; lo zoom
    │   │                  sopravvive ai repaint della scheda (battaglie vive).
    │   │                  Due stage (danno | soldi) con lo STESSO intervallo, e
    │   │                  legenda a interruttori (localStorage wp_btl_tl_hidden):
    │   │                  nei soldi voce × lato, colore = lato, tratto = voce.
    │   ├── wars.js               ← NUOVO (2026-11-12) — scheda "Guerre": le battaglie
    │   │                            dell'archivio raggruppate per `war` (costi, danno, vittorie
    │   │                            per nazione), riga espandibile → battaglie → dettaglio.
    │   │                            Dipende da `wr` nell'archivio del server (vedi CLAUDE.md)
    │   │                            Dal 2026-11-26 anche "Per alleanza" (alliances.js) e, in
    │   │                            ogni guerra, la tabella per alleanza.
    │   ├── alliances.js          ← NUOVO (2026-11-26) — viste "per alleanza" di Guerre e
    │   │                            Archivio: battaglie sommate per alleanza (vinte/perse,
    │   │                            danno fatto/subito, taglie, contratti, fronti, membri,
    │   │                            guerre). Alleanza del GIORNO della battaglia (blocIdAt di
    │   │                            app/timeMachineAlliances.js, ora dall'ObjectId), ripiego
    │   │                            su quella di oggi dichiarato. Battaglie interne: una
    │   │                            volta, né vinte né perse.
    │   ├── links.js              ← NUOVO (2026-11-26) — i link: ⚔ alla guerra di ogni
    │   │                            battaglia (<a href> vero), "🔗 Copia link". L'URL segue
    │   │                            la vista (?tab= &war= &by= &ally= &nation= &days= &cols=,
    │   │                            linkState/applyLinkState in main.js, URL_KEYS in backNav).
    │   ├── main.js, battleList.js, warExpenses.js, i18n.js (10 lingue)
    │   │                       warExpenses.js: vista per nazione o per ALLEANZA (somma sui
    │   │                       membri, state.nationAlliancesMap) + colonne Incassato/Saldo
    │   │                       dal flusso /war-flows (aggregateFlows in api.js). Dal
    │   │                       2026-11-26 colonne "Conti" (tesoro, Δ tesoro, spesa/tesoro,
    │   │                       Δ soldi e ricchezza dei cittadini) e "Situazione economica"
    │   │                       nel dettaglio, da /treasury-history e /citizens-wealth-history
    │   │                       (getWarEconomy/econDelta in api.js). Non causale: lo dice.
    ├── tournament/               ← NUOVO (2026-10-25) — Tornei: voce di Approfondimenti,
    │   │                            schede Unità militari / Nazioni, ognuna dal torneo
    │   │                            più recente del suo tipo (menù per i precedenti).
    │   ├── api.js                ← PRIMA /tournament del server di cache (server/
    │   │                          tournament.js: forza delle squadre già sommata, nomi e
    │   │                          stemmi, la squadra di `me`: ~50 KB gzip invece di ~700).
    │   │                          Ricaduta, tutto PUBBLICO su api6: tournament.getManyPaginated
    │   │                          (tabellone incluso, il filtro `type` è ignorato),
    │   │                          tournamentTeam.getByTournamentId (iscritti, danno nel
    │   │                          torneo), battle.getById per i punteggi in corso. Il
    │   │                          danno settimanale per giocatore è la classifica di
    │   │                          Giocatori (players/api.js fetchLeaderboard): stessa
    │   │                          cache di sessione, nessuna fetch nuova.
    │   ├── model.js              ← tabellone a livelli (la qualificazione NON è una
    │   │                          colonna), settori + fase finale oltre 5 livelli,
    │   │                          percorso di una squadra e possibili avversari letti
    │   │                          da possible*TeamIds (li aggiorna il gioco). Forza =
    │   │                          danno settimanale dei soli ISCRITTI: potenziale
    │   │                          (somma) o media per chi ha colpito. ⚠️ settimana in
    │   │                          corso: riparte da zero, e su un torneo concluso non
    │   │                          è quella in cui si è giocato (la vista lo dice).
    │   │                          PROBABILITÀ: P(A batte B) = a^k/(a^k+b^k), k tarato
    │   │                          sulle partite finite del torneo (≥30, sennò 0,95/0,85
    │   │                          misurati il 2026-10-25: favorito 250/329), propagate
    │   │                          lungo il tabellone (arrivo, incontro, titolo); partita
    │   │                          in corso condizionata sul punteggio. Con la FORMA (danno
    │   │                          per round nelle partite finite, dal server) diventa
    │   │                          logit P = k1·ln(a/b) + k2·ln(forma_a/forma_b) — stesso
    │   │                          calcolo di server/tournament.js. sideTeam + forced = la
    │   │                          simulazione "e se…?".
    │   ├── main.js               ← disegno: tabellone con linee SVG dopo il layout,
    │   │                          scheda squadra (percorso, avversari dal più duro con
    │   │                          fascia di difficoltà), classifica di forza, ricerca,
    │   │                          "La mia unità" da we_my_player. Link ?section=
    │   │                          tournament&tab=country&team=<tournamentTeamId>.
    │   │                          Composizione della squadra (/tournament/team, nomi da
    │   │                          players/api.js fetchNames), registro delle previsioni,
    │   │                          simulazione: vincitori scelti a mano, solo in memoria.
    │   └── i18n.js               ← dizionario locale (10 lingue)
    ├── guide/                    ← NUOVO — Guida "Come si usa": SOLO testo statico
    │   ├── main.js                  (zero fetch, zero stato) + i18n.js a 10 lingue.
    │   └── i18n.js                  È la vista più leggera dell'app, deve restarlo.
    ├── tools/                    ← NUOVO (2026-10-26) — Altri strumenti: link ai tool
    │   │                            della community WarEra, DI TERZI (avviso in testa).
    │   │                            Testo statico come la Guida, ultima voce di
    │   │                            Approfondimenti, ?section=tools.
    │   ├── list.js              ← l'elenco dei siti: UNICO posto, una voce per sito
    │   │                          (nome, url, una riga per lingua). Niente loghi.
    │   ├── main.js              ← le schede (link interi, nuova scheda, noopener)
    │   └── i18n.js              ← titolo, intro, avviso, etichette in 10 lingue
    ├── private/                  ← NUOVO — Area riservata (login Discord + personaggio
    │   │                            verificato). Parla SOLO con warera-plus-api
    │   │                            (server/plusApi/, processo separato, vedi il suo README).
    │   ├── main.js              ← la vista (dal 2026-12-27): schede in alto (Plancia, La mia
    │   │                          nazione, Operazioni, Contratti, Amministrazione) e il
    │   │                          profilo in un menu a destra. Una scheda chiusa non carica
    │   │                          niente; Contratti mostra quante richieste aspettano la firma.
    │   ├── cruscotto.js         ← NUOVO (2026-12-27) — la PLANCIA: la prima pagina, diversa per
    │   │                          carica. Qui i dati (letti una volta, tenuti per scena) e la
    │   │                          scelta della scena; «Guarda da» cambia punto di vista e
    │   │                          mostra solo scene che chi guarda può già aprire.
    │   ├── cruscottoScene.js    ← le scene: tutto (presidente), difesa (mappa, linea del tempo
    │   │                          di bunker e basi, forze, battaglie), economia (tesoro, flussi,
    │   │                          donatori, petrolio), esteri, interni, comunicazione, comando
    │   │                          unità, cittadino/congresso.
    │   ├── cruscottoMappa.js    ← la mappa della plancia: SVG sulla geometria già in memoria
    │   │                          (`state.baseGeoJSON`), non una seconda MapLibre. Basi e
    │   │                          bunker accesi, in accensione (anello = quanto manca), spenti;
    │   │                          la geometria arriva dopo: cruscotto.js ridisegna finché manca.
    │   ├── pezzi.js             ← mattoni della plancia: numeri, barre, linee, colonne, scelte
    │   ├── petrolio.js          ← petrolio CONSUMATO all'ora da una nazione a scelta (basi,
    │   │                          bunker, centri di pacificazione, Eserciti di Stato). È una
    │   │                          stima dalla formula del gioco (gameConfig.upgradesConfig).
    │   │                          ⚠️ Le riserve non ci sono: l'inventario di una nazione non è
    │   │                          pubblico, quindi niente «finisce fra X».
    │   ├── i18nCruscotto.js     ← dizionario (10 lingue) di plancia e petrolio
    │   ├── i18nTavolo.js        ← dizionario (10 lingue) della pagina contratti nuova
    │   ├── nazione.js           ← NUOVO — "La mia nazione". Dal 2026-10-15 a SEI SCHEDE
    │   │                          interne sotto una testata fissa (nazione, ora della lettura,
    │   │                          guerre / battaglie / allarmi nuovi): ADESSO (una frase sola
    │   │                          scelta da sintesi() — regola e soglie scritte lì —, quattro
    │   │                          numeri, chi ci minaccia, confini 24 h, cose da fare), FRONTE
    │   │                          (una riga per nemico che si apre su pillole, potenziale,
    │   │                          battaglie contro di lui, sue regioni al confine e suoi cambi;
    │   │                          poi forza, battaglie + 48 ore, allarmi, regioni, guerra 30 gg),
    │   │                          NAZIONE (numeri in tre gruppi con mini-curva, 14 giorni,
    │   │                          classifiche, bonifici), PERSONE, POLITICA, IMPOSTAZIONI
    │   │                          (canali Discord, accessi). Colori di stato a tre livelli
    │   │                          (alto/medio/ok, `--liv` in private.css). Grafici in SVG a
    │   │                          mano. Dati da /nazione e /nazione/nemici: nessuna chiamata nuova.
    │   │                          In PERSONE, dal 2026-10-26, "Aziende all'estero" (cittadini con
    │   │                          aziende in regioni di altre nazioni) da /nazione/aziende-estero.
    │   ├── fronti.js            ← quale guerra conta adesso: battaglie e danno degli ultimi 7
    │   │                          giorni, non i pillati. Ordina i nemici in «Adesso», Fronte e plancia.
    │   ├── panoramica.js        ← NUOVO (2026-10-30) — "Cosa puoi fare": prima pagina dopo il
    │   │                          login. Una card per funzione (nazione, operazioni, contratti,
    │   │                          amministrazione + Bilancio unità, Accordi, Votazioni) con
    │   │                          "aperta a te" / "non aperta" e, se chiusa, il PERCHÉ. Serve
    │   │                          a chi non è di una nazione P.A.S.T.A.: prima vedeva solo "non
    │   │                          aperta al tuo paese". ⚠️ Annuncio, non permesso: la regola in
    │   │                          `stato()` rispecchia quella del server (filtroNazione,
    │   │                          capacitaDi), che resta l'unico a decidere. Le funzioni fuori
    │   │                          dall'area chiudono l'overlay e aprono la sezione.
    │   ├── i18nPanoramica.js    ← dizionario (10 lingue) di panoramica.js
    │   ├── admin.js + i18nAdmin.js ← pannello permessi: si sceglie il DIRITTO (governo, gestire una
    │   │                          nazione, chiedere per un'unità, bloccare un ruolo), non "ambito/ruolo/grant";
    │   │                          mostra poteri effettivi (GET /roles/admin/account/:id) e modifiche con "Togli"
    │   ├── i18nNazione.js       ← dizionario (10 lingue) di nazione.js e delle sezioni
    │   ├── operazioni.js        ← NUOVO (2026-10-22) — pagina "Operazioni", subito dopo la
    │   │                          nazione: la lavagna dei piani. Un flowchart su un asse
    │   │                          orario — corsie rivolte / fronte / supporto, una scheda per
    │   │                          passo all'ora prevista, frecce SVG "questo dopo quello"
    │   │                          (tratteggiate finché il precedente non è fatto). "In attesa"
    │   │                          si RICAVA dalle frecce, non si salva. Regioni scelte per nome
    │   │                          (datalist), la partenza di un attacco fra le confinanti
    │   │                          (regionNeighbors). Badge "battaglia aperta" da /battles.
    │   │                          Si lavora SUL GRAFICO: clic su un punto vuoto = aggiunta
    │   │                          rapida (cosa + dove, ora del punto); trascinare una scheda
    │   │                          cambia orario/corsia; dalla maniglia destra si tira una
    │   │                          freccia; clic su una freccia la toglie; clic sulla pillola
    │   │                          = menu dello stato. Pannello a destra con dettaglio, modulo
    │   │                          completo e battaglie aperte da aggiungere col "+". Senza
    │   │                          operazioni c'è una bozza: il primo passo la crea. Dati
    │   │                          da /operazioni (server/plusApi/operazioni.js). Stili in
    │   │                          src/styles/privateOperazioni.css.
    │   ├── mappaOperazione.js   ← "Vedi sulla mappa": chiude l'area e disegna l'operazione
    │   │                          sulla mappa PRINCIPALE (archi regione→regione con punta,
    │   │                          cerchi e cartellini numerati, barra in basso con i passi,
    │   │                          "Torna alla lavagna"). Toglie tutto alla chiusura. ⚠️ il
    │   │                          punto di una regione è regionAnchor (geometria della mappa),
    │   │                          NON regionData.position: vedi regionGraph.js.
    │   ├── operazioniComuni.js  ← numero, stato ricavato, orario e colori di un passo:
    │   │                          condivisi da lavagna e mappa
    │   ├── i18nOperazioni.js    ← dizionario (10 lingue) delle operazioni
    │   ├── board.js, battles.js ← contratti mercenari in tre pagine: Richieste (per battaglia,
    │   │                          filtri, si corregge e si ritira sul posto), Chiedi un
    │   │                          contratto (le battaglie, poi il modulo), Impostazioni (chi
    │   │                          viene taggato, lista permessi, canali). Stili in
    │   │                          src/styles/privateTavolo.css; la plancia in
    │   │                          privateCruscotto.css, il resto in private.css.
    │   └── admin.js, selettori.js, api.js, i18n.js
    ├── panel/                   ← NUOVO
    │   ├── countryPanel.js      ← pannello laterale nazione (+ riepilogo sfere e viste)
    │   ├── nationWatch.js       ← NUOVO — il blocco "sotto osservazione" in CIMA al
    │   │                          pannello: proxy (rilevati dal radar), guerra/eco
    │   │                          col travaso a 24h, e chi e' arrivato/partito in 7
    │   │                          giorni. Richiesta dell'utente: e' un problema di
    │   │                          ORDINE — il pannello apriva col grafico del
    │   │                          parlamento, che cambia alle elezioni, mentre la roba
    │   │                          che cambia ogni giorno stava sotto o non c'era.
    │   │                          ⚠️ la sezione movimenti NON ha ripiego (/citizen-moves,
    │   │                          nessuna chiamata diretta equivalente esiste): senza
    │   │                          server non compare, come /damage-timeline.
    │   │                          ⚠️ la sezione sfera ha un contenitore suo
    │   │                          (#wp-panel-sphere-watch) perche' il radar arriva dopo:
    │   │                          rigenerare tutto il blocco staccherebbe dal documento
    │   │                          il nodo che renderPlaystyle si e' gia' preso.
    │   ├── viewOverview.js      ← contenuto del riepilogo che si apre entrando in una
    │   │                          vista mappa (alleanze, popolazione, danni sett.,
    │   │                          regioni contese, storico bellico, guerra vs eco):
    │   │                          classifica + descrizione per le viste non ovvie.
    │   │                          Solo markup/dati — apertura, linguetta mobile e
    │   │                          click stanno in countryPanel.js
    │   ├── nationFlag.js        ← bandiera/codice ISO di una nazione, condivisi dai
    │   │                          due pannelli (erano privati in countryPanel.js)
    │   ├── parliamentChart.js   ← grafico emiciclo nel pannello (nativo, indipendente da src/political/)
    │   └── panelResize.js       ← drag per ridimensionare il pannello (nazione e time machine)
    ├── news/                    ← NUOVO (2026-12-26) — la sezione News, cinque schede
    │   ├── main.js              ← schede e link (?section=news&tab=…&day=&article=&draft=&paper=)
    │   ├── digest.js            ← Giornale: l'edizione del giorno, anche come articolo
    │   ├── live.js              ← nel Giornale e in In diretta: fascia ULTIM'ORA (dal ticker),
    │   │                          battaglie aperte, nomi delle nazioni colorati (coloraNomi)
    │   ├── hover.js             ← scheda della nazione al passaggio su un nome
    │   ├── articles.js, filterMenu.js, reader.js ← Articoli: elenco, filtri, lettore
    │   ├── translate.js         ← traduzione: quella del browser dove c'è, se no MyMemory
    │   ├── write.js, editor.js, editorExt.js, templates.js, entities.js ← Scrivi: editor
    │   │                          TipTap che produce l'HTML degli articoli del gioco
    │   ├── facts.js             ← NUOVO — le notizie con un fatto dentro («India prende 4 regioni
    │   │                          in un giorno»): dagli archivi del giorno a una riga con peso,
    │   │                          titolo e contesto. Una notizia nuova si aggiunge qui, coi
    │   │                          testi in i18nFacts.js. Le usano Giornale, colonna e articoli
    │   ├── autoArticles.js      ← NUOVO — gli articoli interi (mondo, nazione, alleanza, due a
    │   │                          confronto, battaglia, mercato): aprono con la notizia più
    │   │                          grossa, poi ritratto, settimana, adesso, tesoro. Niente tabelle
    │   ├── blocks.js            ← i pezzi singoli da inserire (tabelle, elenchi, numeri).
    │   │                          Un pezzo nuovo = una riga in PEZZI
    │   ├── dataPanel.js         ← le porte su facts, autoArticles e blocks: foglio bianco,
    │   │                          colonna, «/» nel testo
    │   ├── drafts.js            ← bozze: sul dispositivo, sull'account o in un giornale
    │   ├── rooms.js             ← Redazioni: giornali, membri, inviti, edicola
    │   ├── sanitize.js          ← ⚠️ l'HTML degli articoli è di terzi: in pagina solo da qui
    │   ├── api.js, util.js
    │   └── i18n.js, i18nWrite.js, i18nData.js, i18nFacts.js ← una riga per frase, dieci lingue separate da «|»
    │                              (stili in newsPlus.css e newsWrite.css)
    ├── app/                     ← NUOVO — orchestrazione integrazione
    │   ├── politicalOverlay.js ← apre Political in-page (import() dinamico di src/political/main.js)
    │   ├── muOverlay.js        ← apre Esplora Unità Militari
    │   ├── nationsOverlay.js   ← apre Statistiche nazioni
    │   ├── economyOverlay.js   ← apre Economia (prezzi + rendite + ottimizzatore) e
    │   │                         alla chiusura ferma i timer di TUTTE le schede
    │   │                         aperte, non solo di quella in vista. Prende il
    │   │                         posto di ecoOverlay.js e marketOverlay.js, che
    │   │                         non esistono più.
    │   ├── battlesOverlay.js   ← apre Battaglie (archivio + spese di guerra) e alla
    │   │                         chiusura ferma il giro delle battaglie in corso
    │   ├── accordiOverlay.js   ← apre Accordi (src/accordi/*), voce in Approfondimenti
    │   ├── tournamentOverlay.js ← apre Tornei e alla chiusura ferma il giro di
    │   │                         aggiornamento del torneo in corso (3 minuti)
    │   ├── visitorCounter.js   ← NUOVO — pill "N visite · ● M" in #wp-bottom-credits,
    │   │                         accanto a Ko-fi e all'autore. Due numeri diversi: le
    │   │                         VISITE (cumulative) da /visits sul server di cache,
    │   │                         che parte dal totale misurato da Vercel Analytics fino
    │   │                         al 2026-08-31 (1325, seme lato SERVER: cambiarlo non
    │   │                         richiede un deploy del client), e gli ONLINE ADESSO
    │   │                         (pallino verde), che il server conta in memoria su una
    │   │                         finestra di 5 minuti. Il client ripassa ogni minuto
    │   │                         con `count=0` — "ci sono ancora" senza gonfiare il
    │   │                         totale — e smette a scheda nascosta, così una scheda
    │   │                         dimenticata esce dal conto da sola. Il ritmo lo detta
    │   │                         il server (`heartbeatMs` nella risposta).
    │   │                         Nessun IP registrato: il browser si genera un id
    │   │                         casuale in localStorage, che serve solo a non contare
    │   │                         due volte nello stesso giorno. Server giù = niente
    │   │                         pill; server vecchio che non manda `online` = pill con
    │   │                         le sole visite. Mai un numero inventato.
    │   │                         Pill unica in tre parti: visite | ● online (sito +
    │   │                         sfondi Wallpaper Engine accesi, li somma il server) |
    │   │                         🖥 iscritti su Wallpaper Engine (letti da Steam ogni
    │   │                         ora, link al Workshop). Gli sfondi battono con
    │   │                         `source=wallpaper`: entrano negli online, MAI nelle
    │   │                         visite. Dentro lo sfondo la pill è in sola lettura.
    │   ├── wallpaperMode.js    ← NUOVO — modalità sfondo (?wallpaper=1, flag in
    │   │                         shared/wallpaper.js): niente contatori né analytics,
    │   │                         niente barra menù e crediti (wallpaper.css), riepiloghi
    │   │                         delle viste dietro la linguetta anche su desktop, fascia
    │   │                         "i" (la tastiera non arriva a uno sfondo). Proprietà
    │   │                         dall'involucro (wallpaper/) via URL all'avvio, poi la
    │   │                         pagina stessa definisce wallpaperPropertyListener (WE
    │   │                         la richiama dal vivo, verificato); chiave API dal
    │   │                         frammento #k=, tolta subito, in memoria.
    │   │                         setPaused → mapIdle. Niente <select> visibili: crash.
    │   ├── newsOverlay.js      ← apre la sezione News (src/news/main.js)
    │   ├── guideOverlay.js     ← apre la Guida "Come si usa"
    │   ├── toolsOverlay.js     ← apre Altri strumenti (src/tools/*)
    │   ├── newsTicker.js       ← ticker in cima alla mappa: battaglie, elezioni, nuove
    │   │                         guerre, sworn enemy, popolazione, tesoro. Le ultime
    │   │                         quattro arrivano già pronte dal server (/ticker), non
    │   │                         più da snapshot in localStorage. Tetto per categoria
    │   │                         (CAT_CAP) così una sola non monopolizza il ticker.
    │   ├── livePings.js        ← NUOVO — la mappa "viva": un ping per evento.
    │   │                         Battaglia nuova = onde arancioni sulla regione; cambio
    │   │                         di proprietario = onde nel colore del nuovo padrone
    │   │                         (da /region-history/events ogni 3 min); guerra,
    │   │                         nemico giurato, pace, patto = impulso fra le capitali.
    │   │                         Le altre fonti le passa il ticker a ogni giro (zero
    │   │                         fetch). Etichetta col testo del ticker. All'apertura
    │   │                         gli ultimi 30 minuti, poi solo il nuovo, uno alla volta.
    │   │                         Clic su una notizia (ticker o vista News) = la mappa
    │   │                         vola sul posto e rifà il ping: newsTicker.js tiene
    │   │                         il bersaglio di ogni messaggio (newsTargetFor) e
    │   │                         pingNewsTarget lo suona.
    │   ├── newsView.js         ← News → In diretta: lo STESSO materiale del ticker, completo,
    │   │                         fermo e raggruppato per categoria. Zero fetch nuove —
    │   │                         riusa getNewsGroups() del ticker.
    │   ├── timeMachine.js      ← la time machine: barra in basso, riproduzione, selezione,
    │   │                         ?tm=<epoch ms>. Dal 2026-12-24 sta SULLA mappa principale
    │   │                         (prima ne apriva una seconda) e non aspetta più il server:
    │   │                         la storia è tutta in memoria, quindi trascinare e riprodurre
    │   │                         non fanno richieste. ⚠️ Qualunque cambio di vista passa da
    │   │                         state.timeMachineExit: una vista nuova che non usa
    │   │                         setColoringMode / setMapSource deve chiamarlo.
    │   ├── timeMachineHistory.js ← NUOVO — la storia delle regioni in memoria: fotografia
    │   │                         iniziale (/region-history/at?ts=0) + ~15.800 eventi, con un
    │   │                         cursore che va avanti e indietro. Dà solo le regioni
    │   │                         CAMBIATE: la mappa ridipinge quelle. Verificato identico
    │   │                         a /region-history/at.
    │   ├── timeMachinePanel.js ← NUOVO — il pannello a destra nel passato: classifica del
    │   │                         territorio (con variazione a 7 giorni), battaglie del
    │   │                         giorno, scheda della nazione selezionata. Stesso guscio
    │   │                         (.wp-panel) di quello di oggi.
    │   ├── timeMachineBlocs.js ← NUOVO — la vista «Alleanze»: colori della mappa per
    │   │                         alleanza a quell'istante, elenco con regioni e variazione
    │   │                         a 7 giorni, grafico dell'andamento, scheda di un'alleanza
    │   │                         (membri, nemici, ingressi e uscite). Zero richieste nuove.
    │   │                         Prima del 10 giugno 2026 non ci sono gruppi: mostra quanti
    │   │                         alleati aveva ogni nazione. Link ?tmv=blocs.
    │   ├── timeMachineI18n.js  ← NUOVO — i testi propri della time machine, 10 lingue.
    │   ├── timeMachineDay.js   ← NUOVO — la giornata storica per la time machine
    │   │                         (/day-history): patti, guerre, nemico giurato nel
    │   │                         popup del click e battaglie aperte sotto la
    │   │                         classifica del territorio. Una fetch per giorno
    │   │                         FERMATO, mai una per fotogramma di playback, e
    │   │                         nessun fallback: se il server non ce l'ha, le
    │   │                         sezioni non compaiono.
    │   ├── timeMachineFront.js ← NUOVO — il fronte che avanza: in riproduzione la regione
    │   │                         presa si riempie poco a poco dal confine del conquistatore
    │   │                         (sbarco = dalla costa più vicina, rivolta = dal centro).
    │   │                         Custom layer WebGL: la distanza dal confine la calcola lo
    │   │                         shader, niente geometrie rimandate a ogni fotogramma.
    │   │                         ⚠️ firma render(gl, matrix) di MapLibre 4, la 5 la cambia.
    │   │                         Chi parte e quando lo decide timeMachineMap.js (_launch).
    │   ├── timeMachineFlashes.js ← NUOVO — anello piccolo + riga sopra la barra quando una nazione
    │   │                         entra in un'alleanza o ne esce (solo blocchi: le
    │   │                         bilaterali sono ~250 al giorno).
    │   ├── timeMachineLinks.js ← NUOVO — guerre (rosso, trattini che scorrono),
    │   │                         nemico giurato (più spesso) e patti (viola che
    │   │                         respira) della nazione SELEZIONATA come archi dalla
    │   │                         sua capitale di quel giorno. Solo per la selezione:
    │   │                         il mondo intero sono ~1.200 coppie al giorno.
    │   │                         Spenti in riproduzione.
    │   ├── timeMachineBattles.js ← NUOVO — le battaglie del giorno: si accende il tratto di
    │   │                         confine fra attaccante e regione, spesso quanto il danno
    │   │                         (o la potenza, nei giorni importati); un anello se non
    │   │                         confinano. La regione la aggiunge /day-history in
    │   │                         lettura dall'archivio battaglie: c'è da luglio 2026.
    │   ├── timeMachineMap.js   ← il disegno, sulla mappa principale: un riempimento e un
    │   │                         bordo sopra le regioni, colorati con feature-state (niente
    │   │                         setData, che ricalcola la geometria: era il blocco). Nasconde
    │   │                         i livelli di oggi e li rimette uscendo. I nomi li disegna
    │   │                         diplomacy/labels.js, con state.timeMachineLabels.
    │   ├── desktopMenuBar.js   ← barra menù desktop (Viste mappa / Approfondimenti /
    │   │                         Impostazioni, ricerca ⌘K, Preferiti)
    │   ├── mobileMenuBar.js    ← equivalente mobile (drawer)
    │   ├── meWidget.js         ← NUOVO (2026-10-30) — blocco "Il mio personaggio" in cima ai
    │   │                          Preferiti (desktop e mobile): tre righe (personaggio, unità,
    │   │                          nazione) o la ricerca per collegarlo. Costruito una volta
    │   │                          sola per barra (ascolta i propri eventi).
    │   ├── pins.js             ← store dei Preferiti (nazioni/alleanze/unità), localStorage
    │   ├── backNav.js          ← NUOVO — tasto Indietro (browser, gesto Android, PWA):
    │   │                         chiude la cosa aperta invece di USCIRE dal tool.
    │   │                         Chi apre chiama pushBack(id, onBack, isOpen), chi chiude
    │   │                         dropBack(id); id gerarchici ('mu/detail' figlio di 'mu',
    │   │                         che si registra solo col genitore aperto). In cronologia
    │   │                         c'è AL MASSIMO una voce in più (la sentinella), qualunque
    │   │                         sia la profondità. Collegati:
    │   │                         overlay, schede di dettaglio (unità, nazioni, battaglie,
    │   │                         prezzi, bilancio), finestre di Political, Statistiche
    │   │                         alleanze e popup, pannello nazione (SOLO con una
    │   │                         selezione: il riepilogo di una vista appartiene alla
    │   │                         vista), viste mappa ≠ Diplomazia, battaglia selezionata,
    │   │                         time machine, drawer e ricerca mobile. Spento con
    │   │                         ?wallpaper=1. ⚠️ Una cosa nuova che "si apre" va
    │   │                         registrata qui, o Indietro torna a far uscire.
    │   │                         ⚠️ replaceState: passare history.state, MAI null —
    │   │                         azzererebbe il marchio della sentinella.
    │   │                         LINK CONDIVISIBILI: ogni livello porta i suoi parametri
    │   │                         (4° argomento di pushBack, o updateBackParams) e l'URL
    │   │                         si riscrive da sé: ?map= (con ?days= e ?focus= in
    │   │                         Migrazioni/Finanziamenti — il fuoco è il livello figlio
    │   │                         'mapview/focus' — e ?region= in Distanze) ?country=
    │   │                         ?alliance= ?sphere=
    │   │                         ?battle= ?section= (political, economy, news, mu,
    │   │                         nations, battles, guide, tools, private, alliances) ?tab=
    │   │                         ?item= ?mu= ?nation= ?senate=. Si toccano SOLO le
    │   │                         chiavi di URL_KEYS (?tm= resta della time machine).
    │   │                         ⚠️ `view` NO: è dello sfondo (?wallpaper=1&view=).
    │   │                         In ingresso li rilegge main.js:handleIncomingDeepLink,
    │   │                         che gira PRIMA di startUrlSync(): fino ad allora l'URL
    │   │                         non si scrive (la closePanel() del boot cancellerebbe
    │   │                         ?country= prima che venga letto). Dentro lo sfondo
    │   │                         valgono solo ?country= e ?tm=, come prima.
    │   ├── whatsNew.js         ← NUOVO (2026-11-04) — riquadro "Novità" in sovraimpressione, UNA
    │   │                          volta a chi torna dopo un aggiornamento (chiave
    │   │                          we_whatsnew_seen = id più recente chiuso). Non compare alla
    │   │                          prima visita assoluta, sui link condivisi (?section=…,
    │   │                          ?player=…) né nello sfondo Wallpaper Engine; ?whatsnew=1 lo
    │   │                          riapre a mano. Contenuto in changelog.js.
    │   ├── changelog.js        ← NUOVO (2026-11-04) — il registro delle novità: l'UNICO file da
    │   │                          toccare a ogni release (istruzioni in testa al file). en+it
    │   │                          obbligatori, le altre lingue ricadono sull'inglese.
    │   ├── overlayChrome.js    ← chrome condiviso degli overlay: sfondo a particelle nella
    │   │                         tinta della sezione + pausa mappa
    │   ├── mapIdle.js          ← pausa/riprende il lavoro di sfondo della mappa (pallini
    │   │                         nave, polling marker battaglia) mentre un overlay la copre
    │   ├── themeSync.js        ← sincronizza tema (localStorage 'we_theme') con Political
    │   ├── langSync.js         ← stessa cosa per la LINGUA (era un bug reale: Political
    │   │                         restava in inglese dopo un cambio lingua nello shell)
    │   ├── battleToggle.js     ← bottone dedicato show/hide battaglie
    │   ├── blocLabelsToggle.js ← toggle nomi alleanze e nomi stirati (we_stretch_names)
    │   └── authorPill.js       ← pill autore accanto al bottone Ko-fi
    ├── shared/
    │   ├── me.js                ← NUOVO (2026-10-30) — "Il mio personaggio": setMe/clearMe/getMeId
    │   │                          e metadati (nome, avatar, nazione, unità) sulla chiave
    │   │                          `we_my_player` che Giocatori, Tornei, Ricchezza e Bonus
    │   │                          battaglia già leggevano. Evento `wareraplus:me-changed`.
    │   │                          Preferenza locale, non un login. Chi collega il personaggio
    │   │                          nell'area riservata lo trova impostato (private/main.js).
    │   ├── battleTiming.js      ← NUOVO (2026-10-22) — quando finisce il round (per lato) e
    │   │                          la battaglia: 300 punti a round, un tick ogni 120 s, punti
    │   │                          per tick secondo il TOTALE del round (non il numero del
    │   │                          tick). Dati da currentRound.live di /battles, zero fetch.
    │   │                          Usato da Operazioni, sezione Battaglie e tooltip dei marker.
    │   ├── employeeBench.js    ← NUOVO (2026-10-28) — riferimenti mondiali dei dipendenti
    │   │                          per risorsa (/employee-benchmarks, dal censimento
    │   │                          notturno) e percentile di un valore. Ottimizzatore.
    │   ├── particlesBackground.js ← motore dello sfondo a particelle, condiviso da tutte
    │   │                            le sezioni (Political oro, Eco verde, MU rosso,
    │   │                            News blu, Alleanze viola)
    │   ├── loadingScreen.js    ← schermata di attesa comune fra il clic e il primo pixel
    │   │                          di contenuto delle sezioni caricate a richiesta
    │   ├── lazyModule.js       ← import() dinamico con rete di sicurezza (in produzione
    │   │                          un chunk può sparire dopo un deploy: retry/reload)
    │   ├── i18n.js             ← traduzioni condivise dello shell, 10 lingue
    │   │                          (namespace diverso da src/political/i18n.js)
    │   ├── countries.js        ← getAllCountries() legge state.nazioniGlobal (sola lettura)
    │   ├── battleBonus.js      ← NUOVO — bonus danno di battaglia per chi combatte:
    │   │                          patriottico, alleanza, patto, nemico giurato,
    │   │                          ordini (rosso 15 / giallo 10 / verde 5, da
    │   │                          battleOrder.getByBattle `priority`), QG
    │   │                          dell'unità, bunker/base, rivolta, malus regione
    │   │                          isolata. Percentuali da gameConfig. ⚠️ stimati:
    │   │                          chi riceve metà di bunker/base (qui alleanza o
    │   │                          patto) e il totale come somma.
    │   ├── allianceBonus.js    ← ricalcola il bonus danno d'alleanza (l'API non lo espone)
    │   ├── economyReport.js    ← NUOVO (2026-12-23) — le «Risorse economiche» di uno o due
    │   │                          gruppi di nazioni: entrate per fonte, quartili della ricchezza,
    │   │                          riserve private, unità, tabella per Stato. Montato in quattro
    │   │                          posti (alleanza, Fazione 1 vs 2, nazione, 1 vs 2 nazioni).
    │   │                          ⚠️ Mediane sugli elenchi di /citizen-wealth, mai sulle mediane.
    │   │                          Solo per i governi P.A.S.T.A. (govAccess.js)
    │   ├── economyReportI18n.js   il suo dizionario, 10 lingue
    │   ├── govAccess.js        ← NUOVO (2026-12-24) — chi guarda siede in un governo
    │   │                          P.A.S.T.A.? Cancello comune di economyReport.js e delle
    │   │                          curve del danno di gruppo (diplomacy/blocDamageCurves.js)
    │   ├── govIncome.js        ← NUOVO (2026-10-27) — entrate per tipo di governo
    │   │                          (Repubblica / Plutocrazia / Autocrazia) e soglia di
    │   │                          tasse perché la Plutocrazia batta la Repubblica. Zero
    │   │                          richieste: `income` di nazione e regioni. Regole dalle
    │   │                          note, verificate sul tipo attuale (`income.govType`).
    │   │                          Dal 2026-11-07: Plutocrazia +100% tasse, Stato
    │   │                          nazionalista e mercenario tolti dal gioco.
    │   ├── government.js       ← NUOVO (2026-11-08) — chi siede in governo: presidente,
    │   │                          vice e i ministri a ELENCO (`ministers`, fino a 20,
    │   │                          titoli ripetibili e personalizzati), con ripiego sui
    │   │                          tre campi fissi di prima. Etichette in 10 lingue. Lo
    │   │                          usano pannello, Political, Giocatori. Gemello server:
    │   │                          server/plusApi/governo.js (anche i DIRITTI di gioco).
    │   ├── strategicResources.js ← NUOVO (2026-11-08) — risorse strategiche come
    │   │                          abilità dei cittadini (1/4/9 copie = liv. 1/2/3,
    │   │                          condivise nell'alleanza): country.
    │   │                          getStrategicResourceBonuses (pubblica) col calcolo
    │   │                          locale come ripiego. Sezione nel pannello nazione.
    │   ├── dailyDamage.js      ← "danno di oggi" per nazioni/alleanze/unità, dalla
    │   │                          differenza fra due snapshot del cumulato settimanale
    │   ├── analytics.js        ← wrapper su Umami (trackEvent)
    │   ├── viewTools.js        ← NUOVO (2026-11-13) — UN MutationObserver (solo dentro gli
    │   │                          overlay, il pannello nazione e Political) che passa i nodi
    │   │                          nuovi a tableSort.js e sections.js. Timer, non rAF: in una
    │   │                          scheda in secondo piano rAF si ferma.
    │   ├── tableSort.js        ← NUOVO — colonne ordinabili in TUTTE le tabelle, riconosciute
    │   │                          dalla struttura (<table> con intestazione, o griglia con
    │   │                          prima riga "…head/hdr"). Si lasciano stare le tabelle che
    │   │                          hanno già un ordinamento proprio (intestazioni con
    │   │                          pulsanti) e quelle con `data-nosort`. ⚠️ ordina le righe
    │   │                          MOSTRATE: in un elenco paginato o tagliato non è un
    │   │                          ordinamento globale — lì serve quello della vista.
    │   ├── sections.js         ← NUOVO — sezioni chiudibili e spostabili (maniglia ⠿:
    │   │                          trascinamento a puntatore, o ↑/↓ da tastiera). Titoli
    │   │                          elencati in FLOW/CARD in testa al file; stato in
    │   │                          localStorage `we_layout`. Chiave di una sezione:
    │   │                          `data-sec` sul titolo, altrimenti classe + ordinale —
    │   │                          per le sezioni che compaiono solo a volte conviene
    │   │                          `data-sec`. `data-nosections` su un antenato la esclude.
    │   ├── reveal.js           ← NUOVO — numeri che contano e grafici che si disegnano,
    │   │                          con UN MutationObserver su <body>: nessuna vista è
    │   │                          toccata, si riconoscono dai selettori (NUM_SELECTOR,
    │   │                          CHART_SELECTOR in testa al file: per aggiungerne altri
    │   │                          si tocca solo lì). Numeri: chiave = vista + titolo di
    │   │                          ciò che si guarda + etichetta; mai visto → sale da 0,
    │   │                          uguale → fermo, diverso → dal vecchio + badge "+12K".
    │   │                          Riscrive col formato della vista (separatori, decimali,
    │   │                          K/M/%); un testo con più numeri, date o "#12" no.
    │   │                          Grafici: sipario da sinistra (clip-path), ciambelle che
    │   │                          ruotano; NIENTE sipario se nello stesso giro sparisce un
    │   │                          grafico della stessa classe già a schermo (refresh sul
    │   │                          posto). Il parlamento di Political si anima da sé
    │   │                          (parliament.js: _prevSeats, i seggi scivolano fra due
    │   │                          elezioni). Tutto sotto motion.js.
    │   │                          Dal 2026-12-22 anche righe, barre e profilo degli
    │   │                          Approfondimenti (MOVES): una vista nuova aggiunge lì i
    │   │                          suoi selettori. Si anima ciò che compare, mai un
    │   │                          ridisegno; a metà animazione riprende da dov'era.
    │   ├── motion.js           ← NUOVO — interruttore unico "Animazioni" (Impostazioni,
    │   │                          `we_animations`): ferma comete, trattini, monete,
    │   │                          impulsi, battiti, ping, navi e particelle; restano
    │   │                          frecce e colori. Tutti i moduli animati chiedono
    │   │                          animationsOn(). Il replay battaglia NO (è a mano).
    │   ├── trendLine.js        ← NUOVO (2026-11-04) — linee dei grafici a UNA serie nel
    │   │                          tempo colorate per direzione: tratto verde se sale, rosso
    │   │                          se scende, grigio se uguale (stessi colori delle
    │   │                          variazioni in %). Usato da economy/candleChart.js (modo
    │   │                          linea), market/priceChart.js e economy/money.js. NON per i
    │   │                          grafici a più serie, dove il colore dice chi è.
    │   ├── chartTip.js         ← NUOVO — tooltip comune dei grafici: ogni elemento con
    │   │                          data-tip (tipAttr) lo mostra al passaggio o al tocco, e i
    │   │                          <title> nativi degli SVG diventano tooltip istantanei
    │   ├── insHead.js          ← NUOVO (2026-12-22) — la testata in classifica delle schede
    │   │                          (nazione, unità, giocatore, alleanza): il soggetto come riga
    │   │                          ingrandita fra i vicini, e il profilo delle altre metriche su
    │   │                          un asse solo. Zero richieste: riceve i valori da chi chiama.
    │   ├── scrollHint.js       ← NUOVO — "Scorri di lato per tutte le colonne": l'avviso
    │   │                          sopra le tabelle dati che su telefono SCORRONO invece
    │   │                          di nascondere colonne (Prezzi, Produzione,
    │   │                          Unità, Spese di guerra, Statistiche nazioni). Prima
    │   │                          colonna ferma, il resto scorre (2026-10-15: da
    │   │                          telefono non si vedeva più "Rendita/pp base").
    │   ├── versus.js           ← NUOVO (2026-10-18) — i pezzi di TUTTI i confronti 1 vs 1
    │   │                          (giocatori, unità, nazioni, fazioni di Statistiche
    │   │                          alleanze): vsRow (tiro alla fune), vsGroup, vsFighter,
    │   │                          vsHero, countUpScore. Nato dal versus dei giocatori;
    │   │                          stile in styles/versus.css, importato da qui.
    │   │                          ⚠️ chi ridisegna per un dato arrivato dopo passa da
    │   │                          vsAfterIntro: un ridisegno a metà intro la spegne.
    │   ├── wallpaper.js        ← NUOVO — solo il flag IS_WALLPAPER (?wallpaper=1),
    │   │                          letto da main.js, analytics.js, countryPanel.js
    │   └── trpcClient.js       ← client tRPC unificato: trpcBatchManual (stile Diplomacy)
    │                              + trpcCall (stile Political), cache namespaced
    │                              we_<namespace>_*. src/diplomacy/utils.js:trpcBatch NON
    │                              tocca questo file (resta la sua implementazione locale).
    └── styles/
        ├── diplomacy.css       ← CSS Diplomacy estratto (era inline nell'HTML originale)
        ├── shell.css           ← namespace `wp-*`
        ├── political.css       ← da public/political/style.css, OGNI selettore scopato
        │                          sotto #wp-political-root (c'era una collisione reale
        │                          con .panel, già usata dalla shell)
        ├── politicalIns.css    ← NUOVO (2026-12-22) — Political nello stile degli
        │                          Approfondimenti: riscrive i token di political.css su
        │                          quelli di insights.css. Va importato per ULTIMO. Il
        │                          simulatore è un pannello del congresso mostrato da solo
        │                          con [data-tab="sim"]
        ├── economy.css         ← NUOVO — scheletro della sezione Economia + scheda
        │                          Prezzi. ⚠️ namespace `wp-ecn-*` e NON `wp-eco-*`:
        │                          quello se lo tiene eco.css (l'Ottimizzatore, che
        │                          ora è una scheda della stessa sezione) e i suoi
        │                          .wp-eco-item/.wp-eco-delta/.wp-eco-note
        │                          atterravano sulla tabella dei prezzi.
        ├── versus.css          ← NUOVO — lo stile dei confronti 1 vs 1 (wp-vs-*), uscito
        │                          da players.css. Colori dei lati in --vs-a/--vs-b sulla
        │                          radice: le fazioni li ridefiniscono (blu/verde) sul
        │                          loro contenitore. .wp-vs-scope ricolora i selettori.
        ├── mapLegend.css       ← legenda delle viste mappa e punti delle battaglie (2026-12-23)
        ├── nationTip.css       ← il riquadro della nazione e dell'alleanza (2026-12-24)
         ├── viewPanel.css       ← i riepiloghi delle viste mappa nel pannello a destra e
         │                        quello delle sfere (2026-12-24): tutto sotto `.wp-vo`.
         │                        Le righe accendono la mappa: highlightOnMap in
         │                        nationTooltip.js, wireRowHighlight in countryPanel.js.
        ├── battlePanel.css     ← battaglie sulla mappa: colori dei lati (--wp-def/--wp-atk),
        │                         segnaposto, anteprima, pannello (2026-12-24)
        ├── insights.css        ← stile COMUNE degli Approfondimenti (dal 2026-12-22): regole in testata,
        │                         token `--ins-*` (sei misure di testo, fili, comandi) e cornice `.wp-ins`.
        │                         Una sezione si converte con la classe `wp-ins` sul suo overlay in
        │                         index.html e i token nel suo foglio. Convertite: tutte tranne
        │                         News, Political e area riservata (fuori di proposito, vedi testata).
        │                         Contiene anche i COMPONENTI comuni e la testata di shared/insHead.js.
        ├── blocStats.css       ← stile di Statistiche alleanze (pagina, finestre, costruttore, fazioni)
        └── menubar.css, mobile-menubar.css, mu.css, nations.css, news.css,
            eco.css, guide.css, tools.css, market.css, battles.css
```
