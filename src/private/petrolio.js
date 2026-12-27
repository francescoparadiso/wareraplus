/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — il petrolio di una nazione
   ------------------------------------------------------------------
   Quanto ne consuma all'ora adesso, per la propria nazione o per qualunque
   altra. Il gioco non dà il totale, ma si ricostruisce da dati pubblici:

     · bunker, basi e centri di pacificazione accesi di tutto il mondo in una
       richiesta (upgrade.getMapUpgrades). Il mantenimento di ognuno è
       max(minimo, tariffa × sviluppo): le tariffe stanno in
       gameConfig.upgradesConfig, lo sviluppo è quello MEDIO della nazione che
       ha la regione (`averageDevelopment`, «sets most costs… upgrade upkeep»
       dice il gioco), o della regione per i centri di pacificazione;
     · i quartier generali degli Eserciti di Stato: chi ha pagato all'ultimo
       tick lo dice stateArmyExpense.getLedger (`at`), quanto il livello.
   Quelle in accensione stanno a parte: non sappiamo se il gioco le faccia
   già pagare. Resta una STIMA (l'arrotondamento non è documentato), e la
   vista lo dice.

   ⚠️ LE RISERVE NON CI SONO, e non è una dimenticanza: l'inventario di una
   nazione (inventory.getById) risponde solo a chi è entrato nel gioco e non è
   nell'API ufficiale. Senza, neanche «fra quanto finiscono» si può dire.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { trpcCall } from '../shared/trpcClient.js';
import { crT } from './i18nCruscotto.js';
import { nomeNazione, nomeRegione } from './battles.js';
import { el, con, num, compatto, paese, segnoDifesa, sezione, vuoto, tabella } from './pezzi.js';

/** Il mantenimento orario di una costruzione. */
export function mantenimento(liv, svilNazione, svilRegione) {
  if (!liv) return 0;
  const quota = liv.maintenanceCostRegionDevScale != null
    ? liv.maintenanceCostRegionDevScale * (Number(svilRegione) || 0)
    : (liv.maintenanceCostCountryDevScale || 0) * (Number(svilNazione) || 0);
  return Math.max(Number(liv.minimumMaintenanceCost) || 0, quota);
}

/** Le costruzioni accese o in accensione di una nazione, col loro costo. */
export function costruzioniDi(cid, mondo, regioni, nazione) {
  const out = [];
  for (const u of mondo.costruzioni) {
    if (u.status !== 'active' && u.status !== 'pending') continue;
    const r = regioni?.[u.region];
    if (r?.country !== cid) continue;
    const liv = mondo.tariffe?.[u.upgradeType]?.levels?.[u.level];
    out.push({ regione: u.region, tipo: u.upgradeType, livello: u.level, stato: u.status, ora: mantenimento(liv, nazione?.averageDevelopment, r.development) });
  }
  return out.sort((a, b) => b.ora - a.ora);
}

/** Chi ha pagato il quartier generale all'ultima ora piena. */
export function esercitiDi(spons, righe, tariffe, ora = Date.now()) {
  const attivi = new Set((spons?.active || []).map((s) => s.mu));
  const visti = new Set(); let tot = 0;
  for (const x of righe || []) {
    // 70 minuti: il tick è all'ora piena, e per qualche secondo l'ultimo
    // registrato è ancora quello di prima.
    if (x.kind !== 'hqOil' || visti.has(x.mu) || !attivi.has(x.mu) || ora - Date.parse(x.at) > 70 * 60_000) continue;
    visti.add(x.mu);
    tot += Number(tariffe?.headquarters?.levels?.[spons.mus?.[x.mu]?.hqLevel]?.maintenanceCost) || 0;
  }
  return { n: visti.size, ora: tot };
}

const leggiMondo = async () => {
  const [costruzioni, cfg, prezzi] = await Promise.all([
    trpcCall('upgrade.getMapUpgrades', {}), trpcCall('gameConfig.getGameConfig', {}), trpcCall('itemTrading.getPrices', {}).catch(() => null),
  ]);
  if (!Array.isArray(costruzioni) || !cfg?.upgradesConfig) throw new Error('mappa delle costruzioni non leggibile');
  return { costruzioni, tariffe: cfg.upgradesConfig, prezzo: Number(prezzi?.oil) || null };
};
const leggiEserciti = async (id) => {
  const [spons, reg] = await Promise.all([
    trpcCall('muSponsorship.getByCountry', { countryId: id }), trpcCall('stateArmyExpense.getLedger', { countryId: id, limit: 100 }),
  ]);
  return { spons, righe: reg?.items || [] };
};

const NOME = { bunker: 'lgBunker', base: 'lgBase', pacificationCenter: 'oilPac' };
function numeri(voci) {
  const g = el('dl', 'wp-cr-petrolio-numeri');
  for (const [nome, valore] of voci) con(g, con(el('div'), el('dt', null, nome), el('dd', null, valore)));
  return g;
}

export function sezPetrolio(k) {
  const id = k.st.petrolio || k.cid;
  const mondo = k.leggi('petrolioMondo', leggiMondo);
  const es = k.leggi(`petrolioEserciti:${id}`, () => leggiEserciti(id));

  const menu = el('select', 'wp-pv-input');
  menu.setAttribute('aria-label', crT('oilWhose'));
  for (const n of [...(state.nationMap?.keys() || [])].map((x) => [x, nomeNazione(x)]).filter((x) => x[1])
    .sort((a, b) => Number(b[0] === k.cid) - Number(a[0] === k.cid) || a[1].localeCompare(b[1]))) {
    const o = el('option', null, n[1]); o.value = n[0]; o.selected = n[0] === id; menu.appendChild(o);
  }
  menu.addEventListener('change', () => k.cambia({ petrolio: menu.value }));
  const testa = con(el('div', 'wp-cr-petrolio-chi'), paese(id), menu);
  const chiudi = (...corpo) => sezione('petrolio', crT('sOil'), [testa, ...corpo], { larga: true });
  if (!mondo) return chiudi(vuoto(crT(mondo === undefined ? 'loading' : 'noData')));

  const tutte = costruzioniDi(id, mondo, state.regionData, state.nationMap?.get(id));
  const accese = tutte.filter((x) => x.stato === 'active'); const inArrivo = tutte.filter((x) => x.stato === 'pending');
  const arm = es ? esercitiDi(es.spons, es.righe, mondo.tariffe) : null;
  const consumo = accese.reduce((s, x) => s + x.ora, 0) + (arm?.ora || 0);
  const righe = accese.map((x) => [
    con(el('span', 'wp-cr-paese'), x.tipo === 'pacificationCenter' ? null : segnoDifesa(x.tipo), el('span', null, `${crT(NOME[x.tipo] || x.tipo)} ${x.livello}`)),
    nomeRegione(x.regione), { v: x.ora, n: num(x.ora) },
  ]);
  if (arm?.n) righe.push([crT('oilArmies', { n: arm.n }), '', { v: arm.ora, n: num(arm.ora) }]);

  return chiudi(
    numeri([
      [crT('oilHour'), num(consumo)],
      mondo.prezzo && [crT('oilDayCost'), compatto(consumo * 24 * mondo.prezzo)],
    ].filter(Boolean)),
    inArrivo.length ? el('p', 'wp-cr-testo', crT('oilPending', { n: inArrivo.length, v: num(consumo + inArrivo.reduce((s, x) => s + x.ora, 0)) })) : '',
    es === null ? el('p', 'wp-cr-nota', crT('oilArmiesNo')) : '',
    righe.length ? tabella([[crT('oilWhat')], [crT('sRegions')], [crT('oilHour'), 1]], righe) : '',
    el('p', 'wp-cr-nota', crT('oilNote')),
  );
}
