/* ══════════════════════════════════════════════════════════════
   WarEra+ — Cosa dice il riquadro al passaggio su una nazione
   ------------------------------------------------------------------
   Prima erano sei numeri con l'emoji, gli stessi in ogni vista, in inglese
   fisso: "3 wars" senza dire contro chi, e un pezzo di id in fondo. Ora, in
   quest'ordine:

     1. chi è: bandiera, nome, alleanza; e la REGIONE sotto il mouse, con di
        chi era in origine (la mappa colora per nazione, quindi lì sopra una
        terra occupata non si distingue);
     2. la risposta alla domanda della VISTA aperta: che rapporto ha con la
        nazione selezionata (o con la tua), quanti attivi, quante volte la
        regione ha cambiato mano… Stessi dati e stesso ordine di priorità
        che colorano la mappa, quindi il riquadro spiega il colore;
     3. attivi, danni e tesoro col posto nella classifica mondiale: è il
        posto a dire se un numero è grande;
     4. con chi è in guerra, il nemico giurato, i patti, le battaglie in
        corso col punteggio.

   Zero richieste: è tutto in `state`. Qui c'è solo il contenuto; quando
   compare e dove sta lo decide nationTooltip.js. Stile in nationTip.css.
   ══════════════════════════════════════════════════════════════ */

import { state } from './state.js';
import { COLORS } from './config.js';
import { escapeHtml } from './utils.js';
import { getLang } from '../shared/i18n.js';
import { getMeMeta } from '../shared/me.js';
import { getBlocMemberIds, relationBetween } from './diplomacy.js';
import { dmg, flagHtml, nameOf, pct } from './battleTexts.js';
import { productionInfo, revenueOf } from './productionHeatmap.js';
import { openElectionRows } from './politicsHeatmap.js';
import { migrationView } from './migrationFlows.js';
import { fundingAgg } from './fundingFlows.js';
import { mergedSphereGroups } from '../proxy/radar.js';

const ORDER = ['en', 'it', 'es', 'de', 'fr', 'nl', 'sv', 'pt', 'ar', 'hi'];
const L = {
  active: ['Active', 'Attivi', 'Activos', 'Aktive', 'Actifs', 'Actief', 'Aktiva', 'Ativos', 'نشطون', 'सक्रिय'],
  damage: ['Damage, 7 d', 'Danni, 7 g', 'Daño, 7 d', 'Schaden, 7 T', 'Dégâts, 7 j', 'Schade, 7 d', 'Skada, 7 d', 'Dano, 7 d', 'الضرر، 7 أيام', 'क्षति, 7 दिन'],
  treasury: ['Treasury', 'Tesoro', 'Tesoro', 'Staatskasse', 'Trésor', 'Schatkist', 'Statskassa', 'Tesouro', 'الخزينة', 'कोष'],
  rank: ['World rank', 'Posto nella classifica mondiale', 'Puesto en la clasificación mundial', 'Platz in der Weltrangliste', 'Rang mondial', 'Plaats op de wereldranglijst', 'Plats på världsrankingen', 'Lugar na classificação mundial', 'الترتيب العالمي', 'विश्व रैंक'],
  wars: ['At war with', 'In guerra con', 'En guerra con', 'Im Krieg mit', 'En guerre avec', 'In oorlog met', 'I krig med', 'Em guerra com', 'في حرب مع', 'किनसे युद्ध में'],
  peace: ['Not at war', 'Non è in guerra', 'No está en guerra', 'Nicht im Krieg', 'N’est pas en guerre', 'Niet in oorlog', 'Inte i krig', 'Não está em guerra', 'ليست في حرب', 'युद्ध में नहीं'],
  sworn: ['Sworn enemy', 'Nemico giurato', 'Enemigo jurado', 'Erzfeind', 'Ennemi juré', 'Gezworen vijand', 'Svuren fiende', 'Inimigo jurado', 'العدو اللدود', 'घोषित शत्रु'],
  pacts: ['Defence pacts', 'Patti difensivi', 'Pactos defensivos', 'Beistandspakte', 'Pactes de défense', 'Defensiepacten', 'Försvarspakter', 'Pactos defensivos', 'اتفاقيات دفاع', 'रक्षा संधियाँ'],
  wasOf: ['{r}, originally {n}', '{r}, in origine di {n}', '{r}, originalmente de {n}', '{r}, ursprünglich {n}', '{r}, à l’origine {n}', '{r}, oorspronkelijk {n}', '{r}, ursprungligen {n}', '{r}, originalmente de {n}', '{r}، في الأصل {n}', '{r}, मूल रूप से {n} का'],
  nowOf: ['{r}, now held by {n}', '{r}, oggi di {n}', '{r}, hoy de {n}', '{r}, heute {n}', '{r}, aujourd’hui à {n}', '{r}, nu van {n}', '{r}, hålls nu av {n}', '{r}, hoje de {n}', '{r}، الآن بيد {n}', '{r}, अब {n} के पास'],
  rel_war: ['At war with {n}', 'In guerra con {n}', 'En guerra con {n}', 'Im Krieg mit {n}', 'En guerre avec {n}', 'In oorlog met {n}', 'I krig med {n}', 'Em guerra com {n}', 'في حرب مع {n}', '{n} से युद्ध में'],
  rel_sworn: ['Sworn enemy of {n}', 'Nemico giurato di {n}', 'Enemigo jurado de {n}', 'Erzfeind von {n}', 'Ennemi juré de {n}', 'Gezworen vijand van {n}', 'Svuren fiende till {n}', 'Inimigo jurado de {n}', 'العدو اللدود لـ {n}', '{n} का घोषित शत्रु'],
  rel_ally: ['Same alliance as {n}', 'Nella stessa alleanza di {n}', 'En la misma alianza que {n}', 'Im selben Bündnis wie {n}', 'Même alliance que {n}', 'Zelfde alliantie als {n}', 'Samma allians som {n}', 'Na mesma aliança que {n}', 'في تحالف {n} نفسه', '{n} के ही गठबंधन में'],
  rel_defensive: ['Defence pact with {n}', 'Patto difensivo con {n}', 'Pacto defensivo con {n}', 'Beistandspakt mit {n}', 'Pacte de défense avec {n}', 'Defensiepact met {n}', 'Försvarspakt med {n}', 'Pacto defensivo com {n}', 'اتفاقية دفاع مع {n}', '{n} के साथ रक्षा संधि'],
  rel_nap: ['Non-aggression pact with {n}', 'Patto di non belligeranza con {n}', 'Pacto de no agresión con {n}', 'Nichtangriffspakt mit {n}', 'Pacte de non-agression avec {n}', 'Niet-aanvalsverdrag met {n}', 'Icke-angreppspakt med {n}', 'Pacto de não agressão com {n}', 'اتفاقية عدم اعتداء مع {n}', '{n} के साथ अनाक्रमण संधि'],
  rel_warIndirect: ['Allied with an enemy of {n}', 'Alleata di un nemico di {n}', 'Aliada de un enemigo de {n}', 'Verbündet mit einem Feind von {n}', 'Alliée d’un ennemi de {n}', 'Bondgenoot van een vijand van {n}', 'Allierad med en fiende till {n}', 'Aliada de um inimigo de {n}', 'حليفة لعدو {n}', '{n} के एक शत्रु का सहयोगी'],
  rel_neutral: ['No ties with {n}', 'Nessun legame con {n}', 'Sin vínculos con {n}', 'Keine Beziehung zu {n}', 'Aucun lien avec {n}', 'Geen banden met {n}', 'Inga band till {n}', 'Sem laços com {n}', 'لا علاقة مع {n}', '{n} से कोई संबंध नहीं'],
  share: ['of all active players', 'di tutti i giocatori attivi', 'de todos los jugadores activos', 'aller aktiven Spieler', 'de tous les joueurs actifs', 'van alle actieve spelers', 'av alla aktiva spelare', 'de todos os jogadores ativos', 'من كل اللاعبين النشطين', 'सभी सक्रिय खिलाड़ियों में से'],
  perHead: ['damage per active player', 'danni per giocatore attivo', 'de daño por jugador activo', 'Schaden je aktivem Spieler', 'dégâts par joueur actif', 'schade per actieve speler', 'skada per aktiv spelare', 'de dano por jogador ativo', 'ضرر لكل لاعب نشط', 'प्रति सक्रिय खिलाड़ी क्षति'],
  hands: ['times this region changed hands', 'volte che la regione ha cambiato mano', 'veces que la región cambió de manos', 'Mal hat die Region den Besitzer gewechselt', 'changements de mains de la région', 'keer dat de regio van eigenaar wisselde', 'gånger regionen bytt ägare', 'vezes que a região mudou de mãos', 'مرات تبدّلت فيها السيطرة على المنطقة', 'बार इस क्षेत्र ने हाथ बदले'],
  fought: ['damage fought over this region', 'danni combattuti per questa regione', 'de daño por esta región', 'Schaden im Kampf um diese Region', 'dégâts pour cette région', 'schade in de strijd om deze regio', 'skada i striden om regionen', 'de dano por esta região', 'ضرر في القتال على المنطقة', 'इस क्षेत्र पर हुई क्षति'],
  revenue: ['revenue per day', 'di rendita al giorno', 'de ingresos al día', 'Einnahmen pro Tag', 'de revenus par jour', 'inkomsten per dag', 'intäkter per dag', 'de receita por dia', 'دخل يومي', 'प्रतिदिन आय'],
  revenueHere: ['{v} from this region', '{v} da questa regione', '{v} de esta región', '{v} aus dieser Region', '{v} de cette région', '{v} uit deze regio', '{v} från regionen', '{v} desta região', '{v} من هذه المنطقة', 'इस क्षेत्र से {v}'],
  style: ['play for war, {e} for the economy', 'gioca per la guerra, {e} per l’economia', 'juega para la guerra, {e} para la economía', 'spielen auf Krieg, {e} auf Wirtschaft', 'jouent la guerre, {e} l’économie', 'speelt voor oorlog, {e} voor economie', 'spelar för krig, {e} för ekonomi', 'joga para a guerra, {e} para a economia', 'يلعبون للحرب، {e} للاقتصاد', 'युद्ध के लिए खेलते हैं, {e} अर्थव्यवस्था के लिए'],
  president: ['President', 'Presidente', 'Presidente', 'Präsident', 'Présidentielle', 'President', 'President', 'Presidente', 'الرئاسة', 'राष्ट्रपति'],
  congress: ['Congress', 'Congresso', 'Congreso', 'Kongress', 'Congrès', 'Congres', 'Kongress', 'Congresso', 'الكونغرس', 'कांग्रेस'],
  voting: ['voting until {t}', 'si vota fino al {t}', 'se vota hasta el {t}', 'Wahl bis {t}', 'vote jusqu’au {t}', 'stemmen tot {t}', 'röstning till {t}', 'vota-se até {t}', 'التصويت حتى {t}', 'मतदान {t} तक'],
  turnout: ['turnout {p}', 'affluenza {p}', 'participación {p}', 'Beteiligung {p}', 'participation {p}', 'opkomst {p}', 'valdeltagande {p}', 'participação {p}', 'المشاركة {p}', 'मतदान {p}'],
  candidacy: ['candidacies until {t}', 'candidature fino al {t}', 'candidaturas hasta el {t}', 'Kandidaturen bis {t}', 'candidatures jusqu’au {t}', 'kandidaturen tot {t}', 'kandidaturer till {t}', 'candidaturas até {t}', 'الترشّح حتى {t}', 'उम्मीदवारी {t} तक'],
  noVote: ['No election open', 'Nessuna elezione aperta', 'Ninguna elección abierta', 'Keine offene Wahl', 'Aucune élection en cours', 'Geen open verkiezing', 'Inget öppet val', 'Nenhuma eleição aberta', 'لا انتخابات مفتوحة', 'कोई चुनाव खुला नहीं'],
  moved: ['players: {a} in, {b} out', 'giocatori: {a} arrivati, {b} partiti', 'jugadores: {a} llegados, {b} idos', 'Spieler: {a} zu, {b} weg', 'joueurs : {a} arrivés, {b} partis', 'spelers: {a} erbij, {b} weg', 'spelare: {a} in, {b} ut', 'jogadores: {a} chegaram, {b} saíram', 'لاعبون: {a} وصلوا، {b} غادروا', 'खिलाड़ी: {a} आए, {b} गए'],
  funded: ['balance: {a} received, {b} sent', 'saldo: {a} ricevuti, {b} mandati', 'saldo: {a} recibidos, {b} enviados', 'Saldo: {a} erhalten, {b} gesendet', 'solde : {a} reçus, {b} envoyés', 'saldo: {a} ontvangen, {b} verstuurd', 'saldo: {a} mottaget, {b} skickat', 'saldo: {a} recebidos, {b} enviados', 'الرصيد: {a} مستلم، {b} مرسل', 'संतुलन: पाया {a}, भेजा {b}'],
  sphereOf: ['In the sphere of {n}', 'Nella sfera di {n}', 'En la esfera de {n}', 'In der Einflusssphäre von {n}', 'Dans la sphère de {n}', 'In de invloedssfeer van {n}', 'I {n}:s intressesfär', 'Na esfera de {n}', 'في دائرة نفوذ {n}', '{n} के प्रभाव क्षेत्र में'],
  sphereLead: ['nations in its sphere', 'nazioni nella sua sfera', 'naciones en su esfera', 'Nationen in seiner Sphäre', 'nations dans sa sphère', 'landen in zijn invloedssfeer', 'nationer i dess sfär', 'nações na sua esfera', 'دول في دائرة نفوذها', 'राष्ट्र इसके प्रभाव क्षेत्र में'],
  noSphere: ['In no detected sphere', 'In nessuna sfera rilevata', 'En ninguna esfera detectada', 'In keiner erkannten Sphäre', 'Dans aucune sphère détectée', 'In geen herkende invloedssfeer', 'I ingen känd sfär', 'Em nenhuma esfera detetada', 'خارج أي دائرة مرصودة', 'किसी पहचाने गए प्रभाव क्षेत्र में नहीं'],
  noData: ['No data for this view', 'Nessun dato per questa vista', 'Sin datos para esta vista', 'Keine Daten für diese Ansicht', 'Pas de données pour cette vue', 'Geen gegevens voor deze weergave', 'Inga data för den här vyn', 'Sem dados para esta vista', 'لا بيانات لهذا العرض', 'इस दृश्य के लिए कोई डेटा नहीं'],
  members: ['{n} nations', '{n} nazioni', '{n} naciones', '{n} Nationen', '{n} nations', '{n} landen', '{n} nationer', '{n} nações', '{n} دولة', '{n} राष्ट्र'],
  noBloc: ['No alliance', 'Senza alleanza', 'Sin alianza', 'Kein Bündnis', 'Sans alliance', 'Geen alliantie', 'Ingen allians', 'Sem aliança', 'بلا تحالف', 'कोई गठबंधन नहीं'],
  details: ['Full details', 'Tutti i dettagli', 'Todos los detalles', 'Alle Details', 'Tous les détails', 'Alle details', 'Alla detaljer', 'Todos os detalhes', 'كل التفاصيل', 'पूरा विवरण'],
  politics: ['Politics', 'Politica', 'Política', 'Politik', 'Politique', 'Politiek', 'Politik', 'Política', 'السياسة', 'राजनीति'],
};

const T = (key, vars) => {
  let s = L[key][ORDER.indexOf(getLang())] || L[key][0];
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, () => String(v));
  return s;
};
const H = (key, vars) => escapeHtml(T(key, vars));
const lang = () => (getLang() === 'ar' ? 'en' : getLang());
const share = (q) => `${((q || 0) * 100).toLocaleString(lang(), { maximumFractionDigits: 1 })}%`;
const signed = (v, f) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${f(Math.abs(v))}`;
const when = (ms) => new Date(ms).toLocaleString(lang(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const REL_COLOR = {
  sworn: COLORS.SWORN_ENEMY, war: COLORS.WAR_DIRECT, warIndirect: COLORS.WAR_INDIRECT,
  ally: COLORS.ALLY_DIRECT, defensive: COLORS.DEFENSIVE_PACT, nap: COLORS.NAP, neutral: COLORS.DEFAULT_LAND,
};

const big = (value, text) => ({ value, text });

/** La risposta della vista aperta, o null se non ne ha una sua.
 *  `skip` = il numero sotto che direbbe la stessa cosa. */
function viewAnswer(nation, rid) {
  const id = nation._id, r = nation.rankings || {};
  const rank = (x) => (x?.rank ? ` #${x.rank}` : '');
  switch (state.coloringMode) {
    case 'diplomacy': {
      const from = state.selectedCountryId || getMeMeta()?.countryId;
      if (!from || from === id || !state.nationMap.has(from)) return null;
      const rel = relationBetween(from, id);
      // Verso la propria nazione, senza averla scelta, "nessun legame" è rumore.
      if (rel === 'neutral' && !state.selectedCountryId) return null;
      return { color: REL_COLOR[rel], text: T(`rel_${rel}`, { n: nameOf(from) }) };
    }
    case 'population': {
      const v = r.countryActivePopulation?.value || 0;
      let all = 0;
      for (const n of state.nationMap.values()) all += n.rankings?.countryActivePopulation?.value || 0;
      return { ...big(dmg(v) + rank(r.countryActivePopulation), `${share(all ? v / all : 0)} ${T('share')}`), skip: 'active' };
    }
    case 'weeklyDamage': {
      const v = r.weeklyCountryDamages?.value || 0, pop = r.countryActivePopulation?.value || 0;
      return { ...big(dmg(v) + rank(r.weeklyCountryDamages), pop ? `${dmg(v / pop)} ${T('perHead')}` : ''), skip: 'damage' };
    }
    case 'contested':
      return state.contestedCounts ? big(String(state.contestedCounts[rid] || 0), T('hands')) : null;
    case 'warIntensity':
      return state.warIntensityData ? big(dmg(state.warIntensityData[rid] || 0), T('fought')) : null;
    case 'production': {
      const v = productionInfo(nation)?.bonus, here = revenueOf(state.regionData?.[rid])?.total;
      if (!v) return { text: T('noData') };
      return big(dmg(v), T('revenue') + (here > 0 ? `, ${T('revenueHere', { v: dmg(here) })}` : ''));
    }
    case 'playstyle': {
      if (!state.nationPlaystyle) return null;
      const p = state.nationPlaystyle[id];
      const known = p ? (p.war || 0) + (p.eco || 0) + (p.mixed || 0) : 0;   // dal livello 20, vedi mu/playstyle.js
      if (!known) return { text: T('noData') };
      return big(share(p.war / known), T('style', { e: share(p.eco / known) }) + (p.leveling == null ? '' : ', lv 20+'));
    }
    case 'politics': {
      if (!state.openElections) return null;
      const rows = openElectionRows({ [id]: state.openElections[id] });
      if (!rows.length) return { text: T('noVote') };
      const e = rows[0], end = e.phase === 'voting' ? e.end : e.start;
      return { text: `${T(e.type)}: ${T(e.phase, { t: end ? when(end) : '—' })}${e.turnout != null ? `, ${T('turnout', { p: share(e.turnout) })}` : ''}` };
    }
    case 'migration': {
      const all = migrationView()?.countries, c = all?.[id];
      if (!all) return null;   // sta arrivando
      return c ? big(signed(c.in - c.out, dmg), T('moved', { a: dmg(c.in), b: dmg(c.out) })) : { text: T('noData') };
    }
    case 'funding': {
      const all = fundingAgg()?.countries, c = all?.[id];
      if (!all) return null;
      return c ? big(signed(c.net, dmg), T('funded', { a: dmg(c.in), b: dmg(c.out) })) : { text: T('noData') };
    }
    case 'sphereOfInfluence': {
      const groups = mergedSphereGroups({ forMap: true }) || [];
      const lead = groups.find(g => g.primaryId === id);
      if (lead) return big(String(lead.proxies.length), T('sphereLead'));
      const of = groups.find(g => g.proxies.some(p => p.id === id));
      return of ? { color: state.nationBaseColorMap.get(of.primaryId), text: T('sphereOf', { n: nameOf(of.primaryId) }) } : { text: T('noSphere') };
    }
    default: return null;
  }
}

function answerHtml(a) {
  if (!a) return '';
  return `<div class="nt-answer${a.color ? ' has-key' : ''}"${a.color ? ` style="--key:${a.color}"` : ''}>${a.value ? `<b>${escapeHtml(a.value)}</b> ` : ''}<span>${escapeHtml(a.text)}</span></div>`;
}

const stats = (list) => `<div class="nt-stats">${list.map(([key, v, rank]) =>
  `<div><span>${H(key)}</span><b>${v}</b>${rank ? `<i title="${H('rank')}">#${rank}</i>` : ''}</div>`).join('')}</div>`;

/** Bandiere in fila; con una o due anche il nome, ché c'è posto. */
function flags(ids, max = 6) {
  const list = ids.filter(id => state.nationMap.has(id));
  if (list.length <= 2) return list.map(id => `<span class="nt-one">${flagHtml(id)}${escapeHtml(nameOf(id))}</span>`).join('');
  const cut = list.length > max ? max - 1 : max;
  return list.slice(0, cut).map(id => flagHtml(id)).join('') + (list.length > cut ? `<em>+${list.length - cut}</em>` : '');
}
const row = (label, html) => `<div class="nt-row"><span>${label}</span><div>${html}</div></div>`;

/** Le battaglie della nazione, dalla più combattuta. */
function battlesHtml(id) {
  const mine = (state.activeBattles || []).filter(b => b.isActive !== false && (b.defender?.country === id || b.attacker?.country === id));
  const heat = (b) => (b.currentRound?.attacker?.damages || 0) + (b.currentRound?.defender?.damages || 0);
  mine.sort((a, b) => heat(b) - heat(a));
  const one = (b) => {
    const rid = b.regionId || b.defender?.region || b.attacker?.region, r = b.currentRound || {};
    return `<div class="nt-battle">${flagHtml(b.defender?.country)}<b class="wp-c-def">${r.defender?.points || 0}</b><b class="wp-c-atk">${r.attacker?.points || 0}</b>${flagHtml(b.attacker?.country)}<span>${escapeHtml(state.regionData?.[rid]?.name || '')}</span></div>`;
  };
  if (!mine.length) return '';
  return `<div class="nt-battles">${mine.slice(0, 2).map(one).join('')}${mine.length > 2 ? `<em>+${mine.length - 2}</em>` : ''}</div>`;
}

function regionLine(nation, rid) {
  const r = state.regionData?.[rid];
  if (!r?.name) return '';
  const original = state.mapSource === 'original';
  const other = original ? r.country : r.initialCountry;
  const text = other && other !== nation._id && state.nationMap.has(other)
    ? T(original ? 'nowOf' : 'wasOf', { r: r.name, n: nameOf(other) }) : r.name;
  return `<p class="nt-region">${escapeHtml(text)}</p>`;
}

function blocOf(id) {
  const bid = [...(state.nationAlliancesMap.get(id) || [])][0];
  const a = bid && state.allianceMap.get(bid);
  return a ? { name: a.name, color: state.allianceColorMap.get(bid) || state.blocColorMap.get(id) || '#8b949e' } : null;
}

const head = (icon, name, sub) => `<div class="nt-head">${icon}<div><strong>${escapeHtml(name)}</strong>${sub}</div></div>`;
const blocTag = (b) => `<small${b ? ` style="--key:${b.color}"` : ' class="is-none"'}>${b ? escapeHtml(b.name) : H('noBloc')}</small>`;

/** @param pinned sul telefono: fissato in basso, coi due bottoni. */
export function nationTipHtml(nation, rid, { pinned = false, politicalUrl = '' } = {}) {
  const id = nation._id, r = nation.rankings || {}, a = viewAnswer(nation, rid);
  const dipl = state.diplomacyData.get(id);
  const sworn = dipl?.swornEnemy && state.nationMap.has(dipl.swornEnemy) ? dipl.swornEnemy : null;
  const pacts = dipl?.defensivePacts || [], wars = nation.warsWith || [];
  const list = [
    ['active', dmg(r.countryActivePopulation?.value || 0), r.countryActivePopulation?.rank],
    ['damage', dmg(r.weeklyCountryDamages?.value || 0), r.weeklyCountryDamages?.rank],
    ['treasury', dmg(r.countryWealth?.value ?? nation.money ?? 0), r.countryWealth?.rank],
  ].filter(([k]) => k !== a?.skip);
  return head(flagHtml(id), nation.name, blocTag(blocOf(id)))
    + regionLine(nation, rid) + answerHtml(a) + stats(list)
    + `<div class="nt-rows">${wars.length ? row(H('wars'), flags(wars)) : row(H('peace'), '')}${sworn ? row(H('sworn'), flags([sworn])) : ''}${pacts.length ? row(H('pacts'), flags(pacts)) : ''}</div>`
    + battlesHtml(id)
    + (pinned ? `<div class="nt-actions"><button type="button" class="nt-expand-btn" data-country-id="${id}">${H('details')}</button><a href="${escapeHtml(politicalUrl)}" target="_blank" rel="noopener" class="nt-political-btn" data-country-id="${id}" data-country-name="${escapeHtml(nation.name)}">${H('politics')}</a></div>` : '');
}

/** Vista Alleanze: lì il clic sceglie il blocco, quindi si parla del blocco. */
export function blocTipHtml(allianceId, { pinned = false } = {}) {
  const alliance = state.allianceMap?.get(allianceId);
  if (!alliance) return '';
  const ids = getBlocMemberIds(allianceId), inside = new Set(ids);
  const sum = { pop: 0, dmg: 0, money: 0 }, wars = new Map(), pacts = new Set();
  for (const id of ids) {
    const n = state.nationMap.get(id);
    if (!n) continue;
    sum.pop += n.rankings?.countryActivePopulation?.value || 0;
    sum.dmg += n.rankings?.weeklyCountryDamages?.value || 0;
    sum.money += n.rankings?.countryWealth?.value ?? n.money ?? 0;
    for (const w of n.warsWith || []) if (!inside.has(w)) wars.set(w, (wars.get(w) || 0) + 1);
    for (const p of state.diplomacyData.get(id)?.defensivePacts || []) if (!inside.has(p)) pacts.add(p);
  }
  // Prima i nemici di più membri.
  const foes = [...wars].sort((x, y) => y[1] - x[1]).map(([id]) => id);
  const big3 = [...ids].sort((x, y) => (state.nationMap.get(y)?.rankings?.weeklyCountryDamages?.value || 0) - (state.nationMap.get(x)?.rankings?.weeklyCountryDamages?.value || 0));
  const color = state.allianceColorMap?.get(allianceId) || '#8b949e';
  const icon = alliance.avatarUrl ? `<img class="nt-bloc-img" src="${escapeHtml(alliance.avatarUrl)}" alt="" onerror="this.remove()">` : '';
  return head(icon, alliance.name, `<small style="--key:${color}">${H('members', { n: ids.length })}</small>`)
    + stats([['active', dmg(sum.pop)], ['damage', dmg(sum.dmg)], ['treasury', dmg(sum.money)]])
    + `<div class="nt-rows"><div class="nt-row is-wide"><div>${flags(big3, 10)}</div></div>${foes.length ? row(H('wars'), flags(foes)) : row(H('peace'), '')}${pacts.size ? row(H('pacts'), flags([...pacts])) : ''}</div>`
    + (pinned ? `<div class="nt-actions"><button type="button" class="nt-bloc-details-btn" data-bloc-id="${escapeHtml(allianceId)}">${H('details')}</button></div>` : '');
}
