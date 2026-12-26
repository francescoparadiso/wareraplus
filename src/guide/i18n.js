/* ══════════════════════════════════════════════════════════════
   WarEra+ — Guida "Come si usa": tutti i testi
   ------------------------------------------------------------------
   Dizionario LOCALE come per le barre menù (desktopMenuBar.js: MB_DICT),
   src/mu/i18n.js e src/app/newsView.js: le stringhe sono solo di questa
   vista e tenerle qui la lascia autonoma. Da fuori serve solo getLang().

   STRUTTURA. Una voce per sezione dell'app, nello stesso ordine in cui
   le sezioni compaiono nei menù. `t` è il titolo della scheda, `b` sono
   i punti (sempre TRE, la griglia è costruita su questo numero).

   SE AGGIUNGI UNA SEZIONE ALL'APP: aggiungi la chiave in SECTIONS
   (src/guide/main.js, con la sua icona) e la voce corrispondente in
   TUTTE e dieci le lingue qui sotto. Una lingua che non ha la chiave
   ricade sull'inglese scheda per scheda, quindi una dimenticanza non
   rompe la vista — ma si vede.
   ══════════════════════════════════════════════════════════════ */

export const GUIDE_DICT = {
  en: {
    title: "How to use WarEra+",
    intro: "WarEra+ puts the strategic map, the political side and the statistics of the game in one place. Here is what each section does.",
    tip: "Almost everything opens from the top bar: Map views changes the colouring, Insights holds the sections, Settings has theme and language. On mobile the same items live in the ☰ drawer.",
    sections: {
      map: {
        t: "The map",
        b: [
          "Click a nation to open its side panel. The Map views menu changes the colouring: Diplomacy, Alliances, Sphere of influence, Weekly damage, Population, Daily revenue, Contested regions, War history, War vs Eco.",
          "Entering a view the panel opens on its summary: the ranking of what you are looking at, and for the less obvious views what the colour is actually counting. On mobile it waits behind the “See details” tab.",
          "The Battles button shows and hides the active fronts, with markers and a heat map. Sea routes are ornamental — hover a moving ship to see what it is carrying.",
        ],
      },
      panel: {
        t: "Nation panel",
        b: [
          "Opens on click and only uses data already downloaded for the map: no extra waiting.",
          "Regions, alliances and NAPs, parliament hemicycle, government type and daily revenue, and the war/economy playstyle of the citizens.",
          "From a summary row you go down to a nation or an alliance, and back up with “← Overview”. Expand opens Politics; drag the panel edge to make it wider.",
        ],
      },
      politics: {
        t: "Politics",
        b: [
          "Presidential and congress elections, parties and senate for the chosen nation.",
          "Opens from the nation panel or from Insights → Politics; the selector at the top switches nation.",
          "Data goes through a dedicated proxy, so heavy moments in the game do not turn into failed requests.",
        ],
      },
      nations: {
        t: "Nation stats",
        b: [
          "Overview of every nation, with sortable columns.",
          "1 vs 2 puts two nations side by side on the same metrics.",
          "A nation card adds charts and the list of its citizens.",
        ],
      },
      alliances: {
        t: "Alliance stats",
        b: [
          "Leaderboards for the blocs: territory, damage, population, wealth.",
          "The band on top reports today's damage, taken once a day.",
          "From here you reach a single alliance and its members.",
        ],
      },
      mu: {
        t: "Military Units",
        b: [
          "Directory of every unit, sortable columns, with each unit’s rank coloured by tier.",
          "The Composition column says how many members come from each nation and marks the de facto unit of a country.",
          "A unit card shows six leaderboards, the composition by nationality and the member list.",
        ],
      },
      eco: {
        t: "Industrial Optimizer",
        b: [
          "What your employees really earn you, company by company: worth and cost of each point, daily margin and warning signs (losses, idle days, full storage).",
          "Suggests how to spread your economy skills: Companies, Energy, Production and Management.",
          "Employees themselves cannot be seen from outside the game (stats, traits, happiness): the view works on the production and wages the game measures, and says so instead of guessing.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Every story the ticker above the map only shows a sample of.",
          "Grouped by category: ongoing battles, elections, new wars, sworn enemies, world events.",
          "Internal search, and a count of what arrived since your last visit.",
        ],
      },
      timeMachine: {
        t: "Time machine",
        b: [
          "The slider at the bottom rewinds the map and shows who owned each region at that moment.",
          "The regional data shown is ownership only: a region's past population or development were never recorded, so showing them would be misleading.",
          "It runs on the main map: click a nation, or search for it, to follow it through time, with its wars, pacts and alliance of that day where they were recorded.",
        ],
      },
      tools: {
        t: "Other tools",
        b: [
          "Links to other sites built by the WarEra community, one card each with a line on what it does.",
          "They are third-party tools, not affiliated with WarEra+: they open in a new tab and have their own data and accounts.",
          "Useful for what WarEra+ does not cover, such as company analysis, combat optimizers or a card game.",
        ],
      },
      settings: {
        t: "Settings and shortcuts",
        b: [
          "Light theme (antique map) or dark theme, and ten languages.",
          "The search box finds nations, alliances and units; the star pins them to your favourites.",
          "Installs as an app and keeps working offline on the data already downloaded.",
        ],
      },
    },
  },

  it: {
    title: "Come si usa WarEra+",
    intro: "WarEra+ mette in un unico posto la mappa strategica, la politica e le statistiche del gioco. Ecco cosa fa ogni sezione.",
    tip: "Quasi tutto si apre dalla barra in alto: Viste mappa cambia la colorazione, Approfondimenti contiene le sezioni, Impostazioni tema e lingua. Su mobile le stesse voci stanno nel drawer ☰.",
    sections: {
      map: {
        t: "La mappa",
        b: [
          "Clicca una nazione per aprire il suo pannello laterale. Il menù Viste mappa cambia la colorazione: Diplomazia, Alleanze, Sfera d'influenza, Danni settimanali, Popolazione, Rendita giornaliera, Regioni contese, Storico bellico, Guerra vs Eco.",
          "Entrando in una vista il pannello si apre sul riepilogo: la classifica di quello che stai guardando e, per le viste meno ovvie, cosa sta contando davvero il colore. Su mobile aspetta dietro la linguetta “Vedi dettagli”.",
          "Il bottone Battaglie mostra e nasconde i fronti attivi, con marker e mappa di calore. Le rotte navali sono ornamentali — passa il mouse su una nave per sapere cosa trasporta.",
        ],
      },
      panel: {
        t: "Pannello nazione",
        b: [
          "Si apre al click e usa solo dati già scaricati per la mappa: nessuna attesa in più.",
          "Regioni, alleanze e NAP, emiciclo del parlamento, tipo di governo e rendita giornaliera, e stile di gioco (guerra/economia) dei cittadini.",
          "Da una riga del riepilogo scendi su una nazione o un'alleanza, e risali con “← Riepilogo”. Espandi apre Politica; trascina il bordo del pannello per allargarlo.",
        ],
      },
      politics: {
        t: "Politica",
        b: [
          "Elezioni presidenziali e del congresso, partiti e senato della nazione scelta.",
          "Si apre dal pannello nazione o da Approfondimenti → Politica; il selettore in alto cambia nazione.",
          "I dati passano da un proxy dedicato, così i momenti di carico del gioco non diventano richieste fallite.",
        ],
      },
      nations: {
        t: "Statistiche nazioni",
        b: [
          "Panoramica di tutte le nazioni, con colonne ordinabili.",
          "1 vs 2 mette due nazioni a confronto sulle stesse metriche.",
          "La scheda di una nazione aggiunge grafici e l'elenco dei suoi cittadini.",
        ],
      },
      alliances: {
        t: "Statistiche alleanze",
        b: [
          "Classifiche dei blocchi: territorio, danno, popolazione, ricchezza.",
          "La fascia in cima riporta il danno di oggi, rilevato una volta al giorno.",
          "Da qui si arriva alla singola alleanza e ai suoi membri.",
        ],
      },
      mu: {
        t: "Unità Militari",
        b: [
          "Elenco di tutte le unità, colonne ordinabili, posizione in classifica colorata per tier.",
          "La colonna Composizione dice quanti membri arrivano da ogni nazione e segnala l'unità de facto di un paese.",
          "La scheda di un'unità mostra sei classifiche, la composizione per nazionalità e i membri.",
        ],
      },
      eco: {
        t: "Ottimizzatore industriale",
        b: [
          "Quanto ti rendono davvero i dipendenti, azienda per azienda: valore e costo di ogni punto, margine al giorno e segnali d'allarme (perdite, giorni fermi, magazzino pieno).",
          "Suggerisce come distribuire le abilità economiche: Companies, Energy, Production e Management.",
          "I dipendenti non si vedono da fuori dal gioco (statistiche, tratti, felicità): la vista lavora sulla produzione e sui salari che il gioco misura, e lo dice invece di tirare a indovinare.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Tutte le notizie che il ticker sopra la mappa mostra solo a campione.",
          "Raggruppate per categoria: battaglie in corso, elezioni, nuove guerre, nemici giurati, eventi del mondo.",
          "Ricerca interna e conteggio di quello che è arrivato dall'ultima visita.",
        ],
      },
      timeMachine: {
        t: "Time machine",
        b: [
          "Lo slider in basso riavvolge la mappa e mostra chi possedeva ogni regione in quel momento.",
          "Delle regioni mostra solo il possesso: la loro popolazione e il loro sviluppo di allora non sono mai stati registrati, mostrarli sarebbe fuorviante.",
          "Gira sulla mappa principale: clicca una nazione, o cercala, per seguirla nel tempo, con guerre, patti e alleanza di quel giorno dove sono stati registrati.",
        ],
      },
      tools: {
        t: "Altri strumenti",
        b: [
          "Collegamenti ad altri siti costruiti dalla community di WarEra, una scheda per ciascuno con una riga su cosa fa.",
          "Sono strumenti di terzi, non affiliati a WarEra+: si aprono in una nuova scheda e hanno dati e account propri.",
          "Utili per quello che WarEra+ non copre, come l'analisi delle aziende, gli ottimizzatori di combattimento o un gioco di carte.",
        ],
      },
      settings: {
        t: "Impostazioni e scorciatoie",
        b: [
          "Tema chiaro (mappa antica) o scuro, e dieci lingue.",
          "La ricerca in alto trova nazioni, alleanze e unità; la stella le fissa fra i preferiti.",
          "Si installa come app e continua a funzionare offline sui dati già scaricati.",
        ],
      },
    },
  },

  es: {
    title: "Cómo se usa WarEra+",
    intro: "WarEra+ reúne en un solo sitio el mapa estratégico, la política y las estadísticas del juego. Esto es lo que hace cada sección.",
    tip: "Casi todo se abre desde la barra superior: Vistas cambia el coloreado, Análisis contiene las secciones, Ajustes el tema y el idioma. En móvil las mismas opciones están en el menú ☰.",
    sections: {
      map: {
        t: "El mapa",
        b: [
          "Haz clic en una nación para abrir su panel lateral. El menú Vistas cambia el coloreado: Diplomacia, Alianzas, Esfera de influencia, Daño semanal, Población, Ingresos diarios, Regiones disputadas, Histórico bélico, Guerra vs Eco.",
          "Al entrar en una vista el panel se abre en su resumen: la clasificación de lo que estás mirando y, en las vistas menos obvias, qué está contando el color. En móvil espera detrás de la pestaña “Ver detalles”.",
          "El botón Batallas muestra y oculta los frentes activos, con marcadores y mapa de calor. Las rutas marítimas son ornamentales — pasa el ratón sobre un barco para ver qué lleva.",
        ],
      },
      panel: {
        t: "Panel de nación",
        b: [
          "Se abre al hacer clic y solo usa datos ya descargados para el mapa: sin esperas extra.",
          "Regiones, alianzas y NAP, hemiciclo del parlamento, tipo de gobierno e ingresos diarios, y estilo de juego (guerra/economía) de los ciudadanos.",
          "Desde una fila del resumen bajas a una nación o una alianza, y vuelves con “← Resumen”. Expandir abre Política; arrastra el borde del panel para ensancharlo.",
        ],
      },
      politics: {
        t: "Política",
        b: [
          "Elecciones presidenciales y del congreso, partidos y senado de la nación elegida.",
          "Se abre desde el panel o desde Análisis → Política; el selector de arriba cambia de nación.",
          "Los datos pasan por un proxy propio, así los momentos de carga del juego no se convierten en peticiones fallidas.",
        ],
      },
      nations: {
        t: "Estadísticas de naciones",
        b: [
          "Panorámica de todas las naciones, con columnas ordenables.",
          "1 vs 2 compara dos naciones con las mismas métricas.",
          "La ficha de una nación añade gráficos y la lista de sus ciudadanos.",
        ],
      },
      alliances: {
        t: "Estadísticas de alianzas",
        b: [
          "Clasificaciones de los bloques: territorio, daño, población, riqueza.",
          "La franja superior indica el daño de hoy, tomado una vez al día.",
          "Desde aquí se llega a una alianza concreta y a sus miembros.",
        ],
      },
      mu: {
        t: "Unidades militares",
        b: [
          "Directorio de todas las unidades, columnas ordenables, puesto en la clasificación coloreado por nivel.",
          "La columna Composición dice cuántos miembros vienen de cada nación y marca la unidad de facto de un país.",
          "La ficha de una unidad muestra seis clasificaciones, la composición por nacionalidad y los miembros.",
        ],
      },
      eco: {
        t: "Optimizador industrial",
        b: [
          "Lo que tus empleados te rinden de verdad, empresa por empresa: valor y coste de cada punto, margen diario y señales de alerta (pérdidas, días parados, almacén lleno).",
          "Sugiere cómo repartir tus habilidades económicas: Companies, Energy, Production y Management.",
          "Los empleados no se ven desde fuera del juego (estadísticas, rasgos, felicidad): la vista trabaja con la producción y los salarios que mide el juego, y lo dice en lugar de adivinar.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Todas las noticias de las que el ticker sobre el mapa solo muestra una parte.",
          "Agrupadas por categoría: batallas en curso, elecciones, nuevas guerras, enemigos jurados, eventos del mundo.",
          "Búsqueda interna y recuento de lo llegado desde tu última visita.",
        ],
      },
      timeMachine: {
        t: "Time machine",
        b: [
          "El deslizador inferior rebobina el mapa y muestra quién poseía cada región en ese momento.",
          "De las regiones muestra solo la posesión: su población y su desarrollo de entonces nunca se registraron, mostrarlos sería engañoso.",
          "Funciona en el mapa principal: haz clic en una nación, o búscala, para seguirla en el tiempo, con las guerras, los pactos y la alianza de ese día cuando quedaron registrados.",
        ],
      },
      tools: {
        t: "Otras herramientas",
        b: [
          "Enlaces a otros sitios creados por la comunidad de WarEra, una tarjeta para cada uno con una línea sobre lo que hace.",
          "Son herramientas de terceros, no afiliadas a WarEra+: se abren en una pestaña nueva y tienen sus propios datos y cuentas.",
          "Útiles para lo que WarEra+ no cubre, como el análisis de empresas, los optimizadores de combate o un juego de cartas.",
        ],
      },
      settings: {
        t: "Ajustes y atajos",
        b: [
          "Tema claro (mapa antiguo) u oscuro, y diez idiomas.",
          "La búsqueda de arriba encuentra naciones, alianzas y unidades; la estrella las fija como favoritas.",
          "Se instala como aplicación y sigue funcionando sin conexión con los datos ya descargados.",
        ],
      },
    },
  },

  de: {
    title: "So benutzt du WarEra+",
    intro: "WarEra+ bringt die strategische Karte, die Politik und die Statistiken des Spiels an einen Ort. Das macht jeder Bereich.",
    tip: "Fast alles öffnet sich über die obere Leiste: Ansichten ändert die Einfärbung, Einblicke enthält die Bereiche, Einstellungen Thema und Sprache. Auf dem Handy stehen dieselben Punkte im ☰-Menü.",
    sections: {
      map: {
        t: "Die Karte",
        b: [
          "Klicke eine Nation an, um ihr Seitenpanel zu öffnen. Das Menü Ansichten ändert die Einfärbung: Diplomatie, Bündnisse, Sphäre, Wöchentlicher Schaden, Bevölkerung, Tageseinnahmen, Umkämpfte Regionen, Kriegsgeschichte, Krieg vs Eco.",
          "Beim Betreten einer Ansicht öffnet das Panel ihre Übersicht: die Rangliste dessen, was du siehst, und bei den weniger offensichtlichen Ansichten, was die Farbe wirklich zählt. Auf dem Handy wartet sie hinter dem Reiter „Details ansehen“.",
          "Die Schaltfläche Schlachten blendet die aktiven Fronten ein und aus, mit Markern und Heatmap. Seerouten sind Zierde — fahre über ein Schiff, um seine Ladung zu sehen.",
        ],
      },
      panel: {
        t: "Nationspanel",
        b: [
          "Öffnet sich per Klick und nutzt nur Daten, die für die Karte schon geladen sind: kein zusätzliches Warten.",
          "Regionen, Bündnisse und NAPs, Parlamentshalbkreis, Regierungsform und Tageseinnahmen sowie Spielstil (Krieg/Wirtschaft) der Bürger.",
          "Aus einer Übersichtszeile geht es hinunter zu einer Nation oder einem Bündnis und mit „← Übersicht“ wieder hinauf. Erweitern öffnet Politik; zieh den Panelrand, um es zu verbreitern.",
        ],
      },
      politics: {
        t: "Politik",
        b: [
          "Präsidenten- und Kongresswahlen, Parteien und Senat der gewählten Nation.",
          "Öffnet sich aus dem Panel oder über Einblicke → Politik; die Auswahl oben wechselt die Nation.",
          "Die Daten laufen über einen eigenen Proxy, damit Lastspitzen im Spiel nicht zu fehlgeschlagenen Anfragen werden.",
        ],
      },
      nations: {
        t: "Nationsstatistiken",
        b: [
          "Überblick über alle Nationen, mit sortierbaren Spalten.",
          "1 vs 2 stellt zwei Nationen mit denselben Kennzahlen gegenüber.",
          "Die Nationskarte ergänzt Diagramme und die Liste ihrer Bürger.",
        ],
      },
      alliances: {
        t: "Bündnisstatistiken",
        b: [
          "Ranglisten der Blöcke: Territorium, Schaden, Bevölkerung, Vermögen.",
          "Das Band oben zeigt den heutigen Schaden, einmal täglich erfasst.",
          "Von hier kommst du zu einem einzelnen Bündnis und seinen Mitgliedern.",
        ],
      },
      mu: {
        t: "Militäreinheiten",
        b: [
          "Verzeichnis aller Einheiten, sortierbare Spalten, Rangplatz nach Tier eingefärbt.",
          "Die Spalte Zusammensetzung nennt die Mitglieder je Nation und markiert die De-facto-Einheit eines Landes.",
          "Die Einheitenkarte zeigt sechs Ranglisten, die Zusammensetzung nach Nationalität und die Mitglieder.",
        ],
      },
      eco: {
        t: "Industrie-Optimierer",
        b: [
          "Was deine Angestellten dir wirklich bringen, Firma für Firma: Wert und Kosten jedes Punkts, Tagesmarge und Warnzeichen (Verluste, Stillstandstage, volles Lager).",
          "Schlägt vor, wie du deine Wirtschafts-Skills verteilst: Companies, Energy, Production und Management.",
          "Die Angestellten selbst sind von außerhalb des Spiels nicht sichtbar (Werte, Eigenschaften, Zufriedenheit): Die Ansicht arbeitet mit der Produktion und den Löhnen, die das Spiel misst, und sagt das, statt zu raten.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Alle Meldungen, von denen der Ticker über der Karte nur eine Auswahl zeigt.",
          "Nach Kategorie gruppiert: laufende Schlachten, Wahlen, neue Kriege, Erzfeinde, Weltgeschehen.",
          "Interne Suche und Zählung dessen, was seit deinem letzten Besuch dazugekommen ist.",
        ],
      },
      timeMachine: {
        t: "Zeitmaschine",
        b: [
          "Der Regler unten spult die Karte zurück und zeigt, wem jede Region damals gehörte.",
          "Bei Regionen nur der Besitz: ihre damalige Bevölkerung und Entwicklung wurden nie gespeichert, sie zu zeigen wäre irreführend.",
          "Läuft auf der Hauptkarte: Klicke auf eine Nation oder suche sie, um ihr durch die Zeit zu folgen, mit Kriegen, Pakten und Allianz jenes Tages, soweit aufgezeichnet.",
        ],
      },
      tools: {
        t: "Weitere Tools",
        b: [
          "Links zu anderen Seiten aus der WarEra-Community, eine Karte pro Seite mit einer Zeile dazu, was sie macht.",
          "Es sind Tools von Dritten, nicht mit WarEra+ verbunden: Sie öffnen sich in einem neuen Tab und haben eigene Daten und Konten.",
          "Nützlich für das, was WarEra+ nicht abdeckt, etwa Unternehmensanalyse, Kampfoptimierer oder ein Kartenspiel.",
        ],
      },
      settings: {
        t: "Einstellungen und Kniffe",
        b: [
          "Helles Thema (antike Karte) oder dunkles, und zehn Sprachen.",
          "Die Suche oben findet Nationen, Bündnisse und Einheiten; der Stern heftet sie an die Favoriten.",
          "Lässt sich als App installieren und funktioniert offline mit den bereits geladenen Daten weiter.",
        ],
      },
    },
  },

  fr: {
    title: "Comment utiliser WarEra+",
    intro: "WarEra+ réunit au même endroit la carte stratégique, la politique et les statistiques du jeu. Voici ce que fait chaque section.",
    tip: "Presque tout s'ouvre depuis la barre du haut : Vues change la coloration, Analyses contient les sections, Paramètres le thème et la langue. Sur mobile, les mêmes entrées sont dans le menu ☰.",
    sections: {
      map: {
        t: "La carte",
        b: [
          "Clique sur une nation pour ouvrir son panneau latéral. Le menu Vues change la coloration : Diplomatie, Alliances, Sphère d'influence, Dégâts hebdomadaires, Population, Revenu quotidien, Régions disputées, Historique de guerre, Guerre vs Éco.",
          "En entrant dans une vue, le panneau s'ouvre sur son résumé : le classement de ce que tu regardes et, pour les vues les moins évidentes, ce que la couleur compte vraiment. Sur mobile il attend derrière l'onglet « Voir les détails ».",
          "Le bouton Batailles affiche et masque les fronts actifs, avec marqueurs et carte de chaleur. Les routes maritimes sont ornementales — survole un navire pour voir sa cargaison.",
        ],
      },
      panel: {
        t: "Panneau nation",
        b: [
          "S'ouvre au clic et n'utilise que des données déjà téléchargées pour la carte : aucune attente en plus.",
          "Régions, alliances et NAP, hémicycle du parlement, type de gouvernement et revenu quotidien, et style de jeu (guerre/économie) des citoyens.",
          "Depuis une ligne du résumé tu descends sur une nation ou une alliance, et tu remontes avec « ← Vue d'ensemble ». Étendre ouvre Politique ; tire le bord du panneau pour l'élargir.",
        ],
      },
      politics: {
        t: "Politique",
        b: [
          "Élections présidentielles et du congrès, partis et sénat de la nation choisie.",
          "S'ouvre depuis le panneau ou via Analyses → Politique ; le sélecteur en haut change de nation.",
          "Les données passent par un proxy dédié, pour que les pics de charge du jeu ne deviennent pas des requêtes en échec.",
        ],
      },
      nations: {
        t: "Stats des nations",
        b: [
          "Vue d'ensemble de toutes les nations, colonnes triables.",
          "1 vs 2 compare deux nations sur les mêmes métriques.",
          "La fiche d'une nation ajoute des graphiques et la liste de ses citoyens.",
        ],
      },
      alliances: {
        t: "Stats des alliances",
        b: [
          "Classements des blocs : territoire, dégâts, population, richesse.",
          "Le bandeau du haut donne les dégâts du jour, relevés une fois par jour.",
          "De là, on atteint une alliance précise et ses membres.",
        ],
      },
      mu: {
        t: "Unités militaires",
        b: [
          "Annuaire de toutes les unités, colonnes triables, rang coloré par palier.",
          "La colonne Composition indique les membres par nation et signale l'unité de facto d'un pays.",
          "La fiche d'une unité montre six classements, la composition par nationalité et les membres.",
        ],
      },
      eco: {
        t: "Optimiseur industriel",
        b: [
          "Ce que tes employés te rapportent vraiment, entreprise par entreprise : valeur et coût de chaque point, marge par jour et signaux d'alerte (pertes, jours à l'arrêt, stock plein).",
          "Suggère comment répartir tes compétences économiques : Companies, Energy, Production et Management.",
          "Les employés eux-mêmes ne sont pas visibles hors du jeu (stats, traits, bonheur) : la vue travaille sur la production et les salaires que le jeu mesure, et le dit au lieu de deviner.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Toutes les nouvelles dont le bandeau au-dessus de la carte ne montre qu'un échantillon.",
          "Groupées par catégorie : batailles en cours, élections, nouvelles guerres, ennemis jurés, événements du monde.",
          "Recherche interne et décompte de ce qui est arrivé depuis votre dernière visite.",
        ],
      },
      timeMachine: {
        t: "Time machine",
        b: [
          "Le curseur du bas rembobine la carte et montre qui possédait chaque région à ce moment-là.",
          "Pour les régions, seulement la possession : leur population et leur développement d'alors n'ont jamais été enregistrés, les afficher serait trompeur.",
          "Tout se passe sur la carte principale : clique sur une nation, ou cherche-la, pour la suivre dans le temps, avec ses guerres, ses pactes et son alliance de ce jour-là quand ils ont été enregistrés.",
        ],
      },
      tools: {
        t: "Autres outils",
        b: [
          "Des liens vers d'autres sites créés par la communauté WarEra, une carte par site avec une ligne sur ce qu'il fait.",
          "Ce sont des outils tiers, non affiliés à WarEra+ : ils s'ouvrent dans un nouvel onglet et ont leurs propres données et comptes.",
          "Utiles pour ce que WarEra+ ne couvre pas, comme l'analyse des entreprises, les optimiseurs de combat ou un jeu de cartes.",
        ],
      },
      settings: {
        t: "Paramètres et raccourcis",
        b: [
          "Thème clair (carte ancienne) ou sombre, et dix langues.",
          "La recherche en haut trouve nations, alliances et unités ; l'étoile les épingle en favoris.",
          "S'installe comme une application et continue de fonctionner hors ligne sur les données déjà téléchargées.",
        ],
      },
    },
  },

  nl: {
    title: "Zo gebruik je WarEra+",
    intro: "WarEra+ brengt de strategische kaart, de politiek en de statistieken van het spel samen op één plek. Dit doet elke sectie.",
    tip: "Bijna alles opent vanuit de bovenbalk: Weergaven wijzigt de kleuring, Inzichten bevat de secties, Instellingen thema en taal. Op mobiel staan dezelfde items in het ☰-menu.",
    sections: {
      map: {
        t: "De kaart",
        b: [
          "Klik op een natie om haar zijpaneel te openen. Het menu Weergaven verandert de kleuring: Diplomatie, Bondgenootschappen, Invloedssfeer, Wekelijkse schade, Bevolking, Dagelijkse inkomsten, Betwiste regio’s, Oorlogsgeschiedenis, Oorlog vs Eco.",
          "Bij het openen van een weergave toont het paneel meteen het overzicht: de ranglijst van wat je bekijkt en, bij de minder voor de hand liggende weergaven, wat de kleur echt telt. Op mobiel wacht het achter het tabje “Bekijk details”.",
          "De knop Veldslagen toont en verbergt de actieve fronten, met markers en een heatmap. Zeeroutes zijn versiering — beweeg over een schip om de lading te zien.",
        ],
      },
      panel: {
        t: "Natiepaneel",
        b: [
          "Opent bij een klik en gebruikt alleen gegevens die al voor de kaart zijn opgehaald: geen extra wachttijd.",
          "Regio’s, allianties en NAP’s, halfrond van het parlement, regeringsvorm en dagelijkse inkomsten, en speelstijl (oorlog/economie) van de burgers.",
          "Vanuit een rij in het overzicht ga je naar een natie of alliantie, en met “← Overzicht” weer terug. Uitklappen opent Politiek; sleep de rand van het paneel om het breder te maken.",
        ],
      },
      politics: {
        t: "Politiek",
        b: [
          "Presidents- en congresverkiezingen, partijen en senaat van de gekozen natie.",
          "Opent vanuit het paneel of via Inzichten → Politiek; de keuzelijst bovenaan wisselt van natie.",
          "De data loopt via een eigen proxy, zodat drukke momenten in het spel geen mislukte verzoeken worden.",
        ],
      },
      nations: {
        t: "Natiestatistieken",
        b: [
          "Overzicht van alle naties, met sorteerbare kolommen.",
          "1 vs 2 zet twee naties naast elkaar op dezelfde maatstaven.",
          "De natiekaart voegt grafieken en de lijst met burgers toe.",
        ],
      },
      alliances: {
        t: "Alliantiestatistieken",
        b: [
          "Ranglijsten van de blokken: gebied, schade, bevolking, rijkdom.",
          "De band bovenaan toont de schade van vandaag, één keer per dag opgenomen.",
          "Van hieruit bereik je een afzonderlijk bondgenootschap en zijn leden.",
        ],
      },
      mu: {
        t: "Militaire eenheden",
        b: [
          "Overzicht van alle eenheden, sorteerbare kolommen, plaats in de ranglijst gekleurd per tier.",
          "De kolom Samenstelling toont de leden per natie en markeert de de facto eenheid van een land.",
          "De eenheidskaart toont zes ranglijsten, de samenstelling per nationaliteit en de leden.",
        ],
      },
      eco: {
        t: "Industriële optimizer",
        b: [
          "Wat je werknemers je echt opleveren, bedrijf per bedrijf: waarde en kosten van elk punt, marge per dag en waarschuwingen (verlies, stilstanddagen, volle opslag).",
          "Stelt voor hoe je je economische skills verdeelt: Companies, Energy, Production en Management.",
          "De werknemers zelf zijn van buiten het spel niet te zien (stats, eigenschappen, geluk): de weergave werkt met de productie en lonen die het spel meet, en zegt dat in plaats van te gokken.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Al het nieuws waarvan de ticker boven de kaart slechts een greep laat zien.",
          "Gegroepeerd per categorie: lopende veldslagen, verkiezingen, nieuwe oorlogen, aartsvijanden, wereldgebeurtenissen.",
          "Interne zoekfunctie en een telling van wat er sinds je laatste bezoek bij kwam.",
        ],
      },
      timeMachine: {
        t: "Tijdmachine",
        b: [
          "De schuif onderaan spoelt de kaart terug en toont wie elke regio toen bezat.",
          "Van regio's alleen het bezit: hun bevolking en ontwikkeling van toen zijn nooit vastgelegd, ze tonen zou misleiden.",
          "Werkt op de hoofdkaart: klik op een land, of zoek het, om het door de tijd te volgen, met de oorlogen, pacten en alliantie van die dag waar die zijn vastgelegd.",
        ],
      },
      tools: {
        t: "Andere tools",
        b: [
          "Links naar andere sites van de WarEra-community, één kaart per site met een regel over wat hij doet.",
          "Het zijn tools van derden, niet verbonden aan WarEra+: ze openen in een nieuw tabblad en hebben hun eigen gegevens en accounts.",
          "Handig voor wat WarEra+ niet dekt, zoals bedrijfsanalyse, gevechtsoptimizers of een kaartspel.",
        ],
      },
      settings: {
        t: "Instellingen en handigheidjes",
        b: [
          "Licht thema (antieke kaart) of donker, en tien talen.",
          "De zoekbalk vindt naties, bondgenootschappen en eenheden; de ster zet ze bij favorieten.",
          "Installeert als app en blijft offline werken op de al opgehaalde data.",
        ],
      },
    },
  },

  sv: {
    title: "Så använder du WarEra+",
    intro: "WarEra+ samlar den strategiska kartan, politiken och spelets statistik på ett ställe. Så här fungerar varje del.",
    tip: "Nästan allt öppnas från övre raden: Vyer byter färgläggning, Insikter innehåller sektionerna, Inställningar tema och språk. På mobil ligger samma poster i ☰-menyn.",
    sections: {
      map: {
        t: "Kartan",
        b: [
          "Klicka på en nation för att öppna dess sidopanel. Menyn Vyer byter färgläggning: Diplomati, Allianser, Sfär, Veckoskada, Befolkning, Daglig intäkt, Omstridda regioner, Krigshistorik, Krig vs Eco.",
          "När du går in i en vy öppnas panelen på dess översikt: rankningen för det du tittar på och, för de mindre självklara vyerna, vad färgen faktiskt räknar. På mobil väntar den bakom fliken ”Visa detaljer”.",
          "Knappen Strider visar och döljer de aktiva fronterna, med markörer och värmekarta. Sjörutter är dekoration — håll musen över ett fartyg för att se lasten.",
        ],
      },
      panel: {
        t: "Nationspanel",
        b: [
          "Öppnas vid klick och använder bara data som redan hämtats för kartan: ingen extra väntan.",
          "Regioner, allianser och NAP, parlamentets halvcirkel, regeringsform och daglig intäkt, och medborgarnas spelstil (krig/ekonomi).",
          "Från en rad i översikten går du ner till en nation eller allians, och tillbaka med ”← Översikt”. Expandera öppnar Politik; dra i panelkanten för att göra den bredare.",
        ],
      },
      politics: {
        t: "Politik",
        b: [
          "President- och kongressval, partier och senat för vald nation.",
          "Öppnas från panelen eller via Insikter → Politik; väljaren högst upp byter nation.",
          "Data går via en egen proxy, så tunga stunder i spelet inte blir misslyckade anrop.",
        ],
      },
      nations: {
        t: "Nationsstatistik",
        b: [
          "Överblick över alla nationer, med sorterbara kolumner.",
          "1 vs 2 ställer två nationer mot varandra på samma mått.",
          "Nationskortet lägger till diagram och listan över dess medborgare.",
        ],
      },
      alliances: {
        t: "Allianstatistik",
        b: [
          "Topplistor för blocken: territorium, skada, befolkning, förmögenhet.",
          "Bandet högst upp visar dagens skada, avläst en gång per dygn.",
          "Härifrån når du en enskild allians och dess medlemmar.",
        ],
      },
      mu: {
        t: "Militära enheter",
        b: [
          "Katalog över alla enheter, sorterbara kolumner, placeringen färgad per tier.",
          "Kolumnen Sammansättning visar medlemmar per nation och märker ut ett lands de facto-enhet.",
          "Enhetskortet visar sex topplistor, sammansättning per nationalitet och medlemmarna.",
        ],
      },
      eco: {
        t: "Industrioptimerare",
        b: [
          "Vad dina anställda verkligen ger dig, företag för företag: värde och kostnad per poäng, marginal per dag och varningssignaler (förlust, stillastående dagar, fullt lager).",
          "Föreslår hur du fördelar dina ekonomiska färdigheter: Companies, Energy, Production och Management.",
          "De anställda själva syns inte utanför spelet (värden, egenskaper, lycka): vyn arbetar med produktionen och lönerna som spelet mäter, och säger det i stället för att gissa.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Alla nyheter som tickern ovanför kartan bara visar ett urval av.",
          "Grupperade per kategori: pågående strider, val, nya krig, svurna fiender, världshändelser.",
          "Intern sökning och räkning av vad som kommit sedan ditt förra besök.",
        ],
      },
      timeMachine: {
        t: "Tidsmaskin",
        b: [
          "Reglaget längst ned spolar tillbaka kartan och visar vem som ägde varje region då.",
          "För regioner visas bara ägandet: deras dåtida befolkning och utveckling har aldrig sparats, att visa dem vore vilseledande.",
          "Körs på huvudkartan: klicka på en nation, eller sök efter den, för att följa den genom tiden, med den dagens krig, pakter och allians där de har sparats.",
        ],
      },
      tools: {
        t: "Andra verktyg",
        b: [
          "Länkar till andra sajter byggda av WarEra-communityn, ett kort per sajt med en rad om vad den gör.",
          "Det är verktyg från tredje part, inte knutna till WarEra+: de öppnas i en ny flik och har egna data och konton.",
          "Användbara för sådant som WarEra+ inte täcker, som företagsanalys, stridsoptimerare eller ett kortspel.",
        ],
      },
      settings: {
        t: "Inställningar och genvägar",
        b: [
          "Ljust tema (antik karta) eller mörkt, och tio språk.",
          "Sökrutan hittar nationer, allianser och enheter; stjärnan fäster dem som favoriter.",
          "Installeras som app och fortsätter fungera offline på redan hämtad data.",
        ],
      },
    },
  },

  pt: {
    title: "Como usar o WarEra+",
    intro: "O WarEra+ junta num só sítio o mapa estratégico, a política e as estatísticas do jogo. Eis o que faz cada secção.",
    tip: "Quase tudo abre a partir da barra de cima: Vistas muda a coloração, Análises contém as secções, Definições o tema e o idioma. No telemóvel as mesmas entradas estão no menu ☰.",
    sections: {
      map: {
        t: "O mapa",
        b: [
          "Clica numa nação para abrir o seu painel lateral. O menu Vistas muda a coloração: Diplomacia, Alianças, Esfera de influência, Dano semanal, População, Receita diária, Regiões disputadas, Histórico bélico, Guerra vs Eco.",
          "Ao entrar numa vista o painel abre no resumo: a classificação do que estás a ver e, nas vistas menos óbvias, o que a cor está mesmo a contar. No telemóvel espera atrás do separador “Ver detalhes”.",
          "O botão Batalhas mostra e esconde as frentes ativas, com marcadores e mapa de calor. As rotas marítimas são ornamentais — passa o rato sobre um navio para ver o que transporta.",
        ],
      },
      panel: {
        t: "Painel da nação",
        b: [
          "Abre ao clique e usa apenas dados já descarregados para o mapa: sem espera extra.",
          "Regiões, alianças e NAP, hemiciclo do parlamento, tipo de governo e receita diária, e estilo de jogo (guerra/economia) dos cidadãos.",
          "A partir de uma linha do resumo desces a uma nação ou aliança, e voltas com “← Resumo”. Expandir abre Política; arrasta a borda do painel para o alargar.",
        ],
      },
      politics: {
        t: "Política",
        b: [
          "Eleições presidenciais e do congresso, partidos e senado da nação escolhida.",
          "Abre a partir do painel ou em Análises → Política; o seletor no topo troca de nação.",
          "Os dados passam por um proxy dedicado, para que os picos de carga do jogo não virem pedidos falhados.",
        ],
      },
      nations: {
        t: "Estatísticas de nações",
        b: [
          "Panorâmica de todas as nações, com colunas ordenáveis.",
          "1 vs 2 compara duas nações nas mesmas métricas.",
          "A ficha de uma nação acrescenta gráficos e a lista dos seus cidadãos.",
        ],
      },
      alliances: {
        t: "Estatísticas de alianças",
        b: [
          "Classificações dos blocos: território, dano, população, riqueza.",
          "A faixa no topo indica o dano de hoje, recolhido uma vez por dia.",
          "Daqui chega-se a uma aliança concreta e aos seus membros.",
        ],
      },
      mu: {
        t: "Unidades militares",
        b: [
          "Diretório de todas as unidades, colunas ordenáveis, posição na classificação colorida por nível.",
          "A coluna Composição diz quantos membros vêm de cada nação e assinala a unidade de facto de um país.",
          "A ficha de uma unidade mostra seis classificações, a composição por nacionalidade e os membros.",
        ],
      },
      eco: {
        t: "Otimizador industrial",
        b: [
          "O que os teus empregados te rendem de verdade, empresa a empresa: valor e custo de cada ponto, margem diária e sinais de alerta (prejuízo, dias parados, armazém cheio).",
          "Sugere como distribuir as habilidades económicas: Companies, Energy, Production e Management.",
          "Os empregados não se veem de fora do jogo (estatísticas, traços, felicidade): a vista trabalha com a produção e os salários que o jogo mede, e di-lo em vez de adivinhar.",
        ],
      },
      news: {
        t: "News",
        b: [
          "Todas as notícias de que o ticker acima do mapa só mostra uma amostra.",
          "Agrupadas por categoria: batalhas em curso, eleições, novas guerras, inimigos jurados, eventos do mundo.",
          "Pesquisa interna e contagem do que chegou desde a sua última visita.",
        ],
      },
      timeMachine: {
        t: "Máquina do tempo",
        b: [
          "O cursor em baixo rebobina o mapa e mostra quem possuía cada região nesse momento.",
          "Das regiões mostra apenas a posse: a população e o desenvolvimento de então nunca foram registados, mostrá-los seria enganador.",
          "Funciona no mapa principal: clica numa nação, ou procura-a, para a seguir no tempo, com as guerras, os pactos e a aliança desse dia quando foram registados.",
        ],
      },
      tools: {
        t: "Outras ferramentas",
        b: [
          "Ligações para outros sites criados pela comunidade de WarEra, um cartão para cada um com uma linha sobre o que faz.",
          "São ferramentas de terceiros, sem afiliação ao WarEra+: abrem num novo separador e têm os seus próprios dados e contas.",
          "Úteis para o que o WarEra+ não cobre, como a análise de empresas, otimizadores de combate ou um jogo de cartas.",
        ],
      },
      settings: {
        t: "Definições e atalhos",
        b: [
          "Tema claro (mapa antigo) ou escuro, e dez idiomas.",
          "A pesquisa no topo encontra nações, alianças e unidades; a estrela fixa-as nos favoritos.",
          "Instala-se como aplicação e continua a funcionar offline com os dados já descarregados.",
        ],
      },
    },
  },

  ar: {
    title: "كيفية استخدام WarEra+",
    intro: "يجمع WarEra+ الخريطة الاستراتيجية والسياسة وإحصاءات اللعبة في مكان واحد. إليك ما يفعله كل قسم.",
    tip: "يفتح كل شيء تقريباً من الشريط العلوي: العروض تغيّر التلوين، ورؤى تضم الأقسام، والإعدادات فيها السمة واللغة. على الهاتف تجد العناصر نفسها في قائمة ☰.",
    sections: {
      map: {
        t: "الخريطة",
        b: [
          "اضغط على دولة لفتح لوحتها الجانبية. قائمة العروض تغيّر التلوين: الدبلوماسية، التحالفات، النطاق، الضرر الأسبوعي، السكان، الإيراد اليومي، المناطق المتنازع عليها، تاريخ الحرب، حرب مقابل اقتصاد.",
          "عند دخول أي عرض تفتح اللوحة على ملخّصه: ترتيب ما تنظر إليه، وفي العروض الأقل وضوحاً ما يقيسه اللون فعلاً. على الهاتف تنتظر خلف لسان “عرض التفاصيل”.",
          "زرّ المعارك يُظهر ويُخفي الجبهات النشطة، مع علامات وخريطة حرارية. الطرق البحرية زخرفية — مرّر المؤشر فوق سفينة لترى حمولتها.",
        ],
      },
      panel: {
        t: "لوحة الدولة",
        b: [
          "تُفتح بالضغط وتستخدم فقط بيانات مُحمّلة مسبقاً للخريطة: دون انتظار إضافي.",
          "المناطق والتحالفات واتفاقات عدم الاعتداء، وقوس البرلمان، ونوع الحكم والإيراد اليومي، وأسلوب لعب المواطنين (حرب/اقتصاد).",
          "من صف في الملخّص تنزل إلى دولة أو تحالف، وتعود بـ “← نظرة عامة”. زرّ التوسيع يفتح السياسة؛ اسحب حافة اللوحة لتوسيعها.",
        ],
      },
      politics: {
        t: "السياسة",
        b: [
          "الانتخابات الرئاسية وانتخابات الكونغرس والأحزاب ومجلس الشيوخ للدولة المختارة.",
          "تُفتح من لوحة الدولة أو من رؤى ← السياسة؛ والمُحدِّد في الأعلى يغيّر الدولة.",
          "تمر البيانات عبر وسيط مخصص، حتى لا تتحول أوقات الضغط في اللعبة إلى طلبات فاشلة.",
        ],
      },
      nations: {
        t: "إحصاءات الدول",
        b: [
          "نظرة عامة على كل الدول، بأعمدة قابلة للترتيب.",
          "«1 مقابل 2» يقارن دولتين بالمقاييس نفسها.",
          "بطاقة الدولة تضيف رسوماً بيانية وقائمة مواطنيها.",
        ],
      },
      alliances: {
        t: "إحصاءات التحالفات",
        b: [
          "تصنيفات الكتل: الأرض، الضرر، السكان، الثروة.",
          "الشريط العلوي يعرض ضرر اليوم، يُلتقط مرة واحدة يومياً.",
          "من هنا تصل إلى تحالف بعينه وإلى أعضائه.",
        ],
      },
      mu: {
        t: "الوحدات العسكرية",
        b: [
          "دليل بكل الوحدات، بأعمدة قابلة للترتيب ومركز ملوّن حسب المستوى.",
          "عمود التركيب يبيّن عدد الأعضاء من كل دولة ويشير إلى الوحدة الفعلية للبلد.",
          "بطاقة الوحدة تعرض ستة تصنيفات، والتركيب حسب الجنسية، والأعضاء.",
        ],
      },
      eco: {
        t: "محسّن الصناعة",
        b: [
          "ما يدرّه عليك موظفوك فعلًا، شركة بشركة: قيمة كل نقطة وتكلفتها، الهامش اليومي وإشارات التحذير (خسائر، أيام توقف، مخزن ممتلئ).",
          "يقترح كيف توزّع مهاراتك الاقتصادية: Companies وEnergy وProduction وManagement.",
          "لا يمكن رؤية الموظفين من خارج اللعبة (الإحصاءات والسمات والسعادة): يعمل العرض على الإنتاج والأجور التي تقيسها اللعبة، ويقول ذلك بدل التخمين.",
        ],
      },
      news: {
        t: "News",
        b: [
          "كل الأخبار التي لا يعرض الشريط أعلى الخريطة سوى عيّنة منها.",
          "مجمّعة حسب الفئة: معارك جارية، انتخابات، حروب جديدة، أعداء محلفون، أحداث العالم.",
          "بحث داخلي وعدّ لما وصل منذ زيارتك الأخيرة.",
        ],
      },
      timeMachine: {
        t: "آلة الزمن",
        b: [
          "المؤشر في الأسفل يعيد الخريطة إلى الوراء ويبيّن من كان يملك كل إقليم حينها.",
          "من الأقاليم تُعرض الملكية فقط: سكانها وتطورها آنذاك لم يُسجَّلا قط، وعرضهما سيكون مضللاً.",
          "تعمل على الخريطة الرئيسية: انقر على دولة أو ابحث عنها لمتابعتها عبر الزمن، مع حروبها ومواثيقها وتحالفها في ذلك اليوم حيثما سُجّلت.",
        ],
      },
      tools: {
        t: "أدوات أخرى",
        b: [
          "روابط إلى مواقع أخرى أنشأها مجتمع WarEra، بطاقة لكل موقع مع سطر يشرح ما يفعله.",
          "إنها أدوات تابعة لجهات خارجية وغير مرتبطة بـ WarEra+: تُفتح في علامة تبويب جديدة ولها بياناتها وحساباتها الخاصة.",
          "مفيدة لما لا يغطيه WarEra+، مثل تحليل الشركات أو مُحسِّنات القتال أو لعبة بطاقات.",
        ],
      },
      settings: {
        t: "الإعدادات والاختصارات",
        b: [
          "سمة فاتحة (خريطة عتيقة) أو داكنة، وعشر لغات.",
          "البحث في الأعلى يجد الدول والتحالفات والوحدات؛ والنجمة تثبّتها في المفضلة.",
          "يمكن تثبيته كتطبيق ويستمر بالعمل دون اتصال بالبيانات المنزّلة سابقاً.",
        ],
      },
    },
  },
  hi: {
    title: 'WarEra+ का उपयोग कैसे करें',
    intro: 'WarEra+ रणनीतिक मानचित्र, राजनीति और गेम के आँकड़ों को एक जगह लाता है। हर अनुभाग क्या करता है, यह यहाँ है।',
    tip: 'लगभग सब कुछ ऊपर की पट्टी से खुलता है: “मानचित्र दृश्य” रंग बदलता है, “विश्लेषण” में अनुभाग हैं, “सेटिंग्स” में थीम और भाषा। मोबाइल पर यही चीज़ें ☰ मेनू में हैं।',
    sections: {
      map: {
        t: 'मानचित्र',
        b: ['किसी राष्ट्र पर क्लिक करके उसका साइड पैनल खोलें। “मानचित्र दृश्य” मेनू रंग बदलता है: कूटनीति, गठबंधन, प्रभाव क्षेत्र, साप्ताहिक क्षति, जनसंख्या, दैनिक आय, विवादित क्षेत्र, युद्ध इतिहास, युद्ध बनाम अर्थव्यवस्था।', 'किसी दृश्य में जाते ही पैनल उसके सारांश पर खुलता है: जो आप देख रहे हैं उसकी रैंकिंग, और कम स्पष्ट दृश्यों में यह भी कि रंग असल में क्या गिनता है। मोबाइल पर यह “विवरण देखें” टैब के पीछे रहता है।', '“लड़ाइयाँ” बटन सक्रिय मोर्चे दिखाता और छिपाता है, चिह्नों और हीट मैप के साथ। समुद्री मार्ग सजावटी हैं — चलते जहाज़ पर कर्सर ले जाकर देखें कि वह क्या ले जा रहा है।'],
      },
      panel: {
        t: 'राष्ट्र पैनल',
        b: ['क्लिक पर खुलता है और केवल मानचित्र के लिए पहले से लोड डेटा इस्तेमाल करता है: कोई अतिरिक्त इंतज़ार नहीं।', 'क्षेत्र, गठबंधन और NAP, संसद का अर्धवृत्त, सरकार का प्रकार और दैनिक आय, और नागरिकों की युद्ध/अर्थव्यवस्था खेल शैली।', 'सारांश की पंक्ति से आप राष्ट्र या गठबंधन तक जाते हैं, और “← सारांश” से वापस। “विस्तार करें” राजनीति खोलता है; पैनल चौड़ा करने के लिए उसका किनारा खींचें।'],
      },
      politics: {
        t: 'राजनीति',
        b: ['चुने गए राष्ट्र के राष्ट्रपति और कांग्रेस चुनाव, दल और सीनेट।', 'राष्ट्र पैनल से या विश्लेषण → राजनीति से खुलता है; ऊपर का चयनकर्ता राष्ट्र बदलता है।', 'डेटा एक समर्पित प्रॉक्सी से आता है, इसलिए गेम के व्यस्त समय में अनुरोध विफल नहीं होते।'],
      },
      nations: {
        t: 'राष्ट्र आँकड़े',
        b: ['हर राष्ट्र का सारांश, क्रमबद्ध होने वाले कॉलम के साथ।', '“1 बनाम 2” दो राष्ट्रों को उन्हीं मापों पर आमने-सामने रखता है।', 'राष्ट्र का कार्ड चार्ट और नागरिकों की सूची जोड़ता है।'],
      },
      alliances: {
        t: 'गठबंधन आँकड़े',
        b: ['गुटों की रैंकिंग: क्षेत्र, क्षति, जनसंख्या, संपत्ति।', 'ऊपर की पट्टी आज की क्षति बताती है, जो दिन में एक बार ली जाती है।', 'यहाँ से आप किसी एक गठबंधन और उसके सदस्यों तक पहुँचते हैं।'],
      },
      mu: {
        t: 'सैन्य यूनिटें',
        b: ['हर यूनिट की सूची, क्रमबद्ध होने वाले कॉलम, और श्रेणी के रंग में हर यूनिट की रैंक।', '“संरचना” कॉलम बताता है कि हर राष्ट्र से कितने सदस्य हैं और किसी देश की वास्तविक यूनिट को चिह्नित करता है।', 'यूनिट का कार्ड छह रैंकिंग, राष्ट्रीयता के अनुसार संरचना और सदस्यों की सूची दिखाता है।'],
      },
      eco: {
        t: 'औद्योगिक ऑप्टिमाइज़र',
        b: ['आपके कर्मचारी आपको सच में कितना कमाकर देते हैं, कंपनी-दर-कंपनी: हर अंक का मूल्य और लागत, दैनिक मार्जिन और चेतावनी के संकेत (घाटा, ख़ाली दिन, भरा गोदाम)।', 'अर्थव्यवस्था के कौशल अंक कैसे बाँटें, इसका सुझाव देता है: कंपनियाँ, ऊर्जा, उत्पादन और प्रबंधन।', 'गेम के बाहर से कर्मचारी ख़ुद नहीं देखे जा सकते (आँकड़े, गुण, ख़ुशी): यह दृश्य गेम के मापे उत्पादन और वेतन पर काम करता है, और अंदाज़ा लगाने के बजाय यह साफ़ बताता है।'],
      },
      news: {
        t: 'समाचार',
        b: ['वे सभी समाचार जिनका मानचित्र के ऊपर का टिकर केवल नमूना दिखाता है।', 'श्रेणी के अनुसार: जारी लड़ाइयाँ, चुनाव, नए युद्ध, घोषित शत्रु, विश्व की घटनाएँ।', 'भीतर ही खोज, और आपकी पिछली यात्रा के बाद से आए समाचारों की गिनती।'],
      },
      timeMachine: {
        t: 'टाइम मशीन',
        b: ['नीचे का स्लाइडर मानचित्र को पीछे ले जाता है और दिखाता है कि उस समय हर क्षेत्र किसका था।', 'क्षेत्रों का दिखाया गया डेटा केवल स्वामित्व है: किसी क्षेत्र की पुरानी जनसंख्या या विकास कभी दर्ज नहीं हुए, इसलिए उन्हें दिखाना भ्रामक होता।', 'यह मुख्य मानचित्र पर चलता है: किसी राष्ट्र पर क्लिक करें या उसे खोजें, और समय में उसका पीछा करें — उस दिन के युद्ध, संधियाँ और गठबंधन के साथ, जहाँ वे दर्ज हैं।'],
      },
      tools: {
        t: 'अन्य टूल',
        b: ['WarEra समुदाय की बनाई अन्य साइटों के लिंक, हर एक का कार्ड और एक पंक्ति में उसका काम।', 'ये अन्य लोगों के टूल हैं, WarEra+ से जुड़े नहीं: नए टैब में खुलते हैं और उनका अपना डेटा और खाते होते हैं।', 'उन चीज़ों के लिए उपयोगी जो WarEra+ में नहीं हैं, जैसे कंपनियों का विश्लेषण, युद्ध ऑप्टिमाइज़र या कार्ड गेम।'],
      },
      settings: {
        t: 'सेटिंग्स और शॉर्टकट',
        b: ['हल्की थीम (पुराना मानचित्र) या गहरी थीम, और दस भाषाएँ।', 'खोज बॉक्स राष्ट्र, गठबंधन और यूनिटें ढूँढता है; तारा उन्हें आपके पसंदीदा में पिन करता है।', 'ऐप के रूप में इंस्टॉल होता है और पहले से लोड डेटा पर ऑफ़लाइन भी चलता है।'],
      },
    },
  },
};
