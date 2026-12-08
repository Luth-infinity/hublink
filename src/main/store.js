const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { isUsableFavicon } = require('./urls');
const { t } = require('./i18n');

const FILE = path.join(app.getPath('userData'), 'hublink.config.json');

// La navigation est plate : on ajoute un service, point. Le « compte » n'est
// qu'une session Chromium nommée, choisie dans la fiche du service — deux
// services du même compte partagent leurs cookies (donc un seul login SSO),
// deux comptes différents ne se voient jamais.
const DEFAULT_ACCOUNTS = [
  { name: 'Perso', color: '#3b82f6' },
  { name: 'Travail', color: '#f97316' }
];

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

// Toutes présentes par défaut : on retire ce qui encombre, on ne part pas à
// la recherche de ce qui manque.
const FONCTIONS = { discretion: true, navigateur: true, trame: true, capture: true };

function seed() {
  return {
    version: 2,
    // Une première installation n'a pas de « nouveautés » à montrer.
    lastSeenVersion: app.getVersion(),
    theme: 'system',
    sidebarCollapsed: false,
    sleepAfterMinutes: 20,
    // Comptes affichés. Vide = tous ; un seul = filtre sur ce compte ;
    // plusieurs = une vue sur mesure.
    activeAccountIds: [],
    // Sélections de comptes gardées sous un nom, proposées dans le sélecteur.
    views: [],
    accounts: DEFAULT_ACCOUNTS.map((a) => {
      const id = uid('a');
      return { id, name: t(a.name), color: a.color, avatar: null, partition: `persist:account-${id}` };
    }),
    services: [],
    activeServiceId: null,
    // Le navigateur neutre : aucun compte, sa propre session, ses onglets.
    browserMode: false,
    tabs: [],
    activeTabId: null,
    // Bloqueur de pub du mode navigateur : actif par défaut, sans réglage à
    // faire. Il ne touche jamais les sessions des comptes.
    blockAds: true,
    // Saute les séquences sponsorisées des vidéos YouTube, dans toutes les
    // pages. Actif par défaut : un message permet de revenir sur chaque saut.
    skipSponsors: true,
    // Prolonge les couleurs de la vidéo derrière la page, sur YouTube. Coupé
    // par défaut : c'est un goût.
    ambiance: false,
    // Raccourci qui ramène au service (ou à l'onglet) affiché juste avant.
    // Les touches sont nommées comme dans `nomDesTouches` (index.js).
    raccourciPrecedent: { actif: true, touches: 'Ctrl+Tab' },
    // Aperçu de la page au survol d'un service ou d'un onglet du panneau.
    apercus: true,
    cadreCouleur: true,
    // Les fonctions qu'on peut retirer de l'interface quand on ne s'en sert
    // pas : leur bouton disparaît, leur raccourci et leur menu avec.
    fonctions: { ...FONCTIONS },
    // Dossier où arrivent les vidéos YouTube téléchargées. Vide, ce sont les
    // Téléchargements du système, comme pour le reste.
    dossierVideos: null,
    // Favoris du mode navigateur, et teinte choisie pour ce mode : sans compte
    // actif, le shell n'a aucune couleur d'où se teinter.
    favorites: [],
    accentColor: null,
    history: [],
    // Masque les autres clients pendant un partage d'écran.
    discreet: false,
    // Comptes repliés dans la vue « Tous ». Persisté : un compte qu'on a plié
    // pour se concentrer doit le rester au prochain démarrage.
    collapsedAccounts: [],
    extensions: [],
    window: { width: 1440, height: 900, x: null, y: null, maximized: false }
  };
}

// Les versions précédentes groupaient les services sous des profils. On aplatit
// en conservant chaque session : un profil devient un compte, et ses services
// remontent au premier niveau en gardant leur rattachement.
function migrate(state) {
  if (state.version >= 2 || !Array.isArray(state.profiles)) return state;

  const accounts = [];
  const services = [];
  for (const profile of state.profiles) {
    accounts.push({
      id: profile.id,
      name: profile.name,
      color: profile.color || '#64748b',
      avatar: profile.avatar || null,
      // La partition reste celle d'origine : la renommer pointerait vers un
      // stockage vide et déconnecterait l'utilisateur de tous ses services.
      partition: `persist:profile-${profile.id}`
    });
    for (const service of profile.services || []) {
      services.push({ ...service, accountId: profile.id });
    }
  }

  const active = state.profiles.find((p) => p.id === state.activeProfileId);
  return {
    ...state,
    version: 2,
    accounts,
    services,
    activeServiceId: (active && active.activeServiceId) || (services[0] && services[0].id) || null,
    profiles: undefined,
    activeProfileId: undefined
  };
}

/**
 * Un raccourci lisible : au moins un modificateur, puis une touche. Une touche
 * seule volerait la frappe à chaque page — on ne pourrait plus écrire « q ».
 */
function raccourciValide(r) {
  if (!r || typeof r !== 'object' || typeof r.touches !== 'string') return null;
  const parties = r.touches.split('+');
  const touche = parties.pop();
  const modifs = parties.filter((m) => ['Ctrl', 'Alt', 'Shift', 'Cmd'].includes(m));
  if (!touche || modifs.length !== parties.length || modifs.length === 0) return null;
  return { actif: r.actif !== false, touches: r.touches };
}

function fonctionsValides(valeur) {
  const v = valeur && typeof valeur === 'object' ? valeur : {};
  return Object.fromEntries(
    Object.keys(FONCTIONS).map((cle) => [cle, typeof v[cle] === 'boolean' ? v[cle] : FONCTIONS[cle]])
  );
}

function normalize(state) {
  if (!Array.isArray(state.accounts) || state.accounts.length === 0) {
    state.accounts = seed().accounts;
  }
  if (!Array.isArray(state.services)) state.services = [];
  if (!Array.isArray(state.extensions)) state.extensions = [];
  if (!Array.isArray(state.tabs)) state.tabs = [];
  if (typeof state.browserMode !== 'boolean') state.browserMode = false;
  if (typeof state.blockAds !== 'boolean') state.blockAds = true;
  if (typeof state.skipSponsors !== 'boolean') state.skipSponsors = true;
  if (typeof state.ambiance !== 'boolean') state.ambiance = false;
  state.raccourciPrecedent = raccourciValide(state.raccourciPrecedent) || seed().raccourciPrecedent;
  if (typeof state.apercus !== 'boolean') state.apercus = true;
  if (typeof state.cadreCouleur !== 'boolean') state.cadreCouleur = true;
  state.fonctions = fonctionsValides(state.fonctions);
  // Une fonction retirée ne doit pas rester enclenchée sans bouton pour l'arrêter.
  if (!state.fonctions.discretion) state.discreet = false;
  if (!state.fonctions.navigateur) state.browserMode = false;
  if (typeof state.dossierVideos !== 'string') state.dossierVideos = null;
  if (!Array.isArray(state.favorites)) state.favorites = [];
  if (!Array.isArray(state.history)) state.history = [];
  if (typeof state.discreet !== 'boolean') state.discreet = false;
  if (!Array.isArray(state.collapsedAccounts)) state.collapsedAccounts = [];
  state.accentColor = teinteValide(state.accentColor);
  if (!state.theme) state.theme = 'system';
  if (!['system', 'fr', 'en'].includes(state.language)) state.language = 'system';
  if (typeof state.sidebarCollapsed !== 'boolean') state.sidebarCollapsed = false;
  if (typeof state.sleepAfterMinutes !== 'number') state.sleepAfterMinutes = 20;
  if (!state.window) state.window = seed().window;

  delete state.spaces;
  delete state.activeSpaceId;
  for (const account of state.accounts) {
    if (!account.partition) account.partition = `persist:account-${account.id}`;
    delete account.spaceId;
  }
  // Le filtre ne portait que sur un compte avant les vues : il devient une liste.
  if (!Array.isArray(state.activeAccountIds)) {
    state.activeAccountIds = typeof state.activeAccountId === 'string' ? [state.activeAccountId] : [];
  }
  delete state.activeAccountId;
  state.activeAccountIds = normaliserSelection(state, state.activeAccountIds);
  if (!Array.isArray(state.views)) state.views = [];
  state.views = state.views
    .filter((vue) => vue && typeof vue.id === 'string')
    .map((vue) => ({
      id: vue.id,
      name: String(vue.name || 'Vue'),
      accountIds: comptesConnus(state, vue.accountIds)
    }))
    .filter((vue) => vue.accountIds.length > 0);
  // Un compte supprimé ne doit pas rester replié dans un coin de la config.
  state.collapsedAccounts = state.collapsedAccounts.filter((id) =>
    state.accounts.some((a) => a.id === id)
  );

  // WhatsApp n'a plus de mode dédié : il devient un service comme les autres,
  // dans la session de son compte. La présence des anciens champs sert de
  // marqueur de migration — une fois retirés, on ne le recrée jamais deux fois.
  // La session `persist:whatsapp` n'est plus lue : il faudra rescanner le code.
  if (state.whatsappOpen !== undefined || state.whatsappBadge !== undefined) {
    const estWhatsApp = (url) => {
      try {
        return new URL(url).hostname.endsWith('whatsapp.com');
      } catch {
        return false;
      }
    };
    const deja = state.services.some((service) => estWhatsApp(service.url));
    if (!deja && state.accounts[0]) {
      state.services.push({
        id: uid('s'),
        name: 'WhatsApp',
        url: 'https://web.whatsapp.com/',
        accountId: state.accounts[0].id,
        favicon: null
      });
    }
    delete state.whatsappOpen;
    delete state.whatsappBadge;
  }

  const known = new Set(state.accounts.map((a) => a.id));
  for (const service of state.services) {
    if (!known.has(service.accountId)) service.accountId = state.accounts[0].id;
    if (service.openLinks !== 'app' && service.openLinks !== 'browser') service.openLinks = 'browser';
    if (typeof service.spoofChrome !== 'boolean') service.spoofChrome = true;
    if (typeof service.blockPasskeys !== 'boolean') service.blockPasskeys = true;
    if (typeof service.notifications !== 'boolean') service.notifications = true;
    if (typeof service.keepAwake !== 'boolean') service.keepAwake = false;
    if (service.icon === undefined) service.icon = null;
    if (service.emoji === undefined) service.emoji = null;
    if (typeof service.badge !== 'number') service.badge = 0;
    // Purge les favicons dégénérés enregistrés par les versions précédentes.
    if (service.favicon && !isUsableFavicon(service.favicon)) service.favicon = null;
  }
  if (!state.services.some((s) => s.id === state.activeServiceId)) {
    state.activeServiceId = state.services[0] ? state.services[0].id : null;
  }
  for (const tab of state.tabs) {
    if (typeof tab.title !== 'string') tab.title = '';
    if (tab.favicon && !isUsableFavicon(tab.favicon)) tab.favicon = null;
  }
  if (!state.tabs.some((t) => t.id === state.activeTabId)) {
    state.activeTabId = state.tabs[0] ? state.tabs[0].id : null;
  }
  return state;
}

let state = null;

function load() {
  if (state) return state;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    state = normalize(migrate(raw));
  } catch {
    state = seed();
  }
  save();
  return state;
}

let saveTimer = null;
// Une seconde : rien ici n'est urgent, et `saveNow()` au moment de quitter
// garantit qu'aucune modification ne se perd.
const SAVE_DELAY = 1000;

function write() {
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(state, null, 2));
  } catch (err) {
    console.error('[store] écriture impossible', err);
  }
}

function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(write, SAVE_DELAY);
}

function saveNow() {
  clearTimeout(saveTimer);
  write();
}

const getAccount = (id) => load().accounts.find((a) => a.id === id) || null;
const getService = (id) => load().services.find((s) => s.id === id) || null;
const accountOf = (serviceId) => {
  const service = getService(serviceId);
  return service ? getAccount(service.accountId) : null;
};

/** Identifiants de comptes existants, sans doublon, dans l'ordre des comptes. */
function comptesConnus(s, ids) {
  const voulus = new Set(Array.isArray(ids) ? ids : []);
  return s.accounts.filter((a) => voulus.has(a.id)).map((a) => a.id);
}

/**
 * Forme unique d'une sélection de comptes. Tout cocher s'écrit liste vide,
 * comme « Tous » : sinon un compte créé ensuite resterait hors de la vue de
 * quelqu'un qui voulait simplement tout voir. `lib/selection.ts` applique la
 * même règle côté interface, pour que les deux comparent la même chose.
 */
function normaliserSelection(s, ids) {
  const retenus = comptesConnus(s, ids);
  return retenus.length === s.accounts.length ? [] : retenus;
}

// Services visibles selon la sélection de comptes. Liste vide = tout.
function visibleServices() {
  const s = load();
  if (s.activeAccountIds.length === 0) return s.services;
  const affiches = new Set(s.activeAccountIds);
  return s.services.filter((service) => affiches.has(service.accountId));
}

function setAccountFilter(ids) {
  const s = load();
  s.activeAccountIds = normaliserSelection(s, ids);
  save();
  return s.activeAccountIds;
}

// --- vues ------------------------------------------------------------------

function addView({ name, accountIds }) {
  const s = load();
  const ids = comptesConnus(s, accountIds);
  if (ids.length === 0) return null;
  const vue = { id: uid('v'), name: String(name || '').trim() || 'Vue', accountIds: ids };
  s.views.push(vue);
  save();
  return vue;
}

function removeView(id) {
  const s = load();
  s.views = s.views.filter((vue) => vue.id !== id);
  save();
}

// --- comptes ---------------------------------------------------------------

function addAccount({ name, color, avatar }) {
  const id = uid('a');
  const account = {
    id,
    name,
    color: color || '#64748b',
    avatar: avatar || null,
    partition: `persist:account-${id}`
  };
  load().accounts.push(account);
  save();
  return account;
}

function updateAccount(id, patch) {
  const account = getAccount(id);
  if (!account) return null;
  Object.assign(account, patch);
  save();
  return account;
}

/**
 * Réordonne les comptes, donc l'ordre des sections de la vue « Tous ».
 * Même principe que `reorderServices` : ce que l'appelant a omis reste à la
 * fin, un identifiant inconnu est ignoré.
 */
function reorderAccounts(orderedIds) {
  const s = load();
  const byId = new Map(s.accounts.map((account) => [account.id, account]));
  const next = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  for (const account of s.accounts) if (!next.includes(account)) next.push(account);
  s.accounts = next;
  save();
}

/** Replie ou déplie un compte dans la vue « Tous ». */
function setAccountCollapsed(id, collapsed) {
  const s = load();
  const plie = s.collapsedAccounts.includes(id);
  const veut = typeof collapsed === 'boolean' ? collapsed : !plie;
  if (veut === plie) return s.collapsedAccounts;
  s.collapsedAccounts = veut
    ? [...s.collapsedAccounts, id]
    : s.collapsedAccounts.filter((x) => x !== id);
  save();
  return s.collapsedAccounts;
}

function removeAccount(id) {
  const s = load();
  if (s.accounts.length <= 1) return [];
  const orphans = s.services.filter((service) => service.accountId === id).map((service) => service.id);
  s.accounts = s.accounts.filter((a) => a.id !== id);
  // Après le retrait : les comptes restants peuvent former « Tous » à eux seuls.
  s.activeAccountIds = normaliserSelection(s, s.activeAccountIds);
  // Une vue qui perd tous ses comptes n'afficherait plus rien.
  s.views = s.views
    .map((vue) => ({ ...vue, accountIds: vue.accountIds.filter((x) => x !== id) }))
    .filter((vue) => vue.accountIds.length > 0);
  s.collapsedAccounts = s.collapsedAccounts.filter((x) => x !== id);
  s.services = s.services.filter((service) => service.accountId !== id);
  if (!s.services.some((service) => service.id === s.activeServiceId)) {
    s.activeServiceId = s.services[0] ? s.services[0].id : null;
  }
  save();
  return orphans;
}

// --- services --------------------------------------------------------------

function addService({
  name,
  url,
  accountId,
  openLinks,
  spoofChrome,
  blockPasskeys,
  notifications,
  keepAwake,
  emoji
}) {
  const s = load();
  const service = {
    id: uid('s'),
    name,
    url,
    accountId: getAccount(accountId) ? accountId : s.accounts[0].id,
    favicon: null,
    badge: 0,
    // 'browser' : les liens sortants partent vers le navigateur système.
    // 'app'     : ils s'ouvrent dans Hublink, dans la session du compte.
    openLinks: openLinks === 'app' ? 'app' : 'browser',
    spoofChrome: spoofChrome !== false,
    // Icône choisie à la main ; prioritaire sur le favicon récupéré.
    icon: null,
    emoji: emoji || null,
    blockPasskeys: blockPasskeys !== false,
    notifications: notifications !== false,
    // Exempté de mise en veille : coûte sa mémoire en permanence, et c'est le
    // seul moyen de voir arriver ses non-lus sans ouvrir le service.
    keepAwake: keepAwake === true
  };
  s.services.push(service);
  s.activeServiceId = service.id;
  save();
  return service;
}

function updateService(id, patch) {
  const service = getService(id);
  if (!service) return null;
  Object.assign(service, patch);
  save();
  return service;
}

// Les webapps repeignent leur titre et leur favicon en continu. Écrire sur
// disque et prévenir l'interface à chaque fois coûte cher pour rien : on ne
// bouge que si la valeur diffère réellement.
function updateServiceIfChanged(id, patch) {
  const service = getService(id);
  if (!service) return false;
  const changed = Object.keys(patch).some((key) => service[key] !== patch[key]);
  if (!changed) return false;
  Object.assign(service, patch);
  save();
  return true;
}

function removeService(id) {
  const s = load();
  const index = s.services.findIndex((service) => service.id === id);
  if (index !== -1) rememberRemoved(s.services[index], index);
  s.services = s.services.filter((service) => service.id !== id);
  if (s.activeServiceId === id) s.activeServiceId = s.services[0] ? s.services[0].id : null;
  save();
}

function reorderServices(orderedIds) {
  const s = load();
  const byId = new Map(s.services.map((service) => [service.id, service]));
  const next = orderedIds.map((id) => byId.get(id)).filter(Boolean);
  for (const service of s.services) if (!next.includes(service)) next.push(service);
  s.services = next;
  save();
}


// --- navigateur ------------------------------------------------------------

// Page d'accueil du mode navigateur : une page locale aux couleurs de Hublink,
// servie par le schéma `hublink://`. Elle n'exécute aucun script et sa
// recherche n'est qu'un formulaire.
const BROWSER_HOME = 'hublink://start';

function setBrowserMode(on) {
  const s = load();
  s.browserMode = Boolean(on);
  // Entrer dans le navigateur sans onglet donnerait une page vide : on en
  // ouvre un, comme le ferait n'importe quel navigateur au démarrage.
  if (s.browserMode && s.tabs.length === 0) addTab();
  save();
  return s.browserMode;
}

function addTab(url) {
  const s = load();
  const tab = { id: uid('t'), url: url || BROWSER_HOME, title: '', favicon: null };
  s.tabs.push(tab);
  s.activeTabId = tab.id;
  save();
  return tab;
}

function updateTabIfChanged(id, patch) {
  const tab = load().tabs.find((t) => t.id === id);
  if (!tab) return false;
  const changed = Object.keys(patch).some((key) => tab[key] !== patch[key]);
  if (!changed) return false;
  Object.assign(tab, patch);
  save();
  return true;
}

function removeTab(id) {
  const s = load();
  const index = s.tabs.findIndex((t) => t.id === id);
  if (index === -1) return null;
  s.tabs.splice(index, 1);
  // On enchaîne sur le voisin de droite, à défaut celui de gauche : fermer un
  // onglet ne doit pas renvoyer à l'autre bout de la liste.
  if (s.activeTabId === id) {
    const next = s.tabs[index] || s.tabs[index - 1] || null;
    s.activeTabId = next ? next.id : null;
  }
  save();
  return s.activeTabId;
}

const getTab = (id) => load().tabs.find((t) => t.id === id) || null;


function addFavorite({ title, url, favicon }) {
  const s = load();
  // Un même site ne se met en favori qu'une fois : au deuxième clic sur
  // l'étoile, c'est un retrait qu'on attend, pas un doublon.
  const existant = s.favorites.find((f) => f.url === url);
  if (existant) return existant;
  const favori = { id: uid('f'), title: title || '', url, favicon: favicon || null };
  s.favorites.push(favori);
  save();
  return favori;
}

function removeFavoriteByUrl(url) {
  const s = load();
  const avant = s.favorites.length;
  s.favorites = s.favorites.filter((f) => f.url !== url);
  if (s.favorites.length !== avant) save();
}

function removeFavorite(id) {
  const s = load();
  s.favorites = s.favorites.filter((f) => f.id !== id);
  save();
}

// La teinte est recopiée telle quelle dans le CSS de la page d'accueil : une
// saisie libre ou un fichier importé ne doivent y faire entrer qu'une couleur.
const teinteValide = (color) => (typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : null);

function setAccentColor(color) {
  const s = load();
  s.accentColor = teinteValide(color);
  save();
}


// --- historique ------------------------------------------------------------

// Assez pour retrouver ce qu'on a vu la semaine dernière, pas assez pour que
// le fichier de configuration enfle — chaque entrée porte un favicon.
const MAX_HISTORIQUE = 300;

// En deçà, deux visites de la même page se confondent en une seule ligne.
const REGROUPEMENT_HISTORIQUE = 10000;

/**
 * Note une page visitée.
 *
 * Une même adresse ne s'empile pas : revenir dessus la remonte en tête plutôt
 * que de créer un doublon, sinon l'historique d'une seule session de travail
 * suffirait à noyer celui de la veille.
 */
// Deux adresses qui ne diffèrent que par leur requête ou leur ancre.
function memePage(a, b) {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname && (x.search !== y.search || x.hash !== y.hash);
  } catch {
    return false;
  }
}

function addHistory({ url, title, favicon }) {
  if (!url || url.startsWith('hublink://') || url === 'about:blank') return null;
  const s = load();
  const existant = s.history.find((h) => h.url === url);
  if (existant) {
    existant.at = Date.now();
    if (title) existant.title = title;
    if (favicon) existant.favicon = favicon;
    s.history.sort((a, b) => b.at - a.at);
    save();
    return existant;
  }
  // Une page qui ne change que par ses paramètres, juste après la précédente,
  // est la même consultation qui se poursuit : un traducteur qui recopie le
  // texte saisi dans l'adresse en produirait autant de lignes que de pauses de
  // frappe. Deux recherches vraiment distinctes sont séparées par plus que ce
  // délai.
  const tete = s.history[0];
  if (tete && Date.now() - tete.at < REGROUPEMENT_HISTORIQUE && memePage(tete.url, url)) {
    tete.url = url;
    tete.at = Date.now();
    if (title) tete.title = title;
    if (favicon) tete.favicon = favicon;
    save();
    return tete;
  }

  const entree = { id: uid('h'), url, title: title || '', favicon: favicon || null, at: Date.now() };
  s.history.unshift(entree);
  if (s.history.length > MAX_HISTORIQUE) s.history.length = MAX_HISTORIQUE;
  save();
  return entree;
}

function removeHistory(id) {
  const s = load();
  s.history = s.history.filter((h) => h.id !== id);
  save();
}

function clearHistory() {
  load().history = [];
  save();
}


// --- sauvegarde de la configuration ----------------------------------------

// Ce qu'on emporte d'une machine à l'autre : les comptes, les services et les
// préférences. Ni cookies ni sessions — ils restent sur le poste, on se
// reconnecte simplement. Ni extensions : leurs fichiers vivent sur le disque
// local, une référence exportée ne pointerait sur rien.
const FORMAT_EXPORT = 1;

function exportConfig() {
  const s = load();
  return {
    format: FORMAT_EXPORT,
    app: 'hublink',
    exportedAt: new Date().toISOString(),
    theme: s.theme,
    sleepAfterMinutes: s.sleepAfterMinutes,
    accentColor: s.accentColor,
    blockAds: s.blockAds,
    skipSponsors: s.skipSponsors,
    ambiance: s.ambiance,
    raccourciPrecedent: s.raccourciPrecedent,
    apercus: s.apercus,
    cadreCouleur: s.cadreCouleur,
    fonctions: s.fonctions,
    accounts: s.accounts.map((a) => ({
      id: a.id,
      name: a.name,
      color: a.color,
      avatar: a.avatar,
      partition: a.partition
    })),
    services: s.services.map((x) => ({
      id: x.id,
      name: x.name,
      url: x.url,
      accountId: x.accountId,
      icon: x.icon,
      emoji: x.emoji,
      openLinks: x.openLinks,
      spoofChrome: x.spoofChrome,
      blockPasskeys: x.blockPasskeys,
      notifications: x.notifications,
      keepAwake: x.keepAwake
    })),
    views: s.views,
    favorites: s.favorites
  };
}

/** Refuse un fichier qui n'est pas une sauvegarde Hublink exploitable. */
function validateConfig(data) {
  if (!data || typeof data !== 'object') return 'Fichier illisible';
  if (data.app !== 'hublink') return "Ce fichier n'est pas une sauvegarde Hublink";
  if (Number(data.format) > FORMAT_EXPORT) {
    return 'Sauvegarde créée par une version plus récente de Hublink';
  }
  if (!Array.isArray(data.accounts) || data.accounts.length === 0) return 'Aucun compte à importer';
  if (!Array.isArray(data.services)) return 'Liste de services illisible';
  return null;
}

/**
 * Remplace comptes, services et préférences par ceux d'une sauvegarde.
 *
 * L'ancienne configuration est copiée à côté avant d'être écrasée : importer
 * le mauvais fichier ne doit pas coûter des heures de reconstruction.
 */
function importConfig(data) {
  const erreur = validateConfig(data);
  if (erreur) return { ok: false, erreur };

  try {
    // L'écriture est différée d'une seconde : sans ce vidage, la copie de
    // secours reprendrait un état périmé, voire n'existerait pas du tout.
    saveNow();
    fs.copyFileSync(FILE, `${FILE}.avant-import`);
  } catch (err) {
    console.error('[store] sauvegarde préalable impossible', err);
  }

  const s = load();
  s.accounts = data.accounts.map((a) => ({
    id: a.id || uid('a'),
    name: String(a.name || 'Compte'),
    color: a.color || '#64748b',
    avatar: a.avatar || null,
    partition: a.partition || `persist:account-${a.id || uid('a')}`
  }));
  const connus = new Set(s.accounts.map((a) => a.id));
  s.services = data.services
    .filter((x) => x && x.url)
    .map((x) => ({
      id: x.id || uid('s'),
      name: String(x.name || ''),
      url: String(x.url),
      accountId: connus.has(x.accountId) ? x.accountId : s.accounts[0].id,
      favicon: null,
      badge: 0,
      icon: x.icon || null,
      emoji: x.emoji || null,
      openLinks: x.openLinks === 'app' ? 'app' : 'browser',
      spoofChrome: x.spoofChrome !== false,
      blockPasskeys: x.blockPasskeys !== false,
      notifications: x.notifications !== false,
      keepAwake: x.keepAwake === true
    }));
  // Une sauvegarde d'avant les vues n'en a pas : on garde alors une liste vide.
  s.views = (Array.isArray(data.views) ? data.views : [])
    .filter((vue) => vue && vue.name)
    .map((vue) => ({
      id: vue.id || uid('v'),
      name: String(vue.name),
      accountIds: comptesConnus(s, vue.accountIds)
    }))
    .filter((vue) => vue.accountIds.length > 0);
  s.favorites = Array.isArray(data.favorites) ? data.favorites : [];
  if (typeof data.theme === 'string') s.theme = data.theme;
  if (typeof data.sleepAfterMinutes === 'number') s.sleepAfterMinutes = data.sleepAfterMinutes;
  if (typeof data.accentColor === 'string' || data.accentColor === null) {
    s.accentColor = teinteValide(data.accentColor);
  }
  if (typeof data.blockAds === 'boolean') s.blockAds = data.blockAds;
  if (typeof data.skipSponsors === 'boolean') s.skipSponsors = data.skipSponsors;
  if (typeof data.ambiance === 'boolean') s.ambiance = data.ambiance;
  if (raccourciValide(data.raccourciPrecedent)) s.raccourciPrecedent = raccourciValide(data.raccourciPrecedent);
  if (typeof data.apercus === 'boolean') s.apercus = data.apercus;
  if (typeof data.cadreCouleur === 'boolean') s.cadreCouleur = data.cadreCouleur;
  if (data.fonctions) s.fonctions = fonctionsValides(data.fonctions);

  s.activeAccountIds = [];
  s.activeServiceId = s.services[0] ? s.services[0].id : null;
  saveNow();
  return { ok: true, comptes: s.accounts.length, services: s.services.length };
}

// --- annulation d'une suppression ------------------------------------------

// Un seul niveau : on rattrape le clic malheureux qu'on vient de faire, pas
// une session de ménage.
let dernierSupprime = null;

function rememberRemoved(service, index) {
  dernierSupprime = { service, index };
}

function restoreRemoved() {
  if (!dernierSupprime) return null;
  const { service, index } = dernierSupprime;
  dernierSupprime = null;
  const s = load();
  if (s.services.some((x) => x.id === service.id)) return null;
  if (!s.accounts.some((a) => a.id === service.accountId)) {
    // Le compte a disparu entre-temps : on rattache plutôt que de perdre.
    service.accountId = s.accounts[0].id;
  }
  s.services.splice(Math.min(index, s.services.length), 0, service);
  s.activeServiceId = service.id;
  save();
  return service;
}

module.exports = {
  FILE,
  uid,
  raccourciValide,
  load,
  save,
  saveNow,
  getAccount,
  getService,
  visibleServices,
  setAccountFilter,
  addView,
  removeView,
  accountOf,
  addAccount,
  updateAccount,
  removeAccount,
  reorderAccounts,
  setAccountCollapsed,
  addService,
  updateService,
  updateServiceIfChanged,
  removeService,
  reorderServices,
  BROWSER_HOME,
  setBrowserMode,
  addTab,
  getTab,
  updateTabIfChanged,
  removeTab,
  addFavorite,
  removeFavorite,
  removeFavoriteByUrl,
  setAccentColor,
  addHistory,
  removeHistory,
  clearHistory,
  exportConfig,
  importConfig,
  rememberRemoved,
  restoreRemoved
};
