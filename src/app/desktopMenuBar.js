/* ══════════════════════════════════════════════════════════════
   WarEra+ — Barra menù desktop (TEST, desktop-only)
   ------------------------------------------------------------------
   Barra fissa SOPRA il ticker, estetica "dashboard militare": dark,
   compatta, icone flat (SVG currentColor) che si illuminano in
   hover/attivo. Menù a tendina senza bordi, apertura in hover. Search
   come command box (⌘K). Battaglie/Time machine come bottoni evidenti
   (contornati, rosso/ambra). Tema chiaro: variante "mappa antica".

   PURAMENTE ADDITIVO e reversibile. Tre tecniche a rischio minimo:
   1) DELEGA (.click() sui controlli originali) per modi, approfondimenti,
      battaglie, time machine — stato letto dalle classi che il codice
      Diplomacy già gestisce (MutationObserver).
   2) PROXY (checkbox nuove che pilotano quelle reali) per i 4 switch.
   3) RILOCAZIONE DOM reversibile per NAP e #wp-top-controls.

   Tutto gated su matchMedia('(min-width: 769px)'): sotto la soglia è
   display:none e i nodi rilocati tornano al loro posto → mobile identico.

   i18n: le etichette NUOVE della barra hanno un mini-dizionario locale
   (MB_DICT) invece di sporcare src/shared/i18n.js — così il test resta
   self-contained. Si ritraducono all'evento 'wareraplus:langchange'. Gli
   switch proxy usano invece le chiavi data-i18n condivise (già esistenti),
   tradotte da applyTranslations().
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { renderMap, setColoringMode } from '../diplomacy/map.js';
import { openPoliticalView, closePoliticalView } from './politicalOverlay.js';
import { openEconomyView, closeEconomyView, isEconomyViewOpen } from './economyOverlay.js';
import { openBattlesView, closeBattlesView, isBattlesViewOpen } from './battlesOverlay.js';
import { openAccordiView, closeAccordiView, isAccordiViewOpen } from './accordiOverlay.js';
import { openNewsView, closeNewsView, isNewsViewOpen } from './newsOverlay.js';
import { openMuView, closeMuView, isMuViewOpen } from './muOverlay.js';
import { openNationsView, isNationsViewOpen, closeNationsView } from './nationsOverlay.js';
import { openPlayersView, isPlayersViewOpen, closePlayersView } from './playersOverlay.js';
import { openTournamentView, isTournamentViewOpen, closeTournamentView } from './tournamentOverlay.js';
import { openGuideView, isGuideViewOpen, closeGuideView } from './guideOverlay.js';
import { openToolsView, isToolsViewOpen, closeToolsView } from './toolsOverlay.js';
import { openPrivateView, closePrivateView, isPrivateViewOpen } from './privateOverlay.js';
import { fetchMuDirectory, getCachedDirectory, getCachedMu } from '../mu/api.js';
import { trackEvent } from '../shared/analytics.js';
import { getLang } from '../shared/i18n.js';
import { getPinned, getMuPinMeta, isPinned, togglePin } from './pins.js';
import { buildMeBlock } from './meWidget.js';

const FLAG_BASE = 'https://media.warera.io/images/flags';

// ══ i18n locale della barra ═══════════════════════════════════════
const MB_DICT = {
  en: { views: 'Views', insights: 'Insights', settings: 'Settings', battles: 'Battles', timeMachine: 'Time machine', diplomacy: 'Diplomacy', alliances: 'Alliances', sphere: 'Sphere', damage: 'Weekly Dmg', population: 'Population', production: 'Production', contested: 'Contested', warIntensity: 'War history', playstyle: 'War vs Eco', elections: "Elections", politics: 'Politics', migration: 'Migration', funding: 'Funding', battleBonus: 'Battle bonus', allianceStats: 'Alliance stats', economy: 'Economy', battleArchive: 'Battle archive', accordi: 'Agreements', news: 'News', searchPh: 'Search nation or alliance…', groupNations: 'Nations', groupAlliances: 'Alliances', noResults: 'No results', favorites: 'Favorites', back: 'Back', home: 'Map', muExplorer: 'Military Units', nationStats: 'Nation stats', players: 'Players', tournament: 'Tournaments', howTo: 'How to use', otherTools: 'Other tools', privateArea: 'Reserved area', groupMus: 'Military units', noFavorites: 'No pinned items yet' },
  it: { views: 'Viste mappa', insights: 'Approfondimenti', settings: 'Impostazioni', battles: 'Battaglie', timeMachine: 'Time machine', diplomacy: 'Diplomazia', alliances: 'Alleanze', sphere: 'Sfera', damage: 'Danni Sett.', population: 'Popolazione', production: 'Produzione', contested: 'Regioni contese', warIntensity: 'Storico bellico', playstyle: 'Guerra vs Eco', elections: "Elezioni", politics: 'Politica', migration: 'Migrazioni', funding: 'Finanziamenti', battleBonus: 'Bonus battaglia', allianceStats: 'Statistiche alleanze', economy: 'Economia', battleArchive: 'Archivio battaglie', accordi: 'Accordi', news: 'News', searchPh: 'Cerca nazione o alleanza…', groupNations: 'Nazioni', groupAlliances: 'Alleanze', noResults: 'Nessun risultato', favorites: 'Preferiti', back: 'Indietro', home: 'Mappa', muExplorer: 'Unità Militari', nationStats: 'Statistiche nazioni', players: 'Giocatori', tournament: 'Tornei', howTo: 'Come si usa', otherTools: 'Altri strumenti', privateArea: 'Area riservata', groupMus: 'Unità militari', noFavorites: 'Nessun elemento salvato' },
  es: { views: 'Vistas', insights: 'Análisis', settings: 'Ajustes', battles: 'Batallas', timeMachine: 'Time machine', diplomacy: 'Diplomacia', alliances: 'Alianzas', sphere: 'Esfera', damage: 'Daño Sem.', population: 'Población', production: 'Producción', contested: 'Regiones disputadas', warIntensity: 'Histórico bélico', playstyle: 'Guerra vs Eco', elections: "Elecciones", politics: 'Política', migration: 'Migraciones', funding: 'Financiación', battleBonus: 'Bonus de batalla', allianceStats: 'Estadísticas de alianzas', economy: 'Economía', battleArchive: 'Archivo de batallas', accordi: 'Acuerdos', news: 'News', searchPh: 'Buscar nación o alianza…', groupNations: 'Naciones', groupAlliances: 'Alianzas', noResults: 'Sin resultados', favorites: 'Favoritos', back: 'Atrás', home: 'Mapa', muExplorer: 'Unidades Militares', nationStats: 'Estadísticas de naciones', players: 'Jugadores', tournament: 'Torneos', howTo: 'Cómo se usa', otherTools: 'Otras herramientas', privateArea: 'Área reservada', groupMus: 'Unidades militares', noFavorites: 'Aún no hay elementos guardados' },
  de: { views: 'Ansichten', insights: 'Einblicke', settings: 'Einstellungen', battles: 'Schlachten', timeMachine: 'Zeitmaschine', diplomacy: 'Diplomatie', alliances: 'Bündnisse', sphere: 'Sphäre', damage: 'Wöch. Schaden', population: 'Bevölkerung', production: 'Produktion', contested: 'Umkämpfte Regionen', warIntensity: 'Kriegsgeschichte', playstyle: 'Krieg vs Eco', elections: "Wahlen", politics: 'Politik', migration: 'Migration', funding: 'Finanzierung', battleBonus: 'Schlachtbonus', allianceStats: 'Bündnisstatistiken', economy: 'Wirtschaft', battleArchive: 'Schlachtenarchiv', accordi: 'Abkommen', news: 'News', searchPh: 'Nation oder Bündnis suchen…', groupNations: 'Nationen', groupAlliances: 'Bündnisse', noResults: 'Keine Ergebnisse', favorites: 'Favoriten', back: 'Zurück', home: 'Karte', muExplorer: 'Militäreinheiten', nationStats: 'Nationsstatistiken', players: 'Spieler', tournament: 'Turniere', howTo: 'Anleitung', otherTools: 'Weitere Tools', privateArea: 'Geschützter Bereich', groupMus: 'Militäreinheiten', noFavorites: 'Noch nichts angeheftet' },
  fr: { views: 'Vues', insights: 'Analyses', settings: 'Paramètres', battles: 'Batailles', timeMachine: 'Time machine', diplomacy: 'Diplomatie', alliances: 'Alliances', sphere: 'Sphère', damage: 'Dégâts Hebdo.', population: 'Population', production: 'Production', contested: 'Régions disputées', warIntensity: 'Historique de guerre', playstyle: 'Guerre vs Éco', elections: "Élections", politics: 'Politique', migration: 'Migrations', funding: 'Financements', battleBonus: 'Bonus de bataille', allianceStats: 'Stats des alliances', economy: 'Économie', battleArchive: 'Archives des batailles', accordi: 'Accords', news: 'News', searchPh: 'Rechercher nation ou alliance…', groupNations: 'Nations', groupAlliances: 'Alliances', noResults: 'Aucun résultat', favorites: 'Favoris', back: 'Retour', home: 'Carte', muExplorer: 'Unités Militaires', nationStats: 'Statistiques des nations', players: 'Joueurs', tournament: 'Tournois', howTo: "Mode d'emploi", otherTools: 'Autres outils', privateArea: 'Espace réservé', groupMus: 'Unités militaires', noFavorites: 'Aucun élément épinglé' },
  nl: { views: 'Weergaven', insights: 'Inzichten', settings: 'Instellingen', battles: 'Veldslagen', timeMachine: 'Tijdmachine', diplomacy: 'Diplomatie', alliances: 'Bondgenootschappen', sphere: 'Invloedssfeer', damage: 'Wekel. Schade', population: 'Bevolking', production: 'Productie', contested: 'Betwiste regio’s', warIntensity: 'Oorlogsgeschiedenis', playstyle: 'Oorlog vs Eco', elections: "Verkiezingen", politics: 'Politiek', migration: 'Migratie', funding: 'Financiering', battleBonus: 'Slagbonus', allianceStats: 'Alliantiestatistieken', economy: 'Economie', battleArchive: 'Slagarchief', accordi: 'Akkoorden', news: 'News', searchPh: 'Zoek natie of alliantie…', groupNations: 'Naties', groupAlliances: 'Bondgenootschappen', noResults: 'Geen resultaten', favorites: 'Favorieten', back: 'Terug', home: 'Kaart', muExplorer: 'Militaire Eenheden', nationStats: 'Natiestatistieken', players: 'Spelers', tournament: 'Toernooien', howTo: 'Uitleg', otherTools: 'Andere tools', privateArea: 'Besloten gedeelte', groupMus: 'Militaire eenheden', noFavorites: 'Nog niets vastgezet' },
  sv: { views: 'Vyer', insights: 'Insikter', settings: 'Inställningar', battles: 'Strider', timeMachine: 'Tidsmaskin', diplomacy: 'Diplomati', alliances: 'Allianser', sphere: 'Sfär', damage: 'Veckoskada', population: 'Befolkning', production: 'Produktion', contested: 'Omstridda regioner', warIntensity: 'Krigshistorik', playstyle: 'Krig vs Eco', elections: "Val", politics: 'Politik', migration: 'Migration', funding: 'Finansiering', battleBonus: 'Stridsbonus', allianceStats: 'Alliansstatistik', economy: 'Ekonomi', battleArchive: 'Stridsarkiv', accordi: 'Avtal', news: 'News', searchPh: 'Sök nation eller allians…', groupNations: 'Nationer', groupAlliances: 'Allianser', noResults: 'Inga resultat', favorites: 'Favoriter', back: 'Tillbaka', home: 'Karta', muExplorer: 'Militära Enheter', nationStats: 'Nationsstatistik', players: 'Spelare', tournament: 'Turneringar', howTo: 'Så funkar det', otherTools: 'Andra verktyg', privateArea: 'Slutet område', groupMus: 'Militära enheter', noFavorites: 'Inget fäst ännu' },
  pt: { views: 'Vistas', insights: 'Análises', settings: 'Definições', battles: 'Batalhas', timeMachine: 'Máquina do tempo', diplomacy: 'Diplomacia', alliances: 'Alianças', sphere: 'Esfera', damage: 'Dano Sem.', population: 'População', production: 'Produção', contested: 'Regiões disputadas', warIntensity: 'Histórico bélico', playstyle: 'Guerra vs Eco', elections: "Eleições", politics: 'Política', migration: 'Migrações', funding: 'Financiamentos', battleBonus: 'Bônus de batalha', allianceStats: 'Estatísticas de alianças', economy: 'Economia', battleArchive: 'Arquivo de batalhas', accordi: 'Acordos', news: 'News', searchPh: 'Procurar nação ou aliança…', groupNations: 'Nações', groupAlliances: 'Alianças', noResults: 'Sem resultados', favorites: 'Favoritos', back: 'Voltar', home: 'Mapa', muExplorer: 'Unidades Militares', nationStats: 'Estatísticas das nações', players: 'Jogadores', tournament: 'Torneios', howTo: 'Como usar', otherTools: 'Outras ferramentas', privateArea: 'Área reservada', groupMus: 'Unidades militares', noFavorites: 'Nada fixado ainda' },
  ar: { views: 'العروض', insights: 'رؤى', settings: 'الإعدادات', battles: 'المعارك', timeMachine: 'آلة الزمن', diplomacy: 'الدبلوماسية', alliances: 'التحالفات', sphere: 'النطاق', damage: 'الضرر الأسبوعي', population: 'السكان', production: 'الإنتاج', contested: 'المناطق المتنازع عليها', warIntensity: 'تاريخ الحرب', playstyle: 'حرب مقابل اقتصاد', elections: "الانتخابات", politics: 'السياسة', migration: 'الهجرة', funding: 'التمويل', battleBonus: 'مكافأة المعركة', allianceStats: 'إحصاءات التحالفات', economy: 'الاقتصاد', battleArchive: 'أرشيف المعارك', accordi: 'الاتفاقيات', news: 'الأخبار', searchPh: 'ابحث عن دولة أو تحالف…', groupNations: 'الدول', groupAlliances: 'التحالفات', noResults: 'لا نتائج', favorites: 'المفضلة', back: 'رجوع', home: 'الخريطة', muExplorer: 'الوحدات العسكرية', nationStats: 'إحصاءات الدول', players: 'اللاعبون', tournament: 'البطولات', howTo: 'كيفية الاستخدام', otherTools: 'أدوات أخرى', privateArea: 'المنطقة الخاصة', groupMus: 'الوحدات العسكرية', noFavorites: 'لا عناصر مثبتة بعد' },
  hi: { views: 'दृश्य', insights: 'विश्लेषण', settings: 'सेटिंग्स', battles: 'लड़ाइयाँ', timeMachine: 'टाइम मशीन', diplomacy: 'कूटनीति', alliances: 'गठबंधन', sphere: 'प्रभाव क्षेत्र', damage: 'साप्ताहिक क्षति', population: 'जनसंख्या', production: 'उत्पादन', contested: 'विवादित', warIntensity: 'युद्ध इतिहास', playstyle: 'युद्ध बनाम अर्थव्यवस्था', elections: 'चुनाव', politics: 'राजनीति', migration: 'प्रवासन', funding: 'वित्तपोषण', battleBonus: 'लड़ाई बोनस', allianceStats: 'गठबंधन आँकड़े', economy: 'अर्थव्यवस्था', battleArchive: 'लड़ाइयों का संग्रह', accordi: 'समझौते', news: 'समाचार', searchPh: 'राष्ट्र या गठबंधन खोजें…', groupNations: 'राष्ट्र', groupAlliances: 'गठबंधन', noResults: 'कोई परिणाम नहीं', favorites: 'पसंदीदा', back: 'वापस', home: 'मानचित्र', muExplorer: 'सैन्य यूनिटें', nationStats: 'राष्ट्र आँकड़े', players: 'खिलाड़ी', tournament: 'टूर्नामेंट', howTo: 'उपयोग कैसे करें', otherTools: 'अन्य टूल', privateArea: 'आरक्षित क्षेत्र', groupMus: 'सैन्य यूनिटें', noFavorites: 'अभी कुछ पिन नहीं किया गया' },
};
function mbT(key) {
  return MB_DICT[getLang()]?.[key] ?? MB_DICT.en[key] ?? key;
}
// Registri {span/el, key} per ritradurre al cambio lingua.
const i18nRegistry = [];
const i18nTitles = [];
function regSpan(key) {
  const s = document.createElement('span');
  s.textContent = mbT(key);
  i18nRegistry.push({ el: s, key });
  return s;
}
// Le label degli switch originali (index.html) iniziano con un'emoji
// (🏷️/🏳️/⚔️/🚫): stona con le icone flat (SVG currentColor) del resto della
// barra. Le stacchiamo per i proxy della barra — l'originale nel menù
// laterale resta intatto.
function stripLeadingEmoji(s) {
  return (s || '').replace(/^[\p{Extended_Pictographic}️‍\s]+/u, '').trim();
}
// {span, realLabel, fallback} degli switch Impostazioni: il testo si prende
// dalla label reale (già tradotta da applyTranslations) e si ripulisce
// dall'emoji ad ogni cambio lingua — vedi translateBar.
const proxyLabels = [];
function translateBar() {
  i18nRegistry.forEach(({ el, key }) => { el.textContent = mbT(key); });
  i18nTitles.forEach(({ el, key }) => { el.title = mbT(key); });
  proxyLabels.forEach(({ span, realLabel, fallback }) => {
    span.textContent = stripLeadingEmoji(realLabel?.textContent || fallback);
  });
  if (searchInput) searchInput.placeholder = mbT('searchPh');
}

// ---- Rilocazione DOM reversibile ---------------------------------
const relocStash = new Map();
function relocate(el, target) {
  if (!el || relocStash.has(el)) return;
  relocStash.set(el, { parent: el.parentNode, next: el.nextSibling, style: el.getAttribute('style') });
  el.removeAttribute('style');
  target.appendChild(el);
}
function restore(el) {
  const s = relocStash.get(el);
  if (!s) return;
  if (s.style != null) el.setAttribute('style', s.style); else el.removeAttribute('style');
  if (s.next && s.next.parentNode === s.parent) s.parent.insertBefore(el, s.next);
  else if (s.parent) s.parent.appendChild(el);
  relocStash.delete(el);
}

// ---- Helper DOM ---------------------------------------------------
function el(tag, cls, attrs = {}) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'text') n.textContent = v;
    else n.setAttribute(k, v);
  }
  return n;
}
function nationFlagCode(n) {
  const label = state.labelsData?.find(l => l.properties?.countryId === n._id);
  return (label?.properties?.countryCode || n.code || '').toLowerCase();
}

// ---- Icone flat (SVG, stroke=currentColor) -----------------------
const ICON_PATHS = {
  map: '<polygon points="1 6 8 3 16 6 23 3 23 18 16 21 8 18 1 21"/><line x1="8" y1="3" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="21"/>',
  insights: '<line x1="6" y1="20" x2="6" y2="15"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="18" y1="20" x2="18" y2="10"/>',
  settings: '<line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/>',
  swords: '<polyline points="14.5 17.5 3 6 3 3 6 3 17.5 14.5"/><line x1="13" y1="19" x2="19" y2="13"/><line x1="16" y1="16" x2="20" y2="20"/><line x1="19" y1="21" x2="21" y2="19"/><polyline points="14.5 6.5 18 3 21 3 21 6 17.5 9.5"/><line x1="5" y1="14" x2="9" y2="18"/><line x1="7" y1="17" x2="4" y2="20"/><line x1="3" y1="19" x2="5" y2="21"/>',
  handshake: '<path d="m11 17 2 2a1 1 0 1 0 3-3"/><path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/><path d="m21 3 1 11h-2"/><path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/><path d="M3 4h8"/>',
  history: '<path d="M3 3v5h5"/><path d="M3.05 13A9 9 0 1 0 6 5.3L3 8"/><path d="M12 7v5l4 2"/>',
  search: '<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>',
  caret: '<polyline points="6 9 12 15 18 9"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  layers: '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.5"/>',
  flame: '<path d="M12 2c1 3.5 4 5 4 8.5a4 4 0 1 1-8 0c0-1.2.5-2 .5-2C9 11 10 11 10 11c0-2.5 1-4.5 2-6z"/>',
  flag: '<path d="M4 21V4"/><path d="M4 4h11l-1.6 3.5L15 11H4z"/>',
  burst: '<path d="M12 2l2.2 5.2L20 6l-3.2 4.4L21 14l-5.6.6L14 20l-3-4.3L7 20l-1.4-5.4L1 14l4.2-3.6L2 6l5.8 1.2z"/>',
  scales: '<line x1="12" y1="3" x2="12" y2="20"/><line x1="7" y1="20" x2="17" y2="20"/><path d="M5 7h14"/><path d="M5 7l-3 6h6z"/><path d="M19 7l-3 6h6z"/>',
  users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a7 7 0 0 1 14 0v1"/>',
  trophy: '<path d="M8 21h8"/><path d="M12 17v4"/><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M17 5h3v2a3 3 0 0 1-3 3"/><path d="M7 5H4v2a3 3 0 0 0 3 3"/>',
  globe: '<circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>',
  landmark: '<polygon points="12 2 21 8 3 8 12 2"/><line x1="5" y1="10" x2="5" y2="18"/><line x1="10" y1="10" x2="10" y2="18"/><line x1="14" y1="10" x2="14" y2="18"/><line x1="19" y1="10" x2="19" y2="18"/><line x1="3" y1="21" x2="21" y2="21"/>',
  compass: '<circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/>',
  migration: '<path d="M4 17c3-9 13-9 16 0"/><polyline points="15 13.5 20 17 15.5 19"/><circle cx="4" cy="17" r="1.6"/>',
  coins: '<ellipse cx="12" cy="6" rx="7" ry="3"/><path d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6"/><path d="M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8.5 10.5L6 2h4l2 5 2-5h4l-2.5 8.5"/>',
  ballot: '<rect x="3" y="11" width="18" height="10" rx="2"/><path d="M7 11V3h10v8"/><polyline points="9.5 7 11.5 9 14.5 5.5"/>',
  pie: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  factory: '<path d="M2 20h20"/><path d="M3 20V9l6 4V9l6 4V6l6 3v11"/><line x1="7" y1="16" x2="7" y2="16.5"/><line x1="12" y1="16" x2="12" y2="16.5"/><line x1="17" y1="16" x2="17" y2="16.5"/>',
  newspaper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9h4"/><line x1="10" y1="6" x2="18" y2="6"/><line x1="10" y1="10" x2="18" y2="10"/><line x1="10" y1="14" x2="14" y2="14"/>',
  star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>',
  lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  help: '<circle cx="12" cy="12" r="10"/><path d="M9.2 9.2a3 3 0 0 1 5.8 1c0 2-2.9 2.4-2.9 4.3"/><line x1="12" y1="17.6" x2="12" y2="18"/>',
  external: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>',
  back: '<line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/>',
};
function iconSvg(key, cls) {
  return `<svg${cls ? ` class="${cls}"` : ''} viewBox="0 0 24 24" aria-hidden="true">${ICON_PATHS[key] || ''}</svg>`;
}
function iconEl(key, cls) {
  const tmp = document.createElement('template');
  tmp.innerHTML = iconSvg(key, cls);
  return tmp.content.firstChild;
}

// Ultima nazione selezionata (fallback per "Politica").
let lastSelectedCountryId = null;

// ══════════════════════════════════════════════════════════════
// Costruzione barra
// ══════════════════════════════════════════════════════════════
let bar, settingsPanel, rightSlot;
let dropdowns = [];

export function initDesktopMenuBar() {
  if (document.querySelector('.wp-menubar')) return; // idempotente

  bar = el('nav', 'wp-menubar', { 'aria-label': 'WarEra+ menu bar' });

  // Ordine: brand · indietro · menù · preferiti · ricerca · [spazio] ·
  // Battaglie · gap · Time machine · [spazio] · cluster destro.
  bar.appendChild(buildBrand());
  bar.appendChild(buildBackButton());
  bar.appendChild(buildMapViewsDropdown());
  bar.appendChild(buildInsightsDropdown());
  bar.appendChild(buildSettingsDropdown());
  bar.appendChild(buildFavoritesDropdown());
  bar.appendChild(buildSearch());
  bar.appendChild(el('div', 'wp-mb-spacer'));
  bar.appendChild(buildBattlesButton());
  bar.appendChild(el('div', 'wp-mb-gap'));
  bar.appendChild(buildTimeMachineButton());
  bar.appendChild(el('div', 'wp-mb-spacer'));
  rightSlot = el('div', 'wp-mb-right');
  bar.appendChild(rightSlot);

  document.body.insertBefore(bar, document.body.firstChild);

  document.addEventListener('click', (e) => { if (!bar.contains(e.target)) closeAllDropdowns(); });

  setupModeSync();
  setupToggleMirror();
  setupSubviewWatch();
  translateBar();
  window.addEventListener('wareraplus:langchange', translateBar);
  window.addEventListener('wareraplus:pins-changed', () => { if (favoritesPanel) renderFavorites(favoritesPanel); });

  const mq = window.matchMedia('(min-width: 769px)');
  const apply = () => (mq.matches ? enterDesktop() : exitDesktop());
  mq.addEventListener('change', apply);
  apply();
}

// ---- Brand (logo + nome, in alto a sinistra) ---------------------
/* WarEra+ (segnalato dall'utente): il logo era decorativo, e in una app
   dove ogni sezione si apre a schermo intero la prima cosa che si prova
   per "tornare a casa" e' cliccarci sopra. Ora lo fa: chiude la sezione
   aperta, chiude il pannello e riporta la mappa alla vista pulita — lo
   stesso resetView() che la barra mobile ha da sempre. */
function buildBrand() {
  const brand = el('button', 'wp-mb-brand', { type: 'button', title: 'WarEra+' });
  const img = el('img', 'wp-mb-logo', { src: '/icons/logo-full.png', alt: '' });
  const name = el('span', 'wp-mb-brand-name', { text: 'WarEra+' });
  brand.appendChild(img);
  brand.appendChild(name);
  brand.addEventListener('click', goHome);
  return brand;
}

/* Torna alla mappa nuda: chiude la sotto-vista, spegne la selezione e
   chiude il pannello. E' il gemello desktop di mobileMenuBar.js:resetView. */
function goHome() {
  closeAnySubview();
  state.selectedCountryId = null;
  state.selectedBlocId = null;
  renderMap();
  import('../panel/countryPanel.js').then(m => m.closePanel?.()).catch(() => {});
  trackEvent('go-home', { source: 'brand' });
}

/* ---- Bottone "Mappa" (solo dentro una sotto-vista) ----------------
   WarEra+ (segnalato dall'utente): si chiamava "Indietro" ma non e' mai
   stato un indietro — chiude la sezione aperta e riporta alla mappa,
   qualunque strada si sia fatta dentro la sezione. Chi lo leggeva si
   aspettava di risalire di un passo e si ritrovava a casa. Il
   comportamento resta identico (e' quello giusto per una sezione a
   schermo intero); cambia il nome, che ora dice dove porta. */
function buildBackButton() {
  const btn = el('button', 'wp-mb-btn wp-mb-back', { type: 'button' });
  btn.appendChild(iconEl('map'));
  btn.appendChild(regSpan('home'));
  btn.addEventListener('click', closeAnySubview);
  return btn;
}
function isPoliticalOpen() {
  return document.getElementById('wp-political-overlay')?.classList.contains('open');
}
function isStatsOpen() {
  const p = document.getElementById('bloc-stats-page');
  return !!p && getComputedStyle(p).display !== 'none';
}
function closeAnySubview() {
  if (isPoliticalOpen()) closePoliticalView();
  if (isEconomyViewOpen()) closeEconomyView();
  if (isBattlesViewOpen()) closeBattlesView();
  if (isAccordiViewOpen()) closeAccordiView();
  if (isNewsViewOpen()) closeNewsView();
  if (isMuViewOpen()) closeMuView();
  if (isNationsViewOpen()) closeNationsView();
  if (isPlayersViewOpen()) closePlayersView();
  if (isTournamentViewOpen()) closeTournamentView();
  if (isGuideViewOpen()) closeGuideView();
  if (isToolsViewOpen()) closeToolsView();
  if (isPrivateViewOpen()) closePrivateView();
  if (isStatsOpen()) document.getElementById('bloc-stats-close')?.click();
  closeAllDropdowns();
}
// Marca <body> quando una sub-view è aperta → CSS mostra "Indietro" e
// spinge la vista sotto la barra.
function setupSubviewWatch() {
  const pol = document.getElementById('wp-political-overlay');
  const eco = document.getElementById('wp-economy-overlay');
  const mu = document.getElementById('wp-mu-overlay');
  // News mancava qui (segnalato dall'utente): la sua topbar "← Torna alla
  // mappa" è nascosta da menubar.css come per le altre sotto-viste, ma senza
  // questo osservatore il body non prendeva mai .wp-subview-open, quindi non
  // compariva nemmeno il bottone Indietro della barra — la vista restava
  // senza alcuna via d'uscita se non Esc.
  const news = document.getElementById('wp-news-overlay');
  const stats = document.getElementById('bloc-stats-page');
  const nations = document.getElementById('wp-nations-overlay');
  const guide = document.getElementById('wp-guide-overlay');
  const battles = document.getElementById('wp-battles-overlay');
  const players = document.getElementById('wp-players-overlay');
  const accordi = document.getElementById('wp-accordi-overlay');
  const update = () => document.body.classList.toggle('wp-subview-open', isPoliticalOpen() || isEconomyViewOpen() || isBattlesViewOpen() || isAccordiViewOpen() || isMuViewOpen() || isNewsViewOpen() || isNationsViewOpen() || isPlayersViewOpen() || isTournamentViewOpen() || isGuideViewOpen() || isToolsViewOpen() || isStatsOpen());
  if (accordi) new MutationObserver(update).observe(accordi, { attributes: true, attributeFilter: ['class'] });
  if (players) new MutationObserver(update).observe(players, { attributes: true, attributeFilter: ['class'] });
  const tournament = document.getElementById('wp-tournament-overlay');
  if (tournament) new MutationObserver(update).observe(tournament, { attributes: true, attributeFilter: ['class'] });
  if (pol) new MutationObserver(update).observe(pol, { attributes: true, attributeFilter: ['class'] });
  if (eco) new MutationObserver(update).observe(eco, { attributes: true, attributeFilter: ['class'] });
  if (mu) new MutationObserver(update).observe(mu, { attributes: true, attributeFilter: ['class'] });
  if (news) new MutationObserver(update).observe(news, { attributes: true, attributeFilter: ['class'] });
  if (nations) new MutationObserver(update).observe(nations, { attributes: true, attributeFilter: ['class'] });
  if (guide) new MutationObserver(update).observe(guide, { attributes: true, attributeFilter: ['class'] });
  const tools = document.getElementById('wp-tools-overlay');
  if (tools) new MutationObserver(update).observe(tools, { attributes: true, attributeFilter: ['class'] });
  if (battles) new MutationObserver(update).observe(battles, { attributes: true, attributeFilter: ['class'] });
  if (stats) new MutationObserver(update).observe(stats, { attributes: true, attributeFilter: ['style'] });
  update();
}

// ---- Preferiti (dropdown, sempre accessibile) --------------------
let favoritesPanel;
function buildFavoritesDropdown() {
  const { root, panel } = makeDropdown('favorites', 'star', { iconOnly: true });
  favoritesPanel = panel;
  panel.classList.add('wp-mb-fav-panel');
  root.addEventListener('mouseenter', () => renderFavorites(panel));
  root.querySelector('.wp-mb-btn').addEventListener('click', () => renderFavorites(panel));
  renderFavorites(panel);
  return root;
}
// WarEra+: "Il mio personaggio" in cima ai Preferiti. Costruito UNA volta
// (ascolta i propri eventi) e rimesso nel pannello ad ogni ridisegno:
// rifarlo ad ogni hover accumulerebbe ascoltatori.
let meBlock = null;
function getMeBlock() {
  if (!meBlock) {
    meBlock = buildMeBlock({
      cls: { group: 'wp-mb-res-group', row: 'wp-mb-res-row wp-mb-fav-row', img: 'wp-mb-res-img', logo: 'wp-mb-res-logo', name: 'wp-mb-fav-name' },
      go: (type, id) => {
        if (type === 'player') {
          closeAnySubview();
          openPlayersView(id);
          trackEvent('me-open', { type });
          closeAllDropdowns();
        } else {
          goToDetail(type, id);
        }
      },
    });
  }
  return meBlock;
}
function renderFavorites(panel) {
  panel.innerHTML = '';
  panel.appendChild(getMeBlock());
  const { nation, alliance, mu } = getPinned();
  if (!nation.length && !alliance.length && !mu.length) {
    panel.appendChild(el('div', 'wp-mb-res-empty', { text: mbT('noFavorites') }));
    return;
  }
  if (nation.length) {
    panel.appendChild(el('div', 'wp-mb-res-group', { text: mbT('groupNations') }));
    nation.forEach(id => {
      const n = state.nazioniGlobal?.find(x => x._id === id);
      if (n) panel.appendChild(favRow('nation', id, n.name, flagUrlForCode(nationFlagCode(n)), false));
    });
  }
  if (alliance.length) {
    panel.appendChild(el('div', 'wp-mb-res-group', { text: mbT('groupAlliances') }));
    alliance.forEach(id => {
      const a = state.allianceMap?.get(id);
      if (a) panel.appendChild(favRow('alliance', id, a.name, a.avatarUrl, true));
    });
  }
  if (mu.length) {
    panel.appendChild(el('div', 'wp-mb-res-group', { text: mbT('groupMus') }));
    mu.forEach(id => {
      // Il dato vivo della directory se c'è, altrimenti i metadati
      // salvati al momento del pin (vedi src/app/pins.js: le MU non
      // stanno in `state`, a differenza di nazioni e alleanze).
      const m = getCachedMu(id) || getMuPinMeta(id);
      if (m) panel.appendChild(favRow('mu', id, m.name, m.avatarUrl, true));
    });
  }
}
function favRow(type, id, name, imgSrc, isLogo) {
  const row = el('div', 'wp-mb-res-row wp-mb-fav-row');
  const img = el('img', `wp-mb-res-img${isLogo ? ' wp-mb-res-logo' : ''}`, { alt: '', loading: 'lazy' });
  if (imgSrc) img.src = imgSrc; else img.style.visibility = 'hidden';
  img.onerror = () => { img.style.visibility = 'hidden'; };
  row.appendChild(img);
  row.appendChild(el('span', 'wp-mb-fav-name', { text: name }));
  // Bottone rimozione (spilla)
  const unpin = el('button', 'wp-mb-unpin', { type: 'button', title: 'Rimuovi', 'aria-label': 'Rimuovi' });
  unpin.textContent = '×';
  unpin.addEventListener('click', (e) => { e.stopPropagation(); togglePin(type, id); });
  row.appendChild(unpin);
  row.addEventListener('click', () => goToDetail(type, id));
  return row;
}
function flagUrlForCode(code) {
  return code ? `${FLAG_BASE}/${code}.svg?v=16` : '';
}
// Click su un preferito → apre il pannello di dettaglio (scelta utente).
function goToDetail(type, id) {
  closeAnySubview();
  if (type === 'mu') {
    openMuView(id);
    trackEvent('favorite-open', { type, id });
    return;
  }
  if (type === 'nation') {
    if (!state.timeMachineActive) state.selectedCountryId = id;
    lastSelectedCountryId = id;
    renderMap();
    const label = state.labelsData?.find(l => l.properties?.countryId === id);
    if (label && state.map) state.map.flyTo({ center: label.coordinates, zoom: Math.max(state.map.getZoom(), 3) });
    // WarEra+: nel passato si segue lei a quella data.
    if (state.timeMachineActive) state.timeMachineSelect?.(id);
    else import('../panel/countryPanel.js').then(m => m.selectNationInPanel(id)).catch(() => {});
  } else {
    setColoringMode('blocs');
    state.selectedBlocId = id;
    renderMap();
    const bloc = state.externalBlocsInfo?.find(b => b.id === id);
    if (bloc && bloc.labelLng != null && state.map) state.map.flyTo({ center: [bloc.labelLng, bloc.labelLat], zoom: Math.max(state.map.getZoom(), 3) });
    import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(id)).catch(() => {});
  }
  trackEvent('favorite-open', { type, id });
  closeAllDropdowns();
}

// ---- Viste mappa --------------------------------------------------
const MODES = [
  { btn: 'mode-diplomacy', key: 'diplomacy', icon: 'shield' },
  { btn: 'mode-blocs', key: 'alliances', icon: 'layers' },   // "Blocchi" → "Alleanze"
  { btn: 'mode-sphereOfInfluence', key: 'sphere', icon: 'target' },
  { btn: 'mode-weeklyDamage', key: 'damage', icon: 'flame' },
  { btn: 'mode-population', key: 'population', icon: 'users' },
  { btn: 'mode-production', key: 'production', icon: 'factory' },
  { btn: 'mode-contested', key: 'contested', icon: 'flag' },
  { btn: 'mode-warIntensity', key: 'warIntensity', icon: 'burst' },
  { btn: 'mode-playstyle', key: 'playstyle', icon: 'scales' },
  { btn: 'mode-politics', key: 'elections', icon: 'ballot' },   // WarEra+ vista Elezioni
  { btn: 'mode-migration', key: 'migration', icon: 'migration' }, // WarEra+ vista Migrazioni
  { btn: 'mode-funding', key: 'funding', icon: 'coins' },      // WarEra+ vista Finanziamenti
  { btn: 'mode-battleBonus', key: 'battleBonus', icon: 'medal' }, // WarEra+ vista Bonus battaglia
];
let modeItems = [];

function buildMapViewsDropdown() {
  const { root, panel } = makeDropdown('views', 'map');
  modeItems = [];
  MODES.forEach(({ btn, key, icon }) => {
    const src = document.getElementById(btn);
    if (!src) return;
    const item = el('button', 'wp-mb-item', { type: 'button' });
    item.appendChild(iconEl(icon));
    item.appendChild(regSpan(key));
    item.addEventListener('click', () => { closeAnySubview(); src.click(); closeAllDropdowns(); });
    panel.appendChild(item);
    modeItems.push({ srcId: btn, item });
  });
  syncModeActive();
  return root;
}
function syncModeActive() {
  modeItems.forEach(({ srcId, item }) => {
    const src = document.getElementById(srcId);
    item.classList.toggle('active', !!src && src.classList.contains('active'));
  });
}
function setupModeSync() {
  const obs = new MutationObserver(syncModeActive);
  MODES.forEach(({ btn }) => {
    const src = document.getElementById(btn);
    if (src) obs.observe(src, { attributes: true, attributeFilter: ['class'] });
  });
}

// ---- Approfondimenti ---------------------------------------------
function buildInsightsDropdown() {
  const { root, panel } = makeDropdown('insights', 'insights');

  const politicaItem = el('button', 'wp-mb-item', { type: 'button' });
  politicaItem.appendChild(iconEl('landmark'));
  politicaItem.appendChild(regSpan('politics'));
  politicaItem.addEventListener('click', () => {
    // Chiude QUALSIASI sub-view aperta prima di aprire Political — inclusa
    // l'Ottimizzatore: altrimenti l'eco restava sopra e la vista non cambiava
    // (bug segnalato dall'utente).
    closeAnySubview();
    const id = state.selectedCountryId || lastSelectedCountryId;
    if (id) {
      state.selectedCountryId = id;
      lastSelectedCountryId = id;
      const nation = state.nazioniGlobal?.find(n => n._id === id);
      openPoliticalView(id, nation?.name || '');
      trackEvent('menubar-open-political', { countryId: id });
    } else {
      openPoliticalView(); // Political usa la sua nazione di default + selettore interno
      trackEvent('menubar-open-political', { countryId: null });
    }
    closeAllDropdowns();
  });
  panel.appendChild(politicaItem);

  // Statistiche nazioni (src/nations/*): la gemella di Statistiche
  // alleanze un livello più in basso — panoramica, 1 vs 2 e scheda della
  // singola nazione con i suoi cittadini.
  const natItem = el('button', 'wp-mb-item', { type: 'button' });
  natItem.appendChild(iconEl('globe'));
  natItem.appendChild(regSpan('nationStats'));
  natItem.addEventListener('click', () => {
    closeAnySubview();
    openNationsView();
    trackEvent('menubar-open-nations');
    closeAllDropdowns();
  });
  panel.appendChild(natItem);

  // Giocatori (src/players/*): il livello sotto le nazioni — ricerca,
  // classifiche mondiali e scheda di un giocatore.
  const plyItem = el('button', 'wp-mb-item', { type: 'button' });
  plyItem.appendChild(iconEl('user'));
  plyItem.appendChild(regSpan('players'));
  plyItem.addEventListener('click', () => {
    closeAnySubview();
    openPlayersView();
    trackEvent('menubar-open-players');
    closeAllDropdowns();
  });
  panel.appendChild(plyItem);

  const stats = el('button', 'wp-mb-item', { type: 'button' });
  stats.appendChild(iconEl('pie'));
  stats.appendChild(regSpan('allianceStats'));
  stats.addEventListener('click', () => { closeAnySubview(); document.getElementById('bloc-stats-btn')?.click(); closeAllDropdowns(); });
  panel.appendChild(stats);

  // Economia (src/economy/*): UNA voce per tre schede — prezzi, produzione,
  // ottimizzatore industriale. Erano voci separate per come erano NATE,
  // non per come si usano: il perché sta in testa a src/economy/main.js.
  const ecoItem = el('button', 'wp-mb-item', { type: 'button' });
  ecoItem.appendChild(iconEl('scales'));
  ecoItem.appendChild(regSpan('economy'));
  ecoItem.addEventListener('click', () => {
    closeAnySubview();
    openEconomyView();
    trackEvent('menubar-open-economy');
    closeAllDropdowns();
  });
  panel.appendChild(ecoItem);

  // Battaglie (src/battles/*): archivio delle battaglie concluse coi loro
  // costi + spese di guerra per nazione. Voce distinta dal bottone
  // "Battaglie" della barra (quello accende/spegne i marker sulla mappa):
  // qui si guarda il passato, lì il presente.
  const btlItem = el('button', 'wp-mb-item', { type: 'button' });
  btlItem.appendChild(iconEl('swords'));
  btlItem.appendChild(regSpan('battleArchive'));
  btlItem.addEventListener('click', () => {
    closeAnySubview();
    openBattlesView();
    trackEvent('menubar-open-battles');
    closeAllDropdowns();
  });
  panel.appendChild(btlItem);

  // Accordi (src/accordi/*): l'archivio dei patti di non belligeranza, che
  // la mappa disegna come NAP finché sono in vigore. Accanto all'archivio
  // battaglie perché ci si va con la stessa domanda: chi combatte chi.
  const accItem = el('button', 'wp-mb-item', { type: 'button' });
  accItem.appendChild(iconEl('handshake'));
  accItem.appendChild(regSpan('accordi'));
  accItem.addEventListener('click', () => {
    closeAnySubview();
    openAccordiView();
    trackEvent('menubar-open-accordi');
    closeAllDropdowns();
  });
  panel.appendChild(accItem);

  // Tornei (src/tournament/*): tabellone dei tornei MU e nazioni, e per
  // una squadra i possibili avversari dal più duro.
  const trnItem = el('button', 'wp-mb-item', { type: 'button' });
  trnItem.appendChild(iconEl('trophy'));
  trnItem.appendChild(regSpan('tournament'));
  trnItem.addEventListener('click', () => {
    closeAnySubview();
    openTournamentView();
    trackEvent('menubar-open-tournament');
    closeAllDropdowns();
  });
  panel.appendChild(trnItem);

  // News: il notiziario completo (vedi src/app/newsView.js) — tutte le
  // notizie che il ticker in cima alla mappa mostra solo a campione.
  const newsItem = el('button', 'wp-mb-item', { type: 'button' });
  newsItem.appendChild(iconEl('newspaper'));
  newsItem.appendChild(regSpan('news'));
  newsItem.addEventListener('click', () => {
    closeAnySubview();
    openNewsView();
    trackEvent('menubar-open-news');
    closeAllDropdowns();
  });
  panel.appendChild(newsItem);

  // Unità Militari: elenco/ricerca di tutte le MU, schede e classifiche
  // (vedi src/mu/*). Stesso pattern delle altre voci: chiude quello che
  // c'è aperto, poi apre il proprio overlay.
  const muItem = el('button', 'wp-mb-item', { type: 'button' });
  muItem.appendChild(iconEl('users'));
  muItem.appendChild(regSpan('muExplorer'));
  muItem.addEventListener('click', () => {
    closeAnySubview();
    openMuView();
    trackEvent('menubar-open-mu');
    closeAllDropdowns();
  });
  panel.appendChild(muItem);

  // Area riservata (src/private/*): la voce resta visibile a TUTTI, anche
  // a chi non entrera' mai. Nasconderla a chi non e' loggato vorrebbe dire
  // che nessuno scopre che esiste; chi ci clicca legge cos'e' e chiude.
  const privateItem = el('button', 'wp-mb-item', { type: 'button' });
  privateItem.appendChild(iconEl('lock'));
  privateItem.appendChild(regSpan('privateArea'));
  privateItem.addEventListener('click', () => {
    closeAnySubview();
    openPrivateView();
    trackEvent('menubar-open-private');
    closeAllDropdowns();
  });
  panel.appendChild(privateItem);

  // Guida "Come si usa" (src/guide/*): ultima voce del menù, dopo le
  // sezioni che spiega.
  const guideItem = el('button', 'wp-mb-item', { type: 'button' });
  guideItem.appendChild(iconEl('help'));
  guideItem.appendChild(regSpan('howTo'));
  guideItem.addEventListener('click', () => {
    closeAnySubview();
    openGuideView();
    closeAllDropdowns();
  });
  panel.appendChild(guideItem);

  // Altri strumenti (src/tools/*): i tool della community, di terzi.
  // Dopo la Guida e per ultima: è l'unica voce che porta FUORI dall'app.
  const toolsItem = el('button', 'wp-mb-item', { type: 'button' });
  toolsItem.appendChild(iconEl('external'));
  toolsItem.appendChild(regSpan('otherTools'));
  toolsItem.addEventListener('click', () => {
    closeAnySubview();
    openToolsView();
    trackEvent('menubar-open-tools');
    closeAllDropdowns();
  });
  panel.appendChild(toolsItem);

  root.addEventListener('mouseenter', rememberSelection);
  root.querySelector('.wp-mb-btn').addEventListener('click', rememberSelection);
  return root;
}
function rememberSelection() {
  if (state.selectedCountryId) lastSelectedCountryId = state.selectedCountryId;
}

// ---- Impostazioni (proxy switch + NAP rilocati) ------------------
// Gli switch usano le chiavi data-i18n CONDIVISE (già tradotte da
// applyTranslations): non passano da MB_DICT.
const SWITCHES = [
  { id: 'checkLabels', i18n: 'switch_show_names', fallback: 'Show Nation Names' },
  { id: 'wp-checkStretchNames', i18n: 'switch_stretch_names', fallback: 'Names along the territory' },   // WarEra+ territoryNames.js
  { id: 'wp-checkBlocLabels', i18n: 'switch_show_bloc_names', fallback: 'Show Alliance Names' },
  { id: 'checkActiveBattles', i18n: 'switch_active_battles', fallback: 'Active Battles' },
  { id: 'wp-checkAnimations', i18n: 'switch_animations', fallback: 'Animations' },   // WarEra+ shared/motion.js
  { id: 'checkExcludeExternalNaps', i18n: 'switch_exclude_external_naps', fallback: 'Exclude Agreement NAPs' },
];
function buildSettingsDropdown() {
  const { root, panel } = makeDropdown('settings', 'settings');
  panel.classList.add('wp-mb-settings-panel');
  settingsPanel = panel;

  SWITCHES.forEach(({ id, i18n, fallback }) => {
    const real = document.getElementById(id);
    if (!real) return;
    const row = el('label', 'wp-mb-proxy-switch');
    // Niente data-i18n sul proxy: lo ritradurremmo noi in translateBar
    // leggendo la label reale (già tradotta) e togliendo l'emoji iniziale —
    // così applyTranslations non ce la rimette a ogni cambio lingua.
    const span = el('span', null);
    const realLabel = real.closest('.switch-container')?.querySelector('.switch-label');
    span.textContent = stripLeadingEmoji(realLabel?.textContent || fallback);
    proxyLabels.push({ span, realLabel, fallback });
    const cb = el('input', null, { type: 'checkbox' });
    cb.checked = real.checked;
    cb.addEventListener('change', () => {
      real.checked = cb.checked;
      real.dispatchEvent(new Event('change', { bubbles: true }));
    });
    real.addEventListener('change', () => { cb.checked = real.checked; });
    row.appendChild(span);
    row.appendChild(cb);
    panel.appendChild(row);
  });
  return root;
}

// ---- Battaglie / Time machine (delega + specchio stato) ----------
let battlesBtn, timeMachineBtn;
function buildBattlesButton() {
  battlesBtn = el('button', 'wp-mb-btn wp-mb-action wp-mb-battles', { type: 'button' });
  battlesBtn.appendChild(iconEl('swords'));
  battlesBtn.appendChild(regSpan('battles'));
  battlesBtn.addEventListener('click', () => document.getElementById('wp-battles-toggle-btn')?.click());
  return battlesBtn;
}
function buildTimeMachineButton() {
  timeMachineBtn = el('button', 'wp-mb-btn wp-mb-action wp-mb-timemachine', { type: 'button' });
  timeMachineBtn.appendChild(iconEl('history'));
  timeMachineBtn.appendChild(regSpan('timeMachine'));
  timeMachineBtn.addEventListener('click', () => {
    // Una sezione aperta (Political/Statistiche/Eco) coprirebbe la mappa,
    // dando l'impressione che la time machine "non si apra". Chiudila prima.
    closeAnySubview();
    document.getElementById('wp-time-machine-btn')?.click();
  });
  return timeMachineBtn;
}
function setupToggleMirror() {
  const src1 = document.getElementById('wp-battles-toggle-btn');
  const src2 = document.getElementById('wp-time-machine-btn');
  const mirror = () => {
    if (src1 && battlesBtn) battlesBtn.classList.toggle('wp-mb-off', src1.classList.contains('wp-battles-hidden'));
    if (src2 && timeMachineBtn) timeMachineBtn.classList.toggle('wp-mb-active', src2.classList.contains('wp-time-machine-btn-active'));
  };
  const obs = new MutationObserver(mirror);
  if (src1) obs.observe(src1, { attributes: true, attributeFilter: ['class'] });
  if (src2) obs.observe(src2, { attributes: true, attributeFilter: ['class'] });
  mirror();
}

// ---- Ricerca (nazioni + alleanze, con bandiere/loghi) ------------
let searchWrap, searchInput, searchResults;
let currentRows = [];
let activeIdx = -1;

function buildSearch() {
  searchWrap = el('div', 'wp-mb-search');
  searchWrap.appendChild(iconEl('search', 'wp-mb-search-icon'));
  searchInput = el('input', 'wp-mb-search-input', { type: 'text', placeholder: mbT('searchPh'), autocomplete: 'off' });
  const isMac = /mac/i.test(navigator.platform || navigator.userAgent);
  const kbd = el('kbd', 'wp-mb-kbd', { text: isMac ? '⌘K' : 'Ctrl K' });
  searchResults = el('div', 'wp-mb-search-results');

  searchInput.addEventListener('input', () => renderResults(searchInput.value));
  searchInput.addEventListener('focus', () => { if (searchInput.value.trim()) renderResults(searchInput.value); });
  searchInput.addEventListener('keydown', onSearchKey);

  searchWrap.appendChild(searchInput);
  searchWrap.appendChild(kbd);
  searchWrap.appendChild(searchResults);

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && (e.key === 'k' || e.key === 'K')) {
      e.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });
  return searchWrap;
}

function renderResults(query) {
  const q = query.trim().toLowerCase();
  currentRows = [];
  activeIdx = -1;
  searchResults.innerHTML = '';
  if (!q) { searchWrap.classList.remove('open'); return; }

  const rank = (name) => { const nl = name.toLowerCase(); if (nl === q) return 0; if (nl.startsWith(q)) return 1; return 2; };
  const byRelevance = (a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name);

  const nations = (state.nazioniGlobal || []).filter(n => n.name?.toLowerCase().includes(q)).sort(byRelevance).slice(0, 8);
  const alliances = (state.alliancesList || []).filter(a => a.name?.toLowerCase().includes(q)).sort(byRelevance).slice(0, 6);
  ensureMuDirectoryForSearch(q);
  const mus = (getCachedDirectory() || []).filter(m => m.name?.toLowerCase().includes(q)).sort(byRelevance).slice(0, 6);

  if (!nations.length && !alliances.length && !mus.length) {
    searchResults.appendChild(el('div', 'wp-mb-res-empty', { text: mbT('noResults') }));
    searchWrap.classList.add('open');
    return;
  }
  if (nations.length) {
    searchResults.appendChild(el('div', 'wp-mb-res-group', { text: mbT('groupNations') }));
    nations.forEach(n => searchResults.appendChild(makeNationRow(n)));
  }
  if (alliances.length) {
    searchResults.appendChild(el('div', 'wp-mb-res-group', { text: mbT('groupAlliances') }));
    alliances.forEach(a => searchResults.appendChild(makeAllianceRow(a)));
  }
  if (mus.length) {
    searchResults.appendChild(el('div', 'wp-mb-res-group', { text: mbT('groupMus') }));
    mus.forEach(m => searchResults.appendChild(makeMuRow(m)));
  }
  searchWrap.classList.add('open');
}

// ---- Unità militari nella ricerca --------------------------------
// La directory MU (src/mu/api.js) vive in memoria solo dopo che l'utente
// ha aperto almeno una volta la vista Unità Militari. Perché la ricerca
// globale le trovi comunque, la si scarica in sottofondo al primo termine
// di ricerca di almeno 3 caratteri: una volta sola per sessione, ~140 KB
// gzip, e senza bloccare nulla — i risultati già pronti (nazioni,
// alleanze) sono a schermo subito, le unità si aggiungono quando
// arrivano. Sotto i 3 caratteri non si scarica: non si scomoda un
// download per chi ha appena premuto un tasto.
let muPrefetchStarted = false;
function ensureMuDirectoryForSearch(q) {
  if (muPrefetchStarted || getCachedDirectory() || q.length < 3) return;
  muPrefetchStarted = true;
  fetchMuDirectory()
    .then(() => {
      const now = searchInput.value.trim();
      if (now.length >= 3) renderResults(now); // ridisegna solo se sta ancora cercando
    })
    .catch(() => { muPrefetchStarted = false; }); // riprovabile al prossimo termine
}
function makeMuRow(m) {
  const row = el('div', 'wp-mb-res-row');
  const img = el('img', 'wp-mb-res-img wp-mb-res-logo', { alt: '', loading: 'lazy' });
  if (m.avatarUrl) img.src = m.avatarUrl; else img.style.visibility = 'hidden';
  img.onerror = () => { img.style.visibility = 'hidden'; };
  row.appendChild(img);
  row.appendChild(el('span', 'wp-mb-fav-name', { text: m.name }));
  row.appendChild(pinToggle('mu', m._id, { name: m.name, avatarUrl: m.avatarUrl, country: m.country }));
  row.addEventListener('click', () => {
    closeAnySubview();
    openMuView(m._id);
    trackEvent('search-mu', { muId: m._id, source: 'menubar' });
    closeSearch(m.name);
  });
  currentRows.push(row);
  return row;
}

function makeNationRow(n) {
  const row = el('div', 'wp-mb-res-row');
  const code = nationFlagCode(n);
  const img = el('img', 'wp-mb-res-img', { alt: '', loading: 'lazy' });
  if (code) img.src = `${FLAG_BASE}/${code}.svg?v=16`;
  img.onerror = () => { img.style.visibility = 'hidden'; };
  row.appendChild(img);
  row.appendChild(el('span', 'wp-mb-fav-name', { text: n.name }));
  row.appendChild(pinToggle('nation', n._id));
  row.addEventListener('click', () => selectNation(n));
  currentRows.push(row);
  return row;
}
function makeAllianceRow(a) {
  const row = el('div', 'wp-mb-res-row');
  const img = el('img', 'wp-mb-res-img wp-mb-res-logo', { alt: '', loading: 'lazy' });
  if (a.avatarUrl) img.src = a.avatarUrl; else img.style.visibility = 'hidden';
  img.onerror = () => { img.style.visibility = 'hidden'; };
  row.appendChild(img);
  row.appendChild(el('span', 'wp-mb-fav-name', { text: a.name }));
  row.appendChild(pinToggle('alliance', a._id));
  row.addEventListener('click', () => selectAlliance(a));
  currentRows.push(row);
  return row;
}
// Stella per pinnare/spinnare direttamente da un risultato di ricerca.
function pinToggle(type, id, meta) {
  const btn = el('button', 'wp-mb-pin', { type: 'button', 'aria-label': 'Preferiti' });
  const paint = () => {
    const on = isPinned(type, id);
    btn.classList.toggle('pinned', on);
    btn.textContent = on ? '★' : '☆';
    btn.title = on ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti';
  };
  paint();
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePin(type, id, meta);
    paint();
    trackEvent('pin-toggle', { type, id, pinned: isPinned(type, id), source: 'search' });
  });
  return btn;
}
function selectNation(n) {
  closeAnySubview();
  if (!state.timeMachineActive) state.selectedCountryId = n._id;
  lastSelectedCountryId = n._id;
  renderMap();
  const label = state.labelsData?.find(l => l.properties?.countryId === n._id);
  if (label && state.map) state.map.flyTo({ center: label.coordinates, zoom: Math.max(state.map.getZoom(), 3) });
  // WarEra+ (segnalato dall'utente): cercare una nazione tingeva la mappa ma
  // lasciava chiuso il pannello di destra, che fino a ieri si apriva solo
  // col click sul territorio — due gesti per una cosa sola. Cercare E'
  // gia' una scelta esplicita, quindi apre il pannello come il click. Lo
  // faceva gia' la ricerca mobile (mobileMenuBar.js: selectNation) e i
  // Preferiti qui sopra (goToDetail): era questo il percorso rimasto fuori.
  // WarEra+: nel passato si segue lei a quella data.
  if (state.timeMachineActive) state.timeMachineSelect?.(n._id);
  else import('../panel/countryPanel.js').then(m => m.selectNationInPanel(n._id)).catch(() => {});
  trackEvent('search-nation', { query: n.name.toLowerCase(), found: true, source: 'menubar' });
  closeSearch(n.name);
}
function selectAlliance(a) {
  closeAnySubview();
  setColoringMode('blocs');
  state.selectedBlocId = a._id;
  renderMap();
  const bloc = state.externalBlocsInfo?.find(b => b.id === a._id);
  if (bloc && bloc.labelLng != null && state.map) state.map.flyTo({ center: [bloc.labelLng, bloc.labelLat], zoom: Math.max(state.map.getZoom(), 3) });
  import('../panel/countryPanel.js').then(m => m.selectBlocInPanel(a._id)).catch(() => {});
  trackEvent('search-alliance', { query: a.name.toLowerCase(), allianceId: a._id, source: 'menubar' });
  closeSearch(a.name);
}
function onSearchKey(e) {
  if (e.key === 'Escape') { closeSearch(); searchInput.blur(); return; }
  if (!currentRows.length) { if (e.key === 'Enter') renderResults(searchInput.value); return; }
  if (e.key === 'ArrowDown') { e.preventDefault(); activeIdx = (activeIdx + 1) % currentRows.length; highlightActive(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); activeIdx = (activeIdx - 1 + currentRows.length) % currentRows.length; highlightActive(); }
  else if (e.key === 'Enter') { e.preventDefault(); (currentRows[activeIdx] || currentRows[0]).click(); }
}
function highlightActive() {
  currentRows.forEach((r, i) => r.classList.toggle('wp-mb-res-active', i === activeIdx));
  currentRows[activeIdx]?.scrollIntoView({ block: 'nearest' });
}
function closeSearch(value) {
  if (typeof value === 'string') searchInput.value = value;
  searchWrap.classList.remove('open');
  searchResults.innerHTML = '';
  currentRows = [];
  activeIdx = -1;
}

// ---- Dropdown generico (apertura in hover) -----------------------
function makeDropdown(labelKey, iconKey, opts = {}) {
  const root = el('div', 'wp-mb-dropdown');
  const btn = el('button', `wp-mb-btn${opts.iconOnly ? ' wp-mb-icon-only' : ''}`, { type: 'button' });
  if (iconKey) btn.appendChild(iconEl(iconKey));
  if (opts.iconOnly) {
    btn.title = mbT(labelKey);
    i18nTitles.push({ el: btn, key: labelKey });
  } else {
    btn.appendChild(regSpan(labelKey));
  }
  btn.appendChild(iconEl('caret', 'wp-mb-caret'));
  const panel = el('div', 'wp-mb-panel');

  let closeTimer;
  const open = () => { clearTimeout(closeTimer); openOnly(root); };
  const scheduleClose = () => { closeTimer = setTimeout(() => root.classList.remove('open'), 140); };
  root.addEventListener('mouseenter', open);
  root.addEventListener('mouseleave', scheduleClose);
  btn.addEventListener('click', (e) => { e.stopPropagation(); open(); });

  root.appendChild(btn);
  root.appendChild(panel);
  dropdowns.push({ root, panel });
  return { root, panel };
}
function openOnly(target) {
  dropdowns.forEach(({ root }) => root.classList.toggle('open', root === target));
  if (searchWrap) closeSearch();
}
function closeAllDropdowns() {
  dropdowns.forEach(({ root }) => root.classList.remove('open'));
  if (searchWrap) closeSearch();
}

// ---- Layout responsive (relocazioni) -----------------------------
function enterDesktop() {
  relocate(document.getElementById('wp-top-controls'), rightSlot);
  const napManual = document.getElementById('napInput')?.closest('.menu-section');
  const napExternal = document.getElementById('externalNapToggle')?.closest('.menu-section');
  if (napManual) relocate(napManual, settingsPanel);
  if (napExternal) relocate(napExternal, settingsPanel);
  // NB: il credit autore NON viene più rilocato qui. Su desktop c'è già la
  // pill #wp-author-pill in basso al centro (index.html), sempre visibile:
  // ripeterlo in fondo a Impostazioni era una doppia attribuzione. Su
  // mobile la pill è nascosta (shell.css, @media max-width:768px), quindi
  // lì il credit resta nel drawer — vedi mobileMenuBar.js:enterMobile.
}
function exitDesktop() {
  [...relocStash.keys()].forEach(restore);
}
