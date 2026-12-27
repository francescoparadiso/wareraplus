/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — la mappa della plancia
   ------------------------------------------------------------------
   La mappa che apre la dashboard di chi entra (cruscotto.js): il
   ministro della difesa ci vede i confini con basi e bunker, quello
   degli esteri il mondo diviso per relazione, il comandante le
   battaglie dove portare l'unità.

   ── PERCHÉ NON UNA SECONDA MAPLIBRE ────────────────────────────────
   Una seconda istanza vorrebbe un altro contesto WebGL e un'altra copia
   della geometria nei worker: centinaia di MB per una mappa che mostra
   regioni piene e una ventina di segni. Qui è un canvas 2D disegnato
   dalla geometria già in memoria (`state.baseGeoJSON`), con i segni come
   elementi veri sopra: si raggiungono con Tab, hanno un nome, e possono
   animarsi in CSS senza ridisegnare la mappa.

   Il canvas si ridisegna SOLO quando cambia qualcosa (dati, vista,
   tema, misura): da fermo costa zero.

   ── LA ROTELLA ─────────────────────────────────────────────────────
   Col mouse sulla mappa la rotella ingrandisce, come sulla mappa vera
   (prima serviva Ctrl: nessuno lo indovinava). La mappa però sta dentro
   una pagina che scorre, quindi la rotella resta alla pagina in due casi:
   se la pagina stava già scorrendo quando la mappa è passata sotto al
   mouse, e quando il mondo è già tutto fuori (o tutto dentro).

   ⚠️ Il punto di una regione è `regionAnchor` (geometria), non
   `state.regionData[id].position`: vedi mappaOperazione.js.
   ══════════════════════════════════════════════════════════════ */

import { state } from '../diplomacy/state.js';
import { regionAnchor } from '../diplomacy/regionGraph.js';
import { arc } from '../diplomacy/flowGeometry.js';

const MONDO = 1000;                       // lato del mondo in unità di progetto
const MASSIMO = 120;                      // ingrandimento più forte
const X = (lng) => ((lng + 180) / 360) * MONDO;
const Y = (lat) => {
  const l = Math.max(-84, Math.min(84, lat));
  return (0.5 - Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)) / (2 * Math.PI)) * MONDO;
};

// ── La geometria, una volta per topologia ───────────────────────────
let _da = null;
let _forme = [];

function forme() {
  if (_da === state.baseGeoJSON) return _forme;
  _da = state.baseGeoJSON;
  _forme = [];
  for (const f of state.baseGeoJSON?.features || []) {
    const id = f.properties?.regionId;
    const g = f.geometry;
    if (!id || !g) continue;
    const poligoni = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    const p = new Path2D();
    let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity;
    for (const pol of poligoni) {
      for (const anello of pol) {
        anello.forEach(([lng, lat], i) => {
          const x = X(lng); const y = Y(lat);
          if (i) p.lineTo(x, y); else p.moveTo(x, y);
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
        });
        p.closePath();
      }
    }
    _forme.push({ id, owner: () => f.properties.countryId, p, box: [x0, y0, x1, y1] });
  }
  return _forme;
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

/**
 * @param {object} o
 * @param {(id: string|null) => void} o.onScegli  clic su una regione
 * @param {{piu: string, meno: string, centra: string, nome: string}} o.testi
 */
export function creaMappa({ onScegli, testi }) {
  const nodo = el('div', 'wp-cr-mappa');
  const tela = document.createElement('canvas');
  tela.className = 'wp-cr-mappa-tela';
  tela.setAttribute('role', 'img');
  tela.setAttribute('aria-label', testi.nome);
  const segniEl = el('div', 'wp-cr-segni');
  const comandi = el('div', 'wp-cr-mappa-comandi');
  nodo.append(tela, segniEl, comandi);

  let modello = { tinta: () => null, proprie: new Set(), segni: [], archi: [], fuoco: [], nomi: 'nazioni', scelta: null };
  let vista = null;                     // { k, x, y }
  let mossaAMano = false;
  let firmaFuoco = '';
  let W = 0; let H = 0;
  let inCoda = false;
  let tinta = (x) => x;

  for (const [testo, nome, fn] of [
    ['+', testi.piu, () => zoom(1.5, W / 2, H / 2)],
    ['−', testi.meno, () => zoom(1 / 1.5, W / 2, H / 2)],
    ['⌖', testi.centra, () => { mossaAMano = false; inquadra(); chiedi(); }],
  ]) {
    const b = el('button', 'wp-cr-mappa-btn', testo);
    b.type = 'button'; b.title = nome; b.setAttribute('aria-label', nome);
    b.addEventListener('click', fn);
    comandi.appendChild(b);
  }

  const chiedi = () => {
    if (inCoda) return;
    inCoda = true;
    requestAnimationFrame(() => { inCoda = false; disegna(); });
  };

  // ── Vista ──────────────────────────────────────────────────────────
  /** Le regioni a fuoco dentro il riquadro. Lo spazio a sinistra resta
   *  libero per il testo della plancia, che sta SOPRA la mappa. */
  function inquadra() {
    if (!W || !H) return;
    const punti = modello.fuoco.map(regionAnchor).filter(Array.isArray).map(([a, b]) => [X(a), Y(b)]);
    let x0 = 0; let x1 = MONDO; let y0 = Y(72); let y1 = Y(-52);
    if (punti.length) {
      const xs = punti.map((p) => p[0]); const ys = punti.map((p) => p[1]);
      x0 = Math.min(...xs); x1 = Math.max(...xs); y0 = Math.min(...ys); y1 = Math.max(...ys);
      const aria = Math.max(6, (x1 - x0) * 0.08);
      x0 -= aria; x1 += aria; y0 -= aria; y1 += aria;
    }
    const sinistra = punti.length && W > 900 ? W * 0.3 : 0;
    const largo = W - sinistra;
    const k = Math.max(W / MONDO, Math.min(60, Math.min(largo / (x1 - x0), H / (y1 - y0))));
    vista = { k, x: sinistra + largo / 2 - k * (x0 + x1) / 2, y: H / 2 - k * (y0 + y1) / 2 };
    if (!punti.length) vista.k = Math.max(W / MONDO, H / (y1 - y0) * 0.98);
    if (!punti.length) { vista.x = W / 2 - vista.k * MONDO / 2; vista.y = H / 2 - vista.k * (y0 + y1) / 2; }
  }

  /** Più fuori di così resterebbe solo il vuoto attorno al mondo. */
  const minimo = () => W / MONDO;

  function zoom(f, cx, cy) {
    if (!vista) return;
    const k = Math.max(minimo(), Math.min(MASSIMO, vista.k * f));
    const r = k / vista.k;
    vista = { k, x: cx - (cx - vista.x) * r, y: cy - (cy - vista.y) * r };
    mossaAMano = true;
    chiedi();
  }

  const aSchermo = ([lng, lat]) => [X(lng) * vista.k + vista.x, Y(lat) * vista.k + vista.y];

  function regioneA(cx, cy) {
    const c = tela.getContext('2d');
    const x = (cx - vista.x) / vista.k; const y = (cy - vista.y) / vista.k;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    const f = forme().find((q) => x >= q.box[0] && x <= q.box[2] && y >= q.box[1] && y <= q.box[3] && c.isPointInPath(q.p, x, y));
    c.restore();
    return f?.id || null;
  }

  // ── Mano ───────────────────────────────────────────────────────────
  let presa = null;
  tela.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    presa = { x: e.clientX, y: e.clientY, vx: vista?.x, vy: vista?.y, mossa: false };
    tela.setPointerCapture(e.pointerId);
  });
  tela.addEventListener('pointermove', (e) => {
    if (!presa || !vista) return;
    const dx = e.clientX - presa.x; const dy = e.clientY - presa.y;
    if (!presa.mossa && Math.hypot(dx, dy) < 4) return;
    presa.mossa = true; mossaAMano = true;
    vista = { ...vista, x: presa.vx + dx, y: presa.vy + dy };
    nodo.classList.add('in-mano');
    chiedi();
  });
  const lascia = (e) => {
    if (!presa) return;
    const clic = !presa.mossa && e.type === 'pointerup';
    presa = null;
    nodo.classList.remove('in-mano');
    if (!clic || !vista) return;
    const r = tela.getBoundingClientRect();
    onScegli(regioneA(e.clientX - r.left, e.clientY - r.top));
  };
  tela.addEventListener('pointerup', lascia);
  tela.addEventListener('pointercancel', lascia);
  let scorsa = 0; let ingrandita = 0;
  const segnaScorsa = () => { scorsa = performance.now(); };
  document.addEventListener('scroll', segnaScorsa, { capture: true, passive: true });
  nodo.addEventListener('wheel', (e) => {
    if (!vista || !e.deltaY) return;
    const ora = performance.now();
    const pizzico = e.ctrlKey || e.metaKey;
    if (!pizzico) {
      if (ora - scorsa < 250) return;
      // In fondo alla corsa la rotella torna alla pagina, ma non nello stesso
      // gesto: la pagina salterebbe mentre si sta ancora rimpicciolendo.
      const finita = e.deltaY > 0 ? vista.k <= minimo() * 1.001 : vista.k >= MASSIMO * 0.999;
      if (finita && ora - ingrandita > 400) return;
    }
    e.preventDefault();
    ingrandita = ora;
    const passo = e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? H : 1);
    const r = tela.getBoundingClientRect();
    zoom(Math.exp(-Math.max(-240, Math.min(240, passo)) * (pizzico ? 0.004 : 0.002)), e.clientX - r.left, e.clientY - r.top);
  }, { passive: false });

  // ── Disegno ────────────────────────────────────────────────────────
  function disegna() {
    if (!W || !H || !nodo.isConnected) return;
    if (!vista) inquadra();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (tela.width !== Math.round(W * dpr) || tela.height !== Math.round(H * dpr)) {
      tela.width = Math.round(W * dpr); tela.height = Math.round(H * dpr);
    }
    const css = getComputedStyle(nodo);
    const v = (n) => css.getPropertyValue(n).trim();
    const terra = v('--cr-terra'); const bordo = v('--cr-bordo'); const griglia = v('--cr-griglia');
    // I colori arrivano come nomi di variabile: il tema li cambia, chi chiama no.
    const _tinte = {};
    tinta = (x) => (x.startsWith('--') ? (_tinte[x] ??= v(x)) : x);
    const accento = v('--pv-accent'); const inchiostro = v('--cr-nome');
    const c = tela.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, W, H);

    // Il reticolo dei gradi: dà la scala e la rotondità del mondo a una
    // mappa senza mare disegnato.
    const passo = vista.k > 14 ? 5 : vista.k > 5 ? 10 : 20;
    c.strokeStyle = griglia; c.lineWidth = 1; c.beginPath();
    for (let g = -180; g <= 180; g += passo) { const x = X(g) * vista.k + vista.x; if (x > 0 && x < W) { c.moveTo(x, 0); c.lineTo(x, H); } }
    for (let g = -80; g <= 80; g += passo) { const y = Y(g) * vista.k + vista.y; if (y > 0 && y < H) { c.moveTo(0, y); c.lineTo(W, y); } }
    c.stroke();

    const { k, x, y } = vista;
    const dentro = forme().filter((f) => f.box[2] * k + x > 0 && f.box[0] * k + x < W && f.box[3] * k + y > 0 && f.box[1] * k + y < H);
    c.setTransform(dpr * k, 0, 0, dpr * k, dpr * x, dpr * y);
    c.lineJoin = 'round';

    // Le nostre regioni prima con un tratto spesso, poi il pieno sopra: del
    // tratto resta visibile solo la parte di fuori, cioè la FRONTIERA.
    const nostre = dentro.filter((f) => modello.proprie.has(f.id));
    c.strokeStyle = accento;
    c.globalAlpha = 0.16; c.lineWidth = 14 / k; for (const f of nostre) c.stroke(f.p);
    c.globalAlpha = 1; c.lineWidth = 4 / k; for (const f of nostre) c.stroke(f.p);

    c.lineWidth = 0.7 / k; c.strokeStyle = bordo;
    for (const f of dentro) {
      const t = modello.tinta(f.id, f.owner());
      // Sotto ogni tinta trasparente c'è la terra: senza, il tratto spesso
      // della frontiera si vedrebbe attraverso.
      c.fillStyle = v('--ins-bg') || '#0d1117'; c.fill(f.p, 'evenodd');
      c.fillStyle = terra; c.fill(f.p, 'evenodd');
      if (t) { c.globalAlpha = t.forza ?? 0.3; c.fillStyle = tinta(t.colore); c.fill(f.p, 'evenodd'); c.globalAlpha = 1; }
      c.stroke(f.p);
    }
    const s = modello.scelta && dentro.find((f) => f.id === modello.scelta);
    if (s) { c.strokeStyle = inchiostro; c.lineWidth = 2 / k; c.stroke(s.p); }

    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    disegnaArchi(c);
    if (modello.nomi) disegnaNomi(c, inchiostro, v('--ins-bg') || '#0d1117');
    posaSegni();
  }

  function disegnaArchi(c) {
    const massimo = Math.max(1, ...modello.archi.map((a) => a.valore));
    c.lineCap = 'round';
    for (const a of modello.archi) {
      const { coords } = arc(a.da, a.a);
      const col = tinta(a.colore);
      const p = coords.map(aSchermo);
      // Un arco che attraversa l'antimeridiano taglierebbe tutto lo schermo.
      const w = 1.2 + 5 * Math.sqrt(a.valore / massimo);
      const g = c.createLinearGradient(...p[0], ...p[p.length - 1]);
      g.addColorStop(0, `${col}22`);
      g.addColorStop(1, col);
      c.strokeStyle = g; c.lineWidth = w;
      c.beginPath(); p.forEach(([px, py], i) => (i ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke();
      const [fx, fy] = p[p.length - 1];
      c.fillStyle = col; c.beginPath(); c.arc(fx, fy, w * 0.9 + 1, 0, 7); c.fill();
    }
  }

  /** I nomi delle nazioni, dove stanno le etichette della mappa vera. Chi
   *  si sovrappone a uno già scritto si salta: prima i più grandi. */
  function disegnaNomi(c, colore, alone) {
    const presi = [];
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.lineJoin = 'round';
    const visti = new Set();
    const voci = [];
    for (const l of state.labelsData || []) {
      const p = l.properties || {};
      if (!p.countryId || !p.name || p.regionId || visti.has(p.countryId) || !Array.isArray(l.coordinates)) continue;
      visti.add(p.countryId);
      voci.push([p.name, l.coordinates]);
    }
    // Se le etichette di nazione non hanno il nome, lo dà la mappa nazioni.
    if (!voci.length) {
      for (const [id, n] of state.nationMap || []) { const q = state.centroids?.get(id); if (q) voci.push([n.name, q]); }
    }
    const corpo = vista.k > 10 ? 13 : 11;
    c.font = `500 ${corpo}px Inter, system-ui, sans-serif`;
    c.lineWidth = 3; c.strokeStyle = alone; c.fillStyle = colore;
    for (const [nome, dove] of voci) {
      const [px, py] = aSchermo(dove);
      // A sinistra c'è il testo: un nome sotto una frase non si legge, e la
      // frase nemmeno.
      if (px < (W > 900 ? W * 0.36 : 20) || px > W - 20 || py < 12 || py > H - 12) continue;
      const w = c.measureText(nome).width / 2 + 6;
      if (vista.k < 6 && nome.length > 14) continue;
      if (presi.some((r) => Math.abs(r[0] - px) < r[2] + w && Math.abs(r[1] - py) < corpo + 5)) continue;
      presi.push([px, py, w]);
      c.globalAlpha = 0.8; c.strokeText(nome, px, py + 14); c.fillText(nome, px, py + 14); c.globalAlpha = 1;
    }
  }

  // ── Segni ──────────────────────────────────────────────────────────
  let posati = [];
  function rifaiSegni() {
    segniEl.textContent = '';
    posati = [];
    for (const s of modello.segni) {
      const dove = regionAnchor(s.regionId);
      if (!dove) continue;
      const b = el('button', `wp-cr-segno${modello.scelta === s.regionId ? ' scelto' : ''}`);
      b.type = 'button';
      b.setAttribute('aria-label', s.nome);
      if (s.tip) b.dataset.tip = s.tip;
      b.append(...s.pezzi());
      b.addEventListener('click', () => onScegli(s.regionId, s));
      segniEl.appendChild(b);
      posati.push([b, dove]);
    }
  }
  function posaSegni() {
    for (const [b, dove] of posati) {
      const [px, py] = aSchermo(dove);
      const fuori = px < -30 || px > W + 30 || py < -30 || py > H + 30;
      b.hidden = fuori;
      if (!fuori) b.style.transform = `translate(${px.toFixed(1)}px, ${py.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  // ── Misura e tema ──────────────────────────────────────────────────
  const misura = new ResizeObserver(() => {
    const r = nodo.getBoundingClientRect();
    if (!r.width || !r.height || (Math.round(r.width) === W && Math.round(r.height) === H)) return;
    W = Math.round(r.width); H = Math.round(r.height);
    if (!mossaAMano) inquadra();
    chiedi();
  });
  misura.observe(nodo);
  const tema = new MutationObserver(chiedi);
  tema.observe(document.body, { attributes: true, attributeFilter: ['class'] });

  return {
    nodo,
    aggiorna(m) {
      modello = { ...modello, ...m };
      const firma = modello.fuoco.join();
      if (firma !== firmaFuoco) { firmaFuoco = firma; mossaAMano = false; inquadra(); }
      if (m.segni || 'scelta' in m) rifaiSegni();
      chiedi();
    },
    /** Porta una regione al centro, senza cambiare di molto la scala. */
    centra(id) {
      const dove = regionAnchor(id);
      if (!dove || !vista) return;
      mossaAMano = true;
      vista.k = Math.max(vista.k, W / 90);
      vista.x = W * (W > 900 ? 0.6 : 0.5) - X(dove[0]) * vista.k;
      vista.y = H / 2 - Y(dove[1]) * vista.k;
      chiedi();
    },
    distruggi() { misura.disconnect(); tema.disconnect(); document.removeEventListener('scroll', segnaScorsa, { capture: true }); tela.width = tela.height = 1; nodo.remove(); },
  };
}
