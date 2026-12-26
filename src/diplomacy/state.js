// state.js
export const state = {
  map: null,
  nazioniGlobal: [],
  mapDataGlobal: null,
  selectedCountryId: null,
  selectedBlocId: null, // WarEra+: alleanza attualmente in focus in modalità 'blocs'
  stretchNames: true,   // WarEra+: nomi distesi sui territori (territoryNames.js)
  showBlocLabels: true, // WarEra+: toggle per nascondere i nomi delle alleanze sulla mappa
  // WarEra+: in vista Sphere la mappa colora i proxy che il radar
  // (src/proxy/radar.js) dà per sicuri almeno al 75%. Con questo a true
  // colora anche i rilevamenti sotto soglia. Non persiste: ogni
  // apertura riparte dalla vista prudente.
  showAllDetectedProxies: false,
  blocFocusColorMap: new Map(), // WarEra+: colori calcolati per il blocco in focus, condivisi tra mappa ed etichette
  // WarEra+ — Anteprima sulla mappa delle alleanze costruite in Alliance
  // Builder (src/diplomacy/builderPreview.js). null = nessuna anteprima, la
  // vista Alleanze disegna il mondo vero (comportamento invariato).
  // Quando c'e', e' una FOTOGRAFIA presa al momento del clic:
  //   { blocs: [{ id, name, color, memberIds, memberCount, pop, dmg,
  //               labelLng, labelLat }],
  //     colorMap: Map(countryId -> colore) }
  // Non tocca ne' blocColorMap ne' externalBlocsInfo, che restano dati di
  // gioco: chi disegna la vista Alleanze legge prima questo, e se e' null
  // ricade su quelli di sempre.
  builderPreview: null,
  customNaps: [],
  nationBaseColorMap: new Map(),
  externalBlocsInfo: [],
  externalNapsList: [],
  externalNapsSet: new Set(),
  nationMap: new Map(),
  multiBlocMap: new Map(),
  blocColorMap: new Map(),
  baseGeoJSON: null,
  originalLabelsData: [],
  labelsData: [],
  mapSource: 'actual',
  coloringMode: 'diplomacy',
  patternImageCache: new Map(),
  flagImageCache: new Map(),
  labelCanvas: null,
  theme: 'dark',
  labelCtx: null,
  alliancesList: [],
  allianceColorMap: new Map(),
  nationAlliancesMap: new Map(),
  diplomacyData: new Map(),
  centroids: new Map(),
  // WarEra+ (borderStyle.js): coppie di nazioni CONFINANTI, ricavate in una
  // passata sugli archi del topology. Solo per queste serve calcolare una
  // relazione da dipingere sul confine.
  borderPairs: [], // [{ key: 'idA|idB', a, b }] — vista ATTUALE
  borderPairsOriginal: [], // le stesse coppie sui confini di inizio partita (vista ORIGINALE)
  battleHeatmapData: null,
  activeBattles: null,     // WarEra+: battaglie in corso, scritte da battleMarkers.js a ogni giro
  // WarEra+: mappa colorata per bonus di battaglia (battleHeatmap.js: setBattleBonusMap)
  battleBonusMap: null,
  bonusViewLoading: false,
  bonusHeatmap: false,      // WarEra+: heatmap aperta dalla vista Bonus battaglia  // WarEra+: vista Bonus battaglia, calcolo in corso
  // WarEra+ heatmap storiche: caricate su richiesta alla prima attivazione
  // della relativa vista, poi tenute qui per la sessione (dati che cambiano
  // lentamente, non vale un refetch ad ogni cambio di modalità).
  contestedCounts: null,      // {regionId: passaggi di mano}
  warIntensityData: null,     // {regionId: danno storico totale}
  warIntensityError: null,    // messaggio se il server non espone l'endpoint
  nationPlaystyle: null,      // {countryId: {war, eco, mixed, undecided, known, total}}
  playstyleTrend: null,       // scala della variante "variazione 7 giorni" (playstyleTrendHeatmap.js)
  playstyleTrendMode: false,  // toggle nel riepilogo: fotografia (false) o variazione nel tempo (true)
  playstyleTrendDays: 7,      // quanti giorni indietro guarda la variazione (slider del riepilogo, 1-7)
  playstyleHistory: null,     // storico grezzo per nazione, scaricato una volta e ri-affettato dallo slider
  playstyleTrendError: null,  // messaggio se lo storico non è disponibile
  // WarEra+ vista Elezioni (politicsHeatmap.js): { countryId: [elezioni aperte] }
  openElections: null,
  openElectionsAt: 0,         // quando è stata scaricata (si rinfresca ogni 3 min a vista aperta)
  openElectionsError: null,   // messaggio se il server non risponde
  // WarEra+ vista Migrazioni (migrationFlows.js): { data, error, days, metric,
  // focus, dir }, creato alla prima apertura. `data` è /migration-flows.
  migration: null,
  // WarEra+ replay della battaglia (battleReplay.js): { active, maxDamage }
  // mentre si riproduce, altrimenti null.
  battleReplay: null,
  // WarEra+ vista Finanziamenti (fundingFlows.js): { data, days, focus, dir, … }
  funding: null,
  // WarEra+ la sfera aperta nel pannello (countryPanel.js), per i fili
  // della vista Sfera (sphereLinks.js). null = nessuna.
  selectedSphereId: null,
  regionData: null,
  regionCache: new Map(), // regionId → { position: [lng,lat], name: string }

  // WarEra+ — etiche del partito al governo (src/diplomacy/countryEthics.js).
  // MAPPA PARZIALE: si riempie sia una nazione alla volta (pannello nazione)
  // sia tutta insieme (vista mappa Bonus produzione), quindi la presenza di
  // una chiave non dice che ci sono tutte — per quello c'è il flag qui sotto.
  countryEthics: null,        // { countryId: info } | null
  countryEthicsComplete: false, // true solo dopo ensureAllCountryEthics()
  countryEthicsVersion: 0,    // sale ad ogni scrittura: invalida le cache a valle
  // Indici O(1) per evitare le scansioni lineari (nazioniGlobal.find /
  // alliancesList.find) che erano sparse dentro loop annidati.
  nationByCode: new Map(),   // 'IT' (uppercase) → nation
  allianceMap: new Map(),    // allianceId → alliance

  // WarEra+: true mentre il pannello "Time machine" è aperto (src/app/timeMachine.js).
  // Letto SOLO da _onRegionClick (map.js) per non aprire la selezione/pannello
  // nazione live mentre si sta guardando lo storico — nessun altro punto del
  // codice esistente lo tocca, additivo con fallback (default false = comportamento invariato).
  timeMachineActive: false,
  // WarEra+ (2026-12-24): la time machine disegna su QUESTA mappa. Mentre è
  // aperta: i nomi di allora (labels.js), la nazione selezionata con chi ha
  // rapporti con lei ({ self, near: Set }), e tre agganci: ridipingere
  // l'istante mostrato (renderMap), uscire (cambio vista), selezionare una
  // nazione (ricerca e preferiti). Tutti null a time machine chiusa.
  timeMachineLabels: null,
  timeMachineOwners: null,      // regione → nazione di allora
  timeMachineBlocs: null,       // i nomi delle alleanze di allora (vista «Alleanze»), forma di externalBlocsInfo
  timeMachineFocus: null,
  timeMachineGroups: null,      // nazione → colore dell'alleanza di allora (vista «Alleanze»)
  timeMachineRender: null,
  timeMachineExit: null,
  timeMachineSelect: null,
};