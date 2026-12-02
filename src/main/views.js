const { app, WebContentsView, dialog, screen, shell, session: electronSession } = require('electron');
const path = require('path');
const store = require('./store');
const { t } = require('./i18n');
const extensions = require('./extensions');
const { isExternalUrl, isUsableFavicon, searchUrl } = require('./urls');
const { uaFor } = require('./ua');
const favicon = require('./favicon');
const startpage = require('./startpage');
const adblock = require('./adblock');
const downloads = require('./downloads');
const menucontextuel = require('./menucontextuel');
const partageecran = require('./partageecran');
const { creerCadre } = require('./cadre');

// Le cadre du shell entoure la page : ses coins s'arrondissent pour qu'elle y
// paraisse posée, comme une carte. Pas en plein écran ni dans la fenêtre vidéo.
const RAYON = 10;

// La transition du raccourci « précédent » : l'ancienne page recule et s'efface
// pendant que la nouvelle monte. Même durée que l'animation du shell (`recule`).
const FONDU_MS = 380;

// Domaines d'authentification qui exigent une vraie popup : on les ouvre dans
// une fenêtre enfant partageant la session, sinon le SSO casse.
const AUTH_HOSTS = [
  'accounts.google.com',
  'login.microsoftonline.com',
  'login.live.com',
  'okta.com',
  'auth0.com',
  'signin.aws.amazon.com',
  'login.salesforce.com',
  'github.com',
  'slack.com'
];

// Le navigateur neutre n'appartient à aucun compte : sa session est à part,
// et n'hérite donc d'aucun cookie client. C'est tout l'intérêt du mode.
const BROWSER_ACCOUNT = '__browser__';
const BROWSER_PARTITION = 'persist:browser';

// La partition est portée par le compte : les comptes migrés depuis l'ancien
// modèle gardent la leur, sinon leurs cookies deviendraient inaccessibles.
const partitionFor = (accountId) => {
  if (accountId === BROWSER_ACCOUNT) return BROWSER_PARTITION;
  const account = store.getAccount(accountId);
  return (account && account.partition) || `persist:account-${accountId}`;
};

// La fenêtre enfant hérite déjà de la session de l'ouvreur : ne rien préciser
// ici, ni `session` ni `partition`, sous peine de la déplacer hors du
// cloisonnement par compte. On ne redit que les garde-fous.
const popupOptions = ({ width, height }) => ({
  width,
  height,
  autoHideMenuBar: true,
  webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
});

// Comparaison sur le hostname parsé, jamais sur la chaîne complète : un
// `url.includes('accounts.google.com')` laisserait passer
// `https://piege.example/?x=accounts.google.com`, qui hériterait alors de la
// session du compte dans une fenêtre applicative.
function isAuthUrl(rawUrl) {
  try {
    const { protocol, hostname } = new URL(rawUrl);
    if (protocol !== 'https:') return false;
    return AUTH_HOSTS.some((host) => hostname === host || hostname.endsWith(`.${host}`));
  } catch {
    return false;
  }
}

// Accordées sans question : sans effet sur la vie privée et nécessaires aux
// webapps métier (Teams, Slack).
// Combien de temps un titre sans compteur doit tenir avant qu'on éteigne la
// pastille. Plus long que le clignotement des messageries, assez court pour
// qu'un fil lu ne reste pas marqué.
const DELAI_BAISSE_BADGE = 3000;

// Le calme qu'on attend avant de consigner une page dans l'historique.
// Une frappe le repousse.
const DELAI_HISTORIQUE = 1500;

const AUTO_PERMISSIONS = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen', 'pointerLock']);

// Caméra, micro et partage d'écran : jamais en silence, on demande à chaque
// nouvelle origine.
const CONFIRMED_PERMISSIONS = new Set(['media', 'display-capture', 'clipboard-read']);

// Lus au moment de la question, pour suivre la langue choisie.
const PERMISSION_LABELS = {
  media: 'utiliser votre caméra et votre microphone',
  'display-capture': 'partager votre écran',
  'clipboard-read': 'lire le contenu de votre presse-papiers'
};

class ViewManager {
  constructor() {
    this.window = null;
    this.views = new Map(); // serviceId -> WebContentsView
    this.sessions = new Map(); // accountId -> { session, ready }
    this._current = null;
    this.currentId = null;
    // Afficher une vue attend sa session, longue au démarrage (extensions) :
    // un clic arrivé entre-temps doit l'emporter. Chaque demande prend un
    // numéro, et seule la dernière a le droit de poser sa vue.
    this.demande = 0;
    this.bounds = { x: 0, y: 0, width: 0, height: 0 };
    // Une WebContentsView est une vue native : elle se peint TOUJOURS au-dessus
    // du HTML du shell. Une modale React serait donc invisible derrière la page.
    // On masque la vue tant qu'un calque du shell est ouvert.
    this.overlay = false;
    // Une vidéo passée en plein écran doit occuper l'écran, pas la place que le
    // shell lui laisse. Retient la vue qui le demande, le temps de lui donner
    // toute la place.
    this.pleinEcran = null;
    // Dernier passage au premier plan, par service : sert à endormir ceux
    // qu'on ne consulte plus.
    this.lastActiveAt = new Map();
    // Services qui pilotent leur pastille par l'API standard. Pour ceux-là on
    // cesse de lire le titre : les deux sources se contrediraient, et le titre
    // remettrait le compteur à zéro à chaque changement de page.
    this.pastilleParApi = new Set();
    // Retombées de pastille en attente. Les messageries font clignoter leur
    // titre pour attirer l'œil : lu tel quel, le compteur s'allumait et
    // s'éteignait au même rythme.
    this.baisseBadge = new Map();
    // La vue partie dans la fenêtre vidéo. Elle n'appartient plus à la fenêtre
    // principale : ni le balayage de mise en veille ni l'affichage d'un autre
    // service ne doivent la lui reprendre.
    this.sortieVideo = null;
    this.ramenerVideo = null;
    // Vues dont la page montre une vidéo : le mode vidéo n'a de sens que pour
    // celles-là, on n'encombre pas la barre pour les autres.
    this.avecMedia = new Set();
    // L'écran partagé : deux services côte à côte. `current` reste la vue
    // ACTIVE — celle où l'on a cliqué en dernier —, si bien que la barre
    // d'adresse, les boutons de navigation, le zoom ou Trame la suivent sans
    // rien savoir du partage. L'autre côté est simplement affiché à sa place.
    this.split = null; // { ids: { gauche, droite }, actif: 'gauche' | 'droite' }
    // Les deux zones mesurées par le shell, sous l'en-tête de chaque côté.
    this.boundsCotes = null;
    this.sleepTimer = null;
    // Dernière image de chaque page quittée, pour l'aperçu au survol du
    // panneau. Gardée après la mise en veille : c'est justement là qu'elle sert.
    this.apercus = new Map(); // id -> data URL JPEG
    this.onEvent = () => {};
    this.cadre = creerCadre({
      courante: () => this.current,
      actif: () => store.load().cadreCouleur,
      emettre: (couleur) => this.onEvent('cadre-couleur', { couleur })
    });
  }

  /**
   * Retient l'image d'une page qu'on s'apprête à masquer.
   *
   * Lancée AVANT de masquer la vue, et sans l'attendre : une vue masquée ne se
   * capture plus — `capturePage` ne répond jamais, même avec `stayHidden`
   * (mesuré, Electron 41) —, alors qu'une capture demandée juste avant revient
   * en une quinzaine de millisecondes avec la page telle qu'on l'a quittée.
   */
  retenirApercu(id, vue) {
    if (!id || !vue || vue.webContents.isDestroyed() || !store.load().apercus) return;
    vue.webContents
      .capturePage()
      .then((image) => {
        if (image.isEmpty()) return;
        const petite = image.resize({ width: 480, quality: 'good' });
        this.apercus.delete(id);
        this.apercus.set(id, `data:image/jpeg;base64,${petite.toJPEG(72).toString('base64')}`);
        // Une quarantaine d'images, autour d'un mégaoctet : la plus ancienne part.
        if (this.apercus.size > 40) this.apercus.delete(this.apercus.keys().next().value);
      })
      .catch(() => {});
  }

  /**
   * Le raccourci « précédent » joue une transition : passer d'un service à
   * l'autre en un éclair paraissait brutal. La bascule passe par le shell,
   * d'où cette demande datée, consommée par le `show` qui suit.
   */
  fonduAttendu() {
    const attendu = Date.now() - this.fonduDemande < 1000;
    this.fonduDemande = 0;
    return attendu;
  }

  /**
   * Pose l'image de la page qu'on quitte dans le shell, sous la vue, avant de
   * la masquer : c'est elle qui recule pendant que la nouvelle page monte. Une
   * vue native ne s'anime pas, son image si. Rien ne part si la capture ou le
   * shell traînent : mieux vaut un fondu simple qu'une bascule retardée.
   */
  async poserDepart(vue) {
    if (!this.transition || !vue || vue.webContents.isDestroyed()) return;
    try {
      const prise = await Promise.race([vue.webContents.capturePage(), new Promise((r) => setTimeout(r, 120))]);
      if (!prise || prise.isEmpty()) return;
      const { width } = vue.getBounds();
      const image = `data:image/jpeg;base64,${prise.resize({ width, quality: 'good' }).toJPEG(80).toString('base64')}`;
      await this.transition(image);
    } catch {
      // Page en cours de destruction : la nouvelle arrive en fondu seule.
    }
  }

  /**
   * La page monte en opacité et se pose (léger zoom vers sa taille, un fondu
   * seul passait inaperçu) sur un fond de vue transparent : dessous, on voit
   * l'image de l'ancienne page qui recule, ou à défaut la couleur du cadre,
   * jamais du blanc. Lancé avant d'afficher la vue, sans l'attendre plus de 60 ms.
   *
   * Une page qui sort de l'état masqué cale au début : mesuré sur Discord, 117 puis
   * 56 ms sans image. Partie tout de suite, l'animation sautait son premier tiers.
   * La page reste donc invisible jusqu'à sa deuxième image peinte, et ce n'est
   * qu'alors que les deux animations démarrent ensemble (`transitionPartie`).
   */
  async fondre(vue) {
    const wc = vue.webContents;
    if (wc.isDestroyed()) return;
    vue.setBackgroundColor('#00000000');
    const partir = this.transitionPartie?.() ?? (() => {});
    // Préparée et attendue avant d'afficher la vue : sans la retenue d'opacité,
    // la page se montrerait pleine une image avant de commencer à monter.
    const preparer = wc
      .executeJavaScript(
        `window.__hublinkMonte = new Promise((fini) => {
          if (matchMedia('(prefers-reduced-motion: reduce)').matches) return fini(0);
          const html = document.documentElement;
          const tenir = html.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1000 });
          let parti = false;
          const go = () => {
            if (parti) return;
            parti = true;
            tenir.cancel();
            const centre = '50% ' + (scrollY + innerHeight / 2) + 'px';
            html.animate(
              [
                { opacity: 0, transform: 'scale(1.04)', transformOrigin: centre },
                { opacity: 1, transform: 'none', transformOrigin: centre }
              ],
              { duration: ${FONDU_MS}, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
            );
            fini(0);
          };
          requestAnimationFrame(() => requestAnimationFrame(go));
          setTimeout(go, 300);
        }); 0`
      )
      .catch(() => {});
    await Promise.race([preparer, new Promise((r) => setTimeout(r, 60))]);
    wc.executeJavaScript('window.__hublinkMonte').then(partir, partir);
    // Le shell lance quand même le recul si la page ne répond pas.
    setTimeout(partir, 400);
    clearTimeout(this.minuteurFondu);
    this.minuteurFondu = setTimeout(() => wc.isDestroyed() || vue.setBackgroundColor('#ffffff'), FONDU_MS + 500);
  }

  oublierApercu(id) {
    this.apercus.delete(id);
  }

  attach(window) {
    this.window = window;
  }

  // Toutes les bascules (service, onglet, côté du partage) passent par ici :
  // les extensions apprennent ainsi quelle page on regarde, sans que chacune
  // ait à y penser.
  get current() {
    return this._current;
  }

  set current(vue) {
    const change = vue !== this._current;
    this._current = vue;
    if (vue && change) {
      extensions.activerOnglet(vue.webContents);
      this.cadre.montrer(vue);
    }
  }

  // --- extensions ----------------------------------------------------------

  /** Présente la vue à la lib d'extensions comme un onglet de la fenêtre. */
  suivreOnglet(view) {
    const wc = view.webContents;
    extensions.ajouterOnglet(wc, this.window);
    // L'ajout l'a marquée active côté lib : on rétablit la page réellement affichée.
    if (this.current && this.current !== view) extensions.activerOnglet(this.current.webContents);
    // Le script de contenu d'un gestionnaire de mots de passe repart « inactif »
    // à chaque document : on lui redit que la page affichée l'est, une fois sa
    // propre initialisation passée.
    let minuteurs = [];
    const resurligner = () => {
      if (this.current !== view) return;
      minuteurs.forEach(clearTimeout);
      minuteurs = [300, 1500, 4000].map((ms) =>
        setTimeout(() => this.current === view && !wc.isDestroyed() && extensions.surligner(wc), ms)
      );
    };
    wc.on('did-finish-load', resurligner);
    wc.on('did-frame-finish-load', resurligner);
    wc.once('destroyed', () => minuteurs.forEach(clearTimeout));
  }

  // Retirée de la table AVANT la fermeture : la lib d'extensions rappelle le
  // pont pendant close(), et la vue ne doit plus y être trouvée.
  fermerVue(id, view) {
    this.views.delete(id);
    this.lastActiveAt.delete(id);
    // Une page qui s'est fermée elle-même n'a plus de webContents.
    const wc = view.webContents;
    if (!wc || wc.isDestroyed()) return;
    extensions.retirerOnglet(wc);
    wc.close();
  }

  // Chaque service vivant est un process Chromium complet (~110 Mo). Les
  // laisser tous en mémoire fait swapper la machine bien avant que l'app
  // paraisse lourde. On libère ceux qu'on ne regarde plus ; ils se rechargent
  // au prochain clic, comme la mise en veille d'onglets d'un navigateur.
  startSleepWatcher() {
    clearInterval(this.sleepTimer);
    this.sleepTimer = setInterval(() => this.sweepIdleViews(), 60_000);
    if (this.sleepTimer.unref) this.sleepTimer.unref();
  }

  sweepIdleViews() {
    const minutes = store.load().sleepAfterMinutes;
    if (!minutes || minutes <= 0) return;
    const cutoff = Date.now() - minutes * 60_000;

    for (const [serviceId, view] of [...this.views]) {
      if (view === this.current) continue;
      if (this.coteDe(serviceId)) continue;
      if (serviceId === this.sortieVideo) continue;
      if ((this.lastActiveAt.get(serviceId) ?? 0) > cutoff) continue;
      // Un service endormi n'a plus de page : il ne peut donc plus signaler
      // ses non-lus. Ceux qu'on a marqués restent chargés pour cette raison.
      const service = store.getService(serviceId);
      if (service && service.keepAwake) continue;
      this.destroyService(serviceId);
      this.onEvent('service-slept', { serviceId });
    }
  }

  // --- sessions ------------------------------------------------------------

  ensureSession(accountId) {
    const cached = this.sessions.get(accountId);
    if (cached) return cached.ready.then(() => cached.session);

    const ses = electronSession.fromPartition(partitionFor(accountId));
    // Avant tout chargement d'extension : la lib suit les extensions chargées.
    extensions.brancherSession(ses);
    const relais = (details) => extensions.diffuserRequete(ses, details);
    // La page d'accueil n'existe que pour le navigateur, et son schéma doit
    // être posé sur cette session : le registre est propre à chaque partition.
    // Electron ne garde qu'un écouteur webRequest par session : le bloqueur
    // relaie lui-même les requêtes aux extensions.
    if (accountId === BROWSER_ACCOUNT) {
      startpage.serveOn(ses);
      adblock.applyTo(ses, relais);
    } else {
      ses.webRequest.onBeforeRequest({ urls: ['*://*/*'] }, (details, callback) => {
        relais(details);
        callback({});
      });
    }
    // Les téléchargements sont suivis sur toutes les sessions : un intranet de
    // client sert des pièces jointes comme n'importe quel site.
    downloads.watch(ses, (type, payload) => this.onEvent(type, payload));
    const entry = { session: ses, ready: null };
    this.sessions.set(accountId, entry);

    // Mémorise les accords donnés, par origine et par permission, pour ne pas
    // reposer la question à chaque appel visio.
    const granted = new Set();

    ses.setPermissionRequestHandler(async (wc, permission, callback, details) => {
      if (AUTO_PERMISSIONS.has(permission)) return callback(true);
      // Le partage d'écran pose déjà sa question, et mieux : le sélecteur
      // montre ce qui sera visible. Une boîte de dialogue avant lui ferait
      // répondre deux fois à la même chose.
      if (permission === 'display-capture') return callback(true);
      if (!CONFIRMED_PERMISSIONS.has(permission)) return callback(false);

      let origin = '';
      try {
        origin = new URL(details.requestingUrl || wc.getURL()).origin;
      } catch {
        return callback(false);
      }

      const key = `${origin}:${permission}`;
      if (granted.has(key)) return callback(true);

      // Rattachée à la fenêtre : sans parent, Windows peut la poser derrière
      // et la question reste sans réponse — la page, elle, attend toujours.
      const question = {
        type: 'question',
        buttons: [t('Refuser'), t('Autoriser')],
        defaultId: 0,
        cancelId: 0,
        message: t('Autoriser {origine} à {action} ?', {
          origine: origin,
          action: PERMISSION_LABELS[permission] ? t(PERMISSION_LABELS[permission]) : permission
        }),
        detail: t("Cette autorisation ne vaut que pour ce compte, jusqu'à la fermeture de Hublink.")
      };
      const { response } = this.window
        ? await dialog.showMessageBox(this.window, question)
        : await dialog.showMessageBox(question);
      if (response === 1) granted.add(key);
      callback(response === 1);
    });

    /**
     * Le pendant synchrone : sans lui, Electron applique ses propres défauts.
     *
     * Il répond aussi à `navigator.permissions.query()`, et c'est là que le
     * bât blessait. Refuser tant que rien n'est accordé faisait répondre
     * « denied » à une question posée avant toute demande : les webapps qui
     * interrogent d'abord — WhatsApp pour ses messages vocaux — en concluaient
     * que le micro était bloqué, grisaient leur bouton, et n'appelaient jamais
     * `getUserMedia`. La boîte de confirmation ne pouvait donc jamais paraître.
     *
     * On répond désormais que la caméra, le micro et le partage d'écran sont
     * possibles. Le vrai verrou reste la demande, qui pose la question. Le prix
     * à payer : la page voit le nom des périphériques avant d'avoir demandé.
     * Le presse-papiers, lui, reste refusé jusqu'à accord explicite.
     */
    // Doit lister TOUT ce qui peut être accordé, y compris le presse-papiers :
    // le contrôle répond aussi à `navigator.permissions.query()`, et un site
    // qui s'y voit refusé n'appelle jamais l'API — donc la boîte de
    // confirmation ne s'ouvre jamais. C'est ce qui empêchait « Replace » de
    // DeepL de fonctionner.
    const ASKABLE = new Set(['media', 'display-capture', 'clipboard-read']);
    ses.setPermissionCheckHandler(
      (_wc, permission, requestingOrigin) =>
        AUTO_PERMISSIONS.has(permission) ||
        ASKABLE.has(permission) ||
        granted.has(`${requestingOrigin}:${permission}`)
    );

    // Sans ce gestionnaire, `getDisplayMedia` reste sans réponse et la webapp
    // ne propose même pas son bouton de partage. Il vaut par session : un
    // compte branché ne fait rien pour les autres.
    partageecran.brancher(ses, () => this.window);

    ses.setSpellCheckerLanguages(['fr', 'en-US']);

    entry.ready = extensions
      .applyToSession(ses, accountId)
      .then((results) => {
        const failed = results.filter((r) => !r.ok);
        if (failed.length) console.warn('[extensions] échecs de chargement', failed);
      })
      .catch((err) => console.error('[extensions]', err));

    return entry.ready.then(() => ses);
  }

  // Recharge les extensions d'un compte déjà ouvert. Les content scripts ne
  // s'injectent qu'au chargement : les vues concernées doivent être rechargées.
  async refreshExtensions(accountId) {
    const entry = this.sessions.get(accountId);
    if (!entry) return [];
    const results = await extensions.applyToSession(entry.session, accountId);
    for (const [serviceId, view] of this.views) {
      // Les onglets du navigateur n'ont pas de service : ils dépendent tous de
      // la session du navigateur, et doivent donc se recharger avec elle.
      if (store.getTab(serviceId)) {
        if (accountId === BROWSER_ACCOUNT) view.webContents.reload();
        continue;
      }
      const service = store.getService(serviceId);
      if (service && service.accountId === accountId) view.webContents.reload();
    }
    return results;
  }

  // Une extension s'installe pour tous les comptes : les sessions des autres
  // comptes déjà ouverts doivent la recevoir sans attendre un redémarrage.
  async refreshAllExtensions() {
    const batches = await Promise.all([...this.sessions.keys()].map((id) => this.refreshExtensions(id)));
    return batches.flat();
  }

  getSession(accountId) {
    const entry = this.sessions.get(accountId);
    return entry ? entry.session : null;
  }

  // --- vues ----------------------------------------------------------------

  async ensureView(serviceId) {
    const existing = this.views.get(serviceId);
    if (existing) return existing;

    const service = store.getService(serviceId);
    if (!service) return null;

    const ses = await this.ensureSession(service.accountId);
    // Deux clics pendant l'attente créeraient deux pages pour un même service,
    // dont une orpheline qui continuerait de tourner (et de sonner).
    if (this.views.has(serviceId)) return this.views.get(serviceId);
    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Malgré son nom, il ne donne pas Node aux cadres (sandbox) : il y fait
        // tourner le preload d'electron-chrome-extensions. Sans lui, le menu de
        // remplissage d'un gestionnaire de mots de passe (un cadre
        // chrome-extension:// posé dans la page) n'a ni chrome.tabs.getCurrent,
        // ni permissions, ni windows. guest.js s'écarte lui-même des cadres.
        nodeIntegrationInSubFrames: true,
        spellcheck: true,
        preload: path.join(__dirname, '..', 'preload', 'guest.js'),
        // Le preload lit ces drapeaux dans `process.argv` : c'est le seul canal
        // disponible avant que la page ne commence à s'exécuter.
        additionalArguments: [
          ...(service.blockPasskeys === false ? [] : ['--hublink-block-passkeys']),
          ...(service.notifications === false ? ['--hublink-mute'] : [])
        ]
      }
    });
    view.setBackgroundColor('#ffffff');
    view.setBorderRadius(RAYON);
    this.cadre.suivre(view);
    view.webContents.setUserAgent(uaFor(service));
    this.views.set(serviceId, view);
    this.wire(view, serviceId);
    this.suivreOnglet(view);
    view.webContents.loadURL(service.url);
    return view;
  }

  // --- navigateur neutre ---------------------------------------------------

  // Un onglet est une vue comme une autre : il vit dans la même Map, profite
  // donc de la mise en veille et du recyclage déjà en place. Seule sa session
  // change — et le fait qu'il n'écrit rien dans les services.
  async ensureTabView(tabId) {
    const existing = this.views.get(tabId);
    if (existing) return existing;

    const tab = store.getTab(tabId);
    if (!tab) return null;

    const ses = await this.ensureSession(BROWSER_ACCOUNT);
    if (this.views.has(tabId)) return this.views.get(tabId);
    const view = new WebContentsView({
      webPreferences: {
        session: ses,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // Malgré son nom, il ne donne pas Node aux cadres (sandbox) : il y fait
        // tourner le preload d'electron-chrome-extensions. Sans lui, le menu de
        // remplissage d'un gestionnaire de mots de passe (un cadre
        // chrome-extension:// posé dans la page) n'a ni chrome.tabs.getCurrent,
        // ni permissions, ni windows. guest.js s'écarte lui-même des cadres.
        nodeIntegrationInSubFrames: true,
        spellcheck: true,
        preload: path.join(__dirname, '..', 'preload', 'guest.js'),
        // Le même preload que les services, mais sans aucune de leurs
        // neutralisations : le mode navigateur doit se comporter comme un
        // navigateur, y compris pour WebAuthn. Le drapeau écarte ce qui n'a de
        // sens que pour un service — la pastille de non-lus, la proposition
        // d'enregistrer un mot de passe. Restent le mode vidéo et le congé de
        // survol, qui valent ici comme ailleurs.
        additionalArguments: ['--hublink-onglet']
      }
    });
    view.setBackgroundColor('#ffffff');
    view.setBorderRadius(RAYON);
    this.cadre.suivre(view);
    this.views.set(tabId, view);
    this.wireTab(view, tabId);
    this.suivreOnglet(view);
    // Un onglet dont l'URL a été perdue (vue détruite en cours d'écriture)
    // retombe sur l'accueil plutôt que sur une page blanche.
    view.webContents.loadURL(tab.url || store.BROWSER_HOME);
    return view;
  }

  wireTab(view, tabId) {
    const wc = view.webContents;
    const emit = (type, payload) => this.onEvent(type, { tabId, ...payload });

    // Une page peut se fermer elle-même (window.close()) : la vérification
    // anti-robot de Dashlane le fait une fois passée. Chrome ferme alors
    // l'onglet ; ici la vue morte restait affichée, blanche, et l'onglet
    // suivant levait une exception. `fermerVue` retire la vue de la table avant
    // de la fermer : si elle y est encore, c'est la page qui est partie.
    wc.once('destroyed', () => this.views.get(tabId) === view && emit('tab-fermee-par-la-page'));

    // L'historique ne suit que le navigateur : consigner chaque changement de
    // canal dans Slack le noierait sous du bruit.
    // Les traducteurs en ligne réécrivent l'adresse et le titre à chaque
    // frappe. Noter aussitôt remplissait l'historique de centaines de lignes
    // presque identiques, et réécrivait le fichier de configuration à chaque
    // lettre tapée.
    let noterTimer = null;
    const noter = () => {
      clearTimeout(noterTimer);
      noterTimer = setTimeout(() => {
        const t = store.getTab(tabId);
        if (t) store.addHistory({ url: wc.getURL(), title: t.title, favicon: t.favicon });
      }, DELAI_HISTORIQUE);
    };
    wc.once('destroyed', () => clearTimeout(noterTimer));

    wc.on('page-title-updated', (_e, title) => {
      if (store.updateTabIfChanged(tabId, { title })) emit('tab-meta', { title });
      noter();
    });

    wc.on('did-stop-loading', noter);

    wc.on('page-favicon-updated', async (_e, favicons) => {
      const url = (favicons || []).find(isUsableFavicon);
      if (!url) return;
      const dataUrl = await favicon.toDataUrl(wc.session, url);
      if (!dataUrl) return;
      if (store.updateTabIfChanged(tabId, { favicon: dataUrl })) emit('tab-meta', { favicon: dataUrl });
    });

    let navTimer = null;
    let navPending = false;
    const sendNav = () => {
      navPending = false;
      const url = wc.getURL();
      // L'URL est persistée : rouvrir Hublink retrouve les onglets là où on
      // les avait laissés, sans les recharger tous au démarrage. Une chaîne
      // vide n'est pas une navigation : l'écrire effacerait l'adresse réelle.
      if (url && store.updateTabIfChanged(tabId, { url })) emit('tab-meta', { url });
      this.onEvent('nav-state', {
        serviceId: tabId,
        url,
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        loading: wc.isLoading()
      });
    };
    const nav = () => {
      if (navTimer) {
        navPending = true;
        return;
      }
      sendNav();
      navTimer = setTimeout(() => {
        navTimer = null;
        if (navPending) nav();
      }, 250);
    };
    wc.once('destroyed', () => clearTimeout(navTimer));

    wc.on('did-start-loading', nav);
    wc.on('did-stop-loading', nav);
    wc.on('did-navigate', nav);
    wc.on('did-navigate-in-page', nav);

    this.wireMedia(wc, tabId);
    this.wirePleinEcran(wc, tabId);
    this.brancherMenuContextuel(wc);

    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) this.onEvent('load-error', { serviceId: tabId, code, desc, url });
    });

    // `target="_blank"` ouvre un onglet, pas le navigateur système : c'est ce
    // qu'attend quelqu'un qui navigue vraiment. Les popups d'authentification
    // gardent leur fenêtre, sinon le SSO casse.
    wc.setWindowOpenHandler(({ url }) => {
      if (isAuthUrl(url)) {
        return { action: 'allow', overrideBrowserWindowOptions: popupOptions({ width: 520, height: 720 }) };
      }
      // Seule une vraie page mérite un onglet. Beaucoup de sites ouvrent une
      // fenêtre vide avant d'y charger l'adresse (`window.open()` puis
      // `.location =`) : sans ce filtre, chacun de ces appels laissait un
      // onglet vide derrière lui.
      if (isExternalUrl(url)) this.onEvent('tab-requested', { url, sourceId: tabId });
      return { action: 'deny' };
    });
  }

  // La teinte est appliquée au moment où la page est servie : changer la
  // couleur ne bouge donc rien tant qu'on ne recharge pas.
  reloadStartPages() {
    for (const [id, view] of this.views) {
      if (!store.getTab(id) || view.webContents.isDestroyed()) continue;
      if (view.webContents.getURL().startsWith('hublink://')) view.webContents.reload();
    }
  }

  /**
   * Pastille annoncée par la page elle-même, via `navigator.setAppBadge()`.
   *
   * On remonte au service depuis le `webContents` émetteur plutôt que de faire
   * confiance à un identifiant transmis par la page : celle-ci ne doit pas
   * pouvoir écrire le compteur d'un autre compte.
   */
  applyBadgeFromApi(webContents, count) {
    const badge = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
    for (const [id, view] of this.views) {
      if (view.webContents !== webContents) continue;
      if (!store.getService(id)) return;
      this.pastilleParApi.add(id);
      if (store.updateServiceIfChanged(id, { badge })) this.onEvent('service-meta', { serviceId: id, badge });
      return;
    }
  }

  /**
   * Charge les services exemptés de veille, sans les afficher.
   *
   * Les exempter du balayage ne suffit pas : au démarrage seul le service
   * actif a une page, les autres n'ont donc rien à signaler tant qu'on ne les
   * a pas ouverts une fois. On les monte en arrière-plan, ce qui est
   * précisément ce qu'on a accepté de payer en les marquant.
   */
  async preloadKeepAwake() {
    for (const service of store.load().services) {
      if (!service.keepAwake || this.views.has(service.id)) continue;
      try {
        await this.ensureView(service.id);
      } catch (err) {
        console.error('[views] préchargement impossible', service.name, err);
      }
    }
  }

  // Le clic droit dans une page. Partagé par les onglets et les services :
  // coller dans un champ ne doit pas demander de connaître un raccourci.
  brancherMenuContextuel(wc) {
    menucontextuel.brancher(wc, {
      fenetre: this.window,
      onEvent: (type, payload) => this.onEvent(type, payload),
      rechercher: searchUrl,
      extensions: (params) => extensions.menuContextuel(wc, params),
      dev: !app.isPackaged
    });
  }

  /**
   * Suit la présence d'une vidéo dans une vue, d'après ce que la page en dit
   * (`media:presence`, envoyé par `preload/guest.js`).
   *
   * Le signal natif `media-started-playing` ne convenait pas : il part aussi
   * pour un son de notification (Teams, Slack) et pour les aperçus que YouTube
   * joue au survol d'une miniature, et ne retombait qu'au rechargement — que
   * YouTube ne fait jamais. Le bouton finissait affiché partout.
   */
  wireMedia(wc, id) {
    // Une nouvelle page repart sans vidéo tant qu'elle n'en montre pas.
    wc.on('did-navigate', () => this.signalerMedia(id, false));
  }

  signalerMedia(id, present) {
    if (!id || present === this.avecMedia.has(id)) return;
    if (present) this.avecMedia.add(id);
    else this.avecMedia.delete(id);
    this.onEvent('media-present', { id, present });
  }

  /**
   * Donne tout l'écran à une vidéo qui le demande.
   *
   * Electron met déjà la fenêtre en plein écran, et la sort de même — inutile
   * d'y toucher. Mais la vue, elle, garde la place que le shell lui laisse : on
   * gardait la barre du haut et le panneau autour de la vidéo, et une bande
   * vide là où la fenêtre avait grandi.
   */
  wirePleinEcran(wc, id) {
    wc.on('enter-html-full-screen', () => this.entrerPleinEcran(id));
    wc.on('leave-html-full-screen', () => this.quitterPleinEcran(id));
    // Une vue qui meurt en plein écran ne dira jamais qu'elle en sort : sans
    // cela, la suivante naîtrait avec la géométrie de l'écran entier.
    wc.on('destroyed', () => this.quitterPleinEcran(id));
  }

  entrerPleinEcran(id) {
    if (!this.window || this.window.isDestroyed()) return;
    // Une vue en arrière-plan n'a pas à prendre l'écran : un service rechargé
    // qui relance sa vidéo tout seul le ferait sinon.
    if (this.currentId !== id || this.pleinEcran === id) return;
    this.pleinEcran = id;
    this.appliquerBounds();
    this.relancerMiseEnPage(id);
  }

  quitterPleinEcran(id) {
    if (!id || this.pleinEcran !== id) return;
    this.pleinEcran = null;
    this.appliquerBounds();
    this.relancerMiseEnPage(id);
  }

  /**
   * Fait recalculer à la page la taille de sa vidéo.
   *
   * La vue passe par plusieurs tailles en entrant en plein écran (celle du
   * shell, puis l'écran entier) et YouTube fige celle de son `<video>` en
   * pixels à chaque `resize`. Il lui arrivait de rester sur une taille
   * intermédiaire : l'image s'étirait alors en largeur, aplatie. On renvoie
   * un `resize` une fois la géométrie posée, puis encore après, le temps que
   * la fenêtre ait fini de grandir.
   */
  relancerMiseEnPage(id) {
    const vue = this.views.get(id);
    if (!vue) return;
    for (const delai of [100, 400, 1000]) {
      setTimeout(() => {
        const wc = vue.webContents;
        if (wc.isDestroyed()) return;
        if (this.pleinEcran === id) this.appliquerBounds();
        wc.executeJavaScript("window.dispatchEvent(new Event('resize'))").catch(() => {});
      }, delai);
    }
  }

  /**
   * Ouvre ou ferme l'incrustation vidéo de la vue courante.
   *
   * L'appel doit passer pour un geste utilisateur, sinon Chromium le refuse —
   * d'où le second argument d'`executeJavaScript`. On parcourt aussi les
   * cadres enfants : un lecteur embarqué vit dans une iframe, invisible depuis
   * le cadre principal.
   */
  async togglePictureInPicture() {
    if (!this.current) return 'aucune-vue';
    const code = `(async () => {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
        return 'ferme';
      }
      const videos = [...document.querySelectorAll('video')];
      const jouee = videos.find((v) => !v.paused && !v.ended);
      const grande = videos
        .slice()
        .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0];
      const v = jouee || grande;
      if (!v) return 'aucune';
      // Certains sites posent l'attribut pour masquer le bouton du lecteur.
      // La demande vient ici de l'utilisateur, via la barre de l'app.
      if (v.disablePictureInPicture) v.disablePictureInPicture = false;
      try {
        await v.requestPictureInPicture();
        return 'ouvert';
      } catch (e) {
        return 'erreur:' + e.message;
      }
    })()`;

    const wc = this.current.webContents;
    const cadres = [wc.mainFrame, ...wc.mainFrame.framesInSubtree.filter((f) => f !== wc.mainFrame)];
    for (const cadre of cadres) {
      try {
        const r = await cadre.executeJavaScript(code, true);
        if (r && r !== 'aucune') return r;
      } catch {
        // Cadre d'origine tierce inaccessible : on passe au suivant.
      }
    }
    return 'aucune';
  }

  async showTab(tabId) {
    const demande = ++this.demande;
    // Le service est parti dans la fenêtre vidéo : le rappeler ici, c'est
    // vouloir le revoir en entier. On referme donc la vidéo d'abord.
    if (this.sortieVideo === tabId && this.ramenerVideo) await this.ramenerVideo();
    if (!this.window) return;
    // Un onglet n'est jamais partagé : le mode navigateur défait le partage.
    this.finirSplit();
    const view = await this.ensureTabView(tabId);
    if (demande !== this.demande) return;

    // Changer de vue sans quitter le plein écran laisserait la fenêtre pleine
    // avec le shell dedans.
    if (this.current !== view) this.quitterPleinEcran(this.pleinEcran);

    const transition = this.fonduAttendu() && !this.pleinEcran && !this.split && Boolean(view);
    if (transition && this.current && this.current !== view) {
      await this.poserDepart(this.current);
      if (demande !== this.demande) return;
    }
    if (this.current && this.current !== view) {
      this.retenirApercu(this.currentId, this.current);
      this.current.setVisible(false);
      this.window.contentView.removeChildView(this.current);
    }
    this.current = view || null;
    this.currentId = view ? tabId : null;
    if (!view) return;

    if (transition) {
      await this.fondre(view);
      if (demande !== this.demande) return;
    }
    this.lastActiveAt.set(tabId, Date.now());
    this.window.contentView.addChildView(view);
    view.setBounds(this.geometrie());
    view.setBorderRadius(this.pleinEcran ? 0 : RAYON);
    view.setVisible(!this.overlay);
    if (!this.overlay) view.webContents.focus();

    const wc = view.webContents;
    this.onEvent('nav-state', {
      serviceId: tabId,
      url: wc.getURL(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading()
    });
  }

  // Ferme la vue d'un onglet sans toucher au store : l'appelant décide si
  // l'onglet disparaît de la liste ou s'il est seulement mis en veille.
  destroyTab(tabId) {
    const view = this.views.get(tabId);
    if (!view) return;
    if (this.current === view) this.hide();
    this.fermerVue(tabId, view);
  }

  // Rafraîchit la barre d'URL pour le service affiché. Indispensable au moment
  // d'un changement de service : une vue déjà chargée n'émet aucun événement de
  // navigation, la barre resterait donc sur l'URL du service précédent.
  emitNavState(serviceId) {
    const view = this.views.get(serviceId);
    if (!view || view.webContents.isDestroyed()) return;
    const wc = view.webContents;
    this.onEvent('nav-state', {
      serviceId,
      url: wc.getURL(),
      canGoBack: wc.navigationHistory.canGoBack(),
      canGoForward: wc.navigationHistory.canGoForward(),
      loading: wc.isLoading()
    });
  }

  wire(view, serviceId) {
    const wc = view.webContents;
    const emit = (type, payload) => this.onEvent(type, { serviceId, ...payload });

    // En écran partagé, le côté qui prend le clavier devient le côté actif.
    wc.on('focus', () => {
      const cote = this.coteDe(serviceId);
      if (cote) this.activer(cote);
    });

    const poserBadge = (badge) => {
      if (store.updateServiceIfChanged(serviceId, { badge })) emit('service-meta', { badge });
    };

    wc.on('page-title-updated', (_e, title) => {
      // Certaines webapps mettent encore le compteur dans le titre. Celles qui
      // utilisent l'API des pastilles font autorité : on ne lit plus le leur.
      if (this.pastilleParApi.has(serviceId)) return;
      const m = /\((\d+)\)/.exec(title);
      const badge = m ? parseInt(m[1], 10) : 0;

      clearTimeout(this.baisseBadge.get(serviceId));
      this.baisseBadge.delete(serviceId);

      // Un message qui arrive s'affiche tout de suite. Sa disparition, elle,
      // attend : les messageries alternent « (1) » et le titre nu pour se
      // signaler, ce qui faisait clignoter la pastille sans répit.
      if (badge > 0) return poserBadge(badge);
      const actuel = store.getService(serviceId);
      if (!actuel || !actuel.badge) return;
      this.baisseBadge.set(
        serviceId,
        setTimeout(() => {
          this.baisseBadge.delete(serviceId);
          poserBadge(0);
        }, DELAI_BAISSE_BADGE)
      );
    });

    wc.on('page-favicon-updated', async (_e, favicons) => {
      const url = (favicons || []).find(isUsableFavicon);
      if (!url) return;
      const dataUrl = await favicon.toDataUrl(wc.session, url);
      if (!dataUrl) return;
      if (store.updateServiceIfChanged(serviceId, { favicon: dataUrl })) {
        emit('service-meta', { favicon: dataUrl });
      }
    });

    // Certains sites ne déclarent aucune icône : on tente l'emplacement
    // conventionnel une fois la page chargée, plutôt que de rester sur les
    // initiales.
    wc.once('did-finish-load', async () => {
      const service = store.getService(serviceId);
      if (!service || service.favicon) return;
      const fallback = favicon.defaultIconUrl(wc.getURL() || service.url);
      if (!fallback) return;
      const dataUrl = await favicon.toDataUrl(wc.session, fallback);
      if (!dataUrl) return;
      if (store.updateServiceIfChanged(serviceId, { favicon: dataUrl })) {
        emit('service-meta', { favicon: dataUrl });
      }
    });

    // Une SPA change d'URL à chaque interaction : on ne rafraîchit la barre
    // qu'au plus quatre fois par seconde, sans jamais perdre le dernier état.
    let navTimer = null;
    let navPending = false;
    const sendNav = () => {
      navPending = false;
      emit('nav-state', {
        url: wc.getURL(),
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        loading: wc.isLoading()
      });
    };
    const nav = () => {
      if (navTimer) {
        navPending = true;
        return;
      }
      sendNav();
      navTimer = setTimeout(() => {
        navTimer = null;
        if (navPending) nav();
      }, 250);
    };
    wc.once('destroyed', () => clearTimeout(navTimer));

    wc.on('did-start-loading', nav);
    wc.on('did-stop-loading', nav);
    wc.on('did-navigate', nav);
    wc.on('did-navigate-in-page', nav);

    this.wireMedia(wc, serviceId);
    this.brancherMenuContextuel(wc);
    this.wirePleinEcran(wc, serviceId);

    wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
      if (isMainFrame && code !== -3) emit('load-error', { code, desc, url });
    });

    wc.setWindowOpenHandler(({ url }) => {
      // Relu à chaque ouverture : changer la préférence prend effet aussitôt.
      const service = store.getService(serviceId);
      const inApp = service && service.openLinks === 'app';

      if (inApp && isExternalUrl(url)) {
        return { action: 'allow', overrideBrowserWindowOptions: popupOptions({ width: 1100, height: 800 }) };
      }
      if (isAuthUrl(url)) {
        return { action: 'allow', overrideBrowserWindowOptions: popupOptions({ width: 520, height: 720 }) };
      }
      // Option décochée : le lien sort vers le navigateur système, comme
      // l'annonce le réglage. L'onglet intégré donnait l'impression que
      // l'option ne servait à rien (Teams).
      if (isExternalUrl(url)) shell.openExternal(url);
      return { action: 'deny' };
    });
  }

  async show(serviceId) {
    const demande = ++this.demande;
    // Le service est parti dans la fenêtre vidéo : le rappeler ici, c'est
    // vouloir le revoir en entier. On referme donc la vidéo d'abord.
    if (this.sortieVideo === serviceId && this.ramenerVideo) await this.ramenerVideo();
    if (!this.window) return;
    // En écran partagé : un service déjà affiché devient le côté actif, un
    // autre prend la place du côté actif — l'autre côté ne bouge pas.
    if (this.split) {
      const cote = this.coteDe(serviceId);
      if (cote) {
        this.activer(cote);
        if (!this.overlay) this.current?.webContents.focus();
        return;
      }
      this.split.ids[this.split.actif] = serviceId;
    }
    const view = await this.ensureView(serviceId);
    // Un clic plus récent est passé pendant l'attente : c'est lui qu'on veut
    // voir. Poser cette vue-ci afficherait une page que le panneau ne surligne
    // pas, et recliquer le service surligné ne ferait que recharger l'autre.
    if (demande !== this.demande) return;

    // Changer de vue sans quitter le plein écran laisserait la fenêtre pleine
    // avec le shell dedans.
    if (this.current !== view) this.quitterPleinEcran(this.pleinEcran);

    const transition = this.fonduAttendu() && !this.pleinEcran && !this.split && Boolean(view);
    if (transition && this.current && this.current !== view) {
      await this.poserDepart(this.current);
      if (demande !== this.demande) return;
    }
    if (this.current && this.current !== view) {
      this.retenirApercu(this.currentId, this.current);
      this.current.setVisible(false);
      this.window.contentView.removeChildView(this.current);
    }
    this.current = view || null;
    this.currentId = view ? serviceId : null;
    if (!view) return;

    if (transition) {
      await this.fondre(view);
      if (demande !== this.demande) return;
    }
    this.lastActiveAt.set(serviceId, Date.now());
    this.window.contentView.addChildView(view);
    view.setBounds(this.geometrie());
    view.setBorderRadius(this.pleinEcran ? 0 : RAYON);
    view.setVisible(!this.overlay);
    if (!this.overlay) view.webContents.focus();
    this.emitNavState(serviceId);
    if (this.split) this.emitSplit();
  }

  // --- écran partagé -------------------------------------------------------

  static autre(cote) {
    return cote === 'gauche' ? 'droite' : 'gauche';
  }

  /** Le côté où s'affiche un service, ou null. */
  coteDe(serviceId) {
    if (!this.split) return null;
    if (this.split.ids.gauche === serviceId) return 'gauche';
    if (this.split.ids.droite === serviceId) return 'droite';
    return null;
  }

  /** La vue du côté inactif, affichée mais sans la main. */
  get secondaire() {
    if (!this.split) return null;
    return this.views.get(this.split.ids[ViewManager.autre(this.split.actif)]) || null;
  }

  emitSplit() {
    this.onEvent('split', this.split ? { ...this.split.ids, actif: this.split.actif } : null);
  }

  /**
   * Ouvre un service dans l'autre moitié de la zone, et lui donne la main.
   * Le premier partage met le service affiché à gauche ; ensuite, c'est le
   * côté inactif qui change de service.
   */
  async ouvrirACote(serviceId) {
    if (!this.window || !this.currentId || !store.getService(this.currentId)) return this.show(serviceId);
    if (serviceId === this.currentId) return;
    // Le partage a déjà réparti les côtés : il doit aller au bout, mais
    // annule un affichage encore en attente.
    this.demande++;
    if (!this.split) this.split = { ids: { gauche: this.currentId, droite: null }, actif: 'gauche' };
    const cote = this.coteDe(serviceId) || ViewManager.autre(this.split.actif);
    const ancien = this.split.ids[cote];
    if (ancien && ancien !== serviceId) {
      const vue = this.views.get(ancien);
      if (vue) this.window.contentView.removeChildView(vue);
    }
    this.quitterPleinEcran(this.pleinEcran);
    this.split.ids[cote] = serviceId;
    const view = await this.ensureView(serviceId);
    if (!view) return this.fermerCote(cote);
    this.window.contentView.addChildView(view);
    this.lastActiveAt.set(serviceId, Date.now());
    this.split.actif = cote;
    this.current = view;
    this.currentId = serviceId;
    this.appliquerBounds();
    view.setVisible(!this.overlay);
    if (!this.overlay) view.webContents.focus();
    this.emitNavState(serviceId);
    this.emitSplit();
    this.onEvent('split-actif', { serviceId });
  }

  /** Donne la main à un côté : la barre d'outils et le panneau le suivent. */
  activer(cote) {
    if (!this.split || this.split.actif === cote) return;
    const id = this.split.ids[cote];
    const vue = this.views.get(id);
    if (!vue) return;
    this.split.actif = cote;
    this.current = vue;
    this.currentId = id;
    this.lastActiveAt.set(id, Date.now());
    this.emitNavState(id);
    this.emitSplit();
    this.onEvent('split-actif', { serviceId: id });
  }

  /** Ferme un côté : l'autre reprend toute la place. La vue fermée reste chargée. */
  fermerCote(cote) {
    if (!this.split) return;
    const garde = ViewManager.autre(cote);
    const idGarde = this.split.ids[garde];
    const fermee = this.views.get(this.split.ids[cote]);
    const vueGarde = idGarde ? this.views.get(idGarde) : null;
    if (fermee && this.window) this.window.contentView.removeChildView(fermee);
    const changeDeMain = this.split.actif === cote;
    this.split = null;
    this.boundsCotes = null;
    this.current = vueGarde || null;
    this.currentId = vueGarde ? idGarde : null;
    this.appliquerBounds();
    if (vueGarde && !this.overlay) {
      vueGarde.setVisible(true);
      vueGarde.webContents.focus();
    }
    if (vueGarde) this.emitNavState(idGarde);
    this.emitSplit();
    if (changeDeMain && vueGarde) this.onEvent('split-actif', { serviceId: idGarde });
  }

  /** Défait le partage sans rien choisir : le côté actif reste, seul. */
  finirSplit() {
    if (!this.split) return;
    const secondaire = this.secondaire;
    if (secondaire && this.window) this.window.contentView.removeChildView(secondaire);
    this.split = null;
    this.boundsCotes = null;
    this.appliquerBounds();
    this.emitSplit();
  }

  setBoundsCotes(b) {
    if (!this.split || !b || !b.gauche || !b.droite) return;
    const arrondi = (r) => ({
      x: Math.round(r.x),
      y: Math.round(r.y),
      width: Math.max(0, Math.round(r.width)),
      height: Math.max(0, Math.round(r.height))
    });
    this.boundsCotes = { gauche: arrondi(b.gauche), droite: arrondi(b.droite) };
    this.appliquerBounds();
  }

  /**
   * Les zones des deux côtés. Avant que le shell ne les ait mesurées, on coupe
   * la zone en deux : la page apparaît tout de suite à peu près à sa place,
   * plutôt que de couvrir l'autre côté le temps d'un aller-retour.
   */
  zonesCotes() {
    if (this.boundsCotes) return this.boundsCotes;
    const b = this.bounds;
    const moitie = Math.floor((b.width - 6) / 2);
    return {
      gauche: { x: b.x, y: b.y, width: moitie, height: b.height },
      droite: { x: b.x + moitie + 6, y: b.y, width: b.width - moitie - 6, height: b.height }
    };
  }

  // Appelé quand une modale ou un menu du shell s'ouvre / se ferme.
  /** Confie la vue courante à la fenêtre vidéo. */
  detacherPourVideo() {
    if (!this.current || !this.window) return null;
    const view = this.current;
    const id = this.currentId;
    this.quitterPleinEcran(this.pleinEcran);
    if (this.split) {
      // En écran partagé, l'autre côté reprend toute la place.
      this.fermerCote(this.split.actif);
    } else {
      this.window.contentView.removeChildView(view);
      this.current = null;
      this.currentId = null;
    }
    this.sortieVideo = id;
    view.setBorderRadius(0);
    return { view, id };
  }

  /**
   * Reprend la vue que la fenêtre vidéo rend.
   *
   * On ne la réaffiche que si la place est libre : quelqu'un qui a ouvert un
   * autre service pendant la vidéo ne veut pas en être chassé. La vue reste
   * chargée, et revient telle quelle au prochain clic.
   */
  async reprendreDeVideo(id) {
    this.sortieVideo = null;
    if (this.currentId) return;
    // À la fermeture de l'application, la vue part avant qu'on la rende : la
    // réafficher lèverait « Object has been destroyed ».
    const gardee = this.views.get(id);
    if (!gardee || gardee.webContents.isDestroyed()) return void this.views.delete(id);
    if (store.getTab(id)) await this.showTab(id);
    else if (store.getService(id)) await this.show(id);
  }

  /**
   * Rend le clavier à la page après un retour au premier plan.
   *
   * Une `WebContentsView` ne le reprend pas toute seule : la fenêtre
   * redevient active, la page reste sourde. Le curseur clignote encore dans le
   * champ, mais tout ce qui arrive du clavier se perd — le collage d'un outil
   * de traduction qui rend la main après avoir pris le premier plan, par
   * exemple.
   */
  redonnerLeFocus() {
    if (this.overlay || !this.current || this.current.webContents.isDestroyed()) return;
    this.current.webContents.focus();
  }

  /** Colle dans la page affichée ; faux s'il n'y en a pas pour le recevoir. */
  collerDansLaPage() {
    if (this.overlay || !this.current || this.current.webContents.isDestroyed()) return false;
    this.current.webContents.focus();
    this.current.webContents.paste();
    return true;
  }

  setOverlay(active) {
    this.overlay = Boolean(active);
    const secondaire = this.secondaire;
    if (secondaire) secondaire.setVisible(!this.overlay && !this.pleinEcran);
    if (!this.current) return;
    this.current.setVisible(!this.overlay);
    if (!this.overlay) this.current.webContents.focus();
  }

  hide() {
    this.demande++;
    this.finirSplit();
    this.quitterPleinEcran(this.pleinEcran);
    if (this.current && this.window) this.window.contentView.removeChildView(this.current);
    this.current = null;
    this.currentId = null;
  }

  setBounds(bounds) {
    const next = {
      x: Math.round(bounds.x),
      y: Math.round(bounds.y),
      width: Math.max(0, Math.round(bounds.width)),
      height: Math.max(0, Math.round(bounds.height))
    };
    // Redimensionner une vue native force une recomposition : l'observateur du
    // renderer émet plusieurs fois la même géométrie, on filtre les doublons.
    const same =
      next.x === this.bounds.x &&
      next.y === this.bounds.y &&
      next.width === this.bounds.width &&
      next.height === this.bounds.height;
    this.bounds = next;
    if (same) return;
    this.appliquerBounds();
  }

  /**
   * La place que doit occuper la vue : celle que le shell lui laisse, ou tout
   * l'écran tant qu'une vidéo est en plein écran.
   *
   * L'écran, et non la fenêtre : quand l'événement arrive, la fenêtre n'a pas
   * fini de grandir (elle annonce 26 px de moins ici) et ne le signalera plus.
   * On se serait retrouvé avec une bande vide en bas. Une fenêtre en plein
   * écran occupant l'écran entier, ses bornes sont la mesure sûre.
   */
  geometrie() {
    if (!this.pleinEcran || !this.window || this.window.isDestroyed()) {
      return this.split ? this.zonesCotes()[this.split.actif] : this.bounds;
    }
    const { width, height } = screen.getDisplayMatching(this.window.getBounds()).bounds;
    return { x: 0, y: 0, width, height };
  }

  /**
   * Redonne à la vue courante sa géométrie.
   *
   * Appelé aussi au redimensionnement de la fenêtre : en plein écran, la
   * géométrie ne vient plus du shell, dont l'observateur ne rapporte que la
   * place laissée autour de la barre et du panneau.
   *
   * La fenêtre peut aussi changer d'écran en cours de route.
   */
  appliquerBounds() {
    if (this.current) {
      this.current.setBounds(this.geometrie());
      this.current.setBorderRadius(this.pleinEcran ? 0 : RAYON);
    }
    // L'autre côté s'efface le temps d'un plein écran vidéo : il passerait
    // par-dessus la vidéo agrandie.
    const secondaire = this.secondaire;
    if (secondaire) {
      secondaire.setBounds(this.zonesCotes()[ViewManager.autre(this.split.actif)]);
      secondaire.setVisible(!this.overlay && !this.pleinEcran);
    }
  }

  /** Le service auquel appartient un `webContents`, ou null. */
  idDe(wc) {
    for (const [id, vue] of this.views) if (vue.webContents === wc) return id;
    return null;
  }

  destroyService(serviceId) {
    const view = this.views.get(serviceId);
    if (!view) return;
    const cote = this.coteDe(serviceId);
    if (cote) this.fermerCote(cote);
    this.pastilleParApi.delete(serviceId);
    if (this.current === view) this.hide();
    this.fermerVue(serviceId, view);
  }

  /** Ferme toutes les vues : après un import, plus rien ne correspond. */
  destroyAll() {
    this.hide();
    for (const [id, view] of [...this.views]) this.fermerVue(id, view);
    this.pastilleParApi.clear();
    this.avecMedia.clear();
  }

  destroyAccount(accountId) {
    for (const [serviceId] of [...this.views]) {
      // Les onglets du navigateur vivent dans la même Map : sans ce garde-fou,
      // supprimer un compte les fermerait tous.
      if (store.getTab(serviceId)) continue;
      const service = store.getService(serviceId);
      if (!service || service.accountId === accountId) this.destroyService(serviceId);
    }
    this.sessions.delete(accountId);
  }

  /** Adresse actuelle d'une vue, pour savoir si elle a navigué d'elle-même. */
  urlOf(id) {
    const view = this.views.get(id);
    if (!view || view.webContents.isDestroyed()) return null;
    return view.webContents.getURL();
  }

  withCurrent(fn) {
    if (this.current) fn(this.current.webContents);
  }
}

const manager = new ViewManager();

module.exports = manager;
