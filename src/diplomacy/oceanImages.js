/* ══════════════════════════════════════════════════════════════
   WarEra+ — I disegni del mare (navi, mostro, relitto, onde)
   ------------------------------------------------------------------
   Illustrazioni fornite dall'utente, decorative: tre "grandi" e otto onde
   per tema. Dove stanno lo dicono i due temi (antiqueTheme.js e
   darkFleetTheme.js), qui si decide COME si mettono sulla mappa.

   ── Perché immagini e non icone (2026-12-23) ────────────────────
   Prima erano layer `symbol`: MapLibre copia l'icona nell'atlante di OGNI
   tile che la contiene, e la copia vive nel worker, nella pagina e sulla
   scheda grafica. A piena risoluzione erano ~470 MB su 1.230, a metà lato
   ancora ~160. Una sorgente `image` tiene UNA texture per disegno,
   appoggiata a quattro coordinate: scala con la mappa da sé (era quello che
   si otteneva a mano con un icon-size che raddoppiava a ogni zoom) e il
   layer raster può stare sotto le terre.

   ── I file ──────────────────────────────────────────────────────
   Gli originali (1536×1024, 8 MB in tutto) stanno in tools/ocean-originals/
   e NON si servono. In public/icons/ocean/ ci sono i WebP, 0,8 MB in tutto:
   portati a 768 px di lato, sfondo bianco reso trasparente dove c'era, e
   ritagliati sul disegno (il resto, fra il 70 e il 95%, era vuoto). `box` è
   il ritaglio in quei pixel, misurato dal centro dell'originale — [sinistra,
   sopra, destra, sotto] — così il punto della mappa resta il centro del
   disegno intero. Un disegno nuovo segue la stessa strada e, se ne
   sostituisce uno, cambia nome: il service worker li tiene 60 giorni.
   ══════════════════════════════════════════════════════════════ */

const DRAWINGS = {
  ship:            { file: 'ship', box: [-196, -211, 221, 172] },
  seaMonster:      { file: 'sea-monster', box: [-297, -216, 270, 178] },
  shipwreck:       { file: 'shipwreck', box: [-329, -244, 328, 187] },
  wave1:           { file: 'wave-1', box: [-310, -76, 298, 69] },
  wave2:           { file: 'wave-2', box: [-297, -90, 319, 48] },
  fleetDestroyers: { file: 'fleet-destroyers', box: [-313, -189, 359, 81] },
  fleetCarrier:    { file: 'fleet-carrier', box: [-335, -195, 344, 205] },
  cargoShip:       { file: 'cargo-ship', box: [-312, -178, 359, 109] },
  waveDark:        { file: 'wave-dark', box: [-343, -99, 358, 53] },
  waveDark2:       { file: 'wave-dark-2', box: [-281, -110, 302, 66] },
  waveDark3:       { file: 'wave-dark-3', box: [-358, -138, 371, 43] },
};

/** Larghezza del mondo in pixel allo zoom minimo della mappa (1.7, vedi
 *  map.js): è lì che `size` vale quello che dice. */
const WORLD_PX = 512 * 2 ** 1.7;

const mercX = (lng) => (lng + 180) / 360;
const mercY = (lat) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / (2 * Math.PI);
const toLng = (x) => x * 360 - 180;
const toLat = (y) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

/** I quattro angoli del ritaglio, girato di `rot` gradi attorno al punto. */
function corners({ lng, lat, rot = 0 }, [left, top, right, bottom], size) {
  const k = size / WORLD_PX;
  const cos = Math.cos((rot * Math.PI) / 180), sin = Math.sin((rot * Math.PI) / 180);
  return [[left, top], [right, top], [right, bottom], [left, bottom]].map(([x, y]) => [
    toLng(mercX(lng) + (x * cos - y * sin) * k),
    toLat(mercY(lat) + (x * sin + y * cos) * k),
  ]);
}

/**
 * Mette i disegni sulla mappa, nascosti: li accende il tema attivo. Un file
 * che non si scarica lascia solo quel punto vuoto.
 *
 * @param {object} map istanza maplibre
 * @param {string} prefix prefisso di sorgenti e layer, uno per gruppo
 * @param {Array<{ id: string, lng: number, lat: number, rot?: number, scale?: number }>} points
 * @param {{ size: number, opacity: number, beforeId?: string }} opts
 * @returns {string[]} i layer creati
 */
export function addOceanDrawings(map, prefix, points, { size, opacity, beforeId }) {
  return points.map((p, i) => {
    const { file, box } = DRAWINGS[p.id];
    const id = `${prefix}-${i}`;
    if (!map.getSource(id)) {
      map.addSource(id, { type: 'image', url: `/icons/ocean/${file}.webp`, coordinates: corners(p, box, size * (p.scale ?? 1)) });
      map.addLayer({
        id, type: 'raster', source: id,
        layout: { visibility: 'none' },
        paint: { 'raster-opacity': opacity, 'raster-fade-duration': 0 },
      }, beforeId);
    }
    return id;
  });
}
