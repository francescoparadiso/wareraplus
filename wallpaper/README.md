# Sfondo WarEra+ per Wallpaper Engine

Questa cartella è lo sfondo che si pubblica sullo Steam Workshop. **Non
contiene il tool**: `index.html` porta la pagina dello sfondo sul sito con
`?wallpaper=1`, quindi ogni deploy del sito aggiorna anche lo sfondo e la
cartella si ripubblica solo se cambiano le proprietà (`project.json`) o
l'involucro stesso.

## ⚠️ Dal 2026-12-11 Wallpaper Engine blocca ogni navigazione

Dopo l'aggiornamento di Wallpaper Engine (libcef del 10 dicembre) **qualunque
navigazione della pagina dello sfondo verso un altro indirizzo finisce in
`net::ERR_ABORTED`**: `location.replace`, `location.href`, `Page.navigate` dal
debugger, anche verso `example.com` o un altro file locale. Solo
`location.reload()` della stessa pagina passa. Il vecchio involucro, che
navigava verso il sito, restava quindi su "Loading…" per sempre.

Ora `index.html` scarica l'HTML del sito, mette `<base href>` sul sito e lo
**scrive nella propria pagina** (`document.write`): script e risorse si
caricano dal sito, la pagina resta un `file://`. Conseguenze, già gestite:

- `location` è un `file://` senza query e `replaceState` non la può cambiare:
  query, frammento (chiave API) e indirizzo del sito passano al sito in
  `window.__WP_SEARCH__` / `__WP_HASH__` / `__WP_SITE__`
  (`src/shared/wallpaper.js`: `PAGE_SEARCH`, `PAGE_HASH`, `SITE_ORIGIN`);
- il cambio di **Versione** (live/dev) dalle proprietà ricarica la pagina
  locale: all'avvio Wallpaper Engine rimanda tutte le proprietà e l'involucro
  scarica il sito del canale giusto;
- il service worker non c'è (impossibile su file://), come già voluto;
- l'HTML scaricato ha un tempo massimo di 20 s e si ritenta ogni 15 s.

**Si ripubblica sul Workshop**: l'involucro è nella cartella dello sfondo,
non sul sito. Il sito (live) deve avere prima le modifiche di
`src/shared/wallpaper.js` e `index.html`, altrimenti non riconosce
`__WP_SEARCH__` e si mostra come sito normale.

## Due crash del browser di Wallpaper Engine (CEF 146)

Trovati il 2026-10-12 col debugger remoto, entrambi riprodotti con pagine
di poche righe — sono di Wallpaper Engine, non del sito:

- **qualunque iframe di un altro sito** va in crash appena arriva la
  risposta (anche `example.com`). Per questo l'involucro NON usa un
  iframe: fa `location.replace` verso il sito, e da lì Wallpaper Engine
  manda le proprietà direttamente alla pagina del sito (verificato: le
  modifiche dal pannello arrivano dal vivo, senza ricaricare);
- **un `<select>` nativo con un antenato `position: fixed/absolute`**
  manda in crash l'intera pagina, anche se aggiunto dopo da JS; con
  `display: none` no. Con `?wallpaper=1` i `<select>` non si disegnano
  (regola in linea in testa a `index.html` del sito). Se un giorno serve
  un menù a tendina nello sfondo, va fatto senza `<select>` nativo.

Nel crash il log di Chromium (`ui\wpcache\monitor*\base\chrome_debug.log`)
dice solo `FATAL … welibs\cef_7680 … Check failed: ptr_`.

## Debug dentro Wallpaper Engine

Impostazioni → Sviluppatori → *Linea di comando CEF*:
`--remote-debugging-port=9222`, poi riavviare Wallpaper Engine. Da lì
`http://127.0.0.1:9222/json/list` elenca le pagine e ci si collega col
protocollo DevTools (console, rete, screenshot con
`Page.captureScreenshot`). **Togliere la riga a fine prove.**

Cosa fa il sito in modalità sfondo: testata di `src/app/wallpaperMode.js`.
La cartella non entra nella build di Vite né nel deploy Vercel.

## File

- `index.html` — l'involucro: aspetta la prima chiamata di Wallpaper
  Engine (tutte le proprietà) e la rete, poi scrive nella pagina l'HTML del
  sito con le proprietà in `__WP_SEARCH__` e la chiave API in `__WP_HASH__`.
- `project.json` — titolo, descrizione, proprietà (con le etichette in
  inglese e italiano, le altre lingue di Wallpaper Engine ricadono
  sull'inglese).
- `preview.jpg` / `preview.gif` — **da aggiungere** prima di pubblicare
  (vedi sotto), e da dichiarare in `project.json` con `"preview"`.

## Provarlo nel browser

Con `npm run dev` attivo, Vite serve anche questa cartella:

```
http://localhost:5173/wallpaper/index.html?site=http://localhost:5173
```

`?site=` accetta solo `localhost`/`127.0.0.1` e Wallpaper Engine non lo
passa mai. Le proprietà si simulano dalla console:

```js
wallpaperPropertyListener.applyUserProperties({ view: { value: 'weeklyDamage' }, theme: { value: 'light' } });
wallpaperPropertyListener.setPaused(true);
```

## Provarlo in Wallpaper Engine

1. Copia la cartella in
   `…\steamapps\common\wallpaper_engine\projects\myprojects\wareraplus\`
   (oppure: editor → *Open wallpaper* → *Open from file* → `project.json`).
2. Le modifiche lato sito che non sono ancora su `main` si vedono mettendo
   la proprietà **Versione** su *Anteprima (dev)*: carica
   `wareraplus-dev.vercel.app`.
3. Da verificare la prima volta, perché dipendono da Wallpaper Engine e
   non dal codice:
   - che il link "Apri WarEra+ nel browser" si apra nel browser predefinito;
   - che le etichette delle proprietà compaiano tradotte (blocco
     `localization` di `project.json`) e che "Minuti per vista" compaia
     solo con la rotazione accesa (`condition`);
   - che i clic arrivino alla mappa (Wallpaper Engine → Impostazioni →
     *Input mouse* attivo).

## Proprietà aggiunte il 2026-12-27

"Nomi delle nazioni" (`nationnames`), "Nomi stirati sul territorio" (`stretchnames`) e la
vista "Bonus battaglia" (che si sceglie ma non entra nella rotazione: senza una battaglia
cliccata la mappa resta grigia). Sono proprietà nuove, quindi **lo sfondo va
ripubblicato sul Workshop**, dopo che il sito live le conosce.

## Pubblicare

1. Apri il progetto nell'editor di Wallpaper Engine.
2. Anteprima: una gif o un jpg quadrato (es. 512×512) della mappa con le
   battaglie accese. Mettila in questa cartella e aggiungi
   `"preview": "preview.gif"` a `project.json`.
3. *Share wallpaper on Workshop*: titolo, descrizione, tag (Type: Web),
   classificazione *Everyone*, visibilità (prima *Private* o *Friends
   only* per una prova). Al primo invio Steam chiede di accettare
   l'accordo del Workshop.
4. Dopo la prima pubblicazione l'editor scrive in `project.json` il
   `workshopid`: **va committato**, è quello che serve per aggiornare lo
   stesso elemento e per il contatore delle installazioni sul sito.

## Cose da sapere

- **Prima di pubblicare lo sfondo sul live** la modalità `?wallpaper=1`
  deve essere arrivata su `main`: lo sfondo carica
  `wareraplus.vercel.app`, e senza il codice nuovo il sito normale
  andrebbe in crash sul primo `<select>`.
- **La chiave API** dell'utente passa nel frammento `#k=…` (mai inviato a
  un server), il sito la toglie dall'URL appena letta e la tiene in
  memoria. WarEra NON
  rifiuta una chiave sbagliata sulle procedure pubbliche (risponde 200
  come a un anonimo): la si verifica con una procedura protetta, vedi
  `src/shared/trpcProxy.js`.
- **Contatori**: con `?wallpaper=1` il sito non conta visite, non manda
  il battito degli "online" e non carica gli analytics. Un contatore
  dedicato agli sfondi è un passo successivo.
