/* ══════════════════════════════════════════════════════════════
   NEWS — i testi, una riga per frase
   ------------------------------------------------------------------
   Dieci lingue nell'ordine di ORDINE, separate da «|». Una riga sola
   per frase, e non dieci blocchi, perché qui i testi sono tanti e corti:
   si vede subito se una traduzione manca, e chi aggiunge una frase le
   scrive tutte insieme. I testi dell'editor e dei giornali stanno in
   i18nWrite.js, che si scarica solo con quelle schede.
   ══════════════════════════════════════════════════════════════ */

import { getLang } from '../shared/i18n.js';

export const ORDINE = ['en', 'it', 'es', 'de', 'fr', 'nl', 'sv', 'pt', 'ar', 'hi'];

// Un articolo si scrive nella SUA lingua, non in quella dell'interfaccia: i testi
// generati dai dati (blocks.js) si compongono qui dentro. Solo codice sincrono:
// dopo un await la lingua è già tornata quella di prima.
let _forza = null;
export const linguaAttiva = () => _forza || getLang();
export function inLingua(l, fn) { const prima = _forza; _forza = l || null; try { return fn(); } finally { _forza = prima; } }

/** @param {Record<string,string>} righe @returns {(k: string, vars?: object) => string} */
export function creaT(righe) {
  const cache = new Map();
  return (k, vars) => {
    if (!cache.has(k)) cache.set(k, (righe[k] ?? k).split('|'));
    const r = cache.get(k);
    let s = r[ORDINE.indexOf(linguaAttiva())] || r[0];
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, n) => (vars[n] ?? m));
    return s;
  };
}

export const nT = creaT({
  // ── Scheletro ───────────────────────────────────────────────
  tabPaper: 'Newspaper|Giornale|Periódico|Zeitung|Journal|Krant|Tidning|Jornal|الصحيفة|अख़बार',
  tabLive: 'Live|In diretta|En directo|Live|En direct|Live|Direkt|Em direto|مباشر|लाइव',
  tabArticles: 'Articles|Articoli|Artículos|Artikel|Articles|Artikelen|Artiklar|Artigos|المقالات|लेख',
  tabWrite: 'Write|Scrivi|Escribir|Schreiben|Écrire|Schrijven|Skriv|Escrever|اكتب|लिखें',
  onMap: 'Show on the map|Mostra sulla mappa|Ver en el mapa|Auf der Karte zeigen|Voir sur la carte|Toon op de kaart|Visa på kartan|Mostrar no mapa|اعرض على الخريطة|मानचित्र पर दिखाएँ',
  tabRooms: 'Newsrooms|Redazioni|Redacciones|Redaktionen|Rédactions|Redacties|Redaktioner|Redações|هيئات التحرير|संपादकीय टीमें',
  loading: 'Loading…|Caricamento…|Cargando…|Wird geladen…|Chargement…|Laden…|Laddar…|A carregar…|جارٍ التحميل…|लोड हो रहा है…',
  retry: 'Try again|Riprova|Reintentar|Erneut versuchen|Réessayer|Opnieuw proberen|Försök igen|Tentar de novo|أعد المحاولة|फिर कोशिश करें',
  loadError: 'Could not load this page. Check your connection and try again.|Impossibile caricare questa pagina. Controlla la connessione e riprova.|No se pudo cargar esta página. Revisa la conexión e inténtalo de nuevo.|Diese Seite konnte nicht geladen werden. Prüfe die Verbindung und versuche es erneut.|Impossible de charger cette page. Vérifiez la connexion et réessayez.|Deze pagina kon niet worden geladen. Controleer je verbinding en probeer het opnieuw.|Sidan kunde inte laddas. Kontrollera anslutningen och försök igen.|Não foi possível carregar esta página. Verifique a ligação e tente de novo.|تعذر تحميل هذه الصفحة. تحقق من الاتصال ثم أعد المحاولة.|यह पेज लोड नहीं हो सका। कनेक्शन जाँचें और फिर कोशिश करें।',
  close: 'Close|Chiudi|Cerrar|Schließen|Fermer|Sluiten|Stäng|Fechar|إغلاق|बंद करें',
  more: 'Show more|Mostra altri|Ver más|Mehr anzeigen|Afficher plus|Meer tonen|Visa fler|Mostrar mais|عرض المزيد|और दिखाएँ',

  // ── Articoli: filtri ────────────────────────────────────────
  searchPh: 'Search title, text or author|Cerca titolo, testo o autore|Buscar título, texto o autor|Titel, Text oder Autor suchen|Chercher titre, texte ou auteur|Zoek titel, tekst of auteur|Sök titel, text eller författare|Procurar título, texto ou autor|ابحث في العنوان أو النص أو الكاتب|शीर्षक, पाठ या लेखक खोजें',
  fLang: 'Language|Lingua|Idioma|Sprache|Langue|Taal|Språk|Idioma|اللغة|भाषा',
  fNation: 'Nationality|Nazionalità|Nacionalidad|Nationalität|Nationalité|Nationaliteit|Nationalitet|Nacionalidade|الجنسية|राष्ट्रीयता',
  fCat: 'Category|Categoria|Categoría|Kategorie|Catégorie|Categorie|Kategori|Categoria|الفئة|श्रेणी',
  fAuthor: 'Author|Autore|Autor|Autor|Auteur|Auteur|Författare|Autor|الكاتب|लेखक',
  period: 'Period|Periodo|Período|Zeitraum|Période|Periode|Period|Período|الفترة|अवधि',
  d1: 'Last 24 hours|Ultime 24 ore|Últimas 24 horas|Letzte 24 Stunden|Dernières 24 heures|Laatste 24 uur|Senaste 24 timmarna|Últimas 24 horas|آخر 24 ساعة|पिछले 24 घंटे',
  d7: 'Last 7 days|Ultimi 7 giorni|Últimos 7 días|Letzte 7 Tage|7 derniers jours|Laatste 7 dagen|Senaste 7 dagarna|Últimos 7 dias|آخر 7 أيام|पिछले 7 दिन',
  d30: 'Last 30 days|Ultimi 30 giorni|Últimos 30 días|Letzte 30 Tage|30 derniers jours|Laatste 30 dagen|Senaste 30 dagarna|Últimos 30 dias|آخر 30 يومًا|पिछले 30 दिन',
  d0: 'All time|Da sempre|Desde siempre|Gesamt|Depuis toujours|Altijd|Alla tider|Desde sempre|كل الأوقات|शुरू से',
  sort: 'Sort|Ordina|Ordenar|Sortieren|Trier|Sorteren|Sortera|Ordenar|الترتيب|क्रम',
  sLast: 'Newest|Più recenti|Más recientes|Neueste|Plus récents|Nieuwste|Nyaste|Mais recentes|الأحدث|सबसे नए',
  sLikes: 'Most liked|Più apprezzati|Más gustados|Beliebteste|Plus appréciés|Meest geliket|Mest gillade|Mais apreciados|الأكثر إعجابًا|सबसे पसंद किए गए',
  sViews: 'Most read|Più letti|Más leídos|Meistgelesen|Plus lus|Meest gelezen|Mest lästa|Mais lidos|الأكثر قراءة|सबसे पढ़े गए',
  sComments: 'Most discussed|Più commentati|Más comentados|Meistdiskutiert|Plus commentés|Meest besproken|Mest diskuterade|Mais comentados|الأكثر نقاشًا|सबसे चर्चित',
  all: 'All|Tutte|Todos|Alle|Toutes|Alle|Alla|Todas|الكل|सभी',
  filterFind: 'Find…|Cerca…|Buscar…|Suchen…|Chercher…|Zoeken…|Sök…|Procurar…|بحث…|खोजें…',
  clearAll: 'Clear filters|Togli i filtri|Quitar filtros|Filter löschen|Effacer les filtres|Filters wissen|Rensa filter|Limpar filtros|مسح المرشحات|फ़िल्टर हटाएँ',
  savedOnly: 'Saved|Salvati|Guardados|Gespeichert|Enregistrés|Opgeslagen|Sparade|Guardados|المحفوظات|सहेजे गए',
  count: '{n} articles|{n} articoli|{n} artículos|{n} Artikel|{n} articles|{n} artikelen|{n} artiklar|{n} artigos|{n} مقالًا|{n} लेख',
  none: 'No article matches these filters.|Nessun articolo corrisponde a questi filtri.|Ningún artículo coincide con estos filtros.|Kein Artikel passt zu diesen Filtern.|Aucun article ne correspond à ces filtres.|Geen artikel past bij deze filters.|Ingen artikel matchar filtren.|Nenhum artigo corresponde a estes filtros.|لا يوجد مقال يطابق هذه المرشحات.|इन फ़िल्टरों से कोई लेख मेल नहीं खाता।',
  noneSaved: 'You have not saved any article yet. Open one and press Save.|Non hai ancora salvato articoli. Aprine uno e premi Salva.|Aún no has guardado artículos. Abre uno y pulsa Guardar.|Du hast noch keinen Artikel gespeichert. Öffne einen und drücke Speichern.|Aucun article enregistré. Ouvrez-en un et appuyez sur Enregistrer.|Je hebt nog geen artikel opgeslagen. Open er een en druk op Opslaan.|Du har inte sparat någon artikel än. Öppna en och tryck på Spara.|Ainda não guardou artigos. Abra um e prima Guardar.|لم تحفظ أي مقال بعد. افتح مقالًا واضغط حفظ.|आपने अभी कोई लेख नहीं सहेजा। कोई लेख खोलें और सहेजें दबाएँ।',
  noServer: 'The article archive is not answering: this list comes straight from the game, so nationality, search and sorting are not available.|L\'archivio degli articoli non risponde: l\'elenco arriva direttamente dal gioco, quindi nazionalità, ricerca e ordinamento non sono disponibili.|El archivo de artículos no responde: la lista viene directamente del juego, así que nacionalidad, búsqueda y orden no están disponibles.|Das Artikelarchiv antwortet nicht: Die Liste kommt direkt aus dem Spiel, Nationalität, Suche und Sortierung fehlen daher.|L\'archive des articles ne répond pas : la liste vient directement du jeu, sans nationalité, recherche ni tri.|Het artikelarchief antwoordt niet: de lijst komt rechtstreeks uit het spel, dus zonder nationaliteit, zoeken en sorteren.|Artikelarkivet svarar inte: listan kommer direkt från spelet, så nationalitet, sökning och sortering saknas.|O arquivo de artigos não responde: a lista vem diretamente do jogo, sem nacionalidade, pesquisa nem ordenação.|أرشيف المقالات لا يستجيب: القائمة تأتي مباشرة من اللعبة، لذا لا تتوفر الجنسية والبحث والترتيب.|लेख संग्रह जवाब नहीं दे रहा: सूची सीधे गेम से आ रही है, इसलिए राष्ट्रीयता, खोज और क्रम उपलब्ध नहीं हैं।',
  archiveFrom: 'The archive is still filling up and starts on {d}.|L\'archivio si sta ancora riempiendo e parte dal {d}.|El archivo aún se está llenando y empieza el {d}.|Das Archiv füllt sich noch und beginnt am {d}.|L\'archive se remplit encore et commence le {d}.|Het archief wordt nog gevuld en begint op {d}.|Arkivet fylls fortfarande på och börjar {d}.|O arquivo ainda está a encher e começa em {d}.|لا يزال الأرشيف قيد التعبئة ويبدأ من {d}.|संग्रह अभी भर रहा है और {d} से शुरू होता है।',
  nationNote: 'Nationality is the author\'s when the article entered the archive.|La nazionalità è quella dell\'autore quando l\'articolo è entrato in archivio.|La nacionalidad es la del autor cuando el artículo entró en el archivo.|Die Nationalität ist die des Autors, als der Artikel ins Archiv kam.|La nationalité est celle de l\'auteur à l\'entrée de l\'article dans l\'archive.|De nationaliteit is die van de auteur toen het artikel in het archief kwam.|Nationaliteten är författarens när artikeln kom in i arkivet.|A nacionalidade é a do autor quando o artigo entrou no arquivo.|الجنسية هي جنسية الكاتب عند دخول المقال إلى الأرشيف.|राष्ट्रीयता वही है जो लेख के संग्रह में आने के समय लेखक की थी।',

  // ── Lettore ─────────────────────────────────────────────────
  back: 'Back to the list|Torna all\'elenco|Volver a la lista|Zurück zur Liste|Retour à la liste|Terug naar de lijst|Tillbaka till listan|Voltar à lista|العودة إلى القائمة|सूची पर वापस',
  save: 'Save|Salva|Guardar|Speichern|Enregistrer|Opslaan|Spara|Guardar|حفظ|सहेजें',
  saved: 'Saved|Salvato|Guardado|Gespeichert|Enregistré|Opgeslagen|Sparad|Guardado|محفوظ|सहेजा गया',
  openGame: 'Open in the game|Apri nel gioco|Abrir en el juego|Im Spiel öffnen|Ouvrir dans le jeu|Openen in het spel|Öppna i spelet|Abrir no jogo|افتح في اللعبة|गेम में खोलें',
  copyLink: 'Copy link|Copia link|Copiar enlace|Link kopieren|Copier le lien|Link kopiëren|Kopiera länk|Copiar ligação|نسخ الرابط|लिंक कॉपी करें',
  copyFail: 'The browser did not allow copying|Il browser non ha permesso la copia|El navegador no permitió copiar|Der Browser hat das Kopieren nicht erlaubt|Le navigateur n’a pas autorisé la copie|De browser stond kopiëren niet toe|Webbläsaren tillät inte kopiering|O navegador não permitiu copiar|لم يسمح المتصفح بالنسخ|ब्राउज़र ने कॉपी करने की अनुमति नहीं दी',
  copied: 'Copied|Copiato|Copiado|Kopiert|Copié|Gekopieerd|Kopierat|Copiado|تم النسخ|कॉपी हो गया',
  translate: 'Translate|Traduci|Traducir|Übersetzen|Traduire|Vertalen|Översätt|Traduzir|ترجم|अनुवाद करें',
  original: 'Show original|Mostra originale|Ver original|Original zeigen|Voir l\'original|Origineel tonen|Visa original|Ver original|عرض الأصل|मूल दिखाएँ',
  translating: 'Translating… {n}%|Traduzione… {n}%|Traduciendo… {n}%|Übersetzung… {n}%|Traduction… {n}%|Vertalen… {n}%|Översätter… {n}%|A traduzir… {n}%|جارٍ الترجمة… {n}%|अनुवाद हो रहा है… {n}%',
  downloading: 'Preparing the translator… {n}%|Preparazione del traduttore… {n}%|Preparando el traductor… {n}%|Übersetzer wird vorbereitet… {n}%|Préparation du traducteur… {n}%|Vertaler voorbereiden… {n}%|Förbereder översättaren… {n}%|A preparar o tradutor… {n}%|جارٍ تجهيز المترجم… {n}%|अनुवादक तैयार हो रहा है… {n}%',
  byBrowser: 'Translated by your browser|Tradotto dal tuo browser|Traducido por tu navegador|Von deinem Browser übersetzt|Traduit par votre navigateur|Vertaald door je browser|Översatt av din webbläsare|Traduzido pelo seu navegador|ترجمه متصفحك|आपके ब्राउज़र ने अनुवाद किया',
  byMyMemory: 'Automatic translation by MyMemory|Traduzione automatica di MyMemory|Traducción automática de MyMemory|Automatische Übersetzung von MyMemory|Traduction automatique par MyMemory|Automatische vertaling door MyMemory|Automatisk översättning av MyMemory|Tradução automática por MyMemory|ترجمة آلية من MyMemory|MyMemory द्वारा स्वचालित अनुवाद',
  trPartial: 'Only part of the text was translated: the free daily limit is used up.|Tradotta solo una parte: il limite gratuito di oggi è finito.|Solo se tradujo una parte: se agotó el límite gratuito de hoy.|Nur ein Teil wurde übersetzt: Das kostenlose Tageslimit ist erreicht.|Seule une partie est traduite : la limite gratuite du jour est atteinte.|Slechts een deel is vertaald: de gratis daglimiet is bereikt.|Bara en del översattes: dagens gratisgräns är nådd.|Só parte foi traduzida: o limite gratuito de hoje acabou.|تُرجم جزء فقط: انتهى الحد المجاني لليوم.|केवल कुछ हिस्सा अनूदित हुआ: आज की मुफ़्त सीमा समाप्त हो गई।',
  trFail: 'Translation is not available right now.|La traduzione non è disponibile in questo momento.|La traducción no está disponible ahora.|Die Übersetzung ist gerade nicht verfügbar.|La traduction n\'est pas disponible pour le moment.|Vertalen is nu niet beschikbaar.|Översättning är inte tillgänglig just nu.|A tradução não está disponível de momento.|الترجمة غير متاحة الآن.|अनुवाद अभी उपलब्ध नहीं है।',
  trGoogle: 'Open in Google Translate|Apri in Google Traduttore|Abrir en Google Translate|In Google Übersetzer öffnen|Ouvrir dans Google Traduction|Openen in Google Translate|Öppna i Google Översätt|Abrir no Google Tradutor|افتح في ترجمة Google|Google Translate में खोलें',
  autoTr: 'Always translate|Traduci sempre|Traducir siempre|Immer übersetzen|Toujours traduire|Altijd vertalen|Översätt alltid|Traduzir sempre|ترجم دائمًا|हमेशा अनुवाद करें',
  autoTrHint: 'Titles and articles in other languages open already translated|Titoli e articoli in altre lingue si aprono già tradotti|Títulos y artículos en otros idiomas se abren ya traducidos|Titel und Artikel in anderen Sprachen öffnen sich übersetzt|Titres et articles en d\'autres langues s\'ouvrent déjà traduits|Titels en artikelen in andere talen openen vertaald|Titlar och artiklar på andra språk öppnas översatta|Títulos e artigos noutras línguas abrem já traduzidos|العناوين والمقالات بلغات أخرى تُفتح مترجمة|दूसरी भाषाओं के शीर्षक और लेख अनूदित खुलते हैं',
  views: 'reads|letture|lecturas|Aufrufe|lectures|gelezen|läsningar|leituras|قراءة|बार पढ़ा गया',
  likes: 'likes|mi piace|me gusta|Likes|j\'aime|likes|gillar|gostos|إعجاب|पसंद',
  comments: 'comments|commenti|comentarios|Kommentare|commentaires|reacties|kommentarer|comentários|تعليق|टिप्पणियाँ',
  minutes: '{n} min read|{n} min di lettura|{n} min de lectura|{n} Min. Lesezeit|{n} min de lecture|{n} min lezen|{n} min läsning|{n} min de leitura|قراءة {n} دقيقة|{n} मिनट का पाठ',
  byAuthor: 'More by {a}|Altri di {a}|Más de {a}|Mehr von {a}|Plus de {a}|Meer van {a}|Mer av {a}|Mais de {a}|المزيد من {a}|{a} के और लेख',
  notFound: 'This article no longer exists in the game.|Questo articolo non esiste più nel gioco.|Este artículo ya no existe en el juego.|Dieser Artikel existiert im Spiel nicht mehr.|Cet article n\'existe plus dans le jeu.|Dit artikel bestaat niet meer in het spel.|Artikeln finns inte längre i spelet.|Este artigo já não existe no jogo.|لم يعد هذا المقال موجودًا في اللعبة.|यह लेख अब गेम में मौजूद नहीं है।',
  poll: 'Poll: vote in the game|Sondaggio: si vota nel gioco|Encuesta: se vota en el juego|Umfrage: Abstimmung im Spiel|Sondage : votez dans le jeu|Peiling: stem in het spel|Omröstning: rösta i spelet|Sondagem: vote no jogo|استطلاع: صوّت في اللعبة|मतदान: गेम में वोट दें',
  giveaway: 'Giveaway: join in the game|Giveaway: si partecipa nel gioco|Sorteo: participa en el juego|Verlosung: Teilnahme im Spiel|Concours : participez dans le jeu|Weggeefactie: doe mee in het spel|Utlottning: delta i spelet|Sorteio: participe no jogo|هدية: شارك في اللعبة|गिवअवे: गेम में भाग लें',
  useInEditor: 'Open a copy in the editor|Apri una copia nell\'editor|Abrir una copia en el editor|Kopie im Editor öffnen|Ouvrir une copie dans l\'éditeur|Kopie openen in de editor|Öppna en kopia i redigeraren|Abrir uma cópia no editor|افتح نسخة في المحرر|संपादक में एक प्रति खोलें',

  // ── Giornale del giorno ─────────────────────────────────────
  mast: 'The WarEra Times|Il WarEra Times|El WarEra Times|Die WarEra Times|Le WarEra Times|De WarEra Times|The WarEra Times|O WarEra Times|وارإيرا تايمز|द वॉरएरा टाइम्स',
  liveEd: 'Live edition · last 24 hours|Edizione in corso · ultime 24 ore|Edición en curso · últimas 24 horas|Laufende Ausgabe · letzte 24 Stunden|Édition en cours · dernières 24 heures|Lopende editie · laatste 24 uur|Pågående upplaga · senaste 24 timmarna|Edição em curso · últimas 24 horas|العدد الجاري · آخر 24 ساعة|चालू संस्करण · पिछले 24 घंटे',
  updated: 'Updated at {t}|Aggiornato alle {t}|Actualizado a las {t}|Aktualisiert um {t}|Mis à jour à {t}|Bijgewerkt om {t}|Uppdaterad {t}|Atualizado às {t}|آخر تحديث {t}|{t} पर अपडेट हुआ',
  older: 'Previous day|Giorno prima|Día anterior|Vortag|Jour précédent|Vorige dag|Föregående dag|Dia anterior|اليوم السابق|पिछला दिन',
  newer: 'Next day|Giorno dopo|Día siguiente|Nächster Tag|Jour suivant|Volgende dag|Nästa dag|Dia seguinte|اليوم التالي|अगला दिन',
  today: 'Live|In corso|En curso|Aktuell|En cours|Lopend|Pågående|Em curso|الجاري|चालू',
  pickDay: 'Choose a day|Scegli un giorno|Elige un día|Tag wählen|Choisir un jour|Kies een dag|Välj en dag|Escolher um dia|اختر يومًا|दिन चुनें',
  partial: 'For this day the archive only has conquests, battles, prices and articles.|Di questo giorno l\'archivio ha solo conquiste, battaglie, prezzi e articoli.|De este día el archivo solo tiene conquistas, batallas, precios y artículos.|Für diesen Tag hat das Archiv nur Eroberungen, Schlachten, Preise und Artikel.|Pour ce jour, l\'archive n\'a que conquêtes, batailles, prix et articles.|Van deze dag heeft het archief alleen veroveringen, gevechten, prijzen en artikelen.|För den här dagen finns bara erövringar, strider, priser och artiklar.|Deste dia o arquivo só tem conquistas, batalhas, preços e artigos.|لهذا اليوم يحتوي الأرشيف على الفتوحات والمعارك والأسعار والمقالات فقط.|इस दिन के लिए संग्रह में केवल विजय, लड़ाइयाँ, कीमतें और लेख हैं।',
  noDigest: 'The newspaper needs the WarEra+ server, which is not answering. Live news and articles still work.|Il giornale ha bisogno del server di WarEra+, che non risponde. Le notizie in diretta e gli articoli funzionano lo stesso.|El periódico necesita el servidor de WarEra+, que no responde. Las noticias en directo y los artículos sí funcionan.|Die Zeitung braucht den WarEra+-Server, der nicht antwortet. Live-News und Artikel funktionieren trotzdem.|Le journal a besoin du serveur WarEra+, qui ne répond pas. Le direct et les articles fonctionnent quand même.|De krant heeft de WarEra+-server nodig, die niet antwoordt. Live nieuws en artikelen werken wel.|Tidningen behöver WarEra+-servern, som inte svarar. Direktnyheter och artiklar fungerar ändå.|O jornal precisa do servidor WarEra+, que não responde. As notícias em direto e os artigos funcionam.|تحتاج الصحيفة إلى خادم WarEra+ وهو لا يستجيب. الأخبار المباشرة والمقالات تعمل.|अख़बार को WarEra+ सर्वर चाहिए, जो जवाब नहीं दे रहा। लाइव समाचार और लेख काम करते हैं।',
  copyArticle: 'Copy as an article|Copia come articolo|Copiar como artículo|Als Artikel kopieren|Copier comme article|Kopiëren als artikel|Kopiera som artikel|Copiar como artigo|نسخ كمقال|लेख के रूप में कॉपी करें',
  editEdition: 'Edit in the editor|Modifica nell\'editor|Editar en el editor|Im Editor bearbeiten|Modifier dans l\'éditeur|Bewerken in de editor|Redigera i redigeraren|Editar no editor|حرّر في المحرر|संपादक में संपादित करें',
  secFront: 'The front|Il fronte|El frente|Die Front|Le front|Het front|Fronten|A frente|الجبهة|मोर्चा',
  secDiplo: 'Diplomacy|Diplomazia|Diplomacia|Diplomatie|Diplomatie|Diplomatie|Diplomati|Diplomacia|الدبلوماسية|कूटनीति',
  secPolitics: 'Politics|Politica|Política|Politik|Politique|Politiek|Politik|Política|السياسة|राजनीति',
  secEconomy: 'Economy|Economia|Economía|Wirtschaft|Économie|Economie|Ekonomi|Economia|الاقتصاد|अर्थव्यवस्था',
  secPeople: 'People|Popolazione|Población|Bevölkerung|Population|Bevolking|Befolkning|População|السكان|जनसंख्या',
  secPress: 'The press|La stampa|La prensa|Die Presse|La presse|De pers|Pressen|A imprensa|الصحافة|प्रेस',
  secPressMine: 'In your language|Nella tua lingua|En tu idioma|In deiner Sprache|Dans votre langue|In jouw taal|På ditt språk|Na sua língua|بلغتك|आपकी भाषा में',
  secPressOther: 'From the rest of the world|Dal resto del mondo|Del resto del mundo|Aus aller Welt|Du reste du monde|Uit de rest van de wereld|Från övriga världen|Do resto do mundo|من بقية العالم|बाकी दुनिया से',
  kConq: 'Regions conquered|Regioni conquistate|Regiones conquistadas|Eroberte Regionen|Régions conquises|Veroverde regio\'s|Erövrade regioner|Regiões conquistadas|أقاليم محتلة|जीते गए क्षेत्र',
  kBattles: 'Battles ended|Battaglie finite|Batallas terminadas|Beendete Schlachten|Batailles terminées|Beëindigde gevechten|Avslutade strider|Batalhas terminadas|معارك انتهت|समाप्त लड़ाइयाँ',
  kDamage: 'Damage in those battles|Danno in quelle battaglie|Daño en esas batallas|Schaden in diesen Schlachten|Dégâts dans ces batailles|Schade in die gevechten|Skada i de striderna|Dano nessas batalhas|الضرر في تلك المعارك|उन लड़ाइयों में क्षति',
  kArticles: 'Articles published|Articoli usciti|Artículos publicados|Erschienene Artikel|Articles publiés|Gepubliceerde artikelen|Publicerade artiklar|Artigos publicados|مقالات منشورة|प्रकाशित लेख',
  kTransfers: 'Sent between treasuries|Spostati fra i tesori|Enviado entre tesoros|Zwischen Staatskassen gesendet|Envoyé entre trésors|Tussen schatkisten gestuurd|Skickat mellan statskassor|Enviado entre tesouros|حُوّل بين الخزائن|कोषों के बीच भेजा गया',
  hWar: '{a} and {b} at war|{a} e {b} in guerra|{a} y {b} en guerra|{a} und {b} im Krieg|{a} et {b} en guerre|{a} en {b} in oorlog|{a} och {b} i krig|{a} e {b} em guerra|{a} و{b} في حالة حرب|{a} और {b} के बीच युद्ध',
  hPeace: 'Peace between {a} and {b}|Pace fra {a} e {b}|Paz entre {a} y {b}|Frieden zwischen {a} und {b}|Paix entre {a} et {b}|Vrede tussen {a} en {b}|Fred mellan {a} och {b}|Paz entre {a} e {b}|سلام بين {a} و{b}|{a} और {b} के बीच शांति',
  hSworn: '{a}: {b} is now the sworn enemy|{a}: {b} è il nuovo nemico giurato|{a}: {b} es el nuevo enemigo jurado|{a}: {b} ist der neue Erzfeind|{a} : {b} est le nouvel ennemi juré|{a}: {b} is de nieuwe aartsvijand|{a}: {b} är ny svuren fiende|{a}: {b} é o novo inimigo jurado|{a}: {b} هو العدو اللدود الجديد|{a}: {b} नया घोषित शत्रु',
  hPact: 'Defensive pact: {a} and {b}|Patto difensivo: {a} e {b}|Pacto defensivo: {a} y {b}|Verteidigungspakt: {a} und {b}|Pacte défensif : {a} et {b}|Defensief pact: {a} en {b}|Försvarspakt: {a} och {b}|Pacto defensivo: {a} e {b}|ميثاق دفاعي: {a} و{b}|रक्षा संधि: {a} और {b}',
  hPactOff: 'Pact ended: {a} and {b}|Patto finito: {a} e {b}|Pacto terminado: {a} y {b}|Pakt beendet: {a} und {b}|Pacte terminé : {a} et {b}|Pact beëindigd: {a} en {b}|Pakt avslutad: {a} och {b}|Pacto terminado: {a} e {b}|انتهى الميثاق: {a} و{b}|संधि समाप्त: {a} और {b}',
  hPres: '{u} is the new president of {a}|{u} è alla presidenza di {a}|{u} asume la presidencia de {a}|{u} führt jetzt {a}|{u} prend la présidence de {a}|{u} leidt nu {a}|{u} är ny president i {a}|{u} assume a presidência de {a}|{u} يتولى رئاسة {a}|{u} अब {a} के राष्ट्रपति पद पर',
  hPresX: 'New president in {a}|Nuova presidenza in {a}|Nueva presidencia en {a}|Neue Präsidentschaft in {a}|Nouvelle présidence en {a}|Nieuw presidentschap in {a}|Ny president i {a}|Nova presidência em {a}|رئاسة جديدة في {a}|{a} में नया राष्ट्रपति',
  hRev: 'Revolution breaks out in {a}|Scoppia la rivoluzione in {a}|Estalla la revolución en {a}|Revolution in {a}|La révolution éclate en {a}|Revolutie in {a}|Revolution i {a}|Rebenta a revolução em {a}|اندلاع ثورة في {a}|{a} में क्रांति',
  hRevEnd: 'Revolution over in {a}|Finita la rivoluzione in {a}|Termina la revolución en {a}|Revolution in {a} beendet|Fin de la révolution en {a}|Revolutie in {a} voorbij|Revolutionen i {a} är över|Termina a revolução em {a}|انتهاء الثورة في {a}|{a} में क्रांति समाप्त',
  hBank: '{a} goes bankrupt|{a} in bancarotta|{a} en bancarrota|{a} ist bankrott|{a} en faillite|{a} failliet|{a} i konkurs|{a} em bancarrota|{a} تعلن الإفلاس|{a} दिवालिया',
  hAllyJ: '{a} joins {b}|{a} entra in {b}|{a} entra en {b}|{a} tritt {b} bei|{a} rejoint {b}|{a} sluit zich aan bij {b}|{a} går med i {b}|{a} entra em {b}|{a} تنضم إلى {b}|{a} {b} में शामिल',
  hAllyL: '{a} leaves {b}|{a} lascia {b}|{a} deja {b}|{a} verlässt {b}|{a} quitte {b}|{a} verlaat {b}|{a} lämnar {b}|{a} deixa {b}|{a} تغادر {b}|{a} ने {b} छोड़ा',
  hAllyX: '{a} expelled from {b}|{a} fuori da {b}|{a} expulsada de {b}|{a} aus {b} ausgeschlossen|{a} exclu de {b}|{a} uit {b} gezet|{a} utesluten ur {b}|{a} expulsa de {b}|طرد {a} من {b}|{a} को {b} से निकाला गया',
  hGain: '{a} takes {n} regions in a day|{a} prende {n} regioni in un giorno|{a} toma {n} regiones en un día|{a} erobert {n} Regionen an einem Tag|{a} prend {n} régions en un jour|{a} verovert {n} regio\'s op één dag|{a} tar {n} regioner på en dag|{a} toma {n} regiões num dia|{a} تسيطر على {n} أقاليم في يوم|{a} ने एक दिन में {n} क्षेत्र जीते',
  hBattle: 'Battle for {r}: {a} beats {b}|Battaglia di {r}: {a} batte {b}|Batalla por {r}: {a} vence a {b}|Schlacht um {r}: {a} schlägt {b}|Bataille de {r} : {a} bat {b}|Slag om {r}: {a} verslaat {b}|Slaget om {r}: {a} slår {b}|Batalha por {r}: {a} vence {b}|معركة {r}: {a} تهزم {b}|{r} की लड़ाई: {a} ने {b} को हराया',
  subBattle: '{n} damage in total|{n} danni in tutto|{n} de daño en total|{n} Schaden insgesamt|{n} dégâts au total|{n} schade in totaal|{n} skada totalt|{n} de dano no total|إجمالي الضرر {n}|कुल {n} क्षति',
  subConq: 'Among them: {l}|Fra queste: {l}|Entre ellas: {l}|Darunter: {l}|Parmi elles : {l}|Waaronder: {l}|Bland dem: {l}|Entre elas: {l}|من بينها: {l}|इनमें: {l}',
  conquests: 'Regions that changed hands|Regioni passate di mano|Regiones que cambiaron de manos|Regionen mit neuem Besitzer|Régions qui ont changé de mains|Regio\'s die van eigenaar wisselden|Regioner som bytt ägare|Regiões que mudaram de mãos|أقاليم انتقلت ملكيتها|हाथ बदलने वाले क्षेत्र',
  bigBattles: 'Biggest battles|Battaglie più grandi|Mayores batallas|Größte Schlachten|Plus grandes batailles|Grootste gevechten|Största striderna|Maiores batalhas|أكبر المعارك|सबसे बड़ी लड़ाइयाँ',
  topDamage: 'Damage by nation|Danno per nazione|Daño por nación|Schaden nach Nation|Dégâts par nation|Schade per natie|Skada per nation|Dano por nação|الضرر حسب الدولة|राष्ट्र के अनुसार क्षति',
  wars: 'War and peace|Guerra e pace|Guerra y paz|Krieg und Frieden|Guerre et paix|Oorlog en vrede|Krig och fred|Guerra e paz|الحرب والسلام|युद्ध और शांति',
  pacts: 'Pacts|Patti|Pactos|Pakte|Pactes|Pacten|Pakter|Pactos|المواثيق|संधियाँ',
  alliances: 'Alliances|Alleanze|Alianzas|Allianzen|Alliances|Allianties|Allianser|Alianças|التحالفات|गठबंधन',
  govs: 'Governments|Governi|Gobiernos|Regierungen|Gouvernements|Regeringen|Regeringar|Governos|الحكومات|सरकारें',
  votes: 'Elections|Elezioni|Elecciones|Wahlen|Élections|Verkiezingen|Val|Eleições|الانتخابات|चुनाव',
  vPresident: 'president|presidenza|presidencia|Präsidentschaft|présidence|president|president|presidência|رئاسة|राष्ट्रपति',
  vCongress: 'congress|congresso|congreso|Kongress|congrès|congres|kongress|congresso|كونغرس|कांग्रेस',
  vOpen: 'voting now|si vota ora|se vota ahora|Wahl läuft|vote en cours|stemming loopt|röstning pågår|a votar agora|التصويت الآن|मतदान जारी',
  vFrom: 'from {t}|dal {t}|desde {t}|ab {t}|dès {t}|vanaf {t}|från {t}|a partir de {t}|من {t}|{t} से',
  vDone: 'closed, {n} votes|chiusa, {n} voti|cerrada, {n} votos|beendet, {n} Stimmen|close, {n} votes|gesloten, {n} stemmen|avslutat, {n} röster|encerrada, {n} votos|انتهت، {n} صوتًا|समाप्त, {n} वोट',
  market: 'Market|Mercato|Mercado|Markt|Marché|Markt|Marknad|Mercado|السوق|बाज़ार',
  treasuries: 'Treasuries|Tesori|Tesoros|Staatskassen|Trésors|Schatkisten|Statskassor|Tesouros|الخزائن|कोष',
  transfers: 'Biggest transfers|Bonifici più grandi|Mayores transferencias|Größte Überweisungen|Plus gros virements|Grootste overboekingen|Största överföringarna|Maiores transferências|أكبر التحويلات|सबसे बड़े ट्रांसफ़र',
  donations: 'Most donations from players|Più donazioni dai giocatori|Más donaciones de jugadores|Meiste Spenden von Spielern|Plus de dons de joueurs|Meeste donaties van spelers|Flest donationer från spelare|Mais doações de jogadores|أكثر التبرعات من اللاعبين|खिलाड़ियों से सबसे ज़्यादा दान',
  popul: 'Active players|Giocatori attivi|Jugadores activos|Aktive Spieler|Joueurs actifs|Actieve spelers|Aktiva spelare|Jogadores ativos|اللاعبون النشطون|सक्रिय खिलाड़ी',
  migr: 'Who moved where|Chi si è trasferito|Quién se mudó|Wer umgezogen ist|Qui a déménagé|Wie verhuisde|Vilka som flyttade|Quem se mudou|من انتقل إلى أين|कौन कहाँ गया',
  up: 'Up|Salgono|Suben|Gestiegen|En hausse|Omhoog|Uppåt|A subir|ارتفاع|बढ़े',
  down: 'Down|Scendono|Bajan|Gefallen|En baisse|Omlaag|Nedåt|A descer|انخفاض|घटे',
  official: 'From the developers|Dagli sviluppatori|De los desarrolladores|Von den Entwicklern|Des développeurs|Van de ontwikkelaars|Från utvecklarna|Dos programadores|من المطورين|डेवलपर्स से',
  quiet: 'Nothing to report.|Niente da segnalare.|Nada que contar.|Nichts zu berichten.|Rien à signaler.|Niets te melden.|Inget att rapportera.|Nada a relatar.|لا جديد.|कुछ ख़ास नहीं।',
  allArticles: 'All articles|Tutti gli articoli|Todos los artículos|Alle Artikel|Tous les articles|Alle artikelen|Alla artiklar|Todos os artigos|كل المقالات|सभी लेख',
  footer: 'Written from game data by WarEra+|Scritto dai dati di gioco da WarEra+|Escrito con datos del juego por WarEra+|Aus Spieldaten geschrieben von WarEra+|Rédigé à partir des données du jeu par WarEra+|Geschreven uit speldata door WarEra+|Skriven från speldata av WarEra+|Escrito a partir de dados do jogo por WarEra+|كُتب من بيانات اللعبة بواسطة WarEra+|WarEra+ द्वारा गेम डेटा से लिखा गया',

  // ── Adesso ──────────────────────────────────────────────────
  breaking: 'BREAKING|ULTIM\'ORA|ÚLTIMA HORA|EILMELDUNG|DERNIÈRE HEURE|LAATSTE NIEUWS|SENASTE NYTT|ÚLTIMA HORA|عاجل|ताज़ा ख़बर',
  onField: 'Battles in progress|Battaglie in corso|Batallas en curso|Laufende Schlachten|Batailles en cours|Lopende veldslagen|Pågående strider|Batalhas em curso|معارك جارية|जारी लड़ाइयाँ',
  roundPts: 'Points of the current round|Punti del round in corso|Puntos de la ronda actual|Punkte der laufenden Runde|Points de la manche en cours|Punten van de huidige ronde|Poäng i pågående rond|Pontos da ronda atual|نقاط الجولة الحالية|मौजूदा राउंड के अंक',
  rounds: 'Rounds {a}–{b}|Round {a}–{b}|Rondas {a}–{b}|Runden {a}–{b}|Manches {a}–{b}|Rondes {a}–{b}|Ronder {a}–{b}|Rondas {a}–{b}|الجولات {a}–{b}|राउंड {a}–{b}',
  dmgTot: '{n} damage|{n} danni|{n} de daño|{n} Schaden|{n} dégâts|{n} schade|{n} skada|{n} de dano|{n} ضرر|{n} क्षति',

  // ── Categorie del gioco ─────────────────────────────────────
  c_news: 'News|Notizie|Noticias|Nachrichten|Actualités|Nieuws|Nyheter|Notícias|أخبار|समाचार',
  c_entertainment: 'Entertainment|Intrattenimento|Entretenimiento|Unterhaltung|Divertissement|Entertainment|Underhållning|Entretenimento|ترفيه|मनोरंजन',
  c_politics: 'Politics|Politica|Política|Politik|Politique|Politiek|Politik|Política|سياسة|राजनीति',
  c_begging: 'Begging|Questua|Mendicidad|Betteln|Mendicité|Bedelen|Tiggeri|Mendicância|تسوّل|माँग',
  c_military: 'Military|Militare|Militar|Militär|Militaire|Militair|Militärt|Militar|عسكري|सैन्य',
  c_other: 'Other|Altro|Otros|Sonstiges|Autre|Overig|Övrigt|Outros|أخرى|अन्य',
  c_economy: 'Economy|Economia|Economía|Wirtschaft|Économie|Economie|Ekonomi|Economia|اقتصاد|अर्थव्यवस्था',
  c_guide: 'Guide|Guida|Guía|Anleitung|Guide|Gids|Guide|Guia|دليل|गाइड',
  c_stats: 'Statistics|Statistiche|Estadísticas|Statistik|Statistiques|Statistieken|Statistik|Estatísticas|إحصاءات|आँकड़े',
  c_election: 'Elections|Elezioni|Elecciones|Wahlen|Élections|Verkiezingen|Val|Eleições|انتخابات|चुनाव',
  c_giveaway: 'Giveaways|Giveaway|Sorteos|Verlosungen|Concours|Weggeefacties|Utlottningar|Sorteios|هدايا|गिवअवे',
  c_official: 'Official|Ufficiali|Oficiales|Offiziell|Officiels|Officieel|Officiellt|Oficiais|رسمي|आधिकारिक',
});

export const categoria = (c) => { const s = nT(`c_${c}`); return s.startsWith('c_') ? c : s; };

/** Il nome di una lingua nella lingua di chi legge, con quello che il browser sa già. */
export function lingua(codice) {
  if (codice === 'meow') return 'Meow';
  try {
    const n = new Intl.DisplayNames([getLang()], { type: 'language' }).of(codice);
    return n.charAt(0).toLocaleUpperCase(getLang()) + n.slice(1);
  } catch { return codice; }
}
