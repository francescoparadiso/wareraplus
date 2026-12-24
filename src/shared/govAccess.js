/* ══════════════════════════════════════════════════════════════
   WarEra+ — Chi guarda siede in un governo P.A.S.T.A.?
   ------------------------------------------------------------------
   Il cancello delle sezioni «solo per i governi» fuori dall'area riservata:
   le curve del danno di gruppo (diplomacy/blocDamageCurves.js, 2026-09-29) e
   le Risorse economiche (shared/economyReport.js, 2026-12-24).

   Passa chi è entrato con Discord, ha collegato il personaggio, è di una
   nazione dell'alleanza (`nazione.abilitata` di /roles/me) E ne siede nel
   governo — presidente, vice o ministro, cioè `capacita.gestisceNazione` non
   vuota; il congresso no. Più gli amministratori del tool. Senza token non
   parte nessuna richiesta.

   ⚠️ Decide cosa DISEGNARE. Se il dato va protetto davvero serve anche il
   server: per le Risorse economiche c'è (server/plusApi/risorse.js), per le
   curve no (la serie per nazione è pubblica).
   ══════════════════════════════════════════════════════════════ */

import { getToken, leggiRuoli } from '../private/api.js';

// Una domanda per sessione (e per token: dopo un login o un logout la
// risposta cambia). Server giù o errore = no, il verso giusto in cui
// sbagliare per una sezione riservata.
// Il governo si calcola dal gioco a ogni /roles/me (roles.js): chi decade
// da ministro smette di vederle alla sessione successiva.
function puoVedere(r) {
  if (!r?.nazione?.abilitata) return false;
  if (r.account?.admin) return true;
  return (r.capacita?.gestisceNazione || []).length > 0;
}

let _membro = { token: null, p: null };
export function isPastaGovernment() {
  const token = getToken();
  if (!token) return Promise.resolve(false);
  if (_membro.token !== token || !_membro.p) {
    _membro = {
      token,
      p: leggiRuoli()
        .then(puoVedere)
        .catch(() => { _membro.p = null; return false; }),
    };
  }
  return _membro.p;
}
