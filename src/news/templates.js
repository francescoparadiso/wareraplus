/* NEWS — tracce vuote di articolo. Quelle già piene di dati stanno in blocks.js. */

import { wT } from './i18nWrite.js';
import { esc } from './util.js';

const h = (k) => `<h2>${esc(wT(k))}</h2><p></p>`;
const lista = '<ul><li><p></p></li><li><p></p></li><li><p></p></li></ul>';
const breve = (tipo = 'info') => `<div data-callout="${tipo}"><p><strong>${esc(wT('sBrief'))}</strong></p><p></p></div>`;
const tab = (teste, righe) => `<table><tbody><tr>${teste.map((t) => `<th><p>${t}</p></th>`).join('')}</tr>${righe.map((r) => `<tr>${r.map((x) => `<td><p>${x}</p></td>`).join('')}</tr>`).join('')}</tbody></table>`;

export const MODELLI = [
  ['tBattle', 'military', () => `${breve()}${h('sForces')}${tab(['', '', ''], [['', '', ''], ['', '', '']])}${h('sTurn')}${h('sNext')}`],
  ['tWeekly', 'news', () => `${breve()}${h('sWar')}${lista}${h('sPol')}${lista}${h('sEco')}${lista}${h('sNext')}`],
  ['tRecruit', 'military', () => `${breve('success')}${h('sWho')}${h('sOffer')}${lista}${h('sAsk')}${lista}${h('sJoin')}`],
  ['tGuide', 'guide', () => `${breve()}${h('sNeed')}${lista}${h('sSteps')}<ol><li><p></p></li><li><p></p></li><li><p></p></li></ol>${h('sErrors')}<details><summary></summary><div data-collapsible-body=""><p></p></div></details>`],
  ['tWar', 'politics', () => `${breve('error')}${h('sWhy')}${h('sDemands')}<ol><li><p></p></li><li><p></p></li></ol>${h('sNext')}`],
  ['tMarket', 'economy', () => `${breve()}<h2>${esc(wT('sPrices'))}</h2>${tabellaPrezziVuota()}${h('sAdvice')}${lista}`],
  ['tManifesto', 'election', () => `${breve()}${h('sWho')}${h('sGoals')}<ol><li><p></p></li><li><p></p></li><li><p></p></li></ol>${h('sVote')}`],
  ['tInterview', 'news', () => `${h('sIntro')}${[1, 2, 3].map(() => `<p><strong>${esc(wT('sQ'))}</strong></p><blockquote><p></p></blockquote>`).join('')}`],
];
const tabellaPrezziVuota = () => tab([esc(wT('cItem')), esc(wT('cPrice'))], [['', ''], ['', '']]);
