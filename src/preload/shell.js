const { contextBridge, ipcRenderer } = require('electron');

const invoke = (channel, payload) => ipcRenderer.invoke(channel, payload);

function on(channel, handler) {
  const listener = (_event, payload) => handler(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('hublink', {
  platform: process.platform,

  getState: () => invoke('state:get'),
  onStateChanged: (handler) => on('state:changed', handler),
  /** Delta léger badge / favicon, hors du flux d'état complet. */
  onServiceMeta: (handler) => on('service:meta', handler),
  onServiceSlept: (handler) => on('service:slept', handler),

  accounts: {
    filter: (ids) => invoke('account:filter', ids),
    add: (data) => invoke('account:add', data),
    update: (id, patch) => invoke('account:update', { id, patch }),
    remove: (id) => invoke('account:remove', id),
    reorder: (orderedIds) => invoke('account:reorder', orderedIds),
    setCollapsed: (id, collapsed) => invoke('account:collapse', { id, collapsed }),
    pickAvatar: () => invoke('account:pick-avatar')
  },

  views: {
    save: (data) => invoke('view:save', data),
    remove: (id) => invoke('view:remove', id),
    nommer: () => ipcRenderer.send('view:nommer')
  },

  services: {
    add: (data) => invoke('service:add', data),
    update: (id, patch) => invoke('service:update', { id, patch }),
    remove: (id) => invoke('service:remove', id),
    restore: () => invoke('service:restore'),
    select: (id) => invoke('service:select', id),
    sleep: (id) => invoke('service:sleep', id),
    copyPassword: (id) => invoke('password:copy', id),
    reorder: (orderedIds) => invoke('service:reorder', orderedIds),
    pickIcon: () => invoke('service:pick-icon')
  },

  browser: {
    toggle: (on) => invoke('browser:toggle', on),
    addTab: (url) => invoke('tab:add', url),
    setBlockAds: (on) => invoke('browser:set-block-ads', on),
    toggleFavorite: () => invoke('favorites:toggle'),
    removeFavorite: (id) => invoke('favorites:remove', id),
    openFavorite: (id) => invoke('favorites:open', id),
    openHistory: (url) => invoke('history:open', url),
    removeHistory: (id) => invoke('history:remove', id),
    clearHistory: () => invoke('history:clear'),
    selectTab: (id) => invoke('tab:select', id),
    closeTab: (id) => invoke('tab:close', id),
    onTabMeta: (handler) => on('tab:meta', handler)
  },

  downloads: {
    reveal: (path) => invoke('download:reveal', path),
    open: (path) => invoke('download:open', path),
    onStarted: (handler) => on('download:started', handler),
    onProgress: (handler) => on('download:progress', handler),
    onDone: (handler) => on('download:done', handler)
  },

  updater: {
    canInstall: () => invoke('update:can-install'),
    download: () => invoke('update:download'),
    install: () => invoke('update:install'),
    onProgress: (handler) => on('update:progress', handler)
  },

  media: {
    togglePictureInPicture: () => invoke('media:pip'),
    onPresent: (handler) => on('media:present', handler)
  },
  cadre: {
    onCouleur: (handler) => on('cadre:couleur', handler),
    regler: (on) => invoke('app:set-cadre-couleur', on),
    // La page qu'on quitte au raccourci « précédent », à faire reculer.
    onTransition: (handler) => on('vue:transition', handler),
    transitionPrete: (no) => ipcRenderer.send('vue:transition-prete', no),
    onTransitionPartie: (handler) => on('vue:transition-partie', handler)
  },

  nav: {
    back: () => invoke('nav:back'),
    forward: () => invoke('nav:forward'),
    reload: (hard) => invoke('nav:reload', hard),
    stop: () => invoke('nav:stop'),
    home: () => invoke('nav:home'),
    go: (input) => invoke('nav:go', input),
    devtools: () => invoke('nav:devtools'),
    onState: (handler) => on('nav:state', handler)
  },

  extensions: {
    installFromFolder: () => invoke('ext:install-folder'),
    installFromFile: () => invoke('ext:install-file'),
    installFromStore: (idOrUrl) => invoke('ext:install-store', idOrUrl),
    remove: (id) => invoke('ext:remove', id),
    toggle: (id, accountId, enabled) => invoke('ext:toggle', { id, accountId, enabled }),
    loaded: (accountId) => invoke('ext:loaded', accountId),
    icones: () => invoke('ext:icones'),
    openPopup: (chromeExtensionId, anchorRect, alignment) =>
      invoke('ext:popup', { chromeExtensionId, anchorRect, alignment })
  },

  setContentBounds: (bounds) => ipcRenderer.send('layout:bounds', bounds),
  setOverlay: (active) => ipcRenderer.send('layout:overlay', active),
  viewStill: () => invoke('view:still'),
  viewStills: () => invoke('view:stills'),

  split: {
    etat: () => invoke('split:etat'),
    ouvrir: (id) => invoke('split:ouvrir', id),
    fermer: (cote) => invoke('split:fermer', cote),
    setBounds: (bounds) => ipcRenderer.send('layout:split-bounds', bounds),
    onState: (handler) => on('split:state', handler)
  },
  toggleSidebar: (collapsed) => invoke('layout:toggle-sidebar', collapsed),
  popupMenu: (items) => invoke('menu:popup', items),
  openExternal: (url) => invoke('app:open-external', url),
  about: () => invoke('app:about'),
  checkUpdate: () => invoke('update:check'),
  whatsNew: () => invoke('app:whats-new'),
  whatsNewSeen: (version) => ipcRenderer.send('app:whats-new-seen', version),
  onUpdateAvailable: (handler) => on('update:available', handler),
  overlay: {
    setInteractive: (on) => ipcRenderer.send('overlay:interactive', on),
    pret: () => ipcRenderer.send('overlay:pret')
  },

  // Les suggestions de la barre d'adresse : le champ envoie ce qu'on tape et
  // les flèches, le principal tient la liste, le calque la dessine.
  suggestions: {
    demander: (texte, ancre) => ipcRenderer.send('suggestions:demander', { texte, ancre }),
    deplacer: (delta) => ipcRenderer.send('suggestions:deplacer', delta),
    survoler: (index) => ipcRenderer.send('suggestions:survoler', index),
    choisir: (index, texte) => ipcRenderer.send('suggestions:choisir', { index, texte }),
    fermer: () => ipcRenderer.send('suggestions:fermer'),
    onEtat: (handler) => on('suggestions:etat', handler)
  },

  // Le sélecteur de partage d'écran : il reçoit la liste des écrans et des
  // fenêtres, et rend l'identifiant choisi — ou rien du tout.
  partage: {
    onSources: (handler) => on('partage:sources', handler),
    choisir: (choix) => ipcRenderer.send('partage:choix', choix)
  },

  // La barre de la fenêtre vidéo : elle reçoit l'état de la lecture et renvoie
  // les commandes, que le principal transmet à la page.
  video: {
    onEtat: (handler) => on('video:barre', handler),
    onSurvol: (handler) => on('video:survol', handler),
    onSortie: (handler) => on('video:sortie', handler),
    commande: (quoi, valeur) => ipcRenderer.send('video:commande', { quoi, valeur }),
    deplacer: (encours) => ipcRenderer.send('video:deplacer', encours),
    fermer: () => ipcRenderer.send('video:fermer')
  },

  // Les menus vivent dans le calque : le shell demande, le calque affiche, le
  // processus principal fait le lien et rend le choix.
  menu: {
    onOpen: (handler) => on('menu:open', handler),
    pick: (id, picked) => ipcRenderer.send('menu:pick', { id, picked })
  },

  panels: {
    toggle: (kind, anchor) => ipcRenderer.send('panel:toggle', { kind, anchor }),
    close: () => ipcRenderer.send('panel:close'),
    onState: (handler) => on('panel:state', handler)
  },

  // Vidéos YouTube : le principal lance yt-dlp, la progression arrive par la
  // liste des téléchargements, comme pour un fichier ordinaire.
  videos: {
    telecharger: (url, format, titre) => ipcRenderer.send('videos:telecharger', { url, format, titre }),
    annuler: (id) => ipcRenderer.send('videos:annuler', id),
    dossier: () => invoke('videos:dossier'),
    choisirDossier: () => invoke('videos:choisir-dossier'),
    dossierParDefaut: () => invoke('videos:dossier-par-defaut'),
    ouvrirDossier: () => invoke('videos:ouvrir-dossier')
  },

  downloadsList: {
    clear: () => ipcRenderer.send('downloads:clear'),
    onList: (handler) => on('downloads:list', handler)
  },
  runToastAction: (action) => ipcRenderer.send('overlay:action', action),
  openAccountsSettings: () => ipcRenderer.send('settings:accounts'),
  openExtensionsSettings: () => ipcRenderer.send('settings:extensions'),

  setTheme: (theme) => invoke('app:set-theme', theme),
  setLanguage: (language) => invoke('app:set-language', language),
  setAccent: (color) => invoke('app:set-accent', color),
  setDiscreet: (on) => invoke('app:set-discreet', on),
  setSkipSponsors: (on) => invoke('app:set-skip-sponsors', on),

  trame: {
    cleEtat: () => invoke('trame:cle-etat'),
    /** Chaîne vide = oublier la clé. */
    enregistrerCle: (valeur) => invoke('trame:cle', valeur),
    services: (accountId) => invoke('trame:services', accountId),
    demander: (demande) => invoke('trame:demander', demande),
    tour: (accountId) => invoke('trame:tour', accountId),
    onEtape: (handler) => on('trame:etape', handler)
  },
  setAmbiance: (on) => invoke('app:set-ambiance', on),
  raccourciPrecedent: {
    regler: (reglage) => invoke('app:set-raccourci-precedent', reglage),
    /** Suspend l'interception le temps d'enregistrer un nouveau raccourci. */
    pause: (on) => ipcRenderer.send('raccourci:pause', on)
  },
  apercu: {
    regler: (on) => invoke('app:set-apercus', on),
    montrer: (id, ancre) => ipcRenderer.send('apercu:montrer', { id, ancre }),
    cacher: () => ipcRenderer.send('apercu:cacher'),
    onEtat: (handler) => on('apercu:etat', handler)
  },
  exportConfig: () => invoke('config:export'),
  importConfig: () => invoke('config:import'),
  setSleepDelay: (minutes) => invoke('app:set-sleep', minutes),
  setBadge: (payload) => ipcRenderer.send('app:badge', payload),
  capturePage: (options) => invoke('capture:page', options),
  onToast: (handler) => on('app:toast', handler),
  onShortcut: (handler) => on('app:shortcut', handler),
  find: {
    chercher: (texte, options = {}) => ipcRenderer.send('find:chercher', { texte, ...options }),
    arreter: () => ipcRenderer.send('find:arreter'),
    onResultat: (handler) => on('find:resultat', handler)
  }
});
