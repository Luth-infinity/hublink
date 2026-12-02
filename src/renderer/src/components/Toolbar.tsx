import * as React from 'react';
import { ArrowDownToLine, ArrowLeft, ArrowRight, Blocks, Camera, Download as DownloadIcon, ExternalLink, FileDown, FolderOpen, History, Home, PanelLeft, PanelLeftClose, PictureInPicture2, Puzzle, RotateCw, Search, Star, Trash2, X } from 'lucide-react';
import type { Download, FormatVideo, LoadedExtension, MenuItem, NavState, Service } from '@/types';
import { cn, hostOf } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { TrameLogo } from '@/components/TrameLogo';
import { t } from '@/lib/i18n';

type Props = {
  service: Service | null;
  nav: NavState | null;
  isMac: boolean;
  sidebarCollapsed: boolean;
  loadedExtensions: LoadedExtension[];
  onToggleSidebar: () => void;
  onOpenExtensions: () => void;
  trameOpen: boolean;
  onToggleTrame: () => void;
  /** En mode navigateur, la barre d'adresse devient saisissable. */
  browserMode: boolean;
  /** L'URL affichée figure déjà dans les favoris. */
  isFavorite: boolean;
  onToggleFavorite: () => void;
  downloads: Download[];
  /** Panneau actuellement ouvert dans le calque, s'il y en a un. */
  openPanel: 'downloads' | 'history' | 'accounts' | 'extensions' | null;
  /** La page courante montre une vidéo. */
  hasVideo: boolean;
  /** Réglage « Ambiance » de YouTube, basculé depuis la barre. */
  ambiance: boolean;
  /** Service supprimé à l'instant, tant qu'on peut encore revenir dessus. */
  undoDelete: string | null;
  onUndoDelete: () => void;
};

/**
 * Barre d'adresse du mode navigateur. Elle suit la page tant qu'on n'y touche
 * pas : sans cela, une navigation en arrière-plan écraserait ce qu'on est en
 * train de taper.
 */
function AddressInput({ url }: { url: string }) {
  const api = window.hublink;
  // La page d'accueil est interne : afficher `hublink://start` n'apprendrait
  // rien, on laisse le champ vide et son invite visible.
  const shown = url.startsWith('hublink://') ? '' : url;
  const [value, setValue] = React.useState(shown);
  const [editing, setEditing] = React.useState(false);
  const ref = React.useRef<HTMLInputElement>(null);
  const minuterie = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (!editing) setValue(shown);
  }, [shown, editing]);

  // Les suggestions suivent la frappe avec un léger temps mort : une demande
  // par lettre ne servirait à rien, la suivante arrive déjà.
  const suggerer = (texte: string) => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = setTimeout(() => api.suggestions.demander(
        texte,
        // La liste épouse la barre entière, pas seulement le champ qu'elle contient.
        ancreDe(ref.current?.closest<HTMLElement>('[data-barre-adresse]') ?? ref.current)
      ), 110);
  };
  const oublier = () => {
    if (minuterie.current) clearTimeout(minuterie.current);
    minuterie.current = null;
  };
  React.useEffect(() => oublier, []);

  return (
    <input
      ref={ref}
      value={value}
      onChange={(e) => {
        setValue(e.target.value);
        suggerer(e.target.value);
      }}
      onFocus={(e) => {
        setEditing(true);
        e.currentTarget.select();
      }}
      onBlur={() => {
        setEditing(false);
        oublier();
        api.suggestions.fermer();
      }}
      onKeyDown={(e) => {
        // Les flèches parcourent la liste, qui vit dans une autre fenêtre : le
        // principal tient la ligne désignée, le calque la montre.
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          api.suggestions.deplacer(e.key === 'ArrowDown' ? 1 : -1);
        }
        if (e.key === 'Enter') {
          oublier();
          api.suggestions.choisir(undefined, value);
          e.currentTarget.blur();
        }
        if (e.key === 'Escape') {
          oublier();
          api.suggestions.fermer();
          setValue(url);
          e.currentTarget.blur();
        }
      }}
      spellCheck={false}
      autoComplete="off"
      placeholder={t('Rechercher ou saisir une adresse')}
      aria-label={t('Adresse')}
      aria-autocomplete="list"
      className="min-w-0 flex-1 bg-transparent text-[11px] text-shell-foreground outline-none placeholder:text-shell-muted"
    />
  );
}

/**
 * Pastille de mise à jour.
 *
 * Sous Windows on télécharge et on installe sur place : le fichier ne passe
 * pas par le navigateur, donc ni SmartScreen ni UAC. Ailleurs — macOS exigeant
 * une app signée pour l'installation silencieuse — on ouvre la page de la
 * version, comme avant.
 */
/** Renvoie la position du bouton, pour que le calque dessine juste dessous. */
function ancreDe(el: HTMLElement | null) {
  if (!el) return { x: 0, y: 0, width: 0, height: 0 };
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, width: r.width, height: r.height };
}

/**
 * Indicateur de téléchargement.
 *
 * La progression vit dans la barre d'outils, seule zone que la vue web ne
 * recouvre pas. La liste, elle, est dessinée par la fenêtre transparente : un
 * panneau rendu ici masquerait la page au lieu de la survoler.
 */
function DownloadsButton({ downloads, open }: { downloads: Download[]; open: boolean }) {
  const api = window.hublink;
  const ref = React.useRef<HTMLButtonElement>(null);
  const actifs = downloads.filter((d) => d.state === 'progress');
  const recu = actifs.reduce((n, d) => n + d.received, 0);
  const attendu = actifs.reduce((n, d) => n + d.total, 0);
  // Certains serveurs n'annoncent pas la taille : sans total, la barre ne peut
  // pas dire où on en est, elle indique seulement que ça travaille.
  const pourcent = attendu > 0 ? Math.min(100, Math.round((recu / attendu) * 100)) : null;

  // Le dernier arrivé reste nommé quelques secondes, puis l'indicateur se
  // réduit à son icône : on montre que le téléchargement a démarré sans
  // encombrer la barre ensuite.
  const dernier = downloads[0];
  const [nomme, setNomme] = React.useState(false);
  React.useEffect(() => {
    if (!dernier) return;
    setNomme(true);
    const t = setTimeout(() => setNomme(false), 4000);
    return () => clearTimeout(t);
  }, [dernier?.id]);

  if (downloads.length === 0) return null;

  return (
    <button
      ref={ref}
      type="button"
      onClick={() => api.panels.toggle('downloads', ancreDe(ref.current))}
      title={actifs.length > 0 ? t('{n} téléchargement(s) en cours', { n: actifs.length }) : t('Téléchargements')}
      aria-label={t('Téléchargements')}
      aria-expanded={open}
      className={cn(
        'relative mr-1 flex items-center gap-1.5 overflow-hidden rounded-md px-1.5 py-1 transition-all duration-150 active:scale-[0.97] motion-reduce:active:scale-100',
        open
          ? 'bg-shell-active text-shell-foreground'
          : 'text-shell-muted hover:bg-shell-active hover:text-shell-foreground'
      )}
    >
      <DownloadIcon
        className={cn('size-4 shrink-0', actifs.length > 0 && 'animate-bounce text-shell-foreground')}
      />
      {nomme && dernier && (
        <span className="animate-in fade-in slide-in-from-right-2 max-w-[140px] truncate text-[11px] duration-300">
          {dernier.name}
          {pourcent !== null && actifs.length > 0 ? ` \u00b7 ${pourcent} %` : ''}
        </span>
      )}
      {actifs.length > 0 && (
        <span className="absolute inset-x-1 bottom-0 h-[2px] overflow-hidden rounded-full bg-shell-active">
          <span
            className={cn(
              'block h-full rounded-full bg-emerald-500 transition-[width] duration-200',
              pourcent === null && 'w-1/3 animate-pulse'
            )}
            style={pourcent !== null ? { width: `${pourcent}%` } : undefined}
          />
        </span>
      )}
    </button>
  );
}

function HistoryButton({ open }: { open: boolean }) {
  const api = window.hublink;
  const ref = React.useRef<HTMLButtonElement>(null);
  return (
    <Button
      ref={ref}
      variant="ghost"
      size="icon-sm"
      onClick={() => api.panels.toggle('history', ancreDe(ref.current))}
      aria-label={t('Historique')}
      aria-expanded={open}
      title={t('Historique')}
      className={cn(
        'mr-1',
        open
          ? 'bg-shell-active text-shell-foreground'
          : 'text-shell-muted hover:bg-shell-active hover:text-shell-foreground'
      )}
    >
      <History />
    </Button>
  );
}

/**
 * L'ambiance se règle là où elle se voit : sur YouTube, dans la barre. Le
 * rail allumé reprend l'idée de l'effet — des couleurs qui débordent.
 */
function AmbianceSwitch({ actif }: { actif: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={actif}
      onClick={() => window.hublink.setAmbiance(!actif)}
      className={cn(
        'mr-1 flex h-7 items-center gap-2 rounded-md px-2 text-[11px] transition-colors hover:bg-shell-active',
        actif ? 'text-shell-foreground' : 'text-shell-muted hover:text-shell-foreground'
      )}
      title={actif ? t('Couper l’ambiance') : t('Prolonger les couleurs de la vidéo derrière la page')}
    >
      {t('Ambiance')}
      <span
        className={cn(
          'relative h-3.5 w-6 shrink-0 rounded-full transition-colors duration-200',
          actif
            ? 'bg-[linear-gradient(90deg,#ff5f6d,#ffc371,#47e5bc,#5b8cff,#c86bff)] shadow-[0_0_10px_-1px_rgba(120,140,255,0.7)]'
            : 'bg-shell-muted/35'
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0.5 size-2.5 rounded-full bg-white shadow-sm transition-transform duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
            actif && 'translate-x-2.5'
          )}
        />
      </span>
    </button>
  );
}

/** Accepte une page de vidéo YouTube : ni l'accueil, ni une recherche, ni une chaîne. */
function estVideoYouTube(url: string) {
  try {
    const u = new URL(url);
    if (!/^(www\.|m\.|music\.)?youtube\.com$/.test(u.hostname)) return false;
    return (u.pathname === '/watch' && u.searchParams.has('v')) || u.pathname.startsWith('/shorts/');
  } catch {
    return false;
  }
}

const FORMATS: { id: FormatVideo; label: string }[] = [
  { id: 'mp4-1080', label: 'MP4 · 1080p' },
  { id: 'mp4-720', label: 'MP4 · 720p' },
  { id: 'mp4-max', label: 'MP4 · qualité maximale' },
  { id: 'mp3', label: 'MP3 · son seul' },
  { id: 'm4a', label: 'M4A · son seul, sans réencodage' },
  { id: 'wav', label: 'WAV · son non compressé' },
  { id: 'miniature', label: 'Miniature · JPG' }
];

/**
 * Le menu rappelle où le fichier va arriver : on n'a pas à deviner, ni à
 * aller chercher dans les réglages après coup.
 */
function TelechargerVideo({ url }: { url: string }) {
  const api = window.hublink;
  const ouvrir = async () => {
    const dossier = await api.videos.dossier();
    const dernier = dossier.split(/[\\/]/).filter(Boolean).pop() ?? dossier;
    // Sur le disque, le dossier s'appelle « Downloads » même en français.
    const nomDossier = dernier === 'Downloads' ? t('Téléchargements') : dernier;
    const formats = FORMATS.map((f) => ({ ...f, label: t(f.label) }));
    const picked = await api.popupMenu([
      ...formats.slice(0, 3),
      { type: 'separator' },
      ...formats.slice(3, 6),
      { type: 'separator' },
      formats[6],
      { type: 'separator' },
      { id: '__ouvrir', label: t('Dans « {dossier} » — ouvrir le dossier', { dossier: nomDossier }) },
      { id: '__changer', label: t('Changer de dossier…') }
    ] as MenuItem[]);
    if (!picked) return;
    if (picked === '__ouvrir') return void api.videos.ouvrirDossier();
    if (picked === '__changer') return void api.videos.choisirDossier();
    api.videos.telecharger(url, picked as FormatVideo);
  };
  return (
    <button
      type="button"
      onClick={ouvrir}
      className="mr-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] text-shell-muted transition-colors hover:bg-shell-active hover:text-shell-foreground"
      title={t('Télécharger la vidéo en MP4, MP3…')}
    >
      <ArrowDownToLine className="size-3.5" />
      {t('Télécharger')}
    </button>
  );
}

export function Toolbar({
  service,
  nav,
  isMac,
  sidebarCollapsed,
  loadedExtensions,
  onToggleSidebar,
  onOpenExtensions,
  browserMode,
  isFavorite,
  onToggleFavorite,
  downloads,
  openPanel,
  hasVideo,
  ambiance,
  undoDelete,
  onUndoDelete,
  trameOpen,
  onToggleTrame
}: Props) {
  const api = window.hublink;
  const surYouTube = /^(m\.)?youtube\.com$/.test(hostOf(nav?.url ?? ''));

  // Le Chrome Web Store n'installe rien de lui-même dans Hublink : son bouton
  // « Ajouter à Chrome » s'appuie sur une API que le moteur n'expose pas. On
  // reconnaît la fiche d'une extension et on propose de l'installer nous-mêmes,
  // avec la mécanique qui existe déjà dans les réglages.
  const storeId = React.useMemo(() => {
    const brut = nav?.url ?? '';
    if (!brut) return null;
    // Google intercale une page de consentement dont l'adresse porte la vraie
    // destination en paramètre : chercher seulement en tête d'URL laissait
    // passer le Store sans jamais reconnaître la fiche.
    let url = brut;
    try {
      url = decodeURIComponent(brut);
    } catch {
      // Adresse mal encodée : on se contente de la forme brute.
    }
    const surLeStore =
      url.includes('chromewebstore.google.com/detail/') ||
      url.includes('chrome.google.com/webstore/detail/');
    if (!surLeStore) return null;
    const m = url.match(/([a-p]{32})/);
    return m ? m[1] : null;
  }, [nav?.url]);

  // Le retour se fait sur le bouton : une notification s'afficherait derrière
  // la vue web, qui est native et se peint au-dessus du shell.
  const [installState, setInstallState] = React.useState<'repos' | 'en-cours' | 'fait' | 'echec'>(
    'repos'
  );
  React.useEffect(() => setInstallState('repos'), [storeId]);

  const installerExtension = async () => {
    if (!storeId || installState === 'en-cours') return;
    setInstallState('en-cours');
    try {
      const r = await api.extensions.installFromStore(storeId);
      setInstallState(r ? 'fait' : 'echec');
    } catch {
      setInstallState('echec');
    }
  };

  // Menu natif : un menu HTML serait masqué par la vue web, qui est une vue
  // native peinte au-dessus du shell.
  // Les extensions de capture ne peuvent pas fonctionner sous Electron
  // (`chrome.tabs.captureVisibleTab` n'existe pas) : la capture est native.
  const openCaptureMenu = async () => {
    const picked = await api.popupMenu([
      { id: 'full-save', label: t('Page entière — enregistrer…') },
      { id: 'full-copy', label: t('Page entière — copier') },
      { type: 'separator' },
      { id: 'visible-save', label: t('Zone visible — enregistrer…') },
      { id: 'visible-copy', label: t('Zone visible — copier') }
    ]);
    if (!picked) return;
    api.capturePage({ fullPage: picked.startsWith('full'), toClipboard: picked.endsWith('copy') });
  };

  const openExtensionsMenu = async (e: React.MouseEvent<HTMLButtonElement>) => {
    // Le popup s'ouvre sous le bouton, comme la barre d'extensions de Chrome.
    const { x, y, width, height } = e.currentTarget.getBoundingClientRect();
    // Une extension sans popup reçoit le clic (action.onClicked).
    const items: MenuItem[] = loadedExtensions.length
      ? loadedExtensions.map((ext) => ({ id: ext.chromeId, label: ext.name }))
      : [{ id: 'none', label: t('Aucune extension chargée'), enabled: false }];

    const picked = await api.popupMenu([
      ...items,
      { type: 'separator' },
      { id: '__manage', label: t('Gérer les extensions…') }
    ]);
    if (picked === '__manage') onOpenExtensions();
    else if (picked && picked !== 'none') api.extensions.openPopup(picked, { x, y, width, height });
  };

  return (
    <div
      data-barre-outils
      className={cn(
        'drag flex h-11 shrink-0 items-center gap-1 border-b-2 border-shell-border bg-shell-raised',
        // Réserve la zone des feux macOS (x 16 -> 70) : sans cela ils
        // chevauchent le premier contrôle.
        isMac ? 'pl-[86px]' : 'pl-2'
      )}
      // Sous Windows, les boutons natifs de la fenêtre se posent à droite de
      // la barre : on leur laisse leur zone. Ailleurs, la marge habituelle.
      style={{ paddingRight: 'calc(100% - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100%) + 8px)' }}
    >
      <div className="no-drag flex items-center gap-0.5">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onToggleSidebar}
          className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={sidebarCollapsed ? t('Afficher le panneau') : t('Masquer le panneau')}
          aria-pressed={!sidebarCollapsed}
          title={`${sidebarCollapsed ? t('Afficher le panneau') : t('Masquer le panneau')} (${isMac ? '⌘' : 'Ctrl+'}B)`}
        >
          {sidebarCollapsed ? <PanelLeft /> : <PanelLeftClose />}
        </Button>
        <span className="mx-1 h-5 w-px shrink-0 bg-shell-border" aria-hidden />
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!nav?.canGoBack}
          onClick={() => api.nav.back()}
          className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={t('Précédent')}
          title={t('Précédent')}
        >
          <ArrowLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!nav?.canGoForward}
          onClick={() => api.nav.forward()}
          className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={t('Suivant')}
          title={t('Suivant')}
        >
          <ArrowRight />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!service && !browserMode}
          onClick={() => (nav?.loading ? api.nav.stop() : api.nav.reload())}
          className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={nav?.loading ? t('Arrêter') : t('Recharger')}
          title={nav?.loading ? t('Arrêter') : t('Recharger')}
        >
          {nav?.loading ? <X /> : <RotateCw />}
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!service && !browserMode}
          onClick={() => api.nav.home()}
          className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={browserMode ? t("Page d'accueil") : t("Revenir à l'URL du service")}
          title={browserMode ? t("Page d'accueil") : t("Revenir à l'URL du service")}
        >
          <Home />
        </Button>
      </div>

      <div data-barre-adresse className="no-drag mx-1 flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md bg-shell-input px-2.5">
        {browserMode ? (
          <AddressInput url={nav?.url ?? ''} />
        ) : (
          <span className="truncate text-[11px] text-shell-muted" title={nav?.url ?? service?.url ?? ''}>
            {nav?.url ?? service?.url ?? t('Aucun service sélectionné')}
          </span>
        )}
        {browserMode && nav?.url && !nav.url.startsWith('hublink://') && (
          <button
            type="button"
            onClick={onToggleFavorite}
            className={cn(
              'ml-auto shrink-0 transition-colors',
              isFavorite ? 'text-amber-500' : 'text-shell-muted hover:text-shell-foreground'
            )}
            aria-label={isFavorite ? t('Retirer des favoris') : t('Ajouter aux favoris')}
            aria-pressed={isFavorite}
            title={isFavorite ? t('Retirer des favoris') : t('Ajouter aux favoris')}
          >
            <Star className={cn('size-3.5', isFavorite && 'fill-current')} />
          </button>
        )}
        {nav?.url && (
          <button
            type="button"
            onClick={() => api.openExternal(nav.url)}
            className={cn(
              'shrink-0 text-shell-muted transition-colors hover:text-shell-foreground',
              !browserMode && 'ml-auto'
            )}
            aria-label={t('Ouvrir dans le navigateur')}
            title={t('Ouvrir dans le navigateur')}
          >
            <ExternalLink className="size-3.5" />
          </button>
        )}
      </div>

      <div className="no-drag flex items-center gap-0.5">
        {undoDelete && (
          <div className="animate-in fade-in slide-in-from-right-2 mr-1 flex items-center gap-2 rounded-full bg-shell-active px-2.5 py-1 text-[11px] duration-200">
            <span className="max-w-[160px] truncate text-shell-foreground">
              {t('{nom} supprimé', { nom: undoDelete })}
            </span>
            <button
              type="button"
              onClick={onUndoDelete}
              className="shrink-0 font-medium text-shell-foreground underline underline-offset-2 hover:opacity-80"
            >
              {t('Annuler|suppression')}
            </button>
          </div>
        )}
        {nav?.url && estVideoYouTube(nav.url) && <TelechargerVideo url={nav.url} />}
        {surYouTube && <AmbianceSwitch actif={ambiance} />}
        {hasVideo && (
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => api.media.togglePictureInPicture()}
            className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
            aria-label={t('Mode vidéo')}
            title={t('Mode vidéo — sortir la vidéo dans une fenêtre qui reste au-dessus')}
          >
            <PictureInPicture2 />
          </Button>
        )}
        {storeId && (
          <Button
            variant="ghost"
            size="sm"
            disabled={installState === 'en-cours' || installState === 'fait'}
            onClick={installerExtension}
            className={cn(
              'mr-1 h-7 gap-1.5 px-2 text-[11px] hover:bg-shell-active hover:text-shell-foreground',
              installState === 'fait'
                ? 'text-emerald-600 dark:text-emerald-400'
                : installState === 'echec'
                  ? 'text-red-500'
                  : 'text-shell-muted'
            )}
            title={t('Installer cette extension dans Hublink')}
          >
            <Blocks className="size-3.5" />
            {installState === 'en-cours'
              ? t('Installation…')
              : installState === 'fait'
                ? t('Installée')
                : installState === 'echec'
                  ? t('Échec')
                  : t('Installer')}
          </Button>
        )}
        {/* Sobre comme les autres boutons : seul le logo porte la couleur de l'IA.
            C'est de lui que part la carte de Trame, d'où l'identifiant. Absent
            du mode navigateur : Trame lit les services d'un client, et un
            onglet n'appartient à aucun. */}
        {!browserMode && (
          <button
            id="trame-bouton"
            type="button"
            onClick={onToggleTrame}
            aria-pressed={trameOpen}
            title={`Trame — demander à l'IA ce qui se passe dans ce client (${isMac ? '⌘' : 'Ctrl+'}J)`}
            className={cn(
              'mr-1 flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] font-medium text-shell-foreground transition-colors hover:bg-shell-active',
              trameOpen && 'bg-shell-active'
            )}
          >
            <TrameLogo className="size-3.5" />
            Trame
          </button>
        )}
        {browserMode && <HistoryButton open={openPanel === 'history'} />}
        <DownloadsButton downloads={downloads} open={openPanel === 'downloads'} />
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={!service && !browserMode}
          onClick={openCaptureMenu}
          className="text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={t('Capturer la page')}
          title={t('Capturer la page')}
        >
          <Camera />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={openExtensionsMenu}
          className="relative text-shell-muted hover:bg-shell-active hover:text-shell-foreground"
          aria-label={t('Extensions de ce client')}
          title={t('Extensions de ce client')}
        >
          <Puzzle />
          {loadedExtensions.length > 0 && (
            <span className="absolute right-1 bottom-1 size-1.5 rounded-full bg-emerald-500" />
          )}
        </Button>
      </div>
    </div>
  );
}
