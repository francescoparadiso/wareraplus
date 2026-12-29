/* ══════════════════════════════════════════════════════════════
   WarEra+ — Registro delle novità (cosa si vede nel riquadro "Novità")
   ------------------------------------------------------------------
   È l'UNICO file da toccare a ogni aggiornamento: `whatsNew.js` mostra
   il riquadro a chi ha visto una versione precedente, una volta sola.

   ── COME SI AGGIUNGE UN AGGIORNAMENTO ──────────────────────────────
   In CIMA all'array (il più recente per primo) un oggetto:

       {
         id: '2026-11-20',            // data ISO; due nello stesso giorno: '2026-11-20b'
         title: { en: '…', it: '…' },
         items: [
           { tag: 'new',      en: '…', it: '…' },
           { tag: 'improved', en: '…', it: '…' },
           { tag: 'fix',      en: '…', it: '…' },
         ],
       }

   · `id` è anche quello che si ricorda nel browser di chi lo ha visto:
     si confronta come testo, quindi DEVE ordinarsi come le date e non
     va mai riusato né ritoccato dopo la pubblicazione (chi l'ha già
     visto non lo rivedrebbe; chi no, sì — e va bene).
   · `en` e `it` sono obbligatori. Le altre lingue (es, de, fr, nl, sv,
     pt, ar) sono facoltative: dove mancano si vede l'inglese, la stessa
     ricaduta degli altri dizionari del tool.
   · `tag`: 'new' (una cosa che prima non c'era), 'improved' (c'era e
     ora è meglio), 'fix' (non funzionava).
   · Scrivi cosa cambia PER CHI USA il tool, non per chi lo sviluppa:
     «il confronto si apre di nuovo», non «import mancante di tipAttr».

   Chi non ha mai aperto il tool non vede niente (vedi
   SHOW_TO_NEW_VISITORS in whatsNew.js), e chi salta più aggiornamenti
   ne vede fino a tre insieme, dal più recente.

   Per rivederlo a mano: aggiungi ?whatsnew=1 all'indirizzo.

   ── L'ARTICOLO DELLA VERSIONE ──────────────────────────────────────
   `ARTICLE` mette in cima al riquadro il link all'articolo, fino a
   `until` (di solito 24 ore dalla pubblicazione). In quella finestra il
   riquadro torna UNA volta anche a chi aveva già chiuso le novità: senza,
   chi è passato prima dell'articolo non lo saprebbe mai. Scaduto, sparisce
   da solo: non serve un altro deploy. `url` vuoto = spento.
   ══════════════════════════════════════════════════════════════ */

export const ARTICLE = {
  url: 'https://app.warera.io/article/6b313efe896098a6379ff8b2',      // https://app.warera.io/article/<id>
  until: '2026-12-28T17:50:00+01:00',    // ISO con fuso: '2026-12-28T18:00:00+01:00'
  title: 'WarEra+ v2.0 - A completely new look',
};

export const CHANGELOG = [
  {
    id: '2026-12-29',
    title: { en: 'Who paid for a battle', it: 'Chi ha pagato una battaglia' },
    items: [
      {
        tag: 'improved',
        en: 'Battle panel, nation by nation: “Paid” now includes the money each nation sent during the battle. For the nations fighting it, it is what came out of their own treasury: bounty plus contracts, minus the money received.',
        it: 'Pannello battaglia, nazione per nazione: in «Pagato» ora ci sono anche i soldi che ogni nazione ha mandato durante la battaglia. Per le nazioni che combattono è quanto è uscito dalle loro casse: taglia più contratti, meno i soldi ricevuti.',
      },
      {
        tag: 'fix',
        en: 'Politics: the list of nations no longer ends up under the tabs.',
        it: 'Politica: l’elenco delle nazioni non finisce più sotto le linguette.',
      },
    ],
  },
  {
    id: '2026-12-28',
    title: { en: 'Battle pace, and the light map', it: 'Il ritmo della battaglia e la mappa chiara' },
    items: [
      {
        tag: 'improved',
        en: 'Battle panel: the pace is back. Damage per minute for each side, who is widening the wall, who is coming back and how soon they would pass.',
        it: 'Pannello battaglia: è tornato il ritmo. Danno al minuto di ogni lato, chi sta allargando il muro, chi sta recuperando e fra quanto passerebbe avanti.',
      },
      {
        tag: 'improved',
        en: 'Battle panel: the wall percentages now show two decimals.',
        it: 'Pannello battaglia: le percentuali del muro ora hanno due decimali.',
      },
      {
        tag: 'improved',
        en: 'Light theme: nation names on the map are written in an antique italic.',
        it: 'Tema chiaro: i nomi delle nazioni sulla mappa sono scritti in un corsivo antico.',
      },
      {
        tag: 'new',
        en: 'News: the latest article by the creator of WarEra+ is always at the top.',
        it: 'News: in cima c’è sempre l’ultimo articolo di chi fa WarEra+.',
      },
    ],
  },
  {
    id: '2026-12-27',
    title: { en: 'WarEra+ 2.0', it: 'WarEra+ 2.0' },
    items: [
      {
        tag: 'new',
        en: 'A completely new look: map, nations, alliances, units, players, battles and economy, redesigned page by page. Political opens on who governs, with seven tabs and a redrawn Senate.',
        it: 'Una grafica completamente nuova: mappa, nazioni, alleanze, unità, giocatori, battaglie ed economia, ridisegnate pagina per pagina. Political si apre su chi governa, con sette schede e il Senato ridisegnato.',
      },
      {
        tag: 'new',
        en: 'News: a daily newspaper written from the game\'s data, everything players publish with filters and translation, and an editor for your own articles that drops in live data. Several people can write together in a newsroom.',
        it: 'News: un giornale quotidiano scritto dai dati del gioco, tutto ciò che pubblicano i giocatori con filtri e traduzione, e un editor per i tuoi articoli che inserisce dati veri. In una redazione si scrive in più persone.',
      },
      {
        tag: 'new',
        en: 'Battles on the map: press one and a panel shows the front hour by hour, the spending and who is fighting.',
        it: 'Battaglie sulla mappa: premine una e un pannello mostra il fronte ora per ora, le spese e chi combatte.',
      },
      {
        tag: 'new',
        en: 'Loot, in Battles: where an epic, a legendary or a mythic takes the least damage right now.',
        it: 'Bottino, in Battaglie: dove adesso basta meno danno per un epico, un leggendario o un mitico.',
      },
      {
        tag: 'new',
        en: 'Time machine: it now runs on the main map, without waiting, and has an Alliances view: the world by alliance on any past day.',
        it: 'Time machine: ora è sulla mappa principale, senza attese, e ha la vista Alleanze: il mondo per alleanza in qualunque giorno passato.',
      },
      {
        tag: 'improved',
        en: 'The map: names follow the shape of each territory (you can turn it off in Settings), one legend for every view, clearer side panels, and much less memory used.',
        it: 'La mappa: i nomi seguono la forma dei territori (si spegne da Impostazioni), una legenda sola per tutte le viste, pannelli laterali più chiari e molta meno memoria usata.',
      },
      {
        tag: 'improved',
        en: 'War and economy shares now count players from level 20 up; those still leveling are shown apart.',
        it: 'Le quote guerra ed economia ora contano i giocatori dal livello 20 in su; chi sta ancora crescendo è mostrato a parte.',
      },
      {
        tag: 'new',
        en: 'Hindi is the tenth language.',
        it: 'L\'hindi è la decima lingua.',
      },
    ],
  },
  {
    id: '2026-12-07',
    title: { en: 'Congress by party lists', it: 'Il congresso a liste di partito' },
    items: [
      {
        tag: 'new',
        en: 'Political: the congress is now elected by party lists, as in the game. A new "Lists and elected" panel shows, for each party, how many names it registered, its votes and share, its seats and the people elected. During candidacy and voting you see the lists and a seat projection.',
        it: 'Political: il congresso ora si elegge per liste di partito, come nel gioco. Un nuovo pannello «Liste ed eletti» mostra, per ogni partito, quanti nomi ha registrato, voti e percentuale, seggi e persone elette. Durante candidatura e voto si vedono le liste e una proiezione dei seggi.',
      },
      {
        tag: 'improved',
        en: 'The seat simulator now splits seats with D’Hondt, the method the game uses for lists. Parliament, Senate, history and the news tickers read the new congress correctly.',
        it: 'Il simulatore dei seggi ora li divide con D’Hondt, il metodo che il gioco usa per le liste. Parlamento, Senato, storico e ticker leggono correttamente il nuovo congresso.',
      },
    ],
  },
  {
    id: '2026-11-27',
    title: { en: 'Companies in each nation, and spheres back on the map', it: 'Aziende in ogni nazione, e le sfere tornano sulla mappa' },
    items: [
      {
        tag: 'new',
        en: 'Nation statistics: how many companies are in a nation, now and over the last 7, 30, 60 or 90 days, in the Economy tab. A filter splits them into active (at least one employee), inactive and disabled. "Companies" and "Active companies" are also on the nation page and in the 1 vs 2 comparison.',
        it: 'Statistiche nazioni: quante aziende ci sono in una nazione, adesso e negli ultimi 7, 30, 60 o 90 giorni, nella scheda Economia. Un filtro le divide in attive (almeno un dipendente), inattive e disabilitate. «Aziende» e «Aziende attive» ci sono anche nella scheda della nazione e nel confronto 1 vs 2.',
      },
      {
        tag: 'improved',
        en: 'Employee happiness: the chart now has the same 7 / 30 / 60 / 90 day choice as the companies chart.',
        it: 'Felicità dei dipendenti: il grafico ha ora la stessa scelta 7 / 30 / 60 / 90 giorni del grafico delle aziende.',
      },
      {
        tag: 'fix',
        en: 'Spheres of influence: the map was staying grey instead of colouring each sphere, especially on mobile or when the tool opened straight on that view. It colours again.',
        it: 'Sfere d\'influenza: la mappa restava grigia invece di colorare ogni sfera, soprattutto su mobile o aprendo il tool direttamente su quella vista. Ora si colora di nuovo.',
      },
    ],
  },
  {
    id: '2026-11-26',
    title: { en: 'Alliances in Wars, war accounts and links', it: 'Alleanze nelle Guerre, conti di guerra e link' },
    items: [
      {
        tag: 'new',
        en: 'Battles: Wars and the battle archive can now be grouped by alliance — battles won and lost, damage dealt and taken, bounties and contracts, the fronts against each other alliance, the member nations and their wars. Each battle counts for the alliance its nations were in on that day. Every war also gets its own table by alliance.',
        it: 'Battaglie: Guerre e archivio battaglie si possono raggruppare per alleanza — battaglie vinte e perse, danno fatto e subito, taglie e contratti, i fronti contro ogni altra alleanza, le nazioni membre e le loro guerre. Ogni battaglia conta per l\'alleanza di cui le sue nazioni erano membri quel giorno. Anche ogni guerra ha la sua tabella per alleanza.',
      },
      {
        tag: 'new',
        en: 'War expenses: a new "Accounts" column set puts spending next to the treasury (now, change over the period, spending as a share of it) and the citizens\' money and wealth. A nation or alliance page adds day-by-day charts of the treasury with war spending, and of citizens\' money with what their units earned from contracts.',
        it: 'Spese di guerra: le nuove colonne "Conti" mettono la spesa accanto al tesoro (adesso, quanto è cambiato nel periodo, quanto pesa la spesa) e ai soldi e alla ricchezza dei cittadini. La pagina di una nazione o alleanza aggiunge i grafici giorno per giorno del tesoro con la spesa di guerra, e dei soldi dei cittadini con quanto le unità hanno incassato dai contratti.',
      },
      {
        tag: 'improved',
        en: 'Battles: every battle that belongs to a war links straight to it, and the address follows what you are looking at (tab, war, alliance, nation, period), so any view can be shared. A "Copy link" button sits on wars, battles and expense pages.',
        it: 'Battaglie: ogni battaglia che fa parte di una guerra porta un link diretto alla guerra, e l\'indirizzo segue quello che stai guardando (scheda, guerra, alleanza, nazione, periodo), quindi ogni vista si può condividere. Su guerre, battaglie e pagine delle spese c\'è il bottone "Copia link".',
      },
      {
        tag: 'new',
        en: 'Wealth over time: treasury history on alliance pages and in Faction 1 vs 2, wealth in the 1 vs 2 between nations, and citizens\' wealth over time for alliances and in a nation\'s Economy tab.',
        it: 'Ricchezza nel tempo: storico del tesoro nella pagina alleanza e nel Fazione 1 vs 2, ricchezza nel 1 vs 2 fra nazioni, e ricchezza dei cittadini nel tempo per le alleanze e nella scheda Economia di una nazione.',
      },
      {
        tag: 'new',
        en: 'Nation statistics: active population over time (world and nation by nation) and employee happiness. The Citizens list now shows the whole nation, not just the first 1,000. Crafting: price history of each piece in three roll bands.',
        it: 'Statistiche nazioni: popolazione attiva nel tempo (mondo e nazione per nazione) e felicità dei dipendenti. L\'elenco Cittadini mostra tutta la nazione, non più i primi 1.000. Crafting: prezzi nel tempo di ogni pezzo in tre fasce di tiro.',
      },
      {
        tag: 'improved',
        en: 'Tournaments: team strength is now the damage a roster can deal in 12 hours from its players\' health, hunger and stats at the tournament\'s rarity cap — it predicts results better than last week\'s damage. All charts now show a cursor line with a dot on each line where you point.',
        it: 'Tornei: la forza di una squadra è ora il danno che la rosa può fare in 12 ore con vita, fame e statistiche dei giocatori al tetto di rarità del torneo — prevede i risultati meglio del danno della settimana. Tutti i grafici mostrano una linea-cursore con un punto su ogni linea dove punti.',
      },
    ],
  },
  {
    id: '2026-11-19',
    title: { en: 'Battle figures by nation, fixed', it: 'Numeri per nazione delle battaglie, corretti' },
    items: [
      {
        tag: 'fix',
        en: 'Battle details and battle spending on the map: in some battles the game\'s ranking by nation leaves out the citizens of whole nations (in Lebanon–Syria, a third of the Syrian side\'s damage). The figures are now completed from the player ranking, and the table says how much was added. The "of which contracts" column no longer exceeds what was earned.',
        it: 'Dettaglio battaglia e spese della battaglia sulla mappa: in alcune battaglie la classifica per nazione del gioco lascia fuori i cittadini di intere nazioni (in Libano–Siria, un terzo del danno del lato siriano). Ora i numeri si completano dalla classifica per giocatore, e la tabella dice quanto è stato aggiunto. La colonna "di cui contratti" non supera più l\'incassato.',
      },
    ],
  },
  {
    id: '2026-11-12',
    title: { en: 'Wars tab, agreements and battle costs', it: 'Scheda Guerre, accordi e costi delle battaglie' },
    items: [
      {
        tag: 'new',
        en: 'Battles: a new "Wars" tab groups the battles of each war and adds up what it cost: bounties, contracts, damage and battles won, nation by nation. Open a war to see its battles. It fills in over the first night after the update, because the archive has to learn which war each past battle belongs to.',
        it: 'Battaglie: una nuova scheda "Guerre" raggruppa le battaglie di ogni guerra e ne somma i costi: taglie, contratti, danno e battaglie vinte, nazione per nazione. Aprendo una guerra si vedono le sue battaglie. Si riempie nella prima notte dopo l\'aggiornamento, perché l\'archivio deve ricostruire a quale guerra appartiene ogni battaglia passata.',
      },
      {
        tag: 'fix',
        en: 'Battle details: the "of which contracts" column no longer exceeds what a nation earned. A contract goes to the citizenship of the unit\'s members, not to the nation the unit is registered in, and on a battle still running it shows what has been paid so far, not the agreed amount.',
        it: 'Dettaglio battaglia: la colonna "di cui contratti" non supera più quanto una nazione ha incassato. Un contratto va alla cittadinanza dei membri dell\'unità e non alla nazione in cui l\'unità è registrata, e su una battaglia in corso mostra quanto è stato pagato finora, non il pattuito.',
      },
      {
        tag: 'new',
        en: 'Agreements: the check now looks at national orders too. For each battle it shows whether a nation gave an order against the other party, whether it was later removed, and flags damage that came with no order, which probably wasn\'t intended. Orders are recorded from 12 November: the game throws them away once a battle ends, so older battles show "n/a".',
        it: 'Accordi: il controllo guarda anche gli ordini nazionali. Per ogni battaglia dice se una nazione ha dato un ordine contro l\'altra parte, se è stato tolto dopo, e segnala il danno arrivato senza nessun ordine, che probabilmente non era voluto. Gli ordini si registrano dal 12 novembre: il gioco li butta a battaglia finita, quindi per le battaglie prima c\'è scritto "n/d".',
      },
      {
        tag: 'improved',
        en: 'Agreements: the check reads the full battle rankings, not just the top 100, and uses each player\'s nationality on the day of the battle (from the migration archive, which starts on 12 October). Every battle also says whether its region is a core one or an occupied one.',
        it: 'Accordi: il controllo legge le classifiche delle battaglie per intero, non solo i primi 100, e usa la nazionalità che ogni giocatore aveva il giorno della battaglia (dall\'archivio delle migrazioni, che parte dal 12 ottobre). Ogni battaglia dice anche se la regione è core o occupata.',
      },
      {
        tag: 'improved',
        en: 'Spheres of influence: the hand-made list is gone, it was no longer reliable. The map now shows only what the proxy radar detects from public data, each with its confidence.',
        it: 'Sfere d\'influenza: la lista fatta a mano non c\'è più, non era più affidabile. La mappa mostra solo ciò che il radar dei proxy rileva dai dati pubblici, ognuno con la sua sicurezza.',
      },
    ],
  },
  {
    id: '2026-11-11',
    title: { en: 'Crafting, cases and purchasing power', it: 'Crafting, casse e potere d\'acquisto' },
    items: [
      {
        tag: 'new',
        en: 'Economy has a new "Crafting" tab: for every rarity it shows what a random craft costs, what it is worth on average, the chance of profit and the value of each piece, measured on real market sales. It also tells you whether a case is worth opening or better sold closed. You set your own market tax.',
        it: 'Economia ha una nuova scheda "Crafting": per ogni rarità mostra quanto costa un craft casuale, quanto vale in media, la probabilità di profitto e il valore di ogni pezzo, misurato su vendite vere del mercato. Dice anche se una cassa conviene aprirla o venderla chiusa. La tassa di mercato la imposti tu.',
      },
      {
        tag: 'new',
        en: 'Players → Wealth has a "Purchasing power" view: your wealth without companies, divided by the price of pills, food and ammo, so you can tell whether it is falling because you spend more or because prices and your gear lost value.',
        it: 'Giocatori → Ricchezza ha la vista "Potere d\'acquisto": la ricchezza senza aziende, divisa per il prezzo di pillole, cibo e proiettili, per capire se cala perché spendi di più o perché prezzi ed equipaggiamento hanno perso valore.',
      },
      {
        tag: 'improved',
        en: 'Agreements: each pact now says whether it covers only the nations\' original regions or also the ones they occupy.',
        it: 'Accordi: ogni patto ora dice se copre solo le regioni originali delle nazioni o anche quelle che hanno occupato.',
      },
    ],
  },
  {
    id: '2026-11-08e',
    title: { en: 'Alliance logos', it: 'Loghi delle alleanze' },
    items: [
      {
        tag: 'improved',
        en: 'Alliance statistics show each alliance\'s logo in Faction 1 vs 2 and on its page, and every alliance bonus now says what it does.',
        it: 'Statistiche alleanze mostrano il logo di ogni alleanza in Fazione 1 vs 2 e nella sua pagina, e ogni bonus d\'alleanza ora spiega cosa fa.',
      },
    ],
  },
  {
    id: '2026-11-08d',
    title: { en: 'Alliance bonuses', it: 'Bonus d\'alleanza' },
    items: [
      {
        tag: 'new',
        en: 'Alliance statistics: each alliance page has an "Alliance bonuses" section with the damage bonus and the six strategic resources (level, skill bonus for every citizen, copies missing for the next level, which nations hold them). Faction 1 vs 2 compares these bonuses too.',
        it: 'Statistiche alleanze: la pagina di ogni alleanza ha la sezione "Bonus d\'alleanza" col bonus danno e le sei risorse strategiche (livello, bonus di abilità per ogni cittadino, copie che mancano al livello dopo, quali nazioni le portano). Anche Fazione 1 vs 2 confronta questi bonus.',
      },
    ],
  },
  {
    id: '2026-11-08c',
    title: { en: 'Governments of past terms', it: 'I governi dei mandati passati' },
    items: [
      {
        tag: 'new',
        en: 'Opening an older presidential election in Political now shows the government of that term, with the parties its members belonged to at the time (the archive starts on 29 September 2026).',
        it: 'Aprendo una presidenziale vecchia in Political ora si vede il governo di quel mandato, coi partiti di cui i membri facevano parte allora (l\'archivio parte dal 29 settembre 2026).',
      },
    ],
  },
  {
    id: '2026-11-08b',
    title: { en: 'Presidential results and governments, redesigned', it: 'Risultati presidenziali e governi, rifatti' },
    items: [
      {
        tag: 'improved',
        en: 'Presidential results in Political: the winner with their party, one vote-share bar with the 50% line, the margin in plain words, party colours for every candidate, and a comparison with the previous presidential (turnout, outgoing president, party). The past winners are listed again.',
        it: 'Risultati presidenziali in Political: il vincitore col suo partito, una barra unica delle quote con la linea del 50%, il margine detto in chiaro, i colori dei partiti per ogni candidato e il confronto con le presidenziali precedenti (affluenza, presidente uscente, partito). Torna l\'elenco dei vincitori passati.',
      },
      {
        tag: 'improved',
        en: 'The current government shows president and vice president in front, the government split by party, and every minister with their portfolio, party, days in office and in-game powers.',
        it: 'Il governo in carica mostra in evidenza presidente e vice, il governo diviso per partito, e ogni ministro col suo portafoglio, partito, giorni in carica e poteri di gioco.',
      },
      {
        tag: 'fix',
        en: 'With many ministers the Senate government box no longer covers the seats: extra ministers show as faces, with "All" to open the full list.',
        it: 'Con molti ministri il riquadro del governo nel Senato non copre più i seggi: i ministri in più compaiono come facce, e "Tutti" apre l\'elenco completo.',
      },
    ],
  },
  {
    id: '2026-11-08',
    title: { en: 'Ready for the 7 November game update', it: 'Pronto per l\'aggiornamento del gioco del 7 novembre' },
    items: [
      {
        tag: 'new',
        en: 'Nation panel: a Strategic resources section shows the skill bonuses every citizen gets, shared across the alliance, with the level of each resource and how many copies are missing for the next one.',
        it: 'Pannello nazione: la sezione Risorse strategiche mostra i bonus di abilità che prende ogni cittadino, condivisi nell\'alleanza, col livello di ogni risorsa e quante copie mancano al successivo.',
      },
      {
        tag: 'improved',
        en: 'Governments show every minister (up to 20), with the titles the president gave them, in the nation panel, Political and the player profile.',
        it: 'I governi mostrano tutti i ministri (fino a 20), coi titoli dati dal presidente, nel pannello nazione, in Political e nel profilo del giocatore.',
      },
      {
        tag: 'improved',
        en: 'Income by government type follows the new rules: Plutocracy doubles wage and manager taxes, and Nationalist and Mercenary State are gone. Party pages show the favourite government type.',
        it: 'Le entrate per tipo di governo seguono le regole nuove: la Plutocrazia raddoppia le tasse su salari e manager, e Stato nazionalista e Stato mercenario non ci sono più. Le pagine dei partiti mostrano il tipo di governo preferito.',
      },
      {
        tag: 'fix',
        en: 'War/eco playstyle, attack and critical columns, health and food bars and player skills are back: the game stopped sending them where the tool read them.',
        it: 'Tornano lo stile di gioco guerra/eco, le colonne attacco e critico, le barre di vita e cibo e le abilità dei giocatori: il gioco aveva smesso di mandarli dove il tool li leggeva.',
      },
    ],
  },
  {
    id: '2026-11-06',
    title: { en: 'Map fix', it: 'Correzione della mappa' },
    items: [
      {
        tag: 'fix',
        en: 'Clicking a battle on the map opens it again, even right after moving or zooming the map, instead of selecting the nation underneath.',
        it: 'Cliccare una battaglia sulla mappa la apre di nuovo, anche subito dopo aver spostato o zoomato la mappa, invece di selezionare la nazione sotto.',
      },
    ],
  },
  {
    id: '2026-11-04',
    title: { en: 'November 2026 update', it: 'Aggiornamento di novembre 2026' },
    items: [
      {
        tag: 'new',
        en: 'New "Money" tab in Economy: how many coins sit in player wallets, nation treasuries and buy orders, broken down by nation and military unit.',
        it: 'Nuova scheda "Soldi" in Economia: quante monete ci sono nei portafogli dei giocatori, nei tesori delle nazioni e negli ordini d\'acquisto, divise per nazione e per unità militare.',
      },
      {
        tag: 'new',
        en: 'A player\'s wealth is now split into Companies, Equipment, Weapons, Items and Money. Pick which categories to show and follow them day by day (the history starts today).',
        it: 'La ricchezza di un giocatore ora è divisa in Aziende, Equipaggiamento, Armi, Oggetti e Soldi. Scegli quali categorie mostrare e seguile giorno per giorno (lo storico parte da oggi).',
      },
      {
        tag: 'improved',
        en: 'Player search shows the results while you type, in all three search boxes.',
        it: 'La ricerca dei giocatori mostra i risultati mentre scrivi, in tutte e tre le caselle di ricerca.',
      },
      {
        tag: 'improved',
        en: 'Charts that follow a single value over time (prices, wealth, money) are green where it rises and red where it falls.',
        it: 'I grafici che seguono un solo valore nel tempo (prezzi, ricchezza, soldi) sono verdi dove sale e rossi dove scende.',
      },
      {
        tag: 'fix',
        en: 'The 1 vs 1 player comparison opens again, from the button and from shared links.',
        it: 'Il confronto 1 vs 1 fra giocatori si apre di nuovo, dal bottone e dai link condivisi.',
      },
    ],
  },
  {
    id: '2026-10-30',
    title: { en: 'Late October 2026', it: 'Fine ottobre 2026' },
    items: [
      {
        tag: 'new',
        en: 'Employees everywhere: company rosters in the Optimizer, a comparison with the world, and employees in the player profile.',
        it: 'Dipendenti ovunque: la rosa delle aziende nell\'Ottimizzatore, il confronto col mondo e i dipendenti nel profilo del giocatore.',
      },
      {
        tag: 'new',
        en: 'Military unit detail has a Pills section: who can take one, who is pilled and who is in debuff.',
        it: 'Il dettaglio delle unità ha una sezione Pillole: chi può pillare, chi è pillato e chi è in debuff.',
      },
      {
        tag: 'new',
        en: 'Alliance statistics have a detail page with a war/eco chart, and nations show war/eco players over time.',
        it: 'Le statistiche delle alleanze hanno una pagina di dettaglio con il grafico guerra/eco, e le nazioni mostrano i giocatori guerra/eco nel tempo.',
      },
      {
        tag: 'improved',
        en: 'Prices are their own tab again, and the Wealth tab moved into Players.',
        it: 'I Prezzi tornano scheda a sé, e la scheda Ricchezza è passata in Giocatori.',
      },
      {
        tag: 'improved',
        en: '"My character" can be linked from Favourites and follows you everywhere.',
        it: '"Il mio personaggio" si collega dai Preferiti e ti segue ovunque.',
      },
    ],
  },
];
