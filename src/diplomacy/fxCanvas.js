/* ══════════════════════════════════════════════════════════════
   WarEra+ — Le animazioni della mappa, su un canvas tutto loro
   ------------------------------------------------------------------
   Ping, battito del danno, respiri, monete, comete, impulsi delle sfere,
   onde sulla regione di una battaglia: erano tutte sorgenti GeoJSON
   riscritte con setData 25-60 volte al secondo. Ogni setData fa rifare al
   worker TUTTI i tile di quella sorgente e ridisegnare l'intera mappa,
   etichette comprese. Misurato (2026-12-23): 6.672 tile rifatti nei primi
   sedici secondi per i soli ping dell'apertura, e ~90 MB di memoria in più
   che la pagina non restituiva.

   È lo stesso difetto che avevano le navi, e la stessa soluzione
   (shipOverlay.js): un <canvas> 2D sopra la mappa, di cui MapLibre non sa
   niente. Uno solo per tutte, perché di solito ne è accesa una per volta.

   Come si usa: `setFx('mia-animazione', forme)` a ogni fotogramma, e
   `setFx('mia-animazione', [])` per spegnerla. Le forme restano disegnate
   (e seguono pan e zoom) finché non si cambiano: un fotogramma fermo è una
   chiamata sola. Quando non c'è più niente il canvas restituisce la memoria.

   Una forma è una di queste, coi pixel in px CSS e `at` in [lng, lat]:
     { at, r, fill, fo, stroke, sw, so }  cerchio (fo/so = opacità)
     { at, r, glow, o }                   alone sfumato, pieno al centro
     { line, stroke, sw, so }             linea, in [[lng, lat], …]
     { at, img, size, o, dy }             immagine, spostata di dy px

   ⚠️ Sta sopra i layer di MapLibre (frecce e numeri compresi) e sotto i
   nomi delle nazioni (canvas a z-index 500) e i marker DOM.
   ══════════════════════════════════════════════════════════════ */

import { state } from './state.js';

const MAX_DPR = 2;
const FREE_AFTER_MS = 1500;   // vuoto da tanto → si libera la memoria

const _groups = new Map();    // nome → forme
let _canvas = null;
let _ctx = null;
let _w = 0, _h = 0;
let _queued = false;
let _freeTimer = 0;

function ensureCanvas(map) {
  if (_canvas) return;
  _canvas = document.createElement('canvas');
  _canvas.className = 'wp-fx-canvas';
  _canvas.setAttribute('aria-hidden', 'true');
  _canvas.style.cssText = 'position:absolute;top:0;left:0;pointer-events:none;';
  map.getCanvas().insertAdjacentElement('afterend', _canvas);
  _ctx = _canvas.getContext('2d');
  // Dentro lo stesso fotogramma in cui MapLibre ridisegna: le forme
  // seguono la mappa senza ritardo.
  map.on('move', () => { if (_groups.size) draw(); });
  map.on('resize', () => { _w = 0; if (_groups.size) draw(); });
}

function resize(map) {
  const gl = map.getCanvas();
  _w = gl.clientWidth;
  _h = gl.clientHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  _canvas.width = Math.round(_w * dpr);
  _canvas.height = Math.round(_h * dpr);
  _canvas.style.width = _w + 'px';
  _canvas.style.height = _h + 'px';
  _ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/** Lo stesso colore a opacità zero: sfumando verso `transparent`, che è un
 *  nero trasparente, a metà strada l'alone verrebbe grigio. */
function clearOf(color) {
  const rgb = color.startsWith('#') ? [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16)) : color.match(/[\d.]+/g).slice(0, 3);
  return `rgba(${rgb.join(',')},0)`;
}

function drawShape(map, s, shift) {
  const at = (p) => map.project([p[0] + shift, p[1]]);
  if (s.line) {
    _ctx.beginPath();
    s.line.forEach((p, i) => { const q = at(p); if (i) _ctx.lineTo(q.x, q.y); else _ctx.moveTo(q.x, q.y); });
    _ctx.globalAlpha = s.so ?? 1;
    _ctx.strokeStyle = s.stroke;
    _ctx.lineWidth = s.sw;
    _ctx.stroke();
    return;
  }
  const { x, y } = at(s.at);
  const reach = s.img ? s.size : s.r + (s.sw || 0);
  if (x < -reach || y < -reach - Math.abs(s.dy || 0) || x > _w + reach || y > _h + reach + Math.abs(s.dy || 0)) return;
  if (s.img) {
    _ctx.globalAlpha = s.o ?? 1;
    _ctx.drawImage(s.img, x - s.size / 2, y + (s.dy || 0) - s.size / 2, s.size, s.size);
    return;
  }
  if (s.glow) {
    const g = _ctx.createRadialGradient(x, y, 0, x, y, s.r);
    g.addColorStop(0, s.glow);
    g.addColorStop(1, clearOf(s.glow));
    _ctx.globalAlpha = s.o ?? 1;
    _ctx.fillStyle = g;
    _ctx.beginPath(); _ctx.arc(x, y, s.r, 0, Math.PI * 2); _ctx.fill();
    return;
  }
  if (s.fill) {
    _ctx.globalAlpha = s.fo ?? 1;
    _ctx.fillStyle = s.fill;
    _ctx.beginPath(); _ctx.arc(x, y, s.r, 0, Math.PI * 2); _ctx.fill();
  }
  if (s.stroke) {
    // Come in MapLibre: il bordo sta fuori dal raggio.
    _ctx.globalAlpha = s.so ?? 1;
    _ctx.strokeStyle = s.stroke;
    _ctx.lineWidth = s.sw;
    _ctx.beginPath(); _ctx.arc(x, y, s.r + s.sw / 2, 0, Math.PI * 2); _ctx.stroke();
  }
}

function draw() {
  const map = state.map;
  if (!_ctx || !map) return;
  if (!_w) resize(map);
  _ctx.clearRect(0, 0, _w, _h);
  _ctx.lineCap = _ctx.lineJoin = 'round';
  // Con renderWorldCopies la mappa può mostrare più copie del mondo: una
  // forma va in ognuna di quelle visibili.
  const b = map.getBounds();
  const first = Math.floor((b.getWest() + 180) / 360), last = Math.floor((b.getEast() + 180) / 360);
  for (const shapes of _groups.values()) {
    for (const s of shapes) for (let k = first; k <= last; k++) drawShape(map, s, 360 * k);
  }
  _ctx.globalAlpha = 1;
}

/** Le forme di un'animazione adesso; un elenco vuoto la spegne. */
export function setFx(name, shapes) {
  if (!shapes.length && !_groups.has(name)) return;
  if (shapes.length) _groups.set(name, shapes); else _groups.delete(name);
  if (!state.map) return;
  ensureCanvas(state.map);
  clearTimeout(_freeTimer);
  if (!_groups.size) {
    _freeTimer = setTimeout(() => { _canvas.width = _canvas.height = 1; _w = 0; }, FREE_AFTER_MS);
  }
  // Due animazioni accese insieme = un disegno solo per fotogramma.
  if (_queued) return;
  _queued = true;
  queueMicrotask(() => { _queued = false; draw(); });
}

let _coin = null;
/** La moneta dei Finanziamenti: rotonda, senza faccia, va bene in tutte le
 *  direzioni; a distinguere i versi ci pensano le linee. */
export function coinImage() {
  if (_coin) return _coin;
  const size = 40;
  _coin = document.createElement('canvas');
  _coin.width = _coin.height = size;
  const ctx = _coin.getContext('2d');
  const g = ctx.createRadialGradient(size * 0.38, size * 0.35, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, '#fff3c4');
  g.addColorStop(0.45, '#f2c94c');
  g.addColorStop(1, '#a8740f');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2); ctx.fill();
  ctx.lineWidth = 2.5; ctx.strokeStyle = '#7a5208';
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(122,82,8,.6)';
  ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 8, 0, Math.PI * 2); ctx.stroke();
  return _coin;
}
/** Il suo lato in px CSS a grandezza 1. */
export const COIN_PX = 20;
