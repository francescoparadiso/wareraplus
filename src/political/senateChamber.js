/* ══════════════════════════════════════════════════════════════
   WarEra+ — Vista Senato: l'aula (geometria e disegno)
   ------------------------------------------------------------------
   Rifatta il 2026-12-23. Prima i seggi erano carte ruotate lungo l'arco e
   il governo un riquadro appoggiato SOPRA: copriva i seggi in ogni
   nazione, e nei parlamenti grossi un "aggiustamento" spostava le carte ma
   non gli spicchi colorati, quindi colore e seggio non coincidevano più.

   Qui il governo fa parte del disegno: siede nel centro dell'emiciclo, al
   banco della presidenza, e il primo raggio parte da quanto è grande il
   suo blocco. Tutto si calcola PRIMA di disegnare, sulla misura vera del
   contenitore: niente correzioni dopo.

   layoutChamber prova i seggi dal più grande al più piccolo e si ferma al
   primo che ci sta: con pochi seggi c'è posto anche per i nomi, con 50 i
   ritratti restano e il nome sta nel suggerimento e nell'elenco a fianco.
   Ritratti sempre dritti: un nome ruotato di 80° non si legge.
   ══════════════════════════════════════════════════════════════ */

const TOP = 58;          // le etichette dei partiti sopra l'arco
const NAME_H = 18;       // la riga col nome sotto il ritratto

/** Quanti seggi per fila: in proporzione alla capienza, mai uno perso. */
function distribute(n, caps) {
  const sum = caps.reduce((a, b) => a + b, 0);
  const out = caps.map(c => Math.floor(n * c / sum));
  let left = n - out.reduce((a, b) => a + b, 0);
  for (let i = caps.length - 1; left > 0; i = (i + caps.length - 1) % caps.length) {
    if (out[i] < caps[i] || out.every((v, k) => v >= caps[k])) { out[i]++; left--; }
  }
  return out;
}

/**
 * @param {number} n seggi
 * @param {{W:number, H:number, govW:number, govH:number, side:number}} box
 *   side = spazio ai lati per le etichette dei partiti (0 = senza etichette)
 * @returns {{d,names,radii,rows,cx,cy,half,height}} height = altezza davvero usata
 */
export function layoutChamber(n, { W, H, govW = 0, govH = 0, side = 0 }) {
  const top = side ? TOP : 10;
  const tryFit = (d, names) => {
    // Con il nome sotto, un seggio è più alto che largo: vale il lato più lungo,
    // perché ai due estremi dell'arco i vicini stanno uno sopra l'altro.
    const pitch = names ? Math.max(86, d + NAME_H + 10) : d * 1.2 + 2;
    const below = d / 2 + (names ? NAME_H : 0) + 8;
    const rMax = Math.min((W - 2 * side - Math.max(d, names ? 80 : 0)) / 2 - 8, H - top - d / 2 - below - 10);
    const hole = govW ? Math.hypot(govW / 2, Math.max(0, govH - d / 2)) + d / 2 + 14 : W * .15;
    if (rMax < hole) return null;
    for (let rows = 1; rows <= 8; rows++) {
      if (hole + (rows - 1) * pitch > rMax) return null;
      const spread = rows > 1 ? Math.min(pitch * 1.25, (rMax - hole) / (rows - 1)) : 0;
      const radii = Array.from({ length: rows }, (_, i) => hole + i * spread);
      if (rows === 1) radii[0] = Math.max(hole, Math.min(rMax, (n - 1) * pitch * 1.25 / Math.PI));
      const caps = radii.map(r => Math.floor(Math.PI * r / pitch) + 1);
      if (caps.reduce((a, b) => a + b, 0) < n) continue;
      const outer = radii[rows - 1];
      const height = Math.min(H, top + outer + d / 2 + below + 10);
      return { d, names, radii, rows: distribute(n, caps), cx: W / 2, cy: height - below, half: pitch / 2 + 5, height };
    }
    return null;
  };
  for (let d = 84; d >= 46; d -= 2) { const r = tryFit(d, true); if (r) return r; }
  for (let d = 84; d >= 12; d -= 1) { const r = tryFit(d, false); if (r) return r; }
  return null;
}

/** I punti di tutte le file, da sinistra a destra: è così che un partito
 *  resta uno spicchio unico invece di riempire una fila alla volta. */
export function seatPoints({ radii, rows, cx, cy }) {
  const pts = [];
  rows.forEach((n, r) => {
    for (let i = 0; i < n; i++) {
      const a = n === 1 ? -Math.PI / 2 : -Math.PI + Math.PI * i / (n - 1);
      pts.push({ a, r: radii[r], x: cx + radii[r] * Math.cos(a), y: cy + radii[r] * Math.sin(a) });
    }
  });
  return pts.sort((p, q) => p.a - q.a || p.r - q.r);
}

/** I blocchi di partito lungo l'arco, coi confini a metà fra un seggio e
 *  l'altro. `placed` = [{seat, a}] già in ordine. */
export function partyArcs(placed) {
  const arcs = [];
  placed.forEach(({ seat, a }) => {
    const last = arcs[arcs.length - 1];
    if (last && last.key === seat.key) { last.to = a; last.n++; } else arcs.push({ key: seat.key, seat, from: a, to: a, n: 1 });
  });
  const cuts = [-Math.PI, ...arcs.slice(1).map((g, i) => (arcs[i].to + g.from) / 2), 0];
  return arcs.map((g, i) => ({ ...g, a1: cuts[i], a2: cuts[i + 1] }));
}

const at = (cx, cy, r, a) => `${(cx + r * Math.cos(a)).toFixed(1)} ${(cy + r * Math.sin(a)).toFixed(1)}`;

/** Lo spicchio (corona, non fetta: il centro è del governo) e il filo
 *  pieno sul bordo esterno, che è dove si legge il colore del partito. */
export function arcPaths(L, g) {
  const inner = Math.max(4, L.radii[0] - L.half), outer = L.radii[L.radii.length - 1] + L.half;
  // Un filo d'aria fra un partito e l'altro.
  const gap = Math.min(.006, (g.a2 - g.a1) / 6), a1 = g.a1 + gap, a2 = g.a2 - gap, big = a2 - a1 > Math.PI ? 1 : 0;
  const { cx, cy } = L;
  return {
    band: `M ${at(cx, cy, inner, a1)} A ${inner} ${inner} 0 ${big} 1 ${at(cx, cy, inner, a2)} L ${at(cx, cy, outer, a2)} A ${outer} ${outer} 0 ${big} 0 ${at(cx, cy, outer, a1)} Z`,
    rim: `M ${at(cx, cy, outer, a1)} A ${outer} ${outer} 0 ${big} 1 ${at(cx, cy, outer, a2)}`,
  };
}

/** Le etichette fuori dall'arco, orizzontali. Si posano dal partito più
 *  grande e si allontanano finché nessun angolo tocca il bordo; ai lati si
 *  stringono allo spazio che c'è. Una che finirebbe addosso a un'altra si
 *  toglie (il partito resta nell'elenco a fianco e nel suggerimento). */
export function placeLabels(box, L, arcs) {
  const edge = L.radii[L.radii.length - 1] + L.half + 8;
  const W = 2 * L.cx, done = [];
  const put = (mid, w, h) => {
    const cos = Math.cos(mid), sin = Math.sin(mid);
    for (let R = edge; ; R += 2) {
      const l = L.cx + R * cos - w * (1 - cos) / 2, t = L.cy + R * sin - h * (1 - sin) / 2;
      // Il punto della scatola più vicino al centro dell'arco.
      const dx = Math.max(l - L.cx, 0, L.cx - l - w), dy = Math.max(t - L.cy, 0, L.cy - t - h);
      if (R > edge + 80 || Math.hypot(dx, dy) >= edge) return { l, t, r: l + w, b: t + h };
    }
  };
  [...arcs].sort((p, q) => q.n - p.n).forEach(g => {
    const el = box.querySelector(`[data-lab="${CSS.escape(String(g.key))}"]`);
    if (!el) return;
    const mid = (g.a1 + g.a2) / 2;
    let r = put(mid, el.offsetWidth, el.offsetHeight);
    const over = Math.ceil(Math.max(-r.l, r.r - W));
    if (over > 0 && el.offsetWidth - over >= 64) {
      el.style.width = `${el.offsetWidth - over - 2}px`;
      r = put(mid, el.offsetWidth, el.offsetHeight);
    }
    if (r.l < 0 || r.t < 0 || r.r > W || done.some(o => r.l < o.r + 8 && r.r > o.l - 8 && r.t < o.b + 2 && r.b > o.t - 2)) { el.remove(); return; }
    el.style.left = `${r.l}px`; el.style.top = `${r.t}px`; done.push(r);
  });
}
