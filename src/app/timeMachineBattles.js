/* ══════════════════════════════════════════════════════════════
   WarEra+ — Le battaglie del giorno sul fronte, nella time machine
   ------------------------------------------------------------------
   Il tratto di confine fra chi attacca e la regione attaccata si accende:
   è la linea su cui si combatte, e se la regione cade il fronte parte
   proprio da lì (timeMachineFront.js). Fino al 2026-12-24 erano frecce
   dalla capitale dell'attaccante, tolte su richiesta dell'utente.
   Chi attacca da lontano (nessun confine in comune) ha un anello sulla
   regione. Tutto fermo: a muoversi è il fronte.

   Dati: la stessa giornata storica che timeMachineDay.js scarica già. La
   regione la aggiunge il server cercando l'id della battaglia
   nell'archivio delle battaglie: c'è da luglio 2026, non per i giorni
   importati prima — lì non si accende niente, e non è un "nessuna
   battaglia". L'attaccante arriva come codice ISO (state.nationByCode).

   ── Lo spessore ────────────────────────────────────────────────────
   Il danno c'è solo nei giorni scattati da noi (dal 19 settembre 2026);
   prima c'è la POTENZA dei due schieramenti, che dice lo stesso quale
   battaglia pesava di più; senza neanche quella, tutte uguali. È sempre
   relativo alle battaglie DELLO STESSO giorno, quindi le misure non si
   mescolano. Con una nazione selezionata, solo le sue.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { borderWith, getTimeMachineMap, TM_LYR_FILL } from './timeMachineMap.js';

const SRC = 'wp-tm-battles-src';
const LYR_GLOW = 'wp-tm-battles-glow';
const LYR_LINE = 'wp-tm-battles-line';
const LYR_RING = 'wp-tm-battles-ring';
const COLOR = '#ff7b39';

let _sig = '';

function ensureLayers(map) {
  if (map.getSource(SRC)) return true;
  if (!map.getLayer(TM_LYR_FILL)) return false;
  map.addSource(SRC, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  const line = { type: 'line', source: SRC, filter: ['!=', ['geometry-type'], 'Point'], layout: { 'line-cap': 'round', 'line-join': 'round' } };
  map.addLayer({ ...line, id: LYR_GLOW, paint: { 'line-color': COLOR, 'line-width': ['+', 6, ['*', 8, ['get', 'w']]], 'line-blur': 6, 'line-opacity': 0.55 } });
  map.addLayer({ ...line, id: LYR_LINE, paint: { 'line-color': COLOR, 'line-width': ['+', 2, ['*', 2.5, ['get', 'w']]] } });
  map.addLayer({
    id: LYR_RING, type: 'circle', source: SRC, filter: ['==', ['geometry-type'], 'Point'],
    paint: {
      'circle-radius': ['+', 4, ['*', 5, ['get', 'w']]], 'circle-color': 'rgba(0,0,0,0)',
      'circle-stroke-color': COLOR, 'circle-stroke-width': 2,
    },
  });
  return true;
}

const weightOf = b => (b.attackerDamage || 0) + (b.defenderDamage || 0) || (b.attackerPower || 0) + (b.defenderPower || 0) || 1;

/** `battles`: le righe del giorno (timeMachineDay.js), null = nessun dato;
 *  `owners`: chi possiede cosa adesso; `focusId`: la nazione selezionata. */
export function setTimeMachineBattles(battles, owners, focusId = null) {
  const map = getTimeMachineMap();
  if (!map || !battles?.length || !owners) { clearTimeMachineBattles(); return; }
  if (!ensureLayers(map)) return;
  const maxV = Math.max(1, ...battles.map(weightOf));
  const byCode = c => state.nationByCode?.get(String(c || '').toUpperCase())?._id;
  const rows = [];
  for (const b of battles) {
    const atk = byCode(b.attackerCode), def = byCode(b.defenderCode);
    if (!b.regionId || !atk || (focusId && atk !== focusId && def !== focusId)) continue;
    if (owners[b.regionId] === atk) continue;      // già presa: ci pensa il fronte
    rows.push({ rid: b.regionId, w: Math.sqrt(weightOf(b) / maxV), lines: borderWith(b.regionId, atk) });
  }
  const sig = rows.map(r => `${r.rid}:${r.w.toFixed(2)}:${r.lines.map(l => l[0]).join()}`).join('|');
  if (sig === _sig) return;
  _sig = sig;
  const features = [];
  for (const { rid, w, lines } of rows) {
    const at = state.regionData?.[rid]?.position;
    if (lines.length) features.push({ type: 'Feature', properties: { w }, geometry: { type: 'MultiLineString', coordinates: lines } });
    else if (Array.isArray(at)) features.push({ type: 'Feature', properties: { w }, geometry: { type: 'Point', coordinates: at } });
  }
  map.getSource(SRC).setData({ type: 'FeatureCollection', features });
}

export function clearTimeMachineBattles() {
  if (!_sig) return;
  _sig = '';
  getTimeMachineMap()?.getSource(SRC)?.setData({ type: 'FeatureCollection', features: [] });
}
