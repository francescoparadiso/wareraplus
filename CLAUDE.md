# CLAUDE.md — WarEra+

Guida di contesto per Claude Code su questo repository. Per la storia completa
delle decisioni architetturali e la roadmap dettagliata, vedi `README.md`
(più esteso di questo file — leggilo se serve capire il "perché", non
solo il "cosa").

## Cos'è questo progetto

WarEra+ è nato per unire due tool esistenti del gioco WarEra in un'unica app,
ed è poi cresciuto ben oltre quei due:

- **Diplomacy View** (esistente) — mappa strategica interattiva (MapLibre GL):
  alleanze, guerre, NAP, sfere d'influenza, battaglie live, statistiche.
  Portata qui **quasi 1:1**, era già scritta a moduli ES con Vite. È la vista
  principale dell'app; sopra a quella base sono state innestate parecchie
  aggiunte WarEra+ (vedi "Modifiche al codice Diplomacy" più sotto).
- **Political View** (esistente) — elezioni presidenziali/congresso, partiti,
  senato. **Convertita a moduli ES in `src/political/` (Fase 2, completata)**:
  gira in-page dentro `#wp-political-root`, montata via `import()` dinamico
  alla prima apertura (code-split). L'originale a script globali resta in
  `public/political/` come riferimento/rollback fisico, **non più raggiunto da
  alcun path attivo** dell'app (niente più iframe).
- **WarEra Eco Optimizer di ArgusIA** (esistente, di terzi) — bot Discord
  portato a moduli ES in `src/eco/` come "Ottimizzatore industriale". Nato
  con la stessa logica (Competenze / Posizione / Lavoratori, più Assunzioni);
  dalla v0.27 del gioco, che toglie il mercato del lavoro, sono rimaste
  Aziende e Competenze, ricostruite sulle statistiche di lavoro misurate
  (vedi `AGGIORNAMENTO-v0.27.md`). Dal 2026-09-19 è
  una **scheda** della sezione Economia (`src/economy/`), insieme alle
  Prezzi e Produzione (le Rendite di produzione, tolte il 2026-10-30:
  con i dipendenti la paga non la decidi tu e il gioco mostra già il guadagno).
  La card di attribuzione ad ArgusIA in cima alla vista è stata **tolta il
  2026-10-23**, su richiesta del proprietario del progetto, insieme alla
  riscrittura per la v0.27: della logica del bot non resta più niente.
  L'origine resta scritta nelle testate di `src/eco/` e nella storia di git.

Tutto il resto è **nuovo di WarEra+**: pannello nazione, Unità Militari,
Statistiche nazioni, Prezzi e Produzione, News + ticker, Time machine,
Guida, barre menù, preferiti, PWA, server di cache, temi mappa, viste mappa
aggiuntive.

La mappa è la vista principale. Un pannello laterale nazione
(`src/panel/countryPanel.js`) fa da ponte: si apre cliccando una nazione,
mostra dati già in memoria (zero fetch aggiuntive), e un bottone "Espandi"
apre Political View in-page nello stesso overlay. Le sezioni pesanti stanno
sotto "Approfondimenti" nelle barre menù, ognuna in overlay con `import()`
dinamico.

## Due deploy: live e dev

Il tool esiste in **due copie pubblicate**, distinte dal branch:

- **live** — branch `main` → `https://wareraplus.vercel.app/`. È quella che
  usano le persone e quella citata negli articoli.
- **dev** — branch `dev` → `https://wareraplus-dev.vercel.app/`. Stesso
  codice, URL diverso, **origin diverso**: quindi localStorage, service
  worker e cache sono suoi e non toccano quelli del live.

⚠️ **Dal 2026-09-02 il dev NON è più un preview del progetto principale.**
È un **secondo progetto Vercel** (`wareraplus-dev`) sullo stesso repo
GitHub, che tratta `dev` come proprio *branch di produzione*. Il motivo:
serviva un indirizzo apribile da chi non ha un account Vercel — i preview
stanno dietro Deployment Protection e chiedono l'SSO a chiunque altro — e
serviva stabile, perché finisce nell'allowlist CORS del server e nei
redirect di Discord per l'area riservata. I preview veri degli altri branch
restano protetti come prima.

La conseguenza da ricordare: **là dentro `VERCEL_ENV` vale `'production'`**,
perché Vercel guarda il branch di produzione DEL PROGETTO e non il nome del
branch. Per questo `vite.config.js` legge prima `WP_DEPLOY_ENV`, impostata a
`preview` fra le env var di quel progetto: senza, il dev si crederebbe live
e riaccenderebbe i tre contatori qui sotto. Se un giorno il cartellino `DEV`
sparisce dal dev, è quella variabile che non è arrivata alla build.

Il flusso è: si lavora e si spinge su `dev` — il che pubblica il progetto
dev — e solo quando va bene si porta su `main` (merge o fast-forward), che
pubblica il live.

**Cosa cambia fra i due**, tutto deciso a build time da `WP_DEPLOY_ENV` /
`VERCEL_ENV` e raccolto in `src/shared/deployEnv.js` (`IS_LIVE`,
`DEPLOY_ENV`):

| | live | dev / locale |
|---|---|---|
| Vercel Web Analytics (`inject()`) | sì | no |
| Umami (`initAnalytics()` in `shared/analytics.js`) | sì | no |
| Pill visite (`initVisitorCounter`, POST su `/visits`) | sì | no |
| Service worker PWA | precache normale | `selfDestroying` |
| Cartellino in basso a sinistra | — | `DEV` / `LOCAL` |
| `<meta name="robots">` | — | `noindex, nofollow` |
| `WARERA_PLUS_API_BASE` (area riservata) | `/warera-plus-api` | `/warera-plus-api-dev` |

Le ultime due sono nate col dev pubblico: un URL raggiungibile da Google
prima o poi porta un giocatore a segnalare un bug già corretto in live, e
l'area riservata scrive su un database che non deve essere quello vero.

Le stesse tre cose sono spente anche con **`?wallpaper=1`** (lo sfondo di
Wallpaper Engine, `src/shared/wallpaper.js: IS_WALLPAPER`), pure sul live:
uno sfondo resta acceso tutto il giorno su ogni desktop e si ricarica a
ogni avvio di Windows.

Le prime tre sono **contatori pubblici condivisi**: il server di cache non sa
da quale deploy arrivi una richiesta, quindi senza questo gate ogni ricarica
in dev alzerebbe il totale visite mostrato ai veri utenti. Regola generale:
**qualunque cosa nuova che scriva su un contatore o su uno stato condiviso va
messa dietro `IS_LIVE`.**

Il service worker in dev si auto-disinstalla di proposito: un preview serve a
vedere se una modifica funziona, e un SW che serve il bundle precedente dalla
cache è il modo migliore per guardare una modifica che c'è e credere che non
ci sia. Conseguenza accettata: il comportamento PWA si prova solo in live.

Il **server di cache e il Worker Cloudflare sono condivisi** dai due deploy —
non esiste un VPS di prova. Il CORS del server è `origin: '*'`, quindi il
preview funziona senza toccare nulla; ma le richieste del dev consumano lo
stesso budget del Worker e la stessa cache del VPS. Per il traffico di
sviluppo normale è irrilevante; per un test che martella le API, no.

## Stack & comandi

```bash
npm install
npm run dev       # vite dev, con service worker attivo anche in sviluppo
npm run build     # genera dist/
npm run preview   # testa la build in locale
```

- **Build tool**: Vite 5, `type: module`, deploy target Vercel (root path `/`,
  vedi `vercel.json`).
- **Dipendenze runtime**: `maplibre-gl`, `topojson-client`, più (dalla Fase 2)
  `chart.js`, `d3`, `tom-select`, `sortablejs` — tutte in `package.json`,
  importate da `src/political/*` come moduli npm (niente più CDN). Analytics:
  `@vercel/analytics` (`inject()` in `src/main.js`) + Umami (tag in
  `index.html`, wrapper in `src/shared/analytics.js`). Il vecchio
  `public/political/` (invariato, non più caricato) usa ancora i propri CDN
  interni ma non è più raggiunto da nessun path attivo.
- **PWA**: `vite-plugin-pwa` (Workbox). Precache completo, tranne le
  illustrazioni dell'oceano e il vecchio `public/political/` (globIgnores).
  Runtime caching differenziato per API tRPC (network-first, 10 min TTL), immagini/bandiere
  (cache-first, 30gg), CSV esterni (stale-while-revalidate).
  Config in `vite.config.js`.
- **Endpoint** (tutti in `src/diplomacy/config.js`): `API_BASE_URL`
  (`api6.warera.io`), `WORKER_API_BASE` (Worker Cloudflare, nasconde la API
  key — usato da Political e, come `ECO_PROXY_BASE`, dagli endpoint
  token-gated dell'Ottimizzatore), `WARERA_CACHE_BASE` (server di cache su
  VPS, vedi sotto), `CACHE_API_BASE_URL` (`gateway.warerastats.io`, di terzi),
  `TRPC_PROXY_BASE` (= `WARERA_CACHE_BASE`: il VPS espone la stessa route
  `/trpc/*` del Worker, vedi sotto). Nessuna variabile d'ambiente richiesta
  lato client.
- **Le chiamate `{ useWorker: true }` NON vanno più dritte al Worker**:
  passano da `src/shared/trpcProxy.js`, che prova prima `TRPC_PROXY_BASE`
  (VPS) e ricade sul Worker se non risponde, con cooldown di 2 minuti per non
  ripagare il tentativo fallito ad ogni chiamata. Motivo: il piano gratuito
  del Worker ha un tetto di 100.000 richieste/giorno, superato il
  2026-08-24, e il tetto sale col numero di utenti. Il Worker resta
  deployato come rete di sicurezza — non rimuoverlo. Per tornare indietro
  basta mettere `TRPC_PROXY_BASE` a stringa vuota.
- **Chiave API dell'utente** (oggi solo nello sfondo Wallpaper Engine):
  `setUserApiKey()` in `trpcProxy.js` mette DAVANTI a VPS e Worker una
  base diretta su `api2.warera.io` con la chiave di chi guarda (CORS di
  WarEra accetta `X-API-Key` da qualunque origin). ⚠️ Una chiave sbagliata
  NON viene rifiutata sulle procedure pubbliche (200 come un anonimo):
  la verifica vera è una chiamata a una procedura protetta
  (`transaction.getPaginatedTransactions`, limit 1). I `doFetch` dei
  chiamanti ricevono un secondo argomento con gli header in più.
- Il proxy `/trpc` del VPS ha una **micro-cache di 10 s** sulle risposte
  200 e accorpa le richieste identiche in volo: la key condivisa ha un
  tetto solo (500/min) per tutto il tool. `/health` → `trpcProxy.cache`.
- ⚠️ Il proxy `/trpc` del VPS inoltra **solo le procedure in
  `TRPC_ALLOWED`** (dal 2026-10-28, quando WarEra ha aperto ai token
  `employee.getMy*` e `employeeEvent.*`: chiunque avrebbe letto i dipendenti
  del titolare della key). Una procedura nuova chiamata dal tool via proxy va
  aggiunta lì, altrimenti 403 senza ricaduta sul Worker. `/health` →
  `trpcProxy.blocked`.

## Struttura del progetto

L'albero commentato file per file — cosa fa ogni modulo, da dove prende i
dati, i ⚠️ di ciascuno — sta in **`STRUTTURA.md`**: leggilo prima di
toccare un'area che non conosci, e aggiorna lì la riga del modulo quando
ne aggiungi o ne sposti uno. In breve:

- `src/main.js` è l'entry point (deep-link, init dei componenti nuovi);
  `src/diplomacy/` la mappa e le sue viste, con `state.js` come unico stato;
- una cartella per sezione (`political/`, `mu/`, `nations/`, `players/`,
  `economy/` + `eco/` + `market/`, `battles/`, `guide/`, `private/`),
  ognuna aperta in overlay da `src/app/*Overlay.js` con `import()`;
- `src/panel/` il pannello laterale, `src/app/` lo shell (barre menù,
  ticker, time machine, tasto Indietro, sfondo), `src/shared/` i pezzi comuni;
- `server/` il cache-server del VPS e i suoi archivi, `wallpaper/` lo
  sfondo di Wallpaper Engine, `public/political/` il Political originale
  (non più usato).

⚠️ **Aggiornamento di gioco v0.27** (dipendenti al posto del mercato del
lavoro, tipi di governo, 742 regioni): cosa cambia nelle API e cosa si rompe
nel tool, misurato su apidev prima del rilascio, sta in
**`AGGIORNAMENTO-v0.27.md`**. Leggilo prima di toccare Ottimizzatore,
censimento aziende o la vista Bonus produzione.

⚠️ **Aggiornamento di gioco del 7 novembre 2026** (ministri a elenco,
risorse strategiche come abilità, via Stato nazionalista e mercenario):
sta in **`AGGIORNAMENTO-2026-11-07.md`**. Le due trappole da ricordare:
- `user.getUserLite` **non porta più `skills`**: chi ne ha bisogno (stile
  di gioco, colpo, barre vita/fame, profilo) usa `user.getUserById`, a
  blocchi da 50 se in GET (100 → 414). `skills.<x>.level` non contiene più
  il livello regalato dal prestigio (`skills.<x>.prestige`).
- `government.getByCountryId` → **`ministers: [{user, title, customTitle,
  rights}]`**, fino a 20, titoli ripetibili. Mai più `gov.minOfDefense`:
  si passa da `src/shared/government.js` (client) o
  `server/plusApi/governo.js` (area riservata, coi diritti di gioco).

⚠️ **Attenzione ai nomi duplicati tra le due varianti di Political**:
`config.js`, `main.js`, `ui.js`, `i18n.js`, `api.js`, `loading.js`,
`ticker.js`, `parliament.js`, `senate.js`, `congress.js`, `presidential.js`,
`party.js`, `organizer.js`, `panels.js`, `style.css` esistono **sia** in
`src/political/` (moduli ES, ATTIVA) **sia** in `public/political/` (script
globali, legacy/rollback, non più caricata). Contenuti quasi identici ma non
collegati: modifiche vanno fatte in `src/political/`, non in
`public/political/` (che resta com'era, invariata). Specifica sempre il path
completo quando chiedi modifiche — "modifica config.js" da solo è ambiguo tra
tre file (`src/diplomacy/config.js`, `src/political/config.js`,
`public/political/config.js`), e `main.js`/`api.js`/`i18n.js` esistono in
ancora più copie (`src/mu/`, `src/nations/`, `src/eco/`, `src/guide/`,
`src/market/`, `src/economy/`).

## Come comunicano Diplomacy, lo shell e Political (in-page dalla Fase 2)

Con Political ora in-page (niente più iframe), la comunicazione è più
semplice: chiamate di funzione dirette (import statici o `import()` dinamico)
al posto del confine cross-document. Resta un solo meccanismo cross-cutting:

1. **Eventi custom su `window`** (cross-script, stesso documento) — es.
   `wareraplus:diplomacy-ready` (emesso da `diplomacy/main.js` a fine
   `refreshData()`), `wareraplus:langchange` (shell, a cui si riagganciano
   tutte le viste per ritradursi a overlay già aperto),
   `wareraplus:panel-resized`, `wareraplus:pins-changed` (Preferiti).
   Anche `wareraplus:elections-ready`/`wareraplus:open-senate`
   (`src/political/congress.js`) sopravvivono per ora invariati (Stage 7 della
   Fase 2 li ha preservati com'erano) benché non serva più attraversare un
   confine iframe — semplificarli a chiamata diretta è un refactor possibile
   ma non ancora fatto.
2. **Dependency injection esplicita** per le dipendenze forward tra moduli
   `src/political/*` (es. `setCongressDeps`, `setPresidentialDeps`,
   `SenateView.setSenateDeps`, chiamate una sola volta da
   `src/political/main.js: initPoliticalView()`) — sostituisce gli
   identificatori nudi risolti a runtime che lo script classico originale
   dava per scontati via hoisting globale.
3. **`localStorage` condiviso** (stessa origin) — es. `we_theme`, letto da
   Political al boot (`src/political/config.js: initTheme()`, chiamata da
   `initPoliticalView()`). Per l'aggiornamento *live* di tema e lingua
   (`src/app/themeSync.js`, `src/app/langSync.js`) si chiamano direttamente
   le funzioni importate da `src/political/config.js` via `import()`
   dinamico — niente più `contentWindow`, stesso documento.

## Modifiche al codice Diplomacy esistente

All'inizio le aggiunte erano solo due; oggi non è più così — parecchi moduli
Diplomacy portano innesti WarEra+ (cercali col commento `WarEra+`, presente in
`main.js`, `map.js`, `ui.js`, `config.js`, `utils.js`, `nationTooltip.js`,
`labels.js`, `battleMarkers.js`…), più una decina di file nuovi nella stessa
cartella (heatmap delle viste nuove, bordi, oceano/temi, cacheClient).

Le due aggiunte storiche restano il modello da seguire:

1. `src/diplomacy/main.js` — riga finale di `refreshData()` che spara
   `wareraplus:diplomacy-ready`.
2. `src/diplomacy/nationTooltip.js` — il bottone "View Political Situation"
   prova ad aprire l'overlay in-app; se il modulo non è disponibile, ricade
   sul comportamento originale (link `target="_blank"`).

**Il principio vale ancora**: quando tocchi `src/diplomacy/*`, fai cambiamenti
**additivi con fallback** e marcali con un commento `WarEra+` che spiega
perché — non riscritture del comportamento esistente.

## Il server di cache (`server/warera-cache-server.js`)

Node su VPS esterno (`WARERA_CACHE_BASE`), servizio systemd `warera-cache`
(dal 2026-12-23: pm2 non c'è più, dove si legge `pm2 restart X` vale
`sudo systemctl restart X`; le variabili stanno in `/etc/warera/X.env`). Polla le API
WarEra una volta per tutti invece di lasciare che lo faccia ogni browser —
serve a ridurre i 429. Espone fra gli altri: `/money-transfers`, `/mu-directory`,
`/mu-playstyle-by-country`, `/mu-playstyle-history`, `/country-citizens`,
`/citizen-moves`, `/migration-flows`, `/battle-timeline`,
`/daily-damage`, `/damage-history`, `/damage-timeline`, `/damage-pulse`, `/price-history`, `/order-money`, `/day-history`,
`/alliance-history`, `/treasury-history`, `/citizens-wealth-history`,
`/labour-history`, `/company-census`, `/player-wealth`,
`/political-history`, `/political-overview`, `/presidents`,
`/ticker` + `/ticker/summary`,
`/region-history/{at,range,events,contested,war-intensity}`, `/alliances`,
`/battles`, `/battle-loot`, `/elections`, `/parties`, `/users-lite`, `/credit-profiles`,
`/mu-damage-history`, `/war-flows`, `/tournament`,
`/visits`, `/health`.

Espone inoltre **`/trpc/*`**: un proxy passthrough verso `api2.warera.io`
che aggiunge `X-API-Key` server-side, cioè esattamente quello che fa il
Worker Cloudflare, ma senza il tetto di 100k richieste/giorno. La key si
legge da `WARERA_API_TOKEN` in `/etc/warera/warera-cache.env`, **non** dal codice:
`/health` riporta `trpcProxy.apiKey` = `caricata` / `MANCANTE` (mai il
valore). Senza key la route funziona lo stesso ma WarEra limita a 100/min e
risponde 401 sui tre endpoint token-gated dell'Ottimizzatore — quindi dopo
un redeploy che perde l'env var il sintomo è "Ottimizzatore in stato setup".
Lato client ci arriva `src/shared/trpcProxy.js` (vedi sopra).

Nelle **rotte** i file di cache non si rileggono a ogni richiesta: un file
servito com'è passa da `sendCacheFile` (letto e compresso una volta per
versione), uno da filtrare da `readCacheShared` (parsato una volta per
versione, oggetto CONDIVISO: mai modificarlo). `readCache` resta per i poll
e per chi scrive (`/visits`). Mai `readCacheShared` su file enormi letti di
rado (`bootstrap-raw-battles`, 255 MB): resterebbero in RAM, e il VPS ne ha
954 MB in tutto.

Regola di progetto in `src/diplomacy/cacheClient.js`: **ogni** funzione ha un
fallback se il VPS non risponde — il server è un'ottimizzazione, mai un nuovo
punto di fallimento. Vedi il ⚠️ in fondo per cosa degrada e come.

## Pattern da conoscere prima di toccare le chiamate API

- **Batching tRPC**: `src/diplomacy/utils.js: trpcBatch` (Diplomacy, invariato)
  e `src/shared/trpcClient.js` (usato da Political via `src/political/api.js`)
  accorpano più procedure tRPC in un solo POST/GET (`?batch=1`), con retry a
  backoff esponenziale su 429/5xx e fallback a chiamate singole se l'intero
  batch fallisce. **Non aggiungere fetch dirette a ripetizione in loop** —
  usa questi helper, altrimenti si riaffacciano i 429 che questo pattern è
  nato per risolvere. Le due policy di retry/batching (manuale-GET-429-only
  per Diplomacy, auto-batch-POST-429+5xx per Political) sono **deliberatamente
  diverse**, esposte come modalità distinte di `trpcClient.js`
  (`trpcBatchManual` vs `trpcCall`) — non unificarle silenziosamente.
- **Prima di aggiungere una fetch, guarda se il dato c'è già**: `state` di
  Diplomacy (`state.nazioniGlobal`, `state.mapDataGlobal`, `state.labelsData`,
  `state.nationBaseColorMap`) copre gran parte dei casi a costo zero — è quello
  che fanno `shared/countries.js`, `nations/api.js`, `timeMachineMap.js`.
- **Prezzi e libro ordini sono PUBBLICI**: `itemTrading.getPrices` e
  `tradingOrder.getTopOrders` rispondono da `API_BASE_URL` senza chiave, e
  `src/market/api.js` li prende così — un solo batch, nessun consumo del
  budget del Worker. La chiave (quindi il proxy) non serve ai Prezzi.
  Il bonus produzione non si ricalcola mai lato client: con la v0.27 non
  esiste più (giacimenti spenti), vedi `src/eco/gameData.js`.
- **`useWorker: true`** instrada attraverso il Worker Cloudflare
  (`WORKER_API_BASE`, limite 500/min invece di 100) — usato SOLO per
  battaglie ed elezioni/parlamenti/Political, e per gli endpoint token-gated
  dell'Ottimizzatore (`ECO_PROXY_BASE`), non per tutte le chiamate.
- **Cache**: `localStorage`-based con TTL, chiave prefissata `we_<namespace>_`
  (`we_pol_*` per Political via `trpcClient.js`; Diplomacy non ha mai avuto
  cache). `cacheClear(namespace)` pulisce solo il proprio namespace di
  default. Dati grossi (directory MU, ~550 KB) stanno in MEMORIA per la
  sessione, mai in localStorage.

## Cose note, non bug da "scoprire" di nuovo

- `src/diplomacy/blocs.js` importa `EXTERNAL_BLOCS_URL`/`HARDCODED_BLOCS` da
  `config.js`, che non li esporta. **Preesistente al progetto originale**,
  non introdotto qui. Nessun impatto: l'unico `import` di `blocs.js` in
  `main.js` è commentato, quindi non gira mai. Se vuoi riattivarlo, va prima
  sistemato `config.js`.
- Alcuni file hanno line-ending misti (CRLF in alcuni moduli come
  `blocs.js`, `patterns.js`, `population.js`, `naps.js` — LF nel resto).
  Non normalizzare "a sorpresa" in un commit non richiesto, genera diff
  giganti fuori tema.
- **Toast non unificato**: Political usa ancora `alert()`/`setStatus()`
  inline invece di `showToast` di Diplomacy — follow-up separato a basso
  rischio, deciso esplicitamente e non fatto durante il cutover.

## Convenzioni di stile osservate nel codice

- Commenti a blocco con separatori `═══` per spiegare *perché* un modulo
  NUOVO esiste e come si aggancia al codice esistente — segui questo stile
  per nuovi file, è denso di contesto ed è lo standard di questo repo.
  Codice invariato copiato dai tool originali NON segue questo stile — non
  riformattarlo per uniformità, resta un diff inutile.
- Namespace CSS/DOM id per i componenti nuovi: prefisso `wp-` (`wp-panel`,
  `wp-political-overlay`, `wp-checkBlocLabels`, ecc.) per distinguerli da
  quelli originali di Diplomacy/Political.
- Stato applicativo Diplomacy centralizzato nell'oggetto singolo `state`
  (`src/diplomacy/state.js`), mutato in place — non introdurre un secondo
  store parallelo.
- **i18n a 10 lingue** (EN/IT/ES/DE/FR/NL/SV/PT/AR/HI) ovunque; l'hindi c'è dal
  2026-12-26. I dizionari a righe di lista hanno l'ordine in `ORDINE`/`ORDER`:
  una riga nuova ha dieci voci (nove dove la chiave è l'inglese). Le etichette
  usate da una sola vista stanno in un dizionario LOCALE a quella vista
  (`src/mu/i18n.js`, `src/nations/i18n.js`, `src/guide/i18n.js`, le costanti
  `*_DICT` nelle barre menù e in `newsView.js`); solo quelle davvero
  condivise dallo shell vanno in `src/shared/i18n.js`.
- **Niente barre di scorrimento di sistema**: mai le native grigie — regola
  globale in `shell.css`, cursore nella tinta della sezione.
- **Grafici: tooltip e cursore**. Un grafico SVG nuovo mette una colonna
  invisibile `<rect class="wp-tip-hit">` per punto (da metà strada al vicino a
  metà strada al successivo, non una striscia di 8 px) col testo in `tipAttr()`:
  il tooltip comune (`shared/chartTip.js`) e il cursore comune
  (`shared/chartCursor.js`, dal 2026-11-20: linea verticale + un punto su ogni
  linea) arrivano da soli. Le linee col tratto e senza riempimento, le aree col
  riempimento: il cursore riconosce così cosa è una linea. Un grafico Chart.js
  a linea passa `plugins: [chartJsCursor]`.

## Tabelle e sezioni: ordinamento e riordino GENERICI

Dal 2026-11-13 ogni colonna di ogni tabella si ordina con un clic e ogni
sezione si chiude e si sposta, **senza che le viste lo sappiano**: lo fa
`src/shared/viewTools.js` (osservatore) con `tableSort.js` e `sections.js`, che
riconoscono tabelle e titoli dalla struttura. Quando scrivi una vista nuova:

- una tabella a griglia ha la riga di intestazione come PRIMO figlio, con una
  classe che finisce in `head`/`thead`/`hdr`, e righe con lo stesso numero di
  celle; un titolo di sezione usa una delle classi in `FLOW` di `sections.js`
  (o è un `<h3>`/`<h4>` primo figlio del suo riquadro);
- se la tabella ha già un suo ordinamento (intestazioni con pulsanti) il modulo
  la lascia stare: dai un ordinamento a TUTTE le colonne, non a metà;
- se mostri solo una parte dell'elenco (top N, pagina) e hai un tuo selettore,
  metti `data-nosort` sul contenitore: ordinare le righe già tagliate direbbe
  una cosa falsa;
- sulle sezioni che compaiono solo a volte metti `data-sec="nome-stabile"` sul
  titolo, altrimenti la chiave (classe + ordinale) si sposta e lo stato salvato
  finisce sulla sezione sbagliata.

## Novità per gli utenti (`src/app/changelog.js`)

Ogni release che porta qualcosa di visibile a chi usa il tool ha una voce in
**`src/app/changelog.js`** (in cima, istruzioni nel file): il riquadro «Novità»
la mostra UNA volta a chi torna dopo l'aggiornamento (`src/app/whatsNew.js`,
chiave `we_whatsnew_seen`). Si scrive per chi usa il tool, non per chi lo
sviluppa; `en` e `it` obbligatori, le altre lingue ricadono sull'inglese; l'`id`
è una data ISO, non si riusa né si ritocca dopo la pubblicazione. Chi non ha
mai aperto il tool e chi arriva da un link condiviso non lo vede (vedi la
testata di `whatsNew.js`); `?whatsnew=1` lo riapre a mano. La voce va aggiunta
quando il lavoro arriva su `main`, non su `dev`: il riquadro compare anche sul
dev (chiave per origin), ma sono gli utenti del live quelli a cui è rivolto.

## Articoli (arcana.warera.wiki/news)

Gli articoli su WarEra+ (aggiornamenti di versione, analisi delle elezioni…)
si scrivono **sempre nell'Article Writer di `https://arcana.warera.wiki/news`,
in inglese**, e l'articolo intero **resta aperto lì** (in cima, nel pannello
Browser): il proprietario lo copia con "Copy HTML" e da altrove non lo prende
bene. Procedura, ricette e trappole in **`articles/README.md`** — leggilo
prima di scrivere. Le regole sono richieste esplicite del proprietario:

- **Riverifica i numeri** sui dati grezzi (voti, percentuali, margini,
  iscritti; i governi riletti dal vivo) e dichiara l'orario di lettura e ciò
  che non hai potuto verificare. Se due viste del tool danno numeri diversi,
  vale quella che compare nello screenshot.
- **Governi: i membri esistenti**, con chi è nuovo / rimasto / spostato e le
  cariche vuote.
- **Niente segnaposto in consegna**: l'immagine citata si crea (screenshot
  dal tool, anche più d'uno, e un **collage** per più paesi; un grafico nello
  stile di WarEra+ dove il tool non ha una vista) e si mette dove serve.
- **Immagini su Imgur**: si caricano e nell'articolo va il link diretto
  `i.imgur.com`. Il **login lo fa l'utente** nel pannello Browser (mai
  credenziali tue); album **nascosto**, mai alla galleria pubblica.
- **Link al tool** (`https://wareraplus.vercel.app/`, il live): nelle
  didascalie, nella riga del governo, nel testo e in una sezione finale.
- **Link ai partiti con `partyId`** nei dati (`{"partyId":…,"fullMatch":…}`),
  altrimenti non si risolvono; Arcana li mostra come URL nudi, è normale.
- **Formattazione, font e colori** (Texturina per i titoli, palette e
  blockquote in `articles/README.md`), non solo testo nero.
- **Non chiedere il consenso a ogni passo** di questo flusso (screenshot,
  Imgur, editor): si fa e si riferisce. Restano all'utente il login, "Copy
  HTML" e la pubblicazione su WarEra.
- Prima di un nuovo articolo leggi l'ultimo uscito dall'API
  (`article.getArticleById`, campo `content` in HTML): la pagina
  `app.warera.io` chiede il login. Così non ripeti ciò che è già stato detto.

## Cose da verificare se stai debuggando in queste aree

- `country.getAllCountries` e `map.getMapData` rispondono come atteso da
  `API_BASE_URL` (`https://api6.warera.io`) in `src/diplomacy/config.js`.
- Il Worker Cloudflare (`politicalview-proxy...workers.dev`, usato sia da
  `public/political/config.js` sia da `src/diplomacy/config.js` come
  `WORKER_API_BASE`) accetta richieste dal dominio Vercel attuale (CORS).
- Il server di cache risponde (`/health`) — se no, tutto deve degradare, non
  rompersi.
- Comportamento del pannello nazione sotto i 768px (`shell.css`).

## Roadmap (non iniziare senza richiesta esplicita)

Fase 2 (fusione moduli ES per Political) **completata**. Fase 3 **completata**
(Esplora Unità Militari + Statistiche nazioni con storico, confronti e
grafici). Fase 5 (proxy/cache dedicato) è di fatto **realizzata** con
`server/warera-cache-server.js`, anche se le chiamate dirette non sono state
sostituite tutte: il server affianca gli endpoint WarEra, non li rimpiazza.
Resta aperta la Fase 4 (dashboard unificata mappa+pannello permanenti,
non più overlay a tutto schermo). Dettagli in `README.md`.

⚠️ **Il cache-server va rideployato a mano ad ogni modifica di
`server/warera-cache-server.js`** (scp + `systemctl restart`, vedi
`server/README.md`) — il push su main deploya solo il client su Vercel.
Le funzionalità che dipendono dal server degradano da sole finché non lo
fai: la directory MU ricade sulla paginazione diretta dal browser (~4,5 s
e 14 richieste per utente invece di una), e le colonne "Composizione" e
"Guerra / Eco" dell'elenco restano vuote, insieme alla sezione stile di
gioco del pannello nazione. Nella scheda della singola unità gli stessi
due dati sono invece calcolati dal vivo sui membri appena scaricati, e
funzionano sempre. Dopo un deploy servono ~8 giri di poll (~4 ore) perché
la mappa utente→nazione/stile si riempia. L'elenco cittadini di Statistiche
nazioni dipende dallo stesso server (`/country-citizens`): senza deploy
ricade su una risoluzione diretta dal browser limitata a 150 cittadini per
nazione, dichiarata in chiaro nell'interfaccia. Ogni vista con riepilogo apre
il pannello da sola su desktop e resta dietro la linguetta "Vedi dettagli" su
mobile — stessa regola del riepilogo sfere, vedi `src/panel/viewOverview.js`.
La vista un tempo chiamata "Guerra vs Commercio" si chiama "Guerra vs Eco":
misura la build economica dei giocatori, non il commercio.

La sezione **Battaglie** (`src/battles/*`) dipende dai due endpoint nuovi
`/battle-archive` e `/war-expenses`: **finché non rideployi il server** parte
in "modalità ridotta", dichiarata in chiaro nell'interfaccia — l'archivio si
ferma alle ~400 battaglie più recenti sfogliate dal browser (~10 giorni), i
costi si caricano a richiesta riga per riga con un bottone, e le "Spese di
guerra" mostrano i soli contratti mercenari degli ultimi due giorni, senza la
colonna taglie. Dopo il deploy serve **una notte** perché si riempia: il
bootstrap gira SOLO fra le 02:00 e le 06:59 italiane (richiesta esplicita:
mai sfogliare l'archivio mentre il gioco è pieno di gente), e in quelle cinque
ore copre tutti e novanta i giorni. `/health` riporta `battleArchive` con lo
stato dei due bootstrap.

La scheda **Bottino** (`src/battles/loot.js` + `server/battleLoot.js`, dal
2026-12-24) dice in quale battaglia in corso si prende un epico col danno più
basso, nel round o nella battaglia intera. Senza il rideploy del **cache-server**
(`/battle-loot`) funziona lo stesso: il conto lo fa il browser (~45 letture di
classifica, in poche richieste). Tre cose da sapere:

- la classifica del danno per giocatore (`battleRanking.getRanking`, pubblica)
  porta in ogni riga il premio che spetterebbe adesso (`lootItem`), e i premi
  vanno in ORDINE di danno (verificato su 22 battaglie, round e battaglia): si
  legge solo fino al primo premio sotto l'epico. ⚠️ Non stringere `MAX_PAGES`:
  nella battaglia più grossa gli epici superavano la 1.500ª posizione, ed era
  quella con la soglia più bassa;
- la soglia è quella di ADESSO: i premi sono uno ogni 200.000 danni nel round e
  uno ogni 500.000 nella battaglia (`gameConfig.loot`), e cresce anche il danno
  degli altri. Non presentarla come una previsione;
- `lootTier` e `addPage` sono DUPLICATI fra client e server (moduli diversi):
  chi cambia uno cambia l'altro.

La scheda **Guerre** (`src/battles/wars.js`, dal 2026-11-12) raggruppa
l'archivio per guerra e dipende dal campo `wr` (id della guerra) che
`server/battleArchive.js` scrive in ogni riga: **finché non rideployi il
server** nessuna riga lo ha, e la scheda dice quante battaglie sono "senza
guerra assegnata" invece di mostrare totali bassi. Dopo il deploy le righe
nuove lo portano subito; le ~3.600 già salvate le recupera
`pollBattleWarBackfill`, **una notte** (02:00–06:59 italiane, solo pagine di
`battle.getBattles`, nessuna classifica); `/health` →
`battleArchive.battles.withoutWar` scende a 0. ⚠️ I costi per nazione sono
taglia del lato + contratti ingaggiati per quel lato (`splitArchiveContracts`);
i contratti sono il PATTUITO. Su una battaglia in corso il pattuito sta molto
sopra il pagato (Siria–Libano: 48.270 contro ~15.400): nel dettaglio battaglia
la colonna "di cui contratti" mostra il **pagato finora** per unità
(`min(incasso, pattuito)`) diviso per cittadinanza dei membri
(`payPerK` in `battleDetail.js`), mai oltre l'incassato della nazione.
Le **Spese di guerra** hanno la vista **per alleanza** (somma sui membri, senza server)
e le colonne **Incassato / Saldo** (`src/battles/warExpenses.js`, `aggregateFlows` in
`api.js`, dal 2026-11-13): quanto hanno incassato le UNITÀ di una nazione dai contratti
mercenari, il lato opposto della spesa. Dipendono dal redeploy del **cache-server**
(`/war-flows`, `server/battleArchive.js`): finché non lo fai la rotta risponde 404 e la
scheda resta com'era, con un avviso. Dopo il deploy servono due cose:

- il giro incrementale riempie subito i primi ~600 contratti (1-2 giorni); il resto lo
  recupera il bootstrap notturno (02:00-06:59 italiane, una notte). `coverageFrom` dice
  da che giorno gli incassi sono completi e la vista lo dichiara, e il **saldo si calcola
  sullo stesso periodo** (contratti pagati dal `coverageFrom` in poi), mai su tutta la
  finestra;
- ⚠️ l'incasso è attribuito alla nazione **de facto** dell'unità vincitrice (maggioranza
  vera dei membri, altrimenti registrazione) e ricalcolato in lettura: è dove i soldi
  arrivano per primi, perché poi l'unità li divide fra membri di ogni nazionalità. Non
  presentarlo come "guadagno della nazione" senza questa nota (è nella vista).
- Una nazione in più alleanze conta in ciascuna; nel saldo di un'alleanza i soldi fra
  membri si annullano da soli.

I **finanziatori** nel dettaglio battaglia dipendono da `/money-transfers`:
finché non rideployi funzionano lo stesso, ma sulla sola finestra che l'API
espone da sé (~3 giorni), quindi una battaglia più vecchia dice "fuori
portata" invece di elencare i finanziatori. Dopo il deploy la copertura
**non si riempie di colpo**: parte dai ~3 giorni che l'API ricorda e cresce
di un giorno al giorno fino ai novanta — non esiste modo di recuperarli a
ritroso, il dato semplicemente non c'è più da nessuna parte. Il campo
`coverageFrom` nella risposta è quello che la vista usa per non spacciare
un buco di copertura per un "nessuno ha finanziato".

Le **battaglie in corso** in cima all'archivio sono l'unica parte della
sezione che NON dipende da un rideploy: arrivano da `/battles`, che il server
serve già, e senza server ricadono sul Worker come i marker della mappa.

I **danni nel tempo** del 1 vs 1 delle unità (`src/mu/muCompare.js` +
`server/muBattleDamage.js`) dipendono da `/mu-damage-history`: senza
rideploy la rotta risponde 404 e il riquadro "Danni nel tempo" non compare,
mentre il resto del confronto è identico. Dopo il deploy il giro diurno
conta solo le battaglie NUOVE; tutte le altre (archivio + il seme di
`import/muBattleSeed.js`, dal maggio 2025) le recupera la notte, fra le
02:00 e le 06:59, 75 al minuto: una notte. Fino ad allora il riquadro
dichiara da che giorno parte (`coverageFrom`) e quante battaglie mancano.
⚠️ Il giorno è quello in cui la battaglia FINISCE (UTC): verificato contro
gli scatti, su un mese torna entro l'1%, ma giorno per giorno è rumoroso
(una battaglia dura anche un giorno intero). Per questo settimane e
cumulato, mai barre giornaliere. `/health` → `muBattleDamage`.

Il **Bilancio unità** (`src/mu/muWealth.js` + `server/plusApi/wealth.js`)
dipende dal redeploy di **warera-plus-api**, non del cache-server: finché
non lo fai, `/wealth/unita` risponde 404 e la linguetta semplicemente non
compare (verificato: il client logga un warning e la vista unità resta
identica per tutti). Dopo il deploy c'è però un'attesa che non si può
saltare: **lo storico della ricchezza non esiste da nessuna parte e si
accumula**. Nessuna procedura WarEra dice quanto aveva un giocatore ieri —
`rankings.userWealth` è istantanea — quindi i sette giorni pieni arrivano
dopo una settimana, e un giorno saltato è perso per sempre. Il **primo
giorno** però si scatta ogni 4 ore ("rodaggio"), così un raffronto c'è
già la sera stessa: quelle colonne durano ore e lo dichiarano, e appena
in archivio ci sono due giorni la serie torna giornaliera da sola. È lo stesso vincolo dei bonifici fra
tesori, e come là la vista lo dichiara (fascia "L'archivio si sta ancora
riempiendo") invece di far sembrare un buco di copertura un "non ha speso
niente". `/health` di plusApi riporta `ricchezza` con i giorni in archivio.

⚠️ Il numero è il **saldo netto**, non la spesa militare: entrate meno
uscite fra due scatti. Chiamarlo "quanto costa la guerra" sarebbe la
stessa trappola di `rankings.countryBounty` — la vista lo dice in testa.

Le schede **Economia** e **Unità militari** di Statistiche nazioni
(`src/nations/ecoSection.js`, `muSection.js`, dal 2026-11-13): Unità militari non
dipende da nessun deploy (directory MU già in cache). Economia sì, dal
**cache-server**: `/country-treasury` (storia del tesoro, da dayHistory) e
`/donations` (`server/donations.js`). Senza rideploy il tesoro di adesso e i
bonifici si vedono comunque, la curva dice che manca lo storico e le donazioni
dicono che il server non ha l'archivio. ⚠️ **In una transazione `donation` il
DONATORE è `buyerId` (un giocatore) e chi RICEVE è `sellerCountryId` /
`sellerMuId` / `sellerPartyId`**: nel gioco i giocatori donano a nazioni e unità,
e le nazioni non pagano i giocatori (solo mercato e contratti). I nomi
«seller/buyer» non vanno letti per analogia con i bonifici fra tesori: per un
giorno questo repo ha letto il verso al contrario. Si accumulano dal deploy come i bonifici; il primo giro scende fin dove arriva
il cursore dell'API (`bootstrap` in `/health` → `donations`).

La scheda **Crafting** di Economia (`src/economy/crafting.js` +
`craftingModel.js` + `server/gearMarket.js`, dal 2026-11-11) dipende dal
redeploy del **cache-server**: finché non lo fai `/gear-market` risponde 404
e la scheda dice che il server non c'è (nessun ripiego: il gioco non pubblica
i tiri delle vendite da nessun'altra parte). Cosa sapere prima di crederla
rotta o sbagliata:

- le **curve dei valori** si costruiscono dalle vendite vere (`itemMarket`,
  con i tiri del pezzo) degli ultimi 7 giorni. Il primo avvio prende quello
  che l'API ricorda (oltre un giorno, ~1.260 vendite l'ora) in qualche minuto,
  poi si accumula; i pezzi con poche vendite portano `conf` bassa e la vista
  lo dice. Le vendite grezze si potano a 14 giorni **di proposito**: sono
  l'eccezione alla regola "non potare" perché un prezzo vecchio è un dato
  sbagliato, non storia. Il VPS tiene solo `cache/gear-market.sqlite`, fuori
  dal backup (l'API lo rifà in un giorno);
- il **costo del craft**: `craftItem` registra solo le scraps (6·3^(k−1) per
  rarità, coincide con lo smontaggio); l'acciaio (1, 2, 4, 8, 16, 32) sta nella
  schermata «Craft items» del gioco (verificato il 2026-11-11) e in
  `CRAFT_STEEL`, da aggiornare se il gioco cambia i costi. Il ROI torna con
  quello di una dashboard di terzi (epico +1,0% contro +2,0%, margini per pezzo
  entro un'unità). La tassa di mercato invece è un parametro dell'utente
  (default 1%), non un dato;
- i pezzi si mostrano come «Elmo T5»: il numero in fondo al codice di gioco è
  il TIER (1 comune … 6 mitico); le icone sono quelle del gioco
  (`media.warera.io/images/items/<slot>.png`, una per slot e per arma, uguale a
  ogni tier: il tier lo dice il colore della cornice);
- le **probabilità di uscita** si misurano sui craft veri (si fidano da 500
  craft per rarità, prima valgono quelle nominali: 30% arma, 14% per slot);
  i tiri sono uniformi nell'intervallo di `dynamicStats` (verificato), quindi
  il valore atteso è la media della curva sull'intera griglia;
- la **cassa di legno** non ha `item`: il suo contenuto sono le righe
  `openCase` senza pezzo (risorsa + quantità), valutate all'ultimo prezzo;
- **Prezzi nel tempo** (terza linguetta, dal 2026-11-20, `/gear-price-history`):
  mediana per giorno (o per 6 ore) in tre fasce di tiro, dalla tabella `daily`
  di `gear-market.sqlite`. ⚠️ È l'unico pezzo di quel database che NON si rifà
  dall'API: le vendite grezze si potano a 14 giorni, il riassunto no. Il
  database è fuori dal tar del backup, quindi lo storico si copia a ogni giro
  in `cache/gear-price-daily.json` e all'avvio si rilegge da lì se la tabella è
  vuota. Le vendite partono dal 9 novembre: un deploy dopo il 23 avrebbe perso
  i primi giorni. Senza rideploy la linguetta dice che il server non ha lo
  storico.

⚠️ **`work.getStatsByCompany` è premium** (403 «Premium required» anche con la
chiave, dal ~4 novembre 2026): il censimento aziende non sa più chi ha prodotto,
quindi chiede la rosa a TUTTE le aziende (`scope: 'all'`, vedi la testata di
`companyCensus.js`) e i salari giorno per giorno della scheda Produzione sono fermi
al 3 novembre.

La **popolazione nel tempo** (linguetta Grafici di Statistiche nazioni e scheda
Cittadini di ogni nazione,
`src/nations/populationChart.js` + `server/populationHistory.js`, dal 2026-11-20)
è la somma di `countryActivePopulation`: giocatori ATTIVI, non iscritti. Il dente
di sega quotidiano è vero (il gioco toglie gli inattivi una volta al giorno). Le
prime due settimane sono ricostruite al primo avvio dal `ticker-history`, poi si
registra; senza rideploy la sezione non compare.

La **felicità dei dipendenti** (scheda Economia di Statistiche nazioni,
`src/nations/ecoSection.js` + `server/companyCensus.js`, `/employee-happiness`,
dal 2026-11-20) si conta nel censimento aziende notturno, sulla stessa rosa
(aziende che hanno prodotto in 7 giorni), per nazione dove STA l'azienda: zero
richieste in più. Dopo il rideploy la sezione dice "non ancora contata" fino al
giro delle 03:20; la curva notte per notte si accumula da lì e non si
ricostruisce.

Le **aziende nella nazione** (carta della scheda Economia con 7/30/60/90 giorni e
metriche «Aziende» / «Aziende attive» di scheda e confronto 1 vs 2, NON nell'elenco
— troppe colonne —, `src/nations/companyCount.js` +
`server/companyCensus.js`, `/company-count`, dal 2026-11-26) dipendono dal
rideploy del **cache-server**: senza, le metriche mostrano «—» e la carta dice che
lo storico manca. Stesso perimetro del censimento (proprietari attivi negli ultimi
3 giorni, nazione della regione quella notte). Lo storico per nazione prima del
26 novembre NON si ricostruisce col dato di oggi: si rilegge dai backup
(`server/import/aziendeDaiBackup.js` → `cache/company-count-backfill.json`, una
volta sola: il bucket pota i giornalieri, dal 2026-12-04 a 14 giorni, e le copie
da quel giorno sono `.tar.zst`, che lo script non legge), che contengono la fotografia di quelle notti. Dove manca una notte la
linea si interrompe. `/health` → `companyCensus.aziendePerNazione`. Il filtro
**attive / inattive / disabilitate** (attiva = almeno un dipendente in rosa;
disabilitata = `disabledAt`) ha due date sue: attive e inattive solo dalle notti
con la rosa a TUTTE le aziende (`rosterScope: 'all'`, dal 20 novembre: dal 4 al
19 il conto era zero per tutti), le disabilitate dal giro del 27 novembre.

**Guerra / Eco / Leveling** (dal 2026-12-24): ovunque le quote guerra/eco contano SOLO
dal livello 20 in su (o col prestigio, che azzera il livello) e chi è sotto sta a parte in
`leveling`. Prima la quota diceva soprattutto quanti nuovi giocatori c'erano (P.A.S.T.A.
28% → 54%). La conversione si fa in un punto solo, all'arrivo dei dati (`fromServer` e
`historyFromServer` in `src/mu/playstyle.js`): `known` è già la base delle quote, non
aggiungerci `leveling` né `undecided`. Il server manda i conteggi nuovi (`g20`) ACCANTO
ai vecchi; la soglia sta nei due posti (`BUILD_LEVEL`) e in `plusApi/nazione.js`. Lo
storico dal 20 in su parte dal 25 ottobre, riletto dai backup
(`server/import/stileDaiBackup.js`): settimanale fino al 24 novembre, poi giornaliero, e
fino al 24 dicembre non ha i movimenti dentro la giornata.

Le **Risorse economiche** (`src/shared/economyReport.js`, dal 2026-12-23: pagina di
un'alleanza, Fazione 1 vs 2, scheda Economia di una nazione, 1 vs 2 nazioni) prendono
le entrate da `income` e le unità dalla directory, senza deploy. Mediane, soldati e
riserve private dipendono dal rideploy del **cache-server** (`/citizen-wealth`,
`server/citizenWealth.js`): senza, quella parte dice che il dato non c'è ancora. Le
riserve compaiono un minuto dopo l'avvio e si rifanno dopo il giro di `playerParts`.
⚠️ Entrate, riserve e ricchezza delle unità non si sommano: sono grandezze diverse.
⚠️ **Le vede solo chi siede in un governo P.A.S.T.A.** (presidente, vice, ministri, più gli
admin; dal 2026-12-24): nel client `src/shared/govAccess.js`, lo stesso cancello delle curve
del danno di gruppo; sul server `/risorse` di plusApi (`server/plusApi/risorse.js`), perché il
cache-server dà `/citizen-wealth` solo ai nostri processi (`soloInterno`, 403 agli altri;
l'IP del VPS 2 si cambia con `WP_IP_INTERNI`). Prima di portarle sul live va rideployato
anche **warera-plus-api live**: senza `/risorse` i governi vedono solo entrate e unità.

La vista **Potere d'acquisto** della scheda Ricchezza di Giocatori
(`src/players/purchasingPower.js`) è solo client: divide per un indice dei
prezzi di pillole, cibo e proiettili (`/price-history`) la ricchezza SENZA
aziende (equipaggiamento + armi + oggetti + soldi, da `/player-parts`).
⚠️ L'indice è sui rapporti di prezzo, non sui prezzi (la pillola costa ~37 e
il proiettile ~0,2: una media sarebbe un indice della pillola) ed è in monete
di oggi. Lo storico per categoria esiste dal 2026-11-04 e la vista lo dichiara.
Dal 4 al 11 novembre il paniere si è mosso dello −0,8%: la deflazione che si
sente è su equipaggiamento e oggetti, non su ciò che si consuma.

**La mia nazione** nell'area riservata (`src/private/nazione.js` +
`server/plusApi/{nazione,confini,nemici,fonti}.js`) dipende anch'essa dal
redeploy di **warera-plus-api**: finché non lo fai `/nazione` risponde 404
e la scheda mostra l'errore con "Riprova", mentre contratti e
amministrazione restano identici. Tre cose da sapere prima di crederla rotta:

- gli **allarmi dai confini** partono vuoti: il primo giro fotografa basi e
  bunker e NON avvisa (tutto sembrerebbe "appena acceso"); si avvisa solo
  su un cambio fra due letture, ogni 10 minuti. La storia si accumula, come
  i bonifici. Discord solo per accensioni e costruzioni, sul canale
  `confini` (separato da quello dei contratti), e solo se il governo l'ha
  configurato;
- ⚠️ basi e bunker si leggono da `upgrade.getUpgradeByTypeAndEntity`, NON
  da `upgradesV2` della regione, che è fermo a metà 2025 (Ticino col bunker
  al 5 spento risultava "livello 1 attivo"). `activeUpgradeLevels` è giusto
  ma dice solo cosa è ACCESO. Vedi la testata di `confini.js`;
- l'area riservata è aperta alle **nazioni dell'alleanza P.A.S.T.A.**,
  rilette ogni 10 minuti da `allianceId` (`server/plusApi/nazioni.js`,
  `alleanzaAmmessa` in `/health`): chi entra nell'alleanza entra, chi esce
  esce. Gli allarmi dai confini hanno DUE canali Discord: uno per nazione
  (lo imposta il suo governo) e uno di alleanza (scope `confini_alleanza`,
  lo imposta il capo dell'alleanza in gioco), che riceve solo le regioni
  di nazioni FUORI dall'alleanza, una riga per regione;
- ⚠️ **i contratti NON passano dal filtro nazione** (dal 2026-11-18): tavolo, `/policy` e tutto il bot sono
  aperti a chiunque abbia collegato il personaggio, anche di una nazione fuori da P.A.S.T.A. Cosa può fare lo
  decidono il ruolo di gioco (comandi l'unità, governi la nazione) e la lista permessi della nazione che
  paga. Il filtro resta su La mia nazione, Operazioni e Bilancio unità;
- la pagina la vedono il **governo** per carica (presidente, vice, ministri)
  e i **cittadini che il governo aggiunge** (tabella `nation_access`, sempre
  con Discord + personaggio collegato); agli altri cittadini il server
  risponde 403 con i nomi del governo, a cui chiedere;
- il **potenziale** dei nemici (e nostro) si stima dai PILLATI
  (`modelloPillole` in `server/plusApi/nemici.js`, dal 2026-10-06): su 14
  giorni di /damage-timeline, danno/ora ≈ fondo + k · pillati (R² ~0,5
  orario; k fra 100 e 300 mila per pillato all'ora). Due scenari sulla
  finestra di una pillola — "adesso" e "al loro picco", col danno vero di
  quella finestra accanto — più un grafico a punti per qualunque altro
  numero. Provato a ritroso su 30 nazioni: errore mediano ~1/3 su 8 ore,
  fascia 5°–95° giusta 3 volte su 4. ⚠️ Lo scenario "si pillano tutti" è
  stato provato e TOLTO: cambiava di sette volte col modo di pesare i
  puliti. Il vecchio tetto "vita + fame" era stato scartato prima ancora
  (dieci volte sopra il danno osservato). Il danno settimanale di una
  nazione È la somma dei suoi cittadini (verificato: Germania 1,405 mld
  contro 1,403);
- **alleati** e relazione `alleato` ai confini vengono da `allianceId`
  (stesso blocco), MAI dal campo `allies`, fossile del 10 giugno: l'Italia
  vi ha ancora la Francia, con cui è in guerra.

Le **Aziende all'estero** (sezione Economia di "La mia nazione", dal
2026-10-26: cittadini con aziende in regioni di altre nazioni) dipendono da
DUE redeploy: cache-server (`/company-abroad`, scritto dal giro notturno di
`companyCensus.js`) e warera-plus-api (`/nazione/aziende-estero`). Dopo i
deploy la lista resta vuota con "si riempie stanotte" fino al giro delle
03:20: non c'è un giro all'avvio, perché il censimento aziende è un'ora e
mezza di richieste e non si lancia di giorno. Solo cittadini ATTIVI (soglia
del censimento, 3 giorni); la nazione ospite la ricalcola plusApi sulle
regioni di adesso.

Il **bot Discord dei contratti** (`server/discordBot/` + `server/plusApi/bot.js`,
dal 2026-11-16) gira sul SECONDO VPS e non decide niente: ritira gli avvisi da
plusApi e inoltra i bottoni dello sportello (`/contract-desk post` pubblica il
pannello: richiesta, modifica, ritiro, governo che decide e apre/chiude lo
sportello), e plusApi applica gli stessi permessi
della pagina (`azioneCrea/Decidi/Aperta/Ritira` in `requests.js`). Dipende dal
redeploy di **warera-plus-api** con `BOT_TOKEN` in `/etc/warera/warera-plus-api.env`: senza, `/bot/*` risponde 503 e restano i webhook. Tre cose da sapere:

- **una board per battaglia** (`bot_board`, dal 2026-11-18): ogni battaglia ha il suo canale, la sua
  coda, i suoi tetti e il suo aperto/chiuso; la coda è PER BATTAGLIA ovunque (sito compreso).
  Una richiesta va alla board della sua battaglia, o alla generale (`battle_id` ''); le unità
  hanno ancora un solo canale (`bot_channel`). Dettagli nel README del bot;
- si taggano SOLO i ministri che hanno collegato Discord e personaggio al tool
  (`approvaPer`: diritto `manageMercenaryContracts`, presidente e vice, più
  deroghe); gli altri compaiono per nome, senza tag. Non aggiungere un elenco di
  ministri nel bot;
- un avviso va per UNA strada sola: se il bot ha chiesto negli ultimi 90 s e
  l'ambito ha un canale del bot (`bot_channel`), il webhook di quell'ambito
  tace; altrimenti vale il webhook come prima (`avvisa()` in `notify.js`);
- l'applicazione Discord è la stessa del login ("WarEra+", 1544716064087347242):
  il bot è un bot user aggiunto ad essa, e non si fa girare in due processi
  (ognuno riceve ogni interazione). Il VPS 2 è l'istanza `a1-creator`
  (10.0.0.10, solo dalla rete privata, passando dal VPS 1): lì i servizi sono
  unit systemd, **non pm2**, e 954 MB sono condivisi con `buzzelle`.
  ⚠️ Se un altro bot dello stesso processo fa `commands.set([...])` cancella
  `/contract-desk`. Vedi `server/discordBot/README.md`.

**La mia nazione è una pagina sola a sezioni** (`src/private/cruscotto*.js`, `nazione.js`,
`scenario.js`, `petrolio.js`): il 2026-12-27 la plancia e la vecchia scheda sono state fuse, perché
si confondevano e ripetevano gli stessi numeri. Si apre sulla sezione della propria carica (difesa,
economia, esteri, interni, comunicazione; il presidente su Situazione) e tiene l'ultima scelta in
`sessionStorage`, quindi una visita nuova riparte dalla carica. Dipende da DUE redeploy:
**warera-plus-api** (`/nazione/attivazioni` per la mappa, `/tag`) e **cache-server** (`/top-donors`:
i primi donatori, e con `names=0` le donazioni sotto i gruppi di cittadini); senza, la sezione dice
che il dato non c'è e il resto funziona. Cosa sapere:

- **ogni dato sta in UNA sezione sola**: aggiungendone uno si sceglie dove, non si ripete. In
  Situazione vanno solo la cosa più seria di adesso, le porte verso le sezioni e ciò che aspetta te;
- ogni sezione ha il suo **sfondo e i suoi disegni ai lati** (giallo Economia, rosso Difesa…):
  colori in `#wp-private-root[data-fondo=…]`, disegni in `scenario.js`. ⚠️ Appena
  accennati: la prima versione era «troppo accesa» (l'utente guarda a 2560 px, dove i lati sono metà
  della finestra). Provarli a quella larghezza prima di alzarli.
  I disegni si muovono a 30 immagini al secondo, portati avanti da `muovi()`: lasciate al CSS le
  animazioni seguono lo schermo, e a 360 Hz costavano un terzo di un core. In Difesa l'accento resta
  ambra, perché il rosso dei territori vuol dire «ostile»;
- le sezioni non danno permessi: mostrano ciò che la persona può già aprire;
- i **nemici** si ordinano per guerra combattuta (battaglie e danno di 7 giorni,
  `src/private/fronti.js`), non per pillati: la Germania con 118 pillati e nessuna battaglia
  da settimane stava davanti all'Egitto. ⚠️ Un tetto basso sugli eventi dei confini
  (`attivazioniAlleanza`) taglia i giorni più VECCHI e li fa sembrare vuoti;
- ⚠️ il **petrolio** è solo CONSUMO orario, stimato con la formula del gioco (controllata sul
  registro degli Eserciti di Stato). Le riserve no: l'inventario di una nazione non è
  pubblico. Non scrivere un «finisce fra X» ricavato da altro;
- **chi viene taggato** per i contratti lo sceglie il governo, dal sito o dal bot, solo fra chi
  può aprirli (`server/plusApi/tag.js`); di partenza i soli ministri della difesa. Per il bot
  serve anche il deploy di `server/discordBot/` sul VPS 2.

Le **Operazioni** dell'area riservata (`src/private/operazioni.js` +
`mappaOperazione.js` + `server/plusApi/operazioni.js`, dal 2026-10-22) sono
la lavagna dei piani: passi in sequenza con orari e frecce, e "Vedi sulla
mappa". Dipendono dal redeploy di **warera-plus-api**: finché non lo fai
`/operazioni` risponde 404 e la pagina dice che il server non le ha ancora
(nessun guasto). Le vede chi vede "La mia nazione" — stessa funzione,
`contestoNazione` — le scrive il governo, lo stato di un passo lo sposta
chiunque le veda. ⚠️ Sulla mappa il punto di una regione è `regionAnchor`
(geometria della mappa), NON `state.regionData[id].position`: per alcune
regioni quella è la città di un'altra (Romagna & Tuscany = Milano).

Gli **Accordi** (`src/accordi/*` + `src/diplomacy/accordiNaps.js` +
`server/plusApi/accordi.js`, dal 2026-10-23) sono l'archivio dei patti di
non belligeranza, e quelli in vigore diventano NAP sulla mappa. Dipendono dal
redeploy di **warera-plus-api**: finché non lo fai `/accordi` risponde 404,
la sezione dice che il server non risponde e la mappa resta **senza NAP
esterni**: dal 2026-10-23 il CSV `warera_naps.csv` non si carica più, gli
Accordi sono l'unica fonte (richiesta dell'utente). Tre cose da sapere:

- a differenza del resto dell'area riservata, **leggerli è pubblico** e
  **scriverli non passa dal filtro P.A.S.T.A.**: basta essere nel governo di
  una delle nazioni coinvolte (o dei membri di un'alleanza coinvolta), perché
  un patto ha due parti e la controparte deve poterlo scrivere;
- live e dev hanno **database separati**: un patto scritto sul dev non
  compare sulla mappa del live;
- la **copertura** (`copertura: 'core' | 'all'`, colonna `scope`, dal
  2026-11-11) dice se il patto vale solo per le regioni ORIGINALI delle
  nazioni coinvolte o anche per quelle che hanno occupato; i patti già in
  archivio valgono `all`. Agisce solo sul **controllo** (le battaglie in
  regioni occupate non contano, `fuoriCopertura` le conta): la mappa resta
  a livello di nazione, un NAP lì è fra due nazioni e non fra regioni. Un
  server non ancora rideployato ignora il campo e salva `all`;
- il controllo guarda anche gli **ordini nazionali** (dal 2026-11-12, colonna
  «Ordine nazionale»): per ogni riga gli ordini che le nazioni della parte hanno
  dato su quella battaglia, sul lato contro l'altra, con stato `attivo` /
  `rimosso` / `nessuno` / `n/d`; un ordine contro l'altra parte conta come
  violazione anche senza danno, e il danno SENZA ordine è segnalato come "non
  voluto" (non per l'attacco diretto: aprire la battaglia è una scelta). Dipende
  dal redeploy del **cache-server** (`/battle-orders`, `server/battleOrders.js`)
  e **si accumula dal deploy**: il gioco butta gli ordini a battaglia finita e
  non conserva quelli tolti, quindi a ritroso non esiste e le battaglie prima
  dicono `n/d` (`nonRegistrata`), mai "nessun ordine". Una battaglia vista più
  di tre minuti dopo l'apertura è `ignoto` se non ha ordini: uno messo e tolto
  prima non lo sappiamo. Si registrano solo gli ordini NAZIONALI, non quelli
  delle unità. ⚠️ Non "riempirlo" con un'ipotesi: sarebbe un "nessun ordine"
  inventato. Ogni riga dice anche se la regione è core o occupata (`inCore`);
- il **controllo** del tetto ai danni somma il danno per NAZIONALITÀ
  (`battleRanking` per country) sullo schieramento opposto all'altra parte.
  Dal 2026-11-11 non ha più i due limiti vecchi: le classifiche (per nazione,
  unità, giocatore) si leggono **fino in fondo**, non più i primi 100, e le
  unità escluse si tolgono giocatore per giocatore con la **nazionalità del
  giorno della battaglia**, ricostruita dal `da` del primo spostamento
  successivo in `/citizen-moves-log` (cache-server, archivio dei movimenti,
  ora 100 giorni invece di 30). Restano due cose dichiarate dalla vista:
  l'**unità** di un giocatore è quella di adesso (il gioco non la storicizza),
  e per le battaglie prima dell'inizio dell'archivio migrazioni
  (`migrazioni.coperturaDal`, oggi 12 ott 2026: i giorni potati a 30 non si
  recuperano) vale la nazionalità di adesso (`nazDiOggi` sulla riga). Senza il
  rideploy del cache-server `/citizen-moves-log` risponde 404 e il controllo
  ricade su quella di adesso, dichiarandolo. Copre i 90 giorni dell'archivio
  battaglie, 120 battaglie per controllo al massimo.

Le **Votazioni** (`server/plusApi/votazioni.js` + `src/political/votes.js`,
bottone "Votazioni" di Political, dal 2026-10-23) fanno votare congresso,
congresso + governo o tutti i cittadini (referendum), a scrutinio palese o
segreto. Dipendono dal redeploy di **warera-plus-api**: finché non lo fai
`/votazioni` risponde 404 e la vista dice che il server non le ha ancora.
Lo scrutinio si guarda in diretta: emiciclo per il palese
(`votesHemicycle.js`, 20–45 s), urna per il segreto (`votesUrn.js`: in
congresso 3 s per OGNI scheda, sempre allo stesso passo; accelera solo nel
referendum, fino a 2 minuti). Il governo può impostare un canale Discord (avvisi di apertura,
inizio scrutinio, esito). Quando hanno votato TUTTI, chi ha aperto la
votazione (o l'amministratore) può mostrare lo scrutinio subito: urne chiuse
e scrutinio fra 10 s (`count_at`, mai nel referendum). Solo l'amministratore
può eliminare una votazione, per sempre. Per provare le animazioni c'è
`server/plusApi/votazioniFinte.js` (solo dev, vedi il README). Tre cose da
sapere:

- il congresso si **fotografa all'apertura** (`votazione_elettore`): chi
  viene eletto a votazione aperta non vota, chi decade sì. Il referendum
  no: si controlla al voto (cittadino adesso, livello ≥ 10, personaggio nato
  prima dell'apertura) e i suoi aventi diritto sono una STIMA del censimento
  (`stimati`), quindi niente maggioranza assoluta per il referendum;
- ⚠️ **il segreto** è fatto di due tabelle che non si toccano
  (`votazione_partecipazione` chi, `votazione_scheda` cosa), nessuna con
  l'ora, e un voto segreto NON va nell'`audit`. Non aggiungere una colonna
  `voted_at` o un join "per comodità": è esattamente il segreto;
- l'esito nelle liste compare solo a **scrutinio finito**
  (`fineScrutinio`): lo scrutinio parte per tutti alla stessa ora
  (`scrutinioAlle` = chiusura + 1 minuto) e dura quanto dice il server.

I **Tornei** (`src/tournament/*` + `server/tournament.js`, dal 2026-10-25)
prendono tabellone e forza delle squadre da `/tournament` (~50 KB invece dei
~700 che il browser scaricava da solo); senza server fanno da sé, col solo
danno della settimana in corso, e lo dichiarano. Tre cose che si riempiono col
tempo, da sapere prima di crederle rotte:

- la **settimana mobile** (forza = danno degli ultimi 7 giorni, non della
  settimana in corso che riparte il lunedì alle 00:00 UTC) vive delle
  fotografie della classifica in `cache/weekly-snaps/`, ogni 6 ore alle :55
  UTC. La prima è del 25 ottobre: fino alla domenica successiva la parte della
  settimana scorsa è STIMATA (`weeklyMode: 'estimate'`), poi è esatta;
- la **forma nel torneo** (danno per round nelle partite già giocate) entra
  nel modello solo con ≥ 30 partite in cui c'era prima di giocarle: misurata
  sul turno 2 del 23 ottobre, log-loss fuori campione 0,458 contro ~0,51 del
  solo settimanale. Lo stesso modello sta in `model.js` e nel server: se
  cambi uno, cambia l'altro;
- il **registro delle previsioni** (`cache/tournament-predictions`) scrive la
  probabilità appena una partita ha le due squadre e non la tocca più: parte
  dal 25 ottobre, e le partite già avviate al primo sguardo (`late`) non
  contano. ⚠️ Non "riempirlo" ricalcolando le partite passate col modello di
  oggi: sarebbe indovinare col senno di poi, esattamente quello che il
  registro esiste per evitare.
- la **capacità** (dal 2026-11-23, solo tornei MU, misura di partenza):
  danno che la rosa può fare in 12 ore con vita, fame e statistiche, al
  tetto di rarità del torneo (`server/tournamentCapacity.js`). Sui turni 2-3
  del torneo di novembre prevede meglio del settimanale (71% contro 66%;
  con la forma log-loss 0,414 contro 0,470). Una `getUserById` per iscritto
  (chiave), 1.000 a giro: dopo un deploy servono ~25 minuti perché
  `capacityOk` diventi vero, e fino ad allora la vista resta sul
  settimanale. Sulle partite in corso usa `matchCap` (12 ore dall'INIZIO
  della battaglia, ora dall'id della battaglia, barre e pillole di adesso):
  quella parte non è tarata. ⚠️ La forma nel torneo è stata provata
  "corretta" per le vittorie facili (il danno basso perché l'altro non
  spara): 9 varianti, tutte peggiori della grezza. Non toglierla senza
  rimisurare.

Il **danno ora per ora** e la **curva a 14 giorni** nella scheda nazione
(`src/nations/damageCurves.js` + `server/damageTimeline.js`) dipendono da
`/damage-timeline`: finché non rideployi la sezione non compare affatto —
degrado voluto, non un guasto. Dopo il deploy le sue due metà si riempiono
a velocità molto diverse, e vale la pena saperlo prima di crederlo rotto:

- i **giocatori pillati** ci sono quasi subito. `user.getUserLite` porta
  `buffs` con `buffEndAt` (o `debuffEndAt`), che sono timestamp FUTURI e
  fissi: sottraendo le durate della pillola (`gameConfig.items.cocain`:
  8 ore di buff, 15,5 di malus) si ricava l'ora ESATTA in cui è stata
  presa, anche per pillole prese prima del deploy. Bastano quindi ~2 ore
  (il giro completo dei cittadini, REFRESH_WINDOW_MS) perché la curva
  delle ultime 23 ore sia piena;
- il **danno orario** no, e non c'è modo di accelerarlo: WarEra pubblica
  solo il cumulato settimanale, e il danno di un'ora è la differenza fra
  due letture. Un'ora in cui nessuno stava guardando è persa per sempre,
  esattamente come i bonifici fra tesori. `coverageFrom` dice da quando in
  qua, la vista lo dichiara in una fascia, e la curva a 14 giorni è piena
  dopo 14 giorni.

- i **pillati a un istante** (adesso / 24h-14g fa, in cima al grafico
  orario) e la **linea dei pillati ogni 15 minuti** vengono da
  `pill.instant` e `pill.fine`, contati sull'ora vera di ogni presa (file
  `pill-takes`, 14 giorni + 12 ore, in memoria): "adesso" è esatto subito
  dopo il deploy, la curva fine si allunga di un giorno al giorno fino a
  due settimane. Dove il registro non arriva il client usa i punti orari
  dell'archivio di prima, dichiarandolo. ⚠️ Quei punti NON sono il
  massimo dell'ora: `_pillSlots` conta chi è pillato al centro del
  secchio, le hh:30 — sono istanti anche loro, e la linea continua.
  Il danno resta orario. Il calcolo lato client è uno solo,
  `src/shared/pillInstants.js`, per la scheda nazione e per i grafici di
  gruppo (scheda alleanza, Faction 1 vs 2, 1 vs 2 nazioni).

⚠️ Non provare a riempire il danno orario dall'archivio battaglie: `ad`/`dd`
di `battleArchive.js` sono il totale di uno schieramento a battaglia
CONCLUSA, e spalmarli sulle ore produrrebbe una curva credibile e inventata
(si vedrebbe il picco delle battaglie aperte, non quello dei colpi).

I **movimenti di cittadini** nel pannello nazione (`src/panel/nationWatch.js`
+ `server/citizenMoves.js`) sono della stessa famiglia: senza rideploy
`/citizen-moves` risponde 404 e la sezione non compare, mentre proxy e
guerra/eco — che leggono dalla memoria — restano. Dopo il deploy il primo
censimento è solo la fotografia di partenza (non produce nessun movimento:
non c'è niente con cui confrontarla) e i sette giorni si riempiono un'ora
alla volta. ⚠️ Non provare a ricostruirli a ritroso da `user.getUserLite`:
quella dice dove uno sta **adesso**, e "adesso" non è mai stato "ieri".

Il **contatore visite** (`/visits`) invece sì: finché non rideployi, la pill
semplicemente non compare — è il degrado voluto, non un guasto. Il seme di
1325 è la misura di Vercel Analytics al 2026-08-31 e vive in `VISITS_SEED`
nel server, non nel client.

Lo **storico prezzi** della scheda Prezzi di Economia (`src/economy/prices.js`,
`src/market/priceChart.js` + `server/priceHistory.js`) è dello stesso tipo:
senza rideploy `/price-history` non esiste e la scheda mostra i prezzi di
adesso dichiarando che l'archivio manca. Dopo il deploy l'archivio si
riempie da sé a una candela al giorno — ma i tre mesi indietro (aprile →
settembre 2026) ci sono subito solo se si lancia anche `import/prezzi.js`,
perché `itemTrading.getPrices` dice quanto costa ADESSO e ieri non esiste da
nessuna parte. Stesso vincolo di bonifici e ricchezza, stessa soluzione: un
archivio di terzi importato una volta sola.

La **ricchezza per categoria** (scheda Ricchezza di Giocatori, vista
«Categorie», `src/players/partsChart.js` + `server/playerParts.js`, dal
2026-11-03) e la scheda **Soldi** di Economia (`src/economy/money.js` +
`server/orderMoney.js` + `server/playerParts.js`) dipendono dal rideploy del
**cache-server** (`/player-parts`, `/player-money`, `/order-money`). Cosa serve
sapere prima di crederle rotte o sbagliate:

- ⚠️ **`user.getUserById` → `stats.wealth` è PUBBLICO** e dà la ricchezza già
  divisa: `{ companies, equipments, weapons, items, money, total }`. La somma
  delle cinque voci è uguale a `total` (differenza zero su 40 giocatori,
  2026-11-04). `user.getUserLite` invece NON la porta: per due giorni questo
  repo ha creduto che soldi, oggetti e armi «non si vedono» e ha diviso in
  aziende/ordini/«resto» — sbagliato, guardava `getUserLite`. Non tornarci:
  non esiste nessun «resto» da calcolare;
- ⚠️ **i soldi degli ordini d'acquisto NON sono nella ricchezza**: il gioco li
  toglie dal portafoglio quando l'ordine si piazza (su 40 compratori, 16
  avevano negli ordini più di `money`, e diversi più dell'intero `total`).
  Si SOMMANO ai portafogli, non si sovrappongono: la scheda Soldi li tiene
  separati e la scheda Ricchezza li mostra a parte;
- gli ordini sono un MINIMO: `getTopOrders` accetta al massimo 100 ordini per
  libro (200 → errore di validazione) e il 3 novembre 17 libri su 24 erano già
  al tetto. Non stimare la coda con un modello dell'orderbook: sarebbe un
  numero preciso e inventato. I libri al tetto portano `capped`;
- ⚠️ **`country.money` NON è il tesoro**: somma 54 mila contro 4,4 milioni di
  `rankings.countryWealth`, che è quello che usano tutti (dayHistory, ticker).
  Un compratore non presente in `mu-user-countries` va in `noCountry`, mai
  assegnato a una nazione a caso;
- lo **storico** (categorie per giocatore, portafogli per nazione e unità)
  non si ricostruisce: nessuna procedura dice quanto aveva un giocatore ieri.
  Parte dal primo giro di `playerParts` — uno al primo avvio se l'archivio è
  vuoto, poi uno al giorno fra le 05:00 e le 06:59 italiane (~17.000
  `getUserById`, ~5 minuti) — e un giorno saltato è un buco, mai uno zero.
  Prima del primo giro la scheda Ricchezza mostra comunque la divisione di
  oggi (il browser la legge da sé), la scheda Soldi no (non ha ripiego).
  Archivio: `cache/player-parts.sqlite`, su disco e non in RAM (il VPS è
  all'85%), ~250 MB all'anno; `backup.sh` ne fa una copia con VACUUM INTO.

Le schede **Produzione** e **Ricchezza** di Economia (`src/economy/production.js`,
`src/economy/playerWealth.js`) dipendono da DUE deploy diversi, e conviene
saperlo prima di crederle rotte:

- **Produzione** vuole il cache-server con `server/companyCensus.js`. Senza,
  la scheda dice "non disponibile" e basta. Dopo il deploy il primo giro
  parte subito (un'ora scarsa, `available: false` finché non finisce), poi
  uno a notte alle 03:20. Il primo giro riempie 31 giorni di salari a
  ritroso, ma solo delle aziende che hanno dipendenti OGGI: quei giorni la
  vista li dichiara "ricostruiti" (`measuredFrom`). Aziende e dipendenti
  invece sono una fotografia e la loro storia si accumula dal deploy.
- **Ricchezza** vuole il cache-server (`/player-wealth`) E warera-plus-api
  (la rotta pubblica `/pubblico/ricchezza/giocatore/:id`, chiesta sulla
  loopback all'istanza LIVE anche dal deploy dev). Con uno solo dei due la
  scheda mostra la ricchezza di adesso (da getUserLite, che funziona sempre)
  e dichiara che l'archivio manca. Lo storico c'è subito: è la classifica
  mondiale che plusApi fotografa ogni notte dal 2026-09-19, più l'import dal
  19 giugno.

La sezione **News** (`src/news/*`, dal 2026-12-26) ha cinque schede: Giornale, In
diretta, Articoli, Scrivi, Redazioni. Dipende da DUE redeploy:

- **cache-server** (`/articles`, `/digest`: `server/articles.js`, `server/digest.js`).
  Senza, il Giornale dice che manca l'edizione e gli Articoli si leggono dal gioco,
  che filtra solo lingua e categoria (la vista lo dichiara). Le edizioni passate
  portano solo ciò che gli archivi avevano quel giorno;
- **warera-plus-api** (`/giornali`: `server/plusApi/giornali.js`). Senza, si scrive
  lo stesso e le bozze restano sul dispositivo; le Redazioni dicono che il server non c'è.
  Live e dev hanno database separati: un giornale creato sul dev non esiste sul live.

Le **notizie** (`facts.js`) sono la fonte unica di Giornale, colonna dell'editor e articoli
automatici (`autoArticles.js`): un fatto, il suo peso, il suo contesto. Un articolo
automatico parte da una notizia, non da una tabella: i dati «di tutti» senza un perché
erano la lamentela dell'utente. ⚠️ Una notizia smentita dai giorni dopo (sparita e poi
tornata sulla mappa) non deve aprire: lo decide `superata` in `fattiDi`.

I dati automatici dell'editor (`blocks.js`, `autoArticles.js`) si scrivono nella lingua dell'ARTICOLO, non
dell'interfaccia: ogni pezzo raccoglie i dati (`await`) e poi restituisce una funzione
SINCRONA, che gira dentro `inLingua()`. Un `await` là dentro riporta la lingua a quella
di prima, in silenzio.

⚠️ WarEra non fa pubblicare dall'API: «Pubblica nel gioco» controlla l'articolo e lo
copia, l'incolla lo fa l'utente. ⚠️ Il testo di una bozza è HTML di altri: si mostra
solo passando da `sanitize.js`. Due autori sulla stessa bozza: uno scrive (blocco di
45 secondi), gli altri vedono; se due salvataggi si incrociano il server risponde 409 e
la versione che perde resta fra le bozze del dispositivo. In sviluppo `VITE_WP_CACHE_BASE`
e `VITE_WP_API_BASE` (in `.env.local`) puntano a server di prova.

I **nomi stirati** sulla mappa (`src/diplomacy/territoryNames.js`, dal 2026-12-26) si
spengono da Impostazioni (`we_stretch_names`). ⚠️ Nelle viste per alleanza la tinta del nome
passa da `_tint` in `labels.js`: il colore dell'alleanza è quello del territorio, e scritto
così com'è il nome sparisce.

**Memoria della scheda** (misurata il 2026-12-26 in Brave a 2560×1440, pagina + grafica): mappa
~320 + 480 MB, stabile per minuti; il codice prima del 23 dicembre 845 + 742 e in crescita. Tre
regole: una tela a schermo intero si libera quando non serve (`fxCanvas.js`, `territoryNames.js`);
niente immagini grandi ricopiate nei tile; passando da un link all'altro il browser tiene la pagina
lasciata, e `main.js` la fa scartare (messaggio `wp-page-open`): non togliere quel canale. Per
misurare serve un browser vero, il pannello integrato falsa i numeri.

La vista **Alleanze** della time machine (`src/app/timeMachineBlocs.js`, dal 2026-12-26)
non dipende da nessun deploy. ⚠️ Quando un'alleanza si scioglie il gioco NON registra
l'uscita dei membri: `_scioglimenti` in `timeMachineAlliances.js` li conta fino
all'ultimo evento dell'alleanza (erano 32 ingressi su 330 persi). Chi l'ha fondata ed è
rimasto fino alla fine non ha nessun evento, e manca.

La **time machine** mostrava solo l'ownership per una ragione scritta in
testa a `src/app/timeMachine.js`: gli altri dati «non sono mai stati salvati
nel tempo, mostrarli sarebbe fuorviante». Per patti difensivi, guerre,
nemico giurato e battaglie aperte non vale più — `server/dayHistory.js` li
salva, e l'import ne porta cinque mesi. Tutto il resto (popolazione,
sviluppo, ricchezza di una regione) resta fuori per il motivo originale.
Senza rideploy `/day-history` non esiste e la time machine torna esattamente
com'era: popup con nome, bandiera e "dal —", nessuna sezione battaglie.

Lo **storico politico** (`src/political/{history,world}.js` +
`server/politicalHistory.js`) è della stessa famiglia: senza rideploy le
viste "Storia" e "Mondo" di Political dicono che il dato non è disponibile
(il calendario del Mondo ricade comunque su /elections?open=1), la time
machine non mostra il presidente, e il resto di Political è identico.
Collegamenti, composizione del partito, scheda giocatore e intervallo del
simulatore NON dipendono dal server. Dopo il deploy presidenti, affluenza e
confronto ci sono subito (vengono dalle elezioni già archiviate); iscritti,
cambi di casacca e governi partono vuoti e dichiarano `coverageFrom`. I nomi
dei presidenti di tutto il mondo si riempiono in qualche mezz'ora (il cron
ne risolve 300 a giro). ⚠️ Il presidente "da elezione" è quello ELETTO: un
impeachment fra due elezioni lo vede solo l'archivio dei governi.

⚠️ La scheda giocatore di Political (`openPlayerCard`, parliament.js) NON
aveva nessuna regola CSS: era un div senza stile appeso a <body>, sotto
l'overlay, quindi invisibile. Lo stile è in `src/styles/politicalPlus.css`.

**Lavoro e tasse** (`src/nations/labourSection.js` + `server/labourHistory.js`)
è l'unica sezione del progetto costruita su un archivio **chiuso**: 51 giorni
(29 lug → 17 set 2026) che non cresceranno mai, perché il gioco paga ~550.000
salari al giorno e non esiste modo di sfogliarli. Non aggiungere un poll
"per completezza": darebbe un campione storto spacciato per un totale. Senza
rideploy la sezione non compare.

⚠️ **Gli archivi importati non si potano più a giorni, e non è una
dimenticanza.** Il 2026-09-19 l'autore del database di terzi da cui viene
`server/import/` ha annunciato che lo chiude: da quella data il VPS è
l'**unica copia al mondo** di bonifici (dal 25 apr), ricchezza giornaliera
(dal 19 giu), prezzi (dal 9 apr), diplomazia (dal 13 apr), battaglie aperte
(dal 9 apr) e salari (51 gg chiusi). Le retention allargate che
accompagnavano l'import erano comunque date di scadenza silenziose — il 22
ottobre i bonifici avrebbero iniziato a cancellare aprile, il 16 dicembre la
ricchezza a cancellare giugno — quindi al loro posto c'è un `PAVIMENTO`
(una data prima di qualunque riga) in `moneyTransfers.js`,
`plusApi/wealth.js` e `priceHistory.js`: si tiene tutto, e la potatura resta
solo come rete contro etichette malformate. Costo misurato: ~1,1 GB/anno la
ricchezza, meno di un MB i prezzi, qualche centinaio di KB i bonifici, su 39
GB liberi. **Non rimetterci un numero di giorni "per pulizia".**

Nella stessa direzione, due cose sullo stesso giorno:

- `plusApi/wealth.js` fotografa ora la **classifica mondiale intera**
  (~17.000 giocatori) e non più i soli ~450 membri delle unità italiane.
  Costa **una richiesta al giorno**: `ranking.getRanking
  {rankingType:'userWealth'}` è pubblica, ignora `limit`/`page` e risponde
  con tutta la ladder in un colpo. Entra con `INSERT OR IGNORE` dopo il giro
  sulle unità (non ha lo `username`, che invece quelle righe portano; in
  cambio porta il `mu`, che l'import non aveva).
- `server/backup.sh` — prima non esisteva alcun backup. `VACUUM INTO` per i
  due sqlite (un `cp` con il WAL acceso prende un database a metà), tar
  della `cache/` senza `bootstrap-raw-battles.json` (244 MB che il bootstrap
  notturno rifà da solo), 4 copie a rotazione, cron domenica 04:00, 174 MB a
  giro. ⚠️ è sullo **stesso disco**: dal 2026-10-20 il passo che se le porta
  via è `server/backup-bucket.sh`, ogni giorno alle 04:30 UTC nel bucket
  Oracle `warera-backup` (giornaliero/ 14 gg, settimanale/ 84 gg, li pota il
  bucket da sé; `battle-timeline/` una volta per file, senza scadenza). Dal
  2026-12-04 la copia è zstd, ~100 MB invece di 409, e cresce di ~37 MB al
  mese: i 20 GB del piano gratuito arrivano verso metà 2028, numeri in
  `server/README.md`. Il VPS può solo AGGIUNGERE file al bucket — la policy non
  gli dà delete né overwrite — quindi non provare a far pulire lo script:
  fallirebbe, ed è voluto. Restano le copie a mano sul PC (`rsync`, vedi
  `server/README.md`): il bucket sta sullo stesso account Oracle del VPS.

Dal 2026-12-23 non scade più nemmeno `dayHistory.js` (si fermava a 400 giorni
perché stava tutto in RAM). ⚠️ **`cache/archivio.sqlite`** (`server/archivio.js`)
contiene ora diplomazia e battaglie giorno per giorno, ticker, danni di unità e
nazioni, danni per battaglia e spostamenti: prima erano JSON riscritti interi per
ogni riga nuova. Tre regole:

- un archivio che cresce va lì (o in un sqlite suo), non in un JSON con
  `readCache` + `writeCache`: su 954 MB di RAM quel giro ferma il server;
- una migrazione si conferma solo se la riesportazione è identica all'originale;
  se non torna il database resta CHIUSO (rotte 500, niente archivio vuoto al
  posto di uno pieno) e il JSON resta dov'è;
- il **censimento aziende** gira in un processo figlio
  (`companyCensusProcess.js`): non rimetterlo nel server, la memoria che prende
  non la restituisce.

⚠️ **L'input tRPC NON va incapsulato in `{"json": ...}`.** Le procedure
vogliono l'oggetto nudo (`?input={"transactionType":"...","limit":50}`).
Col wrapper superjson la richiesta riesce lo stesso ma **i filtri vengono
ignorati in silenzio**: `transaction.getPaginatedTransactions` risponde 200
con il flusso globale delle ultime transazioni invece che con quelle
filtrate, e il sintomo si legge come "l'endpoint non sa filtrare" — falso,
e porta a progettare intorno a un limite che non esiste.

⚠️ **Dalla v0.28.3 (2026-11-16) `ranking.getRanking` risponde con i PRIMI
100**, non più con la classifica intera (`count` dice ancora ~21.000): niente
errore, una classifica corta che sembra buona. L'intera si sfoglia con
`ranking.getRankingPage {rankingType, limit ≤ 50, cursor}`, ~300-430 pagine:
la tiene in memoria `server/fullRanking.js` (con la chiave) e la serve
`/ranking-full?type=`. Ci passano tornei, ricchezza per categoria, la
fotografia notturna di plusApi (loopback, con ripiego a pagine su api6) e le
classifiche di Giocatori (senza server: i 100, dichiarati). Le fotografie dei
tornei del 16-17 novembre da 100 righe si saltano (`MIN_SNAP_BYTES`).
Stessa release: tipo di unità (`type` = `stateArmy` con `sponsorCountry` /
`privateMercenary`, assente = paramilitare), Eserciti di Stato
(`muSponsorship.*`, `stateArmyExpense.getLedger`), leghe settimanali
(`muLeague.*`, `league.getUserLeague`) e fotografie quotidiane delle classifiche
(`rankingSnapshot.*`, dal 16 novembre) — tutte pubbliche, vedi `src/mu/muType.js`,
`src/nations/stateArmies.js`.

⚠️ **`rankings.countryBounty` NON è la spesa di una nazione.** Sembra la
risposta pronta (è già in `state.nazioniGlobal`, gratis) ma correla 0,87 col
danno totale e 0,11 con la ricchezza: è quanto i *cittadini* hanno incassato,
non quanto il governo ha pagato. La spesa vera si ricostruisce solo battaglia
per battaglia. Vedi il blocco in testa a `server/battleArchive.js`.

Le viste mappa storiche degradano ognuna a modo suo: "Regioni contese", se
`/region-history/contested` manca, si conta i passaggi di mano da sola nel
browser sugli eventi grezzi (~112 KB gzip, una volta per sessione), quindi
funziona comunque; "Guerra vs Eco" usa `/mu-playstyle-by-country`;
"Storico bellico" è l'unica che senza deploy resta vuota — il totale danno
per regione si calcola solo sulle battaglie del bootstrap, che stanno solo
sul VPS (`/region-history/war-intensity`), e la legenda lo dice in chiaro.
Anche la riga "danno di oggi" nella fascia di Alliance Overview dipende dal
server (`/daily-damage`, scatto alle 02:00 italiane): senza deploy
semplicemente non compare. Le ultime quattro categorie del ticker (guerre,
sworn enemy, popolazione, tesoro) arrivano da `/ticker`: senza server il
ticker resta alle sole battaglie ed elezioni, che sono fetch live.
