/* ═══════════════════════════════════════════════════════════════════════
   AREA RISERVATA — il database
   -----------------------------------------------------------------------
   Primo pezzo di WarEra+ che SCRIVE. Tutto il resto del server legge dati
   pubblici e li rimette in cache: un file JSON riscritto per intero da un
   solo poller, dove l'ultima scrittura vince ed è giusto così.

   Qui no, e serve dire perché non si continua con i JSON:

     1. LA SCRITTURA PERSA. Con un'API HTTP due richieste arrivano insieme.
        Entrambe leggono il file, entrambe modificano la propria copia in
        memoria, entrambe riscrivono: la seconda cancella la prima. Due
        comandanti che prenotano nello stesso istante, e una richiesta
        sparisce senza un errore da nessuna parte.
     2. IL FILE TRONCATO. Un processo che muore a metà di writeFileSync
        lascia un JSON illeggibile, e si perde l'INTERO dataset, non
        l'ultima riga. Per una cache è irrilevante — al giro dopo si
        riempie. Le identità verificate invece non si rigenerano.
     3. I VINCOLI. `UNIQUE` su discord_id e war_user_id fa rispettare al
        database la regola "un account WarEra ↔ un account Discord",
        invece di affidarla a un controllo che bisogna ricordarsi di
        scrivere in ogni punto che tocca la tabella.

   Non è una questione di volume: sono decine di righe al giorno.

   ── PERCHÉ `node:sqlite` E NON `better-sqlite3` ────────────────────────
   Stesso identico motore. Il VPS è stato portato a Node 22 il 2026-09-02
   (prima girava la 20, fuori supporto da aprile), e da lì SQLite è dentro
   Node: zero dipendenze native, niente compilatore, e il deploy resta lo
   scp di file .js senza npm install. Stampa un ExperimentalWarning ad ogni
   avvio, silenziato con --disable-warning=ExperimentalWarning nei flag pm2.

   ── I DATI VECCHI NON SI TOCCANO ───────────────────────────────────────
   cache/, l'archivio battaglie e i bonifici restano JSON come sono: hanno
   un solo scrittore e nessuno dei tre problemi qui sopra.
   ═══════════════════════════════════════════════════════════════════════ */

const { DatabaseSync } = require('node:sqlite');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// La cartella dati NON sta dentro quella del codice per un motivo pratico:
// il deploy è uno scp che sovrascrive i .js, e un giorno una wildcard di
// troppo porterebbe via il database con sé. Stessa logica di cache/.
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, '..', '..', 'data');

let db = null;

// ---------------------------------------------------------------------------
// SCHEMA
// ---------------------------------------------------------------------------
// `IF NOT EXISTS` ovunque: initDb() gira ad ogni avvio, e un pm2 restart non
// deve essere un evento. Le migrazioni future vanno in migrate() più sotto,
// non modificando queste CREATE — chi ha già il database non le rieseguirebbe.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS account (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  discord_id        TEXT    NOT NULL UNIQUE,
  discord_username  TEXT    NOT NULL,
  discord_avatar    TEXT,
  -- Restano NULL finché il giocatore non prova di essere chi dice (il codice
  -- nel nome dell'azienda). L'account Discord da solo non dice niente sul
  -- gioco: è solo un'ancora stabile a cui appendere l'identità vera.
  war_user_id       TEXT    UNIQUE,
  war_username      TEXT,
  linked_at         INTEGER,
  -- Amministratore del tool (non del gioco). Vede tutto, corregge i ruoli
  -- derivati e può guardare l'area con gli occhi di un altro. Vedi il
  -- blocco "AMMINISTRAZIONE" più sotto per come si diventa tali.
  is_admin          INTEGER NOT NULL DEFAULT 0,
  created_at        INTEGER NOT NULL,
  last_seen_at      INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS session (
  -- Si salva lo SHA-256 del token, mai il token. Se il file finisse in mano
  -- a qualcuno, non ci si potrebbe fare login: l'hash non è riconvertibile.
  -- Costa un digest per richiesta, che è niente.
  token_hash   TEXT    PRIMARY KEY,
  account_id   INTEGER NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  created_at   INTEGER NOT NULL,
  expires_at   INTEGER NOT NULL,
  last_used_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_session_account ON session(account_id);
CREATE INDEX IF NOT EXISTS idx_session_expires ON session(expires_at);

-- Ogni transizione di stato dell'area riservata finisce qui. Serve a
-- rispondere a "chi ha approvato cosa e quando" mesi dopo, che è metà del
-- valore del sistema: oggi quella storia vive in una chat Discord e scorre
-- via. Non si cancella mai per anzianità.
CREATE TABLE IF NOT EXISTS audit (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         INTEGER NOT NULL,
  actor_id   INTEGER REFERENCES account(id) ON DELETE SET NULL,
  action     TEXT    NOT NULL,
  entity     TEXT,
  detail     TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_at ON audit(at);

-- ── CORREZIONI AI RUOLI ────────────────────────────────────────────────
-- I ruoli si CALCOLANO dai dati di gioco (government.getByCountryId per le
-- cariche, mu.getById per owner/commander/manager): chi vince le elezioni
-- entra da solo, chi le perde esce da solo, e nessuno deve evadere una coda
-- di richieste. Ma il gioco non modella tutto — i capi alleanza non hanno
-- un campo — e a volte sbaglia rispetto a come funzionano davvero le cose:
-- un ministro che delega, un comandante che ha appena cambiato unità.
--
-- Questa tabella è il DELTA rispetto a quel calcolo, mai il sostituto:
--   ruolo effettivo = (derivato dal gioco) + grant - revoke
-- Tenerli separati fa sì che il derivato resti sempre visibile accanto
-- alla correzione, così si vede *cosa* è stato corretto e non solo il
-- risultato. Ogni riga porta chi l'ha messa e perché: una deroga senza
-- motivo scritto, fra sei mesi, è indistinguibile da un errore.
CREATE TABLE IF NOT EXISTS role_override (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id INTEGER NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  scope_type TEXT    NOT NULL,           -- 'country' | 'mu' | 'alliance' | 'global'
  scope_id   TEXT,                       -- id di gioco; NULL quando scope_type='global'
  role       TEXT    NOT NULL,           -- 'president' | 'minOfDefense' | 'commander' | 'admin' | …
  mode       TEXT    NOT NULL,           -- 'grant' | 'revoke'
  reason     TEXT,
  granted_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER                     -- NULL = senza scadenza
);
-- Una sola riga per combinazione: la deroga più recente sostituisce la
-- precedente invece di accumularsi in una pila da interpretare.
CREATE UNIQUE INDEX IF NOT EXISTS idx_override_unico
  ON role_override(account_id, scope_type, IFNULL(scope_id, ''), role);
CREATE INDEX IF NOT EXISTS idx_override_account ON role_override(account_id);

-- ── IL TAVOLO DELLE PRENOTAZIONI ───────────────────────────────
-- Il pezzo per cui esiste tutto il resto. Oggi un comandante scrive in
-- chat quanto danno puo' fare, un ministro risponde "ok" e apre l'asta:
-- funziona, ma non lascia traccia di chi ha chiesto, chi ha acconsentito
-- e se il contratto e' poi finito all'unita' giusta.
--
-- Due colonne di stato che NON vanno fuse, ed e' la scelta centrale di
-- tutta la sezione:
--     status  = cosa dicono le persone (in attesa, approvata, aperta)
--     esito   = cosa dice il gioco (conforme, altra unita', mai aperta)
-- Meta' del valore del tavolo sta nel poter mostrare "il ministro aveva
-- detto ok alle 21:04, l'asta e' comparsa alle 21:31, l'ha presa
-- un'altra unita'". Fondendole si perde esattamente quello.
--
-- battle_label e' denormalizzato apposta: una battaglia conclusa sparisce
-- dall'elenco live, e senza l'etichetta lo storico diventerebbe una
-- colonna di identificativi esadecimali.
CREATE TABLE IF NOT EXISTS request (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  battle_id          TEXT    NOT NULL,
  battle_label       TEXT,
  side               TEXT,
  country_id         TEXT    NOT NULL,
  mu_id              TEXT    NOT NULL,
  mu_nome            TEXT,
  requested_by       INTEGER REFERENCES account(id) ON DELETE SET NULL,
  min_damage         INTEGER,
  budget             REAL,
  per_k              REAL,
  duration           INTEGER,
  professionals_only INTEGER NOT NULL DEFAULT 0,
  note               TEXT,
  status             TEXT    NOT NULL DEFAULT 'pending',
  approved_by        INTEGER REFERENCES account(id) ON DELETE SET NULL,
  approved_at        INTEGER,
  opened_at          INTEGER,
  opened_by          INTEGER REFERENCES account(id) ON DELETE SET NULL,
  esito              TEXT,
  auction_id         TEXT,
  winner_mu          TEXT,
  final_per_k        REAL,
  verificato_il      INTEGER,
  created_at         INTEGER NOT NULL,
  updated_at         INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_request_country ON request(country_id, status);
CREATE INDEX IF NOT EXISTS idx_request_mu ON request(mu_id, status);
CREATE INDEX IF NOT EXISTS idx_request_battle ON request(battle_id);

-- Canale Discord dove mandare gli avvisi. E' li' che la cosa gia' succede:
-- non stiamo spostando le persone altrove, stiamo dando memoria a un gesto
-- che fanno gia'. Un canale per nazione e/o per unita'.
CREATE TABLE IF NOT EXISTS webhook (
  scope_type TEXT NOT NULL,
  scope_id   TEXT NOT NULL,
  url        TEXT NOT NULL,
  created_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (scope_type, scope_id)
);

-- Chi puo' chiedere contratti a una nazione. E' un DELTA sul predefinito
-- (l'alleanza), non un elenco assoluto: vedi policy.js per il perche'.
-- Una lista vuota significa "vale il predefinito", non "nessuno" — un
-- elenco da riempire a mano prima di poter fare qualsiasi cosa e' il modo
-- piu' affidabile per far abbandonare uno strumento al primo utilizzo.
CREATE TABLE IF NOT EXISTS request_allow (
  country_id TEXT NOT NULL,
  entry_type TEXT NOT NULL,
  entry_id   TEXT NOT NULL,
  mode       TEXT NOT NULL,
  nota       TEXT,
  added_by   INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (country_id, entry_type, entry_id)
);

-- Una verifica in corso per account, non una coda: chiedere un codice
-- nuovo sostituisce il precedente. Sono usa-e-getta e vivono mezz'ora,
-- il tempo di andare in gioco e rinominare un'azienda.
CREATE TABLE IF NOT EXISTS verify_claim (
  account_id    INTEGER PRIMARY KEY REFERENCES account(id) ON DELETE CASCADE,
  war_user_id   TEXT    NOT NULL,
  war_username  TEXT,
  code          TEXT    NOT NULL,
  created_at    INTEGER NOT NULL,
  expires_at    INTEGER NOT NULL,
  attempts      INTEGER NOT NULL DEFAULT 0,
  last_check_at INTEGER
);

-- ── Ricchezza dei membri delle unita' italiane, scatto per scatto ────
-- Una riga per (momento, giocatore). Il momento e' un'ETICHETTA
-- ordinabile come stringa:
--
--     '2026-09-04'      lo scatto del giorno, alle 02:00 italiane
--     '2026-09-04T16'   uno scatto in mezzo, di rodaggio (vedi wealth.js)
--
-- Le due forme si ordinano gia' bene fra loro ('2026-09-04' viene prima
-- di '2026-09-04T16', che viene prima di '2026-09-05'), ed e' il motivo
-- per cui il momento e' una stringa sola e non due colonne.
--
-- A regime c'e' uno scatto al giorno e la differenza fra due scatti
-- consecutivi e' quello che il giocatore ha guadagnato o speso in quel
-- giorno. Nella prima settimana ce ne sono anche in mezzo, perche' un
-- tool che chiede sette giorni prima di dire qualcosa e' un tool che
-- nessuno riapre: ogni intervallo porta con se' quante ore copre
-- davvero, quindi un raffronto di otto ore si legge come tale invece di
-- essere spacciato per una giornata.
--
-- ⚠️ E' l'unica tabella di questo database che NON si puo' ricostruire.
-- Il gioco espone la ricchezza di ADESSO e nient'altro: nessuna
-- procedura, ne' pubblica ne' token-gated, dice quanto aveva un giocatore
-- ieri. Quindi lo storico parte dal primo scatto e cresce di un giorno al
-- giorno — cancellare questa tabella butta via dati che non tornano piu'.
-- Stesso vincolo dei bonifici fra tesori (server/moneyTransfers.js), per
-- lo stesso motivo, e va detto nell'interfaccia invece di lasciar
-- sembrare un buco di copertura un "non ha speso niente".
--
-- mu_id e username sono com'erano AL MOMENTO DELLO SCATTO: servono a
-- rileggere lo storico di chi nel frattempo ha cambiato unita' o nome
-- senza dover ripescare l'utente dal gioco.
CREATE TABLE IF NOT EXISTS wealth_snapshot (
  slot        TEXT    NOT NULL,   -- 'YYYY-MM-DD' o 'YYYY-MM-DDTHH', fuso Europe/Rome
  war_user_id TEXT    NOT NULL,
  wealth      INTEGER NOT NULL,
  username    TEXT,
  mu_id       TEXT,
  taken_at    INTEGER NOT NULL,
  PRIMARY KEY (slot, war_user_id)
);

-- ── Sorveglianza dei confini (confini.js) ─────────────────────────────
-- border_state e' l'ULTIMA lettura di ogni costruzione sorvegliata (base,
-- bunker) su ogni regione: serve solo a sapere cosa e' cambiato al giro
-- dopo. Una riga anche per le costruzioni assenti ('assente'), cosi' "mai
-- vista" (nessuna riga) e "vista senza niente sopra" restano distinguibili:
-- la prima non deve avvisare, la seconda si'.
CREATE TABLE IF NOT EXISTS border_state (
  region_id      TEXT    NOT NULL,
  tipo           TEXT    NOT NULL,   -- 'base' | 'bunker'
  livello        INTEGER NOT NULL DEFAULT 0,
  stato          TEXT,               -- 'active' | 'disabled' | 'pending' (in accensione) | 'assente'
  in_costruzione INTEGER NOT NULL DEFAULT 0,  -- della prima fonte (upgradesV2), non più scritto
  attivo_il      INTEGER,            -- willBeActiveAt, quando è nel futuro
  owner_id       TEXT,
  primo_il       INTEGER NOT NULL,   -- da quando la si guarda
  visto_il       INTEGER NOT NULL,
  PRIMARY KEY (region_id, tipo)
);

-- Ogni cambio rilevato, una riga per nazione a cui la regione confina.
-- Come i bonifici e la ricchezza, e' storia che non si ricostruisce: il
-- gioco dice lo stato di adesso, non quando e' cambiato.
CREATE TABLE IF NOT EXISTS border_event (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id  TEXT    NOT NULL,
  region_id   TEXT    NOT NULL,
  region_nome TEXT,
  owner_id    TEXT,
  tipo        TEXT    NOT NULL,
  evento      TEXT    NOT NULL,
  livello_da  INTEGER,
  livello_a   INTEGER,
  stato_da    TEXT,
  stato_a     TEXT,
  relazione   TEXT,
  confina_con TEXT,                  -- JSON: i nomi delle nostre regioni che tocca
  effetto_il  INTEGER,               -- quando il bonus comincia a contare
  at          INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_border_event_paese ON border_event (country_id, at);

-- ── Chi vede "la mia nazione" oltre al governo (nazione.js) ────────────
-- Il governo la vede per CARICA, calcolata dal gioco come ogni altro
-- ruolo: qui ci sono solo i giocatori che il governo ha scelto in più.
-- La riga è della NAZIONE, non di chi l'ha scritta: resta quando il
-- governo cambia (il nuovo può toglierla), e smette di valere da sola se
-- il giocatore cambia cittadinanza, perché l'accesso si controlla sulla
-- nazione di cui è cittadino adesso. Per id di gioco e non per account:
-- si può dare accesso a chi non è ancora entrato, e comincia a valere il
-- giorno in cui entra con Discord e collega quel personaggio.
-- ── Fotografie orarie dei numeri di una nazione (istantanee.js) ────────
-- Servono alle frecce "su/giù rispetto a 24 ore fa" della scheda nazione.
-- Il gioco dà solo il valore di ADESSO di sviluppo, classifiche, tasse,
-- disordini: la storia non esiste da nessuna parte e si accumula da qui.
CREATE TABLE IF NOT EXISTS nation_snapshot (
  country_id TEXT    NOT NULL,
  at         INTEGER NOT NULL,
  dati       TEXT    NOT NULL,   -- JSON: i numeri della scheda in quel momento
  PRIMARY KEY (country_id, at)
);

CREATE TABLE IF NOT EXISTS nation_access (
  country_id   TEXT    NOT NULL,
  war_user_id  TEXT    NOT NULL,
  war_username TEXT,
  added_by     INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL,
  PRIMARY KEY (country_id, war_user_id)
);

-- Le operazioni della nazione: una catena di passi con un orario
-- (rivolte, attacchi, pillole, contratti) e le frecce fra un passo e
-- quello che deve venire dopo. Vedi operazioni.js.
CREATE TABLE IF NOT EXISTS operation (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id TEXT    NOT NULL,
  title      TEXT    NOT NULL,
  note       TEXT,
  status     TEXT    NOT NULL DEFAULT 'attiva',   -- attiva | archiviata
  created_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  updated_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_operation_country ON operation(country_id, status);

-- "In attesa" NON è uno stato salvato: è un passo da fare con almeno un
-- precedente non ancora fatto, e si ricava dalle frecce. Salvarlo vorrebbe
-- dire ricordarsi di aggiornarlo ogni volta che un altro passo cambia.
CREATE TABLE IF NOT EXISTS op_step (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  operation_id   INTEGER NOT NULL REFERENCES operation(id) ON DELETE CASCADE,
  kind           TEXT    NOT NULL,                 -- attacco | difesa | rivolta | pillole | contratto | altro
  title          TEXT,
  region_id      TEXT,                             -- dove succede
  from_region_id TEXT,                             -- da dove si attacca
  at             INTEGER,                          -- orario previsto (ms UTC)
  priority       TEXT    NOT NULL DEFAULT 'media', -- alta | media | bassa
  assignee       TEXT,                             -- testo libero: un'unità, una persona
  status         TEXT    NOT NULL DEFAULT 'da_fare', -- da_fare | in_corso | fatta | fallita | annullata
  note           TEXT,
  created_by     INTEGER REFERENCES account(id) ON DELETE SET NULL,
  updated_by     INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_op_step_operation ON op_step(operation_id);

-- Le frecce: from_step va fatto prima di to_step. Una tabella e non un
-- elenco dentro il passo, così cancellare un passo porta via da sé le
-- frecce che lo toccano (ON DELETE CASCADE) invece di lasciarne di orfane.
CREATE TABLE IF NOT EXISTS op_link (
  from_step INTEGER NOT NULL REFERENCES op_step(id) ON DELETE CASCADE,
  to_step   INTEGER NOT NULL REFERENCES op_step(id) ON DELETE CASCADE,
  PRIMARY KEY (from_step, to_step)
);
CREATE INDEX IF NOT EXISTS idx_op_link_to ON op_link(to_step);

-- Gli accordi fra nazioni e alleanze (per ora i patti di non
-- belligeranza): archivio PUBBLICO, e la mappa li disegna come NAP finché
-- sono in vigore. Una parte è una nazione o un'alleanza, mai un elenco: i
-- membri di un'alleanza si rileggono dal gioco ogni volta, così chi entra
-- nell'alleanza entra anche nel patto. Vedi accordi.js.
CREATE TABLE IF NOT EXISTS accordo (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  kind          TEXT    NOT NULL DEFAULT 'nap',
  a_type        TEXT    NOT NULL,                  -- country | alliance
  a_id          TEXT    NOT NULL,
  b_type        TEXT    NOT NULL,
  b_id          TEXT    NOT NULL,
  title         TEXT,
  body          TEXT,                              -- il testo del patto
  starts_at     INTEGER NOT NULL,                  -- ms UTC
  ends_at       INTEGER,                           -- NULL = senza scadenza
  excluded_mus  TEXT,                              -- JSON [{id, nome}]: unità fuori dal patto
  limit_damage  INTEGER,                           -- danno massimo per battaglia, NULL = nessun tetto
  limit_side    TEXT,                              -- a | b | entrambi: chi ha il tetto
  created_by    INTEGER REFERENCES account(id) ON DELETE SET NULL,
  updated_by    INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_accordo_periodo ON accordo(starts_at, ends_at);

-- Le votazioni del congresso (e dei referendum). Vedi votazioni.js, e in
-- particolare il blocco sul SEGRETO prima di toccare le ultime tre tabelle.
CREATE TABLE IF NOT EXISTS votazione (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id     TEXT    NOT NULL,
  title          TEXT    NOT NULL,
  body           TEXT,
  electorate     TEXT    NOT NULL,                 -- congresso | istituzioni | referendum
  ballot         TEXT    NOT NULL,                 -- palese | segreto
  visibility     TEXT    NOT NULL,                 -- istituzioni | pubblico
  majority       TEXT    NOT NULL,                 -- semplice | assoluta | due_terzi
  quorum_pct     INTEGER,                          -- NULL = nessun quorum
  opens_at       INTEGER NOT NULL,                 -- ms UTC
  closes_at      INTEGER NOT NULL,
  eligible_count INTEGER,                          -- aventi diritto, fissati all'APERTURA
  eligible_estimated INTEGER NOT NULL DEFAULT 0,   -- 1 = stima dal censimento (referendum)
  result         TEXT,                             -- JSON sigillato alla chiusura
  sealed_at      INTEGER,
  withdrawn_at   INTEGER,
  withdrawn_by   INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_by     INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_war_user TEXT,
  created_name   TEXT,
  created_at     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_votazione_paese ON votazione(country_id, closes_at);

-- Il corpo elettorale fotografato all'apertura (congresso e istituzioni;
-- il referendum non ha righe qui: si controlla al momento del voto).
CREATE TABLE IF NOT EXISTS votazione_elettore (
  vote_id     INTEGER NOT NULL REFERENCES votazione(id) ON DELETE CASCADE,
  war_user_id TEXT    NOT NULL,
  name        TEXT,
  avatar      TEXT,
  role        TEXT,                                -- congress | president | vicePresident | minOf…
  party_id    TEXT,
  party_name  TEXT,
  PRIMARY KEY (vote_id, war_user_id)
) WITHOUT ROWID;

-- CHI ha votato, e nient'altro: né cosa né quando. WITHOUT ROWID apposta,
-- le righe stanno in ordine di id del giocatore e non di arrivo.
CREATE TABLE IF NOT EXISTS votazione_partecipazione (
  vote_id     INTEGER NOT NULL REFERENCES votazione(id) ON DELETE CASCADE,
  war_user_id TEXT    NOT NULL,
  PRIMARY KEY (vote_id, war_user_id)
) WITHOUT ROWID;

-- Il voto PALESE: chi e cosa, insieme, perché è palese.
CREATE TABLE IF NOT EXISTS votazione_voto (
  vote_id     INTEGER NOT NULL REFERENCES votazione(id) ON DELETE CASCADE,
  war_user_id TEXT    NOT NULL,
  name        TEXT,
  choice      TEXT    NOT NULL,                    -- si | no | astenuto | nulla
  note        TEXT,
  voted_at    INTEGER NOT NULL,
  PRIMARY KEY (vote_id, war_user_id)
) WITHOUT ROWID;

-- La scheda SEGRETA: cosa, senza chi né quando. La chiave è casuale, così
-- l'ordine delle righe non è quello d'arrivo. Si cancella al sigillo: da lì
-- le schede vivono solo, rimescolate, dentro votazione.result.
CREATE TABLE IF NOT EXISTS votazione_scheda (
  vote_id     INTEGER NOT NULL REFERENCES votazione(id) ON DELETE CASCADE,
  id          TEXT    NOT NULL,
  choice      TEXT    NOT NULL,
  note        TEXT,
  PRIMARY KEY (vote_id, id)
) WITHOUT ROWID;

-- ── Il bot Discord dei contratti (bot.js) ───────────────────────────────
-- Dove il bot scrive per una nazione o un'unita': un CANALE, non un URL
-- con dentro un token come il webhook. Chi lo imposta lo fa dal comando
-- /contract-channel, e il server decide per quale nazione/unita' vale
-- guardando chi e' (mai l'id passato dal bot).
CREATE TABLE IF NOT EXISTS bot_channel (
  scope_type TEXT    NOT NULL,                    -- country | mu
  scope_id   TEXT    NOT NULL,
  channel_id TEXT    NOT NULL,
  guild_id   TEXT,
  -- Lo "sportello" della nazione: 0 = chiuso, il governo non vuole richieste
  -- (vale per il bot E per il sito: vedi azioneCrea). Un cambio di canale non
  -- lo riapre: non e' nella lista dell'upsert.
  aperto     INTEGER NOT NULL DEFAULT 1,
  created_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (scope_type, scope_id)
);

-- ── Le BOARD (sportelli) di una nazione ─────────────────────────────────
-- Dal 2026-11-18 una nazione puo' avere piu' board, ognuna un'ISTANZA a se': una
-- per battaglia (battle_id), ciascuna col suo canale, il suo aperto/chiuso, i suoi
-- tetti e la sua CODA. battle_id = '' e' la board "generale": prende le richieste
-- delle battaglie che non hanno una board propria (e' lo sportello unico di prima).
-- Una richiesta va alla board della sua battaglia; se non c'e', a quella generale;
-- se la nazione ha board ma nessuna per quella battaglia, e' rifiutata.
-- Per le UNITA' resta bot_channel (un canale per unita').
CREATE TABLE IF NOT EXISTS bot_board (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  country_id   TEXT    NOT NULL,
  battle_id    TEXT    NOT NULL DEFAULT '',
  battle_label TEXT,
  channel_id   TEXT    NOT NULL,
  guild_id     TEXT,
  aperto       INTEGER NOT NULL DEFAULT 1,
  max_damage   INTEGER,
  max_rate     REAL,
  created_by   INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at   INTEGER NOT NULL,
  UNIQUE (country_id, battle_id)
);

-- Chi si tagga quando un contratto aspetta una decisione (tag.js). Una riga
-- per nazione che ha SCELTO; chi non ce l'ha usa il predefinito (i soli
-- ministri della difesa). Due elenchi JSON: titoli di governo e [{id, nome}].
CREATE TABLE IF NOT EXISTS tag_scelta (
  country_id TEXT    PRIMARY KEY,
  ruoli      TEXT    NOT NULL,
  persone    TEXT    NOT NULL,
  updated_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  updated_at INTEGER NOT NULL
);

-- Gli avvisi in attesa che il bot li ritiri. Stesso testo che andrebbe sul
-- webhook, piu' il tipo e la richiesta, cosi' il bot sa che carta aggiornare.
-- Si pota da sola (notify.js): un bot spento per giorni non deve far
-- crescere il database.
CREATE TABLE IF NOT EXISTS bot_event (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  at         INTEGER NOT NULL,
  scope_type TEXT    NOT NULL,
  scope_id   TEXT    NOT NULL,
  tipo       TEXT    NOT NULL,
  request_id INTEGER,
  testo      TEXT    NOT NULL
);

-- I giornali: redazioni di giocatori che si passano le bozze degli articoli.
-- Vedi giornali.js. Una bozza con giornale_id NULL è personale. Cancellare un
-- giornale porta via membri e bozze: il client lo dice prima di farlo.
CREATE TABLE IF NOT EXISTS giornale (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  nome       TEXT    NOT NULL,
  motto      TEXT,
  logo       TEXT,                                 -- URL di un'immagine
  colore     TEXT,
  lingua     TEXT,
  country_id TEXT,
  pubblico   INTEGER NOT NULL DEFAULT 1,           -- compare nell'edicola di tutti
  created_by INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS giornale_membro (
  giornale_id INTEGER NOT NULL REFERENCES giornale(id) ON DELETE CASCADE,
  account_id  INTEGER NOT NULL REFERENCES account(id) ON DELETE CASCADE,
  ruolo       TEXT    NOT NULL,                    -- direttore | redattore | autore | lettore
  stato       TEXT    NOT NULL,                    -- invitato | attivo
  invited_by  INTEGER REFERENCES account(id) ON DELETE SET NULL,
  at          INTEGER NOT NULL,
  PRIMARY KEY (giornale_id, account_id)
);
CREATE INDEX IF NOT EXISTS idx_giornale_membro_account ON giornale_membro(account_id);
CREATE TABLE IF NOT EXISTS bozza (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  giornale_id INTEGER REFERENCES giornale(id) ON DELETE CASCADE,
  author_id   INTEGER REFERENCES account(id) ON DELETE CASCADE,
  titolo      TEXT    NOT NULL DEFAULT '',
  html        TEXT    NOT NULL DEFAULT '',
  lingua      TEXT,
  categoria   TEXT,
  stato       TEXT    NOT NULL DEFAULT 'bozza',    -- idea | bozza | revisione | pronto | pubblicato
  chiusa      INTEGER NOT NULL DEFAULT 0,          -- 1 = la scrivono solo l'autore e la redazione
  rev         INTEGER NOT NULL DEFAULT 1,
  article_id  TEXT,                                -- l'articolo uscito nel gioco
  published_at INTEGER,
  lock_by     INTEGER REFERENCES account(id) ON DELETE SET NULL,
  lock_until  INTEGER,
  updated_by  INTEGER REFERENCES account(id) ON DELETE SET NULL,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bozza_giornale ON bozza(giornale_id, updated_at);
CREATE INDEX IF NOT EXISTS idx_bozza_autore ON bozza(author_id, updated_at);
CREATE TABLE IF NOT EXISTS bozza_versione (
  bozza_id INTEGER NOT NULL REFERENCES bozza(id) ON DELETE CASCADE,
  rev      INTEGER NOT NULL,
  titolo   TEXT    NOT NULL,
  html     TEXT    NOT NULL,
  by_id    INTEGER REFERENCES account(id) ON DELETE SET NULL,
  at       INTEGER NOT NULL,
  PRIMARY KEY (bozza_id, rev)
);
CREATE TABLE IF NOT EXISTS bozza_commento (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  bozza_id INTEGER NOT NULL REFERENCES bozza(id) ON DELETE CASCADE,
  by_id    INTEGER REFERENCES account(id) ON DELETE SET NULL,
  testo    TEXT    NOT NULL,
  risolto  INTEGER NOT NULL DEFAULT 0,
  at       INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_bozza_commento ON bozza_commento(bozza_id, at);

-- ⚠️ L'indice su (mu_id, slot) NON sta qui ma in migrate(). SCHEMA gira
-- PRIMA delle migrazioni: su un database che ha ancora la colonna day
-- la CREATE TABLE viene saltata (IF NOT EXISTS) ma la CREATE INDEX no, e
-- fallisce con "no such column: slot" prima ancora che la rinomina possa
-- girare. Costato un processo che non riparte, il 2026-09-04.
`;

function initDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const file = path.join(DATA_DIR, 'plus.sqlite');

  db = new DatabaseSync(file);

  // WAL: un lettore non blocca uno scrittore. Con un solo processo e questi
  // volumi non è una necessità di prestazioni — serve perché un crash a metà
  // scrittura lascia il database coerente invece che troncato, che è la
  // ragione numero 2 in testa al file.
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  // NORMAL invece di FULL: si rinuncia alla durabilità dell'ultima
  // transazione in caso di spegnimento brutale della macchina, non alla
  // coerenza. Per una prenotazione di contratto è un compromesso onesto.
  db.exec('PRAGMA synchronous = NORMAL');

  db.exec(SCHEMA);
  migrate();

  return db;
}

// Le colonne nuove si aggiungono qui, non nelle CREATE sopra: un database
// già esistente non rilegge quelle. `PRAGMA table_info` dice cosa c'è già,
// così la funzione è ripetibile a ogni avvio senza effetti.
function migrate() {
  const colonne = (tabella) =>
    db.prepare(`PRAGMA table_info(${tabella})`).all().map((r) => r.name);

  // 2026-09-02 — is_admin, aggiunta dopo che il database dev esisteva già
  // con un account dentro. Senza questa riga il processo partirebbe e poi
  // fallirebbe alla prima query che la nomina.
  if (!colonne('account').includes('is_admin')) {
    db.exec('ALTER TABLE account ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
    console.log('[plusApi] migrazione: aggiunta account.is_admin');
  }

  // 2026-09-02 — com'è stata aperta DAVVERO l'asta. I contratti quasi mai
  // combaciano con la richiesta: si chiedono 4M a 0,10 e se ne aprono 3,9M
  // a 0,08, ed è normale. Registrare i valori veri accanto a quelli
  // chiesti dice la cosa esatta; ridurre tutto a "conforme / diverso"
  // butterebbe via l'unica informazione utile.
  const colReq = colonne('request');
  // 2026-11-16 — `burst_damage`: quanto danno l'unita' puo' fare SUBITO, al
  // momento in cui l'asta apre (facoltativo, dichiarato da chi chiede). Il
  // governo lo legge accanto al danno minimo: 1M di minimo con 800k pronti
  // e' un'altra richiesta da 1M di minimo da fare in tre ore.
  // 2026-11-16 — `requeue_of`: se il contratto viene RUBATO (l'asta la vince
  // un'altra unita') il watcher rimette la richiesta in coda come nuova riga e
  // qui scrive l'id di quella rubata. Serve a non riaccodare due volte la stessa
  // e a dire "rimessa in coda dopo un furto" sulla carta.
  // 2026-12-22 — `cancelled_by` / `cancel_reason`: chi ha ritirato la richiesta
  // e perché. Prima un ritiro era solo `status = 'cancelled'`: andava bene finché
  // ritirava chi l'aveva chiesta, ma il governo che annulla una richiesta altrui
  // deve poter dire "annullata da X: motivo", alla carta e al comandante.
  for (const [nome, tipo] of [['apert_min_damage', 'INTEGER'], ['apert_budget', 'REAL'], ['burst_damage', 'INTEGER'], ['requeue_of', 'INTEGER'],
    ['cancelled_by', 'INTEGER'], ['cancel_reason', 'TEXT']]) {
    if (!colReq.includes(nome)) {
      db.exec(`ALTER TABLE request ADD COLUMN ${nome} ${tipo}`);
      console.log(`[plusApi] migrazione: aggiunta request.${nome}`);
    }
  }

  // 2026-11-17 — i TETTI dello sportello: il governo che apre il tavolo puo'
  // fissare il danno massimo e la taglia massima (per 1.000 di danno) che una
  // richiesta puo' avere. NULL = nessun tetto. Valgono per le richieste NUOVE e
  // per le modifiche, da bot e sito (azioneCrea / azioneModifica); quelle gia'
  // in coda non si toccano.
  const colCanale = colonne('bot_channel');
  for (const [nome, tipo] of [['max_damage', 'INTEGER'], ['max_rate', 'REAL']]) {
    if (!colCanale.includes(nome)) {
      db.exec(`ALTER TABLE bot_channel ADD COLUMN ${nome} ${tipo}`);
      console.log(`[plusApi] migrazione: aggiunta bot_channel.${nome}`);
    }
  }

  // 2026-11-18 — lo sportello della nazione diventa una BOARD per battaglia
  // (bot_board). Le righe di nazione di bot_channel (canale, aperto, tetti) diventano la
  // board GENERALE: niente cambia finche' la nazione non ne apre altre. Si copia una
  // volta; da qui in poi bot_channel vale solo per le unita'.
  db.exec(`INSERT OR IGNORE INTO bot_board (country_id, battle_id, channel_id, guild_id, aperto, max_damage, max_rate, created_by, created_at)
           SELECT scope_id, '', channel_id, guild_id, aperto, max_damage, max_rate, created_by, created_at
           FROM bot_channel WHERE scope_type = 'country'`);
  db.exec("DELETE FROM bot_channel WHERE scope_type = 'country'");   // altrimenti un riavvio le rimetterebbe

  // 2026-09-03 - il NOME di chi si ammette o si esclude, com'era quando lo
  // si e' aggiunto. Senza, riaperta la lista il giorno dopo, una voce e'
  // ventiquattro caratteri esadecimali: il server non sa come si chiama
  // un'unita' militare e il client lo saprebbe solo rifacendo la ricerca.
  // Il nome vero resta quello del gioco - questo e' un'etichetta per
  // rileggere la propria lista, e va detto se un giorno divergesse.
  // 2026-09-04 - wealth_snapshot.day diventa .slot. La colonna conteneva
  // gia' un'etichetta, ma solo di giorni: da qui in poi puo' portare anche
  // un'ora, e continuare a chiamarla "day" sarebbe la premessa del bug di
  // chi la rilegge fra sei mesi. RENAME COLUMN aggiorna da solo chiave
  // primaria e indici (SQLite >= 3.25, cioe' quello dentro Node 22).
  const colWealth = colonne('wealth_snapshot');
  if (colWealth.includes('day') && !colWealth.includes('slot')) {
    db.exec('ALTER TABLE wealth_snapshot RENAME COLUMN day TO slot');
    db.exec('DROP INDEX IF EXISTS idx_wealth_mu_day');
    console.log('[plusApi] migrazione: wealth_snapshot.day rinominata in .slot');
  }
  // 2026-10-22 - un passo puo' essere una battaglia GIA' aperta nel gioco:
  // la lavagna ne mostra round e fine prevista. Colonna e non tabella: un
  // passo e' al piu' una battaglia.
  if (!colonne('op_step').includes('battle_id')) {
    db.exec('ALTER TABLE op_step ADD COLUMN battle_id TEXT');
    console.log('[plusApi] migrazione: aggiunta op_step.battle_id');
  }

  // 2026-10-22 - il colore scelto a mano per un passo sulla lavagna (vuoto
  // = automatico: blu le nostre battaglie, verde l'alleanza, rosso i nemici).
  if (!colonne('op_step').includes('color')) {
    db.exec('ALTER TABLE op_step ADD COLUMN color TEXT');
    console.log('[plusApi] migrazione: aggiunta op_step.color');
  }

  // 2026-10-26 - le nazioni AGGIUNTE a ciascuna parte di un accordo (proxy,
  // alleati fuori dall'alleanza): JSON [countryId…], vuoto = solo la parte.
  const colAccordo = colonne('accordo');
  for (const nome of ['a_extra', 'b_extra']) {
    if (!colAccordo.includes(nome)) {
      db.exec(`ALTER TABLE accordo ADD COLUMN ${nome} TEXT`);
      console.log(`[plusApi] migrazione: aggiunta accordo.${nome}`);
    }
  }

  // 2026-11-11 - cosa copre il patto: 'core' = solo le regioni ORIGINALI
  // delle nazioni nel patto, 'all' = anche quelle che hanno occupato. I
  // patti già in archivio coprivano tutto (il controllo guardava ogni
  // battaglia), quindi il default è 'all'.
  if (!colAccordo.includes('scope')) {
    db.exec("ALTER TABLE accordo ADD COLUMN scope TEXT DEFAULT 'all'");
    console.log('[plusApi] migrazione: aggiunta accordo.scope');
  }

  // Qui e non in SCHEMA, per il motivo scritto accanto alla tabella.
  db.exec('CREATE INDEX IF NOT EXISTS idx_wealth_mu_slot ON wealth_snapshot (mu_id, slot)');
  // WarEra+ - scattiRicchezza() cerca per (war_user_id, slot), e la chiave
  // primaria comincia da slot: finche' la tabella erano poche migliaia di
  // righe la scansione non si sentiva, con l'import storico (1,5 milioni)
  // diventerebbe una scansione piena ad ogni apertura della scheda unita'.
  db.exec('CREATE INDEX IF NOT EXISTS idx_wealth_user_slot ON wealth_snapshot (war_user_id, slot)');

  if (!colonne('request_allow').includes('nome')) {
    db.exec('ALTER TABLE request_allow ADD COLUMN nome TEXT');
    console.log('[plusApi] migrazione: aggiunta request_allow.nome');
  }

  // 2026-09-10 — la sorveglianza dei confini cambia FONTE: la prima
  // leggeva `upgradesV2` della regione, fermo a metà 2025 (vedi confini.js),
  // e la fotografia salvata con quella è sbagliata. Confrontarla con la
  // fonte giusta produrrebbe una raffica di cambi mai avvenuti — e di
  // avvisi su Discord. Quindi, una volta sola, si butta la fotografia (non
  // gli eventi: su quella fonte non ne era nato nessuno) e il giro dopo la
  // rifà in silenzio, come un primo avvio.
  if (!colonne('border_state').includes('attivo_il')) {
    db.exec('DELETE FROM border_state');
    db.exec('ALTER TABLE border_state ADD COLUMN attivo_il INTEGER');
    console.log('[plusApi] migrazione: border_state rifatta da capo sulla fonte upgrade.* (+ attivo_il)');
  }

  // 2026-10-23 — gli avvisi Discord delle votazioni: quali dei tre (apertura,
  // inizio dello scrutinio, esito) sono già partiti. Uno per colonna, così
  // un riavvio a metà non ne rimanda nessuno due volte.
  for (const c of ['notified_open', 'notified_count', 'notified_result']) {
    if (!colonne('votazione').includes(c)) {
      db.exec(`ALTER TABLE votazione ADD COLUMN ${c} INTEGER NOT NULL DEFAULT 0`);
      console.log(`[plusApi] migrazione: aggiunta votazione.${c}`);
    }
  }

  // 2026-10-23 — chiusura anticipata ("hanno votato tutti"): l'ora in cui
  // parte lo scrutinio, al posto della chiusura + 1 minuto. NULL per tutte
  // le altre.
  if (!colonne('votazione').includes('count_at')) {
    db.exec('ALTER TABLE votazione ADD COLUMN count_at INTEGER');
    console.log('[plusApi] migrazione: aggiunta votazione.count_at');
  }
}

// ---------------------------------------------------------------------------
// AMMINISTRAZIONE
// ---------------------------------------------------------------------------
// Chi amministra il TOOL — non il gioco. Serve per correggere i ruoli
// derivati, concedere quelli che il gioco non espone (i capi alleanza) e
// guardare l'area con gli occhi di un altro quando qualcuno segnala che non
// vede quello che dovrebbe.
//
// L'elenco di partenza sta nell'AMBIENTE (ADMIN_DISCORD_IDS), non nel
// database, e viene riapplicato a ogni avvio. È deliberato: se una query
// sbagliata o una migrazione andata storta azzerasse la colonna, un riavvio
// rimette in piedi l'amministratore invece di lasciare il tool senza
// nessuno che possa rientrarci. Da lì in poi altri admin si nominano
// normalmente, e quelli restano nel database.
function syncAdminsFromEnv(discordIds) {
  if (!discordIds?.length) return 0;
  const stmt = getDb().prepare('UPDATE account SET is_admin = 1 WHERE discord_id = ? AND is_admin = 0');
  let n = 0;
  for (const id of discordIds) n += stmt.run(id).changes || 0;
  return n;
}

function setAdmin(accountId, valore) {
  getDb().prepare('UPDATE account SET is_admin = ? WHERE id = ?').run(valore ? 1 : 0, accountId);
}

// ---------------------------------------------------------------------------
// CORREZIONI AI RUOLI
// ---------------------------------------------------------------------------

/** Mette (o sostituisce) una deroga. `mode` è 'grant' o 'revoke'. */
function setRoleOverride({ accountId, scopeType, scopeId = null, role, mode, reason, grantedBy, expiresAt = null }) {
  getDb().prepare(`
    INSERT INTO role_override (account_id, scope_type, scope_id, role, mode, reason, granted_by, created_at, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(account_id, scope_type, IFNULL(scope_id, ''), role)
    DO UPDATE SET mode = excluded.mode, reason = excluded.reason,
                  granted_by = excluded.granted_by, created_at = excluded.created_at,
                  expires_at = excluded.expires_at
  `).run(accountId, scopeType, scopeId, role, mode, reason || null, grantedBy || null, Date.now(), expiresAt);
}

function removeRoleOverride({ accountId, scopeType, scopeId = null, role }) {
  getDb().prepare(`DELETE FROM role_override
                   WHERE account_id = ? AND scope_type = ? AND IFNULL(scope_id,'') = IFNULL(?,'') AND role = ?`)
    .run(accountId, scopeType, scopeId, role);
}

/** Le deroghe ancora valide di un account (le scadute non si contano, ma
 *  restano in tabella: sono storia, e l'audit da solo non basterebbe a
 *  ricostruire cosa era in vigore in un dato momento). */
function listRoleOverrides(accountId) {
  return getDb().prepare(`SELECT * FROM role_override
                          WHERE account_id = ? AND (expires_at IS NULL OR expires_at > ?)`)
    .all(accountId, Date.now());
}

function getDb() {
  if (!db) throw new Error('initDb() non è stata chiamata');
  return db;
}

// ---------------------------------------------------------------------------
// ACCOUNT
// ---------------------------------------------------------------------------

/** Trova l'account per id Discord, o lo crea al primo accesso. */
function upsertDiscordAccount({ discordId, username, avatar }) {
  const now = Date.now();
  const existing = getDb()
    .prepare('SELECT * FROM account WHERE discord_id = ?')
    .get(discordId);

  if (existing) {
    // Il nome su Discord si può cambiare quando si vuole: si riallinea ad
    // ogni accesso, altrimenti l'interfaccia mostrerebbe per sempre quello
    // del giorno dell'iscrizione.
    getDb()
      .prepare('UPDATE account SET discord_username = ?, discord_avatar = ?, last_seen_at = ? WHERE id = ?')
      .run(username, avatar || null, now, existing.id);
    return getDb().prepare('SELECT * FROM account WHERE id = ?').get(existing.id);
  }

  const info = getDb()
    .prepare(`INSERT INTO account (discord_id, discord_username, discord_avatar, created_at, last_seen_at)
              VALUES (?, ?, ?, ?, ?)`)
    .run(discordId, username, avatar || null, now, now);

  return getDb().prepare('SELECT * FROM account WHERE id = ?').get(info.lastInsertRowid);
}

/** Elenco per il pannello amministratore. Niente hash, niente token:
 *  quello che non esce non si puo' sbagliare a mostrare. */
function listAccounts() {
  return getDb().prepare(`
    SELECT a.id, a.discord_username, a.war_user_id, a.war_username, a.is_admin,
           a.created_at, a.linked_at,
           (SELECT COUNT(*) FROM role_override o WHERE o.account_id = a.id) AS deroghe
    FROM account a ORDER BY a.created_at DESC LIMIT 500
  `).all().map((r) => ({
    id: r.id, discordUsername: r.discord_username,
    warUserId: r.war_user_id, warUsername: r.war_username,
    admin: Boolean(r.is_admin), createdAt: r.created_at, linkedAt: r.linked_at,
    deroghe: r.deroghe,
  }));
}

function getAccountById(id) {
  return getDb().prepare('SELECT * FROM account WHERE id = ?').get(id) || null;
}

/** Cancella account e, a cascata, le sue sessioni. Il bottone "scollega e
 *  cancella" deve cancellare davvero: è l'unica promessa che non si può
 *  permettere di essere approssimativa. */
function deleteAccount(id) {
  getDb().prepare('DELETE FROM account WHERE id = ?').run(id);
}

/** Collega (o scollega, con null) il personaggio di gioco. */
function setWarIdentity(accountId, warUserId, warUsername) {
  getDb().prepare('UPDATE account SET war_user_id = ?, war_username = ?, linked_at = ? WHERE id = ?')
    .run(warUserId || null, warUsername || null, warUserId ? Date.now() : null, accountId);
}

function findAccountByWarUserId(warUserId) {
  if (!warUserId) return null;
  return getDb().prepare('SELECT * FROM account WHERE war_user_id = ?').get(warUserId) || null;
}

/** L'account per id Discord (lo usa il bot: chi preme un bottone e' un id
 *  Discord, e da li' si risale a chi e' nel gioco). */
function findAccountByDiscordId(discordId) {
  if (!discordId) return null;
  return getDb().prepare('SELECT * FROM account WHERE discord_id = ?').get(String(discordId)) || null;
}

// ---------------------------------------------------------------------------
// RICHIESTE DI VERIFICA
// ---------------------------------------------------------------------------

function getClaim(accountId) {
  return getDb().prepare('SELECT * FROM verify_claim WHERE account_id = ?').get(accountId) || null;
}

/** Sostituisce l'eventuale richiesta precedente: chiedere un codice nuovo
 *  annulla il vecchio, che e' quello che si aspetta chi preme il bottone. */
function setClaim({ accountId, warUserId, warUsername, code, expiresAt }) {
  getDb().prepare(`
    INSERT INTO verify_claim (account_id, war_user_id, war_username, code, created_at, expires_at, attempts, last_check_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, NULL)
    ON CONFLICT(account_id) DO UPDATE SET
      war_user_id = excluded.war_user_id, war_username = excluded.war_username,
      code = excluded.code, created_at = excluded.created_at, expires_at = excluded.expires_at,
      attempts = 0, last_check_at = NULL
  `).run(accountId, warUserId, warUsername || null, code, Date.now(), expiresAt);
}

function deleteClaim(accountId) {
  getDb().prepare('DELETE FROM verify_claim WHERE account_id = ?').run(accountId);
}

function purgeExpiredClaims() {
  return getDb().prepare('DELETE FROM verify_claim WHERE expires_at < ?').run(Date.now()).changes || 0;
}

// ---------------------------------------------------------------------------
// SESSIONI
// ---------------------------------------------------------------------------
// Token opaco nell'header Authorization, non cookie. Motivo: il cache-server
// espone origin:'*' e i cookie obbligherebbero a un'allowlist con credenziali
// più tutta la superficie CSRF che ne segue. Un Bearer che il browser non
// manda da solo quella superficie non ce l'ha.

const SESSION_TTL_MS = 30 * 24 * 3600 * 1000; // 30 giorni

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');

/** Crea una sessione e restituisce il token in chiaro — l'unica volta in cui
 *  esiste da questa parte. Da qui in poi il server conosce solo l'hash. */
function createSession(accountId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  getDb()
    .prepare(`INSERT INTO session (token_hash, account_id, created_at, expires_at, last_used_at)
              VALUES (?, ?, ?, ?, ?)`)
    .run(sha256(token), accountId, now, now + SESSION_TTL_MS, now);
  return token;
}

/** Account della sessione, o null. Scaduta = cancellata al volo: la pulizia
 *  periodica sotto serve solo per le sessioni che nessuno riusa mai più. */
function accountFromToken(token) {
  if (!token) return null;
  const hash = sha256(token);
  const row = getDb().prepare('SELECT * FROM session WHERE token_hash = ?').get(hash);
  if (!row) return null;

  if (row.expires_at < Date.now()) {
    getDb().prepare('DELETE FROM session WHERE token_hash = ?').run(hash);
    return null;
  }

  getDb().prepare('UPDATE session SET last_used_at = ? WHERE token_hash = ?').run(Date.now(), hash);
  return getAccountById(row.account_id);
}

function destroySession(token) {
  if (!token) return;
  getDb().prepare('DELETE FROM session WHERE token_hash = ?').run(sha256(token));
}

function purgeExpiredSessions() {
  const info = getDb().prepare('DELETE FROM session WHERE expires_at < ?').run(Date.now());
  return info.changes || 0;
}

// ---------------------------------------------------------------------------
// PRENOTAZIONI
// ---------------------------------------------------------------------------

function creaRichiesta(d) {
  const ora = Date.now();
  const info = getDb().prepare(`
    INSERT INTO request (battle_id, battle_label, side, country_id, mu_id, mu_nome,
      requested_by, min_damage, budget, per_k, duration, professionals_only, note,
      burst_damage, requeue_of, status, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)
  `).run(d.battleId, d.battleLabel || null, d.side || null, d.countryId, d.muId, d.muNome || null,
         d.requestedBy, d.minDamage || null, d.budget || null, d.perK || null, d.duration || null,
         d.professionalsOnly ? 1 : 0, d.note || null, d.burstDamage || null, d.requeueOf || null,
         // `createdAt`: una richiesta rimessa in coda dopo un furto CONSERVA l'ora
         // di arrivo originale, ed e' cosi' che torna davanti (la posizione e'
         // l'ordine di arrivo).
         d.createdAt || ora, ora);
  return getRichiesta(info.lastInsertRowid);
}

function getRichiesta(id) {
  return getDb().prepare('SELECT * FROM request WHERE id = ?').get(id) || null;
}

/** Le prenotazioni che questa identita' puo' vedere: quelle delle sue
 *  unita' e quelle delle nazioni per cui puo' approvare. Un amministratore
 *  con `tutto` vede l'intero tavolo. */
function listaRichieste({ muIds = [], countryIds = [], tutto = false, limit = 200 } = {}) {
  if (tutto) {
    return getDb().prepare('SELECT * FROM request ORDER BY created_at DESC LIMIT ?').all(limit);
  }
  if (!muIds.length && !countryIds.length) return [];
  const segnaposti = (n) => new Array(n).fill('?').join(',');
  const condizioni = [];
  if (muIds.length) condizioni.push(`mu_id IN (${segnaposti(muIds.length)})`);
  if (countryIds.length) condizioni.push(`country_id IN (${segnaposti(countryIds.length)})`);
  const sql = `SELECT * FROM request WHERE ${condizioni.join(' OR ')}
               ORDER BY created_at DESC LIMIT ?`;
  return getDb().prepare(sql).all(...muIds, ...countryIds, limit);
}

function aggiornaRichiesta(id, campi) {
  const chiavi = Object.keys(campi);
  if (!chiavi.length) return getRichiesta(id);
  const set = chiavi.map((k) => `${k} = ?`).join(', ');
  getDb().prepare(`UPDATE request SET ${set}, updated_at = ? WHERE id = ?`)
    .run(...chiavi.map((k) => campi[k]), Date.now(), id);
  return getRichiesta(id);
}

// ---------------------------------------------------------------------------
// WEBHOOK
// ---------------------------------------------------------------------------

function getWebhook(scopeType, scopeId) {
  return getDb().prepare('SELECT * FROM webhook WHERE scope_type = ? AND scope_id = ?')
    .get(scopeType, scopeId) || null;
}

function setWebhook({ scopeType, scopeId, url, createdBy }) {
  getDb().prepare(`
    INSERT INTO webhook (scope_type, scope_id, url, created_by, created_at)
    VALUES (?,?,?,?,?)
    ON CONFLICT(scope_type, scope_id) DO UPDATE SET
      url = excluded.url, created_by = excluded.created_by, created_at = excluded.created_at
  `).run(scopeType, scopeId, url, createdBy || null, Date.now());
}

function deleteWebhook(scopeType, scopeId) {
  getDb().prepare('DELETE FROM webhook WHERE scope_type = ? AND scope_id = ?').run(scopeType, scopeId);
}

// ---------------------------------------------------------------------------
// BOT DISCORD (canali ed eventi)
// ---------------------------------------------------------------------------

function getBotChannel(scopeType, scopeId) {
  return getDb().prepare('SELECT * FROM bot_channel WHERE scope_type = ? AND scope_id = ?')
    .get(scopeType, scopeId) || null;
}

function setBotChannel({ scopeType, scopeId, channelId, guildId, createdBy }) {
  getDb().prepare(`
    INSERT INTO bot_channel (scope_type, scope_id, channel_id, guild_id, created_by, created_at)
    VALUES (?,?,?,?,?,?)
    ON CONFLICT(scope_type, scope_id) DO UPDATE SET
      channel_id = excluded.channel_id, guild_id = excluded.guild_id,
      created_by = excluded.created_by, created_at = excluded.created_at
  `).run(scopeType, scopeId, String(channelId), guildId ? String(guildId) : null, createdBy || null, Date.now());
}

function setBotAperto(scopeType, scopeId, aperto) {
  getDb().prepare('UPDATE bot_channel SET aperto = ? WHERE scope_type = ? AND scope_id = ?')
    .run(aperto ? 1 : 0, scopeType, scopeId);
}

// ── Le board della nazione ──────────────────────────────────────────────
/** La board esatta (battleId '' = generale), o null. */
function getBoard(countryId, battleId = '') {
  return getDb().prepare('SELECT * FROM bot_board WHERE country_id = ? AND battle_id = ?')
    .get(countryId, battleId || '') || null;
}

function elencoBoard(countryId) {
  return getDb().prepare('SELECT * FROM bot_board WHERE country_id = ? ORDER BY (battle_id = ?) DESC, created_at').all(countryId, '');
}

/** La board che riceve una richiesta di QUESTA battaglia: la sua, se c'e', altrimenti
 *  la generale, altrimenti null (la nazione non ha board, o ne ha ma non per questa). */
function boardPerRichiesta(countryId, battleId) {
  return getBoard(countryId, battleId) || getBoard(countryId, '');
}

/** Gli avvisi che non riguardano una battaglia (allarmi dai confini...): la board
 *  generale, o la piu' vecchia se la nazione ne ha solo di per-battaglia. */
function boardPerAvviso(countryId) {
  return getBoard(countryId, '') || elencoBoard(countryId)[0] || null;
}

function setBoard({ countryId, battleId = '', battleLabel = null, channelId, guildId, createdBy }) {
  getDb().prepare(`
    INSERT INTO bot_board (country_id, battle_id, battle_label, channel_id, guild_id, created_by, created_at)
    VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(country_id, battle_id) DO UPDATE SET
      channel_id = excluded.channel_id, guild_id = excluded.guild_id,
      battle_label = COALESCE(excluded.battle_label, bot_board.battle_label),
      created_by = excluded.created_by
  `).run(countryId, battleId || '', battleLabel, String(channelId), guildId ? String(guildId) : null, createdBy || null, Date.now());
  return getBoard(countryId, battleId);
}

function setBoardAperto(boardId, aperto) {
  getDb().prepare('UPDATE bot_board SET aperto = ? WHERE id = ?').run(aperto ? 1 : 0, boardId);
}

function setBoardLimiti(boardId, { maxDamage, maxRate }) {
  getDb().prepare('UPDATE bot_board SET max_damage = ?, max_rate = ? WHERE id = ?').run(maxDamage ?? null, maxRate ?? null, boardId);
}

function deleteBoard(boardId) {
  getDb().prepare('DELETE FROM bot_board WHERE id = ?').run(boardId);
}

/** La board della richiesta e' aperta? Senza board (nazione che non usa il bot) vale
 *  "aperto": il sito funziona come prima. */
function sportelloAperto(countryId, battleId = '') {
  const r = boardPerRichiesta(countryId, battleId);
  return !r || r.aperto !== 0;
}

/** I tetti della board di quella battaglia ({ maxDamage, maxRate }, null = libero). */
function limitiSportello(countryId, battleId = '') {
  const r = boardPerRichiesta(countryId, battleId);
  return { maxDamage: r?.max_damage ?? null, maxRate: r?.max_rate ?? null };
}

function deleteBotChannel(scopeType, scopeId) {
  getDb().prepare('DELETE FROM bot_channel WHERE scope_type = ? AND scope_id = ?').run(scopeType, scopeId);
}

function registraEventoBot({ scopeType, scopeId, tipo, requestId, testo }) {
  const ora = Date.now();
  // Potatura a ogni scrittura: sono poche righe al giorno, e cosi' non serve
  // un giro apposta. Sette giorni sono piu' di quanto un bot possa stare giu'
  // senza che qualcuno se ne accorga.
  getDb().prepare('DELETE FROM bot_event WHERE at < ?').run(ora - 7 * 24 * 3600_000);
  const info = getDb().prepare(`
    INSERT INTO bot_event (at, scope_type, scope_id, tipo, request_id, testo) VALUES (?,?,?,?,?,?)
  `).run(ora, scopeType, scopeId, tipo, requestId || null, String(testo).slice(0, 1900));
  return Number(info.lastInsertRowid);
}

function eventiBotDopo(dopoId, limite = 50) {
  return getDb().prepare('SELECT * FROM bot_event WHERE id > ? ORDER BY id LIMIT ?')
    .all(Number(dopoId) || 0, limite);
}

function ultimoEventoBotId() {
  return getDb().prepare('SELECT COALESCE(MAX(id), 0) AS n FROM bot_event').get().n;
}

// ---------------------------------------------------------------------------
// AUDIT
// ---------------------------------------------------------------------------

function audit(actorId, action, entity, detail) {
  getDb()
    .prepare('INSERT INTO audit (at, actor_id, action, entity, detail) VALUES (?, ?, ?, ?, ?)')
    .run(Date.now(), actorId || null, action, entity || null,
         detail == null ? null : (typeof detail === 'string' ? detail : JSON.stringify(detail)));
}

// ---------------------------------------------------------------------------
// STATO (per /health)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// RICCHEZZA GIORNALIERA
// ---------------------------------------------------------------------------
// Il lettore vero sta in wealth.js: qui c'e' solo il modo di scriverla e
// rileggerla, come per tutto il resto del database.

/** Uno scatto intero in una transazione sola. `INSERT OR REPLACE` e non
 *  `INSERT`: un riavvio a meta' scatto lo fa ripetere, e ripeterlo deve
 *  essere innocuo. */
function salvaScattoRicchezza(slot, righe) {
  const d = getDb();
  const stmt = d.prepare(`
    INSERT OR REPLACE INTO wealth_snapshot (slot, war_user_id, wealth, username, mu_id, taken_at)
    VALUES (?, ?, ?, ?, ?, ?)`);
  d.exec('BEGIN');
  try {
    for (const r of righe) {
      stmt.run(slot, r.warUserId, Math.round(r.wealth), r.username || null, r.muId || null, r.takenAt);
    }
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
  return righe.length;
}

/** Lo stesso scatto, ma per le righe che arrivano dalla CLASSIFICA mondiale
 *  invece che dal giro sulle unita' italiane: `INSERT OR IGNORE` e non
 *  `OR REPLACE`, cosi' una riga gia' scritta dal giro sulle unita' resta
 *  com'e'. Non e' un dettaglio: quella porta lo `username`, la classifica
 *  no, e sovrascriverla svuoterebbe i nomi nella vista. L'ordine fra i due
 *  scatti diventa cosi' indifferente.
 *
 *  Vedi il blocco "L'ARCHIVIO DEL MONDO" in testa a wealth.js. */
function salvaScattoRicchezzaSeMancante(slot, righe) {
  const d = getDb();
  const stmt = d.prepare(`
    INSERT OR IGNORE INTO wealth_snapshot (slot, war_user_id, wealth, username, mu_id, taken_at)
    VALUES (?, ?, ?, ?, ?, ?)`);
  let scritte = 0;
  d.exec('BEGIN');
  try {
    for (const r of righe) {
      scritte += stmt.run(slot, r.warUserId, Math.round(r.wealth), r.username || null, r.muId || null, r.takenAt).changes;
    }
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
  return scritte;
}

/** Gli scatti presenti, dal più recente. Serve a sapere quanto indietro
 *  si può guardare davvero, che non è quanto si vorrebbe.
 *
 *  ⚠️ `dalSlot` non è un vezzo: senza, il GROUP BY passa su TUTTA la
 *  tabella, e dall'import storico in poi sono 1,5 milioni di righe —
 *  misurato, 400 ms ad ogni lettura contro i 14 della serie di un'unità.
 *  Con il filtro il piano usa la chiave primaria (slot per primo) e legge
 *  solo l'intervallo che serve. Chi guarda una finestra di otto giorni
 *  passa otto giorni, non tre mesi. */
function scattiRicchezzaDisponibili(limite = 120, dalSlot = null) {
  const sql = 'SELECT slot, COUNT(*) AS n, MAX(taken_at) AS taken_at FROM wealth_snapshot'
    + (dalSlot ? ' WHERE slot >= ?' : '')
    + ' GROUP BY slot ORDER BY slot DESC LIMIT ?';
  return getDb()
    .prepare(sql)
    .all(...(dalSlot ? [dalSlot, limite] : [limite]))
    .map((r) => ({ slot: r.slot, righe: r.n, presoIl: r.taken_at }));
}

/** Tutti gli slot in archivio, dal più vecchio, SENZA scorrere le righe.
 *
 *  ⚠️ 2026-09-29: con l'import storico e la classifica mondiale (16.000
 *  giocatori al giorno) la tabella ha passato 1,7 milioni di righe, e ogni
 *  COUNT(*) / COUNT(DISTINCT slot) / GROUP BY senza confine costava 6-8
 *  secondi. `node:sqlite` è SINCRONO: per quei secondi il processo non
 *  risponde a nessuno. /health ne faceva quattro (~35 s a chiamata) e il
 *  client la chiama a ogni apertura dell'area riservata — sintomo: area
 *  riservata "giù" per tutti. Misurato sul VPS.
 *
 *  Questa invece salta da uno slot al successivo lungo la chiave primaria
 *  (slot, war_user_id): una ricerca d'indice per slot, ~60 ms per 106 slot.
 *  Qualunque statistica sull'archivio intero deve passare da qui. */
function slotRicchezza() {
  return getDb().prepare(`
    WITH RECURSIVE d(s) AS (
      SELECT MIN(slot) FROM wealth_snapshot
      UNION ALL
      SELECT (SELECT MIN(slot) FROM wealth_snapshot WHERE slot > d.s) FROM d WHERE d.s IS NOT NULL
    )
    SELECT s AS slot FROM d WHERE s IS NOT NULL`).all().map((r) => r.slot);
}

/** Righe di UNO scatto: intervallo sulla chiave primaria, ~1 ms. */
function righeScattoRicchezza(slot) {
  return getDb().prepare('SELECT COUNT(*) AS n FROM wealth_snapshot WHERE slot = ?').get(slot)?.n ?? 0;
}

/** Le righe di un gruppo di giocatori dal giorno indicato in poi. Una
 *  query sola per l'intera unità: N query per N membri sarebbe la stessa
 *  cosa scritta peggio. */
function scattiRicchezza(warUserIds, dalMomento) {
  if (!warUserIds.length) return [];
  const segnaposti = warUserIds.map(() => '?').join(',');
  return getDb()
    .prepare(`SELECT slot, war_user_id, wealth, username, mu_id FROM wealth_snapshot
              WHERE war_user_id IN (${segnaposti}) AND slot >= ?
              ORDER BY slot ASC`)
    .all(...warUserIds, dalMomento)
    .map((r) => ({ slot: r.slot, warUserId: r.war_user_id, wealth: r.wealth, username: r.username, muId: r.mu_id }));
}

/** Lo storico di UN giocatore, solo gli scatti giornalieri ('YYYY-MM-DD',
 *  non quelli di rodaggio con l'ora). Passa dall'indice (war_user_id,
 *  slot): un giocatore sono un centinaio di righe, ~1 ms anche con la
 *  classifica mondiale dentro. */
function storicoRicchezzaGiocatore(warUserId) {
  return getDb()
    .prepare(`SELECT slot, wealth, username, mu_id FROM wealth_snapshot
              WHERE war_user_id = ? AND length(slot) = 10
              ORDER BY slot ASC`)
    .all(warUserId)
    .map((r) => ({ slot: r.slot, wealth: r.wealth, username: r.username, muId: r.mu_id }));
}

/** Quanti avevano PIÙ di `wealth` in quello scatto, e quanti erano in
 *  tutto. Intervallo sulla chiave primaria (slot per primo): ~17.000 righe
 *  di uno scatto, pochi ms. Non va chiamata su tutti gli scatti di fila —
 *  `node:sqlite` è sincrono (vedi slotRicchezza). */
function posizioneRicchezza(slot, wealth) {
  const db = getDb();
  const sopra = db.prepare('SELECT COUNT(*) AS n FROM wealth_snapshot WHERE slot = ? AND wealth > ?').get(slot, wealth)?.n ?? 0;
  const tutti = db.prepare('SELECT COUNT(*) AS n FROM wealth_snapshot WHERE slot = ?').get(slot)?.n ?? 0;
  return { posizione: sopra + 1, su: tutti };
}

/** Chi era nell'unità all'ultimo scatto. È il ripiego quando la directory
 *  del cache-server non risponde: meglio riscattare gli stessi di ieri che
 *  saltare un giorno, perché un giorno saltato non si recupera. */
function ultimoScattoMu() {
  const ultimo = getDb().prepare('SELECT MAX(slot) AS s FROM wealth_snapshot').get()?.s;
  if (!ultimo) return [];
  return getDb()
    .prepare('SELECT DISTINCT mu_id FROM wealth_snapshot WHERE slot = ? AND mu_id IS NOT NULL')
    .all(ultimo)
    .map((r) => r.mu_id);
}

/**
 * Somma dei delta per unità fra due scatti, calcolata SOLO sui giocatori
 * presenti in TUTTI E DUE.
 *
 * ⚠️ Non si sommano i patrimoni dell'unità per poi sottrarli: quel numero
 * salta ogni volta che qualcuno entra o esce, e un reclutamento
 * comparirebbe come un guadagno di centomila che nessuno ha fatto. Il
 * JOIN sul giocatore è quello che tiene il conto onesto.
 *
 * L'unità a cui il delta viene attribuito è quella di PARTENZA: quel
 * giorno quel giocatore l'ha vissuto lì.
 */
function deltaRicchezzaPerMu(momentoDa, momentoA) {
  return getDb().prepare(`
    SELECT a.mu_id AS mu_id, SUM(b.wealth - a.wealth) AS delta, COUNT(*) AS n
    FROM wealth_snapshot a
    JOIN wealth_snapshot b ON b.war_user_id = a.war_user_id AND b.slot = ?
    WHERE a.slot = ? AND a.mu_id IS NOT NULL
    GROUP BY a.mu_id`)
    .all(momentoA, momentoDa)
    .map((r) => ({ muId: r.mu_id, delta: r.delta, membri: r.n }));
}

/** Quanti erano e quanto avevano, per unità, a uno scatto dato. */
function totaliRicchezzaPerMu(momento) {
  return getDb()
    .prepare('SELECT mu_id, COUNT(*) AS n, SUM(wealth) AS tot FROM wealth_snapshot WHERE slot = ? AND mu_id IS NOT NULL GROUP BY mu_id')
    .all(momento)
    .map((r) => ({ muId: r.mu_id, membri: r.n, ricchezza: r.tot }));
}

function potaScattiRicchezza(primoGiornoDaTenere) {
  return getDb().prepare('DELETE FROM wealth_snapshot WHERE slot < ?').run(primoGiornoDaTenere).changes || 0;
}

// ---------------------------------------------------------------------------
// CONFINI
// ---------------------------------------------------------------------------
// La logica sta in confini.js: qui solo scrivere e rileggere.

/** L'ultima lettura di ogni costruzione, per chiave 'regione:tipo'. */
function leggiStatoConfini() {
  const righe = getDb().prepare('SELECT region_id, tipo, livello, stato, in_costruzione FROM border_state').all();
  return new Map(righe.map((r) => [`${r.region_id}:${r.tipo}`, r]));
}

/** Un giro intero in una transazione: o si aggiorna tutto o niente, cosi'
 *  un crash a meta' non lascia mezza frontiera alla lettura di prima (che
 *  al giro dopo produrrebbe una raffica di falsi cambi). */
function salvaStatoConfini(righe, at) {
  const d = getDb();
  const stmt = d.prepare(`
    INSERT INTO border_state (region_id, tipo, livello, stato, in_costruzione, attivo_il, owner_id, primo_il, visto_il)
    VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?)
    ON CONFLICT(region_id, tipo) DO UPDATE SET
      livello = excluded.livello, stato = excluded.stato, attivo_il = excluded.attivo_il,
      owner_id = excluded.owner_id, visto_il = excluded.visto_il`);
  d.exec('BEGIN');
  try {
    for (const r of righe) {
      stmt.run(r.regionId, r.tipo, r.livello || 0, r.stato ?? null, r.attivoIl ?? null, r.ownerId || null, at, at);
    }
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

function registraEventiConfini(eventi) {
  const d = getDb();
  const stmt = d.prepare(`
    INSERT INTO border_event (country_id, region_id, region_nome, owner_id, tipo, evento,
      livello_da, livello_a, stato_da, stato_a, relazione, confina_con, effetto_il, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  d.exec('BEGIN');
  try {
    for (const e of eventi) {
      stmt.run(e.countryId, e.regionId, e.regionNome || null, e.ownerId || null, e.tipo, e.evento,
        e.livelloDa ?? null, e.livelloA ?? null, e.statoDa ?? null, e.statoA ?? null,
        e.relazione || null, JSON.stringify(e.confinaCon || []), e.effettoIl ?? null, e.at);
    }
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

function eventiConfini(countryId, dal, limite = 200) {
  return getDb()
    .prepare('SELECT * FROM border_event WHERE country_id = ? AND at >= ? ORDER BY at DESC, id DESC LIMIT ?')
    .all(countryId, dal, limite)
    .map((r) => {
      let confinaCon = [];
      try { confinaCon = JSON.parse(r.confina_con || '[]'); } catch { /* riga scritta a mano */ }
      return {
        id: r.id, regionId: r.region_id, regionNome: r.region_nome, ownerId: r.owner_id,
        tipo: r.tipo, evento: r.evento, livelloDa: r.livello_da, livelloA: r.livello_a,
        statoDa: r.stato_da, statoA: r.stato_a, relazione: r.relazione, confinaCon,
        effettoIl: r.effetto_il, at: r.at,
      };
    });
}

function potaEventiConfini(prima) {
  return getDb().prepare('DELETE FROM border_event WHERE at < ?').run(prima).changes || 0;
}

/** Da quando si guarda: la prima lettura in archivio. Prima di quella data
 *  "nessun evento" vuol dire "nessuno stava guardando", non "niente e'
 *  successo". */
function inizioSorveglianzaConfini() {
  try { return getDb().prepare('SELECT MIN(primo_il) AS t FROM border_state').get()?.t || null; }
  catch { return null; }
}

// ---------------------------------------------------------------------------
// FOTOGRAFIE ORARIE DELLE NAZIONI
// ---------------------------------------------------------------------------

function salvaIstantanea(countryId, at, dati) {
  getDb().prepare('INSERT OR REPLACE INTO nation_snapshot (country_id, at, dati) VALUES (?, ?, ?)')
    .run(countryId, at, JSON.stringify(dati));
}

/** La fotografia più vicina a `target` entro `tolleranza`, o null. */
function istantaneaVicina(countryId, target, tolleranza) {
  const r = getDb().prepare(`
    SELECT at, dati FROM nation_snapshot
    WHERE country_id = ? AND at BETWEEN ? AND ?
    ORDER BY ABS(at - ?) LIMIT 1`).get(countryId, target - tolleranza, target + tolleranza, target);
  return r ? { at: r.at, dati: JSON.parse(r.dati) } : null;
}

/** La più vecchia fotografia prima di `prima`: il riferimento finché la
 *  storia non arriva a 24 ore. */
function istantaneaPiuVecchia(countryId, prima) {
  const r = getDb().prepare('SELECT at, dati FROM nation_snapshot WHERE country_id = ? AND at <= ? ORDER BY at ASC LIMIT 1')
    .get(countryId, prima);
  return r ? { at: r.at, dati: JSON.parse(r.dati) } : null;
}

function potaIstantanee(prima) {
  return getDb().prepare('DELETE FROM nation_snapshot WHERE at < ?').run(prima).changes || 0;
}

// ---------------------------------------------------------------------------
// ACCESSI ALLA "MIA NAZIONE"
// ---------------------------------------------------------------------------

function accessiNazione(countryId) {
  return getDb().prepare('SELECT * FROM nation_access WHERE country_id = ? ORDER BY created_at DESC').all(countryId);
}

function haAccessoNazione(countryId, warUserId) {
  if (!countryId || !warUserId) return false;
  return Boolean(getDb().prepare('SELECT 1 AS x FROM nation_access WHERE country_id = ? AND war_user_id = ?')
    .get(countryId, warUserId));
}

/** Ridare accesso a chi l'ha già non è un errore: aggiorna solo il nome. */
function aggiungiAccessoNazione({ countryId, warUserId, warUsername, addedBy }) {
  getDb().prepare(`
    INSERT INTO nation_access (country_id, war_user_id, war_username, added_by, created_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(country_id, war_user_id) DO UPDATE SET war_username = excluded.war_username`)
    .run(countryId, warUserId, warUsername || null, addedBy || null, Date.now());
}

function togliAccessoNazione(countryId, warUserId) {
  return getDb().prepare('DELETE FROM nation_access WHERE country_id = ? AND war_user_id = ?')
    .run(countryId, warUserId).changes || 0;
}

// ---------------------------------------------------------------------------
// OPERAZIONI
// ---------------------------------------------------------------------------
// Solo lettura e scrittura: chi può cosa, e che forma esce, lo decide
// operazioni.js.

const segnaposti = (n) => new Array(n).fill('?').join(',');

function listaOperazioni(countryId, { archiviate = false, limit = 100 } = {}) {
  const sql = archiviate
    ? 'SELECT * FROM operation WHERE country_id = ? ORDER BY updated_at DESC LIMIT ?'
    : "SELECT * FROM operation WHERE country_id = ? AND status != 'archiviata' ORDER BY updated_at DESC LIMIT ?";
  return getDb().prepare(sql).all(countryId, limit);
}

function contaOperazioniAttive(countryId) {
  return getDb().prepare("SELECT COUNT(*) AS n FROM operation WHERE country_id = ? AND status != 'archiviata'")
    .get(countryId)?.n || 0;
}

function getOperazione(id) {
  return getDb().prepare('SELECT * FROM operation WHERE id = ?').get(id) || null;
}

function creaOperazione({ countryId, titolo, nota, createdBy }) {
  const ora = Date.now();
  const info = getDb().prepare(`
    INSERT INTO operation (country_id, title, note, status, created_by, updated_by, created_at, updated_at)
    VALUES (?, ?, ?, 'attiva', ?, ?, ?, ?)`)
    .run(countryId, titolo, nota || null, createdBy || null, createdBy || null, ora, ora);
  return getOperazione(info.lastInsertRowid);
}

/** Aggiorna i campi dati e segna chi e quando. Chiamata anche senza campi
 *  quando cambia un PASSO: l'operazione toccata per ultima sale in cima. */
function aggiornaOperazione(id, campi, updatedBy) {
  const chiavi = Object.keys(campi || {});
  const set = chiavi.map((k) => `${k} = ?`).join(', ');
  getDb().prepare(`UPDATE operation SET ${set ? `${set}, ` : ''}updated_by = ?, updated_at = ? WHERE id = ?`)
    .run(...chiavi.map((k) => campi[k]), updatedBy || null, Date.now(), id);
  return getOperazione(id);
}

function eliminaOperazione(id) {
  return getDb().prepare('DELETE FROM operation WHERE id = ?').run(id).changes || 0;
}

function passiDi(operationIds) {
  if (!operationIds.length) return [];
  return getDb().prepare(`SELECT * FROM op_step WHERE operation_id IN (${segnaposti(operationIds.length)})
    ORDER BY at IS NULL, at, id`).all(...operationIds);
}

function frecceDi(operationIds) {
  if (!operationIds.length) return [];
  return getDb().prepare(`SELECT l.from_step, l.to_step FROM op_link l
    JOIN op_step s ON s.id = l.to_step
    WHERE s.operation_id IN (${segnaposti(operationIds.length)})`).all(...operationIds);
}

function contaPassi(operationId) {
  return getDb().prepare('SELECT COUNT(*) AS n FROM op_step WHERE operation_id = ?').get(operationId)?.n || 0;
}

function getPasso(id) {
  return getDb().prepare('SELECT * FROM op_step WHERE id = ?').get(id) || null;
}

const CAMPI_PASSO = ['kind', 'title', 'region_id', 'from_region_id', 'at', 'priority', 'assignee', 'status', 'note', 'battle_id', 'color'];

function creaPasso(operationId, campi, createdBy) {
  const ora = Date.now();
  const valori = CAMPI_PASSO.map((k) => (campi[k] === undefined ? null : campi[k]));
  const info = getDb().prepare(`
    INSERT INTO op_step (operation_id, ${CAMPI_PASSO.join(', ')}, created_by, updated_by, created_at, updated_at)
    VALUES (?, ${segnaposti(CAMPI_PASSO.length)}, ?, ?, ?, ?)`)
    .run(operationId, ...valori, createdBy || null, createdBy || null, ora, ora);
  return getPasso(info.lastInsertRowid);
}

function aggiornaPasso(id, campi, updatedBy) {
  const chiavi = Object.keys(campi || {}).filter((k) => CAMPI_PASSO.includes(k));
  const set = chiavi.map((k) => `${k} = ?`).join(', ');
  getDb().prepare(`UPDATE op_step SET ${set ? `${set}, ` : ''}updated_by = ?, updated_at = ? WHERE id = ?`)
    .run(...chiavi.map((k) => campi[k]), updatedBy || null, Date.now(), id);
  return getPasso(id);
}

function eliminaPasso(id) {
  return getDb().prepare('DELETE FROM op_step WHERE id = ?').run(id).changes || 0;
}

/** Sostituisce le frecce che ENTRANO in un passo. In una transazione: a
 *  metà, il passo resterebbe senza i suoi precedenti. */
function impostaPrecedenti(stepId, fromIds) {
  const d = getDb();
  d.exec('BEGIN');
  try {
    d.prepare('DELETE FROM op_link WHERE to_step = ?').run(stepId);
    const ins = d.prepare('INSERT OR IGNORE INTO op_link (from_step, to_step) VALUES (?, ?)');
    for (const f of fromIds) ins.run(f, stepId);
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

// ---------------------------------------------------------------------------
// ACCORDI
// ---------------------------------------------------------------------------
// Solo lettura e scrittura: chi può cosa lo decide accordi.js.

const CAMPI_ACCORDO = ['kind', 'a_type', 'a_id', 'b_type', 'b_id', 'title', 'body', 'starts_at', 'ends_at',
  'excluded_mus', 'limit_damage', 'limit_side', 'a_extra', 'b_extra', 'scope'];

function listaAccordi({ limit = 500 } = {}) {
  return getDb().prepare('SELECT * FROM accordo ORDER BY starts_at DESC, id DESC LIMIT ?').all(limit);
}

function contaAccordi() {
  return getDb().prepare('SELECT COUNT(*) AS n FROM accordo').get()?.n || 0;
}

function getAccordo(id) {
  return getDb().prepare('SELECT * FROM accordo WHERE id = ?').get(id) || null;
}

function creaAccordo(campi, createdBy) {
  const ora = Date.now();
  const valori = CAMPI_ACCORDO.map((k) => (campi[k] === undefined ? null : campi[k]));
  const info = getDb().prepare(`
    INSERT INTO accordo (${CAMPI_ACCORDO.join(', ')}, created_by, updated_by, created_at, updated_at)
    VALUES (${segnaposti(CAMPI_ACCORDO.length)}, ?, ?, ?, ?)`)
    .run(...valori, createdBy || null, createdBy || null, ora, ora);
  return getAccordo(info.lastInsertRowid);
}

function aggiornaAccordo(id, campi, updatedBy) {
  const chiavi = Object.keys(campi || {}).filter((k) => CAMPI_ACCORDO.includes(k));
  const set = chiavi.map((k) => `${k} = ?`).join(', ');
  getDb().prepare(`UPDATE accordo SET ${set ? `${set}, ` : ''}updated_by = ?, updated_at = ? WHERE id = ?`)
    .run(...chiavi.map((k) => (campi[k] === undefined ? null : campi[k])), updatedBy || null, Date.now(), id);
  return getAccordo(id);
}

function eliminaAccordo(id) {
  return getDb().prepare('DELETE FROM accordo WHERE id = ?').run(id).changes || 0;
}

// ---------------------------------------------------------------------------
// VOTAZIONI
// ---------------------------------------------------------------------------
// Solo lettura e scrittura: chi può cosa, e cosa si vede, lo decide
// votazioni.js. ⚠️ Nessuna funzione qui unisce partecipazione e scheda:
// è il segreto, e deve restare impossibile anche per sbaglio.

const CAMPI_VOTAZIONE = ['country_id', 'title', 'body', 'electorate', 'ballot', 'visibility', 'majority',
  'quorum_pct', 'opens_at', 'closes_at', 'created_by', 'created_war_user', 'created_name'];

function listaVotazioni(countryId, { limit = 300 } = {}) {
  return getDb().prepare('SELECT * FROM votazione WHERE country_id = ? ORDER BY opens_at DESC, id DESC LIMIT ?')
    .all(countryId, limit);
}

function getVotazione(id) {
  return getDb().prepare('SELECT * FROM votazione WHERE id = ?').get(id) || null;
}

/** Le votazioni non ritirate ancora da APRIRE (senza aventi diritto) o da
 *  SIGILLARE: il giro di votazioni.js passa solo su queste. */
function votazioniDaLavorare(ora) {
  return getDb().prepare(`
    SELECT * FROM votazione WHERE withdrawn_at IS NULL AND (
      (eligible_count IS NULL AND opens_at <= ?) OR (sealed_at IS NULL AND closes_at <= ?))`).all(ora, ora);
}

function contaVotazioniAttive(countryId, ora) {
  return getDb().prepare(`SELECT COUNT(*) AS n FROM votazione
    WHERE country_id = ? AND withdrawn_at IS NULL AND closes_at > ?`).get(countryId, ora)?.n || 0;
}

function creaVotazione(campi) {
  const valori = CAMPI_VOTAZIONE.map((k) => (campi[k] === undefined ? null : campi[k]));
  const info = getDb().prepare(`
    INSERT INTO votazione (${CAMPI_VOTAZIONE.join(', ')}, created_at)
    VALUES (${segnaposti(CAMPI_VOTAZIONE.length)}, ?)`).run(...valori, Date.now());
  return getVotazione(info.lastInsertRowid);
}

function ritiraVotazione(id, by) {
  getDb().prepare('UPDATE votazione SET withdrawn_at = ?, withdrawn_by = ? WHERE id = ? AND withdrawn_at IS NULL')
    .run(Date.now(), by || null, id);
  return getVotazione(id);
}

/** Il corpo elettorale e il numero degli aventi diritto, insieme: una
 *  votazione con il numero ma senza le righe direbbe "non sei elettore" a
 *  tutti. `INSERT OR REPLACE` perché un'apertura ripetuta dopo un errore a
 *  metà deve essere innocua. */
function fissaElettori(voteId, elettori, numero, stimato) {
  const d = getDb();
  const ins = d.prepare(`INSERT OR REPLACE INTO votazione_elettore
    (vote_id, war_user_id, name, avatar, role, party_id, party_name) VALUES (?, ?, ?, ?, ?, ?, ?)`);
  d.exec('BEGIN');
  try {
    for (const e of elettori) {
      ins.run(voteId, e.warUserId, e.nome || null, e.avatar || null, e.ruolo || null, e.partito || null, e.partitoNome || null);
    }
    d.prepare('UPDATE votazione SET eligible_count = ?, eligible_estimated = ? WHERE id = ? AND eligible_count IS NULL')
      .run(numero, stimato ? 1 : 0, voteId);
    d.exec('COMMIT');
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

function elettoriDi(voteId) {
  return getDb().prepare('SELECT * FROM votazione_elettore WHERE vote_id = ?').all(voteId);
}

function eElettore(voteId, warUserId) {
  return Boolean(getDb().prepare('SELECT 1 FROM votazione_elettore WHERE vote_id = ? AND war_user_id = ?')
    .get(voteId, warUserId));
}

function haVotato(voteId, warUserId) {
  return Boolean(getDb().prepare('SELECT 1 FROM votazione_partecipazione WHERE vote_id = ? AND war_user_id = ?')
    .get(voteId, warUserId));
}

function contaPartecipanti(voteId) {
  return getDb().prepare('SELECT COUNT(*) AS n FROM votazione_partecipazione WHERE vote_id = ?').get(voteId)?.n || 0;
}

function partecipantiDi(voteId) {
  return getDb().prepare('SELECT war_user_id FROM votazione_partecipazione WHERE vote_id = ?').all(voteId)
    .map((r) => r.war_user_id);
}

/** Il voto palese di una persona: solo per mostrarle cosa ha votato. */
function votoPalese(voteId, warUserId) {
  return getDb().prepare('SELECT choice, note FROM votazione_voto WHERE vote_id = ? AND war_user_id = ?')
    .get(voteId, warUserId) || null;
}

/**
 * Un voto, in una transazione sola: la partecipazione e (palese) il voto
 * con il nome, oppure (segreto) una scheda senza nome. La chiave primaria
 * della partecipazione è ciò che impedisce il doppio voto, anche con due
 * richieste nello stesso istante. Restituisce false se aveva già votato.
 */
function registraVoto(voteId, { warUserId, nome, scelta, nota, segreto }) {
  const d = getDb();
  d.exec('BEGIN');
  try {
    const p = d.prepare('INSERT OR IGNORE INTO votazione_partecipazione (vote_id, war_user_id) VALUES (?, ?)')
      .run(voteId, warUserId);
    if (!p.changes) { d.exec('ROLLBACK'); return false; }
    if (segreto) {
      d.prepare('INSERT INTO votazione_scheda (vote_id, id, choice, note) VALUES (?, ?, ?, ?)')
        .run(voteId, crypto.randomBytes(16).toString('hex'), scelta, nota || null);
    } else {
      d.prepare(`INSERT INTO votazione_voto (vote_id, war_user_id, name, choice, note, voted_at)
        VALUES (?, ?, ?, ?, ?, ?)`).run(voteId, warUserId, nome || null, scelta, nota || null, Date.now());
    }
    d.exec('COMMIT');
    return true;
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

/** Le votazioni aperte (fotografate) con almeno un avviso Discord ancora da
 *  mandare. Ogni avviso si segna anche quando la nazione non ha un canale:
 *  altrimenti questa lista crescerebbe per sempre. */
function votazioniDaAvvisare() {
  return getDb().prepare(`SELECT * FROM votazione WHERE withdrawn_at IS NULL AND eligible_count IS NOT NULL
    AND (notified_open = 0 OR notified_count = 0 OR notified_result = 0)`).all();
}

const AVVISI = new Set(['notified_open', 'notified_count', 'notified_result']);

/** Segna un avviso come mandato. Restituisce false se lo era già: due giri
 *  sovrapposti non lo mandano due volte. */
function segnaAvviso(voteId, colonna) {
  if (!AVVISI.has(colonna)) throw new Error('avviso sconosciuto');
  return getDb().prepare(`UPDATE votazione SET ${colonna} = 1 WHERE id = ? AND ${colonna} = 0`).run(voteId).changes > 0;
}

/** Chiusura anticipata: urne chiuse adesso, scrutinio a `countAt`. Solo su
 *  una votazione ancora aperta (non sigillata, non ritirata). */
function chiudiOra(voteId, closesAt, countAt) {
  return getDb().prepare(`UPDATE votazione SET closes_at = ?, count_at = ?
    WHERE id = ? AND sealed_at IS NULL AND withdrawn_at IS NULL AND closes_at > ?`)
    .run(closesAt, countAt, voteId, closesAt).changes > 0;
}

/** Cancella una votazione e, a cascata, elettori, partecipazioni, voti e
 *  schede. Chi può farlo lo decide votazioni.js (solo l'amministratore). */
function eliminaVotazione(voteId) {
  return getDb().prepare('DELETE FROM votazione WHERE id = ?').run(voteId).changes || 0;
}

/** Le schede (segrete) o i voti (palesi) di una votazione, per il sigillo. */
function schedeDi(voteId) {
  return getDb().prepare('SELECT choice, note FROM votazione_scheda WHERE vote_id = ?').all(voteId);
}

function votiPalesiDi(voteId) {
  return getDb().prepare('SELECT war_user_id, name, choice, note FROM votazione_voto WHERE vote_id = ?').all(voteId);
}

/** Il sigillo: esito scritto e (segreto) schede cancellate, insieme. Da qui
 *  la votazione non cambia più. `sealed_at IS NULL` nel WHERE: due giri
 *  sovrapposti non sigillano due volte con due rimescolamenti diversi. */
function sigillaVotazione(voteId, risultato) {
  const d = getDb();
  d.exec('BEGIN');
  try {
    const u = d.prepare('UPDATE votazione SET result = ?, sealed_at = ? WHERE id = ? AND sealed_at IS NULL')
      .run(JSON.stringify(risultato), Date.now(), voteId);
    if (u.changes) d.prepare('DELETE FROM votazione_scheda WHERE vote_id = ?').run(voteId);
    d.exec('COMMIT');
    return Boolean(u.changes);
  } catch (err) {
    d.exec('ROLLBACK');
    throw err;
  }
}

function dbStatus() {
  const one = (sql) => {
    try { return getDb().prepare(sql).get()?.n ?? 0; } catch { return null; }
  };
  return {
    file: path.join(DATA_DIR, 'plus.sqlite'),
    accounts: one('SELECT COUNT(*) AS n FROM account'),
    verificati: one('SELECT COUNT(*) AS n FROM account WHERE war_user_id IS NOT NULL'),
    admin: one('SELECT COUNT(*) AS n FROM account WHERE is_admin = 1'),
    deroghe: one('SELECT COUNT(*) AS n FROM role_override'),
    verificheInCorso: one(`SELECT COUNT(*) AS n FROM verify_claim WHERE expires_at > ${Date.now()}`),
    prenotazioni: one('SELECT COUNT(*) AS n FROM request'),
    inAttesa: one("SELECT COUNT(*) AS n FROM request WHERE status = 'pending'"),
    webhook: one('SELECT COUNT(*) AS n FROM webhook'),
    canaliBot: one('SELECT COUNT(*) AS n FROM bot_channel'),
    sceltaTag: one('SELECT COUNT(*) AS n FROM tag_scelta'),
    boardBot: one('SELECT COUNT(*) AS n FROM bot_board'),
    eventiBot: one('SELECT COUNT(*) AS n FROM bot_event'),
    sessioniAttive: one(`SELECT COUNT(*) AS n FROM session WHERE expires_at > ${Date.now()}`),
    // Niente COUNT sull'intera wealth_snapshot: 6-8 s di processo fermo a
    // ogni /health (vedi slotRicchezza). Il totale delle righe non serve a
    // niente che la dimensione del file non dica già.
    ...(() => {
      try {
        const slots = slotRicchezza();
        return {
          momentiRicchezza: slots.length,
          giorniRicchezza: new Set(slots.map((x) => x.slice(0, 10))).size,
          righeUltimoScattoRicchezza: slots.length ? righeScattoRicchezza(slots[slots.length - 1]) : 0,
        };
      } catch { return { momentiRicchezza: null, giorniRicchezza: null, righeUltimoScattoRicchezza: null }; }
    })(),
    costruzioniSorvegliate: one('SELECT COUNT(*) AS n FROM border_state'),
    eventiConfini: one('SELECT COUNT(*) AS n FROM border_event'),
    accessiNazione: one('SELECT COUNT(*) AS n FROM nation_access'),
    fotografieNazioni: one('SELECT COUNT(*) AS n FROM nation_snapshot'),
    operazioni: one('SELECT COUNT(*) AS n FROM operation'),
    passiOperazioni: one('SELECT COUNT(*) AS n FROM op_step'),
    accordi: one('SELECT COUNT(*) AS n FROM accordo'),
    votazioni: one('SELECT COUNT(*) AS n FROM votazione'),
  };
}

module.exports = {
  initDb, getDb, DATA_DIR,
  upsertDiscordAccount, getAccountById, deleteAccount, listAccounts,
  setWarIdentity, findAccountByWarUserId, findAccountByDiscordId,
  getBotChannel, setBotChannel, deleteBotChannel, setBotAperto, sportelloAperto, limitiSportello, getBoard, elencoBoard, boardPerRichiesta, boardPerAvviso, setBoard, setBoardAperto, setBoardLimiti, deleteBoard, registraEventoBot, eventiBotDopo, ultimoEventoBotId,
  getClaim, setClaim, deleteClaim, purgeExpiredClaims,
  syncAdminsFromEnv, setAdmin,
  setRoleOverride, removeRoleOverride, listRoleOverrides,
  creaRichiesta, getRichiesta, listaRichieste, aggiornaRichiesta,
  getWebhook, setWebhook, deleteWebhook,
  createSession, accountFromToken, destroySession, purgeExpiredSessions,
  salvaScattoRicchezza, salvaScattoRicchezzaSeMancante, scattiRicchezzaDisponibili, scattiRicchezza, slotRicchezza, righeScattoRicchezza,
  ultimoScattoMu, potaScattiRicchezza,
  deltaRicchezzaPerMu, totaliRicchezzaPerMu,
  storicoRicchezzaGiocatore, posizioneRicchezza,
  leggiStatoConfini, salvaStatoConfini, registraEventiConfini, eventiConfini,
  potaEventiConfini, inizioSorveglianzaConfini,
  accessiNazione, haAccessoNazione, aggiungiAccessoNazione, togliAccessoNazione,
  listaOperazioni, contaOperazioniAttive, getOperazione, creaOperazione, aggiornaOperazione, eliminaOperazione,
  passiDi, frecceDi, contaPassi, getPasso, creaPasso, aggiornaPasso, eliminaPasso, impostaPrecedenti,
  listaAccordi, contaAccordi, getAccordo, creaAccordo, aggiornaAccordo, eliminaAccordo,
  listaVotazioni, getVotazione, votazioniDaLavorare, contaVotazioniAttive, creaVotazione, ritiraVotazione,
  fissaElettori, elettoriDi, eElettore, haVotato, contaPartecipanti, partecipantiDi, votoPalese,
  registraVoto, schedeDi, votiPalesiDi, sigillaVotazione, votazioniDaAvvisare, segnaAvviso,
  chiudiOra, eliminaVotazione,
  salvaIstantanea, istantaneaVicina, istantaneaPiuVecchia, potaIstantanee,
  audit, dbStatus,
};
