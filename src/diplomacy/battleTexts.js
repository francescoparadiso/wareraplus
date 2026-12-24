/* ══════════════════════════════════════════════════════════════
   WarEra+ — Testi e formati delle battaglie sulla mappa
   ------------------------------------------------------------------
   Li usano in due, che devono dire le stesse cose con le stesse parole:
   i segnaposto con la loro anteprima (battleMarkers.js) e il pannello di
   una battaglia aperta (battlePanel.js). La vecchia scheda era in inglese
   fisso: qui le nove lingue del tool, nell'ordine di ORDER.
   ══════════════════════════════════════════════════════════════ */

import { getLang } from '../shared/i18n.js';
import { getNation, escapeHtml } from './utils.js';
import { getFlagUrl, getNationCode } from '../panel/nationFlag.js';

const ORDER = ['en', 'it', 'es', 'de', 'fr', 'nl', 'sv', 'pt', 'ar'];
const L = {
  war: ['Battle, round {n}', 'Battaglia, round {n}', 'Batalla, ronda {n}', 'Schlacht, Runde {n}', 'Bataille, manche {n}', 'Gevecht, ronde {n}', 'Strid, rond {n}', 'Batalha, ronda {n}', 'معركة، الجولة {n}'],
  revolt: ['Revolt, round {n}', 'Rivolta, round {n}', 'Revuelta, ronda {n}', 'Aufstand, Runde {n}', 'Révolte, manche {n}', 'Opstand, ronde {n}', 'Uppror, rond {n}', 'Revolta, ronda {n}', 'تمرد، الجولة {n}'],
  defends: ['defends', 'difende', 'defiende', 'verteidigt', 'défend', 'verdedigt', 'försvarar', 'defende', 'يدافع'],
  attacks: ['attacks', 'attacca', 'ataca', 'greift an', 'attaque', 'valt aan', 'anfaller', 'ataca', 'يهاجم'],
  won: ['Rounds won: {n}', 'Round vinti: {n}', 'Rondas ganadas: {n}', 'Gewonnene Runden: {n}', 'Manches gagnées : {n}', 'Gewonnen rondes: {n}', 'Vunna ronder: {n}', 'Rondas ganhas: {n}', 'الجولات المكسوبة: {n}'],
  marker: ['{r}: {d} defends against {a}', '{r}: {d} difende da {a}', '{r}: {d} defiende contra {a}', '{r}: {d} verteidigt gegen {a}', '{r} : {d} défend contre {a}', '{r}: {d} verdedigt tegen {a}', '{r}: {d} försvarar mot {a}', '{r}: {d} defende contra {a}', '{r}: {d} يدافع ضد {a}'],
  at300: ['300 at {t}', '300 alle {t}', '300 a las {t}', '300 um {t}', '300 à {t}', '300 om {t}', '300 kl. {t}', '300 às {t}', '300 في {t}'],
  at300Hint: ['At the earliest: if that side takes every tick from now on', 'Al più presto: se quel lato prende ogni tick da qui in poi', 'Lo antes posible: si ese bando gana cada tick desde ahora', 'Frühestens: wenn diese Seite ab jetzt jeden Tick holt', 'Au plus tôt : si ce camp prend chaque tick à partir de maintenant', 'Op zijn vroegst: als die kant vanaf nu elke tick pakt', 'Tidigast: om den sidan tar varje tick härifrån', 'No mínimo: se esse lado levar cada tick a partir de agora', 'في أقرب وقت: إذا أخذ هذا الطرف كل نبضة من الآن'],
  noHits: ['No hits yet in this round.', 'Nessun colpo ancora in questo round.', 'Aún no hay golpes en esta ronda.', 'Noch keine Treffer in dieser Runde.', 'Aucun coup encore dans cette manche.', 'Nog geen treffers in deze ronde.', 'Inga träffar än i den här ronden.', 'Ainda sem golpes nesta ronda.', 'لا ضربات بعد في هذه الجولة.'],
  hasFront: ['{n} holds the front.', '{n} ha il fronte.', '{n} domina el frente.', '{n} hält die Front.', '{n} tient le front.', '{n} heeft het front.', '{n} håller fronten.', '{n} domina a frente.', '{n} يمسك بالجبهة.'],
  since: ['{n} has held the front since {t}.', '{n} tiene il fronte dalle {t}.', '{n} domina el frente desde las {t}.', '{n} hält die Front seit {t}.', '{n} tient le front depuis {t}.', '{n} heeft het front sinds {t}.', '{n} håller fronten sedan {t}.', '{n} domina a frente desde as {t}.', '{n} يمسك بالجبهة منذ {t}.'],
  retook: ['{n} took the front at {t}: from {x} to {y}.', '{n} ha preso il fronte alle {t}: da {x} a {y}.', '{n} tomó el frente a las {t}: de {x} a {y}.', '{n} übernahm um {t} die Front: von {x} auf {y}.', '{n} a pris le front à {t} : de {x} à {y}.', '{n} nam het front om {t}: van {x} naar {y}.', '{n} tog fronten kl. {t}: från {x} till {y}.', '{n} tomou a frente às {t}: de {x} a {y}.', '{n} أخذ الجبهة في {t}: من {x} إلى {y}.'],
  decider: ['Deciding round: whoever takes it wins the battle.', 'Round decisivo: chi lo prende vince la battaglia.', 'Ronda decisiva: quien la gane gana la batalla.', 'Entscheidende Runde: Wer sie holt, gewinnt die Schlacht.', 'Manche décisive : qui la prend gagne la bataille.', 'Beslissende ronde: wie hem pakt, wint het gevecht.', 'Avgörande rond: den som tar den vinner striden.', 'Ronda decisiva: quem a levar vence a batalha.', 'جولة حاسمة: من يأخذها يفوز بالمعركة.'],
  matchPoint: ['{a} wins the battle by taking this round; {d} needs two.', '{a} vince la battaglia se prende questo round; {d} deve prenderne due.', '{a} gana la batalla si se lleva esta ronda; {d} necesita dos.', '{a} gewinnt die Schlacht mit dieser Runde; {d} braucht zwei.', '{a} gagne la bataille s’il prend cette manche ; {d} doit en prendre deux.', '{a} wint het gevecht met deze ronde; {d} heeft er twee nodig.', '{a} vinner striden om de tar ronden; {d} behöver två.', '{a} vence a batalha se levar esta ronda; {d} precisa de duas.', '{a} يفوز بالمعركة إذا أخذ هذه الجولة؛ {d} يحتاج إلى جولتين.'],
  first: ['First round, two are needed to win.', 'Primo round, ne servono due per vincere.', 'Primera ronda, hacen falta dos para ganar.', 'Erste Runde, zum Sieg braucht es zwei.', 'Première manche, il en faut deux pour gagner.', 'Eerste ronde, er zijn er twee nodig om te winnen.', 'Första ronden, det krävs två för att vinna.', 'Primeira ronda, são precisas duas para vencer.', 'الجولة الأولى، الفوز يحتاج إلى جولتين.'],
  ends: ['The battle ends between {a} and {b}.', 'Fine della battaglia tra le {a} e le {b}.', 'La batalla termina entre las {a} y las {b}.', 'Die Schlacht endet zwischen {a} und {b}.', 'Fin de la bataille entre {a} et {b}.', 'Het gevecht eindigt tussen {a} en {b}.', 'Striden slutar mellan {a} och {b}.', 'A batalha termina entre as {a} e as {b}.', 'تنتهي المعركة بين {a} و{b}.'],
  pace: ['At this pace {n} overtakes in about {t}.', 'Di questo passo {n} passa avanti fra circa {t}.', 'A este ritmo {n} adelanta en unos {t}.', 'In diesem Tempo überholt {n} in etwa {t}.', 'À ce rythme {n} passe devant dans environ {t}.', 'In dit tempo haalt {n} over ongeveer {t} in.', 'I den här takten går {n} om om cirka {t}.', 'A este ritmo {n} ultrapassa em cerca de {t}.', 'بهذه الوتيرة يتقدم {n} خلال {t} تقريبًا.'],
  notBefore: ['The round cannot end before {t}.', 'Il round non finisce prima delle {t}.', 'La ronda no termina antes de las {t}.', 'Die Runde endet nicht vor {t}.', 'La manche ne finit pas avant {t}.', 'De ronde eindigt niet voor {t}.', 'Ronden slutar inte före {t}.', 'A ronda não termina antes das {t}.', 'لا تنتهي الجولة قبل {t}.'],
  over: ['The battle is over: {n} wins.', 'La battaglia è finita: vince {n}.', 'La batalla ha terminado: gana {n}.', 'Die Schlacht ist vorbei: {n} gewinnt.', 'La bataille est finie : {n} gagne.', 'Het gevecht is voorbij: {n} wint.', 'Striden är över: {n} vinner.', 'A batalha acabou: vence {n}.', 'انتهت المعركة: فاز {n}.'],
  close: ['Close the battle', 'Chiudi la battaglia', 'Cerrar la batalla', 'Schlacht schließen', 'Fermer la bataille', 'Gevecht sluiten', 'Stäng striden', 'Fechar a batalha', 'أغلق المعركة'],
  resize: ['Drag to resize', 'Trascina per ridimensionare', 'Arrastra para cambiar el tamaño', 'Ziehen, um die Größe zu ändern', 'Faites glisser pour redimensionner', 'Sleep om de grootte aan te passen', 'Dra för att ändra storlek', 'Arrasta para redimensionar', 'اسحب لتغيير الحجم'],
  views: ['What to show', 'Cosa mostrare', 'Qué mostrar', 'Was anzeigen', 'Quoi afficher', 'Wat tonen', 'Vad som visas', 'O que mostrar', 'ماذا تعرض'],
  tabFront: ['Front', 'Fronte', 'Frente', 'Front', 'Front', 'Front', 'Front', 'Frente', 'الجبهة'],
  tabMoney: ['Spending', 'Spese', 'Gastos', 'Ausgaben', 'Dépenses', 'Uitgaven', 'Utgifter', 'Gastos', 'الإنفاق'],
  tabWho: ['Who fights', 'Chi combatte', 'Quién lucha', 'Wer kämpft', 'Qui combat', 'Wie vecht', 'Vilka slåss', 'Quem combate', 'من يقاتل'],
  now: ['Now, {t}', 'Adesso, {t}', 'Ahora, {t}', 'Jetzt, {t}', 'Maintenant, {t}', 'Nu, {t}', 'Nu, {t}', 'Agora, {t}', 'الآن، {t}'],
  toNow: ['Back to now', 'Torna ad adesso', 'Volver a ahora', 'Zurück zu jetzt', 'Revenir à maintenant', 'Terug naar nu', 'Tillbaka till nu', 'Voltar a agora', 'العودة إلى الآن'],
  replay: ['Replay', 'Rivedi', 'Repetir', 'Abspielen', 'Revoir', 'Terugkijken', 'Spela upp', 'Rever', 'إعادة'],
  pause: ['Pause', 'Pausa', 'Pausa', 'Pause', 'Pause', 'Pauze', 'Paus', 'Pausa', 'إيقاف'],
  speed: ['Speed', 'Velocità', 'Velocidad', 'Tempo', 'Vitesse', 'Snelheid', 'Hastighet', 'Velocidade', 'السرعة'],
  trail: ['Moment of the battle', 'Momento della battaglia', 'Momento de la batalla', 'Zeitpunkt der Schlacht', 'Moment de la bataille', 'Moment van het gevecht', 'Tidpunkt i striden', 'Momento da batalha', 'لحظة المعركة'],
  trailNote: ['The wall now is on top, its past below. Drag to go back in time.', 'In cima il muro di adesso, sotto il suo passato. Trascina per tornare indietro.', 'Arriba el muro de ahora, abajo su pasado. Arrastra para volver atrás.', 'Oben die Front jetzt, darunter ihre Vergangenheit. Zum Zurückgehen ziehen.', 'En haut le front actuel, en dessous son passé. Glissez pour remonter le temps.', 'Bovenaan het front nu, eronder het verleden. Sleep om terug te gaan.', 'Överst fronten nu, under den det förflutna. Dra för att gå tillbaka.', 'Em cima a frente de agora, em baixo o passado. Arrasta para voltar atrás.', 'في الأعلى الجبهة الآن، وتحتها ماضيها. اسحب للعودة في الزمن.'],
  trailBase: ['Recorded since {t}.', 'Registrata dalle {t}.', 'Registrada desde las {t}.', 'Aufgezeichnet seit {t}.', 'Enregistrée depuis {t}.', 'Vastgelegd sinds {t}.', 'Inspelad sedan {t}.', 'Registada desde as {t}.', 'مسجلة منذ {t}.'],
  trailWait: ['Loading the past of this battle…', 'Carico il passato di questa battaglia…', 'Cargando el pasado de esta batalla…', 'Vergangenheit der Schlacht wird geladen…', 'Chargement du passé de la bataille…', 'Verleden van dit gevecht laden…', 'Laddar stridens förflutna…', 'A carregar o passado desta batalha…', 'جارٍ تحميل ماضي المعركة…'],
  trailNone: ['There is no record of how this battle went yet.', 'Di questa battaglia non c’è ancora l’andamento.', 'Aún no hay registro de cómo ha ido esta batalla.', 'Für diese Schlacht gibt es noch keinen Verlauf.', 'Le déroulé de cette bataille n’est pas encore disponible.', 'Van dit gevecht is nog geen verloop.', 'Det finns inget förlopp för striden än.', 'Ainda não há registo desta batalha.', 'لا يوجد سجل لمجريات هذه المعركة بعد.'],
  flip: ['{t}, overtake', '{t}, sorpasso', '{t}, adelanto', '{t}, Wechsel', '{t}, bascule', '{t}, inhaalmoment', '{t}, omkörning', '{t}, viragem', '{t}، تقدّم'],
  roundTo: ['Round {r} to {n}, {x}', 'Round {r} a {n}, {x}', 'Ronda {r} para {n}, {x}', 'Runde {r} an {n}, {x}', 'Manche {r} à {n}, {x}', 'Ronde {r} voor {n}, {x}', 'Rond {r} till {n}, {x}', 'Ronda {r} para {n}, {x}', 'الجولة {r} لصالح {n}، {x}'],
  loading: ['Loading the front…', 'Carico il fronte…', 'Cargando el frente…', 'Front wird geladen…', 'Chargement du front…', 'Front laden…', 'Laddar fronten…', 'A carregar a frente…', 'جارٍ تحميل الجبهة…'],
  lost: ['Connection lost, retrying…', 'Connessione persa, riprovo…', 'Conexión perdida, reintentando…', 'Verbindung verloren, neuer Versuch…', 'Connexion perdue, nouvel essai…', 'Verbinding weg, opnieuw proberen…', 'Anslutningen bröts, försöker igen…', 'Ligação perdida, a tentar de novo…', 'انقطع الاتصال، إعادة المحاولة…'],
  whoNote: ['Share of the damage of its own side, over the whole battle.', 'Quota del danno del proprio lato, in tutta la battaglia.', 'Parte del daño de su propio bando, en toda la batalla.', 'Anteil am Schaden der eigenen Seite, über die ganze Schlacht.', 'Part des dégâts de son propre camp, sur toute la bataille.', 'Aandeel in de schade van de eigen kant, over het hele gevecht.', 'Andel av den egna sidans skada, under hela striden.', 'Parte do dano do próprio lado, em toda a batalha.', 'حصة الدولة من ضرر طرفها، خلال المعركة كلها.'],
  whoSide: ['{v} damage', '{v} danni', '{v} de daño', '{v} Schaden', '{v} dégâts', '{v} schade', '{v} skada', '{v} de dano', '{v} ضرر'],
  whoNone: ['No nation yet', 'Ancora nessuna nazione', 'Ninguna nación aún', 'Noch keine Nation', 'Aucune nation encore', 'Nog geen natie', 'Ingen nation än', 'Nenhuma nação ainda', 'لا دول بعد'],
  toRegion: ['Zoom to the region', 'Avvicina alla regione', 'Acercar a la región', 'Zur Region zoomen', 'Zoomer sur la région', 'Inzoomen op de regio', 'Zooma in på regionen', 'Aproximar à região', 'تقريب المنطقة'],
  toAll: ['Show who fights', 'Mostra chi combatte', 'Mostrar quién lucha', 'Kämpfer zeigen', 'Voir qui combat', 'Toon wie vecht', 'Visa vilka som slåss', 'Mostrar quem combate', 'إظهار المقاتلين'],
  offer: ['Bounty on offer now', 'Taglia in palio adesso', 'Recompensa disponible ahora', 'Aktuell ausgesetztes Kopfgeld', 'Prime en jeu maintenant', 'Premie die nu te verdienen is', 'Belöning just nu', 'Recompensa disponível agora', 'المكافأة المعروضة الآن'],
  per1k: ['per 1,000 damage', 'ogni 1.000 danni', 'por cada 1.000 de daño', 'je 1.000 Schaden', 'par 1 000 dégâts', 'per 1.000 schade', 'per 1 000 skada', 'por cada 1.000 de dano', 'لكل 1000 ضرر'],
  left: ['{v} left', 'restano {v}', 'quedan {v}', 'noch {v}', 'reste {v}', 'nog {v} over', '{v} kvar', 'restam {v}', 'متبقٍ {v}'],
  poolEmpty: ['Pool empty', 'Salvadanaio vuoto', 'Fondo vacío', 'Topf leer', 'Cagnotte vide', 'Pot leeg', 'Potten tom', 'Fundo vazio', 'الصندوق فارغ'],
  noOffer: ['No bounty', 'Nessuna taglia', 'Sin recompensa', 'Kein Kopfgeld', 'Pas de prime', 'Geen premie', 'Ingen belöning', 'Sem recompensa', 'لا مكافأة'],
  spent: ['Spent so far', 'Spesi finora', 'Gastado hasta ahora', 'Bisher ausgegeben', 'Dépensé jusqu’ici', 'Tot nu toe uitgegeven', 'Utgifter hittills', 'Gasto até agora', 'أُنفق حتى الآن'],
  defence: ['Defence', 'Difesa', 'Defensa', 'Verteidigung', 'Défense', 'Verdediging', 'Försvar', 'Defesa', 'الدفاع'],
  attack: ['Attack', 'Attacco', 'Ataque', 'Angriff', 'Attaque', 'Aanval', 'Anfall', 'Ataque', 'الهجوم'],
  bounty: ['Bounties', 'Taglie', 'Recompensas', 'Kopfgelder', 'Primes', 'Premies', 'Belöningar', 'Recompensas', 'المكافآت'],
  contracts: ['Mercenary contracts', 'Contratti mercenari', 'Contratos mercenarios', 'Söldnerverträge', 'Contrats de mercenaires', 'Huurlingencontracten', 'Legokontrakt', 'Contratos mercenários', 'عقود المرتزقة'],
  total: ['Total', 'Totale', 'Total', 'Gesamt', 'Total', 'Totaal', 'Totalt', 'Total', 'المجموع'],
  open: ['Contracts still open', 'Contratti ancora aperti', 'Contratos aún abiertos', 'Noch offene Verträge', 'Contrats encore ouverts', 'Nog open contracten', 'Ännu öppna kontrakt', 'Contratos ainda abertos', 'عقود ما زالت مفتوحة'],
  byNation: ['Nation by nation', 'Nazione per nazione', 'Nación por nación', 'Nation für Nation', 'Nation par nation', 'Per natie', 'Nation för nation', 'Nação por nação', 'دولة بدولة'],
  more: ['Show the other {n}', 'Mostra le altre {n}', 'Mostrar las otras {n}', 'Weitere {n} zeigen', 'Afficher les {n} autres', 'Toon de andere {n}', 'Visa de andra {n}', 'Mostrar as outras {n}', 'عرض الـ{n} الأخرى'],
  less: ['Show fewer', 'Mostra meno', 'Mostrar menos', 'Weniger zeigen', 'Afficher moins', 'Toon minder', 'Visa färre', 'Mostrar menos', 'عرض أقل'],
  paid: ['Paid', 'Pagato', 'Pagado', 'Bezahlt', 'Payé', 'Betaald', 'Betalat', 'Pago', 'مدفوع'],
  earned: ['Collected', 'Incassato', 'Cobrado', 'Erhalten', 'Encaissé', 'Ontvangen', 'Mottaget', 'Recebido', 'محصّل'],
  paidSplit: ['Bounty {b}, contracts {c}', 'Taglia {b}, contratti {c}', 'Recompensa {b}, contratos {c}', 'Kopfgeld {b}, Verträge {c}', 'Prime {b}, contrats {c}', 'Premie {b}, contracten {c}', 'Belöning {b}, kontrakt {c}', 'Recompensa {b}, contratos {c}', 'مكافأة {b}، عقود {c}'],
  sent: ['Money sent during the battle', 'Soldi mandati durante la battaglia', 'Dinero enviado durante la batalla', 'Während der Schlacht gesendetes Geld', 'Argent envoyé pendant la bataille', 'Geld gestuurd tijdens het gevecht', 'Pengar skickade under striden', 'Dinheiro enviado durante a batalha', 'أموال أُرسلت أثناء المعركة'],
  sentTo: ['To {n}', 'A {n}', 'A {n}', 'An {n}', 'À {n}', 'Aan {n}', 'Till {n}', 'Para {n}', 'إلى {n}'],
  nobody: ['Nobody', 'Nessuno', 'Nadie', 'Niemand', 'Personne', 'Niemand', 'Ingen', 'Ninguém', 'لا أحد'],
  unknown: ['We don’t know: our record starts later', 'Non lo sappiamo: il registro comincia dopo', 'No lo sabemos: el registro empieza después', 'Unbekannt: unser Archiv beginnt später', 'On ne sait pas : le registre commence après', 'Onbekend: ons archief begint later', 'Vet inte: arkivet börjar senare', 'Não sabemos: o registo começa depois', 'لا نعرف: يبدأ سجلنا لاحقًا'],
  about: ['How to read these numbers', 'Come leggere questi numeri', 'Cómo leer estas cifras', 'So liest man diese Zahlen', 'Comment lire ces chiffres', 'Hoe lees je deze cijfers', 'Så läser du siffrorna', 'Como ler estes números', 'كيف تُقرأ هذه الأرقام'],
  about1: ['Bounties are what each pool has already paid to fighters, so they grow while the battle runs. The game mixes them with contract pay in its ranking: we separate them unit by unit, so they are an estimate. Contracts count awarded auctions only, at the agreed price.', 'Le taglie sono quanto ogni salvadanaio ha già pagato a chi combatte, quindi crescono finché la battaglia va avanti. Il gioco le mescola con la paga dei contratti: le separiamo unità per unità, quindi sono una stima. Dei contratti contano solo le aste assegnate, al prezzo pattuito.', 'Las recompensas son lo que cada fondo ya ha pagado a los combatientes, así que crecen mientras dura la batalla. El juego las mezcla con la paga de los contratos: las separamos unidad por unidad, así que son una estimación. De los contratos solo cuentan las subastas adjudicadas, al precio pactado.', 'Kopfgelder sind, was jeder Topf schon an Kämpfer gezahlt hat; sie wachsen, solange die Schlacht läuft. Das Spiel vermischt sie mit dem Sold aus Verträgen: Wir trennen sie Einheit für Einheit, es ist also eine Schätzung. Bei Verträgen zählen nur vergebene Auktionen zum vereinbarten Preis.', 'Les primes sont ce que chaque cagnotte a déjà versé aux combattants, elles augmentent donc tant que la bataille dure. Le jeu les mélange à la paie des contrats : nous les séparons unité par unité, c’est donc une estimation. Des contrats, seules comptent les enchères attribuées, au prix convenu.', 'Premies zijn wat elke pot al aan vechters heeft betaald, dus ze groeien zolang het gevecht duurt. Het spel mengt ze met de betaling van contracten: wij splitsen ze per eenheid, dus het is een schatting. Van contracten tellen alleen toegewezen veilingen, tegen de afgesproken prijs.', 'Belöningarna är vad varje pott redan har betalat ut, så de växer medan striden pågår. Spelet blandar dem med kontraktslön: vi delar upp dem enhet för enhet, så det är en uppskattning. Av kontrakten räknas bara tilldelade auktioner, till avtalat pris.', 'As recompensas são o que cada fundo já pagou a quem combate, por isso crescem enquanto a batalha dura. O jogo mistura-as com o pagamento dos contratos: separamo-las unidade a unidade, logo são uma estimativa. Dos contratos contam só os leilões atribuídos, ao preço acordado.', 'المكافآت هي ما دفعه كل صندوق للمقاتلين حتى الآن، لذا تزداد ما دامت المعركة مستمرة. تخلطها اللعبة بأجور العقود: نفصلها وحدة بوحدة، فهي تقدير. ومن العقود تُحسب المزادات المُرساة فقط بالسعر المتفق عليه.'],
  about2: ['Paid is spending: contracts a nation signed, even for an ally’s front, plus the bounty for the nation fighting on that side, the only one that can fund it. Collected is what its citizens took home, bounty and contract pay together. Don’t add the two up.', 'Pagato è spesa: i contratti firmati da quella nazione, anche per il fronte di un alleato, più la taglia per la nazione che combatte da quel lato, l’unica che può metterla. Incassato è quanto hanno preso i suoi cittadini, taglie e contratti insieme. Le due cifre non si sommano.', 'Pagado es gasto: los contratos firmados por esa nación, también para el frente de un aliado, más la recompensa para la nación que combate en ese bando, la única que puede ponerla. Cobrado es lo que se llevaron sus ciudadanos, recompensas y contratos juntos. No se suman.', 'Bezahlt sind Ausgaben: Verträge, die eine Nation unterschrieben hat, auch für die Front eines Verbündeten, plus das Kopfgeld bei der Nation, die auf dieser Seite kämpft; nur sie kann es stellen. Erhalten ist, was ihre Bürger eingenommen haben, Kopfgeld und Sold zusammen. Beides nicht addieren.', 'Payé est une dépense : les contrats signés par cette nation, même pour le front d’un allié, plus la prime pour la nation qui combat de ce côté, la seule à pouvoir la financer. Encaissé est ce qu’ont touché ses citoyens, primes et contrats confondus. Les deux ne s’additionnent pas.', 'Betaald is uitgave: contracten die een natie tekende, ook voor het front van een bondgenoot, plus de premie voor de natie die aan die kant vecht, de enige die haar kan inleggen. Ontvangen is wat haar burgers kregen, premies en contracten samen. Tel de twee niet op.', 'Betalat är utgifter: kontrakt nationen skrivit, även för en allierads front, plus belöningen för nationen som strider på den sidan, den enda som kan betala den. Mottaget är vad medborgarna fick, belöningar och kontrakt tillsammans. Lägg inte ihop dem.', 'Pago é despesa: os contratos assinados por essa nação, mesmo para a frente de um aliado, mais a recompensa para a nação que combate desse lado, a única que a pode pôr. Recebido é o que os seus cidadãos levaram, recompensas e contratos juntos. Não se somam.', 'المدفوع إنفاق: العقود التي وقّعتها الدولة، حتى لجبهة حليف، إضافة إلى المكافأة للدولة التي تقاتل في ذلك الطرف، وهي وحدها من يموّلها. المحصّل هو ما أخذه مواطنوها من مكافآت وعقود معًا. لا يُجمع الرقمان.'],
  about3: ['Money sent is transfers between treasuries while the battle was open. A treasury is one pot: it may have funded the bounty, the game doesn’t say.', 'I soldi mandati sono bonifici fra tesori arrivati a battaglia aperta. Il tesoro è uno solo: possono aver pagato la taglia, il gioco non lo dice.', 'El dinero enviado son transferencias entre tesoros con la batalla abierta. El tesoro es uno solo: puede haber pagado la recompensa, el juego no lo dice.', 'Gesendetes Geld sind Überweisungen zwischen Staatskassen während der Schlacht. Die Kasse ist ein Topf: Es kann das Kopfgeld bezahlt haben, das Spiel sagt es nicht.', 'L’argent envoyé, ce sont les virements entre trésors pendant la bataille. Un trésor est un seul pot : il a pu financer la prime, le jeu ne le dit pas.', 'Gestuurd geld zijn overboekingen tussen schatkisten tijdens het gevecht. Een schatkist is één pot: het kan de premie hebben betaald, het spel zegt het niet.', 'Skickade pengar är överföringar mellan statskassor under striden. En kassa är en enda pott: de kan ha betalat belöningen, spelet säger det inte.', 'O dinheiro enviado são transferências entre tesouros com a batalha aberta. O tesouro é um só: pode ter pago a recompensa, o jogo não diz.', 'الأموال المرسلة تحويلات بين الخزائن أثناء المعركة. الخزينة واحدة: قد تكون موّلت المكافأة، واللعبة لا تذكر ذلك.'],
  truncated: ['Very large battle: these figures are a minimum.', 'Battaglia molto grande: queste cifre sono un minimo.', 'Batalla muy grande: estas cifras son un mínimo.', 'Sehr große Schlacht: Diese Zahlen sind ein Minimum.', 'Très grande bataille : ces chiffres sont un minimum.', 'Heel groot gevecht: deze cijfers zijn een minimum.', 'Mycket stor strid: siffrorna är ett minimum.', 'Batalha muito grande: estes valores são um mínimo.', 'معركة كبيرة جدًا: هذه الأرقام حد أدنى.'],
  nationFix: ['The game’s nation ranking left out some citizens: we added their pay back by current citizenship.', 'La classifica per nazione del gioco ha perso alcuni cittadini: abbiamo rimesso i loro incassi secondo la cittadinanza di adesso.', 'La clasificación por nación del juego omitió a algunos ciudadanos: añadimos sus cobros según su ciudadanía actual.', 'Die Nationenrangliste des Spiels ließ einige Bürger aus: Wir haben ihre Einnahmen nach heutiger Staatsbürgerschaft ergänzt.', 'Le classement par nation du jeu a omis des citoyens : nous avons rajouté leurs gains selon leur citoyenneté actuelle.', 'De natieranglijst van het spel miste enkele burgers: we telden hun inkomsten weer mee naar huidig burgerschap.', 'Spelets nationslista missade några medborgare: vi har lagt till deras inkomster efter nuvarande medborgarskap.', 'A classificação por nação do jogo deixou de fora alguns cidadãos: repusemos os ganhos pela cidadania atual.', 'أغفل ترتيب الدول في اللعبة بعض المواطنين: أعدنا أرباحهم حسب جنسيتهم الحالية.'],
  moneyWait: ['Adding up the spending…', 'Sommo le spese…', 'Sumando los gastos…', 'Ausgaben werden addiert…', 'Calcul des dépenses…', 'Uitgaven optellen…', 'Räknar ihop utgifterna…', 'A somar os gastos…', 'جارٍ جمع النفقات…'],
  moneyFail: ['The game did not send the spending.', 'Il gioco non ha mandato le spese.', 'El juego no envió los gastos.', 'Das Spiel hat keine Ausgaben gesendet.', 'Le jeu n’a pas envoyé les dépenses.', 'Het spel stuurde de uitgaven niet.', 'Spelet skickade inga utgifter.', 'O jogo não enviou os gastos.', 'لم ترسل اللعبة النفقات.'],
  retry: ['Try again', 'Riprova', 'Reintentar', 'Erneut versuchen', 'Réessayer', 'Opnieuw', 'Försök igen', 'Tentar de novo', 'أعد المحاولة'],
};

export function bT(key, vars) {
  const row = L[key];
  if (!row) return key;
  let s = row[ORDER.indexOf(getLang())] || row[0];
  // Funzione, non stringa: vedi legendI18n.js ("$&" nel nome di una nazione).
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, () => String(v));
  // In arabo «3–149» si leggerebbe al rovescio: il punteggio va isolato.
  if (getLang() === 'ar') s = s.replace(/\d+–\d+/g, m => `\u2066${m}\u2069`);
  return s;
}

/* ── Formati ── */
const loc = () => (getLang() === 'ar' ? 'en' : getLang());
const nf = (v, min, max) => v.toLocaleString(loc(), { minimumFractionDigits: min, maximumFractionDigits: max, useGrouping: 'always' });

/** Due decimali sempre: con una cifra sola metà delle nazioni diceva 0%
 *  (richiesta dell'utente). */
export const pct = (q) => `${nf((q || 0) * 100, 2, 2)}%`;
export const pct1 = (q) => `${nf((q || 0) * 100, 1, 1)}%`;

export function dmg(v) {
  if (v == null || Number.isNaN(v)) return '—';
  if (v >= 1e9) return `${nf(v / 1e9, 0, 2)}B`;
  if (v >= 1e6) return `${nf(v / 1e6, 0, 1)}M`;
  if (v >= 1e3) return `${nf(v / 1e3, 0, 1)}K`;
  return nf(Math.round(v), 0, 0);
}

/** Valuta di gioco: spesso sotto la decina, quindi i decimali restano. */
export function money(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return v >= 10 || v === 0 ? nf(Math.round(v), 0, 0) : nf(v, 2, 2);
}
export const rate = (v) => nf(v, 0, 3);

export const clock = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

/* ── Nazioni e battaglia ── */
export const nameOf = (id) => getNation(id)?.name || '—';

export function flagHtml(id, cls = 'wp-bf-flag') {
  const n = getNation(id);
  const url = n ? getFlagUrl(getNationCode(id, n)) : null;
  return url ? `<img class="${cls}" src="${escapeHtml(url)}" alt="" onerror="this.style.visibility='hidden'">` : `<i class="${cls}"></i>`;
}

export const kindText = (battle, n) => bT(/revol|resist/i.test(battle?.type || '') ? 'revolt' : 'war', { n });

/** Cosa si gioca in questo round. `d` e `a` = round già vinti. */
export function stakeText(battle, d, a) {
  const D = nameOf(battle.defender?.country), A = nameOf(battle.attacker?.country);
  if (d && a) return bT('decider');
  if (a) return bT('matchPoint', { a: A, d: D });
  if (d) return bT('matchPoint', { a: D, d: A });
  return bT('first');
}
