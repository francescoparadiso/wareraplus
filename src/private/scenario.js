/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — le scene ai lati di «La mia nazione» (2026-12-27)
   ------------------------------------------------------------------
   Richiesta dell'utente: «uno sfondo giallo per la sezione economia, rosso
   per la guerra ecc, che ci sia del contesto ai lati con la grafica stessa».
   Ogni sezione ha due disegni, uno per lato, dietro la pagina:

     stato           il palazzo del governo
     difesa          bunker, reticolato e riflettori; radar e carro
     economia        pile di monete; pompa del petrolio e candele di prezzo
     esteri          il globo; le bandiere
     interni         la città, da due lati
     comunicazione   l'antenna; i giornali
     comando         i gradi; l'elmetto
     impostazioni    gli ingranaggi
     cittadino       la città

   Sono SVG disegnati qui, senza immagini da scaricare: una sola tinta
   (`currentColor`, dal CSS della sezione) a opacità diverse. Sono decorazione:
   nessuno porta un dato, non prendono il mouse e i lettori di schermo li
   saltano.

   Si muovono (richiesta dell'utente, 2026-12-27), ma una cosa o due per lato e
   piano: `mv()` avvolge il pezzo, il movimento sta in privateCruscotto.css.
   Solo transform e opacity: sono scene accese per ore, e un tratto che scorre
   (stroke-dashoffset) farebbe ridisegnare tutto il lato a ogni fotogramma.
   Ferme sul telefono e per chi chiede meno movimento.

   Il riquadro di ogni lato è 400×900, ancorato in basso al filo dello schermo
   (il sinistro a sinistra, il destro a destra); verso il centro sfuma.
   ══════════════════════════════════════════════════════════════ */

const p = (d, o = 0.3, extra = '') => `<path d="${d}" fill="currentColor" fill-opacity="${o}" ${extra}/>`;
const l = (d, o = 0.5, w = 2, extra = '') => `<path d="${d}" fill="none" stroke="currentColor" stroke-opacity="${o}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`;
const r = (x, y, w, h, o = 0.3, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="currentColor" fill-opacity="${o}"/>`;
const c = (x, y, q, o = 0.3) => `<circle cx="${x}" cy="${y}" r="${q}" fill="currentColor" fill-opacity="${o}"/>`;
const a = (x, y, q, o = 0.4, w = 2, extra = '') => `<circle cx="${x}" cy="${y}" r="${q}" fill="none" stroke="currentColor" stroke-opacity="${o}" stroke-width="${w}" ${extra}/>`;
const serie = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
const TRATTEGGIO = 'stroke-dasharray="3 11"';
/** Un pezzo che si muove. `tipo` = la classe in CSS; `t` secondi di un giro,
 *  `via` da quanti secondi è già partito, `perno` nelle misure del riquadro,
 *  `da`/`a` gli estremi (gradi o px, secondo il tipo). */
const mv = (tipo, corpo, { t = 12, via = 0, perno, da, a: al } = {}) => `<g class="wp-cr-mv wp-cr-mv-${tipo}" style="animation-duration:${t}s;animation-delay:-${via}s${perno ? `;transform-origin:${perno[0]}px ${perno[1]}px` : ''}${da != null ? `;--da:${da};--al:${al}` : ''}">${corpo}</g>`;

// ── Difesa ───────────────────────────────────────────────────────
const cavallo = (x, y, s) => l(`M${x - s} ${y}L${x + s} ${y - s * 1.5}M${x + s} ${y}L${x - s} ${y - s * 1.5}M${x} ${y + 3}L${x} ${y - s * 1.7}`, 0.6, 7);
const difesaSx = () => [
  mv('oscilla', p('M70 690L-40 -160L150 -200Z', 0.12), { t: 17, perno: [70, 690], da: '-7deg', a: '15deg' }), mv('oscilla', p('M96 690L230 -140L370 -80Z', 0.09), { t: 23, via: 9, perno: [96, 690], da: '-16deg', a: '6deg' }),
  p('M0 760Q90 716 210 742T400 800V900H0Z', 0.16),
  p('M0 700L34 640H196L250 716V770H0Z', 0.34), p('M0 640L20 616H178L196 640Z', 0.48),
  r(26, 668, 132, 15, 0.55, 3), r(26, 672, 132, 5, 0.5, 2),
  l('M0 716H250', 0.35, 2), l('M66 640V616M122 640V616', 0.3, 2),
  // il reticolato
  l('M0 820H400', 0.45, 2), serie(17, (i) => a(i * 24, 806, 19, 0.38, 2)),
  serie(5, (i) => l(`M${20 + i * 88} 850V770`, 0.5, 5)),
  cavallo(284, 778, 26), cavallo(346, 800, 20),
].join('');
const carro = (x, y) => [
  p(`M${x} ${y}h210l22 -26l-20 -22h-216l-22 24z`, 0.42),
  p(`M${x + 34} ${y - 48}l16 -34h92l26 34z`, 0.5), l(`M${x + 44} ${y - 68}L${x - 88} ${y - 80}`, 0.6, 8), r(x - 98, y - 87, 16, 14, 0.6, 2),
  serie(6, (i) => a(x + 14 + i * 36, y + 2, 14, 0.6, 5)), l(`M${x - 6} ${y + 20}H${x + 214}`, 0.45, 5),
].join('');
const difesaDx = () => [
  serie(5, (i) => a(292, 330, 60 + i * 62, 0.3 - i * 0.045, 2)), mv('gira', p('M292 330L86 214A236 236 0 0 0 57 354Z', 0.16) + l('M292 330L86 214', 0.55, 3), { t: 16, perno: [292, 330] }), l('M292 92V568M54 330H400', 0.14, 2),
  // i punti si accendono quando passa il raggio (parte dai 209° e gira in 16 s)
  [[172, 252, 6, 0.85], [214, 172, 5, 0.7], [348, 246, 5, 0.7], [196, 402, 4, 0.65]].map(([x, y, q, o]) => {
    const gradi = ((Math.atan2(y - 330, x - 292) * 180) / Math.PI - 209.4 + 720) % 360;
    return mv('eco', c(x, y, q, o), { t: 16, via: (16 - (gradi / 360) * 16).toFixed(2) });
  }).join(''),
  l('M262 620L292 336L322 620M270 548H314M277 480H307M283 420H301M270 548L307 480M314 548L277 480', 0.5, 4),
  p('M236 356Q292 402 348 356L336 334Q292 366 248 334Z', 0.5),
  p('M0 800Q160 742 400 766V900H0Z', 0.16), carro(160, 768),
  l('M10 700Q120 420 330 640', 0.35, 3, TRATTEGGIO),
].join('');

// ── Economia ─────────────────────────────────────────────────────
const pila = (x, n, w = 74) => serie(n, (i) => {
  const y = 880 - i * 17;
  return `<path d="M${x} ${y}v-11a${w / 2} 10 0 0 1 ${w} 0v11a${w / 2} 10 0 0 1 -${w} 0z" fill="currentColor" fill-opacity="${0.22 + (i % 3) * 0.05}"/><ellipse cx="${x + w / 2}" cy="${y - 11}" rx="${w / 2}" ry="10" fill="currentColor" fill-opacity="${i === n - 1 ? 0.6 : 0.24}" stroke="currentColor" stroke-opacity=".5"/>`;
});
const moneta = (x, y, q) => [
  c(x, y, q, 0.13), a(x, y, q, 0.5, 4), a(x, y, q * 0.8, 0.35, 2),
  serie(40, (i) => { const g = (i / 40) * Math.PI * 2; return l(`M${(x + Math.cos(g) * q * 0.9).toFixed(1)} ${(y + Math.sin(g) * q * 0.9).toFixed(1)}L${(x + Math.cos(g) * q * 0.97).toFixed(1)} ${(y + Math.sin(g) * q * 0.97).toFixed(1)}`, 0.35, 3); }),
  p(`M${x} ${y - q * 0.52}L${x + q * 0.15} ${y - q * 0.17}L${x + q * 0.5} ${y - q * 0.14}L${x + q * 0.23} ${y + q * 0.09}L${x + q * 0.32} ${y + q * 0.45}L${x} ${y + q * 0.25}L${x - q * 0.32} ${y + q * 0.45}L${x - q * 0.23} ${y + q * 0.09}L${x - q * 0.5} ${y - q * 0.14}L${x - q * 0.15} ${y - q * 0.17}Z`, 0.42),
].join('');
const economiaSx = () => [
  mv('gira', moneta(76, 300, 124), { t: 120, perno: [76, 300] }), mv('galla', moneta(236, 120, 44), { t: 11, da: '-9px', a: '9px' }), mv('galla', moneta(214, 470, 30), { t: 9, via: 5, da: '7px', a: '-7px' }),
  pila(-14, 19), pila(66, 13), pila(146, 9), pila(226, 5), pila(306, 2),
].join('');
const economiaDx = () => [
  serie(6, (i) => l(`M40 ${110 + i * 66}H400`, 0.13, 1.5)),
  [[70, 420, 60, 1], [112, 390, 52, 1], [154, 404, 44, 0], [196, 340, 74, 1], [238, 300, 62, 1], [280, 316, 46, 0], [322, 226, 96, 1], [364, 170, 78, 1]]
    .map(([x, y, h, su]) => l(`M${x} ${y - 24}V${y + h + 22}`, 0.5, 2) + (su ? r(x - 12, y, 24, h, 0.42, 2) : `<rect x="${x - 12}" y="${y}" width="24" height="${h}" rx="2" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="2"/>`)).join(''),
  // la pompa del petrolio
  p('M0 852Q200 820 400 838V900H0Z', 0.18),
  l('M178 836L236 648L294 836M196 778H276M210 728H262', 0.55, 7),
  // Bilanciere, asta, biella e contrappeso hanno lo stesso passo: 5 s a corsa,
  // 10 a giro. Se cambia uno cambiano tutti, o la pompa si smonta.
  mv('oscilla', l('M104 690L356 612', 0.65, 13) + p('M118 716Q74 720 78 662Q84 640 110 660Z', 0.6), { t: 5, perno: [236, 648], da: '-6deg', a: '6deg' }),
  mv('galla', l('M88 712V836', 0.5, 3), { t: 5, da: '15px', a: '-15px' }), r(74, 812, 28, 30, 0.5, 3),
  mv('galla', l('M346 616L334 770', 0.5, 5), { t: 5, da: '-12px', a: '12px' }), a(334, 776, 30, 0.5, 6), mv('gira', p('M334 776L372 796L350 826L318 806Z', 0.42), { t: 10, perno: [334, 776] }), r(300, 806, 86, 36, 0.32, 3),
].join('');

// ── Esteri ───────────────────────────────────────────────────────
const esteriSx = () => {
  const x = 40; const y = 560; const q = 270;
  const terre = p('M60 366Q120 350 156 392Q190 402 176 446Q150 470 128 456Q110 500 78 480Q40 452 60 420Z', 0.34)
    + p('M112 556Q168 540 206 580Q214 630 176 676Q146 736 120 700Q96 640 104 604Z', 0.34) + p('M0 470Q30 478 34 520Q20 560 0 556Z', 0.34)
    + p('M-170 400Q-110 372 -60 410Q-66 452 -112 460Q-150 500 -186 470Z', 0.34) + p('M-150 560Q-96 548 -78 596Q-90 660 -124 690Q-160 640 -166 600Z', 0.34) + p('M236 520Q286 500 300 548Q288 590 250 580Z', 0.34);
  return [
    c(x, y, q, 0.1), a(x, y, q, 0.55, 3),
    ...[0.25, 0.55, 0.82].map((k) => `<ellipse cx="${x}" cy="${y}" rx="${q * k}" ry="${q}" fill="none" stroke="currentColor" stroke-opacity=".32" stroke-width="2"/>`),
    ...[-0.75, -0.4, 0, 0.4, 0.75].map((k) => { const w = Math.sqrt(1 - k * k) * q; return l(`M${x - w} ${y + k * q}Q${x} ${y + k * q + 26} ${x + w} ${y + k * q}`, 0.3, 2); }),
    // Il globo gira: le terre passano dietro un ritaglio tondo, ripetute ogni 560.
    `<clipPath id="wp-cr-globo"><circle cx="${x}" cy="${y}" r="${q}"/></clipPath><g clip-path="url(#wp-cr-globo)">${mv('scorre', [0, -560].map((dx) => `<g transform="translate(${dx} 0)">${terre}</g>`).join(''), { t: 100, da: '0px', a: '560px' })}</g>`,
    l('M126 412Q300 250 250 90', 0.5, 2.5, TRATTEGGIO), l('M166 600Q360 520 380 330', 0.45, 2.5, TRATTEGGIO), c(126, 412, 7, 0.8), c(166, 600, 7, 0.8), c(250, 90, 5, 0.6), c(380, 330, 5, 0.6),
  ].join('');
};
const asta = (x, y, w, tipo) => {
  const h = w * 0.62; const onda = `M${x} ${y}q${w * 0.25} ${-w * 0.12} ${w * 0.5} 0t${w * 0.5} 0v${h}q${-w * 0.25} ${w * 0.12} ${-w * 0.5} 0t${-w * 0.5} 0z`;
  const segno = [
    p(`M${x} ${y + h / 3}q${w * 0.25} ${-w * 0.12} ${w * 0.5} 0t${w * 0.5} 0v${h / 3}q${-w * 0.25} ${w * 0.12} ${-w * 0.5} 0t${-w * 0.5} 0z`, 0.3),
    r(x + w * 0.3, y - 2, w * 0.13, h + 4, 0.34) + r(x, y + h * 0.42, w, h * 0.18, 0.3), c(x + w * 0.5, y + h * 0.5, h * 0.27, 0.42),
  ][tipo];
  return l(`M${x} ${y - 18}V900`, 0.55, 5) + c(x, y - 24, 7, 0.65) + mv('sventola', p(onda, 0.26) + l(onda, 0.45, 2) + segno, { t: 3.6 + tipo * 0.5, via: x / 60, perno: [x, y + h / 2] });
};
const esteriDx = () => [asta(330, 170, 130, 1), asta(236, 300, 138, 0), asta(140, 430, 132, 2), asta(44, 560, 126, 0), p('M0 868Q200 846 400 860V900H0Z', 0.2)].join('');

// ── Interni ──────────────────────────────────────────────────────
const palazzo = (x, y, w, o, accese, tetto = 0) => {
  const col = Math.max(2, Math.floor(w / 24)); const passo = w / col; const righe = Math.floor((900 - y - 20) / 32);
  const finestra = (i, j, op) => r((x + i * passo + passo * 0.28).toFixed(1), y + 16 + j * 32, (passo * 0.44).toFixed(1), 15, op, 1);
  return r(x, y, w, 900 - y, o) + (tetto ? p(`M${x - 6} ${y}L${x + w / 2} ${y - tetto}L${x + w + 6} ${y}Z`, o + 0.1) : l(`M${x + w * 0.7} ${y}V${y - 34}`, 0.4, 3))
    // Tre gruppi di finestre che si accendono e si spengono, ognuno per conto suo.
    + serie(3, (g) => mv('luce', serie(righe, (j) => serie(col, (i) => ((i * 7 + j * 5 + accese) % 4 >= 2 && (i * 5 + j * 3 + accese) % 9 === g ? finestra(i, j, 0.55) : ''))), { t: 26 + g * 9 + accese, via: accese * 7 + g * 13 }))
    + serie(righe, (j) => serie(col, (i) => ((i * 7 + j * 5 + accese) % 4 < 2 ? finestra(i, j, (i * 3 + j + accese) % 5 === 0 ? 0.62 : 0.24) : '')));
};
const interniSx = () => [
  palazzo(150, 420, 84, 0.09, 1), palazzo(250, 560, 72, 0.08, 3), palazzo(-10, 300, 96, 0.15, 2), palazzo(76, 500, 96, 0.17, 5),
  palazzo(184, 664, 84, 0.18, 4, 40), palazzo(286, 740, 76, 0.16, 6, 36), c(290, 170, 46, 0.14), l('M0 898H400', 0.5, 4),
].join('');
const interniDx = () => [
  palazzo(150, 470, 74, 0.08, 2), palazzo(330, 250, 80, 0.14, 1), palazzo(238, 390, 88, 0.15, 6), palazzo(296, 590, 104, 0.18, 3),
  palazzo(120, 690, 78, 0.17, 5, 42), palazzo(206, 730, 74, 0.18, 2, 38), palazzo(40, 780, 66, 0.15, 7, 34), l('M0 898H400', 0.5, 4),
  ...[[24, 858], [112, 862], [290, 852]].map(([x, y]) => l(`M${x} ${y}V898`, 0.5, 4) + c(x, y - 16, 22, 0.3)),
].join('');

// ── Comunicazione ────────────────────────────────────────────────
const comunicazioneSx = () => {
  const gradini = [860, 760, 670, 590, 520, 458, 402, 352]; const m = (y) => 14 + ((y - 230) / 670) * 62;
  return [
    l(`M${110 - m(900)} 900L110 230L${110 + m(900)} 900`, 0.6, 6),
    ...gradini.map((y, i) => l(`M${110 - m(y)} ${y}H${110 + m(y)}${gradini[i + 1] ? `L${110 - m(gradini[i + 1])} ${gradini[i + 1]}M${110 - m(y)} ${y}L${110 + m(gradini[i + 1])} ${gradini[i + 1]}` : ''}`, 0.4, 3)),
    l('M110 230V170', 0.7, 6), c(110, 164, 11, 0.8),
    ...[52, 100, 148, 196, 244].map((q, i) => mv('onda', l(`M${110 + q * 0.77} ${164 - q * 0.64}A${q} ${q} 0 0 1 ${110 + q * 0.77} ${164 + q * 0.64}M${110 - q * 0.77} ${164 - q * 0.64}A${q} ${q} 0 0 0 ${110 - q * 0.77} ${164 + q * 0.64}`, 0.8 - i * 0.1, 4), { t: 6, via: 6 - i * 0.55 })),
  ].join('');
};
const giornale = (x, y, g, s = 1) => `<g transform="translate(${x} ${y}) rotate(${g}) scale(${s})">${[
  r(0, 0, 190, 244, 0.17, 3), `<rect width="190" height="244" rx="3" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="2.5"/>`,
  r(16, 16, 158, 24, 0.55, 2), l('M16 52H174', 0.45, 2), r(16, 64, 88, 74, 0.34, 2),
  serie(6, (i) => l(`M116 ${68 + i * 14}H${i % 3 === 2 ? 156 : 174}`, 0.4, 4)), serie(6, (i) => l(`M16 ${156 + i * 14}H${i % 4 === 3 ? 70 : 88}M104 ${156 + i * 14}H${i % 3 === 1 ? 150 : 174}`, 0.32, 4)),
].join('')}</g>`;
const comunicazioneDx = () => [
  [[196, 90, 9], [70, 330, -12, 0.86], [222, 480, -5, 1.05], [66, 660, 7]].map((g, i) => mv('galla', giornale(...g), { t: 10 + i * 1.7, via: i * 4, da: `${i % 2 ? 10 : -10}px`, a: `${i % 2 ? -10 : 10}px` })).join(''),
].join('');

// ── Stato ────────────────────────────────────────────────────────
const colonna = (x, y, w) => r(x - 8, y, w + 16, 16, 0.5, 2) + r(x, y + 16, w, 900 - y - 76, 0.2) + serie(3, (i) => l(`M${x + (w / 4) * (i + 1)} ${y + 26}V822`, 0.3, 2)) + r(x - 8, 824, w + 16, 16, 0.5, 2);
const statoSx = () => [
  p('M-20 420L-20 326L280 408V420Z', 0.36), r(0, 420, 290, 34, 0.42), l('M0 437H290', 0.4, 2),
  colonna(14, 456, 44), colonna(104, 456, 44), colonna(194, 456, 44),
  r(0, 840, 296, 20, 0.38), r(0, 860, 324, 20, 0.3), r(0, 880, 352, 20, 0.22),
  // una luce che passa piano sulla facciata
  mv('passa', p('M-60 456H30L-10 840H-100Z', 0.2), { t: 28, da: '-60px', a: '420px' }),
].join('');
const statoDx = () => [
  l('M330 250V120', 0.6, 5), mv('sventola', p('M332 124q22 -10 44 0t24 0v44q-12 6 -24 0t-44 0z', 0.45), { t: 3.8, perno: [332, 146] }),
  p('M220 420A112 128 0 0 1 400 306V420Z', 0.3), l('M220 420A112 128 0 0 1 400 306M262 420A72 150 0 0 1 330 280M330 280V420', 0.45, 3), r(310, 250, 40, 42, 0.42, 3),
  r(206, 420, 194, 24, 0.46), serie(5, (i) => r(224 + i * 38, 444, 18, 110, 0.28)), r(198, 554, 202, 22, 0.44),
  r(96, 600, 304, 26, 0.4), serie(6, (i) => r(118 + i * 50, 640, 26, 74, 0.3, 13) + r(118 + i * 50, 744, 26, 76, 0.22, 2)), l('M96 626V840H400', 0.45, 3),
  r(72, 840, 328, 20, 0.36), r(48, 860, 352, 20, 0.28), r(24, 880, 376, 20, 0.2),
].join('');

// ── Comando, impostazioni ────────────────────────────────────────
const comandoSx = () => serie(5, (i) => mv('grado', p(`M10 ${330 + i * 110}L130 ${240 + i * 110}L250 ${330 + i * 110}V${384 + i * 110}L130 ${294 + i * 110}L10 ${384 + i * 110}Z`, 0.46 - i * 0.06), { t: 9, via: 9 - (4 - i) * 0.6 }));
const comandoDx = () => mv('oscilla', [
  p('M96 640Q92 420 280 408Q400 414 400 560V660H372Q360 624 300 628L112 662Z', 0.32), l('M96 640Q92 420 280 408Q400 414 400 560M84 664Q200 616 400 640', 0.6, 7),
  l('M140 664Q176 800 270 800Q360 796 392 660', 0.45, 6), l('M150 560Q230 520 400 520', 0.3, 3),
].join(''), { t: 9, perno: [400, 720], da: '-1.5deg', a: '1.5deg' });
// Il tempo segue i denti: due ruote accostate girano al contrario e alla pari.
const ruota = (x, y, q, denti, verso = 'gira') => mv(verso, a(x, y, q, 0.4, q * 0.24) + a(x, y, q * 0.42, 0.45, 5)
  + serie(denti, (i) => `<rect x="${x - q * 0.11}" y="${y - q * 1.32}" width="${q * 0.22}" height="${q * 0.28}" rx="3" fill="currentColor" fill-opacity=".4" transform="rotate(${(360 / denti) * i} ${x} ${y})"/>`), { t: denti * 6, perno: [x, y] });
const impostazioniSx = () => ruota(60, 700, 130, 14) + ruota(236, 520, 62, 10, 'rigira');
const impostazioniDx = () => ruota(330, 640, 150, 16) + ruota(150, 800, 66, 10, 'rigira');

const SCENE = {
  stato: [statoSx, statoDx], difesa: [difesaSx, difesaDx], economia: [economiaSx, economiaDx], esteri: [esteriSx, esteriDx],
  interni: [interniSx, interniDx], comunicazione: [comunicazioneSx, comunicazioneDx], comando: [comandoSx, comandoDx],
  impostazioni: [impostazioniSx, impostazioniDx], cittadino: [interniSx, interniDx],
};
const fatte = new Map();

// Lasciate correre da sole le animazioni seguono lo schermo: su un monitor a
// 360 Hz erano 360 ridisegni al secondo, un terzo di un core (misurato). In CSS
// sono in pausa e il tempo lo porta avanti questo orologio, 30 volte al secondo
// e solo se la scena si vede. Il tempo è uno per tutte: tornando su una sezione
// la si ritrova dov'era arrivata.
let accesa = null; let orologio = 0;
function muovi(box) {
  accesa = box; clearTimeout(orologio);
  let pezzi = [];
  const passo = () => {
    if (accesa !== box || !box.isConnected) return;
    const siVede = !document.hidden && box.getClientRects().length > 0;
    // Chiudere la pagina riservata annulla le animazioni: si riprendono da capo.
    if (siVede && (!pezzi.length || pezzi[0].playState === 'idle')) pezzi = box.getAnimations?.({ subtree: true }) || [];
    if (siVede) { const ora = performance.now(); for (const x of pezzi) x.currentTime = ora; }
    orologio = setTimeout(passo, siVede && pezzi.length ? 33 : 600);
  };
  orologio = setTimeout(passo, 0);
}

/** Il nodo con le due scene; costruito una volta per sezione. */
export function scenario(pros) {
  if (!fatte.has(pros)) {
    const [sx, dx] = SCENE[pros] || SCENE.stato;
    const box = document.createElement('div');
    box.className = 'wp-cr-scena';
    box.setAttribute('aria-hidden', 'true');
    const lato = (cls, corpo, asse) => `<svg class="${cls}" viewBox="0 0 400 900" preserveAspectRatio="${asse} slice" focusable="false">${corpo}</svg>`;
    // Costanti di questo file, nessun testo da fuori: innerHTML è al sicuro.
    box.innerHTML = `<div>${lato('sx', sx(), 'xMinYMax')}${lato('dx', dx(), 'xMaxYMax')}</div>`;
    fatte.set(pros, box);
  }
  muovi(fatte.get(pros));
  return fatte.get(pros);
}
