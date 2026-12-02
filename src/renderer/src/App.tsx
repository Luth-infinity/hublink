import * as React from 'react';
import { Minimize2, PictureInPicture2, Plus } from 'lucide-react';
import type {
  Account,
  AppState,
  EcranPartage as EtatPartage,
  Download,
  LoadedExtension,
  NavState,
  Service,
  Theme,
  Update,
  WhatsNew
} from '@/types';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { accountTints, useSyncedTheme } from '@/lib/theme';
import { drawOverlayBadge } from '@/lib/badge';
import { Sidebar } from '@/components/Sidebar';
import { Toolbar } from '@/components/Toolbar';
import { ServiceDialog } from '@/components/ServiceDialog';
import { AccountDialog } from '@/components/AccountDialog';
import { ViewDialog } from '@/components/ViewDialog';
import { SettingsDialog } from '@/components/SettingsDialog';
import { Trame } from '@/components/Trame';
import { EcranPartage } from '@/components/EcranPartage';
import { WhatsNewDialog } from '@/components/WhatsNewDialog';
import { Recherche } from '@/components/Recherche';
import { getLanguage, setLanguage, t } from '@/lib/i18n';
import { cadreSombre, couleursCadre } from '@/lib/cadre';

const api = window.hublink;
const isMac = api.platform === 'darwin';

export default function App() {
  const [state, setState] = React.useState<AppState | null>(null);
  const [nav, setNav] = React.useState<NavState | null>(null);
  const [loadedExtensions, setLoadedExtensions] = React.useState<LoadedExtension[]>([]);

  const [serviceDialog, setServiceDialog] = React.useState<{ open: boolean; service: Service | null }>({
    open: false,
    service: null
  });
  const [accountDialog, setAccountDialog] = React.useState<{ open: boolean; account: Account | null }>({
    open: false,
    account: null
  });
  // Nommer la sélection de comptes affichée, demandé depuis le panneau des comptes.
  const [viewDialogOpen, setViewDialogOpen] = React.useState(false);
  // Un seul point d'entrée pour tous les réglages, plutôt que trois entrées
  // séparées en pied de panneau.
  const [settingsOpen, setSettingsOpen] = React.useState(false);
  const [settingsTab, setSettingsTab] = React.useState('general');
  // Trame, l'assistante : elle s'ouvre comme une modale, par-dessus la page figée.
  const [trameOpen, setTrameOpen] = React.useState(false);
  // Deux services côte à côte : c'est le processus principal qui en décide.
  const [partage, setPartage] = React.useState<EtatPartage>(null);
  const partageRef = React.useRef<EtatPartage>(null);
  partageRef.current = partage;
  React.useEffect(() => {
    api.split.etat().then(setPartage);
    return api.split.onState(setPartage);
  }, []);
  // Services libérés de la mémoire : on le signale plutôt que de laisser
  // l'utilisateur se demander pourquoi la page s'est rechargée.
  const [sleeping, setSleeping] = React.useState<string[]>([]);
  const [update, setUpdate] = React.useState<Update | null>(null);
  const [whatsNew, setWhatsNew] = React.useState<WhatsNew | null>(null);
  // Téléchargements de la session. On n'en garde qu'une poignée : la liste
  // sert à retrouver un fichier qu'on vient de prendre, pas à tenir un
  // historique.
  const [downloads, setDownloads] = React.useState<Download[]>([]);
  // Panneau ouvert dans le calque : c'est le processus principal qui en décide,
  // les deux fenêtres doivent en dire la même chose.
  const [openPanel, setOpenPanel] = React.useState<'downloads' | 'history' | 'accounts' | 'extensions' | null>(
    null
  );
  // Nom du dernier service supprimé, le temps de pouvoir revenir dessus.
  const [undoDelete, setUndoDelete] = React.useState<string | null>(null);
  const undoTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  // Vues qui montrent une vidéo : le mode vidéo ne se propose que là.
  const [avecMedia, setAvecMedia] = React.useState<string[]>([]);

  const contentRef = React.useRef<HTMLDivElement>(null);

  const themeSysteme = useSyncedTheme();
  // Le cadre suit la couleur de la page affichée, et le thème du shell suit le
  // cadre : un interrupteur clair sur un Slack aubergine ne se voyait plus.
  const [sombreCadre, setSombreCadre] = React.useState<boolean | null>(null);
  const isDark = sombreCadre ?? themeSysteme;
  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    // `themeSysteme` aussi : son hook repose sa propre classe quand le système change.
  }, [isDark, themeSysteme]);

  // La teinte du compte filtré habille le shell. Elle doit être posée sur
  // <html> : `--shell` est calculée sur `:root`, donc une variable définie sur
  // un descendant ne la ferait pas recalculer. Plusieurs comptes affichés n'ont
  // pas de couleur commune : le shell reste neutre, comme pour « Tous ».
  const selection = state?.activeAccountIds ?? [];
  const filteredAccount =
    selection.length === 1 ? (state?.accounts.find((a) => a.id === selection[0]) ?? null) : null;
  // En mode navigateur il n'y a pas de compte d'où tirer une couleur : c'est
  // la teinte choisie dans les réglages qui habille le shell.
  const filteredColor = state?.browserMode
    ? (state.accentColor ?? null)
    : (filteredAccount?.color ?? null);
  React.useEffect(() => {
    const root = document.documentElement;
    const tints = filteredColor ? accountTints(filteredColor, isDark) : null;
    if (tints) {
      root.style.setProperty('--tint-surface', tints.surface);
      root.style.setProperty('--tint-line', tints.line);
    } else {
      root.style.removeProperty('--tint-surface');
      root.style.removeProperty('--tint-line');
    }
  }, [filteredColor, isDark]);

  // La couleur de la page affichée, relevée par le principal. Coupée dans les
  // réglages, le cadre garde ses cartes mais reprend les couleurs du thème.
  const couleurPage = state?.cadreCouleur ?? true;
  const couleurPageRef = React.useRef(couleurPage);
  couleurPageRef.current = couleurPage;
  React.useEffect(() => {
    document.documentElement.classList.add('cadre');
    return api.cadre.onCouleur((couleur) => {
      if (!couleurPageRef.current) return;
      const root = document.documentElement;
      for (const [nom, valeur] of Object.entries(couleursCadre(couleur))) root.style.setProperty(nom, valeur);
      root.classList.add('cadre-page');
      setSombreCadre(cadreSombre(couleur));
    });
  }, []);
  React.useEffect(() => {
    if (couleurPage) return;
    const root = document.documentElement;
    root.classList.remove('cadre-page');
    for (const nom of Object.keys(couleursCadre('#ffffff'))) root.style.removeProperty(nom);
    setSombreCadre(null);
  }, [couleurPage]);

  // Au raccourci « précédent », la page qu'on quitte reste ici, sous la vue,
  // et recule pendant que la nouvelle monte. Décodée avant de répondre : une
  // image qui se peint une frame trop tard laisserait voir le cadre vide.
  // Elle ne recule qu'au signal du principal (`parti`), quand la nouvelle page
  // a peint : partie plus tôt, elle s'effaçait sur une page encore absente.
  const [depart, setDepart] = React.useState<{ no: number; image: string; parti: boolean } | null>(null);
  React.useEffect(
    () =>
      api.cadre.onTransition(({ no, image }) => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return api.cadre.transitionPrete(no);
        const img = new Image();
        img.src = image;
        img
          .decode()
          .catch(() => {})
          .then(() => {
            setDepart({ no, image, parti: false });
            // Sans signal, elle part quand même : une image figée resterait sous la page.
            setTimeout(() => setDepart((d) => (d?.no === no ? { ...d, parti: true } : d)), 600);
            requestAnimationFrame(() => requestAnimationFrame(() => api.cadre.transitionPrete(no)));
          });
      }),
    []
  );
  React.useEffect(
    () => api.cadre.onTransitionPartie((no) => setDepart((d) => (d?.no === no && !d.parti ? { ...d, parti: true } : d))),
    []
  );

  const service = state?.services.find((s) => s.id === state.activeServiceId) ?? null;
  const account = state?.accounts.find((a) => a.id === service?.accountId) ?? null;

  React.useEffect(() => {
    api.getState().then(setState);
    return api.onStateChanged(setState);
  }, []);

  React.useEffect(() => api.nav.onState(setNav), []);

  React.useEffect(() => api.onUpdateAvailable(setUpdate), []);

  React.useEffect(() => {
    api.whatsNew().then(setWhatsNew);
  }, []);

  React.useEffect(
    () =>
      api.media.onPresent(({ id, present }) =>
        setAvecMedia((prev) =>
          present ? (prev.includes(id) ? prev : [...prev, id]) : prev.filter((x) => x !== id)
        )
      ),
    []
  );

  // La liste vient du processus principal : la barre d'outils et le panneau
  // vivent désormais dans deux fenêtres, ils ne peuvent plus partager un état
  // local.
  React.useEffect(() => api.downloadsList.onList(setDownloads), []);

  React.useEffect(() => api.panels.onState((p) => setOpenPanel(p ? p.kind : null)), []);


  // Titre, URL et favicon d'un onglet changent en continu : même traitement
  // que les services, on n'applique que le delta.
  React.useEffect(
    () =>
      api.browser.onTabMeta(({ tabId, ...patch }) =>
        setState((prev) => {
          if (!prev) return prev;
          const index = prev.tabs.findIndex((t) => t.id === tabId);
          if (index < 0) return prev;
          const tabs = [...prev.tabs];
          tabs[index] = { ...tabs[index], ...patch };
          return { ...prev, tabs };
        })
      ),
    []
  );



  // Applique le delta badge / favicon sans repasser par un état complet.
  React.useEffect(
    () =>
      api.onServiceMeta(({ serviceId, ...patch }) =>
        setState((prev) => {
          if (!prev) return prev;
          const index = prev.services.findIndex((s) => s.id === serviceId);
          if (index < 0) return prev;
          const services = [...prev.services];
          services[index] = { ...services[index], ...patch };
          return { ...prev, services };
        })
      ),
    []
  );

  React.useEffect(
    () =>
      api.onServiceSlept(({ serviceId }) =>
        setSleeping((prev) => (prev.includes(serviceId) ? prev : [...prev, serviceId]))
      ),
    []
  );

  // La vue web est une vue NATIVE : elle se peint au-dessus du HTML du shell.
  // Sans ce masquage, une modale s'ouvre derrière la page — on ne voit que
  // l'overlay sombre et plus aucun clic n'aboutit.
  const overlayOpen =
    serviceDialog.open ||
    accountDialog.open ||
    settingsOpen ||
    viewDialogOpen ||
    trameOpen ||
    whatsNew !== null;
  // La carte de Trame retourne dans son bouton en un peu plus d'une demi-seconde :
  // rendre la vue plus tôt la peindrait par-dessus l'animation.
  const sortieLente = React.useRef(false);
  if (trameOpen) sortieLente.current = true;
  // Image figée de la page, posée derrière la modale le temps qu'elle vit. En
  // écran partagé, une image par côté, chacune à sa place.
  const [fond, setFond] = React.useState<string | null>(null);
  const [fonds, setFonds] = React.useState<{ gauche: string | null; droite: string | null } | null>(null);

  React.useEffect(() => {
    let annule = false;
    if (overlayOpen) {
      // Ordre imposé : capturer, PEINDRE l'image, et seulement ensuite masquer
      // la vue. Masquer d'abord laisserait un trou d'une frame — c'est ce trou
      // qui se voyait comme un clignotement.
      (async () => {
        if (partageRef.current) {
          const images = await api.viewStills();
          if (annule) return;
          setFonds(images);
        } else {
          const image = await api.viewStill();
          if (annule) return;
          setFond(image);
        }
        requestAnimationFrame(() => requestAnimationFrame(() => {
          if (!annule) api.setOverlay(true);
        }));
      })();
      return () => {
        annule = true;
      };
    }
    // À la fermeture, l'inverse : laisser l'animation de sortie se jouer
    // par-dessus l'image, rendre la vue, puis retirer l'image.
    const t = setTimeout(
      () => {
        sortieLente.current = false;
        api.setOverlay(false);
        requestAnimationFrame(() => {
          setFond(null);
          setFonds(null);
        });
      },
      sortieLente.current ? 560 : 220
    );
    return () => {
      annule = true;
      clearTimeout(t);
    };
  }, [overlayOpen]);

  // La vue native est positionnée par le process principal : on lui envoie la
  // géométrie réelle de la zone de contenu à chaque changement de layout.
  // `ready` est indispensable : tant que l'état n'est pas chargé on affiche
  // l'écran d'attente, contentRef est vide, et un effet sans dépendance ne
  // repasserait jamais — la vue resterait en 0 × 0.
  // La vidéo partie dans sa fenêtre : la zone principale se vide, et sans un
  // mot on croirait la page perdue.
  const [videoSortie, setVideoSortie] = React.useState<{ titre: string } | null>(null);
  React.useEffect(() => api.video.onSortie(setVideoSortie), []);

  const ready = state !== null;
  React.useEffect(() => {
    const node = contentRef.current;
    if (!node) return;
    const report = () => {
      const rect = node.getBoundingClientRect();
      api.setContentBounds({ x: rect.x, y: rect.y, width: rect.width, height: rect.height });
    };
    report();
    const observer = new ResizeObserver(report);
    observer.observe(node);
    window.addEventListener('resize', report);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', report);
    };
  }, [ready]);

  // La liste des extensions chargées dépend de la session du compte courant.
  // La clé est volontairement une chaîne : `state.extensions` est un nouveau
  // tableau à chaque rafraîchissement, ce qui relancerait l'effet en boucle.
  const extensionsKey = (state?.extensions ?? [])
    .map((ext) => `${ext.id}:${account ? ext.enabled[account.id] !== false : false}`)
    .join('|');

  React.useEffect(() => {
    if (!account) return setLoadedExtensions([]);
    let cancelled = false;
    api.extensions.loaded(account.id).then((list) => {
      if (!cancelled) setLoadedExtensions(list);
    });
    return () => {
      cancelled = true;
    };
  }, [account?.id, extensionsKey]);

  // Total des non-lus, tous comptes confondus : c'est ce qui doit remonter au
  // dock ou à la barre des tâches, même quand un filtre masque des services.
  const totalUnread = (state?.services ?? []).reduce((sum, s) => sum + (s.badge || 0), 0);
  React.useEffect(() => {
    api.setBadge({ total: totalUnread, overlay: drawOverlayBadge(totalUnread) });
  }, [totalUnread]);

  // Références stables : sans elles, `React.memo(Sidebar)` ne filtrerait rien.
  const openNewService = React.useCallback(() => setServiceDialog({ open: true, service: null }), []);
  const openNewAccount = React.useCallback(() => setAccountDialog({ open: true, account: null }), []);
  const selectService = React.useCallback((id: string) => {
    setSleeping((prev) => prev.filter((key) => key !== id));
    return api.services.select(id);
  }, []);
  const openSplit = React.useCallback((id: string) => {
    setSleeping((prev) => prev.filter((key) => key !== id));
    return api.split.ouvrir(id);
  }, []);
  const editService = React.useCallback((s: Service) => setServiceDialog({ open: true, service: s }), []);
  // Supprimer un service est immédiat et sans confirmation : le rattrapage se
  // fait après coup plutôt qu'en imposant une question à chaque fois.
  // Le rattrapage vit dans la barre d'outils, pas dans une notification : la
  // vue web est native et se peint au-dessus du shell, une notification en bas
  // de fenêtre serait invisible.
  const removeService = React.useCallback(async (s: Service) => {
    await api.services.remove(s.id);
    setUndoDelete(s.name);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoDelete(null), 12000);
  }, []);

  const undoRemove = React.useCallback(async () => {
    if (undoTimer.current) clearTimeout(undoTimer.current);
    setUndoDelete(null);
    await api.services.restore();
  }, []);
  const toggleLinkPolicy = React.useCallback(
    (s: Service) => api.services.update(s.id, { openLinks: s.openLinks === 'app' ? 'browser' : 'app' }),
    []
  );
  const activeId = state?.activeServiceId ?? null;
  const reloadService = React.useCallback(
    (s: Service) => (s.id === activeId ? api.nav.reload() : api.services.select(s.id)),
    [activeId]
  );
  const sleepService = React.useCallback((s: Service) => api.services.sleep(s.id), []);
  // L'ordre se calcule toujours sur la liste COMPLÈTE : filtrer sur un compte
  // n'affiche qu'un sous-ensemble, et réordonner ce sous-ensemble seul
  // mélangerait les autres.
  const allIds = (state?.services ?? []).map((s) => s.id).join(',');
  const reorder = React.useCallback(
    (draggedId: string, targetId: string) => {
      const ids = allIds ? allIds.split(',') : [];
      const from = ids.indexOf(draggedId);
      const to = ids.indexOf(targetId);
      if (from < 0 || to < 0 || from === to) return;
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      api.services.reorder(ids);
    },
    [allIds]
  );

  const openSettings = React.useCallback((tab = 'general') => {
    setSettingsTab(tab);
    setSettingsOpen(true);
  }, []);
  const openAccounts = React.useCallback(() => openSettings('general'), [openSettings]);
  const openExtensions = React.useCallback(() => openSettings('extensions'), [openSettings]);
  const setTheme = React.useCallback((theme: Theme) => api.setTheme(theme), []);
  const setSleepDelay = React.useCallback((minutes: number) => api.setSleepDelay(minutes), []);
  const captureFull = React.useCallback(() => api.capturePage({ fullPage: true, toClipboard: false }), []);
  const captureVisible = React.useCallback(
    () => api.capturePage({ fullPage: false, toClipboard: false }),
    []
  );
  const toggleSidebar = React.useCallback(() => api.toggleSidebar(), []);
  // Pas de Trame en mode navigateur : elle lit les services d'un client, et un
  // onglet n'appartient à aucun.
  const browserMode = state?.browserMode ?? false;
  // Recherche dans la page : null = fermée, sinon un compteur relancé à chaque
  // Ctrl+F pour reprendre le champ.
  const [recherche, setRecherche] = React.useState<number | null>(null);
  const chercher = React.useCallback(() => setRecherche((n) => (n ?? 0) + 1), []);
  // Changer de page ferme la barre : ses résultats parlaient de l'autre.
  const pageAffichee = state?.browserMode ? state.activeTabId : state?.activeServiceId;
  const rechercheOuverte = React.useRef(false);
  rechercheOuverte.current = recherche !== null;
  React.useEffect(() => {
    if (!rechercheOuverte.current) return;
    api.find.arreter();
    setRecherche(null);
  }, [pageAffichee]);

  const toggleTrame = React.useCallback(() => {
    if (!browserMode) setTrameOpen((o) => !o);
  }, [browserMode]);
  React.useEffect(() => {
    if (browserMode) setTrameOpen(false);
  }, [browserMode]);
  const closeTrame = React.useCallback(() => setTrameOpen(false), []);

  const filterAccount = React.useCallback((ids: string[]) => api.accounts.filter(ids), []);

  const toggleBrowser = React.useCallback((on: boolean) => api.browser.toggle(on), []);
  const toggleDiscreet = React.useCallback((on: boolean) => api.setDiscreet(on), []);
  // Même mécanique que pour les services : l'appelant désigne deux voisins, on
  // recalcule l'ordre COMPLET ici. La chaîne d'identifiants sert de dépendance
  // stable — le tableau, lui, est neuf à chaque état poussé.
  const allAccountIds = (state?.accounts ?? []).map((a) => a.id).join(',');
  const reorderAccounts = React.useCallback(
    (draggedId: string, targetId: string) => {
      const ids = allAccountIds ? allAccountIds.split(',') : [];
      const from = ids.indexOf(draggedId);
      const to = ids.indexOf(targetId);
      if (from < 0 || to < 0 || from === to) return;
      ids.splice(to, 0, ids.splice(from, 1)[0]);
      api.accounts.reorder(ids);
    },
    [allAccountIds]
  );
  const toggleAccountCollapsed = React.useCallback(
    (id: string, collapsed: boolean) => api.accounts.setCollapsed(id, collapsed),
    []
  );

  const serviceMarque = state?.activeServiceId ?? null;
  const toggleFavorite = React.useCallback(() => api.browser.toggleFavorite(), []);
  const openFavorite = React.useCallback((id: string) => api.browser.openFavorite(id), []);
  const removeFavorite = React.useCallback((id: string) => api.browser.removeFavorite(id), []);
  const selectTab = React.useCallback((id: string) => {
    // Réveiller un onglet endormi : on retire la marque avant même le
    // rechargement, sinon la lune resterait affichée sur l'onglet actif.
    setSleeping((prev) => prev.filter((key) => key !== id));
    return api.browser.selectTab(id);
  }, []);
  const closeTab = React.useCallback((id: string) => api.browser.closeTab(id), []);
  const addTab = React.useCallback(() => api.browser.addTab(), []);

  const services = React.useMemo(() => {
    const all = state?.services ?? [];
    const affiches = state?.activeAccountIds ?? [];
    return affiches.length ? all.filter((s) => affiches.includes(s.accountId)) : all;
  }, [state]);

  // Non-lus par compte : un compte masqué ne doit pas faire rater un message.
  const unreadByAccount = React.useMemo(() => {
    const totals: Record<string, number> = {};
    for (const service of state?.services ?? []) {
      totals[service.accountId] = (totals[service.accountId] || 0) + (service.badge || 0);
    }
    return totals;
  }, [state]);

  // Ctrl+1..9 : les onglets en mode navigateur, les services sinon. Sans ce
  // partage, le raccourci afficherait un service alors que le panneau montre
  // des onglets — la fenêtre et la liste ne diraient plus la même chose.
  const selectByIndex = React.useCallback(
    (index: number) => {
      if (state?.browserMode) {
        const tab = state.tabs[index];
        if (tab) selectTab(tab.id);
        return;
      }
      const target = services[index];
      if (target) selectService(target.id);
    },
    [state?.browserMode, state?.tabs, services, selectService, selectTab]
  );

  // Ce qu'on affichait juste avant, un pour chaque mode : le raccourci ramène à
  // l'onglet précédent en mode navigateur, au service précédent sinon. Suivi
  // sur l'état plutôt qu'au clic : un service choisi par Ctrl+chiffre, par une
  // notification ou par l'autre côté de l'écran partagé compte aussi.
  const affiche = React.useRef({ service: null as string | null, tab: null as string | null });
  const precedent = React.useRef({ service: null as string | null, tab: null as string | null });
  React.useEffect(() => {
    const id = state?.activeServiceId ?? null;
    if (!id || id === affiche.current.service) return;
    precedent.current.service = affiche.current.service;
    affiche.current.service = id;
  }, [state?.activeServiceId]);
  React.useEffect(() => {
    const id = state?.activeTabId ?? null;
    if (!id || id === affiche.current.tab) return;
    precedent.current.tab = affiche.current.tab;
    affiche.current.tab = id;
  }, [state?.activeTabId]);

  // Un service masqué par le filtre de comptes n'est pas proposé : la fenêtre
  // montrerait une page absente de la liste.
  const revenirAuPrecedent = React.useCallback(() => {
    if (state?.browserMode) {
      const id = precedent.current.tab;
      if (id && state.tabs.some((tab) => tab.id === id)) selectTab(id);
      return;
    }
    const id = precedent.current.service;
    if (id && services.some((s) => s.id === id)) selectService(id);
  }, [state?.browserMode, state?.tabs, services, selectService, selectTab]);

  React.useEffect(
    () =>
      api.onShortcut((shortcut) => {
        if (shortcut.type === 'new-service') openNewService();
        else if (shortcut.type === 'new-account') openNewAccount();
        else if (shortcut.type === 'extensions') openExtensions();
        else if (shortcut.type === 'accounts') openAccounts();
        else if (shortcut.type === 'save-view') setViewDialogOpen(true);
        else if (shortcut.type === 'toggle-sidebar') toggleSidebar();
        else if (shortcut.type === 'capture-full') captureFull();
        else if (shortcut.type === 'capture-visible') captureVisible();
        else if (shortcut.type === 'select-service') selectByIndex(shortcut.index ?? -1);
        else if (shortcut.type === 'trame') toggleTrame();
        else if (shortcut.type === 'find') chercher();
        else if (shortcut.type === 'previous') revenirAuPrecedent();
      }),
    [
      revenirAuPrecedent,
      openNewService,
      openNewAccount,
      toggleSidebar,
      selectByIndex,
      openExtensions,
      openAccounts,
      captureFull,
      captureVisible,
      toggleTrame
    ]
  );

  // Les mêmes raccourcis quand le focus est sur le shell et non sur la webapp.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (!mod) return;
      if (/^[1-9]$/.test(event.key)) {
        event.preventDefault();
        selectByIndex(Number(event.key) - 1);
      } else if (event.key.toLowerCase() === 'b') {
        event.preventDefault();
        toggleSidebar();
      } else if (event.key.toLowerCase() === 'j') {
        event.preventDefault();
        toggleTrame();
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        chercher();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectByIndex, toggleSidebar, toggleTrame, chercher]);

  // Fixée avant les enfants : ils lisent la langue au moment de leur rendu.
  const lang = state ? setLanguage(state.language) : getLanguage();
  if (!state) return <div className="grid h-full place-items-center text-shell-muted">{t('Chargement…')}</div>;

  return (
    <>
      <div className="flex h-full flex-col">
        <Toolbar
          service={service}
          nav={nav}
          isMac={isMac}
          sidebarCollapsed={state.sidebarCollapsed}
          browserMode={state.browserMode}
          isFavorite={state.favorites.some((f) => f.url === (nav?.url ?? ''))}
          downloads={downloads}
          openPanel={openPanel}
          undoDelete={undoDelete}
          onUndoDelete={undoRemove}
          hasVideo={avecMedia.includes(
            (state.browserMode ? state.activeTabId : state.activeServiceId) ?? ''
          )}
          ambiance={state.ambiance}
          onToggleFavorite={toggleFavorite}
          loadedExtensions={loadedExtensions}
          onToggleSidebar={toggleSidebar}
          onOpenExtensions={openExtensions}
          trameOpen={trameOpen}
          onToggleTrame={toggleTrame}
        />

        <div className="flex min-h-0 flex-1">
          <Sidebar
            lang={lang}
            services={services}
            accounts={state.accounts}
            activeServiceId={serviceMarque}
            activeAccountIds={state.activeAccountIds}
            views={state.views}
            unreadByAccount={unreadByAccount}
            onFilterAccount={filterAccount}
            collapsed={state.sidebarCollapsed}
            isDark={isDark}
            sleeping={sleeping}
            onSelectService={selectService}
            onOpenSplit={openSplit}
            serviceACote={partage ? partage[partage.actif === 'gauche' ? 'droite' : 'gauche'] : null}
            onAddService={openNewService}
            onEditService={editService}
            onRemoveService={removeService}
            onReloadService={reloadService}
            onSleepService={sleepService}
            onToggleLinkPolicy={toggleLinkPolicy}
            onReorder={reorder}
            onOpenSettings={openAccounts}
            browserMode={state.browserMode}
            tabs={state.tabs}
            activeTabId={state.activeTabId}
            onToggleBrowser={toggleBrowser}
            onSelectTab={selectTab}
            onCloseTab={closeTab}
            onAddTab={addTab}
            discreet={state.discreet}
            onToggleDiscreet={toggleDiscreet}
            update={update}
            collapsedAccounts={state.collapsedAccounts}
            onToggleAccountCollapsed={toggleAccountCollapsed}
            onReorderAccounts={reorderAccounts}
            favorites={state.favorites}
            apercus={state.apercus}
            onOpenFavorite={openFavorite}
            onRemoveFavorite={removeFavorite}
          />

          <main className="flex min-w-0 flex-1 flex-col">
            <div ref={contentRef} data-page className="relative min-h-0 flex-1 overflow-hidden bg-shell">
              {/* La page figée, le temps d'une modale. Elle occupe exactement
                  la place de la vue native qu'elle remplace, donc rien ne
                  bouge à l'écran au moment du masquage. `object-cover` parce
                  que l'image est capturée à la moitié de la résolution. */}
              {partage && !state.browserMode && (
                <EcranPartage
                  etat={partage}
                  services={state.services}
                  accounts={state.accounts}
                  isDark={isDark}
                  images={fonds}
                />
              )}
              {depart && (
                <img
                  key={depart.no}
                  src={depart.image}
                  alt=""
                  aria-hidden
                  className={cn(
                    'pointer-events-none absolute inset-0 size-full rounded-[var(--cadre-rayon,0)] object-cover object-top',
                    depart.parti && 'recule'
                  )}
                  onAnimationEnd={() => setDepart((d) => (d?.no === depart.no ? null : d))}
                />
              )}
              {fond && !partage && (
                <img
                  src={fond}
                  alt=""
                  aria-hidden
                  className="pointer-events-none absolute inset-0 size-full object-cover"
                />
              )}
              {/* En mode navigateur, la vue de l'onglet occupe la zone : cet
                  écran d'accueil n'aurait rien à y faire. */}
              {videoSortie && (
                <div className="grid h-full place-items-center px-8 text-center">
                  <div className="flex max-w-sm flex-col items-center gap-3">
                    <PictureInPicture2 className="size-7 text-shell-muted" />
                    <h2 className="text-base font-semibold">{videoSortie.titre}{' '}{t('est dans sa fenêtre')}</h2>
                    <p className="text-xs leading-relaxed text-shell-muted">
                      {t('La page continue de tourner à côté, posée au-dessus des autres applications.')}
                    </p>
                    <Button size="sm" variant="outline" onClick={() => api.video.fermer()} className="mt-1 gap-2">
                      <Minimize2 />{' '}{t('La ramener ici')}
                    </Button>
                  </div>
                </div>
              )}
              {!service && !state.browserMode && !videoSortie && (
                <div className="grid h-full place-items-center px-8 text-center">
                  <div className="flex max-w-sm flex-col items-center gap-3">
                    <h2 className="text-base font-semibold">{t('Aucun service')}</h2>
                    <p className="text-xs leading-relaxed text-shell-muted">
                      {t("Ajoute une webapp — messagerie, intranet, outils. Chacune s'ouvre dans la session du compte que tu lui attribues.")}
                    </p>
                    <Button size="sm" onClick={openNewService} className="mt-1 gap-2">
                      <Plus />{' '}{t('Ajouter un service')}
                    </Button>
                  </div>
                </div>
              )}
            </div>
            {recherche !== null && <Recherche appel={recherche} onClose={() => setRecherche(null)} />}
          </main>
        </div>
      </div>

      <ServiceDialog
        open={serviceDialog.open}
        service={serviceDialog.service}
        accounts={state.accounts}
        defaultAccountId={filteredAccount?.id ?? service?.accountId ?? null}
        onOpenChange={(open) => setServiceDialog((prev) => ({ ...prev, open }))}
        onSubmit={(data) => {
          if (serviceDialog.service) api.services.update(serviceDialog.service.id, data);
          else api.services.add(data);
        }}
        onCreateAccount={openNewAccount}
      />

      <ViewDialog
        open={viewDialogOpen}
        comptes={state.accounts.filter((a) => state.activeAccountIds.includes(a.id))}
        onOpenChange={setViewDialogOpen}
        onSubmit={(name) => api.views.save({ name, accountIds: state.activeAccountIds })}
      />

      <AccountDialog
        open={accountDialog.open}
        account={accountDialog.account}
        onOpenChange={(open) => setAccountDialog((prev) => ({ ...prev, open }))}
        onSubmit={(data) => {
          if (accountDialog.account) api.accounts.update(accountDialog.account.id, data);
          else api.accounts.add(data);
        }}
      />

      <SettingsDialog
        open={settingsOpen}
        tab={settingsTab}
        onTabChange={setSettingsTab}
        state={state}
        account={account}
        services={state.services}
        onOpenChange={setSettingsOpen}
        onCreateAccount={openNewAccount}
        onEditAccount={(a: Account) => setAccountDialog({ open: true, account: a })}
        onDeleteAccount={(a: Account) => api.accounts.remove(a.id)}
        onSetTheme={setTheme}
        onSetSleepDelay={setSleepDelay}
      />

      <Trame
        open={trameOpen}
        onClose={closeTrame}
        account={account}
        accounts={state.accounts}
        services={state.services}
        isDark={isDark}
        onSelectService={selectService}
      />

      <WhatsNewDialog
        notes={whatsNew}
        onClose={() => {
          if (whatsNew) api.whatsNewSeen(whatsNew.version);
          setWhatsNew(null);
        }}
      />

    </>
  );
}
