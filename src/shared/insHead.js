/* ══════════════════════════════════════════════════════════════
   WarEra+ — La testata in classifica degli Approfondimenti
   ------------------------------------------------------------------
   Regola 6 di insights.css: ogni numero accanto al suo metro, e il metro
   sono gli altri della stessa specie. Vale per tutto ciò che sta in una
   classifica: nazioni, unità militari, alleanze, giocatori.

     ladderHtml   il soggetto è la riga ingrandita della classifica della
                  sua misura principale: sopra chi lo precede, sotto chi lo
                  insegue, con la distanza. I vicini si cliccano.
     profileHtml  le altre misure su UN asse: a che punto sta fra tutti. La
                  linea al centro è metà classifica, la barra parte da lì.

   ⚠️ L'asse dice PIÙ ALTO / PIÙ BASSO, non meglio / peggio: la barra ha la
   tinta della sezione e mai verde/rosso.

   Solo disegno: chi chiama porta dati che ha già in memoria, i testi già
   tradotti e gli attributi per i propri clic. Le stringhe con dentro HTML
   finiscono in `Html`; tutte le altre si scrivono con escapeHtml qui.
   ══════════════════════════════════════════════════════════════ */

import { escapeHtml } from '../mu/ui.js';
import { tipAttr } from './chartTip.js';
import { getLang } from './i18n.js';

/* Testi dell'asse, senza dire «nazioni» o «unità»: valgono per tutti. */
const TXT = {
  en: { note: 'The axis compares all {n}: the line is the middle of the ranking, further right means a higher value.', tip: 'Higher than {n} of the other {t}' },
  it: { note: 'L’asse confronta tutti e {n}: la linea è metà classifica, più a destra il valore è più alto.', tip: 'Più alto di {n} degli altri {t}' },
  es: { note: 'El eje compara los {n}: la línea es la mitad de la clasificación; más a la derecha, valor más alto.', tip: 'Más alto que {n} de los otros {t}' },
  de: { note: 'Die Achse vergleicht alle {n}: Die Linie ist die Mitte der Rangliste, weiter rechts ist der Wert höher.', tip: 'Höher als {n} der anderen {t}' },
  fr: { note: 'L’axe compare les {n} : le trait marque le milieu du classement, plus à droite la valeur est plus haute.', tip: 'Plus haut que {n} des {t} autres' },
  nl: { note: 'De as vergelijkt alle {n}: de lijn is het midden van de ranglijst, verder naar rechts is de waarde hoger.', tip: 'Hoger dan {n} van de andere {t}' },
  sv: { note: 'Axeln jämför alla {n}: linjen är mitten av rankningen, längre åt höger är värdet högre.', tip: 'Högre än {n} av de andra {t}' },
  pt: { note: 'O eixo compara os {n}: a linha é o meio da classificação; mais à direita, valor mais alto.', tip: 'Mais alto do que {n} dos outros {t}' },
  ar: { note: 'يقارن المحور بين الـ{n} جميعًا: الخط هو منتصف الترتيب، وكلما اتجهنا يمينًا كانت القيمة أعلى.', tip: 'أعلى من {n} من الـ{t} الآخرين' },
  hi: { note: 'अक्ष सभी {n} की तुलना करता है: रेखा रैंकिंग का मध्य है, जितना दाईं ओर उतना ऊँचा मान।', tip: 'बाकी {t} में से {n} से ऊपर' },
};
export function insT(key, vars = {}) {
  const s = TXT[getLang()]?.[key] || TXT.en[key];
  return s.replace(/\{(\w+)\}/g, (m, k) => (typeof vars[k] === 'number' ? vars[k].toLocaleString(document.documentElement.lang || undefined) : vars[k] ?? m));
}

const NEAR = 3;   // vicini sopra e sotto (due su telefono, vedi insights.css)

/**
 * @param {string} caption  la misura della classifica («Danni settimanali»)
 * @param {Array}  items    TUTTI, già in ordine: { id, name, v, pos? }
 * @param {string} id       il soggetto
 * @param {string} attr     attributo dei vicini cliccabili (es. "data-nation")
 * @param {Function} fmt    v → testo
 * @param {Function} fmtGap |distanza| → testo
 * @param {Function} imgHtml (item, classe) → HTML di bandiera/avatar
 * @param {boolean} waiting i vicini stanno arrivando: le righe si tengono vuote,
 *                          così la pagina non salta quando arrivano.
 * @param {object} me       { posHtml, valAttr, subHtml, factsHtml }
 *                          subHtml: accanto al numero (il danno di oggi);
 *                          factsHtml: chi è, sotto il nome.
 */
export function ladderHtml({ caption, items, id, attr, fmt, fmtGap, imgHtml, waiting = false, me = {} }) {
  const at = Math.max(0, items.findIndex(x => x.id === id));
  const mine = items[at];
  if (!mine) return '';
  // In cima o in fondo la finestra si sposta invece di accorciarsi: la
  // testata è alta uguale per tutti.
  const size = NEAR * 2 + 1;
  const from = Math.max(0, Math.min(at - NEAR, items.length - size));
  const rows = items.slice(from, from + size).map((x, i) => {
    const pos = x.pos || from + i + 1;
    if (x.id === id) return meHtml(x, pos, { fmt, imgHtml, me });
    const gap = x.v - mine.v;
    const far = Math.abs(from + i - at) >= NEAR ? ' ins-far' : '';
    return `<li class="ins-near${far}"><button type="button" ${attr}="${escapeHtml(x.id)}">
        <span class="ins-near-pos">#${pos}</span>
        ${imgHtml(x, 'ins-near-img')}
        <span class="ins-near-name">${escapeHtml(x.name || '—')}</span>
        <span class="ins-near-gap">${gap >= 0 ? '+' : '−'}${escapeHtml(fmtGap(Math.abs(gap)))}</span>
        <span class="ins-near-val">${escapeHtml(fmt(x.v))}</span>
      </button></li>`;
  }).join('');

  const ghosts = (n) => `<li class="ins-near ins-far" aria-hidden="true"><span class="ins-ghost"></span></li>${'<li class="ins-near" aria-hidden="true"><span class="ins-ghost"></span></li>'.repeat(n - 1)}`;

  return `<section class="ins-ladder"${waiting ? ' aria-busy="true"' : ''}>
      <p class="ins-cap">${escapeHtml(caption)}</p>
      <ol>${waiting ? ghosts(NEAR) + rows + ghosts(NEAR) : rows}</ol>
    </section>`;
}

function meHtml(x, pos, { fmt, imgHtml, me }) {
  const name = x.name || '—';
  // Nome e numero condividono la riga: un nome lungo si scrive più piccolo
  // invece di spingere fuori il numero.
  const len = name.length > 16 ? ' xl' : name.length > 9 ? ' lg' : '';
  return `<li class="ins-me${len}" aria-current="true">
      <span class="ins-me-pos">${me.posHtml || `<span class="ins-pos">#${pos}</span>`}</span>
      ${imgHtml(x, 'ins-me-img')}
      <h2 class="ins-me-name">${escapeHtml(name)}</h2>
      <span class="ins-me-val" ${me.valAttr || ''}>${escapeHtml(fmt(x.v))}</span>
      <span class="ins-me-sub">${me.subHtml || ''}</span>
      ${me.factsHtml ? `<div class="ins-me-facts">${me.factsHtml}</div>` : ''}
    </li>`;
}

/**
 * @param {Array}  groups  [{ title?, rows: [{ key, label, val, valAttr, place, posHtml, tip }] }]
 *                         place: 0…1 lungo l'asse; null = la misura non ha
 *                         un confronto, e l'asse di quella riga resta vuoto.
 * @param {string} note    che cosa vuol dire l'asse
 */
export function profileHtml({ groups, note }) {
  const titled = groups.some(g => g.title);
  return `<section class="ins-prof${titled ? '' : ' ins-prof-flat'}">
      <div class="ins-prof-axis" aria-hidden="true"><span><i>min</i><i>max</i></span></div>
      <div class="ins-prof-body">${groups.map(g => `
        <div class="ins-prof-group"${g.title ? ` role="group" aria-label="${escapeHtml(g.title)}"` : ''}>
          ${g.title ? `<div class="ins-prof-title">${escapeHtml(g.title)}</div>` : ''}
          <dl>${g.rows.map(profileRowHtml).join('')}</dl>
        </div>`).join('')}</div>
      <p class="ins-prof-note">${escapeHtml(note)}</p>
    </section>`;
}

export function profileRowHtml({ key, label, val, valAttr = '', place, posHtml = '', tip = '' }) {
  return `<div class="ins-prof-row"${tip ? tipAttr(label, val, tip) : ''} data-row="${escapeHtml(key)}">
      <dt>${escapeHtml(label)}</dt>
      <dd class="ins-prof-val" ${valAttr}>${escapeHtml(val)}</dd>
      <dd class="ins-prof-line" aria-hidden="true">${markHtml(place)}</dd>
      <dd class="ins-prof-pos">${posHtml}<span class="ins-sr">${escapeHtml(tip)}</span></dd>
    </div>`;
}

function markHtml(place) {
  if (place == null) return '';
  const p = place * 100;
  return `<i class="ins-prof-bar" style="left:${Math.min(50, p).toFixed(1)}%;width:${Math.abs(p - 50).toFixed(1)}%"></i>
    <i class="ins-prof-dot" style="left:${p.toFixed(1)}%"></i>`;
}

/** Una riga del profilo a partire dai valori di tutti: `all` null (o `v`
 *  null) = misura senza confronto, l'asse resta vuoto. */
export function compareRow({ v, all, tipExtra = '', ...r }) {
  if (v == null || !all) return { ...r, place: null, tip: tipExtra };
  const below = lowerCount(v, all);
  const tip = insT('tip', { n: below, t: all.length - 1 });
  return { ...r, place: placeOf(below, all.length), tip: tipExtra ? `${tip} · ${tipExtra}` : tip };
}

/** Quanti, fra tutti i valori (il proprio compreso), stanno sotto `v`. */
export function lowerCount(v, all) {
  return all.reduce((s, x) => s + (x < v ? 1 : 0), 0);
}

/** Da «quanti sotto» a punto dell'asse. */
export const placeOf = (below, total) => below / Math.max(1, total - 1);

/** Linguette: frecce, Home/Fine e un solo passo di Tab. Una volta per
 *  contenitore stabile: ascolta in delega, quindi regge i ridisegni. */
export function wireTabKeys(root) {
  if (!root || root.dataset.insKeys) return;
  root.dataset.insKeys = '1';
  root.addEventListener('keydown', (e) => {
    const tab = e.target.closest?.('[role="tab"]');
    const list = tab?.closest('[role="tablist"]');
    if (!list) return;
    const tabs = [...list.querySelectorAll('[role="tab"]')];
    const rtl = getComputedStyle(list).direction === 'rtl' ? -1 : 1;
    const at = tabs.indexOf(tab);
    const to = { ArrowRight: at + rtl, ArrowLeft: at - rtl, Home: 0, End: tabs.length - 1 }[e.key];
    if (to == null) return;
    e.preventDefault();
    const i = (to + tabs.length) % tabs.length;
    tabs[i].click();
    // Il clic può aver ridisegnato la barra: si cerca la linguetta di nuovo.
    const again = root.querySelectorAll(`.${CSS.escape(list.classList[0])} [role="tab"]`);
    (again[i] || tabs[i]).focus();
  });
}
