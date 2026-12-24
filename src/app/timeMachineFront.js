/* ══════════════════════════════════════════════════════════════
   WarEra+ — Time machine: il fronte che avanza
   ------------------------------------------------------------------
   Richiesta dell'utente (2026-12-24): niente frecce per le conquiste; la
   regione presa non deve cambiare colore di botto ma riempirsi piano
   piano, «come quelle simulazioni in cui il fronte avanza».

   Finché una regione sta passando di mano la disegna questo layer, non
   quello delle regioni (timeMachineMap.js la rende trasparente lì sotto):
   ogni pixel ha il colore nuovo se il fronte l'ha già superato, il
   vecchio se no, e sul filo c'è una linea luminosa.

   ── DA DOVE AVANZA ─────────────────────────────────────────────────
   Dal confine con le regioni che il conquistatore ha già (`segs`, scelti
   da timeMachineMap.js). La distanza di un pixel da quel confine la
   calcola lo shader: esatta a ogni zoom, e nessuna geometria da
   rimandare alla mappa a ogni fotogramma (era quello il blocco di prima).
   Un po' di rumore sulla distanza rende il fronte frastagliato invece
   che un righello.

   ── IL PASSO ───────────────────────────────────────────────────────
   Una regione può avere isole lontane: con una distanza che cresce
   sempre uguale il fronte passerebbe metà del tempo in mezzo al mare. Il
   passo segue quindi anche dove sta davvero la terra (i quantili delle
   distanze dei suoi vertici).

   È un "custom layer" di MapLibre 4: render(gl, matrix) in coordinate
   mercator 0–1. ⚠️ MapLibre 5 cambia questa firma.
   ══════════════════════════════════════════════════════════════ */

import earcut, { flatten } from 'earcut';
import { state } from '../diplomacy/state.js';

export const LYR_FRONT = 'wp-tm-front';
const MAX_SEGS = 16;             // tratti di confine passati allo shader
const QUANTILES = 12;

/** regionId → { from, to, start, dur, segs, max, q } delle regioni in corso. */
export const fronts = new Map();

const _merc = ([lng, lat]) => [(lng + 180) / 360, 0.5 - Math.log(Math.tan(Math.PI / 4 + lat * Math.PI / 360)) / (2 * Math.PI)];

// ==================== GEOMETRIA ====================

let _featuresOf = null, _features = null;
const _mesh = new Map();         // regionId → { verts, index, buffer, elements }

function _meshOf(rid) {
  let m = _mesh.get(rid);
  if (m) return m;
  if (_featuresOf !== state.baseGeoJSON) {
    _featuresOf = state.baseGeoJSON;
    _features = new Map(_featuresOf.features.map(f => [f.properties?.regionId, f.geometry]));
  }
  const g = _features.get(rid);
  if (!g) return null;
  const verts = [], index = [];
  for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) {
    const { vertices, holes, dimensions } = flatten(poly.map(ring => ring.map(_merc)));
    const base = verts.length / 2;
    for (const i of earcut(vertices, holes, dimensions)) index.push(i + base);
    for (const v of vertices) verts.push(v);
  }
  m = { verts: new Float32Array(verts), index: new Uint32Array(index) };
  _mesh.set(rid, m);
  return m;
}

/** Al più MAX_SEGS tratti [x0,y0,x1,y1] che seguono le linee date (lng/lat). */
function _segments(lines) {
  const runs = lines.map((line) => {
    const pts = line.map(_merc), at = [0];
    for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    return { pts, at, len: at[at.length - 1] };
  }).sort((a, b) => b.len - a.len).slice(0, MAX_SEGS);
  const total = runs.reduce((s, r) => s + r.len, 0) || 1;
  const spare = MAX_SEGS - runs.length, out = [];
  for (const { pts, at, len } of runs) {
    const n = Math.min(Math.max(1, pts.length - 1), 1 + Math.floor(spare * len / total));
    let i = 0, prev = pts[0];
    for (let k = 1; k <= n; k++) {
      const want = len * k / n;
      while (i < at.length - 2 && at[i + 1] < want) i++;
      const f = pts.length > 1 && at[i + 1] > at[i] ? Math.min(1, (want - at[i]) / (at[i + 1] - at[i])) : 0;
      const b = pts[i + 1] || pts[i];
      const p = [pts[i][0] + (b[0] - pts[i][0]) * f, pts[i][1] + (b[1] - pts[i][1]) * f];
      out.push(prev[0], prev[1], p[0], p[1]);
      prev = p;
    }
  }
  return new Float32Array(out);
}

function _distance(x, y, segs) {
  let best = Infinity;
  for (let i = 0; i < segs.length; i += 4) {
    const ax = segs[i], ay = segs[i + 1], dx = segs[i + 2] - ax, dy = segs[i + 3] - ay;
    const l = dx * dx + dy * dy;
    const t = l ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l)) : 0;
    best = Math.min(best, (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2);
  }
  return Math.sqrt(best);
}

/** Il vertice della regione più vicino a un punto: dove si sbarca. */
export function nearestShore(rid, lngLat) {
  const m = _meshOf(rid);
  if (!m) return null;
  const [px, py] = _merc(lngLat);
  let best = null, bestD = Infinity;
  for (let i = 0; i < m.verts.length; i += 2) {
    const d = (m.verts[i] - px) ** 2 + (m.verts[i + 1] - py) ** 2;
    if (d < bestD) { bestD = d; best = [m.verts[i], m.verts[i + 1]]; }
  }
  return best && [best[0] * 360 - 180, Math.atan(Math.sinh(Math.PI * (1 - 2 * best[1]))) * 180 / Math.PI];
}

/** Mette in moto una regione. `lines`: da dove parte il fronte (lng/lat);
 *  un punto solo = si allarga da lì. Falso se non c'è niente da animare. */
export function startFront(rid, { from, to, lines, start, dur }) {
  const m = _meshOf(rid);
  if (!m || !m.index.length || !lines?.length) return false;
  const segs = _segments(lines);
  const step = 2 * Math.max(1, Math.ceil(m.verts.length / 2 / 400)), ds = [];
  for (let i = 0; i < m.verts.length; i += step) ds.push(_distance(m.verts[i], m.verts[i + 1], segs));
  ds.sort((a, b) => a - b);
  const max = ds[ds.length - 1] || 1e-6;
  const q = Array.from({ length: QUANTILES + 1 }, (_, k) => ds[Math.round((ds.length - 1) * k / QUANTILES)]);
  q[0] = 0;
  fronts.set(rid, { from, to, start, dur, segs, max, q });
  return true;
}

export const frontProgress = (f, now) => Math.min(1, Math.max(0, (now - f.start) / f.dur));

function _reach(f, p) {
  const k = p * QUANTILES, i = Math.min(QUANTILES - 1, Math.floor(k));
  return 0.35 * p * f.max + 0.65 * (f.q[i] + (f.q[i + 1] - f.q[i]) * (k - i));
}

// ==================== COLORI ====================

let _ctx = null;
const _rgb = new Map();
function _parse(css) {
  let c = _rgb.get(css);
  if (c) return c;
  _ctx ||= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  _ctx.fillStyle = css;
  _ctx.fillRect(0, 0, 1, 1);
  c = [..._ctx.getImageData(0, 0, 1, 1).data].slice(0, 3).map(v => v / 255);
  _rgb.set(css, c);
  return c;
}

// ==================== LAYER ====================

const VERT = `
attribute vec2 a_pos;
uniform mat4 u_matrix;
uniform float u_wrap;
varying highp vec2 v_pos;
void main() { v_pos = a_pos; gl_Position = u_matrix * vec4(a_pos.x + u_wrap, a_pos.y, 0.0, 1.0); }`;

const FRAG = `
precision highp float;
varying highp vec2 v_pos;
uniform vec4 u_segs[${MAX_SEGS}];
uniform int u_count;
uniform float u_reach, u_amp, u_freq, u_px, u_glow, u_opacity;
uniform vec2 u_origin;
uniform vec3 u_old, u_new, u_line;
float hash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
}
void main() {
  float d2 = 1e9;
  for (int i = 0; i < ${MAX_SEGS}; i++) {
    if (i >= u_count) break;
    vec2 a = u_segs[i].xy, ab = u_segs[i].zw - a, ap = v_pos - a;
    float l = dot(ab, ab);
    vec2 r = ap - ab * (l > 0.0 ? clamp(dot(ap, ab) / l, 0.0, 1.0) : 0.0);
    d2 = min(d2, dot(r, r));
  }
  vec2 n = (v_pos - u_origin) * u_freq + 40.0;
  float wob = noise(n) * 0.65 + noise(n * 2.7) * 0.35;
  // Quanti pixel dietro (+) o davanti (-) al fronte.
  float f = (u_reach - sqrt(d2) - (wob * 2.0 - 1.0) * u_amp) / u_px;
  vec3 c = mix(u_old, u_new, clamp(f + 0.5, 0.0, 1.0));
  float line = exp(-f * f / 2.2);
  float halo = f > 0.0 ? 0.55 * exp(-f / 9.0) : 0.35 * exp(f / 4.0);
  c = mix(c, u_line, clamp(max(line, halo), 0.0, 1.0) * u_glow);
  gl_FragColor = vec4(c, 1.0) * u_opacity;
}`;

let _prog = null, _loc = null;

function _compile(gl) {
  const shader = (type, src) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, shader(gl.FRAGMENT_SHADER, FRAG));
  gl.bindAttribLocation(p, 0, 'a_pos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  for (const u of ['matrix', 'wrap', 'segs', 'count', 'reach', 'amp', 'freq', 'px', 'glow', 'opacity', 'origin', 'old', 'new', 'line']) loc[u] = gl.getUniformLocation(p, `u_${u}`);
  return [p, loc];
}

/** Il layer da aggiungere alla mappa. `colorOf(owner)`: la tinta di una
 *  nazione adesso (tema e nazione selezionata compresi). */
export function frontLayer(colorOf, opacity) {
  return {
    id: LYR_FRONT, type: 'custom', renderingMode: '2d',
    onAdd(map, gl) {
      gl.getExtension('OES_element_index_uint');   // serve solo su WebGL 1
      for (const m of _mesh.values()) m.buffer = null;
      try { [_prog, _loc] = _compile(gl); }
      catch (err) { _prog = null; console.warn('WarEra+ time machine: fronte non disponibile:', err.message); }
    },
    render(gl, matrix) {
      if (!fronts.size || !_prog) return;
      const now = performance.now(), map = state.map, b = map.getBounds();
      gl.useProgram(_prog);
      gl.uniformMatrix4fv(_loc.matrix, false, new Float32Array(matrix));
      gl.uniform1f(_loc.px, 1 / (512 * 2 ** map.getZoom()));
      gl.uniform1f(_loc.opacity, opacity);
      gl.enableVertexAttribArray(0);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      // Il mondo si ripete ai lati: si disegna ogni copia in vista.
      const w0 = Math.floor((b.getWest() + 180) / 360), w1 = Math.floor((b.getEast() + 180) / 360);
      for (const [rid, f] of fronts) {
        const m = _meshOf(rid);
        if (!m.buffer) {
          m.buffer = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
          gl.bufferData(gl.ARRAY_BUFFER, m.verts, gl.STATIC_DRAW);
          m.elements = gl.createBuffer();
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.elements);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, m.index, gl.STATIC_DRAW);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, m.buffer);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.elements);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        const p = frontProgress(f, now), amp = f.max * 0.1, to = _parse(colorOf(f.to));
        gl.uniform4fv(_loc.segs, f.segs);
        gl.uniform1i(_loc.count, f.segs.length / 4);
        gl.uniform1f(_loc.reach, _reach(f, p) + amp * (2 * p - 1) * 1.05);
        gl.uniform1f(_loc.amp, amp);
        gl.uniform1f(_loc.freq, 5 / f.max);
        // La linea si accende partendo e si spegne arrivando.
        gl.uniform1f(_loc.glow, Math.min(1, p / 0.08, (1 - p) / 0.15));
        gl.uniform2f(_loc.origin, f.segs[0], f.segs[1]);
        gl.uniform3fv(_loc.old, _parse(colorOf(f.from)));
        gl.uniform3fv(_loc.new, to);
        gl.uniform3fv(_loc.line, to.map(v => v + (1 - v) * 0.65));
        for (let w = w0; w <= w1; w++) {
          gl.uniform1f(_loc.wrap, w);
          gl.drawElements(gl.TRIANGLES, m.index.length, gl.UNSIGNED_INT, 0);
        }
      }
    },
  };
}
