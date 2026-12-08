export type Account = {
  id: string;
  name: string;
  color: string;
  avatar?: string | null;
  /** Partition Chromium ; figée à la création pour ne jamais perdre les sessions. */
  partition?: string;
};

/** Une sélection de comptes gardée sous un nom. */
export type AccountView = {
  id: string;
  name: string;
  accountIds: string[];
};

export type Service = {
  id: string;
  name: string;
  url: string;
  /** Session partagée : deux services d'un même compte partagent leurs cookies. */
  accountId: string;
  favicon: string | null;
  /** Icône choisie à la main ; prioritaire sur le favicon. */
  icon: string | null;
  /** Emoji de la bibliothèque ; prioritaire sur tout le reste. */
  emoji: string | null;
  badge: number;
  openLinks: 'browser' | 'app';
  spoofChrome: boolean;
  /** Neutralise WebAuthn : évite la clé d'accès système sur le mauvais compte. */
  blockPasskeys: boolean;
  /** Notifications système de ce service. */
  notifications: boolean;
  /** Exempté de mise en veille, pour continuer à signaler ses non-lus. */
  keepAwake: boolean;
};

export type ServiceInput = {
  name: string;
  url: string;
  accountId: string;
  openLinks?: 'browser' | 'app';
  spoofChrome?: boolean;
  blockPasskeys?: boolean;
  notifications?: boolean;
  keepAwake?: boolean;
  icon?: string | null;
  emoji?: string | null;
};

export type ExtensionRecord = {
  id: string;
  name: string;
  version: string;
  manifestVersion: number;
  /** Permissions déclarées, pour signaler celles qu'Electron ne gère pas. */
  permissions?: string[];
  dir: string;
  source: { type: 'folder' | 'file' | 'store'; id?: string; origin?: string };
  enabled: Record<string, boolean>;
};

/** Un onglet du mode navigateur : aucun compte, session neutre partagée. */
export type Tab = {
  id: string;
  url: string;
  title: string;
  favicon: string | null;
};

/** Un favori du mode navigateur. */
export type Favorite = {
  id: string;
  title: string;
  url: string;
  favicon: string | null;
};

/** Une page visitée en mode navigateur. */
export type HistoryEntry = {
  id: string;
  url: string;
  title: string;
  favicon: string | null;
  /** Dernier passage, en millisecondes. */
  at: number;
};

export type Download = {
  id: string;
  name: string;
  path: string;
  total: number;
  received: number;
  /** 'progress' tant qu'il tourne, puis l'état final rendu par Electron. */
  state: 'progress' | 'completed' | 'cancelled' | 'interrupted';
  /** Vidéo YouTube : le téléchargement peut s'arrêter depuis le panneau. */
  annulable?: boolean;
  /** Ce qui se passe avant que les octets n'arrivent (installation des outils). */
  detail?: string | null;
};

export type FormatVideo = 'mp4-1080' | 'mp4-720' | 'mp4-max' | 'mp3' | 'm4a' | 'wav' | 'miniature';

export type Theme = 'system' | 'light' | 'dark';
export type Language = 'system' | 'fr' | 'en';

export type Fonctions = { discretion: boolean; navigateur: boolean; trame: boolean; capture: boolean };

export type AppState = {
  version: number;
  theme: Theme;
  language: Language;
  sidebarCollapsed: boolean;
  sleepAfterMinutes: number;
  /** Comptes affichés : vide = tous, un seul = filtre sur ce compte, plusieurs = vue sur mesure. */
  activeAccountIds: string[];
  views: AccountView[];
  accounts: Account[];
  services: Service[];
  activeServiceId: string | null;
  /** Navigateur neutre actif : les onglets remplacent les services. */
  browserMode: boolean;
  tabs: Tab[];
  activeTabId: string | null;
  /** Bloqueur de pub du mode navigateur. Sans effet sur les comptes. */
  blockAds: boolean;
  /** Saute les séquences sponsorisées de YouTube, d'après SponsorBlock. */
  skipSponsors: boolean;
  /** Prolonge les couleurs de la vidéo derrière les pages YouTube. */
  ambiance: boolean;
  /** Raccourci qui ramène au service ou à l'onglet affiché juste avant. */
  raccourciPrecedent: { actif: boolean; touches: string };
  /** Aperçu de la page au survol d'un service ou d'un onglet du panneau. */
  apercus: boolean;
  cadreCouleur: boolean;
  /** Fonctions affichées : une fonction retirée perd son bouton, son raccourci et son menu. */
  fonctions: Fonctions;
  /** Dossier des vidéos YouTube téléchargées ; vide, les Téléchargements du système. */
  dossierVideos: string | null;
  favorites: Favorite[];
  history: HistoryEntry[];
  /** Masque les comptes autres que celui affiché, pour un partage d'écran. */
  discreet: boolean;
  /** Comptes repliés dans la vue « Tous ». */
  collapsedAccounts: string[];
  /** Teinte du shell en mode navigateur, faute de couleur de compte. */
  accentColor: string | null;
  extensions: ExtensionRecord[];
  window: { width: number; height: number; x: number | null; y: number | null; maximized: boolean };
};

export type ServiceMeta = { serviceId: string; badge?: number; favicon?: string };

export type TabMeta = { tabId: string; title?: string; url?: string; favicon?: string };

export type NavState = {
  serviceId: string;
  url: string;
  canGoBack: boolean;
  canGoForward: boolean;
  loading: boolean;
};

export type LoadedExtension = {
  chromeId: string;
  name: string;
  version: string;
  path: string;
};

export type Shortcut = { type: string; index?: number };

/** L'aperçu d'une page, dessiné par le calque au survol du panneau. */
export type Apercu = {
  id: string;
  nom: string;
  hote: string;
  couleur: string | null;
  /** Dernière image de la page ; absente si on ne l'a jamais quittée. */
  image: string | null;
  enVeille: boolean;
  ancre: { x: number; y: number; width: number; height: number };
};

/** Version publiée plus récente que celle installée. */
export type Update = { version: string; url: string; page: string; notes: string };
export type WhatsNewMedia = { type: 'image' | 'video'; url: string };
export type WhatsNew = { version: string; date: string; page: string; points: string[]; media?: WhatsNewMedia[] };

/** Une action ne peut pas traverser l'IPC : on décrit, le principal exécute. */
export type ToastAction =
  | { kind: 'reveal'; label: string; path: string }
  | { kind: 'save-password'; label: string; jeton: string }
  | { kind: 'revenir-sponsor'; label: string; jeton: string };

export type Toast = {
  variant: 'success' | 'error';
  message: string;
  action?: ToastAction;
};

export type MenuItem =
  | { type: 'separator' }
  | { id: string; label: string; type?: 'normal'; enabled?: boolean };

export type Suggestion = {
  type: 'recherche' | 'adresse' | 'historique' | 'favori';
  libelle: string;
  detail: string;
  url: string | null;
  /** Suggestion d'une frappe précédente, gardée le temps que les nouvelles arrivent. */
  perime?: boolean;
};

export type EtatSuggestions = {
  ancre: { x: number; y: number; width: number; height: number };
  texte: string;
  items: Suggestion[];
  actif: number;
};

export type SourcePartage = {
  id: string;
  nom: string;
  ecran: boolean;
  /** Définition de l'écran, pour le distinguer d'une appli en plein écran. */
  detail: string | null;
  apercu: string;
  icone: string | null;
};

export type EtatVideo = {
  pause: boolean;
  volume: number;
  muet: boolean;
  duree: number;
  position: number;
  passer: string | null;
  /** Un sponsor vient d'être sauté : de quoi y revenir, quelques secondes. */
  sponsorPasse: string | null;
  titre: string;
  ratio: number;
};

export type Cote = 'gauche' | 'droite';
/** Deux services côte à côte ; `actif` est celui qui a la main. */
export type EcranPartage = { gauche: string; droite: string; actif: Cote } | null;

export type TrameService = { id: string; nom: string; charge: boolean };
export type TrameBloc = { type: 'p' | 'li'; texte: string };
export type TrameMessage = { role: 'q' | 'r'; texte: string; blocs?: TrameBloc[]; sources?: string[] };
export type TrameReponse =
  | { ok: true; blocs: TrameBloc[]; sources: string[] }
  | { ok: false; code: string; message: string };
export type TrameEtape = ({ type: 'lecture' | 'reveil'; id: string } | { type: 'redaction' }) & {
  accountId?: string;
};
export type TramePoint = { texte: string; source: string | null };
export type TrameTour = { ok: true; points: TramePoint[] } | { ok: false; code: string; message: string };

declare global {
  interface Window {
    hublink: {
      platform: string;
      getState(): Promise<AppState>;
      onStateChanged(handler: (state: AppState) => void): () => void;
      onServiceMeta(handler: (meta: ServiceMeta) => void): () => void;
      onServiceSlept(handler: (ref: { serviceId: string }) => void): () => void;

      accounts: {
        /** Liste vide = tous les comptes. */
        filter(ids: string[]): Promise<void>;
        add(data: { name: string; color: string; avatar?: string | null }): Promise<Account>;
        update(id: string, patch: Partial<Account>): Promise<void>;
        remove(id: string): Promise<void>;
        restore(): Promise<Service | null>;
        reorder(orderedIds: string[]): Promise<void>;
        setCollapsed(id: string, collapsed?: boolean): Promise<void>;
        pickAvatar(): Promise<string | null>;
      };

      views: {
        save(data: { name: string; accountIds: string[] }): Promise<AccountView | null>;
        remove(id: string): Promise<void>;
        /** Depuis le calque, qui ne prend pas le clavier : ouvre la modale de nommage. */
        nommer(): void;
      };

      services: {
        add(data: ServiceInput): Promise<Service>;
        update(id: string, patch: Partial<Service>): Promise<void>;
        remove(id: string): Promise<void>;
        restore(): Promise<Service | null>;
        select(id: string): Promise<void>;
        sleep(id: string): Promise<void>;
        copyPassword(id: string): Promise<boolean>;
        reorder(orderedIds: string[]): Promise<void>;
        pickIcon(): Promise<string | null>;
      };

      browser: {
        toggle(on?: boolean): Promise<boolean>;
        addTab(url?: string): Promise<Tab>;
        setBlockAds(on: boolean): Promise<void>;
        toggleFavorite(): Promise<boolean>;
        removeFavorite(id: string): Promise<void>;
        openFavorite(id: string): Promise<void>;
        openHistory(url: string): Promise<void>;
        removeHistory(id: string): Promise<void>;
        clearHistory(): Promise<void>;
        selectTab(id: string): Promise<void>;
        closeTab(id: string): Promise<void>;
        onTabMeta(handler: (meta: TabMeta) => void): () => void;
      };

      downloads: {
        reveal(path: string): Promise<void>;
        open(path: string): Promise<string>;
        onStarted(handler: (d: { id: string; name: string; total: number; path: string }) => void): () => void;
        onProgress(handler: (d: { id: string; received: number; total: number; paused: boolean }) => void): () => void;
        onDone(handler: (d: { id: string; name: string; path: string; state: string; total: number }) => void): () => void;
      };

      updater: {
        canInstall(): Promise<boolean>;
        download(): Promise<void>;
        install(): Promise<void>;
        onProgress(handler: (p: { percent: number }) => void): () => void;
      };

      media: {
        togglePictureInPicture(): Promise<string>;
        onPresent(handler: (m: { id: string; present: boolean }) => void): () => void;
      };

      cadre: {
        onCouleur(handler: (couleur: string) => void): () => void;
        regler(on: boolean): Promise<void>;
        barre(couleurs: { fond: string; symboles: string }): void;
      };

      nav: {
        back(): Promise<void>;
        forward(): Promise<void>;
        reload(hard?: boolean): Promise<void>;
        stop(): Promise<void>;
        home(): Promise<void>;
        go(input: string): Promise<void>;
        devtools(): Promise<void>;
        onState(handler: (state: NavState) => void): () => void;
      };

      extensions: {
        installFromFolder(): Promise<ExtensionRecord | null>;
        installFromFile(): Promise<ExtensionRecord | null>;
        installFromStore(idOrUrl: string): Promise<ExtensionRecord | null>;
        remove(id: string): Promise<void>;
        restore(): Promise<Service | null>;
        toggle(id: string, accountId: string, enabled: boolean): Promise<void>;
        loaded(accountId: string): Promise<LoadedExtension[]>;
        /** Icône de chaque extension installée (data URL), par identifiant Hublink. */
        icones(): Promise<Record<string, string | null>>;
        openPopup(
          chromeExtensionId: string,
          anchorRect: { x: number; y: number; width: number; height: number },
          alignment?: string
        ): Promise<void>;
      };

      setContentBounds(bounds: { x: number; y: number; width: number; height: number }): void;
      /** Masque la vue web native, sinon elle recouvre les modales du shell. */
      setOverlay(active: boolean): void;
      /** Image figée de la page, à afficher derrière une modale. */
      viewStill(): Promise<string | null>;
      /** En écran partagé : l'image de chaque côté. */
      viewStills(): Promise<{ gauche: string | null; droite: string | null } | null>;
      split: {
        etat(): Promise<EcranPartage>;
        /** Ouvre un service dans l'autre moitié de la zone. */
        ouvrir(serviceId: string): Promise<void>;
        fermer(cote: Cote): Promise<void>;
        setBounds(bounds: Record<Cote, { x: number; y: number; width: number; height: number }>): void;
        onState(handler: (etat: EcranPartage) => void): () => void;
      };
      toggleSidebar(collapsed?: boolean): Promise<void>;
      popupMenu(items: MenuItem[]): Promise<string | null>;

      /** Pont du menu contextuel : le calque l'affiche, le shell le demande. */
      menu: {
        onOpen(
          handler: (demande: { id: number; items: MenuItem[]; ancre: { x: number; y: number } }) => void
        ): () => void;
        pick(id: number, picked: string | null): void;
      };
      openExternal(url: string): Promise<void>;
      about(): Promise<{ version: string; electron: string; chrome: string; userData: string }>;
      checkUpdate(): Promise<Update | null>;
      whatsNew(): Promise<WhatsNew | null>;
      whatsNewSeen(version: string): void;
      onUpdateAvailable(handler: (update: Update) => void): () => void;
      overlay: { setInteractive(on: boolean): void; suivre(on: boolean): void; pret(): void };
      suggestions: {
        demander(texte: string, ancre: { x: number; y: number; width: number; height: number }): void;
        deplacer(delta: number): void;
        survoler(index: number): void;
        choisir(index?: number, texte?: string): void;
        fermer(): void;
        onEtat(handler: (etat: EtatSuggestions | null) => void): () => void;
      };
      partage: {
        onSources(
          handler: (data: { liste: SourcePartage[]; origine: string; sonDemande: boolean }) => void
        ): () => void;
        choisir(choix: { id: string; son: boolean } | null): void;
      };
      video: {
        onEtat(handler: (etat: EtatVideo) => void): () => void;
        onSurvol(handler: (dedans: boolean) => void): () => void;
        onSortie(handler: (sortie: { titre: string } | null) => void): () => void;
        commande(quoi: string, valeur?: number): void;
        deplacer(encours: boolean): void;
        fermer(): void;
      };

      /** Panneaux déroulants, dessinés par le calque. */
      panels: {
        toggle(
          kind: 'downloads' | 'history' | 'accounts' | 'extensions',
          anchor: { x: number; y: number; width: number; height: number }
        ): void;
        close(): void;
        onState(
          handler: (
            p: {
              kind: 'downloads' | 'history' | 'accounts' | 'extensions';
              anchor: { x: number; y: number; width: number; height: number };
            } | null
          ) => void
        ): () => void;
      };

      videos: {
        telecharger(url: string, format: FormatVideo, titre?: string): void;
        annuler(id: string): void;
        /** Le dossier effectif : celui choisi, sinon les Téléchargements. */
        dossier(): Promise<string>;
        choisirDossier(): Promise<string>;
        dossierParDefaut(): Promise<string>;
        ouvrirDossier(): Promise<string>;
      };

      /** Liste des téléchargements, tenue par le processus principal. */
      downloadsList: {
        clear(): void;
        onList(handler: (list: Download[]) => void): () => void;
      };
      runToastAction(action: ToastAction): void;
      openAccountsSettings(): void;
      openExtensionsSettings(): void;
      setTheme(theme: Theme): Promise<void>;
      setLanguage(language: Language): Promise<void>;
      setAccent(color: string | null): Promise<void>;
      setDiscreet(on?: boolean): Promise<boolean>;
      setFonction(cle: keyof Fonctions, on: boolean): Promise<void>;
      setSkipSponsors(on: boolean): Promise<void>;
      trame: {
        cleEtat(): Promise<{ cle: boolean; chiffrement: boolean }>;
        /** Chaîne vide = oublier la clé. Faux si le trousseau du système manque. */
        enregistrerCle(valeur: string): Promise<boolean>;
        services(accountId: string): Promise<TrameService[]>;
        demander(demande: {
          accountId: string;
          question: string;
          historique: TrameMessage[];
          exclus: string[];
        }): Promise<TrameReponse>;
        /** Le tour du matin d'un client : ses services qui ont des non-lus. */
        tour(accountId: string): Promise<TrameTour>;
        onEtape(handler: (etape: TrameEtape) => void): () => void;
      };
      setAmbiance(on: boolean): Promise<void>;
      raccourciPrecedent: {
        /** Faux si le raccourci est refusé (aucun modificateur). */
        regler(reglage: { actif: boolean; touches: string }): Promise<boolean>;
        pause(on: boolean): void;
      };
      apercu: {
        regler(on: boolean): Promise<void>;
        montrer(id: string, ancre: { x: number; y: number; width: number; height: number }): void;
        cacher(): void;
        onEtat(handler: (apercu: Apercu | null) => void): () => void;
      };
      exportConfig(): Promise<string | null>;
      importConfig(): Promise<boolean>;
      /** 0 = jamais mettre en veille. */
      setSleepDelay(minutes: number): Promise<void>;
      setBadge(payload: { total: number; overlay: string | null }): void;
      capturePage(options: { fullPage: boolean; toClipboard: boolean }): Promise<string | null>;
      onToast(handler: (toast: Toast) => void): () => void;
      onShortcut(handler: (shortcut: Shortcut) => void): () => void;
      find: {
        chercher(texte: string, options?: { nouvelle?: boolean; arriere?: boolean }): void;
        arreter(): void;
        onResultat(handler: (resultat: { actif: number; total: number }) => void): () => void;
      };
    };
  }
}
