/* ══════════════════════════════════════════════════════════════
   AREA RISERVATA — quale guerra conta adesso (2026-12-27)
   ------------------------------------------------------------------
   Una nazione può essere «in guerra» con cinque paesi e combatterne uno
   solo. Prima i nemici erano in ordine di pillati: l'Italia leggeva in
   testa «Germany ha 118 pillati», senza una battaglia fra le due da
   settimane, mentre si combatteva ogni giorno con l'Egitto.

   Il peso di un fronte è fatto di battaglie degli ultimi 7 giorni:
     · ogni battaglia vale 1, più fino a 1 per il suo danno (quota della
       più grossa fra quelle guardate). Prima il numero e poi il danno: il
       danno di una battaglia è di TUTTI quelli che ci sono andati, e una
       sola enorme può essere la guerra di qualcun altro;
     · si dimezza ogni due giorni e mezzo;
     · una battaglia aperta adesso vale il doppio.
   A parità (di solito: nessuna battaglia) decidono i pillati, come prima.

   Fonte: `guerra.recenti` del server; uno non ancora aggiornato manda solo
   le ultime 8 (`guerra.ultime`), e `completo` dice se coprono i 7 giorni.
   ══════════════════════════════════════════════════════════════ */

const G = 86400_000;
const GIORNI = 7;
const META = 2.5 * G;

/** Map nemico → { peso, battaglie, aperte, danno }, più `completo`. */
export function fronti(dati, ora = Date.now()) {
  const g = dati?.guerra;
  const ultime = g?.ultime || [];
  const finite = (g?.recenti || ultime)
    .filter((b) => b.avversario && b.fine >= ora - GIORNI * G)
    .map((b) => ({ a: b.avversario, d: (b.dannoNoi || 0) + (b.dannoLoro || 0), eta: Math.max(0, ora - b.fine), aperta: false }));
  const aperte = (dati?.battaglie || []).filter((b) => b.avversario)
    .map((b) => ({ a: b.avversario, d: (b.danno?.noi || 0) + (b.danno?.loro || 0), eta: 0, aperta: true }));
  const tutte = [...finite, ...aperte];
  const massimo = Math.max(1, ...tutte.map((b) => b.d));
  const per = new Map();
  for (const b of tutte) {
    const f = per.get(b.a) || { peso: 0, battaglie: 0, aperte: 0, danno: 0 };
    f.peso += (1 + b.d / massimo) * (b.aperta ? 2 : 0.5 ** (b.eta / META));
    f.danno += b.d;
    if (b.aperta) f.aperte += 1; else f.battaglie += 1;
    per.set(b.a, f);
  }
  const completo = Boolean(g && (g.recenti || ultime.length < 8 || ultime[ultime.length - 1].fine < ora - GIORNI * G));
  return { per, completo };
}

/** I nemici dal fronte più acceso al più fermo. */
export function ordinaNemici(lista, dati) {
  const { per } = fronti(dati);
  const peso = (n) => per.get(n.id)?.peso || 0;
  return [...(lista || [])].sort((a, b) => peso(b) - peso(a) || (b.pillole?.buff || 0) - (a.pillole?.buff || 0));
}
