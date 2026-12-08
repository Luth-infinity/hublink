const {
  app,
  BrowserWindow,
  ipcMain,
  dialog,
  shell,
  Menu,
  nativeImage,
  nativeTheme,
  protocol,
  screen,
  clipboard,
  webContents
} = require('electron');
const fs = require('fs');
const path = require('path');
const store = require('./store');
const i18n = require('./i18n');
const { t } = i18n;
const views = require('./views');
const extensions = require('./extensions');
const { isExternalUrl } = require('./urls');
const capture = require('./capture');
const secrets = require('./secrets');
const updates = require('./updates');
const downloadsMod = require('./downloads');
const videomode = require('./videomode');
const partageecran = require('./partageecran');
const suggestions = require('./suggestions');
const sponsors = require('./sponsors');
const videos = require('./videos');
const trame = require('./trame');
const raccourcis = require('./raccourcis');

// Chromium fait passer, depuis quelques versions, tout le son de l'application
// par son annuleur d'écho : ce qui sort des haut-parleurs sert de référence
// pour nettoyer ce qui entre par le micro. Avec une vidéo en cours dans une
// autre vue, un message vocal enregistré à côté ressortait déformé. On revient
// au traitement par flux, celui d'avant, qui ignore le son des voisins.
app.commandLine.appendSwitch('disable-features', 'ChromeWideEchoCancellation');

const isDev = process.argv.includes('--dev') || !app.isPackaged;
const DEV_SERVER = process.env.HUBLINK_DEV_SERVER || 'http://localhost:5273';

// La page d'accueil du mode navigateur est servie par un schéma dédié plutôt
// que par `file://` : la barre d'adresse affiche `hublink://start` au lieu d'un
// chemin de disque, et la page n'obtient aucun privilège local.
const START_URL = 'hublink://start';

protocol.registerSchemesAsPrivileged([
  { scheme: 'hublink', privileges: { standard: true, secure: true } }
]);

let win = null;
let enSortie = false;

// --- calque des messages ----------------------------------------------------

// Une WebContentsView est une vue native : elle se peint au-dessus du HTML du
// shell quoi qu'on fasse. Les messages de l'application, dessinés en bas de la
// fenêtre principale, se retrouvaient donc cachés derrière la page. On les
// sort dans une fenêtre enfant transparente, qui reste au-dessus de son parent.
let calque = null;
let calqueTimer = null;

// --- panneaux et téléchargements --------------------------------------------

// Tenus ici plutôt que dans un renderer : la barre d'outils et le panneau
// vivent désormais dans deux fenêtres, ils ne peuvent plus se partager un état
// local. Le principal est de toute façon la source de ces informations.
const MAX_TELECHARGEMENTS = 5;
let telechargements = [];

/**
 * Ne garde que les cinq derniers, sans jamais évincer un transfert en cours :
 * sa progression disparaîtrait sous les yeux de qui l'attend.
 */
function purgerTelechargements() {
  const encours = telechargements.filter((d) => d.state === 'progress');
  const finis = telechargements.filter((d) => d.state !== 'progress');
  telechargements = [...encours, ...finis].slice(0, Math.max(MAX_TELECHARGEMENTS, encours.length));
}

function pousserTelechargements() {
  send('downloads:list', telechargements);
}

// Panneau ouvert, et l'ancre sous laquelle le dessiner. L'ancre vient de la
// barre d'outils, dont les coordonnées sont celles du calque : les deux
// fenêtres partagent la même origine.
let panneau = null;

// Le calque qui naît ne reçoit rien avant d'avoir posé ses écouteurs, que React
// installe après `did-finish-load`. Un panneau envoyé avant était perdu : le
// calque devenait réceptif sans rien dessiner et avalait tous les clics de la
// fenêtre. Il annonce donc lui-même qu'il écoute (`overlay:pret`).
let calquePret = false;
// Le calque ne suit le pointeur que s'il a de quoi le recevoir : un message ou
// des suggestions. Sous Windows, une fenêtre qui laisse passer les clics mais
// reçoit les mouvements (`forward`) impose quand même son curseur : posé sur
// toute la fenêtre pour un simple aperçu au survol, il faisait clignoter la
// main des boutons du panneau avec sa flèche à chaque mouvement.
let calqueSuit = false;

/** Rend le calque transparent à la souris, en lui transmettant ses mouvements seulement s'il en a l'usage. */
function calqueTransparent(transparent) {
  if (!calque || calque.isDestroyed()) return;
  if (transparent) calque.setIgnoreMouseEvents(true, { forward: calqueSuit });
  else calque.setIgnoreMouseEvents(false);
}
let attenteCalque = [];
function quandCalquePret(fn) {
  if (calquePret) fn();
  else attenteCalque.push(fn);
}

// Dernière liste de suggestions montrée : le calque qui naît pour l'afficher
// n'a pas encore chargé sa page quand elle part, il la reçoit à son arrivée.
let dernieresSuggestions = null;

// Aperçu montré au survol du panneau, gardé pour le calque qui naîtrait à
// l'instant : le premier survol le crée, il le reçoit dès qu'il écoute.
let dernierApercu = null;

function envoyerApercu(apercu) {
  dernierApercu = apercu;
  if (!apercu) {
    if (calque && !calque.isDestroyed() && calquePret) calque.webContents.send('apercu:etat', null);
    return;
  }
  const c = ensureCalque();
  if (!c) return;
  // Toujours le plus récent : la ligne survolée a pu changer pendant l'attente.
  quandCalquePret(() => c.isDestroyed() || c.webContents.send('apercu:etat', dernierApercu));
  planifierFermetureCalque();
}

// Menus ouverts dans le calque : un identifiant par appel, et la promesse à
// tenir quand le choix revient. Plusieurs peuvent se succéder très vite (un
// clic droit pendant qu'un autre se ferme), d'où la table plutôt qu'une
// unique variable.
let dernierMenu = 0;
let menuEnCours = null;
const menuAttente = new Map();

function pousserPanneau() {
  send('panel:state', panneau);
  majReceptiviteCalque();
}

/**
 * Le calque laisse passer les clics par défaut. Un panneau ouvert doit au
 * contraire les recevoir — y compris le clic à côté, qui le referme.
 */
function majReceptiviteCalque() {
  if (!calque || calque.isDestroyed()) return;
  calqueTransparent(!calquePret || (!panneau && !menuEnCours));
}

// Actions proposées dans un message. La fonction ne peut pas traverser l'IPC :
// le calque renvoie une description, le processus principal l'exécute.
function runToastAction(action) {
  if (!action || typeof action !== 'object') return;
  if (action.kind === 'reveal' && action.path) downloadsMod.reveal(action.path);
  if (action.kind === 'save-password') {
    const attente = motsDePasseEnAttente.get(action.jeton);
    motsDePasseEnAttente.delete(action.jeton);
    if (!attente) return;
    const ok = secrets.enregistrer(attente.accountId, attente.origin, attente.username, attente.password);
    toast(ok ? 'success' : 'error', ok ? t('Mot de passe enregistré') : t('Trousseau indisponible'));
  }
  if (action.kind === 'revenir-sponsor') {
    const saut = sautsEnAttente.get(action.jeton);
    sautsEnAttente.delete(action.jeton);
    if (saut && !saut.page.isDestroyed()) saut.page.send('sponsors:revenir', saut.debut);
  }
}

// Les sauts de sponsor qu'un message propose d'annuler : la page à rembobiner
// et l'instant où elle doit reprendre. On n'en garde que les derniers, un
// message oublié ne sert plus à rien.
const sautsEnAttente = new Map();
let jetonSaut = 0;
const MAX_SAUTS_EN_ATTENTE = 20;

// Mots de passe proposés mais pas encore acceptés. Ils ne vivent qu'ici, en
// mémoire, le temps que l'utilisateur réponde au message — et jamais dans
// l'état poussé au rendu, qui traverse l'IPC en clair.
const motsDePasseEnAttente = new Map();
let jetonMotDePasse = 0;

function syncCalque() {
  if (!calque || calque.isDestroyed() || !win || win.isDestroyed()) return;
  calque.setBounds(win.getContentBounds());
}

function ensureCalque() {
  if (calque && !calque.isDestroyed()) return calque;
  if (!win || win.isDestroyed()) return null;

  calque = new BrowserWindow({
    parent: win,
    frame: false,
    transparent: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    // Sans cela, afficher un message volerait le focus à la page.
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'shell.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Transparente aux clics : la page dessous doit rester utilisable. Les
  // mouvements sont tout de même transmis, ce qui permet au calque de savoir
  // quand le pointeur entre sur un message et de redevenir réceptif.
  calqueSuit = false;
  calqueTransparent(true);
  calque.setBounds(win.getContentBounds());

  const rendererDist = path.join(__dirname, '..', 'renderer', 'dist', 'index.html');
  if (isDev && !fs.existsSync(rendererDist)) calque.loadURL(`${DEV_SERVER}?overlay=1`);
  else calque.loadFile(rendererDist, { search: 'overlay=1' });

  calquePret = false;
  attenteCalque = [];
  // Un rechargement (plantage du rendu) repart sans écouteurs.
  calque.webContents.on('did-start-loading', () => {
    calquePret = false;
    calqueSuit = false;
    majReceptiviteCalque();
  });
  calque.once('ready-to-show', () => {
    if (calque && !calque.isDestroyed()) calque.showInactive();
  });
  calque.on('closed', () => {
    calque = null;
    calquePret = false;
    attenteCalque = [];
    // Un menu meurt avec la fenêtre qui le dessine. Sans ce dénouement, son
    // appelant attendrait indéfiniment et `menuEnCours` resterait vrai — le
    // calque suivant naîtrait en avalant tous les clics.
    for (const [, resoudre] of menuAttente) resoudre(null);
    menuAttente.clear();
    menuEnCours = null;
  });
  return calque;
}

/** Referme le calque quand plus aucun message n'est attendu. */
function planifierFermetureCalque() {
  clearTimeout(calqueTimer);
  calqueTimer = setTimeout(() => {
    // Un panneau ou un menu ouvert vit dans cette fenêtre : la refermer le
    // ferait disparaître sous le doigt de l'utilisateur — et, pour un menu,
    // laisserait l'appelant attendre un choix qui ne viendrait jamais.
    if (panneau || menuEnCours || dernieresSuggestions || dernierApercu) return planifierFermetureCalque();
    if (calque && !calque.isDestroyed()) calque.close();
  }, 15000);
  if (calqueTimer.unref) calqueTimer.unref();
}

// Les deux fenêtres doivent voir le même état : le calque porte désormais des
// panneaux, pas seulement des messages.
function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  if (calque && !calque.isDestroyed()) calque.webContents.send(channel, payload);
}

const pushState = () => send('state:changed', store.load());
function toast(variant, message, action) {
  const c = ensureCalque();
  if (!c) return;
  quandCalquePret(() => c.isDestroyed() || c.webContents.send('app:toast', { variant, message, action }));
  planifierFermetureCalque();
}

// La hauteur de la barre d'outils du shell (`h-11`) moins son trait du bas,
// qui reste visible sous les boutons de la fenêtre.
const HAUTEUR_BARRE = 42;

function createWindow() {
  const state = store.load();
  win = new BrowserWindow({
    width: state.window.width,
    height: state.window.height,
    x: state.window.x ?? undefined,
    y: state.window.y ?? undefined,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#20242c' : '#f5f6f8',
    // Sous Windows, la barre de titre native ne sait être que claire ou
    // sombre : elle tranchait sur un cadre aux couleurs de la page. Elle est
    // donc cachée, la barre d'outils du shell prend sa place (elle est déjà
    // déplaçable), et seuls les trois boutons natifs restent, teints comme
    // elle (`fenetre:barre`). Leur zone est réservée par `titlebar-area-*`.
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'hidden',
    ...(process.platform === 'darwin'
      ? {}
      : {
          titleBarOverlay: {
            color: nativeTheme.shouldUseDarkColors ? '#20242c' : '#f5f6f8',
            symbolColor: nativeTheme.shouldUseDarkColors ? '#f2f2f4' : '#24262d',
            height: HAUTEUR_BARRE
          }
        }),
    // Windows et Linux dessinent le menu dans la fenêtre, juste sous la barre
    // de titre : autant de hauteur volée à la page, pour des entrées déjà
    // accessibles ailleurs. On le masque sans le supprimer — les accélérateurs
    // continuent de fonctionner, et Alt le fait réapparaître. Sur macOS le menu
    // vit dans la barre système : rien à masquer, et l'option y est sans effet.
    autoHideMenuBar: true,
    trafficLightPosition: { x: 16, y: 16 },
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'shell.js'),
      contextIsolation: true,
      nodeIntegration: false,
      // Le preload du shell n'utilise que ipcRenderer et contextBridge, tous
      // deux disponibles en bac à sable : autant l'activer.
      sandbox: true,
      webviewTag: false
    }
  });

  // Le shell n'affiche que sa propre page. Une navigation ou une ouverture de
  // fenêtre depuis celle-ci ne peut être qu'un accident ou une injection : on
  // renvoie systématiquement vers le navigateur du système.
  win.webContents.on('will-navigate', (event, url) => {
    if (url === win.webContents.getURL()) return;
    event.preventDefault();
    if (isExternalUrl(url)) shell.openExternal(url);
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (isExternalUrl(url)) shell.openExternal(url);
    return { action: 'deny' };
  });

  for (const ev of ['move', 'resize', 'maximize', 'unmaximize', 'restore', 'enter-full-screen', 'leave-full-screen']) {
    win.on(ev, syncCalque);
  }
  // Une vidéo en plein écran fait couvrir tout l'écran à la vue : sa géométrie
  // ne vient plus du shell, il faut donc la suivre nous-mêmes.
  for (const ev of ['resize', 'enter-full-screen', 'leave-full-screen']) {
    win.on(ev, () => views.pleinEcran && views.appliquerBounds());
  }
  win.on('minimize', () => calque && !calque.isDestroyed() && calque.hide());
  win.on('restore', () => calque && !calque.isDestroyed() && calque.showInactive());
  win.on('closed', () => {
    if (calque && !calque.isDestroyed()) calque.destroy();
  });

  if (state.window.maximized) win.maximize();
  views.attach(win);
  views.startSleepWatcher();

  views.onEvent = (type, payload) => {
    // Badge et favicon changent très souvent : on envoie le seul delta, pas
    // l'état complet (qui embarque les logos en base64 de tous les clients).
    if (type === 'service-meta') send('service:meta', payload);
    if (type === 'service-slept') send('service:slept', payload);
    if (type === 'split') send('split:state', payload);
    // En écran partagé, cliquer dans l'autre côté le rend actif : le panneau
    // doit le surligner comme s'il avait été choisi dans la liste.
    if (type === 'split-actif' && store.getService(payload.serviceId)) {
      store.load().activeServiceId = payload.serviceId;
      store.save();
      pushState();
    }
    if (type === 'tab-meta') send('tab:meta', payload);
    // Pendant la sortie, les pages meurent avec la fenêtre : ce ne sont pas des
    // onglets à oublier.
    if (type === 'tab-fermee-par-la-page' && !enSortie && win && !win.isDestroyed() && store.getTab(payload.tabId)) {
      closeTab(payload.tabId);
    }
    if (type === 'media-present') send('media:present', payload);
    if (type === 'cadre-couleur') send('cadre:couleur', payload.couleur);
    if (type === 'download-started') {
      telechargements = [
        {
          id: payload.id,
          name: payload.name,
          path: payload.path,
          total: payload.total,
          received: 0,
          state: 'progress',
          annulable: Boolean(payload.annulable)
        },
        ...telechargements
      ];
      purgerTelechargements();
      pousserTelechargements();
    }
    if (type === 'download-progress') {
      telechargements = telechargements.map((d) =>
        d.id === payload.id
          ? {
              ...d,
              // Une vidéo YouTube n'a son vrai titre qu'une fois lue par yt-dlp.
              name: payload.name || d.name,
              detail: payload.detail ?? null,
              received: payload.received,
              total: payload.total || d.total
            }
          : d
      );
      pousserTelechargements();
    }
    if (type === 'download-done') {
      telechargements = telechargements.map((d) =>
        d.id === payload.id
          ? {
              ...d,
              name: payload.name || d.name,
              path: payload.path || d.path,
              detail: null,
              state: payload.state,
              received: payload.total || d.received,
              total: payload.total || d.total
            }
          : d
      );
      purgerTelechargements();
      pousserTelechargements();
      if (payload.state === 'completed') {
        toast('success', t('{nom} téléchargé', { nom: payload.name }), { kind: 'reveal', label: t('Ouvrir le dossier'), path: payload.path });
      } else if (payload.state !== 'cancelled') {
        toast('error', t('Téléchargement interrompu : {nom}', { nom: payload.name }) + (payload.erreur ? ` — ${payload.erreur}` : ''));
      }
    }
    // Un lien `target="_blank"` : la vue demande un onglet, le shell le crée.
    if (type === 'tab-requested') ouvrirSiPasDeRepli(payload);
    // Une vue en arrière-plan continue de naviguer (rechargement, SPA) : sans ce
    // filtre, elle écrase la barre d'URL du service réellement affiché.
    if (type === 'nav-state' && payload.serviceId === views.currentId) send('nav:state', payload);
    if (type === 'load-error') toast('error', t('Chargement impossible : {raison}', { raison: payload.desc }));
  };

  const rendererDist = path.join(__dirname, '..', 'renderer', 'dist', 'index.html');
  if (isDev && !fs.existsSync(rendererDist)) win.loadURL(DEV_SERVER);
  else win.loadFile(rendererDist);

  const reglagesFenetres = {
    isDev,
    devServer: DEV_SERVER,
    rendererDist: fs.existsSync(rendererDist) ? rendererDist : ''
  };
  videomode.configurer({
    ...reglagesFenetres,
    prevenir: (sortie) => send('video:sortie', sortie)
  });
  partageecran.configurer(reglagesFenetres);

  let geometryTimer = null;
  const scheduleGeometry = () => {
    clearTimeout(geometryTimer);
    geometryTimer = setTimeout(persistWindow, 400);
  };
  win.on('resize', scheduleGeometry);
  win.on('move', scheduleGeometry);
  win.on('closed', () => {
    win = null;
  });

  win.once('ready-to-show', () => win.show());

  // On signale la mise à jour, on ne l'installe pas : l'installation silencieuse
  // exige une application signée sur macOS (contrainte de Squirrel.Mac). Le
  // signalement, lui, fonctionne sur les deux plateformes sans certificat.
  const checkUpdateOnFocus = updates.watch((update) => send('update:available', update));
  win.on('focus', checkUpdateOnFocus);

  // Quand la fenêtre redevient active, Chromium rend bien le clavier à la page,
  // mais Electron le donne aussitôt au shell. Les traducteurs (DeepL, Polyglot)
  // envoient leur Ctrl+V dans cet intervalle : mesuré, il tombait dans le shell
  // 2 ms avant qu'un rattrapage sur `focus` de la fenêtre ne rende la main à la
  // page. Il faut donc savoir d'avance qui avait le clavier, et le rendre à
  // l'instant même où le shell le prend — pas après un aller-retour au shell.
  //
  // Seule la page peut prendre le focus au shell dans cette fenêtre (calque et
  // fenêtre vidéo le refusent) : un shell qui le perd pendant que la fenêtre est
  // active l'a cédé à la page.
  let fenetreActive = win.isFocused();
  let clavier = 'page';
  win.on('blur', () => {
    fenetreActive = false;
  });
  win.webContents.on('focus', () => {
    if (fenetreActive) clavier = 'shell';
    else if (clavier === 'page') views.redonnerLeFocus();
  });
  win.webContents.on('blur', () => {
    if (fenetreActive) clavier = 'page';
  });
  // Chromium ignore la demande de focus tant que la fenêtre n'est pas tout à
  // fait active : le rendu ci-dessus ne prend effet qu'au `focus` de la
  // fenêtre, et la touche Ctrl des traducteurs arrive avant. Un collage qui
  // atteint le shell alors que le clavier était à la page lui revient donc.
  win.webContents.on('before-input-event', (event, input) => {
    if (clavier !== 'page' || input.type !== 'keyDown') return;
    if (!(input.control || input.meta) || input.key.toLowerCase() !== 'v') return;
    if (views.collerDansLaPage()) event.preventDefault();
  });
  win.on('focus', () => {
    fenetreActive = true;
    if (clavier === 'page') views.redonnerLeFocus();
  });
}

/**
 * Attend qu'une page fraîchement montée ait fini de charger, puis encore un peu :
 * Slack ou Teams ne dessinent leurs messages qu'après leur propre chargement.
 * Plafonné, pour qu'un service qui ne répond pas ne bloque pas le tour.
 */
function pageChargee(wc) {
  return new Promise((resolve) => {
    const fin = () => setTimeout(resolve, 2500);
    const garde = setTimeout(resolve, 15000);
    if (!wc.isLoading()) return clearTimeout(garde), fin();
    wc.once('did-stop-loading', () => {
      clearTimeout(garde);
      fin();
    });
  });
}

function persistWindow() {
  if (!win || win.isDestroyed()) return;
  const state = store.load();
  state.window.maximized = win.isMaximized();
  if (!win.isMaximized() && !win.isFullScreen()) {
    const [width, height] = win.getSize();
    const [x, y] = win.getPosition();
    Object.assign(state.window, { width, height, x, y });
  }
  store.save();
}

// Restaure le dernier service consulté.
async function restoreActive() {
  const state = store.load();
  // En mode navigateur, c'est l'onglet courant qui occupe la fenêtre : les
  // services restent chargés en arrière-plan, on ne les détruit pas.
  if (state.browserMode) {
    // Démarrer en mode navigateur sans onglet donnerait une fenêtre vide :
    // le toggle en crée un, le démarrage doit en faire autant.
    if (state.tabs.length === 0) store.addTab();
    const tabId = state.activeTabId || (state.tabs[0] && state.tabs[0].id);
    if (tabId) await views.showTab(tabId);
    else views.hide();
    return;
  }
  const serviceId = state.activeServiceId || (state.services[0] && state.services[0].id);
  if (serviceId) await views.show(serviceId);
  else views.hide();
}


/** Deux adresses désignent-elles la même page ? La barre finale ne compte pas. */
function memeAdresse(a, b) {
  if (!a || !b) return false;
  const net = (u) => u.replace(/\/+$/, '');
  return net(a) === net(b);
}

/**
 * Ouvre un onglet, sauf si le site s'est déjà déplacé tout seul.
 *
 * Refuser l'ouverture fait renvoyer `null` à `window.open()`. Beaucoup de
 * sites y voient un bloqueur de fenêtres et se replient sur une navigation
 * dans la page courante — on obtenait alors la même page à deux endroits.
 * On laisse donc passer un instant : si la vue d'origine est arrivée à
 * destination d'elle-même, il n'y a plus d'onglet à ouvrir.
 */
const DELAI_REPLI = 600;

function ouvrirSiPasDeRepli({ url, sourceId }) {
  if (!sourceId) return openTab(url);
  setTimeout(() => {
    if (memeAdresse(views.urlOf(sourceId), url)) return;
    openTab(url);
  }, DELAI_REPLI);
}

// Ouvre un onglet et l'affiche. Utilisé par le bouton « Nouvel onglet » comme
// par les liens `target="_blank"` des pages.
// Une même adresse demandée deux fois de suite vient presque toujours d'un
// seul geste : un lien qui porte `target="_blank"` et dont le site rappelle
// `window.open()` par-dessus. On rouvre alors l'onglet déjà créé.
let derniereOuverture = { url: null, at: 0, id: null };
const DELAI_DOUBLON = 1500;

async function selectService(id) {
  if (!store.getService(id)) return;
  store.load().activeServiceId = id;
  store.save();
  pushState();
  await views.show(id);
}

async function selectTab(id) {
  if (!store.getTab(id)) return;
  store.load().activeTabId = id;
  store.save();
  pushState();
  await views.showTab(id);
}

async function closeTab(id) {
  views.destroyTab(id);
  views.oublierApercu(id);
  const nextId = store.removeTab(id);
  // Fermer le dernier onglet ne doit pas laisser une fenêtre vide : on en
  // rouvre un neuf, comme n'importe quel navigateur.
  if (!nextId) {
    await openTab();
    return;
  }
  store.load().activeTabId = nextId;
  store.save();
  pushState();
  await views.showTab(nextId);
}

async function openTab(url) {
  const maintenant = Date.now();
  if (url && url === derniereOuverture.url && maintenant - derniereOuverture.at < DELAI_DOUBLON) {
    const existant = store.getTab(derniereOuverture.id);
    if (existant) {
      derniereOuverture.at = maintenant;
      store.load().activeTabId = existant.id;
      store.save();
      pushState();
      await views.showTab(existant.id);
      return existant;
    }
  }

  const tab = store.addTab(url);
  derniereOuverture = { url: url || null, at: maintenant, id: tab.id };
  store.load().browserMode = true;
  store.save();
  pushState();
  await views.showTab(tab.id);
  return tab;
}

// Ce que l'utilisateur tape dans la barre : une URL si ça y ressemble, une
// recherche sinon. Sans ce filtre, « meteo amiens » deviendrait une adresse.
function toNavigableUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  if (raw === START_URL || raw === 'hublink://start/') return START_URL;
  // Un schéma exotique (file:, javascript:, data:) n'a rien à faire ici.
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  const looksLikeHost = /^[^\s/]+\.[^\s/]{2,}(\/|$)/.test(raw) || raw.startsWith('localhost');
  if (looksLikeHost) return `https://${raw}`;
  return `https://www.google.com/search?q=${encodeURIComponent(raw)}`;
}

// --- IPC -------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('state:get', () => store.load());

  // On pilote `nativeTheme` plutôt que d'imposer une classe côté renderer :
  // cela aligne aussi les menus natifs et les boîtes de dialogue système, et le
  // renderer n'a plus qu'à écouter `prefers-color-scheme`.
  ipcMain.handle('app:set-theme', (_e, theme) => {
    const value = ['system', 'light', 'dark'].includes(theme) ? theme : 'system';
    store.load().theme = value;
    nativeTheme.themeSource = value;
    store.save();
    pushState();
  });

  ipcMain.handle('app:set-language', (_e, language) => {
    const value = ['system', 'fr', 'en'].includes(language) ? language : 'system';
    store.load().language = value;
    i18n.setLanguage(value);
    buildMenu();
    store.save();
    pushState();
  });

  // Le logo est réduit à 128 px et stocké en data URI dans la config : cela
  // évite un chemin `file://` que la CSP du renderer refuserait, et garde les
  // comptes autonomes (pas de fichier externe à retrouver).
  ipcMain.handle('account:pick-avatar', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t('Choisir un logo'),
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }],
      properties: ['openFile']
    });
    if (canceled || !filePaths[0]) return null;

    const image = nativeImage.createFromPath(filePaths[0]);
    if (image.isEmpty()) {
      toast('error', t("Ce fichier n'est pas une image lisible"));
      return null;
    }
    const { width, height } = image.getSize();
    const side = Math.min(128, Math.max(width, height));
    return image.resize({ width: side, height: side, quality: 'best' }).toDataURL();
  });

  // Le filtre porte sur une sélection de comptes : tous, un seul, ou plusieurs.
  // Si le service affiché en sort, on bascule sur le premier de la sélection
  // plutôt que de laisser une page hors contexte.
  ipcMain.handle('account:filter', async (_e, ids) => {
    const state = store.load();
    store.setAccountFilter(Array.isArray(ids) ? ids : []);
    pushState();

    const visibles = store.visibleServices();
    if (!visibles.some((s) => s.id === state.activeServiceId)) {
      state.activeServiceId = visibles[0] ? visibles[0].id : null;
      store.save();
      pushState();
      await restoreActive();
    }
  });

  // Pastille de non-lus hors de l'app. Le dessin vient du renderer : le process
  // principal n'a pas de canvas, et Windows exige une vraie image (là où macOS
  // et Linux se contentent d'un nombre).
  let lastTotal = 0;
  // Emis par le preload invité quand une webapp appelle `navigator.setAppBadge`.
  ipcMain.on('badge:set', (event, count) => views.applyBadgeFromApi(event.sender, count));

  ipcMain.on('panel:toggle', (_e, { kind, anchor }) => {
    if (panneau && panneau.kind === kind) panneau = null;
    else {
      ensureCalque();
      panneau = { kind, anchor };
      planifierFermetureCalque();
    }
    pousserPanneau();
  });

  // Le calque ne peut pas ouvrir une modale de la fenêtre principale : il lui
  // demande de le faire.
  ipcMain.on('settings:accounts', () => send('app:shortcut', { type: 'accounts' }));
  ipcMain.on('settings:extensions', () => send('app:shortcut', { type: 'extensions' }));

  // Le calque ne prend jamais le clavier (`focusable: false`) : le nom d'une
  // vue se tape dans une modale de la fenêtre principale.
  ipcMain.on('view:nommer', () => send('app:shortcut', { type: 'save-view' }));

  ipcMain.handle('view:save', (_e, data) => {
    const vue = store.addView(data || {});
    pushState();
    return vue;
  });

  ipcMain.handle('view:remove', (_e, id) => {
    store.removeView(id);
    pushState();
  });

  ipcMain.on('panel:close', () => {
    if (!panneau) return;
    panneau = null;
    pousserPanneau();
  });

  // --- vidéos YouTube -------------------------------------------------------

  const dossierVideos = () => store.load().dossierVideos || app.getPath('downloads');

  ipcMain.handle('videos:dossier', () => dossierVideos());

  ipcMain.handle('videos:choisir-dossier', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: t('Dossier des vidéos téléchargées'),
      defaultPath: dossierVideos(),
      properties: ['openDirectory', 'createDirectory']
    });
    if (r.canceled || !r.filePaths[0]) return dossierVideos();
    store.load().dossierVideos = r.filePaths[0];
    store.save();
    pushState();
    return r.filePaths[0];
  });

  // Revenir aux Téléchargements du système : utile si le dossier choisi
  // était sur un disque qu'on a débranché.
  ipcMain.handle('videos:dossier-par-defaut', () => {
    store.load().dossierVideos = null;
    store.save();
    pushState();
    return dossierVideos();
  });

  ipcMain.handle('videos:ouvrir-dossier', () => {
    const d = dossierVideos();
    fs.mkdirSync(d, { recursive: true });
    return shell.openPath(d);
  });

  ipcMain.on('videos:telecharger', (_e, { url, format, titre }) => {
    if (!videos.estVideoYouTube(url)) return;
    // La page qu'on regarde prête sa session : ses cookies évitent que YouTube
    // ne prenne yt-dlp pour un robot. Elle peut être sortie en mode vidéo,
    // d'où la recherche par adresse avant la vue courante.
    const page =
      webContents.getAllWebContents().find((w) => !w.isDestroyed() && w.getURL() === url) ||
      views.current?.webContents;
    videos.telecharger({ url, format, titre, dossier: dossierVideos(), session: page?.session }, views.onEvent);
  });

  ipcMain.on('videos:annuler', (_e, id) => videos.annuler(id));

  ipcMain.on('downloads:clear', () => {
    telechargements = [];
    panneau = null;
    pousserPanneau();
    pousserTelechargements();
  });

  ipcMain.on('overlay:pret', (e) => {
    if (!calque || calque.isDestroyed() || e.sender !== calque.webContents) return;
    calque.webContents.send('downloads:list', telechargements);
    calque.webContents.send('panel:state', panneau);
    calque.webContents.send('suggestions:etat', dernieresSuggestions);
    calque.webContents.send('apercu:etat', dernierApercu);
    calquePret = true;
    majReceptiviteCalque();
    const enAttente = attenteCalque;
    attenteCalque = [];
    for (const fn of enAttente) fn();
  });

  ipcMain.on('overlay:interactive', (_e, on) => {
    // Un panneau ou un menu ouvert impose sa réceptivité : le suivi du
    // pointeur, qui ne connaît que les messages, la lèverait sans le savoir et
    // rendrait le menu incliquable.
    if (panneau || menuEnCours) return;
    calqueTransparent(!on);
  });

  ipcMain.on('overlay:suivre', (e, on) => {
    if (!calque || calque.isDestroyed() || e.sender !== calque.webContents) return;
    calqueSuit = Boolean(on);
    majReceptiviteCalque();
  });

  // Le pointeur vient d'entrer dans une page. Le shell et le calque n'ont pas
  // vu le pointeur les quitter — la vue native le leur cache — et gardent leur
  // dernier élément survolé allumé. On leur signifie son départ.
  ipcMain.on('guest:pointeur', () => {
    if (dernierApercu) envoyerApercu(null);
    const conge = { type: 'mouseLeave', x: 0, y: 0 };
    if (win && !win.isDestroyed()) win.webContents.sendInputEvent(conge);
    if (calque && !calque.isDestroyed()) calque.webContents.sendInputEvent(conge);
  });

  ipcMain.on('overlay:action', (_e, action) => runToastAction(action));

  videomode.brancherIpc();
  partageecran.brancherIpc();

  // Une page propose un mot de passe : on ne l'enregistre PAS, on demande.
  ipcMain.on('password:offer', (event, { origin, username, password }) => {
    if (!password) return;
    const serviceId = views.idDe(event.sender);
    const compte = serviceId ? store.accountOf(serviceId) : null;
    if (!compte) return console.warn('[secrets] proposition ignorée : vue inconnue');
    // Sans trousseau, on ne peut pas chiffrer — et on ne veut pas écrire en
    // clair. Le dire, plutôt que de laisser croire que la fonction n'existe pas.
    if (!secrets.disponible()) {
      return toast('error', t('Trousseau du système indisponible : mot de passe non enregistrable'));
    }

    // Déjà connu et inchangé : inutile de reposer la question à chaque
    // connexion.
    const connu = secrets.recuperer(compte.id, origin);
    if (connu && connu.username === username && connu.password === password) return;

    const jeton = String(++jetonMotDePasse);
    motsDePasseEnAttente.set(jeton, { accountId: compte.id, origin, username, password });
    // ponytail: pas d'expiration — la Map se vide au clic ou à la fermeture de
    // l'app. À revoir si on garde un jour l'application ouverte des semaines.
    const hote = origin.replace(/^https?:\/\//, '');
    toast('success', t('Enregistrer le mot de passe pour {hote} ?', { hote }), {
      kind: 'save-password',
      label: t('Enregistrer'),
      jeton
    });
  });

  ipcMain.on('app:badge', (_e, { total, overlay }) => {
    if (typeof app.setBadgeCount === 'function') app.setBadgeCount(total > 0 ? total : 0);

    if (win && !win.isDestroyed() && process.platform === 'win32') {
      win.setOverlayIcon(
        overlay ? nativeImage.createFromDataURL(overlay) : null,
        total > 0 ? t('{n} non-lus', { n: total }) : ''
      );
    }
    // Un signal supplémentaire quand l'app n'a pas le focus : sans cela, une
    // pastille de dock passe facilement inaperçue.
    if (win && !win.isDestroyed() && total > lastTotal && !win.isFocused()) win.flashFrame(true);
    if (total === 0 && win && !win.isDestroyed()) win.flashFrame(false);
    lastTotal = total;
  });

  ipcMain.handle('capture:page', async (_e, { fullPage, toClipboard }) => {
    if (!views.current) return null;
    const service = store.getService(store.load().activeServiceId);
    try {
      const image = await capture.capture(views.current.webContents, { fullPage });
      if (image.isEmpty()) throw new Error('capture vide');
      if (toClipboard) {
        capture.copyToClipboard(image);
        toast('success', t('Capture copiée dans le presse-papiers'));
        return 'clipboard';
      }
      const saved = await capture.saveToFile(win, image, service && service.name);
      if (saved) toast('success', t('Capture enregistrée'));
      return saved;
    } catch (err) {
      toast('error', t('Capture impossible : {raison}', { raison: err.message }));
      return null;
    }
  });

  ipcMain.handle('app:set-sleep', (_e, minutes) => {
    const value = Number(minutes);
    store.load().sleepAfterMinutes = Number.isFinite(value) && value > 0 ? value : 0;
    store.save();
    pushState();
  });

  // Même traitement que les logos de compte : réduit et stocké en data URI,
  // donc pas de chemin `file://` que la CSP du renderer refuserait.
  ipcMain.handle('service:pick-icon', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t('Choisir une icône'),
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif'] }],
      properties: ['openFile']
    });
    if (canceled || !filePaths[0]) return null;

    const image = nativeImage.createFromPath(filePaths[0]);
    if (image.isEmpty()) {
      toast('error', t("Ce fichier n'est pas une image lisible"));
      return null;
    }
    const { width, height } = image.getSize();
    const side = Math.min(64, Math.max(width, height));
    return image.resize({ width: side, height: side, quality: 'best' }).toDataURL();
  });

  ipcMain.handle('account:add', (_e, data) => {
    const account = store.addAccount(data);
    pushState();
    return account;
  });

  ipcMain.handle('account:update', (_e, { id, patch }) => {
    store.updateAccount(id, patch);
    pushState();
  });

  ipcMain.handle('account:remove', async (_e, id) => {
    const account = store.getAccount(id);
    if (!account) return;
    if (store.load().accounts.length <= 1) {
      toast('error', t('Impossible de supprimer le dernier compte'));
      return;
    }
    const attached = store.load().services.filter((s) => s.accountId === id);
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: [t('Annuler'), t('Supprimer')],
      defaultId: 0,
      cancelId: 0,
      message: t('Supprimer le compte « {nom} » ?', { nom: account.name }),
      detail: attached.length
        ? t('{n} service(s) rattaché(s) seront retirés, ainsi que la session (cookies, connexions).', { n: attached.length })
        : t('Sa session (cookies, connexions) sera perdue.')
    });
    if (response !== 1) return;

    const session = views.getSession(id);
    views.destroyAccount(id);
    if (session) await session.clearStorageData().catch(() => {});
    store.removeAccount(id);
    pushState();
    await restoreActive();
  });

  ipcMain.handle('service:add', async (_e, data) => {
    const service = store.addService(data);
    if (!service) return null;
    pushState();
    await views.show(service.id);
    return service;
  });

  ipcMain.handle('service:update', async (_e, { id, patch }) => {
    const before = store.getService(id);
    // L'URL, le compte et le user-agent ne s'appliquent qu'au chargement de la
    // page : la vue existante doit être recréée. `openLinks` est relu à chaud.
    const needsReload =
      before &&
      ((patch.url && patch.url !== before.url) ||
        (patch.accountId && patch.accountId !== before.accountId) ||
        (patch.spoofChrome !== undefined && patch.spoofChrome !== before.spoofChrome));
    store.updateService(id, patch);
    pushState();
    if (needsReload) {
      views.destroyService(id);
      if (store.load().activeServiceId === id) await views.show(id);
    }
  });

  ipcMain.handle('service:remove', async (_e, id) => {
    views.destroyService(id);
    views.oublierApercu(id);
    store.removeService(id);
    pushState();
    await restoreActive();
  });

  ipcMain.handle('service:select', (_e, id) => selectService(id));

  // Mise en sommeil à la main : même chose que le balayage automatique, sans
  // attendre le délai ni se soucier de `keepAwake` — c'est un geste explicite.
  // Relecture : on copie, on ne remplit pas. Décider à quelle page confier un
  // mot de passe est le vrai risque, et ce n'est pas un bouton « copier » qui
  // doit le prendre.
  ipcMain.handle('password:copy', (_e, serviceId) => {
    const service = store.getService(serviceId);
    const compte = service && store.accountOf(serviceId);
    if (!service || !compte) return false;
    let origin;
    try {
      origin = new URL(service.url).origin;
    } catch {
      return false;
    }
    const trouve = secrets.recuperer(compte.id, origin);
    if (!trouve) {
      toast('error', t('Aucun mot de passe enregistré pour {nom}', { nom: service.name }));
      return false;
    }
    clipboard.writeText(trouve.password);
    toast('success', t('Mot de passe de {nom} copié', { nom: service.name }));
    return true;
  });

  ipcMain.handle('service:sleep', (_e, id) => {
    if (!store.getService(id) || !views.views.has(id)) return;
    views.destroyService(id);
    send('service:slept', { serviceId: id });
    // La vue courante venait de disparaître : il faut réafficher quelque chose.
    if (store.load().activeServiceId === id) return restoreActive();
  });

  ipcMain.handle('service:reorder', (_e, orderedIds) => {
    store.reorderServices(orderedIds);
    pushState();
  });

  ipcMain.handle('account:reorder', (_e, orderedIds) => {
    store.reorderAccounts(orderedIds);
    pushState();
  });

  ipcMain.handle('account:collapse', (_e, { id, collapsed }) => {
    store.setAccountCollapsed(id, collapsed);
    pushState();
  });

  // --- navigateur neutre ---------------------------------------------------

  // --- écran partagé ---------------------------------------------------------

  ipcMain.handle('split:etat', () =>
    views.split ? { ...views.split.ids, actif: views.split.actif } : null
  );
  ipcMain.handle('split:ouvrir', async (_e, id) => {
    if (store.load().browserMode || !store.getService(id)) return;
    await views.ouvrirACote(id);
  });
  ipcMain.handle('split:fermer', (_e, cote) => {
    if (cote === 'gauche' || cote === 'droite') views.fermerCote(cote);
  });
  ipcMain.on('layout:split-bounds', (_e, bounds) => views.setBoundsCotes(bounds));

  /**
   * Les deux pages figées, le temps d'une modale ou d'un glissement de la
   * séparation : chaque côté garde son image à sa place.
   */
  ipcMain.handle('view:stills', async () => {
    if (!views.split) return null;
    const image = async (id) => {
      const vue = views.views.get(id);
      if (!vue || vue.webContents.isDestroyed()) return null;
      try {
        const img = await vue.webContents.capturePage();
        if (img.isEmpty()) return null;
        const { width } = img.getSize();
        return `data:image/jpeg;base64,${(width > 900 ? img.resize({ width: 900 }) : img).toJPEG(55).toString('base64')}`;
      } catch {
        return null;
      }
    };
    const [gauche, droite] = await Promise.all([image(views.split.ids.gauche), image(views.split.ids.droite)]);
    return { gauche, droite };
  });

  ipcMain.handle('browser:toggle', async (_e, on) => {
    const state = store.load();
    const next = (typeof on === 'boolean' ? on : !state.browserMode) && state.fonctions.navigateur;
    store.setBrowserMode(next);
    pushState();
    await restoreActive();
    return next;
  });

  ipcMain.handle('tab:add', async (_e, url) => openTab(url));

  ipcMain.handle('browser:set-block-ads', (_e, on) => {
    store.load().blockAds = Boolean(on);
    store.save();
    pushState();
  });

  // --- séquences sponsorisées ----------------------------------------------

  ipcMain.handle('sponsors:passages', (_e, idVideo) =>
    store.load().skipSponsors ? sponsors.passages(idVideo) : []
  );

  // Un message pour chaque saut, sans quoi une vidéo qui avance d'un coup
  // ressemble à un bug. Seulement pour la page qu'on regarde : un sponsor sauté
  // dans un service laissé en fond n'a pas à s'afficher par-dessus un autre.
  ipcMain.on('sponsors:passe', (e, saut) => {
    if (!views.current || views.current.webContents !== e.sender) return;
    const debut = Number(saut && saut.debut);
    if (!Number.isFinite(debut)) return;
    const jeton = String(++jetonSaut);
    sautsEnAttente.set(jeton, { page: e.sender, debut });
    if (sautsEnAttente.size > MAX_SAUTS_EN_ATTENTE) sautsEnAttente.delete(sautsEnAttente.keys().next().value);
    toast('success', saut.categorie === 'selfpromo' ? t('Autopromotion passée') : t('Sponsor passé'), {
      kind: 'revenir-sponsor',
      label: t('Revenir'),
      jeton
    });
  });

  ipcMain.handle('app:set-skip-sponsors', (_e, on) => {
    const state = store.load();
    state.skipSponsors = Boolean(on);
    store.save();
    pushState();
    // Les pages déjà ouvertes l'apprennent tout de suite : sans cela, une vidéo
    // en cours continuerait de sauter jusqu'à la suivante.
    for (const page of webContents.getAllWebContents()) {
      if (!page.isDestroyed()) page.send('sponsors:reglage', state.skipSponsors);
    }
  });

  // --- Trame -----------------------------------------------------------------

  ipcMain.handle('trame:cle-etat', () => ({ cle: trame.aUneCle(), chiffrement: trame.disponible() }));
  ipcMain.handle('trame:cle', (_e, valeur) => (valeur ? trame.enregistrerCle(valeur) : (trame.oublierCle(), true)));

  /** Les services d'un compte, et lesquels ont une page à lire. */
  ipcMain.handle('trame:services', (_e, accountId) =>
    store
      .load()
      .services.filter((s) => s.accountId === accountId)
      .map((s) => {
        const vue = views.views.get(s.id);
        return { id: s.id, nom: s.name, charge: Boolean(vue && !vue.webContents.isDestroyed()) };
      })
  );

  ipcMain.handle('trame:demander', async (e, { accountId, question, historique, exclus }) => {
    const pages = store
      .load()
      .services.filter((s) => s.accountId === accountId && !(exclus || []).includes(s.id))
      .map((s) => ({ id: s.id, nom: s.name, webContents: views.views.get(s.id)?.webContents }))
      .filter((p) => p.webContents && !p.webContents.isDestroyed());
    try {
      const reponse = await trame.demander({
        question: String(question || '').slice(0, 2000),
        historique,
        pages,
        etape: (etape) => !e.sender.isDestroyed() && e.sender.send('trame:etape', etape)
      });
      return { ok: true, ...reponse };
    } catch (err) {
      return { ok: false, code: err.code || 'inconnu', message: err.code ? err.message : t('Trame a rencontré un problème.') };
    }
  });

  /**
   * Le tour du matin d'un client : ses services qui ont des non-lus. Un service
   * en veille n'a pas de page ; on la monte en arrière-plan, sans l'afficher,
   * et on laisse à la webapp le temps de dessiner ses messages.
   */
  ipcMain.handle('trame:tour', async (e, accountId) => {
    const services = store.load().services.filter((s) => s.accountId === accountId && s.badge > 0);
    const etape = (x) => !e.sender.isDestroyed() && e.sender.send('trame:etape', { ...x, accountId });
    const pages = [];
    for (const s of services) {
      let vue = views.views.get(s.id);
      if (!vue || vue.webContents.isDestroyed()) {
        etape({ type: 'reveil', id: s.id });
        vue = await views.ensureView(s.id);
        if (!vue) continue;
        await pageChargee(vue.webContents);
      }
      pages.push({ id: s.id, nom: s.name, webContents: vue.webContents });
    }
    try {
      return { ok: true, ...(await trame.resumerClient({ pages, etape })) };
    } catch (err) {
      return { ok: false, code: err.code || 'inconnu', message: err.code ? err.message : t('Trame a rencontré un problème.') };
    }
  });

  ipcMain.on('media:presence', (e, present) => {
    views.signalerMedia(views.idDe(e.sender), Boolean(present));
  });

  // --- ambiance YouTube ------------------------------------------------------

  ipcMain.handle('ambiance:actif', () => store.load().ambiance);

  // --- revenir au précédent, aperçus au survol --------------------------------

  ipcMain.handle('app:set-raccourci-precedent', (_e, reglage) => {
    const valide = store.raccourciValide(reglage);
    if (!valide) return false;
    store.load().raccourciPrecedent = valide;
    store.save();
    pushState();
    return true;
  });

  ipcMain.on('raccourci:pause', (_e, on) => raccourcis.pause(on));

  ipcMain.handle('app:set-apercus', (_e, on) => {
    const state = store.load();
    state.apercus = Boolean(on);
    // Couper l'aperçu, c'est aussi ne plus garder d'images des pages.
    if (!state.apercus) views.apercus.clear();
    store.save();
    pushState();
  });

  // Les boutons de la fenêtre prennent la couleur de la barre d'outils.
  ipcMain.on('fenetre:barre', (e, couleurs) => {
    if (process.platform === 'darwin' || !win || win.isDestroyed() || e.sender !== win.webContents) return;
    const hex = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
    if (!couleurs || !hex(couleurs.fond) || !hex(couleurs.symboles)) return;
    win.setTitleBarOverlay({ color: couleurs.fond, symbolColor: couleurs.symboles, height: HAUTEUR_BARRE });
  });

  ipcMain.handle('app:set-cadre-couleur', (_e, on) => {
    const state = store.load();
    state.cadreCouleur = Boolean(on);
    store.save();
    pushState();
    // Rallumé : la couleur de la page affichée repart aussitôt, sans attendre le relevé suivant.
    if (state.cadreCouleur) views.cadre.relancer();
  });

  ipcMain.on('apercu:montrer', (_e, demande) => {
    const state = store.load();
    const id = demande && demande.id;
    const ancre = demande && demande.ancre;
    if (!state.apercus || typeof id !== 'string' || !ancre) return;
    // Ce qui est déjà à l'écran n'a pas besoin d'aperçu.
    if (id === views.currentId || views.coteDe(id)) return envoyerApercu(null);
    const service = store.getService(id);
    const onglet = service ? null : store.getTab(id);
    if (!service && !onglet) return;
    const adresse = service ? service.url : onglet.url;
    let hote = '';
    try {
      hote = new URL(views.urlOf(id) || adresse).hostname.replace(/^www\./, '');
    } catch {}
    const compte = service ? store.accountOf(id) : null;
    // Mode discret : les autres clients sont floutés dans le panneau pendant un
    // partage d'écran. Leur page ne doit pas s'afficher en grand à côté.
    if (state.discreet && service) {
      const montre =
        state.activeAccountIds.length === 1
          ? state.activeAccountIds[0]
          : store.accountOf(state.activeServiceId)?.id;
      if (service.accountId !== montre) return envoyerApercu(null);
    }
    envoyerApercu({
      id,
      nom: service ? service.name : onglet.title || hote,
      hote,
      couleur: compte ? compte.color : null,
      image: views.apercus.get(id) || null,
      enVeille: !views.views.has(id),
      ancre: {
        x: Number(ancre.x) || 0,
        y: Number(ancre.y) || 0,
        width: Number(ancre.width) || 0,
        height: Number(ancre.height) || 0
      }
    });
  });

  ipcMain.on('apercu:cacher', () => {
    if (dernierApercu) envoyerApercu(null);
  });

  ipcMain.handle('app:set-ambiance', (_e, on) => {
    const state = store.load();
    state.ambiance = Boolean(on);
    store.save();
    pushState();
    for (const page of webContents.getAllWebContents()) {
      if (!page.isDestroyed()) page.send('ambiance:reglage', state.ambiance);
    }
  });

  ipcMain.handle('tab:select', (_e, id) => selectTab(id));
  ipcMain.handle('tab:close', (_e, id) => closeTab(id));

  ipcMain.handle('layout:toggle-sidebar', (_e, collapsed) => {
    const state = store.load();
    state.sidebarCollapsed = typeof collapsed === 'boolean' ? collapsed : !state.sidebarCollapsed;
    store.save();
    pushState();
  });

  ipcMain.on('layout:bounds', (_e, bounds) => views.setBounds(bounds));
  ipcMain.on('layout:overlay', (_e, active) => views.setOverlay(active));

  /**
   * Fige la page derrière une modale.
   *
   * Une modale doit masquer la vue web, sinon elle s'ouvre derrière elle. Mais
   * la masquer laissait un trou : la page disparaissait le temps du dialogue,
   * et revenait d'un coup — un clignotement d'une seconde, signalé comme un
   * bug. On rend donc une image de la page, que le shell affiche derrière la
   * modale : la vue peut disparaître sans que rien ne bouge à l'écran.
   *
   * Demi-résolution et JPEG : l'image est floutée à l'arrivée, sa finesse ne
   * sert à rien, et un PNG pleine taille ferait passer plusieurs mégaoctets
   * par l'IPC à chaque ouverture.
   */
  ipcMain.handle('view:still', async () => {
    if (!views.current) return null;
    try {
      const image = await views.current.webContents.capturePage();
      if (image.isEmpty()) return null;
      const { width } = image.getSize();
      const reduite = width > 900 ? image.resize({ width: 900 }) : image;
      return `data:image/jpeg;base64,${reduite.toJPEG(55).toString('base64')}`;
    } catch {
      // Une vue qui n'a pas encore peint refuse la capture : la modale
      // s'ouvrira sur le fond du shell, comme avant.
      return null;
    }
  });

  // Menus natifs : ils se dessinent au-dessus des WebContentsView, contrairement
  // à un menu HTML du shell qui serait masqué par la page.
  /**
   * Les menus étaient natifs faute de pouvoir dessiner au-dessus de la vue web.
   * La fenêtre de calque lève cette contrainte : ils sont désormais en HTML,
   * donc animés et cohérents avec le reste, au prix du rendu système.
   *
   * L'API ne change pas — on rend toujours une promesse portant l'identifiant
   * choisi — pour que les appelants n'aient rien à savoir de ce déménagement.
   */
  ipcMain.handle('menu:popup', async (_e, items) => {
    const c = ensureCalque();
    if (!c) return null;

    // Le menu s'ouvre là où est le pointeur, comme le faisait le menu natif.
    // `getCursorScreenPoint` est en coordonnées écran : le calque, lui, pense
    // en coordonnées de son contenu.
    const curseur = screen.getCursorScreenPoint();
    const zone = c.getContentBounds();
    const ancre = { x: curseur.x - zone.x, y: curseur.y - zone.y };

    const id = ++dernierMenu;
    menuEnCours = id;
    majReceptiviteCalque();

    quandCalquePret(() => c.isDestroyed() || c.webContents.send('menu:open', { id, items, ancre }));

    return new Promise((resolve) => {
      menuAttente.set(id, resolve);
    });
  });

  ipcMain.on('menu:pick', (_e, { id, picked }) => {
    const resoudre = menuAttente.get(id);
    if (!resoudre) return;
    menuAttente.delete(id);
    if (menuEnCours === id) menuEnCours = null;
    majReceptiviteCalque();
    planifierFermetureCalque();
    resoudre(picked ?? null);
  });

  ipcMain.handle('nav:back', () => views.withCurrent((wc) => wc.navigationHistory.goBack()));
  ipcMain.handle('nav:forward', () => views.withCurrent((wc) => wc.navigationHistory.goForward()));
  ipcMain.handle('nav:reload', (_e, hard) =>
    views.withCurrent((wc) => (hard ? wc.reloadIgnoringCache() : wc.reload()))
  );
  ipcMain.handle('nav:stop', () => views.withCurrent((wc) => wc.stop()));
  ipcMain.handle('nav:devtools', () => views.withCurrent((wc) => wc.toggleDevTools()));
  ipcMain.handle('nav:home', () => {
    const state = store.load();
    if (state.browserMode) return views.withCurrent((wc) => wc.loadURL(store.BROWSER_HOME));
    const service = store.getService(state.activeServiceId);
    if (service) views.withCurrent((wc) => wc.loadURL(service.url));
  });

  // Saisie de la barre d'adresse : réservée au mode navigateur, pour qu'un
  // service reste bien ancré sur son domaine.
  ipcMain.handle('nav:go', (_e, input) => {
    if (!store.load().browserMode) return;
    const url = toNavigableUrl(input);
    if (url) views.withCurrent((wc) => wc.loadURL(url));
  });

  // Les suggestions de la barre d'adresse. Le principal tient la liste : le
  // champ vit dans une fenêtre et la liste dans une autre, et il faut que les
  // deux désignent toujours la même ligne.
  const suggestionsBarre = suggestions.creer({
    diffuser: (etat) => {
      dernieresSuggestions = etat;
      if (etat) {
        ensureCalque();
        planifierFermetureCalque();
      }
      send('suggestions:etat', etat);
    },
    naviguer: (saisie) => {
      if (!store.load().browserMode) return;
      const url = toNavigableUrl(saisie);
      if (url) views.withCurrent((wc) => wc.loadURL(url));
    }
  });
  ipcMain.on('suggestions:demander', (_e, demande) => suggestionsBarre.demander(demande || {}));
  ipcMain.on('suggestions:deplacer', (_e, delta) => suggestionsBarre.deplacer(Number(delta) || 0));
  ipcMain.on('suggestions:survoler', (_e, index) => suggestionsBarre.survoler(Number(index)));
  ipcMain.on('suggestions:choisir', (_e, choix) => suggestionsBarre.choisir(choix || {}));
  ipcMain.on('suggestions:fermer', () => suggestionsBarre.fermer());

  // Le mode vidéo sort la page dans une fenêtre à part, avec nos commandes.
  // Les lecteurs enfermés dans un cadre tiers gardent l'incrustation de
  // Chromium : notre fenêtre ne saurait pas ne montrer que leur vidéo.
  ipcMain.handle('media:pip', async () => {
    const r = await videomode.basculer();
    if (r === 'aucune' || r === 'aucune-vue') {
      const secours = await views.togglePictureInPicture();
      if (secours === 'aucune') toast('error', t('Aucune vidéo sur cette page'));
      else if (typeof secours === 'string' && secours.startsWith('erreur:')) {
        toast('error', t('Sortie impossible : {raison}', { raison: secours.slice(7) }));
      }
      return secours;
    }
    return r;
  });

  ipcMain.handle('update:check', () => updates.check());

  // --- favoris, apparence, telechargements, mise a jour --------------------

  ipcMain.handle('favorites:toggle', () => {
    const state = store.load();
    const tab = store.getTab(state.activeTabId);
    if (!tab || !tab.url || tab.url.startsWith('hublink://')) return false;
    const existant = state.favorites.some((f) => f.url === tab.url);
    if (existant) store.removeFavoriteByUrl(tab.url);
    else store.addFavorite({ title: tab.title, url: tab.url, favicon: tab.favicon });
    pushState();
    return !existant;
  });

  ipcMain.handle('favorites:remove', (_e, id) => {
    store.removeFavorite(id);
    pushState();
  });

  ipcMain.handle('favorites:open', async (_e, id) => {
    const favori = store.load().favorites.find((f) => f.id === id);
    if (favori) await openTab(favori.url);
  });

  ipcMain.handle('config:export', async () => {
    const defaut = `hublink-configuration-${new Date().toISOString().slice(0, 10)}.json`;
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: t('Exporter la configuration'),
      defaultPath: defaut,
      filters: [{ name: t('Sauvegarde Hublink'), extensions: ['json'] }]
    });
    if (canceled || !filePath) return null;
    try {
      fs.writeFileSync(filePath, JSON.stringify(store.exportConfig(), null, 2));
      toast('success', t('Configuration exportée'));
      return filePath;
    } catch (err) {
      toast('error', t('Export impossible : {raison}', { raison: err.message }));
      return null;
    }
  });

  ipcMain.handle('config:import', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t('Importer une configuration'),
      properties: ['openFile'],
      filters: [{ name: t('Sauvegarde Hublink'), extensions: ['json'] }]
    });
    if (canceled || !filePaths || !filePaths[0]) return false;

    let data = null;
    try {
      data = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    } catch {
      toast('error', t('Fichier illisible'));
      return false;
    }

    const state = store.load();
    // Remplacer sans prévenir effacerait le travail de quelqu'un : on annonce
    // ce qui part et ce qui arrive avant de toucher à quoi que ce soit.
    const { response } = await dialog.showMessageBox(win, {
      type: 'warning',
      buttons: [t('Annuler'), t('Remplacer')],
      defaultId: 0,
      cancelId: 0,
      message: t('Remplacer la configuration actuelle ?'),
      detail: t(
        'Vos {comptes} compte(s) et {services} service(s) seront remplacés par ceux du fichier ({comptesFichier} compte(s), {servicesFichier} service(s)).\n\nVos connexions restent sur cette machine : les services importés demanderont de se reconnecter. Une copie de la configuration actuelle est conservée à côté du fichier de configuration.',
        {
          comptes: state.accounts.length,
          services: state.services.length,
          comptesFichier: (data.accounts || []).length,
          servicesFichier: (data.services || []).length
        }
      )
    });
    if (response !== 1) return false;

    const r = store.importConfig(data);
    if (!r.ok) {
      toast('error', t(r.erreur));
      return false;
    }
    views.destroyAll();
    pushState();
    await restoreActive();
    views.preloadKeepAwake();
    toast('success', t('{comptes} compte(s) et {services} service(s) importés', { comptes: r.comptes, services: r.services }));
    return true;
  });

  ipcMain.handle('service:restore', async () => {
    const service = store.restoreRemoved();
    if (!service) return null;
    pushState();
    await views.show(service.id);
    return service;
  });

  ipcMain.handle('history:open', async (_e, url) => openTab(url));

  ipcMain.handle('history:remove', (_e, id) => {
    store.removeHistory(id);
    pushState();
  });

  ipcMain.handle('history:clear', () => {
    store.clearHistory();
    pushState();
  });

  // Retirer une fonction l'arrête aussi : sans son bouton, on ne pourrait plus
  // sortir du mode navigateur ni de la discrétion. Le menu natif est refait,
  // ses entrées suivent les boutons.
  ipcMain.handle('app:set-fonction', async (_e, cle, on) => {
    const state = store.load();
    if (!(cle in state.fonctions)) return;
    state.fonctions = { ...state.fonctions, [cle]: Boolean(on) };
    if (!state.fonctions.discretion) state.discreet = false;
    const sortirDuNavigateur = !state.fonctions.navigateur && state.browserMode;
    if (sortirDuNavigateur) store.setBrowserMode(false);
    store.save();
    buildMenu();
    pushState();
    if (sortirDuNavigateur) await restoreActive();
  });

  ipcMain.handle('app:set-discreet', (_e, on) => {
    const state = store.load();
    state.discreet = (typeof on === 'boolean' ? on : !state.discreet) && state.fonctions.discretion;
    store.save();
    pushState();
    return state.discreet;
  });

  ipcMain.handle('app:set-accent', (_e, color) => {
    store.setAccentColor(color);
    pushState();
    views.reloadStartPages();
  });

  ipcMain.handle('download:reveal', (_e, chemin) => downloadsMod.reveal(chemin));
  ipcMain.handle('download:open', (_e, chemin) => downloadsMod.open(chemin));

  ipcMain.handle('update:can-install', () => updates.canInstall());
  ipcMain.handle('update:download', () =>
    updates.download((percent) => send('update:progress', { percent }))
  );
  ipcMain.handle('update:install', () => updates.install());

  // Fenêtre « Nouveautés » au premier lancement d'une nouvelle version. La
  // version n'est marquée vue qu'à la fermeture de la fenêtre : hors ligne, ou
  // si l'affichage échoue, elle reviendra au démarrage suivant au lieu d'être
  // perdue.
  ipcMain.handle('app:whats-new', async () => {
    const version = app.getVersion();
    if (store.load().lastSeenVersion === version) return null;
    const notes = await updates.notesFor(version, i18n.getLanguage());
    if (!notes) return null;
    // Rien à montrer pour cette version (build locale, notes vides) : inutile
    // de reposer la question à chaque démarrage.
    if (notes.missing || notes.points.length === 0) {
      store.load().lastSeenVersion = version;
      store.save();
      return null;
    }
    return notes;
  });

  ipcMain.on('app:whats-new-seen', (_e, version) => {
    if (version !== app.getVersion()) return;
    store.load().lastSeenVersion = version;
    store.save();
  });

  ipcMain.handle('app:about', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    userData: app.getPath('userData')
  }));

  ipcMain.handle('app:open-external', (_e, url) => {
    if (isExternalUrl(url)) shell.openExternal(url);
  });

  registerExtensionIpc();
}

// La fenêtre qu'une extension a ouverte pour un compte (creerOnglet), ou null.
// `BrowserWindow.fromWebContents` rend la fenêtre principale pour la page d'un
// service : s'y fier fermait toute l'application dès qu'un service s'endormait.
function fenetreExtension(wc) {
  if (wc.isDestroyed()) return null;
  const fenetre = BrowserWindow.fromWebContents(wc);
  return fenetre && fenetre !== win && fenetre.webContents === wc ? fenetre : null;
}

function registerExtensionIpc() {
  // Ce qu'une extension peut faire des onglets (chrome.tabs.create, update,
  // remove). Le navigateur a de vrais onglets ; un compte n'en a pas, et la lib
  // exige un onglet de la même session : ses pages s'ouvrent donc dans une
  // fenêtre de cette session, jamais dans le navigateur.
  extensions.definirPont({
    creerOnglet: async ({ url, active }, ses) => {
      if (ses === views.getSession('__browser__')) {
        const tab = await openTab(url);
        return [views.views.get(tab.id).webContents, win];
      }
      const fenetre = new BrowserWindow({
        width: 1100,
        height: 800,
        autoHideMenuBar: true,
        show: active !== false,
        webPreferences: { session: ses, contextIsolation: true, nodeIntegration: false, sandbox: true }
      });
      if (url) fenetre.loadURL(url);
      return [fenetre.webContents, fenetre];
    },
    activerOnglet: (wc) => {
      const id = views.idDe(wc);
      if (store.getTab(id)) selectTab(id);
      else if (store.getService(id)) selectService(id);
      else fenetreExtension(wc)?.focus();
    },
    // Une extension peut fermer un onglet ou sa fenêtre, pas un service : il
    // disparaîtrait du panneau sur la seule décision d'un tiers. La lib passe
    // aussi par ici quand une vue se ferme (mise en veille, sortie de l'app) :
    // la page est alors déjà détruite, il n'y a rien à fermer, et
    // `fromWebContents` lèverait une exception qui bloquait la sortie.
    fermerOnglet: (wc) => {
      if (wc.isDestroyed()) return;
      const id = views.idDe(wc);
      if (store.getTab(id)) closeTab(id);
      else fenetreExtension(wc)?.close();
    },
    fenetre: () => win
  });

  const afterInstall = async (record) => {
    pushState();
    const results = await views.refreshAllExtensions();
    const failure = results.find((r) => r.id === record.id && !r.ok);
    if (failure) toast('error', t('{nom} : {raison}', { nom: record.name, raison: failure.error }));
    else toast('success', t('{nom} {version} installée', { nom: record.name, version: record.version }));
    return record;
  };

  ipcMain.handle('ext:install-folder', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t("Choisir le dossier de l'extension (décompressée)"),
      properties: ['openDirectory']
    });
    if (canceled || !filePaths[0]) return null;
    try {
      return await afterInstall(extensions.installFromDirectory(filePaths[0]));
    } catch (err) {
      toast('error', err.message);
      return null;
    }
  });

  ipcMain.handle('ext:install-file', async () => {
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: t('Choisir un fichier .crx ou .zip'),
      filters: [{ name: t('Extension Chrome'), extensions: ['crx', 'zip'] }],
      properties: ['openFile']
    });
    if (canceled || !filePaths[0]) return null;
    try {
      const buffer = fs.readFileSync(filePaths[0]);
      return await afterInstall(extensions.installFromArchive(buffer, { type: 'file', origin: filePaths[0] }));
    } catch (err) {
      toast('error', err.message);
      return null;
    }
  });

  const installerDuStore = async (idOrUrl) => {
    try {
      return await afterInstall(await extensions.installFromStore(idOrUrl));
    } catch (err) {
      toast('error', err.message);
      return null;
    }
  };
  ipcMain.handle('ext:install-store', (_e, idOrUrl) => installerDuStore(idOrUrl));

  // Le bouton « Ajouter à Chrome » de la fiche, rendu cliquable par guest.js.
  // L'extension se lit dans l'adresse de la page qui demande, pas dans le
  // message : n'importe quelle page reçoit ce preload.
  ipcMain.handle('ext:install-fiche', (e) => {
    const m = (e.senderFrame?.url || '').match(
      /^https:\/\/chromewebstore\.google\.com\/detail\/(?:[^/?#]+\/)?([a-p]{32})(?:[/?#]|$)/
    );
    return m ? installerDuStore(m[1]) : null;
  });

  ipcMain.handle('ext:remove', async (_e, id) => {
    const record = store.load().extensions.find((x) => x.id === id);
    extensions.remove(id);
    pushState();
    await views.refreshAllExtensions();
    if (record) toast('success', t('{nom} désinstallée', { nom: record.name }));
  });

  ipcMain.handle('ext:toggle', async (_e, { id, accountId, enabled }) => {
    extensions.setEnabled(id, accountId, enabled);
    pushState();
    await views.refreshExtensions(accountId);
  });

  ipcMain.handle('ext:loaded', (_e, accountId) => {
    const session = views.getSession(accountId);
    if (!session) return [];
    return session.extensions.getAllExtensions().map((ext) => ({
      chromeId: ext.id,
      name: ext.name,
      version: ext.version,
      path: ext.path
    }));
  });

  ipcMain.handle('ext:icones', () =>
    Object.fromEntries(store.load().extensions.map((x) => [x.id, extensions.icone(x.dir)]))
  );

  ipcMain.handle('ext:popup', (_e, { chromeExtensionId, anchorRect, alignment }) => {
    const page = views.current?.webContents;
    if (!page || page.isDestroyed()) return;
    try {
      extensions.openPopup(page, chromeExtensionId, anchorRect, alignment);
    } catch (err) {
      toast('error', err.message);
    }
  });

  ipcMain.on('guest:shortcut', (_e, payload) => {
    // Le champ de recherche est dans le shell : il lui faut le clavier, que la
    // page tenait au moment du raccourci.
    if (payload.type === 'find' && win && !win.isDestroyed()) win.webContents.focus();
    send('app:shortcut', payload);
  });

  // Recherche dans la page affichée — le côté actif en écran partagé, puisque
  // c'est `views.current`. Chromium ne dessine aucune barre : il surligne, et
  // compte les résultats.
  const suivies = new WeakSet();
  // La page où l'on cherche : changer de service laisserait sinon ses
  // surlignages derrière soi.
  let cherchee = null;
  const lacher = (mode) => {
    if (cherchee && !cherchee.isDestroyed()) cherchee.stopFindInPage(mode);
    cherchee = null;
  };
  ipcMain.on('find:chercher', (_e, { texte, nouvelle, arriere }) => {
    views.withCurrent((wc) => {
      if (cherchee !== wc) lacher('clearSelection');
      cherchee = wc;
      if (!suivies.has(wc)) {
        suivies.add(wc);
        wc.on('found-in-page', (_ev, r) => {
          // Une page restée en arrière-plan n'a plus à parler à la barre.
          if (r.finalUpdate && views.current?.webContents === wc) {
            send('find:resultat', { actif: r.activeMatchOrdinal, total: r.matches });
          }
        });
      }
      if (!texte) {
        lacher('clearSelection');
        send('find:resultat', { actif: 0, total: 0 });
        return;
      }
      wc.findInPage(texte, { forward: !arriere, findNext: Boolean(nouvelle) });
    });
  });
  // Fermer garde la sélection du résultat et rend le clavier à la page : on
  // cherchait pour y faire quelque chose.
  ipcMain.on('find:arreter', () => {
    lacher('activateSelection');
    views.redonnerLeFocus();
  });
}

function buildMenu() {
  const mod = process.platform === 'darwin' ? 'Cmd' : 'Ctrl';
  const { fonctions } = store.load();
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    {
      label: t('Fichier'),
      submenu: [
        { label: t('Nouveau service'), accelerator: `${mod}+N`, click: () => send('app:shortcut', { type: 'new-service' }) },
        { label: t('Nouveau compte'), accelerator: `${mod}+Shift+N`, click: () => send('app:shortcut', { type: 'new-account' }) },
        { type: 'separator' },
        process.platform === 'darwin' ? { role: 'close' } : { role: 'quit' }
      ]
    },
    { role: 'editMenu', label: t('Édition') },
    {
      label: t('Affichage'),
      submenu: [
        { label: t('Recharger'), accelerator: `${mod}+R`, click: () => views.withCurrent((wc) => wc.reload()) },
        {
          label: t('Recharger sans le cache'),
          accelerator: `${mod}+Shift+R`,
          click: () => views.withCurrent((wc) => wc.reloadIgnoringCache())
        },
        ...(fonctions.capture
          ? [
              {
                label: t('Capturer la page entière'),
                accelerator: `${mod}+Shift+S`,
                click: () => send('app:shortcut', { type: 'capture-full' })
              },
              {
                label: t('Capturer la zone visible'),
                click: () => send('app:shortcut', { type: 'capture-visible' })
              }
            ]
          : []),
        { type: 'separator' },
        {
          label: t('Mettre en veille les services inactifs'),
          submenu: [0, 5, 10, 15, 20, 30, 45, 60, 120].map((minutes) => ({
            label: minutes === 0 ? t('Jamais') : t('Après {n} min', { n: minutes }),
            type: 'radio',
            checked: (store.load().sleepAfterMinutes || 0) === minutes,
            click: () => {
              store.load().sleepAfterMinutes = minutes;
              store.save();
              pushState();
            }
          }))
        },
        {
          label: t('Rechercher dans la page'),
          accelerator: `${mod}+F`,
          registerAccelerator: false,
          click: () => {
            win?.webContents.focus();
            send('app:shortcut', { type: 'find' });
          }
        },
        ...(fonctions.trame
          ? [{ label: 'Trame', accelerator: `${mod}+J`, click: () => send('app:shortcut', { type: 'trame' }) }]
          : []),
        {
          label: t('Afficher / masquer le panneau'),
          accelerator: `${mod}+B`,
          click: () => send('app:shortcut', { type: 'toggle-sidebar' })
        },
        { type: 'separator' },
        {
          label: t('Zoom avant'),
          accelerator: `${mod}+Plus`,
          click: () => views.withCurrent((wc) => wc.setZoomLevel(wc.getZoomLevel() + 0.5))
        },
        {
          label: t('Zoom arrière'),
          accelerator: `${mod}+-`,
          click: () => views.withCurrent((wc) => wc.setZoomLevel(wc.getZoomLevel() - 0.5))
        },
        { label: t('Zoom normal'), accelerator: `${mod}+0`, click: () => views.withCurrent((wc) => wc.setZoomLevel(0)) },
        { type: 'separator' },
        {
          label: t('Outils de développement du service'),
          accelerator: `${mod}+Alt+I`,
          click: () => views.withCurrent((wc) => wc.toggleDevTools())
        },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Extensions',
      submenu: [
        { label: t('Gérer les extensions'), accelerator: `${mod}+Shift+E`, click: () => send('app:shortcut', { type: 'extensions' }) }
      ]
    },
    { role: 'windowMenu', label: t('Fenêtre') }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// Une seule instance : sinon deux process se disputent les sessions persistées.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(async () => {
    nativeTheme.themeSource = store.load().theme || 'system';
    i18n.setLanguage(store.load().language);
    registerIpc();
    raccourcis.brancher({
      lire: () => store.load().raccourciPrecedent,
      declencher: () => send('app:shortcut', { type: 'previous' })
    });
    buildMenu();
    createWindow();
    await restoreActive();
    // Après l'affichage : ces services occupent de la mémoire sans être vus,
    // ils ne doivent pas retarder l'apparition de la fenêtre.
    views.preloadKeepAwake();
    // Hors du chemin du démarrage : un téléchargement ne doit pas retarder la fenêtre.
    extensions
      .rattraperCles()
      .then((change) => change && (pushState(), views.refreshAllExtensions()))
      .catch((err) => console.error('[extensions]', err));

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });

  app.on('before-quit', () => {
    enSortie = true;
    store.saveNow();
  });
}
