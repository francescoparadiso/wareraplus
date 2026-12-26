/* ══════════════════════════════════════════════════════════════
   WarEra+ — Economia: dizionario della SEZIONE
   ------------------------------------------------------------------
   Solo le etichette dello scheletro (titolo, tre schede) e della scheda
   NUOVA, i Prezzi. Le altre due schede portano il loro dizionario da
   prima e non lo perdono: `src/market/i18n.js` per le Rendite, i testi
   dentro `src/eco/main.js` per l'Ottimizzatore. Unire anche quelli
   sarebbe un diff enorme dentro codice che funziona, per zero vantaggi
   all'utente — la regola del repo è che le etichette usate da una vista
   sola stanno in un dizionario di quella vista.
   ══════════════════════════════════════════════════════════════ */

const DICT = {
  en: {
    title: 'Economy', subtitle: 'Prices, production and the industrial optimizer, in one place.',
    tabPrices: 'Goods prices', tabOptimizer: 'Industrial optimizer', tabProduction: 'Production', tabMoney: 'Money', tabCrafting: 'Crafting',
    pricesTitle: 'Goods prices', pricesSub: 'What every resource is worth now, and where that price comes from.',
    search: 'Search a resource…', loading: 'Loading prices…', empty: 'No resource to show.',
    resource: 'Resource', price: 'Price', buyAt: 'Buy at', sellAt: 'Sell at', spread: 'Spread',
    d1: '24h', d7: '7d', d30: '30d', range: 'Range',

    sinceDay: "since {date}", vsCloseTitle: "Last close {last} against the close of {date} ({price})",
    r30: '30 days', r90: '90 days', r365: '1 year', rAll: 'All',
    candles: 'Candles', line: 'Close', updated: 'Updated', refresh: 'Refresh', refreshing: 'Updating…',
    noHistory: 'The price archive is not reachable right now: only the current price is left.',
    coverage: 'The archive starts on {d} — before that nobody was recording.',
    noSeries: 'Not enough candles yet to draw a trend.',
    open: 'Open', high: 'High', low: 'Low', close: 'Close', samples: 'samples',

    vsDay: "vs {date}", exploreHint: "Hover to read a day, click to pin it, ← → to move.",
    raw: 'Raw', product: 'Product', thin: 'Only {n} units at this price',
    gap: 'A day with no candle is a gap, never a zero: the line breaks.',
    backToList: 'All resources', sortBy: 'Sort by', noBook: 'No orders',
  },
  it: {
    title: 'Economia', subtitle: 'Prezzi, produzione e ottimizzatore industriale, in un posto solo.',
    tabPrices: 'Prezzi dei beni', tabOptimizer: 'Ottimizzatore industriale', tabProduction: 'Produzione', tabMoney: 'Soldi', tabCrafting: 'Crafting',
    pricesTitle: 'Prezzi dei beni', pricesSub: 'Quanto vale adesso ogni risorsa, e da dove viene quel prezzo.',
    search: 'Cerca una risorsa…', loading: 'Carico i prezzi…', empty: 'Nessuna risorsa da mostrare.',
    resource: 'Risorsa', price: 'Prezzo', buyAt: 'Compri a', sellAt: 'Vendi a', spread: 'Forbice',
    d1: '24h', d7: '7g', d30: '30g', range: 'Periodo',

    sinceDay: "dal {date}", vsCloseTitle: "Ultima chiusura {last} contro la chiusura del {date} ({price})",
    r30: '30 giorni', r90: '90 giorni', r365: '1 anno', rAll: 'Tutto',
    candles: 'Candele', line: 'Chiusure', updated: 'Aggiornato', refresh: 'Aggiorna', refreshing: 'Aggiorno…',
    noHistory: "L'archivio dei prezzi non è raggiungibile adesso: resta il prezzo di questo momento.",
    coverage: "L'archivio parte dal {d} — prima di allora non stava guardando nessuno.",
    noSeries: 'Non ci sono ancora abbastanza candele per disegnare un andamento.',
    open: 'Apertura', high: 'Massimo', low: 'Minimo', close: 'Chiusura', samples: 'campioni',

    vsDay: "rispetto al {date}", exploreHint: "Passa sopra per leggere un giorno, clic per fissarlo, ← → per spostarti.",
    raw: 'Materia prima', product: 'Prodotto', thin: 'Solo {n} pezzi a questo prezzo',
    gap: 'Un giorno senza candela è un buco, mai uno zero: la linea si spezza.',
    backToList: 'Tutte le risorse', sortBy: 'Ordina per', noBook: 'Nessun ordine',
  },
  es: {
    title: 'Economía', subtitle: 'Precios, producción y optimizador industrial, en un solo sitio.',
    tabPrices: 'Precios de bienes', tabOptimizer: 'Optimizador industrial', tabProduction: 'Producción', tabMoney: 'Dinero', tabCrafting: 'Crafteo',
    pricesTitle: 'Precios de bienes', pricesSub: 'Cuánto vale ahora cada recurso, y de dónde viene ese precio.',
    search: 'Buscar un recurso…', loading: 'Cargando precios…', empty: 'Ningún recurso que mostrar.',
    resource: 'Recurso', price: 'Precio', buyAt: 'Compras a', sellAt: 'Vendes a', spread: 'Horquilla',
    d1: '24h', d7: '7d', d30: '30d', range: 'Periodo',

    sinceDay: "desde el {date}", vsCloseTitle: "Último cierre {last} frente al cierre del {date} ({price})",
    r30: '30 días', r90: '90 días', r365: '1 año', rAll: 'Todo',
    candles: 'Velas', line: 'Cierres', updated: 'Actualizado', refresh: 'Actualizar', refreshing: 'Actualizando…',
    noHistory: 'El archivo de precios no está disponible ahora: queda el precio actual.',
    coverage: 'El archivo empieza el {d} — antes nadie estaba mirando.',
    noSeries: 'Aún no hay suficientes velas para dibujar una tendencia.',
    open: 'Apertura', high: 'Máximo', low: 'Mínimo', close: 'Cierre', samples: 'muestras',

    vsDay: "vs. {date}", exploreHint: "Pasa el ratón para leer un día, clic para fijarlo, ← → para moverte.",
    raw: 'Materia prima', product: 'Producto', thin: 'Solo {n} unidades a este precio',
    gap: 'Un día sin vela es un hueco, nunca un cero: la línea se corta.',
    backToList: 'Todos los recursos', sortBy: 'Ordenar por', noBook: 'Sin órdenes',
  },
  de: {
    title: 'Wirtschaft', subtitle: 'Preise, Produktion und Industrie-Optimierer, an einem Ort.',
    tabPrices: 'Warenpreise', tabOptimizer: 'Industrie-Optimierer', tabProduction: 'Produktion', tabMoney: 'Geld', tabCrafting: 'Crafting',
    pricesTitle: 'Warenpreise', pricesSub: 'Was jede Ressource jetzt wert ist – und woher der Preis kommt.',
    search: 'Ressource suchen…', loading: 'Preise werden geladen…', empty: 'Keine Ressource anzuzeigen.',
    resource: 'Ressource', price: 'Preis', buyAt: 'Kaufst du für', sellAt: 'Verkaufst du für', spread: 'Spanne',
    d1: '24 Std', d7: '7 T', d30: '30 T', range: 'Zeitraum',

    sinceDay: "seit {date}", vsCloseTitle: "Letzter Schluss {last} gegenüber dem Schluss vom {date} ({price})",
    r30: '30 Tage', r90: '90 Tage', r365: '1 Jahr', rAll: 'Alles',
    candles: 'Kerzen', line: 'Schlusskurse', updated: 'Aktualisiert', refresh: 'Aktualisieren', refreshing: 'Aktualisiere…',
    noHistory: 'Das Preisarchiv ist gerade nicht erreichbar: es bleibt der aktuelle Preis.',
    coverage: 'Das Archiv beginnt am {d} — davor hat niemand mitgeschrieben.',
    noSeries: 'Noch zu wenige Kerzen für einen Verlauf.',
    open: 'Eröffnung', high: 'Hoch', low: 'Tief', close: 'Schluss', samples: 'Messungen',

    vsDay: "ggü. {date}", exploreHint: "Überfahren zum Lesen, Klick zum Fixieren, ← → zum Wechseln.",
    raw: 'Rohstoff', product: 'Produkt', thin: 'Nur {n} Stück zu diesem Preis',
    gap: 'Ein Tag ohne Kerze ist eine Lücke, nie eine Null: die Linie bricht ab.',
    backToList: 'Alle Ressourcen', sortBy: 'Sortieren nach', noBook: 'Keine Aufträge',
  },
  fr: {
    title: 'Économie', subtitle: 'Prix, production et optimiseur industriel, au même endroit.',
    tabPrices: 'Prix des biens', tabOptimizer: 'Optimiseur industriel', tabProduction: 'Production', tabMoney: 'Argent', tabCrafting: 'Craft',
    pricesTitle: 'Prix des biens', pricesSub: "Ce que vaut chaque ressource maintenant, et d'où vient ce prix.",
    search: 'Chercher une ressource…', loading: 'Chargement des prix…', empty: 'Aucune ressource à afficher.',
    resource: 'Ressource', price: 'Prix', buyAt: 'Tu achètes à', sellAt: 'Tu vends à', spread: 'Écart',
    d1: '24 h', d7: '7 j', d30: '30 j', range: 'Période',

    sinceDay: "depuis le {date}", vsCloseTitle: "Dernière clôture {last} contre la clôture du {date} ({price})",
    r30: '30 jours', r90: '90 jours', r365: '1 an', rAll: 'Tout',
    candles: 'Chandeliers', line: 'Clôtures', updated: 'Mis à jour', refresh: 'Actualiser', refreshing: 'Actualisation…',
    noHistory: "L'archive des prix est injoignable : il reste le prix actuel.",
    coverage: "L'archive commence le {d} — avant, personne ne regardait.",
    noSeries: 'Pas encore assez de chandeliers pour tracer une tendance.',
    open: 'Ouverture', high: 'Haut', low: 'Bas', close: 'Clôture', samples: 'relevés',

    vsDay: "vs {date}", exploreHint: "Survole pour lire un jour, clic pour le fixer, ← → pour te déplacer.",
    raw: 'Matière première', product: 'Produit', thin: 'Seulement {n} unités à ce prix',
    gap: 'Un jour sans chandelier est un trou, jamais un zéro : la ligne se coupe.',
    backToList: 'Toutes les ressources', sortBy: 'Trier par', noBook: 'Aucun ordre',
  },
  nl: {
    title: 'Economie', subtitle: 'Prijzen, productie en industriële optimizer, op één plek.',
    tabPrices: 'Goederenprijzen', tabOptimizer: 'Industriële optimizer', tabProduction: 'Productie', tabMoney: 'Geld', tabCrafting: 'Crafting',
    pricesTitle: 'Goederenprijzen', pricesSub: 'Wat elke grondstof nu waard is, en waar die prijs vandaan komt.',
    search: 'Zoek een grondstof…', loading: 'Prijzen laden…', empty: 'Geen grondstof om te tonen.',
    resource: 'Grondstof', price: 'Prijs', buyAt: 'Je koopt voor', sellAt: 'Je verkoopt voor', spread: 'Spread',
    d1: '24u', d7: '7d', d30: '30d', range: 'Periode',

    sinceDay: "sinds {date}", vsCloseTitle: "Laatste slot {last} tegenover de slot van {date} ({price})",
    r30: '30 dagen', r90: '90 dagen', r365: '1 jaar', rAll: 'Alles',
    candles: 'Kaarsen', line: 'Slotkoersen', updated: 'Bijgewerkt', refresh: 'Vernieuwen', refreshing: 'Bijwerken…',
    noHistory: 'Het prijsarchief is nu niet bereikbaar: alleen de huidige prijs blijft over.',
    coverage: 'Het archief begint op {d} — daarvoor keek niemand mee.',
    noSeries: 'Nog te weinig kaarsen voor een verloop.',
    open: 'Open', high: 'Hoog', low: 'Laag', close: 'Slot', samples: 'metingen',

    vsDay: "t.o.v. {date}", exploreHint: "Beweeg erover om een dag te lezen, klik om vast te zetten, ← → om te verschuiven.",
    raw: 'Grondstof', product: 'Product', thin: 'Maar {n} stuks tegen deze prijs',
    gap: 'Een dag zonder kaars is een gat, nooit een nul: de lijn breekt.',
    backToList: 'Alle grondstoffen', sortBy: 'Sorteer op', noBook: 'Geen orders',
  },
  sv: {
    title: 'Ekonomi', subtitle: 'Priser, produktion och industrioptimerare, på ett ställe.',
    tabPrices: 'Varupriser', tabOptimizer: 'Industrioptimerare', tabProduction: 'Produktion', tabMoney: 'Pengar', tabCrafting: 'Crafting',
    pricesTitle: 'Varupriser', pricesSub: 'Vad varje resurs är värd nu, och varifrån priset kommer.',
    search: 'Sök en resurs…', loading: 'Laddar priser…', empty: 'Ingen resurs att visa.',
    resource: 'Resurs', price: 'Pris', buyAt: 'Du köper för', sellAt: 'Du säljer för', spread: 'Spread',
    d1: '24 tim', d7: '7 d', d30: '30 d', range: 'Period',

    sinceDay: "sedan {date}", vsCloseTitle: "Senaste stängning {last} mot stängningen {date} ({price})",
    r30: '30 dagar', r90: '90 dagar', r365: '1 år', rAll: 'Allt',
    candles: 'Ljus', line: 'Stängning', updated: 'Uppdaterad', refresh: 'Uppdatera', refreshing: 'Uppdaterar…',
    noHistory: 'Prisarkivet går inte att nå nu: bara dagens pris återstår.',
    coverage: 'Arkivet börjar {d} — innan dess tittade ingen.',
    noSeries: 'Ännu för få ljus för att rita en trend.',
    open: 'Öppning', high: 'Högsta', low: 'Lägsta', close: 'Stängning', samples: 'mätningar',

    vsDay: "mot {date}", exploreHint: "För muspekaren över för att läsa en dag, klicka för att låsa, ← → för att flytta.",
    raw: 'Råvara', product: 'Produkt', thin: 'Bara {n} enheter till det här priset',
    gap: 'En dag utan ljus är ett hål, aldrig en nolla: linjen bryts.',
    backToList: 'Alla resurser', sortBy: 'Sortera efter', noBook: 'Inga order',
  },
  pt: {
    title: 'Economia', subtitle: 'Preços, produção e otimizador industrial, num só lugar.',
    tabPrices: 'Preços dos bens', tabOptimizer: 'Otimizador industrial', tabProduction: 'Produção', tabMoney: 'Dinheiro', tabCrafting: 'Crafting',
    pricesTitle: 'Preços dos bens', pricesSub: 'Quanto vale agora cada recurso, e de onde vem esse preço.',
    search: 'Procurar um recurso…', loading: 'A carregar preços…', empty: 'Nenhum recurso a mostrar.',
    resource: 'Recurso', price: 'Preço', buyAt: 'Compras a', sellAt: 'Vendes a', spread: 'Diferencial',
    d1: '24h', d7: '7d', d30: '30d', range: 'Período',

    sinceDay: "desde {date}", vsCloseTitle: "Último fecho {last} contra o fecho de {date} ({price})",
    r30: '30 dias', r90: '90 dias', r365: '1 ano', rAll: 'Tudo',
    candles: 'Velas', line: 'Fechos', updated: 'Atualizado', refresh: 'Atualizar', refreshing: 'A atualizar…',
    noHistory: 'O arquivo de preços não está acessível agora: fica o preço atual.',
    coverage: 'O arquivo começa a {d} — antes disso ninguém estava a registar.',
    noSeries: 'Ainda não há velas suficientes para desenhar uma tendência.',
    open: 'Abertura', high: 'Máximo', low: 'Mínimo', close: 'Fecho', samples: 'amostras',

    vsDay: "vs. {date}", exploreHint: "Passa por cima para ler um dia, clica para fixar, ← → para mudar.",
    raw: 'Matéria-prima', product: 'Produto', thin: 'Apenas {n} unidades a este preço',
    gap: 'Um dia sem vela é um buraco, nunca um zero: a linha parte-se.',
    backToList: 'Todos os recursos', sortBy: 'Ordenar por', noBook: 'Sem ordens',
  },
  ar: {
    title: 'الاقتصاد', subtitle: 'الأسعار والإنتاج والمُحسِّن الصناعي، في مكان واحد.',
    tabPrices: 'أسعار السلع', tabOptimizer: 'مُحسِّن صناعي', tabProduction: 'الإنتاج', tabMoney: 'المال', tabCrafting: 'التصنيع',
    pricesTitle: 'أسعار السلع', pricesSub: 'كم تساوي كل مادة الآن، ومن أين جاء هذا السعر.',
    search: 'ابحث عن مادة…', loading: 'جارٍ تحميل الأسعار…', empty: 'لا توجد مادة لعرضها.',
    resource: 'المادة', price: 'السعر', buyAt: 'تشتري بـ', sellAt: 'تبيع بـ', spread: 'الفارق',
    d1: '٢٤ س', d7: '٧ أيام', d30: '٣٠ يوم', range: 'المدة',

    sinceDay: "منذ {date}", vsCloseTitle: "آخر إغلاق {last} مقابل إغلاق {date} ({price})",
    r30: '٣٠ يوماً', r90: '٩٠ يوماً', r365: 'سنة', rAll: 'الكل',
    candles: 'شموع', line: 'الإغلاق', updated: 'محدَّث', refresh: 'تحديث', refreshing: 'جارٍ التحديث…',
    noHistory: 'أرشيف الأسعار غير متاح الآن: يبقى سعر هذه اللحظة.',
    coverage: 'يبدأ الأرشيف في {d} — قبل ذلك لم يكن أحد يسجّل.',
    noSeries: 'لا توجد شموع كافية بعد لرسم الاتجاه.',
    open: 'الافتتاح', high: 'الأعلى', low: 'الأدنى', close: 'الإغلاق', samples: 'عيّنات',

    vsDay: "مقارنة بـ {date}", exploreHint: "مرّر المؤشر لقراءة يوم، انقر لتثبيته، ← → للتنقل.",
    raw: 'مادة خام', product: 'منتج', thin: 'فقط {n} قطعة بهذا السعر',
    gap: 'يوم بلا شمعة هو فجوة وليس صفراً: الخط ينقطع.',
    backToList: 'كل المواد', sortBy: 'ترتيب حسب', noBook: 'لا أوامر',
  },
  hi: {
    title: 'अर्थव्यवस्था',
    subtitle: 'क़ीमतें, उत्पादन और औद्योगिक ऑप्टिमाइज़र, एक ही जगह।',
    tabPrices: 'वस्तुओं की क़ीमतें',
    tabOptimizer: 'औद्योगिक ऑप्टिमाइज़र',
    tabProduction: 'उत्पादन',
    tabMoney: 'पैसा',
    tabCrafting: 'क्राफ्टिंग',
    pricesTitle: 'वस्तुओं की क़ीमतें',
    pricesSub: 'हर संसाधन का अभी का मूल्य, और वह क़ीमत कहाँ से आती है।',
    search: 'संसाधन खोजें…',
    loading: 'क़ीमतें लोड हो रही हैं…',
    empty: 'दिखाने को कोई संसाधन नहीं।',
    resource: 'संसाधन',
    price: 'क़ीमत',
    buyAt: 'ख़रीद क़ीमत',
    sellAt: 'बिक्री क़ीमत',
    spread: 'अंतर',
    d1: '24h',
    d7: '7d',
    d30: '30d',
    range: 'दायरा',
    sinceDay: '{date} से',
    vsCloseTitle: 'आख़िरी बंद भाव {last}, {date} के बंद भाव ({price}) की तुलना में',
    r30: '30 दिन',
    r90: '90 दिन',
    r365: '1 वर्ष',
    rAll: 'सभी',
    candles: 'कैंडल',
    line: 'बंद करें',
    updated: 'अपडेट हुआ',
    refresh: 'ताज़ा करें',
    refreshing: 'अपडेट हो रहा है…',
    noHistory: 'क़ीमतों का संग्रह अभी उपलब्ध नहीं: केवल वर्तमान क़ीमत बची है।',
    coverage: 'संग्रह {d} से शुरू होता है — उससे पहले कोई दर्ज नहीं कर रहा था।',
    noSeries: 'रुझान दिखाने के लिए अभी पर्याप्त कैंडल नहीं हैं।',
    open: 'खुला भाव',
    high: 'उच्च',
    low: 'निम्न',
    close: 'बंद करें',
    samples: 'नमूने',
    vsDay: 'बनाम {date}',
    exploreHint: 'दिन पढ़ने के लिए कर्सर ले जाएँ, रोकने के लिए क्लिक करें, आगे-पीछे जाने के लिए ← →।',
    raw: 'कच्चा',
    product: 'उत्पाद',
    thin: 'इस क़ीमत पर केवल {n} इकाइयाँ',
    gap: 'बिना कैंडल वाला दिन ख़ाली जगह है, शून्य नहीं: रेखा टूट जाती है।',
    backToList: 'सभी संसाधन',
    sortBy: 'क्रम',
    noBook: 'कोई ऑर्डर नहीं',
  },
};

function lang() {
  const l = (localStorage.getItem('we_lang') || navigator.language || 'en').slice(0, 2).toLowerCase();
  return DICT[l] ? l : 'en';
}

/** `ecoT('coverage', { d: '9 apr' })` — stessa firma dei dizionari locali
 *  delle altre viste (mu, nations, battles, market). */
export function ecoT(key, vars) {
  const d = DICT[lang()] || DICT.en;
  let s = d[key] ?? DICT.en[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  return s;
}
