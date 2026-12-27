/* ═══════════════════════════════════════════════════════════════════════
   AREA RISERVATA — processo API
   -----------------------------------------------------------------------
   Processo SEPARATO dal cache-server, e non per capriccio:

     · Il cache-server legge dati pubblici e li serve a tutti con
       origin:'*'. Questo scrive, è autenticato e custodisce un segreto.
       Due modelli di minaccia diversi non stanno bene nello stesso
       processo con la stessa politica CORS.
     · Il cache-server ha i poller: un restart interrompe il polling e
       perde il tempismo dei giri. Questo si riavvia ad ogni modifica,
       decine di volte al giorno mentre si sviluppa. Tenerli insieme
       significherebbe pagare l'uno per l'altro.
     · Esistono DUE istanze di questo processo (live e dev) con database
       separati, mentre di cache-server ce n'è uno solo che serve entrambi
       i deploy. Una prenotazione di prova di un tester non deve comparire
       ai ministri veri; una cache di dati pubblici invece si condivide
       senza pensarci.

   Porte: 3002 (live) e 3003 (dev), entrambe in ascolto SOLO su 127.0.0.1 —
   fuori ci arriva nginx, e le porte non vanno aperte nel firewall.

   ── AMBIENTE ATTESO (pm2) ──────────────────────────────────────────────
     WP_ENV                 'live' | 'dev'
     PORT                   3002 | 3003
     DATA_DIR               ./data | ./data-dev
     DISCORD_CLIENT_SECRET  il segreto dell'applicazione corrispondente
     SESSION_SECRET         stringa casuale lunga, diversa fra i due
     PUBLIC_BASE            URL pubblico di questo server, senza barra finale
     ALLOWED_ORIGINS        elenco separato da virgole
   Gli Application ID di Discord NON stanno qui: sono pubblici e vivono in
   auth.js. /health dichiara se il segreto c'è, mai il suo valore — stessa
   convenzione di trpcProxy.apiKey nel cache-server.
   ═══════════════════════════════════════════════════════════════════════ */

const express = require('express');
const cors = require('cors');

const {
  initDb, purgeExpiredSessions, purgeExpiredClaims, dbStatus, syncAdminsFromEnv, accountFromToken,
  DATA_DIR,
} = require('./db');
const { buildAuthRouter, bearer, publicAccount } = require('./auth');
const { buildVerifyRouter } = require('./verify');
const { buildRolesRouter } = require('./roles');
const { buildRequestsRouter } = require('./requests');
const { buildPolicyRouter } = require('./policy');
const { buildBotRouter } = require('./bot');
const { statoBot } = require('./notify');
const { buildWealthRouter, buildWealthPublicRouter, initWealth, statoRicchezza } = require('./wealth');
const { initWatcher, statoWatcher } = require('./watcher');
// La mia nazione: quadro, confini sorvegliati, nemici. Vedi nazione.js.
const { buildNazioneRouter } = require('./nazione');
// La lavagna delle operazioni della nazione. Vedi operazioni.js.
const { buildOperazioniRouter } = require('./operazioni');
const { buildRisorseRouter } = require('./risorse');
// L'archivio dei patti di non belligeranza. Vedi accordi.js.
const { buildAccordiRouter } = require('./accordi');
// Le votazioni del congresso e i referendum. Vedi votazioni.js.
const { buildVotazioniRouter, initVotazioni, statoVotazioni } = require('./votazioni');
// I giornali: redazioni e bozze condivise. Vedi giornali.js.
const { buildGiornaliRouter } = require('./giornali');
const { initConfini, statoConfini } = require('./confini');
const { buildTagRouter } = require('./tag');
// Le fotografie orarie per le frecce "rispetto a 24 ore fa" della scheda.
const { initIstantanee, statoIstantanee } = require('./istantanee');
const { risolviIdentita, bloccaScrittureSottoLente } = require('./identity');
// A quali nazioni e' aperta l'area riservata. Si SOMMA ai permessi di
// ruolo, non li sostituisce: vedi il blocco in testa a nazioni.js.
const {
  costruisciFiltroNazione, nazioniAmmesse, etichette: etichetteNazioni, alleanzaAmmessa, initNazioni,
} = require('./nazioni');

const WP_ENV = process.env.WP_ENV === 'live' ? 'live' : 'dev';
const PORT = Number(process.env.PORT) || (WP_ENV === 'live' ? 3002 : 3003);
const PUBLIC_BASE = (process.env.PUBLIC_BASE || '').replace(/\/+$/, '');
const CLIENT_SECRET = process.env.DISCORD_CLIENT_SECRET || '';

// Il file ecosystem nasce con un segnaposto al posto del secret, che va
// sostituito a mano sul VPS. Senza questo controllo /health direbbe
// "caricato" anche col segnaposto dentro — cioè esattamente la risposta
// sbagliata alla domanda "l'ho già configurato?".
const PLACEHOLDER = /^METTI-QUI/i;
const secretStato = !CLIENT_SECRET ? 'MANCANTE'
  : PLACEHOLDER.test(CLIENT_SECRET) ? 'SEGNAPOSTO (sostituiscilo in ecosystem.config.js)'
  : 'caricato';
const secretUsabile = CLIENT_SECRET && !PLACEHOLDER.test(CLIENT_SECRET);

// Senza SESSION_SECRET si genera una chiave casuale all'avvio: il server
// parte e si può provare, ma ogni restart invalida tutte le sessioni. È un
// degrado rumoroso di proposito — /health lo dichiara, così non capita di
// scoprirlo fra sei mesi da un "mi deslogga in continuazione".
const SESSION_SECRET = process.env.SESSION_SECRET
  || require('crypto').randomBytes(32).toString('hex');

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);

// Amministratori del tool, per id Discord. Stanno nell'AMBIENTE e vengono
// riapplicati a ogni avvio: se una query sbagliata azzerasse la colonna
// is_admin, un riavvio rimette in piedi l'amministratore invece di lasciare
// il tool chiuso a chiave con la chiave dentro. Altri admin si nominano poi
// normalmente e quelli vivono nel database.
const ADMIN_DISCORD_IDS = (process.env.ADMIN_DISCORD_IDS || '')
  .split(',').map((s) => s.trim()).filter(Boolean);

const app = express();
app.disable('x-powered-by');

// ---------------------------------------------------------------------------
// CORS: allowlist, non '*'
// ---------------------------------------------------------------------------
// Il cache-server sta a origin:'*' e per dati pubblici in sola lettura va
// bene. Qui no: le richieste portano un Bearer e cambiano stato. L'elenco è
// corto e conosciuto (live, dev, localhost) — non c'è motivo di essere larghi.
app.use(cors({
  origin(origin, cb) {
    // Richieste senza Origin (curl, un health check, un redirect del browser)
    // non sono cross-origin e non hanno niente da autorizzare.
    if (!origin) return cb(null, true);
    cb(null, ALLOWED_ORIGINS.includes(origin.replace(/\/+$/, '')));
  },
  allowedHeaders: ['Content-Type', 'Authorization'],
  maxAge: 86400,
}));

// Le bozze degli articoli superano i 32 KB (il 99° percentile di quelli usciti nel
// gioco è 38 KB, il più lungo 157): solo lì il tetto è più alto. Va PRIMA di
// quello generale, che altrimenti le rifiuta lui.
app.use('/giornali', express.json({ limit: '700kb' }));
app.use(express.json({ limit: '32kb' }));

// ---------------------------------------------------------------------------
// CHI SEI, E PUOI FARLO?
// ---------------------------------------------------------------------------
// Due sbarramenti soli, applicati per rotta. Il client riceve `admin` in
// /auth/me e lo usa per decidere COSA DISEGNARE; il permesso vero si
// controlla sempre qui, ad ogni chiamata — un bottone nascosto non e' un
// permesso negato.
function requireAuth(req, res, next) {
  const account = accountFromToken(bearer(req));
  if (!account) return res.status(401).json({ error: 'non_autenticato' });
  req.account = account;
  // Le rotte restituiscono account ripuliti passando da qui, cosi' la
  // forma esposta al client resta definita in un posto solo (auth.js).
  req.publicAccount = publicAccount;
  next();
}

function requireAdmin(req, res, next) {
  if (!req.account?.is_admin) return res.status(403).json({ error: 'non_autorizzato' });
  next();
}

// La lista permessi ha bisogno delle capacita' come le prenotazioni: si
// passa la stessa funzione invece di ricalcolarle in due modi diversi.
const { calcolaEffettivi } = require('./roles');
const capacitaDi = async (account) => (await calcolaEffettivi(account, {})).capacita;
const derivatiDi = async (account) => (await calcolaEffettivi(account, {})).derivati;

// Il filtro nazione. Montato sulle tre rotte che servono le SEZIONI, non
// su quelle che servono a entrare: /auth e /verify restano aperte perche'
// la nazione si sa solo dopo che uno ha collegato l'account di gioco, e
// filtrarle chiuderebbe la porta in faccia proprio a chi ha diritto di
// entrare. /roles resta aperta perche' e' da li' che il client scopre di
// non essere abilitato e lo scrive, invece di mostrare una pagina rotta.
const filtroNazione = costruisciFiltroNazione(derivatiDi);

// ⚠️ I CONTRATTI non passano dal filtro nazione (richiesta del 2026-11-18). Chi puo' chiedere
// o approvare lo decidono gia' due cose piu' precise: il RUOLO di gioco (comandi l'unita',
// governi la nazione) e la LISTA PERMESSI della nazione che paga (policy.js: alleanza +
// aggiunte - esclusioni). Chiedere anche "sei cittadino di P.A.S.T.A." fermava a monte le
// unita' di nazioni ammesse da una lista: la lista diceva si' e il filtro no, senza motivo.
const passaSempre = (req, res, next) => next();

app.use('/verify', buildVerifyRouter({ requireAuth, requireAdmin }));
app.use('/roles', buildRolesRouter({ requireAuth, requireAdmin }));
app.use('/requests', buildRequestsRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione: passaSempre }));
app.use('/tag', buildTagRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, capacitaDi }));   // chi si tagga per i contratti: niente filtro nazione, come loro
app.use('/policy', buildPolicyRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, capacitaDi, filtroNazione: passaSempre }));

// Il bilancio delle unita' usa le STESSE capacita' delle prenotazioni: chi
// puo' chiedere un contratto per un'unita' e' chi la comanda, ed e' la
// stessa persona che ha diritto di sapere quanto le sta costando la
// guerra. Un secondo elenco di permessi qui sarebbe un secondo elenco da
// tenere allineato.
app.use('/wealth', buildWealthRouter({ requireAuth, capacitaDi, filtroNazione }));

// Lo storico ricchezza di un giocatore: PUBBLICO e in sola lettura (la
// classifica è pubblica nel gioco). Lo chiede il cache-server sulla
// loopback per servirlo come /player-wealth — vedi il blocco in wealth.js.
app.use('/pubblico/ricchezza', buildWealthPublicRouter());

// Quello che un CITTADINO può vedere della sua nazione: nessun potere di
// gioco richiesto, solo il filtro nazione. È la parte dell'area che non
// dipende dall'avere una carica.
app.use('/nazione', buildNazioneRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione }));

// I piani della nazione: li vede chi vede la nazione, li scrive il governo
// (gli stati dei passi, chiunque li veda). Vedi operazioni.js.
app.use('/operazioni', buildOperazioniRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione }));

// Ricchezza e riserve dei cittadini di ogni nazione: solo i governi delle
// nazioni ammesse (piu' gli amministratori). Vedi risorse.js.
app.use('/risorse', buildRisorseRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente, filtroNazione, capacitaDi }));

// Gli accordi (patti di non belligeranza): archivio PUBBLICO in lettura,
// lo scrive il governo di una delle nazioni coinvolte. Niente filtro
// nazione: un patto ha due parti, e la controparte deve poterlo scrivere
// quanto noi. Vedi accordi.js.
app.use('/accordi', buildAccordiRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente }));

// Le votazioni: l'archivio di una nazione si legge senza login (il testo e
// l'esito secondo la visibilità scelta), vota chi è nel corpo elettorale.
// Niente filtro nazione: è Political, aperto a ogni nazione. Vedi votazioni.js.
app.use('/votazioni', buildVotazioniRouter({ requireAuth, risolviIdentita, bloccaScrittureSottoLente }));

// I giornali: l'edicola si legge senza login, le bozze solo chi ne fa parte.
// Niente filtro nazione: una redazione può essere di nazioni diverse.
app.use('/giornali', buildGiornaliRouter({ requireAuth }));

// Il bot Discord dei contratti (gira su un altro VPS): ritira gli avvisi e
// chiede di approvare/aprire/creare per conto di chi preme un bottone.
// Server-a-server, col segreto BOT_TOKEN: niente sessione, niente CORS.
// Senza BOT_TOKEN tutte le rotte rispondono 503. Vedi bot.js.
app.use('/bot', buildBotRouter());

app.use('/auth', buildAuthRouter({
  env: WP_ENV,
  publicBase: PUBLIC_BASE,
  clientSecret: secretUsabile ? CLIENT_SECRET : '',
  sessionSecret: SESSION_SECRET,
  allowedOrigins: ALLOWED_ORIGINS,
}));

// ---------------------------------------------------------------------------
// /health
// ---------------------------------------------------------------------------
// Prima verifica dopo ogni deploy. Dice cosa MANCA senza mai stampare un
// valore: dopo un redeploy che perde una env var il sintomo altrimenti è
// "il login non funziona" e si perde un'ora a cercarlo nel posto sbagliato.
app.get('/health', (req, res) => res.json({
  status: 'ok',
  env: WP_ENV,
  now: Date.now(),
  discord: {
    clientSecret: secretStato,
    redirectUri: PUBLIC_BASE ? `${PUBLIC_BASE}/auth/discord/callback` : 'PUBLIC_BASE MANCANTE',
  },
  sessionSecret: process.env.SESSION_SECRET ? 'caricato' : 'EFFIMERO (le sessioni cadono ad ogni restart)',
  allowedOrigins: ALLOWED_ORIGINS,
  // Quanti ne sono dichiarati, non CHI: un id Discord e' un dato personale
  // e /health e' una rotta pubblica.
  adminDaAmbiente: ADMIN_DISCORD_IDS.length,
  // Quanti controlli sulle aste sono in attesa. Dopo un restart dice a
  // colpo d'occhio se la coda è stata ripresa da disco o persa.
  watcher: statoWatcher(),
  // Il bot Discord dei contratti: token caricato? e quando ha chiesto per
  // l'ultima volta? `vivo: false` = gli avvisi stanno andando ai webhook.
  bot: { token: process.env.BOT_TOKEN ? 'caricato' : 'MANCANTE (bot disattivato)', ...statoBot() },
  // Da quando in qua l'archivio ricchezza guarda. E' la prima cosa da
  // controllare dopo il deploy: la serie completa arriva dopo otto giorni
  // di scatti, e prima di allora la vista mostra meno colonne DI PROPOSITO.
  ricchezza: statoRicchezza(),
  // La sorveglianza dei confini: quando ha guardato l'ultima volta, quante
  // regioni ha letto in diretta su quante attese, e da quando esiste la
  // storia. `regioni` molto sotto `attese` = api6 che non risponde.
  confini: statoConfini(),
  istantanee: statoIstantanee(),
  // Il giro che apre (fotografa il congresso) e sigilla le votazioni.
  // `errore` che resta = il gioco non risponde all'apertura di una votazione.
  votazioni: statoVotazioni(),
  // A quali nazioni e' aperta l'area riservata adesso: i membri
  // dell'alleanza (piu' gli extra di WP_NAZIONI_AMMESSE). `lettaIl` null a
  // lungo = la rilettura non riesce e vale ancora la lista di partenza.
  alleanzaAmmessa: alleanzaAmmessa(),
  nazioniAmmesse: etichetteNazioni(),
  db: dbStatus(),
}));

app.use((req, res) => res.status(404).json({ error: 'rotta_sconosciuta', path: req.path }));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  // Corpo oltre il tetto di express.json: non è un guasto, e l'editor lo sa spiegare.
  if (err.type === 'entity.too.large') return res.status(413).json({ error: 'testo_troppo_lungo' });
  console.error('[plusApi] errore non gestito:', err.message);
  res.status(500).json({ error: 'errore_server' });
});

// ---------------------------------------------------------------------------
// Avvio
// ---------------------------------------------------------------------------
initDb();

// Il sorvegliante rilegge da disco i controlli lasciati a meta': un
// restart a finestra aperta altrimenti li perderebbe in silenzio, e le
// righe resterebbero "non ancora verificata" per sempre.
initWatcher({ dataDir: DATA_DIR });

// Lo scatto giornaliero della ricchezza. Parte subito se l'archivio e'
// vuoto (vedi scattoDovuto in wealth.js): il primo giorno di un tool che
// non ha ancora niente da mostrare non deve essere anche un giorno di
// attesa in piu'.
initWealth();

// La sorveglianza dei confini: ogni dieci minuti, anche quando nessuno ha
// la pagina aperta — un avviso che arriva solo a chi guarda arriva tardi.
// Prima dei giri che leggono la lista (confini, istantanee): la tiene
// allineata ai membri dell'alleanza. Vedi server/plusApi/nazioni.js.
initNazioni();
initConfini();
initIstantanee();
// Apre e sigilla le votazioni allo scadere, anche se nessuno le guarda.
initVotazioni();

const promossi = syncAdminsFromEnv(ADMIN_DISCORD_IDS);
if (promossi) console.log(`[plusApi] ${promossi} account promossi ad admin da ADMIN_DISCORD_IDS`);

// Le sessioni scadute si cancellano da sole quando qualcuno prova a usarle;
// questo giro serve alle altre, quelle di chi non torna più. Un'ora è
// abbondante per una tabella che cresce di poche righe al giorno.
setInterval(() => {
  const n = purgeExpiredSessions();
  if (n) console.log(`[plusApi] ${n} sessioni scadute rimosse`);
  // Le richieste di verifica scadute si intercettano gia' quando qualcuno
  // ci ritorna sopra; questo giro serve a quelle abbandonate.
  const c = purgeExpiredClaims();
  if (c) console.log(`[plusApi] ${c} richieste di verifica scadute rimosse`);
}, 3600_000).unref();

app.listen(PORT, '127.0.0.1', () => {
  console.log(`[plusApi] area riservata (${WP_ENV}) in ascolto su http://127.0.0.1:${PORT}`);
  if (!secretUsabile) console.warn(`[plusApi] ATTENZIONE: DISCORD_CLIENT_SECRET ${secretStato}, il login non funzionerà`);
  if (!PUBLIC_BASE) console.warn('[plusApi] ATTENZIONE: PUBLIC_BASE manca, il redirect_uri sarà sbagliato');
  if (!ALLOWED_ORIGINS.length) console.warn('[plusApi] ATTENZIONE: ALLOWED_ORIGINS vuoto, nessun origin potrà partire');
});
